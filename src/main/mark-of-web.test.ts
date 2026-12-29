import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {}, error: () => {} } }))

import { markFromInternet, markIfUnmarked, placeFromInternet } from './mark-of-web'

/*
 * On Windows "name:Zone.Identifier" is a stream inside the file and moves with it. Anywhere else it is an ordinary
 * second file, which is what lets these look at it.
 */
let dir = ''
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moho-mark-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe.skipIf(process.platform === 'win32')('the mark Windows reads (D4)', () => {
  it('says the internet zone and nothing about where the file came from', async () => {
    const file = path.join(dir, 'a.exe')
    expect(await markFromInternet(file, 'win32')).toBe(true)
    expect(fs.readFileSync(`${file}:Zone.Identifier`, 'utf8')).toBe('[ZoneTransfer]\r\nZoneId=3\r\n')
  })

  it('is on the file before the file has its name', async () => {
    const target = path.join(dir, 'a.exe')
    let written = ''
    await placeFromInternet(
      target,
      async (file) => {
        written = file
        expect(fs.existsSync(target)).toBe(false)
        await fs.promises.writeFile(file, 'x')
      },
      'win32'
    )
    expect(written).not.toBe(target)
    expect(fs.existsSync(`${written}:Zone.Identifier`)).toBe(true)
    expect(fs.readFileSync(target, 'utf8')).toBe('x')
    expect(fs.existsSync(written)).toBe(false)
  })

  it('leaves nothing behind when the writing fails', async () => {
    const failing = placeFromInternet(path.join(dir, 'a'), async (f) => {
      fs.writeFileSync(f, 'half')
      throw new Error('disk full')
    }, 'win32')
    await expect(failing).rejects.toThrow('disk full')
    expect(fs.readdirSync(dir)).toEqual([])
  })

  it('still saves where the mark cannot be kept', async () => {
    const target = path.join(dir, 'a.bin')
    // Stands in for FAT: the stream's name is taken by a folder, so writing it fails.
    await placeFromInternet(target, async (f) => {
      fs.writeFileSync(f, 'x')
      fs.mkdirSync(`${f}:Zone.Identifier`)
    }, 'win32')
    expect(fs.readFileSync(target, 'utf8')).toBe('x')
  })

  it('leaves a mark that is there as it is', async () => {
    const file = path.join(dir, 'a')
    fs.writeFileSync(`${file}:Zone.Identifier`, 'older')
    await markIfUnmarked(file, 'win32')
    expect(fs.readFileSync(`${file}:Zone.Identifier`, 'utf8')).toBe('older')
    await markIfUnmarked(path.join(dir, 'b'), 'win32')
    expect(fs.existsSync(path.join(dir, 'b:Zone.Identifier'))).toBe(true)
  })

  it('does nothing on other systems', async () => {
    const target = path.join(dir, 'a')
    await placeFromInternet(target, async (f) => fs.promises.writeFile(f, 'x'), 'linux')
    await markIfUnmarked(target, 'darwin')
    expect(fs.readdirSync(dir)).toEqual(['a'])
  })
})
