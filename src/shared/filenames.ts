/**
 * Names that came from somebody else: read as they are, and told apart by what opening the file would do.
 */

/**
 * Characters that change how a name reads without being seen: the ones that turn the direction of the text around, so
 * that `photo<U+202E>gpj.cpl` is drawn as `photolpc.jpg`, the ones with no width, control characters, and the odd
 * spaces and fillers that look like nothing. Not the two joiners (U+200C, U+200D): Persian, Hindi and family emoji are
 * written with them, and they move nothing.
 */
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0d\ufeff\uffa0\ufff9-\ufffb]|\u{e0001}|[\u{e0020}-\u{e007f}]/gu

/** A name with such characters written out, for showing to somebody who is deciding something about the file. */
export function visibleName(name: string): string {
  return name.replace(UNSEEN, (c) => `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`)
}

/** A name without them, for a file about to be written. */
export function plainName(name: string): string {
  return name.replace(UNSEEN, '')
}

/** The last part of a name after a dot, in small letters; empty when it has none. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/**
 * Kinds that are only ever looked at or listened to, so a click may open them. Short on purpose, and a kind is added
 * only when no common program does something more with it: not SVG or PDF (they carry script), not playlists or
 * Windows Media (they fetch what they name), not archives or disk images (they bring other files with them).
 */
const INERT: ReadonlySet<string> = new Set([
  ...['png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff'],
  ...['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'mpg', 'mpeg', '3gp'],
  ...['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wav'],
  'txt'
])

/**
 * Whether a file of this name may be opened without asking. No for a name that may not mean what it seems to: one
 * with characters that are not seen, one Windows would cut short (a dot or space at the end), one with a colon in it
 * (there, a stream inside another file).
 */
export function opensUnasked(name: string): boolean {
  if (name !== plainName(name) || /[. ]$/.test(name) || name.includes(':')) return false
  return INERT.has(extensionOf(name))
}

/** Kinds that run something, or bring something that runs, on one system or another. Only for saying so. */
const PROGRAMS: ReadonlySet<string> = new Set([
  // Windows
  ...['exe', 'scr', 'com', 'pif', 'bat', 'cmd', 'msi', 'msp', 'mst', 'msix', 'msixbundle', 'appx', 'appxbundle', 'appinstaller', 'cpl', 'dll', 'sys', 'ocx'],
  ...['ps1', 'psm1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'sct', 'hta', 'lnk', 'url', 'scf', 'library-ms', 'search-ms', 'settingcontent-ms'],
  ...['chm', 'hlp', 'msc', 'reg', 'inf', 'gadget', 'application', 'xll', 'xbap', 'rdp', 'wsb', 'diagcab', 'iso', 'img', 'vhd', 'vhdx'],
  // Office files that carry macros
  ...['docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'pptm', 'potm', 'ppam', 'ppsm', 'sldm'],
  // Anywhere
  ...['jar', 'jnlp', 'py', 'pyw', 'pl', 'rb'],
  // macOS and Linux
  ...['app', 'dmg', 'pkg', 'mpkg', 'command', 'workflow', 'scpt', 'terminal', 'sh', 'bash', 'zsh', 'run', 'bin', 'deb', 'rpm', 'apk', 'appimage', 'desktop', 'flatpakref', 'snap']
])

/**
 * Whether opening this would run it rather than show it.
 *
 * By the extension, and as reliable as one: it catches somebody being handed a program they were not expecting. What
 * may be opened without asking is `opensUnasked`, never the other side of this list.
 */
export function looksExecutable(name: string): boolean {
  return PROGRAMS.has(extensionOf(plainName(name).replace(/[. ]+$/, '')))
}
