/**
 * What to call a reaction, and who to say gave it.
 */

import { steamTokenOf } from './format'

/**
 * The name to show for a reaction's emoji. A custom one carries its own, in
 * the token it is stored as (`<:name:id>`, or `<a:name:id>` when it moves); a
 * Unicode one is looked up, and with no name to give is shown as itself.
 */
/**
 * A Kiwi Farms reaction as the daemon holds it: `[sneedchat:reaction:<code>:<title>:<picture>]`, the picture a
 * cached file (empty while it has not been fetched).
 */
export function sneedchatReactionOf(emoji: string): { code: string; title: string; path: string } | null {
  const m = emoji.match(/^\[sneedchat:reaction:([A-Za-z0-9_-]{1,64}):([A-Za-z0-9 ]*):((?:file:\/\/(?:\/(?![\\/])|[A-Za-z]:[\\/])[^\]\s]*[\\/]sneedchat-avatars[\\/][A-Za-z0-9._-]+(?:#\d+)?)?)\]$/)
  return m ? { code: m[1], title: m[2], path: m[3] } : null
}

/**
 * A server's own emoji as the daemon holds it for Stoat, Fluxer, Mattermost and Slack: `[service:emoji:name:file://...]`,
 * the picture a file in that service's own cache. Only a local path is taken, never a network share (#345).
 * When `service` is supplied, only tokens belonging to that service are accepted (C2).
 */
export function serviceEmojiOf(emoji: string, service?: string): { name: string; path: string } | null {
  const m = emoji.match(/^\[(stoat|fluxer|mattermost|slack):emoji:([A-Za-z0-9_+'-]{1,64}):(file:\/\/(?:\/(?![\\/])|[A-Za-z]:[\\/])[^\]\s]*[\\/](stoat|fluxer|mattermost|slack)-media[\\/][A-Za-z0-9._-]+)\]$/)
  if (!m || m[1] !== m[4]) return null
  if (service && m[1] !== service) return null
  return { name: m[2], path: m[3] }
}

export function reactionLabel(emoji: string, unicodeNames: ReadonlyMap<string, string> = new Map()): string {
  const custom = emoji.match(/^<a?:([A-Za-z0-9_~]{2,32}):\d+>$/)
  if (custom) return `:${custom[1]}:`
  const own = serviceEmojiOf(emoji)
  if (own) return `:${own.name}:`
  const steam = steamTokenOf(emoji)
  if (steam) return `:${steam.name}:`
  // Kiwi Farms' own reactions, named by the site ("Agree"), or by code when the name is not known.
  const sneed = sneedchatReactionOf(emoji)
  if (sneed) return sneed.title || sneed.code
  const name = unicodeNames.get(emoji)
  return name ? `:${name}:` : emoji
}

/**
 * The sentence for the tooltip over a reaction, as Discord words it: who, up
 * to three by name, and how many more. Where nobody is named - not asked yet,
 * or the service cannot say - it says how many, and no more.
 */
export function reactorsSentence(label: string, names: string[], total: number): string {
  const shown = names.slice(0, 3)
  if (shown.length === 0) {
    return `${total} ${total === 1 ? 'person' : 'people'} reacted with ${label}`
  }
  const rest = Math.max(0, total - shown.length)
  if (rest > 0) return `${shown.join(', ')} and ${rest} ${rest === 1 ? 'other' : 'others'} reacted with ${label}`
  if (shown.length === 1) return `${shown[0]} reacted with ${label}`
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]} reacted with ${label}`
}

/**
 * Whether an IRC message's id is one the daemon made up because the server sent none - seconds, a dot, a
 * sequence number (nobilis's `next_message_id`). An IRC reaction names its message by the server's id, so a
 * message without one has nothing to react to.
 */
export function isLocalIrcId(id: string): boolean {
  return /^\d+\.\d+$/.test(id)
}
