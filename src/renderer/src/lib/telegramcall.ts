/**
 * A Telegram call with one person: the WebRTC of it, held in the window.
 *
 * The daemon has the call (who rings, who picked up, the key: nobilis `backend/telegram/calls_flow.rs`) and says when
 * the two apps have agreed on it; from then on they connect their media, telling each other how in `P2pMessage`s that
 * the daemon encrypts with the call's key. This class makes those messages out of the browser's SDP and SDP out of
 * theirs (telegramsdp.ts).
 *
 * Each side offers what it sends, and the other's answer says what of it it takes; so a call where both speak is two
 * exchanges, one each way, and a camera turned on is another. The steps, and the order that keeps two offers at once
 * from colliding, follow Telegram Web A (Ajaxy/telegram-tt at 293ede7, `src/lib/vibecalls/phone/phoneCall.ts`,
 * GPL-3.0, as moho is). What differs from it: a mute silences the microphone's track rather than replacing it, the
 * other side's word that a camera is off is believed, and a lost connection is given time to come back.
 *
 * It answers to the same calls as the LiveKit client (`SfuCall`), so the stage, the tiles, mute and hang-up are the
 * window's own for this call too.
 */
import type { SfuParticipant } from './livekit'
import {
  bundleOf,
  chosenVideo,
  contentOf,
  describe,
  directionOf,
  entryFor,
  extensionsOf,
  groupsOf,
  mediaSectionsOf,
  ordered,
  payloadTypesOf,
  portOf,
  sectionsOf,
  setupOf,
  ssrcsOf,
  usableCandidate,
  type Candidates,
  type Entry,
  type InitialSetup,
  type MediaContent,
  type MediaState,
  type NegotiateChannels,
  type P2pCandidate,
  type P2pMessage,
  type SdpSection
} from './telegramsdp'

/** The daemon's word on a call (see calls_flow.rs). */
export interface TelegramCallInfo {
  id: string
  userId: string
  name: string
  avatarUrl?: string | null
  bufferId?: string | null
  outgoing: boolean
  video: boolean
  state: 'requesting' | 'ringing' | 'incoming' | 'exchanging' | 'active' | 'ended'
  /** The four both people see when nobody is in the middle. */
  emojis: string[]
  /** Whether the two may connect directly; relayed only otherwise. */
  p2p: boolean
  iceServers: RTCIceServer[]
  connectedAt?: number | null
  reason?: 'hangup' | 'busy' | 'missed' | 'disconnect' | 'elsewhere' | null
  words: string
  duration: number
  needsRating: boolean
}

export interface TelegramCallHooks {
  /** Hands a message to the daemon for the other app. */
  say: (message: P2pMessage) => void
  /** The media is up, or it is lost for good. */
  onConnected: (connected: boolean) => void
  /** Something drawn changed: a picture came or went, somebody muted. */
  onChange: () => void
  onError: (message: string) => void
}

const DATA_CHANNEL_ID = 0
/** How long a lost connection may take to come back. */
const RECONNECT_MS = 15_000

type Queued = P2pCandidate & { exchangeId?: string; ufrag?: string }

/** A track that shows nothing, for a camera that is off: the section stays, and turning it on needs no new exchange. */
function blank(): MediaStream {
  const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 })
  canvas.getContext('2d')?.fillRect(0, 0, 640, 480)
  const stream = canvas.captureStream()
  stream.getTracks().forEach((t) => (t.enabled = false))
  return stream
}

const stop = (stream: MediaStream | null | undefined): void => stream?.getTracks().forEach((t) => t.stop())

export class TelegramCall {
  private pc: RTCPeerConnection | null = null
  private channel: RTCDataChannel | null = null
  private outgoing = false
  private muted = false
  private closed = false
  private everConnected = false
  private lost: ReturnType<typeof setTimeout> | null = null

  private mic: MediaStream | null = null
  private audio: AudioContext | null = null
  private camera: MediaStream | null = null
  private screen: MediaStream | null = null
  private blanks: MediaStream[] = []

  /** What each part of the call travels in: ours, and theirs. */
  private sends: { audio?: RTCRtpTransceiver; video?: RTCRtpTransceiver; screen?: RTCRtpTransceiver } = {}
  private takes: { audio?: RTCRtpTransceiver; video?: RTCRtpTransceiver; screen?: RTCRtpTransceiver } = {}
  private theirs: { audio?: MediaStreamTrack; video?: MediaStreamTrack; screen?: MediaStreamTrack } = {}
  /**
   * Their microphone comes in the section this end's goes out in, as the first offer to the one called has it. It stays
   * there in every offer after: Chromium will not have a source move to a section of its own.
   */
  private oneAudio = false
  /** Their microphone, as they last described it: said again in the answer to an offer of that section. */
  private theirAudio: MediaContent | undefined
  /** What they say is on. Until they say (`told`), what they offer is. */
  private state = { muted: false, video: false, screen: false }
  private told = false

  // The exchanges. Ours are numbered up from a random start, theirs carry their own numbers.
  private exchange = Math.floor(Math.random() * 0xffffffff)
  /** An offer wanted while another exchange is under way: made when it ends. */
  private offerDue = false
  /** Before the first exchange: what they say waits, and turning a camera on makes no offer of its own. */
  private starting = true
  /** Pictures being swapped, camera for screen: one offer at the end of it. */
  private swapping = false
  private setup: InitialSetup | null = null
  private saidSetup = ''
  private ourExchange: string | undefined
  /** Every exchange this end began, for an answer to one it has since taken back. */
  private begun = new Set<string>()
  /** The sources in the last offer, and in the last one they answered: what they know this end sends. */
  private saidSources = ''
  private knownSources = ''
  /** Which pictures the last offer had in it. */
  private offered = { video: false, screen: false }
  private ourMids: Record<string, string> = {}
  private candidateExchange: string | undefined
  private offer: NegotiateChannels | null = null
  private nextOffer: NegotiateChannels | null = null
  private theirMids: Record<string, string> = {}
  private applying = false
  private applied = new Set<string>()
  private handled = new Set<string>()
  private candidates: Queued[] = []

  /** What they said before there was a connection to use it on, and one thing at a time after. */
  private inbox: P2pMessage[] = []
  private turn: Promise<void> = Promise.resolve()
  private stream: { them: MediaStream; screen: MediaStream; key: string } = { them: new MediaStream(), screen: new MediaStream(), key: '||' }
  local: MediaStream | null = null

  constructor(
    readonly callId: string,
    readonly accountId: string,
    private who: { userId: string; name: string },
    private hooks: TelegramCallHooks
  ) {}

  /** Connects the media, once the daemon says the call is agreed. */
  async start(options: { outgoing: boolean; video: boolean; p2p: boolean; iceServers: RTCIceServer[]; muted: boolean }): Promise<void> {
    if (this.pc || this.closed) return
    this.outgoing = options.outgoing
    this.muted = options.muted
    const pc = new RTCPeerConnection({
      iceServers: options.iceServers,
      iceTransportPolicy: options.p2p ? 'all' : 'relay',
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
      iceCandidatePoolSize: 10
    })
    this.pc = pc
    pc.onicecandidate = (e) => this.sayCandidate(e.candidate)
    pc.ontrack = (e) => this.hear(e)
    pc.onconnectionstatechange = () => this.connection()
    pc.ondatachannel = (e) => {
      if (e.channel.label === 'data') this.attach(e.channel)
    }
    if (options.outgoing) this.attach(pc.createDataChannel('data', { id: DATA_CHANNEL_ID }))

    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch (e) {
      this.hooks.onError(`Couldn't open the microphone, so they will not hear you: ${(e as Error).message}`)
      this.mic = null
    }
    if (this.closed) return stop(this.mic)
    const track = (this.mic ?? this.silence()).getAudioTracks()[0]
    if (this.mic) track.enabled = !this.muted
    this.sends.audio = pc.addTransceiver(track, { direction: 'sendrecv', streams: [new MediaStream([track])] })
    if (options.video) await this.setCamera(true).catch((e: Error) => this.hooks.onError(`Couldn't turn the camera on: ${e.message}`))
    if (this.closed) return
    this.starting = false
    this.tellLocal()
    if (options.outgoing) this.wantOffer()
    for (const message of this.inbox.splice(0)) this.take(message)
  }

  // --- What the window asks for ---------------------------------------------------------------------------------

  get cameraOn(): boolean {
    return !!this.camera
  }

  get sharingScreen(): boolean {
    return !!this.screen
  }

  /** The name to put on a tile. */
  nameFor(userId: string): string | undefined {
    return userId === this.who.userId ? this.who.name : userId === `${this.who.userId}:screen` ? `${this.who.name}'s screen` : undefined
  }

  /** The other person, there from the first ring on, and their screen beside them when they share one. */
  people(): SfuParticipant[] {
    const live = (t: MediaStreamTrack | undefined): t is MediaStreamTrack => t?.readyState === 'live'
    const { audio } = this.theirs
    const video = this.state.video ? this.theirs.video : undefined
    // The apps say which pictures there are by their order alone, so a screen with no camera comes as the first.
    const screen = !this.state.screen ? undefined : live(this.theirs.screen) ? this.theirs.screen : this.state.video ? undefined : this.theirs.video
    // A new stream when the tracks change: a video element shows a new picture only when it is handed one.
    const key = [audio, video, screen].map((t) => (live(t) ? t.id : '')).join('|')
    if (key !== this.stream.key) {
      this.stream = { key, them: new MediaStream([audio, video].filter(live)), screen: new MediaStream([screen].filter(live)) }
    }
    const them: SfuParticipant = { key: 'them', userId: this.who.userId, stream: this.stream.them, hasVideo: live(video), muted: this.state.muted }
    if (live(screen)) return [them, { key: 'them:screen', userId: `${this.who.userId}:screen`, stream: this.stream.screen, hasVideo: true, speaking: false }]
    return [them]
  }

  async setMuted(muted: boolean): Promise<void> {
    this.muted = muted
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !muted))
    this.sayState()
  }

  async toggleMute(): Promise<boolean> {
    await this.setMuted(!this.muted)
    return this.muted
  }

  async toggleCamera(): Promise<boolean> {
    await this.setCamera(!this.camera)
    return !!this.camera
  }

  private async setCamera(on: boolean): Promise<void> {
    if (!on) return this.show('video', null)
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
    await this.show('video', stream)
  }

  /** Shares a screen already opened, or stops with null. One picture at a time, as Telegram's apps have it. */
  async setScreen(stream: MediaStream | null): Promise<boolean> {
    await this.show('screen', stream)
    return !!this.screen
  }

  /** What is arriving, for the check that says whether they can be heard. */
  async arriving(): Promise<{ identity: string; packets: number; samples: number }[]> {
    const row = { identity: 'them', packets: 0, samples: 0 }
    const stats = await this.pc?.getStats()
    stats?.forEach((r) => {
      if (r.type !== 'inbound-rtp' || r.kind !== 'audio') return
      row.packets += (r as { packetsReceived?: number }).packetsReceived ?? 0
      row.samples += (r as { totalSamplesReceived?: number }).totalSamplesReceived ?? 0
    })
    return [row]
  }

  async leave(): Promise<void> {
    this.closed = true
    if (this.lost) clearTimeout(this.lost)
    this.lost = null
    this.channel?.close()
    this.pc?.close()
    this.pc = null
    for (const s of [this.mic, this.camera, this.screen, ...this.blanks]) stop(s)
    this.mic = this.camera = this.screen = this.local = null
    void this.audio?.close().catch(() => {})
    this.audio = null
  }

  // --- This end's pictures ---------------------------------------------------------------------------------------

  /** A silent track, when there is no microphone: the call still has two sides. */
  private silence(): MediaStream {
    this.audio ??= new AudioContext()
    const out = this.audio.createMediaStreamDestination()
    const osc = this.audio.createOscillator()
    osc.connect(out)
    osc.start()
    out.stream.getTracks().forEach((t) => (t.enabled = false))
    return out.stream
  }

  private async show(which: 'video' | 'screen', stream: MediaStream | null): Promise<void> {
    const pc = this.pc
    const old = which === 'video' ? this.camera : this.screen
    if (!pc || this.closed) return stop(stream)
    if (!stream && !old) return
    let again = false
    const track = stream?.getVideoTracks()[0]
    if (stream && track) {
      const way = this.sends[which]
      if (!way || !alive(way)) {
        this.sends[which] = pc.addTransceiver(track, { direction: 'sendrecv', streams: [stream] })
        again = true
      } else {
        await way.sender.replaceTrack(track)
        again = !way.mid || !this.offered[which] || way.currentDirection === 'inactive' || way.currentDirection === 'recvonly'
        way.direction = 'sendrecv'
      }
      // Stopped from outside: the desktop's own "stop sharing", or a camera unplugged.
      track.onended = () => {
        if ((which === 'video' ? this.camera : this.screen) === stream) void this.show(which, null)
      }
    } else {
      const nothing = blank()
      this.blanks.push(nothing)
      await this.sends[which]?.sender.replaceTrack(nothing.getVideoTracks()[0])
    }
    if (which === 'video') this.camera = stream
    else this.screen = stream
    stop(old)
    if (stream) {
      this.swapping = true
      try {
        await this.show(which === 'video' ? 'screen' : 'video', null)
      } finally {
        this.swapping = false
      }
    }
    this.tellLocal()
    this.sayState()
    if (again && !this.starting && !this.swapping) this.wantOffer()
  }

  /** The stream drawn as this end, made anew so what shows it looks again. */
  private tellLocal(): void {
    this.local = this.closed ? null : new MediaStream([...(this.mic?.getTracks() ?? []), ...(this.screen ?? this.camera)?.getVideoTracks() ?? []])
    this.hooks.onChange()
  }

  private sayState(): void {
    if (this.channel?.readyState !== 'open') return
    const state: MediaState = {
      '@type': 'MediaState',
      muted: this.muted || !this.mic,
      videoState: this.camera ? 'active' : 'inactive',
      videoRotation: 0,
      screencastState: this.screen ? 'active' : 'inactive',
      lowBattery: false
    }
    this.channel.send(JSON.stringify(state))
  }

  // --- The connection --------------------------------------------------------------------------------------------

  private attach(channel: RTCDataChannel): void {
    this.channel = channel
    channel.onopen = () => this.sayState()
    channel.onmessage = (e) => {
      if (typeof e.data !== 'string') return
      try {
        this.receive(JSON.parse(e.data) as P2pMessage)
      } catch {
        // Not one of ours: nothing to do with it.
      }
    }
  }

  private connection(): void {
    const state = this.pc?.connectionState
    if (state === 'connected') {
      if (this.lost) clearTimeout(this.lost)
      this.lost = null
      this.everConnected = true
      this.hooks.onConnected(true)
    } else if (state === 'failed' || state === 'disconnected') {
      // The caller finds a new way; the other side waits for it. Neither waits for ever.
      if (state === 'failed' && this.outgoing) {
        this.pc?.restartIce()
        this.wantOffer()
      }
      this.lost ??= setTimeout(() => this.hooks.onConnected(false), RECONNECT_MS)
    }
    this.hooks.onChange()
  }

  /** Whether it was up and is being got back. */
  get reconnecting(): boolean {
    return this.everConnected && !!this.lost
  }

  private hear(e: RTCTrackEvent): void {
    const track = e.track
    if (track.kind === 'audio') {
      if (e.transceiver !== this.sends.audio) this.takes.audio = e.transceiver
      this.theirs.audio = track
    } else {
      const { video, screen } = ordered(this.offer?.contents ?? [])
      const is = (c: MediaContent | undefined): boolean => !!c && !!e.transceiver.mid && this.theirMids[c.ssrc] === e.transceiver.mid
      const which = e.transceiver === this.takes.video || is(video) ? 'video' : e.transceiver === this.takes.screen || is(screen) ? 'screen' : null
      if (!which) return
      this.takes[which] = e.transceiver
      this.theirs[which] = track
      if (!this.told) this.state[which] = true
    }
    track.onended = () => this.hooks.onChange()
    this.hooks.onChange()
  }

  // --- What the apps say to each other ---------------------------------------------------------------------------

  /** A message from the other app, from the daemon or over the data channel. */
  receive(message: P2pMessage): void {
    if (this.closed || !message) return
    if (this.starting || !this.pc) this.inbox.push(message)
    else this.take(message)
  }

  private take(message: P2pMessage): void {
    this.turn = this.turn.then(() => this.process(message)).catch((e: Error) => {
      if (!this.closed) console.warn(`telegram call: ${message['@type']}: ${e.message}`)
    })
  }

  private async process(message: P2pMessage): Promise<void> {
    if (!this.pc) return
    switch (message['@type']) {
      case 'MediaState':
        this.told = true
        this.state = { muted: !!message.muted, video: message.videoState !== 'inactive', screen: message.screencastState !== 'inactive' }
        this.hooks.onChange()
        return
      case 'Candidates':
        this.candidates.push(...message.candidates.map((c) => ({ ...c, exchangeId: message.exchangeId, ufrag: message.ufrag ?? c.usernameFragment })))
        return this.useCandidates()
      case 'InitialSetup':
        this.setup = message
        return this.apply()
      case 'NegotiateChannels': {
        if (this.handled.has(message.exchangeId)) return
        // An answer to an offer this end took back (see below).
        if (this.begun.has(message.exchangeId) && message.exchangeId !== this.ourExchange) return
        if (this.ourExchange && message.exchangeId !== this.ourExchange) {
          // Both offered at once: the caller's goes first, and the one called takes its own back.
          if (this.outgoing) {
            this.nextOffer = message
            return
          }
          this.ourExchange = undefined
        }
        this.offer = message
        return this.apply()
      }
    }
  }

  private sayCandidate(candidate: RTCIceCandidate | null): void {
    const c = candidate?.toJSON()
    const line = usableCandidate(c?.candidate)
    if (!c || !line) return
    const ufrag = c.usernameFragment ?? undefined
    const said: Candidates = {
      '@type': 'Candidates',
      exchangeId: this.ourExchange ?? this.candidateExchange,
      ufrag,
      candidates: [{ sdpString: line, sdpMid: c.sdpMid ?? undefined, sdpMLineIndex: c.sdpMLineIndex ?? undefined, usernameFragment: ufrag }]
    }
    this.hooks.say(said)
  }

  /** An offer, in its turn after whatever is being done with what they said. */
  private wantOffer(): void {
    this.offerDue = true
    this.turn = this.turn.then(() => this.sendOffer()).catch((e: Error) => {
      if (!this.closed) console.warn(`telegram call: offer: ${e.message}`)
    })
  }

  private async sendOffer(): Promise<void> {
    const pc = this.pc
    // With an exchange under way it waits for the end of it.
    if (!pc || !this.offerDue || this.ourExchange || this.offer || pc.signalingState !== 'stable') return
    this.offerDue = false
    const offer = await pc.createOffer()
    const id = this.next()
    // Before the description is set: candidates come of it at once.
    this.candidateExchange = id
    await pc.setLocalDescription(offer)
    const sdp = pc.localDescription?.sdp
    if (sdp) this.sayOffer(sdp, id)
  }

  private next(): string {
    this.exchange = (this.exchange + 1) >>> 0
    return String(this.exchange)
  }

  /** What this end sends, as an offer of it. */
  private sayOffer(sdp: string, id: string): void {
    const contents = this.ourContents(sdp)
    if (!contents.length) return
    this.ourMids = {}
    for (const c of contents) {
      const mid = mediaSectionsOf(sdp).find((s) => s.mid && ssrcsOf(s).includes(Number(c.ssrc)))?.mid
      if (mid) this.ourMids[c.ssrc] = mid
    }
    this.candidateExchange = id
    this.saySetup(sdp)
    this.ourExchange = id
    this.begun.add(id)
    this.saidSources = contents.map((c) => c.ssrc).join()
    const { video, screen } = this.sends
    this.offered = { video: !!this.camera && !!video?.mid, screen: !!this.screen && !!screen?.mid }
    this.hooks.say({ '@type': 'NegotiateChannels', exchangeId: id, contents })
  }

  private saySetup(sdp: string): void {
    const setup = setupOf(sdp)
    const key = JSON.stringify(setup)
    if (key === this.saidSetup) return
    this.saidSetup = key
    this.hooks.say(setup)
  }

  private ourContents(sdp: string): MediaContent[] {
    const section = (way: RTCRtpTransceiver | undefined): SdpSection | undefined => (way?.mid ? mediaSectionsOf(sdp).find((s) => s.mid === way.mid) : undefined)
    const audio = section(this.sends.audio)
    const video = this.camera ? section(this.sends.video) : undefined
    const screen = this.screen ? section(this.sends.screen) : undefined
    return [audio && contentOf(audio, 'audio'), video && contentOf(video, 'video'), screen && contentOf(screen, 'video')].filter((c): c is MediaContent => !!c)
  }

  private mids(): { audio: string; video: string; screen: string; data: string } {
    const local = this.pc?.localDescription?.sdp
    return {
      audio: this.sends.audio?.mid ?? '0',
      video: this.sends.video?.mid ?? '1',
      screen: this.sends.screen?.mid ?? '2',
      data: (local && sectionsOf(local).find((s) => s.kind === 'application')?.mid) || '3'
    }
  }

  /** Applies what they offered or answered, once how to reach them is known too. */
  private async apply(): Promise<void> {
    const { pc, setup, offer } = this
    if (!pc || !setup || !offer || this.applying) return
    const answer = offer.exchangeId === this.ourExchange
    if (answer) this.knownSources = this.saidSources
    if (!offer.contents.length && !answer) {
      this.offer = null
      return
    }
    if (answer && pc.signalingState !== 'have-local-offer') {
      // An answer to what was offered without a new description (see below): there is nothing to apply.
      this.ourExchange = undefined
      this.handled.add(offer.exchangeId)
      this.offer = this.nextOffer
      this.nextOffer = null
      return this.offer ? this.apply() : this.sendOffer()
    }
    this.applying = true
    try {
      if (!answer) {
        if (pc.signalingState === 'have-local-offer' && !this.outgoing) await pc.setLocalDescription({ type: 'rollback' })
        if (pc.signalingState !== 'stable') return
        this.makeRoom(offer.contents)
      }
      await pc.setRemoteDescription({ type: answer ? 'answer' : 'offer', sdp: this.theirDescription(setup, offer.contents, answer) })
      this.applied.add(offer.exchangeId)
      if (answer) {
        this.ourExchange = undefined
        this.ourMids = {}
        await this.useCandidates()
      } else {
        this.tookOffer(offer.contents)
        await this.shareAudioSection()
        await this.useCandidates()
        await this.sayAnswer(offer)
      }
      this.handled.add(offer.exchangeId)
    } catch (e) {
      // An answer the browser will not have: the offer is over all the same, and a later one may do better.
      if (answer) {
        this.ourExchange = undefined
        this.handled.add(offer.exchangeId)
        if (pc.signalingState === 'have-local-offer') await pc.setLocalDescription({ type: 'rollback' }).catch(() => {})
      }
      throw e
    } finally {
      if (this.offer === offer) {
        this.offer = null
        this.theirMids = {}
      }
      this.applying = false
      if (!this.ourExchange && !this.offer && this.nextOffer) {
        this.offer = this.nextOffer
        this.nextOffer = null
      }
    }
    if (this.offer && this.offer !== offer) await this.apply()
    else await this.sendOffer()
  }

  private async sayAnswer(offer: NegotiateChannels): Promise<void> {
    const pc = this.pc
    if (!pc) return
    const made = await pc.createAnswer()
    this.candidateExchange = offer.exchangeId
    await pc.setLocalDescription(made)
    const sdp = pc.localDescription?.sdp
    if (!sdp) return
    const taken = offer.contents.flatMap((c) => {
      const section = mediaSectionsOf(sdp).find((s) => s.mid === this.theirMids[c.ssrc])
      if (!section || portOf(section) === 0 || !['recvonly', 'sendrecv'].includes(directionOf(section) ?? '')) return []
      const content = contentOf(section, c.type, c)
      return content.payloadTypes?.length ? [content] : []
    })
    this.saySetup(sdp)
    this.hooks.say({ '@type': 'NegotiateChannels', exchangeId: offer.exchangeId, contents: taken })
    // The one called says what it sends only now, in an exchange of its own: the description it needs is the answer.
    // Once they know, it is not said again: each exchange has them set up their pictures anew.
    if (this.outgoing || this.ourExchange) return
    // A camera that has no section yet needs a description with one; a microphone has it from theirs.
    const waiting = (['video', 'screen'] as const).some((k) => (k === 'video' ? this.camera : this.screen) && alive(this.sends[k]) && !this.sends[k]?.mid)
    if (waiting) this.offerDue = true
    else {
      this.offerDue = false
      if (this.ourContents(sdp).map((c) => c.ssrc).join() !== this.knownSources) this.sayOffer(sdp, this.next())
    }
  }

  /** Receiving sections for what they offer: their microphone shares this end's section in the first exchange. */
  private makeRoom(contents: MediaContent[]): void {
    const pc = this.pc
    if (!pc) return
    const { audio, video, screen } = ordered(contents)
    const shared = !!audio && (this.oneAudio || !this.sends.audio?.mid)
    // A section they had before is used again; for a new one the browser makes the transceiver itself (see `hear`).
    const want = (name: 'audio' | 'video' | 'screen', on: boolean): void => {
      const has = this.takes[name]
      if (!alive(has)) this.takes[name] = undefined
      else has.direction = on ? 'recvonly' : 'inactive'
    }
    if (shared && this.sends.audio) this.sends.audio.direction = 'sendrecv'
    want('audio', !!audio && !shared)
    want('video', !!video)
    want('screen', !!screen)
    this.theirMids = {}
    if (audio) this.theirMids[audio.ssrc] = shared ? this.mids().audio : (this.takes.audio?.mid ?? audio.ssrc)
    if (video) this.theirMids[video.ssrc] = this.takes.video?.mid ?? video.ssrc
    if (screen) this.theirMids[screen.ssrc] = this.takes.screen?.mid ?? screen.ssrc
  }

  private tookOffer(contents: MediaContent[]): void {
    const { audio, video, screen } = ordered(contents)
    this.theirAudio = audio
    // An offer may come before their word on what is in it, or after: their word is kept unless it leaves no picture.
    if (!this.told || !video || (!this.state.video && !this.state.screen)) {
      this.state.video = !!video
      this.state.screen = !!screen
    }
    this.hooks.onChange()
  }

  /** In the first offer from them, the browser makes a section of its own for the shared audio: this end's goes in it. */
  private async shareAudioSection(): Promise<void> {
    const pc = this.pc
    const ours = this.sends.audio
    if (!pc || !ours || ours.mid) return
    const mid = this.mids().audio
    const made = pc.getTransceivers().find((t) => t.mid === mid && t.receiver.track.kind === 'audio')
    if (!made || made === ours) return
    await made.sender.replaceTrack(ours.sender.track)
    made.direction = 'sendrecv'
    this.sends.audio = made
    this.takes.audio = undefined
    this.oneAudio = true
    // The section it was to have is never offered.
    ours.stop()
  }

  private theirDescription(setup: InitialSetup, contents: MediaContent[], answer: boolean): string {
    const pc = this.pc
    const mids = this.mids()
    const { audio, video, screen } = ordered(contents)
    const local = pc?.localDescription
    const order = answer ? (local?.type === 'offer' ? mediaSectionsOf(local.sdp) : undefined) : pc?.remoteDescription ? mediaSectionsOf(pc.remoteDescription.sdp) : local ? mediaSectionsOf(local.sdp) : undefined
    let entries: Entry[]
    if (answer) {
      let videos = 0
      entries = contents.map((c) => entryFor(c, this.ourMids[c.ssrc] ?? (c.type === 'audio' ? mids.audio : videos++ ? mids.screen : mids.video), c.type === 'video'))
      const both = this.oneAudio && this.theirAudio && entries.find((e) => e.mid === mids.audio && !e.video)
      if (both) Object.assign(both, { direction: 'sendrecv', groups: entryFor(this.theirAudio, mids.audio, false).groups })
    } else {
      const shared = !!audio && (this.oneAudio || !this.sends.audio?.mid)
      const at = (c: MediaContent | undefined, or: string): string => (c ? this.theirMids[c.ssrc] : or)
      entries = [entryFor(audio, at(audio, mids.audio), false), entryFor(video, at(video, mids.video), true), entryFor(screen, at(screen, mids.screen), true)]
      if (shared) entries[0].direction = 'sendrecv'
      if (!entries.some((e) => e.mid === mids.audio && !e.removed) && !order?.some((s) => s.mid === mids.audio)) entries.push({ mid: mids.audio, video: false, localOnly: true, groups: [] })
      // With nothing of theirs and no section to keep, there is nothing to write.
      entries = entries.filter((e) => !e.removed || order?.some((s) => s.mid === e.mid))
    }
    // Where this message says nothing of a kind, what was agreed on it holds: their side of it as it stands, and only
    // before there is one, this end's. (Another list would set the encoder up again under a picture on its way.)
    const agreed = [pc?.remoteDescription, local].flatMap((d) => (d ? mediaSectionsOf(d.sdp) : [])).filter((s) => portOf(s) !== 0)
    const ourAudio = agreed.find((s) => s.mid === mids.audio && s.kind === 'audio')
    const ourVideo = agreed.find((s) => (s.mid === mids.video || s.mid === mids.screen) && s.kind === 'video')
    const picture = video ?? screen
    return describe({
      setup,
      answer,
      entries,
      dataMid: mids.data,
      audioTypes: audio?.payloadTypes ?? (ourAudio ? payloadTypesOf(ourAudio) : [{ id: 111, name: 'opus', clockrate: 48000, channels: 2, parameters: { minptime: '10', useinbandfec: '1' } }]),
      audioExtensions: audio?.rtpExtensions ?? (ourAudio ? extensionsOf(ourAudio) : []),
      videoTypes: chosenVideo(picture?.payloadTypes, supportedVideo()) ?? (ourVideo ? payloadTypesOf(ourVideo) : [{ id: 96, name: 'VP8', clockrate: 90000, channels: 0 }]),
      videoExtensions: picture?.rtpExtensions ?? (ourVideo ? extensionsOf(ourVideo) : []),
      order,
      bundle: answer && local?.type === 'offer' ? bundleOf(local.sdp) : undefined,
      // Left out, the browser would take it that they stopped, and drop what is arriving.
      arriving: (s) => {
        if (directionOf(s) !== 'recvonly' || !s.mid) return undefined
        const name = (['audio', 'video', 'screen'] as const).find((n) => this.takes[n]?.mid === s.mid && this.theirs[n]?.readyState === 'live')
        const theirs = name && mediaSectionsOf(pc?.remoteDescription?.sdp ?? '').find((r) => r.mid === s.mid)
        return theirs && groupsOf(theirs)
      }
    })
  }

  // --- ICE candidates, each for the exchange it was found in ------------------------------------------------------

  private async useCandidates(): Promise<void> {
    const pc = this.pc
    if (!pc || !this.candidates.length) return
    const add: Queued[] = []
    const wait: Queued[] = []
    for (const c of this.candidates) {
      const now = this.whenToUse(c)
      if (now === 'add') add.push(c)
      else if (now === 'wait') wait.push(c)
    }
    this.candidates = wait
    await Promise.all(
      add.map(async (c) => {
        const candidate = usableCandidate(c.sdpString)
        if (!candidate) return
        const at = c.sdpMid || c.sdpMLineIndex !== undefined ? c.sdpMid : bundleOf(pc.remoteDescription?.sdp ?? '')?.[0]
        // Everything is in one bundle, so which section it names matters little; the mids are each app's own.
        const mids = mediaSectionsOf(pc.remoteDescription?.sdp ?? '').map((s) => s.mid)
        const sdpMid = at && mids.includes(at) ? at : bundleOf(pc.remoteDescription?.sdp ?? '')?.[0]
        await pc.addIceCandidate({ candidate, sdpMid, usernameFragment: c.ufrag ?? c.usernameFragment }).catch(() => {})
      })
    )
  }

  private whenToUse(c: Queued): 'add' | 'wait' | 'drop' {
    const remote = this.pc?.remoteDescription?.sdp
    if (!remote) return 'wait'
    const ufrag = c.ufrag ?? c.usernameFragment
    const current = !ufrag || remote.includes(`a=ice-ufrag:${ufrag}\r\n`)
    if (!c.exchangeId) return current ? 'add' : 'wait'
    if (this.applied.has(c.exchangeId)) return current ? 'add' : 'drop'
    // It names an exchange not applied yet; the way in it leads to may be this one all the same.
    if (current && ufrag) return 'add'
    return this.handled.has(c.exchangeId) ? 'drop' : 'wait'
  }
}

/** Whether a section can still be used: one the other end refused is stopped for good. */
function alive(way: RTCRtpTransceiver | undefined): way is RTCRtpTransceiver {
  return !!way && way.direction !== 'stopped' && way.currentDirection !== 'stopped'
}

/** The video codecs this browser can show, by name. */
function supportedVideo(): Set<string> {
  return new Set((RTCRtpReceiver.getCapabilities('video')?.codecs ?? []).map((c) => c.mimeType.split('/')[1]?.toUpperCase() ?? ''))
}
