import { describe, expect, it } from 'vitest'
import { parseDeepLink } from '../../../shared/deeplink'
import type { Account, Buffer } from '../../../shared/wire'
import {
  buildDeepLinkPrompt,
  chooseDeepLinkAccount,
  connectedDiscordAccounts,
  deepLinkAccountLabel,
  deepLinkCandidates,
  deepLinkRequiresConfirmation,
  describeDeepLinkTarget
} from './deeplink-account'

function acc(overrides: Partial<Account> & Pick<Account, 'id' | 'service'>): Account {
  return {
    displayName: overrides.id,
    state: 'connected',
    autojoin: '',
    hasNickservPassword: false,
    saslEnabled: false,
    saslUsername: '',
    allowPlaintextSasl: false,
    reconnectForSasl: false,
    saslMechanism: '',
    hasSaslCertificate: false,
    currentNick: '',
    ssl: true,
    hasPassword: false,
    useTor: false,
    hasKeyBackup: false,
    ...overrides
  }
}

describe('deep-link account choice (D19)', () => {
  it('never picks a disconnected account', () => {
    const link = parseDeepLink('https://t.me/somechannel')!
    const accounts = [acc({ id: 'telegram:1', service: 'telegram', state: 'disconnected' })]
    expect(chooseDeepLinkAccount(link, accounts)).toEqual({ kind: 'none', hasDisconnected: true })
    expect(deepLinkCandidates(link, accounts)).toEqual([])
  })

  it('returns none with hasDisconnected=false when no account of that service exists', () => {
    const link = parseDeepLink('xmpp:room@conference.example.org?join')!
    const accounts = [acc({ id: 'discord:1', service: 'discord' })]
    expect(chooseDeepLinkAccount(link, accounts)).toEqual({ kind: 'none', hasDisconnected: false })
  })

  it('returns the sole connected account and ignores disconnected siblings', () => {
    const link = parseDeepLink('https://stoat.chat/invite/abc123')!
    const live = acc({ id: 'stoat:live', service: 'stoat', displayName: 'Anon', useTor: true })
    const off = acc({ id: 'stoat:off', service: 'stoat', displayName: 'Personal', state: 'disconnected' })
    expect(chooseDeepLinkAccount(link, [off, live])).toEqual({ kind: 'one', account: live })
  })

  it('marks no account beforehand when several fit and none is the one in view', () => {
    const url = 'xmpp:friend@example.org?roster'
    const link = parseDeepLink(url)!
    const personal = acc({ id: 'xmpp:a@example.org', service: 'xmpp', displayName: 'Personal' })
    const anon = acc({ id: 'xmpp:z@example.org', service: 'xmpp', displayName: 'Anon', useTor: true })
    expect(buildDeepLinkPrompt(link, url, [personal, anon]).suggestedId).toBeUndefined()
    expect(buildDeepLinkPrompt(link, url, [personal, anon], { suggestedId: anon.id }).suggestedId).toBe(anon.id)
    expect(buildDeepLinkPrompt(link, url, [anon]).suggestedId).toBe(anon.id)
  })

  it('asks the user when several connected accounts fit, in deterministic order', () => {
    const link = parseDeepLink('xmpp:friend@example.org?roster')!
    const z = acc({ id: 'xmpp:z@example.org', service: 'xmpp', displayName: 'Zed' })
    const a = acc({ id: 'xmpp:a@example.org', service: 'xmpp', displayName: 'Alice', useTor: true })
    const choice = chooseDeepLinkAccount(link, [z, a], 'xmpp:z@example.org')
    expect(choice.kind).toBe('choose')
    if (choice.kind === 'choose') {
      expect(choice.accounts.map((x) => x.id)).toEqual(['xmpp:a@example.org', 'xmpp:z@example.org'])
      expect(choice.suggestedId).toBe('xmpp:z@example.org')
    }
  })

  it('matches IRC accounts only on the same network and only when connected', () => {
    const link = parseDeepLink('ircs://irc.libera.chat/#moho')!
    const a = acc({ id: 'alice@irc.libera.chat', service: 'irc', displayName: 'alice' })
    const b = acc({ id: 'bob@irc.libera.chat', service: 'irc', displayName: 'bob' })
    const other = acc({ id: 'alice@irc.oftc.net', service: 'irc', displayName: 'alice-oftc' })
    const off = acc({ id: 'off@irc.libera.chat', service: 'irc', state: 'disconnected' })
    const choice = chooseDeepLinkAccount(link, [other, off, b, a])
    expect(choice.kind).toBe('choose')
    if (choice.kind === 'choose') {
      expect(choice.accounts.map((x) => x.id)).toEqual(['alice@irc.libera.chat', 'bob@irc.libera.chat'])
    }
  })

  it('matches Google Meet links to connected Google Chat accounts only', () => {
    const link = parseDeepLink('https://meet.google.com/abc-defg-hij')!
    const a = acc({ id: 'googlechat:work', service: 'googlechat', displayName: 'Work' })
    const b = acc({ id: 'googlechat:home', service: 'googlechat', displayName: 'Home' })
    const choice = chooseDeepLinkAccount(link, [a, b])
    expect(choice.kind).toBe('choose')
  })

  it('filters connected Discord accounts for the GIF picker and excludes disconnected ones', () => {
    const live = acc({ id: 'discord:2', service: 'discord', displayName: 'Second' })
    const off = acc({ id: 'discord:1', service: 'discord', displayName: 'First', state: 'disconnected' })
    expect(connectedDiscordAccounts([off, live]).map((a) => a.id)).toEqual(['discord:2'])
  })

  it('marks routed accounts in chooser labels', () => {
    const routed = acc({ id: 'telegram:1', service: 'telegram', displayName: 'Work', useTor: true })
    const direct = acc({ id: 'telegram:2', service: 'telegram', displayName: 'Home', useTor: false })
    expect(deepLinkAccountLabel(routed, 'tor')).toBe('Work (Tor)')
    expect(deepLinkAccountLabel(routed, 'proxy')).toBe('Work (Proxy)')
    expect(deepLinkAccountLabel(direct, 'tor')).toBe('Home')
  })
})

function buf(overrides: Partial<Buffer> & Pick<Buffer, 'id' | 'accountId' | 'name'>): Buffer {
  return {
    kind: 'channel',
    lastActivityTs: 0,
    ...overrides
  }
}

describe('deep-link confirmation rules (C3, C15)', () => {
  it('describes parsed targets rather than raw labels', () => {
    expect(describeDeepLinkTarget(parseDeepLink('https://stoat.chat/invite/gJhyqXTt')!)).toBe('stoat.chat/invite/gJhyqXTt')
    expect(describeDeepLinkTarget(parseDeepLink('https://meet.google.com/abc-defg-hij')!)).toBe('meet.google.com/abc-defg-hij')
    expect(describeDeepLinkTarget(parseDeepLink('ircs://irc.libera.chat/#moho')!)).toBe('#moho on irc.libera.chat')
    expect(describeDeepLinkTarget(parseDeepLink('xmpp:room@conference.example.org?join')!)).toBe('room@conference.example.org')
    expect(describeDeepLinkTarget(parseDeepLink('https://t.me/+AbC_d-123')!)).toBe('t.me/+AbC_d-123')
    expect(describeDeepLinkTarget(parseDeepLink('https://t.me/examplegroup/42')!)).toBe('@examplegroup (post #42)')
  })

  it('requires confirmation before joins, subscriptions, and calls, but not for pure navigation', () => {
    const joined: Buffer[] = [
      buf({ id: 'alice@irc.libera.chat|#moho', accountId: 'alice@irc.libera.chat', name: '#moho' }),
      buf({ id: 'googlechat:1|space:AAQ1234', accountId: 'googlechat:1', name: 'Team', remoteId: 'space:AAQ1234' }),
      buf({ id: 'kick:1|streamer', accountId: 'kick:1', name: 'streamer', remoteId: 'streamer' }),
      buf({ id: 'xmpp:a@example.org|room@conf.example.org', accountId: 'xmpp:a@example.org', name: 'room@conf.example.org', remoteId: 'room@conf.example.org' })
    ]

    // Actions must confirm
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://stoat.chat/invite/abc123')!, 'stoat:1', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://meet.google.com/abc-defg-hij')!, 'googlechat:1', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('ircs://irc.libera.chat/#other')!, 'alice@irc.libera.chat', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://chat.google.com/room/BBZ9999')!, 'googlechat:1', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://kick.com/newstreamer')!, 'kick:1', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('xmpp:other@conf.example.org?join')!, 'xmpp:a@example.org', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('xmpp:bob@example.org?subscribe')!, 'xmpp:a@example.org', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://t.me/+AbC_d-123')!, 'telegram:1', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://t.me/publicchat')!, 'telegram:1', joined)).toBe(true)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://signal.link/call/#key=bcdf-ghkm-npqr-stxz-bcdf-ghkm')!, 'signal:1', joined)).toBe(true)

    // Pure navigation needs no confirmation
    expect(deepLinkRequiresConfirmation(parseDeepLink('ircs://irc.libera.chat/#moho')!, 'alice@irc.libera.chat', joined)).toBe(false)
    expect(deepLinkRequiresConfirmation(parseDeepLink('ircs://irc.libera.chat/')!, 'alice@irc.libera.chat', joined)).toBe(false)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://chat.google.com/room/AAQ1234/msg_99')!, 'googlechat:1', joined)).toBe(false)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://kick.com/streamer')!, 'kick:1', joined)).toBe(false)
    expect(deepLinkRequiresConfirmation(parseDeepLink('xmpp:room@conf.example.org?join')!, 'xmpp:a@example.org', joined)).toBe(false)
    expect(deepLinkRequiresConfirmation(parseDeepLink('xmpp:bob@example.org?message')!, 'xmpp:a@example.org', joined)).toBe(false)
    expect(deepLinkRequiresConfirmation(parseDeepLink('https://t.me/c/1234567/89')!, 'telegram:1', joined)).toBe(false)
  })

  it('builds one confirmation prompt naming camera/microphone for Meet calls', () => {
    const url = 'https://meet.google.com/abc-defg-hij'
    const link = parseDeepLink(url)!
    const acct = acc({ id: 'googlechat:1', service: 'googlechat', displayName: 'Alice' })
    const audio = buildDeepLinkPrompt(link, url, [acct], { video: false, micMuted: false })
    expect(audio.title).toBe('Join Google Meet call?')
    expect(audio.target).toBe('meet.google.com/abc-defg-hij')
    expect(audio.note).toBe('Your microphone will be on.')
    expect(audio.confirmLabel).toBe('Join call')

    const video = buildDeepLinkPrompt(link, url, [acct], { video: true, micMuted: false })
    expect(video.title).toBe('Join Google Meet call with video?')
    expect(video.note).toBe('Your camera and microphone will be used.')
    expect(video.confirmLabel).toBe('Join with video')
  })
})
