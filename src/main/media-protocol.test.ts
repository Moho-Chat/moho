import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// The module registers an Electron protocol; none of that runs here, only
// the predicate that decides what the page may load.
vi.mock('electron', () => ({ net: {}, protocol: {} }))
vi.mock('./log', () => ({ log: { warn: () => {}, info: () => {} } }))

const { allowPickedFile, attachmentName, isAllowed, isCachedFile, isInCacheFolder, isMediaBytes, isPickedFile, isRemotePath } = await import('./media-protocol')

describe('the media scheme boundary', () => {
  let home: string
  let cache: string
  let outside: string

  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
  let stickers: string
  // Windows without Developer Mode or admin refuses to make a symlink. Only the checks that need one may be skipped there (#348).
  let linked = false

  beforeAll(() => {
    // Not under the system temp directory - the scheme used to serve all of
    // it, and a fixture there would hide exactly the failure being tested.
    const scratch = path.join(process.cwd(), 'node_modules', '.cache')
    fs.mkdirSync(scratch, { recursive: true })
    home = fs.mkdtempSync(path.join(scratch, 'moho-media-'))
    cache = path.join(home, 'cache', 'nobilis', 'matrix-media')
    stickers = path.join(home, 'cache', 'nobilis', 'discord-stickers')
    fs.mkdirSync(cache, { recursive: true })
    fs.mkdirSync(stickers, { recursive: true })
    fs.mkdirSync(path.join(cache, 'nested'))
    fs.mkdirSync(path.join(home, 'config', 'nobilis'), { recursive: true })
    outside = path.join(home, 'secret.png')
    fs.writeFileSync(path.join(cache, 'a.png'), PNG)
    fs.writeFileSync(path.join(cache, 'nested', 'b.png'), PNG)
    fs.writeFileSync(path.join(cache, 'accounts.png'), '[account]\ntoken = "secret"\n')
    fs.writeFileSync(path.join(home, 'config', 'nobilis', 'scrollback.png'), PNG)
    fs.writeFileSync(path.join(stickers, '1.json'), '{"v":"5.7"}')
    fs.writeFileSync(path.join(cache, '2.json'), '{"v":"5.7"}')
    fs.writeFileSync(outside, PNG)
    try {
      fs.symlinkSync(outside, path.join(cache, 'link.png'))
      linked = true
    } catch (e) {
      if (!['EPERM', 'EACCES', 'ENOTSUP'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
    }
    process.env.XDG_CACHE_HOME = path.join(home, 'cache')
    process.env.XDG_CONFIG_HOME = path.join(home, 'config')
  })

  afterAll(() => fs.rmSync(home, { recursive: true, force: true }))

  // #346: what the window may name to the daemon - a cached file, there or still to be fetched again; nothing nested,
  // linked out, elsewhere, or on another machine.
  it('knows a file in a cache folder by name, there or not', () => {
    expect(isInCacheFolder(path.join(cache, 'a.png'))).toBe(true)
    expect(isInCacheFolder(path.join(cache, 'not-yet.pdf'))).toBe(true)
    expect(isInCacheFolder(path.join(cache, 'nested', 'b.png'))).toBe(false)
    if (linked) expect(isInCacheFolder(path.join(cache, 'link.png'))).toBe(false)
    expect(isInCacheFolder(path.join(cache, '..', 'escape.png'))).toBe(false)
    expect(isInCacheFolder(outside)).toBe(false)
    expect(isInCacheFolder(path.join(home, 'config', 'nobilis', 'scrollback.png'))).toBe(false)
    expect(isInCacheFolder('//evil/share/matrix-media/a.png')).toBe(false)
  })

  it('remembers a picked file, and only that file', () => {
    const chosen = path.join(home, 'chosen.png')
    expect(isPickedFile(chosen)).toBe(false)
    allowPickedFile(chosen)
    expect(isPickedFile(chosen)).toBe(true)
    expect(isPickedFile(path.join(home, 'other.png'))).toBe(false)
    expect(isPickedFile(home)).toBe(false)
  })

  it("serves a picture inside the daemon's cache", () => {
    expect(isAllowed(path.join(cache, 'a.png'))).toBe(true)
  })

  // Each service's own caches: one missing here is every picture of that service drawn as a broken box (XMPP's were).
  it.each(['xmpp-media', 'xmpp-avatars', 'xmpp-files', 'stoat-media', 'telegram-avatars'])('serves a picture in %s', (dir) => {
    const other = path.join(home, 'cache', 'nobilis', dir)
    fs.mkdirSync(other, { recursive: true })
    fs.writeFileSync(path.join(other, 'p.png'), PNG)
    expect(isAllowed(path.join(other, 'p.png'))).toBe(true)
  })

  // #345: Windows answers a question about \\\\host\\share by connecting to it and offering the NetNTLM hash.
  const NETWORK = [
    '\\\\evil\\share\\stoat-media\\a.png',
    '//evil/share/stoat-media/a.png',
    '\\\\?\\UNC\\evil\\share\\a.png',
    '\\\\.\\pipe\\x',
    '/\\evil\\share\\a.png',
    '\\/evil/share/a.png'
  ]

  it.each(NETWORK)('calls %s a network path', (p) => {
    expect(isRemotePath(p)).toBe(true)
  })

  it('calls a local path local', () => {
    expect(isRemotePath(path.join(cache, 'a.png'))).toBe(false)
    expect(isRemotePath('C:\\Users\\me\\AppData\\Local\\nobilis\\stoat-media\\a.png')).toBe(false)
    expect(isRemotePath('/home/me/.cache/nobilis/stoat-media/a.png')).toBe(false)
  })

  it.each(NETWORK)('refuses %s without asking the disk anything', (p) => {
    const real = vi.spyOn(fs, 'realpathSync')
    const stat = vi.spyOn(fs, 'statSync')
    const open = vi.spyOn(fs, 'openSync')
    try {
      expect(isAllowed(p)).toBe(false)
      expect(isCachedFile(p)).toBe(false)
      expect(real).not.toHaveBeenCalled()
      expect(stat).not.toHaveBeenCalled()
      expect(open).not.toHaveBeenCalled()
    } finally {
      real.mockRestore()
      stat.mockRestore()
      open.mockRestore()
    }
  })

  it('judges a path outside the roots by its name, before touching the disk', () => {
    const real = vi.spyOn(fs, 'realpathSync')
    try {
      expect(isAllowed(outside)).toBe(false)
      expect(isAllowed('/etc/passwd')).toBe(false)
      expect(isCachedFile(outside)).toBe(false)
      expect(real).not.toHaveBeenCalled()
    } finally {
      real.mockRestore()
    }
  })

  it('refuses anything outside it, however it is spelled', () => {
    expect(isAllowed(outside)).toBe(false)
    expect(isAllowed(path.join(cache, '..', '..', '..', 'secret.png'))).toBe(false)
    expect(isAllowed('/etc/passwd')).toBe(false)
  })

  // Saving an attachment: any file the daemon keeps, not only pictures, and still nowhere else.
  it('hands out any file kept in a cache for saving, and nothing nested, linked out or outside', () => {
    expect(isCachedFile(path.join(cache, 'accounts.png'))).toBe(true) // text, which isAllowed refuses to draw
    expect(isAllowed(path.join(cache, 'accounts.png'))).toBe(false)
    expect(isCachedFile(path.join(cache, 'a.png'))).toBe(true)
    expect(isCachedFile(path.join(cache, 'nested', 'b.png'))).toBe(false)
    if (linked) expect(isCachedFile(path.join(cache, 'link.png'))).toBe(false)
    expect(isCachedFile(path.join(cache, 'nested'))).toBe(false)
    expect(isCachedFile(outside)).toBe(false)
    expect(isCachedFile(path.join(home, 'config', 'nobilis', 'scrollback.png'))).toBe(false)
    expect(isCachedFile(path.join(cache, 'gone.txt'))).toBe(false)
  })

  it('offers a sent file under its own name, never a place or a hidden file', () => {
    expect(attachmentName('report.txt')).toBe('report.txt')
    expect(attachmentName('../../.bashrc')).toBe('bashrc')
    expect(attachmentName('C:\\Windows\\evil.exe')).toBe('evil.exe')
    expect(attachmentName('a<b>:c?.txt')).toBe('a_b__c_.txt')
    expect(attachmentName('...')).toBe('attachment')
    expect(attachmentName(undefined)).toBe('attachment')
  })

  it('refuses a link planted inside that points out', (ctx) => {
    if (!linked) ctx.skip()
    expect(isAllowed(path.join(cache, 'link.png'))).toBe(false)
  })

  it('refuses a file that is not there', () => {
    expect(isAllowed(path.join(cache, 'missing.png'))).toBe(false)
  })

  it('refuses what is not a picture, a video or audio, whatever it is called', () => {
    expect(isAllowed(path.join(cache, 'accounts.png'))).toBe(false)
  })

  it("refuses the daemon's config directory, picture or not", () => {
    expect(isAllowed(path.join(home, 'config', 'nobilis', 'scrollback.png'))).toBe(false)
  })

  it('refuses anything nested below a cache folder', () => {
    expect(isAllowed(path.join(cache, 'nested', 'b.png'))).toBe(false)
  })

  // #369: the daemon opens a view-once picture one level below signal-media.
  it('draws an opened view-once picture, and neither saves it, sends it on nor goes deeper', () => {
    const once = path.join(home, 'cache', 'nobilis', 'signal-media', 'viewonce')
    fs.mkdirSync(path.join(once, 'deeper'), { recursive: true })
    fs.writeFileSync(path.join(once, 'v.png'), PNG)
    fs.writeFileSync(path.join(once, 'deeper', 'v.png'), PNG)
    expect(isAllowed(path.join(once, 'v.png'))).toBe(true)
    expect(isAllowed(path.join(once, 'deeper', 'v.png'))).toBe(false)
    expect(isCachedFile(path.join(once, 'v.png'))).toBe(false)
    expect(isInCacheFolder(path.join(once, 'v.png'))).toBe(false)
  })

  it("serves a sticker's animation, and JSON nowhere else", () => {
    expect(isAllowed(path.join(stickers, '1.json'))).toBe(true)
    expect(isAllowed(path.join(cache, '2.json'))).toBe(false)
  })

  it('refuses the system temp directory', () => {
    const loose = path.join(os.tmpdir(), `moho-media-loose-${process.pid}.png`)
    fs.writeFileSync(loose, PNG)
    try {
      expect(isAllowed(loose)).toBe(false)
    } finally {
      fs.rmSync(loose, { force: true })
    }
  })
})

describe('what counts as media', () => {
  const bytes = (...b: (number | string)[]): Uint8Array =>
    Uint8Array.from(b.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])))

  it('knows pictures, video and audio by their first bytes', () => {
    expect(isMediaBytes(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(true)
    expect(isMediaBytes(bytes('GIF89a'))).toBe(true)
    expect(isMediaBytes(bytes('RIFF', 0, 0, 0, 0, 'WEBP'))).toBe(true)
    expect(isMediaBytes(bytes(0, 0, 0, 0x20, 'ftypisom'))).toBe(true)
    expect(isMediaBytes(bytes('OggS'))).toBe(true)
  })

  it('refuses text, keys and databases', () => {
    expect(isMediaBytes(bytes('[account]'))).toBe(false)
    expect(isMediaBytes(bytes('SQLite format 3'))).toBe(false)
    expect(isMediaBytes(bytes('-----BEGIN'))).toBe(false)
    expect(isMediaBytes(bytes('{"a":1}'))).toBe(false)
    expect(isMediaBytes(bytes('{"a":1}'), true)).toBe(true)
  })
})
