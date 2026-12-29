import { beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  const makeSession = () => ({
    setProxy: vi.fn(async () => undefined),
    closeAllConnections: vi.fn(async () => undefined)
  })
  const defaultSession = makeSession()
  const pages: Array<{ setWebRTCIPHandlingPolicy: ReturnType<typeof vi.fn> }> = []
  return {
    makeSession,
    defaultSession,
    pages,
    session: { defaultSession },
    webContents: { getAllWebContents: () => pages }
  }
})

vi.mock('electron', () => ({
  session: electron.session,
  webContents: electron.webContents
}))

const spelling = vi.hoisted(() => ({ releaseSpelling: vi.fn() }))
vi.mock('./spelling', () => spelling)

vi.mock('./log', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { _resetTunnelForTest, applyPolicy, applyTunnel, holdTunnelClosed, REFUSING, routeSession } from './tunnel'

describe('tunnel fail-closed startup and toggle (C9)', () => {
  beforeEach(() => {
    _resetTunnelForTest()
    electron.defaultSession.setProxy.mockClear()
    electron.defaultSession.closeAllConnections.mockClear()
    spelling.releaseSpelling.mockClear()
    electron.pages.length = 0
  })

  it('starts refusing on any session created before the first daemon answer', async () => {
    const extra = electron.makeSession()
    const page = { setWebRTCIPHandlingPolicy: vi.fn() }
    electron.pages.push(page)

    await routeSession(extra as never)
    applyPolicy(page as never)

    expect(extra.setProxy).toHaveBeenCalledWith({ proxyRules: REFUSING })
    expect(extra.closeAllConnections).toHaveBeenCalled()
    expect(page.setWebRTCIPHandlingPolicy).toHaveBeenCalledWith('disable_non_proxied_udp')
  })

  it('switches immediately to direct without awaiting netTunnel when tunnel-all is off', async () => {
    await holdTunnelClosed()
    electron.defaultSession.setProxy.mockClear()

    const request = vi.fn(async (method: string) => {
      if (method === 'getNetSettings') return { tunnelAll: false }
      throw new Error(`unexpected ${method}`)
    })

    await applyTunnel(request)
    expect(request).toHaveBeenCalledWith('getNetSettings', {})
    expect(request).not.toHaveBeenCalledWith('netTunnel', expect.anything())
    expect(electron.defaultSession.setProxy).toHaveBeenCalledWith({ mode: 'direct' })
  })

  it('holds sessions refusing while Tor bootstraps and applies SOCKS once netTunnel answers', async () => {
    const extra = electron.makeSession()
    await routeSession(extra as never)
    electron.defaultSession.setProxy.mockClear()
    extra.setProxy.mockClear()

    let resolveRoute!: (v: unknown) => void
    const netTunnelPending = new Promise((r) => {
      resolveRoute = r
    })
    const request = vi.fn(async (method: string) => {
      if (method === 'getNetSettings') return { tunnelAll: true }
      if (method === 'netTunnel') return await netTunnelPending
      return null
    })

    // applyTunnel resolves once REFUSING is enforced, without waiting for Tor.
    await applyTunnel(request)
    expect(electron.defaultSession.setProxy).toHaveBeenLastCalledWith({ proxyRules: REFUSING })
    expect(extra.setProxy).toHaveBeenLastCalledWith({ proxyRules: REFUSING })

    resolveRoute({ tunnelAll: true, socks: '127.0.0.1:41234' })
    await vi.waitFor(() => {
      expect(electron.defaultSession.setProxy).toHaveBeenLastCalledWith({ proxyRules: 'socks5://127.0.0.1:41234' })
      expect(extra.setProxy).toHaveBeenLastCalledWith({ proxyRules: 'socks5://127.0.0.1:41234' })
    })
  })

  it('ignores a stale netTunnel answer if tunnel-all was turned off while it waited', async () => {
    let resolveRoute!: (v: unknown) => void
    const pending = new Promise((r) => {
      resolveRoute = r
    })
    await applyTunnel(async (method) => (method === 'getNetSettings' ? { tunnelAll: true } : await pending))
    await applyTunnel(async () => ({ tunnelAll: false }))
    expect(electron.defaultSession.setProxy).toHaveBeenLastCalledWith({ mode: 'direct' })

    resolveRoute({ tunnelAll: true, socks: '127.0.0.1:9050' })
    await new Promise((r) => setTimeout(r, 10))
    expect(electron.defaultSession.setProxy).toHaveBeenLastCalledWith({ mode: 'direct' })
  })

  it('stays closed when the daemon cannot report network settings', async () => {
    await holdTunnelClosed()
    electron.defaultSession.setProxy.mockClear()
    await applyTunnel(async () => {
      throw new Error('daemon offline')
    })
    expect(electron.defaultSession.setProxy).not.toHaveBeenCalledWith({ mode: 'direct' })
  })

  it('lets a spelling dictionary be fetched only once a route is open', async () => {
    await holdTunnelClosed()
    let resolveRoute!: (v: unknown) => void
    const pending = new Promise((r) => {
      resolveRoute = r
    })
    await applyTunnel(async (method) => (method === 'getNetSettings' ? { tunnelAll: true } : await pending))
    expect(spelling.releaseSpelling).not.toHaveBeenCalled()

    resolveRoute({ tunnelAll: true, socks: '127.0.0.1:41234' })
    await vi.waitFor(() => expect(spelling.releaseSpelling).toHaveBeenCalled())
    // The proxy first.
    expect(electron.defaultSession.setProxy).toHaveBeenLastCalledWith({ proxyRules: 'socks5://127.0.0.1:41234' })
    expect(electron.defaultSession.setProxy.mock.invocationCallOrder.at(-1)).toBeLessThan(spelling.releaseSpelling.mock.invocationCallOrder[0])
  })

  it('or at once when nothing is tunnelled', async () => {
    await holdTunnelClosed()
    await applyTunnel(async () => ({ tunnelAll: false }))
    expect(spelling.releaseSpelling).toHaveBeenCalled()
  })
})
