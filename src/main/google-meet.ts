/**
 * Google Meet calls, held by a hidden page and drawn by the window that asked.
 *
 * Meet publishes no protocol for a client of its own, so its page is in the call: a window that is never shown, signed in
 * with the Google Chat account's cookies, silent, and refused every device of this machine. `shared/meetpage.js` runs in
 * it and carries the call's sound and pictures, both ways, over a peer connection between that page and Moho's window
 * (renderer/lib/googlemeetcall.ts). What passes through here is their signalling and the page's words about the call.
 *
 * The page's session is in memory and made for the one call: nothing of Google's is left on disk. A call's media would go
 * around Tor or a proxy, so the daemon is asked first whether it may be made at all, and no answer is a no.
 */
import { BrowserWindow, ipcMain as anyIpc, session, type Session, type WebContents } from 'electron'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import { ipcMain } from './ipc-guard'
import type { NobilisClient } from './nobilis-client'

/** Google's cookies that hold on every one of its services, as the browser keeps them on `.google.com`. The rest of a
 *  chat session's are chat.google.com's alone and mean something else to Meet. */
const EVERYWHERE = /^(SID|HSID|SSID|APISID|SAPISID|SIDCC|NID|AEC|SOCS|__Secure-(1P|3P)(SID|APISID|SAPISID|SIDCC|SIDTS|SIDRTS)|__Secure-ENID)$/
/** Those of Google's sign-in page, by which a service that does not know the session yet is told of it. */
const SIGN_IN = /^(LSID|__Host-(1P|3P)LSID)$/

export interface MeetCookie {
  url: string
  name: string
  value: string
  domain?: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: 'no_restriction'
}

/** Where each of an account's cookies goes in the hidden page's session. */
export function meetCookies(jar: Record<string, string>): MeetCookie[] {
  const out: MeetCookie[] = []
  for (const [name, value] of Object.entries(jar)) {
    if (!value) continue
    const rest = { name, value, path: '/', secure: true, sameSite: 'no_restriction' as const }
    // The page's own scripts read these three to sign their requests.
    if (EVERYWHERE.test(name)) out.push({ ...rest, url: 'https://meet.google.com/', domain: '.google.com', httpOnly: !/APISID$/.test(name) })
    else if (SIGN_IN.test(name)) out.push({ ...rest, url: 'https://accounts.google.com/', httpOnly: true })
  }
  return out
}

/** A meeting's address as the page is opened: Meet's own, in the language its buttons are looked for in. Null where it is
 *  no meeting's. */
export function meetAddress(url: string): string | null {
  let at: URL
  try {
    at = new URL(url)
  } catch {
    return null
  }
  if (at.protocol !== 'https:' || at.hostname !== 'meet.google.com' || at.port !== '' || at.username !== '') return null
  if (!/^\/(new|lookup\/[\w-]+|[\w-]+)\/?$/.test(at.pathname)) return null
  at.searchParams.set('hl', 'en')
  at.hash = ''
  return at.toString()
}

/** Whether the hidden page may go somewhere: Meet, and Google's sign-in on the way to it. */
export function meetMayVisit(url: string): boolean {
  try {
    const at = new URL(url)
    if (at.protocol !== 'https:') return false
    // google.com itself, and google.<country>: signing in passes through the country's own.
    return /^((meet|accounts|workspace|www|myaccount|consent)\.)?google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(at.hostname)
  } catch {
    return false
  }
}

/** What Moho's window is told of the page's messages, and the most any one may weigh. */
const PASSED_ON = new Set(['ready', 'signal', 'state', 'participants', 'tracks', 'knocks', 'muted', 'screen', 'notice', 'problem'])
const HEAVIEST = 1 << 20

/** A message of the page's, or null for what is none. */
export function fromPage(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || raw.length > HEAVIEST) return null
  try {
    const message = JSON.parse(raw) as Record<string, unknown> | null
    return message && typeof message === 'object' && PASSED_ON.has(String(message.type)) ? message : null
  } catch {
    return null
  }
}

interface Call {
  id: string
  win: BrowserWindow
  owner: WebContents
  init: Record<string, unknown>
  /** The document that is loaded has its script, and what comes meanwhile waits for the next. */
  ready: boolean
  waiting: string[]
  over: boolean
}

/** How long the page has to leave the call before it is closed on it. */
const LEAVING = 2500

/** Meet turns away browsers it does not know; this one is the Chromium it says, without the names added to it. */
const plainAgent = (ses: Session): string =>
  ses
    .getUserAgent()
    .split(' ')
    .filter((part) => !/^(electron|moho)\//i.test(part))
    .join(' ')

export function registerGoogleMeetBridge(client: Pick<NobilisClient, 'request'>, userData?: string): () => void {
  let active: Call | null = null
  let count = 0

  // Earlier versions kept a Google session on disk for each account that had been in a call.
  if (userData) {
    const kept = join(userData, 'Partitions')
    void readdir(kept)
      .then((names) => Promise.all(names.filter((n) => n.startsWith('googlemeet')).map((n) => rm(join(kept, n), { recursive: true, force: true }))))
      .catch(() => {})
  }

  const tell = (call: Call, message: Record<string, unknown>): void => {
    if (!call.owner.isDestroyed()) call.owner.send(IPC.meetCallEvent, { ...message, callId: call.id })
  }

  const send = (call: Call, message: Record<string, unknown>): void => {
    const text = JSON.stringify(message)
    if (!call.ready) call.waiting.push(text)
    else if (!call.win.isDestroyed()) call.win.webContents.send('moho:meetBridge:in', text)
  }

  /** The call is over for the window that shows it; the page is given a moment to say goodbye, then goes. */
  const finish = (call: Call, kindly: boolean): void => {
    if (call.over) return
    call.over = true
    if (active === call) active = null
    if (kindly) send(call, { type: 'control', control: 'leave' })
    setTimeout(() => {
      if (!call.win.isDestroyed()) call.win.destroy()
    }, kindly ? LEAVING : 0)
  }

  const fail = (call: Call, detail: string): void => {
    if (call.over) return
    tell(call, { type: 'state', state: 'error', code: 'lost', detail })
    finish(call, false)
  }

  const onPage = (e: Electron.IpcMainEvent, raw: unknown): void => {
    const call = active
    if (!call || call.win.isDestroyed() || e.sender !== call.win.webContents || e.senderFrame !== call.win.webContents.mainFrame) return
    const message = fromPage(raw)
    if (!message) return
    if (message.type === 'ready') {
      call.ready = true
      send(call, call.init)
    }
    tell(call, message)
    if (message.type === 'ready') for (const text of call.waiting.splice(0)) call.win.webContents.send('moho:meetBridge:in', text)
    if (message.type === 'state' && (message.state === 'ended' || message.state === 'error')) finish(call, false)
  }
  // Google's page, not moho's: `onPage` says itself whom it listens to.
  anyIpc.on('moho:meetBridge:out', onPage)

  const start = async (owner: WebContents, p: Record<string, unknown>): Promise<void> => {
    const address = meetAddress(String(p.url ?? ''))
    if (!address) throw new Error('that is not the address of a Google Meet call')
    const accountId = typeof p.accountId === 'string' && p.accountId.startsWith('googlechat:') ? p.accountId : ''
    const number = ++count
    if (active) finish(active, true)

    // Both the account the call is made with and the one whose conversation it was found in: either being kept off the
    // open network is a reason not to.
    const asked = [...new Set([accountId, typeof p.fromAccountId === 'string' ? p.fromAccountId : ''])]
    for (const id of asked) {
      const answer = (await client.request('callsAllowed', id ? { accountId: id } : {})) as { allowed?: boolean; reason?: string }
      if (answer?.allowed !== true) throw new Error(answer?.reason || 'Moho could not tell whether calls are allowed on this account')
    }
    const jar = accountId ? ((await client.request('googlechat', { action: 'sessionCookies', accountId })) as { cookies?: Record<string, string> }).cookies : undefined
    if (accountId && !jar) throw new Error('the Google Chat account has no session. Sign in to it again')

    const ses = session.fromPartition(`googlemeet-${number}`)
    for (const cookie of meetCookies(jar ?? {})) await ses.cookies.set(cookie).catch(() => {})
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setDevicePermissionHandler(() => false)
    ses.setUserAgent(plainAgent(ses), 'en-US,en')
    ses.on('will-download', (e) => e.preventDefault())

    if (owner.isDestroyed()) return
    // Another call was asked for while this one was being made ready.
    if (number !== count) throw new Error('another call was started')

    const win = new BrowserWindow({
      width: 1280,
      height: 800,
      show: false,
      skipTaskbar: true,
      focusable: false,
      webPreferences: {
        session: ses,
        preload: join(__dirname, '../preload/meetbridge.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required'
      }
    })
    const page = win.webContents
    // Moho's window plays the call, with the output, volumes and deafening it has for every call.
    page.setAudioMuted(true)
    page.setWindowOpenHandler(() => ({ action: 'deny' }))

    const call: Call = {
      id: String(p.callId ?? ''),
      win,
      owner,
      init: { type: 'init', muted: p.muted !== false, video: p.video === true, signedIn: !!accountId, name: typeof p.name === 'string' ? p.name.slice(0, 60) : '' },
      ready: false,
      waiting: [],
      over: false
    }
    active = call

    const stay = (e: Electron.Event, url: string): void => {
      if (!meetMayVisit(url)) e.preventDefault()
    }
    page.on('will-navigate', (e) => stay(e, e.url))
    page.on('will-redirect', (e) => {
      if (e.isMainFrame) stay(e, e.url)
    })
    page.on('did-start-navigation', (e) => {
      if (e.isMainFrame && !e.isSameDocument) call.ready = false
    })
    page.on('did-fail-load', (_e, code, why, _url, mainFrame) => {
      // -3 is a page left for another before it had loaded.
      if (mainFrame && code !== -3) fail(call, `Google Meet could not be reached (${why})`)
    })
    page.on('render-process-gone', () => fail(call, 'Google Meet stopped working in the middle of the call'))
    win.on('closed', () => fail(call, 'Google Meet stopped working in the middle of the call'))

    // The window that shows the call has gone, or started over and knows nothing of it.
    const orphaned = (): void => finish(call, true)
    const reloaded = (e: { isMainFrame: boolean; isSameDocument: boolean }): void => {
      if (e.isMainFrame && !e.isSameDocument) orphaned()
    }
    owner.once('destroyed', orphaned)
    owner.on('did-start-navigation', reloaded)
    owner.once('render-process-gone', orphaned)
    win.once('closed', () => {
      if (!owner.isDestroyed()) {
        owner.off('destroyed', orphaned)
        owner.off('did-start-navigation', reloaded)
        owner.off('render-process-gone', orphaned)
      }
      void ses.clearStorageData().catch(() => {})
    })

    void win.loadURL(address).catch(() => {})
  }

  ipcMain.handle(IPC.meetCall, async (e, action: unknown, params: unknown) => {
    const p = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>
    if (action === 'join') {
      await start(e.sender, p)
      return { ok: true }
    }
    const call = active
    if (!call || call.owner !== e.sender || call.id !== p.callId) return { ok: false }
    if (action === 'signal') send(call, { type: 'signal', data: p.data })
    else if (action === 'control') send(call, { type: 'control', control: p.control, value: p.value, audio: p.audio, id: p.id })
    else if (action === 'leave') finish(call, true)
    else return { ok: false }
    return { ok: true }
  })

  return () => {
    anyIpc.off('moho:meetBridge:out', onPage)
    ipcMain.removeHandler(IPC.meetCall)
    if (active) finish(active, false)
  }
}
