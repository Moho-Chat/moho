import { useChat, useMapPref } from './hooks'
import { arrangedHere, LOOSE_KEY, whereabouts, type CustomCategory } from '../lib/categories'
import { isDirectMessage } from '../lib/groups'
import type { BufferEntry } from './store'

const NONE: string[] = []

/**
 * Taking a conversation out of the heading it is under in its server's list,
 * and putting it back, for a menu that is not on that list.
 */
export function useFiling(buffer: BufferEntry): { onUnfile?: () => void; onPutBack?: () => void } {
  const accounts = useChat((s) => s.accounts)
  const groups = useChat((s) => s.groups)
  const [custom] = useMapPref<CustomCategory[]>('customCategories')
  const [assignment, setAssignment] = useMapPref<string>('channelCategory')
  const [removed] = useMapPref<string[]>('removedCategories')

  const group = groups.find((g) => g.id === buffer.groupId)
  const service = accounts.find((a) => a.id === buffer.accountId)?.service
  if (!group || isDirectMessage(buffer) || !arrangedHere(group, service)) {
    return assignment[buffer.id] ? { onUnfile: () => setAssignment(buffer.id, '') } : {}
  }
  const { key, at, home } = whereabouts(buffer, group.id, custom[group.id] ?? [], assignment, {
    removed: removed[group.id] ?? NONE,
    channels: NONE
  })
  return {
    onUnfile: at === LOOSE_KEY ? undefined : () => setAssignment(key, home === LOOSE_KEY ? '' : LOOSE_KEY),
    onPutBack: at === home || home === LOOSE_KEY ? undefined : () => setAssignment(key, '')
  }
}
