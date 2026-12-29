import http from 'node:http'
import net from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkedAddresses, readRequest, startCheckedSocks, type Lookup } from './checked-socks'

let web: http.Server
let port = 0
let visits: string[] = []
beforeEach(async () => {
  visits = []
  web = http.createServer((req, res) => {
    visits.push(req.headers.host ?? '')
    res.end('here')
  })
  await new Promise<void>((r) => web.listen(0, '127.0.0.1', r))
  port = (web.address() as net.AddressInfo).port
})
afterEach(() => web.close())

/** One request through the server: the reply code, and what came back after a connection. */
function through(socks: number, host: string, to: number, inPieces = false): Promise<{ code: number; body: string }> {
  return new Promise((resolve, reject) => {
    const s = net.connect(socks, '127.0.0.1')
    let held = Buffer.alloc(0)
    const name = Buffer.from(host)
    const request = Buffer.concat([Buffer.from([5, 1, 0]), Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([to >> 8, to & 255])])
    const rest = Buffer.from(`GET / HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)
    s.on('connect', () => {
      if (inPieces) for (const b of request) s.write(Buffer.from([b]))
      else s.write(Buffer.concat([request, rest]))
      if (inPieces) s.write(rest)
    })
    s.on('data', (d) => (held = Buffer.concat([held, d])))
    s.on('close', () => resolve({ code: held[3], body: held.subarray(12).toString() }))
    s.on('error', reject)
  })
}
const names = (list: Record<string, string[]>): Lookup => async (h) => {
  if (!list[h]) throw new Error('ENOTFOUND')
  return list[h].map((address) => ({ address, family: net.isIP(address) }))
}

describe('where main may connect to (C7)', () => {
  it('refuses this machine and its network, by address and by name', async () => {
    const guard = await startCheckedSocks(() => false, names({ 'pictures.example': ['127.0.0.1'], 'six.example': ['::ffff:127.0.0.1'] }))
    for (const host of ['127.0.0.1', '192.168.0.1', '::1', 'pictures.example', 'six.example']) {
      expect((await through(guard.port, host, port)).code, host).toBe(2)
    }
    expect((await through(guard.port, 'nowhere.example', port)).code).toBe(4)
    expect(visits).toEqual([])
    guard.close()
  })

  it("lets the person's own server through, whole", async () => {
    const guard = await startCheckedSocks((h, p) => h === 'chat.home.lan' && p === port, names({ 'chat.home.lan': ['127.0.0.1'], 'other.lan': ['127.0.0.1'] }))
    for (const pieces of [false, true]) {
      const got = await through(guard.port, 'chat.home.lan', port, pieces)
      expect(got.code).toBe(0)
      expect(got.body).toMatch(/^HTTP\/1\.1 200[\s\S]*here/)
    }
    expect((await through(guard.port, 'other.lan', port)).code).toBe(2)
    guard.close()
  })

  it('connects to the address it looked at, not to a second answer', async () => {
    let asked = 0
    const rebinding: Lookup = async () => [{ address: asked++ ? '127.0.0.1' : '203.0.114.1', family: 4 }]
    expect(await checkedAddresses('a.example', 80, () => false, rebinding)).toEqual([{ address: '203.0.114.1', family: 4 }])
    expect(asked).toBe(1)
  })

  it('keeps the public addresses of a name that has both', async () => {
    expect(await checkedAddresses('a.example', 80, () => false, names({ 'a.example': ['10.0.0.1', '1.1.1.1', '::1'] }))).toEqual([{ address: '1.1.1.1', family: 4 }])
  })

  it('reads a request only when it is all there', () => {
    const v6 = Buffer.from([5, 1, 0, 4, ...Array(15).fill(0), 1, 0, 80])
    expect(readRequest(v6)).toMatchObject({ host: '0:0:0:0:0:0:0:1', port: 80 })
    expect(readRequest(v6.subarray(0, 21))).toBeUndefined()
    expect(readRequest(Buffer.from([4, 1, 0, 1, 0]))).toBeNull()
    expect(readRequest(Buffer.from([5, 1, 0, 9, 0]))).toBeNull()
    expect(readRequest(Buffer.from([5, 1, 0, 3, 0, 0, 80]))).toBeNull()
  })

  it('takes nothing but a plain connection', async () => {
    const guard = await startCheckedSocks(() => true)
    const said = await new Promise<Buffer>((resolve) => {
      const s = net.connect(guard.port, '127.0.0.1', () => s.write(Buffer.from([5, 1, 0, 5, 2, 0, 1, 127, 0, 0, 1, 0, 80])))
      const all: Buffer[] = []
      s.on('data', (d) => all.push(d))
      s.on('close', () => resolve(Buffer.concat(all)))
    })
    expect(said[3]).toBe(7)
    guard.close()
  })
})
