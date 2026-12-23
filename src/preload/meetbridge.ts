/**
 * Preload of the hidden Google Meet page (main/google-meet.ts).
 *
 * It puts `shared/meetpage.js` into the page's own world before any of Meet's scripts, and carries its messages to main
 * and back. All that is known of Meet, and what the messages are, is in that file.
 *
 * The two worlds talk in DOM events named by a nonce made for the document, so the page has no way to `ipcRenderer`, and
 * would have to guess the name to say anything at all. Main reads what comes as a stranger's words all the same.
 */
import { ipcRenderer, webFrame } from 'electron'
import source from '../shared/meetpage.js?raw'

interface World {
  crypto: { randomUUID(): string }
  addEventListener(type: string, listener: (e: { detail?: unknown }) => void): void
  dispatchEvent(e: unknown): boolean
  CustomEvent: new (type: string, init: { detail: unknown }) => unknown
}

const world = globalThis as unknown as World
const name = world.crypto.randomUUID()
const out = JSON.stringify(`${name}:out`)
const into = JSON.stringify(`${name}:in`)

world.addEventListener(`${name}:out`, (e) => {
  if (typeof e.detail === 'string') ipcRenderer.send('moho:meetBridge:out', e.detail)
})
ipcRenderer.on('moho:meetBridge:in', (_e, message: unknown) => {
  if (typeof message === 'string') world.dispatchEvent(new world.CustomEvent(`${name}:in`, { detail: message }))
})

void webFrame.executeJavaScript(`(${source.trim()})({
  post: (text) => window.dispatchEvent(new CustomEvent(${out}, { detail: text })),
  listen: (deliver) => window.addEventListener(${into}, (e) => deliver(e.detail))
}); undefined`)
