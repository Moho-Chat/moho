import { describe, expect, it } from 'vitest'
import { isLoopbackUrl, StrictRouteGuard } from './strict-guard'

const OWN_PAGE = { file: '/app/renderer/index.html' }
const APP_PAGE = 'file:///app/renderer/index.html'
const guard = (): StrictRouteGuard => new StrictRouteGuard(OWN_PAGE)

describe('main-process direct HTTP(S) guard for strict accounts (C11)', () => {
  it('allows direct requests when no account is strictly routed', () => {
    const g = guard()
    g.setAccounts([{ id: 'discord:1', routeLevel: 'clearnet' }])
    g.setWindowAccount(1, 'discord:1')
    expect(g.shouldCancel({ url: 'https://cdn.example.com/a.png', pageUrl: APP_PAGE, webContentsId: 1 }, false)).toBe(false)
  })

  it('cancels direct HTTP(S) from an app window viewing a strict account', () => {
    const g = guard()
    g.setAccounts([
      { id: 'discord:strict', routeLevel: 'strict' },
      { id: 'discord:direct', routeLevel: 'clearnet' }
    ])
    g.setWindowAccount(1, 'discord:strict')
    expect(g.shouldCancel({ url: 'https://attacker.example/x.png', pageUrl: APP_PAGE, webContentsId: 1 }, false)).toBe(true)
    expect(g.shouldCancel({ url: 'http://attacker.example/x.png', pageUrl: APP_PAGE, webContentsId: 1 }, false)).toBe(true)
    // Switching the window to the direct account allows its direct loads again.
    g.setWindowAccount(1, 'discord:direct')
    expect(g.shouldCancel({ url: 'https://cdn.example.com/a.png', pageUrl: APP_PAGE, webContentsId: 1 }, false)).toBe(false)
  })

  it('fails closed when a strict account exists and the window has not reported an active account', () => {
    const g = guard()
    g.setAccounts([
      { id: 'matrix:@a:example.org', routeLevel: 'strict' },
      { id: 'irc:bob@irc.example.org', routeLevel: 'clearnet' }
    ])
    expect(g.shouldCancel({ url: 'https://attacker.example/x.png', pageUrl: APP_PAGE, webContentsId: 99 }, false)).toBe(true)
  })

  it('cancels all app-window direct HTTP(S) when every account is strict', () => {
    const g = guard()
    g.setAccounts([{ id: 'matrix:@a:example.org', routeLevel: 'strict' }])
    g.setWindowAccount(1, null)
    expect(g.shouldCancel({ url: 'https://attacker.example/x.png', pageUrl: APP_PAGE, webContentsId: 1 }, false)).toBe(true)
  })

  it('does not block when tunnel-all is on (defaultSession is already routed or refusing)', () => {
    const g = guard()
    g.setAccounts([{ id: 'matrix:@a:example.org', routeLevel: 'strict' }])
    g.setWindowAccount(1, 'matrix:@a:example.org')
    expect(g.shouldCancel({ url: 'https://cdn.example.com/a.png', pageUrl: APP_PAGE, webContentsId: 1 }, true)).toBe(false)
  })

  it('allows loopback dev requests and non-app pages (such as article window)', () => {
    const g = guard()
    g.setAccounts([{ id: 'matrix:@a:example.org', routeLevel: 'strict' }])
    g.setWindowAccount(1, 'matrix:@a:example.org')
    expect(isLoopbackUrl('http://localhost:5173/src/main.tsx')).toBe(true)
    expect(g.shouldCancel({ url: 'http://localhost:5173/src/main.tsx', pageUrl: APP_PAGE, webContentsId: 1 }, false)).toBe(false)
    expect(g.shouldCancel({ url: 'https://example.com/a.png', pageUrl: 'data:text/html;base64,PGh0bWw+', webContentsId: 2 }, false)).toBe(false)
  })

  it('applies immediate setAccountLevel upgrades to strict', () => {
    const g = guard()
    g.setAccounts([{ id: 'discord:1', routeLevel: 'service' }])
    g.setWindowAccount(1, 'discord:1')
    expect(g.shouldCancel({ url: 'https://attacker.example/x.png', pageUrl: APP_PAGE, webContentsId: 1 }, false)).toBe(false)
    g.setAccountLevel('discord:1', 'strict')
    expect(g.shouldCancel({ url: 'https://attacker.example/x.png', pageUrl: APP_PAGE, webContentsId: 1 }, false)).toBe(true)
  })
})
