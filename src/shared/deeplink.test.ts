import { describe, expect, it } from 'vitest'
import {
  isDeepLink,
  isMeetCard,
  isTelegramLink,
  meetCardJoinLink,
  parseDeepLink,
  parseTelegramTarget,
  stoatInviteCode,
  isSignalGroupLink,
  isSignalCallLink,
  parseGoogleChatLink,
  parseGoogleMeetLink
} from './deeplink'

describe('a Telegram link', () => {
  it('is what the View in Telegram button of a post opens, and what a message says', () => {
    for (const url of [
      'tg://resolve?domain=disclosetv&post=21953',
      'https://t.me/disclosetv/21953',
      'https://t.me/disclosetv',
      'https://telegram.me/disclosetv/5',
      'https://t.me/+AbC_d-123',
      'https://t.me/joinchat/AbC_d-123',
      'tg://join?invite=AbC_d-123',
      'https://t.me/c/1234567/89',
      'tg://privatepost?channel=1234567&post=89'
    ]) {
      expect(isTelegramLink(url), url).toBe(true)
      expect(isDeepLink(url), url).toBe(true)
      expect(parseDeepLink(url)).toEqual({ service: 'telegram', url })
    }
  })

  it('is not a page about something else, another host, or another tg: link', () => {
    for (const url of [
      'https://t.me/addstickers/Pack',
      'https://t.me/s/disclosetv',
      'https://t.me/proxy?server=a&port=1',
      'https://t.me/',
      'https://example.com/disclosetv/1',
      'https://t.me.example.com/disclosetv/1',
      'tg://login?token=abc',
      'tg://resolve?domain=telegrampassport',
      'tg://addstickers?set=x'
    ]) {
      expect(isTelegramLink(url), url).toBe(false)
      expect(isDeepLink(url), url).toBe(false)
    }
  })

  it('does not turn an irc link into one, nor the other way round', () => {
    expect(parseDeepLink('irc://irc.libera.chat/moho')?.service).toBe('irc')
    expect(isDeepLink('irc://irc.libera.chat/moho')).toBe(true)
    expect(parseDeepLink('tg://login?token=abc')).toBeNull()
    expect(parseDeepLink('https://kick.com/xqc')?.service).toBe('kick')
  })
})

describe('a Stoat invite', () => {
  it('is read from the official addresses, and only those', () => {
    expect(stoatInviteCode('https://stoat.chat/invite/gJhyqXTt')).toBe('gJhyqXTt')
    expect(stoatInviteCode('https://app.stoat.chat/invite/gJhyqXTt/')).toBe('gJhyqXTt')
    expect(stoatInviteCode('https://rvlt.gg/Abc123')).toBe('Abc123')
    expect(stoatInviteCode('https://stoat.chat/')).toBeNull()
    expect(stoatInviteCode('https://example.com/invite/abc')).toBeNull()
    expect(stoatInviteCode('https://stoat.chat.example.com/invite/abc')).toBeNull()
    expect(stoatInviteCode('https://stoat.chat/invite/a b')).toBeNull()
    expect(parseDeepLink('https://stoat.chat/invite/gJhyqXTt')).toEqual({ service: 'stoat', code: 'gJhyqXTt', url: 'https://stoat.chat/invite/gJhyqXTt' })
    expect(isDeepLink('https://stoat.chat/invite/gJhyqXTt')).toBe(true)
  })
})

import { parseXmppLink } from './deeplink'
describe('xmpp: links', () => {
  it('joins a room, with a password that is only the link\'s', () => {
    expect(parseXmppLink('xmpp:room@conference.example.org?join')).toEqual({ service: 'xmpp', jid: 'room@conference.example.org', action: 'join', params: {} })
    expect(parseXmppLink('xmpp:room@conference.example.org?join;password=s3cret')?.params).toEqual({ password: 's3cret' })
  })
  it('adds a contact with the name the link suggests', () => {
    expect(parseXmppLink('xmpp:friend@example.org?roster;name=Best%20Friend')).toEqual({ service: 'xmpp', jid: 'friend@example.org', action: 'roster', params: { name: 'Best Friend' } })
  })
  it('opens a conversation when it says nothing else, and registers on a server with a token', () => {
    expect(parseXmppLink('xmpp:friend@example.org')?.action).toBe('message')
    expect(parseXmppLink('xmpp:example.org?register;preauth=abc')).toEqual({ service: 'xmpp', jid: 'example.org', action: 'register', params: { preauth: 'abc' } })
  })
  it('refuses what it does not act on', () => {
    expect(parseXmppLink('xmpp:example.org?message')).toBeNull()
    expect(parseXmppLink('xmpp:a@b.org?dance')).toBeNull()
    expect(parseXmppLink('xmpp:')).toBeNull()
    expect(parseXmppLink('https://example.org')).toBeNull()
  })
})

describe('a Signal call link', () => {
  const link = 'https://signal.link/call/#key=bcdf-ghkm-npqr-stxz-bcdf-ghkm-npqr-stxz'

  it('is ours, and handed on whole as a call', () => {
    expect(isDeepLink(link)).toBe(true)
    expect(parseDeepLink(link)).toEqual({ service: 'signal', url: link, call: true })
  })

  it('is only the https one on signal.link/call with a key', () => {
    expect(isSignalCallLink('https://signal.link/call/')).toBe(false)
    expect(isSignalCallLink('http://signal.link/call/#key=bcdf-ghkm-npqr-stxz-bcdf')).toBe(false)
    expect(isSignalCallLink('https://signal.link/other/#key=bcdf-ghkm-npqr-stxz-bcdf')).toBe(false)
    expect(isSignalCallLink('https://example.com/call/#key=bcdf-ghkm-npqr-stxz-bcdf')).toBe(false)
  })
})

describe('a Signal group link', () => {
  const link = 'https://signal.group/#CjQKIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEhAAAAAAAAAAAAAAAAAAAAAA'

  it('is ours, and handed on whole', () => {
    expect(isDeepLink(link)).toBe(true)
    expect(parseDeepLink(link)).toEqual({ service: 'signal', url: link })
  })

  it('is only the https one on signal.group, with something after the #', () => {
    expect(isSignalGroupLink('https://signal.group/')).toBe(false)
    expect(isSignalGroupLink('http://signal.group/#CjQKIAAAAAAA')).toBe(false)
    expect(isSignalGroupLink('sgnl://signal.group/#CjQKIAAAAAAA')).toBe(false)
    expect(isSignalGroupLink('https://example.com/#CjQKIAAAAAAA')).toBe(false)
  })
})

describe('Google Chat and Google Meet links', () => {
  it('parses Google Chat Space, DM, and message links', () => {
    expect(parseDeepLink('https://chat.google.com/room/AAQAbCdEfGh')).toEqual({
      service: 'googlechat',
      kind: 'space',
      id: 'AAQAbCdEfGh',
      messageId: undefined,
      url: 'https://chat.google.com/room/AAQAbCdEfGh'
    })
    expect(parseDeepLink('https://chat.google.com/u/0/app/chat/AAQAbCdEfGh/msg_1234')).toEqual({
      service: 'googlechat',
      kind: 'chat',
      id: 'AAQAbCdEfGh',
      messageId: 'msg_1234',
      url: 'https://chat.google.com/u/0/app/chat/AAQAbCdEfGh/msg_1234'
    })
    expect(parseDeepLink('https://mail.google.com/chat/u/0/#chat/space/AAQAbCdEfGh')).toEqual({
      service: 'googlechat',
      kind: 'space',
      id: 'AAQAbCdEfGh',
      messageId: undefined,
      url: 'https://mail.google.com/chat/u/0/#chat/space/AAQAbCdEfGh'
    })
    expect(parseGoogleChatLink('https://chat.google.com/')).toBeNull()
    expect(parseGoogleChatLink('https://example.com/room/AAQAbCdEfGh')).toBeNull()
  })

  it('parses Google Meet call links', () => {
    expect(isDeepLink('https://meet.google.com/abc-defg-hij')).toBe(true)
    expect(parseDeepLink('https://meet.google.com/abc-defg-hij')).toEqual({
      service: 'googlemeet',
      code: 'abc-defg-hij',
      url: 'https://meet.google.com/abc-defg-hij'
    })
    expect(parseGoogleMeetLink('https://meet.google.com/lookup/teamstandup')?.code).toBe('lookup/teamstandup')
    expect(parseGoogleMeetLink('https://meet.google.com/')).toBeNull()
    expect(parseGoogleMeetLink('http://meet.google.com/abc-defg-hij')).toBeNull()
    expect(parseGoogleMeetLink('https://user@meet.google.com/abc-defg-hij')).toBeNull()
    expect(parseGoogleMeetLink('https://meet.google.com:8443/abc-defg-hij')).toBeNull()
    expect(parseGoogleMeetLink('https://evil.example\\@meet.google.com/abc-defg-hij')).toBeNull()
  })

  it('selects Meet cards by kind or parsed join host, never by provider name (C15)', () => {
    expect(isMeetCard({ provider: 'Google Meet', url: 'https://evil.example/meet' })).toBe(false)
    expect(meetCardJoinLink({ provider: 'Google Meet', url: 'https://evil.example/meet' })).toBeNull()
    expect(isMeetCard({ kind: 'meet', url: 'https://meet.google.com/abc-defg-hij' })).toBe(true)
    expect(isMeetCard({ url: 'https://example.org/notes', cta: { url: 'https://meet.google.com/abc-defg-hij' } })).toBe(true)
    expect(
      meetCardJoinLink({
        kind: 'meet',
        url: 'https://meet.google.com/aaa-bbbb-ccc',
        cta: { url: 'https://meet.google.com/xxx-yyyy-zzz' }
      })?.code
    ).toBe('xxx-yyyy-zzz')
  })

  it('distinguishes Telegram private message links from public chats and invites', () => {
    expect(parseTelegramTarget('https://t.me/c/1234567/89')).toEqual({ kind: 'private', target: '1234567', topic: undefined, post: 89 })
    expect(parseTelegramTarget('tg://privatepost?channel=1234567&post=89')).toEqual({ kind: 'private', target: '1234567', topic: undefined, post: 89 })
    expect(parseTelegramTarget('https://t.me/+AbC_d-123')).toEqual({ kind: 'invite', target: 'AbC_d-123' })
    expect(parseTelegramTarget('https://t.me/disclosetv/21953')).toEqual({ kind: 'public', target: 'disclosetv', topic: undefined, post: 21953 })
  })
})
