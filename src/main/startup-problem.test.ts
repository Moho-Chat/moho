import { describe, expect, it } from 'vitest'
import { newNotices, problemQuestion, startupProblemIn } from './startup-problem'

describe('a daemon that cannot start', () => {
  it('is read from its line, and from nothing else', () => {
    const line = 'nobilis-startup-problem {"message":"m","detail":"d","accept":"Use the file that is there"}'
    expect(startupProblemIn(line)).toEqual({ message: 'm', detail: 'd', accept: 'Use the file that is there' })
    expect(startupProblemIn('nobilis-startup-problem {"message":"m","detail":"d","accept":null}')?.accept).toBeNull()
    for (const other of ['', `x ${line}`, 'nobilis-startup-problem {', 'nobilis-startup-problem {"message":1}']) expect(startupProblemIn(other)).toBeNull()
  })

  it('quits unless the person says to use the file', () => {
    const question = problemQuestion({ message: 'm', detail: 'd', accept: 'Use it' })
    expect([question.buttons, question.safe]).toEqual([['Quit moho', 'Use it'], 0])
    expect(problemQuestion({ message: 'm', detail: 'd', accept: null }).buttons).toEqual(['Quit moho'])
  })
})

describe('notices', () => {
  it('are shown once each, from the answer or the event', () => {
    const shown = new Set<string>()
    expect(newNotices([{ id: 'a', text: 'A' }], shown)).toEqual(['A'])
    expect(newNotices({ notices: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] }, shown)).toEqual(['B'])
    for (const odd of [null, undefined, 5, {}, [null, { id: 1 }]]) expect(newNotices(odd, shown)).toEqual([])
  })
})
