import { describe, expect, it } from 'vitest'
import { slackUserOf } from './slackhuddle'

describe('slackUserOf', () => {
  it('reads the person out of how Slack names an attendee, and what they share as theirs', () => {
    expect(slackUserOf('T0TEAM00001-R0ROOM00001-U0USER00001')).toBe('U0USER00001')
    expect(slackUserOf('T0TEAM00001-R0ROOM00001-U0USER00001#content')).toBe('U0USER00001')
    expect(slackUserOf('T0TEAM00001-R0ROOM00002-U0USER00001-12783369987442')).toBe('U0USER00001')
  })
})
