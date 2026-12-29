import net from 'node:net'
import { EventEmitter } from 'node:events'
import type { NobilisEvent } from '../shared/wire'
import { RpcTimingTracker } from './diagnostics'
import { isProof, newNonce, proofIn, PROOF_BYTES, PROOF_MS, type Endpoint } from './endpoint'
import { log, loggedMethod } from './log'

/**
 * Newline-delimited JSON-RPC client for nobilis's local socket (see
 * nobilis/src/ipc.rs). One connection serves both consumers - the renderer's
 * chat UI and main's own notification/tray bookkeeping - because `subscribe`
 * state is per-connection and the renderer subscribes to every buffer anyway,
 * so a second connection would only duplicate the same event stream.
 */

/**
 * Turns a daemon error into one that says what to do about it.
 *
 * There is exactly one worth translating, and it is the one that will keep
 * happening: the daemon and this client are separately built binaries, and the
 * daemon can also be one left running from before an upgrade. When this client
 * is the newer of the two it asks for methods the daemon has never heard of,
 * and "unknown method" reads like a bug in the feature rather than what it is,
 * which is two halves out of step. Adding a feature that spans both is routine
 * here, so this will be met again.
 */
function explain(error: string): string {
  const unknown = error.match(/^unknown method "([^"]+)"$/)
  if (!unknown) return error
  return `The running nobilis is older than this copy of moho and doesn't have "${unknown[1]}" yet. Restart the daemon after rebuilding, or repack the app so the two match.`
}

interface Pending {
  method: string
  startedAt?: number
  resolve: (value: any) => void
  reject: (reason: Error) => void
}

const RECONNECT_MIN_MS = 250
const RECONNECT_MAX_MS = 5000

export declare interface NobilisClient {
  on(event: 'push', listener: (frame: NobilisEvent) => void): this
  on(event: 'link', listener: (up: boolean) => void): this
}

export class NobilisClient extends EventEmitter {
  private socket: net.Socket | null = null
  private buffer = ''
  private nextId = 1
  private pending = new Map<number, Pending>()
  /** Requests issued while the link is down, replayed on connect. */
  private queue: string[] = []
  private reconnectDelay = RECONNECT_MIN_MS
  private reconnectTimer: NodeJS.Timeout | null = null
  private summaryTimer: NodeJS.Timeout | null = null
  private timingTracker: RpcTimingTracker | null
  private stopped = false

  linkUp = false

  constructor(
    /** Asked before every connection: on Windows a daemon that has started again is somewhere else. */
    private locate: () => Endpoint | null,
    devMode = false
  ) {
    super()
    this.timingTracker = devMode ? new RpcTimingTracker() : null
  }

  start(): void {
    this.stopped = false
    this.connect()
  }

  stop(): void {
    this.stopped = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    if (this.summaryTimer) clearTimeout(this.summaryTimer)
    this.summaryTimer = null
    this.logTimingSummary()
    this.socket?.destroy()
    this.socket = null
    this.setLink(false)
  }

  /** Logs a compact RPC timing summary when dev mode is enabled. */
  logTimingSummary(): void {
    const summary = this.timingTracker?.formatSummary()
    if (summary) log.info(summary)
  }

  private connect(): void {
    if (this.stopped || this.socket) return

    const endpoint = this.locate()
    if (!endpoint) {
      this.scheduleReconnect()
      return
    }
    const sock = net.createConnection({ path: endpoint.path })
    this.socket = sock

    const nonce = newNonce()
    let proven = false
    let proofTimer: NodeJS.Timeout | null = null
    const up = (): void => {
      proven = true
      if (proofTimer) clearTimeout(proofTimer)
      this.reconnectDelay = RECONNECT_MIN_MS
      this.setLink(true)
      const queued = this.queue
      this.queue = []
      for (const line of queued) sock.write(line)
    }
    const refuse = (why: string): void => {
      log.warn(`[nobilis] what answers there is not this user's daemon (${why}); hanging up`)
      sock.destroy()
    }

    sock.on('connect', () => {
      // Where the socket's folder is the user's own there is nothing to ask.
      if (!endpoint.key) return up()
      sock.write(JSON.stringify({ id: 0, method: 'proveOwner', params: { nonce } }) + '\n')
      proofTimer = setTimeout(() => refuse('no proof in time'), PROOF_MS)
    })

    sock.on('data', (chunk) => {
      if (proven) return this.onData(chunk)
      this.buffer += chunk.toString('utf8')
      let idx: number
      while (!proven && (idx = this.buffer.indexOf('\n')) !== -1) {
        const proof = proofIn(this.buffer.slice(0, idx))
        this.buffer = this.buffer.slice(idx + 1)
        // Events that came first are dropped: the link is not up yet, and what is there is asked for once it is.
        if (proof === undefined) continue
        if (!isProof(endpoint, nonce, proof)) return refuse('wrong proof')
        up()
      }
      if (!proven && this.buffer.length > PROOF_BYTES) return refuse('it says too much')
      if (proven) this.onData(Buffer.alloc(0))
    })

    // 'error' always precedes 'close' for a failed connect; do the teardown
    // once, in 'close', so a refused connection and a dropped one take the
    // same path.
    sock.on('error', () => {})
    sock.on('close', () => {
      if (proofTimer) clearTimeout(proofTimer)
      this.socket = null
      this.buffer = ''
      this.setLink(false)
      // A request whose response can never arrive now must reject rather
      // than hang forever - the caller can retry against the new link.
      const inFlight = [...this.pending.values()]
      this.pending.clear()
      for (const p of inFlight) p.reject(new Error('nobilis connection lost'))
      this.scheduleReconnect()
    })
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, this.reconnectDelay)
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, RECONNECT_MAX_MS)
  }

  private setLink(up: boolean): void {
    if (this.linkUp === up) return
    this.linkUp = up
    if (up) {
      log.info('[nobilis] rpc link up')
      if (this.timingTracker && !this.summaryTimer) {
        this.summaryTimer = setTimeout(() => {
          this.summaryTimer = null
          this.logTimingSummary()
        }, 10_000)
        this.summaryTimer.unref()
      }
    } else log.warn('[nobilis] rpc link down')
    this.emit('link', up)
  }

  private onData(chunk: Buffer): void {
    this.buffer += chunk.toString('utf8')
    let idx: number
    while ((idx = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, idx)
      this.buffer = this.buffer.slice(idx + 1)
      if (!line) continue
      let msg: any
      try {
        msg = JSON.parse(line)
      } catch {
        // Its length only: what the daemon sends holds what people said.
        log.warn(`[nobilis] unparseable line of ${line.length} characters`)
        continue
      }
      this.dispatch(msg)
    }
  }

  private dispatch(msg: any): void {
    if (msg.event) {
      this.emit('push', msg as NobilisEvent)
      return
    }
    const pending = this.pending.get(msg.id)
    if (!pending) return
    this.pending.delete(msg.id)
    const failed = Boolean(msg.error)
    if (this.timingTracker && pending.startedAt !== undefined) {
      const elapsedMs = performance.now() - pending.startedAt
      const { slow } = this.timingTracker.record(pending.method, elapsedMs, failed)
      if (slow) {
        log.warn(
          `[dev] slow rpc: ${loggedMethod(pending.method)} took ${elapsedMs.toFixed(1)}ms${failed ? ' (failed)' : ''}`
        )
      }
    }
    if (failed) {
      const errText = explain(String(msg.error))
      // The daemon's "unknown method" answer repeats the name, so it is left out with it.
      const unknown = String(msg.error).startsWith('unknown method')
      log.warn(`[rpc] ${loggedMethod(pending.method, String(msg.error))} failed:`, unknown ? 'the daemon does not know it' : errText)
      pending.reject(new Error(errText))
    } else pending.resolve(msg.result ?? null)
  }

  request(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.nextId++
    const line = JSON.stringify({ id, method, params }) + '\n'
    const startedAt = this.timingTracker ? performance.now() : undefined
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, startedAt, resolve, reject })
      if (this.linkUp && this.socket) this.socket.write(line)
      else this.queue.push(line)
    })
  }
}
