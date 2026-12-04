/**
 * Headless Google Meet / Huddle engine for moho's own CallStage.
 *
 * Google Meet's media/signaling plane uses undocumented proprietary protobufs on `meet.google.com`,
 * so rather than opening the Meet website in a visible popup window, moho runs a hidden Chromium
 * page (`show: false`, `audioMuted: true`) with the Google Chat account's session cookies and
 * `preload/meetbridge.ts`. All audio/video tracks are bridged over a local loopback RTCPeerConnection
 * directly into moho's renderer `CallStage` + `CallAudio`, so tiles, mute, camera, screen share,
 * per-user volume, PiP, and pop-out are 100% moho's own UI.
 */
import { BrowserWindow, ipcMain, session, type WebContents } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import type { NobilisClient } from './nobilis-client'

interface ActiveMeetSession {
  callId: string
  win: BrowserWindow
  owner: WebContents
  ready: boolean
  pendingIn: Array<Record<string, unknown>>
}

const DEFAULT_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36'

const ALLOWED_PERMS = new Set([
  'media',
  'mediaKeySystem',
  'display-capture',
  'notifications',
  'clipboard-sanitized-write',
  'fullscreen',
  'speaker-selection'
])

export function registerGoogleMeetBridge(client: NobilisClient): () => void {
  let active: ActiveMeetSession | null = null

  const sendToOwner = (s: ActiveMeetSession, payload: Record<string, unknown>): void => {
    if (!s.owner.isDestroyed()) {
      s.owner.send(IPC.meetCallEvent, { callId: s.callId, ...payload })
    }
  }

  const sendToBridge = (s: ActiveMeetSession, msg: Record<string, unknown>): void => {
    if (s.win.isDestroyed()) return
    if (!s.ready) {
      s.pendingIn.push(msg)
      return
    }
    s.win.webContents.send('moho:meetBridge:in', msg)
  }

  const destroySession = (target?: ActiveMeetSession | null): void => {
    const s = target ?? active
    if (!s) return
    if (active === s) active = null
    if (!s.win.isDestroyed()) {
      try {
        s.win.webContents.send('moho:meetBridge:in', { type: 'control', control: 'leave' })
      } catch {
        // Ignore if already torn down
      }
      // Give Meet a brief moment to send its leave RPC before destroying the hidden window.
      const win = s.win
      setTimeout(() => {
        if (!win.isDestroyed()) win.destroy()
      }, 250)
    }
  }

  const onBridgeOut = (ev: Electron.IpcMainEvent, raw: unknown): void => {
    if (!active || active.win.isDestroyed() || ev.sender !== active.win.webContents) return
    if (!raw || typeof raw !== 'object') return
    const msg = raw as Record<string, unknown>
    if (msg.type === 'ready') {
      active.ready = true
      const queued = active.pendingIn.splice(0)
      for (const item of queued) {
        active.win.webContents.send('moho:meetBridge:in', item)
      }
      return
    }
    sendToOwner(active, msg)
    if (msg.type === 'state' && (msg.state === 'ended' || msg.state === 'error')) {
      destroySession(active)
    }
  }

  ipcMain.on('moho:meetBridge:out', onBridgeOut)

  ipcMain.handle(IPC.meetCall, async (ev, action: unknown, params: unknown) => {
    const p = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>
    if (action === 'join') {
      const rawUrl = typeof p.url === 'string' ? p.url : ''
      const callId = typeof p.callId === 'string' ? p.callId : ''
      const accountId = typeof p.accountId === 'string' ? p.accountId : undefined
      const video = Boolean(p.video)
      const muted = Boolean(p.muted)

      let parsed: URL
      try {
        parsed = new URL(rawUrl)
      } catch {
        throw new Error('Invalid Google Meet URL')
      }
      if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'meet.google.com') {
        throw new Error('Not a Google Meet URL')
      }

      if (active) destroySession(active)

      const acct = accountId && accountId.startsWith('googlechat:') ? accountId : undefined
      const partition = acct ? `persist:googlemeet-${acct.replace(/[^a-zA-Z0-9_-]/g, '_')}` : 'persist:googlemeet'
      const ses = session.fromPartition(partition)

      let userAgent = DEFAULT_UA
      if (acct) {
        try {
          const res = (await client.request('googlechat', { action: 'sessionCookies', accountId: acct })) as {
            cookies?: Record<string, string>
            userAgent?: string
          }
          if (res?.userAgent && !res.userAgent.includes('Electron')) {
            userAgent = res.userAgent
          }
          if (res?.cookies) {
            for (const [name, value] of Object.entries(res.cookies)) {
              if (!name || !value) continue
              const hostOnly = name.startsWith('__Host-')
              try {
                await ses.cookies.set({
                  url: 'https://meet.google.com/',
                  name,
                  value,
                  domain: hostOnly ? undefined : '.google.com',
                  path: '/',
                  secure: true,
                  sameSite: 'no_restriction'
                })
              } catch {
                // Skip cookies rejected for domain/prefix mismatch
              }
            }
          }
        } catch {
          // Continue with existing partition cookies if daemon lookup fails
        }
      }

      ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
        const origin = details.requestingUrl || ''
        const isMeet = origin.startsWith('https://meet.google.com') || origin.startsWith('https://chat.google.com')
        callback(isMeet && ALLOWED_PERMS.has(permission))
      })
      ses.setPermissionCheckHandler((_wc, permission, origin) => {
        const isMeet = origin.startsWith('https://meet.google.com') || origin.startsWith('https://chat.google.com')
        return isMeet && ALLOWED_PERMS.has(permission)
      })

      const win = new BrowserWindow({
        width: 1280,
        height: 720,
        show: false,
        webPreferences: {
          session: ses,
          preload: join(__dirname, '../preload/meetbridge.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          backgroundThrottling: false
        }
      })
      // All call audio plays through Moho's own CallAudio (so master volume, per-user volume, and deafen work).
      win.webContents.setAudioMuted(true)
      win.webContents.setUserAgent(userAgent)
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

      const sess: ActiveMeetSession = {
        callId,
        win,
        owner: ev.sender,
        ready: false,
        pendingIn: [{ type: 'init', muted, video }]
      }
      active = sess

      win.on('closed', () => {
        if (active === sess) {
          active = null
          sendToOwner(sess, { type: 'state', state: 'ended' })
        }
      })
      win.webContents.on('did-fail-load', (_e, code, desc) => {
        if (code === -3) return // ERR_ABORTED on redirect
        if (active === sess) {
          sendToOwner(sess, { type: 'state', state: 'error', detail: `Google Meet failed to load: ${desc}` })
          destroySession(sess)
        }
      })

      void win.loadURL(parsed.toString(), { userAgent })
      return { ok: true }
    }

    if (action === 'signal') {
      if (active && (!p.callId || p.callId === active.callId)) {
        sendToBridge(active, { type: 'signal', data: p.data })
      }
      return { ok: true }
    }

    if (action === 'control') {
      if (active && (!p.callId || p.callId === active.callId)) {
        sendToBridge(active, { type: 'control', control: p.control, value: p.value })
      }
      return { ok: true }
    }

    if (action === 'leave') {
      if (active && (!p.callId || p.callId === active.callId)) {
        destroySession(active)
      }
      return { ok: true }
    }

    return { ok: false }
  })

  return () => {
    ipcMain.off('moho:meetBridge:out', onBridgeOut)
    destroySession(active)
  }
}
