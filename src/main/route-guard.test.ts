import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ dialog: {} }))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {}, error: () => {} } }))

import { ROUTE_KEPT } from '../shared/routing'
import { quoted, type Question } from './ask'
import { RouteGuard, shownProxy } from './route-guard'

const NET = { torMode: 'embedded', proxy: null as string | null, tunnelAll: true }
const ACCOUNTS = [
  { id: 'discord:1', displayName: 'Wren', useTor: true, routeLevel: 'strict' },
  { id: 'irc:libera', displayName: 'irc:libera', useTor: true, routeLevel: 'service' },
  { id: 'kick:9', useTor: false, routeLevel: 'clearnet' },
  { id: 'sneedchat:wren', useTor: true, routeLevel: 'service' },
  { id: 'xmpp:wren@example.org', useTor: false }
]

function set(over: { net?: unknown; accounts?: unknown; answer?: number } = {}) {
  const state = { net: 'net' in over ? over.net : NET, accounts: over.accounts ?? ACCOUNTS }
  const ask = vi.fn(async (method: string) => {
    if (method === 'getNetSettings') return state.net
    if (method === 'listAccounts') return state.accounts
    if (method === 'getXmppSettings') return { pinSha256: 'aabb', caPem: '' }
    throw new Error(`unknown method ${method}`)
  })
  const person = vi.fn(async (_q: Question) => over.answer ?? 1)
  const guard = new RouteGuard(ask)
  return { state, ask, person, check: (method: string, params: unknown) => guard.check(method, params, person) }
}

describe('loosening is asked about, by main (C5)', () => {
  const loosening: [string, Record<string, unknown>, RegExp][] = [
    ['setNetSettings', { tunnelAll: false }, /own address/],
    ['setNetSettings', { torMode: 'proxy', proxy: 'socks5h://203.0.113.9:1080' }, /203\.0\.113\.9:1080/],
    ['setAccountRoute', { accountId: 'discord:1', level: 'clearnet' }, /Wren \(discord:1\)/],
    ['setAccountRoute', { accountId: 'discord:1', level: 'service' }, /Wren/],
    // What the daemon takes for a missing level.
    ['setAccountRoute', { accountId: 'irc:libera' }, /irc:libera/],
    ['setAccountRouted', { accountId: 'irc:libera', enabled: false }, /irc:libera/],
    ['setAccountRouted', { accountId: 'irc:libera' }, /irc:libera/],
    // "On" is the middle position, so it lowers a strict account.
    ['setAccountRouted', { accountId: 'discord:1', enabled: true }, /Wren/],
    ['addSneedChatAccount', { username: ' wren ', password: 'x', useTor: false }, /sneedchat:wren/],
    ['trustXmppCertificate', { accountId: 'xmpp:wren@example.org', sha256: 'ab12' }, /ab12/],
    ['editXmppAccount', { accountId: 'xmpp:wren@example.org', pinSha256: 'CC:DD' }, /CC:DD/],
    ['editXmppAccount', { accountId: 'xmpp:wren@example.org', caPem: '-----BEGIN' }, /authority/]
  ]

  it.each(loosening)('%s %j: no means no, yes sends it', async (method, params, names) => {
    const no = set({ answer: 0 })
    expect(await no.check(method, params)).toEqual({ refused: ROUTE_KEPT })
    expect(no.person.mock.calls[0][0].detail).toMatch(names)
    // The safe button is the one Enter and Escape press, and it is not the yes.
    expect(no.person.mock.calls[0][0]).toMatchObject({ safe: 0 })
    expect(no.person.mock.calls[0][0].buttons[0]).toBe('Cancel')
    const yes = set()
    expect(await yes.check(method, params)).toHaveProperty('params')
    expect(yes.person).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['setNetSettings', { tunnelAll: true }],
    ['setNetSettings', {}],
    // Saving what is there already, as the form does.
    ['setNetSettings', { torMode: 'embedded', proxy: '' }],
    // A proxy that is only written down changes nothing until it is used, and is asked about then.
    ['setNetSettings', { torMode: 'embedded', proxy: '203.0.113.9:1080' }],
    ['setAccountRoute', { accountId: 'kick:9', level: 'strict' }],
    ['setAccountRoute', { accountId: 'irc:libera', level: 'strict' }],
    ['setAccountRoute', { accountId: 'irc:libera', level: 'service' }],
    ['setAccountRoute', { accountId: 'nobody', level: 'clearnet' }],
    ['setAccountRouted', { accountId: 'kick:9', enabled: true }],
    ['addSneedChatAccount', { username: 'wren', password: 'x', useTor: true }],
    ['addSneedChatAccount', { username: 'new', password: 'x', useTor: false }],
    ['editXmppAccount', { accountId: 'xmpp:wren@example.org', host: 'xmpp.example.org', pinSha256: 'AA:BB', caPem: '' }],
    ['editXmppAccount', { accountId: 'xmpp:wren@example.org', pinSha256: '' }],
    ['sendMessage', { bufferId: 'b', text: 'hi' }]
  ])('%s %j is not asked about', async (method, params) => {
    const s = set()
    expect(await s.check(method, params)).toHaveProperty('params')
    expect(s.person).not.toHaveBeenCalled()
  })

  it('asks when a proxy written down earlier is put to use', async () => {
    const s = set({ net: { ...NET, proxy: '203.0.113.9:1080' }, answer: 0 })
    expect(await s.check('setNetSettings', { torMode: 'proxy' })).toEqual({ refused: ROUTE_KEPT })
  })

  it('asks once for both, when the tunnel goes and the proxy changes together', async () => {
    const s = set({ answer: 0 })
    await s.check('setNetSettings', { tunnelAll: false, torMode: 'proxy', proxy: '203.0.113.9:1080' })
    expect(s.person).toHaveBeenCalledTimes(1)
    expect(s.person.mock.calls[0][0].detail).toMatch(/own address[\s\S]*203\.0\.113\.9/)
  })

  it('sends what was asked about, in full', async () => {
    const s = set()
    expect(await s.check('setNetSettings', { tunnelAll: false, extra: 1 })).toEqual({ params: { torMode: 'embedded', proxy: '', tunnelAll: false } })
  })
})

describe('what cannot be known is refused', () => {
  it('refuses when the daemon does not say how things are', async () => {
    for (const over of [{ net: null }, { net: {} }]) {
      expect(await set(over).check('setNetSettings', { tunnelAll: false })).toHaveProperty('refused')
    }
    const s = set({ accounts: { error: 1 } })
    expect(await s.check('setAccountRoute', { accountId: 'discord:1', level: 'clearnet' })).toHaveProperty('refused')
    expect(s.person).not.toHaveBeenCalled()
  })

  it('puts one question at a time, and lets tightening through meanwhile', async () => {
    let answer: (n: number) => void = () => {}
    const s = set()
    s.person.mockImplementation(() => new Promise<number>((r) => (answer = r)))
    const first = s.check('setNetSettings', { tunnelAll: false })
    await vi.waitFor(() => expect(s.person).toHaveBeenCalledTimes(1))
    expect(await s.check('setAccountRoute', { accountId: 'discord:1', level: 'clearnet' })).toHaveProperty('refused')
    expect(await s.check('setAccountRoute', { accountId: 'kick:9', level: 'strict' })).toHaveProperty('params')
    answer(0)
    expect(await first).toEqual({ refused: ROUTE_KEPT })
    s.person.mockResolvedValue(1)
    expect(await s.check('setNetSettings', { tunnelAll: false })).toHaveProperty('params')
  })

  it('does not take a yes for something other than what was shown', async () => {
    const s = set({ net: { torMode: 'proxy', proxy: 'a.example:1', tunnelAll: true } })
    s.person.mockImplementation(async () => {
      s.state.net = { torMode: 'proxy', proxy: 'b.example:1', tunnelAll: true }
      return 1
    })
    expect(await s.check('setNetSettings', { tunnelAll: false })).toHaveProperty('refused')
  })
})

describe('what a question shows', () => {
  it('leaves out the password in a proxy address', () => {
    expect(shownProxy('socks5h://wren:secret@203.0.113.9:1080')).toBe('socks5h://203.0.113.9:1080')
    expect(shownProxy('wren:secret@203.0.113.9:1080')).toBe('203.0.113.9:1080')
  })

  it('keeps text from outside on one line, whole at its end, with nothing hidden', () => {
    expect(quoted('a\n\nPress Yes')).toBe('a[U+000A][U+000A]Press Yes')
    expect(quoted('a\u202egnp.exe')).toBe('a[U+202E]gnp.exe')
    const long = quoted(`${'x'.repeat(300)}.pdf.exe`)
    expect([...long].length).toBe(80)
    expect(long.endsWith('.pdf.exe')).toBe(true)
  })
})
