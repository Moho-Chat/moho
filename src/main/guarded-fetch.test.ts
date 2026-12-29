import { describe, expect, it, vi } from 'vitest'

const fetched = vi.hoisted(() => ({ direct: [] as string[], routed: [] as string[], own: [] as string[], fail: '' }))
vi.mock('electron', () => ({
  net: { fetch: async (u: string) => (fetched.own.push(u), new Response('own')) },
  protocol: {},
  session: {
    fromPartition: (name: string) => ({
      setProxy: async () => {},
      setSpellCheckerLanguages: () => {},
      webRequest: { onBeforeRequest: () => {} },
      fetch: async (u: string, init: RequestInit) => {
        expect(init.credentials).toBe('omit')
        if (fetched.fail) throw new Error(fetched.fail)
        fetched[name === 'moho-checked' ? 'direct' : 'routed'].push(u)
        return new Response('x')
      }
    })
  }
}))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {}, error: () => {} } }))
vi.mock('./media-protocol', () => ({ SCHEME: 'moho-media' }))

import { accountServers } from './address-guard'
import { guardedFetch, heldToRoute, installGuardedFetch, NOT_FETCHED, targetOf } from './guarded-fetch'
import { refusedOnRoute } from './routed'

const ACCOUNTS = [
  { id: 'discord:1', routeLevel: 'clearnet' },
  { id: 'kick:1', routeLevel: 'service' },
  { id: 'matrix:1', routeLevel: 'strict' }
]
const daemon = (tunnelAll: unknown, accounts: unknown = ACCOUNTS) => async (method: string) => {
  if (method === 'getNetSettings') return { tunnelAll }
  if (method === 'listAccounts') return accounts
  if (method === 'netRoute') return { socks: '127.0.0.1:9' }
  if (method === 'accountServers') return []
  throw new Error('not connected')
}

describe('which way a fetch of main goes (C7)', () => {
  it('is the way its account is held to', async () => {
    expect(await heldToRoute(daemon(false), 'discord:1')).toBe(false)
    expect(await heldToRoute(daemon(false), 'kick:1')).toBe(false)
    expect(await heldToRoute(daemon(false), 'matrix:1')).toBe(true)
    expect(await heldToRoute(daemon(true), 'discord:1')).toBe(true)
  })

  it('is the strictest there is when the account is not known', async () => {
    expect(await heldToRoute(daemon(false))).toBe(true)
    expect(await heldToRoute(daemon(false), 'nobody')).toBe(true)
    expect(await heldToRoute(daemon(false, ACCOUNTS.slice(0, 2)))).toBe(false)
  })

  it('is the way its window is held to, too', async () => {
    expect(await heldToRoute(daemon(false), 'discord:1', true)).toBe(true)
    expect(await heldToRoute(daemon(false), undefined, true)).toBe(true)
    // A window that is not held to it does not let a request nobody named the account of out directly.
    expect(await heldToRoute(daemon(false), undefined, false)).toBe(true)
    expect(await heldToRoute(daemon(false), 'discord:1', false)).toBe(false)
    expect(await heldToRoute(daemon(false), 'matrix:1', false)).toBe(true)
    expect(await heldToRoute(daemon(false), 'nobody', false)).toBe(true)
    expect(await heldToRoute(daemon(true), undefined, false)).toBe(true)
  })

  it('is nowhere when the daemon does not say', async () => {
    await expect(heldToRoute(daemon(undefined), 'discord:1')).rejects.toThrow()
    await expect(heldToRoute(daemon(false, null), 'discord:1')).rejects.toThrow()
    installGuardedFetch(async () => {
      throw new Error('not connected')
    })
    await expect(guardedFetch('https://example.org/a.png', { accountId: 'discord:1' })).rejects.toThrow(/could not tell/)
    expect(fetched.direct).toEqual([])
  })

  it('goes there', async () => {
    installGuardedFetch(daemon(false))
    await guardedFetch('https://example.org/a.png', { accountId: 'discord:1' })
    expect(fetched.direct).toEqual(['https://example.org/a.png'])
    await guardedFetch('moho-media://local/x.png')
    expect(fetched.own).toEqual(['moho-media://local/x.png'])
    // What a refused connection is to Chromium, in words.
    fetched.fail = 'net::ERR_SOCKS_CONNECTION_FAILED'
    await expect(guardedFetch('https://example.org/a.png', { accountId: 'discord:1' })).rejects.toThrow(NOT_FETCHED)
    fetched.fail = ''
  })

  it('reads the link the window had sent through the route, and only web ones', () => {
    expect(targetOf('moho-routed://fetch/?u=https%3A%2F%2Fexample.org%2Fa.png')).toEqual({ url: 'https://example.org/a.png', routed: true })
    expect(targetOf('https://example.org/a.png')).toEqual({ url: 'https://example.org/a.png', routed: false })
    for (const bad of ['file:///etc/passwd', 'moho-routed://fetch/?u=file%3A%2F%2F%2Fetc%2Fpasswd', 'moho-routed://fetch/', 'data:text/plain,x', 'x']) {
      expect(() => targetOf(bad), bad).toThrow()
    }
  })
})

describe('on the route (C7)', () => {
  it('is not used for this machine or its network, unless the server is the person’s own', () => {
    for (const u of ['http://127.0.0.1/', 'http://localhost:631/', 'http://192.168.0.1/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://router/', 'http://nas.local/', 'ftp://example.org/', 'nonsense']) {
      expect(refusedOnRoute(u, []), u).toBe(true)
    }
    expect(refusedOnRoute('https://example.org/a.png', [])).toBe(false)
    expect(refusedOnRoute('http://abc.onion/a.png', [])).toBe(false)
    expect(refusedOnRoute('http://192.168.0.60:8065/a.png', [{ host: '192.168.0.60', port: 8065 }])).toBe(false)
  })
})

describe("the daemon's list of the person's servers", () => {
  it('is empty when it cannot be had, and keeps only what it can be', async () => {
    expect(await accountServers(async () => { throw new Error('unknown method') })).toEqual([])
    expect(await accountServers(async () => null)).toEqual([])
    expect(await accountServers(async () => [{ host: 'a', port: 1 }, { host: 'b', port: null }, { host: 3, port: 1 }, { host: 'c' }, null])).toEqual([{ host: 'a', port: 1 }, { host: 'b', port: null }])
  })
})
