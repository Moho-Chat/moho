import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { log } from './log'

/**
 * Windows' own note that a file came from somewhere else (D4).
 *
 * Browsers put it on what they save, and Windows acts on it: SmartScreen looks
 * at a program before it runs, Office opens a document closed. A file without
 * it is treated as one the person made. So every file from a conversation gets
 * it, as a stream beside the content that Explorer copies along.
 *
 * Only the zone is said. The format has room for the address a file came from,
 * and that would leave a private link readable next to the file.
 */
const INTERNET = '[ZoneTransfer]\r\nZoneId=3\r\n'

const streamOf = (file: string): string => `${file}:Zone.Identifier`

/** Marks a file, on Windows. A disk that cannot hold the mark (FAT, some shares) is said in the log and is no error. */
export async function markFromInternet(file: string, platform: NodeJS.Platform = process.platform): Promise<boolean> {
  if (platform !== 'win32') return false
  try {
    await fsp.writeFile(streamOf(file), INTERNET)
    return true
  } catch (e) {
    log.warn(`downloads: could not mark a file as coming from the internet: ${(e as NodeJS.ErrnoException).code ?? 'unknown'}`)
    return false
  }
}

/** Marks a file that has no mark. One that is there is left: it may say more, or be the person's own decision. */
export async function markIfUnmarked(file: string, platform: NodeJS.Platform = process.platform): Promise<void> {
  if (platform !== 'win32') return
  try {
    await fsp.access(streamOf(file))
  } catch {
    await markFromInternet(file, platform)
  }
}

/**
 * Writes a file from a conversation to where it goes. On Windows it is written
 * under another name and marked before it gets its own, so that there is no
 * moment in which it can be opened unmarked.
 */
export async function placeFromInternet(target: string, write: (file: string) => Promise<void>, platform: NodeJS.Platform = process.platform): Promise<void> {
  if (platform !== 'win32') return write(target)
  const beside = path.join(path.dirname(target), `~moho-${crypto.randomBytes(6).toString('hex')}.tmp`)
  try {
    await write(beside)
    await markFromInternet(beside, platform)
    await fsp.rename(beside, target)
  } catch (e) {
    await fsp.rm(beside, { force: true }).catch(() => {})
    throw e
  }
}
