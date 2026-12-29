import { isOwnPage, OWN_PAGE, type OwnPage } from './own-page'

/**
 * Main-process fail-closed guard for direct HTTP(S) requests from app windows
 * when strict per-account routing is in use (issue 372, C11).
 *
 * Strictly routed accounts rewrite every remote URL in the renderer to
 * `moho-routed://`, which fetches through the daemon's Tor/SOCKS5 route.
 * If any component misses that rewrite (or an attacker triggers a stray
 * `https://` load while a strict account is open), this guard cancels the
 * direct HTTP(S) request in `session.defaultSession` before it leaves the
 * machine.
 *
 * Legitimate direct loads stay untouched:
 * - Separate-partition sessions (sign-in windows, Twitch integrity, Google
 *   Meet) never hit `session.defaultSession`.
 * - The article window loads a `data:` URL (not an app page) with no remote
 *   requests.
 * - Loopback (`localhost`, `127.0.0.1`, `[::1]`) is allowed for dev mode.
 * - When `tunnelAll` is on, `session.defaultSession` itself is proxied through
 *   Tor/SOCKS5 (or held at the refusing proxy), so requests there are already
 *   routed.
 * - When a window is viewing a non-strict account (and tunnel-all is off),
 *   direct images, HLS streams, and embedded players keep working.
 */

export interface AccountRouteSummary {
  id?: unknown
  routeLevel?: unknown
}

export interface RequestCheckInput {
  url: string
  /** The URL of the top-level page making (or embedding) the request. */
  pageUrl: string
  /** Electron WebContents id of the requester, if known. */
  webContentsId?: number
}

export function isLoopbackUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const h = u.hostname.toLowerCase()
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]'
  } catch {
    return false
  }
}

export function isHttpUrl(raw: string): boolean {
  return /^https?:\/\//i.test(raw)
}

export class StrictRouteGuard {
  private strictAccounts = new Set<string>()
  private hasNonStrict = false
  private accountsKnown = false
  private windowAccount = new Map<number, string | null>()
  private readonly ownPage: OwnPage

  constructor(ownPage: OwnPage = OWN_PAGE) {
    this.ownPage = ownPage
  }

  /** Updates the authoritative set of strict accounts from daemon `listAccounts`. */
  setAccounts(list: AccountRouteSummary[]): void {
    const next = new Set<string>()
    let nonStrict = false
    for (const a of list) {
      if (typeof a?.id !== 'string' || !a.id) continue
      if (a.routeLevel === 'strict') next.add(a.id)
      else nonStrict = true
    }
    this.strictAccounts = next
    this.hasNonStrict = nonStrict
    this.accountsKnown = true
  }

  /** Applies an immediate per-account route change before the next `listAccounts` refresh. */
  setAccountLevel(accountId: string, level: string): void {
    if (!accountId) return
    if (level === 'strict') {
      this.strictAccounts.add(accountId)
    } else {
      this.strictAccounts.delete(accountId)
      this.hasNonStrict = true
    }
  }

  /** Records which account an app window is currently displaying. */
  setWindowAccount(webContentsId: number, accountId: string | null): void {
    this.windowAccount.set(webContentsId, accountId || null)
  }

  /** The account a window is showing, when it is showing one. */
  accountOf(webContentsId: number): string | undefined {
    return this.windowAccount.get(webContentsId) ?? undefined
  }

  /** Forgets a closed app window. */
  forgetWindow(webContentsId: number): void {
    this.windowAccount.delete(webContentsId)
  }

  /** Whether the given app window is currently subject to strict routing (when tunnel-all is off). */
  isWindowStrict(webContentsId: number | undefined, tunnelAll: boolean): boolean {
    if (tunnelAll) return false
    if (this.strictAccounts.size === 0) return false
    if (!this.hasNonStrict && this.accountsKnown) return true
    if (webContentsId === undefined) return true
    if (!this.windowAccount.has(webContentsId)) return true
    const active = this.windowAccount.get(webContentsId)
    if (!active) return false
    return this.strictAccounts.has(active)
  }

  /** Whether a direct HTTP(S) request on `session.defaultSession` must be cancelled. */
  shouldCancel(req: RequestCheckInput, tunnelAll: boolean): boolean {
    if (!isHttpUrl(req.url)) return false
    if (isLoopbackUrl(req.url)) return false
    if (tunnelAll) return false
    if (!isOwnPage(req.pageUrl, this.ownPage)) return false
    return this.isWindowStrict(req.webContentsId, tunnelAll)
  }
}
