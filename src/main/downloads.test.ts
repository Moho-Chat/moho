import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { localPath, readMedia, safeName, saveMedia } from './downloads'

// #345: a network path is never read - Windows would connect to it over SMB and offer the NetNTLM hash.
describe('local media paths', () => {
  it('takes a local file as local', () => {
    expect(localPath('file:///home/a/x.png')).toBe('/home/a/x.png')
    expect(localPath('/home/a/x.png')).toBe('/home/a/x.png')
    expect(localPath('https://example.com/x.png')).toBeNull()
  })

  it.each(['file://\\\\evil\\share\\a.png', 'file:////evil/share/a.png', '//evil/share/a.png', 'file:///\\evil\\share\\a.png'])(
    'refuses the network path %s',
    async (source) => {
      expect(() => localPath(source)).toThrow()
      const fetched: string[] = []
      const fetchRemote = async (url: string): Promise<never> => {
        fetched.push(url)
        throw new Error('fetched')
      }
      await expect(readMedia(source, fetchRemote)).rejects.toThrow('not a local file')
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moho-dl-'))
      try {
        expect(await saveMedia(source, 'a.png', dir, fetchRemote)).toEqual({ error: 'not a local file' })
        expect(fs.readdirSync(dir)).toEqual([])
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
      expect(fetched).toEqual([])
    }
  )
})

describe('characters nobody can see in a name (C6)', () => {
  it('are left out of a saved file', () => {
    expect(safeName('photo\u202egpj.cpl', '')).toBe('photogpj.cpl')
    expect(safeName('a\u200b.exe\u2066', '')).toBe('a.exe')
    expect(safeName('\u200b.bashrc', '')).toBe('bashrc')
  })
})
