import { describe, expect, it } from 'vitest'
import { parseDeepLink } from '../../../shared/deeplink'
import type { Account } from '../../../shared/wire'
import {
  chooseDeepLinkAccount,
  connectedDiscordAccounts,
  deepLinkAccountLabel,
  deepLinkCandidates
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
