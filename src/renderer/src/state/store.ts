import { MattermostCall } from '../lib/mattermostcall'
import { SlackHuddle } from '../lib/slackhuddle'
import type { RailFolder, SlackWorkspace } from '../lib/groups'
import { GoogleMeetCall, type MeetKnock } from '../lib/googlemeetcall'
import type {
  SignalCallState,
  SignalGroupCallState,
  SignalGroupRing,
  Account,
  AudioDevice,
  Buffer as WireBuffer,
  BufferGroup,
  ChannelPrefs,
  ChannelState,
  PriorChatEnd,
  CustomEmoji,
  IncomingCall,
  RocketChatCallOffer,
  RocketChatCalling,
  DccTransfer,
  DiscordFriend,
  GoogleChatHuddle,
  MatrixInvite,
  FluxerInviteOffer,
  FriendRequest,
  MatrixVerification,
  Member,
  Message,
  NobilisEvent,
  MessageReader,
  Profile,
  Reaction,
  RoomPermissions,
  SneedchatSmilie,
  SneedchatPowers,
  SneedchatStream,
  VoiceChannel,
  VoicePrefs,
  VoiceSession
} from '../../../shared/wire'
import { addToast, type ToastAction, type ToastItem } from '../lib/toasts'
import { ALL_STATUSES, statusesFor, supportsStatus } from '../lib/status'
import type { SteamGroup, GroupCall } from '../lib/steamgroups'
import type { TelegramFolder } from '../lib/telegramfolders'
import { buildSmilieIndex, fluxerSameText, mattermostSameText, sneedSameText, steamSameText, stoatSameText, type SmilieEntry, type SmilieIndex } from '../lib/format'
import { bufferDisplayName, ignoreIsBlock, isChatKind, isImageFile, resolveMediaUrl } from '../lib/util'
import { heldOnAccount, type NotifyLevel } from '../lib/notifylevels'
import { runExport } from '../lib/exporter'
import type { ForumPost } from '../lib/forum'
import { DM_GROUP_ID, INVITATIONS_GROUP_ID, MENTIONS_GROUP_ID, isDirectMessage } from '../lib/groups'
import { listInvitations, type Invitation, type FileOffer } from '../lib/invitations'
import { parseDeepLink, parseGoogleMeetLink, type DeepLink, type IrcLink } from '../../../shared/deeplink'
import {
  buildDeepLinkPrompt,
  chooseDeepLinkAccount,
  deepLinkCandidates,
  deepLinkRequiresConfirmation,
  describeInviteUrl,
  findExistingBufferForDeepLink,
  sameIrcNetwork,
  type DeepLinkAnchor,
  type DeepLinkPrompt
} from '../lib/deeplink-account'
import { GIF_ACCOUNT_PREF, pruneGifAccountMap, readGifAccountMap } from '../lib/gif-account'
export { sameIrcNetwork }
import { MatrixCalls, type CallMember, type MatrixCallEvent, type RingingCall } from '../lib/matrixcall'
import { SfuCall, type SfuHandlers, type SfuParticipant } from '../lib/livekit'
import type { CallPhase } from '../lib/webrtc'
import { Levels } from '../lib/levels'
import { firstFrame, SCREEN_CHOICE_MS } from '../lib/capture'
import { cameraKey, closeFeeds, feedFrame, streamKey as feedStreamKey } from '../lib/framefeed'
import { DEFAULT_QUALITY, encodeSettings, sendCamera, shareScreen, type VideoQuality } from '../lib/discordscreen'
import type { PopoutState } from '../../../shared/ipc'
import { isNewerVersion } from '../lib/version'
import { ask } from '../lib/ask'
import { steamRoomIds, type SteamChatGroup } from '../lib/steamchat'
import { SteamVoice, type SteamRing, type SteamVoicePhase, type SteamVoiceTarget } from '../lib/steamvoice'
import { RocketChatCalls } from './rocketchatcalls'
import { TelegramCall, type TelegramCallInfo } from '../lib/telegramcall'
import { TelegramVoice, type TelegramVoiceParticipant, type TelegramVoicePhase } from '../lib/telegramvoice'

/**
 * The whole client-side model, held in one immutable object that is replaced
 * on every change. Components read slices of it through useSyncExternalStore,
 * so a selector that returns a field reference stays referentially stable
 * between unrelated updates and doesn't re-render on them.
 *
 * Event semantics here mirror the original QML frontend exactly; where a rule
 * is non-obvious the reason is noted at the handler.
 */

/** A wire Buffer plus the local-only counters nobilis doesn't track. */
/** An event on right now, as the top of a guild's channel list shows it. */
export interface LiveDiscordEvent {
  id: string
  name: string
  where: 'voice' | 'stage' | 'external'
  channelId?: string | null
  channelName?: string | null
  location?: string | null
}

/** A forum's posts as last read. */
export interface ForumPageCache {
  at: number
  sort: 'active' | 'created'
  posts: ForumPost[]
  hasMore: boolean
  tags: { id: string; name: string; emoji?: string | null; moderated?: boolean }[]
}

export interface BufferEntry extends WireBuffer {
  unread: number
  highlight: boolean
  /**
   * How many of the unread messages mention this account. The count the rail
   * shows: a tile that says 33 for thirty-three messages in a busy channel is
   * noise, where one that says 2 for two people asking for you is the point.
   */
  mentions: number
  /**
   * Left unread on purpose, rather than merely not read yet.
   *
   * Separate from `unread` because it outlives the count: a room marked this
   * way stays marked after its messages have been seen, which is the whole
   * point - it is a note to come back, not a tally. Matrix only, since it is
   * the one service here with an account-level place to keep it, which is what
   * lets the mark follow somebody to their phone.
   */
  markedUnread?: boolean
}

/** A wire Message plus local optimistic-send bookkeeping. */
/** One person in a call, as the call view draws them. */
export interface CallTile {
  id: string
  /** Protocol user id where known, so per-user volume controls apply. */
  userId?: string
  label: string
  stream: MediaStream | null
  /** Whether there is a live picture, as opposed to a name and a microphone. */
  hasVideo: boolean
  /** This end, which is drawn silent and is the one that can be muted here. */
  self?: boolean
  muted?: boolean
  speaking?: boolean
  /** Heard and not drawn (see SfuParticipant). */
  soundOnly?: boolean
}

export interface ChatMessage extends Message {
  /** Set on a locally-echoed message that nobilis hasn't confirmed yet. */
  pending?: boolean
  /** Epoch ms when a slowmode-queued message will be sent; shown as a countdown with cancel. */
  slowmodeUntil?: number
  /** Set once the send definitively failed or timed out. */
  failed?: boolean
  errorText?: string
  /** The body as typed, kept so a retry can resend the original text. */
  pendingBody?: string
  pendingReplyTo?: string
  /** The staged file or files, kept for the same reason as the body. */
  pendingAttachment?: string | string[]
  /** Which of those go as spoilers. */
  pendingSpoilers?: string[]
  /**
   * Where the attachment's upload has got to, while one is running.
   *
   * Absent on a message with no file, and cleared the moment the upload
   * ends either way - so its presence is exactly "there is an upload
   * happening for this row", which is what the spinner is drawn from.
   */
  upload?: {
    phase: 'preparing' | 'sending' | 'waiting'
    bytes: number
    host: string
    since: number
    /** Bytes taken by the connection and in all, from an upload that counts them. */
    sent?: number
    total?: number
    /** How many files are going in this message, when more than one. */
    files?: number
  }
}

/**
 * Whether two hostnames are the same place to chat.
 *
 * Not string equality: a network is a pool of servers, and somebody connected
 * through `irc.eu.libera.chat` who clicks a link to `irc.libera.chat` is
 * already there. Falls back to comparing the names where neither is a network
 * this client knows, which is the best that can be said about a host nothing
 * has ever heard of.
 */
/** A Signal notification profile that is on. */
export interface SignalProfileOn {
  id: string
  name: string
  emoji?: string | null
}

/** A thread, as it is being read: what was fetched, and whether it still is. */
export interface OpenThread {
  bufferId: string
  rootId: string
  messages: ChatMessage[]
  loading: boolean
}

/**
 * Buffer ids for rooms being joined, which exist only in this window.
 *
 * Prefixed rather than flagged so that anything walking the list can tell one
 * from a real buffer without being taught about joining at all - and so an id
 * can never collide with a daemon's, which are "account|name".
 */
const JOINING_PREFIX = 'joining:'

/** How long a stand-in waits for its room before admitting nothing came. */
const JOIN_GIVE_UP_MS = 30_000

export function isJoining(buffer: { id: string }): boolean {
  return buffer.id.startsWith(JOINING_PREFIX)
}

/** The channels in an account's autojoin string, however it was written. */
function autojoinList(autojoin: string | undefined): string[] {
  return (autojoin ?? '')
    .split(/[,\s]+/)
    .map((c) => c.trim())
    .filter(Boolean)
}

/** What a Kick channel is broadcasting, as the daemon last asked. */
/**
 * One option in a poll, or one outcome in a prediction.
 *
 * `votes` carries both: a poll counts people, a prediction counts points, and
 * the card draws the same bar either way.
 */
/**
 * The one message a channel has pinned above its chat.
 *
 * Kick only, for now. `id` is the pinned message's own, which is what a
 * dismissal is keyed on - putting this one away must not put the next one
 * away, and the next one is the whole reason a channel pins anything.
 */
export interface PinnedMessage {
  id: string
  from: string
  body: string
}

export interface LiveCardOption {
  /**
   * Whatever the service calls this answer.
   *
   * A number on a Kick poll, a ULID string on a Kick prediction - the card
   * only ever hands it back where it came from, so it is carried rather than
   * converted.
   */
  id: string | number
  label: string
  votes: number
  /** How many people are behind it, where the service counts that too. */
  backers?: number | null
  /** A prediction's payout, as the service words it: "1:2.8". */
  odds?: string | null
  winner?: boolean
}

/**
 * A poll or a prediction: one question, a set of answers, and a clock.
 *
 * Not named for any service. Kick is the first to send one, but Discord and
 * Matrix both have polls of their own, and the card that draws this is
 * whatever the protocol underneath it happens to be.
 *
 * `remaining` is the seconds left when the daemon heard about it, and
 * `receivedAt` is when that was - the card counts down from the pair rather
 * than asking every second.
 */
export interface LiveCard {
  bufferId: string
  kind: 'poll' | 'prediction'
  id: string
  title: string
  options: LiveCardOption[]
  duration: number
  remaining: number
  resultDisplayDuration: number
  hasVoted: boolean
  votedOptionId: string | number | null
  /** Signal's: a poll that takes several answers - a click adds or takes one away, and the vote is all of them. */
  multiple?: boolean
  /** Every answer this account has picked, where there can be more than one. */
  votedOptionIds?: (string | number)[]
  /** A vote can be changed after it is cast (Signal), so the answers stay clickable. */
  changeable?: boolean
  /** What this account has riding on it, in points. */
  stake?: number | null
  /** Points left to bet with, where the service says. */
  balance?: number | null
  /** The smallest bet the service will take. */
  minBet?: number | null
  /** A prediction's pot, in points. */
  total?: number | null
  /** What this account stands to get back, where the service says. */
  yourReturn?: number | null
  /** Shown here but not answerable from it: no vote or bet buttons. Twitch's, for an account with no twitch.tv session. */
  readOnly?: boolean
  /** The service gives no way to end it from a viewer's card (Twitch's polls). */
  noEnd?: boolean
  /** The service keeps the split until it closes (Telegram's "results when it ends"): no percentages to draw yet. */
  resultsHidden?: boolean
  /** How many have voted, where the service says so apart from the answers' counts. */
  voters?: number | null
  /** "open", "locked", "resolved" - whatever the service calls it. */
  state?: string | null
  /**
   * Whether it is still taking answers, where the service says so outright.
   *
   * Kick's polls run on a clock and this is absent; a Matrix poll runs until
   * somebody ends it, so the countdown would never start and the card would
   * open closed.
   */
  open?: boolean
  /**
   * When the daemon heard this, in unix seconds.
   *
   * The countdown reads from here rather than from when the event happened
   * to arrive: `remaining` was true at a moment, and a card replayed into a
   * window that opened later would otherwise appear to have its whole time
   * still left.
   */
  asOf?: number
  /** The same moment on the client's own clock, in milliseconds. */
  receivedAt: number
  /** When it happened, on history rows read back from storage. */
  ts?: number
  /**
   * The service has taken it down.
   *
   * The card stays anyway, showing how it went, until the reader folds it
   * away - a result nobody has looked at yet is worth more than the space it
   * occupies, and one that vanishes the instant it closes is one you never
   * saw the answer to.
   */
  closed?: boolean
}

/**
 * When a card was true, on this machine's clock.
 *
 * The daemon stamps every card with the second it heard it, so a card that
 * has been sitting in the daemon - replayed into a window opening now, or
 * read back out of storage - counts down from when it happened rather than
 * from when it arrived here. Falls back to now for anything unstamped, which
 * is the old behaviour and the best guess available.
 */
export function cardHeardAt(card: LiveCard): number {
  return card.asOf ? card.asOf * 1000 : Date.now()
}

/** Where a card lives in state: one poll and one prediction per channel. */
export function cardSlot(bufferId: string, kind: string): string {
  return `${bufferId}|${kind}`
}

export interface KickStream {
  bufferId: string
  live: boolean
  title?: string | null
  category?: string | null
  viewers?: number | null
  /** Unix seconds the stream started, for "live for 2h 14m". */
  startedTs?: number | null
  followers?: number | null
  /**
   * Whether this account follows the channel, or absent when it cannot say -
   * a Kick account that is not signed in reads chat and knows nothing about
   * follows, and a button offering to follow there would fail when pressed.
   */
  following?: boolean | null
  /**
   * Where the video is: a signed Amazon IVS playlist, good for watching in
   * this window rather than in a browser tab beside it.
   *
   * Replaced shortly before the signature in it expires, which is about every
   * seven minutes - so whoever is playing it reads the current one rather
   * than the one they started with, and does not start over for a new one.
   */
  playbackUrl?: string | null
  /** Unix seconds the address stops being accepted, where it says. */
  playbackExpires?: number | null
  /** The broadcast's own id: a different one is a different stream, even in the same channel. */
  livestreamId?: number | null
  /** Twitch only: whether Twitch says ads are not for this account (its Turbo, or a subscription). */
  adFree?: boolean | null
  /**
   * Why a live stream has no picture to offer, in words: subscribers only, blocked where this is
   * watched from. Absent when there is one, or when the channel is not live.
   */
  playbackError?: string | null
}

/** One box on a form a Discord bot sent. */
export interface DiscordModalField {
  customId: string
  label: string
  /** Several lines rather than one - Discord's "paragraph" style. */
  long: boolean
  placeholder?: string
  value?: string
  required?: boolean
  minLength?: number | null
  maxLength?: number | null
}

export interface DiscordModal {
  accountId: string
  bufferId: string
  id?: string
  customId: string
  applicationId?: string
  title: string
  fields: DiscordModalField[]
}

export type ActivePanel = '' | 'accounts' | 'settings' | 'join' | 'downloads'

/** A room being looked into without having been joined. */
export interface PeekTarget {
  accountId: string
  roomId: string
  alias: string
  name: string
  /** The homeserver that listed it, which is where to ask about it. */
  via: string
  joinRule?: string
  /** Set once Join has been pressed, until the room arrives or the join fails. */
  joining?: boolean
}

/** A Steam group's room that has voice, and who is in it. */
export interface SteamVoiceRoom {
  roomId: string
  bufferId?: string | null
  name: string
  members: { userId: string; nick: string; avatarUrl?: string | null; isSelf?: boolean }[]
}

export interface ChatState {
  /** Who is composing, per buffer, with when to stop believing it. */
  typingByBuffer: Record<string, { nicks: string[]; until: number }>
  /** Epoch ms when the next message may be sent in a slowmode channel, per buffer. */
  slowmodeUntil: Record<string, number>
  /**
   * Who has read up to which message, per buffer.
   *
   * Keyed by message id because that is where the marker is drawn, and a
   * person appears under exactly one of them - the whole set for a room
   * arrives at once and replaces what was there, so somebody moving forward
   * cannot leave a copy of themselves behind on an older message.
   */
  readersByBuffer: Record<string, Record<string, MessageReader[]>>
  /**
   * The thread being read, if any.
   *
   * One at a time, and held here rather than in the panel's own state so that
   * opening a thread from a message survives the panel being closed and
   * reopened, and so the composer can send into it.
   */
  openThread: OpenThread | null
  /**
   * A released moho newer than this one, shown at the top of the mentions
   * inbox until it is dismissed or installed. Null when there is none, or
   * when asking has been switched off.
   */
  newRelease: { version: string; name: string; url: string } | null
  linkUp: boolean
  accounts: Account[]
  buffers: BufferEntry[]
  /** Rail entries - guilds, spaces, DM collections and account entries. */
  groups: BufferGroup[]
  /** Which rail entry the channel pane is showing. */
  activeGroupId: string
  /**
   * Why an account is in the state it is, per account.
   *
   * The daemon reports this on every reconnection cycle - what failed and how
   * long until the next attempt - and it used to be dropped on the floor,
   * which is why an account could sit at "connecting" for five minutes with
   * nothing to read.
   */
  connectionDetail: Record<string, string>
  /**
   * When each reconnecting account tries next, in milliseconds since the
   * epoch - counted down to on screen (state/hooks' useConnectionDetail)
   * rather than said once as "reconnecting in 60s" and left there.
   */
  connectionRetryAt: Record<string, number>
  /** Whether the daemon sends everything through Tor or the proxy, accounts
   *  or not - so every conversation is routed, not only a routed account's. */
  tunnelAll: boolean
  /** Where routed traffic goes: moho's own Tor, or a SOCKS5 proxy the user
   *  named - one daemon-wide choice, so one icon for every routed account. */
  route: { kind: 'tor' } | { kind: 'proxy'; address: string }
  /** Sound devices and whether voice is silenced, as the daemon sees them. */
  voicePrefs: VoicePrefs
  audioDevices: AudioDevice[]
  /** The selected guild's voice channels, and who is in each. */
  voiceChannels: VoiceChannel[]
  /** Which guild `voiceChannels` describes, so a stale update is ignorable. */
  voiceGuildId: string
  /** Live voice connections, so the pane can show what you are in. */
  voiceSessions: VoiceSession[]
  /** Conversations ringing right now, newest last. */
  incomingCalls: IncomingCall[]
  /** The voice rooms of each Steam group and who is in each, keyed by `account|group`. */
  steamVoiceRooms: Record<string, SteamVoiceRoom[]>
  /** Steam calls waiting to be answered. */
  steamRings: SteamRing[]
  /** The Steam voice this window holds, if any: where, and how far it has got. */
  steamVoiceNow: { accountId: string; target: SteamVoiceTarget; phase: SteamVoicePhase } | null
  /** The Telegram voice chat this window is in, if any: where, how far it has got, who is in it and who is speaking. */
  telegramVoiceNow: {
    accountId: string
    bufferId: string
    name: string
    phase: TelegramVoicePhase
    people: TelegramVoiceParticipant[]
    speakers: string[]
    forcedMute: boolean
  } | null
  /** Each Telegram account's one-to-one call as its daemon last said, ringing or going, by account. */
  telegramCalls: Record<string, TelegramCallInfo>
  /** Which of them has its media in this window. */
  telegramCallHere: { accountId: string; callId: string } | null
  /** A call that has just ended and that Telegram asks to have rated. */
  telegramRating: { accountId: string; callId: string; name: string } | null
  /** Whether each Telegram conversation has a voice chat going, as Telegram last said, by buffer. */
  telegramVoiceCalls: Record<string, boolean>
  /** A group somebody has asked to leave, waiting on the confirmation. */
  leaveRequest: { id: string; name: string; kind: string } | null
  /**
   * A link waiting for an account to be made for it.
   *
   * Set only where following one could not be finished: there is no account
   * on that network yet, so the accounts page opens with what the link
   * already knew filled in. Cleared once that form has been through.
   */
  pendingLink: IrcLink | null
  /** A deep link or card action waiting for confirmation and/or account selection (C3, C15, D19). */
  deepLinkChoice: DeepLinkPrompt | null
  /**
   * Who the next message is being whispered to, if anybody.
   *
   * Beside `replyingTo` and behaving like it, because from where somebody is
   * sitting these are the same kind of thing: a target the composer is aimed
   * at until they change their mind.
   */
  whisperingTo: string | null
  /** Files offered over IRC, newest first, offers and transfers together. */
  transfers: DccTransfer[]
  /**
   * Transfers put out of the way, by id.
   *
   * Only about the floating card - a minimised transfer is still running and
   * still listed under Downloads. Kept in the store rather than in the panel
   * so it survives the panel unmounting when the last card goes away.
   */
  minimisedTransfers: string[]
  /**
   * Everything that has mentioned you, newest first, across every service.
   *
   * Held here rather than fetched by the inbox when it opens, because the
   * button carries a count and a count that only becomes true once looked at
   * is no use. Seeded from the daemon - the point of an inbox is the mention
   * in a channel nobody opened, which this client has never seen - and kept
   * current from the live stream afterwards.
   */
  mentions: Message[]
  /**
   * When each buffer was last read, in seconds.
   *
   * Mirrored into state as well as onto disk because the store writes this
   * one through to main directly rather than through the preference hook, so
   * nothing in the renderer's preference cache ever learns it changed. A
   * component reading it from there would have shown whatever was on disk at
   * startup and never moved - which for the mentions inbox meant a mention
   * staying unread after its channel had been opened and read.
   */
  lastReadTs: Record<string, number>
  /**
   * A message the view should scroll to once it has rendered.
   *
   * Held here rather than scrolled to directly, because the log decides its
   * own scroll position - it pins itself to the bottom while you are reading
   * there, and a jump has to turn that off rather than fight it. Cleared by
   * the log once it has done so.
   */
  jumpTarget: string
  activeBufferId: string
  /**
   * Conversations open in a window of their own.
   *
   * `open` is every one of them; `watched` is those whose window is on screen,
   * which is the set that needs no unread badge here because somebody is
   * already looking at it somewhere else.
   */
  popouts: PopoutState
  /** Set in a popped-out window, naming the one conversation it may show. */
  pinnedBufferId: string
  activePanel: ActivePanel
  /** Files offered device to device (XMPP, XEP-0234), by account, waiting on the Invitations tile. */
  fileOffers: Record<string, FileOffer[]>
  /** An `xmpp:…?register` invitation that was opened: the Accounts form makes the account with it (XEP-0401). */
  xmppRegistration: { server: string; preauth: string; inviter?: string } | null
  /**
   * The room being looked at, if any. Shown in the conversation's own pane in
   * place of a conversation, and gone the moment one is selected.
   */
  peek: PeekTarget | null
  joinPanelAccountId: string
  messagesByBuffer: Record<string, ChatMessage[]>
  presenceByBuffer: Record<string, Member[]>
  /** Points the signed-in account has in each Kick channel, as Kick last pushed them. */
  kickPointsByBuffer: Record<string, number>
  /** A Twitch channel's points as this account last heard: the balance. */
  twitchPoints: Record<string, { points: number | null; name?: string | null }>
  /** How many people a roster stands for, where the service says it is more than it lists (Kick). */
  presenceTotalByBuffer: Record<string, number>
  /** Buffers whose initial backlog fetch has completed. */
  loadedBuffers: Record<string, true>
  loadingMore: Record<string, true>
  /** Reading forward, towards the present, from somewhere jumped to. */
  loadingNewer: Record<string, true>
  /**
   * Where a conversation is missing its middle, as the id of the last message
   * before the hole.
   *
   * Set by arriving somewhere directly - a pinned message, a search result -
   * which puts one moment of a conversation on screen above a present that
   * belongs to a different week. Without it a reader scrolling down out of
   * that moment steps over the gap without being told there was one.
   */
  historyGapAfter: Record<string, string>
  /** Per-buffer "New messages" divider timestamp, snapshotted on open. */
  dividerTsByBuffer: Record<string, number>
  matrixPermissions: Record<string, RoomPermissions>
  /**
   * What each Kick channel is broadcasting, by buffer.
   *
   * A Kick channel is a stream as much as a chat, and moho showed only the
   * chat - so the title, the game and the number of people watching, which is
   * most of what a viewer wants to know, were nowhere.
   */
  kickStreams: Record<string, KickStream>
  /** Daemon-wide per-service autojoin-all switches for Kick and Twitch. */
  channelPrefs: ChannelPrefs
  /** Whether the account may moderate each Twitch channel it has open, as Twitch last said. */
  twitchRights: Record<string, boolean>
  /** What the account may do in each Sneedchat room it has open, as the chat's page said. */
  sneedchatPowers: Record<string, SneedchatPowers>
  /** Each Kiwi Farms room's featured stream, by conversation: null for none, absent until asked. */
  sneedchatStreams: Record<string, SneedchatStream | null>
  /** The reactions Kiwi Farms offers, for the reaction picker. */
  sneedchatReactions: CustomEmoji[]
  /** The poll and prediction running in each channel, by `cardSlot`. */
  livePolls: Record<string, LiveCard>
  /**
   * What each Kick channel has pinned above its chat, by buffer.
   *
   * Standing state rather than a stream of events: a channel has one pin at a
   * time and it stays until it is replaced, so this is the current answer
   * rather than a log of answers.
   */
  pinnedByBuffer: Record<string, PinnedMessage>
  /** Cards the reader has folded away, by card id. */
  /** An old poll or prediction being read back, over the conversation. */
  reviewCard: LiveCard | null
  /** A Signal view-once picture or video being looked at: shown over everything, and gone when closed. */
  viewOnce: { path: string; kind: 'image' | 'video'; from: string; width?: number; height?: number } | null
  /** Which messages each Matrix room has pinned, newest last. */
  /** Which messages a conversation has pinned, where the service says so. */
  pinnedMessages: Record<string, string[]>
  /** How many replies or comments a message has, where the service says so (Telegram): by conversation, then message. */
  threadCounts: Record<string, Record<string, number>>
  /** What each Mattermost account's server offers and how it reads threads, by account id (the daemon's `mattermostServer`). */
  mattermostServers: Record<string, MattermostServer>
  /** The posts each Mattermost account has saved, by account id. */
  mattermostSaved: Record<string, string[]>
  /** The messages each Slack account has saved for later, by account id. */
  slackSaved: Record<string, string[]>
  /** Each Slack account's workspace, and the organisation it is part of. */
  slackWorkspaces: Record<string, SlackWorkspace>
  /**
   * The pinned messages themselves, once somebody has asked for them. The ids
   * above say that something is pinned; these say what, for the banner over
   * the log and for the list in the header, which are the same answer.
   */
  pinnedRows: Record<string, Message[]>
  /**
   * The last page of posts read from each forum, so coming back to one shows it
   * at once instead of asking again. Read again when it is a minute old, or
   * when the sort changes.
   */
  forumPages: Record<string, ForumPageCache>
  /** Friends and pending requests per Discord account, as they change. */
  discordFriends: Record<string, DiscordFriend[]>
  /**
   * A Matrix call: the one ringing, and the one that is up.
   *
   * Held here rather than in a component because a call outlives whatever is
   * on screen - navigating away from the conversation does not end it, and
   * the panel that shows it has to be able to find it again.
   */
  ringingCall: RingingCall | null
  /** The Signal call RingRTC is on (in main), and whether RingRTC is there at all. */
  signalCall: SignalCallState | null
  signalCallsAvailable: boolean
  signalGroupCall: SignalGroupCallState | null
  /** The notification profile on for each Signal account, if one is. */
  signalProfiles: Record<string, SignalProfileOn | null>
  /** Reactions in the group call, shown for a moment over whoever sent them (by demux id). */
  signalCallReactions: { demuxId: number; value: string; at: number }[]
  signalGroupRings: SignalGroupRing[]
  /** The call put away without being hung up. */
  callMinimized: boolean
  /** Reactions just made in the call, and what is being said in it where captions are on. */
  callReactions: { key: number; name: string; emoji: string }[]
  callCaptions: { id: string; name: string; text: string }[]
  callCaptionsOn: boolean
  /** The call is drawn in a window of its own rather than over the conversation. */
  callPoppedOut: boolean
  /** The stream being watched is in a window of its own. */
  streamPoppedOut: boolean
  /** Whether a search has results to show in the column beside the conversation. */
  searchPane: boolean
  /** Whether that window is the small one kept over everything else. */
  streamOnTop: boolean
  /**
   * Who is in each room's call, by buffer.
   *
   * A group call has no invitation - it is a piece of room state saying
   * people are in one - so this is how a room offers a call to join.
   */
  callMembers: Record<string, CallMember[]>
  /**
   * The Kick stream being watched, if any.
   *
   * Beside the call rather than inside it: they draw into the same surface
   * and only one of them can have it, but a stream is a broadcast being
   * received and a call is a conversation being held, and the daemon knows
   * nothing about this one - it is a URL and a video element.
   */
  watching: { bufferId: string; accountId: string; title: string } | null
  /** The stream put away without being stopped. */
  watchMinimized: boolean
  /**
   * A form a Discord bot asked for, while it is being filled in.
   *
   * One at a time: a modal is the answer to something just pressed, and a
   * second arriving while one is open is a bot talking over itself.
   */
  discordModal: DiscordModal | null
  /**
   * How many scheduled events each Discord guild has coming or on, by
   * `accountId|guildId`. Absent or none means no events row in its list.
   */
  discordEventCounts: Record<string, number>
  /** The events on right now, by `accountId|guildId`: a card each at the top of its list. */
  discordLiveEvents: Record<string, LiveDiscordEvent[]>
  /** Live-event cards closed with their ×, for as long as this window is open. */
  dismissedLiveEvents: string[]
  /** The events pane, while open: whose guild. */
  eventsPane: { accountId: string; guildId: string } | null
  /** The server whose settings are open, by its rail entry. */
  serverSettings: { id: string; accountId: string } | null
  /** The create-an-event panel, while open. */
  eventCreate: { accountId: string; guildId: string } | null
  /** The screens and windows on offer, while somebody is choosing one. */
  screenSources: { id: string; name: string; thumbnail: string }[] | null
  /**
   * Which account this window is sharing a screen from into a Discord call,
   * if any. An account rather than a flag: one window can be in two
   * accounts' calls, and only one of them is sharing.
   */
  discordSharing: string | null
  /** What is being shared, so the person sharing can see it. */
  discordShareStream: MediaStream | null
  /**
   * This end's camera in a Discord call, while it is on: the capture, so the
   * call can show you what everybody else sees.
   */
  discordCamera: { accountId: string; stream: MediaStream } | null
  /**
   * Who is streaming right now, by Discord user id, and the key their stream
   * is named by.
   *
   * Kept here rather than derived from the voice roster because the roster
   * says *that* somebody is streaming and this says *which* stream - and the
   * key is what watching one is asked for by.
   */
  discordStreams: Record<string, string>
  /**
   * Whose camera is on in a Discord call, as `accountId|userId`. Set by the
   * first frame and cleared by the `ended` one - not touched in between, so
   * thirty frames a second do not redraw the window.
   */
  discordCameras: Record<string, true>
  /** The stream being watched, if any. One at a time, deliberately. */
  /** Go Live streams currently being watched, keyed by `accountId|userId`. */
  discordWatching: Record<string, { accountId: string; streamKey: string; userId: string; nick: string }>
  /** Who is in each Stoat conversation's call, by buffer, as the daemon last said. */
  stoatVoice: Record<string, StoatVoiceMember[]>
  /** Active Google Chat Huddles / Meet calls detected per buffer. */
  googleChatHuddles: Record<string, GoogleChatHuddle>
  /** What each Rocket.Chat conversation's call button can do, and the calls ringing at the other end, by conversation. */
  rocketchatOffers: Record<string, RocketChatCallOffer>
  rocketchatCalling: Record<string, RocketChatCalling>
  activeCall: {
    accountId: string
    bufferId: string
    phase: CallPhase
    /** Whether this end offered a camera. */
    video: boolean
    muted: boolean
    sharingScreen: boolean
    /** Whether this end is sending a picture. */
    cameraOn: boolean
    /**
     * Whether the call is held on a media server rather than between two
     * people. It decides what can be offered: a camera needs the server.
     */
    onServer: boolean
    /** What a call that is not connected yet waits for, in words. */
    note?: string
    /** People asking to be let into a Google Meet call. */
    knocks?: MeetKnock[]
  } | null
  /** Who each Matrix account has asked never to hear from. */
  ignoredByAccount: Record<string, string[]>
  /** Buffer id -> what that Matrix room has hung on its wall. */
  matrixWidgets: Record<string, unknown[]>
  /** Rooms each Matrix account has been invited to and not answered. */
  matrixInvites: Record<string, MatrixInvite[]>
  /** Who has asked each account to be their friend, by account. */
  friendRequests: Record<string, FriendRequest[]>
  /** A Signal group link that was opened, waiting in the Join panel to be looked at. */
  signalGroupLink: string
  /** Which invitation the invitations page is showing. */
  activeInvitationKey: string
  /** A question asked about a Steam friend, waiting on an answer in a dialog. */
  steamDialog: { what: 'nickname' | 'remove' | 'block'; bufferId: string } | null
  /** A Slack sign-in was just added, and its notice is not closed yet. */
  slackSignedIn: boolean
  /**
   * The profile being shown, or null.
   *
   * One at a time, and held here rather than in the card: the answer arrives
   * from the daemon as an event some time after the question was asked, so
   * whatever draws it cannot be the thing that asked.
   */
  profile: Profile | null
  /** Where the card was asked for from (the name or avatar), for it to open beside; none for the middle of the window. */
  profileAnchor: { x: number; y: number; w: number; h: number } | null
  /** Whether the card is showing because the pointer rests on a name, rather than because it was opened. */
  profileHover: boolean
  /** Each Steam account's friend groups as Steam last said them; absent until it has. */
  steamGroups: Record<string, SteamGroup[]>
  /** Each Telegram account's chat folders as Telegram last said them, in its order; absent until it has. */
  telegramFolders: Record<string, TelegramFolder[]>
  /** The folders each Discord account keeps its servers in, for every Discord account the daemon has. */
  discordFolders: Record<string, RailFolder[]>
  /** Each Fluxer account's guild folders from `user_settings.guild_folders`. */
  fluxerFolders: Record<string, { id: string; name: string; colour?: string; members: string[] }[]>
  replyingTo: { id: string; from: string; body: string } | null
  /** Whether answering pings the author (Discord's "@ ON"): on for every new reply. */
  replyPing: boolean
  /** The message being edited in place, if one is: at most one per window. */
  editingId: string
  toasts: Toast[]

  /** Sneedchat's site-wide smiley table, fetched once and memoised. */
  smilies: SmilieEntry[]
  smilieIndex: SmilieIndex | null
  /** Per-buffer Discord guild emoji, fetched lazily per buffer. */
  bufferEmoji: Record<string, CustomEmoji[]>
  /** The one in-flight Matrix verification, if any (nobilis allows one per account). */
  matrixVerification: MatrixVerification | null

  // Login flows
  discordQrPath: string
  discordLoginStatus: string
  /** The account being re-authenticated, or '' for a brand-new one. */
  discordReauthAccountId: string
  sneedChatLoginStatus: string
  /** A password sign-in is under way: Connect is not offered a second time
   * while the first is still grinding through the gate and the captcha. */
  sneedChatLoginPending: boolean
  /** The sign-in that stopped at a check only the forum's page takes, for the form that started it to open. */
  sneedChatNeedsBrowser: string
  matrixLoginStatus: string
}

/** A person as the daemon reports one in a Steam friend request. */
interface SteamPerson {
  steamid: string
  name: string | null
  avatarUrl?: string | null
}

function personToRequest(p: SteamPerson): FriendRequest {
  return { id: p.steamid, name: p.name, avatarUrl: p.avatarUrl }
}

/** One person in a Stoat call. */
export interface StoatVoiceMember {
  userId: string
  name: string
  avatarUrl?: string | null
  camera: boolean
  screen: boolean
  muted: boolean
  isSelf?: boolean
}

export type Toast = ToastItem

const INITIAL: ChatState = {
  newRelease: null,
  linkUp: false,
  accounts: [],
  buffers: [],
  groups: [],
  activeGroupId: '',
  connectionDetail: {},
  connectionRetryAt: {},
  tunnelAll: false,
  route: { kind: 'tor' },
  voicePrefs: { micMuted: false, deafened: false },
  channelPrefs: { kickAutojoinAll: false, twitchAutojoinAll: false },
  audioDevices: [],
  voiceChannels: [],
  voiceGuildId: '',
  voiceSessions: [],
  steamVoiceRooms: {},
  steamRings: [],
  steamVoiceNow: null,
  telegramVoiceNow: null,
  telegramCalls: {},
  telegramCallHere: null,
  telegramRating: null,
  telegramVoiceCalls: {},
  leaveRequest: null,
  incomingCalls: [],
  transfers: [],
  minimisedTransfers: [],
  pendingLink: null,
  deepLinkChoice: null,
  whisperingTo: null,
  mentions: [],
  lastReadTs: {},
  jumpTarget: '',
  activeBufferId: '',
  popouts: { open: [], watched: [] },
  pinnedBufferId: '',
  activePanel: '',
  xmppRegistration: null,
  fileOffers: {},
  peek: null,
  joinPanelAccountId: '',
  messagesByBuffer: {},
  presenceByBuffer: {},
  presenceTotalByBuffer: {},
  kickPointsByBuffer: {},
  twitchPoints: {},
  loadedBuffers: {},
  loadingMore: {},
  loadingNewer: {},
  historyGapAfter: {},
  dividerTsByBuffer: {},
    typingByBuffer: {},
  slowmodeUntil: {},
  readersByBuffer: {},
  openThread: null,
  matrixPermissions: {},
  kickStreams: {},
  twitchRights: {},
  sneedchatPowers: {},
  sneedchatStreams: {},
  sneedchatReactions: [],
  livePolls: {},
  pinnedByBuffer: {},
  reviewCard: null,
  viewOnce: null,
  pinnedMessages: {},
  threadCounts: {},
  mattermostServers: {},
  mattermostSaved: {},
  slackSaved: {},
  slackWorkspaces: {},
  callReactions: [],
  callCaptions: [],
  callCaptionsOn: false,
  pinnedRows: {},
  forumPages: {},
  discordFriends: {},
  ringingCall: null,
  signalCall: null,
  signalCallsAvailable: false,
  signalGroupCall: null,
  signalProfiles: {},
  signalCallReactions: [],
  signalGroupRings: [],
  callMinimized: false,
  callPoppedOut: false,
  streamPoppedOut: false,
  searchPane: false,
  streamOnTop: false,
  callMembers: {},
  watching: null,
  watchMinimized: false,
  screenSources: null,
  discordModal: null,
  discordEventCounts: {},
  discordLiveEvents: {},
  dismissedLiveEvents: [],
  eventsPane: null,
  serverSettings: null,
  eventCreate: null,
  stoatVoice: {},
  googleChatHuddles: {},
  rocketchatOffers: {},
  rocketchatCalling: {},
  activeCall: null,
  discordSharing: null,
  discordShareStream: null,
  discordCamera: null,
  discordStreams: {},
  discordCameras: {},
  discordWatching: {},
  ignoredByAccount: {},
  matrixWidgets: {},
  matrixInvites: {},
  friendRequests: {},
  signalGroupLink: '',
  activeInvitationKey: '',
  steamDialog: null,
  slackSignedIn: false,
  profile: null,
  profileAnchor: null,
  profileHover: false,
  steamGroups: {},
  telegramFolders: {},
  discordFolders: {},
  fluxerFolders: {},
  replyingTo: null,
  replyPing: true,
  editingId: '',
  toasts: [],
  smilies: [],
  smilieIndex: null,
  bufferEmoji: {},
  matrixVerification: null,
  discordQrPath: '',
  discordLoginStatus: '',
  discordReauthAccountId: '',
  sneedChatLoginStatus: '',
  sneedChatLoginPending: false,
  sneedChatNeedsBrowser: '',
  matrixLoginStatus: ''
}

/**
 * A call whose failure is not worth reporting and not worth retrying here.
 *
 * Subscribing is the case this exists for: it is re-issued for every buffer
 * each time the buffer list loads, so one that fails because the daemon link
 * is momentarily down repairs itself on reconnect. Left as a bare `void` these
 * became unhandled rejections - one per buffer, on every buffer list load and
 * every channel opened - which fills the console and buries real errors. A
 * toast each would be worse still, since a dropped link fails all of them at
 * once.
 */
/**
 * Whether a message that arrived is the one we just sent.
 *
 * Normally the bodies are identical. A reply on a service with no reply field
 * is the exception: Sneedchat answers somebody by opening the message with an
 * "@Name," mention, which the daemon adds on the way out, so what comes back
 * is longer than what was typed. Matching those strictly left the sent message
 * showing as failed while its own echo appeared beside it as a new message.
 *
 * The looser match is deliberately narrow - only for a message that was sent
 * as a reply, and only when the arriving body ends with exactly what was
 * typed - so an unrelated message that happens to share a suffix cannot
 * swallow somebody's pending send.
 */
/** What a Mattermost server offers, and how the account reads threads there. */
export interface MattermostServer {
  version?: string
  siteName?: string
  /** Replies kept out of the channel and read in their threads (Collapsed Reply Threads). */
  collapsedOn?: boolean
  collapsedThreads?: string
  calls?: boolean
  customStatuses?: boolean
  priority?: boolean
  scheduled?: boolean
  /** Whether the server has a licence: bookmarks, scheduled posts, priority and group calls need one. */
  licensed?: boolean
  teams?: { id: string; name: string }[]
}

function echoMatches(echo: ChatMessage, real: Message): boolean {
  if (echo.pendingBody === real.body) return true
  if (real.bufferId.startsWith('steam:') && echo.pendingBody !== undefined && steamSameText(echo.pendingBody, real.body)) return true
  if (real.bufferId.startsWith('sneedchat:') && echo.pendingBody !== undefined && sneedSameText(echo.pendingBody, real.body)) return true
  if (real.bufferId.startsWith('stoat:') && echo.pendingBody !== undefined && stoatSameText(echo.pendingBody, real.body)) return true
  if (real.bufferId.startsWith('fluxer:') && echo.pendingBody !== undefined && fluxerSameText(echo.pendingBody, real.body)) return true
  if (real.bufferId.startsWith('mattermost:') && echo.pendingBody !== undefined && mattermostSameText(echo.pendingBody, real.body)) return true
  // A file is posted as markup the daemon builds - a BBCode image tag on
  // Sneedchat, a bare link on IRC - so what comes back is never what was
  // typed, and usually nothing was typed at all. Matching on the whole body
  // could not succeed, so every upload sat pending until it was swept up as
  // having timed out: reported as a failure while the picture was on screen
  // in the same conversation.
  //
  // A caption is still checked where there was one, since it survives into
  // what was posted; without one, the next message back from us in that
  // conversation is it.
  if (echo.pendingAttachment) {
    return !echo.pendingBody || real.body.includes(echo.pendingBody)
  }
  return !!echo.pendingReplyTo && !!echo.pendingBody && real.body.endsWith(echo.pendingBody)
}

/**
 * Trims a failure report down to the part that explains anything.
 *
 * These arrive with the full request URL in them, and a Matrix sync URL
 * carries a sync token longer than the rest of the message combined - which
 * matters because the actual reason and the retry countdown are at the *end*,
 * so a line truncated to fit shows nothing but an opaque token.
 */
function tidyDetail(detail: string): string {
  return detail.replace(/(https?:\/\/[^\s)]+?)\?[^\s)]*/g, '$1')
}

/** The upload host the person chose, or the default if they never did. */
/**
 * Every host the daemon offers, fetched once.
 *
 * Cached because it is asked on every send with an attachment and cannot
 * change while the daemon is up - the list is compiled into it.
 */
interface ListedHost {
  id: string
  accepts: string[] | null
  /** Services this host is kept from - imgur from Sneedchat, which does not embed it. */
  notFor?: string[]
}

let hostListing: Promise<ListedHost[]> | null = null

async function uploadHosts(): Promise<ListedHost[]> {
  if (!hostListing) {
    hostListing = window.moho
      .rpc<ListedHost[]>('listUploadHosts')
      // An older daemon says nothing about what a host takes; assume it
      // takes whatever it is given, which is what happened before this.
      .catch(() => [])
  }
  return hostListing
}

/**
 * Whether this host will take this file for this service, by the daemon's
 * own account.
 */
async function hostAccepts(hostId: string, path: string, service: string): Promise<boolean> {
  const host = (await uploadHosts()).find((h) => h.id === hostId)
  if (host?.notFor?.includes(service)) return false
  if (!host || !host.accepts) return true
  const ext = (path.split(/[\\/]/).pop() || '').split('.').pop()?.toLowerCase() ?? ''
  return host.accepts.includes(ext)
}

/**
 * Where this file should go, for this service.
 *
 * Chosen by service and by whether the file is a picture, because the answer
 * differs on both counts: Sneedchat hosts files itself (`native`), which means
 * nothing on IRC, and postimg.cc takes images and nothing else. Read at send
 * time, since it is a preference somebody may change between one message and
 * the next.
 *
 * A host that will not take this particular file is routed around rather
 * than allowed to refuse it - postimg does not accept avif, which is an
 * image by any ordinary reading. It goes to the host already chosen for
 * everything else, not to one invented here: that is a decision somebody
 * made, and a file should not turn up at a third party they never named.
 *
 * The old single setting is the fallback for anyone who chose a host before
 * this was split in two.
 */
async function uploadHost(service: string | undefined, attachmentPath: string): Promise<string> {
  const kind = isImageFile(attachmentPath) ? 'images' : 'media'
  const perService = service === 'sneedchat' ? 'sneedchat' : 'irc'
  try {
    const prefs = await window.moho.prefs.getAll()
    const legacy = prefs['uploads.host'] as string | undefined
    // postimg takes images and nothing else, so a stored choice of it is
    // carried forward for pictures and not for anything else.
    const legacyUsable = legacy === 'postimg' ? kind === 'images' : !!legacy
    // Sneedchat's own hosting takes pictures and everything else, so it is
    // the answer for both kinds until somebody chooses otherwise; the old
    // single setting predates it and does not speak for it.
    const fallback = perService === 'sneedchat' ? 'native' : 'catbox'
    const chosen =
      (prefs[`uploads.${perService}.${kind}`] as string | undefined) ||
      (perService === 'sneedchat' ? undefined : legacyUsable ? legacy : undefined) ||
      fallback

    if (await hostAccepts(chosen, attachmentPath, perService)) return chosen

    const other = prefs[`uploads.${perService}.media`] as string | undefined
    if (other && other !== chosen && (await hostAccepts(other, attachmentPath, perService))) return other
    return perService === 'sneedchat' ? 'native' : 'catbox'
  } catch {
    return perService === 'sneedchat' ? 'native' : 'catbox'
  }
}

/**
 * This account's own reaction added to or taken off a tally.
 *
 * Only ever moves our own vote: the count follows because we are one of the
 * reactors, and everyone else's stays where it is. A tally that reaches zero
 * disappears, the same as it does when the service reports it, so an
 * optimistic row and a real one look alike.
 */
function applyOwnReaction(list: Reaction[], emoji: string, add: boolean): Reaction[] {
  const existing = list.find((r) => r.emoji === emoji)
  if (!existing) {
    return add ? [...list, { emoji, count: 1, me: true }] : list
  }
  // Already in the state being asked for - the service will say the same.
  if (existing.me === add) return list
  const count = Math.max(0, existing.count + (add ? 1 : -1))
  if (count === 0) return list.filter((r) => r.emoji !== emoji)
  return list.map((r) => (r.emoji === emoji ? { ...r, count, me: add } : r))
}

/**
 * Whether this conversation's service can be asked for one message directly.
 *
 * Discord and Matrix both will (`?around=`, `/context`); IRC, Kick and
 * Sneedchat have no such thing, so reaching a message there is still a walk
 * backwards through what they do offer.
 */
function canFetchAround(bufferId: string): boolean {
  return bufferId.startsWith('discord:') || bufferId.startsWith('matrix:') || bufferId.startsWith('telegram:')
}

/**
 * What a re-broadcast of a conversation does to its unread count: when the service's own count changed, the count is
 * set to it, and otherwise it is left to follow the messages heard. A conversation being read is not given a count.
 * The seeds are taken as sent, absent meaning none, since the daemon leaves a zero out.
 */
function seededCount(
  before: BufferEntry,
  data: WireBuffer,
  active: string | null
): Pick<BufferEntry, 'unreadSeed' | 'mentionsSeed'> & Partial<Pick<BufferEntry, 'unread' | 'mentions' | 'highlight'>> {
  const unreadSeed = data.unreadSeed ?? 0
  const mentionsSeed = data.mentionsSeed ?? 0
  const changed = unreadSeed !== (before.unreadSeed ?? 0) || mentionsSeed !== (before.mentionsSeed ?? 0)
  if (!changed) return { unreadSeed, mentionsSeed }
  if (data.id === active) return { unreadSeed, mentionsSeed }
  return { unreadSeed, mentionsSeed, unread: unreadSeed, mentions: mentionsSeed, highlight: mentionsSeed > 0 }
}

function bestEffort(work: Promise<unknown>, what: string): void {
  void work.catch((e: Error) => console.debug(`[moho] ${what}:`, e.message))
}

/**
 * Scrollback kept in memory per buffer. Older messages stay in nobilis's SQLite
 * store and come back through getBacklog when the user scrolls up, so this cap
 * bounds memory without losing history.
 */
const MAX_MESSAGES_PER_BUFFER = 500
/**
 * How much a buffer may grow to when history has been deliberately loaded.
 *
 * The cap above is what a conversation settles at; this is the ceiling a live
 * message is allowed to trim it back to. They differ because of what trimming
 * does after a jump: reaching a pinned message puts fifty old rows at the top
 * of the list, and in a busy room the very next message would have thrown them
 * straight back out - so the reader arrives somewhere and is moved off it by
 * the first person to speak.
 */
const MAX_MESSAGES_AFTER_LOADING = 2000
/**
 * What a conversation keeps once somebody is reading a different one.
 *
 * A window subscribed to four hundred buffers was holding every one of them at
 * the ceiling above, which is a ceiling meant for the conversation on screen -
 * so an evening of traffic became a few hundred thousand messages that nothing
 * was drawing and nothing would release. This is the tail a buffer is cut back
 * to when it stops being the one in view: enough to fill the screen the moment
 * it is opened again, with everything behind it read back out of the daemon's
 * store by the same paging that already serves scrolling upwards.
 */
const MAX_MESSAGES_IDLE = 200
/** As many mentions as the inbox will hold; the daemon's own limit matches. */
const MAX_MENTIONS = 100
const BACKLOG_PAGE = 200
/** How long "nothing older" is believed before the top is allowed to ask again. */
const HISTORY_END_MS = 10 * 60 * 1000
const SEND_TIMEOUT_MS = 10000

/** An XMPP subscription request as the Invitations tile shows it: who, their words, and what their server says of them (XEP-0489). */
function xmppRequest(q: { jid: string; text: string; server?: string }): FriendRequest {
  const parts = ['wants to see when you are online', q.text ? `\u201c${q.text}\u201d` : '', q.server ? `their server says: ${q.server}` : ''].filter(Boolean)
  return { id: q.jid, name: q.jid, detail: parts.join(' · ') }
}

/** Whether an event is about this verification. The id alone does not say so: two accounts can hold the same one. */
function isVerification(held: MatrixVerification | null, data: { accountId?: string; verificationId?: string }): boolean {
  return !!held && held.accountId === data.accountId && held.verificationId === data.verificationId
}

export class ChatStore {
  private state: ChatState = INITIAL
  private listeners = new Set<() => void>()
  private sendSeq = 0
  /** Timers for messages queued to send after a channel's slowmode countdown. */
  private slowmodeTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** Actual server cooldown (epoch ms) from the last sent message per buffer, excluding queued slots. */
  private slowmodeBaseUntil = new Map<string, number>()
  /** clientId -> the optimistic message awaiting its real echo. */
  private pendingSends = new Map<
    string,
    {
      bufferId: string
      ts: number
      /**
       * Whether the send RPC is still running.
       *
       * The difference between "we are waiting" and "we gave up", and the
       * whole of what went wrong before: an upload to somebody else's host
       * routinely takes longer than the send timeout, so the row went red
       * with a retry button while the upload was still going - and pressing
       * retry started a second upload and a second message, both of which
       * arrived. A request that has not come back has not timed out.
       */
      inFlight: boolean
      /** Named so the daemon's upload progress can be matched to this row. */
      uploadId?: string
    }
  >()
  private toastSeq = 0
  /** Who is talking in a call this window is holding. */
  private levels = new Levels()
  /** The Stoat call this window is in, which is held on a media server like Element's. */
  private stoatCall: { sfu: SfuCall | MattermostCall | GoogleMeetCall | SlackHuddle | TelegramCall | TelegramVoice; bufferId: string; people: SfuParticipant[]; local: MediaStream | null } | null = null
  /**
   * The Discord screen share, while one is running.
   *
   * Held rather than put in state because it is a live object with a socket
   * and an encoder behind it, and state is for what gets drawn - which is
   * `discordSharing` beside it.
   */
  private discordShare: { stop: () => void; stream: MediaStream } | null = null
  /** Where the share was started, which is what stops it. */
  private discordShareWhere: { bufferId: string } | { accountId: string } | null = null
  /** The Discord camera's encoder, held for the same reason. */
  private discordCameraSend: { stop: () => void; stream: MediaStream } | null = null
  /**
   * The Matrix call engine, one per window.
   *
   * Built here rather than per component so a call survives the panel that
   * started it: walking away from a conversation does not hang up, and the
   * bar that follows a call around has to find the same call.
   */
  private matrixCalls = new MatrixCalls({
    send: (bufferId, type, content) => {
      void window.moho
        .rpc('sendMatrixCallEvent', { bufferId, type, content })
        .catch((e: Error) => this.toast('error', `Call signalling failed: ${e.message}`))
    },
    iceServers: async (accountId) => {
      try {
        const answer = await window.moho.rpc<{
          uris?: string[]
          username?: string
          password?: string
          fallback?: string[]
        }>('matrixTurnServers', { accountId })
        const servers: RTCIceServer[] = []
        const uris = answer.uris ?? []
        // One entry carrying every uri, which is how a browser wants them:
        // the credentials are the same for all of a homeserver's relays.
        if (uris.length > 0) servers.push({ urls: uris, username: answer.username, credential: answer.password })
        // A public STUN server as well, unless it has been switched off. It is
        // listed apart from the relay and never given its credentials: it is a
        // mirror that says what this address looks like from outside, and it
        // is what gets a call across two networks when the homeserver's own
        // relay is missing - or is advertised and answers nobody, which looks
        // the same from here.
        const prefs = await window.moho.prefs.getAll()
        if (prefs['matrix.fallbackStun'] !== false && (answer.fallback?.length ?? 0) > 0) {
          servers.push({ urls: answer.fallback! })
        }
        return servers
      } catch {
        // No relay is a working configuration for two people on the same
        // network, and a call worth trying is better than a refusal.
        return []
      }
    },
    // A group call is joined rather than answered, so this end says it is in
    // the room's call and reads back who else is - see matrixcall.ts.
    joinMembership: async (bufferId) => {
      try {
        return await window.moho.rpc<{ userId: string; deviceId: string }>('setMatrixCallMembership', {
          bufferId,
          joined: true
        })
      } catch (e) {
        this.toast('error', `Couldn't join the call: ${(e as Error).message}`)
        return null
      }
    },
    leaveMembership: async (bufferId) => {
      await window.moho.rpc('setMatrixCallMembership', { bufferId, joined: false }).catch(() => {})
    },
    // The daemon holds the encryption, so it is what hands a media key to the
    // devices in the call - one Olm-encrypted event each, the way Element
    // does it.
    sendCallKey: async (bufferId, key, index) => {
      await window.moho.rpc('sendMatrixCallKey', { bufferId, key, index }).catch((e: Error) => {
        this.toast('error', `Couldn't share the call key: ${e.message}`)
      })
    },
    callMembers: async (bufferId) =>
      window.moho.rpc<CallMember[]>('listMatrixCallMembers', { bufferId }).catch(() => []),
    onRinging: (call) => this.set({ ringingCall: call }),
    onPhase: (phase, call) => {
      // A group call reports with no `call` of its own, because it is not one
      // connection but several - the room is the call. Its phase moves the
      // same state the one-to-one path does, and only leaving clears it.
      const group = this.matrixCalls.currentGroup
      if (group && phase !== 'ended') {
        this.set({
          activeCall: {
            accountId: group.accountId,
            bufferId: group.bufferId,
            phase,
            video: group.video,
            muted: this.state.activeCall?.muted ?? false,
            sharingScreen: false,
            // Asked of the call, for the same reason the one-to-one branch
            // below does: this runs on every phase change, and a fixed
            // answer would undo a camera somebody had just turned on.
            cameraOn: this.matrixCalls.cameraOn,
            onServer: true
          }
        })
        return
      }
      if (!call || phase === 'ended') {
        this.set({ activeCall: null })
        return
      }
      this.set({
        callMinimized: this.state.activeCall ? this.state.callMinimized : false,
        activeCall: {
          accountId: call.accountId,
          bufferId: call.bufferId,
          phase,
          video: call.video,
          muted: this.state.activeCall?.muted ?? false,
          sharingScreen: call.call.sharingScreen,
          // Asked of the call rather than assumed. A call placed with video
          // is already sending a camera, one placed without is not, and one
          // where somebody has pressed the button since is neither - this
          // block runs on every phase change and would otherwise put the
          // button back to "off" the moment the call connected.
          cameraOn: call.call.cameraOn,
          onServer: false
        }
      })
    },
    onError: (message) => this.toast('error', message)
  })
  private sweepTimer: ReturnType<typeof setInterval> | null = null
  private mentionsTimer: ReturnType<typeof setTimeout> | null = null

  getSnapshot = (): ChatState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * For the screenshot harness only (window.__mohoShots, installed in
   * main.tsx when the window was started with UI_SHOTS_FLAG): puts state in
   * place directly, as if the daemon had said it.
   */
  shotsPatch(patch: Partial<ChatState>): void {
    if (!window.moho.uiShots) return
    this.set(patch)
  }

  private set(patch: Partial<ChatState>): void {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
    if (patch.accounts && !this.state.pinnedBufferId) this.reportTrayStatus()
  }

  /**
   * Tells main what status each connected account is at, and which statuses
   * any of them can be set to. The tray menu offers those and checks the one of
   * the account with the most to choose from - Discord's rather than a
   * service that has no idle to be at - and main stays quiet, with no popup and
   * no sound, for an account that is on Do not disturb.
   */
  /** What main was last told, so an account list that changed in nothing that matters is not told again. */
  private lastTrayReport = ''

  private reportTrayStatus(): void {
    const statuses: Record<string, string> = {}
    const connected = this.state.accounts.filter((a) => a.state === 'connected')
    // What was chosen, not what is shown: an account idle because its person is
    // away is still online as far as the menu and the notifier are concerned.
    for (const a of connected) if (a.status) statuses[a.id] = a.autoIdle ? 'online' : a.status
    const offered = ALL_STATUSES.filter((s) => connected.some((a) => supportsStatus(a.service, s)))
    const widest = [...connected].sort((a, b) => statusesFor(b.service).length - statusesFor(a.service).length)[0]
    // Invisible is what Discord calls it; where only Matrix has it, it is offline.
    const invisibleName = connected.some((a) => supportsStatus(a.service, 'invisible') && a.service !== 'matrix' && a.service !== 'telegram') ? 'Invisible' : 'Offline'
    const report = JSON.stringify([statuses, offered, (widest?.autoIdle ? 'online' : widest?.status) ?? null, invisibleName])
    if (report === this.lastTrayReport) return
    this.lastTrayReport = report
    window.moho.setAccountStatuses(statuses, offered, (widest?.autoIdle ? 'online' : widest?.status) ?? null, invisibleName)
  }

  // --- lifecycle ------------------------------------------------------

  /**
   * Pins this window to one conversation, for a popped-out window.
   *
   * Everything a conversation needs already reads the open buffer, so a popout
   * is not a second implementation of the log and the composer - it is this
   * store with the open buffer nailed down. What that nail has to stop is the
   * handful of things that would otherwise move it: a notification click, a
   * link from somewhere else on the machine, a jump from a search result in
   * another window.
   */
  pinTo(bufferId: string): void {
    this.set({ pinnedBufferId: bufferId, activeBufferId: bufferId })
  }

  /**
   * Opens a conversation in a window of its own, or raises the one it has.
   *
   * The name goes with it only so the window has something to be called before
   * its renderer has loaded and found the conversation for itself.
   */
  popOut(bufferId: string): void {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    void window.moho.popout.open(bufferId, buffer ? bufferDisplayName(buffer.name) : undefined)
  }

  /** Puts a popped-out conversation back, optionally opening it here. */
  dock(bufferId: string, andShow = false): void {
    void window.moho.popout.close(bufferId, andShow)
  }

  /** Reads whether everything is tunnelled - see `tunnelAll`. */
  async refreshNetSettings(): Promise<void> {
    try {
      const net = await window.moho.rpc<{ tunnelAll?: boolean; torMode?: string; proxy?: string | null }>('getNetSettings')
      this.set({
        tunnelAll: !!net.tunnelAll,
        route:
          net.torMode === 'proxy'
            ? { kind: 'proxy', address: (net.proxy ?? '').replace(/^socks5h?:\/\//, '') }
            : { kind: 'tor' }
      })
    } catch {
      /* an older daemon has no such method */
    }
  }

  async init(initialBufferId: string, initialGroupId = ''): Promise<void> {
    this.set({ activeBufferId: initialBufferId, activeGroupId: initialGroupId })

    void this.refreshNetSettings()
    const looked = (): void => {
      const id = this.ackPending
      if (id && id === this.state.activeBufferId && this.windowIsActive()) bestEffort(this.ackRead(id), 'ack read')
    }
    window.addEventListener('focus', looked)
    document.addEventListener('visibilitychange', looked)
    // Nobody looking is told to servers that can hold back what is not urgent (XMPP's client state indication).
    const attention = (): void => {
      void window.moho.rpc('xmppSetActive', { active: this.windowIsActive() }).catch(() => {})
    }
    window.addEventListener('focus', attention)
    window.addEventListener('blur', attention)
    document.addEventListener('visibilitychange', attention)
    void window.moho.popout.list().then((popouts) => this.set({ popouts }))
    window.moho.popout.onChange((popouts) => this.set({ popouts }))

    const stored = await window.moho.prefs.getAll()
    this.set({ lastReadTs: (stored.lastReadTs as Record<string, number>) ?? {} })
    // The picker is drawn here but asked for by the main process, halfway
    // through a capture request - see main/screenshare.ts. Every window
    // registers, because the question goes to whichever one asked to share.
    window.moho.onScreenPick(async (sources) => (await this.askForScreenSource(sources))?.id ?? null)

    window.moho.onLinkChange((up) => {
      // Only the link coming up is news. Main says it again whenever the tray
      // is redrawn, and taking each of those for a reconnection refreshed
      // everything and put the pane back on the open conversation's server -
      // which is how a Discord account retrying every few seconds kept pulling
      // somebody off the IRC network they had just chosen.
      const wasUp = this.state.linkUp
      this.set({ linkUp: up })
      if (up && !wasUp) {
        void this.refreshAll()
        void this.refreshNetSettings()
      }
    })
    window.moho.onEvent((frame) => this.handleEvent(frame))
    // Both of these arrive from outside and mean "go and look at this", which
    // a window pinned to one conversation has no way to honour. The main
    // window gets them instead; main routes them there.
    if (!this.state.pinnedBufferId) {
      window.moho.onActivateBuffer((id) => void this.selectBuffer(id))
      // The tray's menu: Settings, and a status for every account.
      window.moho.onTrayCommand((command, arg) => {
        if (command === 'settings') this.setActivePanel('settings')
        else if (command === 'mentions') {
          this.openGroup(MENTIONS_GROUP_ID)
        } else if (command === 'markAllRead') {
          // Everything the tray was counting: each conversation with something unread in it.
          void this.markBuffersRead(this.state.buffers.filter((b) => b.unread > 0 || b.mentions > 0).map((b) => b.id))
        } else if (arg === 'online' || arg === 'idle' || arg === 'dnd' || arg === 'invisible') void this.setStatusEverywhere(arg)
      })
      window.moho.onDeepLink((url) => this.followDeepLink(url))
    }

    this.sweepTimer = setInterval(() => this.sweepPendingSends(), 2000)

    // Said in the window as well as the log, because the log is not where
    // anybody is looking. Once per launch and only in the window that owns
    // the app - a popout would repeat it - and as a toast rather than
    // anything that has to be dismissed: the condition is the host's, not
    // something a click here can fix. See sandboxed() in main.
    if (!this.state.pinnedBufferId) {
      void window.moho
        .sandboxed()
        .then((on) => {
          if (on) return
          this.toast(
            'info',
            'Running without the Chromium sandbox - this system restricts user namespaces. ' +
              'The .deb package restores it.'
          )
        })
        .catch(() => {
          /* an older main process has no answer; silence beats a false alarm */
        })
    }

    // The link may already be up before this renderer finished loading (main
    // connects at startup), in which case no 'link' event is coming.
    const status = await window.moho.daemonStatus()
    this.set({ linkUp: status.linkUp })
    if (status.linkUp) await this.refreshAll()
    // Again once a day, for a window that stays open for weeks. A release
    // has no event to wait for, so this is asked rather than heard.
    if (!this.state.pinnedBufferId) {
      this.releaseTimer = setInterval(() => void this.checkForRelease(), 24 * 60 * 60 * 1000)
    }
  }

  private releaseTimer: ReturnType<typeof setInterval> | null = null

  /**
   * Whether a newer moho has been released - see newRelease.
   *
   * Asked of the daemon, which goes the way any request belonging to no
   * account goes: through Tor or the proxy whenever anything is routed.
   * Quiet on failure - offline, rate-limited, no route - since the next
   * reconnect or the next day asks again, and an error about an update
   * check is worse than no news.
   */
  async checkForRelease(): Promise<void> {
    if (this.state.pinnedBufferId) return
    try {
      const prefs = await window.moho.prefs.getAll()
      if (prefs['updates.notify'] === false) {
        this.set({ newRelease: null })
        return
      }
      // A setting with no switch for it: a fork names its own repository.
      const repo = typeof prefs['updates.repo'] === 'string' && prefs['updates.repo'] ? prefs['updates.repo'] : 'Moho-Chat/moho'
      const found = await window.moho.rpc<{ version: string; name: string; url: string } | null>('latestRelease', {
        repo
      })
      this.set({ newRelease: found && isNewerVersion(found.version, __APP_VERSION__) ? found : null })
    } catch {
      // Left as it was; asked again on the next reconnect or the next day.
    }
  }

  dispose(): void {
    if (this.releaseTimer) clearInterval(this.releaseTimer)
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    if (this.mentionsTimer) clearTimeout(this.mentionsTimer)
  }

  private async refreshAll(): Promise<void> {
    await Promise.all([
      this.refreshAccounts(),
      this.refreshBuffers(),
      this.refreshGroups(),
      this.refreshVoicePrefs(),
      this.refreshChannelPrefs(),
      // A call outlives this window: the daemon holds it, so a reconnecting
      // or restarted client has to pick the connection back up rather than
      // showing nothing while audio is still flowing.
      this.refreshVoiceSessions(),
      this.refreshIncomingCalls()
    ])
    // Not awaited: GitHub being slow is no reason to hold the window up.
    void this.checkForRelease()
    // The open conversation is read again, and subscribed to again, where it is.
    // Not followed to its server: a refresh is not somebody choosing it, and
    // the rail may have been moved to another since.
    if (!this.state.pinnedBufferId && this.state.activeBufferId) {
      const active = this.state.buffers.find((b) => b.id === this.state.activeBufferId)
      if (active && this.state.accounts.some((a) => a.id === active.accountId && a.disconnected)) {
        this.set({ activeBufferId: '' })
      }
    }
    if (this.state.activeBufferId) await this.selectBuffer(this.state.activeBufferId, false)
  }

  /**
   * The mentions that arrived before this client did.
   *
   * A failure here is silent rather than a toast: an empty inbox is a mild
   * disappointment, and interrupting someone to say so - on every reconnect,
   * which is when this runs - would be worse than the missing list.
   */
  async refreshMentions(): Promise<void> {
    try {
      this.set({ mentions: await window.moho.rpc<Message[]>('getMentions', { limit: MAX_MENTIONS }) })
    } catch {
      // Leave whatever is already there; a reconnect should not empty it.
    }
  }

  async refreshChannelPrefs(): Promise<void> {
    try {
      const prefs = await window.moho.rpc<ChannelPrefs>('getChannelPrefs')
      this.set({
        channelPrefs: {
          kickAutojoinAll: !!prefs.kickAutojoinAll,
          twitchAutojoinAll: !!prefs.twitchAutojoinAll
        }
      })
    } catch {
      /* an older daemon has no such method */
    }
  }

  async setChannelPrefs(patch: Partial<ChannelPrefs>): Promise<void> {
    try {
      const next = await window.moho.rpc<ChannelPrefs>('setChannelPrefs', patch)
      this.set({
        channelPrefs: {
          kickAutojoinAll: !!next.kickAutojoinAll,
          twitchAutojoinAll: !!next.twitchAutojoinAll
        }
      })
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  async setChannelAutojoin(bufferId: string, autojoin: boolean): Promise<void> {
    try {
      await window.moho.rpc('setChannelAutojoin', { bufferId, autojoin })
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  async setChannelNotifyLive(bufferId: string, notifyLive: boolean): Promise<void> {
    try {
      await window.moho.rpc('setChannelNotifyLive', { bufferId, notifyLive })
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  async retryChannelConnect(bufferId: string): Promise<void> {
    try {
      await window.moho.rpc('retryChannelConnect', { bufferId })
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  async refreshAccounts(): Promise<void> {
    try {
      const accounts = await window.moho.rpc<Account[]>('listAccounts')
      const disconnected = new Set(accounts.filter((a) => a.disconnected).map((a) => a.id))
      const activeBuffer = this.state.buffers.find((b) => b.id === this.state.activeBufferId)
      const clearActive =
        !this.state.pinnedBufferId && !!activeBuffer && disconnected.has(activeBuffer.accountId)
      this.set({ accounts, ...(clearActive ? { activeBufferId: '' } : {}) })
      void this.pruneGifAccountPrefs(accounts)
      // RingRTC is loaded only once there is a Signal account to call from.
      for (const a of this.state.accounts.filter((x) => x.service === 'signal')) {
        void window.moho
          .rpc<TelegramFolder[]>('signalFolders', { accountId: a.id })
          .then((folders) => this.set({ telegramFolders: { ...this.state.telegramFolders, [a.id]: folders } }))
          .catch(() => {})
      }
      if (!this.signalCallsProbed && this.state.accounts.some((a) => a.service === 'signal')) {
        this.signalCallsProbed = true
        void this.probeSignalCalls()
      }
      for (const a of this.state.accounts.filter((x) => x.service === 'mattermost' && x.state === 'connected')) {
        void window.moho
          .rpc<MattermostServer>('mattermost', { action: 'server', accountId: a.id })
          .then((server) => this.set({ mattermostServers: { ...this.state.mattermostServers, [a.id]: server } }))
          .catch(() => {})
        void window.moho
          .rpc<{ ids: string[] }>('mattermost', { action: 'saved', accountId: a.id })
          .then((saved) => this.set({ mattermostSaved: { ...this.state.mattermostSaved, [a.id]: saved.ids } }))
          .catch(() => {})
      }
      for (const a of this.state.accounts.filter((x) => x.service === 'slack' && x.state === 'connected')) {
        void window.moho
          .rpc<{ ids: string[] }>('slack', { action: 'saved', accountId: a.id })
          .then((saved) => this.set({ slackSaved: { ...this.state.slackSaved, [a.id]: saved.ids } }))
          .catch(() => {})
        void window.moho
          .rpc<SlackWorkspace>('slack', { action: 'workspace', accountId: a.id })
          .then((w) => this.set({ slackWorkspaces: { ...this.state.slackWorkspaces, [a.id]: w } }))
          .catch(() => {})
      }
      if (this.state.accounts.some((a) => a.service === 'discord')) {
        void window.moho
          .rpc<Record<string, RailFolder[]>>('discordGuildFolders')
          .then((discordFolders) => this.set({ discordFolders }))
          .catch(() => {})
      }
      if (this.state.accounts.some((a) => a.service === 'fluxer')) {
        void window.moho
          .rpc<Record<string, { id: string; name: string; colour?: string; members: string[] }[]>>('fluxerGuildFolders')
          .then((fluxerFolders) => this.set({ fluxerFolders: { ...this.state.fluxerFolders, ...fluxerFolders } }))
          .catch(() => {})
      }
      void this.refreshInvites()
      void this.refreshFriendRequests()
    } catch (e) {
      this.toast('error', `Couldn't list accounts: ${(e as Error).message}`)
    }
  }

  /**
   * Forgets remembered Discord GIF-search choices when the chosen Discord account
   * has been removed or disconnected (R1).
   */
  private async pruneGifAccountPrefs(accounts: Account[]): Promise<void> {
    if (!window.moho?.prefs?.getAll) return
    try {
      const all = await window.moho.prefs.getAll()
      const current = readGifAccountMap(all?.[GIF_ACCOUNT_PREF])
      if (Object.keys(current).length === 0) return
      const { next, changed } = pruneGifAccountMap(current, accounts)
      if (changed) {
        await window.moho.prefs.set(GIF_ACCOUNT_PREF, next)
      }
    } catch {
      /* best effort */
    }
  }

  /**
   * What each Matrix account has been invited to.
   *
   * Read when the accounts are, rather than only when some panel that shows
   * invitations happens to be opened: an invitation nobody has seen is an
   * invitation nobody can answer, and it was previously only fetched inside
   * the join panel.
   */
  async refreshInvites(): Promise<void> {
    for (const account of this.state.accounts.filter((a) => a.service === 'matrix' || a.service === 'steam')) {
      try {
        // A Steam account's are the groups its friends have invited it to: the same shape, a room.
        const invites = await window.moho.rpc<MatrixInvite[]>(account.service === 'steam' ? 'steamGroupInvites' : 'listMatrixInvites', {
          accountId: account.id
        })
        this.set({ matrixInvites: { ...this.state.matrixInvites, [account.id]: invites } })
      } catch {
        // An older daemon has no such method, and no invites to show.
      }
    }
  }

  /**
   * Who has asked each account to be their friend. Steam is the service with
   * requests today; the state is every service's so the next one only has to
   * say who asked.
   */
  async refreshFriendRequests(): Promise<void> {
    const next: Record<string, FriendRequest[]> = {}
    for (const account of this.state.accounts.filter((a) => a.service === 'steam')) {
      try {
        const r = await window.moho.rpc<{ incoming: SteamPerson[] }>('steamFriendRequests', { accountId: account.id })
        next[account.id] = r.incoming.map(personToRequest)
      } catch {
        // Not connected yet, or an older daemon: nothing to answer.
      }
    }
    // Stoat's are the people whose relationship to this account is "incoming": the daemon lists them.
    for (const account of this.state.accounts.filter((a) => (a.service === 'stoat' || a.service === 'fluxer') && a.state === 'connected')) {
      try {
        const r = await window.moho.rpc<{ incoming: FriendRequest[] }>('stoatFriendRequests', { accountId: account.id })
        next[account.id] = r.incoming
      } catch {
        // Not connected yet: the daemon's own push fills it in.
      }
    }
    // Fluxer's invitations to a community or a group are links somebody sent the account in a direct message.
    for (const account of this.state.accounts.filter((a) => a.service === 'fluxer' && a.state === 'connected')) {
      try {
        const offers = await window.moho.rpc<FluxerInviteOffer[]>('fluxerInviteOffers', { accountId: account.id })
        this.set({ matrixInvites: { ...this.state.matrixInvites, [account.id]: offers.map((o) => this.fluxerOffer(account.id, o)) } })
      } catch {
        // Not connected yet: the daemon's own push fills it in.
      }
    }
    // Signal's are message requests: people, and groups, the account has not accepted and whose messages are held back.
    for (const account of this.state.accounts.filter((a) => a.service === 'signal' && a.state === 'connected')) {
      try {
        const r = await window.moho.rpc<{ people: FriendRequest[]; groups: MatrixInvite[] }>('signalRequests', { accountId: account.id })
        next[account.id] = r.people
        this.set({ matrixInvites: { ...this.state.matrixInvites, [account.id]: r.groups } })
      } catch {
        // Not connected yet: the daemon's own push fills it in.
      }
    }
    // Telegram's are asks for a secret chat, offered as a conversation to accept.
    for (const account of this.state.accounts.filter((a) => a.service === 'telegram' && a.state === 'connected')) {
      try {
        const rooms = await window.moho.rpc<MatrixInvite[]>('telegramSecretRequests', { accountId: account.id })
        this.set({ matrixInvites: { ...this.state.matrixInvites, [account.id]: rooms } })
      } catch {
        // Not connected yet: the daemon's own push fills it in.
      }
    }
    // Slack's are channels and direct messages another organisation would share.
    for (const account of this.state.accounts.filter((a) => a.service === 'slack' && a.state === 'connected')) {
      await window.moho
        .rpc<{ invites: MatrixInvite[] }>('slack', { action: 'invites', accountId: account.id })
        .then((r) => this.set({ matrixInvites: { ...this.state.matrixInvites, [account.id]: r.invites } }))
        .catch(() => {})
    }
    // Google Chat pending Space invitations & active Huddles.
    for (const account of this.state.accounts.filter((a) => a.service === 'googlechat' && a.state === 'connected')) {
      try {
        const r = await window.moho.rpc<{ invites: MatrixInvite[] }>('googlechat', { action: 'listInvites', accountId: account.id })
        this.set({ matrixInvites: { ...this.state.matrixInvites, [account.id]: r.invites ?? [] } })
        const h = await window.moho.rpc<{ huddles: GoogleChatHuddle[] }>('googlechat', { action: 'listHuddles', accountId: account.id })
        if (h.huddles?.length) {
          const nextHuddles = { ...this.state.googleChatHuddles }
          for (const item of h.huddles) nextHuddles[item.bufferId] = item
          this.set({ googleChatHuddles: nextHuddles })
        }
      } catch {
        // Not connected yet.
      }
    }
    // XMPP's are the people who asked to see the account's presence and have not been answered.
    for (const account of this.state.accounts.filter((a) => a.service === 'xmpp' && a.state === 'connected')) {
      try {
        const r = await window.moho.rpc<{ requests: { jid: string; text: string; server?: string }[] }>('xmppRequests', { accountId: account.id })
        next[account.id] = r.requests.map(xmppRequest)
        const rooms = await window.moho.rpc<MatrixInvite[]>('xmppInvites', { accountId: account.id })
        this.set({ matrixInvites: { ...this.state.matrixInvites, [account.id]: rooms } })
        const files = await window.moho.rpc<FileOffer[]>('xmppFileOffers', { accountId: account.id })
        this.set({ fileOffers: { ...this.state.fileOffers, [account.id]: files } })
      } catch {
        // Not connected yet: the daemon's own push fills it in.
      }
    }
    this.set({ friendRequests: next })
    // Discord keeps its requests among its friends; the daemon pushes changes,
    // and this is the first reading, so one that arrived while moho was
    // closed is waiting on the Invitations tile when it opens.
    for (const account of this.state.accounts.filter((a) => a.service === 'discord')) {
      try {
        const list = await window.moho.rpc<DiscordFriend[]>('listDiscordFriends', { accountId: account.id })
        this.set({ discordFriends: { ...this.state.discordFriends, [account.id]: list } })
      } catch {
        // Not connected yet: the gateway's own push fills it in.
      }
    }
  }

  /** What an `xmpp:` link asks for: a room joined, a contact asked, a conversation opened, or an account made. */
  private async openXmppLink(link: Extract<DeepLink, { service: 'xmpp' }>, account: Account | null, hasDisconnected: boolean): Promise<void> {
    // An invitation from somebody, opened with no XMPP account here: an account is made on their server with it (XEP-0401).
    const invitedBy = !account && !hasDisconnected && (link.action === 'roster' || link.action === 'subscribe') && link.params.preauth ? link.jid : ''
    if (link.action === 'register' || invitedBy) {
      this.set({ xmppRegistration: { server: link.jid.split('@').pop() ?? link.jid, preauth: link.params.preauth ?? '', inviter: invitedBy || undefined } })
      this.set({ activePanel: 'accounts' })
      this.toast('info', `Make an account on ${link.jid.split('@').pop()}: choose XMPP in Accounts, then Make one`)
      return
    }
    if (!account) {
      this.set({ activePanel: 'accounts' })
      this.toast('info', hasDisconnected ? 'Connect an XMPP account to open that link' : 'Add an XMPP account first')
      return
    }
    try {
      if (link.action === 'join') {
        const r = await window.moho.rpc<{ bufferId?: string }>('xmppJoinRoom', { accountId: account.id, jid: link.jid, nick: link.params.nick ?? '', password: link.params.password ?? '' })
        await this.refreshBuffers()
        if (r.bufferId) await this.selectBuffer(r.bufferId)
      } else if (link.action === 'roster' || link.action === 'subscribe') {
        // An invitation's token goes with the request, so the inviter's server approves it (XEP-0379).
        await window.moho.rpc('xmppAddContact', { accountId: account.id, jid: link.jid, name: link.params.name ?? '', preauth: link.params.preauth ?? '' })
        this.toast('info', `Asked ${link.jid} to share presence`)
      } else {
        const r = await window.moho.rpc<{ bufferId: string }>('xmppOpenChat', { accountId: account.id, jid: link.jid })
        await this.refreshBuffers()
        await this.selectBuffer(r.bufferId)
      }
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /** Where each Fluxer invitation leads (a community's id or a group's channel), by its key, to open it once accepted. */
  private fluxerTargets = new Map<string, { target: string; group: boolean }>()

  /** A Fluxer link somebody sent, as the tile lists an invitation: its code is what it is answered by. */
  private fluxerOffer(accountId: string, o: FluxerInviteOffer): MatrixInvite {
    this.fluxerTargets.set(`${accountId}|${o.code}`, { target: o.target, group: o.group })
    const size = o.members ? `, ${o.members} ${o.members === 1 ? 'member' : 'members'}` : ''
    return {
      roomId: o.code,
      name: o.name,
      inviter: o.fromName,
      avatarUrl: o.iconUrl,
      isDirect: false,
      detail: `${o.fromName || 'Somebody'} sent you an invite to ${o.group ? 'this group' : 'this community'}${size}`
    }
  }

  /** Everything waiting on a yes or a no, as the invitations tile lists it. */
  pendingInvitations(): Invitation[] {
    const s = this.state
    return listInvitations(
      { rooms: s.matrixInvites, friends: s.friendRequests, discordFriends: s.discordFriends, verification: s.matrixVerification, files: s.fileOffers },
      s.accounts
    )
  }

  /** A request to verify that came while another account's check was on screen. */
  private verificationWaiting: MatrixVerification | null = null

  /** Takes a verification off the screen, if it is the one there, and puts up the one that waited for it. */
  private verificationOver(which: { accountId?: string; verificationId?: string }): void {
    if (!isVerification(this.state.matrixVerification, which)) return
    this.set({ matrixVerification: this.verificationWaiting })
    this.verificationWaiting = null
  }

  /**
   * Answers an invitation, from any service.
   *
   * It leaves the list the moment the service has agreed, rather than waiting
   * for the next sync or friends list to stop mentioning it: a request that
   * stays after being answered looks like it did not work.
   *
   * Accepting then opens what was accepted. A friend request has become a
   * conversation with that person, and a room invitation the room, so the pane
   * that was offering it turns into that conversation. It is not there for a
   * moment - the service has to tell moho about it - so this waits for it.
   */
  async answerInvitation(invitation: Invitation, accept: boolean): Promise<void> {
    const { accountId, id } = invitation
    let steamGroupJoined = ''
    try {
      if (invitation.kind === 'file') {
        await window.moho.rpc('xmppAnswerFile', { accountId, sid: id, accept })
      } else if (invitation.kind === 'verification') {
        await window.moho.rpc(accept ? 'respondMatrixVerification' : 'cancelMatrixVerification', {
          accountId,
          verificationId: id,
          ...(accept ? { accept: true } : {})
        })
      } else if (invitation.kind === 'friend') {
        if (invitation.service === 'discord') {
          await window.moho.rpc('answerDiscordFriendRequest', { accountId, userId: id, accept })
        } else if (invitation.service === 'stoat' || invitation.service === 'fluxer') {
          await window.moho.rpc('answerStoatFriendRequest', { accountId, userId: id, accept })
        } else if (invitation.service === 'xmpp') {
          await window.moho.rpc('xmppAnswerRequest', { accountId, jid: id, accept })
        } else if (invitation.service === 'signal') {
          await window.moho.rpc('signalAnswerRequest', { accountId, id, answer: accept ? 'accept' : 'delete' })
        } else {
          await window.moho.rpc('steamAnswerFriendRequest', { accountId, steamid: id, accept })
        }
      } else if (invitation.service === 'fluxer') {
        await window.moho.rpc('answerFluxerInvite', { accountId, code: id, accept })
      } else if (invitation.service === 'xmpp') {
        await window.moho.rpc('xmppAnswerInvite', { accountId, roomId: id, accept })
      } else if (invitation.service === 'telegram') {
        await window.moho.rpc('answerTelegramSecretChat', { accountId, chatId: id, accept })
      } else if (invitation.service === 'signal') {
        await window.moho.rpc('signalAnswerRequest', { accountId, id, answer: accept ? 'accept' : 'delete' })
      } else if (invitation.service === 'slack') {
        await window.moho.rpc('slack', { action: 'answerInvite', accountId, id, accept })
      } else if (invitation.service === 'googlechat') {
        await window.moho.rpc('googlechat', { action: accept ? 'acceptInvite' : 'declineInvite', accountId, spaceId: id })
      } else if (invitation.service === 'steam') {
        const r = await window.moho.rpc<{ groupId?: string }>('steamChatGroupAction', { accountId, groupId: id, action: accept ? 'acceptInvite' : 'dismissInvite' })
        if (accept && r.groupId) steamGroupJoined = r.groupId
      } else {
        await window.moho.rpc(accept ? 'acceptMatrixInvite' : 'declineMatrixInvite', { accountId, roomId: id })
      }
    } catch (e) {
      this.toast('error', (e as Error).message)
      return
    }
    this.set(this.withoutInvitation(invitation))
    if (!accept && invitation.kind === 'verification') this.verificationOver({ accountId, verificationId: id })
    // A Steam group is opened at its first room, which is not found by who it is with.
    if (steamGroupJoined && (await this.openSteamGroup(steamGroupJoined))) return
    // A verification continues in its own dialog once it is accepted, and that
    // is the whole of what accepting opens.
    if (accept && invitation.kind !== 'verification' && !steamGroupJoined && (await this.openAccepted(invitation))) return
    // Nothing to open: stay on what is still waiting, or leave the page.
    if (this.pendingInvitations().length === 0 && this.state.activeGroupId === INVITATIONS_GROUP_ID) {
      this.selectGroup(`account:${accountId}`)
    }
  }

  /** The state with one invitation taken out of every place it is kept. */
  private withoutInvitation(invitation: Invitation): Partial<ChatState> {
    const { accountId, id } = invitation
    const v = this.state.matrixVerification
    return {
      fileOffers: {
        ...this.state.fileOffers,
        [accountId]: (this.state.fileOffers[accountId] ?? []).filter((f) => !(invitation.kind === 'file' && f.sid === id))
      },
      matrixInvites: {
        ...this.state.matrixInvites,
        [accountId]: (this.state.matrixInvites[accountId] ?? []).filter((i) => !(invitation.kind === 'room' && i.roomId === id))
      },
      friendRequests: {
        ...this.state.friendRequests,
        [accountId]: (this.state.friendRequests[accountId] ?? []).filter((r) => !(invitation.kind === 'friend' && r.id === id))
      },
      discordFriends: {
        ...this.state.discordFriends,
        [accountId]: (this.state.discordFriends[accountId] ?? []).filter(
          (f) => !(invitation.kind === 'friend' && f.userId === id && f.kind === 'incoming')
        )
      },
      // Accepted, the check carries on in its dialog; declined, it is over.
      // Whatever state it has reached by now: the daemon's "ready" push can
      // beat the reply to the accept call, and keying this on "requested"
      // left the request waiting on the tile with its emoji hidden behind it.
      matrixVerification: invitation.kind === 'verification' && v?.verificationId === id ? { ...v, incoming: false } : v
    }
  }

  /** Waits for a Steam group just joined to have its rooms, and opens the first. Whether it did. */
  private async openSteamGroup(railId: string): Promise<boolean> {
    for (let waited = 0; waited < 8000; waited += 200) {
      const room = this.state.buffers.find((b) => b.groupId === railId && b.kind === 'channel')
      if (room) {
        this.selectGroup(railId)
        await this.selectBuffer(room.id)
        return true
      }
      if (waited % 1000 === 0) await this.refreshBuffers()
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return false
  }

  /** Waits for what an accepted invitation became, and opens it. Whether it did. */
  private async openAccepted(invitation: Invitation): Promise<boolean> {
    // Discord's friends are not conversations until one is opened: asking for
    // it is what makes the direct message exist, so it does not have to be
    // waited for.
    // Stoat's are not either, and its conversations are named by channel, not by person.
    if ((invitation.service === 'discord' || invitation.service === 'stoat' || invitation.service === 'fluxer') && invitation.kind === 'friend') {
      try {
        const r = await window.moho.rpc<{ bufferId: string }>(invitation.service === 'discord' ? 'openDiscordDm' : 'openDirectMessage', {
          accountId: invitation.accountId,
          userId: invitation.id
        })
        await this.refreshBuffers()
        await this.selectBuffer(r.bufferId)
        return true
      } catch {
        return false
      }
    }
    // A Fluxer invitation is answered by its code, and leads to a community (its first channel) or a group.
    const fluxer = invitation.service === 'fluxer' ? this.fluxerTargets.get(`${invitation.accountId}|${invitation.id}`) : undefined
    const found = (): BufferEntry | undefined =>
      fluxer
        ? fluxer.group
          ? this.state.buffers.find((b) => b.accountId === invitation.accountId && b.remoteId === fluxer.target)
          : this.state.buffers.find((b) => b.groupId === `${invitation.accountId}|guild:${fluxer.target}` && b.kind === 'channel')
        : this.state.buffers.find(
            (b) => b.accountId === invitation.accountId && b.remoteId === invitation.id && (invitation.kind === 'room' || b.kind === 'dm')
          )
    for (let waited = 0; waited < 8000; waited += 200) {
      const buffer = found()
      if (buffer) {
        await this.selectBuffer(buffer.id)
        return true
      }
      if (waited % 1000 === 0) await this.refreshBuffers()
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return false
  }

  /** Asks what to do about a Steam friend, in a dialog. */
  askSteamFriend(what: 'nickname' | 'remove' | 'block', bufferId: string): void {
    this.set({ steamDialog: { what, bufferId } })
  }

  setSlackSignedIn(open: boolean): void {
    this.set({ slackSignedIn: open })
  }

  closeSteamDialog(): void {
    this.set({ steamDialog: null })
  }

  /** Does it: what to call them, ending the friendship, or blocking them. */
  async doSteamFriend(what: 'nickname' | 'remove' | 'block', bufferId: string, nickname = ''): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    this.set({ steamDialog: null })
    if (!buffer) return
    try {
      if (what === 'nickname') {
        await window.moho.rpc('steamSetNickname', { bufferId, nickname })
      } else if (what === 'remove') {
        await window.moho.rpc('steamRemoveFriend', { accountId: buffer.accountId, steamid: buffer.remoteId })
        this.toast('info', `Removed ${buffer.name}`)
      } else {
        await window.moho.rpc('steamBlockFriend', { bufferId, block: true })
        this.toast('info', `Blocked ${buffer.name}`)
      }
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /** Dismisses the warning over a conversation: it goes now, and the service is told. */
  async dismissNotice(bufferId: string): Promise<void> {
    this.set({ buffers: this.state.buffers.map((b) => (b.id === bufferId ? { ...b, notice: undefined } : b)) })
    try {
      await window.moho.rpc('steamDismissNotice', { bufferId })
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /** Looks at one invitation, on the page that gathers them. */
  selectInvitation(key: string): void {
    this.set({ activeInvitationKey: key })
    this.selectGroup(INVITATIONS_GROUP_ID)
  }

  private groupsTimer: ReturnType<typeof setTimeout> | null = null

  /** The rail again, once a burst of conversations naming new entries settles. */
  refreshGroupsSoon(): void {
    if (this.groupsTimer) clearTimeout(this.groupsTimer)
    this.groupsTimer = setTimeout(() => {
      this.groupsTimer = null
      void this.refreshGroups()
    }, 250)
  }

  /**
   * The rail. Kept in nobilis's order (its own `position`, then name), which
   * for Discord is the order the user arranged their servers in.
   */
  async refreshGroups(): Promise<void> {
    try {
      const groups = await window.moho.rpc<BufferGroup[]>('listBufferGroups')
      this.set({ groups })
      // A session saved before direct messages were folded into one page may
      // still name a per-account DM group, which no longer has a tile. Point
      // it at the page that replaced it rather than letting the pane fall back
      // to whatever entry happens to be first.
      const active = groups.find((g) => g.id === this.state.activeGroupId)
      if (active?.kind === 'dms') this.selectGroup(DM_GROUP_ID)
      // Land somewhere sensible on first run rather than an empty pane.
      if (!this.state.activeGroupId && groups.length) {
        this.set({ activeGroupId: this.groupOfActiveBuffer() || groups[0].id })
      }
    } catch (e) {
      this.toast('error', `Couldn't list servers: ${(e as Error).message}`)
    }
  }

  /** Keeps the rail selection on whatever buffer is already open. */
  private groupOfActiveBuffer(): string {
    const active = this.state.buffers.find((b) => b.id === this.state.activeBufferId)
    return active?.groupId || ''
  }

  /**
   * A guild arriving, or one re-registering once its icon finished
   * downloading. Replaced by id rather than appended, then re-sorted so a
   * late arrival lands in the right place instead of at the end.
   */
  /**
   * Takes a rail entry away, after leaving what it stood for.
   *
   * Also moves off it if it was the one being read: the pane below would
   * otherwise be showing the channels of somewhere that no longer exists.
   */
  private removeGroup(groupId: string): void {
    const groups = this.state.groups.filter((g) => g.id !== groupId)
    this.set({ groups })
    if (this.state.activeGroupId === groupId) {
      this.set({ activeGroupId: groups[0]?.id ?? '', activeBufferId: '' })
    }
  }

  private upsertGroup(group: BufferGroup): void {
    const rest = this.state.groups.filter((g) => g.id !== group.id)
    const groups = [...rest, group].sort(
      (a, b) => a.position - b.position || a.name.localeCompare(b.name)
    )
    this.set({ groups })
    if (!this.state.activeGroupId) this.set({ activeGroupId: groups[0].id })
  }

  /**
   * Sets how an account presents itself.
   *
   * Refreshes the account list rather than patching state locally: nobilis
   * reports whether it could actually apply the status, and for a
   * disconnected account or a protocol with no presence concept the answer is
   * no - showing it as set anyway would be a lie.
   */
  /**
   * The microphone and speaker state, which the daemon owns.
   *
   * Read back rather than assumed: a mute survives a restart, so the button
   * has to show what is actually in force rather than what this window last
   * set.
   */
  async refreshVoicePrefs(): Promise<void> {
    try {
      this.set({ voicePrefs: await window.moho.rpc<VoicePrefs>('getVoicePrefs') })
    } catch {
      // Voice is optional; a daemon that cannot answer just means no controls.
    }
  }

  async refreshAudioDevices(): Promise<void> {
    try {
      this.set({ audioDevices: await window.moho.rpc<AudioDevice[]>('listAudioDevices') })
    } catch (e) {
      this.toast('error', `Couldn't list sound devices: ${(e as Error).message}`)
    }
  }

  async setVoiceMuted(next: { micMuted?: boolean; deafened?: boolean }): Promise<void> {
    // Applied optimistically: a mute button that waits for a round trip feels
    // broken, and the daemon's reply corrects it either way.
    this.set({ voicePrefs: { ...this.state.voicePrefs, ...next } })
    // And onto the Steam voice this window holds, which obeys the same buttons.
    this.steamVoice.applyMute()
    this.telegramVoice.applyMute()
    this.applySfuMute()
    try {
      this.set({ voicePrefs: await window.moho.rpc<VoicePrefs>('setVoiceMuted', next) })
    } catch (e) {
      this.toast('error', `Couldn't change audio: ${(e as Error).message}`)
      await this.refreshVoicePrefs()
    }
  }

  /** Whether the voice buttons have the microphone silenced: muted, or deafened, which silences it too. */
  private voiceSilenced(): boolean {
    return !!(this.state.voicePrefs.micMuted || this.state.voicePrefs.deafened)
  }

  /** Puts the voice buttons onto a Stoat or Fluxer call this window is in. */
  private applySfuMute(): void {
    const call = this.stoatCall
    if (!call) return
    const muted = this.voiceSilenced()
    if (this.state.activeCall) this.set({ activeCall: { ...this.state.activeCall, muted } })
    void call.sfu
      .setMuted(muted)
      .then(() => {
        if (this.stoatCall === call) call.local = call.sfu.local
        this.set({})
      })
      .catch((e: Error) => this.toast('error', `Couldn't open the microphone: ${e.message}`))
  }

  async setVoiceDevice(kind: 'input' | 'output', deviceId: string): Promise<void> {
    try {
      this.set({ voicePrefs: await window.moho.rpc<VoicePrefs>('setVoiceDevice', { kind, deviceId }) })
    } catch (e) {
      this.toast('error', `Couldn't select that device: ${(e as Error).message}`)
    }
  }

  /** Volume changes not yet sent, by who they are for ('' is the whole call). */
  private pendingVolumes = new Map<string, number>()
  private volumeTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * Sets how loud a call is - overall, or one person in it.
   *
   * Shown at once and sent a moment later: a slider being dragged reports
   * every step, and each one sent would rewrite the preferences file.
   */
  setVoiceVolume(volume: number, userId?: string): void {
    const prefs = this.state.voicePrefs
    if (userId) {
      this.set({ voicePrefs: { ...prefs, userVolumes: { ...(prefs.userVolumes ?? {}), [userId]: volume } } })
    } else {
      this.set({ voicePrefs: { ...prefs, outputVolume: volume } })
    }
    this.pendingVolumes.set(userId ?? '', volume)
    if (this.volumeTimer) return
    this.volumeTimer = setTimeout(() => {
      this.volumeTimer = null
      const changes = [...this.pendingVolumes.entries()]
      this.pendingVolumes.clear()
      for (const [user, value] of changes) {
        void window.moho
          .rpc<VoicePrefs>('setVoiceVolume', user ? { userId: user, volume: value } : { volume: value })
          .catch((e: Error) => this.toast('error', `Couldn't change the volume: ${e.message}`))
      }
    }, 150)
  }

  /** Asks how many events a guild has, for the row at the top of its list. */
  async refreshEventCount(accountId: string, guildId: string): Promise<void> {
    try {
      const { count, live } = await window.moho.rpc<{ count: number; live?: LiveDiscordEvent[] }>('discordEventCount', {
        accountId,
        guildId
      })
      this.noteEvents(accountId, guildId, count, live ?? [])
    } catch {
      /* an older daemon has no events; no row is the right answer */
    }
  }

  private noteEvents(accountId: string, guildId: string, count: number, live: LiveDiscordEvent[]): void {
    const key = `${accountId}|${guildId}`
    this.set({
      discordEventCounts: { ...this.state.discordEventCounts, [key]: count },
      discordLiveEvents: { ...this.state.discordLiveEvents, [key]: live }
    })
  }

  /** Puts a live event's card away, until the window is next opened. */
  dismissLiveEvent(eventId: string): void {
    this.set({ dismissedLiveEvents: [...this.state.dismissedLiveEvents, eventId] })
  }

  openServerSettings(group: { id: string; accountId: string }): void {
    this.set({ serverSettings: group })
  }

  closeServerSettings(): void {
    this.set({ serverSettings: null })
  }

  openEvents(accountId: string, guildId: string): void {
    this.set({ eventsPane: { accountId, guildId } })
  }

  closeEvents(): void {
    this.set({ eventsPane: null })
  }

  /** The create panel, over the events pane if that is open. */
  openEventCreate(accountId: string, guildId: string): void {
    this.set({ eventCreate: { accountId, guildId } })
  }

  closeEventCreate(): void {
    this.set({ eventCreate: null })
  }

  /** Echo cancellation and noise suppression on a Discord call's microphone. */
  async setVoiceProcessing(change: { echoCancellation?: boolean; noiseSuppression?: boolean }): Promise<void> {
    try {
      this.set({ voicePrefs: await window.moho.rpc<VoicePrefs>('setVoiceProcessing', change) })
    } catch (e) {
      this.toast('error', `Couldn't change that: ${(e as Error).message}`)
    }
  }

  /** On a stage: asks to speak, or takes the request back. */
  async setStageHand(accountId: string, guildId: string, channelId: string, on: boolean): Promise<void> {
    try {
      await window.moho.rpc('setStageHand', { accountId, guildId, channelId, on })
      await this.refreshVoiceChannels(accountId, guildId)
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /** On a stage: steps up to the speakers, or back into the audience. */
  async setStageSpeaker(accountId: string, guildId: string, channelId: string, on: boolean): Promise<void> {
    try {
      await window.moho.rpc('setStageSpeaker', { accountId, guildId, channelId, on })
      await this.refreshVoiceChannels(accountId, guildId)
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /**
   * The voice channels of whichever guild is on screen.
   *
   * Fetched per guild rather than kept for all of them: membership changes
   * constantly across every server someone is in, and only the one being
   * looked at is worth tracking.
   */
  async refreshVoiceChannels(accountId: string, guildId: string): Promise<void> {
    try {
      const channels = await window.moho.rpc<VoiceChannel[]>('listVoiceChannels', { accountId, guildId })
      this.set({ voiceChannels: channels, voiceGuildId: guildId })
    } catch {
      // Only Discord has these; anything else legitimately has none.
      this.set({ voiceChannels: [], voiceGuildId: guildId })
    }
  }

  async refreshVoiceSessions(): Promise<void> {
    // Steam's voice is held in this window and not by the daemon, so it is
    // added to what the daemon says rather than lost when that is asked for.
    const steam = [...this.steamVoiceSession(), ...this.telegramVoiceSession()]
    try {
      this.set({ voiceSessions: [...(await window.moho.rpc<VoiceSession[]>('getVoiceSession')), ...steam] })
    } catch {
      this.set({ voiceSessions: steam })
    }
  }

  /** The Steam voice of this window, as the one kind of session every voice surface lists. */
  private steamVoiceSession(): VoiceSession[] {
    const v = this.steamVoice
    const t = v.target
    if (!v.active || !t) return []
    return t.kind === 'room'
      ? [{ accountId: v.accountId, channelId: t.roomId, channelName: t.name, isDirect: false, bufferId: t.bufferId, railId: t.railId }]
      : [{ accountId: v.accountId, channelId: t.steamid, channelName: t.name, isDirect: true, bufferId: t.bufferId }]
  }

  /** What Steam's voice is doing changed: show it. */
  private syncSteamVoice(): void {
    const v = this.steamVoice
    const others = this.state.voiceSessions.filter((s) => !s.accountId.startsWith('steam:'))
    this.set({
      voiceSessions: [...others, ...this.steamVoiceSession()],
      steamRings: [...v.rings],
      steamVoiceNow: v.active && v.target ? { accountId: v.accountId, target: v.target, phase: v.phase } : null
    })
  }

  /** The window's own Steam voice, for what changes too fast to keep in state: the level and who is speaking. */
  get steamVoiceLive(): SteamVoice {
    return this.steamVoice
  }

  private steamVoice: SteamVoice = new SteamVoice({
    rpc: (params) => window.moho.rpc('steamVoice', params),
    onChange: () => this.syncSteamVoice(),
    toast: (kind, message) => this.toast(kind, message),
    muted: () => ({ micMuted: this.state.voicePrefs.micMuted, deafened: this.state.voicePrefs.deafened }),
    nameOf: (accountId, steamid) => this.state.buffers.find((b) => b.accountId === accountId && b.remoteId === steamid)?.name ?? steamid,
    mayRing: (accountId, steamid) => {
      const account = this.state.accounts.find((a) => a.id === accountId)
      const friend = this.state.buffers.some((b) => b.accountId === accountId && b.kind === 'dm' && b.remoteId === steamid)
      return friend && account?.status !== 'invisible' && account?.status !== 'dnd'
    }
  })

  /** The Telegram voice chat of this window, as a voice session every voice surface lists. */
  private telegramVoiceSession(): VoiceSession[] {
    const v = this.telegramVoice
    const t = v.target
    if (!v.active || !t) return []
    return [{ accountId: t.accountId, channelId: t.call, channelName: t.name, isDirect: false, bufferId: t.bufferId }]
  }

  private syncTelegramVoice(): void {
    const v = this.telegramVoice
    const others = this.state.voiceSessions.filter((s) => !s.accountId.startsWith('telegram:'))
    this.set({
      voiceSessions: [...others, ...this.telegramVoiceSession()],
      telegramVoiceNow:
        v.active && v.target
          ? {
              accountId: v.target.accountId,
              bufferId: v.target.bufferId,
              name: v.target.name,
              phase: v.phase,
              people: [...v.people.values()],
              speakers: [...v.speakers],
              forcedMute: v.forcedMute
            }
          : null
    })
    // On the stage as every call is, with the voices played by the chat itself.
    const ours = this.stoatCall?.sfu === v
    if (v.active && v.target) {
      if (!ours) this.stoatCall = { sfu: v, bufferId: v.target.bufferId, people: [], local: null }
      const call = this.stoatCall
      if (!call) return
      call.people = v.tiles()
      call.local = v.local
      this.set({
        ...(ours ? {} : { callMinimized: false }),
        activeCall: {
          accountId: v.target.accountId,
          bufferId: v.target.bufferId,
          phase: v.phase === 'connected' ? 'connected' : 'connecting',
          video: false,
          muted: v.forcedMute || this.voiceSilenced(),
          sharingScreen: v.sharingScreen,
          cameraOn: v.cameraOn,
          onServer: true
        }
      })
    } else if (ours) {
      this.stoatCall = null
      this.levels.dispose()
      this.set({ activeCall: null })
    }
  }

  // --- Telegram's one-to-one calls --------------------------------------------------------------------------------
  // The daemon has the call (backend/telegram/calls_flow.rs); the window that placed or answered it has the media.

  /** Whether a call can be started here now; says why not. */
  private freeToCall(): boolean {
    if (!this.state.activeCall && !this.stoatCall) return true
    this.toast('info', 'Leave the call you are in first')
    return false
  }

  /** Calls the person a Telegram conversation is with. */
  async callTelegram(bufferId: string, video: boolean): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    if (!buffer) return
    // They are calling already: that is the call.
    const ringing = this.state.telegramCalls[buffer.accountId]
    if (ringing?.state === 'incoming' && ringing.bufferId === bufferId) return this.answerTelegramCall(buffer.accountId, video)
    if (!this.freeToCall()) return
    const waiting = { accountId: buffer.accountId, bufferId, phase: 'connecting' as const, video, muted: this.voiceSilenced(), sharingScreen: false, cameraOn: false, onServer: false }
    this.set({ callMinimized: false, activeCall: waiting })
    try {
      const info = await window.moho.rpc<TelegramCallInfo>('telegramCall', { op: 'start', bufferId, video })
      if (this.state.activeCall !== waiting) {
        // Given up on before Telegram had even placed it.
        void window.moho.rpc('telegramCall', { op: 'hangup', accountId: buffer.accountId, callId: info.id }).catch(() => {})
        return
      }
      this.holdTelegramCall(buffer.accountId, info, video)
    } catch (e) {
      if (this.state.activeCall === waiting) this.set({ activeCall: null })
      this.toast('error', (e as Error).message)
    }
  }

  /** Picks up a Telegram call that is ringing, with or without this end's camera. */
  async answerTelegramCall(accountId: string, video: boolean): Promise<void> {
    const info = this.state.telegramCalls[accountId]
    if (!info || info.state !== 'incoming' || !this.freeToCall()) return
    // Held before Telegram is told, so nothing the other app says next is missed.
    this.holdTelegramCall(accountId, { ...info, state: 'exchanging' }, video)
    if (info.bufferId) void this.selectBuffer(info.bufferId, true)
    try {
      await window.moho.rpc('telegramCall', { op: 'answer', accountId, callId: info.id })
    } catch (e) {
      this.dropTelegramCall(info.id)
      this.toast('error', (e as Error).message)
    }
  }

  /** Turns a ringing Telegram call down. */
  async declineTelegramCall(accountId: string): Promise<void> {
    const info = this.state.telegramCalls[accountId]
    if (!info) return
    this.forgetTelegramCall(accountId)
    await window.moho.rpc('telegramCall', { op: 'hangup', accountId, callId: info.id }).catch((e: Error) => this.toast('error', e.message))
  }

  private forgetTelegramCall(accountId: string): void {
    const { [accountId]: _, ...rest } = this.state.telegramCalls
    this.set({ telegramCalls: rest })
  }

  /** Rates the call that has just ended, or does not (null). */
  async rateTelegramCall(rating: number | null, comment = ''): Promise<void> {
    const asked = this.state.telegramRating
    this.set({ telegramRating: null })
    if (!asked || rating === null) return
    await window.moho.rpc('telegramCall', { op: 'rate', accountId: asked.accountId, callId: asked.callId, rating, comment }).catch((e: Error) => this.toast('error', `Couldn't rate the call: ${e.message}`))
  }

  private holdTelegramCall(accountId: string, info: TelegramCallInfo, video: boolean): void {
    const op = (op: string, more: Record<string, unknown> = {}): void => {
      void window.moho.rpc('telegramCall', { op, accountId, callId: info.id, ...more }).catch(() => {})
    }
    const call = new TelegramCall(
      info.id,
      accountId,
      { userId: info.userId, name: info.name },
      {
        say: (message) => op('signal', { message }),
        onConnected: (connected) => {
          if (this.stoatCall?.sfu !== call) return
          if (connected) {
            op('connected')
            if (this.state.activeCall) this.set({ activeCall: { ...this.state.activeCall, phase: 'connected' } })
          } else {
            this.toast('error', 'The connection was lost, so the call ended')
            op('hangup', { reason: 'disconnect' })
            this.dropTelegramCall(info.id)
          }
        },
        onChange: () => {
          if (this.stoatCall?.sfu !== call) return
          this.stoatCall.people = call.people()
          this.stoatCall.local = call.local
          const now = this.state.activeCall
          if (now) this.set({ activeCall: { ...now, cameraOn: call.cameraOn, sharingScreen: call.sharingScreen } })
        },
        onError: (message) => this.toast('error', message)
      }
    )
    this.stoatCall = { sfu: call, bufferId: info.bufferId ?? '', people: call.people(), local: null }
    this.set({
      callMinimized: false,
      telegramCallHere: { accountId, callId: info.id },
      activeCall: { accountId, bufferId: info.bufferId ?? '', phase: 'connecting', video, muted: this.voiceSilenced(), sharingScreen: false, cameraOn: false, onServer: false }
    })
    // What came before this had anywhere to go is the state now.
    const known = this.state.telegramCalls[accountId]
    this.telegramCallIs(accountId, known?.id === info.id && known.state !== 'incoming' ? known : info)
  }

  /** The daemon's word on a call. */
  private telegramCallIs(accountId: string, info: TelegramCallInfo): void {
    const call = this.stoatCall?.sfu
    const here = call instanceof TelegramCall && call.callId === info.id && call.accountId === accountId ? call : null
    if (info.state === 'ended') {
      if (this.state.telegramCalls[accountId]?.id === info.id) this.forgetTelegramCall(accountId)
      if (!here) return
      this.dropTelegramCall(info.id)
      if (info.words) this.toast('info', `${info.name}: ${info.words}`)
      if (info.needsRating) this.set({ telegramRating: { accountId, callId: info.id, name: info.name } })
      return
    }
    this.set({ telegramCalls: { ...this.state.telegramCalls, [accountId]: info } })
    if (!here || !this.state.activeCall) return
    if (info.state === 'ringing') this.set({ activeCall: { ...this.state.activeCall, phase: 'ringing' } })
    if (info.state !== 'active') return
    if (this.state.activeCall.phase === 'ringing') this.set({ activeCall: { ...this.state.activeCall, phase: 'connecting' } })
    void here
      .start({ outgoing: info.outgoing, video: this.state.activeCall.video, p2p: info.p2p, iceServers: info.iceServers, muted: this.voiceSilenced() })
      .catch((e: Error) => {
        this.toast('error', `The call did not connect: ${e.message}`)
        void window.moho.rpc('telegramCall', { op: 'hangup', accountId, callId: info.id, reason: 'disconnect' }).catch(() => {})
        this.dropTelegramCall(info.id)
      })
  }

  /** Lets go of the media and the stage of a Telegram call. */
  private dropTelegramCall(callId: string): void {
    const call = this.stoatCall?.sfu
    if (!(call instanceof TelegramCall) || call.callId !== callId) return
    this.stoatCall = null
    void call.leave()
    this.levels.dispose()
    this.forgetTelegramCall(call.accountId)
    this.set({ activeCall: null, telegramCallHere: null })
  }

  private telegramCallEvent(data: { accountId: string; kind: string; call?: TelegramCallInfo; callId?: string; message?: unknown }): void {
    if (data.kind === 'state' && data.call) this.telegramCallIs(data.accountId, data.call)
    const call = this.stoatCall?.sfu
    if (data.kind === 'signal' && call instanceof TelegramCall && call.callId === data.callId) call.receive(data.message as never)
  }

  private telegramVoice: TelegramVoice = new TelegramVoice({
    rpc: (params) => window.moho.rpc('telegramVoice', params),
    onChange: () => this.syncTelegramVoice(),
    toast: (kind, message) => this.toast(kind, message),
    muted: () => ({ micMuted: this.state.voicePrefs.micMuted, deafened: this.state.voicePrefs.deafened })
  })

  /** Joins a Telegram group's or channel's voice chat, as it is now. */
  async joinTelegramVoice(bufferId: string): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    if (!buffer || !this.freeToCall()) return
    try {
      const info = await window.moho.rpc<{ active: boolean; call?: string; title?: string; participants?: TelegramVoiceParticipant[] }>('telegramVoice', { op: 'info', bufferId })
      if (!info.active || !info.call) {
        this.toast('info', 'There is no voice chat here now')
        return
      }
      await this.telegramVoice.join(
        { accountId: buffer.accountId, bufferId, call: info.call, name: info.title || bufferDisplayName(buffer.name) },
        info.participants ?? []
      )
    } catch (e) {
      this.toast('error', `Couldn't join the voice chat: ${(e as Error).message}`)
    }
  }

  /** Mutes somebody else in the voice chat (an administrator's), or lets them speak. */
  async muteInTelegramVoice(userId: string, muted: boolean): Promise<void> {
    const t = this.telegramVoice.target
    if (!t) return
    await window.moho.rpc('telegramVoice', { op: 'mute', bufferId: t.bufferId, call: t.call, userId, muted }).catch((e: Error) => this.toast('error', e.message))
  }

  /** Joins the voice of a room of a Steam group. */
  async joinSteamVoice(accountId: string, groupId: string, roomId: string): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.accountId === accountId && b.remoteId === `${groupId}:${roomId}`)
    const group = this.state.groups.find((g) => g.id === `${accountId}|steamgroup:${groupId}`)
    if (!buffer || !group) return
    const room = (this.state.steamVoiceRooms[`${accountId}|${groupId}`] ?? []).find((r) => r.roomId === roomId)
    await this.steamVoice.start(accountId, { kind: 'room', groupId, roomId, bufferId: buffer.id, name: room?.name ?? bufferDisplayName(buffer.name), groupName: group.name, railId: group.id })
  }

  /** Calls a Steam friend, from their conversation. */
  async callSteamFriend(bufferId: string): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    if (!buffer?.remoteId) return
    // They are already calling: answer that, rather than starting a second call to them.
    const ringing = this.steamVoice.ringFrom(buffer.accountId, buffer.remoteId)
    if (ringing) {
      await this.answerSteamCall(ringing)
      return
    }
    await this.steamVoice.start(buffer.accountId, { kind: 'friend', steamid: buffer.remoteId, bufferId, name: bufferDisplayName(buffer.name) })
  }

  async answerSteamCall(ring: SteamRing): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.accountId === ring.accountId && b.remoteId === ring.steamid)
    await this.steamVoice.answer(ring, buffer?.id ?? '', buffer ? bufferDisplayName(buffer.name) : ring.steamid)
    if (buffer) this.selectBuffer(buffer.id)
  }

  async declineSteamCall(ring: SteamRing): Promise<void> {
    await this.steamVoice.decline(ring)
  }

  /** Reads who is in a Steam group's voice rooms, when its channels are shown. */
  async refreshSteamVoiceRooms(accountId: string, groupId: string): Promise<void> {
    try {
      const rooms = await window.moho.rpc<SteamVoiceRoom[]>('steamVoiceRooms', { accountId, groupId })
      this.set({ steamVoiceRooms: { ...this.state.steamVoiceRooms, [`${accountId}|${groupId}`]: rooms } })
    } catch {
      /* none shown */
    }
  }

  /**
   * What is ringing, asked for at startup.
   *
   * The daemon holds the connection while this window is shut, so a call can
   * begin ringing before there is anything to show it - opening the window
   * mid-call would otherwise be silent while the caller waits.
   */
  async refreshIncomingCalls(): Promise<void> {
    try {
      this.set({ incomingCalls: await window.moho.rpc<IncomingCall[]>('getIncomingCalls') })
      // A window opened while a transfer is already running should show it,
      // not start from empty and only notice the next one.
      this.set({ transfers: await window.moho.rpc<DccTransfer[]>('listTransfers') })
      for (const { id } of this.state.accounts.filter((a) => a.service === 'telegram')) {
        const call = await window.moho.rpc<TelegramCallInfo | null>('telegramCall', { op: 'current', accountId: id })
        if (call?.state === 'incoming') this.telegramCallIs(id, call)
      }
    } catch {
      // An older daemon has no such method; no calls is the honest answer.
      this.set({ incomingCalls: [] })
    }
  }

  /**
   * Leaves a guild or space for real.
   *
   * The daemon takes the rail entry away once the server has agreed, so
   * nothing is removed here on optimism - leaving is the one action where
   * showing it as done before it is would be worse than a moment's delay.
   */
  async leaveGroup(groupId: string): Promise<boolean> {
    // A voice room of a Steam group is left with the group: the call would be in a place that is gone.
    const voice = this.state.steamVoiceNow
    if (voice?.target.kind === 'room' && groupId.endsWith(`|steamgroup:${voice.target.groupId}`)) await this.steamVoice.stop()
    try {
      await window.moho.rpc('leaveGroup', { groupId })
      return true
    } catch (e) {
      this.toast('error', `Couldn't leave: ${(e as Error).message}`)
      return false
    }
  }

  /** Asks to leave a group, which is confirmed first: it cannot be undone without a new invitation. */
  requestLeave(group: { id: string; name: string; kind: string } | null): void {
    this.set({ leaveRequest: group })
  }

  /** Asks the log to scroll to a message, and to stop following the tail. */
  setJumpTarget(messageId: string): void {
    this.set({ jumpTarget: messageId })
  }

  private setRinging(call: IncomingCall): void {
    const others = this.state.incomingCalls.filter((c) => c.bufferId !== call.bufferId)
    this.set({ incomingCalls: call.ringing ? [...others, call] : others })
  }

  /** Answers a ringing call, and opens the conversation it is in. */
  async acceptCall(bufferId: string, camera = false): Promise<void> {
    if (bufferId.startsWith('rocketchat:')) {
      const call = this.callFor(bufferId)
      // Rings on while the person is asked about leaving Tor or the proxy, and if they would rather not. The daemon stops
      // it in every window once it is answered.
      if (await this.rocketchatCalls.answer(call, camera)) await this.selectBuffer(bufferId, true)
      return
    }
    // Optimistic: the ringing stops the instant it is answered, rather than a
    // round trip later with the ringtone still going.
    this.setRinging({ ...this.callFor(bufferId), ringing: false })
    // A Stoat or Fluxer call is answered by joining it on its media server.
    if (this.onMediaServer(bufferId)) {
      await this.selectBuffer(bufferId, true)
      // Joined and never begun: a Google Chat call that ended as it was answered is not to ring the caller back.
      if (bufferId.startsWith('googlechat:')) await this.joinGoogleChatHuddle(bufferId)
      else await this.joinStoatCall(bufferId, false)
      return
    }
    try {
      await window.moho.rpc('acceptCall', { bufferId })
      await this.selectBuffer(bufferId, true)
      await this.refreshVoiceSessions()
    } catch (e) {
      this.toast('error', `Couldn't answer: ${(e as Error).message}`)
    }
  }

  async declineCall(bufferId: string): Promise<void> {
    const call = this.callFor(bufferId)
    this.setRinging({ ...call, ringing: false })
    // A huddle is not turned down, only not joined: it stops ringing here.
    if (bufferId.startsWith('slack:')) return
    // A Signal call: turned down with RingRTC where it has the call, else only silenced here (answered on the phone).
    if (call.answerElsewhere) {
      if (this.state.signalCall?.callId === call.callId) void window.moho.signalCall('decline').catch(() => {})
      void window.moho.rpc('silenceSignalCall', { bufferId }).catch(() => {})
      return
    }
    try {
      // Google Chat has no turning down either; the daemon stops the ringing for every window.
      if (bufferId.startsWith('googlechat:')) await window.moho.rpc('googlechat', { action: 'silenceHuddle', bufferId })
      else if (bufferId.startsWith('mattermost:')) await window.moho.rpc('mattermost', { action: 'callDecline', bufferId })
      else if (bufferId.startsWith('rocketchat:')) await this.rocketchatCalls.decline(call)
      else await window.moho.rpc(this.onMediaServer(bufferId) ? 'declineStoatCall' : 'declineCall', { bufferId })
    } catch (e) {
      this.toast('error', `Couldn't decline: ${(e as Error).message}`)
    }
  }

  /** Rocket.Chat's conference calls, held in the browser. */
  readonly rocketchatCalls = new RocketChatCalls({
    rpc: (method, params) => ask(method, params),
    open: (url) => void window.moho.openExternal(url),
    confirm: (question) => window.confirm(question),
    toast: (kind, text) => this.toast(kind, text),
    account: (id) => this.state.accounts.find((a) => a.id === id),
    buffer: (id) => this.state.buffers.find((b) => b.id === id),
    tunnelAll: () => this.state.tunnelAll,
    offers: () => this.state.rocketchatOffers,
    setOffers: (rocketchatOffers) => this.set({ rocketchatOffers }),
    calling: () => this.state.rocketchatCalling,
    setCalling: (rocketchatCalling) => this.set({ rocketchatCalling })
  })

  private signalCallsProbed = false

  /** Whether RingRTC is in this build: asked once, when there is a Signal account. */
  async probeSignalCalls(): Promise<void> {
    try {
      const available = await window.moho.signalCall<boolean>('available')
      const current = available ? await window.moho.signalCall<SignalCallState | null>('current') : null
      const group = available ? await window.moho.signalCall<SignalGroupCallState | null>('currentGroup') : null
      this.set({ signalCallsAvailable: available, signalCall: current, signalGroupCall: group })
    } catch {
      this.set({ signalCallsAvailable: false })
    }
  }

  /** Answers the Signal call RingRTC is ringing with, with the camera or without. */
  async answerSignalCall(bufferId: string, video: boolean): Promise<void> {
    this.setRinging({ ...this.callFor(bufferId), ringing: false })
    void window.moho.rpc('silenceSignalCall', { bufferId }).catch(() => {})
    try {
      await window.moho.signalCall('accept', { video })
      await this.selectBuffer(bufferId, true)
    } catch (e) {
      this.toast('error', `Couldn't answer: ${(e as Error).message}`)
    }
  }

  /** Calls the person a Signal conversation is with. */
  async startSignalCall(bufferId: string, video: boolean): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    const remote = buffer?.remoteId?.startsWith('p:') ? buffer.remoteId.slice(2) : null
    if (!buffer || !remote) return
    try {
      await window.moho.signalCall('start', { accountId: buffer.accountId, bufferId, remote, video })
    } catch (e) {
      this.toast('error', `Couldn't call: ${(e as Error).message}`)
    }
  }

  /** Shares this screen in the Signal call (as the picture), or stops. */
  shareSignalCallScreen(on: boolean): void {
    void window.moho.signalCall('share', { on }).catch((e: Error) => this.toast('error', e.message))
  }

  /** Joins a Signal group's call, ringing its members when `ring` (as starting one does). */
  async joinSignalGroupCall(bufferId: string, video: boolean, ring: boolean): Promise<void> {
    try {
      await window.moho.signalCall('joinGroup', { bufferId, video, ring })
      await this.selectBuffer(bufferId, true)
    } catch (e) {
      this.toast('error', `Couldn't join the call: ${(e as Error).message}`)
    }
  }

  /** A call link someone sent: what it is called, then joining it if the person says so. */
  async openSignalCallLink(accountId: string, link: string, confirmed = false): Promise<void> {
    try {
      const found = await window.moho.signalCall<{ name: string; revoked: boolean; approval: boolean }>('readCallLink', { accountId, link })
      if (found.revoked) {
        this.toast('error', 'That call link was taken down')
        return
      }
      if (!confirmed) {
        const name = found.name || 'a Signal call'
        if (!window.confirm(`Join ${name}?${found.approval ? ' Whoever made it lets people in.' : ''}`)) return
      }
      await this.joinSignalCallLink(accountId, link, false)
    } catch (e) {
      this.toast('error', `Couldn't open the call link: ${(e as Error).message}`)
    }
  }

  /** Joins a call link's call. */
  async joinSignalCallLink(accountId: string, link: string, video: boolean): Promise<void> {
    try {
      await window.moho.signalCall('joinCallLink', { accountId, link, video })
    } catch (e) {
      this.toast('error', `Couldn't join the call: ${(e as Error).message}`)
    }
  }

  leaveSignalGroupCall(): void {
    void window.moho.signalCall('leaveGroup').catch(() => {})
  }

  muteSignalGroupCall(change: { audio?: boolean; video?: boolean }): void {
    void window.moho.signalCall('muteGroup', change).catch((e: Error) => this.toast('error', e.message))
  }

  shareSignalGroupCallScreen(on: boolean): void {
    void window.moho.signalCall('shareGroup', { on }).catch((e: Error) => this.toast('error', e.message))
  }

  reactInSignalGroupCall(value: string): void {
    void window.moho.signalCall('reactInGroup', { value }).catch(() => {})
  }

  raiseSignalHand(up: boolean): void {
    void window.moho.signalCall('raiseHand', { up }).catch(() => {})
  }

  answerSignalJoinRequest(userId: string, letIn: boolean): void {
    void window.moho.signalCall('answerJoinRequest', { userId, letIn }).catch((e: Error) => this.toast('error', e.message))
  }

  /** Answers a group ring by joining the call. */
  answerSignalGroupRing(ring: SignalGroupRing, video: boolean): void {
    this.set({ signalGroupRings: this.state.signalGroupRings.filter((r) => r.ringId !== ring.ringId) })
    if (ring.bufferId) void this.joinSignalGroupCall(ring.bufferId, video, false)
  }

  declineSignalGroupRing(ring: SignalGroupRing): void {
    this.set({ signalGroupRings: this.state.signalGroupRings.filter((r) => r.ringId !== ring.ringId) })
    void window.moho.signalCall('declineGroupRing', { groupId: ring.groupId, ringId: ring.ringId }).catch(() => {})
  }

  hangUpSignalCall(): void {
    void window.moho.signalCall('hangup').catch(() => {})
  }

  muteSignalCall(change: { audio?: boolean; video?: boolean }): void {
    void window.moho.signalCall('mute', change).catch((e: Error) => this.toast('error', e.message))
  }

  private callFor(bufferId: string): IncomingCall {
    const known = this.state.incomingCalls.find((c) => c.bufferId === bufferId)
    return known ?? { accountId: '', bufferId, channelId: '', ringing: false }
  }

  /**
   * Brings a guild's voice stage into view.
   *
   * `CallView` lives above the active conversation of the guild you are in, so
   * joining a voice channel while looking at another server (or a forum, or a
   * settings panel) otherwise connects silently with no stage on screen.
   */
  focusVoiceStage(accountId: string, guildId: string): void {
    const groupId = `${accountId}|guild:${guildId}`
    if (this.state.activePanel) this.set({ activePanel: '' })
    void window.moho.prefs.set('ui.stageCollapsed', false)
    const current = this.state.buffers.find((b) => b.id === this.state.activeBufferId)
    if (current && current.groupId === groupId && !current.forum) return
    const candidate = [...this.state.buffers]
      .filter((b) => b.groupId === groupId && !b.forum)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))[0]
    if (candidate) void this.selectBuffer(candidate.id, false)
  }

  async joinVoice(accountId: string, guildId: string, channelId: string): Promise<void> {
    try {
      // soloOnly is off here because a person clicking a channel in a list
      // that shows them who is already in it has chosen to join those people.
      await window.moho.rpc('joinVoiceChannel', { accountId, guildId, channelId, soloOnly: false, transmit: true })
      this.focusVoiceStage(accountId, guildId)
      await Promise.all([this.refreshVoiceSessions(), this.refreshVoiceChannels(accountId, guildId)])
    } catch (e) {
      this.toast('error', `Couldn't join voice: ${(e as Error).message}`)
    }
  }

  /**
   * Calls whoever is on the other end of a conversation.
   *
   * Takes a buffer rather than a user because that is what both callers have
   * - a row in the list, or the conversation on screen - and the daemon
   * resolves it to the channel the call happens in.
   */
  async callBuffer(bufferId: string): Promise<void> {
    // A Stoat or Fluxer conversation is called into on its media server, with the camera off until it is asked for.
    if (this.onMediaServer(bufferId)) {
      await this.joinStoatCall(bufferId, false)
      return
    }
    if (this.state.buffers.find((b) => b.id === bufferId)?.accountId.startsWith('steam:')) {
      await this.callSteamFriend(bufferId)
      return
    }
    try {
      await window.moho.rpc('startDiscordCall', { bufferId })
      await this.refreshVoiceSessions()
    } catch (e) {
      this.toast('error', `Couldn't call: ${(e as Error).message}`)
    }
  }

  /**
   * Puts a transfer's card away without touching the transfer.
   *
   * The distinction the buttons have to make plain: this hides something that
   * keeps running, and cancelling stops it. Getting those two confused costs
   * somebody a download they were most of the way through.
   */
  /** The Signal group link the Join panel has taken, so it is not offered again. */
  takeSignalGroupLink(): void {
    if (this.state.signalGroupLink) this.set({ signalGroupLink: '' })
  }

  minimiseTransfer(id: string): void {
    if (this.state.minimisedTransfers.includes(id)) return
    this.set({ minimisedTransfers: [...this.state.minimisedTransfers, id] })
  }

  /**
   * Opens the one-to-one conversation with somebody, and goes to it.
   *
   * One call for every service that has them: which method each wants, and
   * whether it needs an id or a name, is the daemon's business. Both are
   * passed because IRC has only a nick to go on while Discord and Matrix have
   * real ids, and a display name is not something to look somebody up by.
   */
  /** Asks somebody on Telegram for a secret chat, and opens it to wait for their answer. */
  async startTelegramSecretChat(accountId: string, userId: string): Promise<void> {
    try {
      const r = await window.moho.rpc<{ bufferId: string }>('startTelegramSecretChat', { accountId, userId })
      await this.refreshBuffers()
      await this.selectBuffer(r.bufferId)
    } catch (e) {
      this.toast('error', `Couldn't start a secret chat: ${(e as Error).message}`)
    }
  }

  async openDirectMessage(accountId: string, userId: string, nick: string): Promise<void> {
    try {
      const r = await window.moho.rpc<{ bufferId: string }>('openDirectMessage', { accountId, userId, nick })
      this.selectBuffer(r.bufferId)
    } catch (e) {
      this.toast('error', `Couldn't open a conversation: ${(e as Error).message}`)
    }
  }

  /**
   * Acts on an `irc://` link, from a browser or from a message.
   *
   * Two outcomes, and which it is depends on whether this is a network the
   * client is already on. If it is, there is nothing to set up: the channel is
   * joined on that connection and opened, which is what somebody clicking a
   * link to a channel wanted. If it is not, the accounts page opens with the
   * host, port and channel already filled in - the only thing such a link
   * cannot supply is who you are there.
   */
  private deepLinkChoiceResolver: ((result: { account: Account | null; guest?: boolean } | null) => void) | null = null

  /** Completes or cancels a pending deep-link confirmation or account choice dialog. */
  resolveDeepLinkChoice(accountId: string | null): void {
    const choice = this.state.deepLinkChoice
    const resolve = this.deepLinkChoiceResolver
    this.deepLinkChoiceResolver = null
    this.set({ deepLinkChoice: null })
    if (!resolve) return
    if (!accountId || !choice) {
      resolve(null)
      return
    }
    if (accountId === 'guest' && choice.allowGuest) {
      resolve({ account: null, guest: true })
      return
    }
    const chosen = choice.accounts.find((a) => a.id === accountId) ?? null
    resolve(chosen ? { account: chosen } : null)
  }

  /** Shows one confirmation / account-choice prompt and waits for the user's answer. */
  private async confirmDeepLinkPrompt(prompt: DeepLinkPrompt): Promise<{ account: Account | null; guest?: boolean } | null> {
    if (this.deepLinkChoiceResolver) {
      this.resolveDeepLinkChoice(null)
    }
    return await new Promise<{ account: Account | null; guest?: boolean } | null>((resolve) => {
      this.deepLinkChoiceResolver = resolve
      this.set({ deepLinkChoice: prompt })
    })
  }

  /**
   * Resolves which connected account should open a deep link (issue 372, D19).
   * Never picks a disconnected account; asks the user when several connected
   * accounts fit. Exposed as one function so deep-link confirmation (C3) can
   * reuse it directly.
   */
  async pickDeepLinkAccount(link: DeepLink, url: string, anchor?: DeepLinkAnchor): Promise<Account | null> {
    const activeAccountId = this.state.buffers.find((b) => b.id === this.state.activeBufferId)?.accountId ?? null
    const choice = chooseDeepLinkAccount(link, this.state.accounts, activeAccountId)
    if (choice.kind === 'none') return null
    if (choice.kind === 'one') return choice.account
    const prompt = buildDeepLinkPrompt(link, url, choice.accounts, {
      suggestedId: choice.suggestedId,
      micMuted: this.voiceSilenced(),
      anchor,
      navigationOnly: !deepLinkRequiresConfirmation(link, choice.accounts[0].id, this.state.buffers)
    })
    const answer = await this.confirmDeepLinkPrompt(prompt)
    return answer?.account ?? null
  }

  followDeepLink(url: string, explicitAccountId?: string, anchor?: DeepLinkAnchor): void {
    void this.runDeepLink(url, explicitAccountId, anchor)
  }

  /**
   * Confirms and joins a Google Meet call from a card (C3, C15).
   * Validates the join URL, shows the parsed meeting code and account (or guest
   * notice) in one question next to the click, and only connects after confirm.
   */
  async requestGoogleMeetCall(
    bufferId: string,
    url: string,
    opts: { video?: boolean; anchor?: DeepLinkAnchor } = {}
  ): Promise<void> {
    const link = parseGoogleMeetLink(url)
    if (!link) {
      this.toast('error', 'That is not a valid Google Meet link')
      return
    }
    const video = Boolean(opts.video)
    const bufferAccountId = this.state.buffers.find((b) => b.id === bufferId)?.accountId ?? null
    const choice = chooseDeepLinkAccount(link, this.state.accounts, bufferAccountId)
    const accounts =
      choice.kind === 'one' ? [choice.account] : choice.kind === 'choose' ? choice.accounts : []
    const suggestedId =
      choice.kind === 'one'
        ? choice.account.id
        : choice.kind === 'choose'
          ? choice.suggestedId
          : undefined
    const prompt = buildDeepLinkPrompt(link, link.url, accounts, {
      suggestedId,
      video,
      micMuted: this.voiceSilenced(),
      allowGuest: accounts.length === 0,
      anchor: opts.anchor
    })
    const answer = await this.confirmDeepLinkPrompt(prompt)
    if (!answer) return
    const chosenId = answer.account?.id
    const targetBufferId =
      bufferId ||
      (chosenId ? this.state.buffers.find((b) => b.accountId === chosenId)?.id : '') ||
      ''
    await this.joinGoogleMeetCall(targetBufferId, link.url, chosenId, video)
  }

  /**
   * Confirms and joins an invite card (Stoat, Fluxer, etc.) next to the Join button (C3).
   * Returns true if the user confirmed and join was triggered, false if cancelled.
   */
  async requestInviteJoin(
    accountId: string,
    url: string,
    serverName?: string,
    anchor?: DeepLinkAnchor
  ): Promise<boolean> {
    const account = this.state.accounts.find((a) => a.id === accountId && a.state === 'connected' && !a.disconnected)
    if (!account) {
      this.toast('error', 'That account is not connected')
      return false
    }
    const parsed = parseDeepLink(url)
    const prompt: DeepLinkPrompt = parsed
      ? buildDeepLinkPrompt(parsed, url, [account], { suggestedId: account.id, anchor })
      : {
          url,
          title: 'Join server?',
          target: describeInviteUrl(url),
          note: serverName ? `Server: ${serverName}` : undefined,
          icon: 'link',
          confirmLabel: 'Join server',
          accounts: [account],
          suggestedId: account.id,
          anchor
        }
    const answer = await this.confirmDeepLinkPrompt(prompt)
    if (!answer?.account) return false
    await this.joinAndOpen(answer.account.id, url)
    return true
  }

  private async runDeepLink(url: string, explicitAccountId?: string, anchor?: DeepLinkAnchor): Promise<void> {
    const link = parseDeepLink(url)
    if (!link) {
      this.toast('error', 'That link is not one moho understands')
      return
    }

    // XMPP account registration links do not need an existing connected account and only open the Accounts panel.
    if (link.service === 'xmpp' && link.action === 'register') {
      await this.openXmppLink(link, null, false)
      return
    }

    const activeAccountId = this.state.buffers.find((b) => b.id === this.state.activeBufferId)?.accountId ?? null
    let candidates: Account[] = []
    let suggestedId: string | undefined
    let hasDisconnected = false

    if (explicitAccountId) {
      const candidate = deepLinkCandidates(link, this.state.accounts).find((a) => a.id === explicitAccountId)
      if (!candidate) {
        this.toast('error', 'That account is not connected')
        return
      }
      candidates = [candidate]
      suggestedId = candidate.id
    } else {
      const choice = chooseDeepLinkAccount(link, this.state.accounts, activeAccountId)
      if (choice.kind === 'none') {
        hasDisconnected = choice.hasDisconnected
      } else if (choice.kind === 'one') {
        candidates = [choice.account]
        suggestedId = choice.account.id
      } else {
        candidates = choice.accounts
        suggestedId = choice.suggestedId
      }
    }

    let account: Account | null = null
    if (candidates.length === 1) {
      const sole = candidates[0]
      if (deepLinkRequiresConfirmation(link, sole.id, this.state.buffers)) {
        const prompt = buildDeepLinkPrompt(link, url, [sole], {
          suggestedId: sole.id,
          micMuted: this.voiceSilenced(),
          anchor
        })
        const answer = await this.confirmDeepLinkPrompt(prompt)
        if (!answer?.account) return
        account = answer.account
      } else {
        account = sole
      }
    } else if (candidates.length > 1) {
      // If opening an already-joined conversation unambiguously on one account (or the active account),
      // navigate directly without asking (C3).
      const alreadyIn = candidates.filter((c) => findExistingBufferForDeepLink(link, c.id, this.state.buffers) !== null)
      if (alreadyIn.length === 1) {
        account = alreadyIn[0]
      } else if (alreadyIn.length > 1 && activeAccountId && alreadyIn.some((c) => c.id === activeAccountId)) {
        account = alreadyIn.find((c) => c.id === activeAccountId) ?? null
      } else {
        const anyNeedsConfirm = candidates.some((c) => deepLinkRequiresConfirmation(link, c.id, this.state.buffers))
        const prompt = buildDeepLinkPrompt(link, url, candidates, {
          suggestedId,
          micMuted: this.voiceSilenced(),
          anchor,
          navigationOnly: !anyNeedsConfirm
        })
        const answer = await this.confirmDeepLinkPrompt(prompt)
        if (!answer?.account) return
        account = answer.account
      }
    }

    // A Google Chat Space, DM, or message link opens (or joins) that conversation inside moho.
    if (link.service === 'googlechat') {
      if (!account) {
        this.toast(
          'info',
          hasDisconnected
            ? 'Connect a Google Chat account to open that conversation here'
            : 'Add a Google Chat account to open that conversation here'
        )
        return
      }
      this.set({ activePanel: '' })
      const existing = findExistingBufferForDeepLink(link, account.id, this.state.buffers)
      if (existing) {
        void this.selectBuffer(existing.id, true).then(() => {
          if (link.messageId) void this.jumpToMessage(existing.id, link.messageId)
        })
        return
      }
      if (link.kind === 'space' || link.kind === 'chat') {
        void this.joinAndOpen(account.id, `space:${link.id}`)
      } else {
        void this.joinAndOpen(account.id, link.id)
      }
      return
    }

    // A Google Meet / Huddle link joins the call inside moho's own CallStage.
    if (link.service === 'googlemeet') {
      if (!account) {
        this.toast(
          'info',
          hasDisconnected
            ? 'Connect a Google Chat account to join that Google Meet call here'
            : 'Add a Google Chat account to join that Google Meet call here'
        )
        return
      }
      const activeBuf = this.state.buffers.find((b) => b.id === this.state.activeBufferId)
      const targetBufferId =
        (activeBuf?.accountId === account.id ? activeBuf.id : undefined) ??
        this.state.buffers.find((b) => b.accountId === account.id)?.id ??
        activeBuf?.id ??
        ''
      void this.joinGoogleMeetCall(targetBufferId, link.url, account.id, false)
      return
    }

    // A Stoat invite joins the server on the chosen connected Stoat account; with no account at all, open in browser.
    if (link.service === 'stoat') {
      if (!account) {
        if (hasDisconnected) {
          this.toast('info', 'Connect a Stoat account to open that invite here')
        } else {
          void window.moho.openExternal(link.url)
        }
        return
      }
      this.set({ activePanel: '' })
      void this.joinAndOpen(account.id, link.url)
      return
    }

    // A Signal group or call link opens on the chosen connected Signal account; with no account at all, open in browser.
    if (link.service === 'signal') {
      if (!account) {
        if (hasDisconnected) {
          this.toast('info', 'Connect a Signal account to open that link here')
        } else {
          void window.moho.openExternal(link.url)
        }
        return
      }
      if (link.call) {
        void this.openSignalCallLink(account.id, link.url, true)
        return
      }
      this.set({ signalGroupLink: link.url })
      this.setActivePanel('join', account.id)
      return
    }

    if (link.service === 'xmpp') {
      if (account && (link.action === 'join' || link.action === 'message')) {
        const existing = findExistingBufferForDeepLink(link, account.id, this.state.buffers)
        if (existing) {
          this.set({ activePanel: '' })
          void this.selectBuffer(existing.id, true)
          return
        }
      }
      await this.openXmppLink(link, account, hasDisconnected)
      return
    }

    if (link.service === 'telegram') {
      await this.openTelegramLink(link.url, account?.id, hasDisconnected)
      return
    }

    // A kick.com link names a streamer: open the stream externally and join its chat on the chosen connected Kick account.
    if (link.service === 'kick') {
      void window.moho.openExternal(url)
      if (!account) {
        this.toast(
          'info',
          hasDisconnected
            ? 'Connect a Kick account to open that chat here too'
            : 'Add a Kick account to open that chat here too'
        )
        return
      }
      this.set({ activePanel: '' })
      const existing = findExistingBufferForDeepLink(link, account.id, this.state.buffers)
      if (existing) {
        void this.selectBuffer(existing.id, true)
        return
      }
      void window.moho
        .rpc('joinBuffer', { accountId: account.id, name: link.handle })
        .then(() => this.awaitBuffer(account.id, link.handle))
        .catch((e: Error) => this.toast('error', `Couldn't open ${link.handle}: ${e.message}`))
      return
    }

    if (!account) {
      if (hasDisconnected) {
        this.toast('info', `Connect your ${link.host} IRC account to open that link`)
        return
      }
      this.set({ pendingLink: link, activePanel: 'accounts' })
      return
    }

    if (link.channels.length === 0) {
      // A link to the network itself names nothing to join, so it shows the
      // connection it points at.
      const group = this.state.groups.find((g) => g.accountId === account.id && g.kind === 'account')
      if (group) this.selectGroup(group.id)
      return
    }

    const existingIrc = findExistingBufferForDeepLink(link, account.id, this.state.buffers)
    if (existingIrc) {
      this.set({ activePanel: '' })
      void this.selectBuffer(existingIrc.id, true)
      return
    }

    this.set({ activePanel: '' })
    for (const channel of link.channels) {
      void window.moho
        .rpc('joinBuffer', { accountId: account.id, name: channel })
        .catch((e: Error) => this.toast('error', `Couldn't join ${channel}: ${e.message}`))
    }
    // The first one named, being the one they clicked towards.
    this.awaitBuffer(account.id, link.channels[0])
  }

  /**
   * Follows a link to a Telegram chat or post, from a message or from the browser's "View in Telegram" button: the
   * daemon finds (or joins) the chat, and this opens its conversation and goes to the post.
   *
   * Always sends an explicit connected `accountId` to the daemon (D19).
   */
  async openTelegramLink(url: string, explicitAccountId?: string, hasDisconnectedHint?: boolean): Promise<void> {
    let accountId = explicitAccountId
    let hasDisconnected = hasDisconnectedHint ?? false
    if (!accountId) {
      const link = parseDeepLink(url)
      if (!link || link.service !== 'telegram') return
      const activeAccountId = this.state.buffers.find((b) => b.id === this.state.activeBufferId)?.accountId ?? null
      const choice = chooseDeepLinkAccount(link, this.state.accounts, activeAccountId)
      if (choice.kind === 'none') {
        hasDisconnected = choice.hasDisconnected
      } else if (choice.kind === 'one') {
        accountId = choice.account.id
      } else {
        const picked = await this.pickDeepLinkAccount(link, url)
        if (!picked) return
        accountId = picked.id
      }
    }
    if (!accountId) {
      if (hasDisconnected) {
        this.toast('info', 'Connect a Telegram account to open that link here')
      } else if (/^https?:/i.test(url)) {
        void window.moho.openExternal(url)
      } else {
        this.toast('info', 'Add a Telegram account to open that link here')
      }
      return
    }
    // Brought to the front by the click that came from the browser; a link followed in a message is already here.
    this.set({ activePanel: '' })
    try {
      const where = await window.moho.rpc<{ accountId: string; bufferId: string; messageId: string | null }>('openTelegramLink', {
        url,
        accountId
      })
      await this.refreshBuffers()
      await this.selectBuffer(where.bufferId, true)
      if (where.messageId && (await this.jumpToMessage(where.bufferId, where.messageId))) this.setJumpTarget(where.messageId)
    } catch (e) {
      this.toast('error', `Couldn't open that Telegram link: ${(e as Error).message}`)
    }
  }

  /**
   * Sends a private message to one person on Sneedchat.
   *
   * Stays where you are. This used to go and find a "Whispers" buffer and open
   * it, which took somebody out of the room they were talking in every time
   * they answered a whisper - and Sneedchat has no such conversation anyway.
   * The whisper now appears in the room, marked as one, which is where the
   * site puts it and where the person who sent it is still looking.
   */
  private sneedchatPowersAsked = new Set<string>()

  /** Asks once per conversation what the account may do in a Sneedchat room. */
  ensureSneedchatPowers(bufferId: string): void {
    if (this.sneedchatPowersAsked.has(bufferId)) return
    this.sneedchatPowersAsked.add(bufferId)
    void window.moho
      .rpc<SneedchatPowers>('sneedchatPowers', { bufferId })
      .then((p) => this.set({ sneedchatPowers: { ...this.state.sneedchatPowers, [bufferId]: p } }))
      .catch(() => this.sneedchatPowersAsked.delete(bufferId))
  }

  private sneedchatStreamsAsked = new Set<string>()

  /** Asks once per conversation what a Kiwi Farms room is streaming; the daemon says when it changes. */
  ensureSneedchatStream(bufferId: string): void {
    if (this.sneedchatStreamsAsked.has(bufferId)) return
    this.sneedchatStreamsAsked.add(bufferId)
    void window.moho
      .rpc<SneedchatStream | null>('getSneedchatStream', { bufferId })
      .then((stream) => this.set({ sneedchatStreams: { ...this.state.sneedchatStreams, [bufferId]: stream } }))
      .catch(() => this.sneedchatStreamsAsked.delete(bufferId))
  }

  /** Starts or stops watching a room's featured stream with the room. */
  async watchSneedchatStream(bufferId: string, watching: boolean): Promise<void> {
    const stream = this.state.sneedchatStreams[bufferId]
    if (!stream) return
    // At once, rather than after the daemon answers: the player is ours to open, and the chat is told alongside.
    this.set({ sneedchatStreams: { ...this.state.sneedchatStreams, [bufferId]: { ...stream, watching } } })
    try {
      await window.moho.rpc('sneedchatWatchStream', { bufferId, watching })
    } catch (e) {
      if (watching) this.toast('error', (e as Error).message)
    }
  }

  /** Names a Kiwi Farms group chat, or (an empty name) clears the name. */
  async renameSneedchatGroup(bufferId: string, title: string): Promise<void> {
    try {
      await window.moho.rpc('sneedchatRenameGroup', { bufferId, title: title.trim() || undefined })
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /** Takes somebody out of a Kiwi Farms group chat. */
  async removeSneedchatMember(bufferId: string, who: string, name: string): Promise<void> {
    try {
      await window.moho.rpc('sneedchatRemoveMember', { bufferId, who })
      this.toast('info', `Removed ${name} from the conversation`)
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /** The site's reactions, asked once a connection has read them. */
  async ensureSneedchatReactions(): Promise<void> {
    if (this.state.sneedchatReactions.length) return
    try {
      const list = await window.moho.rpc<{ id: string; name: string; url: string }[]>('listSneedchatReactions')
      this.set({ sneedchatReactions: list.map((r) => ({ id: r.id, name: r.name, url: r.url, set: 'Kiwi Farms reactions' }) as CustomEmoji) })
    } catch {
      // An older daemon, or none read yet: the picker shows nothing to pick.
    }
  }

  /** A Sneedchat moderator's mute, ban or lifting of one. */
  async sneedchatModerate(bufferId: string, who: string, action: 'mute' | 'ban' | 'lift', minutes?: number, siteWide = false): Promise<void> {
    try {
      await window.moho.rpc('sneedchatModerate', { bufferId, who, action, minutes, siteWide })
      const done = action === 'lift' ? `${who} is no longer muted or banned` : `${who} is ${action === 'ban' ? 'banned' : 'muted'}`
      this.toast('info', done)
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  async sendWhisper(accountId: string, target: string, body: string): Promise<void> {
    if (!body.trim()) return
    try {
      // Where it was sent from, so it lands in the conversation you were
      // having rather than in every room this account is in.
      await window.moho.rpc('sendWhisper', {
        accountId,
        target,
        body,
        bufferId: this.state.activeBufferId
      })
    } catch (e) {
      this.toast('error', `Couldn't whisper ${target}: ${(e as Error).message}`)
    }
  }

  /** Clears a link once the account form it opened is done with it. */
  clearPendingLink(): void {
    if (this.state.pendingLink) this.set({ pendingLink: null })
  }

  /**
   * Selects a channel once the server has confirmed the join.
   *
   * A join is a request rather than a fact: the buffer appears when the server
   * says it has, which may be a moment later or never - the channel could be
   * invite-only. Gives up quietly rather than leaving somebody waiting on a
   * conversation that was never opened.
   */
  awaitBuffer(accountId: string, name: string, tries = 20): void {
    const found = this.state.buffers.find(
      (b) => b.accountId === accountId && b.name.toLowerCase() === name.toLowerCase()
    )
    if (found) {
      this.selectBuffer(found.id)
      return
    }
    if (tries <= 0) return
    setTimeout(() => this.awaitBuffer(accountId, name, tries - 1), 250)
  }

  /**
   * Offers somebody a file, asking for one first.
   *
   * The picker is the system's own, so it looks and behaves like every other
   * open dialog on that machine - and picking a file is consent to send that
   * one, which is why the path never comes from anywhere but here.
   */
  async sendFileTo(accountId: string, nick: string): Promise<void> {
    const path = await window.moho.pickFile()
    if (!path) return
    try {
      await window.moho.rpc('sendFile', { accountId, nick, path })
      this.toast('info', `Offering that file to ${nick}…`)
    } catch (e) {
      this.toast('error', `Couldn't send to ${nick}: ${(e as Error).message}`)
    }
  }

  /** Takes a file that has been offered. */
  async acceptTransfer(id: string): Promise<void> {
    try {
      await window.moho.rpc('acceptTransfer', { id })
    } catch (e) {
      this.toast('error', `Couldn't accept that file: ${(e as Error).message}`)
    }
  }

  /**
   * Turns down an offer, or stops one already running.
   *
   * The same call for both: from where the person is sitting these are one
   * request - they want it to stop - and the daemon knows which it was.
   */
  async cancelTransfer(id: string): Promise<void> {
    try {
      await window.moho.rpc('cancelTransfer', { id })
    } catch (e) {
      this.toast('error', `Couldn't stop that transfer: ${(e as Error).message}`)
    }
  }

  /**
   * Leaves a room unread on purpose.
   *
   * Set optimistically as well as sent, because the answer arrives back
   * through sync rather than as a reply - waiting for it would leave the row
   * looking unchanged for a whole sync cycle after somebody pressed the thing.
   */
  /**
   * Files a conversation on the account itself: starred to the top of the
   * list, or pushed to the bottom.
   *
   * Matrix's room tags, which travel - so this is not the same as the
   * window's own pin, and undoing it here undoes it everywhere the account is
   * signed in.
   *
   * The two are exclusive. Being at the top and at the bottom is not a state,
   * and Element treats them that way, so starring a room that was low
   * priority takes the low priority off rather than leaving a room that
   * claims both.
   */
  /**
   * Sets how much a conversation may interrupt.
   *
   * Not applied here first. Where the service keeps the setting on the account
   * the daemon writes it there and reads it back, and what it says is what the
   * row then shows - a change the server did not take is an error toast and a
   * row that still says what it was, rather than a menu that claims one thing
   * while the account holds another.
   */
  /**
   * Takes transfers out of the history: the ones named, or a kind of them,
   * optionally only those older than so many days. The files stay where they
   * are. Answers with how many went.
   */
  async forgetTransfers(what: { ids: string[] } | { which: 'failed' | 'finished' | 'missing' | 'all'; olderThanDays?: number }): Promise<number> {
    try {
      const r = await window.moho.rpc<{ removed: number }>('forgetTransfers', what)
      return r.removed
    } catch (e) {
      this.toast('error', (e as Error).message)
      return 0
    }
  }

  async setNotifyLevel(bufferId: string, level: NotifyLevel): Promise<void> {
    try {
      await window.moho.rpc('setNotifyLevel', { bufferId, level })
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /**
   * Takes the mutes this window used to keep for itself into the daemon, and
   * says which of them to keep asking about.
   *
   * A mute was a list in this window's preferences, written beside the
   * account's own where there was one - which is how a room unmuted on a phone
   * stayed muted here. Now the daemon keeps it: for a service that holds the
   * setting on the account the old entry was only ever a copy and is dropped,
   * and for the rest it becomes the daemon's own mute. One whose conversation
   * is not known yet is kept for the next time, rather than losing the mute of
   * a channel that has simply not connected.
   */
  async migrateMutedBuffers(legacy: string[]): Promise<string[]> {
    const keep: string[] = []
    for (const id of legacy) {
      const account = id.slice(0, Math.max(0, id.indexOf('|')))
      if (heldOnAccount(account)) continue
      if (!this.state.buffers.some((b) => b.id === id)) {
        keep.push(id)
        continue
      }
      try {
        await window.moho.rpc('setNotifyLevel', { bufferId: id, level: 'mute' })
      } catch {
        keep.push(id)
      }
    }
    return keep
  }

  async setRoomTag(bufferId: string, tag: 'favourite' | 'lowPriority', on: boolean): Promise<void> {
    const other = tag === 'favourite' ? 'lowPriority' : 'favourite'
    const name = tag === 'favourite' ? 'm.favourite' : 'm.lowpriority'
    const otherName = tag === 'favourite' ? 'm.lowpriority' : 'm.favourite'
    const before = this.state.buffers
    // Moved now rather than when the server says so. The daemon says the same
    // thing back a moment later; this only means the row moves when the menu
    // item is clicked.
    this.set({
      buffers: before.map((b) =>
        b.id === bufferId ? { ...b, [tag]: on, ...(on ? { [other]: false } : {}) } : b
      )
    })
    const hadOther = !!before.find((b) => b.id === bufferId)?.[other]
    try {
      await window.moho.rpc('setMatrixRoomTag', { bufferId, tag: name, on })
      // Clearing the opposite tag is a tidy-up, not part of the request:
      // failing it would undo a change the server has already accepted. Only
      // where there is something to clear, so the ordinary case is one call.
      if (on && hadOther) {
        await window.moho
          .rpc('setMatrixRoomTag', { bufferId, tag: otherName, on: false })
          .catch(() => {})
      }
    } catch (e) {
      this.set({ buffers: before })
      this.toast('error', `Couldn't file that conversation: ${(e as Error).message}`)
    }
  }

  async markUnread(bufferId: string): Promise<void> {
    this.set({
      buffers: this.state.buffers.map((b) => (b.id === bufferId ? { ...b, markedUnread: true } : b))
    })
    try {
      await window.moho.rpc('setMatrixMarkedUnread', { bufferId, unread: true })
    } catch (e) {
      this.set({
        buffers: this.state.buffers.map((b) => (b.id === bufferId ? { ...b, markedUnread: false } : b))
      })
      this.toast('error', `Couldn't mark that unread: ${(e as Error).message}`)
    }
  }

  /** Puts an export down between pages, or picks it back up. */
  async pauseTransfer(id: string, paused: boolean): Promise<void> {
    try {
      await window.moho.rpc('pauseTransfer', { id, paused })
    } catch (e) {
      this.toast('error', `Couldn't ${paused ? 'pause' : 'resume'} that: ${(e as Error).message}`)
    }
  }

  /**
   * Writes a conversation to disk as a folder of HTML.
   *
   * The loop is in the window because the formatting is - see lib/exporter.ts.
   * What this adds is where it goes (the downloads folder somebody chose, or
   * the platform's own) and saying how it went, since the export itself
   * reports progress through the transfer list like any other long job.
   */
  async exportConversation(
    bufferId: string,
    range: { since: number; until: number },
    opts: { media: boolean; into?: string }
  ): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    if (!buffer) return
    const account = this.accountFor(bufferId)
    try {
      const prefs = await window.moho.prefs.getAll()
      // The folder chosen in the dialog for this one export, or where downloads go.
      const into =
        opts.into || (prefs['downloads.directory'] as string | undefined) || (await window.moho.defaultDownloadDir())
      const answer = await runExport(
        (method, params) => window.moho.rpc(method, params),
        {
          bufferId,
          accountId: buffer.accountId,
          service: account?.service,
          title: bufferDisplayName(buffer.name)
        },
        range,
        into,
        { media: opts.media }
      )
      this.toast('success', `Exported ${answer.messages.toLocaleString()} messages to ${answer.path}. It is listed in Settings → Downloads.`)
    } catch (e) {
      this.toast('error', `Export failed: ${(e as Error).message}`)
    }
  }

  async leaveVoice(accountId: string): Promise<void> {
    if (accountId.startsWith('steam:')) {
      await this.steamVoice.stop()
      return
    }
    if (accountId.startsWith('telegram:')) {
      await this.telegramVoice.leave()
      return
    }
    // What this end was sending goes with it. Left running, the camera light
    // would stay on and the encoder would go on handing frames to a call
    // that has ended.
    if (this.state.discordCamera?.accountId === accountId) this.stopDiscordCamera(accountId)
    if (this.discordShare && this.state.discordSharing === accountId) {
      this.discordShare.stop()
      this.discordShare = null
      this.set({ discordSharing: null, discordShareStream: null })
    }
    void this.stopWatchingDiscordStream(accountId)
    try {
      await window.moho.rpc('leaveVoiceChannel', { accountId })
      await this.refreshVoiceSessions()
    } catch (e) {
      this.toast('error', `Couldn't leave voice: ${(e as Error).message}`)
    }
  }

  /**
   * Connects or disconnects an account.
   *
   * The same thing the Accounts page does; exposed here because presence and
   * connection are one choice to a person - "offline" is not a mood, it is
   * being gone.
   */
  async setAccountConnected(accountId: string, connected: boolean): Promise<void> {
    try {
      await window.moho.rpc('setAccountConnected', { accountId, connected })
      await this.refreshAccounts()
    } catch (e) {
      this.toast('error', `Couldn't ${connected ? 'connect' : 'disconnect'}: ${(e as Error).message}`)
    }
  }

  /**
   * How this account should present itself, including not at all.
   *
   * Online and idle on a disconnected account connect it first - choosing to
   * appear online while signed out otherwise does nothing visible, which is
   * the kind of switch people press twice and then distrust. The status is
   * recorded either way and applied when the connection comes up.
   */
  async setPresence(
    accountId: string,
    status: 'online' | 'idle' | 'focus' | 'dnd' | 'invisible' | 'offline',
    statusText?: string
  ): Promise<void> {
    if (status === 'offline') return this.setAccountConnected(accountId, false)

    const state = this.state.accounts.find((a) => a.id === accountId)?.state
    await this.setAccountStatus(accountId, status, statusText)
    if (state === 'connected') return

    // An attempt already running is stopped before starting another. Without
    // this, choosing a status on an account stuck retrying did nothing
    // visible: the state was "connecting" before and after, so the only way
    // out was the Accounts page - which had the same dead button.
    if (state === 'connecting') await this.setAccountConnected(accountId, false)
    await this.setAccountConnected(accountId, true)
  }

  /**
   * One status for every account that is signed in: for somebody who is
   * stepping away from all of them at once. An account that is signed out is
   * left alone - choosing a status is not a request to connect it.
   */
  async setStatusEverywhere(status: 'online' | 'idle' | 'focus' | 'dnd' | 'invisible', statusText?: string): Promise<void> {
    // Only the accounts of a service that has this status: an idle for the
    // others is not asked of them, and they stay as they were.
    const connected = this.state.accounts.filter((a) => a.state === 'connected' && supportsStatus(a.service, status))
    await Promise.all(connected.map((a) => this.setAccountStatus(a.id, status, a.service === 'discord' || a.service === 'matrix' || a.service === 'stoat' ? statusText : undefined)))
  }

  async setAccountStatus(
    accountId: string,
    status: 'online' | 'idle' | 'focus' | 'dnd' | 'invisible',
    statusText?: string
  ): Promise<void> {
    try {
      await window.moho.rpc('setAccountStatus', { accountId, status, ...(statusText !== undefined ? { statusText } : {}) })
      await this.refreshAccounts()
    } catch (e) {
      this.toast('error', `Couldn't set status: ${(e as Error).message}`)
    }
  }

  selectGroup(groupId: string): void {
    if (groupId === this.state.activeGroupId) return
    this.set({ activeGroupId: groupId, peek: null })
    if (!this.state.pinnedBufferId) void window.moho.prefs.set('ui.activeGroupId', groupId)
  }

  /**
   * Somebody asking to see an account's page or a server: a rail tile, or a "Go to" button. It is selected, and a
   * pane that has the window (Settings, Downloads, "+") gets out of the way (#374). `selectGroup` alone stays for
   * the rail moving under its own steam, which must not take a pane from whoever is using it.
   */
  openGroup(groupId: string): void {
    if (this.state.activePanel) this.setActivePanel('')
    this.selectGroup(groupId)
  }

  async refreshBuffers(): Promise<void> {
    try {
      const wire = await window.moho.rpc<WireBuffer[]>('listBuffers')
      const existing = new Map(this.state.buffers.map((b) => [b.id, b]))
      const buffers = wire.map((b) => ({
        unread: existing.get(b.id)?.unread ?? b.unreadSeed ?? 0,
        highlight: existing.get(b.id)?.highlight ?? (b.mentionsSeed ?? 0) > 0,
        mentions: existing.get(b.id)?.mentions ?? b.mentionsSeed ?? 0,
        ...b
      }))
      this.set({ buffers })
      // "message" is a scoped event - nobilis only delivers it for buffers this
      // connection explicitly subscribed to. Without subscribing to every
      // buffer up front, one that's never been opened would never bump its
      // own unread count.
      for (const b of buffers)
        bestEffort(window.moho.rpc('subscribe', { bufferId: b.id }), `subscribe ${b.id}`)
      // The daemon answers "what mentioned me" over the channels it currently
      // knows about, and at startup that is almost none of them - the accounts
      // are still connecting. This first ask is worth making anyway for a
      // reconnect, where they are all already there; the arrival of each
      // channel schedules another.
      void this.refreshMentions()
    } catch (e) {
      this.toast('error', `Couldn't list buffers: ${(e as Error).message}`)
    }
  }

  // --- push events ----------------------------------------------------

  /** The conversation to be told is read as soon as the window is looked at. */
  private ackPending: string | null = null

  /** When each conversation was last told it is read, so a busy one is told every few seconds and not every line. */
  private ackedAt = new Map<string, number>()

  /**
   * What is on screen has been read to its end: the window is in front, the conversation is the open one, and the
   * list is at its bottom (the caller says so). Told to the service, but not oftener than every few seconds - the
   * newer of a run of messages covers the older - and never for a conversation that is not being looked at.
   */
  ackIfReading(bufferId: string): void {
    if (bufferId !== this.state.activeBufferId || !this.windowIsActive()) return
    const now = Date.now()
    const wait = 5000 - (now - (this.ackedAt.get(bufferId) ?? 0))
    if (wait > 0) {
      // Too soon after the last: said when the few seconds are up instead of never. A message that arrived inside them is
      // the newest, and without this it was left unread on the phone until another one came.
      if (!this.ackLater.has(bufferId)) {
        this.ackLater.set(
          bufferId,
          setTimeout(() => {
            this.ackLater.delete(bufferId)
            this.ackIfReading(bufferId)
          }, wait + 50)
        )
      }
      return
    }
    this.ackedAt.set(bufferId, now)
    bestEffort(this.ackRead(bufferId), 'ack read')
  }

  /** A conversation's turn to be told is read that came too soon after the last, waiting for it. */
  private ackLater = new Map<string, ReturnType<typeof setTimeout>>()

  private windowIsActive(): boolean {
    return document.visibilityState === 'visible' && document.hasFocus()
  }

  /**
   * Tells the service a conversation has been read.
   *
   * The preference is read here rather than mirrored into state, because the
   * window that changes a preference is deliberately not told about its own
   * change - so a mirror is stale in exactly the window somebody just used
   * the toggle in, which is the one place it has to be right.
   *
   * Off does not mean silence: it asks for a private receipt instead, which
   * this account's own other devices still see. Saying nothing at all would
   * leave a room read here unread on your phone forever.
   */
  private async ackRead(bufferId: string): Promise<void> {
    // Only what is being read. A window that is hidden, or is not the one in front, is not reading anything: a
    // conversation opened at startup behind other windows, or selected from a notification, is not read by anybody.
    // Said when the window is next looked at (`ackPending`), and only if that is still the conversation on screen.
    if (!this.windowIsActive()) {
      this.ackPending = bufferId
      return
    }
    this.ackPending = null
    const prefs = await window.moho.prefs.getAll()
    await window.moho.rpc('markBufferRead', {
      bufferId,
      public: prefs['matrix.sendReadReceipts'] !== false
    })
  }

  /**
   * Opens a thread and reads it from the service.
   *
   * The panel shows what is stored the moment it opens and fills in behind
   * that, because a thread whose replies are already in scrollback should not
   * blank out while the server confirms them.
   */
  async openThreadPanel(bufferId: string, rootId: string): Promise<void> {
    const known = (this.state.messagesByBuffer[bufferId] || []).filter(
      (m) => m.id === rootId || (m.replyTo?.thread && m.replyTo.id === rootId) || m.replyTo?.threadRoot === rootId
    )
    this.set({ openThread: { bufferId, rootId, messages: known, loading: true } })
    // A Mattermost thread opened is a thread read, on the account's other apps too.
    if (bufferId.startsWith('mattermost:')) {
      const group = this.state.buffers.find((b) => b.id === bufferId)?.groupId ?? ''
      const accountId = bufferId.split('|')[0]
      const teamId = group.includes('|team:') ? group.split('|team:')[1] : (this.state.mattermostServers[accountId]?.teams?.[0]?.id ?? '')
      if (teamId) void window.moho.rpc('mattermost', { action: 'readThread', accountId, teamId, threadId: rootId }).catch(() => {})
    }
    try {
      const result = (await window.moho.rpc('fetchThread', { bufferId, rootId })) as {
        messages?: ChatMessage[]
      }
      // Somebody may have closed it, or opened a different one, while this
      // was in flight - answering into that would swap the thread under them.
      const open = this.state.openThread
      if (!open || open.bufferId !== bufferId || open.rootId !== rootId) return
      this.set({ openThread: { bufferId, rootId, messages: result.messages ?? known, loading: false } })
    } catch {
      const open = this.state.openThread
      if (open && open.bufferId === bufferId && open.rootId === rootId) {
        this.set({ openThread: { ...open, loading: false } })
      }
    }
  }

  closeThreadPanel(): void {
    this.set({ openThread: null })
  }

  /** Says something into a thread, rather than into the room around it. */
  async sendToThread(body: string, attachment?: string | string[], spoilers?: string[], toChannel = false): Promise<void> {
    const open = this.state.openThread
    if (!open || (!body.trim() && !attachment)) return
    const root = open.messages.find((m) => m.id === open.rootId)
    // Kick answers a message, not a thread, and the daemon quotes whatever it
    // is told to answer from what it has stored. A thread whose first message
    // is older than the scrollback still has replies on screen, and answering
    // the first of those keeps the new one in the same thread.
    const earliest = !root && this.accountFor(open.bufferId)?.service === 'kick' ? open.messages[0] : undefined
    await this.dispatchSend(
      open.bufferId,
      body,
      earliest
        ? { id: earliest.id, from: earliest.from, body: earliest.body }
        : {
            id: open.rootId,
            from: root?.from ?? '',
            body: root?.body ?? '',
            thread: true,
            toChannel
          },
      attachment,
      spoilers
    )
    // A Telegram comment lands in the channel's discussion group, not in this conversation, so the panel asks again.
    if (this.accountFor(open.bufferId)?.service === 'telegram') void this.openThreadPanel(open.bufferId, open.rootId)
  }

  /**
   * Asks who somebody is, and opens the card on what is known meanwhile.
   *
   * The card opens before the answer arrives because the answer is a request
   * over a network - to a homeserver, to Discord, to an IRC server that may
   * take a second to reply - and a menu item that appears to do nothing for
   * a second is a menu item people press twice.
   */
  showProfile(bufferId: string, nick: string, userId?: string, opts: { anchor?: Element | null; hover?: boolean } = {}): void {
    // A card somebody opened is not replaced by one the pointer passed over.
    if (opts.hover && this.state.profile && !this.state.profileHover) return
    const r = opts.anchor?.getBoundingClientRect()
    const anchor = r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null
    const hover = !!opts.hover
    void window.moho
      .rpc<Profile>('requestProfile', { bufferId, nick, ...(userId ? { userId } : {}) })
      .then((opening) => {
        // Hovered and then left before the answer came: nothing to show.
        if (hover && this.profileHoverCancelled) return
        this.set({ profile: opening, profileAnchor: anchor, profileHover: hover })
      })
      .catch((e: Error) => (hover ? undefined : this.toast('error', e.message)))
  }

  /** Set when a hover ends before its card arrives (lib/profilehover.ts). */
  profileHoverCancelled = false

  /** Keeps a card that opened on hover, with everything on it. */
  pinProfile(): void {
    if (this.state.profileHover) this.set({ profileHover: false })
  }

  closeProfile(): void {
    this.set({ profile: null, profileAnchor: null, profileHover: false })
  }

  /** Changes what the open card says, after something done from it (a block, a verification). */
  patchProfile(change: Partial<Profile>): void {
    if (this.state.profile) this.set({ profile: { ...this.state.profile, ...change } })
  }

  /** Asks what groups a Steam account has, for when it has just connected. */
  loadSteamGroups(accountId: string): void {
    void window.moho
      .rpc<SteamGroup[]>('steamFriendGroups', { accountId })
      .then((groups) => this.set({ steamGroups: { ...this.state.steamGroups, [accountId]: groups } }))
      .catch(() => {})
  }

  /**
   * Moves a friend's conversation to another of the account's Steam folders, which is a change to the
   * account on Steam: out of the folder they are filed under, and into the one chosen - or out of
   * them all when none is. What comes back says where they now are, so nothing is moved here until
   * Steam has agreed.
   */
  moveSteamFriend(bufferId: string, toGroup: number | null): void {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    if (!buffer || !buffer.remoteId) return
    const friend = buffer.remoteId
    const groups = [...(this.state.steamGroups[buffer.accountId] ?? [])].sort((a, b) => a.id - b.id)
    // The one they are drawn under, which is the lowest-numbered of those they are in.
    const from = groups.find((g) => g.members.includes(friend))
    const to = toGroup === null ? undefined : groups.find((g) => g.id === toGroup)
    if (toGroup !== null && !to) return
    const calls: GroupCall[] = []
    if (from && from.id !== to?.id) calls.push({ accountId: buffer.accountId, action: 'remove', groupId: from.id, steamid: friend })
    if (to && !to.members.includes(friend)) calls.push({ accountId: buffer.accountId, action: 'add', groupId: to.id, steamid: friend })
    if (calls.length > 0) this.runSteamGroupCalls(calls)
  }

  /** Makes a folder on a Steam account, which Steam then tells every client of. */
  createSteamFolder(accountId: string, name: string): void {
    this.runSteamGroupCalls([{ accountId, action: 'create', groupId: 0, name }])
  }

  renameSteamFolder(accountId: string, groupId: number, name: string): void {
    this.runSteamGroupCalls([{ accountId, action: 'rename', groupId, name }])
  }

  /** Deletes a folder: the friends in it stay friends, filed under nothing. */
  deleteSteamFolder(accountId: string, groupId: number): void {
    this.runSteamGroupCalls([{ accountId, action: 'delete', groupId }])
  }

  /** Makes the changes to a Steam account's groups that moho's own headings asked for. */
  runSteamGroupCalls(calls: GroupCall[]): void {
    for (const call of calls) {
      void window.moho
        .rpc('steamGroupChange', { accountId: call.accountId, action: call.action, groupId: call.groupId, steamid: call.steamid, name: call.name })
        .catch((e: Error) => this.toast('error', `Steam did not change the group: ${e.message}`))
    }
  }

  /** Asks who is in a Stoat account's calls, for when it has just connected: the daemon says the changes after. */
  loadStoatVoice(accountId: string): void {
    void window.moho
      .rpc<Record<string, StoatVoiceMember[]>>('listStoatVoice', { accountId })
      .then((voice) => this.set({ stoatVoice: { ...this.state.stoatVoice, ...voice } }))
      .catch(() => {})
  }

  /** Asks what folders a Telegram account has, for when it has just connected. */
  loadTelegramFolders(accountId: string): void {
    void window.moho
      .rpc<TelegramFolder[]>('telegramFolders', { accountId })
      .then((folders) => this.set({ telegramFolders: { ...this.state.telegramFolders, [accountId]: folders } }))
      .catch(() => {})
  }

  /**
   * Files a Telegram conversation under a folder, or under none: a change to the account on Telegram, out of the folder it
   * is drawn under and into the one chosen. Nothing moves here until Telegram has agreed and said so.
   */
  fileTelegramChat(bufferId: string, folderId: number | null): void {
    void window.moho
      .rpc('fileTelegramChat', { bufferId, folderId })
      .catch((e: Error) => this.toast('error', `Telegram did not move the chat: ${e.message}`))
  }

  /**
   * Makes a Telegram folder with one conversation in it, which is how a category made here comes to exist there: a
   * folder needs a chat in it. Resolves when it is made.
   */
  async createTelegramFolder(bufferId: string, name: string): Promise<boolean> {
    try {
      await window.moho.rpc('createTelegramFolder', { bufferId, name })
      return true
    } catch (e) {
      this.toast('error', `Telegram did not make the folder: ${(e as Error).message}`)
      return false
    }
  }

  renameTelegramFolder(accountId: string, folderId: number, name: string): void {
    void window.moho
      .rpc('renameTelegramFolder', { accountId, folderId, name })
      .catch((e: Error) => this.toast('error', `Telegram did not rename the folder: ${e.message}`))
  }

  /** Deletes a folder: the chats in it stay where they are, in whatever other folders they are in. */
  deleteTelegramFolder(accountId: string, folderId: number): void {
    void window.moho
      .rpc('deleteTelegramFolder', { accountId, folderId })
      .catch((e: Error) => this.toast('error', `Telegram did not delete the folder: ${e.message}`))
  }

  reorderTelegramFolders(accountId: string, order: number[]): void {
    void window.moho
      .rpc('reorderTelegramFolders', { accountId, order })
      .catch((e: Error) => this.toast('error', `Telegram did not reorder the folders: ${e.message}`))
  }

  /**
   * Whether an IRC account rejoins this channel when it connects.
   *
   * The daemon keeps it as one comma-separated string on the account, which
   * is how IRC clients have always stored it; this reads that string as the
   * list it is.
   */
  autojoins(accountId: string, channel: string): boolean {
    const account = this.state.accounts.find((a) => a.id === accountId)
    return autojoinList(account?.autojoin).some((c) => c.toLowerCase() === channel.toLowerCase())
  }

  /** Adds this channel to that list, or takes it out. */
  toggleAutojoin(accountId: string, channel: string): void {
    const account = this.state.accounts.find((a) => a.id === accountId)
    if (!account) return
    const current = autojoinList(account.autojoin)
    const has = current.some((c) => c.toLowerCase() === channel.toLowerCase())
    const next = has ? current.filter((c) => c.toLowerCase() !== channel.toLowerCase()) : [...current, channel]
    void window.moho
      .rpc('setAccountAutojoin', { accountId, channels: next.join(',') })
      .then(() => this.refreshAccounts())
      .then(() => this.toast('info', has ? `Will not rejoin ${channel}` : `Will rejoin ${channel} on connect`))
      .catch((e: Error) => this.toast('error', e.message))
  }

  /**
   * Votes in the poll on screen.
   *
   * The card redraws from the daemon's answer, which carries the poll with
   * this vote already in it - so the bars move on the click rather than when
   * Kick's broadcast catches up.
   */
  /** A vote that is several answers at once (an empty list takes the vote back). */
  votePollAnswers(bufferId: string, optionIds: (string | number)[]): void {
    void window.moho
      .rpc('votePoll', { bufferId, optionIds: optionIds.map(Number) })
      .catch((e: Error) => this.toast('error', e.message))
  }

  votePoll(bufferId: string, optionId: string | number): void {
    // Both spellings of the same answer: Kick numbers its options and Matrix
    // gives them ids of their own, and which one the daemon reads follows
    // from which service the conversation belongs to.
    void window.moho
      .rpc('votePoll', { bufferId, optionId: Number(optionId), answerId: String(optionId) })
      .catch((e: Error) => this.toast('error', e.message))
  }

  /**
   * Puts points on an outcome.
   *
   * The daemon answers with the prediction this bet landed in, so the card
   * redraws from the reply - the odds move with every bet, and the one you
   * just placed should be the first thing to move them on your screen.
   */
  betPrediction(bufferId: string, optionId: string | number, amount: number): void {
    void window.moho
      .rpc('betPrediction', { bufferId, optionId: String(optionId), amount })
      .catch((e: Error) => this.toast('error', e.message))
  }

  /** Takes the poll down, which the service allows whoever it allows. */
  endPoll(bufferId: string, pollId: string): void {
    void window.moho
      .rpc('endPoll', { bufferId, pollId })
      .catch((e: Error) => this.toast('error', e.message))
  }

  /** What this conversation has voted on before, newest first. */
  async listPolls(bufferId: string, kind: 'poll' | 'prediction'): Promise<LiveCard[]> {
    try {
      const rows = await window.moho.rpc<LiveCard[]>('listPolls', { bufferId, kind, limit: 25 })
      // Read back rather than live: every one of these is over, whatever
      // seconds it was carrying when it was written down.
      //
      // The conversation is stamped on the way out as well as on the way in,
      // because rows written before the daemon carried one would otherwise be
      // recalled into a card that belongs to no channel and so draws nothing.
      return rows.map((card) => ({ ...card, bufferId, receivedAt: cardHeardAt(card), closed: true }))
    } catch (e) {
      this.toast('error', (e as Error).message)
      return []
    }
  }

  /** Puts an old one back on screen, to be read rather than answered. */
  reviewPoll(card: LiveCard | null): void {
    this.set({ reviewCard: card })
  }

  /**
   * Who this account is ignoring, asked of the daemon.
   *
   * `listIgnored` rather than `listMatrixIgnored`: the daemon answers for
   * every service - the homeserver's list for Matrix, its own for the
   * protocols that have nowhere to keep one - and asking the Matrix-only
   * question was why ignoring on IRC, Discord and Kick was a one-way door.
   */
  refreshIgnored(accountId: string): void {
    void window.moho
      .rpc<string[]>('listIgnored', { accountId })
      .then((users) => this.noteIgnored(accountId, users ?? []))
      // Quietly: an account still connecting has no answer yet, and this runs
      // whenever a panel opens.
      .catch(() => {})
  }

  /** Seeds the ignore list from a direct read, before any event arrives. */
  noteIgnored(accountId: string, users: string[]): void {
    this.set({ ignoredByAccount: { ...this.state.ignoredByAccount, [accountId]: users } })
  }

  /**
   * Ignores somebody, or stops. Every service, not only Matrix.
   *
   * The account's own list rather than this window's `blockedNicks`: where the
   * service has one it travels to every client signed in, which is what
   * blocking somebody means, and it agrees with Element.
   */
  setIgnored(accountId: string, target: string, ignored: boolean, name?: string): void {
    const service = this.state.accounts.find((a) => a.id === accountId)?.service
    // Said by name where the caller has one: the target is often a number nobody knows them by.
    const who = name || target
    void window.moho
      .rpc<{ scope?: string }>('setIgnored', { accountId, target, ignored })
      .then((answer) => {
        // Where it holds is the part worth saying. On Matrix and Discord the
        // service itself is told, so it holds everywhere that account is
        // signed in; on IRC, Kick and Sneedchat there is nobody to tell, and
        // this is moho refusing to show what still arrives.
        const scope = answer?.scope === 'account' ? '' : ' here'
        if (ignoreIsBlock(service) && answer?.scope === 'account') this.toast('info', ignored ? `Blocked ${who}` : `Unblocked ${who}`)
        else this.toast('info', ignored ? `Ignoring ${who}${scope}` : `No longer ignoring ${who}`)
        // Read back rather than patched locally. Matrix pushes its list on
        // sync, but for the services whose list this daemon keeps itself
        // nothing announces a change, so the panel would go on showing what
        // was true when it opened.
        this.refreshIgnored(accountId)
      })
      .catch((e: Error) => this.toast('error', e.message))
  }

  /**
   * Pins a message where the service has pins, or takes the pin off.
   *
   * Offered to everybody rather than gated on a permission read here: the
   * server decides, and it says no in words worth showing. Hiding the action
   * from somebody who could have used it is the worse mistake.
   */
  setPinned(bufferId: string, messageId: string, pinned: boolean): void {
    void window.moho
      .rpc('setPinned', { bufferId, messageId, pinned })
      .then(() => {
        this.toast('info', pinned ? 'Pinned' : 'Unpinned')
        // The banner and the header's count are of what is pinned now.
        void this.loadPins(bufferId).catch(() => {})
      })
      .catch((e: Error) => this.toast('error', e.message))
  }

  /**
   * What a conversation has pinned, newest first as the service gives it.
   * Kept, so the banner over the log and the list in the header share one
   * answer rather than each asking.
   */
  setForumPage(bufferId: string, page: ForumPageCache): void {
    this.set({ forumPages: { ...this.state.forumPages, [bufferId]: page } })
  }

  async loadPins(bufferId: string): Promise<Message[]> {
    const answer = await window.moho.rpc<{ pinned: Message[] }>('listPinned', { bufferId })
    const rows = answer.pinned ?? []
    this.set({
      pinnedRows: { ...this.state.pinnedRows, [bufferId]: rows },
      pinnedMessages: { ...this.state.pinnedMessages, [bufferId]: rows.map((m) => m.id) }
    })
    return rows
  }

  /**
   * Presses a button on a message, or answers one of its menus.
   *
   * Nothing is echoed here. Whatever the bot does about it arrives the way
   * anything else does - a message, or an edit to the one that was pressed -
   * and guessing at it would mean showing an answer that never came.
   */
  useComponent(bufferId: string, messageId: string, customId: string, select: boolean, values: string[]): void {
    // A Signal view-once picture: opened here once, and gone from the message as soon as it is.
    // A sticker from a pack the account does not have: the pack added, on every device.
    if (this.accountFor(bufferId)?.service === 'signal' && customId === 'signal:stickerpack') {
      void window.moho
        .rpc('signalStickerPackFromMessage', { bufferId, messageId })
        .then(() => this.toast('info', 'The sticker pack was added, here and on your phone'))
        .catch((e: Error) => this.toast('error', e.message))
      return
    }
    // A group message that missed somebody: sent again to them alone. The line itself then says how it went.
    if (this.accountFor(bufferId)?.service === 'signal' && customId === 'signal:sendagain') {
      void ask('signalSendAgain', { bufferId, messageId }).catch((e: Error) => this.toast('error', e.message))
      return
    }
    if (this.accountFor(bufferId)?.service === 'signal' && customId === 'signal:viewonce') {
      const from = this.state.messagesByBuffer[bufferId]?.find((m) => m.id === messageId)?.from ?? ''
      void window.moho
        .rpc<{ path: string; kind: 'image' | 'video'; width?: number; height?: number }>('openSignalViewOnce', { bufferId, messageId })
        .then((shown) => this.set({ viewOnce: { ...shown, from } }))
        .catch((e: Error) => this.toast('error', e.message))
      return
    }
    // A Telegram bot answers a press with a notice, or an address to open, and no more: whatever else it does arrives
    // as an edit to the message or a new one.
    if (this.accountFor(bufferId)?.service === 'telegram') {
      void window.moho
        .rpc<{ message?: string | null; alert?: boolean; url?: string | null }>('pressTelegramButton', { bufferId, messageId, customId })
        .then((answer) => {
          if (answer.message) this.toast(answer.alert ? 'error' : 'info', answer.message)
          if (answer.url) void window.moho.openExternal(answer.url)
        })
        .catch((e: Error) => this.toast('error', e.message))
      return
    }
    void window.moho
      .rpc('useDiscordComponent', { bufferId, messageId, customId, select, values })
      .catch((e: Error) => this.toast('error', e.message))
  }

  /** Closes a view-once picture, and has its file taken away. */
  closeViewOnce(): void {
    const shown = this.state.viewOnce
    if (!shown) return
    this.set({ viewOnce: null })
    void window.moho.rpc('closeSignalViewOnce', { path: shown.path }).catch(() => {})
  }

  /**
   * Rings whoever is in this Matrix conversation.
   *
   * Its own method rather than part of callBuffer, which is Discord's: the two
   * do genuinely different things - Discord's call is a channel the daemon
   * joins, and this one is a connection this window makes.
   */
  async callMatrix(bufferId: string, video: boolean): Promise<void> {
    const account = this.accountFor(bufferId)
    if (!account) return
    await this.matrixCalls.place(account.id, bufferId, video)
  }

  async answerMatrixCall(video: boolean): Promise<void> {
    await this.matrixCalls.answer(video)
  }

  declineMatrixCall(): void {
    this.matrixCalls.decline()
  }

  /** Puts the call away, or brings it back. It keeps running either way. */
  /** Moves the call into a window of its own, or back over the conversation. */
  /** Puts the stream being watched in a window of its own, or back. */
  setSearchPane(open: boolean): void {
    if (this.state.searchPane !== open) this.set({ searchPane: open })
  }

  setStreamPoppedOut(poppedOut: boolean, onTop = false): void {
    this.set({ streamPoppedOut: poppedOut, streamOnTop: poppedOut && onTop, watchMinimized: false })
  }

  setCallPoppedOut(poppedOut: boolean): void {
    this.set({ callPoppedOut: poppedOut })
  }

  setCallMinimized(minimized: boolean): void {
    this.set({ callMinimized: minimized })
  }

  /**
   * Starts watching a Kick channel's stream in this window.
   *
   * Only what is on air: the playlist for an offline channel is a signed URL
   * to nothing, and a player pointed at it fails a few seconds later with an
   * error about segments rather than saying the obvious thing.
   *
   * One at a time, and never beside a call - both draw into the same surface,
   * and a call is the one that cannot be restarted with a click.
   */
  watchStream(bufferId: string): void {
    const stream = this.state.kickStreams[bufferId]
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    if (!buffer) return
    if (stream?.live && !stream.playbackUrl && stream.playbackError) {
      this.toast('info', `${bufferDisplayName(buffer.name)}: ${stream.playbackError}`)
      return
    }
    if (!stream?.live) {
      this.toast('info', `${bufferDisplayName(buffer.name)} is not streaming right now`)
      return
    }
    if (this.state.activeCall) {
      this.toast('info', 'Finish the call first - the picture has one place to go')
      return
    }
    // An idle live channel keeps its live dot without fetching a signed video
    // URL until somebody chooses to watch; ask for it now and start once it lands.
    if (!stream.playbackUrl) {
      void window.moho
        .rpc('refreshKickStream', { bufferId, force: true })
        .then(() => {
          let attempts = 0
          const check = (): void => {
            const latest = this.state.kickStreams[bufferId]
            if (latest?.playbackUrl) {
              this.set({
                watchMinimized: false,
                watching: {
                  bufferId,
                  accountId: buffer.accountId,
                  title: latest.title || bufferDisplayName(buffer.name)
                }
              })
              return
            }
            if (latest?.playbackError) {
              this.toast('info', `${bufferDisplayName(buffer.name)}: ${latest.playbackError}`)
              return
            }
            if (++attempts < 25) setTimeout(check, 200)
          }
          check()
        })
        .catch((e: Error) => this.toast('error', e.message))
      return
    }
    this.set({
      watchMinimized: false,
      watching: {
        bufferId,
        accountId: buffer.accountId,
        title: stream.title || bufferDisplayName(buffer.name)
      }
    })
  }

  stopWatching(): void {
    this.set({ watching: null, watchMinimized: false, streamPoppedOut: false, streamOnTop: false })
  }

  setWatchMinimized(minimized: boolean): void {
    this.set({ watchMinimized: minimized })
  }

  /** What is actually arriving in a call held on a media server, if one is
   *  up: a check that the media is readable rather than merely connected. */
  async callArrivals(): Promise<unknown> {
    if (this.stoatCall) return this.stoatCall.sfu.arriving()
    const group = this.matrixCalls.currentGroup
    return group?.sfu ? group.sfu.arriving() : []
  }

  closeDiscordModal(): void {
    this.set({ discordModal: null })
  }

  /**
   * Sends a filled-in form back to the bot that asked for it.
   *
   * Closed on success rather than on sending: a refusal is worth showing
   * with what was typed still on screen, since retyping a form somebody has
   * just filled in is the worst way to learn a field was too long.
   */
  async submitDiscordModal(values: Record<string, string>): Promise<void> {
    const modal = this.state.discordModal
    if (!modal) return
    try {
      await window.moho.rpc('submitDiscordModal', {
        bufferId: modal.bufferId,
        customId: modal.customId,
        applicationId: modal.applicationId,
        id: modal.id,
        values: modal.fields.map((field) => ({
          customId: field.customId,
          value: values[field.customId] ?? ''
        }))
      })
      this.set({ discordModal: null })
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /**
   * Joins the call in a Stoat conversation, starting one if nobody is in it.
   *
   * Stoat holds calls on a LiveKit server, as Element does, so the window is the client: the daemon asks Stoat for the
   * way in and the rest is the same machinery a Matrix call on a media server runs on - the tiles, the buttons and
   * the screen picker are the ones every other call has.
   */
  async joinStoatCall(bufferId: string, video: boolean): Promise<void> {
    const account = this.accountFor(bufferId)
    if (account?.service === 'mattermost' || account?.service === 'slack') {
      await this.joinOwnCall(bufferId, video)
      return
    }
    if (account?.service === 'googlechat') {
      await this.startGoogleChatHuddle(bufferId, video)
      return
    }
    if (!account || (account.service !== 'stoat' && account.service !== 'fluxer')) return
    if (this.state.activeCall || this.stoatCall) {
      this.toast('info', 'Leave the call you are in first')
      return
    }
    this.set({
      callMinimized: false,
      activeCall: { accountId: account.id, bufferId, phase: 'connecting', video, muted: this.voiceSilenced(), sharingScreen: false, cameraOn: video, onServer: true }
    })
    try {
      const way = await window.moho.rpc<{ token: string; url: string; note?: string | null; e2eeKey?: string | null }>('joinStoatCall', { bufferId, video })
      // What a new account is held to is said once, as the call starts.
      if (way.note) this.toast('info', way.note)
      let wasConnected = false
      const sfu = new SfuCall(
        {
          onParticipants: (people) => {
            if (this.stoatCall) this.stoatCall.people = people
            this.set({})
          },
          onConnected: (connected) => {
            if (!this.stoatCall) return
            // Connecting is the room's first state, and not being connected: only losing a connection that was made
            // ends the call.
            if (connected) wasConnected = true
            if (!connected && wasConnected && this.state.activeCall?.bufferId === bufferId) {
              if (account.service === 'fluxer') void window.moho.rpc('leaveFluxerCall', { bufferId }).catch(() => {})
              this.stoatCall = null
              this.levels.dispose()
              this.set({ activeCall: null })
              return
            }
            if (this.state.activeCall) this.set({ activeCall: { ...this.state.activeCall, phase: connected ? 'connected' : 'connecting' } })
          },
          onError: (message) => this.toast('error', message)
        },
        false,
        way.e2eeKey
      )
      this.stoatCall = { sfu, bufferId, people: [], local: null }
      // The voice buttons hold for this call as for every other: muted there, the microphone is never opened.
      await sfu.join(way.url, way.token, video, this.voiceSilenced())
      if (this.stoatCall) this.stoatCall.local = sfu.local
      const current = this.state.activeCall as ChatState['activeCall']
      if (current) this.set({ activeCall: { ...current, cameraOn: sfu.cameraOn } })
    } catch (e) {
      this.stoatCall?.sfu.leave().catch(() => {})
      this.stoatCall = null
      if (account.service === 'fluxer') void window.moho.rpc('leaveFluxerCall', { bufferId }).catch(() => {})
      this.set({ activeCall: null })
      this.toast('error', `Couldn't join the call: ${(e as Error).message}`)
    }
  }

  /**
   * Joins (or starts) a Mattermost call - the Calls plugin's media server, reached by this window's own connection with
   * the daemon carrying the signalling (lib/mattermostcall.ts) - or a Slack huddle (lib/slackhuddle.ts). The call bar,
   * tiles, mute and hang-up are the same as for Stoat's and Fluxer's calls.
   */
  async joinOwnCall(bufferId: string, video: boolean): Promise<void> {
    const account = this.accountFor(bufferId)
    if (!account) return
    if (this.state.activeCall || this.stoatCall) {
      this.toast('info', 'Leave the call you are in first')
      return
    }
    this.set({
      callMinimized: false,
      activeCall: { accountId: account.id, bufferId, phase: 'connecting', video: false, muted: this.voiceSilenced(), sharingScreen: false, cameraOn: false, onServer: true }
    })
    // A huddle says it stopped once and for good, connected or not.
    let wasConnected = account.service === 'slack'
    const handlers: SfuHandlers = {
      onParticipants: (people) => {
        if (this.stoatCall) this.stoatCall.people = people
        this.set({})
      },
      onConnected: (connected) => {
        if (!this.stoatCall) return
        if (connected) wasConnected = true
        if (!connected && wasConnected && this.state.activeCall?.bufferId === bufferId) {
          void this.stoatCall.sfu.leave().catch(() => {})
          this.stoatCall = null
          this.levels.dispose()
          this.set({ activeCall: null })
          return
        }
        if (this.state.activeCall) this.set({ activeCall: { ...this.state.activeCall, phase: connected ? 'connected' : 'connecting' } })
      },
      onError: (message) => this.toast('error', message),
      onReaction: (userId, emoji) => void this.showReaction(bufferId, this.stoatCallName(bufferId, userId), emoji),
      onCaption: (id, userId, text, done) => {
        const said = { id, name: this.stoatCallName(bufferId, userId), text }
        const rest = this.state.callCaptions.filter((c) => c.id !== id)
        this.set({ callCaptionsOn: true, callCaptions: [...rest, said].slice(-3) })
        // Read, and gone: a line left up after it is said reads as being said now.
        if (done) setTimeout(() => this.set({ callCaptions: this.state.callCaptions.filter((c) => c !== said) }), 8000)
      }
    }
    this.set({ callReactions: [], callCaptions: [], callCaptionsOn: false })
    const call =
      account.service === 'slack'
        ? new SlackHuddle(bufferId, handlers)
        : new MattermostCall(bufferId, handlers, () =>
            Object.fromEntries((this.state.stoatVoice[bufferId] ?? []).map((m) => [(m as StoatVoiceMember & { sessionId?: string }).sessionId ?? '', m.userId]))
          )
    this.stoatCall = { sfu: call, bufferId, people: [], local: null }
    try {
      if (call instanceof SlackHuddle) await call.join(this.voiceSilenced(), video)
      else await call.join(this.voiceSilenced())
      if (this.stoatCall?.sfu === call) this.stoatCall.local = call.local
      const current = this.state.activeCall as ChatState['activeCall']
      if (current) this.set({ activeCall: { ...current, cameraOn: call.cameraOn } })
    } catch (e) {
      void call.leave().catch(() => {})
      this.stoatCall = null
      this.set({ activeCall: null })
      this.toast('error', `Couldn't join the call: ${(e as Error).message}`)
    }
  }

  /**
   * Holds a Google Meet call in moho's own call view (never opening the Meet website).
   *
   * `way` finds the meeting, once the view is up: asking Google takes a moment, and a button that shows nothing for that
   * moment looks like one that did nothing. `accountId` is the Google Chat account to be in the call as, if any.
   */
  private async holdMeetCall(bufferId: string, accountId: string | undefined, video: boolean, way: () => Promise<string>): Promise<void> {
    const from = this.state.buffers.find((b) => b.id === bufferId)?.accountId
    // Said here at once; the daemon is what refuses.
    if (this.state.tunnelAll || this.state.accounts.some((a) => (a.id === accountId || a.id === from) && a.useTor)) {
      this.toast('error', 'Calls are off for this account because it goes through Tor: a call would go around Tor and show your real IP address')
      return
    }
    if (this.state.activeCall || this.stoatCall) {
      this.toast('info', 'Leave the call you are in first')
      return
    }
    this.set({
      callMinimized: false,
      callReactions: [],
      callCaptions: [],
      callCaptionsOn: false,
      activeCall: { accountId: accountId ?? from ?? 'googlechat', bufferId, phase: 'connecting', video, muted: this.voiceSilenced(), sharingScreen: false, cameraOn: video, onServer: true }
    })
    const now = (more: Partial<NonNullable<ChatState['activeCall']>>): void => {
      if (this.stoatCall?.sfu === call && this.state.activeCall) this.set({ activeCall: { ...this.state.activeCall, ...more } })
    }
    const over = (): void => {
      void call.leave().catch(() => {})
      if (this.stoatCall?.sfu !== call) return
      this.leftMeetCall()
      this.stoatCall = null
      this.levels.dispose()
      this.set({ activeCall: null })
    }
    const call: GoogleMeetCall = new GoogleMeetCall({
      onParticipants: (people) => {
        if (this.stoatCall?.sfu === call) this.stoatCall.people = people
        this.set({})
      },
      onConnected: (connected) => (connected ? now({ phase: 'connected' }) : over()),
      onError: (message) => this.toast('error', message),
      onNotice: (message) => this.toast('info', message),
      onWaiting: (why) => now({ note: why ?? undefined }),
      onKnocks: (knocks) => now({ knocks }),
      onMuted: () => {
        void this.setVoiceMuted({ micMuted: true })
        this.toast('info', 'Somebody in the call muted you')
      },
      onScreenStopped: () => now({ sharingScreen: false })
    })
    this.stoatCall = { sfu: call, bufferId, people: [], local: null }
    try {
      const url = await way()
      // Hung up while Google was being asked.
      if (this.stoatCall?.sfu !== call) return
      await call.join(url, { accountId, fromAccountId: from, name: this.ownNameIn(bufferId) }, video, this.voiceSilenced())
      if (this.stoatCall?.sfu === call) this.stoatCall.local = call.local
      now({ cameraOn: call.cameraOn })
    } catch (e) {
      const wanted = this.stoatCall?.sfu === call
      over()
      if (wanted) this.toast('error', `Couldn't join the call: ${(e as Error).message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')}`)
    }
  }

  /**
   * The call in a Google Chat conversation is being left: with nobody else in it, it is over, which Google Chat says of
   * no call that is only a link. Its banner would else stand for hours, and the next call would join an empty one. So
   * is one Meet no longer knows.
   */
  private leftMeetCall(): void {
    const held = this.stoatCall
    if (!(held?.sfu instanceof GoogleMeetCall)) return
    const huddle = this.state.googleChatHuddles[held.bufferId]
    if (!huddle || held.sfu.url !== huddle.meetingUrl) return
    const alone = this.state.activeCall?.phase === 'connected' && !huddle.stated && held.people.every((p) => p.soundOnly)
    if (alone || held.sfu.missing) void this.dismissGoogleChatHuddle(held.bufferId)
  }

  /** Joins the Google Meet call at an address, as the given Google Chat account or as a guest. */
  async joinGoogleMeetCall(bufferId: string, url: string, accountId?: string, video = false): Promise<void> {
    const as = accountId?.startsWith('googlechat:') ? accountId : undefined
    const at = bufferId || (as ? this.state.buffers.find((b) => b.accountId === as)?.id : '') || ''
    await this.holdMeetCall(at, as, video, async () => url)
  }

  /** Calls in a Google Chat conversation: joins the call or huddle going on there, or starts one and says so in it. */
  async startGoogleChatHuddle(bufferId: string, video = false): Promise<void> {
    const accountId = this.state.buffers.find((b) => b.id === bufferId)?.accountId
    if (!accountId?.startsWith('googlechat:')) return
    await this.holdMeetCall(bufferId, accountId, video, async () => {
      const r = await window.moho.rpc<{ huddle?: GoogleChatHuddle }>('googlechat', { action: 'startHuddle', accountId, bufferId })
      if (!r.huddle?.meetingUrl) throw new Error('Google Chat did not say where the call is')
      this.set({ googleChatHuddles: { ...this.state.googleChatHuddles, [bufferId]: r.huddle } })
      return r.huddle.meetingUrl
    })
  }

  /** Joins the call or huddle going on in a Google Chat conversation. */
  async joinGoogleChatHuddle(bufferId: string, video = false): Promise<void> {
    const accountId = this.state.buffers.find((b) => b.id === bufferId)?.accountId
    if (!accountId?.startsWith('googlechat:')) return
    await this.holdMeetCall(bufferId, accountId, video, async () => {
      const r = await window.moho.rpc<{ url?: string }>('googlechat', { action: 'joinHuddle', accountId, bufferId })
      if (!r.url) throw new Error('that call is over')
      return r.url
    })
  }

  /** Lets somebody into the Google Meet call who asks to be, or turns them away. */
  answerMeetKnock(id: string, letIn: boolean): void {
    if (this.stoatCall?.sfu instanceof GoogleMeetCall) this.stoatCall.sfu.admit(id, letIn)
  }

  /** Dismisses an active Google Chat Huddle banner for this conversation. */
  async dismissGoogleChatHuddle(bufferId: string): Promise<void> {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    if (!buffer || !buffer.accountId.startsWith('googlechat:')) return
    const next = { ...this.state.googleChatHuddles }
    delete next[bufferId]
    this.set({ googleChatHuddles: next })
    try {
      await window.moho.rpc('googlechat', { action: 'dismissHuddle', accountId: buffer.accountId, bufferId })
    } catch {
      // Local banner is already dismissed.
    }
  }

  /** Whether a conversation's calls are held on a media server the window joins. */
  private onMediaServer(bufferId: string): boolean {
    const account = this.state.buffers.find((b) => b.id === bufferId)?.accountId ?? ''
    return account.startsWith('stoat:') || account.startsWith('fluxer:') || account.startsWith('mattermost:') || account.startsWith('googlechat:') || account.startsWith('slack:')
  }

  /** Tells Fluxer the camera and screen as they are, so the others' apps show them (the daemon adds the voice buttons). */
  private sayFluxerVoice(): void {
    const call = this.state.activeCall
    if (!call || !call.bufferId.startsWith('fluxer:')) return
    void window.moho.rpc('fluxerVoiceState', { bufferId: call.bufferId, camera: !!call.cameraOn, screen: !!call.sharingScreen }).catch(() => {})
  }

  /** Somebody's name in a Stoat, Mattermost, or Google Meet call. */
  private stoatCallName(bufferId: string, userId: string): string {
    const telegram = this.stoatCall?.sfu
    if (telegram instanceof TelegramCall || telegram instanceof TelegramVoice) return telegram.nameFor(userId) ?? 'Somebody'
    if (this.stoatCall?.sfu instanceof GoogleMeetCall) {
      return this.stoatCall.sfu.nameFor(userId)
    }
    return this.state.stoatVoice[bufferId]?.find((m) => m.userId === userId)?.name ?? this.matrixDisplayName(bufferId, userId)
  }

  hangUpMatrixCall(): void {
    if (this.stoatCall?.sfu instanceof TelegramCall) {
      const { accountId, callId } = this.stoatCall.sfu
      this.dropTelegramCall(callId)
      void window.moho.rpc('telegramCall', { op: 'hangup', accountId, callId }).catch(() => {})
      return
    }
    if (this.stoatCall) {
      const call = this.stoatCall
      this.leftMeetCall()
      this.stoatCall = null
      void call.sfu.leave().catch(() => {})
      // Fluxer keeps the voice connection until it is told it is over.
      if (call.bufferId.startsWith('fluxer:')) void window.moho.rpc('leaveFluxerCall', { bufferId: call.bufferId }).catch(() => {})
      this.levels.dispose()
      this.set({ activeCall: null })
      return
    }
    // A Telegram call given up on while Telegram was still being asked to place it.
    if (this.state.activeCall?.accountId.startsWith('telegram:')) {
      this.set({ activeCall: null })
      return
    }
    // Whichever kind is up: leaving a room's call withdraws the membership
    // that says this end is in it, as well as hanging up on everybody.
    if (this.matrixCalls.currentGroup) {
      this.matrixCalls.leaveGroup()
      this.set({ activeCall: null })
      return
    }
    this.matrixCalls.end()
  }

  /** Whether the call is one people can react and have captions in (a Slack huddle). */
  get callTalks(): boolean {
    return this.stoatCall?.sfu instanceof SlackHuddle
  }

  /** Reacts in the call, by the emoji's name at Slack. */
  reactInCall(emoji: string): void {
    const call = this.stoatCall
    if (!(call?.sfu instanceof SlackHuddle)) return
    call.sfu.react(emoji)
    void this.showReaction(call.bufferId, 'You', emoji)
  }

  private async showReaction(bufferId: string, name: string, emoji: string): Promise<void> {
    const shown = await window.moho.rpc<{ shown: string }>('slack', { action: 'emoji', bufferId, name: emoji }).then((r) => r.shown, () => `:${emoji}:`)
    const one = { key: Date.now() + Math.random(), name, emoji: shown }
    this.set({ callReactions: [...this.state.callReactions, one].slice(-6) })
    setTimeout(() => this.set({ callReactions: this.state.callReactions.filter((r) => r !== one) }), 5000)
  }

  async toggleCallCaptions(): Promise<void> {
    const call = this.stoatCall
    if (!(call?.sfu instanceof SlackHuddle)) return
    const on = !this.state.callCaptionsOn
    await call.sfu
      .setCaptions(on)
      .then(() => this.set({ callCaptionsOn: on, ...(on ? {} : { callCaptions: [] }) }))
      .catch((e: Error) => this.toast('error', `Captions: ${e.message}`))
  }

  /**
   * Joins the call in this room, starting one if nobody is in it.
   *
   * Joining is starting: publishing this end's membership is what makes a
   * call exist, and the difference is only whether anybody was there first.
   */
  async joinMatrixGroupCall(bufferId: string, video: boolean): Promise<void> {
    const account = this.accountFor(bufferId)
    if (!account) return
    // The stage goes up before the joining rather than after it: connecting
    // to a media server takes a moment, and a window that shows nothing for
    // that moment looks like a button that did nothing. Set first so the
    // phases the call reports afterwards land on top of it rather than
    // underneath - reporting "connected" and then overwriting it with
    // "connecting" was exactly the bug this shape avoids.
    this.set({
      callMinimized: false,
      activeCall: {
        accountId: account.id,
        bufferId,
        phase: 'connecting',
        video,
        muted: false,
        sharingScreen: false,
        // Joined with video means the camera is already on; joined without
        // means it is off until somebody asks for it.
        cameraOn: video,
        onServer: true
      }
    })
    await this.matrixCalls.joinGroup(account.id, bufferId, video)
    if (!this.matrixCalls.currentGroup) this.set({ activeCall: null })
  }

  /**
   * Puts the screen picker on screen and waits for a choice.
   *
   * A promise held here because the choosing is a component's job and the
   * sharing is this one's - the alternative is the picker knowing how to
   * start a screen share, which would put a call's mechanics in a dialog.
   */
  private screenChoice: ((source: { id: string; name: string } | null) => void) | null = null

  private askForScreenSource(
    sources: { id: string; name: string; thumbnail: string }[]
  ): Promise<{ id: string; name: string } | null> {
    // A picker still open from an earlier request is answered "nothing"
    // rather than left waiting for ever behind this one.
    this.screenChoice?.(null)
    return new Promise((resolve) => {
      this.screenChoice = resolve
      this.set({ screenSources: sources })
    })
  }

  /**
   * Opens a screen to share, or returns null if the person backed out.
   *
   * The same everywhere: Matrix, Matrix on a media server, and Discord all
   * come through here, on every desktop. Who chooses the screen - moho's own
   * picker or the desktop's - is the main process's business, answered inside
   * this one request (see main/screenshare.ts), so nothing here knows or asks
   * which desktop it is on.
   *
   * A stream coming back is not a screen being shared. Through the Wayland
   * portal it comes back live before the portal's window has been answered,
   * and stays live and empty for ever if that window is closed. So this waits
   * for a first frame, and only then is the share real; a choice never made
   * ends as a quiet "no" rather than as a share announced to a room and
   * showing nothing.
   */
  private async openScreen(): Promise<MediaStream | null> {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
    } catch (e) {
      // Backing out of a picker is an answer, not a fault.
      if ((e as Error).name === 'NotAllowedError' || (e as Error).name === 'AbortError') return null
      throw e
    }
    if (await firstFrame(stream, SCREEN_CHOICE_MS)) return stream
    for (const track of stream.getTracks()) track.stop()
    this.toast('info', 'No screen was shared')
    return null
  }

  /** The picker answering, with a source or with nothing. */
  chooseScreenSource(source: { id: string; name: string } | null): void {
    const resolve = this.screenChoice
    this.screenChoice = null
    this.set({ screenSources: null })
    resolve?.(source)
  }

  /**
   * Everybody in the call, one entry per tile.
   *
   * A list rather than "ours and theirs", because a call is not always two
   * people: a 1:1 Matrix call is the two below, and a group call - when there
   * is one - is the same list, longer. The view draws whatever it is given
   * and does not need to learn anything new to draw five.
   */
  /** Somebody's name in a room, or their id where the roster has not said. */
  private matrixDisplayName(bufferId: string, userId: string): string {
    const roster = this.state.presenceByBuffer[bufferId] ?? []
    return roster.find((m) => m.userId === userId)?.nick ?? userId
  }

  callTiles(): CallTile[] {
    // A call on a Stoat server: this end and everybody the media server sends.
    const stoat = this.stoatCall
    if (stoat) {
      this.levels.watch('self', stoat.sfu.local)
      const tiles: CallTile[] = [
        {
          id: 'self',
          label: this.ownNameIn(stoat.bufferId) || 'You',
          stream: stoat.sfu.local,
          hasVideo: !!stoat.sfu.local?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted),
          self: true,
          muted: !!this.state.activeCall?.muted,
          speaking: !this.state.activeCall?.muted && this.levels.speaking('self')
        }
      ]
      for (const person of stoat.people) {
        if (person.speaking === undefined && !person.soundOnly) this.levels.watch(person.key, person.stream)
        tiles.push({
          id: person.key,
          userId: person.userId,
          label: this.stoatCallName(stoat.bufferId, person.userId),
          stream: person.stream,
          hasVideo: person.hasVideo,
          muted: person.muted,
          soundOnly: person.soundOnly,
          speaking: person.speaking ?? this.levels.speaking(person.key)
        })
      }
      return tiles
    }
    // A call between everybody in a room: one tile for this end and one per
    // person answered, which is what the fitted grid was built for.
    const group = this.matrixCalls.currentGroup
    if (group) {
      // This end's own capture, which exists whether or not anybody has
      // answered yet - it is opened once for the whole call rather than per
      // connection.
      const ours = group.local
      this.levels.watch('self', ours)
      const tiles: CallTile[] = [
        {
          id: 'self',
          label: this.ownNameIn(group.bufferId) || 'You',
          stream: ours,
          hasVideo: !!ours?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted),
          self: true,
          muted: !!this.state.activeCall?.muted,
          speaking: !this.state.activeCall?.muted && this.levels.speaking('self')
        }
      ]
      // On a media server, everybody arrives from the server rather than from
      // a connection of their own - the same tiles either way.
      for (const person of group.sfuPeople) {
        this.levels.watch(person.key, person.stream)
        tiles.push({
          id: person.key,
          label: this.matrixDisplayName(group.bufferId, person.userId),
          stream: person.stream,
          hasVideo: person.hasVideo,
          speaking: this.levels.speaking(person.key)
        })
      }
      for (const peer of group.peers.values()) {
        this.levels.watch(peer.key, peer.remote)
        // Only once there is something to show: a tile for somebody who has
        // not answered yet is a picture of nobody.
        if (!peer.remote) continue
        tiles.push({
          id: peer.key,
          label: this.matrixDisplayName(group.bufferId, peer.userId),
          stream: peer.remote,
          hasVideo: peer.remote.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted),
          speaking: this.levels.speaking(peer.key)
        })
      }
      return tiles
    }

    const call = this.matrixCalls.current
    if (!call) {
      this.levels.dispose()
      return []
    }
    const active = this.state.activeCall
    const live = (stream: MediaStream | null): boolean =>
      !!stream?.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted)
    const ours = call.call.stream
    const theirs = call.remote
    const them = this.state.buffers.find((b) => b.id === call.bufferId)?.name
    // Who is talking, measured here because the audio is here - the daemon
    // does this for a Discord call because it holds that connection.
    this.levels.watch('self', call.call.localAudio)
    this.levels.watch('them', theirs)
    const tiles: CallTile[] = [
      {
        id: 'self',
        label: this.ownNameIn(call.bufferId) || 'You',
        stream: ours,
        hasVideo: live(ours),
        self: true,
        muted: !!active?.muted,
        // A muted microphone is not a quiet one, and lighting it up would be
        // telling somebody they are being heard when they are not.
        speaking: !active?.muted && this.levels.speaking('self')
      }
    ]
    // Only once there is somebody there: a tile for a person who has not
    // answered is a picture of nobody.
    if (theirs) {
      tiles.push({
        id: 'them',
        label: them ? bufferDisplayName(them) : 'Them',
        stream: theirs,
        hasVideo: live(theirs),
        speaking: this.levels.speaking('them')
      })
    }
    return tiles
  }

  toggleCallMute(): void {
    if (!this.state.activeCall) return
    // Three kinds of call reach this button and the button does not care:
    // one to one, a mesh in a room, and a room call held on a media server.
    if (this.stoatCall) {
      // The same mute as the footer's: one microphone, one button state, and the daemon tells Fluxer.
      const { micMuted, deafened } = this.state.voicePrefs
      void this.setVoiceMuted(deafened ? { micMuted: false, deafened: false } : { micMuted: !micMuted })
      return
    }
    const group = this.matrixCalls.currentGroup
    if (group?.sfu) {
      void group.sfu.toggleMute().then((muted) => {
        if (this.state.activeCall) this.set({ activeCall: { ...this.state.activeCall, muted } })
      })
      return
    }
    if (group) {
      // Every leg carries the same capture, so muting it mutes all of them.
      const track = group.local?.getAudioTracks()[0]
      if (!track) return
      track.enabled = !track.enabled
      this.set({ activeCall: { ...this.state.activeCall, muted: !track.enabled } })
      return
    }
    const call = this.matrixCalls.current
    if (!call) return
    const muted = call.call.toggleMute()
    this.set({ activeCall: { ...this.state.activeCall, muted } })
  }

  /**
   * Turns the camera on, or off, in a call already running.
   *
   * One gesture for all three shapes of call - a media server, a mesh between
   * several people, a single connection between two - because the button
   * asking for it is one button and the person pressing it is asking one
   * thing. Which of the three this is belongs to the call, not to the
   * control.
   */
  async toggleCamera(): Promise<void> {
    if (!this.state.activeCall) return
    if (this.stoatCall) {
      const on = await this.stoatCall.sfu.toggleCamera().catch((e: Error) => {
        this.toast('error', `Couldn't turn the camera on: ${e.message}`)
        return false
      })
      if (this.state.activeCall) this.set({ activeCall: { ...this.state.activeCall, cameraOn: on } })
      this.sayFluxerVoice()
      return
    }
    const want = !this.matrixCalls.cameraOn
    const on = await this.matrixCalls.setCamera(want).catch((e: Error) => {
      // The usual failure is a machine with no camera, or one already taken
      // by something else. Both are worth a sentence: a button that appears
      // to do nothing is the worse outcome.
      this.toast('error', `Couldn't turn the camera on: ${e.message}`)
      return false
    })
    this.set({ activeCall: { ...this.state.activeCall, cameraOn: on } })
  }

  /**
   * Shares a screen or a window into the call.
   *
   * Opened by `openScreen`, which is where every share on every desktop
   * starts.
   */
  async toggleScreenShare(quality?: VideoQuality): Promise<void> {
    // A Discord call is not a Matrix one and has no activeCall behind it -
    // its audio lives in the daemon - so it is answered first and on its own
    // terms. The gesture and the button are the same either way, which is
    // the whole point of asking here rather than in two places.
    // A DM's call has a conversation and a guild's voice channel does not;
    // either can be shared into, named by its account where there is none.
    const discord = this.state.voiceSessions.find((s) => s.accountId.startsWith('discord:'))
    if (discord && !this.state.activeCall) {
      await this.toggleDiscordScreenShare(discord.accountId, discord.bufferId, quality)
      return
    }
    if (!this.state.activeCall) return
    // On a media server the screen is opened here, exactly as for the other
    // two, and handed to LiveKit to publish.
    const group = this.matrixCalls.currentGroup
    const serverCall = this.stoatCall?.sfu ?? group?.sfu
    if (serverCall) {
      const sfu = serverCall
      try {
        let sharing: boolean
        if (sfu.sharingScreen) {
          sharing = await sfu.setScreen(null)
        } else {
          const stream = await this.openScreen()
          if (!stream) return
          sharing = await sfu.setScreen(stream)
        }
        if (this.state.activeCall) this.set({ activeCall: { ...this.state.activeCall, sharingScreen: sharing } })
        this.sayFluxerVoice()
      } catch (e) {
        this.toast('error', `Couldn't share the screen: ${(e as Error).message}`)
      }
      return
    }
    const call = this.matrixCalls.current
    if (!call) return
    try {
      if (call.call.sharingScreen) {
        await call.call.shareScreen()
        this.set({ activeCall: { ...this.state.activeCall, sharingScreen: false } })
        return
      }
      const stream = await this.openScreen()
      if (!stream) return
      await call.call.shareScreen(stream)
      this.set({ activeCall: { ...this.state.activeCall, sharingScreen: true } })
    } catch (e) {
      this.toast('error', `Couldn't share the screen: ${(e as Error).message}`)
    }
  }

  /**
   * Sharing a screen into a Discord call.
   *
   * Three parts in three places, which is what the protocol forces: the
   * gateway is asked for a stream, the daemon opens the connection Discord
   * answers with, and this window encodes the picture - because Chromium has
   * the encoders and the daemon has none. The same division the Matrix calls
   * draw from the other side, where the browser holds the whole call because
   * WebRTC is the browser's.
   */
  async toggleDiscordScreenShare(
    accountId: string,
    bufferId: string | undefined,
    quality: VideoQuality = DEFAULT_QUALITY
  ): Promise<void> {
    // A DM's call is named by its conversation; a guild's voice channel has
    // none, and is named by the account in it.
    const where = bufferId ? { bufferId } : { accountId }
    if (this.discordShare) {
      const was = this.state.discordSharing
      this.discordShare.stop()
      this.discordShare = null
      this.set({ discordSharing: null, discordShareStream: null })
      await window.moho.rpc('stopDiscordScreenShare', this.discordShareWhere ?? where).catch(() => {})
      // One screen, one stream: pressing share in another account's call
      // moves it there rather than only stopping it.
      if (was === accountId) return
    }
    this.discordShareWhere = where

    try {
      // The screen first, then Discord. The person chooses while the click
      // that asked is still fresh - a browser will not open a capture for a
      // gesture spent on a twenty-second wait for a server - and a share
      // they back out of never costs a stream connection.
      const stream = await this.openScreen()
      if (!stream) return

      // Worked out from the capture, now that there is one: the width
      // follows the screen's own shape, and the daemon tells viewers exactly
      // what the encoder below will send.
      const settings = encodeSettings(stream.getVideoTracks()[0]?.getSettings() ?? {}, quality)
      await window.moho.rpc('startDiscordScreenShare', { ...where, ...settings })
      this.toast('info', 'Setting up the stream…')

      // The connection is opened by the daemon when Discord answers, which
      // is a round trip away. Waited for rather than assumed: a capture
      // opened against a connection that never arrived is a camera light on
      // for nothing.
      const ready = await this.waitForDiscordStream(accountId)
      if (!ready.ready) {
        // The server's own refusal where there is one. "Discord never
        // opened the stream" is true and useless; a token it would not take
        // or a server it could not find is a sentence somebody can act on.
        this.toast('error', ready.error ? `Couldn’t open the stream: ${ready.error}` : 'Discord never opened the stream')
        await window.moho.rpc('stopDiscordScreenShare', where).catch(() => {})
        // A capture already open has nobody to send it to.
        for (const track of stream.getTracks()) track.stop()
        return
      }

      this.discordShare = await shareScreen(accountId, stream, settings, (message) => {
        this.toast('error', message)
        this.discordShare = null
        this.set({ discordSharing: null, discordShareStream: null })
        void window.moho.rpc('stopDiscordScreenShare', where).catch(() => {})
      })
      this.set({ discordSharing: accountId, discordShareStream: stream })
    } catch (e) {
      this.toast('error', `Couldn't share the screen: ${(e as Error).message}`)
      await window.moho.rpc('stopDiscordScreenShare', where).catch(() => {})
    }
  }

  /**
   * Turns this end's camera on or off in a Discord call.
   *
   * The camera is opened first, so a machine without one is told so before
   * anybody in the call sees a tile appear. Then the daemon tells Discord a
   * picture is coming, and only once the call's encryption group can be
   * encrypted for does the encoder start - a frame before that is one nobody
   * can read.
   */
  async toggleDiscordCamera(accountId: string): Promise<void> {
    const current = this.state.discordCamera
    if (current) {
      this.stopDiscordCamera(current.accountId)
      // One camera, one call: pressing it in a second account's call moves
      // it there rather than only turning it off.
      if (current.accountId === accountId) return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: false
      })
    } catch (e) {
      this.toast('error', `Couldn't turn the camera on: ${(e as Error).message}`)
      return
    }
    // Discord's own client sends a camera at 720p30 whatever the account.
    const settings = encodeSettings(stream.getVideoTracks()[0]?.getSettings() ?? {}, DEFAULT_QUALITY)
    const giveUp = (message: string): void => {
      for (const track of stream.getTracks()) track.stop()
      this.toast('error', message)
      void window.moho.rpc('setDiscordCamera', { accountId, on: false }).catch(() => {})
    }
    try {
      await window.moho.rpc('setDiscordCamera', { accountId, on: true, ...settings })
      let ready = false
      for (let i = 0; i < 50 && !ready; i++) {
        ready = await window.moho
          .rpc<{ ready: boolean }>('discordCameraReady', { accountId })
          .then((r) => r.ready)
          .catch(() => false)
        if (!ready) await new Promise((r) => setTimeout(r, 200))
      }
      if (!ready) {
        giveUp("Couldn't turn the camera on: the call's encryption never got ready")
        return
      }
      this.discordCameraSend = await sendCamera(accountId, stream, settings, (message) => {
        this.discordCameraSend = null
        this.set({ discordCamera: null })
        giveUp(message)
      })
      this.set({ discordCamera: { accountId, stream } })
    } catch (e) {
      giveUp(`Couldn't turn the camera on: ${(e as Error).message}`)
    }
  }

  /** Turns the Discord camera off, if it is on. */
  private stopDiscordCamera(accountId?: string): void {
    const sending = this.discordCameraSend
    this.discordCameraSend = null
    sending?.stop()
    const camera = this.state.discordCamera
    if (camera) for (const track of camera.stream.getTracks()) track.stop()
    if (camera || sending) this.set({ discordCamera: null })
    const whose = accountId ?? camera?.accountId
    if (whose) void window.moho.rpc('setDiscordCamera', { accountId: whose, on: false }).catch(() => {})
  }

  /** Waits for the daemon to say the stream connection is up. */
  private async waitForDiscordStream(
    accountId: string
  ): Promise<{ ready: boolean; error?: string }> {
    let lastError: string | undefined
    // Twenty seconds. The wait is not just a round trip: Discord requires
    // its end-to-end encryption on a stream, and the group has to form -
    // key package up, external sender down, proposals answered with a commit
    // - before a picture encrypted for it would mean anything to anybody.
    for (let i = 0; i < 100; i++) {
      const answer = await window.moho
        .rpc<{ ready: boolean; error?: string }>('discordScreenShareReady', { accountId })
        .catch(() => ({ ready: false, error: undefined }))
      if (answer.ready) return { ready: true }
      // Kept as it goes past: the daemon hands the reason over once, and the
      // poll that sees it is not the one that gives up.
      if (answer.error) lastError = answer.error
      await new Promise((r) => setTimeout(r, 200))
    }
    return { ready: false, error: lastError }
  }

  /** Follows a Kick channel, or stops. The header reads the answer back. */
  setFollowing(bufferId: string, follow: boolean): void {
    void window.moho
      .rpc('setKickFollowing', { bufferId, follow })
      .catch((e: Error) => this.toast('error', e.message))
  }

  private handleEvent(frame: NobilisEvent): void {
    const { event, data } = frame
    switch (event) {
      // Settings emptied the stored history. What the window holds is now a
      // copy of nothing, so it goes, and the conversation on screen asks the
      // daemon again - which, for a service that keeps its own history, is
      // where that history starts coming back.
      case 'historyCleared':
        this.set({ messagesByBuffer: {}, loadedBuffers: {} })
        if (this.state.activeBufferId) void this.loadBacklog(this.state.activeBufferId)
        break
      case 'message':
        // An echo of our own send resolves the optimistic row in place; only
        // an unmatched message is a genuinely new one to append.
        if (!data.isOwn || !this.reconcileOwnEcho(data)) this.appendMessage(data.bufferId, data)
        break

      // One end of a Matrix call: an offer, an answer, the network paths, or
      // a hangup. The media is this window's; the daemon only carries these.
      case 'matrixCall':
        this.matrixCalls.handle(data as unknown as MatrixCallEvent)
        break

      // Steam's voice: the server telling this window's WebRTC session what is
      // happening. The media is the window's; see lib/steamvoice.ts.
      case 'steamVoice':
        this.steamVoice.handle(data as never)
        break
      case 'telegramVoice':
        this.telegramVoice.handle(data as never)
        // A voice chat starting or ending where nobody here is in one: the header's button reads it again.
        if ((data as { kind?: string }).kind === 'call') this.set({ telegramVoiceCalls: { ...this.state.telegramVoiceCalls, [String((data as { data: { bufferId?: string } }).data.bufferId ?? '')]: !!(data as { data: { active?: boolean } }).data.active } })
        break
      case 'telegramCall':
        this.telegramCallEvent(data as never)
        break
      // Removed from a Steam group by somebody else.
      case 'steamGroupRemoved':
        this.toast('error', `You were ${data.how} ${data.name}`)
        break
      case 'steamVoiceRooms':
        this.set({ steamVoiceRooms: { ...this.state.steamVoiceRooms, [`${data.accountId}|${data.groupId}`]: data.rooms as SteamVoiceRoom[] } })
        break

      // Friends, and requests either way, as they change. Discord announces
      // these rather than expecting a client to poll - which is what makes a
      // request that arrives while the panel is open appear in it.
      case 'discordFriends':
        this.set({
          discordFriends: {
            ...this.state.discordFriends,
            [data.accountId as string]: (data.friends as DiscordFriend[]) || []
          }
        })
        break

      // Buttons and menus, which arrive a moment after the message they are
      // on: the row has to exist before they can be written onto it.
      case 'messageDelivery':
        this.mapMessage(data.bufferId as string, data.messageId as string, (m) => ({
          ...m,
          delivery: data.delivery as ChatMessage['delivery']
        }))
        break

      case 'messageComponents':
        this.mapMessage(data.bufferId as string, data.messageId as string, (m) => ({
          ...m,
          components: data.components as ChatMessage['components']
        }))
        break

      // Who wrote a forwarded message, once the daemon has read the original:
      // the row above it says "Forwarded" until then, since Discord sends a
      // forward without an author.
      case 'messageReplyRenamed': {
        this.mapMessage(data.bufferId, data.id, (m) =>
          m.replyTo ? { ...m, replyTo: { ...m.replyTo, from: data.from, ...(data.body ? { body: data.body } : {}) } } : m
        )
        break
      }

      case 'messageUpdated':
        // `edited` comes from the event rather than being hardcoded true: a
        // backend-internal body rewrite (Sneedchat swapping in a Tor-fetched
        // local copy of an attachment) reuses this event with edited:false and
        // must not show the "(edited)" label. OR'd with the current value so a
        // genuine earlier edit isn't clobbered by a later silent rewrite.
        this.mapMessage(data.bufferId, data.id, (m) => ({
          ...m,
          // A thumbnail landing or links being re-signed carries attachments
          // only - no body, no embeds - so those must not be blanked out.
          body: data.body ?? m.body,
          // The styled text is drawn in place of the plain: an edit that brings new words takes the old styles with it,
          // or the message went on showing what it said before.
          html: data.html !== undefined ? (data.html ?? undefined) : data.body !== undefined && data.body !== m.body ? undefined : m.html,
          edited: m.edited || !!data.edited,
          editedTs: data.editedTs ?? m.editedTs,
          embeds: data.embeds ?? m.embeds ?? [],
          attachments: data.attachments ?? m.attachments
        }))
        break

      case 'messageDeleted':
        this.setMessages(
          data.bufferId,
          (this.state.messagesByBuffer[data.bufferId] || []).filter((m) => m.id !== data.id)
        )
        break

      // Kept rather than removed: the daemon says the service took it down and
      // leaves the words, and what that looks like is the window's to decide.
      // Kick says the balance changed: the five-minute earn, a bet, a reward.
      case 'kickPoints':
        this.set({ kickPointsByBuffer: { ...this.state.kickPointsByBuffer, [data.bufferId]: data.points } })
        break

      case 'messageModerated':
        this.mapMessage(data.bufferId, data.id, (m) => ({ ...m, moderated: data.moderated ?? {} }))
        break

      // Accounts came or went without this window asking.
      case 'accountsChanged':
        void Promise.all([this.refreshAccounts(), this.refreshBuffers(), this.refreshGroups()])
        break

      case 'slackWorkspace': {
        const w = data as unknown as SlackWorkspace
        this.set({ slackWorkspaces: { ...this.state.slackWorkspaces, [w.accountId]: w } })
        break
      }

      case 'slackSaved': {
        const d = data as unknown as { accountId: string; ids: string[] }
        this.set({ slackSaved: { ...this.state.slackSaved, [d.accountId]: d.ids } })
        break
      }

      case 'mattermostSaved': {
        const d = data as unknown as { accountId: string; ids: string[] }
        this.set({ mattermostSaved: { ...this.state.mattermostSaved, [d.accountId]: d.ids } })
        break
      }

      case 'mattermostServer': {
        const d = data as unknown as MattermostServer & { accountId: string }
        this.set({ mattermostServers: { ...this.state.mattermostServers, [d.accountId]: d } })
        break
      }

      case 'threadCount': {
        const d = data as unknown as { bufferId: string; id: string; count: number }
        const mine = this.state.threadCounts[d.bufferId] ?? {}
        if (mine[d.id] === d.count) break
        this.set({ threadCounts: { ...this.state.threadCounts, [d.bufferId]: { ...mine, [d.id]: d.count } } })
        break
      }

      case 'reactionsChanged':
        this.mapMessage(data.bufferId, data.id, (m) => ({ ...m, reactions: data.reactions }))
        break

      case 'bufferListChange':
        this.handleBufferListChange(data)
        break

      // A conversation renamed by its service: the one open goes with it.
      case 'bufferRenamed': {
        const from = data.from as string
        const to = data.to as string
        if (from && to && this.state.activeBufferId === from) {
          void this.refreshBuffers().then(() => this.selectBuffer(to))
        }
        break
      }

      // Somebody is writing. Discord names one person per event and Matrix
      // sends the whole set, including an empty one to say everybody
      // stopped - so a list replaces, and a single nick is merged in.
      // Somebody joined or left a room's call. Both the offer of a call to
      // join and, while in one, the signal to meet whoever just arrived.
      // A bot answering a slash command with a form to fill in.
      // A guild's calendar changed: the count for its events row.
      case 'discordEvents': {
        const d = data as unknown as { accountId: string; guildId: string; count: number; live?: LiveDiscordEvent[] }
        this.noteEvents(d.accountId, d.guildId, d.count, d.live ?? [])
        break
      }

      case 'discordModal': {
        this.set({ discordModal: data as unknown as DiscordModal })
        break
      }

      // Somebody's media key, for a call whose frames the server cannot read.
      case 'matrixCallKey': {
        void this.matrixCalls.takeKey(data.userId, data.deviceId, data.key, data.index ?? 0)
        break
      }

      case 'matrixCallMembers': {
        const members = (data.members ?? []) as CallMember[]
        this.set({ callMembers: { ...this.state.callMembers, [data.bufferId]: members } })
        void this.matrixCalls.meet(members)
        break
      }

      case 'typing': {
        const until = Date.now() + (data.expiresInMs ?? 10000)
        const current = this.state.typingByBuffer[data.bufferId]
        const nicks: string[] = data.nicks
          ? data.nicks
          : Array.from(new Set([...(current && current.until > Date.now() ? current.nicks : []), data.nick]))
        this.set({
          typingByBuffer: { ...this.state.typingByBuffer, [data.bufferId]: { nicks, until } }
        })
        break
      }

      // Where everybody else has read up to. A whole room's markers at
      // once, replacing what was there: see readersByBuffer.
      case 'readReceipts': {
        const byMessage: Record<string, MessageReader[]> = {}
        for (const reader of (data.readers ?? []) as (MessageReader & { messageId: string })[]) {
          const list = byMessage[reader.messageId] ?? (byMessage[reader.messageId] = [])
          list.push({ userId: reader.userId, nick: reader.nick, avatarUrl: reader.avatarUrl })
        }
        this.set({ readersByBuffer: { ...this.state.readersByBuffer, [data.bufferId]: byMessage } })
        break
      }

      // Read on another device. Discord echoes an ack to every session an
      // account has, including the one that sent it, so this settles our own
      // count as well as following somebody's phone.
      case 'bufferRead':
        this.set({
          buffers: this.state.buffers.map((b) =>
            // Reading a room is how a deliberate mark is taken off, so the
            // flag clears with the count. Anything else would need a second
            // gesture to undo the first, and nobody would find it.
            b.id === data.bufferId ? { ...b, unread: 0, highlight: false, mentions: 0, markedUnread: false } : b
          )
        })
        break

      // Read up to here in another client (IRC's shared read marker). What came after it stays unread.
      case 'readMarker':
        this.set({
          buffers: this.state.buffers.map((b) =>
            b.id === data.bufferId && typeof data.ts === 'number' && (b.lastActivityTs ?? 0) <= data.ts
              ? { ...b, unread: 0, highlight: false, mentions: 0, markedUnread: false }
              : b
          )
        })
        break

      // The page a Mattermost command answers with.
      case 'openUrl':
        if (typeof data.url === 'string' && data.url) void window.moho.openExternal(data.url)
        break

      // Somebody left this room unread, here or on another client.
      case 'markedUnread':
        this.set({
          buffers: this.state.buffers.map((b) =>
            b.id === data.bufferId ? { ...b, markedUnread: !!data.unread } : b
          )
        })
        break

      case 'bufferGroupChange':
        // A leave arrives as a removal rather than a new shape. Passing that
        // to the upsert would add a rail entry with no name and no service.
        if (data.removed) this.removeGroup(data.id as string)
        else this.upsertGroup(data as BufferGroup)
        break

      // The call itself came up or went away. Separate from membership
      // because these fire for our own connection, which is what decides
      // whether the connected panel is on screen at all.
      case 'discordVoiceConnected':
      case 'discordVoiceLeft':
      case 'discordVoiceError':
        void this.refreshVoiceSessions()
        break

      // Somebody's Go Live stream came up, changed or went away. The
      // daemon reports every one of them, this account's included; what is
      // kept is the key, because that is what asking to watch needs.
      case 'discordStream': {
        const d = data as { streamKey?: string; userId?: string; gone?: boolean }
        if (!d.streamKey || !d.userId) break
        const streams = { ...this.state.discordStreams }
        if (d.gone) delete streams[d.userId]
        else streams[d.userId] = d.streamKey
        this.set({ discordStreams: streams })
        // A stream that ends while being watched leaves a decoder pointed at
        // nothing and a frozen last frame on screen, which reads as a stalled
        // connection rather than as somebody having stopped.
        if (d.gone) {
          for (const w of Object.values(this.state.discordWatching)) {
            if (w.streamKey === d.streamKey) void this.stopWatchingDiscordStream(w.accountId, w.userId)
          }
        }
        break
      }

      // Somebody's camera in a Discord call. The frames themselves are the
      // tile's business (see watchCamera); here only whether there is one.
      case 'discordCameraFrame': {
        const d = data as { accountId?: string; userId?: string; ended?: boolean }
        if (!d.accountId || !d.userId) break
        // Decoded here, from the first frame, for whichever tiles show it.
        feedFrame(cameraKey(d.accountId, d.userId), data as never)
        const key = `${d.accountId}|${d.userId}`
        const on = !!this.state.discordCameras[key]
        if (d.ended && on) {
          const cameras = { ...this.state.discordCameras }
          delete cameras[key]
          this.set({ discordCameras: cameras })
        } else if (!d.ended && !on) {
          this.set({ discordCameras: { ...this.state.discordCameras, [key]: true } })
        }
        break
      }

      // A Go Live stream being watched: decoded here for the tile to draw.
      case 'discordStreamFrame': {
        const d = data as { accountId?: string; streamKey?: string }
        if (d.accountId && d.streamKey) feedFrame(feedStreamKey(d.accountId, d.streamKey), data as never)
        break
      }

      // How far an attachment's upload has got. Matched to the row by the
      // id the send named, so a second message sent while the first is
      // still uploading updates its own row rather than the newest one.
      case 'uploadProgress': {
        const d = data as {
          uploadId?: string
          phase?: string
          bytes?: number
          host?: string
          sent?: number
          total?: number
        }
        if (!d.uploadId) break
        for (const [clientId, info] of this.pendingSends) {
          if (info.uploadId !== d.uploadId) continue
          // A progress event that arrives after the send has come back would
          // otherwise put the spinner back on a finished row and leave it
          // there, since nothing is coming to clear it a second time.
          if (!info.inFlight) break
          if (d.phase === 'done') {
            this.clearUploadState(clientId)
          } else {
            this.mapMessage(info.bufferId, clientId, (m) => ({
              ...m,
              upload: {
                phase: (d.phase as 'preparing' | 'sending' | 'waiting') ?? 'sending',
                bytes: d.bytes ?? 0,
                host: d.host ?? '',
                // The first phase sets the clock; later ones keep it, so the
                // elapsed time on screen is the upload's age rather than the
                // current phase's.
                since: m.upload?.since ?? Date.now(),
                files: m.upload?.files,
                // What has been counted, where the upload counts: kept across
                // the phases, and full once everything has gone, so the ring
                // does not empty again while the host thinks.
                total: d.total ?? m.upload?.total,
                sent: d.phase === 'waiting' ? (m.upload?.total ?? d.bytes) : (d.sent ?? m.upload?.sent)
              }
            }))
          }
          break
        }
        break
      }

      // A conversation started or stopped ringing.
      case 'incomingCall':
        this.setRinging(data as IncomingCall)
        break

      case 'signalGroupCallReactions': {
        const now = Date.now()
        const fresh = ((data.reactions ?? []) as { demuxId: number; value: string }[]).map((r) => ({ ...r, at: now }))
        // Kept a few seconds: a reaction is a moment, not a record.
        this.set({ signalCallReactions: [...this.state.signalCallReactions.filter((r) => now - r.at < 4000), ...fresh] })
        setTimeout(() => this.set({ signalCallReactions: this.state.signalCallReactions.filter((r) => Date.now() - r.at < 4000) }), 4100)
        break
      }
      case 'signalGroupCall': {
        const call = data as unknown as SignalGroupCallState
        if (call.joinState === 'ended') {
          if (call.ended && call.ended !== 'You left the call') this.toast('info', `Group call: ${call.ended}`)
          this.set({ signalGroupCall: null })
        } else {
          this.set({ signalGroupCall: call })
        }
        break
      }

      // Somebody rang a group (update 0), or the ring ended: given up, taken or turned down on another device.
      case 'signalGroupRing': {
        const ring = data as unknown as SignalGroupRing & { update: number }
        const others = this.state.signalGroupRings.filter((r) => r.ringId !== ring.ringId)
        if (ring.update !== 0) {
          this.set({ signalGroupRings: others })
          break
        }
        void window.moho
          .rpc<{ bufferId: string | null }>('signalGroupCallBuffer', { accountId: ring.accountId, groupId: ring.groupId })
          .then((r) => this.set({ signalGroupRings: [...this.state.signalGroupRings.filter((x) => x.ringId !== ring.ringId), { ...ring, bufferId: r.bufferId }] }))
          .catch(() => {})
        break
      }

      // The Signal call RingRTC is on. Ended is said once, and the call let go.
      case 'signalCall': {
        const call = data as unknown as SignalCallState
        if (call.state === 'ended') {
          if (call.ended && call.ended !== 'You hung up') this.toast('info', `Signal call: ${call.ended}`)
          this.set({ signalCall: null })
          this.setRinging({ accountId: call.accountId, bufferId: call.bufferId ?? '', channelId: call.callId, ringing: false })
        } else {
          this.set({ signalCall: call })
        }
        break
      }

      // One event carries every state a transfer passes through, so the list
      // is updated in place rather than re-fetched on each step of a progress
      // bar that ticks several times a second.
      case 'dccTransfer': {
        const t = data as unknown as DccTransfer
        const rest = this.state.transfers.filter((x) => x.id !== t.id)
        this.set({ transfers: [t, ...rest] })
        break
      }

      // Taken out of the history, here or in another window.
      case 'transfersForgotten': {
        const gone = new Set((data as unknown as { ids: string[] }).ids)
        this.set({ transfers: this.state.transfers.filter((t) => !gone.has(t.id)) })
        break
      }

      // Somebody joined or left a voice channel in a guild we may be showing.
      case 'voiceMembershipChanged':
        if (data.guildId === this.state.voiceGuildId) {
          void this.refreshVoiceChannels(data.accountId, data.guildId)
        }
        void this.refreshVoiceSessions()
        break

      // The server said the message went nowhere. Recorded in the
      // conversation rather than as a toast: it belongs beside the message it
      // is about, and is still true when you scroll back to it tomorrow.
      case 'deliveryFailed':
        this.appendMessage(data.bufferId, {
          id: `notice-${++this.sendSeq}-${Date.now()}`,
          bufferId: data.bufferId,
          from: '',
          body: data.text,
          ts: Math.floor(Date.now() / 1000),
          isAction: false,
          isHighlight: false,
          kind: 'notice',
          isOwn: false
        })
        break

      // Another window, or the daemon itself, changed the audio state.
      case 'voicePrefsChanged':
        this.set({ voicePrefs: data as VoicePrefs })
        break

      // Somebody looked up. Shown as a card rather than as lines in the
      // buffer: it is an answer to a question, not part of the conversation.
      //
      // Ignored when it is not about whoever is on screen - two lookups in
      // quick succession would otherwise have the slower one win.
      // Steam says what groups an account has sorted its friends into, or that one changed.
      case 'steamFriendGroups': {
        this.set({ steamGroups: { ...this.state.steamGroups, [data.accountId as string]: (data.groups ?? []) as SteamGroup[] } })
        break
      }

      // Telegram says what folders an account has, or that they changed.
      // A Signal account's chat folders, drawn as Telegram's are.
      case 'signalFolders': {
        this.set({ telegramFolders: { ...this.state.telegramFolders, [data.accountId as string]: (data.folders ?? []) as TelegramFolder[] } })
        break
      }
      case 'signalProfile': {
        this.set({ signalProfiles: { ...this.state.signalProfiles, [data.accountId as string]: (data.profile ?? null) as SignalProfileOn | null } })
        break
      }
      case 'telegramFolders': {
        this.set({ telegramFolders: { ...this.state.telegramFolders, [data.accountId as string]: (data.folders ?? []) as TelegramFolder[] } })
        break
      }
      case 'discordGuildFolders': {
        this.set({ discordFolders: { ...this.state.discordFolders, [data.accountId as string]: (data.folders ?? []) as RailFolder[] } })
        break
      }
      case 'fluxerGuildFolders': {
        this.set({
          fluxerFolders: {
            ...this.state.fluxerFolders,
            [data.accountId as string]: (data.folders ?? []) as { id: string; name: string; colour?: string; members: string[] }[]
          }
        })
        break
      }

      case 'profile': {
        const answer = data as unknown as Profile
        const open = this.state.profile
        if (open && open.name.toLowerCase() !== answer.name.toLowerCase() && !answer.handle?.toLowerCase().includes(open.name.toLowerCase())) break
        this.set({ profile: answer })
        break
      }

      // A Steam account's friends have invited it to a group, or an invitation has been answered. They are
      // rooms to be offered, kept with the rest of them.
      case 'steamGroupInvites':
        this.set({ matrixInvites: { ...this.state.matrixInvites, [data.accountId as string]: (data.invites as MatrixInvite[]) || [] } })
        break

      case 'matrixInvites':
        this.set({
          matrixInvites: {
            ...this.state.matrixInvites,
            [data.accountId as string]: (data.invites as MatrixInvite[]) || []
          }
        })
        break

      // The daemon's name for it, because only Matrix has a list the server
      // pushes; the state it lands in is every service's.
      case 'matrixIgnored':
        this.set({
          ignoredByAccount: {
            ...this.state.ignoredByAccount,
            [data.accountId as string]: (data.users as string[]) || []
          }
        })
        break

      case 'matrixWidgets':
        this.set({
          matrixWidgets: {
            ...this.state.matrixWidgets,
            [data.bufferId as string]: (data.widgets as unknown[]) || []
          }
        })
        break

      case 'pinnedMessages':
        this.set({
          pinnedMessages: {
            ...this.state.pinnedMessages,
            [data.bufferId as string]: (data.pinned as string[]) || []
          }
        })
        // The pins changed under rows already read: read them again. Only when they did - the daemon says the pins
        // each time it is asked for them, and reading again on every telling would ask for ever.
        {
          const held = this.state.pinnedRows[data.bufferId as string]
          const now = (data.pinned as string[]) || []
          if (held && (held.length !== now.length || held.some((m) => !now.includes(m.id)))) void this.loadPins(data.bufferId as string).catch(() => {})
        }
        break

      case 'pinnedMessage': {
        const bufferId = data.bufferId as string
        const pinned = { ...this.state.pinnedByBuffer }
        // A cleared pin arrives as an event with no id rather than as no
        // event at all - the bar is on screen and has to be told to go.
        if (data.id) {
          pinned[bufferId] = {
            id: String(data.id),
            from: String(data.from ?? ''),
            body: String(data.body ?? '')
          }
        } else {
          delete pinned[bufferId]
        }
        this.set({ pinnedByBuffer: pinned })
        break
      }

      case 'pollCard': {
        const bufferId = data.bufferId as string
        const kind = (data.kind as string) || 'poll'
        const card = data.poll as unknown as LiveCard | null
        const polls = { ...this.state.livePolls }
        const slot = cardSlot(bufferId, kind)
        const had = polls[slot]
        if (!card) {
          // Taken down, not forgotten: the card holds the result until it is
          // folded away.
          if (had) polls[slot] = { ...had, closed: true }
        } else {
          polls[slot] = {
            ...card,
            bufferId,
            kind: kind as LiveCard['kind'],
            receivedAt: cardHeardAt(card)
          }
        }
        this.set({ livePolls: polls })
        break
      }

      case 'twitchPoints':
        this.set({ twitchPoints: { ...this.state.twitchPoints, [data.bufferId]: { points: data.points ?? null, name: data.name ?? null } } })
        break

      case 'sneedchatReactions': {
        // A connection was admitted: the site's reactions and each room's permissions are read now, so what was
        // asked before - an empty set, a room not joined yet - is asked again.
        this.set({ sneedchatReactions: [] })
        void this.ensureSneedchatReactions()
        const rooms = [...this.sneedchatPowersAsked]
        this.sneedchatPowersAsked.clear()
        for (const bufferId of rooms) this.ensureSneedchatPowers(bufferId)
        break
      }
      case 'sneedchatStream':
        // A moderator featured a stream, changed it or took it down - or the room was joined and says what it has.
        if (data.bufferId) this.set({ sneedchatStreams: { ...this.state.sneedchatStreams, [data.bufferId]: data.stream ?? null } })
        break
      case 'sneedchatSmilies':
        // The chat revised its emoticons: read the table again.
        this.smiliesFetched = false
        void this.fetchSmilies()
        break
      case 'twitchRights':
        this.set({ twitchRights: { ...this.state.twitchRights, [data.bufferId]: !!data.moderator } })
        break

      case 'kickStream': {
        const stream = data as unknown as KickStream
        this.set({ kickStreams: { ...this.state.kickStreams, [stream.bufferId]: stream } })
        break
      }

      case 'channelStateChange': {
        const bufferId = data.bufferId as string
        const nextState = data.state as ChannelState
        const error = data.error as string | undefined
        const priorChatEnd = data.priorChatEnd as PriorChatEnd | undefined
        if (!bufferId || !nextState) break
        this.set({
          buffers: this.state.buffers.map((b) =>
            b.id === bufferId
              ? { ...b, channelState: nextState, channelStateError: error, priorChatEnd }
              : b
          )
        })
        if (nextState === 'idle') {
          // Returning later after going idle should fill the gap again.
          this.twitchRecentAsked.delete(bufferId)
        } else if (nextState === 'connected') {
          const service = this.accountFor(bufferId)?.service
          if (service === 'twitch' && this.state.activeBufferId === bufferId) {
            void this.loadTwitchRecent(bufferId)
          }
          if (service === 'kick' || service === 'twitch') {
            void this.fetchBufferEmoji(bufferId)
          }
        }
        break
      }

      case 'channelPrefsChanged': {
        this.set({
          channelPrefs: {
            kickAutojoinAll: !!data.kickAutojoinAll,
            twitchAutojoinAll: !!data.twitchAutojoinAll
          }
        })
        break
      }

      // Accounts shown as idle because their person stepped away, or back as
      // online because they returned: nothing they chose changed, so the list
      // is read again rather than patched.
      case 'accountStatus':
        void this.refreshAccounts()
        break

      case 'presenceChange':
        this.set({
          presenceByBuffer: { ...this.state.presenceByBuffer, [data.bufferId]: data.members },
          presenceTotalByBuffer: { ...this.state.presenceTotalByBuffer, [data.bufferId]: data.total ?? data.members.length }
        })
        break

      case 'connectionState':
        this.handleConnectionState(data)
        break

      // nobilis names these fields `qrCodePath` and `detail`; reading `path`
      // and `status` silently yielded empty strings, which is why the QR
      // never appeared and login progress text stayed blank.
      case 'discordLoginQr':
        this.set({ discordQrPath: data.qrCodePath || '', discordLoginStatus: 'Scan the code' })
        break
      case 'discordLoginScanned':
        this.set({ discordLoginStatus: 'Scanned - approve it on your phone' })
        break

      case 'discordLoginResult':
        this.set({
          discordQrPath: '',
          discordLoginStatus: data.error || '',
          // A failure leaves the form open to try again; success clears it.
          discordReauthAccountId: data.error ? this.state.discordReauthAccountId : ''
        })
        if (!data.error) {
          void this.refreshAccounts()
          void this.refreshBuffers()
        }
        break

      case 'discordLoginStatus':
        this.set({ discordLoginStatus: data.detail || '' })
        break

      case 'sneedChatLoginStatus':
        this.set({ sneedChatLoginStatus: data.detail || '' })
        break
      case 'sneedChatLoginResult':
        this.set({ sneedChatLoginStatus: data.error || '', sneedChatLoginPending: false, sneedChatNeedsBrowser: data.needsBrowser ? data.loginId : '' })
        // Refreshed either way. The daemon now saves the account before it
        // attempts the login, so a wrong password or a Tor bootstrap that
        // never finished leaves an account sitting there to correct and
        // retry - and refreshing only on success was what kept it invisible.
        void this.refreshAccounts()
        break

      // Verification is a multi-step flow whose steps all arrive as pushes:
      // a status change, then the emoji to compare, then a final result.
      // Somebody asking to verify, rather than us asking them. Nothing
      // handled this, so a request arriving from another session - or from
      // another person, now that those reach here at all - was recorded by
      // the daemon and shown nowhere.
      case 'matrixVerificationIncoming': {
        const asked: MatrixVerification = {
          accountId: data.accountId,
          verificationId: data.verificationId,
          state: 'requested',
          incoming: true,
          otherUser: data.fromUser,
          otherDevice: data.fromDevice,
          isSelf: data.isSelf
        }
        // Not in front of a check that is on screen: it is offered when that one is over. (The daemon holds one back
        // within an account; this is the same between accounts.)
        const running = this.state.matrixVerification
        if (running && !running.incoming && running.state !== 'done' && !isVerification(running, data)) this.verificationWaiting = asked
        else this.set({ matrixVerification: asked })
        this.toast(
          'info',
          data.isSelf === false
            ? `${data.fromUser} wants to verify with you`
            : 'Another of your sessions wants to verify'
        )
        break
      }

      // Both of these only happen once the request has been accepted, so
      // neither can still be waiting on the Invitations tile - and neither
      // carries the flag itself, so without clearing it here a push that
      // beat the accept call's reply left the check hidden for good.
      //
      // Added to what is held only where it is the same verification. Emoji
      // of one under the id of another would have "They match" vouch for
      // whoever the second one is with.
      case 'matrixVerificationStatus':
      case 'matrixVerificationEmoji': {
        const held = this.state.matrixVerification
        this.set({
          matrixVerification: {
            ...(isVerification(held, data) ? held : {}),
            ...data,
            incoming: false,
            ...(event === 'matrixVerificationEmoji' ? { state: 'emoji' } : {})
          }
        })
        break
      }
      case 'matrixVerificationResult': {
        const shown = isVerification(this.state.matrixVerification, data)
        if (this.verificationWaiting && isVerification(this.verificationWaiting, data)) this.verificationWaiting = null
        if (data.success) {
          this.toast('info', 'Session verified')
          if (shown) this.set({ matrixVerification: { ...data, state: 'done' } })
          // Clear the banner shortly after, once the panel has reacted to
          // "done" by refetching the (now verified) device list.
          if (shown) setTimeout(() => this.verificationOver(data), 1500)
        } else {
          this.toast('error', `Verification failed: ${data.error || 'cancelled'}`)
          this.verificationOver(data)
        }
        void this.refreshAccounts()
        break
      }

      // Stoat says who has asked an account to be their friend, whenever that changes.
      case 'stoatFriendRequests': {
        this.set({ friendRequests: { ...this.state.friendRequests, [data.accountId as string]: (data.incoming ?? []) as FriendRequest[] } })
        break
      }

      // Fluxer's invitations by link, whenever one arrives or is answered.
      case 'fluxerInviteOffers': {
        const accountId = data.accountId as string
        const offers = (data.offers ?? []) as FluxerInviteOffer[]
        this.set({ matrixInvites: { ...this.state.matrixInvites, [accountId]: offers.map((o) => this.fluxerOffer(accountId, o)) } })
        break
      }

      // Signal's message requests, whenever one arrives or is answered (here or on the phone).
      case 'signalRequests': {
        const accountId = data.accountId as string
        this.set({
          friendRequests: { ...this.state.friendRequests, [accountId]: (data.people ?? []) as FriendRequest[] },
          matrixInvites: { ...this.state.matrixInvites, [accountId]: (data.groups ?? []) as MatrixInvite[] }
        })
        break
      }

      // XMPP rooms somebody invited the account to (XEP-0249 and through the room), whenever that changes: on the same tile as
      // a Matrix room's invitation, which has the same shape.
      case 'xmppFileOffers': {
        this.set({ fileOffers: { ...this.state.fileOffers, [data.accountId as string]: (data.offers ?? []) as FileOffer[] } })
        break
      }

      case 'xmppInvites': {
        this.set({ matrixInvites: { ...this.state.matrixInvites, [data.accountId as string]: (data.invites ?? []) as MatrixInvite[] } })
        break
      }

      // XMPP says who has asked to see an account's presence, whenever that changes.
      case 'xmppRequests': {
        const requests = ((data.requests ?? []) as { jid: string; text: string; server?: string }[]).map(xmppRequest)
        this.set({ friendRequests: { ...this.state.friendRequests, [data.accountId as string]: requests } })
        break
      }

      // Who is in a Stoat conversation's call, said as people come and go.
      case 'stoatVoice': {
        const members = (data.members ?? []) as StoatVoiceMember[]
        const next = { ...this.state.stoatVoice }
        if (members.length > 0) next[data.bufferId as string] = members
        else delete next[data.bufferId as string]
        this.set({ stoatVoice: next })
        break
      }

      // Active Google Chat Huddle / Meet call state per conversation.
      case 'rocketchatCall':
        this.rocketchatCalls.told(data as Parameters<RocketChatCalls['told']>[0])
        break
      case 'googlechatHuddle': {
        const bufId = data.bufferId as string
        const huddle = (data.huddle ?? null) as GoogleChatHuddle | null
        const next = { ...this.state.googleChatHuddles }
        if (huddle && huddle.active) next[bufId] = huddle
        else delete next[bufId]
        this.set({ googleChatHuddles: next })
        break
      }

      case 'steamFriendRequests': {
        const incoming = ((data.requests as { incoming?: SteamPerson[] } | undefined)?.incoming ?? []).map(personToRequest)
        this.set({ friendRequests: { ...this.state.friendRequests, [data.accountId as string]: incoming } })
        break
      }
      case 'steamFriendRequest': {
        // Said once, by the daemon, when somebody new asks. Answering is on
        // the request's own tile in the rail, so that is where the words point.
        const who = (data.request as { name?: string | null; steamid?: string } | undefined) ?? {}
        this.toast('info', `${who.name || who.steamid || 'Somebody'} wants to be your friend on Steam. It is waiting in the server list.`)
        break
      }

      case 'matrixLoginStatus':
        this.set({ matrixLoginStatus: data.detail || '' })
        // An SSO sign-in arrives with the address of the server's own login
        // page. Opened in the real browser rather than in a window of ours:
        // it is where somebody's password manager, passkey and second factor
        // already live, and none of that should have to work in here.
        if (typeof data.url === 'string' && data.url) void window.moho.openExternal(data.url)
        break
      case 'matrixLoginResult':
        this.set({ matrixLoginStatus: data.error || '' })
        // Same as Sneedchat above: the account exists before the attempt, so
        // a failure has something to show and something to retry.
        void this.refreshAccounts()
        break

      default:
        break
    }
  }

  /**
   * Puts a room in the list the moment somebody asks to join it.
   *
   * Joining is two round trips before the daemon can name the room - the join
   * itself, then the room's state - and until they finished the click had
   * produced nothing anywhere on screen. This is the same optimistic echo an
   * outgoing message gets, and for the same reason: the wait is real and the
   * silence is what makes it feel broken.
   *
   * The stand-in is replaced by the real buffer when it arrives, matched on
   * the room id. It is not selectable in any useful sense yet - there is
   * nothing behind it - but it is visible, named, and plainly working.
   */
  async joinMatrixRoom(accountId: string, roomIdOrAlias: string, name: string, via: string[] = []): Promise<void> {
    const stand_in: BufferEntry = {
      id: `${JOINING_PREFIX}${accountId}|${roomIdOrAlias}`,
      accountId,
      kind: 'channel',
      name,
      lastActivityTs: Math.floor(Date.now() / 1000),
      groupId: `account:${accountId}`,
      remoteId: roomIdOrAlias,
      syncing: true,
      unread: 0,
      highlight: false,
      mentions: 0
    }
    this.set({ buffers: [...this.state.buffers, stand_in] })
    try {
      await window.moho.rpc('joinMatrixRoom', { accountId, roomIdOrAlias, via })
    } catch (e) {
      // The row goes with the failure. Leaving it there would say the room is
      // still arriving, which is the one thing it is definitely not doing.
      this.dropJoining(stand_in.id)
      throw e
    }
    // A join that succeeded but whose room never turned up - a server that
    // accepted it and then said nothing - leaves the stand-in stranded, so it
    // gives up on the same schedule the daemon's own sync mark does.
    setTimeout(() => this.dropJoining(stand_in.id), JOIN_GIVE_UP_MS)
  }

  /**
   * Asks to be let into a room that is asked rather than entered.
   *
   * No stand-in row, unlike a join: knocking does not put you in the room and
   * a row in the list would say it had. The answer, when it comes, is an
   * invitation - which the invite list already shows.
   */
  async knockMatrixRoom(accountId: string, roomIdOrAlias: string, via: string[] = [], reason = ''): Promise<void> {
    await window.moho.rpc('knockMatrixRoom', { accountId, roomIdOrAlias, via, reason })
  }

  /**
   * Tells whoever runs the homeserver about a message.
   *
   * Needs no power in the room, which is what makes it the answer available to
   * everybody - see the moderation entries beside it, which do.
   */
  async reportMatrixMessage(bufferId: string, messageId: string, reason: string): Promise<void> {
    await window.moho.rpc('reportMatrixMessage', { bufferId, messageId, reason })
  }

  /** Puts a room in a space, or takes it out of one. */
  async setMatrixSpaceChild(spaceId: string, bufferId: string, child: boolean): Promise<void> {
    await window.moho.rpc('setMatrixSpaceChild', { spaceId, bufferId, child })
  }

  private dropJoining(id: string): void {
    if (!this.state.buffers.some((b) => b.id === id)) return
    this.set({ buffers: this.state.buffers.filter((b) => b.id !== id) })
  }

  private handleBufferListChange(data: WireBuffer & { removed?: boolean }): void {
    let { buffers } = this.state
    if (data.removed) {
      this.set({ buffers: buffers.filter((b) => b.id !== data.id) })
      return
    }
    // The room somebody asked to join has arrived for real. The stand-in goes
    // now rather than on its own timer, matched on the room id because the
    // real buffer's own id is derived from a name nothing knew when the join
    // was asked for.
    if (data.remoteId && buffers.some((b) => isJoining(b) && b.remoteId === data.remoteId)) {
      buffers = buffers.filter((b) => !isJoining(b) || b.remoteId !== data.remoteId)
      this.set({ buffers })
    }
    const known = buffers.find((b) => b.id === data.id)
    if (known) {
      // A re-broadcast of an already-known buffer (its lastActivityTs just
      // bumped). Merge the fresh server fields, keeping local-only unread and
      // highlight rather than resetting them.
      //
      // `topic` too: a cleared one is left out rather than sent empty.
      // `link` and `syncing` are taken as sent even when absent: the daemon
      // leaves an optional field out when it is not set, so a plain spread
      // kept the last value it ever had - a room that reconnected stayed
      // marked as interrupted, and the banner over it stayed up.
      //
      // The same for every flag the daemon leaves out when it is off - muted on
      // the account, favourite, low priority, read-only, a forum. A merge that
      // kept the last value it ever had left a room unmuted on the server still
      // drawn as muted here, with an Unmute that had nothing left to do.
      this.set({
        buffers: buffers.map((b) =>
          b.id === data.id
            ? {
                ...b,
                ...data,
                link: data.link,
                // As sent, for the same reason: a dismissed warning is left out.
                notice: data.notice,
                syncing: data.syncing,
                topic: data.topic,
                // As sent too: a channel taken out from under its heading is sent with none.
                category: data.category,
                // As sent: the daemon leaves the default out, so absent has to
                // mean "back to the default" - a room set to mentions only and
                // then left alone elsewhere stayed ticked as mentions here.
                notify: data.notify,
                notifyApplied: data.notifyApplied,
                favourite: data.favourite ?? false,
                lowPriority: data.lowPriority ?? false,
                readOnly: data.readOnly,
                nameIcon: data.nameIcon,
                slowmodeSecs: data.slowmodeSecs,
                forum: data.forum ?? false,
                ageRestricted: data.ageRestricted ?? false,
                channelState: data.channelState,
                channelStateError: data.channelStateError,
                priorChatEnd: data.priorChatEnd,
                autojoin: data.autojoin ?? false,
                notifyLive: data.notifyLive ?? false,
                ...seededCount(b, data, this.state.activeBufferId)
              }
            : b
        )
      })
      this.followPeekJoin(data)
      return
    }
    this.set({
      buffers: [
        ...buffers,
        { unread: data.unreadSeed ?? 0, highlight: (data.mentionsSeed ?? 0) > 0, mentions: data.mentionsSeed ?? 0, ...data }
      ]
    })
    // Filed under a rail entry this window has never been told of. An
    // account's own entry is not announced when the account is made - the
    // daemon lists one for every account when asked - so the first
    // conversation of an account added during this run arrived pointing at
    // nothing, and showed nowhere until a restart: a new Kick viewer joined
    // a streamer and watched the window not change.
    if (data.groupId && !this.state.groups.some((g) => g.id === data.groupId)) this.refreshGroupsSoon()
    const waiting = this.openOnArrival
    if (waiting && waiting.accountId === data.accountId && data.kind !== 'server' && Date.now() < waiting.until) {
      this.openOnArrival = null
      // The list beside it shows where it is: a community joined shows the community, not the account's own page.
      if (data.groupId) this.set({ activeGroupId: data.groupId })
      void this.selectBuffer(data.id)
    }
    this.followPeekJoin(data)
    bestEffort(window.moho.rpc('subscribe', { bufferId: data.id }), `subscribe ${data.id}`)
    // A channel this client had not heard of may already hold mentions in the
    // stored history, so the inbox has to ask again now that the daemon can
    // see it. This is the only moment it can: channels register one at a time
    // as each account finishes connecting, long after the startup fetch.
    if (data.kind === 'channel') this.scheduleMentionsRefresh()
  }

  /**
   * Re-asks for mentions once the channels stop arriving.
   *
   * Debounced because they arrive in a burst - one event per channel, and a
   * Discord account alone can register a few hundred - and running the query
   * once per channel would mean hundreds of identical answers to reach the
   * same list the last one gives.
   */
  private scheduleMentionsRefresh(): void {
    if (this.mentionsTimer) clearTimeout(this.mentionsTimer)
    this.mentionsTimer = setTimeout(() => {
      this.mentionsTimer = null
      void this.refreshMentions()
    }, 1500)
  }

  private handleConnectionState(data: {
    accountId: string
    state: string
    disconnected?: boolean
    error?: string
    detail?: string
    retryAt?: number
  }): void {
    const { accounts } = this.state

    // Kept only while it explains something. A connected account's last
    // failure is history, and leaving it on screen reads as a current problem.
    const detail = { ...this.state.connectionDetail }
    if (data.detail && data.state !== 'connected') detail[data.accountId] = tidyDetail(data.detail)
    else delete detail[data.accountId]
    // Only the event that names it: a progress line from the attempt itself
    // means the wait is over.
    const retryAt = { ...this.state.connectionRetryAt }
    if (data.retryAt && data.state === 'connecting') retryAt[data.accountId] = data.retryAt
    else delete retryAt[data.accountId]
    this.set({ connectionDetail: detail, connectionRetryAt: retryAt })
    // Upsert rather than map-update: this connection also observes accounts
    // added elsewhere (nobilis reconnecting saved accounts at startup, another
    // client) that this session's list never had to begin with.
    if (accounts.some((a) => a.id === data.accountId)) {
      const activeBuffer = this.state.buffers.find((b) => b.id === this.state.activeBufferId)
      const clearActive =
        data.disconnected === true &&
        !this.state.pinnedBufferId &&
        activeBuffer?.accountId === data.accountId
      const nextAccounts = accounts.map((a) =>
        a.id === data.accountId
          ? {
              ...a,
              state: data.state,
              ...(data.disconnected !== undefined ? { disconnected: data.disconnected } : {})
            }
          : a
      )
      this.set({
        accounts: nextAccounts,
        ...(clearActive ? { activeBufferId: '' } : {})
      })
      if (data.disconnected === true || data.state === 'disconnected') {
        void this.pruneGifAccountPrefs(nextAccounts)
      }
    } else {
      void this.refreshAccounts()
      // And its rail entry, which nothing else announces: a new account
      // showed nowhere on the left until its first conversation arrived.
      this.refreshGroupsSoon()
    }
    // An account that stopped says why in its own fields (an XMPP account's stopReason): read again so the card can say it.
    if (data.state === 'auth_failed') void this.refreshAccounts()
    if (data.error) this.toast('error', `${data.accountId}: ${data.error}`)
  }

  // --- messages -------------------------------------------------------

  /**
   * The one place a buffer's list is replaced, and the one place ids are
   * guaranteed unique.
   *
   * Deduplicated here rather than trusted from the daemon, because the cost of
   * a repeat is out of all proportion to the mistake. The rendered rows are
   * keyed by message id; two rows sharing a key leave React unable to
   * reconcile the list, and switching conversations then strands some of the
   * old one's rows on screen above the new one's - which reads as one
   * channel's history leaking into another's rather than as a duplicate.
   * A message id names a message, so keeping the first of a repeated id loses
   * nothing.
   */
  private setMessages(bufferId: string, list: ChatMessage[]): void {
    const seen = new Set<string>()
    const unique = list.filter((m) => !seen.has(m.id) && (seen.add(m.id), true))
    this.set({ messagesByBuffer: { ...this.state.messagesByBuffer, [bufferId]: unique } })
  }

  /** How much of this buffer to keep, which depends on whether it is in view. */
  private retentionFor(bufferId: string): number {
    return bufferId === this.state.activeBufferId ? MAX_MESSAGES_AFTER_LOADING : MAX_MESSAGES_IDLE
  }

  /**
   * Cuts a conversation back to its tail now that something else is being
   * read.
   *
   * Nothing is lost by this: every message here was written to the daemon's
   * store as it arrived, and reopening the buffer pages it straight back. What
   * it costs is the one thing worth spending - the rest of a long scroll
   * upwards has to be fetched again if the reader returns to it, which is the
   * same fetch they would have made had they never been there.
   */
  private trimIdleBuffer(bufferId: string): void {
    const list = this.state.messagesByBuffer[bufferId]
    if (!list || list.length <= MAX_MESSAGES_IDLE) return
    this.setMessages(bufferId, list.slice(-MAX_MESSAGES_IDLE))
  }

  private mapMessage(
    bufferId: string,
    id: string,
    fn: (m: ChatMessage) => ChatMessage
  ): void {
    const list = this.state.messagesByBuffer[bufferId]
    if (!list) return
    this.setMessages(
      bufferId,
      list.map((m) => (m.id === id ? fn(m) : m))
    )
  }

  private appendMessage(bufferId: string, msg: Message): void {
    const existing = this.state.messagesByBuffer[bufferId] || []
    // nobilis can re-broadcast a message we already hold (a reconnect replaying
    // recent history); appending it again would show a visible duplicate.
    if (existing.some((m) => m.id === msg.id)) return

    const list = [...existing, msg as ChatMessage]
    // The generous ceiling is for the conversation being read, where it stops
    // a jump into history being thrown away by the next person to speak.
    // Everywhere else a message is arriving into a list nobody is looking at.
    this.setMessages(bufferId, list.slice(-this.retentionFor(bufferId)))

    // Being on screen in a window of its own counts as being open, because it
    // is: badging a channel somebody is watching in a second window asks them
    // to go and look at what they are already looking at.
    if (bufferId !== this.state.activeBufferId && !this.state.popouts.watched.includes(bufferId)) {
      const buffer = this.state.buffers.find((b) => b.id === bufferId)
      this.set({
        buffers: this.state.buffers.map((b) =>
          b.id === bufferId
            ? { ...b, unread: b.unread + 1, highlight: b.highlight || !!msg.isHighlight, mentions: b.mentions + (msg.isHighlight ? 1 : 0) }
            : b
        )
      })
      // Channels only, matching the daemon's own rule for the seeded list: a
      // direct message is addressed to you in its entirety, so "mentioned"
      // adds nothing there, and it already has its own page and rail tile.
      //
      // Inside the not-the-open-buffer guard deliberately. A mention that
      // arrives in the conversation being read has been read, and badging an
      // inbox for it would ask someone to go and look at what is already in
      // front of them.
      if (msg.isHighlight && !msg.isOwn && buffer?.kind === 'channel') {
        this.set({ mentions: [msg, ...this.state.mentions].slice(0, MAX_MENTIONS) })
      }
    }
  }

  /**
   * Opens a buffer.
   *
   * `followGroup` moves the rail to wherever the buffer lives. That is right
   * for a selection arriving from outside the list - a notification click, a
   * freshly joined channel, the restored buffer at startup - which would
   * otherwise open something the sidebar isn't showing.
   *
   * It is wrong for a click on a row in the list, because that row is by
   * definition already on the page being shown. Following there dragged the
   * rail off the pinned and direct message pages onto whichever guild happened
   * to own the conversation, which is the opposite of what those pages are for.
   */
  /** Conversations whose cards have been read again this run. */
  private rereadEmbeds = new Set<string>()

  async selectBuffer(bufferId: string, followGroup = true): Promise<void> {
    if (!this.state.buffers.some((b) => b.id === bufferId)) return
    // A popped-out window is one conversation, and quietly replacing it would
    // turn somebody's monitor for #channel into something else while they were
    // not looking at it. But the things that reach here in such a window are
    // all deliberate - opening a direct message with someone in the member
    // list, following a channel link in something they said - so the answer is
    // a window of its own rather than nothing happening.
    if (this.state.pinnedBufferId && bufferId !== this.state.pinnedBufferId) {
      this.popOut(bufferId)
      return
    }

    // Snapshot the divider before clearing unread, so the "New messages" line
    // lands where the user actually left off rather than at the bottom.
    const buffer = this.state.buffers.find((b) => b.id === bufferId)!
    // A link channel (Fluxer type 998) has no messages of its own: clicking it opens its URL in the browser.
    if (buffer.nameIcon === 'open_in_new' && buffer.topic && /^https?:\/\//i.test(buffer.topic)) {
      window.moho.openExternal(buffer.topic)
      return
    }
    // Discord's own notices: cards saved before the card reader knew their
    // shape stay as saved, so the conversation is read again once a run.
    if (buffer.readOnly?.includes('official Discord') && !this.rereadEmbeds.has(bufferId)) {
      this.rereadEmbeds.add(bufferId)
      void window.moho.rpc('rereadDiscordEmbeds', { bufferId }).catch(() => {})
    }
    const leaving = this.state.activeBufferId
    const dividerTs = this.state.dividerTsByBuffer[bufferId]
    const patch: Partial<ChatState> = {
      activeBufferId: bufferId,
      activePanel: '',
      peek: null,
      replyingTo: null,
      editingId: '',
      buffers: this.state.buffers.map((b) =>
        b.id === bufferId ? { ...b, unread: 0, highlight: false, mentions: 0 } : b
      )
    }
    // The line a conversation was last opened with is that visit's, and goes
    // when it is left. Kept, it was found again on every return: a buffer read
    // to its end, left, and come back to had the old line still in it with
    // everything said since below it - so it opened far up the history at a
    // place that was no longer where anything was unread, instead of at the
    // end. A conversation opened again works out its line afresh, from what
    // is unread now.
    if (leaving && leaving !== bufferId && this.state.dividerTsByBuffer[leaving] !== undefined) {
      const { [leaving]: _gone, ...rest } = this.state.dividerTsByBuffer
      patch.dividerTsByBuffer = rest
    }
    if (dividerTs === undefined && buffer.unread > 0) {
      const list = this.state.messagesByBuffer[bufferId] || []
      const firstUnread = list.length >= buffer.unread ? list[list.length - buffer.unread] : list[0]
      // Not enough of the conversation is loaded to count back from its end -
      // a buffer opened for the first time since a restart is still in the
      // daemon's store - so the line goes where reading stopped, which is the
      // time it was last marked read.
      const stoppedAt = list.length < buffer.unread ? this.state.lastReadTs?.[bufferId] : undefined
      patch.dividerTsByBuffer = {
        ...(patch.dividerTsByBuffer ?? this.state.dividerTsByBuffer),
        [bufferId]: stoppedAt ?? (firstUnread ? firstUnread.ts - 1 : 0)
      }
    }
    this.set(patch)

    // The conversation just left goes back to holding a screenful. Done here
    // rather than on a timer because this is the moment its size stops being
    // anybody's business: it is no longer drawn, and what a reader who comes
    // back wants is the recent end of it, which is what it keeps.
    if (leaving && leaving !== bufferId) this.trimIdleBuffer(leaving)

    // Which conversation to reopen at startup is the main window's to
    // remember. A popout writing its own here would decide it for everyone.
    if (!this.state.pinnedBufferId) void window.moho.prefs.set('ui.activeBufferId', bufferId)
    if (followGroup && !this.state.pinnedBufferId) {
      const buffer = this.state.buffers.find((b) => b.id === bufferId)
      // A direct message's home group is the per-account one nobilis reports,
      // which the rail folds away in favour of the single cross-service page.
      // Selecting the folded id would land on a group with no tile, and the
      // pane falls back to the first entry - which is how a Discord DM opened
      // an unrelated guild.
      const group = buffer && isDirectMessage(buffer) ? DM_GROUP_ID : buffer?.groupId
      if (group && group !== this.state.activeGroupId) this.selectGroup(group)
    }
    void window.moho.markBufferRead(bufferId)
    bestEffort(this.markRead(bufferId), 'mark read')
    // And tell the service, where the service has anywhere to put it, so a
    // conversation read here stops being unread on somebody's phone. A no-op
    // on protocols with no read state, so it needs no test of which this is.
    bestEffort(this.ackRead(bufferId), 'ack read')
    bestEffort(window.moho.rpc('subscribe', { bufferId }), `subscribe ${bufferId}`)

    // Discord only sends a member list for the channel being looked at, and
    // answers per guild rather than per channel - so this is asked for on
    // open, one channel at a time, rather than for everything subscribed.
    bestEffort(window.moho.rpc('requestMemberList', { bufferId }), 'member list')

    if (!this.state.loadedBuffers[bufferId]) await this.loadBacklog(bufferId)
    void this.refreshMatrixPermissions(bufferId)

    const service = this.accountFor(bufferId)?.service
    if (service === 'twitch') void this.loadTwitchRecent(bufferId)
    if (service === 'sneedchat') void this.fetchSmilies()
    // Both services answer the same question about the open conversation -
    // what can go in a message here that isn't text - so both ask it the same
    // way. Kick's answer also depends on who is asking, since it carries which
    // of the streamer's emotes this account is subscribed to.
    if (service === 'discord' || service === 'kick' || service === 'twitch') void this.fetchBufferEmoji(bufferId)
  }

  /**
   * nobilis returns a bare filename per smiley - the table is bundled with the
   * client, not fetched from the site, so resolving it against our own
   * resource directory is the client's job. Fetched once per session.
   */
  private smiliesFetched = false

  private async fetchSmilies(): Promise<void> {
    if (this.smiliesFetched) return
    this.smiliesFetched = true
    try {
      const [rows, dir] = await Promise.all([
        window.moho.rpc<SneedchatSmilie[]>('listSneedchatSmilies'),
        window.moho.smiliesDir()
      ])
      // The chat's own emoticons come with their cached picture; the bundled table with a file the client finds.
      const smilies: SmilieEntry[] = rows.map((s) => ({
        ...s,
        url: resolveMediaUrl(s.path ?? `${dir}/${s.file}`)
      }))
      this.set({ smilies, smilieIndex: buildSmilieIndex(smilies) })
    } catch (e) {
      // Non-fatal: shortcodes just stay as plain text.
      console.warn('[smilies] fetch failed:', (e as Error).message)
      this.smiliesFetched = false
    }
  }

  private async fetchBufferEmoji(bufferId: string): Promise<void> {
    // Twitch's tables arrive a moment after the channel is joined, so an empty answer is asked again
    // the next time the channel is opened; the others' empty answer is the answer.
    const have = this.state.bufferEmoji[bufferId]
    if (have && (have.length > 0 || this.accountFor(bufferId)?.service !== 'twitch')) return
    try {
      const emoji = await window.moho.rpc<CustomEmoji[]>('listBufferEmoji', { bufferId })
      this.set({ bufferEmoji: { ...this.state.bufferEmoji, [bufferId]: emoji } })
    } catch {
      /* a guild with no custom emoji, or a buffer nobilis has no emoji for */
    }
  }

  /**
   * Asks nobilis to re-sign a Discord message's attachment links, which it
   * does by fetching the message again. Resolves to the fresh attachments;
   * the store is updated by the messageUpdated the daemon broadcasts.
   */
  async refreshAttachments(bufferId: string, messageId: string): Promise<void> {
    await window.moho.rpc('refreshDiscordAttachments', { bufferId, messageId })
  }

  /** Lapsed Discord links waiting to be asked about, by conversation. */
  private staleLinks = new Map<string, Set<string>>()
  private staleTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * Asks for fresh links for a message whose pictures have lapsed, gathered
   * for a moment first: a screenful of old videos names fifty messages at
   * once, and fifty requests where one batch would do is how a rate limit is
   * met. The daemon re-signs them a page at a time and broadcasts each.
   */
  resignWhenIdle(bufferId: string, messageId: string): void {
    const ids = this.staleLinks.get(bufferId) ?? new Set<string>()
    ids.add(messageId)
    this.staleLinks.set(bufferId, ids)
    if (this.staleTimer) return
    this.staleTimer = setTimeout(() => {
      this.staleTimer = null
      const batches = [...this.staleLinks.entries()]
      this.staleLinks.clear()
      for (const [buffer, messageIds] of batches) {
        void window.moho
          .rpc('resignDiscordAttachments', { bufferId: buffer, messageIds: [...messageIds] })
          .catch(() => {})
      }
    }, 300)
  }

  /**
   * Opens the real Discord message in a browser - the last resort when even
   * a refresh cannot produce a working link.
   */
  /** A link to one message, on the clipboard - the same address Open in Discord goes to. */
  async copyDiscordMessageLink(bufferId: string, messageId: string): Promise<void> {
    try {
      const { url } = await window.moho.rpc<{ url: string }>('getDiscordMessageLink', { bufferId, messageId })
      void window.moho.copyText(url)
      this.toast('success', 'Link copied')
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  async openInDiscord(bufferId: string, messageId: string): Promise<void> {
    try {
      const { url } = await window.moho.rpc<{ url: string }>('getDiscordMessageLink', {
        bufferId,
        messageId
      })
      void window.moho.openExternal(url)
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  /**
   * Marks everything in a set of buffers as read.
   *
   * One preference write rather than one per buffer: a folder can hold a
   * dozen servers with hundreds of channels between them, and writing the
   * file that many times would be slow and would leave it half-updated if
   * anything failed midway.
   */
  async markBuffersRead(bufferIds: string[]): Promise<void> {
    if (bufferIds.length === 0) return
    const now = Math.floor(Date.now() / 1000)
    try {
      const prefs = await window.moho.prefs.getAll()
      const lastReadTs = { ...((prefs.lastReadTs as Record<string, number>) || {}) }
      for (const id of bufferIds) {
        lastReadTs[id] = now
        void window.moho.markBufferRead(id)
      }
      void window.moho.prefs.set('lastReadTs', lastReadTs)
      this.set({ lastReadTs })
      // The counters are this client's own tally, so they have to be cleared
      // here too - the stored timestamp only decides what counts next time.
      this.set({
        buffers: this.state.buffers.map((b) =>
          bufferIds.includes(b.id) ? { ...b, unread: 0, highlight: false, mentions: 0 } : b
        )
      })
    } catch (e) {
      this.toast('error', `Couldn't mark as read: ${(e as Error).message}`)
    }
  }

  /**
   * What this account is called in this conversation, for a message being
   * sent before the service has said anything about it.
   *
   * Read from the last message you sent here rather than from the account's
   * display name, because those are not the same string and the difference
   * shows. An IRC account with no display name set reports its own id -
   * "nick@irc.example.org" - while the daemon records what you say under the
   * bare nick, so the echo was labelled with one and its replacement with the
   * other. It also broke grouping, since that compares author names: the
   * message you just sent would not group with the one before it, and then
   * would the moment it landed.
   *
   * The account's own identity is the fallback for the first thing ever said
   * in a buffer, where there is nothing to copy.
   */
  private ownNameIn(bufferId: string): string {
    const list = this.state.messagesByBuffer[bufferId] || []
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].isOwn && !list[i].pending && list[i].from) return list[i].from
    }
    const account = this.accountFor(bufferId)
    // The identity the service knows, not the local rename: this name is
    // compared against the echo when it lands, and a locally renamed one
    // would never match its own message.
    return account?.currentNick || account?.displayName || 'me'
  }

  private async markRead(bufferId: string): Promise<void> {
    const prefs = await window.moho.prefs.getAll()
    const lastReadTs = { ...((prefs.lastReadTs as Record<string, number>) || {}) }
    lastReadTs[bufferId] = Math.floor(Date.now() / 1000)
    void window.moho.prefs.set('lastReadTs', lastReadTs)
    this.set({ lastReadTs })
  }

  /** The Twitch channels whose recent past has been asked for this session. */
  private twitchRecentAsked = new Set<string>()

  /**
   * A Twitch channel's recent past, once per channel per session, if the person
   * has said a third-party service may be asked for it (Settings, Twitch).
   * Twitch keeps no history of its own, so without this a channel opens empty
   * and fills as people speak. Off by default: it tells somebody else's server
   * which channel is being opened.
   */
  private async loadTwitchRecent(bufferId: string): Promise<void> {
    if (this.twitchRecentAsked.has(bufferId)) return
    const prefs = await window.moho.prefs.getAll()
    if (prefs['twitch.recentHistory'] !== true) return
    this.twitchRecentAsked.add(bufferId)
    try {
      const r = await window.moho.rpc<{ read: number }>('twitchRecentMessages', { bufferId })
      if (r.read > 0) await this.loadBacklog(bufferId)
    } catch (e) {
      // Not worth interrupting anybody over: the channel works, it just starts empty.
      this.twitchRecentAsked.delete(bufferId)
      console.debug('twitch recent messages:', (e as Error).message)
    }
  }

  private async loadBacklog(bufferId: string): Promise<void> {
    try {
      const rows = await window.moho.rpc<Message[]>('getBacklog', { bufferId, before: 0, limit: BACKLOG_PAGE })
      const live = this.state.messagesByBuffer[bufferId] || []
      // Anything that arrived live while this fetch was in flight must survive
      // it - merge by id rather than replacing wholesale.
      const seen = new Set(rows.map((r) => r.id))
      const merged = [...rows, ...live.filter((m) => !seen.has(m.id))] as ChatMessage[]
      merged.sort((a, b) => a.ts - b.ts)
      this.setMessages(bufferId, merged.slice(-MAX_MESSAGES_PER_BUFFER))
      this.set({ loadedBuffers: { ...this.state.loadedBuffers, [bufferId]: true } })
    } catch (e) {
      this.toast('error', `Couldn't load history: ${(e as Error).message}`)
    }
  }

  /**
   * Loads backwards until a particular message is on screen.
   *
   * Search reads the whole stored conversation while the view holds only the
   * most recent slice of it, so a result from last month used to be findable
   * and unreachable at once - which raises the fair question of why it was
   * offered as a result at all.
   *
   * Paging backwards rather than fetching a window around the message: it
   * reuses the load-more path exactly, including the part that holds the
   * reading position while older messages are prepended, and for Discord that
   * same path pulls further history from the server, so a result older than
   * anything stored locally is still reachable. Bounded, because a message
   * that is genuinely thousands back is better refused than chased forever.
   *
   * Returns whether it got there.
   */
  async jumpToMessage(bufferId: string, messageId: string): Promise<boolean> {
    const loaded = (): boolean =>
      (this.state.messagesByBuffer[bufferId] || []).some((m) => m.id === messageId)
    if (loaded()) return true

    // Where the service will hand over one moment of a conversation, ask for
    // it rather than walking to it. Paging backwards through a busy Discord
    // channel to reach a pin from last year means dozens of round trips and
    // thousands of messages nobody asked to see - and it gave up before it
    // arrived, which is what "that message could not be reached" was.
    if (canFetchAround(bufferId)) return await this.fetchAround(bufferId, messageId)

    for (let page = 0; page < 12; page++) {
      const before = (this.state.messagesByBuffer[bufferId] || []).length
      await this.loadMoreHistory(bufferId)
      if (loaded()) return true
      // Nothing came back, so there is nothing older to find it in.
      if ((this.state.messagesByBuffer[bufferId] || []).length === before) return false
    }
    return loaded()
  }

  /**
   * Asks the service for the part of the conversation one message is in, and
   * puts it on screen.
   *
   * The window comes back with the call rather than being paged to afterwards:
   * however much history lies between here and there is beside the point,
   * because the reader is not going to read it. What lands is the message with
   * the conversation either side of it, above what was already on screen - so
   * the log reads as that moment, and then the present.
   */
  private async fetchAround(bufferId: string, messageId: string): Promise<boolean> {
    // The same flag scrolling up sets, so the same strip says so: this is a
    // round trip to the service and the reader is looking at a log that does
    // not visibly change until it lands.
    this.set({ loadingMore: { ...this.state.loadingMore, [bufferId]: true } })
    try {
      const answer = await window.moho.rpc<{ ts: number; messages: Message[] }>(
        'loadMessageContext',
        { bufferId, messageId }
      )
      const current = this.state.messagesByBuffer[bufferId] || []
      const seen = new Set(current.map((m) => m.id))
      const added = (answer.messages || []).filter((m) => !seen.has(m.id)) as ChatMessage[]
      if (added.length) {
        const merged = [...added, ...current]
        merged.sort((a, b) => a.ts - b.ts)
        this.setMessages(bufferId, merged)
        // Where the fetched moment stops and the log jumps to whatever was
        // already loaded. Only when something follows it: a window that
        // reaches the present has no hole after it.
        const last = added[added.length - 1]
        const follows = merged.findIndex((m) => m.id === last.id) < merged.length - 1
        if (follows) {
          this.set({ historyGapAfter: { ...this.state.historyGapAfter, [bufferId]: last.id } })
        }
      }
    } catch (e) {
      // Said rather than swallowed: "nothing happened when I clicked it" is
      // the complaint this whole path exists to answer.
      this.toast('error', `Couldn't reach that message: ${(e as Error).message}`)
      return false
    } finally {
      const loadingMore = { ...this.state.loadingMore }
      delete loadingMore[bufferId]
      this.set({ loadingMore })
    }
    return (this.state.messagesByBuffer[bufferId] || []).some((m) => m.id === messageId)
  }

  /**
   * Reads forward from the hole a jump left, and closes it when it meets what
   * is already on screen.
   *
   * Asked for by scrolling down into the gap rather than done as part of the
   * jump: the reader who wants the conversation that followed will go looking
   * for it, and the reader who was only checking one pinned message will not -
   * fetching the week in between for both would be the walk that arriving
   * directly exists to avoid.
   */
  async loadNewerHistory(bufferId: string): Promise<void> {
    const afterId = this.state.historyGapAfter[bufferId]
    if (!afterId || this.state.loadingNewer[bufferId]) return
    const list = this.state.messagesByBuffer[bufferId] || []
    const edge = list.find((m) => m.id === afterId)
    if (!edge) return

    this.set({ loadingNewer: { ...this.state.loadingNewer, [bufferId]: true } })
    try {
      const answer = await window.moho.rpc<{ added: number }>('loadNewerMessages', {
        bufferId,
        messageId: afterId
      })
      const rows = await window.moho.rpc<Message[]>('getBacklog', {
        bufferId,
        after: edge.ts,
        limit: BACKLOG_PAGE
      })
      const current = this.state.messagesByBuffer[bufferId] || []
      const seen = new Set(current.map((m) => m.id))
      const fresh = rows.filter((m) => !seen.has(m.id)) as ChatMessage[]
      if (fresh.length) {
        const merged = [...current, ...fresh]
        merged.sort((a, b) => a.ts - b.ts)
        this.setMessages(bufferId, merged)
      }
      // The hole is closed when the service has nothing more to give, or when
      // what came back runs into what was already here - either way there is
      // no longer anything missing between this message and the next.
      const met = rows.some((m) => seen.has(m.id))
      const gap = { ...this.state.historyGapAfter }
      if (answer.added === 0 || met || !fresh.length) delete gap[bufferId]
      else gap[bufferId] = fresh[fresh.length - 1].id
      this.set({ historyGapAfter: gap })
    } catch (e) {
      this.toast('error', `Couldn't load the rest: ${(e as Error).message}`)
    } finally {
      const loadingNewer = { ...this.state.loadingNewer }
      delete loadingNewer[bufferId]
      this.set({ loadingNewer })
    }
  }

  /**
   * Where scrolling to the top found nothing older, by conversation: the message that was the oldest
   * and when. The top is scrolled to over and over, and without this each time asked the service
   * the same question and was told the same thing. Asked again once it has been a while, since the
   * answer may only have been "nothing, just now".
   */
  private historyEnd = new Map<string, { id: string; at: number }>()

  async loadMoreHistory(bufferId: string): Promise<void> {
    if (this.state.loadingMore[bufferId]) return
    const list = this.state.messagesByBuffer[bufferId] || []
    const oldest = list.find((m) => !m.pending)
    if (!oldest) return
    const end = this.historyEnd.get(bufferId)
    if (end && end.id === oldest.id && Date.now() - end.at < HISTORY_END_MS) return

    this.set({ loadingMore: { ...this.state.loadingMore, [bufferId]: true } })
    try {
      const rows = await window.moho.rpc<Message[]>('getBacklog', {
        bufferId,
        before: oldest.ts,
        limit: BACKLOG_PAGE
      })
      const current = this.state.messagesByBuffer[bufferId] || []
      const seen = new Set(current.map((m) => m.id))
      const older = rows.filter((r) => !seen.has(r.id)) as ChatMessage[]
      if (older.length) {
        this.historyEnd.delete(bufferId)
        this.setMessages(bufferId, [...older, ...current])
      } else {
        // Nothing before what is here: not asked again at the next scroll.
        this.historyEnd.set(bufferId, { id: oldest.id, at: Date.now() })
      }
    } catch (e) {
      this.toast('error', `Couldn't load older messages: ${(e as Error).message}`)
    } finally {
      const loadingMore = { ...this.state.loadingMore }
      delete loadingMore[bufferId]
      this.set({ loadingMore })
    }
  }

  // --- sending --------------------------------------------------------

  /**
   * Optimistic local echo, the way Discord's own client does it: the message
   * appears dimmed the instant the user hits send, keyed by a client-generated
   * id since nobilis hasn't assigned a real one yet. It stays that way until
   * either the real "message" event echoes it back (reconcileOwnEcho) or the
   * timeout sweep gives up on it.
   */
  async sendMessage(
    bufferId: string,
    body: string,
    attachmentPath?: string | string[],
    spoilers?: string[],
    silent?: boolean
  ): Promise<void> {
    // A fresh send takes its reply target from the composer, and consumes it.
    const reply = this.state.replyingTo ? { ...this.state.replyingTo, ping: this.state.replyPing } : null
    this.set({ replyingTo: null })
    return this.dispatchSend(bufferId, body, reply, attachmentPath, spoilers, silent)
  }

  /**
   * The actual send, with everything it needs passed in rather than read from
   * current state.
   *
   * That distinction is the whole point: a retry happens some time after the
   * failure, by which point the composer's reply target has been cleared - and
   * may have been replaced by a different one. Reading it live meant a retried
   * message lost its reply, or worse, silently acquired someone else's.
   */
  private async dispatchSend(
    bufferId: string,
    body: string,
    reply: { id: string; from: string; body: string; thread?: boolean; ping?: boolean; toChannel?: boolean } | null,
    attachment?: string | string[],
    spoilers?: string[],
    silent?: boolean
  ): Promise<void> {
    // One file, or several that go as one message.
    const paths = attachment === undefined ? [] : Array.isArray(attachment) ? attachment : [attachment]
    const attachmentPath = paths[0]
    if (!body.trim() && !attachmentPath) return
    const replyToId = reply?.id
    const clientId = `pending-${++this.sendSeq}-${Date.now()}`
    const account = this.accountFor(bufferId)

    const echo: ChatMessage = {
      id: clientId,
      bufferId,
      from: this.ownNameIn(bufferId),
      body,
      ts: Math.floor(Date.now() / 1000),
      isAction: false,
      isHighlight: false,
      // A real chat kind, and not the "privmsg" this used to invent: nothing
      // anywhere produces that word, so isChatKind rejected it and every
      // message being sent was drawn as a system line - no avatar column, an
      // italic grey body, never grouped, and in bubbles mode on the wrong
      // side of the pane. It then jumped into place the moment the daemon's
      // own copy replaced it.
      //
      // "chat" and "message" are the two spellings the backends use and the
      // renderer treats them alike, so either does; this is not claiming to
      // be the one this account's service will send.
      kind: 'chat',
      isOwn: true,
      // Your own face, so the picture is there from the first frame rather
      // than a coloured initial that swaps to a photograph on arrival.
      ...(account?.avatarUrl ? { avatarUrl: account.avatarUrl } : {}),
      pending: true,
      pendingBody: body,
      pendingReplyTo: replyToId,
      pendingAttachment: attachment,
      ...(spoilers?.length ? { pendingSpoilers: spoilers } : {}),
      ...(reply ? { replyTo: reply } : {})
    }
    // Warn before the message rather than after it. On IRC a message to
    // somebody who is not connected is accepted by the server and thrown
    // away - there is no bounce, no queue and no delivery later - so without
    // saying so the conversation looks like it worked.
    const warning = this.undeliverableNotice(bufferId)
    if (warning) this.appendMessage(bufferId, warning)

    const slowSecs = this.state.buffers.find((b) => b.id === bufferId)?.slowmodeSecs ?? 0
    const nextAllowed = this.state.slowmodeUntil[bufferId] ?? 0
    const nowMs = Date.now()
    const queuedAt = slowSecs > 0 && nextAllowed > nowMs ? nextAllowed : 0
    if (queuedAt > 0) {
      echo.slowmodeUntil = queuedAt
      this.set({ slowmodeUntil: { ...this.state.slowmodeUntil, [bufferId]: queuedAt + slowSecs * 1000 } })
    }

    this.appendMessage(bufferId, echo)
    // The upload is named before the send goes out, so the progress events
    // have somewhere to land even if the first arrives immediately.
    const uploadId = attachmentPath ? `up-${clientId}` : undefined
    this.pendingSends.set(clientId, { bufferId, ts: Date.now(), inFlight: true, uploadId })

    const dispatch = async (): Promise<void> => {
      if (!this.pendingSends.has(clientId)) return
      this.mapMessage(bufferId, clientId, (m) => (m.slowmodeUntil ? { ...m, slowmodeUntil: undefined } : m))
      if (attachmentPath) {
        this.mapMessage(bufferId, clientId, (m) => ({
          ...m,
          upload: { phase: 'preparing', bytes: 0, host: '', since: Date.now(), ...(paths.length > 1 ? { files: paths.length } : {}) }
        }))
      }
      try {
        await window.moho.rpc('sendMessage', {
          bufferId,
          body,
          ...(uploadId ? { uploadId } : {}),
          ...(attachmentPath
            ? {
                attachmentPath,
                ...(paths.length > 1 ? { attachmentPaths: paths } : {}),
                ...(spoilers?.length ? { spoilerPaths: spoilers } : {}),
                uploadHost: await uploadHost(account?.service, attachmentPath)
              }
            : {}),
          ...(replyToId ? { replyToId } : {}),
          ...(reply?.ping === false ? { replyPing: false } : {}),
          ...(reply?.thread ? { thread: true } : {}),
          ...(reply?.toChannel ? { alsoToChannel: true } : {}),
          ...(silent ? { silent: true } : {})
        })
        const still = this.pendingSends.get(clientId)
        if (still) this.pendingSends.set(clientId, { ...still, inFlight: false, ts: Date.now() })
        this.clearUploadState(clientId)
        const latestSlow = this.state.buffers.find((b) => b.id === bufferId)?.slowmodeSecs ?? slowSecs
        if (latestSlow > 0) {
          const floor = Date.now() + latestSlow * 1000
          this.slowmodeBaseUntil.set(bufferId, floor)
          if ((this.state.slowmodeUntil[bufferId] ?? 0) < floor) {
            this.set({ slowmodeUntil: { ...this.state.slowmodeUntil, [bufferId]: floor } })
          }
        }
      } catch (e) {
        const msg = (e as Error).message
        const slowMatch = msg.match(/slowmode.*?wait\s+(\d+)\s+more\s+seconds/i)
        if (slowMatch && this.pendingSends.has(clientId)) {
          const waitMs = Math.max(1, Number(slowMatch[1])) * 1000 + 250
          const retryAt = Date.now() + waitMs
          this.clearUploadState(clientId)
          this.mapMessage(bufferId, clientId, (m) => ({ ...m, pending: true, failed: false, slowmodeUntil: retryAt }))
          this.set({ slowmodeUntil: { ...this.state.slowmodeUntil, [bufferId]: Math.max(this.state.slowmodeUntil[bufferId] ?? 0, retryAt) } })
          const timer = setTimeout(() => {
            this.slowmodeTimers.delete(clientId)
            void dispatch()
          }, waitMs)
          this.slowmodeTimers.set(clientId, timer)
          return
        }
        const still = this.pendingSends.get(clientId)
        if (still) this.pendingSends.set(clientId, { ...still, inFlight: false })
        this.clearUploadState(clientId)
        this.markSendFailed(clientId, msg)
      }
    }

    if (queuedAt > 0) {
      const timer = setTimeout(() => {
        this.slowmodeTimers.delete(clientId)
        void dispatch()
      }, Math.max(100, queuedAt - nowMs))
      this.slowmodeTimers.set(clientId, timer)
      return
    }
    await dispatch()
  }

  /** Cancels a message waiting on a slowmode countdown and removes it from the list. */
  cancelQueuedSend(bufferId: string, clientId: string): void {
    const timer = this.slowmodeTimers.get(clientId)
    if (timer) {
      clearTimeout(timer)
      this.slowmodeTimers.delete(clientId)
    }
    this.pendingSends.delete(clientId)
    const list = this.state.messagesByBuffer[bufferId] || []
    const next = list.filter((m) => m.id !== clientId)
    const slowSecs = this.state.buffers.find((b) => b.id === bufferId)?.slowmodeSecs ?? 0
    // Recompute the next slot from any remaining queued messages, or fall back to the server cooldown.
    const latestQueued = next.reduce((max, m) => Math.max(max, m.slowmodeUntil ?? 0), 0)
    const nextUntil = latestQueued > 0 ? latestQueued + slowSecs * 1000 : (this.slowmodeBaseUntil.get(bufferId) ?? 0)
    this.set({
      messagesByBuffer: { ...this.state.messagesByBuffer, [bufferId]: next },
      slowmodeUntil: { ...this.state.slowmodeUntil, [bufferId]: nextUntil }
    })
  }

  /** Takes the spinner off a row, whichever way its upload ended. */
  private clearUploadState(clientId: string): void {
    const info = this.pendingSends.get(clientId)
    if (!info) return
    this.mapMessage(info.bufferId, clientId, (m) => (m.upload ? { ...m, upload: undefined } : m))
  }

  /**
   * A note that what is about to be sent will not arrive, or nothing.
   *
   * Only where the protocol genuinely discards it. Discord and Matrix hold a
   * message for someone who is offline and deliver it when they return, so
   * warning there would be false; IRC does not, and Sneedchat's rooms are not
   * conversations that can be missed in this way.
   */
  private undeliverableNotice(bufferId: string): ChatMessage | null {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    const account = this.accountFor(bufferId)
    if (!buffer || buffer.kind !== 'dm' || account?.service !== 'irc') return null

    const roster = this.state.presenceByBuffer[bufferId]
    // Absent presence is not evidence of absence: say nothing until the poll
    // has actually answered for this person.
    if (roster?.length !== 1 || roster[0].status !== 'offline') return null

    return {
      id: `notice-${++this.sendSeq}-${Date.now()}`,
      bufferId,
      from: '',
      body: `${buffer.name} is offline and will not receive this message.`,
      ts: Math.floor(Date.now() / 1000),
      isAction: false,
      isHighlight: false,
      kind: 'notice',
      isOwn: false
    }
  }

  /**
   * Matches an inbound own-message against an outstanding optimistic echo by
   * body, replacing it in place. Returns true when it consumed one, so the
   * caller knows not to also append the message as new.
   */
  private reconcileOwnEcho(real: Message): boolean {
    for (const [clientId, info] of this.pendingSends) {
      if (info.bufferId !== real.bufferId) continue
      const list = this.state.messagesByBuffer[info.bufferId] || []
      const echo = list.find((m) => m.id === clientId)
      if (!echo || !echoMatches(echo, real)) continue
      this.pendingSends.delete(clientId)
      this.setMessages(
        info.bufferId,
        list.map((m) => (m.id === clientId ? (real as ChatMessage) : m))
      )
      return true
    }
    return false
  }

  private markSendFailed(clientId: string, errorText: string): void {
    const info = this.pendingSends.get(clientId)
    if (!info) return
    // Kept in pendingSends deliberately: a late echo can still resolve an
    // already-failed row rather than leaving a permanent phantom failure.
    this.mapMessage(info.bufferId, clientId, (m) => ({
      ...m,
      pending: false,
      failed: true,
      errorText
    }))
  }

  private sweepPendingSends(): void {
    const now = Date.now()
    for (const [clientId, info] of this.pendingSends) {
      // A request that has not come back has not timed out. This timeout is
      // for the gap between the daemon accepting a message and the service
      // echoing it back; while the send itself is still running - an upload
      // to somebody else's host can take minutes - there is nothing to
      // declare failed, and declaring it anyway is what put a retry button
      // under a message that was still on its way.
      if (info.inFlight) continue
      if (now - info.ts < SEND_TIMEOUT_MS) continue
      const list = this.state.messagesByBuffer[info.bufferId] || []
      const echo = list.find((m) => m.id === clientId)
      if (echo?.pending) this.markSendFailed(clientId, 'timed out')
    }
  }

  /**
   * Gives up on a message that failed to send: it goes from the log and from
   * the books, and nothing is sent. Without this a failure stayed on screen,
   * with a retry button beside it, until the window was closed.
   */
  discardFailed(clientId: string): void {
    const info = this.pendingSends.get(clientId)
    if (!info || info.inFlight) return
    this.pendingSends.delete(clientId)
    const list = this.state.messagesByBuffer[info.bufferId] || []
    this.setMessages(info.bufferId, list.filter((m) => m.id !== clientId))
  }

  retrySend(clientId: string): void {
    const info = this.pendingSends.get(clientId)
    if (!info) return
    // The duplicate guard. Retrying a send that is still running sends the
    // message twice - and on a service with an upload in front of it,
    // uploads the file twice as well - because the first attempt is not
    // cancelled by pressing a button in front of it. Nothing here can stop a
    // request already with the daemon, so the only safe answer is not to
    // start a second one.
    if (info.inFlight) {
      this.toast('info', 'Still sending - give it a moment')
      return
    }
    const list = this.state.messagesByBuffer[info.bufferId] || []
    const echo = list.find((m) => m.id === clientId)
    if (!echo) return
    this.pendingSends.delete(clientId)
    this.setMessages(info.bufferId, list.filter((m) => m.id !== clientId))
    // Resend exactly what was sent: the original reply target and file, not
    // whatever the composer happens to hold now.
    void this.dispatchSend(
      info.bufferId,
      echo.pendingBody || echo.body,
      echo.replyTo ?? null,
      echo.pendingAttachment,
      echo.pendingSpoilers
    )
  }

  async editMessage(bufferId: string, messageId: string, body: string): Promise<void> {
    try {
      await window.moho.rpc('editMessage', { bufferId, messageId, body })
    } catch (e) {
      this.toast('error', `Edit failed: ${(e as Error).message}`)
    }
  }

  /** `forEveryone` false takes it from this computer alone, where the service can (Signal, Telegram). */
  async deleteMessage(bufferId: string, messageId: string, forEveryone = true): Promise<void> {
    try {
      await window.moho.rpc('deleteMessage', { bufferId, messageId, ...(forEveryone ? {} : { forEveryone }) })
    } catch (e) {
      this.toast('error', `Delete failed: ${(e as Error).message}`)
    }
  }

  /**
   * Reacting, shown immediately rather than when the service agrees.
   *
   * The pill used to change only when the gateway echoed the reaction back,
   * which made a click on a reaction-role message look like it had done
   * nothing at all: those bots take the reaction off again the moment they
   * grant the role, so the add and the removal both arrive and the row ends
   * up exactly as it started. People click again, and again.
   *
   * Showing it at once separates "this did not register" from "this
   * happened and was undone by somebody else" - and a failure puts the row
   * back, so an optimistic view never outlives being wrong.
   */
  async toggleReaction(bufferId: string, messageId: string, emoji: string, add: boolean): Promise<void> {
    const before = this.state.messagesByBuffer[bufferId]?.find((m) => m.id === messageId)?.reactions
    this.mapMessage(bufferId, messageId, (m) => ({
      ...m,
      reactions: applyOwnReaction(m.reactions ?? [], emoji, add)
    }))
    try {
      await window.moho.rpc('toggleReaction', { bufferId, messageId, emoji, add })
    } catch (e) {
      this.mapMessage(bufferId, messageId, (m) => ({ ...m, reactions: before }))
      this.toast('error', (e as Error).message)
    }
  }

  // --- misc -----------------------------------------------------------

  accountFor(bufferId: string): Account | undefined {
    const buffer = this.state.buffers.find((b) => b.id === bufferId)
    return buffer && this.state.accounts.find((a) => a.id === buffer.accountId)
  }

  /** The opened invitation to make an account has been used (or put aside). */
  clearXmppRegistration(): void {
    this.set({ xmppRegistration: null })
  }

  setActivePanel(panel: ActivePanel, joinPanelAccountId = ''): void {
    // A panel is somewhere else to be, and coming back should not find a room
    // still being looked at that nobody asked to keep.
    this.set({ activePanel: panel, joinPanelAccountId, ...(panel === '' ? {} : { peek: null }) })
  }

  /** Look into a room in the conversation pane, without joining it. */
  startPeek(target: PeekTarget): void {
    this.set({ peek: target, activePanel: '' })
  }

  stopPeek(): void {
    this.set({ peek: null })
  }

  /**
   * Join the room being looked at.
   *
   * The banner gives way to the box the moment this starts, but the box
   * belongs to a conversation and the room is not one yet - so the pane holds
   * the log it was showing until the room arrives from the daemon, and
   * [`followPeekJoin`] then opens it properly. A join that fails puts the
   * banner back, because the room is still only being looked at.
   */
  async joinPeeked(): Promise<void> {
    const peek = this.state.peek
    if (!peek || peek.joining) return
    this.set({ peek: { ...peek, joining: true } })
    // Not for ever: a join the server accepted and then never delivered would
    // otherwise leave a box that can never be typed into.
    setTimeout(() => {
      const now = this.state.peek
      if (now?.joining && now.roomId === peek.roomId) this.set({ peek: null })
    }, JOIN_GIVE_UP_MS + 1000)
    try {
      await this.joinMatrixRoom(
        peek.accountId,
        peek.alias || peek.roomId,
        peek.name || peek.alias || peek.roomId,
        peek.alias ? [] : [peek.via]
      )
    } catch (e) {
      const now = this.state.peek
      if (now?.roomId === peek.roomId) this.set({ peek: { ...now, joining: false } })
      throw e
    }
  }

  /** The room that was being joined has turned up: open it for real. */
  /** A join asked for from the join page, waiting for its conversation. */
  private openOnArrival: { accountId: string; until: number } | null = null

  /**
   * Joins, and opens what was joined once it exists.
   *
   * The join page used to ask and stay where it was, so somebody who had just
   * joined a channel - a first-time user, especially, with nothing else on
   * screen - went on looking at the form, and had to find the result on the
   * left for themselves. One already joined opens at once.
   */
  async joinAndOpen(accountId: string, name: string): Promise<void> {
    // As the conversation will be named: an IRC channel as typed, a Kick
    // streamer out of whichever form the handle came in.
    const typed = name.trim().toLowerCase()
    const wanted = typed.startsWith('#')
      ? typed
      : typed.replace(/^https?:\/\/(www\.)?kick\.com\//, '').replace(/^@/, '').replace(/[/?#].*$/, '')
    const existing = this.state.buffers.find(
      (b) => b.accountId === accountId && b.name.toLowerCase() === wanted && !isJoining(b)
    )
    if (existing) {
      void this.selectBuffer(existing.id)
      return
    }
    this.openOnArrival = { accountId, until: Date.now() + 20_000 }
    try {
      await window.moho.rpc('joinBuffer', { accountId, name })
    } catch (e) {
      this.openOnArrival = null
      this.toast('error', (e as Error).message)
    }
  }

  private followPeekJoin(data: { id: string; remoteId?: string }): void {
    const peek = this.state.peek
    if (!peek?.joining || !data.remoteId) return
    if (data.remoteId === peek.roomId || data.remoteId === peek.alias) void this.selectBuffer(data.id)
  }

  startReply(id: string, from: string, body: string): void {
    this.set({ replyingTo: { id, from, body }, replyPing: true })
  }

  toggleReplyPing(): void {
    this.set({ replyPing: !this.state.replyPing })
  }

  /** Opens a message of yours for editing where it stands. */
  startEdit(id: string): void {
    this.set({ editingId: id })
  }

  stopEdit(): void {
    if (this.state.editingId) this.set({ editingId: '' })
  }

  /**
   * Your last message in a conversation that can still be edited, or '' -
   * what Up arrow in an empty box reaches for. Only chat lines with text, and
   * not ones still being sent.
   */
  lastEditableOwn(bufferId: string): string {
    const list = this.state.messagesByBuffer[bufferId] || []
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i]
      if (m.isOwn && !m.pending && !m.failed && isChatKind(m.kind) && m.body.trim() && !m.id.startsWith('pending-')) return m.id
    }
    return ''
  }

  cancelReply(): void {
    this.set({ replyingTo: null })
  }

  /**
   * Aims the next message at one person, privately.
   *
   * Armed the way a reply is rather than asking for the text in a dialog: what
   * you are about to whisper is written the same way as anything else, with
   * the same box and the same history, and the only difference is where it
   * goes. Clears any reply, since a whisper is not a reply to the room.
   */
  startWhisper(target: string): void {
    this.set({ whisperingTo: target, replyingTo: null })
  }

  cancelWhisper(): void {
    this.set({ whisperingTo: null })
  }

  /**
   * Matrix rooms only, fetched once per buffer. Permissions rarely change
   * mid-session, and a stale cache is only ever advisory - the homeserver
   * still validates the action regardless of what's cached here.
   */
  private async refreshMatrixPermissions(bufferId: string): Promise<void> {
    if (this.state.matrixPermissions[bufferId]) return
    const account = this.accountFor(bufferId)
    // A room of a Steam chat group says what the account's roles allow there.
    if (account?.service === 'steam') {
      const ids = steamRoomIds(this.state.buffers.find((b) => b.id === bufferId))
      if (!ids) return
      try {
        const groups = await window.moho.rpc<SteamChatGroup[]>('steamChatGroups', { accountId: account.id, groupId: ids.group })
        // Not kept when the group is not known yet: asked again at the next opening.
        if (groups[0]) this.set({ matrixPermissions: { ...this.state.matrixPermissions, [bufferId]: { canRedactOthers: groups[0].mayModerate } } })
      } catch {
        /* advisory only */
      }
      return
    }
    if (account?.service === 'telegram') {
      try {
        const perms = await window.moho.rpc<RoomPermissions>('telegramPermissions', { bufferId })
        this.set({ matrixPermissions: { ...this.state.matrixPermissions, [bufferId]: perms } })
      } catch {
        /* advisory only */
      }
      return
    }
    if (account?.service === 'discord') {
      try {
        // Worked out from the roles the daemon has already: nothing is asked of Discord.
        const powers = await window.moho.rpc<{ canRedactOthers?: boolean }>('getDiscordPowers', { bufferId })
        // Only a yes is kept: the account's own roles can arrive after the first opening.
        if (powers.canRedactOthers) this.set({ matrixPermissions: { ...this.state.matrixPermissions, [bufferId]: { canRedactOthers: true } } })
      } catch {
        /* advisory only */
      }
      return
    }
    if (account?.service !== 'matrix') return
    try {
      const perms = await window.moho.rpc<RoomPermissions>('getMatrixRoomPermissions', {
        accountId: account.id,
        bufferId
      })
      this.set({ matrixPermissions: { ...this.state.matrixPermissions, [bufferId]: perms } })
    } catch {
      /* advisory only - a failure just means no moderation actions are offered */
    }
  }

  async closeBuffer(bufferId: string): Promise<void> {
    // A room of a Steam group cannot be left on its own: being in the group is what puts you in
    // its rooms. Closing one would only hide it until Steam next mentioned it, so what is offered
    // is leaving the group, asked about first.
    const room = this.state.buffers.find((b) => b.id === bufferId)
    if (room && room.kind === 'channel' && room.groupId?.includes('|steamgroup:')) {
      const group = this.state.groups.find((g) => g.id === room.groupId)
      if (group) this.requestLeave({ id: group.id, name: group.name, kind: group.kind })
      return
    }
    // Asked before the buffer goes, since afterwards there is nothing to ask.
    const sneedchat = this.accountFor(bufferId)?.service === 'sneedchat'
    try {
      await window.moho.rpc('partBuffer', { bufferId })
      if (this.state.activeBufferId === bufferId) this.set({ activeBufferId: '' })
      // Closing a Sneedchat room changes the account's room list, which the
      // Join page's ticks are drawn from.
      if (sneedchat) await this.refreshAccounts()
    } catch (e) {
      this.toast('error', (e as Error).message)
    }
  }

  private watchingPending = new Set<string>()

  /**
   * Starts watching somebody else's screen.
   *
   * Two separate things have to happen and only one of them is here: the
   * daemon is asked to join the stream and begin receiving, and the window
   * puts a decoder on the frames when they arrive. This does the first and
   * records the second's subject; the tile that draws it opens the decoder,
   * because the decoder needs a canvas and this has none.
   */
  async watchDiscordStream(
    accountId: string,
    userId: string,
    nick: string,
    where: { channelId: string; guildId?: string },
    silent = false
  ): Promise<void> {
    const key = `${accountId}|${userId}`
    if (this.state.discordWatching[key] || this.watchingPending.has(key)) return
    this.watchingPending.add(key)
    // Usually nothing: Discord announces a stream to its owner and tells
    // everybody else only that a voice state has `self_stream` set. So the
    // key is named from where the stream is and whose it is, which the roster
    // knows, and the daemon builds it - one definition of the shape rather
    // than a second one here.
    const streamKey = this.state.discordStreams[userId]
    try {
      const answer = await window.moho.rpc<{ streamKey: string }>('watchDiscordStream', {
        accountId,
        streamKey,
        userId,
        channelId: where.channelId,
        guildId: where.guildId
      })
      this.set({
        discordWatching: {
          ...this.state.discordWatching,
          [key]: { accountId, streamKey: answer.streamKey, userId, nick }
        }
      })
    } catch (e) {
      if (!silent) this.toast('error', `Couldn't watch that stream: ${(e as Error).message}`)
    } finally {
      this.watchingPending.delete(key)
    }
  }

  async stopWatchingDiscordStream(accountId?: string, userId?: string): Promise<void> {
    const current = this.state.discordWatching
    const targets: { key: string; entry: { accountId: string; streamKey: string; userId: string; nick: string } }[] = []
    for (const [k, entry] of Object.entries(current)) {
      if (accountId && entry.accountId !== accountId) continue
      if (userId && entry.userId !== userId) continue
      targets.push({ key: k, entry })
    }
    if (targets.length === 0) return
    const next = { ...current }
    for (const { key } of targets) delete next[key]
    this.set({ discordWatching: next })
    await Promise.all(
      targets.map(({ entry }) => {
        closeFeeds(feedStreamKey(entry.accountId, entry.streamKey))
        return window.moho
          .rpc('stopWatchingDiscordStream', { accountId: entry.accountId, streamKey: entry.streamKey })
          .catch(() => {
            /* the connection is going away regardless; nothing here can fix it */
          })
      })
    )
  }

  /**
   * Says something happened. How long it stays, and going away when the
   * pointer is not on it, is the stack's own business (components/Toasts.tsx):
   * a toast that vanished while being read was the old behaviour.
   */
  toast(kind: 'info' | 'success' | 'error', text: string, action?: ToastAction): void {
    this.set({ toasts: addToast(this.state.toasts, { id: ++this.toastSeq, kind, text, action }) })
  }

  dismissToast(id: number): void {
    this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) })
  }

  setDiscordLoginStatus(status: string): void {
    this.set({ discordLoginStatus: status, discordQrPath: '' })
  }

  /** Begin (or clear) a re-authentication of an existing Discord account. */
  setDiscordReauth(accountId: string): void {
    this.set({
      discordReauthAccountId: accountId,
      discordQrPath: '',
      discordLoginStatus: ''
    })
  }

  setSneedChatLoginStatus(status: string, pending = false): void {
    this.set({ sneedChatLoginStatus: status, sneedChatLoginPending: pending })
  }
  setMatrixLoginStatus(status: string): void {
    this.set({ matrixLoginStatus: status })
  }
}

export const store = new ChatStore()
