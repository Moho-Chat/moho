import { expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  const make = () => ({ getSpellCheckerLanguages: vi.fn(() => ['en-GB']), setSpellCheckerLanguages: vi.fn() })
  const listeners: Array<(made: unknown) => void> = []
  return { make, listeners, defaultSession: make() }
})
vi.mock('electron', () => ({
  app: { on: (name: string, f: (made: unknown) => void) => name === 'session-created' && electron.listeners.push(f) },
  session: { defaultSession: electron.defaultSession }
}))

import { holdSpelling, releaseSpelling } from './spelling'

it('no session looks for a dictionary when it is made, and only the client’s own gets its languages back, once', () => {
  holdSpelling()
  const signIn = electron.make()
  for (const made of [electron.defaultSession, signIn]) electron.listeners.forEach((f) => f(made))
  expect(electron.defaultSession.setSpellCheckerLanguages.mock.calls).toEqual([[[]]])
  releaseSpelling()
  releaseSpelling()
  expect(electron.defaultSession.setSpellCheckerLanguages.mock.calls).toEqual([[[]], [['en-GB']]])
  expect(signIn.setSpellCheckerLanguages.mock.calls).toEqual([[[]]])
})
