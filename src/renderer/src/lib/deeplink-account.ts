import type { DeepLink } from '../../../shared/deeplink'
import type { Account } from '../../../shared/wire'
import { ircNetworkFor } from './networks'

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
 * confirmation flows (C3) can reuse the exact same account selection logic.
 */

export type DeepLinkAccountChoice =
  | { kind: 'none'; hasDisconnected: boolean }
  | { kind: 'one'; account: Account }
  | { kind: 'choose'; accounts: Account[]; suggestedId?: string }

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

/** Short plain-word description of where a deep link points. */
export function describeDeepLinkTarget(link: DeepLink): string {
  switch (link.service) {
    case 'telegram':
      return link.url
    case 'xmpp':
      return link.jid
    case 'stoat':
      return link.url
    case 'signal':
      return link.url
    case 'googlechat':
      return link.url
    case 'googlemeet':
      return link.url
    case 'kick':
      return `kick.com/${link.handle}`
    case 'irc':
      return link.channels.length > 0 ? `${link.host} (${link.channels.join(', ')})` : link.host
  }
}
