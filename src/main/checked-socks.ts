import dns from 'node:dns/promises'
import net from 'node:net'
import { plainHost, privateAddress } from './address-guard'

/**
 * A SOCKS5 server on this machine that connects only to where main may fetch from (C7).
 *
 * Chromium makes main's requests, and it neither says which address it is about to use nor waits for a yes. Given a
 * proxy, though, it hands over every connection as a name and a port: the first one, and those of every redirect. The
 * name is looked up here, the answers are checked, and the connection goes to an address that was checked, so there is
 * no second lookup that could answer differently. TLS runs through it untouched, between Chromium and the server.
 */

/** What decides, for one host and port. True lets a private address through: the person's own server. */
export type Exempt = (host: string, port: number) => boolean
export type Lookup = (host: string) => Promise<{ address: string; family: number }[]>

const system: Lookup = (host) => dns.lookup(host, { all: true })

/** The addresses that may be connected to for a host. Empty when there are only refused ones. */
export async function checkedAddresses(host: string, port: number, exempt: Exempt, lookup: Lookup = system): Promise<{ address: string; family: number }[]> {
  const h = plainHost(host)
  const found = net.isIP(h) ? [{ address: h, family: net.isIP(h) }] : await lookup(h)
  return exempt(h, port) ? found : found.filter((a) => !privateAddress(a.address))
}

const enum Reply {
  Done = 0,
  Failed = 1,
  NotAllowed = 2,
  Unreachable = 4,
  NoSuchCommand = 7,
  NoSuchAddress = 8
}

const answer = (code: Reply): Buffer => Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0])

/** The request in what has arrived so far: undefined while it is not all there, null when it is not one. */
export function readRequest(b: Buffer): { command: number; host: string; port: number; length: number } | null | undefined {
  if (b.length < 5) return undefined
  if (b[0] !== 5) return null
  const kind = b[3]
  const [from, size] = kind === 1 ? [4, 4] : kind === 4 ? [4, 16] : kind === 3 ? [5, b[4]] : [0, 0]
  if (!size) return null
  const length = from + size + 2
  if (b.length < length) return undefined
  const raw = b.subarray(from, from + size)
  const host =
    kind === 1 ? raw.join('.') : kind === 3 ? raw.toString('latin1') : Array.from({ length: 8 }, (_, i) => raw.readUInt16BE(i * 2).toString(16)).join(':')
  return { command: b[1], host, port: b.readUInt16BE(from + size), length }
}

function serve(client: net.Socket, exempt: Exempt, lookup: Lookup): void {
  let held = Buffer.alloc(0)
  let greeted = false
  let connected = false
  let out: net.Socket | null = null
  const end = (code?: Reply): void => {
    if (code !== undefined && !client.destroyed) client.end(answer(code))
    else client.destroy()
    out?.destroy()
  }
  client.setTimeout(30_000, () => end())
  client.on('error', () => end())
  client.on('close', () => out?.destroy())

  const connect = async (host: string, port: number): Promise<void> => {
    let addresses: { address: string; family: number }[]
    try {
      addresses = await checkedAddresses(host, port, exempt, lookup)
    } catch {
      return end(Reply.Unreachable)
    }
    if (!addresses.length) return end(Reply.NotAllowed)
    if (client.destroyed) return
    // The name goes along only so that Node may try the addresses in turn; its "lookup" is the list checked above.
    out = net.connect({ host: 'checked', port, autoSelectFamily: true, lookup: (_h, _o, done) => (done as (e: null, a: typeof addresses) => void)(null, addresses) })
    out.on('error', () => end(connected ? undefined : Reply.Unreachable))
    out.once('connect', () => {
      connected = true
      client.setTimeout(0)
      client.write(answer(Reply.Done))
      if (held.length) out!.write(held)
      client.pipe(out!)
      out!.pipe(client)
      client.resume()
    })
    out.on('close', () => client.destroy())
  }

  const read = (chunk: Buffer): void => {
    held = Buffer.concat([held, chunk])
    if (!greeted) {
      if (held.length < 2 || held.length < 2 + held[1]) return
      if (held[0] !== 5) return end()
      held = held.subarray(2 + held[1])
      greeted = true
      client.write(Buffer.from([5, 0]))
    }
    const request = readRequest(held)
    if (request === undefined) return
    if (request === null) return end(Reply.NoSuchAddress)
    if (request.command !== 1) return end(Reply.NoSuchCommand)
    client.off('data', read)
    client.pause()
    held = held.subarray(request.length)
    void connect(request.host, request.port)
  }
  client.on('data', read)
}

/** Starts one, on a port of loopback the system picks. */
export function startCheckedSocks(exempt: Exempt, lookup: Lookup = system): Promise<{ port: number; close: () => void }> {
  return new Promise((resolve, reject) => {
    const server = net.createServer((client) => serve(client, exempt, lookup))
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.unref()
      resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close() })
    })
  })
}
