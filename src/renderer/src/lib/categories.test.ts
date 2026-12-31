import { describe, expect, it } from 'vitest'
import type { VoiceChannel } from '../../../shared/wire'
import type { BufferEntry } from '../state/store'
import { arrangedHere, channelKey, moveChannel, reorderCategories, sections, voiceKey, whereabouts, type Arrangement, type CategorySection, type ChannelDrop, type CustomCategory } from './categories'

const text = (name: string, category: string | undefined, position: number, remoteId?: string): BufferEntry =>
  ({ id: name, name, category, position, remoteId }) as BufferEntry
const voice = (name: string, category: string | null | undefined, position?: number): VoiceChannel =>
  ({ id: name, name, category, position, userLimit: 0, occupants: 0, empty: true }) as VoiceChannel
const outline = (list: CategorySection[]): string[] =>
  list.map((s) => `${s.name ?? '-'}: ${s.rows.map((r) => (r.buffer ? r.buffer.name : `(${r.voice!.name})`)).join(' ')}`)

describe("a server's voice channels in the channel list", () => {
  const buffers = [text('welcome', undefined, 0), text('general', 'Lounge', 10_000), text('plans', 'Projects', 30_000)]
  const channels = [voice('Lobby', null, 5_000), voice('Sofa', 'Lounge', 15_000), voice('Booth', 'Music', 25_000), voice('Late', 'Zzz', 45_000)]

  it('are under their own headings after the text, with those under none on top', () => {
    expect(outline(sections(buffers, [], {}, [], channels))).toEqual([
      '-: welcome (Lobby)',
      'Lounge: general (Sofa)',
      'Music: (Booth)',
      'Projects: plans',
      'Zzz: (Late)'
    ])
    // With no text channel above the headings the voice ones are still on top.
    expect(outline(sections(buffers.slice(1), [], {}, [], channels))[0]).toBe('-: (Lobby)')
  })

  it('go with the heading when it is moved, and its fold is the same one', () => {
    const list = sections(buffers, [], {}, ['svc:Music', 'svc:Projects', 'svc:Lounge'], channels)
    expect(outline(list)).toEqual(['-: welcome (Lobby)', 'Music: (Booth)', 'Projects: plans', 'Lounge: general (Sofa)', 'Zzz: (Late)'])
    expect(list[3].key).toBe('svc:Lounge')
  })

  it("stay under the server's heading when its text channels are filed under one made here", () => {
    const list = sections(buffers, [{ id: 'cat-1', name: 'Mine' }], { general: 'cat-1' }, [], channels)
    expect(outline(list)).toEqual(['-: welcome (Lobby)', 'Mine: general', 'Lounge: (Sofa)', 'Music: (Booth)', 'Projects: plans', 'Zzz: (Late)'])
  })

  it('have a heading of their own, last, from a daemon that does not say where they go', () => {
    expect(outline(sections(buffers, [], {}, [], [voice('Lobby', undefined), voice('Sofa', undefined)])).at(-1)).toBe('Voice: (Lobby) (Sofa)')
  })

  it('leave a list without any as it was', () => {
    expect(outline(sections(buffers, [], {}))).toEqual(['-: welcome', 'Lounge: general', 'Projects: plans'])
  })
})

describe('a page that is arranged here', () => {
  const G = 'discord:1|guild:2'
  const buffers = [
    text('welcome', undefined, 0, '10'),
    text('general', 'Lounge', 10_000, '11'),
    text('memes', 'Lounge', 10_010, '12'),
    text('plans', 'Projects', 30_000, '13')
  ]
  const voices = [voice('Sofa', 'Lounge', 15_000), voice('Booth', 'Music', 25_000)]
  const mine: CustomCategory[] = [{ id: 'cat-1', name: 'Mine' }]
  const key = (name: string): string => {
    const b = buffers.find((x) => x.name === name)
    return b ? channelKey(G, b) : voiceKey(G, { id: name })
  }

  /** The page, with what the list itself does to its preferences. */
  function page(custom: CustomCategory[] = []) {
    const state = { custom, places: {} as Record<string, string>, arranged: { removed: [], channels: [] } as Arrangement, buffers, voices, group: G }
    const list = (): CategorySection[] => sections(state.buffers, state.custom, state.places, [], state.voices, state.group, state.arranged)
    const move = (name: string, to: ChannelDrop): void => {
      const moved = moveChannel(list(), key(name), to, state.arranged.channels)
      if (!moved) return
      state.places = { ...state.places, [key(name)]: moved.place }
      state.arranged = { ...state.arranged, channels: moved.channels }
    }
    return { state, list, move, outline: () => outline(list()) }
  }
  const own = ['-: welcome', 'Lounge: general memes (Sofa)', 'Music: (Booth)', 'Projects: plans']

  it('starts as the service has it', () => {
    expect(page().outline()).toEqual(own)
  })

  it("takes any channel under any heading, the service's included, and keeps the heading it emptied", () => {
    const p = page(mine)
    p.move('general', { section: 'svc:Projects' })
    p.move('Booth', { section: 'cat-1' })
    p.move('Sofa', { section: 'svc:Projects', row: key('plans') })
    p.move('memes', { section: '~loose', row: key('welcome'), after: true })
    expect(p.outline()).toEqual(['-: welcome memes', 'Mine: (Booth)', 'Lounge: ', 'Music: ', 'Projects: (Sofa) plans general'])
  })

  it('puts a channel where it is dropped, text and voice in any order', () => {
    const p = page()
    p.move('memes', { section: 'svc:Lounge', row: key('general') })
    expect(p.outline()[1]).toBe('Lounge: memes general (Sofa)')
    p.move('Sofa', { section: 'svc:Lounge', row: key('memes'), after: true })
    expect(p.outline()[1]).toBe('Lounge: memes (Sofa) general')
    // Nothing else was put in an order, and nothing here left its heading.
    expect(p.state.arranged.channels).toEqual([key('memes'), key('Sofa'), key('general')])
    expect(Object.values(p.state.places)).toEqual(['', ''])
    const before = p.outline()
    p.move('memes', { section: 'svc:Lounge', row: key('memes') })
    expect(p.outline()).toEqual(before)
  })

  it('goes on following the service for what nobody touched, and shows a channel made since', () => {
    const p = page()
    p.move('memes', { section: 'svc:Lounge', row: key('general') })
    p.state.buffers = [...buffers.map((b) => (b.name === 'plans' ? { ...b, category: 'Lounge', position: 10_020 } : b)), text('news', 'Lounge', 10_005, '14')]
    expect(p.outline()).toEqual(['-: welcome', 'Lounge: memes general news plans (Sofa)', 'Music: (Booth)'])
  })

  it("loses a heading of the service's that is taken away, and its channels go above the rest", () => {
    const p = page(mine)
    p.move('plans', { section: 'svc:Lounge' })
    p.state.arranged = { ...p.state.arranged, removed: ['svc:Lounge', 'svc:Music'] }
    expect(p.outline()).toEqual(['-: welcome general memes (Sofa) (Booth)', 'Mine: ', 'Projects: plans'])
    // Moved about up there they are only put in order, so the heading has them again when it is back.
    p.move('memes', { section: '~loose', row: key('welcome') })
    expect(p.outline()[0]).toBe('-: memes welcome general (Sofa) (Booth)')
    p.state.arranged = { removed: [], channels: [] }
    expect(p.outline()).toEqual(['-: welcome', 'Mine: ', 'Lounge: general memes plans (Sofa)', 'Music: (Booth)', 'Projects: '])
  })

  it("keeps something under a heading the service has since dropped, and lets go of one that was one's own", () => {
    const p = page(mine)
    p.move('general', { section: 'svc:Projects' })
    p.move('memes', { section: 'cat-1' })
    p.state.buffers = buffers.filter((b) => b.name !== 'plans')
    expect(p.outline()).toEqual(['-: welcome', 'Mine: memes', 'Lounge: (Sofa)', 'Music: (Booth)', 'Projects: general'])
    p.state.custom = []
    expect(p.outline()[1]).toBe('Lounge: memes (Sofa)')
  })

  it('knows its channels by their own ids, so a renamed server keeps its places, and reads the places from before that', () => {
    const p = page(mine)
    p.move('general', { section: 'cat-1' })
    p.state.buffers = buffers.map((b) => ({ ...b, id: `New name/#${b.name}` }))
    expect(p.outline()[1]).toBe('Mine: general')
    p.state.buffers = buffers
    p.state.places = { plans: 'cat-1' }
    expect(p.outline()[1]).toBe('Mine: plans')
    p.state.places = { plans: 'cat-1', [key('plans')]: '' }
    expect(p.outline()).toEqual(['-: welcome', 'Mine: ', ...own.slice(1)])
    // The same server on another account is another arrangement.
    p.state.places = { [key('plans')]: 'cat-1' }
    p.state.group = 'discord:9|guild:2'
    expect(p.outline()[1]).toBe('Mine: ')
  })

  it('tells a menu elsewhere where a channel is, and where it would be', () => {
    const at = (places: Record<string, string>, removed: string[] = []) => whereabouts(buffers[1], G, mine, places, { removed, channels: [] })
    expect(at({})).toEqual({ key: key('general'), at: 'svc:Lounge', home: 'svc:Lounge' })
    expect(at({ general: 'cat-1' })).toMatchObject({ at: 'cat-1', home: 'svc:Lounge' })
    expect(at({ [key('general')]: '~loose' })).toMatchObject({ at: '~loose' })
    expect(at({}, ['svc:Lounge'])).toMatchObject({ at: '~loose', home: '~loose' })
  })

  it('has its headings dragged into any order, empty ones too', () => {
    const p = page(mine)
    expect(reorderCategories(p.list(), 'cat-1', 'svc:Projects')).toEqual(['svc:Lounge', 'svc:Music', 'svc:Projects', 'cat-1'])
  })

  it("is every server's, and not the account's own folders or the pages that gather every service", () => {
    expect(arrangedHere({ id: G, kind: 'guild' }, 'discord')).toBe(true)
    expect(arrangedHere({ id: 'account:irc:a', kind: 'account' }, 'irc')).toBe(true)
    for (const s of ['steam', 'telegram', 'signal']) expect(arrangedHere({ id: `account:${s}:a`, kind: 'account' }, s)).toBe(false)
    expect(arrangedHere({ id: '~dms', kind: 'dms' }, undefined)).toBe(false)
    expect(arrangedHere({ id: '~pinned', kind: 'pinned' }, undefined)).toBe(false)
  })
})
