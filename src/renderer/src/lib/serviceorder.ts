import {
  ancestorsOf,
  folderIdOf,
  folderRef,
  normalizedFolders,
  type RailDrop,
  type RailFolder,
  type RailGroup
} from './groups'

/**
 * A service's own order and folders, in the folder its badge heads.
 *
 * Discord keeps the order of an account's servers and the folders they are in
 * with the account, so moho shows the same: what is in the account's badge is
 * drawn as Discord has it, and changes when it is changed there. What somebody
 * arranged here wins, and the two are combined like this:
 *
 * - A server taken out of the badge - loose in the column, or in a folder made
 *   here - stays where it was put. Discord's folder shows the rest.
 * - A folder made here that sits in the badge stays, where the first of its
 *   servers comes in Discord's order: the rule the column has for folders.
 *   Anything in the badge that is not the account's comes last.
 * - The first thing moved by hand among what the badge holds makes the
 *   arrangement the person's from then on (`arranged`), starting from what was
 *   on screen. The badge's menu goes back to Discord's.
 *
 * The badge's saved list is not rewritten while the service is followed, so an
 * order somebody had given it before is still there to be used again.
 */

/** Each account's folders as its service has them, by account id. An account that is not in it has no order to follow. */
export type KeptFolders = Record<string, RailFolder[]>

/** What a folder the service keeps is called and coloured here, by its id. */
export type FolderLooks = Record<string, { name: string; colour?: string }>

export function withLooks(folders: RailFolder[], looks: FolderLooks): RailFolder[] {
  return folders.map((f) => (looks[f.id] ? { ...f, name: looks[f.id].name || f.name, colour: looks[f.id].colour } : f))
}

/** The account whose order a badge's folder follows, or could. */
export function keeperOf(folder: RailFolder, groups: RailGroup[], kept: KeptFolders): string | undefined {
  if (!folder.head) return undefined
  const account = groups.find((g) => g.id === folder.head)?.accountId
  return account !== undefined && kept[account] ? account : undefined
}

/** One badge's folder and the service's folders in it, as they are drawn. */
function drawnAs(badge: RailFolder, folders: RailFolder[], groups: RailGroup[], account: string, kept: RailFolder[]): RailFolder[] {
  const place = new Map(groups.filter((g) => g.accountId === account && g.kind === 'guild').map((g) => [g.id, g.position]))
  const direct = new Set(badge.members)
  const theirs = kept
    .filter((k) => !folders.some((f) => f.id === k.id))
    .map((k) => ({ ...k, members: k.members.filter((m) => direct.has(m)) }))
    .filter((k) => k.members.some((m) => place.has(m)))
  const inside = new Set(theirs.flatMap((k) => k.members))

  const byId = new Map(folders.map((f) => [f.id, f]))
  const first = (members: string[], seen: Set<string>): number =>
    Math.min(
      ...members.map((m) => {
        const inner = folderIdOf(m)
        if (inner === null) return place.get(m) ?? Infinity
        const folder = byId.get(inner)
        if (!folder || seen.has(inner)) return Infinity
        return first(folder.members, new Set([...seen, inner]))
      })
    )
  const placed = [
    ...badge.members.filter((m) => !inside.has(m)).map((ref) => ({ ref, at: first([ref], new Set()) })),
    // By all it holds on the service, those shown elsewhere here included, so taking its first server out does not move it.
    ...theirs.map((k) => ({ ref: folderRef(k.id), at: first(kept.find((x) => x.id === k.id)!.members, new Set()) }))
  ]
  placed.sort((a, b) => (a.at === b.at ? 0 : a.at - b.at))
  return [{ ...badge, members: placed.map((p) => p.ref) }, ...theirs]
}

/** The folders as they are drawn: the saved ones, with the service's order and folders in each badge that follows one. */
export function followed(saved: RailFolder[], groups: RailGroup[], kept: KeptFolders): RailFolder[] {
  const folders = normalizedFolders(saved)
  const added: RailFolder[] = []
  const out = folders.map((f) => {
    const account = f.arranged ? undefined : keeperOf(f, groups, kept)
    if (account === undefined) return f
    const [badge, ...theirs] = drawnAs(f, folders, groups, account, kept[account])
    added.push(...theirs)
    return badge
  })
  return [...out, ...added]
}

/** The folders to save once a badge's contents are arranged by hand, starting from what is on screen. */
export function arrangeByHand(saved: RailFolder[], groups: RailGroup[], kept: KeptFolders, badgeId: string): RailFolder[] {
  const folders = normalizedFolders(saved)
  const badge = folders.find((f) => f.id === badgeId)
  const account = badge && !badge.arranged ? keeperOf(badge, groups, kept) : undefined
  if (!badge || account === undefined) return saved
  const [drawn, ...theirs] = drawnAs(badge, folders, groups, account, kept[account])
  return [...folders.map((f) => (f.id === badgeId ? { ...drawn, arranged: true } : f)), ...theirs]
}

/** Stops following the service, with the badge's contents in the order last given them here. */
export function keepOwnOrder(saved: RailFolder[], badgeId: string): RailFolder[] {
  return saved.map((f) => (f.id === badgeId ? { ...f, arranged: true } : f))
}

/**
 * Follows the service again. The service's folders that had been arranged here
 * go, and their servers are the badge's again; folders made here stay, and so
 * does a server put somewhere else.
 */
export function followService(saved: RailFolder[], groups: RailGroup[], badgeId: string): RailFolder[] {
  const folders = normalizedFolders(saved)
  const badge = folders.find((f) => f.id === badgeId)
  const account = groups.find((g) => g.id === badge?.head)?.accountId
  if (!badge || account === undefined) return saved
  const copies = new Set(folders.filter((f) => f.id.startsWith(`${account}|folder:`)).map((f) => f.id))
  const own = (ref: string): boolean => ref.startsWith(`${account}|guild:`)
  const back = folders.filter((f) => copies.has(f.id)).flatMap((f) => f.members.filter(own))
  const spill = (ref: string): string[] => {
    const id = folderIdOf(ref)
    if (id === null || !copies.has(id)) return [ref]
    return folders.find((f) => f.id === id)!.members.filter((m) => !own(m)).flatMap(spill)
  }
  return folders
    .filter((f) => !copies.has(f.id))
    .map((f) => {
      const members = f.members.flatMap(spill)
      if (f.id !== badgeId) return { ...f, members }
      const { arranged: _, ...rest } = f
      return { ...rest, members: [...members, ...back] }
    })
}

/**
 * The saved folders made ready for `ref` to be moved to `to`, or folded
 * together with the server `onto`.
 *
 * Moved among what a badge that follows its service holds, that badge is
 * arranged by hand from here on. A folder of the service's moved out of it
 * becomes one of this window's, and the badge goes on following.
 */
export function readyToMove(
  saved: RailFolder[],
  groups: RailGroup[],
  kept: KeptFolders,
  ref: string,
  to: RailDrop | { kind: 'onto'; target: string }
): RailFolder[] {
  const drawn = followed(saved, groups, kept)
  /** The badges that follow a service around something, not counting itself. */
  const around = (r: string): RailFolder[] =>
    ancestorsOf(drawn, r)
      .map((id) => drawn.find((f) => f.id === id)!)
      .filter((f) => !f.arranged && keeperOf(f, groups, kept) !== undefined)
  const where = to.kind === 'end' ? undefined : to.kind === 'into' ? folderRef(to.folder) : to.target
  let badge = where === undefined ? undefined : around(where)[0]
  // Dropped on the badge it is in already: taken out of a folder in there, or put last.
  if (!badge && to.kind === 'into') badge = around(ref).find((f) => f.id === to.folder)
  if (badge) return arrangeByHand(saved, groups, kept, badge.id)

  const moving = folderIdOf(ref)
  if (moving === null || saved.some((f) => f.id === moving)) return saved
  const theirs = drawn.find((f) => f.id === moving)
  const from = around(ref)[0]
  if (!theirs || !from) return saved
  return [
    ...normalizedFolders(saved).map((f) =>
      f.id === from.id ? { ...f, members: [...f.members.filter((m) => !theirs.members.includes(m)), ref] } : f
    ),
    theirs
  ]
}
