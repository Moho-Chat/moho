import { describe, expect, it } from 'vitest'
import { meetName, meetPeople, meetTiles, meetTracks } from './googlemeetcall'

const people = meetPeople([
  { id: 'd1', name: 'Alex Morgan', self: true },
  { id: 'd2', name: 'Riley Brooks', speaking: true, muted: false },
  { id: 'd3', name: 'Jordan Park', muted: true, presenting: true },
  { name: 'nobody' },
  null
])
const streams: Record<string, object> = {}
const stream = (mid: string): MediaStream => (streams[mid] ??= { mid }) as unknown as MediaStream
const nothing = (key: string): MediaStream => stream(`empty ${key}`)

describe('the tiles of a Google Meet call', () => {
  it('is a tile each for the others, one for a shared screen, and the voices heard and not drawn', () => {
    const tracks = meetTracks([
      { mid: '4', kind: 'voice', participant: '' },
      { mid: '7', kind: 'picture', participant: 'd2' },
      { mid: '8', kind: 'screen', participant: 'd3' },
      { mid: '9', kind: 'smell', participant: 'd3' }
    ])
    const tiles = meetTiles(people, tracks, stream, nothing)
    expect(tiles.map((t) => [t.soundOnly ? 'heard' : meetName(people, t.userId), t.hasVideo, t.speaking, t.muted])).toEqual([
      ['Riley Brooks', true, true, false],
      ['Jordan Park', false, false, true],
      ['heard', false, undefined, undefined],
      ['Jordan Park (screen)', true, false, undefined]
    ])
    expect(tiles[0].stream).toBe(stream('7'))
    expect(new Set(tiles.map((t) => t.key)).size).toBe(tiles.length)
  })

  it('shows a picture nobody is known to own rather than losing it, and nothing for one that has not arrived', () => {
    const tracks = meetTracks([{ mid: '7', kind: 'picture', participant: '' }, { mid: '8', kind: 'picture', participant: 'd2' }])
    const tiles = meetTiles(people, tracks, (mid) => (mid === '7' ? stream(mid) : null), nothing)
    expect(tiles.map((t) => [meetName(people, t.userId), t.hasVideo])).toEqual([
      ['Riley Brooks', false],
      ['Jordan Park', false],
      ['Somebody in the call', true]
    ])
  })

  it('reads nonsense as nobody', () => {
    expect(meetPeople('x')).toEqual([])
    expect(meetTracks({ length: 3 })).toEqual([])
  })
})
