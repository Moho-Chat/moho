import { ROUTE_KEPT } from '../shared/routing'
import { quoted, type Question } from './ask'

/**
 * Asking before the window loosens how moho reaches the network (C5).
 *
 * The window renders what strangers send. Tor and the proxy are there to keep
 * a person's address from exactly those people, so the window alone does not
 * get to take them away: main asks, in a dialog the window can neither draw
 * over nor answer. Tightening is never asked about.
 *
 * Fails closed: what cannot be read cannot be compared, and is refused.
 */

type Params = Record<string, unknown>
export type Request = (method: string, params?: Params) => Promise<unknown>

interface Net {
  torMode: 'embedded' | 'proxy'
  proxy: string
  tunnelAll: boolean
}

interface AccountRow {
  id?: unknown
  displayName?: unknown
  service?: unknown
  useTor?: unknown
  routeLevel?: unknown
}

type Level = 'clearnet' | 'service' | 'strict'
const RANK: Readonly<Record<Level, number>> = { clearnet: 0, service: 1, strict: 2 }

/** What a call comes to: nothing to ask, or a question, and the call as it is then sent. */
export interface Verdict {
  question: { message: string; detail: string; yes: string } | null
  params: Params
}

const netOf = (raw: unknown): Net => {
  const s = raw as { torMode?: unknown; proxy?: unknown; tunnelAll?: unknown } | null
  if (!s || typeof s !== 'object' || typeof s.tunnelAll !== 'boolean') throw new Error('the daemon did not say how moho connects now')
  return { torMode: s.torMode === 'proxy' ? 'proxy' : 'embedded', proxy: typeof s.proxy === 'string' ? s.proxy.trim() : '', tunnelAll: s.tunnelAll }
}

const levelOf = (a: AccountRow): Level =>
  a.routeLevel === 'strict' || a.routeLevel === 'service' || a.routeLevel === 'clearnet' ? a.routeLevel : a.useTor === true ? 'service' : 'clearnet'

const nameOf = (a: AccountRow): string => {
  const id = String(a.id ?? '')
  const shown = typeof a.displayName === 'string' && a.displayName.trim() ? a.displayName : ''
  // Both, as anyone can be called anything: the id says which account it really is.
  return shown && shown !== id ? `${quoted(shown, 40)} (${quoted(id)})` : quoted(id)
}

/** A proxy as the question shows it, without the password one may carry. */
export function shownProxy(proxy: string): string {
  return quoted(proxy.replace(/^([a-z0-9+.-]+:\/\/)?[^/]*@/i, '$1'), 90) || 'no address'
}

async function accounts(ask: Request): Promise<AccountRow[]> {
  const list = await ask('listAccounts', {})
  if (!Array.isArray(list)) throw new Error('the daemon did not say which accounts there are')
  return list as AccountRow[]
}

/** Text or nothing. The daemon reads anything else as nothing, and a question must be about what the daemon will do. */
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

/** A fingerprint however it was written: with colons, spaces, capitals. */
const bare = (pin: string | undefined): string => (pin ?? '').replace(/[^0-9a-f]/gi, '').toLowerCase()

const LOWERED: Readonly<Record<Level, string>> = {
  clearnet: 'It will connect from your own address, and the service and the people on it can see that address.',
  service: 'It stays on Tor or the proxy, but pictures, video and link previews in its conversations will load from your own address.',
  strict: ''
}

async function lowering(ask: Request, id: string | undefined, level: Level, params: Params): Promise<Verdict> {
  const account = (await accounts(ask)).find((a) => a?.id === id)
  // No such account: the daemon says so itself.
  if (!account || RANK[level] >= RANK[levelOf(account)]) return { question: null, params }
  return {
    params,
    question: {
      message: level === 'clearnet' ? 'Take this account off Tor or the proxy?' : 'Load this account’s pictures and links directly?',
      detail: `${nameOf(account)}\n\n${LOWERED[level]}`,
      yes: level === 'clearnet' ? 'Connect directly' : 'Load directly'
    }
  }
}

async function network(ask: Request, p: Params): Promise<Verdict> {
  const now = netOf(await ask('getNetSettings', {}))
  const mode = text(p.torMode)
  const next: Net = {
    torMode: mode === undefined ? now.torMode : mode === 'proxy' ? 'proxy' : 'embedded',
    proxy: text(p.proxy)?.trim() ?? now.proxy,
    tunnelAll: typeof p.tunnelAll === 'boolean' ? p.tunnelAll : now.tunnelAll
  }
  // Sent whole, so that what is changed is what was compared here.
  const params: Params = { torMode: next.torMode, proxy: next.proxy, tunnelAll: next.tunnelAll }
  const through = (n: Net): string => (n.torMode === 'proxy' ? `the proxy at ${shownProxy(n.proxy)}` : 'moho’s own Tor')
  const lines: string[] = []
  const off = now.tunnelAll && !next.tunnelAll
  if (off) lines.push('Accounts that are not on Tor themselves, and pictures, link previews and uploads, will go out from your own address.')
  const moved = next.torMode !== now.torMode || (next.torMode === 'proxy' && next.proxy !== now.proxy)
  if (moved) {
    lines.push(`Now: ${through(now)}\nNew: ${through(next)}`)
    if (next.torMode === 'proxy') lines.push('Whoever runs that proxy can see your address and where moho connects.')
  }
  if (!lines.length) return { question: null, params }
  return {
    params,
    question: {
      message: off ? 'Stop sending all of moho’s traffic through Tor or the proxy?' : 'Change what moho connects through?',
      detail: lines.join('\n\n'),
      yes: off ? 'Stop' : 'Change'
    }
  }
}

/** What a call of the window's would loosen. Null for the calls that have nothing to do with routing. */
export async function routeVerdict(method: string, params: unknown, ask: Request): Promise<Verdict | null> {
  const p: Params = params && typeof params === 'object' && !Array.isArray(params) ? (params as Params) : {}
  switch (method) {
    case 'setNetSettings':
      return network(ask, p)
    case 'setAccountRoute': {
      const level = text(p.level) ?? 'clearnet'
      if (!Object.hasOwn(RANK, level)) return { question: null, params: p }
      return lowering(ask, text(p.accountId), level as Level, { accountId: p.accountId, level })
    }
    case 'setAccountRouted': {
      const enabled = p.enabled === true
      // The daemon's switch has two positions: "on" takes a strict account down to the middle one.
      return lowering(ask, text(p.accountId), enabled ? 'service' : 'clearnet', { accountId: p.accountId, enabled })
    }
    case 'addSneedChatAccount': {
      // Signing in again to an account that is there replaces its routing with the form's.
      const useTor = p.useTor === true
      const id = `sneedchat:${(text(p.username) ?? '').trim()}`
      return lowering(ask, id, useTor ? 'strict' : 'clearnet', { ...p, useTor })
    }
    case 'editXmppAccount': {
      // The same trust by another way: a pinned fingerprint or an authority of one's own, among an account's settings.
      const pin = bare(text(p.pinSha256))
      const ca = (text(p.caPem) ?? '').trim()
      if (!pin && !ca) return { question: null, params: p }
      const now = (await ask('getXmppSettings', { accountId: p.accountId })) as { pinSha256?: unknown; caPem?: unknown } | null
      if (!now || typeof now !== 'object') throw new Error('the daemon did not say what this account trusts')
      const newPin = !!pin && pin !== bare(text(now.pinSha256))
      const newCa = !!ca && ca !== (text(now.caPem) ?? '').trim()
      if (!newPin && !newCa) return { question: null, params: p }
      const account = (await accounts(ask)).find((a) => a?.id === p.accountId)
      return {
        params: p,
        question: {
          message: newPin ? 'Trust this server certificate?' : 'Trust this certificate authority?',
          detail: `${nameOf(account ?? { id: p.accountId })}\n\n${newPin ? `Fingerprint: ${quoted(p.pinSha256, 100)}\n\n` : ''}${newCa ? 'Any server with a certificate from the authority in these settings will be believed.\n\n' : ''}Go on only if this comes from whoever runs the server: otherwise somebody in between could read this account’s password and messages.`,
          yes: 'Trust it'
        }
      }
    }
    case 'trustXmppCertificate': {
      const account = (await accounts(ask)).find((a) => a?.id === p.accountId)
      if (!account) return { question: null, params: p }
      return {
        params: { accountId: p.accountId, sha256: p.sha256 },
        question: {
          message: 'Trust this server’s certificate?',
          detail: `${nameOf(account)}\n\nFingerprint: ${quoted(p.sha256, 100)}\n\nmoho could not tell that this is the real server. Trust it only if this is the fingerprint the server publishes: otherwise somebody in between could read this account’s password and messages.`,
          yes: 'Trust it'
        }
      }
    }
    default:
      return null
  }
}

export type Outcome = { params: unknown } | { refused: string }

/** Puts the questions, one at a time. */
export class RouteGuard {
  private open = false

  constructor(private readonly ask: Request) {}

  /** The call as it may be sent, or why it may not. `person` puts the question and answers with the button pressed. */
  async check(method: string, params: unknown, person: (question: Question) => Promise<number>): Promise<Outcome> {
    let verdict: Verdict | null
    try {
      verdict = await routeVerdict(method, params, this.ask)
    } catch (e) {
      return { refused: `Nothing was changed, because moho could not tell how it connects now: ${(e as Error).message}` }
    }
    if (!verdict) return { params }
    if (!verdict.question) return { params: verdict.params }
    // A window that asks over and over does not get to stack dialogs until one is pressed by mistake.
    if (this.open) return { refused: 'Answer the question that is already open first' }
    this.open = true
    try {
      const { yes, ...question } = verdict.question
      if ((await person({ ...question, buttons: ['Cancel', yes], safe: 0 })) !== 1) return { refused: ROUTE_KEPT }
      // The answer is to what was on the screen. If things moved meanwhile, it is not an answer to this.
      const again = await routeVerdict(method, params, this.ask)
      if (JSON.stringify(again) !== JSON.stringify(verdict)) return { refused: 'Nothing was changed, because the settings changed while you were asked. Try again.' }
      return { params: verdict.params }
    } catch (e) {
      return { refused: `Nothing was changed: ${(e as Error).message}` }
    } finally {
      this.open = false
    }
  }
}
