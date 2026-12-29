/**
 * Pure rules for Discord's server settings window: which tabs are offered for the account's permissions, how a single
 * click builds one reorder request for channels, categories or editable roles, and how captcha/two-factor refusals
 * are recognized.
 */

export type DiscordTab = 'overview' | 'channels' | 'roles' | 'bans' | 'invites' | 'audit'

export interface DiscordCan {
  owner: boolean
  server: boolean
  channels: boolean
  roles: boolean
  permissions: boolean
  bans?: boolean
  invites?: boolean
  revokeInvites?: boolean
  audit: boolean
  allPermissions?: boolean
}

export interface ChallengeBlock {
  ok: false
  blocked: 'captcha' | 'mfa'
  message: string
  url: string
}

export function isChallengeBlock(value: unknown): value is ChallengeBlock {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (v.blocked === 'captcha' || v.blocked === 'mfa') && typeof v.message === 'string' && typeof v.url === 'string'
}

/** Which pages a Discord account may see, based solely on what its permissions allow. */
export function visibleDiscordTabs(can: DiscordCan): [DiscordTab, string][] {
  const out: [DiscordTab, string][] = []
  if (can.server) out.push(['overview', 'Overview'])
  if (can.channels || can.permissions) out.push(['channels', 'Channels'])
  if (can.roles) out.push(['roles', 'Roles'])
  if (can.bans) out.push(['bans', 'Bans'])
  if (can.invites) out.push(['invites', 'Invites'])
  if (can.audit) out.push(['audit', 'Audit log'])
  return out
}

export interface PositionItem {
  id: string
  position: number
  parentId?: string | null
}

/**
 * Computes the single `PATCH /guilds/{id}/channels` positions list for moving a channel up (`by = -1`) or down
 * (`by = 1`) within its section and sorting bucket (text/announcement/forum/media together; voice/stage together, per
 * Discord's Modify Guild Channel Positions rules). Returns `null` if the move is out of bounds.
 */
export function reorderBucketPositions(
  sectionChannels: { id: string; voice: boolean }[],
  channelId: string,
  by: -1 | 1,
  parentId: string | null
): PositionItem[] | null {
  const target = sectionChannels.find((c) => c.id === channelId)
  if (!target) return null
  const bucket = sectionChannels.filter((c) => c.voice === target.voice).map((c) => c.id)
  const at = bucket.indexOf(channelId)
  const to = at + by
  if (at < 0 || to < 0 || to >= bucket.length) return null
  ;[bucket[at], bucket[to]] = [bucket[to], bucket[at]]
  return bucket.map((id, position) => ({ id, position, parentId }))
}

/** Computes the single `PATCH /guilds/{id}/channels` positions list for moving a category up or down. */
export function reorderCategoryPositions(categories: { id: string }[], categoryId: string, by: -1 | 1): PositionItem[] | null {
  const ids = categories.map((c) => c.id)
  const at = ids.indexOf(categoryId)
  const to = at + by
  if (at < 0 || to < 0 || to >= ids.length) return null
  ;[ids[at], ids[to]] = [ids[to], ids[at]]
  return ids.map((id, position) => ({ id, position }))
}

/**
 * Computes the new order of editable roles after moving `roleId` up (`by = -1`) or down (`by = 1`) strictly within
 * the roles this account may edit (never crossing a higher or equal role). Returns `null` if not movable.
 */
export function reorderEditableRoles(roles: { id: string; editable?: boolean }[], roleId: string, by: -1 | 1): string[] | null {
  const movable = roles.filter((r) => r.editable !== false).map((r) => r.id)
  const at = movable.indexOf(roleId)
  const to = at + by
  if (at < 0 || to < 0 || to >= movable.length) return null
  ;[movable[at], movable[to]] = [movable[to], movable[at]]
  return movable
}

/** Whether a non-admin account may toggle a given permission key. */
export function canTogglePermission(canAll: boolean | undefined, ownPermissions: string[] | undefined, key: string): boolean {
  if (canAll) return true
  if (!ownPermissions) return true
  return ownPermissions.includes(key)
}
