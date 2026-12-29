import type { RailGroup } from './groups'
import { steamGroupOfRail } from './steamchat'

/** What the service calls a server's settings; null where there is no server to have any. */
export function serverSettingsLabel(group: Pick<RailGroup, 'id' | 'service' | 'kind'>): string | null {
  if (steamGroupOfRail(group.id)) return 'Group settings'
  if (group.kind !== 'guild') return null
  if (group.service === 'fluxer') return 'Community settings'
  return group.service === 'stoat' || group.service === 'discord' ? 'Server settings' : null
}
