import { parseTelegramTarget, type DeepLink } from '../../../shared/deeplink'
import type { Account, Buffer } from '../../../shared/wire'
import { ircNetworkFor } from './networks'

/** Screen box of a clicked link or button, used to anchor the confirmation next to the click. */
export interface DeepLinkAnchor {
  x: number
  y: number
  w: number
  h: number
}

/** Measures an element's viewport rect as a DeepLinkAnchor. */
export function rectAnchor(el: Element | null | undefined): DeepLinkAnchor | undefined {
  if (!el || typeof el.getBoundingClientRect !== 'function') return undefined
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}

/** Whether two IRC hosts belong to the same known network (or have the same host). */
export function sameIrcNetwork(a: string, b: string): boolean {
  const left = a.toLowerCase().replace(/:\d+$/, '')
  const right = b.toLowerCase().replace(/:\d+$/, '')
  if (left === right) return true
  const na = ircNetworkFor(left)
  const nb = ircNetworkFor(right)
  return !!na && !!nb && na.id === nb.id
}

/**
 * Choosing which account handles a deep link (issue 372, D19).
 *
 * Deep links must never fall back to a disconnected account or silently pick
 * whichever account happens to come first in a map. Only connected accounts
 * matching the link are eligible, ordered deterministically; when more than
 * one fits, the user is asked which one to use.
 *
 * Kept behind one pure function (`chooseDeepLinkAccount`) so deep-link
 * confirmation flows (C3) reuse the exact same account selection logic.
 */

export type DeepLinkAccountChoice =
  | { kind: 'none'; hasDisconnected: boolean }
  | { kind: 'one'; account: Account }
  | { kind: 'choose'; accounts: Account[]; suggestedId?: string }

/** Unified confirmation + account-choice state shown before an action deep link or card (C3, C15, D19). */
export interface DeepLinkPrompt {
  /** Parsed deep link when triggered from a deep link or Meet card; omitted for non-standard invite cards. */
  link?: DeepLink
  url: string
  /** Short plain question heading, e.g. "Join Stoat server?" */
  title: string
  /** Parsed target (server, room, invite code, meeting code), never the link's label. */
  target: string
  /** Optional short plain note (e.g. microphone/camera notice for calls). */
  note?: string
  /** Icon name for the card header. */
  icon: 'link' | 'videocam' | 'call'
  /** Confirm button label, e.g. "Join server", "Join call", "Add contact". */
  confirmLabel: string
  /** Connected accounts that fit (may be empty only when `allowGuest` is true). */
  accounts: Account[]
  /** Pre-selected account id when several fit, or the sole account id when one fits. */
  suggestedId?: string
  /** True for a Meet card when no Google Chat account is connected and guest join is offered. */
  allowGuest?: boolean
  /** Click anchor for placing the question right next to the gesture; absent for OS-delivered links. */
  anchor?: DeepLinkAnchor
}

function matchesDeepLink(link: DeepLink, account: Account): boolean {
  switch (link.service) {
    case 'googlechat':
    case 'googlemeet':
      return account.service === 'googlechat'
    case 'stoat':
      return account.service === 'stoat'
    case 'signal':
      return account.service === 'signal'
    case 'xmpp':
      return account.service === 'xmpp'
    case 'telegram':
      return account.service === 'telegram'
    case 'kick':
      return account.service === 'kick'
    case 'irc':
      return account.service === 'irc' && sameIrcNetwork(account.id.slice(account.id.indexOf('@') + 1), link.host)
  }
}

function compareAccounts(a: Account, b: Account): number {
  const byName = (a.displayName || a.id).localeCompare(b.displayName || b.id)
  return byName !== 0 ? byName : a.id.localeCompare(b.id)
}

/** Connected accounts that can handle this deep link, in deterministic order. */
export function deepLinkCandidates(link: DeepLink, accounts: readonly Account[]): Account[] {
  return accounts.filter((a) => a.state === 'connected' && !a.disconnected && matchesDeepLink(link, a)).sort(compareAccounts)
}

/**
 * Decides which connected account should handle a deep link.
 *
 * - Never returns a disconnected account.
 * - Returns `{ kind: 'one', account }` when exactly one connected account fits.
 * - Returns `{ kind: 'choose', accounts, suggestedId }` when several connected
 *   accounts fit, so the caller asks the user rather than guessing.
 */
export function chooseDeepLinkAccount(
  link: DeepLink,
  accounts: readonly Account[],
  activeAccountId?: string | null
): DeepLinkAccountChoice {
  const matching = accounts.filter((a) => matchesDeepLink(link, a))
  const connected = matching.filter((a) => a.state === 'connected' && !a.disconnected).sort(compareAccounts)
  if (connected.length === 0) {
    return { kind: 'none', hasDisconnected: matching.length > 0 }
  }
  if (connected.length === 1) {
    return { kind: 'one', account: connected[0] }
  }
  const suggested = activeAccountId && connected.some((a) => a.id === activeAccountId) ? activeAccountId : undefined
  return { kind: 'choose', accounts: connected, suggestedId: suggested }
}

/** Connected Discord accounts eligible for GIF search, in deterministic order. */
export function connectedDiscordAccounts(accounts: readonly Account[]): Account[] {
  return accounts.filter((a) => a.service === 'discord' && a.state === 'connected' && !a.disconnected).sort(compareAccounts)
}

/** Human-readable account name with route indicator so distinct identities stay clear. */
export function deepLinkAccountLabel(account: Account, routeKind?: 'tor' | 'proxy'): string {
  const name = account.displayName || account.id
  if (account.useTor || account.routeLevel === 'strict' || account.routeLevel === 'service') {
    const via = routeKind === 'proxy' ? 'Proxy' : 'Tor'
    return `${name} (${via})`
  }
  return name
}

/** Short plain-word description of the parsed target (never the link's label). */
export function describeDeepLinkTarget(link: DeepLink): string {
  switch (link.service) {
    case 'telegram': {
      const parsed = parseTelegramTarget(link.url)
      if (!parsed) return link.url
      if (parsed.kind === 'invite') return `t.me/+${parsed.target}`
      if (parsed.kind === 'private') {
        return `t.me/c/${parsed.target}${parsed.post ? `/${parsed.post}` : ''}`
      }
      return `@${parsed.target}${parsed.post ? ` (post #${parsed.post})` : ''}`
    }
    case 'xmpp':
      return link.jid
    case 'stoat':
      return `stoat.chat/invite/${link.code}`
    case 'signal':
      return link.call ? 'signal.link/call' : 'signal.group'
    case 'googlechat':
      return `chat.google.com/${link.kind === 'dm' ? 'dm' : 'room'}/${link.id}${link.messageId ? ` (message ${link.messageId})` : ''}`
    case 'googlemeet':
      return `meet.google.com/${link.code}`
    case 'kick':
      return `kick.com/${link.handle}`
    case 'irc': {
      const server = link.port ? `${link.host}:${link.port}` : link.host
      return link.channels.length > 0 ? `${link.channels.join(', ')} on ${server}` : server
    }
  }
}

/**
 * Finds an already-open conversation matching this deep link on `accountId`,
 * when following the link would only navigate to that conversation without joining
 * or subscribing to anything new (C3).
 */
export function findExistingBufferForDeepLink(
  link: DeepLink,
  accountId: string,
  buffers: readonly Buffer[]
): Buffer | null {
  switch (link.service) {
    case 'googlechat':
      return (
        buffers.find(
          (b) =>
            b.accountId === accountId &&
            (b.remoteId === `space:${link.id}` || b.remoteId === `dm:${link.id}` || b.remoteId === link.id)
        ) ?? null
      )
    case 'kick': {
      const want = link.handle.toLowerCase()
      return (
        buffers.find(
          (b) =>
            b.accountId === accountId &&
            (b.remoteId?.toLowerCase() === want || b.name.replace(/^#/, '').toLowerCase() === want)
        ) ?? null
      )
    }
    case 'xmpp': {
      if (link.action !== 'join' && link.action !== 'message') return null
      const want = link.jid.toLowerCase()
      return (
        buffers.find(
          (b) => b.accountId === accountId && (b.remoteId?.toLowerCase() === want || b.name.toLowerCase() === want)
        ) ?? null
      )
    }
    case 'irc': {
      if (link.channels.length === 0) return null
      const matched: Buffer[] = []
      for (const ch of link.channels) {
        const want = ch.toLowerCase()
        const found = buffers.find((b) => b.accountId === accountId && b.name.toLowerCase() === want)
        if (!found) return null
        matched.push(found)
      }
      return matched[0] ?? null
    }
    case 'telegram': {
      const parsed = parseTelegramTarget(link.url)
      if (!parsed || parsed.kind !== 'private') return null
      const full = `-100${parsed.target}`
      return (
        buffers.find(
          (b) =>
            b.accountId === accountId &&
            (b.remoteId === full ||
              b.remoteId === parsed.target ||
              b.remoteId?.startsWith(`${full}:`) ||
              b.remoteId?.startsWith(`${parsed.target}:`))
        ) ?? null
      )
    }
    case 'googlemeet':
    case 'stoat':
    case 'signal':
      return null
  }
}

/**
 * Whether following this deep link on `accountId` performs an action (joining a room/server/channel,
 * subscribing to a contact or channel, or joining a call) that requires user confirmation first (C3).
 *
 * Pure navigation (opening an already-joined conversation, a Telegram private post link,
 * an IRC server link with no channel, `xmpp:...?message` or `xmpp:...?register`, or prefilling
 * the Signal group join form) returns false.
 */
export function deepLinkRequiresConfirmation(
  link: DeepLink,
  accountId: string,
  buffers: readonly Buffer[]
): boolean {
  switch (link.service) {
    case 'googlemeet':
    case 'stoat':
      return true
    case 'signal':
      return Boolean(link.call)
    case 'xmpp':
      if (link.action === 'register' || link.action === 'message') return false
      if (link.action === 'roster' || link.action === 'subscribe') return true
      return findExistingBufferForDeepLink(link, accountId, buffers) === null
    case 'googlechat':
    case 'kick':
      return findExistingBufferForDeepLink(link, accountId, buffers) === null
    case 'irc':
      return link.channels.length > 0 && findExistingBufferForDeepLink(link, accountId, buffers) === null
    case 'telegram': {
      const parsed = parseTelegramTarget(link.url)
      if (parsed?.kind === 'private') return false
      return true
    }
  }
}

/**
 * Builds the single confirmation + account-choice prompt for a deep link or Meet card (C3, C15, D19).
 * Always displays the parsed target rather than any display label from the message.
 */
export function buildDeepLinkPrompt(
  link: DeepLink,
  url: string,
  accounts: Account[],
  opts: {
    suggestedId?: string
    video?: boolean
    micMuted?: boolean
    allowGuest?: boolean
    anchor?: DeepLinkAnchor
    navigationOnly?: boolean
  } = {}
): DeepLinkPrompt {
  const target = describeDeepLinkTarget(link)
  // Only an account that fits alone is chosen beforehand. Among several, the first in the list is nobody's choice: the
  // question starts with none marked, and its button waits for one (D19).
  const suggestedId = opts.suggestedId ?? (accounts.length === 1 ? accounts[0].id : undefined)

  if (opts.navigationOnly) {
    return {
      link,
      url,
      title: 'Choose an account',
      target,
      icon: 'link',
      confirmLabel: 'Open',
      accounts,
      suggestedId,
      anchor: opts.anchor
    }
  }

  switch (link.service) {
    case 'googlemeet': {
      const video = Boolean(opts.video)
      const note = video
        ? opts.micMuted
          ? 'Your camera will be used. Your microphone is muted.'
          : 'Your camera and microphone will be used.'
        : opts.micMuted
          ? 'Your microphone is muted.'
          : 'Your microphone will be on.'
      return {
        link,
        url,
        title: video ? 'Join Google Meet call with video?' : 'Join Google Meet call?',
        target,
        note,
        icon: 'videocam',
        confirmLabel: video ? 'Join with video' : 'Join call',
        accounts,
        suggestedId,
        allowGuest: opts.allowGuest,
        anchor: opts.anchor
      }
    }
    case 'stoat':
      return {
        link,
        url,
        title: 'Join Stoat server?',
        target,
        icon: 'link',
        confirmLabel: 'Join server',
        accounts,
        suggestedId,
        anchor: opts.anchor
      }
    case 'googlechat':
      return {
        link,
        url,
        title: link.kind === 'dm' ? 'Open Google Chat conversation?' : 'Join Google Chat space?',
        target,
        icon: 'link',
        confirmLabel: link.kind === 'dm' ? 'Open' : 'Join',
        accounts,
        suggestedId,
        anchor: opts.anchor
      }
    case 'kick':
      return {
        link,
        url,
        title: 'Join Kick channel?',
        target,
        note: 'This also opens the stream in your browser.',
        icon: 'link',
        confirmLabel: 'Join channel',
        accounts,
        suggestedId,
        anchor: opts.anchor
      }
    case 'telegram': {
      const parsed = parseTelegramTarget(link.url)
      if (parsed?.kind === 'invite') {
        return {
          link,
          url,
          title: 'Join Telegram chat?',
          target,
          icon: 'link',
          confirmLabel: 'Join',
          accounts,
          suggestedId,
          anchor: opts.anchor
        }
      }
      if (parsed?.kind === 'public') {
        return {
          link,
          url,
          title: 'Open Telegram chat?',
          target,
          note: 'If you are not in this chat yet, moho will join it.',
          icon: 'link',
          confirmLabel: 'Open',
          accounts,
          suggestedId,
          anchor: opts.anchor
        }
      }
      return {
        link,
        url,
        title: 'Open Telegram link?',
        target,
        icon: 'link',
        confirmLabel: 'Open',
        accounts,
        suggestedId,
        anchor: opts.anchor
      }
    }
    case 'xmpp': {
      if (link.action === 'join') {
        return {
          link,
          url,
          title: 'Join XMPP room?',
          target,
          icon: 'link',
          confirmLabel: 'Join room',
          accounts,
          suggestedId,
          anchor: opts.anchor
        }
      }
      if (link.action === 'roster' || link.action === 'subscribe') {
        return {
          link,
          url,
          title: 'Add XMPP contact?',
          target,
          note: 'This asks them to share presence.',
          icon: 'link',
          confirmLabel: 'Add contact',
          accounts,
          suggestedId,
          anchor: opts.anchor
        }
      }
      return {
        link,
        url,
        title: 'Open XMPP conversation?',
        target,
        icon: 'link',
        confirmLabel: 'Open',
        accounts,
        suggestedId,
        anchor: opts.anchor
      }
    }
    case 'irc':
      return {
        link,
        url,
        title: link.channels.length === 1 ? 'Join IRC channel?' : 'Join IRC channels?',
        target,
        icon: 'link',
        confirmLabel: 'Join',
        accounts,
        suggestedId,
        anchor: opts.anchor
      }
    case 'signal':
      return link.call
        ? {
            link,
            url,
            title: 'Join Signal call?',
            target,
            note: opts.micMuted ? 'Your microphone is muted.' : 'Your microphone will be on.',
            icon: 'call',
            confirmLabel: 'Join call',
            accounts,
            suggestedId,
            anchor: opts.anchor
          }
        : {
            link,
            url,
            title: 'Open Signal group link?',
            target,
            icon: 'link',
            confirmLabel: 'Open',
            accounts,
            suggestedId,
            anchor: opts.anchor
          }
  }
}

/** Formats a raw invite URL into a clean parsed host+path string for non-standard invite cards. */
export function describeInviteUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim())
    return `${u.host}${u.pathname}`.replace(/\/+$/, '') || rawUrl.trim()
  } catch {
    return rawUrl.trim()
  }
}
