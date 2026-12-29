// @vitest-environment happy-dom
import { createElement, act, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  if (typeof window !== 'undefined' && !(window as unknown as { moho?: unknown }).moho) {
    ;(window as unknown as { moho: unknown }).moho = {
      prefs: {
        onChange: () => () => {},
        getAll: async () => ({}),
        set: async () => {}
      },
      onLink: () => () => {},
      onEvent: () => () => {},
      onDeepLink: () => () => {},
      onPopouts: () => () => {},
      openExternal: async () => {},
      rpc: async () => ({})
    }
  }
})

import { RichText } from './richtext'
import { MessageRowErrorBoundary } from '../components/MessageRow'
import { serviceEmojiOf } from './reactions'
import { feedFrame } from './framefeed'

function renderHtml(el: ReactElement): string {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  try {
    act(() => {
      root.render(el)
    })
    return host.innerHTML
  } finally {
    act(() => root.unmount())
    host.remove()
  }
}

describe('RichText decode and pseudo-scheme guards (C2)', () => {
  it('does not throw on malformed percent-escape in channel: href, even in ownMarkup', () => {
    const out = renderHtml(createElement(RichText, { html: '<a href="channel:%">click</a>', ownMarkup: true }))
    expect(out).toContain('click')
    expect(out).not.toContain('role="button"')
  })

  it('ignores channel: and spoiler: pseudo-schemes in untrusted remote HTML', () => {
    const channel = renderHtml(createElement(RichText, { html: '<a href="channel:%">bad</a>' }))
    expect(channel).toContain('bad')
    expect(channel).not.toContain('role="button"')

    const validChannel = renderHtml(
      createElement(RichText, { html: '<a href="channel:discord%3A1%7Cg">room</a>' })
    )
    expect(validChannel).toContain('room')
    expect(validChannel).not.toContain('role="button"')

    const spoiler = renderHtml(createElement(RichText, { html: '<a href="spoiler:0">hidden</a>' }))
    expect(spoiler).toContain('hidden')
    expect(spoiler).not.toContain('role="button"')
  })

  it('still resolves valid channel: links emitted by our own formatter', () => {
    const out = renderHtml(
      createElement(RichText, {
        html: '<a href="channel:discord%3A1%7Cg" class="channel-mention">#gen</a>',
        ownMarkup: true
      })
    )
    expect(out).toContain('role="button"')
    expect(out).toContain('#gen')
  })

  it('restricts serviceEmojiOf when a service is supplied', () => {
    const token = '[stoat:emoji:party:file:///home/me/.cache/nobilis/stoat-media/a.png]'
    expect(serviceEmojiOf(token, 'stoat')?.name).toBe('party')
    expect(serviceEmojiOf(token, 'discord')).toBeNull()
    expect(serviceEmojiOf(token, 'irc')).toBeNull()
  })
})

describe('MessageRowErrorBoundary (C2)', () => {
  it('catches a throwing row and renders the message as plain text without crashing siblings', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Boom = (): JSX.Element => {
      throw new URIError('URI malformed')
    }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      act(() => {
        root.render(
          createElement(
            'div',
            null,
            createElement(
              MessageRowErrorBoundary,
              { message: { id: 'm1', from: 'eve', body: 'bad [stoat:emoji:x:file:///%/stoat-media/a]' } },
              createElement(Boom)
            ),
            createElement('div', { 'data-sibling': 'ok' }, 'still here')
          )
        )
      })
      expect(host.textContent).toContain('eve')
      expect(host.textContent).toContain('bad [stoat:emoji:x:file:///%/stoat-media/a]')
      expect(host.querySelector('[data-sibling="ok"]')?.textContent).toBe('still here')
    } finally {
      act(() => root.unmount())
      host.remove()
      errSpy.mockRestore()
    }
  })

  it('ignores malformed base64 video frames instead of throwing (C2 sweep)', () => {
    expect(() => feedFrame('camera:test|u1', { frame: '%%%not-base64%%%', keyframe: true })).not.toThrow()
  })
})
