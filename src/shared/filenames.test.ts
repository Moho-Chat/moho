import { describe, expect, it } from 'vitest'
import { plainName, visibleName } from './filenames'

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
