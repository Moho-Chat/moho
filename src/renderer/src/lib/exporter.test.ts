import { describe, expect, it, vi } from 'vitest'
import type { Message } from '../../../shared/wire'
import { isLocalAddress, renderMessage, runExport, withoutLocalPictures } from './exporter'
import { resolveMediaUrl } from './util'

const CACHE = '/home/alice/.cache/nobilis'

function message(over: Partial<Message>): Message {
  return { id: 'm1', bufferId: 'b', from: 'bob', body: '', ts: 1_700_000_000, isAction: false, isHighlight: false, kind: 'chat', ...over } as Message
}

/** A daemon that copies what is in the caches and what is on the web, and refuses the rest. */
function daemon(): { fetch: (url: string, id: string) => Promise<string | null>; asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    fetch: async (url) => {
      asked.push(url)
      return url.startsWith(`file://${CACHE}/`) || url.startsWith('https://') ? `media/${asked.length}.png` : null
    }
  }
}

function clean(html: string): void {
  expect(html).not.toContain('file:')
  expect(html).not.toContain('moho-media')
  expect(html).not.toContain('/home/alice')
  expect(html).not.toContain('%2Fhome')
}

describe('what an exported page says of this computer (D21)', () => {
  it.each([
    ['stoat', `[stoat:emoji:wave:file://${CACHE}/stoat-media/0a.png]`],
    ['fluxer', `[fluxer:emoji:wave:file://${CACHE}/fluxer-media/0a.png]`],
    ['mattermost', `[mattermost:emoji:wave:file://${CACHE}/mattermost-media/0a.png]`],
    ['slack', `[slack:emoji:wave:file://${CACHE}/slack-media/0a.png]`]
  ])("points %s's own emoji at the copy in the folder", async (service, body) => {
    const d = daemon()
    const html = await renderMessage(d.fetch, message({ body: `hi ${body}` }), service, true)
    clean(html)
    expect(html).toContain('src="media/1.png"')
    expect(html).toContain('alt=":wave:"')
    expect(d.asked).toEqual([`file://${CACHE}/${service}-media/0a.png`])
  })

  it('finds a Kick emote drawn from its small copy', async () => {
    const d = daemon()
    const src = resolveMediaUrl(`file://${CACHE}/kick-emotes/39261.gif`)
    expect(src).toContain('moho-media:')
    const html = await withoutLocalPictures(`a <img src="${src}" class="custom-emoji" alt=":catJAM:"> b`, (url) => d.fetch(url, 'm1'))
    expect(html).toBe('a <img src="media/1.png" class="custom-emoji" alt=":catJAM:"> b')
    expect(d.asked).toEqual([`file://${CACHE}/kick-emotes/39261.gif`])
  })

  it('leaves the name where there is no copy, and when media is left out', async () => {
    const body = `[slack:emoji:wave:file://${CACHE}/slack-media/0a.png]`
    const refused = await renderMessage(async () => null, message({ body }), 'slack', true)
    clean(refused)
    expect(refused).toContain('>:wave:<')
    const d = daemon()
    const without = await renderMessage(d.fetch, message({ body }), 'slack', false)
    clean(without)
    expect(without).toContain(':wave:')
    expect(d.asked).toEqual([])
  })

  it('leaves pictures on the web, and paths somebody typed, as they are', async () => {
    const d = daemon()
    const html = await renderMessage(d.fetch, message({ body: '<:hey:123> look in file:///etc/hosts' }), 'discord', true)
    expect(html).toContain('src="https://cdn.discordapp.com/emojis/123.webp')
    expect(html).toContain('file:///etc/hosts')
    expect(d.asked).toEqual([])
  })

  it('names attachments as they were sent, of every kind', async () => {
    const d = daemon()
    const at = (name: string): string => `file://${CACHE}/slack-media/${name}`
    const html = await renderMessage(
      d.fetch,
      message({
        attachments: [
          { kind: 'image', filename: 'cat "one".jpg', path: at('0a.jpg') },
          { kind: 'file', filename: 'Plans.pdf', path: at('0b.bin') },
          { kind: 'audio', filename: 'note.ogg', path: at('0c.ogg') }
        ]
      }),
      'slack',
      true
    )
    clean(html)
    expect(html).toContain('alt="cat &quot;one&quot;.jpg" src="media/1.png"')
    expect(html).toContain('<a href="media/2.png">Plans.pdf</a>')
    expect(html).toContain('<audio controls src="media/3.png">')
  })

  it('says what a refused file was called, and links to it only on the web', async () => {
    const path = 'file:///home/alice/Documents/tax.pdf'
    const attachments = [
      { kind: 'file' as const, filename: 'tax.pdf', path },
      { kind: 'file' as const, path: `${path}2` },
      { kind: 'image' as const, filename: 'cat.jpg', path: `${path}3`, url: 'https://files.example.org/cat.jpg' },
      { kind: 'image' as const, filename: 'secret.jpg', path: `${path}4`, url: 'aesgcm://files.example.org/x#0123key' }
    ]
    const html = await renderMessage(async () => null, message({ attachments }), 'xmpp', true)
    clean(html)
    expect(html).toContain('[tax.pdf]')
    expect(html).toContain('[file]')
    expect(html).toContain('<a href="https://files.example.org/cat.jpg">cat.jpg</a>')
    expect(html).toContain('[secret.jpg]')
    expect(html).not.toContain('aesgcm')
  })

  it('knows a local address however it is written', () => {
    for (const local of ['file:///x', 'FILE://C:\\x', ' file:/x', '/home/a', 'C:\\x', 'c:/x', '\\\\host\\x', '//host/x', 'moho-media://file/?p=x']) expect(isLocalAddress(local)).toBe(true)
    for (const web of ['https://example.org/file:/x', 'http://a/', 'media/0a.png']) expect(isLocalAddress(web)).toBe(false)
  })
})

describe('an export from start to finish', () => {
  it('asks for a file once, says which message it is in, and never writes a path it was given back', async () => {
    const emoji = `[slack:emoji:wave:file://${CACHE}/slack-media/0a.png]`
    const calls: [string, Record<string, unknown>][] = []
    const rpc = vi.fn(async (method: string, params: Record<string, unknown> = {}) => {
      calls.push([method, params])
      switch (method) {
        case 'beginExport':
          return { id: 'e1', path: '/tmp/x' }
        case 'countMessageRange':
          return { count: 2, oldestHeld: null }
        case 'exportStatus':
          return { cancelled: false, paused: false, done: false }
        case 'getMessageRange':
          return params.after === 0
            ? [
                message({ id: 'm1', body: `${emoji} ${emoji}`, ts: 5 }),
                message({ id: 'm2', body: emoji, ts: 6, attachments: [{ kind: 'image', filename: 'a.png', path: '/home/alice/a.png' }] })
              ]
            : []
        case 'fetchExportMedia':
          // An older daemon answered with the address when it could not fetch it.
          return String(params.url).includes('slack-media') ? { path: 'media/0a.png' } : { path: params.url }
        default:
          return true
      }
    })
    const target = { bufferId: 'b', accountId: 'slack:T', service: 'slack', title: '#general' }
    const done = await runExport(rpc as never, target, { since: 0, until: 10 }, '/tmp')
    expect(done.messages).toBe(2)
    const fetched = calls.filter(([m]) => m === 'fetchExportMedia').map(([, p]) => p)
    expect(fetched).toEqual([
      { id: 'e1', url: `file://${CACHE}/slack-media/0a.png`, messageId: 'm1' },
      { id: 'e1', url: '/home/alice/a.png', messageId: 'm2' }
    ])
    const html = String(calls.find(([m]) => m === 'appendExport')?.[1].html)
    clean(html)
    expect(html).toContain('[a.png]')
  })
})
