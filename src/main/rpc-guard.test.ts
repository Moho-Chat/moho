import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { MAIN_ONLY_METHODS, PathGrants, rendererRefusal, type PathRules } from './rpc-guard'

const root = path.resolve('/moho-guard')
const at = (...parts: string[]): string => path.join(root, ...parts)

const picked = at('pictures', 'cat.png')
const cached = at('cache', 'nobilis', 'matrix-media', 'abc.png')
const saveTo = at('backups', 'signal-account.mohosignal')
const chosenFolder = at('chosen')
const downloads = at('Downloads')

const rules: PathRules = {
  readable: (f) => f === picked || f === cached,
  savable: (f) => f === saveTo,
  writableFolder: (d) => d === chosenFolder || d === downloads
}

const refused = (method: string, params: Record<string, unknown> = {}): boolean => rendererRefusal(method, params, rules) !== null

describe('what the window may ask of the daemon (#346)', () => {
  it('refuses the calls only main makes', () => {
    for (const method of ['setWebHelper', 'shutdown', 'provideTwitchIntegrity', 'addGoogleChatAccount', 'setTwitchLoginWebToken']) {
      expect(MAIN_ONLY_METHODS.has(method)).toBe(true)
      expect(refused(method, {})).toBe(true)
    }
    expect(refused('setWebHelper', { command: ['/bin/sh', '-c', 'id'] })).toBe(true)
  })

  it('refuses answers that are credentials, and lets the rest of the same method through', () => {
    expect(refused('googlechat', { action: 'sessionCookies', accountId: 'googlechat:a' })).toBe(true)
    expect(refused('googlechat', { action: 'listSpaces', accountId: 'googlechat:a' })).toBe(false)
  })

  it('passes ordinary calls untouched', () => {
    expect(refused('sendMessage', { bufferId: 'irc:x:#moho', text: '/join #elsewhere' })).toBe(false)
    expect(refused('listAccounts')).toBe(false)
    expect(rendererRefusal('listAccounts', undefined, rules)).toBeNull()
    expect(rendererRefusal(42, {}, rules)).not.toBeNull()
  })

  it('takes attachments only from what the person chose or the daemon cached', () => {
    expect(refused('sendMessage', { bufferId: 'b', attachmentPath: picked })).toBe(false)
    expect(refused('sendMessage', { bufferId: 'b', attachmentPath: cached })).toBe(false)
    expect(refused('sendMessage', { bufferId: 'b', attachmentPath: picked, attachmentPaths: [picked, cached], spoilerPaths: [picked] })).toBe(false)
    expect(refused('sendMessage', { bufferId: 'b', attachmentPath: pathToFileURL(cached).href })).toBe(false)

    expect(refused('sendMessage', { bufferId: 'b', attachmentPath: at('home', '.ssh', 'id_ed25519') })).toBe(true)
    expect(refused('sendMessage', { bufferId: 'b', attachmentPath: picked, attachmentPaths: [picked, at('etc', 'passwd')] })).toBe(true)
    expect(refused('sendMessage', { bufferId: 'b', attachmentPath: pathToFileURL(at('etc', 'passwd')).href })).toBe(true)
    expect(refused('sendMessage', { bufferId: 'b', attachmentPath: { toString: () => picked } })).toBe(true)
  })

  it('holds every path-carrying call to the same rule', () => {
    const stray = at('home', '.config', 'nobilis', 'accounts.toml')
    const calls: [string, Record<string, unknown>][] = [
      ['sendFile', { accountId: 'a', nick: 'n', path: stray }],
      ['setMatrixProfileAvatar', { accountId: 'a', path: stray }],
      ['signalSetProfile', { accountId: 'a', picturePath: stray }],
      ['setAccountSasl', { accountId: 'a', saslCertPath: stray }],
      ['rocketchatUploadFile', { accountId: 'a', roomId: 'r', filePath: stray }],
      ['importSignalAccount', { path: stray, passphrase: 'x' }],
      ['importMatrixKeys', { accountId: 'a', path: stray }],
      ['stoatManage', { bufferId: 'b', action: 'editServer', icon: stray }],
      ['stoatManage', { bufferId: 'b', action: 'createEmoji', name: 'e', path: stray }],
      ['discordManage', { bufferId: 'b', action: 'editServer', icon: stray }],
      ['steamChatGroupAction', { accountId: 'a', groupId: 'g', action: 'avatar', path: stray }],
      ['telegramChatSettings', { bufferId: 'b', change: { action: 'picture', path: stray } }],
      ['signalCompareSafetyQr', { accountId: 'a', userId: 'u', picture: `path:${stray}` }]
    ]
    for (const [method, params] of calls) expect(refused(method, params), method).toBe(true)
    for (const [method, params] of calls) {
      const chosen = JSON.parse(JSON.stringify(params).replaceAll(JSON.stringify(stray).slice(1, -1), JSON.stringify(picked).slice(1, -1)))
      expect(refused(method, chosen), method).toBe(false)
    }
  })

  it('lets an empty path take a picture away', () => {
    expect(refused('setStoatProfileAvatar', { accountId: 'a', path: '' })).toBe(false)
    expect(refused('setAccountSasl', { accountId: 'a', saslCertPath: '' })).toBe(false)
  })

  it('reads a camera frame as pixels, not as a file', () => {
    expect(refused('signalCompareSafetyQr', { accountId: 'a', userId: 'u', picture: 'data:image/png;base64,AAAA' })).toBe(false)
  })

  it('keeps "icon" a path only where it is one', () => {
    expect(refused('setChannelEmoji', { bufferId: 'b', icon: '/shrug' })).toBe(false)
  })

  it('writes a file only where a save dialog said', () => {
    expect(refused('exportSignalAccount', { accountId: 'a', path: saveTo, passphrase: 'p' })).toBe(false)
    expect(refused('exportMatrixKeys', { accountId: 'a', path: saveTo })).toBe(false)
    expect(refused('xmppExportContacts', { accountId: 'a', path: picked }), 'a picked file is not a place to save').toBe(true)
    expect(refused('exportSignalAccount', { accountId: 'a', path: at('home', '.bashrc'), passphrase: 'p' })).toBe(true)
  })

  it('writes into a folder only the person chose, or downloads', () => {
    expect(refused('setDccPrefs', { directory: chosenFolder })).toBe(false)
    expect(refused('setDccPrefs', { directory: '' })).toBe(false)
    expect(refused('setDccPrefs', { autoAccept: true })).toBe(false)
    expect(refused('setDccPrefs', { directory: at('home', '.config', 'autostart') })).toBe(true)
    expect(refused('beginExport', { bufferId: 'b', into: downloads })).toBe(false)
    expect(refused('beginExport', { bufferId: 'b', into: at('home', '.local', 'bin') })).toBe(true)
    expect(refused('beginExport', { bufferId: 'b', into: 7 })).toBe(true)
  })

  it('leaves the daemon to confine its own files', () => {
    expect(refused('restoreMedia', { path: at('cache', 'nobilis', 'telegram-media', 'gone.jpg') })).toBe(false)
    expect(refused('closeSignalViewOnce', { path: at('cache', 'nobilis', 'signal-media', 'viewonce', 'x.jpg') })).toBe(false)
  })
})

describe('PathGrants', () => {
  it('keeps saves and folders apart, and compares as the filesystem does', () => {
    const linux = new PathGrants('linux')
    linux.grantFolder('/home/u/Out/')
    linux.grantSavePath('/home/u/keys.txt')
    expect(linux.isFolder('/home/u/Out')).toBe(true)
    expect(linux.isFolder('/home/u/out')).toBe(false)
    expect(linux.isFolder('/home/u/Out/inner')).toBe(false)
    expect(linux.isSavePath('/home/u/keys.txt')).toBe(true)
    expect(linux.isFolder('/home/u/keys.txt')).toBe(false)
    expect(linux.isSavePath('/home/u/Out')).toBe(false)
    expect(linux.same('/home/u/Out', '/home/u/Out/')).toBe(true)
    expect(linux.same('', '')).toBe(false)

    if (process.platform === 'linux') return
    const windows = new PathGrants('win32')
    windows.grantFolder('C:\\Users\\U\\Out')
    expect(windows.isFolder('c:\\users\\u\\out')).toBe(true)
  })
})
