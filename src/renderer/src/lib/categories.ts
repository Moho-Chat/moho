import type { VoiceChannel } from '../../../shared/wire'
import type { BufferEntry } from '../state/store'
import { DM_GROUP_ID, PINNED_GROUP_ID } from './groups'

/**
 * Headings in the channel list, and which channels sit under them.
 *
 * Two kinds, deliberately kept in one list. A service that organises its own
 * channels - Discord, with its categories - supplies headings that appear
 * without anyone asking, and a person can add their own on top.
 *
 * What the service says is only where things start. On a page that is arranged
 * here (`arrangedHere`) any channel can be put under any heading, in any order,
 * and any heading can be taken away; what nobody has touched goes on following
 * the service, so a channel made there since is where it was made. None of it
 * is sent anywhere: the server is as it was, for everyone else and in every
 * other client.
 */

/** A heading a person created, stored per rail entry. */
export interface CustomCategory {
  id: string
  name: string
}

/** One line of the list: a conversation, or one of Discord's voice channels, which are not conversations. */
export type ChannelRow = {
  /** What its place is saved under. */
  key: string
  /** The heading it is under when nobody has moved it. */
  home: string
} & ({ buffer: BufferEntry; voice?: undefined } | { voice: VoiceChannel; buffer?: undefined })

export interface CategorySection {
  /** Stable across renames, so collapse state survives one. */
  key: string
  /** Absent for the channels that sit above every heading. */
  name?: string
  /** Whether this heading is the user's rather than the service's. */
  custom: boolean
  /** What is under it, top to bottom. */
  rows: ChannelRow[]
}

/**
 * The unheaded section, which holds the channels that sit above every heading.
 *
 * Never reordered and never dragged: it has no heading to take hold of, and
 * "the ones under nothing" only means anything at the top. As a saved place it
 * says a channel was taken out of the heading its service has it under.
 */
export const LOOSE_KEY = '~loose'

const SERVICE_PREFIX = 'svc:'
/** The key of a heading of the service's. */
const serviceKey = (name: string): string => `${SERVICE_PREFIX}${name}`

/** What has been changed on a page that is arranged here. */
export interface Arrangement {
  /** The service's headings that were taken away, by key. */
  removed: string[]
  /** The channels put in a place by hand, by key, in order. One that is not in it follows the service's order. */
  channels: string[]
}

/**
 * Whether a page is arranged here, rather than by the account.
 *
 * Steam's, Telegram's and Signal's own folders are the account's: moving
 * something there moves it for every client. The pages that gather every
 * service go by what was said last, and only file.
 */
export function arrangedHere(group: { id: string; kind: string } | undefined, service: string | undefined): boolean {
  if (!group || group.id === PINNED_GROUP_ID || group.id === DM_GROUP_ID) return false
  return !(group.kind === 'account' && (service === 'steam' || service === 'telegram' || service === 'signal'))
}

/**
 * What a voice channel is filed under in the saved assignment, where a
 * conversation has its buffer id. With the server's entry in front of it, so
 * that two accounts in one server each keep their own arrangement.
 */
export function voiceKey(groupId: string, channel: { id: string }): string {
  return `${groupId}|voice:${channel.id}`
}

/**
 * What a conversation's place is saved under on a page that is arranged here:
 * the service's own id for it where there is one. A buffer's id is made of
 * names, and a server given a new one would lose everything put in place.
 */
export function channelKey(groupId: string, buffer: { id: string; remoteId?: string }): string {
  return buffer.remoteId ? `${groupId}|ch:${buffer.remoteId}` : buffer.id
}

/** Where somebody put a conversation, if anywhere: under its key, or its buffer id from before there were keys. */
function savedPlace(assignment: Record<string, string>, key: string, id: string): string {
  return assignment[key] ?? assignment[id] ?? ''
}

/** The heading a channel is under before anybody moves it: the service's, unless that was taken away. */
function homeOf(category: string | null | undefined, removed: string[]): string {
  return category && !removed.includes(serviceKey(category)) ? serviceKey(category) : LOOSE_KEY
}

/** The heading a saved place comes to. One that is gone comes to nothing, and the channel is at home. */
function placeOf(saved: string, home: string, custom: CustomCategory[], arranged: Arrangement | undefined): string {
  if (custom.some((c) => c.id === saved)) return saved
  if (!arranged) return home
  return saved === LOOSE_KEY || (saved.startsWith(SERVICE_PREFIX) && !arranged.removed.includes(saved)) ? saved : home
}

/** Where a conversation is and where it would be untouched, for a menu that is not the list's own. */
export function whereabouts(
  buffer: BufferEntry,
  groupId: string,
  custom: CustomCategory[],
  assignment: Record<string, string>,
  arranged: Arrangement
): { key: string; at: string; home: string } {
  const key = channelKey(groupId, buffer)
  const home = homeOf(buffer.category, arranged.removed)
  return { key, home, at: placeOf(savedPlace(assignment, key, buffer.id), home, custom, arranged) }
}

/** The key a collapse state is stored under. */
export function categoryKey(groupId: string, section: { key: string }): string {
  return `${groupId}|${section.key}`
}

/**
 * Splits a group's channels into headed sections.
 *
 * Channels under no heading come first and unnamed, which is where Discord
 * shows its uncategorised channels and where anything from a service with no
 * categories at all belongs - the whole list, under nothing.
 */
export function sections(
  buffers: BufferEntry[],
  custom: CustomCategory[],
  assignment: Record<string, string>,
  /**
   * The order somebody dragged these into, by key. Partial by nature: a
   * heading the service added since is not in it, and lands after the ones
   * that are rather than somewhere arbitrary among them.
   */
  order: string[] = [],
  voice: VoiceChannel[] = [],
  /** The rail entry these are of, which is part of what its channels' places are saved under. */
  groupId = '',
  /** Given for a page that is arranged here. */
  arranged?: Arrangement
): CategorySection[] {
  const under = new Map<string, ChannelRow[]>(custom.map((c) => [c.id, []]))
  const put = (at: string, row: ChannelRow): void => {
    if (!under.has(at)) under.set(at, [])
    under.get(at)!.push(row)
  }
  const removed = arranged?.removed ?? []

  /** The service's headings in its order, and where in the list each starts. */
  const services: { name: string; text: number; voice: number }[] = []
  /** A heading is there for what the service has under it - here, also when all of that was moved somewhere else. */
  const heads = (name: string | null | undefined, at: string): name is string =>
    !!name && !removed.includes(serviceKey(name)) && (!!arranged || at === serviceKey(name))

  for (const b of buffers) {
    const key = arranged ? channelKey(groupId, b) : b.id
    const home = homeOf(b.category, removed)
    const at = placeOf(savedPlace(assignment, key, b.id), home, custom, arranged)
    put(at, { key, home, buffer: b })
    if (!heads(b.category, at)) continue
    const known = services.find((s) => s.name === b.category)
    if (known) known.text = Math.min(known.text, b.position || 0)
    else services.push({ name: b.category, text: b.position || 0, voice: Infinity })
  }

  /** The headings with nothing of the service's in them but voice channels. */
  const voiceOnly = new Map<string, number>()
  for (const v of voice) {
    // A daemon from before it said where they go leaves them a heading of their own.
    const name = v.position === undefined ? 'Voice' : v.category
    const key = voiceKey(groupId, v)
    const home = homeOf(name, removed)
    const at = placeOf(assignment[key] ?? '', home, custom, arranged)
    put(at, { key, home, voice: v })
    if (!heads(name, at) || services.some((s) => s.name === name)) continue
    voiceOnly.set(name, Math.min(voiceOnly.get(name) ?? Infinity, v.position ?? Infinity))
  }
  // Such a heading goes where the service has it among the others.
  for (const [name, at] of voiceOnly) {
    const next = services.findIndex((s) => Math.min(s.text, s.voice) > at)
    services.splice(next === -1 ? services.length : next, 0, { name, text: Infinity, voice: at })
  }
  // One the service no longer has stays for as long as something put there is in it.
  for (const key of under.keys()) {
    const name = key.startsWith(SERVICE_PREFIX) ? key.slice(SERVICE_PREFIX.length) : undefined
    if (name !== undefined && !services.some((s) => s.name === name)) services.push({ name, text: Infinity, voice: Infinity })
  }

  const rows = (key: string): ChannelRow[] => {
    const list = under.get(key) ?? []
    return arranged ? inOrder(list, key, arranged.channels) : list
  }
  const out: CategorySection[] = []
  if (under.has(LOOSE_KEY)) out.push({ key: LOOSE_KEY, custom: false, rows: rows(LOOSE_KEY) })
  // A person's own headings sit above the service's: they were made
  // deliberately, and burying them under a server's twenty categories would
  // defeat the point of making them.
  for (const c of custom) out.push({ key: c.id, name: c.name, custom: true, rows: rows(c.id) })
  for (const s of services) out.push({ key: serviceKey(s.name), name: s.name, custom: false, rows: rows(serviceKey(s.name)) })
  return applyOrder(out, order)
}

/**
 * The rows under one heading: those put in a place in the order they were put,
 * and the rest by the service's, each after the last of its kind - text above
 * voice, as the service has them. One from another heading comes after those
 * at home here: its position says where it was among others.
 */
function inOrder(rows: ChannelRow[], section: string, channels: string[]): ChannelRow[] {
  const away = (r: ChannelRow): number => (r.home === section ? 0 : 1)
  const byPosition = [
    ...rows.filter((r) => r.buffer).sort((a, b) => away(a) - away(b) || (a.buffer!.position || 0) - (b.buffer!.position || 0)),
    ...rows.filter((r) => r.voice).sort((a, b) => away(a) - away(b))
  ]
  const rank = new Map(channels.map((key, i) => [key, i]))
  const out = byPosition.filter((r) => rank.has(r.key)).sort((a, b) => rank.get(a.key)! - rank.get(b.key)!)
  for (const row of byPosition) {
    if (rank.has(row.key)) continue
    const last = out.findLastIndex((r) => !r.voice === !row.voice)
    out.splice(last !== -1 ? last + 1 : row.voice ? out.length : 0, 0, row)
  }
  return out
}

/** Where a carried channel would land: beside a row, or under a heading wherever it belongs there. */
export interface ChannelDrop {
  section: string
  row?: string
  after?: boolean
}

/**
 * The place to save for a channel dropped somewhere, and the order that goes
 * with it. Null when there is no such channel or heading.
 *
 * Only the heading it lands under is put in order: the others go on as they
 * were. Beside nothing in particular it takes the place the service's order
 * gives it, so filing five channels one after another leaves them as they were
 * among themselves.
 */
export function moveChannel(
  list: CategorySection[],
  key: string,
  to: ChannelDrop,
  channels: string[]
): { place: string; channels: string[] } | null {
  const row = list.flatMap((s) => s.rows).find((r) => r.key === key)
  const target = list.find((s) => s.key === to.section)
  if (!row || !target) return null
  // Under its own heading it is saved as nothing, and goes on following the service.
  const place = target.key === row.home ? '' : target.key
  const others = target.rows.map((r) => r.key).filter((k) => k !== key)
  const beside = to.row === undefined ? -1 : others.indexOf(to.row)
  if (beside === -1) {
    // Dropped on itself: it stays exactly where it is.
    if (to.row === key) return null
    return { place, channels: channels.filter((k) => k !== key) }
  }
  others.splice(to.after ? beside + 1 : beside, 0, key)
  return { place, channels: [...channels.filter((k) => !others.includes(k)), ...others] }
}

/**
 * Puts the sections in the order somebody chose, as far as that order goes.
 *
 * Named keys first in the order they were named, then everything else in the
 * order it would have had anyway. A dragged list is saved whole, so the second
 * half is empty until a heading appears that nobody has placed yet - a new
 * Discord category, or a heading just created - and one of those arriving at
 * the end is both predictable and easy to undo by dragging it.
 *
 * The unheaded section is exempt and stays first whatever the order says.
 */
function applyOrder(list: CategorySection[], order: string[]): CategorySection[] {
  if (order.length === 0) return list
  const rank = new Map(order.map((key, i) => [key, i]))
  const loose = list.filter((s) => s.key === LOOSE_KEY)
  const rest = list.filter((s) => s.key !== LOOSE_KEY)
  const placed = order.map((key) => rest.find((s) => s.key === key)).filter((s): s is CategorySection => !!s)
  const unplaced = rest.filter((s) => !rank.has(s.key))
  return [...loose, ...placed, ...unplaced]
}

/**
 * The order to save after dragging one heading onto another.
 *
 * The same rule the server rail uses, and for the same reason: the dragged
 * thing takes the target's place, and whatever was there shuffles aside in
 * the direction the drag came from. Dropping onto the last heading therefore
 * means "put it last", which is the gesture people try first and the one the
 * rail had to grow a separate drop zone for.
 */
export function reorderCategories(
  list: CategorySection[],
  draggedKey: string,
  targetKey: string
): string[] {
  const keys = list.filter((s) => s.key !== LOOSE_KEY).map((s) => s.key)
  const from = keys.indexOf(draggedKey)
  const to = keys.indexOf(targetKey)
  if (from === -1 || to === -1 || from === to) return keys
  keys.splice(to, 0, keys.splice(from, 1)[0])
  return keys
}
