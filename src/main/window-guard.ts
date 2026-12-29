import { app, session, type Session, type WebContents, type WebFrameMain } from 'electron'
import { log } from './log'
import { openOutside } from './outside'
import { isOwnPage } from './own-page'

/**
 * What the pages in moho's windows may do (issue 372, C1).
 *
 * The app's windows show moho's own page, which has the bridge to every account. So such a window must never show
 * anything else, however it is asked to: a link, a form, a redirect, a script, a frame inside it, something dropped on
 * it. And what a page gets of the machine - a camera, a microphone, a screen, the whole screen - goes to moho's own
 * page only.
 *
 * Put on every page as it is made (`installWindowGuard`), not by the code that opens a window, so a window added later
 * has it without anybody remembering to ask:
 *
 * - **The default session is moho's own**: the main window, popped-out conversations, the call and stream windows the
 *   page draws into, the article window. Each stays on the page it was opened with. A web link followed in one opens in
 *   the browser.
 * - **Every other session is somebody else's page**: the sign-in windows, Twitch's hidden page, Google Meet's. They have
 *   no bridge, go where their site sends them, and get no permission but the ones in `THEIRS`.
 */

/** The blank windows moho's page may open and draw into: a call, a stream, a stream kept on top (see StageWindow.tsx). */
export const STAGE_WINDOWS: ReadonlySet<string> = new Set(['moho-call', 'moho-stream', 'moho-stream-top'])

/** The players a message or a room can show in a frame - the same three as `frame-src` in index.html. */
export const PLAYERS: ReadonlySet<string> = new Set(['https://www.youtube-nocookie.com', 'https://player.kick.com', 'https://rumble.com'])

/** Moho's own page: calls, sharing a screen, recording a message, a video over the whole screen. */
const OURS: ReadonlySet<string> = new Set(['media', 'display-capture', 'fullscreen'])

/** A sign-in page: what single sign-on needs to know its own cookies in a frame, and a "copy" button. Nothing of the machine. */
const THEIRS: ReadonlySet<string> = new Set(['storage-access', 'top-level-storage-access', 'clipboard-sanitized-write'])

const originOf = (url: string | undefined): string => {
  try {
    return new URL(url ?? '').origin
  } catch {
    return ''
  }
}

/** Whether a page in one of moho's own windows may use something. `page` is where the window is, `asker` the frame's address. */
export function mayUse(permission: string, who: { page: string; asker?: string; mainFrame: boolean }): boolean {
  if (isOwnPage(who.page)) {
    if (who.mainFrame) return OURS.has(permission)
    // A frame in it is a player, which may fill the screen and do nothing else.
    return permission === 'fullscreen' && PLAYERS.has(originOf(who.asker))
  }
  // A call or a stream in a window of its own, drawn there by moho's page.
  return (who.page === 'about:blank' || who.page === '') && who.mainFrame && permission === 'fullscreen'
}

/** Whether going from one address to another stays on the same page. */
export function staysPut(from: string, to: string): boolean {
  if (isOwnPage(from) && isOwnPage(to)) return true
  const bare = (url: string): string => url.split('#', 1)[0] || 'about:blank'
  return bare(from) === bare(to)
}

/** The parts of a page the guard works with, so a test can stand in for one. */
export type GuardedPage = Pick<WebContents, 'on' | 'getURL' | 'mainFrame' | 'session' | 'opener' | 'close'>

/** Whether a frame is the page of a window itself, on moho's own page. */
const isOwnMainFrame = (frame: WebFrameMain | null | undefined): boolean => !!frame && frame.parent === null && isOwnPage(frame.url)

export function guardPage(page: GuardedPage, ours: Session, open: (url: string) => void = openOutside): void {
  // Moho has no <webview>, in any window.
  page.on('will-attach-webview', (e) => e.preventDefault())
  if (page.session !== ours) return

  page.on('will-navigate', (e) => {
    if (staysPut(page.getURL(), e.url)) return
    e.preventDefault()
    // A link followed in moho's own page or an article is opened where links are opened. A frame that tries to take the
    // window it is in is only refused.
    if (e.initiator && e.initiator === page.mainFrame) open(e.url)
    else log.warn(`[window] refused to leave the page for ${originOf(e.url) || 'another address'}`)
  })
  page.on('will-redirect', (e) => {
    if (!e.isMainFrame || staysPut(page.getURL(), e.url)) return
    e.preventDefault()
    log.warn('[window] refused a redirect away from the page')
  })
  page.on('did-create-window', (win) => {
    // Only moho's page opens a window here. A frame in it knows the names too, and closing what it opened costs nothing.
    if (isOwnMainFrame(win.webContents.opener)) return
    log.warn('[window] closed a window that a frame opened')
    win.destroy()
  })
}

/** Permissions for the pages of one session: moho's own, or a stranger's. */
export function guardPermissions(ses: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler' | 'setDevicePermissionHandler'>, ours: boolean): void {
  ses.setPermissionRequestHandler((page, permission, callback, details) => {
    callback(ours ? !!page && mayUse(permission, { page: page.getURL(), asker: details.requestingUrl, mainFrame: details.isMainFrame }) : THEIRS.has(permission))
  })
  ses.setPermissionCheckHandler((page, permission, origin, details) =>
    ours ? !!page && mayUse(permission, { page: page.getURL(), asker: details.requestingUrl ?? origin, mainFrame: details.isMainFrame }) : THEIRS.has(permission)
  )
  ses.setDevicePermissionHandler(() => false)
}

/** Before the app is ready, so that no session or page is made without it. */
export function installWindowGuard(): void {
  // Electron grants everything a page asks for when nobody answers, so a session nobody thought about is answered here.
  app.on('session-created', (ses) => guardPermissions(ses, false))
  app.on('web-contents-created', (_e, page) => guardPage(page, session.defaultSession))
  void app.whenReady().then(() => guardPermissions(session.defaultSession, true))
}
