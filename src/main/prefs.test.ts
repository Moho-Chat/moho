import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let dir = ''
vi.mock('electron', () => ({ app: { getPath: () => dir } }))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {}, error: () => {} } }))

import { isPrefKey, Prefs, PREF_DEFAULTS } from './prefs'

const file = (): string => path.join(dir, 'prefs.json')
const kept = (): string => fs.readFileSync(file(), 'utf8')

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moho-prefs-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('preference names (C4)', () => {
  it('refuses the names every object answers to, and what is not text', () => {
    const prefs = new Prefs()
    for (const key of ['__proto__', 'constructor', 'prototype', '', ['downloads.directory'], null, 3, { toString: () => 'x' }]) {
      expect(isPrefKey(key)).toBe(false)
      expect(() => prefs.set(key as string, { polluted: true })).toThrow()
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(prefs.get('polluted')).toBeUndefined()
    expect(Object.getPrototypeOf(prefs.all())).toBe(Object.prototype)
  })

  it('answers only what was set, never what an object inherits', () => {
    const prefs = new Prefs()
    for (const key of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(prefs.get(key)).toBeUndefined()
      expect(prefs.get(key, 'mine')).toBe('mine')
    }
  })

  it('drops such a name from a file and keeps the rest', () => {
    fs.writeFileSync(file(), '{"__proto__":{"media.autoplay":false},"constructor":1,"media.loop":false,"ui.zoom":1.2}')
    const prefs = new Prefs()
    expect(prefs.get('media.autoplay')).toBe(true)
    expect(prefs.get('media.loop')).toBe(false)
    prefs.flushNow()
    expect(JSON.parse(kept())).toEqual({ 'media.loop': false, 'ui.zoom': 1.2 })
    expect(kept()).not.toContain('__proto__')
  })

  it('starts from defaults over a file that is not a set of preferences', () => {
    for (const text of ['null', '[1,2]', '"x"', '{', '7']) {
      fs.writeFileSync(file(), text)
      expect(new Prefs().all()).toEqual(PREF_DEFAULTS)
    }
  })
})

describe('an existing profile', () => {
  it('reads and writes back as it was', () => {
    const old = { pinnedBuffers: ['irc:a|#b'], lastReadTs: { 'irc:a|#b': 5 }, 'display.messageMode': 'compact', 'someone.elses.key': [1] }
    fs.writeFileSync(file(), JSON.stringify(old, null, 2))
    const prefs = new Prefs()
    prefs.flushNow()
    expect(kept()).toBe(JSON.stringify(old, null, 2))
    expect(prefs.all()).toEqual({ ...PREF_DEFAULTS, ...old })
  })

  it('still carries the old Sneedchat ids over', () => {
    fs.writeFileSync(file(), JSON.stringify({ pinnedBuffers: ['sockchat:me|1'], 'uploads.sockchat.media': 'x' }))
    const prefs = new Prefs()
    expect(prefs.get('pinnedBuffers')).toEqual(['sneedchat:me|1'])
    expect(prefs.get('uploads.sneedchat.media')).toBe('x')
    prefs.flushNow()
  })
})
