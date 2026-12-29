import discordSvg from '../assets/discord.svg'
import sneedchatMark from '../assets/sneedchat.png'
import matrixSvg from '../assets/matrix-mark.svg'
import kickSvg from '../assets/kick.svg'
import steamSvg from '../assets/steam-mark.svg'
import twitchSvg from '../assets/twitch-mark.svg'
import telegramSvg from '../assets/telegram-mark.svg'
import signalSvg from '../assets/signal-mark.svg'
import stoatSvg from '../assets/stoat-mark.svg'
import fluxerSvg from '../assets/fluxer-mark.svg'
import mattermostSvg from '../assets/mattermost-mark.svg'
import xmppSvg from '../assets/xmpp-mark.svg'
import rocketchatSvg from '../assets/rocketchat-mark.svg'
import googlechatSvg from '../assets/googlechat-mark.svg'
import slackSvg from '../assets/slack-mark.svg'

/**
 * Discord channel buffers are named "GuildName/#channel" internally - that's
 * what keeps two guilds' same-named channels from colliding into one buffer id.
 * Everywhere outside the sidebar's own guild-grouped rows, show just the
 * "#channel" part. No other buffer kind's name contains "/", so this is a safe
 * no-op for IRC, Matrix and Sneedchat.
 */
export function bufferDisplayName(name: string): string {
  const idx = name.lastIndexOf('/')
  return idx === -1 ? name : name.slice(idx + 1)
}

type ChannelSource = { id: string; name: string; remoteId?: string }

/**
 * What `buildChannelIndex` reads from a buffer list, as one string: remoteId, id and name of each buffer that has a
 * remoteId. The list itself is replaced whenever an unread count moves in any chat, so memoising on it rebuilt the
 * index - and re-rendered every message row - far more often than the index changed; this stays equal until it does.
 */
export function channelIndexKey(buffers: readonly ChannelSource[]): string {
  let key = ''
  for (const b of buffers) {
    if (b.remoteId) key += `${b.remoteId}\u0000${b.id}\u0000${b.name}\u0001`
  }
  return key
}

/** Every channel by the service's own id, for turning a channel mention into a link. */
export function buildChannelIndex(buffers: readonly ChannelSource[]): Record<string, { bufferId: string; name: string }> {
  const index: Record<string, { bufferId: string; name: string }> = {}
  for (const b of buffers) {
    if (b.remoteId) index[b.remoteId] = { bufferId: b.id, name: bufferDisplayName(b.name) }
  }
  return index
}

/** The guild half of a Discord buffer name, or "" for anything else. */
export function guildOf(name: string): string {
  const idx = name.lastIndexOf('/')
  return idx === -1 ? '' : name.slice(0, idx)
}

/**
 * Real brand marks where one exists, otherwise the closest Material Symbol:
 * "tag" for IRC matches its literal "#" channel prefix, "workspaces" echoes
 * Slack's own term for a team, "forum" is the closest generic stand-in for
 * XMPP (which has no widely recognised mark), and "vpn_lock" evokes the
 * Tor-only transport Sneedchat runs over.
 */
/**
 * A service's brand mark.
 *
 * `mark` is artwork whose *alpha* is the silhouette, so it works as a CSS mask
 * regardless of being an SVG or a PNG - which is what lets these sit quietly in
 * a list, painted in the surrounding text colour like any other icon.
 *
 * `colour` says the artwork's own colours are worth keeping where there is
 * room for them - the rail, where it sits beside full-colour guild icons -
 * while the same file still masks down to a monochrome glyph in the compact
 * places.
 */
export interface ServiceIcon {
  mark?: string
  colour?: boolean
  glyph?: string
}

/**
 * Whether this service has one-to-one conversations you can start.
 *
 * One list rather than a test at each place that offers to open one. Both the
 * member list and a message's own menu ask this, and a third will; keeping it
 * here means a service that gains direct messages is added once rather than
 * found by grepping for whichever spelling of the check was used last time.
 *
 * Sneedchat is the absent one, and deliberately: it has no conversations to
 * open. Its whispers are addressed by name and all land in one shared buffer,
 * which is a different thing wearing a similar hat - offered separately, from
 * the same menus, as "Whisper".
 */
export function hasDirectMessages(service: string | undefined): boolean {
  return service === 'irc' || service === 'discord' || service === 'matrix' || service === 'twitch' || service === 'telegram' || service === 'stoat' || service === 'fluxer' || service === 'mattermost' || service === 'rocketchat' || service === 'googlechat' || service === 'slack' || service === 'xmpp' || service === 'signal'
}

export function serviceIcon(service: string): ServiceIcon {
  switch (service) {
    case 'discord':
      return { mark: discordSvg }
    case 'matrix':
      return { mark: matrixSvg }
    case 'steam':
      return { mark: steamSvg }
    case 'twitch':
      return { mark: twitchSvg }
    case 'telegram':
      return { mark: telegramSvg }
    case 'stoat':
      return { mark: stoatSvg }
    case 'fluxer':
      return { mark: fluxerSvg }
    case 'mattermost':
      return { mark: mattermostSvg }
    case 'signal':
      return { mark: signalSvg }
    case 'rocketchat':
      return { mark: rocketchatSvg }
    case 'googlechat':
      return { mark: googlechatSvg }
    case 'irc':
      return { glyph: 'tag' }
    case 'slack':
      return { mark: slackSvg }
    case 'xmpp':
      return { mark: xmppSvg }
    case 'jabber':
      return { glyph: 'forum' }
    case 'sneedchat':
      return { mark: sneedchatMark }
    case 'kick':
      return { mark: kickSvg }
    default:
      return { glyph: 'chat' }
  }
}

export function serviceLabel(service: string): string {
  switch (service) {
    case 'irc':
      return 'IRC'
    case 'discord':
      return 'Discord'
    case 'matrix':
      return 'Matrix'
    case 'sneedchat':
      return 'Sneedchat'
    case 'kick':
      return 'Kick'
    case 'steam':
      return 'Steam'
    case 'twitch':
      return 'Twitch'
    case 'telegram':
      return 'Telegram'
    case 'stoat':
      return 'Stoat'
    case 'fluxer':
      return 'Fluxer'
    case 'mattermost':
      return 'Mattermost'
    case 'signal':
      return 'Signal'
    case 'rocketchat':
      return 'Rocket.Chat'
    case 'googlechat':
      return 'Google Chat'
    case 'slack':
      return 'Slack'
    case 'jabber':
    case 'xmpp':
      return 'XMPP'
    default:
      return service
  }
}

/**
 * Whether a message kind represents something a person actually said, as
 * opposed to a log line (a join, a topic change, a server notice).
 *
 * The backends disagree on the label: IRC, Discord and Sneedchat record an
 * ordinary message as "chat", Matrix as "message". Both mean the same thing,
 * and treating Matrix's as anything else renders every Matrix message as a
 * grey system line with no author or avatar.
 */
export function isChatKind(kind: string | undefined): boolean {
  return kind === 'chat' || kind === 'message' || kind === 'whisper' || kind === 'notice'
}

/**
 * An announcement rather than a sentence: Matrix's `m.notice`, which is what
 * bots and bridges send and what a homeserver's own notices arrive as.
 *
 * Still a chat line - it has a sender, it can be replied to and redacted, and
 * it belongs in the conversation rather than in the grey system stream. Only
 * its weight changes, which is the entire reason the msgtype exists: in a
 * room with an active bridge, automated traffic drawn like people talking
 * makes the people impossible to find.
 */
export function isNotice(kind: string | undefined): boolean {
  return kind === 'notice'
}

/**
 * A line the service wrote to warn about the conversation itself - Steam's
 * notice that somebody may not be who they appear to be - drawn in red so it is
 * not scrolled past. Its own kind. A warning stored before it had one is a
 * system line with the id Steam's notices are kept under.
 */
export function isWarning(kind: string | undefined, id?: string): boolean {
  return kind === 'warning' || (kind === 'system' && !!id?.startsWith('notice:'))
}

/**
 * A message sent privately to you rather than to the room it arrived through.
 *
 * Its own kind rather than a flag, because everything that reads a message
 * already reads the kind, and a whisper drawn as an ordinary line in a room is
 * the one mistake here that matters - it reads as public when it is not.
 */
export function isWhisper(kind: string | undefined): boolean {
  return kind === 'whisper'
}

/**
 * Something somebody did rather than said: a reward redeemed, a subscription,
 * a gifted sub, a raid arriving.
 *
 * Neither chatter nor system noise, and drawn as neither. In a chat moving
 * fast enough that these are the reason people are watching, a redemption
 * styled like a join message is a redemption nobody sees - so it gets a plate
 * of its own.
 *
 * Several kinds rather than one, because they are turned off separately -
 * somebody who wants redemptions and not raids has to be able to say so, and
 * a single kind made that a choice between all of them and none.
 *
 * Moderation and stream events are deliberately not here: a timeout is not a
 * thing somebody spent something on, and a plate would give it a weight it
 * does not have.
 */
export function isReward(kind: string | undefined): boolean {
  return kind === 'reward' || kind === 'sub' || kind === 'raid' || kind === 'poll' || kind === 'kicks'
}

export function bufferKindGlyph(kind: string): string {
  if (kind === 'server') return 'dns'
  if (kind === 'dm') return 'alternate_email'
  return 'tag'
}

/**
 * The mark on a conversation that is the service talking rather than a
 * person: Matrix's server notices room.
 *
 * Its own glyph rather than the channel hash, because the thing worth knowing
 * about that room is precisely that it is not one of the others - a message
 * about a quota or an account restriction is easy to scroll past when it
 * arrives in what looks like a room a stranger made.
 */
export function serviceRoomGlyph(): string {
  return 'campaign'
}

/**
 * Deterministic per-nick colour, so the same person keeps the same colour
 * across sessions and buffers. Hue-only variation against a fixed saturation
 * and lightness keeps every result legible on the dark surface.
 */
export function nickColor(nick: string): string {
  let hash = 0
  for (let i = 0; i < nick.length; i++) hash = (hash * 31 + nick.charCodeAt(i)) | 0
  return `hsl(${Math.abs(hash) % 360}, 62%, 68%)`
}

/**
 * A colour for a key, spread: two keys that differ by one character land far
 * apart on the wheel. `nickColor` does not do that - its hash moves a degree
 * for a last character one higher - which is fine for names and useless for
 * ids, where neighbours are what has to be told apart.
 */
export function spreadColor(key: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193)
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12
  h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return `hsl(${(h >>> 0) % 360}, 62%, 68%)`
}

/**
 * A name's colour as the service sent it, lightened where it would be hard to read on the dark surface.
 *
 * Twitch lets everybody choose theirs and offers pure blue, and a name in #0000FF on near-black is a
 * dark smear; its own chat adjusts such colours and so does this. A colour that reads well is returned
 * exactly as it was, and one that cannot be read as a colour (a name, a malformed string) is left alone.
 * "Reads well" is a contrast ratio of 4.5 against the surface, the usual line for text.
 */
export function readableColor(color: string, surface = '#0e1014'): string {
  const rgb = parseHex(color)
  const bg = parseHex(surface)
  if (!rgb || !bg) return color
  const target = 4.5
  if (contrast(rgb, bg) >= target) return color
  // Mixed towards white a little at a time, so the hue stays what the person chose as far as it can.
  for (let i = 1; i <= 20; i++) {
    const t = i / 20
    const lighter: [number, number, number] = [rgb[0] + (255 - rgb[0]) * t, rgb[1] + (255 - rgb[1]) * t, rgb[2] + (255 - rgb[2]) * t]
    if (contrast(lighter, bg) >= target) return `rgb(${lighter.map(Math.round).join(', ')})`
  }
  return '#ffffff'
}

function parseHex(color: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
  if (!m) return null
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number): number => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * nobilis hands back local file:// paths for media it fetched on our behalf
 * (Tor-routed Sneedchat avatars/attachments, Matrix media, the Discord QR).
 * The renderer can't load file:// under contextIsolation, so route those
 * through main's guarded moho-media scheme instead. Remote http(s) URLs and
 * anything else are left alone.
 */
/**
 * Whether a path names a file on another machine: Windows reads anything starting with two separators as a network
 * path (UNC, `\\?\UNC\`, `\\.\`), and merely asking whether one exists makes it connect. Exported for tests.
 */
export function isRemoteFilePath(path: string): boolean {
  return /^[\\/]{2}/.test(path)
}

export function resolveMediaUrl(url: string): string {
  if (!url) return url
  let path: string | null = null
  // A version the daemon puts on a file that keeps its name while its
  // contents change - a Sneedchat avatar. It is not part of the path; it is
  // carried on the media URL instead, so a new picture is a new URL and the
  // window does not keep drawing the copy it already has.
  const version = url.startsWith('file://') ? url.match(/#(\d+)$/)?.[1] : undefined
  if (version) url = url.slice(0, -(version.length + 1))
  if (url.startsWith('file://')) {
    try {
      path = decodeURI(url.slice('file://'.length))
    } catch {
      return ''
    }
    // Some producers write file:///C:/x and some write file://C:\x. Both mean
    // the same file; the leading slash is part of the URL form, not the path,
    // and left on it Windows reads it as a path relative to the current drive.
    if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1)
  } else if (url.startsWith('/') || /^[A-Za-z]:[\\/]/.test(url)) {
    // Absolute means "starts at a root", and a Windows root is a drive letter
    // rather than a slash. Without the second test a bare C:\... path fell
    // through as if it were a remote URL and was handed to the renderer
    // unresolved, which under contextIsolation simply shows nothing.
    path = url
  }
  // A path that starts with two separators - \\host\share, //host/share, \\?\UNC\... - is not on this machine. Windows
  // reaches it over SMB or WebDAV and offers the person's NetNTLM hash to whoever runs the server (#345), so it is
  // never turned into anything that loads. Left as it is, `//host/x` would load as a protocol-relative URL against the
  // file:// page and go to the same place.
  if (isRemoteFilePath(path ?? url)) return ''
  if (path === null) return url

  // The path travels as a query parameter, not as the URL path. moho-media is
  // registered as a "standard" scheme (needed for fetch and streaming), and
  // Chromium parses `scheme:///abs/path` by consuming the first path segment
  // as the hostname - so a src of moho-media:///1tb/x.png arrives at the
  // handler as host "1tb" with path "/x.png". A query parameter is opaque to
  // that normalisation, and also can't be twisted by `..` segments.
  return `${MEDIA_SCHEME}://file/?p=${encodeURIComponent(path)}${version ? `&v=${version}` : ''}`
}

export const MEDIA_SCHEME = 'moho-media'

/**
 * The filename out of a path the OS handed us.
 *
 * These come from the native file picker, so on Windows they are
 * `C:\Users\...\cat.png` with not a forward slash in them - splitting on
 * `/` alone hands back the whole path and every staged file is labelled with
 * its full location instead of its name.
 *
 * A backslash is only read as a separator when the path is recognisably a
 * Windows one (a drive letter, or a UNC share). On Linux a backslash is an
 * ordinary character in a filename, and treating it as a separator there
 * would truncate perfectly good names.
 */
/**
 * Whether this is a picture, by its name.
 *
 * Deliberately the broad answer - every format worth drawing as a picture
 * rather than as a paperclip - and deliberately *not* the list of what any
 * particular image host will take. It once tried to be both, and could not
 * be: avif is an image by any ordinary reading, and postimg.cc refuses it,
 * so a single list either called an avif something other than a picture or
 * offered it to a host that would reject it.
 *
 * The two questions are asked separately now. This one decides whether to
 * show a preview (see Composer) and which of somebody's two upload
 * preferences applies, images or media. Whether the chosen host will
 * actually accept the file is asked of the daemon instead - it is the one
 * performing the upload, so it is the one that knows - by way of
 * `listUploadHosts` and `hostAccepts` in the store, which sends a file the
 * picture host refuses to the other one rather than letting it fail there.
 */
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp|avif)$/i

export function isImageFile(nameOrPath: string): boolean {
  return IMAGE_EXTENSIONS.test(fileNameOf(nameOrPath))
}

export function fileNameOf(filePath: string): string {
  const windows = /^[A-Za-z]:[\\/]/.test(filePath) || filePath.startsWith('\\\\')
  const parts = filePath.split(windows ? /[\\/]/ : '/')
  return parts[parts.length - 1] || filePath
}

/**
 * How clock times are written: 24-hour as this has always been, 12-hour, or
 * whatever the system's locale says. Set from the appearance settings.
 */
let hourFormat: '12' | '24' | 'auto' = '24'
export function setHourFormat(format: string | undefined): void {
  hourFormat = format === '12' || format === 'auto' ? format : '24'
}
function hour12Option(): { hour12?: boolean } {
  return hourFormat === 'auto' ? {} : { hour12: hourFormat === '12' }
}

/**
 * Intl formatters, built once. `toLocaleTimeString(…, options)` and friends
 * construct a whole `Intl.DateTimeFormat` on every call, which is slow enough
 * that a startup backfill - thousands of rows, each with a time - pinned a
 * core on it. A formatter is bound to the zone and locale it was built in, and
 * the clock setting changes its options, so all three are in the cache key: the
 * IANA zone name rather than the offset, because two zones can share an offset
 * and still disagree about when daylight saving starts.
 */
type FormatKind = 'time' | 'time-12h' | 'full' | 'short-date' | 'short-date-numeric' | 'long-date'

function formatOptions(kind: FormatKind): Intl.DateTimeFormatOptions {
  switch (kind) {
    case 'time':
      return { hour: hourFormat === '12' ? 'numeric' : '2-digit', minute: '2-digit', ...hour12Option() }
    case 'time-12h':
      return { hour: 'numeric', minute: '2-digit', ...hour12Option() }
    case 'full':
      // By the clock chosen in Appearance, as every other time is.
      return { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', ...hour12Option() }
    case 'short-date':
      return { month: 'short', day: 'numeric' }
    case 'short-date-numeric':
      return { month: 'numeric', day: 'numeric' }
    case 'long-date':
      return { year: 'numeric', month: 'long', day: 'numeric' }
  }
}

/** The date kinds do not depend on the clock setting, so it stays out of their key. */
function usesClock(kind: FormatKind): boolean {
  return kind === 'time' || kind === 'time-12h' || kind === 'full'
}

const ZONE_RECHECK_MS = 1000
let zoneCache: { locale: string; timeZone: string; at: number } | null = null
/**
 * The zone and locale the system is in now. Asking costs a formatter of its own, so it is asked at most once a
 * second - a zone change is still picked up, without paying for the question on every row.
 */
function currentZone(): { locale: string; timeZone: string } {
  const now = Date.now()
  if (!zoneCache || now - zoneCache.at >= ZONE_RECHECK_MS || now < zoneCache.at) {
    const resolved = new Intl.DateTimeFormat().resolvedOptions()
    zoneCache = { locale: resolved.locale, timeZone: resolved.timeZone, at: now }
  }
  return zoneCache
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()
function formatterFor(kind: FormatKind, locale?: string): Intl.DateTimeFormat {
  const zone = currentZone()
  const loc = locale ?? zone.locale
  const key = `${loc}|${zone.timeZone}|${usesClock(kind) ? hourFormat : '-'}|${kind}`
  let formatter = formatterCache.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(loc, { ...formatOptions(kind), timeZone: zone.timeZone })
    formatterCache.set(key, formatter)
  }
  return formatter
}

/** Drops the cached formatters and the remembered zone; for tests that change the zone underneath. */
export function resetTimeFormatCache(): void {
  formatterCache.clear()
  zoneCache = null
}

/** What `toLocale…String` said for a time that is no date at all, rather than a RangeError from `format`. */
function formatWith(kind: FormatKind, ts: number, locale?: string): string {
  const d = new Date(ts * 1000)
  return Number.isNaN(d.getTime()) ? 'Invalid Date' : formatterFor(kind, locale).format(d)
}

export function formatTime(ts: number): string {
  return formatWith('time', ts)
}

export function formatFullTime(ts: number): string {
  return formatWith('full', ts)
}

/**
 * "8m ago" style, switching to "Yesterday at 5:27 PM" past 23h and a short
 * date past 47h - the thresholds the original used, chosen so "yesterday"
 * never shows for something that happened earlier today.
 */
export function formatRelativeTime(ts: number, now = Date.now()): string {
  const secs = Math.max(0, Math.floor(now / 1000) - ts)
  if (secs < 60) return 'just now'
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`
  if (secs < 23 * 3600) return `${Math.floor(secs / 3600)}h ago`
  const time = formatWith('time-12h', ts)
  if (secs < 47 * 3600) return `Yesterday at ${time}`
  return `${formatWith('short-date', ts)} at ${time}`
}

/** The calendar day a time falls on, in this person's own time zone, as a comparable number. */
export function dayOf(ts: number): number {
  const d = new Date(ts * 1000)
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
}

/**
 * What a date line says: "Today", "Yesterday", or the date in full. The year
 * is always there - a conversation can be years deep, and "March 3" alone
 * would be a guess.
 */
export function dayLabel(ts: number, now = Date.now()): string {
  const day = dayOf(ts)
  if (day === dayOf(Math.floor(now / 1000))) return 'Today'
  if (day === dayOf(Math.floor(now / 1000) - 86400)) return 'Yesterday'
  return formatWith('long-date', ts)
}

/**
 * Whether a date line belongs before message `i`: the first one there is, and
 * wherever the day changes. Messages with no usable time (a local notice) are
 * left out of it, neither starting a day nor ending one.
 */
export function startsNewDay(messages: { ts: number }[], i: number): boolean {
  const ts = messages[i]?.ts
  if (!ts || ts <= 0) return false
  for (let j = i - 1; j >= 0; j--) {
    const before = messages[j].ts
    if (before > 0) return dayOf(before) !== dayOf(ts)
  }
  return true
}

/**
 * The same, short enough for a column: "now", "8m", "3h", "Yest", then the
 * date ("Mar 3"). The exact time is in the row's tooltip. A column wide enough
 * for "Yesterday at 2:02 PM" is 100px of margin on every line; one that is not
 * made that label overflow into the avatar.
 */
export function formatRelativeShort(ts: number, now = Date.now()): string {
  const secs = Math.max(0, Math.floor(now / 1000) - ts)
  if (secs < 60) return 'now'
  if (secs < 3600) return `${Math.floor(secs / 60)}m`
  if (secs < 23 * 3600) return `${Math.floor(secs / 3600)}h`
  if (secs < 47 * 3600) return 'Yest'
  return shortDate(ts)
}

/** The widest a date may be in the column before it falls back to digits. */
export const SHORT_DATE_MAX = 6

/**
 * "Mar 3", or - where the named month is too wide for the column, as in German
 * ("24. Sept.") - the numeric form ("24.9."). `locale` is for tests; the system's is used otherwise.
 */
export function shortDate(ts: number, locale?: string): string {
  const named = formatWith('short-date', ts, locale)
  return named.length > SHORT_DATE_MAX ? formatWith('short-date-numeric', ts, locale) : named
}

export function classes(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

/** A size for a person to read: "312 KB", "1.2 GB". */
export function humanBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

/** A size as it is read: "812 B", "11.7 KB", "3.4 MB". */
export function humanSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = bytes
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return unit === 0 ? `${bytes} B` : `${size.toFixed(1)} ${units[unit]}`
}

/**
 * Whether "ignore" on this service is the service's own block: told to it, held for the account on every client, and
 * the other person cannot message it. Those say Block and Unblock; the rest only stop showing what arrives here.
 */
export function ignoreIsBlock(service?: string): boolean {
  return service === 'discord' || service === 'stoat' || service === 'fluxer' || service === 'xmpp'
}

/** What the menu calls ignoring somebody, or undoing it, on this service. */
export function ignoreLabel(service: string | undefined, name: string, undo: boolean): string {
  if (ignoreIsBlock(service)) return undo ? `Unblock ${name}` : `Block ${name}`
  return undo ? `Stop ignoring ${name}` : `Ignore ${name}`
}
