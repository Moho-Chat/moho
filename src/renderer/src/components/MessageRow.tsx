import { isDeepLink, isMeetCard, meetCardJoinLink } from '../../../shared/deeplink'
import { rectAnchor } from '../lib/deeplink-account'
import { SneedchatInvite } from './SneedchatInvite'
import { steamRoomIds } from '../lib/steamchat'
import { signalDeletesHereOnly } from '../lib/signaldelete'
import { isRoomEvent } from '../lib/searchmarks'
import { Component, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { Avatar } from './Avatar'
import { ReasonPrompt } from './ReasonPrompt'
import { EventSource } from './EventSource'
import { ForwardPicker } from './ForwardPicker'
import { ContextMenu, useContextMenu, type MenuEntry } from './ContextMenu'
import { MediaEmbed } from './MediaEmbed'
import { LinkCard } from './LinkCard'
import { isPlainEmoji } from '../lib/recents'
import { CallCard, KickEventCard, NotificationCard, isKickEvent } from './KickEventCard'
import { InviteCard } from './InviteCard'
import { COMMON_EMOJI, EmojiPicker, readRecent, type StickerEntry } from './EmojiPicker'
import { isLocalIrcId, reactionLabel, reactorsSentence, sneedchatReactionOf, serviceEmojiOf } from '../lib/reactions'
import { UploadMeter } from './UploadMeter'
import { RichText } from '../lib/richtext'
import { ReplyBody } from './ReplyBody'
import { useChat, useIdSetPref, usePref, useStore } from '../state/hooks'
import { DEFAULT_SEARCH_ENGINE, engineName, searchUrl, shortened } from '../lib/searchengines'
import { useTick } from '../lib/clock'
import { useSniffedTypes, sniffUrl } from '../lib/sniff'
import { useMediaUrl, useStrictRoute } from '../lib/route'
import type { ChatMessage } from '../state/store'
import type {
  Attachment,
  CustomEmoji,
  MessageBadge,
  MessageComponent,
  MessageReader,
  RoomPermissions
} from '../../../shared/wire'
import type { SmilieIndex } from '../lib/format'
import {
  embedColor,
  extractCodeBlocks,
  extractMedia,
  markSpoilered,
  extractQuoteBlocks,
  formatMessage,
  normalizeBBCode,
  clearnetLinks,
  sneedGreentext,
  thumbnailLinks,
  youtubeId,
  stripCodeBlocks,
  stripEmbeddedUrls,
  stripQuoteBlocks,
  discordEmojiUrl,
  steamPictureUrl,
  steamTokenOf,
  type ChannelIndex
} from '../lib/format'
import {
  classes,
  formatFullTime,
  formatRelativeTime,
  formatRelativeShort,
  formatTime,
  hasDirectMessages,
  ignoreLabel,
  isChatKind,
  isNotice,
  isWarning,
  isReward,
  isWhisper,
  nickColor,
  readableColor
} from '../lib/util'
import { useEscapeLayer } from '../lib/layers'
import { profileHoverProps } from '../lib/profilehover'
import { removedReason } from '../lib/moderation'

/**
 * A badge, short enough to sit beside a name.
 *
 * Abbreviated rather than spelled out: a row of full words beside every nick
 * would be wider than the messages. The full text is the tooltip, and a badge
 * nobody here has a short form for keeps its own first letters rather than
 * being dropped - an unfamiliar badge still says the person has one.
 */
function badgeLabel(badge: MessageBadge): string {
  return ROLE_WORDS[badge.type] ?? badge.text.slice(0, 3).toUpperCase()
}

/** The words that stand for the roles worth looking for in a name's badges. */
const ROLE_WORDS: Record<string, string> = ((): Record<string, string> => {
  const short: Record<string, string> = {
    broadcaster: 'HOST',
    moderator: 'MOD',
    verified: '✓',
    subscriber: 'SUB',
    founder: 'FDR',
    og: 'OG',
    vip: 'VIP',
    staff: 'STAFF',
    sub_gifter: 'GIFT',
    // Not a title like the rest of these - a warning that whoever sent this
    // was using a device nobody has vouched for. Without its own short form
    // the fallback below would abbreviate the explanation into "SEN".
    unverified: '⚠',
    // Twitch's: somebody's first message in a channel, and a message mirrored
    // from another channel of a shared chat.
    'first-message': 'NEW',
    'shared-chat': 'SHARED',
    // A cheer: bits sent with the message.
    cheer: 'BITS',
    // Slack Connect's: somebody of another organisation.
    external: 'EXTERNAL',
    // Discord's mark on a bot or application, and on one Discord has verified.
    app: 'BOT',
    // What Discord's own account sends, so a message that claims to be from Discord can be told from one that is.
    official: '✓ OFFICIAL',
    'verified-app': '✓ BOT',
    lead_moderator: 'MOD'
  }
  return short
})()

/** A handful of one-click reactions on the hover toolbar. */
/** What a line that is not speech is marked with, by the daemon's word for it. */
const SYSTEM_MARKS: Record<string, string> = {
  join: 'login',
  part: 'logout',
  quit: 'logout',
  kick: 'person_remove',
  nick: 'badge',
  topic: 'sell',
  mode: 'shield'
}

const DEFAULT_REACTIONS = ['👍', '❤️', '😂', '🔥']

/**
 * The four faces on the hover toolbar: what this account has reacted with
 * lately, topped up with the usual ones. Plain emoji only - a custom one
 * belongs to a server and may not be sendable from wherever the toolbar is.
 */
function quickReactions(accountId?: string): string[] {
  // Only ordinary emoji: anything with letters or digits in it is a stand-in for one (a custom emoji's token, or the
  // bare number older builds stored for one), and is not a picture.
  const recent = readRecent(accountId).filter(isPlainEmoji)
  return [...new Set([...recent, ...DEFAULT_REACTIONS])].slice(0, 4)
}

export type MessageMode = 'classic' | 'comfy' | 'bubbles'

interface Props {
  message: ChatMessage
  bufferId: string
  service?: string
  /** Channel ids this client can resolve, for `<#id>` links in the body. */
  channels?: ChannelIndex
  grouped: boolean
  /**
   * How the log is drawn. `classic` is one line per message, `comfy` groups by
   * author with an avatar, `bubbles` is the phone-messaging shape: sides, not
   * columns.
   */
  mode: MessageMode
  /**
   * Whether this is the last message of its run by one author. Bubbles draw
   * their tail here and nowhere else, so a run reads as one turn in the
   * conversation rather than as several separate ones.
   */
  lastInRun: boolean
  relativeTimestamps: boolean
  mediaAutoplay: boolean
  mediaLoop: boolean
  contentSniffing: boolean
  /**
   * Who has read the conversation this far, drawn in the right gutter the way
   * Element does. Absent where the protocol publishes nothing, and where the
   * reader has turned the markers off.
   */
  readers?: MessageReader[]
  /**
   * How many replies this message has started, where it has started any.
   * Drawn as the way into the thread, which is the only way into one for a
   * root that nobody has answered inside the visible log.
   */
  threadReplies?: number
  /** Whether this row is being drawn inside the thread panel itself. */
  inThread?: boolean
  /** What every row in this conversation reads alike - see RowContext. */
  shared: RowContext
}

/**
 * What every row in a conversation reads alike.
 *
 * These are properties of the conversation, not of the message: which emoji it
 * has, what this account may do in it, which messages are pinned. Each row
 * used to subscribe to all of them itself, so a log of two thousand rows held
 * twelve thousand live subscriptions and re-ran every one of them each time
 * anything anywhere in the client changed - which is most of what made a busy
 * window feel slow. Read once by whoever is drawing the list and handed down.
 */
export interface RowContext {
  permissions: RoomPermissions
  smilies: SmilieIndex | null
  emoji: CustomEmoji[]
  /** Already the conversation with this person, so offering to open it would
   *  be a menu entry that reselects the buffer you are reading. */
  inDirectMessage: boolean
  pinned: string[]
  /** Colour is how IRC has always been written, and also how a bot shouts. */
  ircColours: boolean
  /** IRC only: the network relays `+draft/react`, so a reaction sent here
   *  reaches anybody. Read off the live connection by the daemon. */
  ircReactions: boolean
}

/** The above, for one conversation. Called once per list, not once per row. */
export function useRowContext(bufferId: string): RowContext {
  const permissions = useChat((s) => s.matrixPermissions)[bufferId]
  const smilies = useChat((s) => s.smilieIndex)
  const emoji = useChat((s) => s.bufferEmoji)[bufferId]
  const buffer = useChat((s) => s.buffers).find((b) => b.id === bufferId)
  const kind = buffer?.kind
  const ircReactions = !!useChat((s) => s.accounts).find((a) => a.id === buffer?.accountId)?.reactions
  const pinned = useChat((s) => s.pinnedMessages)[bufferId]
  const [ircColours] = usePref<boolean>('irc.renderColours', true)
  return useMemo(
    () => ({
      permissions: permissions ?? {},
      smilies,
      emoji: emoji ?? [],
      inDirectMessage: kind === 'dm',
      pinned: pinned ?? [],
      ircColours,
      ircReactions
    }),
    [permissions, smilies, emoji, kind, pinned, ircColours, ircReactions]
  )
}

/** How many faces fit before the row starts costing more than it says. */
const MAX_READER_FACES = 3

/**
 * How many names the list shows before it stops naming people.
 *
 * Past this the answer is "the room has caught up", which "and N others" says
 * better than another twenty rows do.
 */
const MAX_READER_NAMES = 12

/**
 * The faces of everybody who has read this far.
 *
 * Overlapped rather than spaced, and capped, because this sits in a gutter
 * beside a message: a room of thirty people would otherwise draw thirty
 * avatars against one line and push the conversation off the screen. Past the
 * cap it becomes a count, and the full list of names is the tooltip either
 * way - which is the part somebody actually reads when they care who.
 */
function ReadMarkers({ readers }: { readers: MessageReader[] }): JSX.Element {
  const names = readers.map((r) => r.nick).join(', ')
  const shown = readers.slice(0, MAX_READER_FACES)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  return (
    <>
      <button
        type="button"
        className="read-markers"
        title={`Read by ${names}`}
        aria-label={`Read by ${names}`}
        onClick={(e) => {
          e.stopPropagation()
          const box = e.currentTarget.getBoundingClientRect()
          // Anchored to the faces rather than to the pointer: the list is
          // about them, and a panel that lands wherever the cursor happened
          // to be reads as unrelated to what was clicked.
          setAt({ x: box.right, y: box.top })
        }}
      >
        {shown.map((reader) => (
          <span key={reader.userId} className="read-marker">
            <Avatar name={reader.nick} url={reader.avatarUrl} size={14} />
          </span>
        ))}
        {readers.length > shown.length && (
          <span className="read-marker-more small muted">+{readers.length - shown.length}</span>
        )}
      </button>
      {at && <ReaderList readers={readers} at={at} onClose={() => setAt(null)} />}
    </>
  )
}

/**
 * Who has read this far, by name.
 *
 * Three overlapped faces answer "has anybody" and cannot answer "who" - which
 * is the question somebody clicking them has. A tooltip could carry the names
 * and did, but a tooltip cannot be read at leisure, cannot be scrolled, and
 * vanishes if you move towards it.
 *
 * Capped, because past a point the answer stops being a list of people and
 * becomes "the room": in a busy channel everybody catches up, and thirty names
 * is a wall that says less than "and 27 others" does.
 */
function ReaderList({
  readers,
  at,
  onClose
}: {
  readers: MessageReader[]
  at: { x: number; y: number }
  onClose: () => void
}): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState(at)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const size = el.getBoundingClientRect()
    // Nudged back inside the window, the same way the context menu is: this
    // opens from the right-hand gutter, so left of the anchor is where it
    // fits, and a message near the bottom would otherwise open off-screen.
    setPos({
      x: Math.max(8, Math.min(at.x - size.width, window.innerWidth - size.width - 8)),
      y: Math.max(8, Math.min(at.y, window.innerHeight - size.height - 8))
    })
  }, [at])

  useEscapeLayer(onClose)

  useEffect(() => {
    const away = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) onClose()
    }
    // Capturing, so a click anywhere closes this before that click does
    // anything else - including on another message's faces.
    window.addEventListener('mousedown', away, true)
    return () => window.removeEventListener('mousedown', away, true)
  }, [onClose])

  const shown = readers.slice(0, MAX_READER_NAMES)
  return createPortal(
    <div ref={box} className="reader-list" style={{ left: pos.x, top: pos.y }} role="dialog">
      <div className="reader-list-head small muted">
        Read by {readers.length === 1 ? '1 person' : `${readers.length} people`}
      </div>
      {shown.map((reader) => (
        <div key={reader.userId} className="reader-row" title={reader.userId}>
          <Avatar name={reader.nick} url={reader.avatarUrl} size={18} />
          <span className="ellipsis">{reader.nick}</span>
        </div>
      ))}
      {readers.length > shown.length && (
        <div className="reader-row small muted">and {readers.length - shown.length} others</div>
      )}
    </div>,
    document.body
  )
}

function MessageRowBody({
  message,
  bufferId,
  service,
  channels,
  grouped,
  mode,
  lastInRun,
  relativeTimestamps,
  mediaAutoplay,
  mediaLoop,
  contentSniffing,
  readers,
  threadReplies,
  inThread,
  shared
}: Props): JSX.Element {
  // A strictly routed account's media and link checks go through its route
  // (#257); the conversation around this row says whose it is.
  const media = useMediaUrl()
  const strictRoute = useStrictRoute()
  const store = useStore()
  // A quote's "go to the message" (Mattermost's permalinks): the conversation opened at that message.
  const jumpTo = (link: string): void => {
    const q = new URLSearchParams(link.slice(link.indexOf('?') + 1))
    const target = q.get('buffer') ?? ''
    const id = q.get('message') ?? ''
    if (!target || !id) return
    void store.selectBuffer(target).then(() =>
      store.jumpToMessage(target, id).then((there) => {
        if (there) store.setJumpTarget(id)
        else store.toast('info', 'That message could not be reached')
      })
    )
  }
  const mattermostSaved = useChat((s) => (s.mattermostSaved[bufferId.split('|')[0]] ?? []).includes(message.id))
  const slackOwnApps = useChat((s) => s.slackWorkspaces[bufferId.split('|')[0]]?.can?.ownApps !== false)
  const slackSaved = useChat((s) => (s.slackSaved[bufferId.split('|')[0]] ?? []).includes(message.id))
  const { menu, open, close } = useContextMenu()
  // Which picture or video the right click was on, if it was on one: the menu then offers to hide it.
  const mediaClicked = useRef<string | null>(null)
  const [, toggleLocalSpoiler, hiddenHere] = useIdSetPref('localSpoilers')
  // The message this one answers, if it is on screen to be asked: its name
  // colour and picture are the author's, and are not in the reply's own
  // preview. The object itself, so the row only re-renders when that one
  // message changes.
  const replyId = message.replyTo && !message.replyTo.thread && !message.replyTo.forwarded ? message.replyTo.id : ''
  // The thread open beside the room, if any: a reply to its first message has
  // nothing to say that the panel's own heading does not.
  const openRoot = useChat((s) => s.openThread?.rootId)
  const [showBadgePictures] = usePref<boolean>('kick.showBadgePictures', true)
  const twitchModerator = useChat((s) => s.twitchRights[bufferId] === true)
  const sneedchatModerator = useChat((s) => s.sneedchatPowers[bufferId]?.moderate === true)
  const sneedchatMayReact = useChat((s) => s.sneedchatPowers[bufferId]?.react !== false)
  const canStartFluxerThread = useChat((s) => {
    if (service !== 'fluxer') return false
    const b = s.buffers.find((x) => x.id === bufferId)
    return !!b && b.kind === 'channel' && !b.forum && !!b.groupId
  })
  const sneedchatReactions = useChat((s) => s.sneedchatReactions)
  // What the account may do in a Sneedchat room, asked once per room: the menu offers a moderator's actions only
  // to a moderator.
  useEffect(() => {
    if (service !== 'sneedchat') return
    store.ensureSneedchatPowers(bufferId)
    // The one-click reactions are the site's own, so they are wanted before any picker opens.
    void store.ensureSneedchatReactions()
  }, [service, bufferId, store])
  const twitchBlocker = useChat((s) => s.accounts.find((a) => bufferId.startsWith(`${a.id}|`))?.moderation === true)
  const original = useChat((s) => (replyId ? s.messagesByBuffer[bufferId]?.find((m) => m.id === replyId) : undefined))
  // What a reply quotes. Twitch sends the parent's words as plain text, with no word of which are emotes; where the
  // original is on screen it has them, as it was drawn, so that is what is quoted.
  const quoted = service === 'twitch' && original?.body ? original.body : message.replyTo?.body ?? ''
  // Which message is open for editing is the window's, not each row's, so
  // Up arrow in the message box can open the last one.
  const editing = useChat((s) => s.editingId === message.id)
  const setEditing = (on: boolean): void => (on ? store.startEdit(message.id) : store.stopEdit())
  /** Saving an empty edit is asking to delete it, which is asked about first. */
  const [askDelete, setAskDelete] = useState(false)
  const [draft, setDraft] = useState(message.body)
  // Opened from elsewhere - Up arrow in the message box - the field starts
  // with what the message says now.
  useEffect(() => {
    if (editing) setDraft(message.body)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])
  const [revealed, setRevealed] = useState<Record<number, boolean>>({})
  const [pickerOpen, setPickerOpen] = useState(false)
  // Kiwi Farms' reactions are read when somebody first goes to react.
  useEffect(() => {
    if (pickerOpen && service === 'sneedchat') void store.ensureSneedchatReactions()
  }, [pickerOpen, service, store])
  /** Writing the reason for a report, before it is sent. */
  const [reporting, setReporting] = useState(false)
  /**
   * A report to Telegram, part way: the reasons it offered, or the comment it
   * asked for once one was chosen.
   */
  const [telegramReport, setTelegramReport] = useState<TelegramReportStep | null>(null)
  const reportToTelegram = (option: string, comment = ''): void => {
    void window.moho
      .rpc<TelegramReportStep>('reportTelegramMessage', { bufferId, messageId: message.id, option, comment })
      .then((step) => {
        if (step.done) {
          setTelegramReport(null)
          store.toast('info', 'Reported to Telegram')
        } else setTelegramReport(step)
      })
      .catch((e: Error) => {
        setTelegramReport(null)
        store.toast('error', e.message)
      })
  }
  const [sourceOpen, setSourceOpen] = useState(false)
  /** Choosing where to send this message on to. */
  const [forwarding, setForwarding] = useState(false)
  const [startingThread, setStartingThread] = useState(false)
  const [inviting, setInviting] = useState(false)
  const reactButtonRef = useRef<HTMLButtonElement>(null)

  // All of this is the conversation's rather than the message's, and is read
  // once for the whole list rather than once per row - see RowContext.
  const {
    permissions,
    smilies: smilieIndex,
    emoji: bufferEmoji,
    inDirectMessage,
    ircColours,
    ircReactions
  } = shared
  const sniffed = useSniffedTypes()

  const isSneedchat = service === 'sneedchat'
  // Discord, Sneedchat and Matrix support editing and deleting your own
  // messages; IRC has no such concept.
  const canEditDelete =
    !!message.isOwn && (service === 'discord' || service === 'sneedchat' || service === 'matrix' || service === 'telegram' || service === 'stoat' || service === 'fluxer' || service === 'mattermost' || service === 'googlechat' || service === 'slack' || service === 'xmpp' || service === 'signal')
  // Read when it is shown and again when it is pressed: a day may pass over an open menu.
  const deletesHereOnly = (): boolean =>
    service === 'signal' &&
    signalDeletesHereOnly(message, store.getSnapshot().buffers.find((b) => b.id === bufferId)?.remoteId, Date.now())
  const deleteOwn = (): void => void store.deleteMessage(bufferId, message.id, !deletesHereOnly())
  const beginEdit = (): void => {
    setDraft(message.body)
    setEditing(true)
  }
  // IRC only where the network carries the tag, and only on a message the
  // server gave an id - a reaction names its message by that id.
  // Sneedchat where the room lets this account react (a guest or a muted member may not).
  const canReact =
    service === 'discord' || service === 'matrix' || service === 'steam' || service === 'telegram' || service === 'stoat' || service === 'fluxer' || service === 'mattermost' || service === 'googlechat' || service === 'slack' || service === 'xmpp' || service === 'signal' ||
    (service === 'sneedchat' && sneedchatMayReact) ||
    (service === 'irc' && ircReactions && !isLocalIrcId(message.id))
  // Steam's stickers, asked for when the reaction picker opens: it reacts with them too.
  const [steamStickers, setSteamStickers] = useState<StickerEntry[]>([])
  useEffect(() => {
    if (!pickerOpen || service !== 'steam') return
    void window.moho
      .rpc<StickerEntry[]>('listSteamStickers', { bufferId })
      .then(setSteamStickers)
      .catch(() => setSteamStickers([]))
  }, [pickerOpen, service, bufferId])
  // Read again after the picker has been used, which is when it changes.
  const quick = useMemo(
    () => quickReactions(store.accountFor(bufferId)?.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bufferId, pickerOpen]
  )
  const pinned = shared.pinned.includes(message.id)
  const isSystem = !isChatKind(message.kind)
  // Said to you rather than to the room. Drawn differently on purpose: the
  // whole risk with a private message is reading it as a public one.
  const whispered = isWhisper(message.kind)
  // An announcement rather than a sentence. Coloured rather than dimmed - the
  // point of m.notice is that a bridge relaying a hundred build results
  // should not read like a hundred people talking, and a failed build is not
  // less important than a sentence, only differently sourced.
  const notice = isNotice(message.kind)
  // The colour is a choice; the tag is not. Somebody watching a busy bridge
  // may want the run to stop shouting and still needs to know which lines
  // came from a machine, so this switches off the turquoise and leaves the
  // label on.
  const [highlightNotices] = usePref<boolean>('matrix.highlightNotices', true)
  const reward = isReward(message.kind)
  // KICKs sent, or subscriptions gifted: the daemon says which and to whom in
  // a card, and the line of text is what a copy or a search finds.
  const kickEvent = (message.embeds ?? []).find(isKickEvent)
  // Any other line the service wrote rather than somebody saying it - a join, a topic, a notice - is drawn as the
  // same card the events are, whatever protocol it came from (see ARCHITECTURE.md, "Notifications are cards").
  const callEmbed = (message.embeds ?? []).find((e) => e.kind === 'call')
  const systemCard = isSystem && !kickEvent && !!message.body
  // Both of the modes that draw an avatar column. Bubbles is otherwise
  // nothing like comfy, but it wants the same picture beside the same first
  // line of a group.
  const comfy = mode === 'comfy' || mode === 'bubbles'
  const bubbles = mode === 'bubbles'
  /**
   * Which side a bubble sits on.
   *
   * A system line takes no side: a join or a topic change was not said by
   * anybody, and putting it in a bubble would claim it was.
   */
  const own = bubbles && !isSystem && !!message.isOwn

  // A GIF that was linked is a picture to play, and goes where pictures go:
  // the same sizing, the same autoplay and loop settings, the same viewer.
  const gifs = useMemo(
    () =>
      (message.embeds ?? [])
        .filter((e) => e.kind === 'gif' && e.mediaUrl)
        .map((e): Attachment => ({
          // As the daemon said; by the ending only for one that did not.
          kind: e.mediaKind ?? (/\.(mp4|webm|mov|mkv|ogv)(\?|$)/i.test(e.mediaUrl!) ? 'video' : 'image'),
          gif: true,
          url: e.mediaUrl,
          width: e.width,
          height: e.height,
          filename: 'gif'
        })),
    [message.embeds]
  )
  const attachments = useMemo(() => [...(message.attachments ?? []), ...gifs], [message.attachments, gifs])
  // The ones that go in a grid, and the ones that stay in the row, each with
  // its place in the message so its key stays the same whichever it is.
  const indexed = attachments.map((att, i) => ({ att, i }))
  const gridable = indexed.filter(({ att }) => att.kind === 'image' || att.kind === 'video')
  const tiled = gridable.length >= 2 ? gridable : []
  const rowed = gridable.length >= 2 ? indexed.filter((x) => !gridable.includes(x)) : indexed

  // The extraction passes each walk the same normalised body independently,
  // matching how the original structured this - one do-everything function
  // would have to interleave four unrelated concerns.
  const parts = useMemo(() => {
    // Before anything reads the body: the forum's onion address, rewritten to
    // the same site on the open internet. Here rather than in the daemon
    // because it is about what this reader's browser can reach, and it has to
    // hold for an edited line and for backlog alike - both of which arrive at
    // this function again and neither of which is re-stored.
    // Sneedchat's own greentext is put back to the plain ">" first, so it is one thing however it arrived.
    const raw = isSneedchat ? sneedGreentext(clearnetLinks(message.body || '')) : clearnetLinks(message.body || '')
    const normalized = normalizeBBCode(raw)
    const media = markSpoilered(extractMedia(normalized, {
      contentSniffing,
      sniffed,
      onNeedSniff: (url) => sniffUrl(url, strictRoute),
      // Read from the un-normalised body: the pairing lives in the BBCode,
      // and normalising unwraps both tags into two unrelated bare URLs.
      thumbnails: thumbnailLinks(raw)
    }), normalized)
    const codeBlocks = extractCodeBlocks(normalized)
    // Not on Sneedchat, where a line starting with ">" is greentext and stays in the line it is in.
    const quoteBlocks = isSneedchat ? [] : extractQuoteBlocks(stripCodeBlocks(normalized))

    // The page a GIF was linked from is not shown as well as the GIF: it is the
    // same thing said twice, and is how a posted GIF read as an address.
    const gifPages = (message.embeds ?? [])
      .filter((e) => e.kind === 'gif' && e.url)
      .map((e) => ({ url: e.url!, kind: 'image' as const }))
    let body = stripEmbeddedUrls(normalized, [...media, ...gifPages])
    body = stripCodeBlocks(body)
    if (!isSneedchat) body = stripQuoteBlocks(body)

    return {
      // A sender's own formatting, where the protocol carried any: Matrix
      // sends a formatted body alongside the plain one. Used instead of the
      // BBCode/markdown pass rather than as well as it - it is already
      // markup, and running it through a second syntax would mangle it. Not
      // trusted for being structured: RichText sanitises it exactly as it
      // sanitises everything else.
      //
      // Media, code and quote extraction still read the plain body above, so
      // link previews keep working on a formatted message.
      html:
        message.html ??
        formatMessage(body, {
          service,
          revealedSpoilers: revealed,
          isSneedchat,
          smilies: smilieIndex,
          channels,
          markdownEscapes: service === 'discord' || service === 'fluxer' || service === 'mattermost' || service === 'slack',
          xmppStyling: service === 'xmpp',
          // Only IRC's own traffic is drawn with IRC's codes. Elsewhere they
          // are stripped, which is what the formatter does when not told.
          ircFormatting: service === 'irc' && ircColours ? 'render' : 'strip'
        }),
      media,
      codeBlocks,
      quoteBlocks
    }
  }, [message.body, message.html, contentSniffing, sniffed, revealed, isSneedchat, smilieIndex, channels, service, ircColours, strictRoute])

  // Somebody else's name or picture opens who they are, as it does in the
  // clients this is measured against; your own and the system's have nothing
  // to open.
  // Read when the menu opens: by the time an entry is clicked the window may
  // have let go of the selection.
  const selectedRef = useRef('')
  const selected = selectedRef.current
  const [searchEngine] = usePref<string>('search.engine', DEFAULT_SEARCH_ENGINE)
  const [searchCustom] = usePref<string>('search.customUrl', '')
  const searchAddress = selected ? searchUrl(selected, searchEngine, searchCustom) : null
  const search = searchAddress
    ? { url: searchAddress, name: engineName(searchEngine, searchCustom), shown: shortened(selected) }
    : null
  const canOpenProfile = !!message.from && !isSystem && !message.isOwn
  const openProfile = (e?: React.MouseEvent): void => store.showProfile(bufferId, message.from, message.senderId, { anchor: e?.currentTarget })
  /** Resting the pointer on the name or picture opens the same card (#339). */
  const profileHover = canOpenProfile ? profileHoverProps(store, bufferId, message.from, message.senderId) : {}
  // Back to what this answers, bringing it into view first if it is a long
  // way up - and saying so if it is gone, rather than doing nothing.
  const jumpToReply = (): void => {
    if (!replyId) return
    void store.jumpToMessage(bufferId, replyId).then((found) => {
      if (found) store.setJumpTarget(replyId)
      else store.toast('info', "Couldn't find the message this answers")
    })
  }

  // Said a moment ago, as this row is first drawn: it arrives rather than
  // appears. History being scrolled into view is old and stays still.
  const fresh = useRef(Math.floor(Date.now() / 1000) - message.ts < 3).current

  // Reactions that are new, or have gone up, since this row last drew: they
  // land with a pop. Nothing pops on the first drawing - a row scrolled into
  // view full of reactions has not just been reacted to.
  const seenReactions = useRef<Record<string, number> | null>(null)
  const popped = new Set<string>()
  if (seenReactions.current) {
    for (const r of message.reactions ?? []) {
      if ((seenReactions.current[r.emoji] ?? 0) < r.count) popped.add(r.emoji)
    }
  }
  useEffect(() => {
    seenReactions.current = Object.fromEntries((message.reactions ?? []).map((r) => [r.emoji, r.count]))
  }, [message.reactions])

  const mediaKeyHere = mediaClicked.current
  const entries: MenuEntry[] = [
    // On a picture or a video: hide it here, for whoever is looking (somebody posted something they would rather not see).
    ...(mediaKeyHere
      ? ([
          hiddenHere(mediaKeyHere)
            ? { label: 'Remove local spoiler', icon: 'visibility', onClick: () => toggleLocalSpoiler(mediaKeyHere) }
            : { label: 'Spoiler Media (Local)', icon: 'visibility_off', onClick: () => toggleLocalSpoiler(mediaKeyHere) },
          { separator: true }
        ] as MenuEntry[])
      : []),
    // First, above what to do about the message: the question a right click
    // on somebody's line usually asks is who they are, and finding them in a
    // member list of four hundred to ask it is work nobody should have to do.
    ...(message.from && !isSystem && !message.isOwn
      ? ([
          {
            label: `Profile of ${message.from}`,
            icon: 'person_search',
            onClick: () => store.showProfile(bufferId, message.from, message.senderId)
          }
        ] as MenuEntry[])
      : []),
    // Steam chat has no replies - a message is a line of text and nothing points at another.
    ...(service === 'steam' ? [] : ([{ label: 'Reply', icon: 'reply', onClick: () => reply() }] as MenuEntry[])),
    // What was selected when the menu opened, first: right-clicking on
    // highlighted text and finding no Copy is the one thing this menu must not
    // do, having replaced the one the window would have given.
    ...(selected
      ? ([{ label: 'Copy', icon: 'content_copy', onClick: () => void window.moho.copyText(selected) }] as MenuEntry[])
      : []),
    // Looking up what is selected: in the browser the person already uses, with
    // the engine they chose in Settings. Only for a selection - there is no
    // sensible thing to search for in a whole message.
    ...(search
      ? ([{ label: `Search ${search.name} for “${search.shown}”`, icon: 'search', onClick: () => void window.moho.openExternal(search.url) }] as MenuEntry[])
      : []),
    ...(message.body && !isSystem
      ? ([{ label: 'Copy text', icon: 'content_copy', onClick: () => void window.moho.copyText(message.body) }] as MenuEntry[])
      : []),
    ...(service === 'googlechat' && !isSystem && message.id
      ? ([
          {
            label: 'Copy message link',
            icon: 'link',
            onClick: () => {
              const buf = store.getSnapshot().buffers.find((b) => b.id === bufferId)
              const inner = buf?.remoteId?.replace(/^(dm|space):/, '')
              if (inner) {
                void window.moho.copyText(`https://chat.google.com/u/0/app/chat/${inner}/${message.id}`)
                store.toast('info', 'Message link copied')
              }
            }
          }
        ] as MenuEntry[])
      : []),
    // Sending somebody else's message on. Only where the service has a real
    // forward: Discord's, Slack's and Telegram's carry the original itself, and
    // Matrix's sends its content again, the same upload and formatting.
    // Anywhere else it would be a copy posted as you, which is not a forward.
    ...((service === 'discord' || service === 'matrix' || service === 'telegram' || (service === 'slack' && slackOwnApps)) && !isSystem && message.id
      ? ([{ label: 'Forward…', icon: 'forward', onClick: () => setForwarding(true) }] as MenuEntry[])
      : []),
    // A post kept for later on the account (Mattermost's Saved), and acknowledging one whose sender asked for it.
    ...(service === 'mattermost' && !isSystem && message.id
      ? ([
          {
            label: mattermostSaved ? 'Unsave' : 'Save for later',
            icon: mattermostSaved ? 'bookmark_remove' : 'bookmark_add',
            onClick: () =>
              void window.moho
                .rpc('mattermost', { action: 'setSaved', bufferId, messageId: message.id, saved: !mattermostSaved })
                .then(() => store.toast('info', mattermostSaved ? 'Unsaved' : 'Saved for later'))
                .catch((e: Error) => store.toast('error', e.message))
          },
          ...(/acknowledgement requested/i.test(message.body.split('\n')[0] ?? '') && !message.isOwn
            ? [
                {
                  label: 'Acknowledge',
                  icon: 'task_alt',
                  onClick: () =>
                    void window.moho
                      .rpc('mattermost', { action: 'acknowledge', bufferId, messageId: message.id, ack: true })
                      .then(() => store.toast('info', 'Acknowledged'))
                      .catch((e: Error) => store.toast('error', e.message))
                }
              ]
            : [])
        ] as MenuEntry[])
      : []),
    // Slack's "Later", and the message's own link in Slack (to share, or to open in Slack).
    ...(service === 'slack' && !isSystem && message.id
      ? ([
          {
            label: slackSaved ? 'Remove from Later' : 'Save for later',
            icon: slackSaved ? 'bookmark_remove' : 'bookmark_add',
            onClick: () =>
              void window.moho
                .rpc('slack', { action: 'setSaved', bufferId, messageId: message.id, saved: !slackSaved })
                .then(() => store.toast('info', slackSaved ? 'Removed from Later' : 'Saved for later'))
                .catch((e: Error) => store.toast('error', e.message))
          },
          {
            label: 'Copy link to message',
            icon: 'link',
            onClick: () =>
              void window.moho
                .rpc<{ url: string }>('slack', { action: 'permalink', bufferId, messageId: message.id })
                .then((r) => navigator.clipboard.writeText(r.url))
                .then(() => store.toast('info', 'Link copied'))
                .catch((e: Error) => store.toast('error', e.message))
          }
        ] as MenuEntry[])
      : []),
    // Every answer on Mattermost and Slack is a thread: the message's own, opened beside the channel to read and answer there.
    ...((service === 'mattermost' || service === 'slack') && !isSystem && !inThread && message.id
      ? ([
          {
            label: 'Reply in thread',
            icon: 'forum',
            onClick: () => void store.openThreadPanel(bufferId, message.replyTo?.thread ? message.replyTo.id : (message.replyTo?.threadRoot ?? message.id))
          }
        ] as MenuEntry[])
      : []),
    ...(canStartFluxerThread && !isSystem && !inThread && message.id
      ? ([{ label: 'Start a thread…', icon: 'forum', onClick: () => setStartingThread(true) }] as MenuEntry[])
      : []),
    // Never hearing from them again. What that costs differs by service and
    // the daemon says which: Matrix keeps the list on the homeserver and
    // Discord has a real block, so both hold on every client that account is
    // signed in to; IRC, Kick and Sneedchat have nobody to tell, so it is
    // this window's own refusal to show what still arrives. The entry is the
    // same either way, because the person pressing it is asking the same
    // thing - the toast is where the difference is said.
    ...(!isSystem && !message.isOwn && message.from
      ? ([
          {
            label: ignoreLabel(store.accountFor(bufferId)?.service, message.from, false),
            icon: 'block',
            danger: true,
            onClick: () => {
              const account = store.accountFor(bufferId)
              // The protocol id where there is one, since a display name can
              // be changed and reused; the name where there is not, which is
              // all IRC ever has.
              if (account) store.setIgnored(account.id, message.senderId || message.from, true, message.from)
            }
          }
        ] as MenuEntry[])
      : []),
    // What the room tells everyone to read first. Offered to everybody
    // rather than gated on a power level read here: the server decides, and
    // it refuses in words worth showing - hiding the action from somebody who
    // could have used it is the worse mistake.
    ...((service === 'matrix' || service === 'discord' || service === 'telegram' || service === 'stoat' || service === 'fluxer' || service === 'mattermost' || service === 'slack') && !isSystem
      ? ([
          {
            label: pinned ? 'Unpin from this conversation' : 'Pin to this conversation',
            icon: pinned ? 'keep_off' : 'push_pin',
            onClick: () => store.setPinned(bufferId, message.id, !pinned)
          }
        ] as MenuEntry[])
      : []),
    // Kiwi Farms' side rooms: whoever wrote this, into a new one or one this account is in.
    ...(service === 'sneedchat' && !message.isOwn && message.from && !isSystem
      ? ([{ label: 'Invite to side room…', icon: 'group_add', onClick: () => setInviting(true) }] as MenuEntry[])
      : []),
    // From the message rather than from a member list, because the person you
    // want to send something to is usually the one who just said something.
    ...(service === 'irc' && !message.isOwn && message.from && !isSystem
      ? ([
          {
            label: `Send a file to ${message.from}`,
            icon: 'upload_file',
            onClick: () => {
              const account = store.accountFor(bufferId)
              if (account) void store.sendFileTo(account.id, message.from)
            }
          }
        ] as MenuEntry[])
      : []),
    ...(canEditDelete
      ? ([
          {
            label: 'Edit',
            icon: 'edit',
            onClick: () => {
              setDraft(message.body)
              setEditing(true)
            }
          },
          {
            label: deletesHereOnly() ? 'Delete on this computer' : 'Delete',
            icon: 'delete',
            danger: true,
            onClick: deleteOwn
          }
        ] as MenuEntry[])
      : []),
    // Your own words in a room of a Steam group can be taken back.
    ...(service === 'steam' && message.isOwn && steamRoomIds(store.getSnapshot().buffers.find((b) => b.id === bufferId))
      ? ([
          {
            label: 'Delete',
            icon: 'delete',
            danger: true,
            onClick: () => void store.deleteMessage(bufferId, message.id)
          }
        ] as MenuEntry[])
      : []),
    ...(permissions.canRedactOthers && !message.isOwn
      ? ([
          {
            label: 'Delete (moderator)',
            icon: 'delete_forever',
            danger: true,
            onClick: () => void store.deleteMessage(bufferId, message.id)
          }
        ] as MenuEntry[])
      : []),
    ...(message.senderId && (permissions.canMute || permissions.canKick || permissions.canBan)
      ? ([{ separator: true } as MenuEntry] as MenuEntry[])
      : []),
    ...moderationEntries(message, permissions, bufferId, store),
    // Twitch's own block list, for whoever turned those rights on: server side, so it holds in every
    // app and channel, which the window's own Ignore does not.
    ...(twitchBlocker && service === 'twitch' && !message.isOwn && !isSystem && message.from
      ? ([
          { label: `Block ${message.from} on Twitch`, icon: 'block', danger: true, onClick: () => twitchAct(store, bufferId, message, 'block', {}, `${message.from} is blocked`) },
          { label: `Unblock ${message.from}`, icon: 'check_circle', onClick: () => twitchAct(store, bufferId, message, 'unblock', {}, `${message.from} is unblocked`) }
        ] as MenuEntry[])
      : []),
    // A Twitch moderator's: only where Twitch said this account is one for the channel, and not for their
    // own lines. Timing out is by the sender's login; removing a message is by its id.
    ...(twitchModerator && service === 'twitch' && !message.isOwn && !isSystem && message.from
      ? twitchModerationEntries(message, bufferId, store)
      : []),
    // A Sneedchat moderator's: mute or ban by the sender's name, in this room or across the chat, and undo either.
    ...(sneedchatModerator && service === 'sneedchat' && !message.isOwn && !isSystem && message.from
      ? sneedchatModerationEntries(message, bufferId, store)
      : []),
    // Telling whoever runs the homeserver. Beside the moderation entries and
    // deliberately not gated like them: those need power in the room and this
    // needs none, which is the point of it - it is the answer available to
    // somebody with no power at all. Not for your own messages, and not for
    // the client's own narration.
    ...(service === 'matrix' && !message.isOwn && !isSystem
      ? ([
          {
            label: 'Report to the server',
            icon: 'flag',
            danger: true,
            onClick: () => setReporting(true)
          }
        ] as MenuEntry[])
      : []),
    // Telegram's moderators, who ask for a reason from their own list first:
    // the list is theirs, in the account's language, so it is asked for
    // rather than written here.
    ...(service === 'telegram' && !message.isOwn && !isSystem && message.id
      ? ([
          {
            label: 'Report to Telegram…',
            icon: 'flag',
            danger: true,
            onClick: () => reportToTelegram('')
          }
        ] as MenuEntry[])
      : []),
    // Talking to somebody directly, from where they said the thing you want to
    // talk to them about. Only where the sender is somebody to open one with:
    // your own messages, and anything the server itself said, are not.
    ...(hasDirectMessages(service) && !inDirectMessage && !message.isOwn && message.from && !isSystem
      ? ([
          {
            label: `Message ${message.from}`,
            icon: 'chat',
            onClick: () => {
              const account = store.accountFor(bufferId)
              if (account) void store.openDirectMessage(account.id, message.senderId ?? '', message.from)
            }
          }
        ] as MenuEntry[])
      : []),
    // Telegram's end-to-end chat with the sender: a conversation of its own, on this device only.
    ...(service === 'telegram' && !message.isOwn && !isSystem && message.senderId && /^\d+$/.test(message.senderId)
      ? ([
          {
            label: `Secret chat with ${message.from}`,
            icon: 'lock',
            onClick: () => {
              const account = store.accountFor(bufferId)
              if (account) void store.startTelegramSecretChat(account.id, message.senderId ?? '')
            }
          }
        ] as MenuEntry[])
      : []),
    ...(service === 'discord' && message.id && !isSystem
      ? ([
          {
            label: 'Copy message link',
            icon: 'link',
            onClick: () => void store.copyDiscordMessageLink(bufferId, message.id)
          }
        ] as MenuEntry[])
      : []),
    ...(service === 'discord'
      ? ([
          {
            label: 'Open in Discord',
            icon: 'open_in_new',
            onClick: () => void store.openInDiscord(bufferId, message.id)
          }
        ] as MenuEntry[])
      : []),
    // The two things somebody reaches for when a message is wrong: an
    // address to quote it by, and what it actually says. A permalink is how
    // a message is shown to somebody outside the room, and the source is how
    // a malformed event is described to whoever can fix it - without either,
    // a bug in a room can only be described in prose.
    ...(service === 'matrix' && !isSystem && message.id
      ? ([
          {
            label: 'Copy link to this message',
            icon: 'link',
            onClick: () => {
              void window.moho
                .rpc<{ url: string }>('matrixMessageLink', { bufferId, messageId: message.id })
                .then(({ url }) => {
                  void window.moho.copyText(url)
                  store.toast('info', 'Link copied')
                })
                .catch((e: Error) => store.toast('error', e.message))
            }
          },
          { label: 'View source', icon: 'data_object', onClick: () => setSourceOpen(true) }
        ] as MenuEntry[])
      : []),
    ...(message.failed
      ? ([{ label: 'Retry', icon: 'refresh', onClick: () => store.retrySend(message.id) }] as MenuEntry[])
      : [])
  ]

  function reply(): void {
    // What this becomes is the protocol's business, decided in the daemon:
    // Sneedchat's convention is an "@username," mention rather than IRC's
    // "nick: " prefix, while Discord, Matrix and Kick have real native
    // replies. All this does is name what is being answered.
    store.startReply(message.id, message.from, message.body)
  }

  // Aged on a timer shared by every row, so "now" becomes "3m" without the
  // list being redrawn.
  const tick = useTick(relativeTimestamps)
  const timeLabel = relativeTimestamps ? formatRelativeShort(message.ts, tick || Date.now()) : formatTime(message.ts)

  /**
   * Which unfurled link belongs to which rich embed.
   *
   * A posted YouTube link produces both: the link itself, which unfurls to a
   * thumbnail, and Discord's own embed describing it - title, description,
   * colour. Drawn separately that is one video shown twice, once as a picture
   * and once as a headline underneath it. Drawn together it is what Discord
   * shows and what the person posting meant: a titled card with the video in
   * it.
   */
  const embedMedia = useMemo(() => {
    const claimed = new Map<number, (typeof parts.media)[number]>()
    const taken = new Set<string>()
    ;(message.embeds || []).forEach((embed, i) => {
      if (!embed.url) return
      const wanted = youtubeId(embed.url)
      const match = parts.media.find(
        (m) =>
          !taken.has(m.url) &&
          (m.url === embed.url || (!!wanted && m.youtubeId === wanted))
      )
      if (match) {
        claimed.set(i, match)
        taken.add(match.url)
      }
    })
    return { claimed, loose: parts.media.filter((m) => !taken.has(m.url)) }
  }, [message.embeds, parts.media])

  /** The words of the line itself: its text with its links, emoji and marks. */
  const renderBody = (): React.ReactNode =>
    parts.html && (
      <span className="message-body selectable" title={message.moderated && !message.moderated.replaced ? removedReason(message) : undefined}>
        <RichText
          html={parts.html}
          // Ours unless the sender sent their own formatting, which
          // is the one case where a picture it names is a stranger's
          // server being told this message was read.
          ownMarkup={!message.html}
          onRevealSpoiler={(i) => setRevealed((r) => ({ ...r, [i]: true }))}
          // Following a channel link moves the rail too: the channel
          // is usually in the same guild, but a cross-guild link is
          // exactly the case where landing on a list that isn't
          // showing it would be baffling.
          onOpenChannel={(id) => void store.selectBuffer(id, true)}
          onOpenLink={(url, anchor) => store.followDeepLink(url, undefined, anchor)}
        />
        {message.edited && <EditedTag bufferId={message.bufferId} messageId={message.id} body={message.body} editedTs={message.editedTs} />}
        {message.isOwn && message.delivery && <DeliveryTick delivery={message.delivery} />}
      </span>
    )

  return (
    <>
      <div
        className={classes(
          'message-row',
          message.isHighlight && 'highlight',
          whispered && 'whisper',
          notice && highlightNotices && 'notice',
          isWarning(message.kind, message.id) && 'warning',
          message.pending && 'pending',
          message.failed && 'failed',
          message.moderated && (message.moderated.replaced ? 'removed replaced' : 'removed'),
          isSystem && 'system',
          reward && 'reward',
          (kickEvent || systemCard) && 'has-kick-event',
          grouped && 'grouped',
          fresh && 'fresh',
          comfy && 'comfy',
          bubbles && 'bubbles',
          own && 'own',
          bubbles && lastInRun && 'tail',
          // Reserves the gutter the read faces occupy, so the hover toolbar
          // sits beside them rather than on top of them. Only where there are
          // any: an IRC channel has no read receipts and should not have the
          // toolbar shoved inwards for a thing that is not there.
          (readers?.length ?? 0) > 0 && 'has-readers'
        )}
        // Addressable, so a search result can scroll to the message it found.
        data-msg-id={message.id}
        // Where a picture in it came from, for fetching it again once its
        // cached copy has gone - see lib/mediarestore.
        data-buffer-id={bufferId}
        onContextMenu={(e) => {
          selectedRef.current = window.getSelection()?.toString().trim() ?? ''
          mediaClicked.current = (e.target as HTMLElement).closest?.('[data-media-key]')?.getAttribute('data-media-key') ?? null
          open(e)
        }}
      >
        {/* Bubbles carry their own time inside, which is the whole point of
            the shape - so the gutter that reserves 42px for it on every other
            row would be 42px of nothing. */}
        {mode === 'classic' && (
          <span className="message-time small muted" title={formatFullTime(message.ts)}>
            {grouped ? '' : timeLabel}
          </span>
        )}

        {/* The avatar column is reserved on every grouped row, not just the
            one that draws an avatar. Rendering this only for the first
            message of a group let the follow-ups slide left into the space
            the avatar would occupy, so a group's second and third lines sat
            out of line with its own first line - visible against any other
            client, where a group's text all shares one left edge. Wrapped
            lines never showed it because they wrap inside message-content,
            which was already in the right place. */}
        {/* A join, a part, a topic change: not somebody speaking, so no face -
            but a small mark in the picture's own column, so the line's text
            starts where every other line's does instead of at the edge. */}
        {mode === 'comfy' && isSystem && !kickEvent && !systemCard && (
          <span className="message-avatar system-mark" aria-hidden>
            <Icon name={SYSTEM_MARKS[message.kind] ?? 'info'} size={16} />
          </span>
        )}
        {comfy && !isSystem && (
          <span
            className={classes('message-avatar', canOpenProfile && !grouped && 'clickable')}
            onClick={canOpenProfile && !grouped ? openProfile : undefined}
            {...(!grouped ? profileHover : {})}
          >
            {/* A follow-up line has no name line to carry its time, so the
                time waits in the gutter where the picture would be, and shows
                when the pointer is on the line. */}
            {mode === 'comfy' && grouped && (
              <span className="gutter-time" title={formatFullTime(message.ts)}>
                {formatTime(message.ts)}
              </span>
            )}
            {!grouped &&
              (message.avatarUrl ? (
                <img
                  src={media(message.avatarUrl)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <span className="avatar-fallback" style={{ background: message.senderColor || nickColor(message.from) }}>
                  {message.from.slice(0, 1).toUpperCase()}
                </span>
              ))}
          </span>
        )}

        <div className="message-content">
          {/* Your own bubble is not labelled with your own name - the side it
              is on already says it, which is the point of having sides. */}
          {/* The service's own colour where it gives one, and the one derived
              from the nick where it does not. Kick sets everybody's, and a
              chat where every name is the same colour is one nobody can
              follow.

              Badges beside it, because on Kick who is talking is half the
              message: a moderator, a two-year subscriber and a stranger read
              as three different things. */}
          {/* Name and badges in one element, because the name is a block in
              comfy and bubble layouts - badges as siblings of it fell to the
              next line and sat in with the message text. They belong to the
              byline, so they live in it. */}
          {!grouped && !isSystem && !own && (
            <span className="message-byline">
              <span
                className={classes('message-from', canOpenProfile && 'clickable')}
                style={{ color: message.senderColor ? readableColor(message.senderColor) : nickColor(message.from) }}
                onClick={canOpenProfile ? openProfile : undefined}
                {...profileHover}
                role={canOpenProfile ? 'button' : undefined}
              >
                {message.isAction ? `* ${message.from}` : message.from}
              </span>
              {/* Beside the name, ahead of the time: a mark on who is talking, as Discord puts its bot pill. */}
              {message.badges?.map((badge) =>
                badge.image && showBadgePictures ? (
                  // The service's own pictures, unless they are turned off. The tooltip
                  // and the alt text say what it is for anybody who cannot see it.
                  <img
                    key={badge.type}
                    className="sender-badge-image"
                    src={media(badge.image)}
                    alt={badge.text}
                    title={badge.count ? `${badge.text} — ${badge.count} months` : badge.text}
                    loading="lazy"
                    draggable={false}
                  />
                ) : // Turned off, a badge that has a word for it is that word and one that has none is nothing.
                badge.image && !(badge.type in ROLE_WORDS) ? null : (
                  <span
                    key={badge.type}
                    className={`sender-badge small ${badge.type}`}
                    title={badge.count ? `${badge.text} — ${badge.count} months` : badge.text}
                  >
                    {badgeLabel(badge)}
                  </span>
                )
              )}
              {/* The time on the name's own line, as Discord does it, in the
                  full form the tooltip also carries. */}
              {mode === 'comfy' && (
                <span className="message-stamp" title={formatFullTime(message.ts)}>
                  {timeLabel}
                </span>
              )}
            </span>
          )}

          {/* Named as well as toned down. The muted body says "less
              important", which a long or unlucky message can say by accident;
              the word says what it actually is. Only where there is a byline
              to put it on - a run of notices is grouped, and the rail down
              the edge is what carries it there. */}
          {notice && !grouped && (
            <span className="notice-tag small">
              <Icon name="smart_toy" size={11} />
              <span>notice</span>
            </span>
          )}

          {/* Said in words as well as in styling. Italics and a tinted edge
              say "not like the others", which is not the same as saying what
              it is - and a private message being mistaken for a public one is
              the failure worth spending a line on. Shown on every whisper,
              grouped or not, because grouping is exactly when the run of
              messages above it might have been public. */}
          {whispered && (
            <span className="whisper-tag small">
              <Icon name="lock" size={11} />
              {/* Who it went to is in the line itself for one we sent - the
                  daemon writes the "@name" the site writes - so the tag says
                  only what kind of message this is. It used to name
                  `message.from`, which on our own whisper is us. */}
              <span>whisper</span>
            </span>
          )}

          {/* A reply names the message it answers; a threaded message names
              the thread it is in. The second is a button, because a thread is
              somewhere you can go - unless this is already the thread, where
              it would only reopen what is on screen. */}
          {/* Inside the thread itself, "in thread" above every reply says what
              the panel's title already says. */}
          {message.replyTo &&
            !(inThread && message.replyTo.thread) &&
            !(inThread && message.replyTo.id === openRoot) &&
            (message.replyTo.thread && !inThread ? (
              <button
                type="button"
                className="reply-preview thread-link small muted"
                onClick={() => void store.openThreadPanel(bufferId, message.replyTo!.id)}
              >
                <Icon name="forum" size={13} />
                <span>In thread</span>
                {message.replyTo.body && (
                  <span className="ellipsis">
                    <ReplyBody text={message.replyTo.body} service={service} channels={channels} />
                  </span>
                )}
              </button>
            ) : service === 'telegram' && message.replyTo.forwarded ? (
              // Where a forwarded message came from, as Telegram says it: "Forwarded from" and the source, which is
              // somewhere to go when it was a post in a channel this account has open.
              (() => {
                const source = message.replyTo
                const open = source.chat && source.id
                return (
                  <div className="tg-forward small">
                    <span className="muted">Forwarded from </span>
                    {open ? (
                      <button
                        type="button"
                        className="tg-forward-source link-button"
                        title="Go to the original"
                        onClick={() =>
                          void store.selectBuffer(source.chat!, true).then(() =>
                            store.jumpToMessage(source.chat!, source.id).then((found) => {
                              if (found) store.setJumpTarget(source.id)
                            })
                          )
                        }
                      >
                        <Icon name="campaign" size={13} />
                        {source.from}
                      </button>
                    ) : (
                      <span className="tg-forward-source">{source.from}</span>
                    )}
                  </div>
                )
              })()
            ) : service === 'telegram' && !message.replyTo.forwarded ? (
              // As Telegram draws an answer: an accent bar, who said it (and where, when it was another channel), what
              // they said, and the quote mark. Going to it is a click, to the other channel if that is where it is.
              <div
                className="tg-quote selectable"
                role="button"
                tabIndex={0}
                title={message.replyTo.chat ? 'Go to the original' : 'Go to the message'}
                onClick={() => {
                  const target = message.replyTo!
                  if (target.chat) {
                    void store.selectBuffer(target.chat, true).then(() =>
                      store.jumpToMessage(target.chat!, target.id).then((found) => {
                        if (found) store.setJumpTarget(target.id)
                      })
                    )
                  } else jumpToReply()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    ;(e.currentTarget as HTMLElement).click()
                  }
                }}
              >
                <div className="tg-quote-from">
                  {message.replyTo.chat && <Icon name="campaign" size={13} />}
                  {message.replyTo.from || 'Message'}
                </div>
                {message.replyTo.body && (
                  <div className="tg-quote-body">
                    <ReplyBody text={message.replyTo.body} service={service} channels={channels} />
                  </div>
                )}
                <Icon name="format_quote" size={16} className="tg-quote-mark" />
              </div>
            ) : (
              <div
                className={classes('reply-preview small muted', replyId && 'reply-jump')}
                onClick={replyId ? jumpToReply : undefined}
                role={replyId ? 'button' : undefined}
                tabIndex={replyId ? 0 : undefined}
                onKeyDown={replyId ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), jumpToReply()) : undefined}
                title={replyId ? 'Go to the message' : undefined}
              >
                {/* A forward is not a reply and does not get the reply's
                    arrow: it is somebody else's message arriving, which is a
                    different thing from an answer to one. Its own word for
                    it, too - until the original is read the row says only
                    "Forwarded", because whose message it was is not in what
                    Discord sends. */}
                <Icon
                  name={
                    message.replyTo.forwarded ? 'forward' : message.replyTo.thread ? 'forum' : 'reply'
                  }
                  size={13}
                />
                {/* The author's own picture where the original is on screen, the
                    way Discord draws a reply. */}
                {original?.avatarUrl && (
                  <img className="reply-avatar" src={media(original.avatarUrl)} alt="" loading="lazy" />
                )}
                <span
                  className="reply-from"
                  style={
                    message.replyTo.forwarded
                      ? undefined
                      : { color: original?.senderColor ? readableColor(original.senderColor) : nickColor(message.replyTo.from) }
                  }
                >
                  {message.replyTo.from}
                </span>
                <span className="ellipsis">
                  <ReplyBody text={quoted} service={service} channels={channels} />
                </span>
                {/* Kick groups a chain of replies under the message it began
                    with; a reply is a way into that conversation. */}
                {!inThread && message.replyTo.threadRoot && (
                  <button
                    type="button"
                    className="reply-thread-open small"
                    title="Open the thread"
                    onClick={(e) => {
                      e.stopPropagation()
                      void store.openThreadPanel(bufferId, message.replyTo!.threadRoot!)
                    }}
                  >
                    <Icon name="forum" size={13} />
                  </button>
                )}
              </div>
            ))}

          {editing ? (
            <div className="message-editor">
              <textarea
                className="text-field message-edit-field"
                autoFocus
                rows={Math.min(8, Math.max(1, draft.split('\n').length))}
                value={draft}
                onFocus={(e) => e.currentTarget.setSelectionRange(draft.length, draft.length)}
                onChange={(e) => {
                  setDraft(e.target.value)
                  setAskDelete(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setAskDelete(false)
                    setEditing(false)
                  } else if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    if (!draft.trim()) {
                      setAskDelete(true)
                      return
                    }
                    if (draft !== message.body) void store.editMessage(bufferId, message.id, draft)
                    setEditing(false)
                  }
                }}
              />
              {askDelete ? (
                <div className="message-edit-hint small">
                  <span>
                    {deletesHereOnly() ? 'Nothing left. Delete the message on this computer instead?' : 'Nothing left. Delete the message instead?'}
                  </span>
                  <button
                    type="button"
                    className="link-button danger-text"
                    onClick={() => {
                      deleteOwn()
                      setAskDelete(false)
                      setEditing(false)
                    }}
                  >
                    Delete
                  </button>
                  <button type="button" className="link-button" onClick={() => setAskDelete(false)}>
                    Keep editing
                  </button>
                </div>
              ) : (
                <div className="message-edit-hint small muted">
                  escape to <button type="button" className="link-button" onClick={() => setEditing(false)}>cancel</button> · enter to{' '}
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      if (!draft.trim()) return setAskDelete(true)
                      if (draft !== message.body) void store.editMessage(bufferId, message.id, draft)
                      setEditing(false)
                    }}
                  >
                    save
                  </button>
                </div>
              )}
            </div>
          ) : kickEvent ? (
            <KickEventCard embed={kickEvent} bufferId={bufferId} />
          ) : callEmbed ? (
            <CallCard embed={callEmbed} bufferId={bufferId} />
          ) : systemCard && isRoomEvent(message) ? (
            // Somebody coming or going is the least of what a room says: one quiet line, not a plate as
            // heavy as a message (#339).
            <span className="room-event-line small">
              <Icon name={SYSTEM_MARKS[message.kind] ?? 'info'} size={14} />
              <span>{renderBody()}</span>
            </span>
          ) : systemCard ? (
            <NotificationCard icon={SYSTEM_MARKS[message.kind] ?? 'info'} warning={isWarning(message.kind, message.id)}>
              {renderBody()}
            </NotificationCard>
          ) : (
            renderBody()
          )}

          {parts.quoteBlocks.map((quote, i) => (
            <blockquote key={`q${i}`} className="quote-block selectable">
              {quote}
            </blockquote>
          ))}

          {parts.codeBlocks.map((code, i) => (
            <pre key={`c${i}`} className="code-block selectable">
              {code}
            </pre>
          ))}

          {(message.embeds || []).map((embed, i) => {
            if (embed.kind === 'gif' || embed.kind === 'call' || isKickEvent(embed)) return null
            if (embed.kind === 'invite') {
              return <InviteCard key={`e${i}`} embed={embed} accountId={store.accountFor(bufferId)?.id ?? ''} />
            }
            // C15: chosen strictly by `kind === 'meet'` or a validated `meet.google.com` join URL,
            // never by the remote-controlled `provider` string; always displays the parsed join address.
            if (isMeetCard(embed)) {
              const meetJoin = meetCardJoinLink(embed)
              const shownAddress = meetJoin ? `meet.google.com/${meetJoin.code}` : embed.description
              return (
                <div key={`e${i}`} className="invite-card meet-card selectable">
                  <div className="meet-card-badge" aria-hidden="true">
                    <Icon name="videocam" size={22} />
                  </div>
                  <div className="invite-card-text">
                    <div className="invite-card-name ellipsis">{embed.title || 'Google Meet'}</div>
                    <div className="small muted ellipsis">{shownAddress}</div>
                  </div>
                  <div className="meet-card-actions">
                    {meetJoin && (
                      <button
                        type="button"
                        className="icon-button"
                        title="Copy meeting link"
                        onClick={() => {
                          void window.moho.copyText(meetJoin.url)
                          store.toast('info', 'Meeting link copied')
                        }}
                      >
                        <Icon name="content_copy" size={16} />
                      </button>
                    )}
                    {/* A call that is over (or has no valid Meet join address) has nowhere to go. */}
                    {meetJoin && (
                      <>
                        <button
                          type="button"
                          className="icon-button"
                          title="Join with video"
                          onClick={(ev) => {
                            void store.requestGoogleMeetCall(bufferId, meetJoin.url, {
                              video: true,
                              anchor: rectAnchor(ev.currentTarget)
                            })
                          }}
                        >
                          <Icon name="videocam" size={16} />
                        </button>
                        <button
                          type="button"
                          className="button primary invite-card-join"
                          onClick={(ev) => {
                            void store.requestGoogleMeetCall(bufferId, meetJoin.url, {
                              video: false,
                              anchor: rectAnchor(ev.currentTarget)
                            })
                          }}
                        >
                          {embed.cta?.label || 'Join'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            }
            if (service === 'telegram') {
              return <LinkCard key={`e${i}`} embed={embed} bufferId={bufferId} messageId={message.id} />
            }
            return (
            <div
              key={`e${i}`}
              className={classes('rich-embed selectable', embed.kind === 'notice' && 'notice')}
              style={{ borderLeftColor: embedColor(embed.color) || 'var(--outline-strong)' }}
            >
              {embed.provider && <div className="rich-embed-provider small muted">{embed.provider}</div>}
              {embed.author && <div className="rich-embed-author small">{embed.author}</div>}
              {embed.title && embed.kind === 'notice' && (
                <div className="rich-embed-title notice-title">
                  <Icon name={embed.icon === 'warning' ? 'warning' : 'campaign'} size={16} color={embedColor(embed.color) || undefined} />
                  {embed.title}
                </div>
              )}
              {embed.kind === 'notice' && embed.timestamp && Number.isFinite(Date.parse(embed.timestamp)) && (
                <div className="small muted" title={formatFullTime(Math.floor(Date.parse(embed.timestamp) / 1000))}>
                  {formatRelativeTime(Math.floor(Date.parse(embed.timestamp) / 1000))}
                </div>
              )}
              {embed.title && embed.kind !== 'notice' &&
                (embed.url ? (
                  <a
                    className="rich-embed-title"
                    href={embed.url}
                    onClick={(ev) => {
                      ev.preventDefault()
                      if (isDeepLink(embed.url!)) store.followDeepLink(embed.url!, undefined, rectAnchor(ev.currentTarget))
                      else void window.moho.openExternal(embed.url!)
                    }}
                  >
                    {embed.title}
                  </a>
                ) : (
                  <div className="rich-embed-title">{embed.title}</div>
                ))}
              {embed.description && (
                <div className="rich-embed-desc small">
                  <RichText
                    html={formatMessage(embed.description, { service, channels, markdownEscapes: service === 'discord' || service === 'fluxer' })}
                    ownMarkup
                    onOpenChannel={(id) => void store.selectBuffer(id, true)}
                    onOpenLink={(url, anchor) => store.followDeepLink(url, undefined, anchor)}
                  />
                </div>
              )}
              {!!embed.fields?.length && (
                <div className="rich-embed-fields small">
                  {embed.fields.map((f, k) => (
                    <div key={k} className="rich-embed-field">
                      <div className="rich-embed-field-name">{f.name}</div>
                      {/* Markdown on Discord, like the description above; plain text elsewhere. */}
                      {service === 'discord' || service === 'fluxer' ? (
                        <RichText
                          html={formatMessage(f.value, { service, channels, markdownEscapes: true })}
                          ownMarkup
                          onOpenChannel={(id) => void store.selectBuffer(id, true)}
                          onOpenLink={(url, anchor) => store.followDeepLink(url, undefined, anchor)}
                        />
                      ) : (
                        <div>{f.value}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {embed.footer && <div className="rich-embed-footer small muted">{embed.footer}</div>}
              {embed.cta && (
                <button
                  type="button"
                  className={classes('rich-embed-cta', embed.color === 0xda373c && 'danger')}
                  disabled={!embed.cta.url}
                  onClick={(ev) => {
                    const target = embed.cta?.url
                    if (!target) return
                    if (target.startsWith('moho:jump')) jumpTo(target)
                    else if (isDeepLink(target)) store.followDeepLink(target, undefined, rectAnchor(ev.currentTarget))
                    else void window.moho.openExternal(target)
                  }}
                >
                  {embed.cta.label}
                </button>
              )}
              {/* The picture the card is about, where the card brought one
                  of its own. A Matrix link preview is unfurled by the
                  homeserver and arrives as a file the daemon has already
                  fetched - so there is nothing to sniff and nothing to pair
                  it with, unlike Discord's below. */}
              {embed.imageUrl && !embedMedia.claimed.has(i) && (
                <img
                  className="rich-embed-image"
                  src={media(embed.imageUrl)}
                  alt=""
                  loading="lazy"
                  onClick={(ev) => {
                    if (!embed.url) return
                    if (isDeepLink(embed.url)) store.followDeepLink(embed.url, undefined, rectAnchor(ev.currentTarget))
                    else void window.moho.openExternal(embed.url)
                  }}
                />
              )}
              {embedMedia.claimed.has(i) && (
                <div className="rich-embed-media">
                  <MediaEmbed
                    item={embedMedia.claimed.get(i)!}
                    autoplay={mediaAutoplay}
                    loop={mediaLoop}
                    bufferId={bufferId}
                    messageId={message.id}
                    from={message.from}
                    onOpenInDiscord={(b, m) => void store.openInDiscord(b, m)}
                  />
                </div>
              )}
            </div>
            )
          })}

          {/* Pictures and videos that came together are laid out together:
              two side by side, three with the first tall, four in a square,
              as Discord and Element have them. One alone, or files that are
              not pictures, keep the row they always had. */}
          {tiled.length >= 2 && (
            <div className={`media-grid n${Math.min(tiled.length, 6)}`}>
              {tiled.map(({ att, i }) => (
                <MediaEmbed
                  key={`att-${i}-${att.path || att.url || att.filename}`}
                  attachment={att}
                  tile
                  autoplay={mediaAutoplay}
                  loop={mediaLoop}
                  bufferId={bufferId}
                  messageId={message.id}
                  from={message.from}
                  onOpenInDiscord={(b, m) => void store.openInDiscord(b, m)}
                  onRefresh={(b, m) => store.refreshAttachments(b, m)}
                  onStale={(b, m) => store.resignWhenIdle(b, m)}
                  onEdit={canEditDelete ? beginEdit : undefined}
                />
              ))}
            </div>
          )}

          {(rowed.length > 0 || embedMedia.loose.length > 0) && (
            <div className="media-row">
              {/* Files nobilis described: mimetype and dimensions known up
                  front, so these lay out without waiting on bytes. */}
              {rowed.map(({ att, i }) => (
                <MediaEmbed
                  key={`att-${i}-${att.path || att.url || att.filename}`}
                  attachment={att}
                  autoplay={mediaAutoplay}
                  loop={mediaLoop}
                  bufferId={bufferId}
                  messageId={message.id}
                  from={message.from}
                  onOpenInDiscord={(b, m) => void store.openInDiscord(b, m)}
                  onRefresh={(b, m) => store.refreshAttachments(b, m)}
                  onStale={(b, m) => store.resignWhenIdle(b, m)}
                  onEdit={canEditDelete ? beginEdit : undefined}
                />
              ))}
              {/* Links someone typed, unfurled from the body. Still needed
                  alongside attachments: a pasted image URL is not an
                  attachment, and pre-existing scrollback predates the
                  attachment list and carries its media inline. */}
              {embedMedia.loose.map((item) => (
                <MediaEmbed
                  key={item.url}
                  item={item}
                  autoplay={mediaAutoplay}
                  loop={mediaLoop}
                  bufferId={bufferId}
                  messageId={message.id}
                  from={message.from}
                  onOpenInDiscord={(b, m) => void store.openInDiscord(b, m)}
                  // A Discord link somebody typed lapses like any other, and
                  // the daemon signs it again in the text - in a Discord
                  // conversation, the only place it can ask from.
                  onRefresh={bufferId.startsWith('discord:') ? (b, m) => store.refreshAttachments(b, m) : undefined}
                  onStale={bufferId.startsWith('discord:') ? (b, m) => store.resignWhenIdle(b, m) : undefined}
                />
              ))}
            </div>
          )}

          {/* What the message is for, on a great many bot messages: the
              prose is a caption and the button is the thing. Above the
              reactions because it belongs to the message rather than being a
              response to it. */}
          {(message.components?.length ?? 0) > 0 && (
            <MessageControls
              components={message.components!}
              bufferId={bufferId}
              messageId={message.id}
            />
          )}

          {(message.reactions?.length ?? 0) > 0 && (
            <div className="reaction-row">
              {message.reactions!.map((r) => (
                <ReactionPill
                  key={r.emoji}
                  reaction={r}
                  bufferId={bufferId}
                  messageId={message.id}
                  popped={popped.has(r.emoji)}
                />
              ))}
              {canReact && (
                <button
                  type="button"
                  className="reaction-pill add"
                  title="Add a reaction"
                  onClick={() => setPickerOpen(true)}
                >
                  <Icon name="add_reaction" size={14} />
                </button>
              )}
            </div>
          )}

          {/* While the file is going. Never at the same time as the failure
              below: an upload that ended cleared this, and one that failed
              cleared it on the way to setting that. */}
          {message.upload && (
            <UploadMeter
              phase={message.upload.phase}
              bytes={message.upload.bytes}
              host={message.upload.host}
              since={message.upload.since}
              sent={message.upload.sent}
              total={message.upload.total}
              files={message.upload.files}
            />
          )}

          {message.pending && message.slowmodeUntil && (
            <SlowmodeQueued until={message.slowmodeUntil} onCancel={() => store.cancelQueuedSend(bufferId, message.id)} />
          )}
          {message.failed && (
            <div className="send-failed-actions small">
              <button
                type="button"
                className="send-failed small"
                onClick={() => store.retrySend(message.id)}
                title={message.errorText}
              >
                <Icon name="error" size={13} /> Failed to send — retry
              </button>
              <button type="button" className="send-discard small" onClick={() => store.discardFailed(message.id)}>
                <Icon name="delete" size={13} /> Delete
              </button>
            </div>
          )}

          {/* Inside the bubble, at its foot. On a phone the time is part of
              the bubble rather than a column beside it, and a column is
              exactly what cannot exist once messages sit on both sides. */}
          {bubbles && !isSystem && (
            <span className="bubble-time small" title={formatFullTime(message.ts)}>
              {timeLabel}
            </span>
          )}

          {/* The way into a thread from the message it grew out of. A count
              rather than a label, because the number is what makes somebody
              open it - "3 replies" is an invitation and "thread" is furniture. */}
          {!inThread && !!threadReplies && (
            <button
              type="button"
              className="thread-open small"
              onClick={() => void store.openThreadPanel(bufferId, message.id)}
            >
              <Icon name="forum" size={13} />
              {threadReplies === 1 ? '1 reply' : `${threadReplies} replies`}
            </button>
          )}
        </div>

        {/* Who has read this far. Element puts these against the last message
            each person has reached, which is the only placement that answers
            the question people actually ask of them - not "did they see this
            one" but "where has everybody got to". */}
        {readers && readers.length > 0 && <ReadMarkers readers={readers} />}

        {/* Hover toolbar: quick reactions, add-reaction, reply, edit, copy,
            more. Not on a line that is not a message - a join, a notice - or
            one that has not been sent: there is nothing yet to react to or
            answer. */}
        {!isSystem && !message.pending && !message.failed && (
        <div className="hover-toolbar">
          {/* Steam reacts with its own emoticons and stickers, so the
              one-click row of Unicode emoji is not offered there. */}
          {/* Kiwi Farms takes only its own reactions: the first few of them, as the site's pictures. */}
          {canReact &&
            service === 'sneedchat' &&
            sneedchatReactions.slice(0, 4).map((r) => (
              <button
                key={r.id}
                type="button"
                className="toolbar-button"
                title={`React ${r.name}`}
                onClick={() => void store.toggleReaction(bufferId, message.id, `[emote:${r.id}:${r.name}]`, true)}
              >
                {r.url ? <img className="reaction-emoji" src={media(r.url)} alt={r.name} /> : r.name}
              </button>
            ))}
          {canReact &&
            service !== 'steam' &&
            service !== 'sneedchat' &&
            quick.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="toolbar-button"
                title={`React ${emoji}`}
                onClick={() => void store.toggleReaction(bufferId, message.id, emoji, true)}
              >
                {emoji}
              </button>
            ))}
          {canReact && (
            <button
              ref={reactButtonRef}
              type="button"
              className="toolbar-button"
              title="Add a reaction"
              onClick={() => setPickerOpen(true)}
            >
              <Icon name="add_reaction" size={15} />
            </button>
          )}
          {service !== 'steam' && (
            <button type="button" className="toolbar-button" title="Reply" onClick={reply}>
              <Icon name="reply" size={15} />
            </button>
          )}
          {canEditDelete && (
            <button
              type="button"
              className="toolbar-button"
              title="Edit"
              onClick={() => {
                setDraft(message.body)
                setEditing(true)
              }}
            >
              <Icon name="edit" size={15} />
            </button>
          )}
          {message.body && (
            <button
              type="button"
              className="toolbar-button"
              title="Copy text"
              onClick={() => void window.moho.copyText(message.body)}
            >
              <Icon name="content_copy" size={15} />
            </button>
          )}
          <button type="button" className="toolbar-button" title="More" onClick={open}>
            <Icon name="more_horiz" size={15} />
          </button>
        </div>
        )}
      </div>

      {pickerOpen && (
        <EmojiPicker
          anchor={reactButtonRef.current}
          // Kiwi Farms reacts with its own short set and nothing else.
          customEmoji={service === 'sneedchat' ? sneedchatReactions : bufferEmoji}
          accountId={store.accountFor(bufferId)?.id}
          // Steam reacts with what the account was given and nothing else: its
          // emoticons, and its stickers on their own tab.
          bufferId={service === 'steam' ? bufferId : undefined}
          fixedSet={service === 'steam' || service === 'sneedchat'}
          stickers={service === 'steam' ? steamStickers : undefined}
          onSticker={
            service === 'steam'
              ? (sticker) => {
                  void store.toggleReaction(bufferId, message.id, `[steam:sticker:${sticker.name}]`, true)
                  setPickerOpen(false)
                }
              : undefined
          }
          onSelect={(emoji) => {
            void store.toggleReaction(bufferId, message.id, emoji, true)
            setPickerOpen(false)
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {menu && <ContextMenu x={menu.x} y={menu.y} entries={entries} onClose={close} />}
      {inviting && (
        <SneedchatInvite
          accountId={bufferId.split('|')[0]}
          person={{ id: message.senderId ?? '', name: message.from }}
          onClose={() => setInviting(false)}
        />
      )}
      {forwarding && (
        <ForwardPicker
          bufferId={bufferId}
          messageId={message.id}
          onClose={() => setForwarding(false)}
        />
      )}
      {startingThread && (
        <ReasonPrompt
          title="Start a thread"
          detail="Give the thread a name. It will open as a conversation under this channel."
          placeholder="Thread name"
          confirmLabel="Create"
          onCancel={() => setStartingThread(false)}
          onConfirm={(name) => {
            setStartingThread(false)
            if (!name.trim()) return
            void window.moho
              .rpc<{ bufferId: string }>('startFluxerThread', { bufferId, messageId: message.id, name })
              .then((r) => store.selectBuffer(r.bufferId, true))
              .catch((e: Error) => store.toast('error', e.message))
          }}
        />
      )}
      {sourceOpen && (
        <EventSource bufferId={bufferId} messageId={message.id} onClose={() => setSourceOpen(false)} />
      )}
      {telegramReport?.options && (
        <Modal title={telegramReport.title || 'Report'} icon="flag" className="reason-prompt report-reasons" onClose={() => setTelegramReport(null)}>
          <p className="small muted">This goes to Telegram&rsquo;s moderators, with the message. Pick the reason that fits.</p>
          <div className="card tool-list report-reasons-list">
            {telegramReport.options.map((o) => (
              <button key={o.option} type="button" className="setting-row report-reason" onClick={() => reportToTelegram(o.option)}>
                <span className="setting-text">{o.label}</span>
                <Icon name="chevron_right" size={18} />
              </button>
            ))}
          </div>
        </Modal>
      )}
      {telegramReport?.comment && (
        <ReasonPrompt
          title={`Report ${message.from}’s message`}
          detail="Telegram asks for a few words about what is wrong. Its moderators see them with the message."
          placeholder="What is wrong with this message"
          confirmLabel="Report"
          optional={telegramReport.optional}
          danger
          onCancel={() => setTelegramReport(null)}
          onConfirm={(reason) => reportToTelegram(telegramReport.option ?? '', reason)}
        />
      )}
      {reporting && (
        <ReasonPrompt
          title={`Report ${message.from}’s message`}
          detail="This goes to the people who run your homeserver, with the message and the room it is in. They see your reason and nothing else you have not said."
          placeholder="What is wrong with this message"
          confirmLabel="Report"
          danger
          onCancel={() => setReporting(false)}
          onConfirm={(reason) => {
            setReporting(false)
            void store
              .reportMatrixMessage(bufferId, message.id, reason)
              .then(() => store.toast('info', 'Reported to your homeserver'))
              .catch((e: Error) => store.toast('error', e.message))
          }}
        />
      )}
    </>
  )
}

/** One step of reporting a message to Telegram, as the daemon answers it. */
interface TelegramReportStep {
  done?: boolean
  title?: string
  options?: { label: string; option: string }[]
  comment?: boolean
  optional?: boolean
  option?: string
}

/** What the first word of an emoji's name is, for the ones the picker knows: what a reaction is called when it is not a custom one. */
const UNICODE_NAMES: ReadonlyMap<string, string> = new Map(
  COMMON_EMOJI.flatMap((e) => {
    const name = e.name.split(/\s+/)[0]
    // The picture form carries a selector some clients leave off.
    return [[e.emoji, name] as const, [e.emoji.replace(/\uFE0F$/, ''), name] as const]
  })
)

/** Who reacted, once asked, kept briefly so pointing at the same reaction twice is one question. */
const reactorCache = new Map<string, { at: number; count: number; names: string[] }>()
const REACTORS_KEPT_MS = 30_000

/**
 * One reaction under a message, with the sentence Discord shows over it: who
 * reacted, and with what. The names are asked for when the pointer has stayed
 * a moment, not carried on every message - the services that can say do so only
 * on request, and most reactions are never pointed at.
 */
function ReactionPill({
  reaction: r,
  bufferId,
  messageId,
  popped
}: {
  reaction: { emoji: string; count: number; me: boolean; animated?: boolean }
  bufferId: string
  messageId: string
  popped: boolean
}): JSX.Element {
  const store = useStore()
  const [tip, setTip] = useState(false)
  const [names, setNames] = useState<string[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const label = reactionLabel(r.emoji, UNICODE_NAMES)
  const sentence = reactorsSentence(label, names, r.count)

  const ask = (): void => {
    const service = store.accountFor(bufferId)?.service
    if (service !== 'discord' && service !== 'fluxer' && service !== 'matrix' && service !== 'telegram' && service !== 'sneedchat') return
    const key = `${bufferId}|${messageId}|${r.emoji}`
    const kept = reactorCache.get(key)
    if (kept && kept.count === r.count && Date.now() - kept.at < REACTORS_KEPT_MS) {
      setNames(kept.names)
      return
    }
    void window.moho
      .rpc<{ users: { name: string }[] }>('listReactors', { bufferId, messageId, emoji: r.emoji })
      .then((answer) => {
        const list = (answer.users ?? []).map((u) => u.name)
        reactorCache.set(key, { at: Date.now(), count: r.count, names: list })
        setNames(list)
      })
      // An older daemon has no such question, and a refusal is not worth a
      // toast over a tooltip: the count is still said.
      .catch(() => {})
  }

  return (
    <button
      type="button"
      className={classes('reaction-pill', r.me && 'mine', popped && 'pop')}
      onClick={() => void store.toggleReaction(bufferId, messageId, r.emoji, !r.me)}
      onMouseEnter={() => {
        setTip(true)
        timer.current = setTimeout(ask, 250)
      }}
      onMouseLeave={() => {
        setTip(false)
        if (timer.current) clearTimeout(timer.current)
      }}
      aria-label={sentence}
    >
      <ReactionEmoji emoji={r.emoji} service={store.accountFor(bufferId)?.service} />
      <span className="small">{r.count}</span>
      {tip && (
        <span className="reaction-tip small" role="tooltip">
          {sentence}
        </span>
      )}
    </button>
  )
}

/**
 * A reaction's picture. Discord's custom emoji are fetched by id from its CDN
 * as WebP, which is animated for the ones that move (`animated=true` in the
 * address, so nothing has to be known about each one), and a Unicode emoji is
 * just text.
 *
 * Without this branch every custom reaction was drawn as its literal token
 * beside the count.
 */
function ReactionEmoji({ emoji, service }: { emoji: string; service?: string }): JSX.Element {
  const media = useMediaUrl()
  // Steam's, held as a token naming the emoticon or sticker.
  if (service === 'steam') {
    const steam = steamTokenOf(emoji)
    if (steam) return <img className="reaction-emoji" src={media(steamPictureUrl(steam.kind, steam.name))} alt={steam.name} />
  }
  // Kiwi Farms', held with the site's name for it and the picture the daemon cached.
  if (service === 'sneedchat') {
    const sneed = sneedchatReactionOf(emoji)
    if (sneed) return sneed.path ? <img className="reaction-emoji" src={media(sneed.path)} alt={sneed.title || sneed.code} /> : <span>{sneed.title || sneed.code}</span>
  }
  // Stoat, Fluxer, Mattermost and Slack: only accepted on their own service (C2).
  if (service === 'stoat' || service === 'fluxer' || service === 'mattermost' || service === 'slack') {
    const own = serviceEmojiOf(emoji, service)
    if (own) return <img className="reaction-emoji" src={media(own.path)} alt={own.name} />
  }
  if (service === 'discord') {
    const custom = emoji.match(/^<?a?:?([A-Za-z0-9_~]{2,32}):(\d+)>?$/)
    if (custom) return <img className="reaction-emoji" src={media(discordEmojiUrl(custom[2]))} alt={custom[1]} />
  }
  return <span>{emoji}</span>
}

function twitchAct(
  store: ReturnType<typeof useStore>,
  bufferId: string,
  message: ChatMessage,
  action: string,
  extra: Record<string, unknown> = {},
  done?: string
): void {
  void window.moho
    .rpc('twitchModerate', { bufferId, action, login: message.from.toLowerCase(), userId: message.senderId, ...extra })
    .then(() => done && store.toast('info', done))
    .catch((e: Error) => store.toast('error', e.message))
}

/** A Sneedchat moderator's actions on whoever wrote a message: by their name, which the daemon knows them by. */
function sneedchatModerationEntries(message: ChatMessage, bufferId: string, store: ReturnType<typeof useStore>): MenuEntry[] {
  const who = message.from
  return [
    { label: `Mute ${who} for an hour`, icon: 'volume_off', onClick: () => void store.sneedchatModerate(bufferId, who, 'mute', 60) },
    { label: `Mute ${who} for a day`, icon: 'volume_off', onClick: () => void store.sneedchatModerate(bufferId, who, 'mute', 24 * 60) },
    { label: `Ban ${who} from this room`, icon: 'block', danger: true, onClick: () => void store.sneedchatModerate(bufferId, who, 'ban') },
    { label: `Ban ${who} from the whole chat`, icon: 'block', danger: true, onClick: () => void store.sneedchatModerate(bufferId, who, 'ban', undefined, true) },
    { label: `Lift ${who}'s mute or ban`, icon: 'check_circle', onClick: () => void store.sneedchatModerate(bufferId, who, 'lift') }
  ]
}

function twitchModerationEntries(message: ChatMessage, bufferId: string, store: ReturnType<typeof useStore>): MenuEntry[] {
  const act = (action: string, extra: Record<string, unknown> = {}, done?: string): void => twitchAct(store, bufferId, message, action, extra, done)
  const timeout = (label: string, seconds: number): MenuEntry => ({
    label: `Time out ${label}`,
    icon: 'timer',
    onClick: () => act('timeout', { seconds }, `${message.from} timed out for ${label}`)
  })
  return [
    { separator: true },
    ...(message.id
      ? ([{ label: 'Remove message', icon: 'delete', danger: true, onClick: () => act('delete', { messageId: message.id }) }] as MenuEntry[])
      : []),
    timeout('1 minute', 60),
    timeout('10 minutes', 600),
    timeout('1 hour', 3600),
    timeout('1 day', 86400),
    { label: `Shout out ${message.from}`, icon: 'campaign', onClick: () => act('shoutout', {}, `Shouted out ${message.from}`) },
    { label: `Ban ${message.from}`, icon: 'gavel', danger: true, onClick: () => act('ban', {}, `${message.from} banned`) },
    { label: `Unban ${message.from}`, icon: 'lock_open', onClick: () => act('unban', {}, `${message.from} can chat again`) }
  ] as MenuEntry[]
}

function moderationEntries(
  message: ChatMessage,
  permissions: { canKick?: boolean; canBan?: boolean; canMute?: boolean },
  bufferId: string,
  store: ReturnType<typeof useStore>
): MenuEntry[] {
  // Targeted at the sender's real protocol id, never their display name -
  // display names collide and can be changed at will.
  const userId = message.senderId
  if (!userId) return []
  const telegram = store.accountFor(bufferId)?.service === 'telegram'
  const call = (method: string): void => {
    const account = store.accountFor(bufferId)
    if (!account) return
    // Telegram's three are one call that names which.
    const asked = telegram
      ? window.moho.rpc('moderateTelegramMember', { bufferId, userId, action: method.replace('MatrixMember', '') })
      : window.moho.rpc(method, { accountId: account.id, bufferId, userId })
    void asked.catch((e: Error) => store.toast('error', e.message))
  }
  const out: MenuEntry[] = []
  if (permissions.canMute)
    out.push({ label: 'Mute sender', icon: 'volume_off', onClick: () => call('muteMatrixMember') })
  if (permissions.canKick)
    out.push({ label: 'Kick sender', icon: 'logout', danger: true, onClick: () => call('kickMatrixMember') })
  if (permissions.canBan) {
    out.push({ label: 'Ban sender', icon: 'gavel', danger: true, onClick: () => call('banMatrixMember') })
    // Reachable only from here, not the member list: a banned user is no
    // longer a member, so their scrollback is the one place left to find them.
    out.push({ label: 'Unban sender', icon: 'lock_open', onClick: () => call('unbanMatrixMember') })
  }
  return out
}

/**
 * The buttons and menus a service put on a message.
 *
 * Drawn in the rows they were laid out in, because that is information: a bot
 * that put five buttons on one row and one underneath meant the last one to
 * stand apart, and flattening them into a line loses which is which.
 *
 * A link button is a link and nothing else - it opens a page and tells nobody
 * it was pressed - so it is drawn as one rather than sent back to the service.
 */
function MessageControls({
  components,
  bufferId,
  messageId
}: {
  components: MessageComponent[]
  bufferId: string
  messageId: string
}): JSX.Element {
  const store = useStore()
  const rows = new Map<number, MessageComponent[]>()
  for (const c of components) {
    const row = c.row ?? 0
    rows.set(row, [...(rows.get(row) ?? []), c])
  }

  return (
    <div className="component-rows">
      {[...rows.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([row, controls]) => (
          <div key={row} className="component-row">
            {controls.map((c, i) =>
              c.kind === 'select' ? (
                <select
                  key={c.customId ?? i}
                  className="component-select"
                  defaultValue=""
                  disabled={c.disabled}
                  onChange={(e) => {
                    if (!c.customId || !e.target.value) return
                    store.useComponent(bufferId, messageId, c.customId, true, [e.target.value])
                  }}
                >
                  <option value="" disabled>
                    {c.placeholder || 'Choose…'}
                  </option>
                  {(c.options ?? []).map((o) => (
                    <option key={o.value} value={o.value} title={o.description}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : c.style === 'link' && c.url ? (
                <a
                  key={c.url}
                  className="component-button link"
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(ev) => {
                    if (c.url && isDeepLink(c.url)) {
                      ev.preventDefault()
                      store.followDeepLink(c.url, undefined, rectAnchor(ev.currentTarget))
                    }
                  }}
                >
                  {c.emoji && <ReactionEmoji emoji={c.emoji} service={store.accountFor(bufferId)?.service} />}
                  <span className="ellipsis">{c.label || c.url}</span>
                  <Icon name="open_in_new" size={13} />
                </a>
              ) : (
                <button
                  key={c.customId ?? i}
                  type="button"
                  className={classes('component-button', c.style)}
                  disabled={c.disabled || !c.customId}
                  onClick={() => c.customId && store.useComponent(bufferId, messageId, c.customId, false, [])}
                >
                  {c.emoji && <ReactionEmoji emoji={c.emoji} service={store.accountFor(bufferId)?.service} />}
                  <span className="ellipsis">{c.label || 'Press'}</span>
                </button>
              )
            )}
          </div>
        ))}
    </div>
  )
}

/**
 * Keeps one malformed or throwing message row from crashing the whole window (C2).
 * Falls back to rendering the sender and body as plain text so the rest of the
 * conversation stays readable and usable.
 */
export class MessageRowErrorBoundary extends Component<
  { message: Pick<ChatMessage, 'id' | 'from' | 'body' | 'html'>; children?: ReactNode },
  { failed: boolean; resetKey: string }
> {
  state = { failed: false, resetKey: '' }

  static keyFor(message: Pick<ChatMessage, 'id' | 'from' | 'body' | 'html'>): string {
    return `${message.id}\0${message.body ?? ''}\0${message.html ?? ''}`
  }

  static getDerivedStateFromProps(
    props: { message: Pick<ChatMessage, 'id' | 'from' | 'body' | 'html'> },
    state: { failed: boolean; resetKey: string }
  ): { failed: boolean; resetKey: string } | null {
    const key = MessageRowErrorBoundary.keyFor(props.message)
    if (key !== state.resetKey) {
      return { failed: false, resetKey: key }
    }
    return null
  }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    // Log only the error type/message, never the message text (D9, C13).
    console.error(`[moho] message row render failed: ${error.name}: ${error.message}`)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const { message } = this.props
    return (
      <div className="message-row selectable" data-msg-id={message.id}>
        <div className="message-content">
          {message.from ? <span className="message-sender">{message.from} </span> : null}
          <span className="message-body selectable">{message.body || ''}</span>
        </div>
      </div>
    )
  }
}

function GuardedMessageRow(props: Props): JSX.Element {
  return (
    <MessageRowErrorBoundary message={props.message}>
      <MessageRowBody {...props} />
    </MessageRowErrorBoundary>
  )
}

/**
 * A row only redraws when its own message does.
 *
 * Without this every row in the log rebuilt whenever anything in the client
 * changed - a message in another channel, somebody's presence, a toast - and
 * the cost of that grows with how much of the conversation is on screen. The
 * props above are the whole of what a row draws from, and all of them are
 * either values or references held steady by whoever draws the list.
 */
export const MessageRow = memo(GuardedMessageRow)

/** How far one of your own messages got: one tick sent, two delivered, two filled in read. */
function DeliveryTick({ delivery }: { delivery: 'sent' | 'delivered' | 'read' }): JSX.Element {
  const words = { sent: 'Sent', delivered: 'Delivered', read: 'Read' }[delivery]
  return (
    <span className={classes('delivery-tick', `delivery-${delivery}`)} title={words} aria-label={words}>
      {' '}
      <Icon name={delivery === 'sent' ? 'check' : 'done_all'} size={13} fill={delivery === 'read'} />
    </span>
  )
}

/**
 * "(edited)", which opens what the message said before each edit, where moho saw them happen (an edit made before
 * moho had the message has no earlier version here).
 */
function SlowmodeQueued({ until, onCancel }: { until: number; onCancel: () => void }): JSX.Element {
  const [left, setLeft] = useState(() => Math.max(1, Math.ceil((until - Date.now()) / 1000)))
  useEffect(() => {
    const tick = (): void => setLeft(Math.max(1, Math.ceil((until - Date.now()) / 1000)))
    tick()
    const id = setInterval(tick, 500)
    return () => clearInterval(id)
  }, [until])
  return (
    <div className="send-actions slowmode-queued" role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
      <span className="spinner" aria-hidden="true" />
      <span className="small muted">Slow mode — sending in {left}s…</span>
      <button type="button" className="send-discard small" onClick={onCancel}>
        <Icon name="close" size={13} /> Cancel
      </button>
    </div>
  )
}

function EditedTag({ bufferId, messageId, body, editedTs }: { bufferId: string; messageId: string; body: string; editedTs?: number }): JSX.Element {
  const [versions, setVersions] = useState<{ body: string; replacedAt: number }[] | null>(null)
  const open = (): void => {
    void window.moho
      .rpc<{ body: string; replacedAt: number }[]>('getEditHistory', { bufferId, messageId })
      .then(setVersions)
      .catch(() => setVersions([]))
  }
  return (
    <>
      <button
        type="button"
        className="edited-tag small muted"
        title={editedTs ? `Edited ${formatFullTime(editedTs)}. Show earlier versions` : 'Edited. Show earlier versions'}
        onClick={(e) => {
          e.stopPropagation()
          open()
        }}
      >
        {' '}
        (edited)
      </button>
      {versions &&
        createPortal(
          <Modal title="Edit history" icon="history" className="modal" onClose={() => setVersions(null)}>
            {versions.length === 0 ? (
              <p className="small muted">It was edited before moho had it, so its earlier words are not here.</p>
            ) : (
              <ol className="edit-history">
                {versions.map((v, i) => (
                  <li key={i}>
                    <div className="selectable">{v.body}</div>
                    <div className="small muted">Replaced {formatFullTime(v.replacedAt)}</div>
                  </li>
                ))}
                <li className="edit-history-now">
                  <div className="selectable">{body}</div>
                  <div className="small muted">Now</div>
                </li>
              </ol>
            )}
          </Modal>,
          document.body
        )}
    </>
  )
}
