import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answers, findEndpoint, isProof, proofIn, retireOldDaemon, type Endpoint, type Surroundings } from './endpoint'
import { NobilisClient } from './nobilis-client'

vi.mock('./log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, loggedMethod: (m: string) => m }))

let dir: string
const open: { close: () => void }[] = []

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moho-endpoint-'))
})
afterEach(() => {
  for (const one of open.splice(0)) one.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

const PIPE = '\\\\.\\pipe\\nobilis-S-1-5-21-1-x'
const KEY = Buffer.alloc(32, 7)

const at = (platform: NodeJS.Platform): Surroundings => ({
  platform,
  home: path.join(dir, 'home'),
  appData: path.join(dir, 'roaming'),
  runtimeDir: path.join(dir, 'run'),
  uid: process.getuid?.() ?? -1
})

/** The daemon's side of `proveOwner`: `key` is what it signs with, and `first` what it says unasked. */
function daemon(key: Buffer | null, first: object[] = []): Promise<{ endpoint: Endpoint; heard: string[] }> {
  const at = path.join(dir, `d${open.length}.sock`)
  const heard: string[] = []
  const server = net.createServer((sock) => {
    sock.on('error', () => {})
    for (const said of first) sock.write(JSON.stringify(said) + '\n')
    sock.on('data', (chunk) => {
      for (const line of chunk.toString().split('\n').filter(Boolean)) {
        const { id, method, params } = JSON.parse(line)
        heard.push(method)
        if (method !== 'proveOwner') sock.write(JSON.stringify({ id, result: 'yours' }) + '\n')
        else if (key) {
          const proof = createHmac('sha256', key).update(`nobilis ipc v1\n${at}\n${params.nonce}`).digest('hex')
          sock.write(JSON.stringify({ id, result: { proof } }) + '\n' + JSON.stringify({ event: 'after', data: 1 }) + '\n')
        } else sock.write(JSON.stringify({ id, error: 'unknown method "proveOwner"' }) + '\n')
      }
    })
  })
  open.push(server)
  return new Promise((resolve) => server.listen(at, () => resolve({ endpoint: { path: at, key: KEY }, heard })))
}

describe('where the daemon is', () => {
  const introduce = (folder: string, said: unknown): void => {
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'ipc.json'), typeof said === 'string' ? said : JSON.stringify(said))
  }

  it('on Windows it is where the data folder says, and nowhere without that', () => {
    expect(findEndpoint(at('win32'))).toBeNull()
    introduce(path.join(dir, 'roaming', 'nobilis'), { version: 1, endpoint: PIPE, key: KEY.toString('hex') })
    expect(findEndpoint(at('win32'))).toEqual({ path: PIPE, key: KEY })
    // The folder the first versions used comes first, as it does for the daemon.
    fs.mkdirSync(path.join(dir, 'home', '.config', 'nobilis'), { recursive: true })
    expect(findEndpoint(at('win32'))).toBeNull()
    introduce(path.join(dir, 'home', '.config', 'nobilis'), { version: 1, endpoint: `${PIPE}2`, key: KEY.toString('hex') })
    expect(findEndpoint(at('win32'))?.path).toBe(`${PIPE}2`)
  })

  it('takes no pipe of another machine, no short key and nothing that is not what it knows', () => {
    const key = KEY.toString('hex')
    for (const said of ['', 'null', '[]', '{', { version: 2, endpoint: PIPE, key }, { version: 1, endpoint: PIPE }, { version: 1, endpoint: PIPE, key: 'ab' }, { version: 1, endpoint: '\\\\server\\pipe\\nobilis', key }, { version: 1, endpoint: 'C:\\file', key }, { version: 1, endpoint: `${PIPE}\\..\\x`, key }]) {
      introduce(path.join(dir, 'roaming', 'nobilis'), said)
      expect(findEndpoint(at('win32'))).toBeNull()
    }
  })

  it.skipIf(process.platform === 'win32')('elsewhere it is in a folder nobody else can write to', () => {
    const folder = path.join(dir, 'run', 'nobilis')
    expect(findEndpoint(at('linux'))).toBeNull()
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
    expect(findEndpoint(at('linux'))).toEqual({ path: path.join(folder, 'nobilis.sock'), key: null })
    expect(findEndpoint({ ...at('linux'), uid: at('linux').uid + 1 })).toBeNull()
    fs.chmodSync(folder, 0o777)
    expect(findEndpoint(at('linux'))).toBeNull()
    fs.renameSync(folder, `${folder}2`)
    fs.chmodSync(`${folder}2`, 0o700)
    fs.symlinkSync(`${folder}2`, folder)
    expect(findEndpoint(at('linux'))).toBeNull()
  })
})

describe('whose daemon it is', () => {
  it('is settled by the same numbers as in nobilis/src/ipc.rs', () => {
    const proof = 'b484356d59d5a94e3c20cabf15ee000450e0be4dd2a0b8a1e14eb51432f4fa12'
    const nonce = '00'.repeat(32)
    expect(isProof({ path: PIPE, key: KEY }, nonce, proof)).toBe(true)
    expect(isProof({ path: PIPE, key: Buffer.alloc(32, 8) }, nonce, proof)).toBe(false)
    expect(isProof({ path: `${PIPE}2`, key: KEY }, nonce, proof)).toBe(false)
    for (const other of ['', 'zz', proof.slice(2), null, undefined, 5]) expect(isProof({ path: PIPE, key: KEY }, nonce, other)).toBe(false)
  })

  it('reads the answer and not an event that looks like one', () => {
    expect(proofIn('{"id":0,"result":{"proof":"ab"}}')).toBe('ab')
    expect(proofIn('{"id":0,"error":"no"}')).toBeNull()
    for (const line of ['{"id":1,"result":{"proof":"ab"}}', '{"id":0,"event":"x","result":{"proof":"ab"}}', 'null', 'x']) expect(proofIn(line)).toBeUndefined()
  })

  it('adopts a daemon that proves itself and no other', async () => {
    expect(await answers(null)).toBe(false)
    expect(await answers({ path: path.join(dir, 'none'), key: KEY })).toBe(false)
    expect(await answers((await daemon(KEY)).endpoint)).toBe(true)
    expect(await answers((await daemon(Buffer.alloc(32, 9))).endpoint)).toBe(false)
    expect(await answers((await daemon(null)).endpoint)).toBe(false)
  })

  const connected = async (endpoint: Endpoint): Promise<{ client: NobilisClient; pushed: string[]; answer: Promise<unknown> }> => {
    const client = new NobilisClient(() => endpoint)
    const pushed: string[] = []
    client.on('push', (frame) => pushed.push(frame.event))
    const answer = client.request('login', { password: 'secret' })
    client.start()
    open.push({ close: () => client.stop() })
    return { client, pushed, answer }
  }

  it('sends what was waiting, and believes events, only after the proof', async () => {
    const { endpoint, heard } = await daemon(KEY, [{ event: 'before', data: 1 }])
    const { client, pushed, answer } = await connected(endpoint)
    expect(await answer).toBe('yours')
    expect(client.linkUp).toBe(true)
    expect(heard).toEqual(['proveOwner', 'login'])
    expect(pushed).toEqual(['after'])
  })

  it('tells an impostor nothing', async () => {
    for (const key of [Buffer.alloc(32, 9), null]) {
      const { endpoint, heard } = await daemon(key, [{ event: 'before', data: 1 }])
      const { client, pushed, answer } = await connected(endpoint)
      let settled = false
      answer.then(() => (settled = true), () => (settled = true))
      await vi.waitFor(() => expect(heard.length).toBeGreaterThan(1))
      expect(new Set(heard)).toEqual(new Set(['proveOwner']))
      expect([client.linkUp, pushed]).toEqual([false, []])
      client.stop()
      expect(settled).toBe(true)
    }
  })

  it('looks for the daemon again on every connection', async () => {
    const first = await daemon(KEY)
    let endpoint: Endpoint | null = null
    const client = new NobilisClient(() => endpoint)
    open.push({ close: () => client.stop() })
    client.start()
    expect(client.linkUp).toBe(false)
    endpoint = first.endpoint
    await vi.waitFor(() => expect(client.linkUp).toBe(true), 3000)
  })

  it('asks an older daemon to stop, and waits for it', async () => {
    const { endpoint, heard } = await daemon(null)
    const waiting = retireOldDaemon(endpoint.path)
    await vi.waitFor(() => expect(heard).toEqual(['shutdown']))
    open.splice(0).forEach((one) => one.close())
    await waiting
    expect(heard).toEqual(['shutdown'])
  })
})
