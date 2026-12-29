import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Electron stood in for: what is under test is who is let through. That Electron asks at all is checked in the real app
// by scripts/check-window-guard.mjs.
const electron = vi.hoisted(() => {
  const ours = { name: 'ours' }
  return { ours, theirs: { name: 'theirs' }, handlers: new Map<string, (...a: any[]) => any>(), listeners: new Map<string, (...a: any[]) => any>() }
})
vi.mock('electron', () => ({
  app: { isPackaged: true, on: () => undefined, whenReady: async () => undefined },
  session: { defaultSession: electron.ours },
  shell: { openExternal: vi.fn(async () => undefined) },
  ipcMain: {
    handle: (channel: string, h: (...a: any[]) => any) => electron.handlers.set(channel, h),
    on: (channel: string, h: (...a: any[]) => any) => electron.listeners.set(channel, h),
    removeHandler: () => undefined
  }
}))
vi.mock('./log', () => ({ log: { warn: () => {}, info: () => {} } }))

const { isOwnPage, OWN_PAGE } = await import('./own-page')
const { guardPage, guardPermissions, mayUse, staysPut } = await import('./window-guard')
const { ipcMain } = await import('./ipc-guard')

const OWN = pathToFileURL(OWN_PAGE.file).href
const EVIL = 'https://register.example.org/'

describe("which page is moho's own", () => {
  it('is its file, whatever follows it', () => {
    expect(isOwnPage(OWN)).toBe(true)
    expect(isOwnPage(`${OWN}?a=b#c`)).toBe(true)
  })

  it.each([EVIL, '', 'about:blank', 'file:///etc/hostname', OWN.replace('file:///', 'file://host/'), `${OWN}.html`, OWN.replace('index.html', '../renderer/other.html'), 'data:text/html,x', null, 5])('is not %s', (url) => {
    expect(isOwnPage(url)).toBe(false)
  })

  it('is the development server in a development run, and that one only', () => {
    const own = { file: '/app/index.html', dev: 'http://localhost:5173' }
    expect(isOwnPage('http://localhost:5173/', own)).toBe(true)
    expect(isOwnPage('http://localhost:5174/', own)).toBe(false)
    expect(isOwnPage('http://localhost:5173/', { file: '/app/index.html' })).toBe(false)
  })
})

/** A page as Electron would hand it over, with a way to make things happen to it. */
function standIn(url: string, session: object = electron.ours) {
  const on = new Map<string, (...args: any[]) => void>()
  const mainFrame = { url, parent: null }
  const page = { on: (name: string, f: (...args: any[]) => void) => on.set(name, f), getURL: () => url, mainFrame, session, opener: null, close: () => undefined }
  const opened: string[] = []
  guardPage(page as never, electron.ours as never, (u) => opened.push(u))
  /** Whether the page would stay where it is. */
  const refuses = (name: string, details: object = {}): boolean => {
    const preventDefault = vi.fn()
    on.get(name)?.({ preventDefault, isMainFrame: true, initiator: mainFrame, ...details })
    return preventDefault.mock.calls.length > 0
  }
  return { on, opened, refuses }
}

describe("a window of moho's", () => {
  it('stays on its page, and a link followed in it opens in the browser', () => {
    const w = standIn(OWN)
    expect(w.refuses('will-navigate', { url: EVIL })).toBe(true)
    expect(w.opened).toEqual([EVIL])
    expect(w.refuses('will-navigate', { url: 'file:///home/ada/x.html' })).toBe(true)
    expect(w.refuses('will-redirect', { url: EVIL })).toBe(true)
    expect(w.refuses('will-attach-webview')).toBe(true)
  })

  it('can load its own page again', () => {
    const w = standIn(OWN)
    expect(w.refuses('will-navigate', { url: OWN })).toBe(false)
    expect(w.refuses('will-redirect', { url: OWN })).toBe(false)
  })

  it('is not taken by a frame in it, which opens nothing either', () => {
    const w = standIn(OWN)
    expect(w.refuses('will-navigate', { url: EVIL, initiator: { url: 'https://player.kick.com/x', parent: {} } })).toBe(true)
    expect(w.refuses('will-navigate', { url: EVIL, initiator: null })).toBe(true)
    expect(w.opened).toEqual([])
  })

  it('leaves a redirect inside a frame to the frame rule', () => {
    expect(standIn(OWN).refuses('will-redirect', { url: EVIL, isMainFrame: false })).toBe(false)
  })

  it.each(['about:blank', '', 'data:text/html;base64,aGk='])('holds the others to where they were opened too (%s)', (url) => {
    const w = standIn(url)
    expect(w.refuses('will-navigate', { url: EVIL })).toBe(true)
    expect(w.refuses('will-navigate', { url: OWN })).toBe(true)
    if (url.startsWith('data:')) expect(w.refuses('will-navigate', { url: `${url}#part` })).toBe(false)
  })

  it('closes a window that a frame opened under one of the names', () => {
    const w = standIn(OWN)
    const made = (opener: object | null): number => {
      const destroy = vi.fn()
      w.on.get('did-create-window')?.({ webContents: { opener }, destroy })
      return destroy.mock.calls.length
    }
    expect(made({ url: OWN, parent: null })).toBe(0)
    expect(made({ url: 'https://player.kick.com/x', parent: { url: OWN } })).toBe(1)
    expect(made(null)).toBe(1)
  })

  it("does not hold a sign-in window to its first page, but gives it no <webview>", () => {
    const w = standIn('https://slack.com/signin', electron.theirs)
    expect(w.refuses('will-navigate', { url: 'https://sso.example.org/' })).toBe(false)
    expect(w.refuses('will-attach-webview')).toBe(true)
  })

  it('knows the same page from another', () => {
    expect(staysPut(OWN, `${OWN}#x`)).toBe(true)
    expect(staysPut(OWN, EVIL)).toBe(false)
    expect(staysPut('about:blank', OWN)).toBe(false)
  })
})

describe('permissions', () => {
  const YOUTUBE = 'https://www.youtube-nocookie.com/embed/x'

  it("gives moho's own page what calls need, and nothing else", () => {
    for (const p of ['media', 'display-capture', 'fullscreen']) expect(mayUse(p, { page: OWN, asker: OWN, mainFrame: true })).toBe(true)
    for (const p of ['geolocation', 'notifications', 'openExternal', 'clipboard-read', 'usb', 'fileSystem', 'unknown']) expect(mayUse(p, { page: OWN, asker: OWN, mainFrame: true })).toBe(false)
  })

  it('gives a player in it the whole screen and no device', () => {
    expect(mayUse('fullscreen', { page: OWN, asker: YOUTUBE, mainFrame: false })).toBe(true)
    expect(mayUse('media', { page: OWN, asker: YOUTUBE, mainFrame: false })).toBe(false)
    expect(mayUse('fullscreen', { page: OWN, asker: EVIL, mainFrame: false })).toBe(false)
  })

  it('gives any other page in the session nothing', () => {
    for (const page of [EVIL, 'data:text/html,x']) for (const p of ['media', 'display-capture', 'fullscreen']) expect(mayUse(p, { page, asker: page, mainFrame: true })).toBe(false)
    expect(mayUse('media', { page: 'about:blank', mainFrame: true })).toBe(false)
    expect(mayUse('fullscreen', { page: 'about:blank', mainFrame: true })).toBe(true)
  })

  const answersOf = (ours: boolean): { ask: (p: string) => boolean; check: (p: string) => boolean } => {
    let request: any
    let checked: any
    guardPermissions({ setPermissionRequestHandler: (h: any) => (request = h), setPermissionCheckHandler: (h: any) => (checked = h), setDevicePermissionHandler: () => undefined } as never, ours)
    const page = { getURL: () => OWN }
    return {
      ask: (p) => {
        let said = false
        request(page, p, (v: boolean) => (said = v), { isMainFrame: true, requestingUrl: OWN })
        return said
      },
      check: (p) => checked(page, p, OWN, { isMainFrame: true, requestingUrl: OWN })
    }
  }

  it('gives a sign-in window no device, whatever page it is on', () => {
    const { ask, check } = answersOf(false)
    for (const p of ['media', 'display-capture', 'geolocation', 'notifications', 'openExternal', 'clipboard-read']) {
      expect(ask(p)).toBe(false)
      expect(check(p)).toBe(false)
    }
    expect(ask('storage-access')).toBe(true)
  })

  it('answers the same whether asked or checked', () => {
    const { ask, check } = answersOf(true)
    for (const p of ['media', 'geolocation']) expect(ask(p)).toBe(check(p))
    expect(ask('media')).toBe(true)
  })
})

describe('what the window asks of main', () => {
  const ran = vi.fn(() => 'done')
  beforeEach(() => ran.mockClear())
  const from = (url: string, over: object = {}, session: object = electron.ours) => {
    const frame = { url, parent: null, ...over }
    return { senderFrame: frame, sender: { session }, returnValue: undefined as unknown }
  }

  it("is answered on moho's own page only", () => {
    ipcMain.handle('check', ran)
    const call = (event: unknown): unknown => electron.handlers.get('check')!(event, 1)
    expect(call(from(OWN))).toBe('done')
    for (const event of [from(EVIL), from('about:blank'), from(OWN, { parent: {} }), from(OWN, {}, electron.theirs), { ...from(OWN), senderFrame: null }]) expect(() => call(event)).toThrow()
    expect(ran).toHaveBeenCalledTimes(1)
  })

  it('does not leave a page it refuses waiting', () => {
    ipcMain.on('check-sync', ran)
    const event = from(EVIL)
    electron.listeners.get('check-sync')!(event)
    expect(ran).not.toHaveBeenCalled()
    expect(event.returnValue).toBeNull()
  })

  // So that a channel added later is checked without anybody remembering to.
  it('goes through the check in every module of main', () => {
    const dir = __dirname
    const direct = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .filter((f) => /import[^;]*?\bipcMain\b[^;]*?from 'electron'/.test(fs.readFileSync(path.join(dir, f), 'utf8')))
    // The bridge to Google Meet's page, which is not moho's, and checks that itself.
    expect(direct.sort()).toEqual(['google-meet.ts', 'ipc-guard.ts'])
  })

  it('and links go out through one door', () => {
    const direct = fs.readdirSync(__dirname).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && fs.readFileSync(path.join(__dirname, f), 'utf8').includes('shell.openExternal'))
    expect(direct).toEqual(['outside.ts'])
  })
})
