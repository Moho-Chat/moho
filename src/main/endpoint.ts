import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { log } from './log'

/**
 * Where the daemon listens, and whether what answers there is this user's.
 *
 * The rule is written down at the top of nobilis/src/ipc.rs, the other half of
 * this contract. On Linux and macOS the socket is in a folder of the user's
 * own. On Windows anybody on the machine may make a pipe of any name, so the
 * daemon says in its own data folder which pipe it has and with which key it
 * can be told from another (#372, D6).
 */
export interface Endpoint {
  path: string
  /** What the daemon proves itself with. Null where the socket's folder is the proof. */
  key: Buffer | null
}

/** The pipe of a daemon from before #372. It is asked to stop, and nothing else. */
export const OLD_PIPE = '\\\\.\\pipe\\nobilis'

export interface Surroundings {
  platform: NodeJS.Platform
  home: string
  /** `%APPDATA%`. Only read on Windows. */
  appData: string
  runtimeDir: string
  uid: number
}

export function surroundings(home: string, appData: string): Surroundings {
  return {
    platform: process.platform,
    home,
    appData,
    runtimeDir: process.env.XDG_RUNTIME_DIR || os.tmpdir(),
    uid: process.getuid?.() ?? -1
  }
}

/** Where to look for a daemon now, or null when there is none to be found. */
export function findEndpoint(where: Surroundings): Endpoint | null {
  return where.platform === 'win32' ? introducedPipe(where) : ownSocket(where)
}

function introducedPipe({ home, appData }: Surroundings): Endpoint | null {
  // As the daemon's `default_data_dir`: a folder from the first versions still wins.
  const first = path.join(home, '.config', 'nobilis')
  const dataDir = isFolder(first) ? first : path.join(appData, 'nobilis')
  let said: { version?: unknown; endpoint?: unknown; key?: unknown }
  try {
    said = JSON.parse(fs.readFileSync(path.join(dataDir, 'ipc.json'), 'utf8'))
  } catch {
    return null
  }
  const { version, endpoint, key } = said ?? {}
  if (version !== 1 || typeof endpoint !== 'string' || typeof key !== 'string') return null
  // A pipe of this machine, and never one over the network.
  if (!/^\\\\\.\\pipe\\[\w-]+$/.test(endpoint) || !/^[0-9a-f]{64}$/.test(key)) return null
  return { path: endpoint, key: Buffer.from(key, 'hex') }
}

function ownSocket({ runtimeDir, uid }: Surroundings): Endpoint | null {
  const folder = path.join(runtimeDir, 'nobilis')
  try {
    const is = fs.lstatSync(folder)
    if (!is.isDirectory() || is.uid !== uid || (is.mode & 0o022) !== 0) {
      log.warn('[nobilis] the folder of its socket is not this user’s alone, so nothing there is used')
      return null
    }
  } catch {
    return null
  }
  return { path: path.join(folder, 'nobilis.sock'), key: null }
}

function isFolder(at: string): boolean {
  try {
    return fs.statSync(at).isDirectory()
  } catch {
    return false
  }
}

export function newNonce(): string {
  return randomBytes(32).toString('hex')
}

/** Whether an answer to `proveOwner` is the one only this user's daemon can give. */
export function isProof(endpoint: Endpoint, nonce: string, proof: unknown): boolean {
  if (!endpoint.key) return true
  if (typeof proof !== 'string' || !/^[0-9a-f]{64}$/.test(proof)) return false
  const right = createHmac('sha256', endpoint.key).update(`nobilis ipc v1\n${endpoint.path}\n${nonce}`).digest()
  return timingSafeEqual(right, Buffer.from(proof, 'hex'))
}

/** How long a daemon has to prove itself, and the most it may say until then. */
export const PROOF_MS = 5000
export const PROOF_BYTES = 4 * 1024 * 1024

/** Whether this user's daemon answers there right now. */
export function answers(endpoint: Endpoint | null): Promise<boolean> {
  if (!endpoint) return Promise.resolve(false)
  return new Promise((resolve) => {
    const sock = net.createConnection({ path: endpoint.path })
    const nonce = newNonce()
    let said = ''
    const timer = setTimeout(() => done(false), endpoint.key ? PROOF_MS : 1500)
    const done = (answer: boolean): void => {
      clearTimeout(timer)
      sock.destroy()
      resolve(answer)
    }
    sock.once('connect', () => {
      if (!endpoint.key) done(true)
      else sock.write(JSON.stringify({ id: 0, method: 'proveOwner', params: { nonce } }) + '\n')
    })
    sock.on('data', (chunk) => {
      said += chunk.toString('utf8')
      const lines = said.split('\n')
      said = lines.pop() ?? ''
      for (const line of lines) {
        const proof = proofIn(line)
        if (proof !== undefined) return done(isProof(endpoint, nonce, proof))
      }
      if (said.length > PROOF_BYTES) done(false)
    })
    sock.once('error', () => done(false))
    sock.once('close', () => done(false))
  })
}

/** What a line says in answer to `proveOwner`, or undefined when it is about something else. */
export function proofIn(line: string): unknown {
  try {
    const msg = JSON.parse(line)
    return msg?.id === 0 && !msg.event ? (msg.result?.proof ?? null) : undefined
  } catch {
    return undefined
  }
}

/**
 * Asks a daemon from before #372 to stop, which would otherwise keep the lock
 * from the one that belongs to this moho. It is told nothing more: who answers
 * on that name cannot be known. Resolves once nothing does, or after 6 s.
 */
export async function retireOldDaemon(pipe: string): Promise<void> {
  const deadline = Date.now() + 6000
  let asked = false
  while (Date.now() < deadline) {
    const there = await new Promise<boolean>((resolve) => {
      const sock = net.createConnection({ path: pipe })
      sock.once('connect', () => {
        if (!asked) sock.write(JSON.stringify({ id: 0, method: 'shutdown', params: {} }) + '\n')
        // Read until it has gone out: hanging up at once can lose it.
        setTimeout(() => {
          sock.destroy()
          resolve(true)
        }, asked ? 0 : 300)
      })
      sock.on('data', () => {})
      sock.once('error', () => resolve(false))
    })
    if (!there) return
    if (!asked) log.info('[nobilis] asked a daemon from before this version to stop')
    asked = true
    await new Promise((r) => setTimeout(r, 200))
  }
  log.warn('[nobilis] something still answers on the name an older daemon used; it is not talked to')
}
