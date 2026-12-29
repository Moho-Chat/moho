import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { eventRuns, runSummary } from '../lib/searchmarks'
import { Icon } from './Icon'
import { MessageRow, useRowContext, type MessageMode } from './MessageRow'
import { LiveCards } from './LiveCards'
import { PinnedBar } from './PinnedBar'
import { SneedchatStream } from './SneedchatStream'
import { CallView } from './CallView'
import { CallStage, GoogleChatHuddleBar, RoomCallBar, StoatCallBar } from './CallStage'
import { StreamStage } from './StreamStage'
import { ServiceBanner } from './ServiceBanner'
import { ConversationNotice } from './ConversationNotice'
import { RouteAccount, useStrictRoute } from '../lib/route'
import { useChat, usePref, useStore } from '../state/hooks'
import { buildChannelIndex, channelIndexKey, dayLabel, formatTime, isChatKind, startsNewDay, dayOf } from '../lib/util'
import type { ChannelIndex } from '../lib/format'
import { applyRemoved, type RemovedMessages } from '../lib/moderation'
import { applyFilters, FILTERS_PREF, parseFilterStore, ruleName, rulesFor, type FilterRule } from '../lib/messagefilters'
import type { ChatMessage } from '../state/store'

/**
 * A log-style message view - nick-coloured senders, timestamps, a highlighted
 * row background for mentions - rather than chat bubbles, matching IRC client
 * convention.
 *
 * Scrolling is Discord-style "sticky": the view stays pinned to the bottom
 * while the user is near it, and stops auto-scrolling the moment they scroll
 * away, surfacing a "Jump to present" bar instead. Two thresholds rather than
 * one, because a single cutoff makes that bar flicker when the user parks the
 * scroll position right on it.
 *
 * What keeps it pinned is a ResizeObserver on the content, not a count of
 * messages. Watching the count got this wrong three ways, all of which left
 * the reader stranded above new traffic with no sign anything had arrived:
 * an image or video finishing its load grows the page *after* the message it
 * belongs to is on screen; a filtered-out join/part arriving grows nothing
 * while the underlying list grows; and once a buffer reaches the store's
 * 500-message cap the count stops changing at all, so a busy channel simply
 * stopped following once you had read it long enough. Height changing is the
 * thing that actually needs answering, so height is what is watched.
 */

/** Stable, so a window with no filters stored does not rebuild its list on every render. */
const NO_FILTERS = {}

/**
 * A message one of the account's filters collapsed (#359): one muted line
 * saying which filter and whose message, that opens to the message and
 * folds it again. Nothing is removed - the message is still in the log, the
 * unread count and search.
 */
function FilteredLine({
  rule,
  from,
  open,
  onToggle
}: {
  rule: FilterRule
  from: string
  open: boolean
  onToggle: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      className={`event-run filtered-line small${open ? ' open' : ''}`}
      aria-expanded={open}
      title={open ? 'Collapse this message again' : 'Show this message'}
      onClick={onToggle}
    >
      <Icon name="filter_alt" size={14} />
      <span className="ellipsis">
        {from ? `A message from ${from}` : 'A message'} collapsed by “{ruleName(rule)}”
      </span>
      <span className="event-run-show">{open ? 'Collapse' : 'Show'}</span>
    </button>
  )
}

/**
 * How close to the bottom counts as being back at it.
 *
 * Only ever consulted about a scroll the reader made downwards, so it decides
 * "did they mean to come back", not "are they near enough to be dragged".
 */
const REANCHOR_THRESHOLD = 100

/**
 * How far the view has to move before it counts as having moved at all.
 *
 * Scroll positions are fractional, and a browser will report a pixel of drift
 * of its own accord while content settles. Without a floor that drift reads as
 * a deliberate scroll upwards.
 */
const SCROLL_JITTER = 2

/** How far down from the top edge to look for the row being read, nearest first. */
const PLACE_PROBES = [1, 24, 48, 80, 120, 180]

/**
 * How long after the reader last touched the list a scroll still counts as
 * theirs.
 *
 * The pin is only ever let go of by a reader who moved the view, and the
 * position alone cannot say who moved it: content being trimmed off the top of
 * the drawn tail while an image settles into its full height below moves it by
 * the same few pixels a small scroll upwards would, and reads identically in
 * every measurement the frame carries. So the question is asked of the input
 * instead - wheel, key, touch, or a hand on the scrollbar - and a fall in the
 * position with no gesture behind it is the layout, whatever it looks like.
 *
 * Half a second because it spans one gesture and its settling, not two: a
 * wheel notch and the smooth scroll it starts are one act, and the next notch
 * re-arms it anyway.
 */
const READER_INPUT_MS = 500

/** One scroll event, and enough of the one before it to say what happened. */
export interface ScrollFrame {
  /** How far the bottom of the content sits below the bottom of the view. */
  distance: number
  top: number
  lastTop: number
  height: number
  lastHeight: number
  /** How tall the window onto the list is, and was. */
  viewport: number
  lastViewport: number
}

/**
 * What a scroll event means for the pin: to release it, hold it, or take it
 * back.
 *
 * The rule is that the reader decides, in both directions. Scrolling up at all
 * releases the pin - there is no distance to travel first, because a reader
 * who has moved the view upwards has said what they want, and making them earn
 * it over some number of pixels means a channel busy enough to keep firing the
 * pin's own scroll-to-bottom can undo the attempt before it ever gets there.
 * That is a fight the reader cannot win, and it is why this is not a threshold.
 *
 * Coming back is the same rule the other way: the pin is only taken back by a
 * scroll the reader made *downwards* that arrives near the bottom. Proximity
 * on its own is not consent - content is removed from the top of a busy buffer
 * as it is trimmed, and that alone can carry a stationary reader to within any
 * distance of the bottom.
 *
 * Which leaves telling a reader's scroll from the page moving underneath one.
 * Height is one tell: when content is removed the browser clamps the position
 * down by what it lost, which looks exactly like scrolling up and is not, so a
 * position that fell by no more than the page shrank is not movement at all.
 *
 * The window onto the list is the other, and it was missing. A scroller sitting
 * at its bottom cannot stay there when it is made taller - the position can
 * never exceed the content less the window, so the browser drops it by however
 * much the window gained. Resizing the pane therefore read as scrolling up by
 * exactly that much, releasing the pin and offering to jump back to a present
 * nobody had left. The allowance is the same idea either way: a fall no larger
 * than what the page lost or the window gained is the layout moving, not the
 * reader.
 *
 * What none of it can tell, and what the caller therefore asks separately, is
 * whether a person moved the view at all: a trim above the reader and a
 * picture growing below it move the position exactly as a small scroll
 * upwards would, and net out in the height so there is nothing here to see it
 * by. Hence READER_INPUT_MS - this says what the movement looks like, and the
 * reader's own hands say whether to believe it.
 *
 * And it cuts both ways. Making the pane *smaller* pushes the position the
 * other direction - the bottom stays in view by the position rising - which
 * reads as the reader scrolling back down. For somebody parked in history
 * near the bottom that would take the pin back and drag them to the present,
 * losing the place they went looking for. So a rise no larger than what the
 * window lost is not the reader coming back either.
 */
export function anchorVerdict(frame: ScrollFrame): 'release' | 'hold' | 'take' {
  const shrank = Math.max(0, frame.lastHeight - frame.height)
  const opened = Math.max(0, frame.viewport - frame.lastViewport)
  const closed = Math.max(0, frame.lastViewport - frame.viewport)
  const moved = frame.top - frame.lastTop
  if (moved < -shrank - opened - SCROLL_JITTER) return 'release'
  if (moved > closed + SCROLL_JITTER && frame.distance < REANCHOR_THRESHOLD) return 'take'
  return 'hold'
}

/** Consecutive messages from the same author inside this window are grouped. */
const GROUP_WINDOW_SECS = 300

/**
 * How much of a conversation is actually built as rows.
 *
 * A loaded buffer can hold two thousand messages and every one of them used to
 * be a mounted row: its avatar, its embeds, its pictures, its reactions, all
 * alive at once for a reader looking at a dozen of them. So the log is drawn
 * as a tail of the list rather than the whole of it, and reading upwards
 * lengthens the tail - the same gesture that already fetches an older page,
 * one step earlier in the same sequence.
 *
 * A tail rather than a floating window on purpose: a chat log is read from the
 * bottom, so what is above the rendered part is always older and what is below
 * it is nothing. That means no spacer element, no estimated row heights, and
 * no second opinion about how tall the page is - the scroll machinery below
 * measures exactly what it did before.
 */
const RENDER_WINDOW = 120
/** How much more of it to build when the reader reaches the top of what is. */
const RENDER_STEP = 120
/** Rows kept below a jumped-to message, so it has somewhere to sit. */
const JUMP_MARGIN = 40
/**
 * The most unread a conversation can have and still open at its first unread
 * message. Discord's rule, and for the same reason: its first screenful of
 * history is fifty messages, so an unread run that fits in it is somewhere to
 * start reading, and one that does not is somewhere nobody wants to be taken -
 * hundreds or thousands of messages up, with the conversation they came for
 * a long scroll away. Past it the log opens at its end, as any other does,
 * and the bar across the top says how much there is and goes back to it.
 */
const OPEN_AT_UNREAD_LIMIT = 50

export function MessageList(): JSX.Element {
  const store = useStore()
  const bufferId = useChat((s) => s.activeBufferId)
  const messagesByBuffer = useChat((s) => s.messagesByBuffer)
  const activeCall = useChat((s) => s.activeCall)
  const watching = useChat((s) => s.watching)
  const streamPoppedOut = useChat((s) => s.streamPoppedOut)
  const loadingMore = useChat((s) => s.loadingMore)
  const loadingNewer = useChat((s) => s.loadingNewer)
  const historyGapAfter = useChat((s) => s.historyGapAfter)
  const dividerTsByBuffer = useChat((s) => s.dividerTsByBuffer)
  const jumpTarget = useChat((s) => s.jumpTarget)
  const [relativeTimestamps] = usePref<boolean>('display.relativeTimestamps', false)
  const [comfy] = usePref<MessageMode>('display.messageMode', 'comfy')
  const [mediaAutoplay] = usePref<boolean>('media.autoplay', true)
  const [mediaLoop] = usePref<boolean>('media.loop', true)
  const [contentSniffing] = usePref<boolean>('media.contentSniffing', true)
  const accounts = useChat((s) => s.accounts)
  const buffers = useChat((s) => s.buffers)
  const service = accounts.find(
    (a) => a.id === buffers.find((b) => b.id === bufferId)?.accountId
  )?.service

  const dividerTs = dividerTsByBuffer[bufferId] || 0
  /** Whether the "New" line is above what is on screen, so there is more to read than is shown. */
  const [dividerAbove, setDividerAbove] = useState(false)
  /** The "N new messages" bar, put away for this much of this conversation. */
  const [barDismissed, setBarDismissed] = useState('')
  /** Set when a buffer opens with a lot unread: the layout effect that follows takes it to the line. */
  const wantDividerRef = useRef(false)
  const isLoadingMore = !!loadingMore[bufferId]
  const isLoadingNewer = !!loadingNewer[bufferId]
  // Where this conversation is missing its middle, from having been entered
  // partway down rather than read into.
  const gapAfterId = historyGapAfter[bufferId]

  // Message-kind filters. nobilis always emits and persists every message
  // regardless of kind, so which to render is purely a client decision and
  // toggling one takes effect immediately - no reconnect, no replay.
  const [showJoin] = usePref<boolean>('irc.showJoinMessages', true)
  const [showPart] = usePref<boolean>('irc.showPartMessages', true)
  const [showNick] = usePref<boolean>('irc.showNickChanges', true)
  const [showTopic] = usePref<boolean>('irc.showTopicChanges', true)
  const [showMode] = usePref<boolean>('irc.showModeChanges', true)
  const [showMxJoin] = usePref<boolean>('matrix.showJoinMessages', true)
  const [showMxInvite] = usePref<boolean>('matrix.showInviteMessages', true)
  const [showMxKick] = usePref<boolean>('matrix.showKickMessages', true)
  const [showMxQuit] = usePref<boolean>('matrix.showQuitMessages', true)
  // Kick's chat carries a great deal nobody said, and on a busy channel it can
  // outnumber the conversation. Separable for the same reason IRC's join and
  // part lines are: each is worth having, and not all at once.
  const [showRedemptions] = usePref<boolean>('kick.showRedemptions', true)
  const [showSubs] = usePref<boolean>('kick.showSubscriptions', true)
  const [showRaids] = usePref<boolean>('kick.showRaids', true)
  const [showPolls] = usePref<boolean>('kick.showPolls', true)
  const [showStream] = usePref<boolean>('kick.showStreamEvents', true)
  const [showKickMod] = usePref<boolean>('kick.showModeration', true)
  // What Kick took down: left out, struck through, or replaced by a notice.
  const [removedMode] = usePref<RemovedMessages>('kick.removedMessages', 'strike')
  const [showReaders] = usePref<boolean>('matrix.showReadReceipts', true)
  const [blockedNicks] = usePref<string[]>('blockedNicks', [])
  // This account's message filters (#359): hidden ones left out below, collapsed ones drawn as one line.
  const [storedFilters] = usePref<unknown>(FILTERS_PREF, NO_FILTERS)
  const readers = useChat((s) => s.readersByBuffer)[bufferId]


  const activeBuffer = buffers.find((b) => b.id === bufferId)
  const accountId = activeBuffer?.accountId || ''
  const strictRoute = useStrictRoute(accountId || undefined)
  // Slack always keeps a thread's replies in the thread; a reply also sent to the channel is not one of them here.
  const collapsedThreads = useChat((s) => !!s.mattermostServers[accountId]?.collapsedOn) || accountId.startsWith('slack:')
  const syncing = !!activeBuffer?.syncing
  const channelState = activeBuffer?.channelState
  const channelStateError = activeBuffer?.channelStateError
  const priorChatEnd = activeBuffer?.priorChatEnd
  const all = messagesByBuffer[bufferId] || []

  /**
   * How many replies each thread has, by the message it grew from.
   *
   * Counted from what is loaded rather than asked for: Matrix does send a
   * summary with the root, but only on the sync that carried it, so a room
   * read back from scrollback would show nothing. This undercounts a thread
   * whose replies are older than the loaded window, which is the honest
   * failure - it says "at least this many", never "none" for a live one.
   */
  const told = useChat((s) => (bufferId ? s.threadCounts[bufferId] : undefined))
  const threadReplies = useMemo(() => {
    // What the service says wins where it says: a Telegram channel's comments are in another chat altogether.
    const counts: Record<string, number> = { ...(told ?? {}) }
    for (const m of all) {
      const root = m.replyTo?.thread ? m.replyTo.id : m.replyTo?.threadRoot
      if (root && !(told && root in told)) counts[root] = (counts[root] ?? 0) + 1
    }
    return counts
  }, [all, told])

  const filterRules = useMemo(() => rulesFor(parseFilterStore(storedFilters), accountId), [storedFilters, accountId])
  const filtered = useMemo(() => {
    const allowed: Record<string, boolean> = {
      join: showJoin,
      part: showPart,
      nick: showNick,
      topic: showTopic,
      mode: showMode,
      matrixJoin: showMxJoin,
      matrixInvite: showMxInvite,
      matrixKick: showMxKick,
      matrixQuit: showMxQuit,
      reward: showRedemptions,
      sub: showSubs,
      raid: showRaids,
      poll: showPolls,
      stream: showStream,
      moderation: showKickMod
    }
    const kept = applyRemoved(
      all.filter((m) => {
        if (accountId && blockedNicks.includes(`${accountId}|${m.from}`)) return false
        // A Mattermost account reading threads collapsed keeps replies out of the channel: they are in their thread (and Slack always).
        if (collapsedThreads && m.replyTo?.thread) return false
        const kind = m.kind || 'chat'
        if (isChatKind(kind) || kind === 'system') return true
        return allowed[kind] !== false
      }),
      removedMode
    )
    return applyFilters(kept, filterRules)
  }, [
    all, accountId, blockedNicks, removedMode, collapsedThreads, filterRules,
    showJoin, showPart, showNick, showTopic, showMode,
    showMxJoin, showMxInvite, showMxKick, showMxQuit,
    showRedemptions, showSubs, showRaids, showPolls, showStream, showKickMod
  ])
  const messages = filtered.shown
  const collapsedBy = filtered.collapsed
  /** Collapsed messages the reader opened; forgotten on leaving the conversation. */
  const [revealed, setRevealed] = useState<Set<string>>(new Set())
  useEffect(() => setRevealed(new Set()), [bufferId])
  const toggleRevealed = useCallback((id: string) => {
    setRevealed((open) => {
      const next = new Set(open)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])

  /**
   * Every channel this client could open, by the service's own id.
   *
   * Not scoped to the account: a Discord channel id is unique everywhere, and
   * people do link channels in other guilds. Built once here rather than per
   * row - a busy guild is hundreds of channels and a screen is dozens of
   * messages, and the identity has to stay stable or every row re-formats its
   * body on every render.
   */
  const channelKey = channelIndexKey(buffers)
  const buffersRef = useRef(buffers)
  buffersRef.current = buffers
  // Keyed on what the index reads (remoteId, id, name), not on `buffers`: that array is replaced whenever an unread
  // count moves in any chat, and a new index would re-render every row through memo.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const channelMentions = useMemo<ChannelIndex>(() => buildChannelIndex(buffersRef.current), [channelKey])

  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [anchored, setAnchored] = useState(true)
  // Read as far as the newest line, while it is on screen at the bottom of a window that is looked at: a moment after
  // it arrives, so one that is scrolled past at once is not reported as read.
  const newestId = messages[messages.length - 1]?.id
  useEffect(() => {
    if (!anchored || !newestId) return
    const timer = setTimeout(() => store.ackIfReading(bufferId), 1500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchored, newestId, bufferId])
  const [missedCount, setMissedCount] = useState(0)
  /** How many of the newest messages are built as rows. */
  const [shown, setShown] = useState(RENDER_WINDOW)
  // Read once for the conversation rather than once in each of its rows.
  const shared = useRowContext(bufferId)

  // Where the drawn part of the log starts. Everything before this is loaded
  // and not built; everything from here is on the page.
  const start = Math.max(0, messages.length - shown)
  const view = useMemo(() => (start === 0 ? messages : messages.slice(start)), [messages, start])
  // Three or more people coming and going in a row are one line until asked for (#339).
  const runs = useMemo(() => eventRuns(messages, (a, b) => dayOf(a) === dayOf(b)), [messages])
  const [openRuns, setOpenRuns] = useState<Set<string>>(new Set())
  useEffect(() => setOpenRuns(new Set()), [bufferId])

  const lastBufferRef = useRef(bufferId)
  /** The newest message already accounted for, so growth is told from a prepend. */
  const lastIdRef = useRef<string | undefined>(messages[messages.length - 1]?.id)
  /** Read by the resize observer, which must not re-subscribe on every flip. */
  const anchoredRef = useRef(true)
  /** contentHeight before a load-more, so scroll position can be restored. */
  const preLoadHeightRef = useRef(0)
  /** A jumped-to message to keep in view while the page settles around it. */
  const holdRef = useRef('')
  /**
   * The row the reader is looking at, and where on screen it sits.
   *
   * Kept so that anything which changes the height of the log *above* them -
   * a picture arriving three hundred lines back, an embed unfurling - can be
   * undone by putting that row back where it was. Without it the reader is
   * shoved by media they cannot see loading, which is the whole of what
   * reading old messages in a busy channel felt like.
   *
   * Recorded on scroll rather than computed when it is needed, because by the
   * time a resize is observed the layout has already moved and there is
   * nothing left to measure against.
   */
  const placeRef = useRef<{ id: string; offset: number } | null>(null)
  /** Where the view was at the last scroll, to tell moving up from growing. */
  const lastTopRef = useRef(0)
  /** And how tall it was, to tell moving up from the page losing content. */
  const lastHeightRef = useRef(0)
  /** And how tall the window onto it was, for the same reason. */
  const lastViewportRef = useRef(0)

  /**
   * When the reader last did something to this list with their own hands.
   *
   * Only consulted about letting the pin go. Taking it back deliberately does
   * not ask: a wheel gesture ends long before the smooth scroll it started
   * arrives at the bottom, so requiring recent input there would refuse to
   * re-pin exactly the reader who had just flung the view down to the present.
   */
  const lastInputRef = useRef(0)
  const noteInput = useCallback(() => {
    lastInputRef.current = performance.now()
  }, [])

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
  }, [])

  /**
   * Which row is at the top of the view, and how far into it we are.
   *
   * By hit test rather than by walking the rows: this runs on every scroll,
   * and a list of two thousand is not a thing to scan that often.
   *
   * Every element under the point, not the topmost one, and a few points down
   * the page rather than one. The "N new messages since" bar is laid over the
   * top of the log, so asking what was at the edge was answered with the bar
   * for as long as it was up - and the place stopped being kept, which the
   * next thing to change size then put the view back to. A date line or the
   * gap between two groups at the edge gave the same non-answer for a moment.
   */
  const notePlace = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    for (const down of PLACE_PROBES) {
      for (const hit of document.elementsFromPoint(box.left + 8, box.top + down)) {
        if (!el.contains(hit)) continue
        const row = hit.closest?.('[data-msg-id]') as HTMLElement | null
        if (!row) continue
        placeRef.current = {
          id: row.dataset.msgId ?? '',
          offset: row.getBoundingClientRect().top - box.top
        }
        return
      }
    }
  }, [])

  /** And putting it back after something changed size. */
  const keepPlace = useCallback(() => {
    const el = scrollRef.current
    const place = placeRef.current
    if (!el || !place?.id) return
    const row = el.querySelector(`[data-msg-id="${CSS.escape(place.id)}"]`)
    if (!row) return
    const drift = row.getBoundingClientRect().top - el.getBoundingClientRect().top - place.offset
    // Whole pixels only, and never for a hair: sub-pixel corrections chase
    // rounding for ever and are not a movement anybody could see.
    if (Math.abs(drift) < 1) return
    el.scrollTop += drift
    lastTopRef.current = el.scrollTop
    lastHeightRef.current = el.scrollHeight
  }, [])

  const anchor = useCallback((on: boolean) => {
    anchoredRef.current = on
    setAnchored(on)
  }, [])

  /**
   * Anything that makes the page taller while pinned scrolls it back down: a
   * new message, an image settling into its real size, an embed unfurling.
   *
   * Not conditioned on a load-more being in flight, even though that growth is
   * above the reader rather than below. A load-more can only be asked for from
   * the top of the list, and being at the top of a list long enough to have
   * one is not being pinned to its bottom - so the two do not overlap in
   * practice, and a latch that had to be cleared correctly would be one more
   * way for the pin to get stuck off, which is the bug being fixed.
   */
  useEffect(() => {
    const content = contentRef.current
    if (!content || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      // A jump holds its target the same way the tail is held: rows above it
      // keep growing as their pictures arrive, and each one pushes the thing
      // you asked to see further down the page.
      const held = holdRef.current
      if (held) {
        scrollRef.current
          ?.querySelector(`[data-msg-id="${CSS.escape(held)}"]`)
          ?.scrollIntoView({ block: 'center' })
        return
      }
      if (anchoredRef.current) {
        scrollToBottom()
        return
      }
      // Reading the past. Nothing here wants to move, so the height changing
      // under them has to be taken back out: the row that was at the top of
      // the view goes back to where it was, whether the growth was above it
      // (which would have shoved them) or below it (which would not, and
      // this then costs nothing).
      keepPlace()
    })
    ro.observe(content)
    // And the window onto it. Making the pane taller does not necessarily
    // change the content's height at all, so watching only the content meant
    // the one case that moves the position without touching it - a resize -
    // was the case nothing put back.
    if (scrollRef.current) ro.observe(scrollRef.current)
    return () => ro.disconnect()
  }, [keepPlace, scrollToBottom])


  /**
   * Somewhere else in the log has been asked for - a search result.
   *
   * Un-pinning first is the whole point of doing this here. Newly loaded rows
   * keep growing for seconds as their pictures arrive, and while the view is
   * pinned every one of those growths pulls it back to the bottom - so a
   * scroll issued from outside is undone a moment after it lands.
   */
  /**
   * Somewhere in the loaded log has been asked for that is not built yet.
   *
   * The tail is the newest hundred-odd messages; a search result from an hour
   * ago is in the list and not on the page. Lengthening it first is what makes
   * the jump below find its row - the effect after this one re-runs on `shown`
   * for exactly that reason.
   */
  useEffect(() => {
    if (!jumpTarget) return
    const at = messages.findIndex((m) => m.id === jumpTarget)
    if (at < 0) return
    setShown((n) => Math.max(n, messages.length - at + JUMP_MARGIN))
  }, [jumpTarget, messages])

  useEffect(() => {
    if (!jumpTarget) return
    const row = scrollRef.current?.querySelector(`[data-msg-id="${CSS.escape(jumpTarget)}"]`)
    if (!row) return
    anchor(false)
    setMissedCount(0)
    row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    row.classList.add('found')
    // Held against the page settling: pictures in the rows above keep landing
    // for a second or two afterwards, and each one pushes this row down.
    holdRef.current = jumpTarget
    // Deliberately not cleaned up on re-run. This effect re-runs whenever the
    // log changes, which is constantly, and cancelling these each time left
    // the highlight on the row permanently and the hold on forever.
    setTimeout(() => row.classList.remove('found'), 2000)
    setTimeout(() => {
      if (holdRef.current === jumpTarget) holdRef.current = ''
    }, 2500)
    store.setJumpTarget('')
    // `shown` is a dependency because the row may not have existed on the
    // pass that first saw the target: the effect above lengthens the log, and
    // this one has to look again once it has.
  }, [jumpTarget, messages, shown, anchor, store])

  // A buffer switch is a fresh view: land at the bottom, anchored, with no
  // carried-over "missed messages" count from the previous buffer.
  useLayoutEffect(() => {
    if (lastBufferRef.current === bufferId) return
    lastBufferRef.current = bufferId
    lastIdRef.current = messages[messages.length - 1]?.id
    preLoadHeightRef.current = 0
    // A fresh conversation is a fresh tail. Whatever was built for the last
    // one goes with it.
    setShown(RENDER_WINDOW)
    anchor(true)
    setMissedCount(0)
    scrollToBottom()
    setDividerAbove(false)
  }, [bufferId, messages, anchor, scrollToBottom])

  // Opened with a good deal unread: the place to start reading is where that
  // begins, not the end of it. Decided once per opening, and not at the moment
  // of switching, because what has been read from the daemon may not have
  // arrived yet - the line has to be in the drawn part of the log, which is a
  // tail, before it can be scrolled to.
  // The divider marks the first message newer than the snapshot taken when the
  // buffer was opened; it deliberately doesn't move as more arrive.
  const dividerIndex = dividerTs > 0 ? messages.findIndex((m) => m.ts > dividerTs) : -1
  // Where it is against what is drawn, for the callbacks below that have to
  // know whether the line exists on the page or only in the log.
  const dividerRef = useRef({ index: -1, start: 0, length: 0 })
  dividerRef.current = { index: dividerIndex, start, length: messages.length }

  const openedAtRef = useRef('')
  useLayoutEffect(() => {
    const key = `${bufferId}|${dividerTs}`
    if (openedAtRef.current === key || messages.length === 0) return
    openedAtRef.current = key
    const first = dividerTs > 0 ? messages.findIndex((m) => m.ts > dividerTs) : -1
    if (first >= 0 && messages.length - first > 8 && messages.length - first <= OPEN_AT_UNREAD_LIMIT) {
      wantDividerRef.current = true
      setShown((n) => Math.max(n, messages.length - first + JUMP_MARGIN))
    }
  }, [bufferId, dividerTs, messages])

  // Anchor for the ephemeral "Earlier chat ended" marker on on-demand Kick
  // and Twitch channels: matches the last stored message before connecting,
  // falling back to the last loaded message at or before its timestamp so
  // backfilled recent messages still appear below the marker.
  const priorEndIndex = useMemo(() => {
    if (!priorChatEnd || messages.length === 0) return -1
    const exact = messages.findIndex((m) => m.id === priorChatEnd.messageId)
    if (exact >= 0) return exact
    for (let idx = messages.length - 1; idx >= 0; idx--) {
      if (messages[idx].ts <= priorChatEnd.ts) return idx
    }
    return -1
  }, [priorChatEnd, messages])

  const priorEndLabel = useMemo(() => {
    if (!priorChatEnd) return ''
    const today = dayOf(Math.floor(Date.now() / 1000))
    const endedDay = dayOf(priorChatEnd.ts)
    const time = formatTime(priorChatEnd.ts)
    return endedDay === today ? `Earlier chat ended · ${time}` : `Earlier chat ended · ${dayLabel(priorChatEnd.ts)}, ${time}`
  }, [priorChatEnd])

  // Where the "New" line is against what is showing; read off the page, since that is what the person sees.
  const measureDivider = useCallback(() => {
    const el = scrollRef.current
    const line = el?.querySelector<HTMLElement>('.new-divider')
    if (!el) return
    if (!line) {
      // Not drawn is not the same as not there. A conversation opened with a
      // long unread run is at its end, and its line is up in the log beyond
      // what is built - which is exactly when the bar is wanted.
      const { index, start } = dividerRef.current
      setDividerAbove(index >= 0 && index < start)
      return
    }
    // Clearly above, not merely just off the top: with the line a few pixels
    // out of sight, everything after it is on screen and there is nothing to
    // go back for.
    setDividerAbove(line.getBoundingClientRect().bottom < el.getBoundingClientRect().top - 80)
  }, [])

  const toDivider = useCallback((smooth: boolean) => {
    const el = scrollRef.current
    const line = el?.querySelector<HTMLElement>('.new-divider')
    if (!el) return
    if (!line) {
      // In the log and not on the page: build the log back to it, and the
      // layout effect below scrolls to it once it is there.
      const { index, length } = dividerRef.current
      if (index < 0) return
      anchor(false)
      setMissedCount(0)
      wantDividerRef.current = true
      setShown((n) => Math.max(n, length - index + JUMP_MARGIN))
      return
    }
    anchor(false)
    // Going back to the line is not missing anything: what is below is what
    // was already there, not news.
    setMissedCount(0)
    lastIdRef.current = messages[messages.length - 1]?.id
    const target = el.scrollTop + line.getBoundingClientRect().top - el.getBoundingClientRect().top - 48
    el.scrollTo({ top: Math.max(0, target), behavior: smooth ? 'smooth' : 'auto' })
  }, [anchor, messages])

  // Whether the line is out of sight, asked as the log changes as well as when
  // it is scrolled: a conversation opened at its end never scrolls, and is
  // the one with the most to say about what is above it.
  useLayoutEffect(() => {
    measureDivider()
  }, [bufferId, dividerTs, messages.length, shown, measureDivider])

  // Once the line is drawn, start there.
  useLayoutEffect(() => {
    if (!wantDividerRef.current) return
    const line = scrollRef.current?.querySelector('.new-divider')
    if (!line) return
    wantDividerRef.current = false
    toDivider(false)
    measureDivider()
  }, [messages, shown, bufferId, toDivider, measureDivider])

  useLayoutEffect(() => {
    // Older messages prepended by a load-more: hold the user's reading
    // position rather than letting the new content shove it down the page.
    // Only once the page has actually grown, since this effect also runs on
    // the render that merely put the loading row up.
    if (preLoadHeightRef.current > 0) {
      const el = scrollRef.current
      if (el && el.scrollHeight > preLoadHeightRef.current) {
        el.scrollTop += el.scrollHeight - preLoadHeightRef.current
        preLoadHeightRef.current = 0
      } else if (!isLoadingMore) {
        // Came back with nothing - the top of the buffer. Released here so
        // the next real page isn't measured against a height from minutes
        // ago and restored to the wrong place.
        preLoadHeightRef.current = 0
      }
    }

    // A prepend leaves the newest message where it was, so this only counts
    // arrivals - which is what the "N new messages" bar is about.
    const lastId = messages[messages.length - 1]?.id
    if (lastId === lastIdRef.current) return
    const previous = lastIdRef.current
    lastIdRef.current = lastId
    if (anchoredRef.current) return

    const seen = previous ? messages.findIndex((m) => m.id === previous) : -1
    // Not found means the message the count was last taken from has been
    // trimmed off the top; one is the honest floor rather than a guess.
    const arrived = seen >= 0 ? messages.length - 1 - seen : 1
    setMissedCount((n) => n + arrived)
    // The drawn part of the log is a tail, so a message arriving at the bottom
    // pushes one off the top of it - which for a reader parked in the past is
    // the ground moving under them, and can take the very row they are reading
    // out of the page. So while they are away from the bottom the tail grows
    // instead of sliding: the top of it stays where it was, and what arrives
    // is simply added.
    if (seen >= 0) setShown((n) => n + arrived)
    // `shown` alongside `messages`: rows appearing above the reader move the
    // page under them whether they came from the daemon or from the list this
    // window already held, and both need the position putting back.
  }, [messages, shown, isLoadingMore])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const top = el.scrollTop
    const height = el.scrollHeight
    const viewport = el.clientHeight
    const verdict = anchorVerdict({
      distance: height - top - viewport,
      top,
      lastTop: lastTopRef.current,
      height,
      lastHeight: lastHeightRef.current,
      viewport,
      lastViewport: lastViewportRef.current
    })
    lastTopRef.current = top
    lastHeightRef.current = height
    lastViewportRef.current = viewport
    notePlace()
    measureDivider()

    // Reading away un-pins the view, and reading back pins it again; nothing
    // else moves it. Both halves of that have been got wrong here before, and
    // in opposite directions.
    //
    // Releasing used to be a matter of distance, which cannot tell a reader
    // moving up from the bottom moving away: a message arriving makes the page
    // taller, which puts the bottom exactly as far off as scrolling up by the
    // height of that message would have, so a busy channel un-pinned itself
    // and offered to fix something nobody had done.
    //
    // Then taking it back stayed a matter of distance, which is the same
    // mistake wearing the other hat - and worse, because while the pin is off
    // it is holding the reader's place in the history they went looking for.
    // Being near the bottom is not asking to be dragged to it.
    // Only where the reader is the one who moved it. Everything else that
    // moves the position - a row leaving the top of the tail as one arrives at
    // the bottom, a smilie taller than the line it sits in finally decoding -
    // is the page rearranging itself, and used to be indistinguishable from a
    // small scroll upwards because in every number here it *is* one.
    if (verdict === 'release' && performance.now() - lastInputRef.current < READER_INPUT_MS)
      anchor(false)
    else if (verdict === 'take') {
      anchor(true)
      setMissedCount(0)
      // Back at the present under their own steam, so the rows built by
      // whatever reading-back they did are let go of - the same release as
      // the jump button, for the same gesture arrived at by scrolling. Safe
      // to shorten the page here precisely because the view is pinned to its
      // bottom: the observer above puts it back there as the height falls.
      setShown(RENDER_WINDOW)
    }

    // Ask for an older page once the user reaches the top, but only when the
    // view is actually scrollable - an empty or short buffer sits at
    // scrollTop 0 permanently and would otherwise request pages forever.
    // Only for a reader who has actually gone looking. A list that has just
    // been built sits at the top for the moment before it is scrolled to the
    // bottom, and reading that as "show me more" both lengthened the page and
    // asked the daemon for a page nobody wanted, every time a conversation was
    // opened. The pin is released above the instant a reader moves upwards,
    // so by here it says which of the two this is.
    if (
      !anchoredRef.current &&
      el.scrollTop < 80 &&
      el.scrollHeight > el.clientHeight &&
      messages.length > 0
    ) {
      // Two steps at the same gesture, in order: what this window is already
      // holding but has not drawn, and then what it does not hold at all.
      if (shown < messages.length) {
        preLoadHeightRef.current = el.scrollHeight
        setShown((n) => n + RENDER_STEP)
      } else if (!isLoadingMore) {
        preLoadHeightRef.current = el.scrollHeight
        void store.loadMoreHistory(bufferId)
      }
    }
  }, [anchor, bufferId, isLoadingMore, messages.length, notePlace, shown, store])

  // Reset alongside the buffer: the position in one conversation says nothing
  // about the next, and a stale one would read the first scroll there as a
  // jump upwards.
  useEffect(() => {
    lastTopRef.current = scrollRef.current?.scrollTop ?? 0
    lastHeightRef.current = scrollRef.current?.scrollHeight ?? 0
    lastViewportRef.current = scrollRef.current?.clientHeight ?? 0
  }, [bufferId])

  const jumpToPresent = (): void => {
    anchor(true)
    setMissedCount(0)
    // Whatever reading back built is let go of here rather than left mounted
    // for the rest of the session: this is somebody saying they are done with
    // it. Scrolling back up builds it again from the same place.
    setShown(RENDER_WINDOW)
    scrollToBottom('smooth')
  }

  // Escape, from anywhere in the window (lib/shortcuts.ts), is "I am done with
  // this": read it and go to the end of it.
  const jumpRef = useRef(jumpToPresent)
  jumpRef.current = jumpToPresent
  useEffect(() => {
    const go = (): void => jumpRef.current()
    window.addEventListener('moho:jump-to-present', go)
    return () => window.removeEventListener('moho:jump-to-present', go)
  }, [])

  return (
    // Whose conversation this is, for everything drawn inside it: a strictly
    // routed account's media goes through its route (#257). The attribute is
    // for code outside React that loads pictures - the emote fallback.
    <RouteAccount.Provider value={accountId || undefined}>
    <div className="messagelist" data-route={strictRoute ? 'strict' : undefined}>
      {/* First, because it explains everything under it: a conversation that
          is not receiving looks like a quiet one otherwise. */}
      <ServiceBanner bufferId={bufferId} />
      {/* A warning the service put on this conversation, in red, until it is dismissed. */}
      <ConversationNotice bufferId={bufferId} />
      {/* Above the log and outside the scroller. Who is talking is only
          useful while it can be seen, and a panel that scrolled away with
          the backlog would be gone the moment anybody read anything. */}
      <CallView bufferId={bufferId} />
      {/* A call with pictures, in the same place as the one without: a call
          and the conversation it is in are the same conversation. It moves to
          a corner of its own only when you walk away from it - see App. */}
      {activeCall?.bufferId === bufferId && <CallStage mode="inline" />}
      {/* And a call already happening here, which nobody was invited to
          because a group call has no invitation - only people in it. */}
      <RoomCallBar bufferId={bufferId} />
      <StoatCallBar bufferId={bufferId} />
      <GoogleChatHuddleBar bufferId={bufferId} />
      {/* And a Kick stream in the same place, for the same reason: the picture
          and the chat about it are one conversation. Never both at once - the
          store refuses to start a stream during a call. */}
      {/* Not while it is in a window of its own: one picture, in one place. */}
      {watching?.bufferId === bufferId && !streamPoppedOut && <StreamStage mode="inline" />}
      {/* Over the log rather than in it: a poll is one question being
          answered while the chat keeps moving underneath, and a line in the
          log would scroll away mid-vote. */}
      <LiveCards bufferId={bufferId} />
      {/* Above the cards, and above the log, because it outlasts both: a poll
          runs for a minute and a pin stays until the channel replaces it. */}
      <PinnedBar bufferId={bufferId} />
      {/* A Kiwi Farms room's featured stream: the room's pin, watched together. */}
      <SneedchatStream bufferId={bufferId} />
      {/* The gestures that scroll a list, recorded so that a scroll can be
          told from the page moving underneath one. Every way a person moves
          this view arrives as one of these first: the wheel, a finger, the
          keyboard once the list has focus, and a hand on the scrollbar or
          dragging a selection past the edge (both of which start with a
          pointer going down on the scroller). */}
      <div
        className="messagelist-scroll"
        ref={scrollRef}
        onScroll={onScroll}
        onWheel={noteInput}
        onPointerDown={noteInput}
        onTouchStart={noteInput}
        onTouchMove={noteInput}
        onKeyDown={noteInput}
      >
        {/* One wrapper so the whole log has a single measurable height; the
            observer above needs an element that grows with the content, which
            the scroll container itself never does. */}
        <div className="messagelist-content" ref={contentRef}>
          {/* Sticky rather than merely first in the log: fetching the part of
              a conversation around a pinned message happens while the reader
              is somewhere else entirely, and a notice at the top of a log
              they are not looking at the top of says nothing to anybody. */}
          {isLoadingMore && (
            <div className="messagelist-loading muted small">
              <span className="spinner" />
              <span>Loading older messages…</span>
            </div>
          )}
          {view.map((msg, offset) => {
            // The index in the whole loaded list, not in the drawn tail:
            // grouping, the new-message divider and the history gap are all
            // about where a message sits in the conversation.
            const i = start + offset
            const run = runs.get(i)
            // Folded unless it was opened, or something in it has to be seen: the place a jump is going,
            // the line where the new messages begin, a break in the log.
            const holds = (id: string | undefined | null): boolean =>
              !!run && !!id && messages.slice(run.first, run.last + 1).some((m) => m.id === id)
            const folded =
              !!run &&
              !openRuns.has(messages[run.first].id) &&
              !(dividerIndex > run.first && dividerIndex <= run.last) &&
              !holds(jumpTarget) &&
              !holds(gapAfterId)
            if (run && folded && i !== Math.max(run.first, start)) return <div key={msg.id} />
            if (run && folded) {
              return (
                <div key={msg.id}>
                  {(startsNewDay(messages, i) || (offset === 0 && msg.ts > 0)) && (
                    <div className="date-divider" role="separator">
                      <span>{dayLabel(msg.ts)}</span>
                    </div>
                  )}
                  {i === dividerIndex && (
                    <div className="new-divider">
                      <span>New</span>
                    </div>
                  )}
                  <button
                    type="button"
                    className="event-run small"
                    title={messages
                      .slice(run.first, run.last + 1)
                      .map((m) => m.body)
                      .filter(Boolean)
                      .slice(0, 12)
                      .join('\n')}
                    onClick={() => setOpenRuns(new Set([...openRuns, messages[run.first].id]))}
                  >
                    <Icon name="group" size={14} />
                    <span>{runSummary(run)}</span>
                    <span className="event-run-show">Show</span>
                  </button>
                </div>
              )
            }
            return (
            <div key={msg.id}>
              {/* A new day, said once, where it begins - and on the first
                  line drawn, so the top of the screen is never a time of day
                  with no day. */}
              {(startsNewDay(messages, i) || (offset === 0 && msg.ts > 0)) && (
                <div className="date-divider" role="separator">
                  <span>{dayLabel(msg.ts)}</span>
                </div>
              )}
              {i === dividerIndex && (
                <div className="new-divider">
                  <span>New</span>
                </div>
              )}
              {/* Where the log is not continuous. Arriving at a pinned message
                  puts one moment on screen above a present from another week,
                  and without this the reader crosses months between two
                  adjacent lines with nothing to say so. Shown after the
                  message rather than before the next one so it reads as the
                  end of that moment. */}
              {msg.id === gapAfterId && i < messages.length - 1 && (
                <HistoryGap
                  loading={isLoadingNewer}
                  onFill={() => void store.loadNewerHistory(bufferId)}
                />
              )}
              {collapsedBy.has(msg.id) && (
                <FilteredLine
                  rule={collapsedBy.get(msg.id)!}
                  from={msg.from}
                  open={revealed.has(msg.id)}
                  onToggle={() => toggleRevealed(msg.id)}
                />
              )}
              {(!collapsedBy.has(msg.id) || revealed.has(msg.id)) && (
              <MessageRow
                message={msg}
                bufferId={bufferId}
                service={service}
                channels={channelMentions}
                // The first drawn row starts its own run whatever came
                // before it: the message it would group with is not on the
                // page, so hiding this one's name would leave it unattributed.
                // Nor does a collapsed message opened, or the one after a collapsed message: the filter's line
                // between them is not a name.
                grouped={
                  comfy !== 'classic' &&
                  offset > 0 &&
                  !collapsedBy.has(msg.id) &&
                  isGrouped(messages, i) &&
                  !(collapsedBy.has(messages[i - 1].id) && !revealed.has(messages[i - 1].id))
                }
                mode={comfy}
                // The newest message is always the end of its own run.
                lastInRun={i === messages.length - 1 || !isGrouped(messages, i + 1)}
                relativeTimestamps={relativeTimestamps}
                mediaAutoplay={mediaAutoplay}
                mediaLoop={mediaLoop}
                contentSniffing={contentSniffing}
                readers={showReaders ? readers?.[msg.id] : undefined}
                threadReplies={threadReplies[msg.id]}
                shared={shared}
              />
              )}
              {i === priorEndIndex && priorEndLabel && (
                <div className="prior-chat-divider" role="separator">
                  <span>{priorEndLabel}</span>
                </div>
              )}
            </div>
            )
          })}
          {channelState === 'connecting' && (
            <div className="channel-state-line connecting" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Connecting to chat…</span>
            </div>
          )}
          {channelState === 'failed' && (
            <div className="channel-state-line failed" role="alert">
              <Icon name="error_outline" size={15} />
              <span>
                {channelStateError ? `Could not connect to chat: ${channelStateError}` : 'Could not connect to chat.'}
              </span>
              <button
                type="button"
                className="channel-state-retry"
                onClick={() => void store.retryChannelConnect(bufferId)}
              >
                Try again
              </button>
            </div>
          )}
          {/* A room that has been joined but not yet heard from is not an
              empty room, and saying "no messages here yet" of one would be a
              claim about its contents that nothing has established. */}
          {messages.length === 0 &&
            channelState !== 'connecting' &&
            channelState !== 'failed' &&
            (syncing ? (
              <div className="messagelist-empty muted">
                <span className="spinner" />
                <span>Synchronising with the server…</span>
              </div>
            ) : (
              <div className="messagelist-empty muted">No messages here yet.</div>
            ))}
        </div>
      </div>

      {/* The other direction gets its own notice at the other edge. Reading
          forward is a different thing from reading back, and a spinner at the
          bottom while older messages load says the log is growing where it is
          not. */}
      {isLoadingNewer && (
        <div className="messagelist-loading-bottom muted small">
          <span className="spinner" />
          <span>Loading newer messages…</span>
        </div>
      )}

      {dividerAbove && barDismissed !== `${bufferId}|${dividerTs}` && dividerIndex >= 0 && (
        <div className="unread-bar" role="status">
          <button type="button" className="unread-bar-text" onClick={() => toDivider(true)}>
            {messages.length - dividerIndex} new message{messages.length - dividerIndex === 1 ? '' : 's'} since{' '}
            {new Date(dividerTs * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </button>
          <button
            type="button"
            className="unread-bar-read"
            onClick={() => {
              void store.markBuffersRead([bufferId])
              setBarDismissed(`${bufferId}|${dividerTs}`)
            }}
          >
            Mark as read <Icon name="mark_chat_read" size={14} />
          </button>
        </div>
      )}

      {!anchored && (
        <button type="button" className="jump-to-present" onClick={jumpToPresent}>
          <Icon name="arrow_downward" size={16} />
          {missedCount > 0
            ? `${missedCount} new message${missedCount === 1 ? '' : 's'}`
            : 'Jump to present'}
        </button>
      )}
    </div>
    </RouteAccount.Provider>
  )
}

/**
 * The line across a conversation that is missing its middle.
 *
 * Fills itself when it is scrolled to rather than waiting to be pressed: a
 * reader coming down out of the moment they jumped to is asking for what
 * followed it by the act of reading downwards. The button is there for the
 * one that fails - a fetch that errors leaves the gap and something to
 * press.
 */
function HistoryGap({ loading, onFill }: { loading: boolean; onFill: () => void }): JSX.Element {
  const mark = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = mark.current
    if (!el || loading) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onFill()
      },
      { threshold: 0.1 }
    )
    io.observe(el)
    return () => io.disconnect()
    // onFill is rebuilt every render; the gap it closes over is the one this
    // divider is drawn for, so re-observing on each render is correct and
    // costs nothing.
  })

  return (
    <div className="history-gap" ref={mark}>
      {loading ? (
        <span className="muted small">
          <span className="spinner" /> Loading the rest…
        </span>
      ) : (
        <button type="button" className="history-gap-fill" onClick={onFill}>
          Some messages here have not been loaded
        </button>
      )}
    </div>
  )
}

export function isGrouped(messages: ChatMessage[], index: number): boolean {
  if (index === 0) return false
  const prev = messages[index - 1]
  const cur = messages[index]
  return (
    prev.from === cur.from &&
    !cur.isAction &&
    !prev.isAction &&
    isChatKind(cur.kind) &&
    isChatKind(prev.kind) &&
    cur.ts - prev.ts < GROUP_WINDOW_SECS
  )
}
