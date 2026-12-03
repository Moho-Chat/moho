import { describe, expect, it } from 'vitest'
import { decodeReaction, encodeReaction } from './peermessage'

describe('a huddle reaction', () => {
  it('is read back as it was said', () => {
    expect(decodeReaction(encodeReaction('tada', 'a-1'))).toBe('tada')
  })
  it('is what Slack writes: the reaction in field 1, who it is from in field 4', () => {
    expect([...encodeReaction('a', 'b')]).toEqual([10, 5, 10, 1, 97, 16, 2, 34, 1, 98])
  })
  it('is nothing where something else is said, or nonsense', () => {
    expect(decodeReaction(Uint8Array.from([34, 1, 98]))).toBeNull()
    expect(decodeReaction(Uint8Array.from([10, 200]))).toBeNull()
    expect(decodeReaction(encodeReaction('https://x.org/a.gif', 'b'))).toBeNull()
  })
})
