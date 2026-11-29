import path from 'node:path'

/**
 * Whether a path names a file on another machine. Windows reads anything that starts with two separators as a
 * network path - `\\host\share`, `//host/share`, `\\?\UNC\...`, `\\.\...` - and only asking about one (realpath,
 * stat, exists) makes it connect over SMB or WebDAV and offer the person's NetNTLM hash and address to whoever runs
 * the server (#345). A path like that never names anything the window may draw or save, so it is refused before the
 * disk is asked anything. Checked on what was asked for and on what it resolves to: `path.resolve` on Windows turns
 * `/\host\share` into `\\host\share`. Exported for tests.
 */
export function isRemotePath(target: string): boolean {
  const twoSeparators = (p: string): boolean => /^[\\/]{2}/.test(p)
  if (twoSeparators(target)) return true
  try {
    return twoSeparators(path.resolve(target)) || twoSeparators(path.win32.resolve(target))
  } catch {
    return true
  }
}

/**
 * Whether a URL names a file on another machine: `file://host/share/...`, which Chromium on Windows opens as
 * `\\host\share\...` over SMB. The window's page is itself a file:// page, so `<img src="//host/x.png">` - or any
 * other relative-to-scheme link a message got into the page - is exactly this, and is cancelled before it is made
 * (#345). `localhost` is this machine. Exported for tests.
 */
export function isRemoteFileUrl(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'file:') return false
  if (parsed.hostname !== '' && parsed.hostname.toLowerCase() !== 'localhost') return true
  // file:////host/share and file:///\\host\share keep the host in the path instead.
  return isRemotePath(decodeURIComponent(parsed.pathname))
}
