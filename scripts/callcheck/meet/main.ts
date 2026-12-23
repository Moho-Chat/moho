/** The main process of scripts/check-googlemeet.mjs: the real bridge, with every address answered here and none asked. */
import { app, BrowserWindow, ipcMain, session } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { registerGoogleMeetBridge } from '../../../src/main/google-meet'

const here = process.env.MEETCHECK_DIR!
const part = process.env.MEETCHECK_PART!
const html = (body: string): Response => new Response(`<!doctype html><meta charset="utf-8"><title>x</title><body>${body}</body>`, { headers: { 'content-type': 'text/html' } })
let refusal: string | null = null
let saw: Record<string, unknown> = {}
const cookies: string[] = []
let failed = 0

app.setPath('userData', join(here, `profile-${part}`))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.on('window-all-closed', () => {})

app.on('session-created', (ses) => {
  ses.protocol.handle('https', (request) => {
    const at = new URL(request.url)
    if (at.hostname === 'moho.test') return at.pathname === '/window.js' ? new Response(readFileSync(join(here, 'window.js')), { headers: { 'content-type': 'text/javascript' } }) : html('<script src="/window.js"></script>')
    if (at.hostname === 'meet.google.com') {
      if (at.pathname === '/page.js') return new Response(readFileSync(join(here, 'page.js')), { headers: { 'content-type': 'text/javascript' } })
      if (at.searchParams.get('hl') !== 'en') return html('not in English')
      if (at.pathname.startsWith('/signin')) return new Response(null, { status: 302, headers: { location: 'https://accounts.google.com/v3/signin' } })
      return html('<script src="/page.js"></script>')
    }
    if (at.hostname === 'accounts.google.com') return html('<h1>Sign in</h1><input type="email" id="identifierId">')
    console.log(`FAIL something was asked of ${at.host}`)
    failed++
    return new Response('', { status: 404 })
  })
})

const meetPages = (): BrowserWindow[] => BrowserWindow.getAllWindows().filter((w) => !w.webContents.getURL().startsWith('https://moho.test'))
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (e) => {
    if (e.message.startsWith('FAKE ')) saw = JSON.parse(e.message.slice(5))
    else if (e.level === 'error' || process.env.MEETCHECK_LOUD) console.log(`     [${wc.getURL().slice(8, 40)}] ${e.message}`)
  })
})

void app.whenReady().then(async () => {
  registerGoogleMeetBridge({
    request: async (method: string, params: Record<string, unknown> = {}) => {
      if (method === 'callsAllowed') return refusal ? { allowed: false, reason: refusal } : { allowed: true }
      if (method === 'googlechat' && params.action === 'sessionCookies') return { cookies: { SID: 'made-up', SAPISID: 'made-up', COMPASS: 'chat-only', LSID: 'made-up' } }
      throw new Error(`not expected: ${method}`)
    }
  })
  ipcMain.handle('check:saw', () => saw)
  ipcMain.handle('check:pages', () => meetPages().length)
  ipcMain.handle('check:refuse', (_e, why) => void (refusal = why))
  ipcMain.handle('check:fake', async (_e, code: string) => {
    const page = meetPages()[0]
    for (const c of await page.webContents.session.cookies.get({})) cookies.push(`${c.name}@${c.domain}`)
    await page.webContents.executeJavaScript(`void (${code})`)
  })
  ipcMain.on('check:say', (_e, ok: boolean, what: string) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
    if (!ok) failed++
  })
  ipcMain.on('check:done', () => {
    const kept = [...new Set(cookies)].sort().join(' ')
    const right = !kept || kept === 'LSID@accounts.google.com SAPISID@.google.com SID@.google.com'
    if (kept) console.log(`${right ? 'ok  ' : 'FAIL'} the page was given Google's own cookies and not the chat's: ${kept}`)
    app.exit(failed || !right ? 1 : 0)
  })
  session.defaultSession.setPermissionCheckHandler(() => true)
  const win = new BrowserWindow({ show: false, webPreferences: { preload: join(here, 'preload.js'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } })
  await win.loadURL(`https://moho.test/#${part}`)
})
