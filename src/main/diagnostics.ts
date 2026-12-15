/**
 * Startup version banner and developer-mode diagnostics (#356, #358).
 *
 * Kept Electron-free so the detection rules, banner formatting, daemon env
 * wiring, and timing helpers can all be exercised directly in Vitest without
 * standing up an Electron process.
 */

export const DEV_FLAG = '--moho-dev'
export const DEV_ENV = 'MOHO_DEV'

/** RPC calls at or above this threshold are logged immediately in dev mode. */
export const SLOW_RPC_MS = 100

export interface DevModeInput {
  isPackaged: boolean
  argv: readonly string[]
  env: Record<string, string | undefined>
}

/**
 * Developer diagnostics switch: enabled automatically for unpackaged builds,
 * or explicitly on packaged builds via `--moho-dev` or `MOHO_DEV=1`.
 */
export function isDevMode({ isPackaged, argv, env }: DevModeInput): boolean {
  if (!isPackaged) return true
  if (argv.includes(DEV_FLAG)) return true
  if (env[DEV_ENV] === '1') return true
  return false
}

export interface StartupVersionInfo {
  version: string
  commit: string
  buildDate?: string
  platform?: string
  arch?: string
  electron?: string
  chrome?: string
  node?: string
}

/**
 * Formats a single-line startup banner for `moho.log` so any attached log
 * immediately identifies the client version, commit, build date, OS/arch,
 * and Electron/Chrome/Node runtimes.
 */
export function formatStartupBanner(info: StartupVersionInfo): string {
  const details: string[] = [info.commit || 'unknown']
  if (info.buildDate) details.push(`built ${info.buildDate}`)
  if (info.platform && info.arch) details.push(`${info.platform}/${info.arch}`)
  else if (info.platform) details.push(info.platform)
  if (info.electron) details.push(`electron ${info.electron}`)
  if (info.chrome) details.push(`chrome ${info.chrome}`)
  if (info.node) details.push(`node ${info.node}`)
  return `moho ${info.version || 'unknown'} (${details.join(', ')})`
}

/**
 * Environment passed when spawning the `nobilis` daemon.
 *
 * In dev mode, defaults `RUST_LOG` to `debug` unless the user already set
 * `RUST_LOG` explicitly. In normal production runs, returns `baseEnv` as-is.
 */
export function daemonSpawnEnv(
  baseEnv: NodeJS.ProcessEnv,
  devMode: boolean
): NodeJS.ProcessEnv {
  if (!devMode) return baseEnv
  if (baseEnv.RUST_LOG && baseEnv.RUST_LOG.trim().length > 0) return baseEnv
  return { ...baseEnv, RUST_LOG: 'debug' }
}

export interface StartupTimer {
  /** Logs a phase marker when enabled; no-op when disabled. */
  mark(phase: string): void
}

/**
 * Lightweight startup phase timer. Completely inert when `enabled` is false.
 */
export function createStartupTimer(
  enabled: boolean,
  emit: (line: string) => void,
  now: () => number = () => performance.now()
): StartupTimer {
  if (!enabled) {
    return { mark: () => {} }
  }
  const start = now()
  let last = start
  return {
    mark(phase: string): void {
      const t = now()
      const deltaMs = t - last
      const totalMs = t - start
      last = t
      emit(`[dev] startup: ${phase} (+${deltaMs.toFixed(1)}ms, total ${totalMs.toFixed(1)}ms)`)
    }
  }
}

export interface RpcMethodStats {
  count: number
  totalMs: number
  maxMs: number
  slowCount: number
  failedCount: number
}

/**
 * Tracks RPC call timings in dev mode so slow calls and a compact summary can
 * be logged without adding any overhead when dev mode is off.
 */
export class RpcTimingTracker {
  private stats = new Map<string, RpcMethodStats>()

  constructor(private slowThresholdMs: number = SLOW_RPC_MS) {}

  record(method: string, durationMs: number, failed: boolean): { slow: boolean } {
    const slow = durationMs >= this.slowThresholdMs
    let entry = this.stats.get(method)
    if (!entry) {
      entry = { count: 0, totalMs: 0, maxMs: 0, slowCount: 0, failedCount: 0 }
      this.stats.set(method, entry)
    }
    entry.count++
    entry.totalMs += durationMs
    if (durationMs > entry.maxMs) entry.maxMs = durationMs
    if (slow) entry.slowCount++
    if (failed) entry.failedCount++
    return { slow }
  }

  /**
   * Formats a compact summary of the top slowest methods (by total time), or
   * null if no calls have been recorded yet.
   */
  formatSummary(topN = 8): string | null {
    if (this.stats.size === 0) return null
    let totalCalls = 0
    let totalMs = 0
    let totalSlow = 0
    const entries = [...this.stats.entries()]
    for (const [, s] of entries) {
      totalCalls += s.count
      totalMs += s.totalMs
      totalSlow += s.slowCount
    }
    entries.sort((a, b) => b[1].totalMs - a[1].totalMs)
    const top = entries
      .slice(0, topN)
      .map(
        ([method, s]) =>
          `${method}×${s.count} (avg ${(s.totalMs / s.count).toFixed(1)}ms, max ${s.maxMs.toFixed(1)}ms)`
      )
      .join(', ')
    return `[dev] rpc timing summary: ${totalCalls} calls, ${totalMs.toFixed(1)}ms total, ${totalSlow} slow (>=${this.slowThresholdMs}ms); top: ${top}`
  }
}
