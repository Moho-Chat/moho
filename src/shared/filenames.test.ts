import { describe, expect, it } from 'vitest'
import { looksExecutable, opensUnasked, plainName, visibleName } from './filenames'

describe('names somebody else gave', () => {
  it('writes out what would turn a name around or hide in it', () => {
    expect(visibleName('photo\u202egpj.cpl')).toBe('photo[U+202E]gpj.cpl')
    expect(visibleName('a\u200bb\u2066c\u2069\ufeff.exe')).toBe('a[U+200B]b[U+2066]c[U+2069][U+FEFF].exe')
    expect(visibleName('one\ntwo\u0000')).toBe('one[U+000A]two[U+0000]')
    expect(visibleName('x\u{e0041}')).toBe('x[U+E0041]')
  })

  it('leaves ordinary names alone, whatever they are written in', () => {
    for (const name of ['holiday photo (2).jpg', '日本語のファイル.zip', 'می‌خواهم.pdf', 'صورة.png', '👨‍👩‍👧 ❤️.png']) {
      expect(visibleName(name)).toBe(name)
      expect(plainName(name)).toBe(name)
    }
  })

  it('takes them out of a name about to be written', () => {
    expect(plainName('photo\u202egpj.cpl')).toBe('photogpj.cpl')
  })
})

describe('what opens without asking (C6)', () => {
  it('opens pictures, video, sound and plain text', () => {
    for (const name of ['a.png', 'A.JPG', 'trip 2.jpeg', 'x.webp', 'v.mp4', 'v.mkv', 's.flac', 'notes.txt', '…été.png', 'a.exe.png']) {
      expect(opensUnasked(name), name).toBe(true)
    }
  })

  it('asks about everything else, known to be a program or not', () => {
    for (const name of [
      ...['a.exe', 'a.cpl', 'a.lnk', 'a.desktop', 'a.docm', 'a.html', 'a.svg', 'a.pdf', 'a.m3u', 'a.wmv', 'a.zip', 'a.iso', 'a.neverheardof'],
      ...['a', '.png', '', 'png', 'a.png.exe', 'a.png ', 'a.png.', 'a.txt:b.png', 'a.exe:.png', 'exe.\u202egnp.png', 'a.p\u200bng']
    ]) {
      expect(opensUnasked(name), name).toBe(false)
    }
  })

  it('says of a program that it is one, also behind hidden characters or a last dot', () => {
    for (const name of ['setup.EXE', 'a.cpl', 'a.xll', 'a.exe. ', 'a.e\u200bxe', 'a.docm', 'a.library-ms', 'a.AppImage', 'a.desktop']) {
      expect(looksExecutable(name), name).toBe(true)
    }
    for (const name of ['a.png', 'a.pdf', 'exe', 'a']) expect(looksExecutable(name), name).toBe(false)
  })
})
