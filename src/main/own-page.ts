import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'

/**
 * Which page is moho's own.
 *
 * Every window of the app shows one page, `renderer/index.html`, and that page has the bridge to everything
 * (`window.moho`). Who may use the bridge, a camera or a microphone is decided by whether the asker *is* that page, so
 * the question is answered in one place.
 */

export interface OwnPage {
  /** The page's file. */
  file: string
  /** The development server's address, in a development run only. */
  dev?: string
}

export const OWN_PAGE: OwnPage = {
  file: path.join(__dirname, '../renderer/index.html'),
  ...(process.env['ELECTRON_RENDERER_URL'] && !app.isPackaged ? { dev: process.env['ELECTRON_RENDERER_URL'] } : {})
}

/** Whether an address is that page, whatever follows it (`?...`, `#...`). */
export function isOwnPage(url: unknown, own: OwnPage = OWN_PAGE, platform: NodeJS.Platform = process.platform): boolean {
  if (typeof url !== 'string') return false
  let at: URL
  try {
    at = new URL(url)
  } catch {
    return false
  }
  if (own.dev) {
    const dev = new URL(own.dev)
    if (at.origin === dev.origin && (at.pathname === dev.pathname || at.pathname === '/index.html')) return true
  }
  // A host in a file: address is another machine (#345).
  if (at.protocol !== 'file:' || at.host !== '') return false
  try {
    const same = (p: string): string => (platform === 'win32' || platform === 'darwin' ? path.normalize(p).toLowerCase() : path.normalize(p))
    return same(fileURLToPath(at)) === same(own.file)
  } catch {
    return false
  }
}
