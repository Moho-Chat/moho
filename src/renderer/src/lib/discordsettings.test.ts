import { describe, expect, it } from 'vitest'
import {
  canTogglePermission,
  isChallengeBlock,
  reorderBucketPositions,
  reorderCategoryPositions,
  reorderEditableRoles,
  visibleDiscordTabs
} from './discordsettings'

describe('discordsettings', () => {
  it('shows only tabs allowed by the account permissions', () => {
    const owner = visibleDiscordTabs({
      owner: true,
      server: true,
      channels: true,
      roles: true,
      permissions: true,
      bans: true,
      invites: true,
      audit: true
    })
    expect(owner.map(([id]) => id)).toEqual(['overview', 'channels', 'roles', 'bans', 'invites', 'audit'])

    const banAndAuditOnly = visibleDiscordTabs({
      owner: false,
      server: false,
      channels: false,
      roles: false,
      permissions: false,
      bans: true,
      invites: true,
      audit: true
    })
    expect(banAndAuditOnly.map(([id]) => id)).toEqual(['bans', 'invites', 'audit'])

    const none = visibleDiscordTabs({
      owner: false,
      server: false,
      channels: false,
      roles: false,
      permissions: false,
      bans: false,
      invites: false,
      audit: false
    })
    expect(none).toEqual([])
  })

  it('reorders channels strictly within their text or voice bucket', () => {
    const section = [
      { id: '1', voice: false },
      { id: '2', voice: false },
      { id: '3', voice: true },
      { id: '4', voice: true }
    ]
    expect(reorderBucketPositions(section, '2', -1, 'cat1')).toEqual([
      { id: '2', position: 0, parentId: 'cat1' },
      { id: '1', position: 1, parentId: 'cat1' }
    ])
    // Voice channel cannot move up into the text bucket.
    expect(reorderBucketPositions(section, '3', -1, 'cat1')).toBeNull()
    expect(reorderBucketPositions(section, '3', 1, null)).toEqual([
      { id: '4', position: 0, parentId: null },
      { id: '3', position: 1, parentId: null }
    ])
  })

  it('reorders categories in one positions payload', () => {
    const cats = [{ id: '10' }, { id: '20' }, { id: '30' }]
    expect(reorderCategoryPositions(cats, '10', -1)).toBeNull()
    expect(reorderCategoryPositions(cats, '20', 1)).toEqual([
      { id: '10', position: 0 },
      { id: '30', position: 1 },
      { id: '20', position: 2 }
    ])
  })

  it('reorders only editable roles below own highest role', () => {
    const roles = [
      { id: 'admin', editable: false },
      { id: 'mod', editable: false },
      { id: 'helper', editable: true },
      { id: 'member', editable: true }
    ]
    expect(reorderEditableRoles(roles, 'mod', 1)).toBeNull()
    expect(reorderEditableRoles(roles, 'helper', -1)).toBeNull()
    expect(reorderEditableRoles(roles, 'member', -1)).toEqual(['member', 'helper'])
  })

  it('gates permission toggles to what the account holds unless admin/owner', () => {
    expect(canTogglePermission(true, [], 'ADMINISTRATOR')).toBe(true)
    expect(canTogglePermission(false, ['SEND_MESSAGES'], 'SEND_MESSAGES')).toBe(true)
    expect(canTogglePermission(false, ['SEND_MESSAGES'], 'BAN_MEMBERS')).toBe(false)
  })

  it('detects captcha and two-factor challenge blocks', () => {
    expect(isChallengeBlock({ ok: false, blocked: 'captcha', message: 'Use discord.com', url: 'https://discord.com/channels/1' })).toBe(true)
    expect(isChallengeBlock({ ok: false, blocked: 'mfa', message: 'Use discord.com', url: 'https://discord.com/channels/1' })).toBe(true)
    expect(isChallengeBlock({ ok: true })).toBe(false)
    expect(isChallengeBlock(null)).toBe(false)
  })
})
