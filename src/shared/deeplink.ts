/**
 * Links that name a place to chat, as a browser hands them over.
 *
 * `irc://irc.coreirc.net/elitewarez` is the shape people paste on forums and
 * put behind "join us on IRC" buttons, and it has meant the same thing since
 * long before this client existed: a host, optionally a port, and optionally a
 * channel to join once connected.
 *
 * Shared between the main process and the renderer rather than living in
 * either. Main needs to recognise one to know an argument is a link at all;
 * the renderer needs to take it apart. Two readings of the same string that
 * could drift apart is how a link opens the wrong network.
 */

export interface IrcLink {
  service: 'irc'
  host: string
  port?: number
  tls: boolean
  /** Channels to join, `#` included, in the order they were listed. */
  channels: string[]
}

/** A Kick channel, named by the handle in a kick.com link. */
export interface KickLink {
  service: 'kick'
  handle: string
}

/**
 * A link to a Telegram chat or a post in one, as a `tg://` link (what the "View in Telegram" button on a web preview
 * opens) or a t.me address in a message. The daemon reads it: this only recognises one, and passes it on whole.
 */
export interface TelegramLink {
  service: 'telegram'
  url: string
}

/** An invitation to a Stoat server: its link in a message, which joins it where the account has one. */
export interface StoatInvite {
  service: 'stoat'
  code: string
  url: string
}

/**
 * An `xmpp:` URI (XEP-0147): `xmpp:room@conference.example.org?join`, `xmpp:friend@example.org?roster;name=Friend`,
 * `xmpp:friend@example.org?message;body=hello`, `xmpp:example.org?register;preauth=TOKEN` (an invitation to make an account).
 * What to do is the query's first word; the rest are its `;`-separated parameters.
 */
export interface XmppLink {
  service: 'xmpp'
  /** The address: a person, a room, or (for `register`) a server. */
  jid: string
  action: 'message' | 'join' | 'roster' | 'subscribe' | 'register'
  params: Record<string, string>
}

/**
 * A Signal group's link (`https://signal.group/#…`): its key and password are in the part after the `#`. Or, with
 * `call`, a call link (`https://signal.link/call/#key=…`), whose room key is after the `#`.
 */
export interface SignalGroupLink {
  service: 'signal'
  url: string
  call?: boolean
}

/** A link to a Google Chat Space, DM, or message (`chat.google.com/room/…`, `chat.google.com/u/0/app/chat/…`, etc.). */
export interface GoogleChatLink {
  service: 'googlechat'
  kind: 'space' | 'dm' | 'chat'
  id: string
  messageId?: string
  url: string
}

/** A Google Meet / Huddle call link (`https://meet.google.com/xxx-yyyy-zzz` or `lookup/…`). */
export interface GoogleMeetLink {
  service: 'googlemeet'
  code: string
  url: string
}

/** Whether a string is a Google Chat Space, DM, or message link. */
export function parseGoogleChatLink(value: string): GoogleChatLink | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (!/^https?:$/.test(url.protocol)) return null
  const host = url.hostname.replace(/^www\./, '').toLowerCase()
  const validId = (s: string | undefined): s is string => !!s && /^[A-Za-z0-9_-]{4,128}$/.test(s)

  if (host === 'chat.google.com') {
    const parts = url.pathname.split('/').filter(Boolean)
    // Strip optional /u/<index>
    const p = parts[0] === 'u' && /^\d+$/.test(parts[1] ?? '') ? parts.slice(2) : parts
    if (p[0] === 'room' && validId(p[1])) {
      return { service: 'googlechat', kind: 'space', id: p[1], messageId: validId(p[2]) ? p[2] : undefined, url: value.trim() }
    }
    if (p[0] === 'dm' && validId(p[1])) {
      return { service: 'googlechat', kind: 'dm', id: p[1], messageId: validId(p[2]) ? p[2] : undefined, url: value.trim() }
    }
    if (p[0] === 'app' && p[1] === 'chat' && validId(p[2])) {
      return { service: 'googlechat', kind: 'chat', id: p[2], messageId: validId(p[3]) ? p[3] : undefined, url: value.trim() }
    }
    return null
  }

  if (host === 'mail.google.com' && /^\/chat(\/u\/\d+)?\/?$/.test(url.pathname)) {
    const hash = url.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
    if (hash[0] === 'chat' && (hash[1] === 'space' || hash[1] === 'dm') && validId(hash[2])) {
      return {
        service: 'googlechat',
        kind: hash[1] === 'space' ? 'space' : 'dm',
        id: hash[2],
        messageId: validId(hash[3]) ? hash[3] : undefined,
        url: value.trim()
      }
    }
  }
  return null
}

/** Parsed target inside a Telegram link, matching nobilis's backend/telegram/links.rs. */
export interface TelegramTarget {
  kind: 'public' | 'private' | 'invite'
  /** Public @username (without `@`), numeric private channel id, or invite hash. */
  target: string
  topic?: number
  post?: number
}

/** Whether a string is a Google Meet / Huddle call link (`https://meet.google.com/abc-defg-hij`). */
export function parseGoogleMeetLink(value: string): GoogleMeetLink | null {
  const trimmed = value.trim()
  if (!trimmed || trimmed.includes('\\')) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'meet.google.com') return null
  if (url.username || url.password || url.port) return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length === 1 && /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(parts[0])) {
    return { service: 'googlemeet', code: parts[0].toLowerCase(), url: trimmed }
  }
  if (parts.length === 2 && parts[0].toLowerCase() === 'lookup' && /^[A-Za-z0-9_-]{4,64}$/.test(parts[1])) {
    return { service: 'googlemeet', code: `lookup/${parts[1]}`, url: trimmed }
  }
  return null
}

/**
 * The validated Google Meet join target carried by an embed card (C15).
 * Uses `cta.url ?? url` — the exact URL the join buttons follow — and requires
 * a valid `https://meet.google.com/...` address rather than trusting `provider`.
 */
export function meetCardJoinLink(embed: { kind?: string; provider?: string; url?: string; cta?: { url?: string } }): GoogleMeetLink | null {
  const raw = embed.cta?.url ?? embed.url
  return raw ? parseGoogleMeetLink(raw) : null
}

/**
 * Whether an embed should render as a Google Meet card (C15).
 * Chosen strictly by `kind === 'meet'` or a valid parsed `meet.google.com` join URL,
 * never by the remote-controlled `provider` string.
 */
export function isMeetCard(embed: { kind?: string; provider?: string; url?: string; cta?: { url?: string } }): boolean {
  return embed.kind === 'meet' || meetCardJoinLink(embed) !== null
}

/** Whether a string is a Signal call link (`https://signal.link/call/#key=…`). */
export function isSignalCallLink(value: string): boolean {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && url.hostname.toLowerCase() === 'signal.link' && /^\/call\/?$/.test(url.pathname) && /^#key=[a-z-]{20,}$/i.test(url.hash)
  } catch {
    return false
  }
}

/** Whether a string is a Signal group link. Only `https://signal.group/`; `sgnl:` belongs to Signal's own app. */
export function isSignalGroupLink(value: string): boolean {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && url.hostname.toLowerCase() === 'signal.group' && url.hash.length > 8
  } catch {
    return false
  }
}

export type DeepLink = IrcLink | KickLink | TelegramLink | StoatInvite | XmppLink | SignalGroupLink | GoogleChatLink | GoogleMeetLink

/**
 * Schemes moho asks the desktop to send it.
 *
 * Deliberately not the same list as what `isDeepLink` accepts: a kick.com
 * link is an ordinary web address, and registering for `https` would mean
 * volunteering to be the system browser.
 */
export const DEEP_LINK_SCHEMES = ['irc', 'ircs', 'tg', 'xmpp']

/** Whether a string is a link this client would act on. */
export function isDeepLink(value: string): boolean {
  const lower = value.toLowerCase()
  return DEEP_LINK_SCHEMES.some((s) => lower.startsWith(`${s}:`))
    ? isTelegramOrIrc(value)
    : !!kickHandle(value) ||
        isTelegramLink(value) ||
        !!stoatInviteCode(value) ||
        isSignalGroupLink(value) ||
        isSignalCallLink(value) ||
        !!parseGoogleChatLink(value) ||
        !!parseGoogleMeetLink(value)
}

/**
 * The code in a link to a Stoat invite (`stoat.chat/invite/Code`, the same on the web app or Revolt's old names, or the
 * short `rvlt.gg/Code`), or null. Only the official addresses: a self-hosted instance's own are joined by pasting them
 * into the join panel, since nothing here can tell its address from any other website's.
 */
export function stoatInviteCode(value: string): string | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (!/^https?:$/.test(url.protocol)) return null
  const host = url.hostname.replace(/^www\./, '').toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)
  let code: string | undefined
  if (['stoat.chat', 'app.stoat.chat', 'revolt.chat', 'app.revolt.chat'].includes(host) && parts.length === 2 && parts[0] === 'invite') code = parts[1]
  else if (['rvlt.gg', 'stt.gg'].includes(host) && parts.length === 1) code = parts[0]
  return code && /^[A-Za-z0-9_-]{1,32}$/.test(code) ? code : null
}

/** A `tg:` link is only one of ours if it is a kind that opens a chat; the others (login, proxy, themes) are not. */
function isTelegramOrIrc(value: string): boolean {
  const lower = value.toLowerCase()
  if (lower.startsWith('tg:')) return isTelegramLink(value)
  if (lower.startsWith('xmpp:')) return !!parseXmppLink(value)
  return true
}

/** Takes an `xmpp:` URI apart, or returns null if it is not one this client acts on. */
export function parseXmppLink(value: string): XmppLink | null {
  const trimmed = value.trim()
  if (!/^xmpp:/i.test(trimmed)) return null
  const rest = trimmed.slice(5).replace(/^\/\/[^/]*\//, '')
  const [pathPart, queryPart = ''] = rest.split('?', 2)
  let jid: string
  try {
    jid = decodeURIComponent(pathPart).trim()
  } catch {
    return null
  }
  if (!jid || /\s/.test(jid) || jid.length > 1023) return null
  const [action, ...pairs] = queryPart.split(';')
  const known = ['message', 'join', 'roster', 'subscribe', 'register']
  const what = (action || 'message').toLowerCase()
  if (!known.includes(what)) return null
  const params: Record<string, string> = {}
  for (const pair of pairs) {
    const at = pair.indexOf('=')
    if (at < 1) continue
    try {
      params[pair.slice(0, at).toLowerCase()] = decodeURIComponent(pair.slice(at + 1))
    } catch {
      /* a parameter that does not decode is left out */
    }
  }
  // A person or a room has a domain, a server has nothing else; a register link names a server.
  if (what !== 'register' && !jid.includes('@')) return null
  return { service: 'xmpp', jid, action: what as XmppLink['action'], params }
}

/** Pages on t.me that are about something other than a chat. */
const TELEGRAM_PAGES = ['s', 'addstickers', 'addemoji', 'setlanguage', 'proxy', 'socks', 'share', 'login', 'iv', 'addtheme', 'bg', 'boost', 'm', 'addlist', 'invoice', 'giftcode', 'contact']

function positiveInt(text: string | null | undefined): number | undefined {
  if (!text || !/^\d+$/.test(text)) return undefined
  const n = Number(text)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

/**
 * Parses a Telegram link into its kind (`public`, `private`, or `invite`) and target,
 * matching nobilis's `backend/telegram/links.rs`.
 */
export function parseTelegramTarget(value: string): TelegramTarget | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol === 'tg:') {
    const params = url.searchParams
    if (url.hostname === 'resolve') {
      const domain = params.get('domain') ?? ''
      if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(domain) || domain === 'telegrampassport') return null
      return {
        kind: 'public',
        target: domain,
        topic: positiveInt(params.get('thread') ?? params.get('topic')),
        post: positiveInt(params.get('post'))
      }
    }
    if (url.hostname === 'privatepost') {
      const channel = params.get('channel') ?? ''
      if (!/^\d+$/.test(channel) || Number(channel) <= 0) return null
      return {
        kind: 'private',
        target: channel,
        topic: positiveInt(params.get('thread') ?? params.get('topic')),
        post: positiveInt(params.get('post'))
      }
    }
    if (url.hostname === 'join') {
      const invite = params.get('invite') ?? ''
      if (!/^[A-Za-z0-9_-]+$/.test(invite)) return null
      return { kind: 'invite', target: invite }
    }
    return null
  }
  if (!/^https?:$/.test(url.protocol)) return null
  if (!['t.me', 'telegram.me', 'telegram.dog'].includes(url.hostname.replace(/^www\./, '').toLowerCase())) return null
  const parts = url.pathname.split('/').filter(Boolean)
  const first = parts[0]
  if (!first) return null
  if (first.startsWith('+')) {
    const hash = first.slice(1)
    return /^[A-Za-z0-9_-]+$/.test(hash) ? { kind: 'invite', target: hash } : null
  }
  if (first === 'joinchat') {
    const hash = parts[1] ?? ''
    return /^[A-Za-z0-9_-]+$/.test(hash) ? { kind: 'invite', target: hash } : null
  }
  if (first === 'c') {
    const channel = parts[1] ?? ''
    if (!/^\d+$/.test(channel) || Number(channel) <= 0) return null
    const a = positiveInt(parts[2])
    const b = positiveInt(parts[3])
    return {
      kind: 'private',
      target: channel,
      topic: a !== undefined && b !== undefined ? a : undefined,
      post: a !== undefined && b !== undefined ? b : a
    }
  }
  if (TELEGRAM_PAGES.includes(first)) return null
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(first)) return null
  const a = positiveInt(parts[1])
  const b = positiveInt(parts[2])
  return {
    kind: 'public',
    target: first,
    topic: a !== undefined && b !== undefined ? a : undefined,
    post: a !== undefined && b !== undefined ? b : a
  }
}

/**
 * Whether a string is a link to a Telegram chat, a post, or a private invite: `tg://resolve`, `tg://privatepost`,
 * `tg://join`, and t.me, telegram.me and telegram.dog addresses that name one. The same reading the daemon makes
 * (nobilis backend/telegram/links.rs), which has the last word.
 */
export function isTelegramLink(value: string): boolean {
  return parseTelegramTarget(value) !== null
}

/**
 * The handle in a kick.com link, if it is one that names a channel.
 *
 * Only the bare `kick.com/<handle>` form. A link to a clip, a video or a
 * category is a page moho cannot show, and opening the channel instead would
 * quietly take somebody somewhere they did not ask to go - those keep going
 * to the browser.
 */
export function kickHandle(value: string): string | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (!/^https?:$/.test(url.protocol)) return null
  if (url.hostname.replace(/^www\./, '').toLowerCase() !== 'kick.com') return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length !== 1) return null
  const handle = parts[0]
  return /^[A-Za-z0-9_-]+$/.test(handle) ? handle : null
}

/**
 * Takes an `irc://` or `ircs://` link apart, or returns null if it is not one.
 *
 * Written against what is actually in the wild rather than against a
 * specification, because the two never fully agreed and the drafts expired
 * twenty years ago:
 *
 * - The channel comes after the host with its `#` usually dropped, since a
 *   bare `#` in a URL starts a fragment. It may also arrive percent-encoded,
 *   or doubled as `##` for a network-wide channel, and both must survive.
 * - Several channels can be listed, comma-separated.
 * - A comma can also carry a flag rather than another channel - `needkey`,
 *   `isnick` and the rest of a small fixed set from the expired drafts. Those
 *   are dropped, and anything else after a comma is taken as another channel,
 *   which is what the ones people actually write turn out to be.
 * - A key can arrive as `?key=`. It is not kept: it would have to be stored,
 *   and a password out of a link anybody could have posted is not a thing to
 *   put on disk.
 * - `ircs://` means TLS. `irc://` on port 6697 does too, whatever it says,
 *   because that port is TLS everywhere and a link that names it means it.
 */
export function parseDeepLink(value: string): DeepLink | null {
  const kick = kickHandle(value)
  if (kick) return { service: 'kick', handle: kick }
  const xmpp = parseXmppLink(value)
  if (xmpp) return xmpp
  if (isTelegramLink(value)) return { service: 'telegram', url: value.trim() }
  const invite = stoatInviteCode(value)
  if (invite) return { service: 'stoat', code: invite, url: value.trim() }
  if (isSignalGroupLink(value)) return { service: 'signal', url: value.trim() }
  if (isSignalCallLink(value)) return { service: 'signal', url: value.trim(), call: true }
  const gchat = parseGoogleChatLink(value)
  if (gchat) return gchat
  const gmeet = parseGoogleMeetLink(value)
  if (gmeet) return gmeet

  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }

  const scheme = url.protocol.replace(/:$/, '').toLowerCase()
  if (scheme !== 'irc' && scheme !== 'ircs') return null
  const host = url.hostname
  if (!host) return null

  const port = url.port ? Number(url.port) : undefined
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) return null

  // The fragment is part of the channel, not a fragment: a browser splits
  // `irc://host/#chan` there, and putting it back is what makes the ordinary
  // written form work.
  const rest = `${url.pathname}${url.hash}`.replace(/^\/+/, '')

  return {
    service: 'irc',
    host,
    port,
    tls: scheme === 'ircs' || port === 6697,
    channels: parseChannels(rest)
  }
}

/**
 * Words that can follow a comma without being another channel.
 *
 * From the drafts that never became a standard, which is also why the list is
 * short and fixed: these are the only ones anything in the wild emits.
 */
const FLAGS = ['isnick', 'isserver', 'ischannel', 'needkey', 'needpass', 'nokey', 'nopass']

function parseChannels(rest: string): string[] {
  if (!rest) return []
  let decoded = rest
  try {
    decoded = decodeURIComponent(rest)
  } catch {
    // A malformed escape is not worth refusing the whole link over; the raw
    // text is still a usable channel name far more often than not.
  }

  const out: string[] = []
  for (const part of decoded.split(',')) {
    const name = part.trim()
    if (!name) continue
    if (FLAGS.includes(name.toLowerCase())) continue
    const channel = name.startsWith('#') || name.startsWith('&') ? name : `#${name}`
    // A channel name cannot hold these, so a link containing one is malformed
    // or trying something.
    if (/[\s,]/.test(channel)) continue
    if (!out.includes(channel)) out.push(channel)
  }
  return out
}
