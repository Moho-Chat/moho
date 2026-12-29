// The nobilis wire contract, mirrored from nobilis/src/model.rs. Field names and
// shapes here are not negotiable - the daemon serializes exactly these.

export interface Account {
  id: string
  service: 'irc' | 'discord' | 'sneedchat' | 'matrix' | 'kick' | 'steam' | 'twitch' | 'telegram' | 'stoat' | 'fluxer' | 'mattermost' | 'rocketchat' | 'googlechat' | 'xmpp' | 'signal' | 'jabber' | 'slack'
  displayName: string
  /**
   * How the user is presenting: "online" | "idle". Distinct from
   * `state`, which is whether the connection is up.
   */
  status?: string
  /** What it says beside the status, where the service has a place for that. */
  statusText?: string
  /**
   * Shown as idle because the person stepped away, not because they chose it:
   * `status` then reads idle while what they chose is online.
   */
  autoIdle?: boolean
  state: string
  /** Whether the user explicitly disconnected this account, persisted across restarts. */
  disconnected?: boolean
  autojoin: string
  hasNickservPassword: boolean
  saslEnabled: boolean
  saslUsername: string
  allowPlaintextSasl: boolean
  /**
   * Whether to reconnect to log in when SASL comes back mid-connection and the
   * server will not take a login on the live connection. IRC-only.
   */
  reconnectForSasl: boolean
  /** Which SASL mechanism this account is pinned to, or '' for the default. */
  saslMechanism: string
  /**
   * Whether a TLS client certificate is configured for SASL EXTERNAL.
   *
   * The path itself is deliberately not reported: a frontend never needs it,
   * and it names a file on whichever machine the daemon runs on rather than
   * this one.
   */
  hasSaslCertificate: boolean
  /**
   * The nick this account is using right now, for IRC.
   *
   * Not the configured one: a session that landed on the alt nick is using
   * that until GHOST reclaims the real one. Needed to tell which row in a
   * member list is you, and therefore whether you hold op.
   */
  currentNick: string
  /** Words that highlight a message on this account, besides its own name. */
  highlightKeywords?: string[]
  /**
   * Whether the connection is encrypted. Only IRC is ever false - every other
   * service here is HTTPS or WSS by construction.
   */
  ssl: boolean
  hasPassword: boolean
  avatarUrl?: string
  sneedchatRooms?: SneedChatRoom[]
  torMode?: string
  torProxy?: string
  useTor: boolean
  /**
   * Where this account's traffic goes (#257): "clearnet"; "service", the
   * connection and the media the daemon fetches for it; or "strict", that
   * and everything the window loads for its conversations.
   */
  routeLevel?: 'clearnet' | 'service' | 'strict'
  hasKeyBackup: boolean
  /**
   * Matrix only: a media server for room calls, where the homeserver names
   * none of its own. Absent on every other service, and on a Matrix account
   * that has not been given one - which is the ordinary case, since most
   * homeservers do name one.
   */
  rtcFocusUrl?: string
  /**
   * Matrix only: whether this account uses sliding sync where the homeserver
   * offers it. Off unless somebody turned it on - it replaces the whole of how
   * the account talks to its server, so it is not taken automatically.
   */
  slidingSync?: boolean
  /**
   * Matrix only: whether this account keeps a dehydrated device, so room keys
   * shared while a login did not exist are not simply lost.
   */
  dehydration?: boolean
  /**
   * Twitch only: whether this account holds a twitch.tv website session for playing video as the person
   * (their Turbo, their subscriptions). A yes or a no; the session itself never leaves the daemon.
   */
  webSession?: boolean
  /**
   * Twitch only: whether this account was signed in with the rights to moderate (remove messages, time
   * out, ban, change a room's modes) and to whisper. Off unless the person turned it on.
   */
  moderation?: boolean
  /**
   * IRC only: whether this connection carries reactions - the server relays client tags (`message-tags`)
   * and its CLIENTTAGDENY does not refuse `+draft/react`. False while the connection is down.
   */
  reactions?: boolean
  /** XMPP only: why a stopped account stopped - `password`, `certificate`, `certificate-changed` or `setup`. */
  stopReason?: string
}

export interface SneedChatRoom {
  /** The room's uuid on Ephyra Chat (an account from the old chat may still hold a number, as text, until it next connects). */
  id: string
  name: string
}

/** On-demand connection state for a Kick or Twitch channel. */
export type ChannelState = 'idle' | 'connecting' | 'connected' | 'failed'

/** Where stored chat ended right before an idle channel began connecting. */
export interface PriorChatEnd {
  messageId: string
  ts: number
}

/** Daemon-wide per-service autojoin-all switches for Kick and Twitch. */
export interface ChannelPrefs {
  kickAutojoinAll: boolean
  twitchAutojoinAll: boolean
}

/** `id` is "<accountId>|<name>"; Discord channel names are "Guild/#channel". */
export interface Buffer {
  id: string
  accountId: string
  kind: 'channel' | 'dm' | 'server'
  name: string
  lastActivityTs: number
  avatarUrl?: string
  /** What the conversation says it is for, where the service has such a thing. */
  topic?: string
  /**
   * Why nothing can be written here, when that is so - a channel this account
   * may read but not write in, or Discord's own notices. Absent where it can.
   */
  readOnly?: string
  /** Seconds between messages when slow mode is enabled and applies to this account. */
  slowmodeSecs?: number
  /** A Discord forum: a list of posts, each a thread, not a conversation. */
  forum?: boolean
  /** Marked by its service as for adults only (a Fluxer channel's age restriction). */
  ageRestricted?: boolean
  /**
   * What the service counts as unread here, where it keeps a count this window could not work out (a Telegram topic
   * never opened here): a starting point for the count, which then follows live messages.
   */
  unreadSeed?: number
  /** How many of those mention this account. */
  mentionsSeed?: number
  /** Kick and Twitch channels only: on-demand connection state. */
  channelState?: ChannelState
  /** Why an on-demand channel failed to connect when `channelState` is `failed`. */
  channelStateError?: string
  /** Where stored chat ended right before the current connection began. */
  priorChatEnd?: PriorChatEnd
  /** Kick and Twitch channels only: whether this channel joins automatically on startup. */
  autojoin?: boolean
  /** Kick and Twitch channels only: whether to notify when this channel goes live. */
  notifyLive?: boolean
  /** Matrix only - absent, not false, for protocols with no encryption concept. */
  encrypted?: boolean
  /**
   * An IRC channel's own modes, as the server writes them - `+mnt`.
   *
   * Absent until the server has said, which it does on join and on every
   * change. Carried because it answers "why can I not speak here" before the
   * question is asked: `+m` is moderated, `+i` invite-only.
   */
  channelModes?: string
  /** Which rail entry this buffer sits under. */
  groupId?: string
  /** The service's own heading for this buffer - a Discord category. */
  category?: string
  /**
   * The service's own id for this buffer - a Discord channel id. What a
   * `<#id>` in a message body is matched against, so it can be drawn as the
   * channel's name and opened when clicked.
   */
  remoteId?: string
  /** Where the service orders it: category rank and channel rank folded. */
  position?: number
  /**
   * What this conversation is set to: every message, only what mentions you,
   * or nothing. Absent is the default, which says nothing at all.
   *
   * Kept on the account where the service has a setting for it (Matrix push
   * rules, a Discord channel override), so a change made on a phone arrives
   * here and one made here arrives there; kept by the daemon everywhere else.
   * The window draws and offers it the same either way - it is the daemon's
   * to decide what a level means for a message, and this is only its answer.
   */
  notify?: 'all' | 'mentions' | 'direct' | 'mute'
  /**
   * What actually applies, where that is not what was set on this
   * conversation: a channel left on its default inside a server somebody muted
   * is silent. Absent when it is the same as `notify`.
   */
  notifyApplied?: 'default' | 'all' | 'mentions' | 'direct' | 'mute'
  /**
   * Starred on the account itself - Matrix's `m.favourite` tag today.
   *
   * Separate from this window's pin because it was very likely set in another
   * client, and finding it honoured here is the whole point of a tag that
   * travels. Both lift a conversation to the top of the list.
   */
  favourite?: boolean
  /**
   * The other end of the same idea: `m.lowpriority`, a room the account has
   * pushed to the bottom. Not muted - it still says when somebody speaks, it
   * just stops competing for the top of the rail.
   */
  lowPriority?: boolean
  /**
   * This conversation is the service itself talking to the account.
   *
   * Matrix's server notices room - a terms-of-service change, a quota, an
   * account restriction. Marked because it otherwise looks exactly like an
   * ordinary room from a stranger, and because it cannot be left: the server
   * refuses, so offering to leave it is offering something that fails.
   */
  serviceRoom?: boolean
  /** A glyph drawn in front of the name in the list: Telegram's broadcast channels and bots. */
  nameIcon?: string
  /**
   * Set while the buffer exists but the service has not yet said what is in
   * it - a Matrix room between joining it and its first sync. The list draws
   * a spinner against it and the empty room says so rather than looking like
   * a room with nothing in it.
   */
  syncing?: boolean
  /**
   * Set while this conversation's own connection is not up though its
   * account's is - a Sneedchat room that cannot connect, an IRC channel that
   * refused the join, a Kick channel still being looked up. See
   * lib/bufferlink for how it combines with the account's state.
   */
  link?: {
    state: 'connecting' | 'down'
    detail?: string
    /** tor | site | chat | refused */
    cause?: string
  }
  /**
   * A warning the service has put on this conversation, drawn over it until it
   * is dismissed - Steam's "this person may not be who they appear to be".
   * Gone when dismissed, and back if the service raises it again.
   */
  notice?: {
    /** suspicious */
    kind: string
    text: string
  }
}

/**
 * One entry in the server rail: a Discord guild, a Matrix space, an account's
 * direct messages, or - for protocols with no such concept - the account.
 */
export interface BufferGroup {
  id: string
  accountId: string
  /** Which brand mark to fall back to when there is no icon. */
  service: string
  kind: 'guild' | 'space' | 'dms' | 'account'
  name: string
  /** A local path nobilis already fetched, absent when there is no icon. */
  iconUrl?: string
  position: number
  /**
   * Set while this account has joined but cannot speak yet - Discord's
   * membership screening, where a server wants its rules agreed to first.
   * Absent means no gate, which is the ordinary case.
   */
  pending?: boolean
}

/** A microphone or a set of speakers the sound server offers. */
export interface AudioDevice {
  /** The sound server's own name: stable, and what a stored choice keys on. */
  id: string
  /** What to show a person. */
  name: string
  kind: 'input' | 'output'
  isDefault: boolean
}

/**
 * Which devices voice uses and whether it is silenced.
 *
 * One set per machine rather than per account: there is one microphone and
 * one pair of speakers, whatever you are signed in to.
 */
export interface VoicePrefs {
  /** Device ids, or absent for whatever the sound server defaults to. */
  input?: string
  output?: string
  micMuted: boolean
  deafened: boolean
  /** A call's overall loudness, 1 as it arrives, up to 2. */
  outputVolume?: number
  /** People turned up or down, by Discord user id. Absent is 1. */
  userVolumes?: Record<string, number>
  /** Echo cancellation on a Discord call's microphone. Absent is on. */
  echoCancellation?: boolean
  /** Noise suppression on it. Absent is on. */
  noiseSuppression?: boolean
}

/** Someone sitting in a voice channel. */
export interface VoiceMember {
  userId: string
  nick: string
  isSelf: boolean
  /**
   * Their picture, where one has been seen. A call is mostly faces, and a
   * grid of coloured initials is legible without being who is in the room.
   *
   * Absent for somebody we have only ever seen in a voice channel and never
   * heard from: a direct call's voice states carry no user object to read one
   * out of, so the fallback initial is the honest answer until they speak in
   * the conversation.
   */
  avatarUrl?: string
  /**
   * Sharing a screen or window - Discord's "Go Live". Independent of `video`,
   * which is a camera; somebody can be doing both, and the two look nothing
   * alike to whoever is watching.
   *
   * All four are optional because a daemon older than this field does not
   * send them, and a client has to keep working against one.
   */
  streaming?: boolean
  video?: boolean
  muted?: boolean
  deafened?: boolean
  /** On a stage: in the audience rather than among the speakers. */
  suppressed?: boolean
  /** On a stage: has asked to speak, or been invited up. */
  handRaised?: boolean
}

/**
 * A file somebody has offered over IRC, from the offer through to it being
 * on disk.
 *
 * One type for both because they are one thing to whoever is watching - a
 * file arriving - and being offered is its first state rather than a
 * different kind of object.
 */
export interface DccTransfer {
  id: string
  accountId: string
  /**
   * What this row is: a file over DCC, or a conversation being written to
   * disk. They share a list because they are the same thing to somebody
   * waiting - a long job with a size, a rate and a way to call it off - and
   * differ only in how they are described.
   *
   * Absent on a row from a daemon older than exports, which can only ever
   * have been a DCC file.
   */
  kind?: 'dcc' | 'export' 
  /**
   * Which way it is going. Sending and receiving differ in almost nothing
   * else, so they share a list - what somebody wants to see is their
   * transfers, not two separate accounts of them.
   */
  outgoing: boolean
  /** Who offered it, or who it is going to. */
  from: string
  /**
   * What it will be called on disk. Derived by the daemon from what they
   * said, never taken from it: a name off the network cannot be allowed to
   * decide where a file lands.
   */
  fileName: string
  /**
   * What they called it. Shown beside `fileName` where the two differ, so a
   * name that had to be changed is visible rather than quietly substituted.
   */
  rawName: string
  size: number
  received: number
  /** Bytes a second over the last interval, while it is running. */
  rate: number
  state: 'offered' | 'receiving' | 'sending' | 'paused' | 'done' | 'declined' | 'failed'
  /** Where it landed, once it has. */
  path?: string | null
  /** Why it failed, or why it was turned down. */
  error?: string | null
  /** When it started, in seconds. Absent from a daemon older than the history being cleared by age. */
  startedAt?: number
}

/** What receiving files is allowed to do. Lives with the daemon, which is what writes them. */
export interface DccPrefs {
  directory?: string | null
  maxBytes: number
  maxTransfers: number
  /** Bytes a second across every transfer at once; 0 is unlimited. */
  maxRate: number
  autoAccept: boolean
  /** What to publish as this machine's address when sending; blank is automatic. */
  advertisedIp?: string | null
  /** Where files will actually land, with the platform default filled in. */
  resolvedDirectory?: string
}

export interface VoiceChannel {
  id: string
  name: string
  /** 0 means no limit. */
  userLimit: number
  /** How many people other than us. */
  occupants: number
  /** Nobody else is in it, which is what the empty-only join rule tests. */
  empty: boolean
  /**
   * Who is in it. Optional because a daemon older than this field simply does
   * not send it - and the client has to keep working when it doesn't, since
   * the daemon can be a separately built binary or one already running from
   * before an upgrade.
   */
  members?: VoiceMember[]
  /** A stage: speakers and an audience rather than a room everybody talks in. */
  stage?: boolean
  /** The heading it is under, by the name the text channels carry as their `category`; null for one under none. */
  category?: string | null
  /** Its place in the list, in the numbers the text channels carry as their `position`. */
  position?: number
  /** What a stage is about, while it is live. */
  topic?: string
}

/**
 * A conversation that is ringing.
 *
 * Deliberately no name or picture: which conversation it is, is the answer,
 * and the buffer already carries how to draw the person it is with.
 */
/** A Signal call as RingRTC (in main) has it - see main/signal-calls.ts. */
export interface SignalCallState {
  accountId: string
  bufferId: string | null
  remote: string
  callId: string
  incoming: boolean
  video: boolean
  state: 'ringing' | 'connecting' | 'connected' | 'reconnecting' | 'ended'
  remoteAudio: boolean
  remoteVideo: boolean
  audioMuted: boolean
  videoMuted: boolean
  sharing?: boolean
  ended?: string
}

/** A Signal group call as RingRTC (in main) has it. */
export interface SignalGroupCallState {
  accountId: string
  bufferId: string
  joinState: 'idle' | 'joining' | 'pending' | 'joined' | 'ended'
  connected: boolean
  participants: { demuxId: number; userId: string; audioMuted: boolean; videoMuted: boolean }[]
  audioMuted: boolean
  videoMuted: boolean
  sharing: boolean
  raisedHands: number[]
  ownDemuxId?: number
  pending: string[]
  ended?: string
  /** A call link's call (no group): its name and address. */
  callLink?: { name: string; link: string }
}

/** A Signal call link, as RingRTC reads it from the calling server. */
export interface SignalCallLink {
  link: string
  /** Its root key, base64: how the account's list names it. */
  rootKey: string
  name: string
  /** Whether people ask to be let in. */
  approval: boolean
  revoked: boolean
  expires: number
  /** Whether this account made it (and can change it or take it down). */
  admin: boolean
}

/** Somebody ringing a Signal group's call. */
export interface SignalGroupRing {
  accountId: string
  groupId: string
  ringId: string
  sender: string
  bufferId: string | null
}

export interface IncomingCall {
  accountId: string
  bufferId: string
  channelId: string
  ringing: boolean
  /** The offer carries a camera (Signal says so). */
  video?: boolean
  /** Nothing in moho can take this call (Signal): it is answered on the phone, and can only be silenced here. */
  answerElsewhere?: boolean
  /** The call's id: Signal's as RingRTC knows it, Rocket.Chat's as its server does. */
  callId?: string
}

/** What a Rocket.Chat conversation's call button can do: `name` is the conference provider's, null where the server has none. */
export interface RocketChatCallOffer {
  name: string | null
  /** Whether the provider takes the microphone's and camera's state along. */
  capabilities: { mic?: boolean; cam?: boolean }
  canStart: boolean
  /** The call being placed in it, if one is. */
  calling: string | null
}

/** A Rocket.Chat call ringing at the other end. */
export interface RocketChatCalling {
  callId: string
}

/** Where an account is currently connected in voice. */
export interface VoiceSession {
  accountId: string
  /** Absent on a one-to-one call, which belongs to no guild. */
  guildId?: string
  channelId: string
  channelName: string
  /** A call with a person rather than a room. */
  isDirect: boolean
  /** The conversation the call is in, where one is known. */
  bufferId?: string
  /** A stage channel: speakers and an audience. */
  stage?: boolean
  /** The rail entry this belongs to, where its id is not a Discord guild's: a Steam group. */
  railId?: string
}

export interface ReplyPreview {
  id: string
  from: string
  body: string
  /**
   * Whether `id` names a thread rather than one message being answered.
   *
   * The same field carries both because the protocol says both the same way.
   * What differs is what can be done with it: a reply points at something, a
   * thread is somewhere, and only the second can be opened and continued.
   */
  thread?: boolean
  /**
   * Whether this names a message brought here rather than one being answered.
   *
   * The same field carries both because Discord says both the same way - a
   * reference to another message - and only its `type` tells them apart. What
   * differs on screen is the whole meaning: a reply points back at something,
   * a forward is somebody else's message arriving.
   */
  forwarded?: boolean
  /**
   * The message a whole chain of replies grew from, where the service groups
   * them into a thread (Kick does).
   *
   * Unlike `thread`, `id` here is still the message that was answered - this
   * says which thread that message is part of, and a reply can be both.
   */
  threadRoot?: string
  /** The conversation (a buffer id) the answered message is in, when it is not this one: Telegram can answer a post in another channel. */
  chat?: string
}

/**
 * A message the service took down and the daemon kept.
 *
 * Whether to show it, strike it through or put a notice in its place is the
 * window's choice (`kick.removedMessages`), so the text is still here.
 */
export interface Moderated {
  /** Whether the service's automatic moderation did it, rather than a person. */
  ai?: boolean
  /** The rules it was said to break. */
  rules?: string[]
  /** Set by the window, never the daemon: this message's text has been swapped for a notice. */
  replaced?: boolean
}

/**
 * Somebody who has read a conversation as far as a particular message.
 *
 * Matrix calls this a read receipt and is the only protocol here that
 * publishes one, but nothing in the shape is Matrix's: Discord and Sneedchat
 * both know the same fact and could fill this in without the frontend
 * learning a second way to draw it.
 */
export interface MessageReader {
  userId: string
  nick: string
  avatarUrl?: string
}

export interface Reaction {
  emoji: string
  count: number
  /** Whether this account is among the reactors. */
  me: boolean
  /** Custom Discord emoji only: build the CDN URL with .gif rather than .png. */
  animated?: boolean
}

/** One control on a message: a button, or a menu to pick from. */
export interface MessageComponent {
  kind: 'button' | 'select'
  /** What the service calls it, sent back when it is used. Links have none. */
  customId?: string
  label?: string
  /** primary | secondary | success | danger | link */
  style?: string
  /** Where a link button goes, instead of telling anybody it was pressed. */
  url?: string
  disabled?: boolean
  emoji?: string
  options?: { value: string; label: string; description?: string }[]
  placeholder?: string
  /** Which row it was laid out on. */
  row?: number
}

export interface Embed {
  title?: string
  description?: string
  /** Discord's own decimal RGB value, rendered as a left accent bar. */
  color?: number
  timestamp?: string
  url?: string
  /**
   * The picture on the card, as a local path.
   *
   * A link preview is mostly its picture. Matrix's homeserver-side unfurling
   * answers with an mxc URI needing a token no window holds, so the daemon
   * fetches it and what arrives here is the file. Discord's own embeds carry
   * none of these - their thumbnails come through the message's media
   * sniffing and are paired with the card separately.
   */
  imageUrl?: string
  /** Who serves what the card is about - "YouTube" - shown small, first. */
  provider?: string
  /** Who made it: a video's channel. */
  author?: string
  /** The colour the service draws that name in, as `#rrggbb`. */
  authorColor?: string
  /** The labelled lines under the description. */
  fields?: { name: string; value: string }[]
  /** The small line along the bottom. */
  footer?: string
  /** A button along the bottom of the card. With no address it is drawn and goes nowhere. */
  cta?: { label: string; url?: string }
  /**
   * "notice" for the platform's own notices to an account; "gif" for a moving
   * picture that was linked, drawn as the picture and not as a card; and
   * "kicks" and "gift-sub" for what somebody did on a Kick stream - `author`
   * is who, `title` the amount, and for a gift `description` is who received
   * it, one name to a line - drawn as the card Kick draws it. "call" is a call in the history: `title` how it went,
   * `description` how long it lasted, `icon` its glyph and `target` "voice" or "video", the same as the body says.
   */
  kind?: string
  /** For a "gif": the video or image to play as it stands, which is not the page that was linked. */
  mediaUrl?: string
  /** Whether `mediaUrl` is a video or a picture, as the daemon knows it. */
  mediaKind?: 'video' | 'image'
  /** What the card is about, where it is about one thing: an invite's server, by id. */
  target?: string
  /** Its size, so the row is laid out before it has loaded. */
  width?: number
  height?: number
  /** A glyph for the heading. */
  icon?: string
}

/**
 * A file attached to a message, described rather than inlined into the body.
 *
 * `path`/`thumbnailPath` are local cache files nobilis has already fetched -
 * the only route to media behind Tor, a Matrix access token, or E2EE
 * decryption. `url` is the remote original: directly loadable for Discord,
 * but not for Sneedchat or Matrix, which is what the local paths are for.
 */
export interface Attachment {
  /** `lottie` is a Discord sticker drawn as a vector animation. */
  kind: 'image' | 'video' | 'audio' | 'file' | 'lottie'
  mimetype?: string
  filename?: string
  size?: number
  /** Intrinsic dimensions, used to reserve layout space before bytes arrive. */
  width?: number
  height?: number
  blurhash?: string
  path?: string
  thumbnailPath?: string
  url?: string
  /** How long the recording runs, where the service says. */
  durationSecs?: number
  /**
   * The picture of the sound, as the sender's client drew it: Discord sends up
   * to 256 base64'd bytes, each one an amplitude sample.
   */
  waveform?: string
  /**
   * Somebody spoke this rather than attaching a file of it - the service's own
   * flag, not a guess from the mimetype.
   */
  voice?: boolean
  /**
   * The service is still converting the file: nothing to show yet, but the row
   * keeps its place (`width` x `height`, as the service will draw it) and says
   * so. Replaced by the finished attachment when it arrives.
   */
  processing?: boolean
  /**
   * A GIF that was linked, to be played like one - silent, looping, without a
   * player's controls. Only ever set by the window itself, from an embed.
   */
  gif?: boolean
}

export interface Message {
  id: string
  bufferId: string
  from: string
  body: string
  ts: number
  isAction: boolean
  isHighlight: boolean
  kind: string
  replyTo?: ReplyPreview
  edited?: boolean
  /** When the edit was seen, in Unix seconds; absent for one that was already there. */
  editedTs?: number
  reactions?: Reaction[]
  isOwn?: boolean
  avatarUrl?: string
  embeds?: Embed[]
  /**
   * Files attached to this message. Absent on scrollback recorded before
   * nobilis described attachments separately - those messages still carry
   * their media as URLs inside the body, which link unfurling picks up.
   */
  attachments?: Attachment[]
  /**
   * The sender's own formatted version of `body`, where the protocol carries
   * one (Matrix's `formatted_body`). Restricted HTML, and still untrusted -
   * render it through RichText's whitelist like anything else. `body` stays
   * the plain-text fallback and is what search reads.
   */
  html?: string
  /**
   * Buttons and menus under the message, where the service has them.
   *
   * Discord calls these components, and on a great many servers they are the
   * message: a bot posts a line of prose and the thing it is for is the
   * button below it.
   */
  components?: MessageComponent[]
  /** Present once the service has removed the message. */
  moderated?: Moderated
  /** How far one of the account's own messages got, where the service says (Signal). Only moves forward. */
  delivery?: 'sent' | 'delivered' | 'read'
  /** Matrix only - the sender's full MXID, for targeting moderation actions. */
  senderId?: string
  /**
   * The colour this service says the sender's name should be.
   *
   * Kick gives everybody one and it is half of how a busy chat is read.
   * Overrides the colour the client derives from the nick, rather than
   * replacing that mechanism — IRC has no such thing and still needs it.
   */
  senderColor?: string
  /** What the sender has earned in this channel. Empty where the service has no such idea. */
  badges?: MessageBadge[]
}

/** presenceChange's member shape. `userId`/`powerLevel` are Matrix-only. */
/**
 * What is known about a person, from whichever service they belong to.
 *
 * Every field is optional because every service answers a different subset:
 * IRC knows an idle time and no account age, Discord knows the day the
 * account was made and nothing about idleness, Matrix knows a power level.
 * The card draws what it was given rather than a fixed form with holes in it.
 */
export interface Profile {
  service: string
  accountId: string
  /** The service's own id, where it has one distinct from the name. */
  id?: string
  /** What to call them - the display name if there is one, else the handle. */
  name: string
  /** The handle underneath the display name, when they differ. */
  handle?: string
  avatarUrl?: string
  /** Unix seconds. When the account itself came into being. */
  createdTs?: number
  /** Unix seconds. When they joined this server, guild or room. */
  joinedTs?: number
  /** Unix seconds. When they were last seen doing anything. */
  lastActiveTs?: number
  /** Private note the local account saved on this person (Fluxer). */
  userNote?: string
  /** Seconds since they last spoke or typed, where the service counts that. */
  idleSeconds?: number
  /** Their standing here, in the service's own words - "Moderator", "Op". */
  roles?: string[]
  /** Whether that standing includes moderating this place. */
  isModerator?: boolean
  /** The away message, for a service with away. */
  away?: string
  /** Presence word - "online", "idle", "dnd", "offline". */
  status?: string
  /** What they are doing, where the service says: a game, a track, or words they wrote. */
  activity?: Activity | null
  /** Rooms or channels shared with them, where the service will say. */
  channels?: string[]
  /** Anything else worth showing, already phrased for a person to read. */
  extra?: { label: string; value: string }[]
  /** The names they have had, newest first, where the service keeps them; `when` is the service's own words for the moment. */
  nameHistory?: { name: string; when: string }[]
  /** Set while the service is still being asked; the card fills in. */
  pending?: boolean
  /** Signal: whether this account marked their safety number verified, and whether it blocks them. */
  signalVerified?: boolean
  /** Their safety number changed after it was verified: sends wait until it is looked at. */
  signalUnconfirmed?: boolean
  signalBlocked?: boolean
  /** What they are to this account where the service keeps friends: Friend, Blocked, Incoming, Outgoing or None (Fluxer). */
  relationship?: string
}

/** What somebody is doing, as a line under their name. */
export interface Activity {
  /** Decides the little picture before it: a gamepad, a note, or none. */
  kind: 'game' | 'music' | 'custom'
  /** The game, the track, or the words. */
  text: string
}

export interface Member {
  nick: string
  prefix?: string
  away?: boolean
  userId?: string
  /**
   * `user@host`, where the network says. IRC only, and absent until somebody
   * has told us — a WHO on join, `userhost-in-names`, or a line from them.
   *
   * Carried because it is what identifies a *person* rather than a name: a
   * nick is theirs only while they hold it, and an ignore or a ban keyed on
   * one is undone the moment they change it.
   */
  host?: string
  /**
   * The services account they are signed in to, where the network says.
   *
   * Distinct from the nick: anybody can take a free nick, and only the
   * account holder can be identified to it.
   */
  account?: string
  /** The network's own word that this one is a program, not a person. */
  bot?: boolean
  /** The roles this person holds here, by name. Discord only. */
  roles?: string[]
  /** The highest role they hold that is listed apart, which the list files them under (Fluxer), with its rank: higher first. */
  hoist?: string | null
  hoistRank?: number | null
  /** The colour of their highest coloured role, for their name (Fluxer). */
  colour?: string | null
  /** Timed out in this community: they cannot talk until it ends (Fluxer). */
  timedOut?: boolean
  /** What a room calls them (XMPP hats): titles the room gave this person, drawn as badges. */
  hats?: string[]
  /** What they are to this account where the service keeps friends: "Friend", "Blocked", "None"... Stoat only. */
  relationship?: string
  powerLevel?: number
  /**
   * The protocol's own presence word - "online", "idle", "dnd", "offline".
   * Only sent by protocols that actually report presence, so its presence
   * (rather than any service name) is what tells a client the roster can be
   * split into online and offline.
   */
  status?: string
  /**
   * What they are doing, said under their name: a game, a track, or a status
   * they wrote themselves. Only where the service says; absent when the dot is
   * the whole answer.
   */
  activity?: Activity | null
  /** Their picture, where the service has one in its member list. */
  avatarUrl?: string
  /** Steam: which kind of client they are on, and when they were last seen (unix seconds). */
  client?: string
  lastSeen?: number
  /** Steam: what the game they are in says about what they are doing. */
  rich?: string
}

export interface Protocol {
  id: string
  name: string
}

/** One custom Discord emoji usable in a given buffer's guild. */
export interface MessageBadge {
  /** `moderator`, `subscriber`, `verified`, `og`, `vip`, `founder`… */
  type: string
  /** What the service calls it, which is what a tooltip should say. */
  text: string
  /** Months subscribed, for the badges that count. */
  count?: number
  /**
   * A picture to draw it with, for the badges Kick sends as one - level,
   * event and founder badges, a channel's own. Drawn instead of the word.
   */
  image?: string
}

export interface CustomEmoji {
  id: string
  name: string
  animated: boolean
  /**
   * Where the picture is, for a service whose emote ids do not imply it.
   *
   * Discord's do - the id alone builds a CDN URL - so its emoji carry no
   * `url` and the client derives one. Kick's are on a different host with a
   * different shape, so the daemon says outright rather than the client
   * keeping a second rule about a second service's CDN.
   */
  url?: string
  /**
   * Subscriber-only, and this account is not subscribed to that channel.
   *
   * Shown rather than hidden: knowing what a subscription would get you is
   * most of the reason the tier exists. It gates sending only - a locked emote
   * still renders in everybody's messages, including this account's view of
   * them.
   */
  locked?: boolean
  /** Which set it belongs to, as a heading in the picker. */
  set?: string
}

export interface SneedchatSmilie {
  label: string
  aliases: string[]
  /** Filename within the client's bundled sneedchat-smilies/ resource dir (the bundled table). */
  file?: string
  /** The cached picture, `file://...` (the chat's own emoticons, once read). */
  path?: string
}

/** What the account may do in a Sneedchat room (`sneedchatPowers`). */
export interface SneedchatPowers {
  post: boolean
  react: boolean
  whisper: boolean
  moderate: boolean
  frozen: boolean
  /** A side room the chat calls a group (absent from an older daemon). */
  group?: boolean
  /** This account may rename the group and remove people from it: it owns it, or nobody does. */
  runGroup?: boolean
}

/** A Kiwi Farms room's featured stream (`getSneedchatStream`, the `sneedchatStream` event). */
export interface SneedchatStream {
  provider: 'youtube' | 'twitch' | 'kick' | 'rumble'
  providerName: string
  source: string
  /** Its page on the provider's site. */
  url: string
  /** The provider's player for a frame here, or null where it cannot play in one (Twitch). */
  player: string | null
  /** This account is watching it with the room. */
  watching: boolean
}

export interface MatrixDevice {
  deviceId: string
  displayName?: string | null
  verified: boolean
}

/** One entry from `listDiscordFriends` (a type-1 relationship). */
export interface DiscordFriend {
  userId: string
  username: string
  globalName?: string | null
  avatarUrl?: string | null
  status?: string
  /**
   * Whether this is a friend, somebody asking to be one, or somebody being
   * asked. The three are answered differently, and an incoming request that
   * is not shown is one that cannot be answered.
   */
  kind?: 'friend' | 'incoming' | 'outgoing'
}

/** One emoji in a Matrix SAS comparison. */
export interface SasEmoji {
  symbol: string
  description: string
}

/** A room this account has been invited to and has not answered. */
export interface MatrixInvite {
  roomId: string
  name: string
  inviter: string | null
  avatarUrl: string | null
  isDirect: boolean
  /** Says who asks and for what, where the service has more to say than "invited you to this room". */
  detail?: string
}

/** A link to a Fluxer community or group that somebody sent the account, offered as an invitation until answered. */
export interface FluxerInviteOffer {
  code: string
  /** The community's id, or the group's channel id. */
  target: string
  group: boolean
  name: string
  iconUrl: string | null
  members: number | null
  fromId: string
  fromName: string
}

/**
 * Somebody who has asked to be this account's friend and is waiting to be
 * answered. Offered in the rail beside a Matrix room's invitation, because it
 * is the same kind of thing: a request that expires when it is answered.
 */
export interface FriendRequest {
  /** The service's own id for the person. */
  id: string
  name: string | null
  avatarUrl?: string | null
  /** What the request says about itself, where the service says more than that it was made (XMPP: their words, their server's). */
  detail?: string
}

export interface MatrixVerification {
  accountId: string
  verificationId: string
  state?: string
  emoji?: SasEmoji[]
  /**
   * Who is on the other end.
   *
   * For one of your own sessions this is you and the device is the
   * interesting half; for somebody else it is the whole point - a dialog
   * that cannot say whose emoji these are is one nobody should press yes on.
   */
  otherUser?: string
  otherDevice?: string | null
  isSelf?: boolean
  /** Set on an incoming request that has not been answered yet. */
  fromUser?: string
  /**
   * Somebody else asked, and it has not been answered: it is waiting on the
   * Invitations tile rather than showing as a dialog. Cleared once it is.
   */
  incoming?: boolean
  fromDevice?: string
}

export interface RoomPermissions {
  canRedactOthers?: boolean
  canKick?: boolean
  /** IRC only: whether the local user may give or take channel ranks. */
  canOp?: boolean
  canBan?: boolean
  canMute?: boolean
}

/** A push frame: `{event, data}`. */
export interface NobilisEvent {
  event: string
  data: any
}

export interface GoogleChatHuddleParticipant {
  userId: string
  name: string
  avatarUrl?: string | null
}

export interface GoogleChatHuddle {
  bufferId: string
  messageId: string
  meetingUrl: string
  meetingCode: string
  starterId: string
  starterName: string
  participants: GoogleChatHuddleParticipant[]
  startedAt: number
  active: boolean
  /** A huddle is Workspace's; anything else held on Meet is a call. Absent from a daemon that does not tell them apart. */
  kind?: 'huddle' | 'call'
  /** Whether Google says it goes on, rather than only where a meeting is. */
  stated?: boolean
}

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected'
