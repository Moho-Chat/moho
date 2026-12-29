import { describe, expect, it } from 'vitest'
import { LimitedBody, USUAL_LIMIT } from './limited-body'

describe('LimitedBody', () => {
  it('keeps what fits, to the last byte', () => {
    const body = new LimitedBody(10)
    expect(body.add(Buffer.from('hello'))).toBe(true)
    expect(body.add(Buffer.from('world'))).toBe(true)
    expect(body.whole().toString()).toBe('helloworld')
    expect(body.over).toBe(false)
  })

  it('stops a body with no end at the limit, and lets go of what it had', () => {
    const body = new LimitedBody(1024)
    const piece = Buffer.alloc(100)
    let taken = 0
    while (body.add(piece)) taken++
    expect(taken).toBe(10)
    expect(body.over).toBe(true)
    expect(body.whole().length).toBe(0)
    expect(body.add(Buffer.from('x'))).toBe(false)
  })

  it('does not start on one that says it is too long', () => {
    expect(new LimitedBody(10).allows('11')).toBe(false)
    expect(new LimitedBody(10).allows(['11'])).toBe(false)
    expect(new LimitedBody(10).allows('10')).toBe(true)
    expect(new LimitedBody(10).allows(undefined)).toBe(true)
    expect(new LimitedBody(10).allows('nonsense')).toBe(true)
  })

  it('has a limit even when none is named, and none above it', () => {
    for (const none of [undefined, null, 'x', NaN, -1, Infinity]) expect(new LimitedBody(none).most).toBe(USUAL_LIMIT)
    expect(new LimitedBody(1e15).most).toBe(USUAL_LIMIT)
  })
})
