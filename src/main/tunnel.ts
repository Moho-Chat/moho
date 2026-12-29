import { session, webContents, type Session } from 'electron'
import { log } from './log'
import { releaseSpelling } from './spelling'

/**
 * The window's own traffic, through Tor or the SOCKS5 proxy, when the daemon
 * is set to tunnel everything.
 *
 * Everything the window fetches for itself - the HEAD request that decides
 * whether a link is a picture, link previews, every image and video it shows -
 * is Chromium's, not the daemon's, so the daemon's routing cannot reach it.
 * Chromium can be pointed at a SOCKS5 proxy, though, and the daemon offers one:
 * moho's own Tor through a relay on loopback, or the proxy somebody named. So
 * this asks the daemon where that is and points every session at it.
 *
 * Fails closed. When everything should be tunnelled and the daemon has no
 * address to give - Tor still starting, a proxy not answering - the sessions
 * are pointed at a port that refuses, so the window loads nothing rather than
 * loading it directly. Calls are held to the same rule: WebRTC may not use UDP
 * that does not go through the proxy, which in practice means no calls, since
 * neither Tor nor SOCKS5 carries UDP.
 */

/**
 * Fails closed at startup and whenever tunnel-all is turned on (C9): every
 * session starts pointed at the refusing proxy until the daemon answers with
 * the current setting, and stays refusing while Tor or the proxy starts.
 */
export const REFUSING = 'socks5://127.0.0.1:9'

let tunnelled = true
let rules: string | null = REFUSING
let generation = 0
const extraSessions = new Set<Session>()

type Request = (method: string, params?: Record<string, unknown>) => Promise<unknown>

/** Whether the default session is currently tunnelled (or held closed awaiting tunnel-all). */
export function isTunnelled(): boolean {
  return tunnelled
}

/** Test helper to restore initial fail-closed module state between tests. */
export function _resetTunnelForTest(): void {
  tunnelled = true
  rules = REFUSING
  generation = 0
  extraSessions.clear()
}

async function applyAll(): Promise<void> {
  await Promise.all([session.defaultSession, ...extraSessions].map(routeOne))
  // A dictionary is only fetched once there is a way for it to go.
  if (rules !== REFUSING) releaseSpelling()
  for (const contents of webContents.getAllWebContents()) applyPolicy(contents)
}

/**
 * Holds every session closed (refusing proxy + no non-proxied UDP).
 * Called before the main window loads and the moment tunnel-all is turned on.
 */
export async function holdTunnelClosed(): Promise<void> {
  generation += 1
  tunnelled = true
  rules = REFUSING
  await applyAll()
}

/**
 * Asks the daemon for the tunnel setting and applies it to every session.
 *
 * Resolves as soon as the immediate mode is applied: direct right away when
 * tunnel-all is off (no extra wait at startup), or refusing when tunnel-all is
 * on while `netTunnel` waits for Tor or the proxy to become ready in the
 * background.
 */
export async function applyTunnel(request: Request): Promise<void> {
  const myGen = ++generation
  let settings: { tunnelAll?: unknown } | null
  try {
    settings = (await request('getNetSettings', {})) as { tunnelAll?: unknown } | null
  } catch (e) {
    // Fail closed: keep whatever closed/routed rule is already in force.
    log.warn(`tunnel: could not ask the daemon: ${(e as Error).message}`)
    return
  }
  if (myGen !== generation) return
  if (!settings || typeof settings !== 'object' || typeof settings.tunnelAll !== 'boolean') {
    log.warn('tunnel: daemon gave no tunnelAll setting, holding closed')
    return
  }
  if (!settings.tunnelAll) {
    tunnelled = false
    rules = null
    log.info('tunnel: direct')
    await applyAll()
    return
  }
  // Tunnel-all is on: hold every session closed before awaiting Tor/proxy bootstrap.
  tunnelled = true
  rules = REFUSING
  await applyAll()
  void finishTunnelRoute(myGen, request)
}

async function finishTunnelRoute(myGen: number, request: Request): Promise<void> {
  let answer: { tunnelAll?: boolean; socks?: string | null; error?: string }
  try {
    answer = (await request('netTunnel', {})) as typeof answer
  } catch (e) {
    log.warn(`tunnel: could not get tunnel route: ${(e as Error).message}`)
    return
  }
  if (myGen !== generation) return
  tunnelled = !!answer.tunnelAll
  rules = tunnelled ? (answer.socks ? `socks5://${answer.socks}` : REFUSING) : null
  if (tunnelled && !answer.socks) log.warn(`tunnel: no route yet, holding the window offline: ${answer.error ?? ''}`)
  else log.info(`tunnel: ${tunnelled ? `everything through ${answer.socks}` : 'direct'}`)
  await applyAll()
}

/** Routes a session made later - a sign-in window's partition. */
export async function routeSession(ses: Session): Promise<void> {
  extraSessions.add(ses)
  await routeOne(ses)
}

/** Pages routed on their own - a sign-in window for an account on Tor - whatever the window as a whole does. */
const routedContents = new WeakSet<Electron.WebContents>()

/** Holds a page to the routed WebRTC rule for as long as it lives, tunnelled or not (#360). */
export function pinRouted(contents: Electron.WebContents): void {
  routedContents.add(contents)
  applyPolicy(contents)
}

/** The WebRTC rule for a page, as things stand. */
export function applyPolicy(contents: Electron.WebContents): void {
  try {
    contents.setWebRTCIPHandlingPolicy(tunnelled || routedContents.has(contents) ? 'disable_non_proxied_udp' : 'default')
  } catch {
    // A page already gone.
  }
}

async function routeOne(ses: Session): Promise<void> {
  try {
    await ses.setProxy(rules ? { proxyRules: rules } : { mode: 'direct' })
    // Connections opened before the change would otherwise go on as they were.
    await ses.closeAllConnections()
  } catch (e) {
    log.warn(`tunnel: could not route a session: ${(e as Error).message}`)
  }
}
