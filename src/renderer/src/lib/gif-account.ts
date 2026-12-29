import type { Account } from '../../../shared/wire'
import { connectedDiscordAccounts } from './deeplink-account'

/** Durable preference mapping `<conversationAccountId>` -> `<discordAccountId>` for GIF search outside Discord. */
export const GIF_ACCOUNT_PREF = 'gif.discordAccounts'

export type GifAccountMap = Record<string, string>

/** Reads a validated `<conversationAccountId> -> <discordAccountId>` map from raw pref storage. */
export function readGifAccountMap(raw: unknown): GifAccountMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: GifAccountMap = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k && typeof v === 'string' && v) out[k] = v
  }
  return out
}

/**
 * Returns the remembered connected Discord account for `conversationAccountId`, or null.
 *
 * Never picks a Discord account automatically (not even when only one is connected)
 * and never returns a disconnected or offline Discord account.
 */
export function rememberedGifDiscordAccount(
  map: GifAccountMap | undefined,
  conversationAccountId: string,
  accounts: readonly Account[]
): Account | null {
  if (!map || !conversationAccountId || !Object.hasOwn(map, conversationAccountId)) return null
  const wanted = map[conversationAccountId]
  if (!wanted) return null
  return connectedDiscordAccounts(accounts).find((a) => a.id === wanted) ?? null
}

/**
 * Drops remembered Discord GIF-search choices whose Discord account was removed
 * or disconnected, or whose conversation account no longer exists.
 *
 * Entries pointing at a Discord account that is merely `connecting` (e.g. during
 * startup) are kept so a restart does not wipe a valid choice, though
 * `rememberedGifDiscordAccount` will still wait until it is `connected`.
 */
export function pruneGifAccountMap(
  map: GifAccountMap | undefined,
  accounts: readonly Account[]
): { next: GifAccountMap; changed: boolean } {
  const current = readGifAccountMap(map)
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const next: GifAccountMap = {}
  let changed = false
  for (const [convId, discordId] of Object.entries(current)) {
    const discord = byId.get(discordId)
    const convExists = byId.has(convId)
    const discordAlive =
      !!discord &&
      discord.service === 'discord' &&
      !discord.disconnected &&
      discord.state !== 'disconnected'
    if (convExists && discordAlive) {
      next[convId] = discordId
    } else {
      changed = true
    }
  }
  return { next, changed }
}

/** Immutably sets or clears the remembered Discord account for one conversation account. */
export function setGifAccountPref(
  map: GifAccountMap | undefined,
  conversationAccountId: string,
  discordAccountId: string | null
): GifAccountMap {
  const next = readGifAccountMap(map)
  if (!conversationAccountId) return next
  if (discordAccountId) next[conversationAccountId] = discordAccountId
  else delete next[conversationAccountId]
  return next
}
