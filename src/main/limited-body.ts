/**
 * An answer's body, collected as it arrives and no further than a limit.
 *
 * How long a body is, is up to whoever sends it, and one with no end would
 * take the whole process with it. So it is counted before it is kept.
 */

/** What is taken when whoever asks names no limit: an older daemon. */
export const USUAL_LIMIT = 256 * 1024 * 1024

export class LimitedBody {
  readonly most: number
  /** It went past the limit, and what was kept of it is gone. */
  over = false
  private chunks: Buffer[] = []
  private size = 0

  constructor(most?: unknown) {
    this.most = typeof most === 'number' && Number.isFinite(most) && most >= 0 ? Math.min(most, USUAL_LIMIT) : USUAL_LIMIT
  }

  /** Whether an answer that says it is this long is worth reading. One that says nothing is. */
  allows(contentLength: string | string[] | undefined): boolean {
    const said = Number(Array.isArray(contentLength) ? contentLength[0] : contentLength)
    if (!(said > this.most)) return true
    this.over = true
    return false
  }

  /** Keeps a piece, or says it was one too many. */
  add(piece: Buffer): boolean {
    if (this.over) return false
    this.size += piece.length
    if (this.size > this.most) {
      this.over = true
      this.chunks = []
      return false
    }
    this.chunks.push(Buffer.from(piece))
    return true
  }

  whole(): Buffer {
    return Buffer.concat(this.chunks)
  }
}
