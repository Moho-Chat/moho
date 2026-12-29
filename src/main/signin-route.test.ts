import { describe, expect, it, vi } from 'vitest'
import { GOOGLE_CHAT_ROUTED_REFUSAL, googleChatSignInRefusal, proxyConfigFor, routeSignInSession, signInRouted } from './signin-route'

describe('the proxy rule a routed sign-in window gets', () => {
  it('points Chromium at the SOCKS5 address the daemon gives, with nothing bypassing it', () => {
    expect(proxyConfigFor('127.0.0.1:41234')).toEqual({ proxyRules: 'socks5://127.0.0.1:41234', proxyBypassRules: '' })
    expect(proxyConfigFor('proxy.example.net:1080')).toEqual({ proxyRules: 'socks5://proxy.example.net:1080', proxyBypassRules: '' })
    expect(proxyConfigFor('[::1]:9050')).toEqual({ proxyRules: 'socks5://[::1]:9050', proxyBypassRules: '' })
    expect(proxyConfigFor('  127.0.0.1:9050 ')?.proxyRules).toBe('socks5://127.0.0.1:9050')
  })

  it('refuses anything that is not an address, so a routed window never falls back to direct', () => {
    for (const bad of [undefined, null, '', 42, '127.0.0.1', ':9050', '127.0.0.1:0', '127.0.0.1:70000', 'socks5://127.0.0.1:9050', 'a b:1', 'host:12;direct']) {
      expect(proxyConfigFor(bad)).toBeNull()
    }
  })
})

describe('whether a sign-in window is routed', () => {
  const none = vi.fn(async () => {
    throw new Error('should not be asked')
  })

  it("takes the form's word first: routed, then the new account's own choice", async () => {
    expect(await signInRouted(none, 'discord:1', { routed: true })).toBe(true)
    expect(await signInRouted(none, 'discord:1', { routed: false, useTor: true })).toBe(false)
    expect(await signInRouted(none, undefined, { useTor: true })).toBe(true)
    expect(await signInRouted(none, undefined, { useTor: false })).toBe(false)
  })

  it('is direct for a new account with no choice made', async () => {
    expect(await signInRouted(none, undefined)).toBe(false)
    expect(await signInRouted(none, undefined, {})).toBe(false)
    expect(none).not.toHaveBeenCalled()
  })

  it("asks the daemon for an existing account's own setting", async () => {
    const request = vi.fn(async () => [
      { id: 'sneedchat:a', useTor: true },
      { id: 'sneedchat:b', useTor: false }
    ])
    expect(await signInRouted(request, 'sneedchat:a')).toBe(true)
    expect(await signInRouted(request, 'sneedchat:b')).toBe(false)
    expect(await signInRouted(request, 'sneedchat:gone')).toBe(false)
    expect(request).toHaveBeenCalledWith('listAccounts', {})
  })

  it('fails rather than guessing direct when the daemon cannot say', async () => {
    const request = vi.fn(async () => {
      throw new Error('not connected')
    })
    await expect(signInRouted(request, 'discord:1')).rejects.toThrow('not connected')
  })
})

describe("pointing a sign-in session at the daemon's route", () => {
  const session = () => ({ setProxy: vi.fn(async () => undefined), closeAllConnections: vi.fn(async () => undefined) })

  it('asks netRoute, sets the proxy, and drops connections opened before', async () => {
    const ses = session()
    const request = vi.fn(async () => ({ socks: '127.0.0.1:39123' }))
    await expect(routeSignInSession(ses, request)).resolves.toBe('socks5://127.0.0.1:39123')
    expect(request).toHaveBeenCalledWith('netRoute')
    expect(ses.setProxy).toHaveBeenCalledWith({ proxyRules: 'socks5://127.0.0.1:39123', proxyBypassRules: '' })
    expect(ses.closeAllConnections).toHaveBeenCalled()
    expect(ses.setProxy.mock.invocationCallOrder[0]).toBeLessThan(ses.closeAllConnections.mock.invocationCallOrder[0])
  })

  it('throws, touching nothing, when Tor or the proxy has no route', async () => {
    const ses = session()
    const failing = vi.fn(async () => {
      throw new Error('starting Tor: bootstrap timed out')
    })
    await expect(routeSignInSession(ses, failing)).rejects.toThrow(/not opened.*bootstrap timed out/)
    await expect(routeSignInSession(ses, vi.fn(async () => ({})))).rejects.toThrow(/gave no address/)
    await expect(routeSignInSession(ses, vi.fn(async () => null))).rejects.toThrow(/gave no address/)
    await expect(routeSignInSession(ses, vi.fn(async () => ({ socks: 'nonsense' })))).rejects.toThrow(/gave no address/)
    expect(ses.setProxy).not.toHaveBeenCalled()
  })
})

describe('refusing unrouted Google Chat browser sign-in (D13)', () => {
  it('refuses when the add form asks for Tor', async () => {
    const request = vi.fn(async () => ({ tunnelAll: false }))
    expect(await googleChatSignInRefusal(request, undefined, { useTor: true })).toBe(GOOGLE_CHAT_ROUTED_REFUSAL)
    expect(request).not.toHaveBeenCalled()
  })

  it('refuses when re-signing in an existing routed account', async () => {
    const request = vi.fn(async (method: string) =>
      method === 'listAccounts' ? [{ id: 'googlechat:1', useTor: true }] : { tunnelAll: false }
    )
    expect(await googleChatSignInRefusal(request, 'googlechat:1')).toBe(GOOGLE_CHAT_ROUTED_REFUSAL)
  })

  it('refuses when tunnel-all is enabled even for a direct account', async () => {
    const request = vi.fn(async (method: string) =>
      method === 'listAccounts' ? [{ id: 'googlechat:1', useTor: false }] : { tunnelAll: true }
    )
    expect(await googleChatSignInRefusal(request, 'googlechat:1')).toBe(GOOGLE_CHAT_ROUTED_REFUSAL)
    expect(await googleChatSignInRefusal(request, undefined, { useTor: false })).toBe(GOOGLE_CHAT_ROUTED_REFUSAL)
  })

  it('allows direct sign-in when neither account nor tunnel-all is routed', async () => {
    const request = vi.fn(async (method: string) =>
      method === 'listAccounts' ? [{ id: 'googlechat:1', useTor: false }] : { tunnelAll: false }
    )
    expect(await googleChatSignInRefusal(request, 'googlechat:1')).toBeNull()
    expect(await googleChatSignInRefusal(request, undefined, { useTor: false })).toBeNull()
  })

  it('fails closed when the daemon cannot report network settings', async () => {
    const request = vi.fn(async () => null)
    await expect(googleChatSignInRefusal(request, undefined, { useTor: false })).rejects.toThrow(/did not say/)
  })
})
