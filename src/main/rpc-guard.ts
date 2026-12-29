import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * What the window may ask of the daemon (#346).
 *
 * The window renders what strangers send, so it is the process most likely to
 * be running script nobody meant it to. Main forwards its daemon calls, and
 * this is where main says no: to the calls only main makes, to answers that
 * are credentials, and to local files and folders the person did not choose.
 *
 * The daemon trusts whatever reaches its socket - every frontend is local and
 * the socket is the person's own - so this is the one place the window's
 * calls can be told apart from main's.
 */

/**
 * Calls only main makes. `setWebHelper` names a program the daemon will start,
 * so a window that could send it could run anything; the rest hand the daemon
 * a credential main captured itself (a Google or Twitch sign-in, an integrity
 * token), or stop it for every window at once.
 */
export const MAIN_ONLY_METHODS: ReadonlySet<string> = new Set([
  'setWebHelper',
  'shutdown',
  'provideTwitchIntegrity',
  'addGoogleChatAccount',
  'setTwitchLoginWebToken'
])

/** Actions of a dispatching method that answer with a credential: main's Meet bridge asks for these, never the window. */
const MAIN_ONLY_ACTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  googlechat: new Set(['sessionCookies'])
}

/**
 * Keys that name a local file the daemon reads, wherever in a call they turn
 * up: an attachment, a new picture, a key or account backup to bring back, a
 * client certificate. Anything else in params is text the daemon sends on or
 * an id it looks up.
 */
const FILE_KEYS: ReadonlySet<string> = new Set([
  'path',
  'paths',
  'filePath',
  'picturePath',
  'attachmentPath',
  'attachmentPaths',
  'spoilerPaths',
  'saslCertPath'
])

/** Keys that name a local file in one method only: elsewhere the same word is an emoji or a link. */
const FILE_KEYS_IN: Readonly<Record<string, ReadonlySet<string>>> = {
  // A server's new icon (Stoat, Fluxer, and Discord).
  stoatManage: new Set(['icon']),
  discordManage: new Set(['icon'])
}

/** A value that names a file after a prefix: the rest of its values are pixels. */
const PREFIXED_FILES: Readonly<Record<string, { key: string; prefix: string }>> = {
  signalCompareSafetyQr: { key: 'picture', prefix: 'path:' }
}

/** Calls that write a file where `path` says: only where a save dialog said. */
const SAVE_FILE_METHODS: ReadonlySet<string> = new Set(['exportSignalAccount', 'exportMatrixKeys', 'xmppExportContacts'])

/** Folders the daemon writes into, by method: only one the person chose. */
const FOLDER_KEYS: Readonly<Record<string, ReadonlySet<string>>> = {
  setDccPrefs: new Set(['directory']),
  beginExport: new Set(['into'])
}

/**
 * Calls whose `path` names one of the daemon's own files, which the daemon
 * confines itself: a cached picture to fetch again (only inside a named cache
 * folder), an opened view-once picture to take away (only inside that folder).
 */
const DAEMON_CONFINES: ReadonlySet<string> = new Set(['restoreMedia', 'closeSignalViewOnce'])

/** How the guard knows what the person chose. Main supplies these; tests supply their own. */
export interface PathRules {
  /** A file the person picked, dropped or pasted this session, or one the daemon keeps in its caches. */
  readable(file: string): boolean
  /** Where a save dialog said to write, this session. */
  savable(file: string): boolean
  /** A folder the person chose, or the one downloads already go to. */
  writableFolder(dir: string): boolean
}

/** A file named by a path or a file: link, as the filesystem sees it; null for something that is not one. */
function asLocal(value: string): string | null {
  if (value.startsWith('file:')) {
    try {
      return fileURLToPath(value.replace(/#.*$/, ''))
    } catch {
      return null
    }
  }
  return value
}

/**
 * Why the window may not make this call, or null when it may.
 *
 * Paths are judged as the strings they are: an empty one takes something away
 * (a profile picture, a downloads folder back to the default), anything else
 * must be one the person chose. A key that holds something other than text -
 * a number, an object - is refused where text was expected rather than
 * guessed at.
 */
export function rendererRefusal(method: unknown, params: unknown, rules: PathRules): string | null {
  if (typeof method !== 'string' || !method) return 'no method named'
  if (MAIN_ONLY_METHODS.has(method)) return `${method} is not something the window may ask for`
  const p = params && typeof params === 'object' && !Array.isArray(params) ? (params as Record<string, unknown>) : {}
  const action = typeof p.action === 'string' ? p.action : ''
  if (MAIN_ONLY_ACTIONS[method]?.has(action)) return `${method} ${action} is not something the window may ask for`

  const refused = (what: string): string => `${method}: ${what} was not chosen in this window`

  for (const key of FOLDER_KEYS[method] ?? []) {
    const value = p[key]
    if (value === undefined || value === null || value === '') continue
    if (typeof value !== 'string' || !rules.writableFolder(value)) return refused('that folder')
  }

  const prefixed = PREFIXED_FILES[method]
  if (prefixed) {
    const value = p[prefixed.key]
    if (typeof value === 'string' && value.startsWith(prefixed.prefix)) {
      const file = asLocal(value.slice(prefixed.prefix.length))
      if (!file || !rules.readable(file)) return refused('that file')
    }
  }

  if (DAEMON_CONFINES.has(method)) return null
  const saving = SAVE_FILE_METHODS.has(method)
  const extra = FILE_KEYS_IN[method]

  // Every path key at any depth: some calls carry their files inside an action's own object.
  const walk = (node: unknown, depth: number): string | null => {
    if (depth > 8) return 'that call is nested too deeply'
    if (Array.isArray(node)) {
      for (const item of node) {
        const why = walk(item, depth + 1)
        if (why) return why
      }
      return null
    }
    if (!node || typeof node !== 'object') return null
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (FILE_KEYS.has(key) || extra?.has(key)) {
        const why = judge(key, value)
        if (why) return why
      } else {
        const why = walk(value, depth + 1)
        if (why) return why
      }
    }
    return null
  }
  const judge = (key: string, value: unknown): string | null => {
    if (value === undefined || value === null || value === '') return null
    if (Array.isArray(value)) {
      for (const item of value) {
        const why = judge(key, item)
        if (why) return why
      }
      return null
    }
    if (typeof value !== 'string') return `${method}: "${key}" must be a file`
    const file = asLocal(value)
    if (!file) return refused('that file')
    const ok = saving && key === 'path' ? rules.savable(file) : rules.readable(file)
    return ok ? null : refused(saving && key === 'path' ? 'where to save' : 'that file')
  }
  return walk(p, 0)
}

/**
 * Paths the person handed over this session, compared the way the filesystem
 * underneath compares them. Files and folders apart: choosing a folder to save
 * into is not choosing every file in it to send, and choosing a file is not
 * choosing its folder.
 */
export class PathGrants {
  private readonly saves = new Set<string>()
  private readonly folders = new Set<string>()
  private readonly insensitive: boolean

  constructor(platform: NodeJS.Platform = process.platform) {
    this.insensitive = platform === 'win32' || platform === 'darwin'
  }

  private key(p: string): string {
    const resolved = path.resolve(p).replace(/[\\/]+$/, '') || path.resolve(p)
    return this.insensitive ? resolved.toLowerCase() : resolved
  }

  grantSavePath(file: string): void {
    this.saves.add(this.key(file))
  }

  grantFolder(dir: string): void {
    this.folders.add(this.key(dir))
  }

  isSavePath(file: string): boolean {
    return this.saves.has(this.key(file))
  }

  isFolder(dir: string): boolean {
    return this.folders.has(this.key(dir))
  }

  /** Whether two paths name the same place; an empty one names nowhere. */
  same(a: string, b: string): boolean {
    return !!a && !!b && this.key(a) === this.key(b)
  }
}
