import { describe, expect, it } from 'vitest'
import {
  dissolveFolder,
  fileNewServers,
  folderRef,
  foldTogether,
  moveInRail,
  orderedGroups,
  railEntries,
  type RailDrop,
  type RailEntry,
  type RailFolder,
  type RailGroup,
  type RailLayout
} from './groups'
import { arrangeByHand, followed, followService, keepOwnOrder, readyToMove, withLooks, type KeptFolders } from './serviceorder'

const ME = 'discord:7'
const g = (n: string): string => `${ME}|guild:${n}`
const FOLDER = `${ME}|folder:5`
const BADGE = `badge:account:${ME}`

const server = (name: string, position: number, accountId = ME): RailGroup =>
  ({ id: `${accountId}|guild:${name}`, accountId, service: accountId.split(':')[0], kind: 'guild', name, position }) as RailGroup
const account = (id: string): RailGroup => ({ id: `account:${id}`, accountId: id, service: id.split(':')[0], kind: 'account', name: id, position: 1000 }) as RailGroup

/** Discord's order: e, then the folder with b and d in it, then a and c. */
const groups = [account(ME), server('e', 0), server('b', 1), server('d', 2), server('a', 3), server('c', 4), account('irc:1')]
const kept: KeptFolders = { [ME]: [{ id: FOLDER, name: 'Games', colour: '#3498db', members: [g('b'), g('d')] }] }
/** The badge as moho filed it before it knew of any order. */
const badge: RailFolder = { id: BADGE, name: 'me', head: `account:${ME}`, members: ['a', 'b', 'c', 'd', 'e'].map(g) }

const short = (id: string): string => id.replace(`${ME}|guild:`, '').replace(`${ME}|folder:`, 'their').replace(`badge:account:${ME}`, 'discord').replace('account:', '')
const outline = (entries: RailEntry[]): string =>
  entries.map((e) => (e.kind === 'group' ? short(e.id) : `${short(e.id)}[${outline(e.children)}]`)).join(' ')
const draw = (layout: RailLayout, from = groups, k = kept): string =>
  outline(railEntries(orderedGroups(from, layout.order), followed(layout.folders, from, k)))
const move = (layout: RailLayout, ref: string, to: RailDrop): RailLayout =>
  moveInRail(orderedGroups(groups, layout.order), { order: layout.order, folders: readyToMove(layout.folders, groups, kept, ref, to) }, ref, to)

const start: RailLayout = { order: [], folders: [badge] }

describe("Discord's order and folders", () => {
  it("are what the account's badge shows, without the saved list being touched", () => {
    expect(draw(start)).toBe('discord[e their5[b d] a c] irc:1')
    expect(followed(start.folders, groups, kept).find((f) => f.id === FOLDER)).toMatchObject({ name: 'Games', colour: '#3498db' })
    expect(start.folders[0].members).toEqual(['a', 'b', 'c', 'd', 'e'].map(g))
  })

  it('change when they change on Discord', () => {
    const moved = [account(ME), server('c', 0), server('a', 1), server('b', 2), server('d', 3), server('e', 4), account('irc:1')]
    expect(draw(start, moved, { [ME]: [{ id: `${ME}|folder:6`, name: 'New', members: [g('c'), g('a')] }] })).toBe('discord[their6[c a] b d e] irc:1')
  })

  it('are the order alone for an account with no folders, and nothing for one that says neither', () => {
    expect(draw(start, groups, { [ME]: [] })).toBe('discord[e b d a c] irc:1')
    expect(draw(start, groups, {})).toBe('discord[a b c d e] irc:1')
  })

  it('leave out a server that has been left, and a folder with none of its servers here', () => {
    const without = groups.filter((x) => x.id !== g('b') && x.id !== g('d'))
    expect(draw(start, without)).toBe('discord[e a c] irc:1')
  })

  it('place a server joined since, wherever it was filed', () => {
    const joined = [...groups, server('new', -1)]
    const folders = fileNewServers(joined, start)!
    expect(draw({ order: [], folders }, joined)).toBe('discord[new e their5[b d] a c] irc:1')
  })
})

describe('what is arranged here', () => {
  it('keeps a server taken out of the badge where it was put, and the badge goes on following', () => {
    const loose = move(start, g('b'), { kind: 'end' })
    expect(draw(loose)).toBe('discord[e their5[d] a c] irc:1 b')
    expect(loose.folders.some((f) => f.arranged)).toBe(false)
    // And back: dropped on the badge, it is where Discord has it.
    expect(draw(move(loose, g('b'), { kind: 'into', folder: BADGE }))).toBe('discord[e their5[b d] a c] irc:1')
  })

  it('keeps a folder made here, inside the badge where the first of its servers comes, or outside it', () => {
    const inside = { order: [], folders: [{ ...badge, members: [g('b'), g('d'), g('e'), folderRef('mine')] }, { id: 'mine', name: 'Mine', members: [g('c'), g('a')] }] }
    expect(draw(inside)).toBe('discord[e their5[b d] mine[c a]] irc:1')
    const outside = { order: [], folders: [{ ...badge, members: [g('a'), g('c'), g('d')] }, { id: 'mine', name: 'Mine', members: [g('b'), g('e')] }] }
    expect(draw(outside)).toBe('mine[b e] discord[their5[d] a c] irc:1')
  })

  it("puts what is not the account's own last in its badge", () => {
    const other = server('x', 0, 'fluxer:1')
    const layout = { order: [], folders: [{ ...badge, members: [other.id, folderRef('empty'), ...badge.members] }, { id: 'empty', name: 'Empty', members: [] }] }
    expect(draw(layout, [...groups, other])).toBe(`discord[e their5[b d] a c ${other.id} empty[]] irc:1`)
  })

  it('is the whole of the order once something is moved among what the badge holds', () => {
    const moved = move(start, g('c'), { kind: 'beside', target: g('e'), after: true })
    expect(draw(moved)).toBe('discord[e c their5[b d] a] irc:1')
    // Discord's changes no longer move anything, and a server joined since is filed last.
    const later = [account(ME), server('a', 0), server('c', 1), server('b', 2), server('d', 3), server('e', 4), server('new', 5), account('irc:1')]
    const folders = fileNewServers(later, moved)!
    expect(draw({ ...moved, folders }, later)).toBe('discord[e c their5[b d] a new] irc:1')
    // Into and out of a folder of Discord's as well.
    expect(draw(move(start, g('a'), { kind: 'into', folder: FOLDER }))).toBe('discord[e their5[b d a] c] irc:1')
    expect(draw(move(start, g('b'), { kind: 'into', folder: BADGE }))).toBe('discord[e their5[d] a c b] irc:1')
    expect(draw(move(start, folderRef(FOLDER), { kind: 'beside', target: g('c'), after: true }))).toBe('discord[e a c their5[b d]] irc:1')
  })

  it('makes a folder of two of them where the first was', () => {
    const folders = readyToMove(start.folders, groups, kept, g('c'), { kind: 'onto', target: g('e') })
    expect(draw(foldTogether(orderedGroups(groups, []), { order: [], folders }, g('e'), g('c'), [], 'made'))).toBe('discord[made[e c] their5[b d] a] irc:1')
  })

  it("takes one of Discord's folders out whole, and the badge goes on following", () => {
    const out = move(start, folderRef(FOLDER), { kind: 'end' })
    expect(draw(out)).toBe('discord[e a c] irc:1 their5[b d]')
    expect(out.folders.some((f) => f.arranged)).toBe(false)
  })

  it('takes a folder apart, or the whole badge, as they are on screen', () => {
    const ordered = orderedGroups(groups, [])
    const folders = arrangeByHand(start.folders, groups, kept, BADGE)
    expect(draw(dissolveFolder(ordered, { order: [], folders }, FOLDER))).toBe('discord[e b d a c] irc:1')
    expect(draw(dissolveFolder(ordered, { order: [], folders }, BADGE))).toBe('discord[] e their5[b d] a c irc:1')
  })

  it("can be gone back to, and Discord's again after that", () => {
    const mine = { order: [], folders: keepOwnOrder(start.folders, BADGE) }
    expect(draw(mine)).toBe('discord[a b c d e] irc:1')
    expect(draw({ order: [], folders: followService(mine.folders, groups, BADGE) })).toBe('discord[e their5[b d] a c] irc:1')
    // Folders of Discord's that were arranged here are Discord's again; one made here is kept, with what was put in it.
    const moved = move(move(start, g('a'), { kind: 'into', folder: FOLDER }), g('d'), { kind: 'end' })
    expect(draw(moved)).toBe('discord[e their5[b a] c] irc:1 d')
    const back = followService(moved.folders, groups, BADGE)
    expect(back).toHaveLength(1)
    expect(back[0].arranged).toBeUndefined()
    expect(draw({ order: moved.order, folders: back })).toBe('discord[e their5[b] a c] irc:1 d')
  })

  it("calls Discord's folder what it was called here, and leaves what is in it to Discord", () => {
    expect(withLooks(kept[ME], { [FOLDER]: { name: 'Play' } })).toEqual([{ id: FOLDER, name: 'Play', colour: undefined, members: [g('b'), g('d')] }])
  })
})
