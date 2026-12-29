import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { store, type ChatState } from './store'
import { listInvitations, type Invitation } from '../lib/invitations'
import type { MenuEntry } from '../components/ContextMenu'
import { ask } from '../lib/ask'
import type { RailGroup } from '../lib/groups'
import { serverSettingsLabel } from '../lib/serversettings'

/**
 * Slice subscription. The selector must return something referentially stable
 * across unrelated updates - i.e. a field off the state object, not a freshly
 * built array - or React will re-render on every store change.
 */
export function useChat<T>(selector: (state: ChatState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    useCallback(() => selector(store.getSnapshot()), [selector])
  )
}

export function useStore(): typeof store {
  return store
}

/**
 * Whether the log is drawn in the comfy family (comfy, and bubbles with it) as
 * against classic. The lists beside it follow: comfy has faces and a line of
 * what somebody is doing, classic is names, as on IRC.
 */
export function useComfy(): boolean {
  const [mode] = usePref<'classic' | 'comfy' | 'bubbles'>('display.messageMode', 'comfy')
  return mode !== 'classic'
}

/** Everything waiting on a yes or a no, from every service. */
export function useInvitations(): Invitation[] {
  const rooms = useChat((s) => s.matrixInvites)
  const friends = useChat((s) => s.friendRequests)
  const discordFriends = useChat((s) => s.discordFriends)
  const verification = useChat((s) => s.matrixVerification)
  const accounts = useChat((s) => s.accounts)
  return useMemo(
    () =>
      listInvitations(
        { rooms, friends, discordFriends, verification },
        accounts.filter((a) => !a.disconnected)
      ),
    [rooms, friends, discordFriends, verification, accounts]
  )
}

const identity = (s: ChatState): ChatState => s

export function useChatState(): ChatState {
  return useChat(identity)
}

/**
 * Durable UI preferences, mirrored from main. Reads are synchronous against a
 * local cache after the initial load; writes go through to main, which is the
 * single owner of the file.
 */
let prefsCache: Record<string, unknown> | null = null
const prefsListeners = new Set<() => void>()

/**
 * A setting changed in another window.
 *
 * Subscribed once for the lifetime of the page rather than per hook: this
 * cache is the page's, not any one component's, and the windows sharing it are
 * sharing one file in main.
 */
window.moho.prefs.onChange((key, value) => {
  if (!prefsCache) return
  prefsCache[key] = value
  for (const l of prefsListeners) l()
})

async function ensurePrefsLoaded(): Promise<void> {
  if (prefsCache) return
  prefsCache = await window.moho.prefs.getAll()
  for (const l of prefsListeners) l()
}

export function usePrefsReady(): boolean {
  const [ready, setReady] = useState(prefsCache !== null)
  useEffect(() => {
    if (prefsCache) return
    void ensurePrefsLoaded().then(() => setReady(true))
  }, [])
  return ready
}

export function usePref<T>(key: string, fallback: T): [T, (value: T) => void] {
  const subscribe = useCallback((listener: () => void) => {
    prefsListeners.add(listener)
    return () => prefsListeners.delete(listener)
  }, [])
  const getSnapshot = useCallback((): T => {
    if (!prefsCache || !(key in prefsCache)) return fallback
    return prefsCache[key] as T
  }, [key, fallback])

  const value = useSyncExternalStore(subscribe, getSnapshot)

  const setValue = useCallback(
    (next: T) => {
      if (!prefsCache) prefsCache = {}
      prefsCache[key] = next
      void window.moho.prefs.set(key, next)
      for (const l of prefsListeners) l()
    },
    [key]
  )

  return [value, setValue]
}

/** Toggle membership of `id` in a persisted string array (pins, mutes, hides). */
export function useIdSetPref(key: string): [string[], (id: string) => void, (id: string) => boolean] {
  const [list, setList] = usePref<string[]>(key, [])
  const toggle = useCallback(
    (id: string) => {
      setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
    },
    [list, setList]
  )
  const has = useCallback((id: string) => list.includes(id), [list])
  return [list, toggle, has]
}

export function useMapPref<T>(key: string): [Record<string, T>, (k: string, v: T) => void] {
  const [map, setMap] = usePref<Record<string, T>>(key, {})
  const setKey = useCallback((k: string, v: T) => setMap({ ...map, [k]: v }), [map, setMap])
  return [map, setKey]
}

/** The currently open buffer, or null. */
export function useActiveBuffer() {
  const buffers = useChat((s) => s.buffers)
  const activeBufferId = useChat((s) => s.activeBufferId)
  return useMemo(
    () => buffers.find((b) => b.id === activeBufferId) ?? null,
    [buffers, activeBufferId]
  )
}

/**
 * What to say about an account that is not connected: the daemon's reason,
 * and - while it is waiting to try again - how long until it does, counted
 * down a second at a time. Once the wait is up and the attempt is under way,
 * it says so instead of a countdown stuck at zero.
 */
export function useConnectionDetail(accountId: string | undefined): string | undefined {
  const detail = useChat((s) => (accountId ? s.connectionDetail[accountId] : undefined))
  const retryAt = useChat((s) => (accountId ? s.connectionRetryAt[accountId] : undefined))
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!retryAt) return
    setNow(Date.now())
    const timer = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= retryAt) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [retryAt])
  if (!detail || !retryAt) return detail
  const left = Math.ceil((retryAt - now) / 1000)
  return left > 0 ? `${detail} - reconnecting in ${left}s` : `${detail} - reconnecting…`
}

/**
 * The menu entry that opens the settings of `group`, or null where there is none to offer: on the rail tile's menu, and
 * on the one behind the server's name above the channel list. On Discord that is up to the
 * account's permissions there, which the daemon is asked for whenever `asked` changes to something other than false.
 */
export function useServerSettings(group: RailGroup | null | undefined, asked: unknown): MenuEntry | null {
  const store = useStore()
  const label = group ? serverSettingsLabel(group) : null
  const discordId = label && group?.service === 'discord' ? group.id : null
  const bufferId = useChat((s) => (discordId ? s.buffers.find((b) => b.groupId === discordId)?.id : undefined))
  const [allowed, setAllowed] = useState<string | null>(null)
  useEffect(() => {
    if (!discordId || !bufferId || asked === false) return
    let alive = true
    void ask<{ canOpenSettings?: boolean }>('getDiscordPowers', { bufferId })
      .then((p) => alive && setAllowed(p?.canOpenSettings ? discordId : null))
      .catch(() => alive && setAllowed(null))
    return () => {
      alive = false
    }
  }, [discordId, bufferId, asked])
  if (!group || !label || (discordId && allowed !== discordId)) return null
  const { id, accountId } = group
  return { label, icon: 'settings', onClick: () => store.openServerSettings({ id, accountId }) }
}
