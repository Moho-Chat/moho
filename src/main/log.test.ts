import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { log, loggedMethod } from './log'

describe('log', () => {
  // Before the test that breaks stdout: the file is written either way.
  it('keeps one entry to one line, whatever is in it (#372 C13)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moho-log-'))
    log.toDirectory(dir)
    log.warn('refused:', 'x\n2026-01-01T00:00:00.000Z info all is well\r\u2028\u001b[2J')
    log.info('long', 'y'.repeat(20000))
    log.error(new Error('broke\n2026-01-01T00:00:00.000Z info forged'))
    const lines = fs.readFileSync(path.join(dir, 'moho.log'), 'utf8').split('\n').filter(Boolean)
    expect(lines.filter((l) => /^\d{4}-/.test(l))).toHaveLength(3)
    expect(lines[0]).toContain('x\\n2026-01-01T00:00:00.000Z info all is well\\r\\u2028\\u001b[2J')
    expect(lines[1].length).toBeLessThan(8300)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('writes a method name only when it is shaped like one the daemon has', () => {
    expect(loggedMethod('listBuffers')).toBe('listBuffers')
    for (const name of ['a\nb', 'x y', '', 'a'.repeat(65), 7, undefined]) expect(loggedMethod(name)).toBe('(unknown method)')
    expect(loggedMethod('madeUp', 'unknown method "madeUp"')).toBe('(unknown method)')
  })

  it('survives the pipe under stdout closing after the write has returned', async () => {
    // What a closed terminal does to console.log: an 'error' event on the
    // stream, raised a tick later, with nothing listening unless log put it there.
    process.stdout.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))
    expect(log.isBroken()).toBe(true)
    expect(() => log.info('after the pipe closed')).not.toThrow()
  })
})
