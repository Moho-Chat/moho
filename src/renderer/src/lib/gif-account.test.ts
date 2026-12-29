// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../../../shared/wire'

const prefState = vi.hoisted(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const data: Record<string, unknown> = {}
  const listeners = new Set<(k: string, v: unknown) => void>()
  const rpc = vi.fn().mockResolvedValue({ gifs: [], categories: [] })
  const prefsSet = vi.fn(async (key: string, value: unknown) => {
    data[key] = value
    for (const l of listeners) l(key, value)
  })
  const prefsGetAll = vi.fn(async () => ({ ...data }))
  if (typeof window !== 'undefined') {
    ;(window as unknown as { moho: unknown }).moho = {
      prefs: {
        getAll: prefsGetAll,
        set: prefsSet,
        onChange: (cb: (k: string, v: unknown) => void) => {
          listeners.add(cb)
          return () => listeners.delete(cb)
        }
      },
      onLink: () => () => {},
      onEvent: () => () => {},
      onDeepLink: () => () => {},
      onPopouts: () => () => {},
      openExternal: async () => {},
      rpc
    }
  }
  return { data, rpc, prefsSet, prefsGetAll, listeners }
})

import {
  GIF_ACCOUNT_PREF,
  pruneGifAccountMap,
  rememberedGifDiscordAccount,
  setGifAccountPref
} from './gif-account'
import { GifPicker } from '../components/GifPicker'
import { store } from '../state/store'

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

describe('GIF picker per-conversation-account preference', () => {
  afterEach(() => {
    prefState.rpc.mockClear()
    prefState.prefsSet.mockClear()
  })

  it('never picks a Discord account automatically, even when only one is connected', () => {
    const accounts = [
      acc({ id: 'matrix:1', service: 'matrix', displayName: 'Matrix' }),
      acc({ id: 'discord:1', service: 'discord', displayName: 'Alice' })
    ]
    expect(rememberedGifDiscordAccount({}, 'matrix:1', accounts)).toBeNull()
    expect(rememberedGifDiscordAccount(undefined, 'matrix:1', accounts)).toBeNull()
  })

  it('remembers independently per conversation account and forgets when Discord goes or disconnects', () => {
    const m1 = acc({ id: 'matrix:1', service: 'matrix', displayName: 'Matrix One' })
    const m2 = acc({ id: 'matrix:2', service: 'matrix', displayName: 'Matrix Two' })
    const d1 = acc({ id: 'discord:1', service: 'discord', displayName: 'Alice' })
    const d2 = acc({ id: 'discord:2', service: 'discord', displayName: 'Bob', useTor: true })

    let map = setGifAccountPref({}, 'matrix:1', 'discord:1')
    map = setGifAccountPref(map, 'matrix:2', 'discord:2')

    expect(rememberedGifDiscordAccount(map, 'matrix:1', [m1, m2, d1, d2])?.id).toBe('discord:1')
    expect(rememberedGifDiscordAccount(map, 'matrix:2', [m1, m2, d1, d2])?.id).toBe('discord:2')

    // Disconnecting discord:1 drops matrix:1's entry while keeping matrix:2's.
    const d1Off = { ...d1, state: 'disconnected' as const, disconnected: true }
    const pruned = pruneGifAccountMap(map, [m1, m2, d1Off, d2])
    expect(pruned.changed).toBe(true)
    expect(pruned.next).toEqual({ 'matrix:2': 'discord:2' })
    expect(rememberedGifDiscordAccount(map, 'matrix:1', [m1, m2, d1Off, d2])).toBeNull()

    // Removing discord:2 drops matrix:2's entry too.
    const pruned2 = pruneGifAccountMap(pruned.next, [m1, m2])
    expect(pruned2.changed).toBe(true)
    expect(pruned2.next).toEqual({})

    // Transient connecting on startup keeps the pref, while still not returning it as connected yet.
    const d2Connecting = { ...d2, state: 'connecting' as const, disconnected: false }
    expect(pruneGifAccountMap(pruned.next, [m1, m2, d2Connecting]).changed).toBe(false)
    expect(rememberedGifDiscordAccount(pruned.next, 'matrix:2', [m1, m2, d2Connecting])).toBeNull()
  })

  it('asks the first time with one Discord account, remembers it in prefs, and lets the user change it', async () => {
    const accounts = [
      acc({ id: 'matrix:1', service: 'matrix', displayName: 'Work Matrix' }),
      acc({ id: 'discord:1', service: 'discord', displayName: 'Alice' })
    ]
    const held = store as unknown as { state: Record<string, unknown> }
    held.state = { ...held.state, accounts }

    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(
          createElement(GifPicker, {
            anchor,
            bufferId: 'matrix:1|!room',
            accountId: 'matrix:1',
            discord: false,
            onClose: () => {}
          })
        )
        await new Promise((r) => setTimeout(r, 20))
      })
      // Must NOT send listGifs before user agrees, even with only 1 Discord account.
      expect(prefState.rpc).not.toHaveBeenCalled()
      const dialog = document.body.querySelector('.gif-picker')!
      expect(dialog.textContent).toContain('Alice')

      // Clicking "Use Alice" stores the pref and begins loading GIFs.
      const useBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Use Alice'))!
      expect(useBtn).toBeTruthy()
      await act(async () => {
        useBtn.click()
      })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 25))
      })
      expect(prefState.prefsSet).toHaveBeenCalledWith(GIF_ACCOUNT_PREF, { 'matrix:1': 'discord:1' })
      expect(prefState.rpc).toHaveBeenCalledWith('listGifs', { accountId: 'discord:1', query: '' })

      // Now shows the small bar with a Change button.
      expect(dialog.textContent).toContain('Via Discord: Alice')
      const changeBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Change')!
      expect(changeBtn).toBeTruthy()
      prefState.rpc.mockClear()
      await act(async () => {
        changeBtn.click()
      })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 25))
      })
      expect(dialog.textContent).toContain('Forget choice')
      expect(prefState.rpc).not.toHaveBeenCalled()
    } finally {
      act(() => root.unmount())
      host.remove()
      anchor.remove()
    }
  })
})
