import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  readableColor,
  bufferDisplayName,
  classes,
  fileNameOf,
  formatRelativeTime,
  formatRelativeShort,
  formatTime,
  formatFullTime,
  setHourFormat,
  resetTimeFormatCache,
  shortDate,
  channelIndexKey,
  buildChannelIndex,
  dayLabel,
  dayOf,
  startsNewDay,
  guildOf,
  humanBytes,
  isChatKind,
  isImageFile,
  resolveMediaUrl,
  isRemoteFilePath
} from './util'

describe('buffer names', () => {
  it('splits a Discord channel from its guild, and leaves everything else alone', () => {
    expect(bufferDisplayName('My Guild/#general')).toBe('#general')
    expect(guildOf('My Guild/#general')).toBe('My Guild')
    expect(bufferDisplayName('#irc-channel')).toBe('#irc-channel')
    expect(guildOf('#irc-channel')).toBe('')
  })
})

describe('resolveMediaUrl', () => {
  const decoded = (url: string): string | null => new URL(url).searchParams.get('p')

  it('routes local files through the media scheme, path as a parameter', () => {
    const url = resolveMediaUrl('file:///home/a/.cache/nobilis/x%20y.png')
    expect(url.startsWith('moho-media://file/?p=')).toBe(true)
    expect(decoded(url)).toBe('/home/a/.cache/nobilis/x y.png')
    expect(decoded(resolveMediaUrl('/abs/path.png'))).toBe('/abs/path.png')
  })

  it('takes a Windows drive letter as absolute, with or without the URL slash', () => {
    expect(decoded(resolveMediaUrl('file:///C:/Users/a/x.png'))).toBe('C:/Users/a/x.png')
    expect(decoded(resolveMediaUrl('C:\\Users\\a\\x.png'))).toBe('C:\\Users\\a\\x.png')
  })

  // #345: a network path is never made into anything that loads - Windows would connect to it over SMB.
  it.each([
    'file://\\\\evil\\share\\stoat-media\\a.png',
    'file:////evil/share/a.png',
    'file:///\\evil\\share\\a.png',
    '//evil/share/a.png',
    '\\\\evil\\share\\a.png',
    '\\\\?\\UNC\\evil\\share\\a.png'
  ])('refuses the network path %s', (url) => {
    expect(resolveMediaUrl(url)).toBe('')
  })

  it('knows a network path from a local one', () => {
    expect(isRemoteFilePath('\\\\evil\\share')).toBe(true)
    expect(isRemoteFilePath('//evil/share')).toBe(true)
    expect(isRemoteFilePath('/home/a.png')).toBe(false)
    expect(isRemoteFilePath('C:\\Users\\a.png')).toBe(false)
  })

  it('carries a file version onto the URL rather than into the path', () => {
    const url = resolveMediaUrl('file:///c/nobilis/sneedchat-avatars/7.webp#1790000000')
    expect(decoded(url)).toBe('/c/nobilis/sneedchat-avatars/7.webp')
    expect(new URL(url).searchParams.get('v')).toBe('1790000000')
  })

  it('leaves remote URLs as they are', () => {
    expect(resolveMediaUrl('https://example.com/a.png')).toBe('https://example.com/a.png')
    expect(resolveMediaUrl('')).toBe('')
  })

  it('refuses malformed percent-escapes in file:// URLs instead of throwing (C2)', () => {
    expect(resolveMediaUrl('file:///%/stoat-media/a')).toBe('')
    expect(resolveMediaUrl('file:///%E0%A4%A/a.png')).toBe('')
  })
})

describe('files', () => {
  it('names a file from either kind of path', () => {
    expect(fileNameOf('/home/a/b.PNG')).toBe('b.PNG')
    expect(fileNameOf('C:\\Users\\a\\b.png')).toBe('b.png')
    expect(isImageFile('C:\\x\\shot.JPEG')).toBe(true)
    expect(isImageFile('/x/notes.txt')).toBe(false)
  })

  it('writes sizes for a person to read', () => {
    expect(humanBytes(512)).toBe('512 B')
    expect(humanBytes(312 * 1024)).toBe('312 KB')
    expect(humanBytes(5.5 * 1024 ** 2)).toBe('5.5 MB')
    expect(humanBytes(1.2 * 1024 ** 3)).toBe('1.2 GB')
  })
})

describe('time', () => {
  const now = 1_790_000_000_000
  const at = (secondsAgo: number): number => now / 1000 - secondsAgo

  it('says how long ago, up to a day', () => {
    expect(formatRelativeTime(at(10), now)).toBe('just now')
    expect(formatRelativeTime(at(8 * 60), now)).toBe('8m ago')
    expect(formatRelativeTime(at(5 * 3600), now)).toBe('5h ago')
    expect(formatRelativeTime(at(30 * 3600), now)).toMatch(/^Yesterday at /)
  })

  it('never says a time in the future', () => {
    expect(formatRelativeTime(at(-60), now)).toBe('just now')
  })
})

describe('small things', () => {
  it('knows which kinds are somebody speaking', () => {
    for (const kind of ['chat', 'message', 'whisper', 'notice']) expect(isChatKind(kind)).toBe(true)
    for (const kind of ['join', 'system', undefined]) expect(isChatKind(kind)).toBe(false)
  })

  it('joins class names, skipping the falsy ones', () => {
    expect(classes('a', false, null, undefined, 'b', '')).toBe('a b')
  })
})

describe('date lines', () => {
  const noon = (y: number, m: number, d: number): number => Math.floor(new Date(y, m - 1, d, 12).getTime() / 1000)
  const now = new Date(2026, 9, 8, 15).getTime()

  it('says today and yesterday, and the date in full otherwise', () => {
    expect(dayLabel(noon(2026, 10, 8), now)).toBe('Today')
    expect(dayLabel(noon(2026, 10, 7), now)).toBe('Yesterday')
    expect(dayLabel(noon(2026, 3, 3), now)).toContain('2026')
    expect(dayLabel(noon(2025, 12, 31), now)).toContain('2025')
  })

  it('puts one before the first message and wherever the day changes', () => {
    const list = [{ ts: noon(2026, 10, 6) }, { ts: noon(2026, 10, 6) + 60 }, { ts: noon(2026, 10, 7) }, { ts: noon(2026, 10, 7) + 5 }]
    expect(list.map((_, i) => startsNewDay(list, i))).toEqual([true, false, true, false])
  })

  it('compares days by the clock on the wall, not by 24 hours', () => {
    const late = Math.floor(new Date(2026, 9, 7, 23, 59).getTime() / 1000)
    const early = Math.floor(new Date(2026, 9, 8, 0, 1).getTime() / 1000)
    expect(dayOf(late)).not.toBe(dayOf(early))
    expect(startsNewDay([{ ts: late }, { ts: early }], 1)).toBe(true)
  })

  it('leaves out a line with no time, without losing the day', () => {
    const list = [{ ts: noon(2026, 10, 7) }, { ts: 0 }, { ts: noon(2026, 10, 7) + 30 }]
    expect(startsNewDay(list, 1)).toBe(false)
    expect(startsNewDay(list, 2)).toBe(false)
  })
})

describe('relative times for a column', () => {
  const now = new Date(2026, 9, 8, 15).getTime()
  const ago = (s: number): number => Math.floor(now / 1000) - s

  it('stays short enough for a narrow column', () => {
    expect(formatRelativeShort(ago(10), now)).toBe('now')
    expect(formatRelativeShort(ago(8 * 60), now)).toBe('8m')
    expect(formatRelativeShort(ago(5 * 3600), now)).toBe('5h')
    expect(formatRelativeShort(ago(30 * 3600), now)).toBe('Yest')
    for (const s of [5, 600, 20000, 100000, 900000, 40000000]) {
      expect(formatRelativeShort(ago(s), now).length).toBeLessThanOrEqual(6)
    }
  })
})

describe('readableColor', () => {
  const ratio = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const bg = 0.0057 // #0e1014
    return (Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05)
  }

  it('leaves a colour that reads well exactly as it was', () => {
    expect(readableColor('#FF69B4')).toBe('#FF69B4')
    expect(readableColor('#FFFFFF')).toBe('#FFFFFF')
  })

  it('lightens one that would be a dark smear, keeping as much of its hue as it can', () => {
    const out = readableColor('#0000FF')
    expect(out).not.toBe('#0000FF')
    const [r, g, b] = out.match(/\d+/g)!.map(Number)
    expect(b).toBeGreaterThan(r)
    const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
    expect(ratio(hex)).toBeGreaterThanOrEqual(4.4)
    expect(readableColor('#000000')).toMatch(/^rgb|^#fff/)
  })

  it('leaves what is not a hex colour alone', () => {
    expect(readableColor('hsl(120, 60%, 70%)')).toBe('hsl(120, 60%, 70%)')
    expect(readableColor('')).toBe('')
  })
})

import { spreadColor } from './util'
describe('spreadColor', () => {
  it('puts neighbouring ids far apart, and the same id in the same place', () => {
    const hue = (key: string): number => Number(/hsl\((\d+)/.exec(spreadColor(key))![1])
    expect(spreadColor('guild:x1')).toBe(spreadColor('guild:x1'))
    const hues = ['guild:x1', 'guild:x2', 'guild:x3', 'guild:x4'].map(hue)
    const gaps = hues.slice(1).map((h, i) => Math.min(Math.abs(h - hues[i]), 360 - Math.abs(h - hues[i])))
    expect(Math.max(...gaps)).toBeGreaterThan(40)
    expect(new Set(hues).size).toBe(4)
  })
})

describe('channel index (#362)', () => {
  const buf = (id: string, remoteId: string | undefined, name: string, unread = 0) => ({ id, remoteId, name, unread })

  it('keeps its key when only unread counts change, and when buffers get a new identity', () => {
    const before = [buf('a', '1', 'G/#one'), buf('b', undefined, 'dm', 2), buf('c', '3', 'G/#three')]
    const after = before.map((b) => ({ ...b, unread: b.unread + 5, lastActivity: 99 }))
    expect(after).not.toBe(before)
    expect(channelIndexKey(after)).toBe(channelIndexKey(before))
    expect(buildChannelIndex(after)).toEqual(buildChannelIndex(before))
  })

  it('ignores buffers that are not channels, so they may come and go freely', () => {
    const base = [buf('a', '1', 'G/#one')]
    expect(channelIndexKey([...base, buf('x', undefined, 'someone')])).toBe(channelIndexKey(base))
  })

  it('changes when a channel appears, is renamed or moves buffer', () => {
    const base = [buf('a', '1', 'G/#one')]
    const key = channelIndexKey(base)
    expect(channelIndexKey([...base, buf('b', '2', 'G/#two')])).not.toBe(key)
    expect(channelIndexKey([buf('a', '1', 'G/#uno')])).not.toBe(key)
    expect(channelIndexKey([buf('z', '1', 'G/#one')])).not.toBe(key)
  })

  it('indexes by remote id with the display name', () => {
    expect(buildChannelIndex([buf('a', '1', 'G/#one'), buf('b', undefined, 'dm')])).toEqual({ '1': { bufferId: 'a', name: '#one' } })
  })
})

describe('cached time formatters (#361)', () => {
  const ts = Math.floor(Date.UTC(2026, 6, 4, 15, 7) / 1000)
  const originalTz = process.env.TZ
  const originalFormat = 'auto'

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 8, 12)))
    process.env.TZ = 'UTC'
    setHourFormat('24')
    resetTimeFormatCache()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    if (originalTz === undefined) delete process.env.TZ
    else process.env.TZ = originalTz
    setHourFormat(originalFormat)
    resetTimeFormatCache()
  })

  it('says what toLocale…String said', () => {
    const d = new Date(ts * 1000)
    const loc = new Intl.DateTimeFormat().resolvedOptions().locale
    expect(formatTime(ts)).toBe(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }))
    setHourFormat('12')
    expect(formatTime(ts)).toBe(d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }))
    expect(formatFullTime(ts)).toBe(
      d.toLocaleString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
    )
    setHourFormat('auto')
    expect(formatTime(ts)).toBe(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
    expect(dayLabel(ts, Date.now())).toBe(d.toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' }))
    expect(loc.length).toBeGreaterThan(0)
  })

  it('builds no formatter for a call once warm', () => {
    const now = Date.now()
    const warm = (): void => {
      formatTime(ts)
      formatFullTime(ts)
      formatRelativeTime(ts, now)
      formatRelativeShort(ts, now)
      dayLabel(ts, now)
    }
    warm()
    const built = vi.spyOn(Intl, 'DateTimeFormat')
    for (let i = 0; i < 500; i++) warm()
    expect(built).not.toHaveBeenCalled()
  })

  it('switches formatter with the 12/24-hour setting and back, without rebuilding', () => {
    setHourFormat('24')
    const h24 = formatTime(ts)
    setHourFormat('12')
    const h12 = formatTime(ts)
    expect(h24).not.toBe(h12)
    const built = vi.spyOn(Intl, 'DateTimeFormat')
    setHourFormat('24')
    expect(formatTime(ts)).toBe(h24)
    setHourFormat('12')
    expect(formatTime(ts)).toBe(h12)
    expect(built).not.toHaveBeenCalled()
  })

  it('keys on the zone: a change of zone, even to the same offset, gets its own formatter', () => {
    // 2026-07-04 15:07 UTC: Dublin and Lagos both read 16:07 (+1) then, but they are not the same zone.
    process.env.TZ = 'Europe/Dublin'
    vi.advanceTimersByTime(2000)
    const dublin = formatTime(ts)
    process.env.TZ = 'Asia/Tokyo'
    vi.advanceTimersByTime(2000)
    expect(formatTime(ts)).not.toBe(dublin)
    expect(formatTime(ts)).toBe('00:07')
    process.env.TZ = 'Europe/Dublin'
    vi.advanceTimersByTime(2000)
    expect(formatTime(ts)).toBe(dublin)
    // Same offset in July, different rules in winter.
    const winter = Math.floor(Date.UTC(2026, 0, 4, 15, 7) / 1000)
    const dublinWinter = formatTime(winter)
    process.env.TZ = 'Africa/Lagos'
    vi.advanceTimersByTime(2000)
    expect(formatTime(ts)).toBe(dublin)
    expect(formatTime(winter)).not.toBe(dublinWinter)
  })

  it('leaves a time that is no date as it always was', () => {
    expect(formatTime(NaN)).toBe('Invalid Date')
  })
})

describe('short dates in a narrow column (#353)', () => {
  const ts = Math.floor(new Date(2026, 8, 24, 12).getTime() / 1000)

  it('falls back to digits where the named month is wider than the column', () => {
    const named = new Date(ts * 1000).toLocaleDateString('de', { month: 'short', day: 'numeric' })
    expect(named.length).toBeGreaterThan(6)
    expect(shortDate(ts, 'de')).toBe('24.9.')
  })

  it('keeps the named month when it fits', () => {
    expect(shortDate(ts, 'en-US')).toBe('Sep 24')
  })

  it('stays within six characters in a handful of locales (Korean digits alone run to seven)', () => {
    for (const loc of ['en-US', 'en-GB', 'de', 'fr', 'es', 'it', 'pt-BR', 'nl', 'pl', 'ru', 'sv', 'fi', 'tr', 'ja', 'zh-CN']) {
      for (const month of [0, 2, 5, 8, 11]) {
        const t = Math.floor(new Date(2026, month, 24, 12).getTime() / 1000)
        expect(shortDate(t, loc).length, `${loc} month ${month}`).toBeLessThanOrEqual(6)
      }
    }
  })
})
