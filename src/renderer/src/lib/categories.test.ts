import { describe, expect, it } from 'vitest'
import type { VoiceChannel } from '../../../shared/wire'
import type { BufferEntry } from '../state/store'
import { sections, type CategorySection } from './categories'

const text = (name: string, category: string | undefined, position: number): BufferEntry => ({ id: name, name, category, position }) as BufferEntry
const voice = (name: string, category: string | null | undefined, position?: number): VoiceChannel =>
  ({ id: name, name, category, position, userLimit: 0, occupants: 0, empty: true }) as VoiceChannel
const outline = (list: CategorySection[]): string[] =>
  list.map((s) => `${s.name ?? '-'}: ${[...s.buffers.map((b) => b.name), ...s.voice.map((v) => `(${v.name})`)].join(' ')}`)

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
