import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ dialog: {} }))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {}, error: () => {} } }))

import { openQuestion } from './open-file'

const ask = (file: string, real = file, exported = false) => openQuestion(file, real, exported)

describe('opening a file from a conversation (C6)', () => {
  it('opens what is only looked at or listened to', () => {
    expect(ask('/d/a.png')).toBeNull()
    expect(ask('/d/song.opus')).toBeNull()
  })

  it('asks about the rest by name and type, and does not open on Enter or Escape', () => {
    for (const name of ['a.docx', 'a.exe', 'a.desktop', 'README', 'a.unknown']) {
      const q = ask(`/d/${name}`)!
      expect(q.detail).toContain(`Name: ${name}`)
      expect(q.buttons[q.safe]).toBe('Show in folder')
      expect(q.buttons[q.cancel!]).toBe('Cancel')
    }
    expect(ask('/d/a.cpl')!.message).toMatch(/program/)
    expect(ask('/d/a.cpl')!.detail).toContain('Type: .cpl')
    expect(ask('/d/README')!.detail).toContain('not said by its name')
  })

  it('judges the file a link leads to', () => {
    const q = ask('/d/a.png', '/opt/tool.sh')!
    expect(q.detail).toContain('Leads to: tool.sh')
    expect(q.message).toMatch(/program/)
  })

  it('writes out what is hidden in a name', () => {
    expect(ask('/d/photo\u202egpj.cpl')!.detail).toContain('photo[U+202E]gpj.cpl')
  })

  it("opens moho's own exports, and only as what they are", () => {
    expect(ask('/d/index.html', undefined, true)).toBeNull()
    expect(ask('/d/index.html')).not.toBeNull()
    expect(ask('/d/index.exe', undefined, true)).not.toBeNull()
    expect(ask('/d/index.html', '/d/other.html', true)).not.toBeNull()
  })
})
