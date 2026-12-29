import { net, session } from 'electron'
import { accountServers, isAccountServer, type AccountServer } from './address-guard'
import { startCheckedSocks } from './checked-socks'
import { log } from './log'
import { SCHEME } from './media-protocol'
import { ROUTED_SCHEME, routedFetch } from './routed'

/**
 * How main fetches a link that came from a conversation (C7): a picture to save or copy, a page asked which picture it
 * shows, a face for a notification.
 *
 * Two things hold for all of them. The request goes the way the account it belongs to is held to: through Tor or the
 * proxy where everything is, or where that account is strict. And it never reaches this computer or the network it is
 * on, wherever the name or a redirect leads, unless that is a server one of the person's own accounts is on.
 *
 * Fails closed: when the daemon cannot say how the account connects, nothing is fetched.
 */

type Request = (method: string, params?: Record<string, unknown>) => Promise<unknown>

const PARTITION = 'moho-checked'
export const NOT_FETCHED = 'moho does not fetch from this computer or the network it is on'

let ask: Request | null = null
let servers: readonly AccountServer[] = []
let ready: Promise<Electron.Session> | null = null

export function installGuardedFetch(request: Request): void {
  ask = request
}

/** The session main fetches directly with: in memory, no cookies, and every connection of it checked. */
function direct(): Promise<Electron.Session> {
  ready ??= (async () => {
    const socks = await startCheckedSocks((host, port) => isAccountServer(host, port, servers))
    const ses = session.fromPartition(PARTITION)
    // Nothing is written in it, and Chromium fetches a dictionary for each session that might be.
    ses.setSpellCheckerLanguages([])
    await ses.setProxy({ proxyRules: `socks5://127.0.0.1:${socks.port}`, proxyBypassRules: '<-loopback>' })
    return ses
  })()
  ready.catch(() => (ready = null))
  return ready
}

/** Where a source leads and whether the window had it go through the route already. */
export function targetOf(source: string): { url: string; routed: boolean } {
  let url: URL
  try {
    url = new URL(source)
  } catch {
    throw new Error('unsupported link')
  }
  let routed = false
  if (url.protocol === `${ROUTED_SCHEME}:`) {
    routed = true
    try {
      url = new URL(url.searchParams.get('u') ?? '')
    } catch {
      throw new Error('unsupported link')
    }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('unsupported link')
  return { url: url.href, routed }
}

/**
 * Whether a request goes through the route: where everything does, where its window is held to it (strict-guard.ts), or
 * where its account is. With no account to go by, it is held to the strictest there is.
 */
export async function heldToRoute(request: Request, accountId?: string, windowStrict?: boolean): Promise<boolean> {
  const net = (await request('getNetSettings', {})) as { tunnelAll?: unknown } | null
  if (typeof net?.tunnelAll !== 'boolean') throw new Error('the daemon did not say how moho connects')
  if (net.tunnelAll || windowStrict) return true
  const accounts = (await request('listAccounts', {})) as { id?: string; routeLevel?: string }[] | null
  if (!Array.isArray(accounts)) throw new Error('the daemon did not say how this account connects')
  const own = accountId ? accounts.find((a) => a?.id === accountId) : undefined
  return own ? own.routeLevel === 'strict' : accounts.some((a) => a?.routeLevel === 'strict')
}

/** Fetches one link for main. Throws in words that can be shown. */
export async function guardedFetch(source: string, options: { accountId?: string; windowStrict?: boolean; signal?: AbortSignal } = {}): Promise<Response> {
  // moho's own scheme names files on this disk and checks them itself; nothing leaves the machine.
  if (source.startsWith(`${SCHEME}://`)) return net.fetch(source, { signal: options.signal })
  const target = targetOf(source)
  if (!ask) throw new Error('not ready')
  const request = ask
  let routed: boolean
  try {
    routed = target.routed || (await heldToRoute(request, options.accountId, options.windowStrict))
  } catch (e) {
    throw new Error(`not fetched, as moho could not tell how to connect: ${(e as Error).message}`)
  }
  servers = await accountServers(request)
  try {
    if (routed) return await routedFetch(target.url, { signal: options.signal }, servers)
    return await (await direct()).fetch(target.url, { signal: options.signal, credentials: 'omit', redirect: 'follow' })
  } catch (e) {
    const why = (e as Error).message
    // What the checked server's "not allowed" and a request stopped on the route are to Chromium.
    if (/ERR_SOCKS_CONNECTION_FAILED|ERR_BLOCKED_BY_CLIENT/.test(why)) {
      log.warn('fetch: refused an address on this computer or its network')
      throw new Error(NOT_FETCHED)
    }
    throw e
  }
}
