import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon, IconButton } from './Icon'
import { AddToConversation } from './AddToConversation'
import { DiscordInvite } from './DiscordInvite'
import { RoomSettings } from './RoomSettings'
import { SignalGroupSettings } from './SignalGroupSettings'
import { TelegramChatSettings } from './TelegramChatSettings'
import { TelegramSecretTools } from './TelegramSecretTools'
import { TelegramVoiceChat } from './TelegramVoiceChat'
import { TelegramCallButtons } from './TelegramCall'
import { RocketChatCallButtons } from './RocketChatCallButtons'
import { HeaderPopover } from './HeaderPopover'
import { SearchPane } from './SearchPane'
import { MattermostTools } from './MattermostTools'
import { MattermostSettings } from './MattermostSettings'
import { SlackSettings } from './SlackSettings'
import { SlackTools } from './SlackTools'
import { GoogleChatSpaceSettings } from './GoogleChatSpaceSettings'
import { useChat, useStore } from '../state/hooks'
import { classes, formatFullTime } from '../lib/util'
import { shortCount } from '../lib/streamplayer'
import { hasQuery, parseSearch, suggestions } from '../lib/searchfilters'
import type { BufferEntry, LiveCard } from '../state/store'
import type { Message } from '../../../shared/wire'

/** What the homeserver answered, alongside this window's own results. */
/** One thread or forum post, as the daemon lists it. */
interface DiscordThread {
  id: string
  name: string
  archived?: boolean
  messageCount?: number
}

/** Today, as a `date` field spells it - local, not UTC. */
function today(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** What Discord's own search hands back. */
interface DiscordSearch {
  results: Message[]
  total: number
  /** The server is still being indexed, so an empty answer means "not yet". */
  indexing: boolean
  channelNames: Record<string, string>
}

interface MatrixSearch {
  results: Message[]
  /** Names for the rooms hits came from, so a cross-room result reads. */
  roomNames: Record<string, string>
  count: number
  /** The room searched is encrypted, so the server could not read it. */
  encrypted?: boolean
}

/**
 * Asking somebody into a Matrix room.
 *
 * A field rather than a picker, because a Matrix address names a person
 * globally - there is no roster to choose from and nobody to look up first.
 * Offered on every Matrix room rather than gated on permission: the server
 * decides, and it says so plainly enough that guessing here would only mean
 * hiding the action from somebody who could have used it.
 */
function InviteToRoom({ buffer }: { buffer: BufferEntry }): JSX.Element {
  const store = useStore()
  const [open, setOpen] = useState(false)
  const [who, setWho] = useState('')
  const [busy, setBusy] = useState(false)
  const button = useRef<HTMLSpanElement>(null)

  const invite = (): void => {
    const userId = who.trim()
    if (!userId) return
    setBusy(true)
    void window.moho
      .rpc('inviteMatrixMember', { accountId: buffer.accountId, bufferId: buffer.id, userId })
      .then(() => {
        store.toast('info', `Invited ${userId}`)
        setWho('')
        setOpen(false)
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <span ref={button} className="header-anchor">
        <IconButton
          name="person_add"
          title="Invite somebody to this room"
          onClick={() => setOpen(!open)}
        />
      </span>
      {open && (
        <HeaderPopover anchor={button.current} width={320} onClose={() => setOpen(false)}>
          <div className="popover-field">
            <Icon name="person_add" size={16} />
            <input
              autoFocus
              type="text"
              value={who}
              placeholder="@someone:server"
              disabled={busy}
              onChange={(e) => setWho(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false)
                if (e.key === 'Enter') invite()
              }}
            />
          </div>
        </HeaderPopover>
      )}
    </>
  )
}

/**
 * The polls or predictions this conversation has already been through.
 *
 * Kept by the daemon rather than by the window, so the list survives a
 * restart: what was voted on last night is a question asked after one more
 * often than before one. Picking a row puts it back over the chat to be read
 * rather than answered.
 */
function CardHistory({
  buffer,
  kind,
  icon,
  label
}: {
  buffer: BufferEntry
  kind: 'poll' | 'prediction'
  icon: string
  label: string
}): JSX.Element {
  const store = useStore()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<LiveCard[] | null>(null)
  const button = useRef<HTMLSpanElement>(null)

  const show = (): void => {
    if (open) {
      setOpen(false)
      return
    }
    setOpen(true)
    setRows(null)
    void store.listPolls(buffer.id, kind).then(setRows)
  }

  return (
    <>
      <span ref={button} className="header-anchor">
        <IconButton name={icon} title={label} className={open ? 'active' : undefined} onClick={show} />
      </span>
      {open && (
        <HeaderPopover anchor={button.current} width={360} onClose={() => setOpen(false)}>
          <div className="small muted">{label}</div>
          {rows === null && <div className="small muted">Looking…</div>}
          {rows?.length === 0 && (
            <div className="small muted">
              {kind === 'poll' ? 'No polls here yet.' : 'No predictions here yet.'}
            </div>
          )}
          {rows?.map((card) => (
            <button
              key={card.id}
              type="button"
              className="history-row"
              onClick={() => {
                store.reviewPoll(card)
                setOpen(false)
              }}
            >
              <span className="ellipsis">{card.title}</span>
              <span className="small muted">
                {card.ts ? new Date(card.ts * 1000).toLocaleDateString() : ''} · {winning(card)}
              </span>
            </button>
          ))}
        </HeaderPopover>
      )}
    </>
  )
}

/** Whichever answer came out ahead, for the one line a history row gets. */
function winning(card: LiveCard): string {
  const best = [...card.options].sort((a, b) => b.votes - a.votes)[0]
  return best ? `${best.label} (${best.votes})` : 'no answers'
}

/**
 * Which conversations a room has going on beside the main one.
 *
 * Asked of the server rather than assembled from scrollback: a thread whose
 * root has scrolled past is unreachable otherwise, and that is exactly the
 * thread somebody is looking for - the one they were part of yesterday.
 */
function ThreadList({ buffer }: { buffer: BufferEntry }): JSX.Element {
  const store = useStore()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<ThreadSummary[] | null>(null)
  const button = useRef<HTMLSpanElement>(null)

  const show = (): void => {
    if (open) {
      setOpen(false)
      return
    }
    setOpen(true)
    setRows(null)
    void window.moho
      .rpc<{ threads: ThreadSummary[] }>('listMatrixThreads', { bufferId: buffer.id, limit: 25 })
      .then((answer) => setRows(answer.threads))
      .catch((e: Error) => {
        store.toast('error', e.message)
        setRows([])
      })
  }

  return (
    <>
      <span ref={button} className="header-anchor">
        <IconButton
          name="forum"
          title="Threads in this room"
          className={open ? 'active' : undefined}
          onClick={show}
        />
      </span>
      {open && (
        <HeaderPopover anchor={button.current} width={400} onClose={() => setOpen(false)}>
          <div className="small muted">Threads, most recent first</div>
          {rows === null && <div className="small muted">Looking…</div>}
          {rows?.length === 0 && <div className="small muted">No threads in this room yet.</div>}
          {rows?.map((thread) => (
            <button
              key={thread.rootId}
              type="button"
              className="history-row"
              onClick={() => {
                void store.openThreadPanel(buffer.id, thread.rootId)
                setOpen(false)
              }}
            >
              <span className="small">
                <span className="search-result-from">{thread.from}</span>{' '}
                <span className="muted">
                  {thread.replies} {thread.replies === 1 ? 'reply' : 'replies'}
                  {/* Said because it is the difference between a thread that
                      happened and one you are in. */}
                  {thread.joined ? ' · you replied' : ''}
                </span>
              </span>
              <span className="small ellipsis">{thread.body}</span>
              {thread.lastBody && (
                <span className="small muted ellipsis">
                  {thread.lastFrom}: {thread.lastBody}
                </span>
              )}
            </button>
          ))}
        </HeaderPopover>
      )}
    </>
  )
}

/** One thread as the room's own list describes it. */
interface ThreadSummary {
  rootId: string
  from: string
  body: string
  ts: number
  replies: number
  joined: boolean
  lastFrom?: string | null
  lastBody?: string | null
  lastTs?: number | null
}

/**
 * The threads a Discord channel is holding, and the posts in a forum.
 *
 * Asked for when the button is pressed rather than kept: a guild can be
 * holding hundreds, and which of them somebody wants is a question they are
 * about to answer by pressing this.
 *
 * Opening one joins it, because Discord will not send a thread's messages to
 * somebody who is not in it - which is also how reading one works in its own
 * client, and is why this is a call rather than a lookup.
 */
function DiscordThreads({ buffer }: { buffer: BufferEntry }): JSX.Element {
  const store = useStore()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<DiscordThread[] | null>(null)
  const button = useRef<HTMLSpanElement>(null)

  const show = (): void => {
    if (open) {
      setOpen(false)
      return
    }
    setOpen(true)
    setRows(null)
    void window.moho
      .rpc<{ threads: DiscordThread[] }>('listDiscordThreads', { bufferId: buffer.id })
      .then((answer) => setRows(answer.threads))
      .catch((e: Error) => {
        store.toast('error', e.message)
        setRows([])
      })
  }

  return (
    <>
      <span ref={button} className="header-anchor">
        <IconButton
          name="forum"
          title="Threads here"
          className={open ? 'active' : undefined}
          onClick={show}
        />
      </span>
      {open && (
        <HeaderPopover anchor={button.current} width={400} onClose={() => setOpen(false)}>
          <div className="small muted">Threads and posts</div>
          {rows === null && <div className="small muted">Looking…</div>}
          {rows?.length === 0 && <div className="small muted">Nothing here yet.</div>}
          {rows?.map((thread) => (
            <button
              key={thread.id}
              type="button"
              className="history-row"
              onClick={() => {
                setOpen(false)
                void window.moho
                  .rpc<{ bufferId: string }>('openDiscordThread', {
                    bufferId: buffer.id,
                    threadId: thread.id
                  })
                  .then((answer) => store.selectBuffer(answer.bufferId))
                  .catch((e: Error) => store.toast('error', e.message))
              }}
            >
              <span className="ellipsis">{thread.name}</span>
              <span className="small muted">
                {thread.messageCount ? `${thread.messageCount} messages` : 'no replies'}
                {/* Said plainly, because an archived thread reads as a dead
                    one until you open it - and opening it brings it back. */}
                {thread.archived ? ' · archived' : ''}
              </span>
            </button>
          ))}
        </HeaderPopover>
      )}
    </>
  )
}

/**
 * What a room has told everyone to read first.
 *
 * A panel rather than a banner: rooms pin their rules, their current topic of
 * business and the thing everyone is meant to have read, and any of those can
 * be long. The count on the button is what makes it worth opening.
 */
/** One of the things a room keeps pinned to its wall. */
interface RoomWidget {
  id: string
  kind: string
  name: string
  url: string
  creator: string
  openable: boolean
}

/**
 * What a room has hung on its wall: a jitsi, an etherpad, a whiteboard, a
 * dashboard somebody wrote.
 *
 * Listed, not drawn. A widget is somebody else's web page, and this client's
 * whole posture is that content from a room never reaches a renderer that can
 * navigate - so it opens in a browser, where somebody else's page belongs.
 * A room that keeps one used to show nothing of it at all, which made the room
 * look emptier here than it is.
 */
function RoomWidgets({ buffer }: { buffer: BufferEntry }): JSX.Element | null {
  const store = useStore()
  const known = useChat((s) => s.matrixWidgets)[buffer.id]
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<RoomWidget[] | null>(null)
  const button = useRef<HTMLSpanElement>(null)

  const show = (): void => {
    if (open) {
      setOpen(false)
      return
    }
    setOpen(true)
    setRows(null)
    void window.moho
      .rpc<RoomWidget[]>('listMatrixWidgets', { bufferId: buffer.id })
      .then(setRows)
      .catch((e: Error) => {
        store.toast('error', e.message)
        setRows([])
      })
  }

  // A room with nothing on its wall gets no button. Unlike pins, the answer is
  // always known - widgets are room state and arrive with the room - so there
  // is no "ask and find out" case to leave the button open for.
  const count = known?.length ?? 0
  if (count === 0) return null

  return (
    <>
      <span ref={button} className="header-anchor">
        <IconButton
          name="widgets"
          title={`${count} ${count === 1 ? 'widget' : 'widgets'} in this room`}
          className={open ? 'active' : undefined}
          onClick={show}
        />
      </span>
      {open && (
        <HeaderPopover anchor={button.current} width={360} onClose={() => setOpen(false)}>
          <div className="small muted">On this room&apos;s wall</div>
          {rows === null && <div className="small muted">Looking…</div>}
          {rows?.length === 0 && <div className="small muted">Nothing here.</div>}
          {rows?.map((widget) => (
            <div key={widget.id} className="pinned-row">
              <div className="setting-text">
                <div className="ellipsis">{widget.name}</div>
                <div className="small muted ellipsis">
                  {widget.creator ? `${widget.kind} — added by ${widget.creator}` : widget.kind}
                </div>
              </div>
              {/* Not openable means the url still carries a variable only an
                  integration manager can fill, and this client has none.
                  Saying so beats offering a link that 404s. */}
              {widget.openable ? (
                <IconButton
                  name="open_in_new"
                  title="Open in your browser"
                  onClick={() => void window.moho.openExternal(widget.url)}
                />
              ) : (
                <span className="small muted" title={widget.url}>
                  needs an integration manager
                </span>
              )}
            </div>
          ))}
        </HeaderPopover>
      )}
    </>
  )
}

function PinnedMessages({ buffer }: { buffer: BufferEntry }): JSX.Element | null {
  const store = useStore()
  const known = useChat((s) => s.pinnedMessages)[buffer.id]
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Message[] | null>(null)
  const button = useRef<HTMLSpanElement>(null)

  const show = (): void => {
    if (open) {
      setOpen(false)
      return
    }
    setOpen(true)
    setRows(null)
    void store
      .loadPins(buffer.id)
      .then((pinned) => setRows(pinned))
      .catch((e: Error) => {
        store.toast('error', e.message)
        setRows([])
      })
  }

  // Nothing pinned is nothing to offer: a button that always opens an empty
  // panel is a button people stop pressing. That test needs the list, though,
  // and only Matrix sends one unasked - a room's pins are part of its state,
  // while Discord's are a question you have to go and ask. So where the
  // answer is not known yet the button is offered, which is what Discord's
  // own client does, and the count appears once something has asked.
  const count = known?.length ?? 0
  if (known && count === 0) return null

  return (
    <>
      <span ref={button} className="header-anchor">
        <IconButton
          name="push_pin"
          title={known ? `${count} pinned ${count === 1 ? 'message' : 'messages'}` : 'Pinned messages'}
          className={open ? 'active' : undefined}
          onClick={show}
        />
        {count > 0 && <span className="header-count">{count > 99 ? '99+' : count}</span>}
      </span>
      {open && (
        <HeaderPopover anchor={button.current} width={400} onClose={() => setOpen(false)}>
          <div className="small muted">Pinned here</div>
          {rows === null && <div className="small muted">Looking…</div>}
          {rows?.length === 0 && <div className="small muted">Nothing is pinned.</div>}
          {rows?.map((message) => (
            /* The row goes to the message; the cross takes the pin off. Both
               here, because this list is where somebody looks when they want
               a pin gone - hunting the message down in the log to reach its
               menu is the long way round to undo one click. */
            <div key={message.id} className="pinned-row">
              <button
                type="button"
                className="history-row"
                onClick={() => {
                  setOpen(false)
                  // Through the same path a search result takes, rather than
                  // straight to the jump: a pin is usually the oldest thing in
                  // the conversation, so it is the least likely message to
                  // already be on screen - and it used to be the one click that
                  // did nothing at all.
                  void store.jumpToMessage(buffer.id, message.id).then((there) => {
                    if (there) store.setJumpTarget(message.id)
                    else store.toast('info', 'That message could not be reached')
                  })
                }}
              >
                <span className="small">
                  <span className="search-result-from">{message.from}</span>{' '}
                  <span className="muted">{message.ts ? formatFullTime(message.ts) : ''}</span>
                </span>
                <span className="small ellipsis">{message.body}</span>
              </button>
              <IconButton
                name="close"
                size={14}
                title="Unpin this"
                onClick={() => {
                  // Taken off the list at once rather than on the next
                  // answer: the service says so a moment later, and a row
                  // that lingers after being dismissed reads as a failure.
                  setRows((current) => (current ?? []).filter((m) => m.id !== message.id))
                  store.setPinned(buffer.id, message.id, false)
                }}
              />
            </div>
          ))}
        </HeaderPopover>
      )}
    </>
  )
}

/**
 * What a channel's restrictions mean, for the ones worth explaining.
 *
 * IRC writes them as letters because that is what its server says; Kick has
 * no such spelling and words them instead, so anything already in words is
 * passed through rather than read a letter at a time - "followers only" is
 * not f, o, l, l, o, w.
 *
 * The letter table is not complete and is not trying to be: every network
 * invents its own, and these are the handful that change whether you can say
 * anything. An unknown letter is shown as itself.
 */
/**
 * A worded list of modes - Kick's and Twitch's "followers only (1 hour), slow
 * mode 5s" - as a chip each: a glyph for which, and the number where it has
 * one. Nothing for mode letters, which are set as they always were.
 */
export function wordedModes(modes: string): { full: string; icon: string; short: string }[] | null {
  if (/^[+-][A-Za-z]/.test(modes) || !/[a-z]{3}/i.test(modes)) return null
  return modes
    .split(/,\s*/)
    .map((full) => full.trim())
    .filter(Boolean)
    .map((full) => {
      const amount = /\(([^)]+)\)/.exec(full)?.[1] ?? /(\d+\s*[a-z]*)\s*$/i.exec(full)?.[1] ?? ''
      const brief = amount
        .replace(/\s*minutes?/, 'm')
        .replace(/\s*hours?/, 'h')
        .replace(/\s*days?/, 'd')
        .replace(/\s*seconds?/, 's')
      if (/follow/i.test(full)) return { full, icon: 'favorite', short: brief || 'Followers' }
      if (/slow/i.test(full)) return { full, icon: 'hourglass_bottom', short: brief || 'Slow' }
      if (/sub/i.test(full)) return { full, icon: 'star', short: brief || 'Subs' }
      if (/emote/i.test(full)) return { full, icon: 'mood', short: 'Emotes' }
      if (/unique|r9k/i.test(full)) return { full, icon: 'fingerprint', short: 'Unique' }
      return { full, icon: 'tune', short: full }
    })
}

function describeModes(modes: string): string {
  if (/[\s]/.test(modes) || !/^\+?[a-z]+$/i.test(modes)) return modes
  const meanings: Record<string, string> = {
    m: 'moderated — only voiced users may speak',
    i: 'invite only',
    t: 'topic locked to operators',
    n: 'no messages from outside the channel',
    s: 'secret — hidden from the channel list',
    k: 'needs a key',
    l: 'has a user limit',
    r: 'registered users only'
  }
  const described = [...modes.replace(/[^a-z]/gi, '')].map((letter) => meanings[letter] ?? letter)
  return described.length ? described.join(', ') : modes
}

/** The strip under the header that holds a narrow header's other tools; App owns it. */
export const HEADER_TRAY_HOST = 'header-tray-host'

/** Below this many pixels the room's tools go behind one button. */
const NARROW_HEADER = 720

/**
 * The call button and search box at the head of a conversation.
 *
 * Both belong to the conversation rather than to the window, which is why they
 * live in the header beside its name instead of in a global toolbar: what they
 * act on is whatever is being read.
 */
export function ConversationTools({ buffer }: { buffer: BufferEntry }): JSX.Element | null {
  const store = useStore()
  const sessions = useChat((s) => s.voiceSessions)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Message[] | null>(null)
  const [searching, setSearching] = useState(false)
  /** Loading backwards towards a search result, which can take a moment. */
  const [jumping, setJumping] = useState(false)
  const [calling, setCalling] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  /** The day somebody asked to read back to, as the date field spells it. */
  const [date, setDate] = useState('')
  const [jumpingToDate, setJumpingToDate] = useState(false)
  /** This room, or every room this account is in. */
  const [scope, setScope] = useState<'room' | 'account'>('room')
  const [roomNames, setRoomNames] = useState<Record<string, string>>({})
  const [encrypted, setEncrypted] = useState(false)
  /** Discord is still building this server's index and has nothing yet. */
  const [indexing, setIndexing] = useState(false)
  /** How many the server found, which is usually far more than it sent. */
  const [total, setTotal] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  /** Whether the header is too narrow for every tool to sit in the row, and whether the rest are showing. */
  const [narrow, setNarrow] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [trayHost, setTrayHost] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const header = box.current?.closest('.main-header')
    if (!header) return
    setTrayHost(document.getElementById(HEADER_TRAY_HOST))
    const measure = (): void => setNarrow(header.clientWidth < NARROW_HEADER)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(header)
    return () => observer.disconnect()
  }, [])
  // Put away when the conversation changes: the strip belongs to the one it was opened on.
  useEffect(() => setMoreOpen(false), [buffer.id])
  const searchButton = useRef<HTMLSpanElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)

  const isDiscord = buffer.accountId.startsWith('discord:')
  // What is still worth offering, given what has been typed so far. Empty
  // once a filter's value is being typed, since the menu has nothing to add
  // to a name half written.
  const filterMenu = suggestions(query)
  const isMatrix = buffer.accountId.startsWith('matrix:')
  // XMPP calls are between two people and use the window's Matrix call engine, which is the window's call vocabulary.
  // XMPP calls: two people, or a group call joined from a room (XEP-0272, held as a mesh the way Matrix's are).
  const isXmppCalls = buffer.accountId.startsWith('xmpp:') && (buffer.kind === 'dm' || buffer.kind === 'channel')
  const isTelegram = buffer.accountId.startsWith('telegram:')
  const isStoat = buffer.accountId.startsWith('stoat:') || buffer.accountId.startsWith('fluxer:')
  const isMattermost = buffer.accountId.startsWith('mattermost:')
  const isSlack = buffer.accountId.startsWith('slack:')
  const isSteam = buffer.accountId.startsWith('steam:')
  const stream = useChat((s) => s.kickStreams)[buffer.id]
  // Whether this window is the one playing this channel. Per window rather
  // than per channel: a popped-out chat is its own window with its own
  // picture, and the one in the main window keeps playing there.
  const watching = useChat((s) => s.watching?.bufferId === buffer.id)
  const matrixCall = useChat((s) => s.activeCall)
  // Slack lets its own apps alone into huddles, not an account connected through a Slack app.
  const slackCalls = useChat((s) => s.slackWorkspaces[buffer.accountId]?.can?.ownApps !== false)
  const signalCall = useChat((s) => s.signalCall)
  const signalCallsAvailable = useChat((s) => s.signalCallsAvailable)
  const signalGroupCall = useChat((s) => s.signalGroupCall)
  const isDm = buffer.kind === 'dm'
  // An account that goes through Tor (or the proxy) takes no calls: a call's audio and video cannot go through Tor, so they would
  // go around it and show the real address. The daemon refuses them as well; here the buttons say so before anybody presses them.
  const routed = useChat((s) => s.tunnelAll || (s.accounts.find((a) => a.id === buffer.accountId)?.useTor ?? false))
  // Only where Google says the call goes on: of a bare meeting link nobody knows whether anybody is still there.
  const googleCall = useChat((s) => !!s.googleChatHuddles[buffer.id]?.stated)
  const callsOff = routed ? 'Calls are off for this account because it goes through Tor: a call would go around Tor and show your real IP address' : null
  // This conversation's call, not merely a call on the same account: one
  // account can only be in one, but the button has to be right about which.
  const inCall = sessions.some((s) => s.bufferId === buffer.id)

  // Searching on every keystroke would query the database for every prefix of
  // a word on the way to typing it; a short pause after typing stops is both
  // cheaper and what the results are actually wanted for.
  useEffect(() => {
    const parsed = parseSearch(query)
    if (!hasQuery(parsed)) {
      setResults(null)
      setRoomNames({})
      setEncrypted(false)
      setIndexing(false)
      setTotal(null)
      return
    }
    const text = parsed.text.trim()
    setSearching(true)
    const timer = setTimeout(() => {
      // Local first, and shown as soon as it answers: this window's own copy
      // is instant and offline, and waiting for a round trip before showing
      // any of it would make every search feel like the network.
      //
      // Filters are Discord's to apply, so a filtered search skips the local
      // pass rather than showing results that ignore half of what was asked.
      const filtered = isDiscord && !!(parsed.from || parsed.in || parsed.has || parsed.mentions || parsed.before || parsed.after)
      void (filtered ? Promise.resolve([] as Message[]) : window.moho.rpc<Message[]>('searchMessages', { bufferId: buffer.id, query: text, limit: 50 }))
        .then((local) => {
          setResults(local)
          if (isDiscord) {
            // The server's own index, which covers every channel in the
            // guild - including the ones this window has never opened.
            return window.moho
              .rpc<DiscordSearch>('searchDiscordMessages', {
                bufferId: buffer.id,
                query: text,
                ...(parsed.from ? { from: parsed.from } : {}),
                ...(parsed.in ? { in: parsed.in } : {}),
                ...(parsed.has ? { has: parsed.has } : {}),
                ...(parsed.mentions ? { mentions: parsed.mentions } : {}),
                ...(parsed.before ? { before: parsed.before } : {}),
                ...(parsed.after ? { after: parsed.after } : {})
              })
              .then((answer) => {
                setRoomNames(answer.channelNames || {})
                setIndexing(!!answer.indexing)
                setTotal(answer.total)
                const seen = new Set(local.map((m) => m.id))
                setResults([...local, ...answer.results.filter((m) => !seen.has(m.id))])
              })
              .catch((e: Error) => {
                // A filter that could not be resolved is the common one here,
                // and it names what went wrong - worth showing rather than
                // leaving a list that quietly ignored it.
                store.toast('error', e.message)
                if (filtered) setResults([])
              })
          }
          if (!isMatrix && !isTelegram && !isStoat && !isMattermost && !isSlack) return
          // Then the server, which has what this client never downloaded
          // - including everything said before this account joined.
          return window.moho
            .rpc<MatrixSearch>(isTelegram ? 'searchTelegramMessages' : isStoat ? 'searchStoatMessages' : isMattermost ? 'searchMattermostMessages' : isSlack ? 'searchSlackMessages' : 'searchMatrixMessages', {
              bufferId: buffer.id,
              query: text,
              scope,
              limit: 25
            })
            .then((answer) => {
              setRoomNames(answer.roomNames || {})
              setEncrypted(!!answer.encrypted)
              const seen = new Set(local.map((m) => m.id))
              setResults([...local, ...answer.results.filter((m) => !seen.has(m.id))])
            })
            .catch((e: Error) => {
              // The local results stand: half an answer beats a toast that
              // replaces one.
              store.toast('error', `The server could not search: ${e.message}`)
            })
        })
        .catch((e: Error) => {
          store.toast('error', `Couldn't search: ${e.message}`)
          setResults([])
        })
        .finally(() => setSearching(false))
    }, 250)
    return () => clearTimeout(timer)
  }, [query, buffer.id, store, isMatrix, isTelegram, isStoat, isMattermost, isSlack, isDiscord, scope])

  // A viewer count that never moves is worse than none, and Kick pushes a
  // stream starting and stopping but never the count. The followed channels
  // are polled as a group by the daemon; this is the one channel on screen,
  // which may not be followed at all, asked about on its own minute.
  const isKick = buffer.accountId.startsWith('kick:')
  const isTwitch = buffer.accountId.startsWith('twitch:')
  const hasStream = isKick || buffer.accountId.startsWith('twitch:')
  useEffect(() => {
    if (!hasStream || buffer.kind !== 'channel') return
    const tick = (): void => {
      void window.moho.rpc('refreshKickStream', { bufferId: buffer.id }).catch(() => {
        // Nothing to say: the header keeps the last count it had, which is
        // what it would show anyway, and a toast every minute is not a fix.
      })
    }
    const timer = setInterval(tick, 60_000)
    return () => clearInterval(timer)
  }, [hasStream, buffer.id, buffer.kind])

  // The column beside the conversation is there for as long as there is something to put in it.
  const hasResults = results !== null
  useEffect(() => {
    store.setSearchPane(hasResults)
    return () => store.setSearchPane(false)
  }, [hasResults, store])

  const rerun = async (): Promise<void> => {
    setSearching(true)
    try {
      setResults(await window.moho.rpc<Message[]>('searchMessages', { bufferId: buffer.id, query: query.trim(), limit: 50 }))
    } catch (e) {
      store.toast('error', `Couldn't search: ${(e as Error).message}`)
    } finally {
      setSearching(false)
    }
  }

  /**
   * Goes to a result, which may not be in this conversation at all.
   *
   * A server search reaches across every room the account is in, so a hit can
   * name a room that is not on screen - the row is only useful if pressing it
   * goes there rather than looking in the wrong log for an id it will never
   * find.
   */
  const jumpToResult = async (message: Message): Promise<void> => {
    if (message.bufferId && message.bufferId !== buffer.id) {
      await store.selectBuffer(message.bufferId)
    }
    await jumpTo(message.id, message.bufferId || buffer.id)
  }

  const jumpTo = async (id: string, inBuffer: string = buffer.id): Promise<void> => {
    const loaded = !!document.querySelector(`[data-msg-id="${CSS.escape(id)}"]`)
    if (!loaded) {
      // Search reads the whole stored conversation while the view holds only
      // the newest part of it. Load backwards until the message is there.
      setJumping(true)
      try {
        if (!(await store.jumpToMessage(inBuffer, id))) {
          store.toast('info', "Couldn't reach that message - it is a long way back")
          return
        }
      } finally {
        setJumping(false)
      }
    }
    // The log does the scrolling. It pins itself to the bottom while you are
    // reading there, and newly loaded rows keep growing as their pictures
    // arrive - so a scroll from out here is undone a moment later by the very
    // mechanism that keeps the tail in view.
    store.setJumpTarget(id)
    setResults(null)
    setSearchOpen(false)
  }

  /**
   * Reads back to a particular day.
   *
   * The server is asked where that day is; everything after that is the path
   * a search result already takes. Forwards from midnight, because a date
   * means "that day" rather than "whatever came before it" - asking backwards
   * lands on the last message of the day before.
   *
   * A day after everything in the room finds nothing forwards, which is the
   * one case worth a second question: asking backwards from it lands on the
   * last thing anybody said, which is the honest answer to "take me to
   * Tuesday" in a room that went quiet in March.
   */
  const jumpToDate = async (day: string): Promise<void> => {
    // Local midnight rather than UTC: somebody picking the 3rd means the 3rd
    // where they are, and a UTC midnight is the 2nd for most of the Americas.
    const midnight = new Date(`${day}T00:00:00`)
    if (Number.isNaN(midnight.getTime())) return
    const ts = Math.floor(midnight.getTime() / 1000)

    setJumpingToDate(true)
    try {
      let found = await window.moho
        .rpc<{ eventId: string }>('matrixEventAtDate', { bufferId: buffer.id, ts, forwards: true })
        .catch(() => null)
      if (!found) {
        found = await window.moho
          .rpc<{ eventId: string }>('matrixEventAtDate', { bufferId: buffer.id, ts, forwards: false })
          .catch(() => null)
      }
      if (!found) {
        store.toast('info', 'Nothing was said in this room around then')
        return
      }
      await jumpTo(found.eventId)
      setDate('')
    } finally {
      setJumpingToDate(false)
    }
  }

  const call = (): void => {
    if (inCall) {
      void store.leaveVoice(buffer.accountId)
      return
    }
    setCalling(true)
    void store.callBuffer(buffer.id).finally(() => setCalling(false))
  }

  return (
    <div className="conversation-tools" ref={box}>
      {/* What the channel itself is set to. Only where there is something to
          say - an unmodded channel has no modes worth a badge - and titled
          with the long form, since the letters are only obvious to people who
          already knew. */}
      {/* What the stream is, for a channel that is one: whether it is on
          air, its title - the part that gives way when the header is tight -
          and how many are watching. What it is a stream *of* is on the
          picture itself (see StreamStage), not repeated here. */}
      {stream && (
        <span
          className={classes('stream-chip', 'small', stream.live && 'live')}
          title={
            stream.live
              ? [stream.title, stream.category, stream.viewers ? `${stream.viewers.toLocaleString()} watching` : null]
                  .filter(Boolean)
                  .join(' · ')
              : 'Not streaming right now'
          }
        >
          <span className={classes('live-pill', !stream.live && 'off')}>{stream.live ? 'LIVE' : 'OFFLINE'}</span>
          {stream.live && stream.title && <span className="stream-chip-title ellipsis">{stream.title}</span>}
          {stream.live && stream.viewers !== null && stream.viewers !== undefined && (
            <span className="stream-viewers">
              <Icon name="person" size={14} fill />
              {shortCount(stream.viewers)}
            </span>
          )}
        </span>
      )}

      {/* What the channel itself is set to. Only where there is something to
          say - an unmodded channel has no modes worth a badge - and titled
          with the long form, since the letters are only obvious to people who
          already knew. A service that words its modes gets a small chip for
          each, a glyph and the one number that matters. */}
      {buffer.channelModes &&
        (wordedModes(buffer.channelModes) ? (
          <span className="mode-chips" title={`This room: ${buffer.channelModes}`}>
            {wordedModes(buffer.channelModes)!.map((m) => (
              <span key={m.full} className="mode-chip small">
                <Icon name={m.icon} size={13} />
                {m.short}
              </span>
            ))}
          </span>
        ) : (
          <span className="channel-modes small letters" title={describeModes(buffer.channelModes)}>
            {buffer.channelModes}
          </span>
        ))}

      {/* Following is the one thing about a Kick channel somebody changes from
          here - subscribing is money and raiding is the broadcaster's own
          gesture, and neither belongs behind a button in a chat client.
          Absent for an account that cannot say, rather than offering to do
          something that would fail. */}
      {stream && stream.following !== null && stream.following !== undefined && (
        <button
          type="button"
          className={classes('button', 'subtle', 'follow-button', stream.following && 'following')}
          title={stream.following ? 'Stop following this channel' : 'Follow this channel'}
          onClick={() => store.setFollowing(buffer.id, !stream.following)}
        >
          <Icon name={stream.following ? 'favorite' : 'favorite_border'} size={15} />
          <span className="follow-button-word">{stream.following ? 'Following' : 'Follow'}</span>
        </button>
      )}

      {/* Watching, offered where the chat is rather than only on the row in
          the list - a popped-out channel has no list to right-click, and the
          window that has the conversation is the one somebody is looking at
          when they decide to watch it.

          The one filled button on the header, and only while the channel is
          on air: a playlist for an offline channel is a signed URL to
          nothing. */}
      {stream && (stream.live || watching) && (
        <button
          type="button"
          className={classes('button', 'watch-button', watching ? 'subtle' : 'primary')}
          title={watching ? 'Stop watching' : 'Watch the stream'}
          onClick={() => (watching ? store.stopWatching() : store.watchStream(buffer.id))}
        >
          <Icon name={watching ? 'stop_circle' : 'play_arrow'} size={16} fill={!watching} />
          {watching ? 'Stop' : 'Watch'}
        </button>
      )}

      {/* Matrix's own calls, which this window makes rather than the daemon:
          two buttons because a video call is a different thing to start, and
          on a service where either is normal the choice belongs on the
          header rather than inside the call. */}
      {(isMatrix || isXmppCalls) && buffer.kind !== 'server' && !matrixCall && (
        <>
          {/* A room's call is between everybody in it and a direct message's
              is between two people, which are different things to start: one
              is joined and the other rings somebody. The room gets the first
              and the DM the second, because that is what each one is. */}
          <IconButton
            name="call"
            title={callsOff ?? (buffer.kind === 'channel' ? 'Start a call in this room' : 'Voice call')}
            disabled={!!callsOff}
            onClick={() =>
              buffer.kind === 'channel'
                ? void store.joinMatrixGroupCall(buffer.id, false)
                : void store.callMatrix(buffer.id, false)
            }
          />
          <IconButton
            name="videocam"
            title={callsOff ?? (buffer.kind === 'channel' ? 'Start a video call in this room' : 'Video call')}
            disabled={!!callsOff}
            onClick={() =>
              buffer.kind === 'channel'
                ? void store.joinMatrixGroupCall(buffer.id, true)
                : void store.callMatrix(buffer.id, true)
            }
          />
        </>
      )}
      {(isMatrix || isXmppCalls) && matrixCall?.bufferId === buffer.id && (
        <IconButton
          name="call_end"
          title="Hang up"
          className="calling"
          onClick={() => store.hangUpMatrixCall()}
        />
      )}

      {/* Signal's calls, run by RingRTC in main: one person at a time, voice or video. */}
      {buffer.accountId.startsWith('signal:') && buffer.remoteId?.startsWith('p:') && signalCallsAvailable && !signalCall && (
        <>
          <IconButton name="call" title={callsOff ?? 'Voice call'} disabled={!!callsOff} onClick={() => void store.startSignalCall(buffer.id, false)} />
          <IconButton name="videocam" title={callsOff ?? 'Video call'} disabled={!!callsOff} onClick={() => void store.startSignalCall(buffer.id, true)} />
        </>
      )}
      {buffer.accountId.startsWith('signal:') && buffer.remoteId?.startsWith('g:') && signalCallsAvailable && !signalCall && !signalGroupCall && (
        <>
          <IconButton name="call" title={callsOff ?? 'Start or join the group call'} disabled={!!callsOff} onClick={() => void store.joinSignalGroupCall(buffer.id, false, true)} />
          <IconButton name="videocam" title={callsOff ?? 'Start or join the group call with video'} disabled={!!callsOff} onClick={() => void store.joinSignalGroupCall(buffer.id, true, true)} />
        </>
      )}
      {signalGroupCall && signalGroupCall.bufferId === buffer.id && (
        <IconButton name="call_end" title="Leave the call" className="calling" onClick={() => store.leaveSignalGroupCall()} />
      )}
      {signalCall && signalCall.bufferId === buffer.id && signalCall.state !== 'ringing' && (
        <IconButton name="call_end" title="Hang up" className="calling" onClick={() => store.hangUpSignalCall()} />
      )}

      {/* Stoat's calls are held on a media server and drawn by the same stage as Matrix's: a direct message, a group or a
          voice room is joined, with the camera as a second choice. */}
      {(((buffer.accountId.startsWith('stoat:') || buffer.accountId.startsWith('fluxer:')) && (buffer.kind === 'dm' || buffer.category === 'Groups' || buffer.nameIcon === 'volume_up')) || (isSlack && slackCalls)) && matrixCall?.bufferId !== buffer.id && !matrixCall && (
        <>
          <IconButton name="call" title={callsOff ?? 'Join the call'} disabled={!!callsOff} onClick={() => void store.joinStoatCall(buffer.id, false)} />
          <IconButton name="videocam" title={callsOff ?? 'Join the call with video'} disabled={!!callsOff} onClick={() => void store.joinStoatCall(buffer.id, true)} />
        </>
      )}
      {(buffer.accountId.startsWith('stoat:') || buffer.accountId.startsWith('fluxer:') || buffer.accountId.startsWith('slack:')) && matrixCall?.bufferId === buffer.id && (
        <IconButton name="call_end" title="Hang up" className="calling" onClick={() => store.hangUpMatrixCall()} />
      )}

      {buffer.accountId.startsWith('telegram:') && isDm && !buffer.remoteId?.startsWith('secret:') && <TelegramCallButtons buffer={buffer} callsOff={callsOff} />}
      {buffer.accountId.startsWith('rocketchat:') && buffer.remoteId && <RocketChatCallButtons buffer={buffer} />}
      {/* A Google Chat direct message or space: joins the call or huddle going on there, else starts one. */}
      {buffer.accountId.startsWith('googlechat:') && (buffer.kind === 'dm' || buffer.kind === 'channel') && !matrixCall && (
        <>
          <IconButton name="call" title={callsOff ?? (googleCall ? 'Join the call' : 'Voice call')} disabled={!!callsOff} onClick={() => void store.startGoogleChatHuddle(buffer.id, false)} />
          <IconButton name="videocam" title={callsOff ?? (googleCall ? 'Join the call with video' : 'Video call')} disabled={!!callsOff} onClick={() => void store.startGoogleChatHuddle(buffer.id, true)} />
        </>
      )}
      {buffer.accountId.startsWith('googlechat:') && matrixCall?.bufferId === buffer.id && (
        <IconButton name="call_end" title="Hang up" className="calling" onClick={() => store.hangUpMatrixCall()} />
      )}

      {(isDiscord || isSteam) && isDm && (
        <IconButton
          name={inCall ? 'call_end' : 'call'}
          title={inCall ? 'Hang up' : (callsOff ?? `Call ${buffer.name}`)}
          className={inCall ? 'calling' : undefined}
          disabled={calling || (!inCall && !!callsOff)}
          onClick={call}
        />
      )}

      {/* What the room keeps and what can be done to it - invites, threads,
          pins, its settings, what it has asked before. In a wide header they
          sit in the row; in a narrow one they go behind one button and are
          laid out in a strip under the header, so the conversation's name
          is not what gives way to them (#339). */}
      {(() => {
        const more = (
          <>
          {/* Beside the call button, for the same reason it is here: it acts on
              the conversation being read rather than on the window. */}
          {(isDiscord && isDm) || (buffer.accountId.startsWith('fluxer:') && (isDm || buffer.category === 'Groups')) ? <AddToConversation buffer={buffer} /> : null}

          {/* A Discord channel is joined with a link rather than by being asked,
              so the invite here is a thing to make and paste rather than a person
              to name. A group message can be invited into as well as a channel,
              which is why this is not gated on kind - the component hides itself
              on the one conversation Discord has no link into, a one-to-one. */}
          {isDiscord && buffer.kind !== 'server' && <DiscordInvite buffer={buffer} />}

          {/* The same job on Matrix, where it needs no picker: a Matrix address
              names somebody whether or not this account has ever met them, so
              there is no friend list to choose from and nothing to look up. */}
          {buffer.accountId.startsWith('matrix:') && <InviteToRoom buffer={buffer} />}

          {isMatrix && buffer.kind !== 'server' && <ThreadList buffer={buffer} />}
          {(isDiscord || buffer.accountId.startsWith('fluxer:')) && buffer.kind === 'channel' && !buffer.forum && <DiscordThreads buffer={buffer} />}
          {(isMatrix || isDiscord || buffer.accountId.startsWith('telegram:') || isStoat || isMattermost || isSlack) && buffer.kind !== 'server' && <PinnedMessages buffer={buffer} />}
          {isMattermost && <MattermostTools buffer={buffer} />}
          {isMattermost && <MattermostSettings buffer={buffer} />}
          {isSlack && (buffer.kind === 'channel' || buffer.kind === 'dm') && <SlackTools buffer={buffer} />}
          {isSlack && (buffer.kind === 'channel' || buffer.kind === 'dm') && <SlackSettings buffer={buffer} />}
          {buffer.accountId.startsWith('googlechat:') && (buffer.kind === 'channel' || buffer.kind === 'dm') && (
            <GoogleChatSpaceSettings buffer={buffer} />
          )}

          {/* Beside the pins, because it is the same kind of fact about a room:
              something the room keeps, rather than something said in it. */}
          {isMatrix && buffer.kind !== 'server' && <RoomWidgets buffer={buffer} />}

          {/* And the room's own settings, next to them for the same reason.
              Only on a room: a direct message has no history for anybody to
              join and read. */}
          {isMatrix && buffer.kind === 'channel' && <RoomSettings buffer={buffer} />}
          {/* Signal's, for a group, and for a conversation with one person the timer its messages disappear by. */}
          {buffer.accountId.startsWith('signal:') && (buffer.kind === 'channel' || buffer.kind === 'dm') && <SignalGroupSettings buffer={buffer} />}
          {/* Telegram's, for a group or channel (a forum topic belongs to its group, whose settings these are). */}
          {buffer.accountId.startsWith('telegram:') && buffer.kind === 'channel' && <TelegramVoiceChat buffer={buffer} />}
          {buffer.accountId.startsWith('telegram:') && buffer.kind === 'channel' && <TelegramChatSettings buffer={buffer} />}
          {buffer.accountId.startsWith('telegram:') && buffer.kind === 'dm' && <TelegramSecretTools buffer={buffer} />}

          {/* What this channel has asked before now. Two buttons rather than one
              list, because a poll and a prediction are different questions -
              which one is worth going back to is not a filter you want to apply
              after opening a list.

              Each appears only where the service has the thing: Matrix rooms
              have polls and no predictions, IRC has neither, and an icon that
              opens an empty list on a service that could never fill it is an
              icon that says the feature is missing rather than absent. */}
          {(isKick || isMatrix || isTwitch || buffer.accountId.startsWith('signal:')) && <CardHistory buffer={buffer} kind="poll" icon="help" label="Past polls" />}
          {(isKick || isTwitch) && <CardHistory buffer={buffer} kind="prediction" icon="casino" label="Past predictions" />}
          </>
        )
        // Only where there is something to put behind it: IRC has none of these.
        const hasMore = buffer.kind !== 'server' && /^(discord|matrix|signal|telegram|stoat|kick|twitch):/.test(buffer.accountId)
        if (!narrow || !hasMore) return more
        return (
          <>
            <IconButton
              name="more_horiz"
              title={moreOpen ? 'Hide the room\'s tools' : 'Threads, pins, settings and more'}
              className={moreOpen ? 'active' : undefined}
              onClick={() => setMoreOpen(!moreOpen)}
            />
            {moreOpen && trayHost && createPortal(<div className="header-tray-items">{more}</div>, trayHost)}
          </>
        )
      })()}

      {/* An icon until it is being used. A box wide enough to type into is
          the single widest thing in this row, and a header that always
          carried one had nothing left to give when the window narrowed. */}
      <span ref={searchButton} className="header-anchor">
        <IconButton
          name="search"
          title={`Search ${buffer.name}`}
          className={searchOpen ? 'active' : undefined}
          onClick={() => setSearchOpen(!searchOpen)}
        />
      </span>

      {searchOpen && (
        <HeaderPopover
          anchor={searchButton.current}
          width={420}
          className="search-popover"
          onClose={() => setSearchOpen(false)}
        >
          <div className="popover-field">
            <Icon name="search" size={16} />
            <input
              autoFocus
              ref={searchInput}
              type="search"
              value={query}
              placeholder={`Search ${buffer.name}`}
              onChange={(e) => setQuery(e.target.value)}
              // Coming back to a box that still holds a query should show
              // what it found rather than needing the text changed first.
              onFocus={() => query.trim() && !results && void rerun()}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return
                if (query) {
                  setQuery('')
                  setResults(null)
                } else {
                  setSearchOpen(false)
                }
              }}
            />
          </div>

          {/* The filters, written into the box rather than applied from the
              menu. Discord's own search works this way and its users type
              `from:` from memory; this is for everybody else, and it teaches
              the words by leaving them in the box.

              Only where a server will honour them: local search matches text
              and nothing else, so offering "has: file" on IRC would be
              offering a filter that quietly does nothing. */}
          {isDiscord && filterMenu.length > 0 && (
            <div className="search-filters">
              <div className="small muted">Filters</div>
              {filterMenu.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className="search-filter"
                  onClick={() => {
                    // Replaces the half-typed name rather than appending to
                    // it, so picking "from" after typing "fr" does not leave
                    // "fr from:".
                    const words = query.split(/\s+/)
                    words[words.length - 1] = `${f.key}:`
                    setQuery(words.join(' '))
                    searchInput.current?.focus()
                  }}
                >
                  <Icon name={f.icon} size={16} />
                  <span className="search-filter-text">
                    <span>{f.label}</span>
                    <span className="small muted">{f.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Where to look. Only on Matrix, because it is the only protocol
              here whose server will answer the question - and the room is
              often exactly what somebody searching has forgotten. */}
          {(isMatrix || isTelegram || isMattermost || isSlack) && (
            <div className="search-scope small">
              <button
                type="button"
                className={classes('link-button', scope === 'room' && 'active')}
                onClick={() => setScope('room')}
              >
                This room
              </button>
              <button
                type="button"
                className={classes('link-button', scope === 'account' && 'active')}
                onClick={() => setScope('account')}
              >
                Everywhere
              </button>
            </div>
          )}

          {/* Reading back to a particular day, which until now meant
              scrolling to it. Beside the search because it answers the same
              question - "where was that" - and because an encrypted room
              cannot be searched at all, which leaves the date as the only
              way back into it.

              Matrix only: it is the one protocol here whose server will say
              where in a room a given day is. */}
          {isMatrix && (
            <div className="search-date">
              <label className="small muted" htmlFor="jump-date">
                Or jump to a date
              </label>
              <div className="popover-field">
                <Icon name="calendar_month" size={16} />
                <input
                  id="jump-date"
                  type="date"
                  value={date}
                  // Nothing was said in this room tomorrow.
                  max={today()}
                  disabled={jumpingToDate}
                  onChange={(e) => {
                    setDate(e.target.value)
                    if (e.target.value) void jumpToDate(e.target.value)
                  }}
                />
              </div>
            </div>
          )}

          {/* Why an encrypted room finds only what this window already had:
              the server holds ciphertext and cannot read it. Element says the
              same thing, and silence here reads as a broken search. */}
          {isMatrix && encrypted && results && (
            <div className="small muted">
              This room is encrypted, so the server cannot search it - these are from what this
              window has downloaded.
            </div>
          )}

          {/* Discord answers a search of a server it has not finished
              indexing with an empty result and a note that it is working;
              silence there reads as "nothing was found", which is worse than
              a wait nobody was told about. */}
          {indexing && (
            <div className="small muted">
              Discord is still indexing this server. Try again in a minute.
            </div>
          )}

          {/* The results are beside the conversation, not in here: this is the box and its filters. */}
          {results && (
            <div className="small muted search-popover-count">
              {searching ? 'Searching…' : 'What it found is beside the conversation.'}
            </div>
          )}
        </HeaderPopover>
      )}

      {results && (
        <SearchPane
          query={query}
          results={results}
          total={total}
          searching={searching}
          jumping={jumping}
          here={buffer.id}
          roomNames={roomNames}
          notes={[
            // Why an encrypted room finds only what this window already had: the server holds ciphertext.
            ...(isMatrix && encrypted ? ['This room is encrypted, so the server cannot search it. These are from what this window has downloaded.'] : []),
            ...(indexing ? ['Discord is still indexing this server. Try again in a minute.'] : [])
          ]}
          onJump={(m) => void jumpToResult(m)}
          onClose={() => {
            setQuery('')
            setResults(null)
            setSearchOpen(false)
          }}
        />
      )}
    </div>
  )
}
