import { useEffect } from 'react'
import { useChat, usePref, usePrefsReady } from './hooks'
import { DM_GROUP_ID } from '../lib/groups'
import type { CustomCategory } from '../lib/categories'
import { planDmCategories } from '../lib/dmcategories'
import { seedSteamFolders } from '../lib/steamgroups'
import { useStore } from './hooks'

// Held at module level: a fresh array as a fallback each render reads as a
// change every time.
const NO_CATEGORIES: Record<string, CustomCategory[]> = {}
const NO_ASSIGNMENT: Record<string, string> = {}
const NO_IDS: string[] = []

/**
 * Keeps the direct-messages page sorted by account. See lib/dmcategories.ts
 * for what it does and, as much, what it leaves alone.
 *
 * Mounted once, in the main window: it writes the same preferences the page
 * reads, and a second window doing it too would be two writers.
 */
export function useDmCategories(): void {
  const ready = usePrefsReady()
  const store = useStore()
  const accounts = useChat((s) => s.accounts)
  const buffers = useChat((s) => s.buffers)
  const steamGroups = useChat((s) => s.steamGroups)
  const [categories, setCategories] = usePref<Record<string, CustomCategory[]>>('customCategories', NO_CATEGORIES)
  const [assignment, setAssignment] = usePref<Record<string, string>>('channelCategory', NO_ASSIGNMENT)
  const [filed, setFiled] = usePref<string[]>('dmAutoFiled', NO_IDS)
  const [made, setMade] = usePref<string[]>('dmHeadingsMade', NO_IDS)
  const [seeded, setSeeded] = usePref<string[]>('steamFoldersSeeded', NO_IDS)

  // A Steam account's groups, asked for when it connects: it also says them on
  // its own, but not necessarily after this window is listening.
  const connectedSteam = accounts.filter((a) => a.service === 'steam' && a.state === 'connected').map((a) => a.id).join(',')
  useEffect(() => {
    for (const id of connectedSteam.split(',').filter(Boolean)) store.loadSteamGroups(id)
  }, [connectedSteam, store])

  // The same for a Telegram account's folders, which the account's page draws as its categories.
  const connectedTelegram = accounts.filter((a) => a.service === 'telegram' && a.state === 'connected').map((a) => a.id).join(',')
  useEffect(() => {
    for (const id of connectedTelegram.split(',').filter(Boolean)) store.loadTelegramFolders(id)
  }, [connectedTelegram, store])

  // And who is in a Stoat account's calls.
  const connectedStoat = accounts.filter((a) => (a.service === 'stoat' || a.service === 'fluxer' || a.service === 'mattermost' || a.service === 'slack') && a.state === 'connected').map((a) => a.id).join(',')
  useEffect(() => {
    for (const id of connectedStoat.split(',').filter(Boolean)) store.loadStoatVoice(id)
  }, [connectedStoat, store])

  useEffect(() => {
    if (!ready) return
    // The account headings first, then the Steam groups on top of what they
    // made: one write for both, so neither is lost to the other.
    const dm = planDmCategories(accounts, buffers, {
      categories: categories[DM_GROUP_ID] ?? [],
      assignment,
      filed,
      made
    })
    const steam = seedSteamFolders(accounts, buffers, steamGroups, {
      categories: dm?.categories ?? categories[DM_GROUP_ID] ?? [],
      assignment: dm?.assignment ?? assignment,
      seeded
    })
    if (!dm && !steam) return
    const next = steam ?? dm!
    setCategories({ ...categories, [DM_GROUP_ID]: next.categories })
    setAssignment(next.assignment)
    if (dm) {
      setFiled(dm.filed)
      setMade(dm.made)
    }
    if (steam) setSeeded(steam.seeded)
  }, [ready, accounts, buffers, steamGroups, categories, assignment, filed, made, seeded, setCategories, setAssignment, setFiled, setMade, setSeeded])
}
