import { beforeEach, describe, expect, it, vi } from 'vitest'

// Electron's window and session are stood in for: what is under test is which session a sign-in gets, where it is
// pointed, and which address it starts on.
const electron = vi.hoisted(() => {
  const sessions: Array<{ partition: string; setProxy: ReturnType<typeof vi.fn>; closeAllConnections: ReturnType<typeof vi.fn> }> = []
  const windows: Array<{ url: string; contents: unknown; destroyed: boolean; close?: () => void }> = []
  // What a window's first load is refused with.
  const load: { code?: string } = {}
  // What the window's page answers when its frame is asked, and what its cookie jar holds.
  const page: { ask: (script: string) => unknown; cookies: Array<{ name: string; value: string }> } = { ask: () => null, cookies: [] }
  const listeners = new Map<string, () => void>()
  return { sessions, windows, load, page, listeners }
})
const tunnel = vi.hoisted(() => ({ routeSession: vi.fn(async () => undefined), pinRouted: vi.fn() }))

vi.mock('./tunnel', () => tunnel)
vi.mock('electron', () => {
  class BrowserWindow {
    webContents = {
      on: (event: string, run: () => void) => void electron.listeners.set(event, run),
      getURL: () => '',
      executeJavaScript: async () => null,
      mainFrame: { executeJavaScript: async (script: string) => electron.page.ask(script) },
      setWindowOpenHandler: () => undefined
    }
    constructor() {
      electron.windows.push({ url: '', contents: this.webContents, destroyed: false })
    }
    on(event: string, run: () => void): void {
      if (event === 'closed') electron.windows[electron.windows.length - 1].close = run
    }
    setTitle(): void {}
    isDestroyed(): boolean {
      return false
    }
    destroy(): void {
      electron.windows[electron.windows.length - 1].destroyed = true
    }
    close(): void {}
    focus(): void {}
    async loadURL(url: string): Promise<void> {
      electron.windows[electron.windows.length - 1].url = url
      // Never loads: the test only wants to know where it would have gone.
      throw Object.assign(new Error('stop here'), { code: electron.load.code })
    }
  }
  return {
    BrowserWindow,
    session: {
      fromPartition: (partition: string) => {
        const ses = {
          partition,
          setProxy: vi.fn(async () => undefined),
          closeAllConnections: vi.fn(async () => undefined),
          clearStorageData: async () => undefined,
          cookies: { on: () => undefined, get: async () => electron.page.cookies, removeAllListeners: () => undefined },
          webRequest: { onBeforeSendHeaders: () => undefined, onBeforeRequest: () => undefined }
        }
        electron.sessions.push(ses)
        return ses
      }
    }
  }
})

import { browserLogin, flowFor, LOGIN_FLOWS, rocketchatSsoLogin, sneedchatFlow } from './browser-login'
import { KIWIFARMS_ONION } from '../shared/clearnet'

const ONION = `https://${KIWIFARMS_ONION}`

describe("Kiwi Farms' sign-in address", () => {
  it('starts on kiwifarms.st and takes its cookies there when not routed', () => {
    const flow = sneedchatFlow(false)
    expect(flow.url).toBe('https://kiwifarms.st/login/')
    expect(flow.capture).toMatchObject({ kind: 'cookies', url: 'https://kiwifarms.st/' })
    expect(LOGIN_FLOWS.sneedchat.url).toBe('https://kiwifarms.st/login/')
  })

  it("starts on the forum's onion and takes its cookies there when routed over Tor", () => {
    const flow = sneedchatFlow(true)
    expect(flow.url).toBe(`${ONION}/login/`)
    expect(flow.capture).toMatchObject({ kind: 'cookies', url: `${ONION}/` })
    // Everything else about the sign-in is the same.
    expect(flow.finish).toEqual(LOGIN_FLOWS.sneedchat.finish)
    expect(flow.alsoRead).toEqual(LOGIN_FLOWS.sneedchat.alsoRead)
  })

  it('is chosen by routing, and only for Kiwi Farms', () => {
    expect(flowFor('sneedchat', { routed: true })?.url).toBe(`${ONION}/login/`)
    expect(flowFor('sneedchat', { routed: false })?.url).toBe('https://kiwifarms.st/login/')
    expect(flowFor('sneedchat')?.url).toBe('https://kiwifarms.st/login/')
    for (const service of ['discord', 'kick', 'twitch']) {
      expect(flowFor(service, { routed: true })).toBe(LOGIN_FLOWS[service])
      expect(flowFor(service, { routed: false })).toBe(LOGIN_FLOWS[service])
    }
    expect(flowFor('mattermost', { routed: true, server: 'chat.example.org' })?.url).toBe('https://chat.example.org/login')
    expect(flowFor('mattermost', { server: '' })).toBeNull()
    expect(flowFor('nothing')).toBeNull()
  })
})

describe('which way a sign-in window goes', () => {
  beforeEach(() => {
    electron.sessions.length = 0
    electron.windows.length = 0
    tunnel.routeSession.mockClear()
    tunnel.pinRouted.mockClear()
  })

  it('goes the way the whole window does when the account is not routed', async () => {
    const request = vi.fn()
    await browserLogin('discord', { route: { routed: false, request } })
    expect(request).not.toHaveBeenCalled()
    expect(tunnel.routeSession).toHaveBeenCalledWith(electron.sessions[0])
    expect(electron.sessions[0].setProxy).not.toHaveBeenCalled()
    expect(tunnel.pinRouted).not.toHaveBeenCalled()
    expect(electron.windows[0].url).toBe('https://discord.com/login')
  })

  it('is unchanged when no route is given at all', async () => {
    await browserLogin('kick')
    expect(tunnel.routeSession).toHaveBeenCalledTimes(1)
    expect(electron.windows[0].url).toBe('https://kick.com/')
  })

  it.each(['discord', 'kick', 'twitch'])("goes through the daemon's route for a routed %s account", async (service) => {
    const request = vi.fn(async () => ({ socks: '127.0.0.1:40001' }))
    await browserLogin(service, { route: { routed: true, request } })
    expect(request).toHaveBeenCalledWith('netRoute')
    const ses = electron.sessions[0]
    expect(ses.partition).toMatch(new RegExp(`^moho-login-${service}-\\d+$`))
    expect(ses.setProxy).toHaveBeenCalledWith({ proxyRules: 'socks5://127.0.0.1:40001', proxyBypassRules: '' })
    // Not handed to the tunnel, which would point it back at direct on the next settings change.
    expect(tunnel.routeSession).not.toHaveBeenCalled()
    expect(tunnel.pinRouted).toHaveBeenCalledWith(electron.windows[0].contents)
    expect(electron.windows[0].url).toBe(LOGIN_FLOWS[service].url)
  })

  it("opens a routed Kiwi Farms sign-in on the onion, through the route", async () => {
    const request = vi.fn(async () => ({ socks: '127.0.0.1:40002' }))
    await browserLogin('sneedchat', { flow: flowFor('sneedchat', { routed: true })!, route: { routed: true, request } })
    expect(electron.sessions[0].setProxy).toHaveBeenCalledWith({ proxyRules: 'socks5://127.0.0.1:40002', proxyBypassRules: '' })
    expect(electron.windows[0].url).toBe(`${ONION}/login/`)
  })

  it('routes a Mattermost server of its own', async () => {
    const request = vi.fn(async () => ({ socks: '127.0.0.1:40003' }))
    await browserLogin('mattermost', { flow: flowFor('mattermost', { server: 'https://mm.example.org/' })!, route: { routed: true, request } })
    expect(electron.sessions[0].setProxy).toHaveBeenCalled()
    expect(electron.windows[0].url).toBe('https://mm.example.org/login')
  })

  it('opens no window at all when a routed sign-in has no route', async () => {
    const request = vi.fn(async () => {
      throw new Error('starting Tor: no network')
    })
    const outcome = await browserLogin('discord', { route: { routed: true, request } })
    expect(outcome.ok).toBe(false)
    expect(outcome.error).toMatch(/not opened.*no network/)
    expect(electron.windows).toHaveLength(0)
    expect(tunnel.routeSession).not.toHaveBeenCalled()
  })

  it('routes a Rocket.Chat single sign-on window too, and holds it back without a route', async () => {
    const ok = vi.fn(async () => ({ socks: '127.0.0.1:40004' }))
    await rocketchatSsoLogin('https://rc.example.org', { routed: true, request: ok })
    expect(electron.sessions[0].setProxy).toHaveBeenCalledWith({ proxyRules: 'socks5://127.0.0.1:40004', proxyBypassRules: '' })
    expect(tunnel.pinRouted).toHaveBeenCalled()
    expect(electron.windows[0].url).toBe('https://rc.example.org/home')

    electron.windows.length = 0
    const none = vi.fn(async () => ({}))
    const outcome = await rocketchatSsoLogin('https://rc.example.org', { routed: true, request: none })
    expect(outcome.ok).toBe(false)
    expect(electron.windows).toHaveLength(0)
  })

  it('leaves a direct Rocket.Chat sign-in as it was', async () => {
    await rocketchatSsoLogin('https://rc.example.org')
    expect(tunnel.routeSession).toHaveBeenCalledTimes(1)
    expect(electron.sessions[0].setProxy).not.toHaveBeenCalled()
  })
})

describe("a sign-in page that moves on before it has loaded", () => {
  beforeEach(() => {
    electron.windows.length = 0
    electron.load.code = undefined
  })

  it('keeps its window, to be signed in to', async () => {
    electron.load.code = 'ERR_ABORTED'
    let outcome: unknown
    const done = browserLogin('sneedchat', { flow: sneedchatFlow(false) }).then((o) => (outcome = o))
    await new Promise((r) => setTimeout(r, 10))
    expect(outcome).toBeUndefined()
    expect(electron.windows[0].destroyed).toBe(false)
    electron.windows[0].close?.()
    await done
    expect(outcome).toEqual({ ok: false, error: 'cancelled' })
  })

  it('still gives up on a page that could not be reached', async () => {
    electron.load.code = 'ERR_NAME_NOT_RESOLVED'
    expect(await browserLogin('sneedchat', { flow: sneedchatFlow(false) })).toEqual({ ok: false, error: "Could not open Kiwi Farms's sign-in page: stop here" })
    expect(electron.windows[0].destroyed).toBe(true)
  })
})

describe("taking Kiwi Farms' session from its window", () => {
  it('happens once the signed-in page is parsed, not once it has finished loading', async () => {
    electron.load.code = 'ERR_ABORTED'
    electron.page.cookies = [
      { name: 'xf_user', value: '1' },
      { name: 'xf_session', value: 's' }
    ]
    let signedIn = false
    electron.page.ask = (script) => (script.includes('data-logged-in') ? signedIn : script.includes('data-csrf') ? '1,abc' : 'Somebody')
    const outcome = browserLogin('sneedchat')
    let settled = false
    void outcome.then(() => (settled = true))
    await new Promise((r) => setTimeout(r, 0))
    // The sign-in page itself: nobody is in yet.
    electron.listeners.get('dom-ready')?.()
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(false)
    // The front page after signing in. `did-finish-load` never comes here.
    signedIn = true
    electron.listeners.get('dom-ready')?.()
    expect(await outcome).toEqual({ ok: true, value: 'xf_user=1; xf_session=s', extra: { username: 'Somebody', formToken: '1,abc' } })
    delete electron.load.code
    electron.page.cookies = []
    electron.page.ask = () => null
  })

  it('has the daemon get ready meanwhile', () => {
    expect(sneedchatFlow(false).prepare).toBe('prepareSneedChat')
    expect(sneedchatFlow(true).prepare).toBe('prepareSneedChat')
    expect(LOGIN_FLOWS.discord.prepare).toBeUndefined()
  })
})
