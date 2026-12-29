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
