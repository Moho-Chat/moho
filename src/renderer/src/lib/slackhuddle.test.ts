import { describe, expect, it } from 'vitest'
import { slackUserOf } from './slackhuddle'

describe('slackUserOf', () => {
  it('reads the person out of how Slack names an attendee, and what they share as theirs', () => {
    expect(slackUserOf('T0CNQAC83GW-R0CNZDC0962-U0CNATHP2LX')).toBe('U0CNATHP2LX')
    expect(slackUserOf('T0CNQAC83GW-R0CNZDC0962-U0CNATHP2LX#content')).toBe('U0CNATHP2LX')
    expect(slackUserOf('T0CNQAC83GW-R0CNV7CGUKD-U0CNATHP2LX-12783369987442')).toBe('U0CNATHP2LX')
  })
})
