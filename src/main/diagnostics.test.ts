import { describe, expect, it } from 'vitest'
import {
  createStartupTimer,
  daemonSpawnEnv,
  DEV_ENV,
  DEV_FLAG,
  formatStartupBanner,
  isDevMode,
  RpcTimingTracker
} from './diagnostics'

describe('isDevMode', () => {
  it('enables dev mode for unpackaged builds automatically', () => {
    expect(isDevMode({ isPackaged: false, argv: ['electron', '.'], env: {} })).toBe(true)
  })

  it('stays off for normal packaged production runs', () => {
    expect(isDevMode({ isPackaged: true, argv: ['/usr/bin/moho'], env: {} })).toBe(false)
  })

  it('enables dev mode on packaged builds via --moho-dev flag', () => {
    expect(isDevMode({ isPackaged: true, argv: ['/usr/bin/moho', DEV_FLAG], env: {} })).toBe(true)
  })

  it('enables dev mode on packaged builds via MOHO_DEV=1', () => {
    expect(isDevMode({ isPackaged: true, argv: ['/usr/bin/moho'], env: { [DEV_ENV]: '1' } })).toBe(true)
  })

  it('ignores non-1 values of MOHO_DEV on packaged builds', () => {
    for (const value of ['', '0', 'false', 'true', 'yes']) {
      expect(isDevMode({ isPackaged: true, argv: ['/usr/bin/moho'], env: { [DEV_ENV]: value } })).toBe(
        false
      )
    }
  })
})

describe('formatStartupBanner', () => {
  it('formats version, commit, build date, os/arch, and runtimes', () => {
    expect(
      formatStartupBanner({
        version: '1.6.2',
        commit: 'abc1234',
        buildDate: '2026-12-09T14:24:41.000Z',
        platform: 'linux',
        arch: 'x64',
        electron: '44.4.4',
        chrome: '134.0.0.0',
        node: '22.14.0'
      })
    ).toBe(
      'moho 1.6.2 (abc1234, built 2026-12-09T14:24:41.000Z, linux/x64, electron 44.4.4, chrome 134.0.0.0, node 22.14.0)'
    )
  })

  it('omits optional fields cleanly when absent', () => {
    expect(
      formatStartupBanner({
        version: 'development',
        commit: 'def5678-modified',
        electron: '44.4.4'
      })
    ).toBe('moho development (def5678-modified, electron 44.4.4)')
  })

  it('falls back to unknown for empty version or commit', () => {
    expect(formatStartupBanner({ version: '', commit: '' })).toBe('moho unknown (unknown)')
  })
})

describe('daemonSpawnEnv', () => {
  it('returns the base env unchanged when dev mode is off', () => {
    const base: NodeJS.ProcessEnv = { PATH: '/usr/bin' }
    const result = daemonSpawnEnv(base, false)
    expect(result).toBe(base)
    expect(result.RUST_LOG).toBeUndefined()
  })

  it('sets RUST_LOG=debug in dev mode when RUST_LOG is unset', () => {
    const base: NodeJS.ProcessEnv = { PATH: '/usr/bin' }
    const result = daemonSpawnEnv(base, true)
    expect(result.RUST_LOG).toBe('debug')
    expect(result.PATH).toBe('/usr/bin')
    expect(base.RUST_LOG).toBeUndefined()
  })

  it('preserves an explicit user RUST_LOG even in dev mode', () => {
    const base: NodeJS.ProcessEnv = { PATH: '/usr/bin', RUST_LOG: 'warn' }
    const result = daemonSpawnEnv(base, true)
    expect(result).toBe(base)
    expect(result.RUST_LOG).toBe('warn')
  })

  it('overrides an empty/whitespace RUST_LOG in dev mode', () => {
    const base: NodeJS.ProcessEnv = { RUST_LOG: '   ' }
    const result = daemonSpawnEnv(base, true)
    expect(result.RUST_LOG).toBe('debug')
  })
})

describe('createStartupTimer', () => {
  it('is a no-op when disabled', () => {
    const lines: string[] = []
    const timer = createStartupTimer(false, (line) => lines.push(line))
    timer.mark('app-ready')
    timer.mark('window-ready')
    expect(lines).toEqual([])
  })

  it('logs phase deltas and totals when enabled', () => {
    const lines: string[] = []
    const times = [100, 125.5, 200]
    let idx = 0
    const timer = createStartupTimer(
      true,
      (line) => lines.push(line),
      () => times[idx++]
    )
    timer.mark('app-ready')
    timer.mark('window-ready')
    expect(lines).toEqual([
      '[dev] startup: app-ready (+25.5ms, total 25.5ms)',
      '[dev] startup: window-ready (+74.5ms, total 100.0ms)'
    ])
  })
})

describe('RpcTimingTracker', () => {
  it('flags slow calls and formats a sorted summary', () => {
    const tracker = new RpcTimingTracker(100)
    expect(tracker.formatSummary()).toBeNull()

    expect(tracker.record('listBuffers', 20, false)).toEqual({ slow: false })
    expect(tracker.record('listBuffers', 140, false)).toEqual({ slow: true })
    expect(tracker.record('getMessages', 100, true)).toEqual({ slow: true })

    const summary = tracker.formatSummary()
    expect(summary).toBe(
      '[dev] rpc timing summary: 3 calls, 260.0ms total, 2 slow (>=100ms); top: listBuffers×2 (avg 80.0ms, max 140.0ms), getMessages×1 (avg 100.0ms, max 100.0ms)'
    )
  })
})
