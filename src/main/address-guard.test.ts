import { describe, expect, it } from 'vitest'
import { isAccountServer, privateAddress, privateByName } from './address-guard'

describe('addresses that are not out on the internet (C7)', () => {
  it.each([
    ...['127.0.0.1', '127.9.9.9', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.169.254', '100.64.0.1', '224.0.0.1', '255.255.255.255'],
    ...['::1', '::', '[::1]', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe80::1%eth0', 'fec0::1', 'ff02::1', '2001:0:1::1', '2001:db8::1'],
    // The same places written as IPv6.
    ...['::ffff:127.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:c0a8:1', '::127.0.0.1', '64:ff9b::10.0.0.1', '64:ff9b::a00:1', '2002:7f00:1::', '2002:c0a8:0101::1', '64:ff9b:1::1'],
    // Not addresses.
    ...['', 'localhost', '1.2.3', '1.2.3.4.5', '::1::']
  ])('%s', (ip) => expect(privateAddress(ip)).toBe(true))

  it.each(['1.1.1.1', '172.15.0.1', '172.32.0.1', '100.128.0.1', '192.169.0.1', '198.18.0.7', '2606:4700::1111', '2a00:1450:4001::200e', '::ffff:1.1.1.1', '64:ff9b::101:101', '2002:101:101::1'])(
    '%s is public',
    (ip) => expect(privateAddress(ip)).toBe(false)
  )

  it('knows the names that are only ever here', () => {
    for (const h of ['localhost', 'router', 'LOCALHOST.', 'a.localhost', 'printer.local', 'nas.lan', 'x.home.arpa', '10.0.0.1', '[::1]']) expect(privateByName(h), h).toBe(true)
    for (const h of ['example.org', 'local.example.org', '1.1.1.1', 'abc.onion', '[2606:4700::1111]']) expect(privateByName(h), h).toBe(false)
  })
})

describe("a server of the person's own", () => {
  const servers = [
    { host: 'chat.home.lan', port: 443 },
    { host: '192.168.0.60', port: 8065 },
    { host: 'example.lan', port: null },
    { host: 'localhost', port: 8890 },
    { host: 'nas', port: 80 }
  ]
  it('is let through, with its files beside it', () => {
    for (const [h, p] of [['chat.home.lan', 443], ['Chat.Home.LAN.', 8080], ['files.chat.home.lan', 443], ['192.168.0.60', 9000], ['upload.example.lan', 5443], ['localhost', 8890], ['nas', 81]] as const) {
      expect(isAccountServer(h, p, servers), `${h}:${p}`).toBe(true)
    }
  })
  it('lets nothing else through', () => {
    for (const [h, p] of [['home.lan', 443], ['evilchat.home.lan', 443], ['192.168.0.6', 8065], ['1.192.168.0.60', 80], ['localhost', 631], ['127.0.0.1', 8890], ['x.nas', 80], ['x.localhost', 8890], ['', 80]] as const) {
      expect(isAccountServer(h, p, servers), `${h}:${p}`).toBe(false)
    }
    // An IRC bouncer or an XMPP server on this machine, which has no web address to go by.
    expect(isAccountServer('127.0.0.1', 631, [{ host: '127.0.0.1', port: null }])).toBe(false)
    expect(isAccountServer('192.168.0.60', 80, [])).toBe(false)
    expect(isAccountServer('router', 80, [{ host: '', port: null }])).toBe(false)
  })
})
