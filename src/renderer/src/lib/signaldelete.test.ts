import { describe, expect, it } from 'vitest'
import { signalDeletesHereOnly } from './signaldelete'

const ada = '11111111-1111-4111-8111-111111111111'
const day = 24 * 60 * 60 * 1000
const message = { id: `1000-${ada}` }

describe('deleting a Signal message', () => {
  it('is for everyone for a day', () => {
    expect(signalDeletesHereOnly(message, 'g:ab', 1000 + day)).toBe(false)
    expect(signalDeletesHereOnly(message, 'g:ab', 1001 + day)).toBe(true)
  })
  it('is always for everyone in Note to Self', () => {
    expect(signalDeletesHereOnly(message, `p:${ada}`, 1001 + day)).toBe(false)
  })
  it('leaves a message without a time of its own to the daemon', () => {
    expect(signalDeletesHereOnly({ id: 'pending-1' }, 'g:ab', 9 * day)).toBe(false)
  })
})
