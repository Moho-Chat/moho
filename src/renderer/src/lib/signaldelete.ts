/** How long after it was sent Signal takes a message back from everyone (Note to Self is not held to it). */
const DELETABLE_FOR_MS = 24 * 60 * 60 * 1000

/**
 * Whether deleting one of this account's own Signal messages can only take it from this computer.
 *
 * `remoteId` is the conversation's: Note to Self is the one with whoever wrote the message.
 */
export function signalDeletesHereOnly(message: { id: string }, remoteId: string | null | undefined, now: number): boolean {
  // "<sent>-<author>": the time Signal knows the message by, which the daemon goes by too.
  const [, sent, author] = /^(\d+)-(.+)$/.exec(message.id) ?? []
  if (!sent || remoteId === `p:${author}`) return false
  return now - Number(sent) > DELETABLE_FOR_MS
}
