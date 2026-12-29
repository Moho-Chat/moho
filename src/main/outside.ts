import { shell } from 'electron'
import { clearnetLinks } from '../shared/clearnet'
import { outsideUrl } from '../shared/outside'
import { log } from './log'

/**
 * Hands a link to the browser or the mail program: the one place in moho that does, so that what may be opened is
 * decided once (see shared/outside.ts).
 */
export function openOutside(raw: unknown): void {
  // The forum's onion address, sent to the browser as the clearnet one it is the same site as. Here as well as in the
  // window because a link is not always something a message said: a picture fetched from the site carries an address of
  // its own, and "open in browser" on one of those would hand the system a name it cannot resolve.
  const url = outsideUrl(typeof raw === 'string' ? clearnetLinks(raw) : raw)
  if (!url) return
  // The check scripts follow links to see what becomes of them, on a machine whose browser is somebody's own.
  if (process.env.MOHO_UI_SHOTS === '1' && process.env.MOHO_OPEN_NOTHING === '1') {
    log.info('[outside] would open', url)
    return
  }
  void shell.openExternal(url).catch((e: Error) => log.warn('[outside] the system would not open a link:', e.message))
}
