import { useEffect, useMemo, useRef } from 'react'
import { MessageRow, useRowContext } from './MessageRow'
import { isGrouped } from './MessageList'
import { IconButton } from './Icon'
import { Composer } from './Composer'
import { useChat, usePref, useStore } from '../state/hooks'
import { accountOfBuffer, RouteAccount } from '../lib/route'
import type { ChatMessage } from '../state/store'
import { applyRemoved, type RemovedMessages } from '../lib/moderation'

/**
 * A thread, beside the room it belongs to.
 *
 * A side panel rather than its own buffer, because a thread is not a place
 * you go - it is an aside inside a conversation you are already reading, and
 * putting it in the buffer list would fill that list with fragments that
 * appear and go quiet. Element makes the same call, and somebody moving
 * between the two clients should not have to learn two shapes.
 *
 * What it shows is merged from two places: what the server said the thread
 * contains, and anything that has arrived in the room since. The second is
 * what makes a live thread move without re-asking.
 */
export function ThreadPanel(): JSX.Element | null {
  const thread = useChat((s) => s.openThread)
  const messagesByBuffer = useChat((s) => s.messagesByBuffer)
  // The same two settings the room itself reads (display.*): this panel used
  // to ask for `ui.*`, which nothing writes, so it ignored both.
  const [comfy] = usePref<'classic' | 'comfy' | 'bubbles'>('display.messageMode', 'comfy')
  const [relativeTimestamps] = usePref<boolean>('display.relativeTimestamps', false)
  const [removedMode] = usePref<RemovedMessages>('kick.removedMessages', 'strike')
  const store = useStore()
  // Before the early return below, as every hook here has to be.
  const shared = useRowContext(thread?.bufferId ?? '')
  // From the account, as the room does, not by splitting its id.
  const service = thread ? store.accountFor(thread.bufferId)?.service : undefined
  const body = useRef<HTMLDivElement>(null)

  const messages = useMemo((): ChatMessage[] => {
    if (!thread) return []
    const live = (messagesByBuffer[thread.bufferId] || []).filter(
      (m) => m.id === thread.rootId || (m.replyTo?.thread && m.replyTo.id === thread.rootId) || m.replyTo?.threadRoot === thread.rootId
    )
    // By id, so a message that is both fetched and live appears once. The
    // live copy wins: it is the one carrying edits and reactions that have
    // happened since the fetch.
    const byId = new Map<string, ChatMessage>()
    for (const m of [...thread.messages, ...live]) byId.set(m.id, m)
    return applyRemoved([...byId.values()].sort((a, b) => a.ts - b.ts), removedMode)
  }, [thread, messagesByBuffer, removedMode])

  // Opened on, and following, the newest reply: a thread is read from its end.
  const count = messages.length
  useEffect(() => {
    const el = body.current
    if (el) el.scrollTop = el.scrollHeight
  }, [thread?.rootId, count])

  // Not counting the message it grew from - which is not always here: a thread can outlive the scrollback
  // its first message was in, and then every message shown is a reply.
  const replyCount = messages.filter((m) => m.id !== thread?.rootId).length

  if (!thread) return null
  const root = messages.find((m) => m.id === thread.rootId)
  const people = new Set(messages.map((m) => m.senderId || m.from)).size
  // Only where the log has it on the page to go to.
  const inLog = (messagesByBuffer[thread.bufferId] || []).some((m) => m.id === thread.rootId)

  return (
    <RouteAccount.Provider value={accountOfBuffer(thread.bufferId)}>
    <div className="thread-pane">
      <div className="thread-header">
        <span className="thread-heading">
          <span className="thread-title ellipsis">Thread</span>
          {/* What it hangs from and who is in it: the first line of the message it grew out of, and how
              many people have spoken (#339). */}
          <span className="small muted ellipsis">
            {[
              // The counts first: they are short, and the line is cut at its end.
              replyCount === 1 ? '1 reply' : `${replyCount} replies`,
              people > 1 ? `${people} people` : '',
              root?.body ? root.body.split('\n')[0].slice(0, 80) : ''
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {root && inLog && (
          <IconButton
            name="arrow_outward"
            title="Go to the message this hangs from"
            onClick={() => store.setJumpTarget(root.id)}
          />
        )}
        <IconButton name="close" title="Close thread" onClick={() => store.closeThreadPanel()} />
      </div>

      <div className="thread-body" ref={body}>
        {messages.map((msg, i) => (
          <MessageRow
            key={msg.id}
            message={msg}
            bufferId={thread.bufferId}
            service={service}
            // One author's run reads as one, as it does in the room - but the
            // thread's first message stands on its own.
            grouped={comfy !== 'classic' && i > 1 && isGrouped(messages, i)}
            mode={comfy === 'bubbles' ? 'comfy' : comfy}
            lastInRun={i === messages.length - 1}
            relativeTimestamps={relativeTimestamps}
            mediaAutoplay={false}
            mediaLoop={false}
            contentSniffing={false}
            inThread
            shared={shared}
          />
        ))}
        {thread.loading && messages.length === 0 && (
          <div className="muted small thread-empty">Reading the thread…</div>
        )}
        {!thread.loading && messages.length === 0 && (
          <div className="muted small thread-empty">
            This thread is not in local history and the server did not return it.
          </div>
        )}
      </div>

      {/* The room's own box, answering the thread: emoji, names, files and
          formatting all work here. Typing in it answers the thread, and the
          room's box still answers the room - which is the whole reason
          somebody opens one of these. */}
      <Composer thread />
    </div>
    </RouteAccount.Provider>
  )
}
