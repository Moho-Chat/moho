import type { Session } from 'electron'

/**
 * How a sign-in window reaches the service, for an account routed over Tor or a proxy (#360).
 *
 * A sign-in window is Chromium, not the daemon, so the daemon's routing never reached it: an account set to
 * connect through Tor still signed in from the person's own address, and the form had to warn about it. The
 * daemon offers its route to the window as a SOCKS5 address - moho's own Tor through its relay on loopback, or the
 * proxy named in Settings → Tor - the same one strict media goes through (routed.ts). A routed sign-in points its
 * window's throwaway session there.
 *
 * Fails closed: with no route to give - Tor still starting and failing, a proxy not answering - the window does not
 * open at all, rather than opening directly.
 *
 * Chromium sends a hostname to a SOCKS5 proxy unresolved (it has no `socks5h://`; its `socks5://` already behaves
 * that way), so the lookup goes through the route too, and an onion address resolves at all.
 */

export type Request = (method: string, params?: Record<string, unknown>) => Promise<unknown>

/** What a form says about routing, as the IPC carries it. */
export interface RouteChoice {
  /** The new account's routing, sent on to the daemon. */
  useTor?: boolean
  /** Whether this window is routed, when that is not the same thing - re-signing in an account already routed. */
  routed?: boolean
}

/** A sign-in that goes through the daemon's route. */
export interface SignInRoute {
  routed: boolean
  request: Request
}

/** `host:port`, as the daemon answers it: a hostname or IPv4, or a bracketed IPv6, and a port. */
const SOCKS_RE = /^(?:\[[0-9a-f:.]+\]|[a-z0-9.-]+):(\d{1,5})$/i

/** Chromium's proxy settings for the daemon's SOCKS5 address, or null for one that is not an address. */
export function proxyConfigFor(socks: unknown): { proxyRules: string; proxyBypassRules: string } | null {
  if (typeof socks !== 'string') return null
  const addr = socks.trim()
  const m = SOCKS_RE.exec(addr)
  if (!m) return null
  const port = Number(m[1])
  if (port < 1 || port > 65535) return null
  // Nothing bypasses it. Chromium leaves loopback out of a proxy by default, which is left as it is: a sign-in
  // page has no business on this machine, and the relay itself is on loopback.
  return { proxyRules: `socks5://${addr}`, proxyBypassRules: '' }
}

/**
 * Whether a sign-in window goes through the route.
 *
 * The form's word when it gave one; otherwise, for an account that already exists, the account's own setting, asked
 * of the daemon. Asking failing is an error rather than a guess, because guessing "direct" for an account on Tor is
 * the very leak this closes.
 */
export async function signInRouted(request: Request, accountId: string | undefined, choice?: RouteChoice): Promise<boolean> {
  if (typeof choice?.routed === 'boolean') return choice.routed
  if (typeof choice?.useTor === 'boolean') return choice.useTor
  if (!accountId) return false
  const list = (await request('listAccounts', {})) as Array<{ id?: string; useTor?: boolean }> | null
  return !!list?.find((a) => a?.id === accountId)?.useTor
}

export const GOOGLE_CHAT_ROUTED_REFUSAL =
  'Google Chat signs in through your web browser, which moho cannot send through Tor or a proxy. Turn off routing for this account or tunnel-all to sign in.'

/**
 * Returns a plain refusal reason when a Google Chat browser sign-in would
 * bypass Tor or the proxy (either the account/form is routed or tunnel-all is
 * on), or null when a direct sign-in is allowed. Fails closed if the daemon
 * cannot say how moho connects (D13).
 */
export async function googleChatSignInRefusal(
  request: Request,
  accountId: string | undefined,
  choice?: RouteChoice
): Promise<string | null> {
  const routed = await signInRouted(request, accountId, choice)
  if (routed) return GOOGLE_CHAT_ROUTED_REFUSAL
  const net = (await request('getNetSettings', {})) as { tunnelAll?: unknown } | null
  if (!net || typeof net !== 'object' || typeof net.tunnelAll !== 'boolean') {
    throw new Error('the daemon did not say how moho connects')
  }
  return net.tunnelAll ? GOOGLE_CHAT_ROUTED_REFUSAL : null
}

/**
 * Points a sign-in window's session at the daemon's route. Throws when there is none, and the window must not open.
 */
export async function routeSignInSession(ses: Pick<Session, 'setProxy' | 'closeAllConnections'>, request: Request): Promise<string> {
  let answer: { socks?: unknown } | null
  try {
    answer = (await request('netRoute')) as { socks?: unknown } | null
  } catch (e) {
    throw new Error(`The sign-in window was not opened, because it could not go through Tor or the proxy: ${(e as Error).message}`)
  }
  const config = proxyConfigFor(answer?.socks)
  if (!config) throw new Error('The sign-in window was not opened, because Tor or the proxy gave no address to go through')
  await ses.setProxy(config)
  // Nothing opened before this may go on as it was.
  await ses.closeAllConnections()
  return config.proxyRules
}
