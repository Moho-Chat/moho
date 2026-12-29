import fsp from 'node:fs/promises'
import path from 'node:path'
import { extensionOf, looksExecutable, opensUnasked } from '../shared/filenames'
import { quoted, type Question } from './ask'

/**
 * Opening a file that came from a conversation (C6).
 *
 * The system opens a file with whatever its name says it is, and for some names that means running it. So main opens
 * by itself only the kinds that are looked at or listened to, and asks about the rest, naming the file. It judges the
 * file a link leads to as well as the name in the list.
 */
export interface OpenRow {
  path?: string | null
  kind?: string
}

/** What moho writes itself when a conversation is exported. */
const EXPORTED: ReadonlySet<string> = new Set(['html', 'json', 'txt', 'csv', 'md'])

export const SHOW = 0
export const OPEN = 1

/** What to ask before opening a file; null when it may simply be opened. `real` is where the path leads. */
export function openQuestion(file: string, real: string, exported: boolean): Question | null {
  const names = [path.basename(file), path.basename(real)]
  if (names.every(opensUnasked)) return null
  if (exported && file === real && EXPORTED.has(extensionOf(names[0]))) return null
  const program = names.some(looksExecutable)
  const kind = extensionOf(names[1])
  return {
    message: program ? 'This file can run as a program. Open it?' : 'Open this file?',
    detail: [
      `Name: ${quoted(names[0], 120)}`,
      ...(names[1] !== names[0] ? [`Leads to: ${quoted(names[1], 120)}`] : []),
      `Type: ${kind ? `.${quoted(kind, 20)}` : 'not said by its name'}`,
      '',
      program
        ? 'Opening it runs it, with everything you can do on this computer. Open it only if you expected it and trust who sent it.'
        : 'moho opens pictures, video, sound and plain text by itself. Files of other kinds can do more than show something. Open it only if you expected it.'
    ].join('\n'),
    buttons: ['Show in folder', 'Open anyway', 'Cancel'],
    safe: SHOW,
    cancel: 2
  }
}

/** Where a path leads, or null when that is not a file (or, for an export, a file or folder). */
export async function realFile(file: string, exported: boolean): Promise<string | null> {
  const real = await fsp.realpath(file)
  const stat = await fsp.stat(real)
  return stat.isFile() || (exported && stat.isDirectory()) ? real : null
}
