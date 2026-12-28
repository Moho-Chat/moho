/**
 * Telegram voice chats: one group's or channel's call, held in the window.
 *
 * WebRTC with Telegram's server as the only peer, as Steam's voice is with Valve's (see steamvoice.ts). The window
 * makes an offer; what Telegram wants of it (the ICE ufrag and pwd, the DTLS fingerprint, the audio source and the
 * video source groups) goes up as `joinGroupCall`'s JSON; Telegram answers with the server's transport, from which an
 * answer is built here; and each time people come and go, an offer is built here from who is sending what and
 * answered locally. The daemon carries it all on the account's connection (backend/telegram/voicechat.rs).
 *
 * The SDP is built the way Telegram Web A builds it (Ajaxy/telegram-tt, `src/lib/vibecalls/sdp`, GPL-3.0, as moho
 * is), since it talks to the same server from a browser: an audio section that is ours, a video section that is ours
 * (a blank, disabled track until the camera is on: the server wants one), the data channel, then one receiving section
 * per stream: a person speaking, a camera, a screen. Which pictures the server sends is asked for over the data channel.
 *
 * This end's screen goes up a second connection of its own, which Telegram calls a presentation.
 *
 * It answers to the same calls as the LiveKit client (`SfuCall`), so the stage draws a voice chat as every other call;
 * the voices are played here all the same, each through its own sink, and the stage is given the pictures.
 */

import type { SfuParticipant } from './livekit'

export type TelegramVoicePhase = 'idle' | 'connecting' | 'connected'

/** One person in a voice chat, as the daemon describes them. */
export interface TelegramVoiceParticipant {
  id: string
  name: string
  self: boolean
  muted: boolean
  canSelfUnmute: boolean
  left: boolean
  /** Telegram's (signed) number for their audio stream. */
  source: number
  volume?: number | null
  raisedHand?: boolean
  video?: TelegramVideo | null
  presentation?: TelegramVideo | null
  /** Whether they may show anything: a voice chat has a limit on how many do. */
  videoJoined?: boolean
}

/** What somebody shows: the server's name for the stream, and its sources. */
export interface TelegramVideo {
  endpoint: string
  paused?: boolean
  audioSource?: number | null
  sourceGroups: SsrcGroup[]
}

export interface TelegramVoiceTarget {
  accountId: string
  bufferId: string
  /** `id:access_hash`, as the daemon hands it out. */
  call: string
  name: string
}

export interface TelegramVoiceEvent {
  accountId: string
  kind: 'call' | 'connection' | 'participants'
  data: Record<string, any>
}

export interface TelegramVoiceHooks {
  rpc: (params: Record<string, unknown>) => Promise<any>
  onChange: () => void
  toast: (kind: 'info' | 'error', message: string) => void
  muted: () => { micMuted: boolean; deafened: boolean }
}

// --- Telegram's JSON and the SDP built from it (after Telegram Web A) -------------------------------------------

export interface Fingerprint {
  hash: string
  setup: string
  fingerprint: string
}

export interface SsrcGroup {
  semantics?: string
  sources: number[]
}

export interface JoinPayload {
  ufrag: string
  pwd: string
  fingerprints: Fingerprint[]
  ssrc?: number
  'ssrc-groups'?: SsrcGroup[]
}

interface Candidate {
  generation: string
  component: string
  protocol: string
  port: string
  ip: string
  foundation: string
  priority: string
  type: string
  'rel-addr'?: string
  'rel-port'?: string
}

interface PayloadType {
  id: number
  name: string
  clockrate: number
  channels: number
  parameters?: Record<string, string | number>
  'rtcp-fbs'?: { type: string; subtype?: string }[]
}

interface Extension {
  id: number
  uri: string
}

export interface ConnectionData {
  transport: { candidates: Candidate[]; pwd: string; ufrag: string; fingerprints: Fingerprint[] }
  audio?: { 'payload-types': PayloadType[]; 'rtp-hdrexts': Extension[] }
  video: { 'payload-types': PayloadType[]; 'rtp-hdrexts': Extension[] }
}

/** One media section: ours (mid 0 audio, 1 video), or somebody else's voice, camera or screen. */
export interface Section {
  userId: string
  endpoint: string
  mid: string
  main: boolean
  removed?: boolean
  video: boolean
  /** Their screen, and not their camera. */
  screen?: boolean
  groups: SsrcGroup[]
}

export interface Conference {
  sessionId: number
  audioExtensions: Extension[]
  videoExtensions: Extension[]
  audioPayloadTypes: PayloadType[]
  videoPayloadTypes: PayloadType[]
  sections: Section[]
  transport: ConnectionData['transport']
}

/** Telegram sends sources signed; WebRTC's SSRCs are unsigned. */
export const toTelegramSource = (n: number): number => n << 0
export const fromTelegramSource = (n: number): number => n >>> 0

/** What Telegram wants to know of the local offer, or nothing when the offer lacks it. */
export function parseOffer(sdp: string): JoinPayload | undefined {
  const sections = sdp.split(/\r?\nm=/).map((s, i) => (i === 0 ? s : `m=${s}`))
  const lines = (s: string): string[] => s.split(/\r?\n/).filter(Boolean)
  const audio = sections.find((s) => s.startsWith('m=audio'))
  const video = sections.find((s) => s.startsWith('m=video'))
  const find = (prefix: string, within?: string): string | undefined => {
    for (const s of within ? [within, sections[0]] : sections) {
      const line = lines(s ?? '').find((l) => l.startsWith(prefix))
      if (line) return line.slice(prefix.length)
    }
    return undefined
  }
  const [hash, fingerprint] = (find('a=fingerprint:') ?? '').split(' ')
  const setup = find('a=setup:')
  const ufrag = find('a=ice-ufrag:')
  const pwd = find('a=ice-pwd:')
  if (!hash || !fingerprint || !ufrag || !pwd) return undefined
  const payload: JoinPayload = {
    ufrag,
    pwd,
    fingerprints: [{ hash, fingerprint, setup: setup === 'active' || setup === 'passive' ? setup : 'passive' }]
  }
  const source = audio ? find('a=ssrc:', audio)?.split(' ')[0] : undefined
  if (source) payload.ssrc = toTelegramSource(Number(source))
  const groups = video
    ? lines(video)
        .filter((l) => l.startsWith('a=ssrc-group:'))
        .map((l) => l.slice('a=ssrc-group:'.length).split(' '))
        .filter(([semantics, ...rest]) => semantics && rest.length)
        .map(([semantics, ...rest]) => ({ semantics, sources: rest.map(Number).map(toTelegramSource) }))
    : []
  if (groups.length) payload['ssrc-groups'] = groups
  return payload
}

/** The lines that describe one codec. */
function codecLines(p: PayloadType): string[] {
  const params = Object.entries(p.parameters ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
  return [
    `a=rtpmap:${p.id} ${p.name}/${p.clockrate}${p.channels > 1 ? `/${p.channels}` : ''}`,
    ...(params ? [`a=fmtp:${p.id} ${params}`] : []),
    ...(p['rtcp-fbs'] ?? []).map((fb) => `a=rtcp-fb:${p.id} ${fb.type}${fb.subtype ? ` ${fb.subtype}` : ''}`)
  ]
}

/**
 * The offer of a shared screen, in the codecs and extensions the server gave the voice chat itself: it numbers them
 * its own way, and the screen's connection is offered before the server has said anything on it.
 */
export function withServerCodecs(sdp: string, types: PayloadType[], extensions: Extension[]): string {
  if (!types.length) return sdp
  const added = [...types.flatMap(codecLines), ...extensions.map(({ id, uri }) => `a=extmap:${id} ${uri}`)]
  const out = sdp
    .split(/\r?\nm=/)
    .map((s, i) => (i === 0 ? s : `m=${s}`))
    .map((section) => {
      const [first, ...rest] = section.split(/\r?\n/).filter(Boolean)
      if (!first?.startsWith('m=video ')) return section.trimEnd()
      const kept = rest.filter((l) => !/^a=(rtpmap|fmtp|rtcp-fb|extmap):/.test(l))
      const at = kept.indexOf('a=rtcp-mux') + 1
      return [`${first.split(' ').slice(0, 3).join(' ')} ${types.map((t) => t.id).join(' ')}`, ...kept.slice(0, at), ...added, ...kept.slice(at)].join('\r\n')
    })
  return `${out.join('\r\n')}\r\n`
}

/**
 * The SDP for Telegram's side: the server's answer to our offer, or its offer of everybody's streams. A shared screen's
 * connection (`screenOnly`) has one section and no data channel.
 */
export function buildSdp(conference: Conference, isAnswer: boolean, screenOnly = false): string {
  const out: string[] = []
  const add = (line: string): void => void out.push(line)
  const { sessionId, sections, transport } = conference
  add('v=0')
  add(`o=- ${sessionId} 2 IN IP4 0.0.0.0`)
  add('s=-')
  add('t=0 0')
  add('a=ice-options:trickle')
  add('a=msid-semantic:WMS *')
  add(`a=group:BUNDLE ${sections.map((s) => s.mid).join(' ')}${screenOnly ? '' : ' 2'}`)
  const addTransport = (): void => {
    add(`a=ice-ufrag:${transport.ufrag}`)
    add(`a=ice-pwd:${transport.pwd}`)
    for (const f of transport.fingerprints) {
      add(`a=fingerprint:${f.hash} ${f.fingerprint}`)
      add(`a=setup:${isAnswer && f.setup !== 'active' && f.setup !== 'passive' ? 'passive' : f.setup || 'passive'}`)
    }
    for (const c of transport.candidates) {
      let line = `a=candidate:${c.foundation} ${c.component} ${c.protocol} ${c.priority} ${c.ip} ${c.port} typ ${c.type}`
      if (c['rel-addr']) line += ` raddr ${c['rel-addr']} rport ${c['rel-port']}`
      add(`${line} generation ${c.generation}`)
    }
  }
  const addSection = (s: Section): void => {
    const types = s.video ? conference.videoPayloadTypes : conference.audioPayloadTypes
    add(`m=${s.video ? 'video' : 'audio'} ${s.removed ? 0 : 1} RTP/SAVPF ${types.map((t) => t.id).join(' ')}`)
    add('c=IN IP4 0.0.0.0')
    add('b=AS:1300')
    add(`a=mid:${s.mid}`)
    add('a=rtcp-mux')
    types.flatMap(codecLines).forEach(add)
    add('a=rtcp:1 IN IP4 0.0.0.0')
    if (s.video) add('a=rtcp-rsize')
    for (const { id, uri } of s.video ? conference.videoExtensions : conference.audioExtensions) add(`a=extmap:${id} ${uri}`)
    if (s.removed) {
      add('a=inactive')
      return
    }
    addTransport()
    // The server's own direction: it receives what is ours, and sends what is everybody else's.
    if (isAnswer || s.main) {
      add('a=recvonly')
      return
    }
    add('a=sendonly')
    add('a=bundle-only')
    for (const g of s.groups) {
      if (g.semantics) add(`a=ssrc-group:${g.semantics} ${g.sources.map(fromTelegramSource).join(' ')}`)
      for (const t of g.sources) {
        const ssrc = fromTelegramSource(t)
        add(`a=ssrc:${ssrc} cname:${s.endpoint}`)
        add(`a=ssrc:${ssrc} msid:${s.endpoint} ${s.endpoint}`)
        add(`a=ssrc:${ssrc} mslabel:${s.endpoint}`)
        add(`a=ssrc:${ssrc} label:${s.endpoint}`)
      }
    }
  }
  sections.filter((s) => s.mid === '0' || s.mid === '1').forEach(addSection)
  if (screenOnly) return `${out.join('\n')}\n`
  add('m=application 1 UDP/DTLS/SCTP webrtc-datachannel')
  add('c=IN IP4 0.0.0.0')
  addTransport()
  add('a=ice-options:trickle')
  add('a=mid:2')
  add('a=sctp-port:5000')
  add('a=max-message-size:262144')
  sections.filter((s) => s.mid !== '0' && s.mid !== '1').forEach(addSection)
  return `${out.join('\n')}\n`
}

/**
 * The receiving sections after people came, went, were muted, or turned a camera or a screen on or off: a section per
 * stream, kept in place (and marked removed) once made, since a section's place cannot be given to another.
 */
export function withParticipants(sections: Section[], people: TelegramVoiceParticipant[], lastMid: number): { sections: Section[]; lastMid: number } {
  const next = sections.map((s) => ({ ...s }))
  let mid = lastMid
  for (const p of people) {
    if (p.self) continue
    const silent = p.left || p.muted
    const mine = next.filter((s) => s.userId === p.id && !s.video)
    let has = false
    for (const s of mine) {
      if (s.groups[0]?.sources[0] === p.source) has = true
      s.removed = silent || s.groups[0]?.sources[0] !== p.source
    }
    if (!silent && !has && p.source) {
      mid += 1
      next.push({ userId: p.id, main: false, endpoint: `audio${fromTelegramSource(p.source)}`, video: false, groups: [{ sources: [p.source] }], mid: String(mid) })
    }
    for (const screen of [false, true]) {
      const shown = screen ? p.presentation : p.video
      const on = !p.left && !!p.videoJoined && !!shown?.sourceGroups.length
      const same = (s: Section): boolean => s.endpoint === shown?.endpoint && JSON.stringify(s.groups) === JSON.stringify(shown?.sourceGroups)
      let held = false
      for (const s of next.filter((s) => s.userId === p.id && s.video && !!s.screen === screen)) {
        s.removed = !on || !same(s)
        held ||= !s.removed
      }
      if (on && !held && shown) {
        mid += 1
        next.push({ userId: p.id, main: false, endpoint: shown.endpoint, video: true, screen, groups: shown.sourceGroups, mid: String(mid) })
      }
    }
  }
  return { sections: next, lastMid: mid }
}

/** The most a picture is asked for in: Telegram's own apps ask no more of a voice chat. */
const PICTURE_HEIGHT = 720

/** What the server is asked to send, by the names of the streams: it sends no picture nobody asked for. */
export function wanted(sections: Section[]): Record<string, unknown> {
  const endpoints = sections.filter((s) => s.video && !s.main && !s.removed).map((s) => s.endpoint)
  return {
    colibriClass: 'ReceiverVideoConstraints',
    defaultConstraints: { maxHeight: 0 },
    constraints: Object.fromEntries(endpoints.map((e) => [e, { minHeight: 0, maxHeight: PICTURE_HEIGHT }])),
    onStageEndpoints: endpoints
  }
}

/** How many are drawn on the stage; the rest are in the list behind the header's button. */
const TILES = 24

/** Codecs that use the 90 kHz video clock whatever the server says. */
const NINETY_KHZ = new Set(['VP8', 'VP9', 'H264'])

const videoTypes = (data: ConnectionData): PayloadType[] =>
  data.video['payload-types'].map((t) => ({ ...t, clockrate: NINETY_KHZ.has(t.name.toUpperCase()) ? 90000 : t.clockrate, channels: 0 }))

// --- The call ----------------------------------------------------------------------------------------------------

export class TelegramVoice {
  phase: TelegramVoicePhase = 'idle'
  target: TelegramVoiceTarget | null = null
  /** Who is in it, by Telegram's id. */
  people = new Map<string, TelegramVoiceParticipant>()
  /** Ids of whoever is audible now. */
  speakers = new Set<string>()
  /** Muted by an administrator: this side cannot speak until let. */
  forcedMute = false

  private hooks: TelegramVoiceHooks
  private pc: RTCPeerConnection | null = null
  private mic: MediaStream | null = null
  private blank: MediaStream | null = null
  private camera: MediaStream | null = null
  private screen: MediaStream | null = null
  private cameraSender: RTCRtpSender | null = null
  private channel: RTCDataChannel | null = null
  /** The connection this end's screen goes up. */
  private screenPc: RTCPeerConnection | null = null
  private screenOffer: JoinPayload | null = null
  /** The pictures arriving, by the section each is in; and the stream each tile was given, made anew with its track. */
  private pictures = new Map<string, MediaStreamTrack>()
  private shown = new Map<string, MediaStream>()
  /** What this end shows of itself. */
  local: MediaStream | null = null
  private audio: AudioContext | null = null
  private sinks = new Map<string, { el: HTMLAudioElement; analyser: AnalyserNode | null; source: MediaStreamAudioSourceNode | null }>()
  private conference: Conference | null = null
  private ownSource = 0
  private lastMid = 3
  private negotiating: Promise<void> = Promise.resolve()
  private meters: ReturnType<typeof setInterval> | null = null
  private epoch = 0

  constructor(hooks: TelegramVoiceHooks) {
    this.hooks = hooks
  }

  get active(): boolean {
    return this.phase !== 'idle'
  }

  /** Joins a group's or channel's voice chat. */
  async join(target: TelegramVoiceTarget, roster: TelegramVoiceParticipant[]): Promise<void> {
    if (this.active) await this.leave()
    const epoch = ++this.epoch
    this.target = target
    this.phase = 'connecting'
    this.people = new Map(roster.filter((p) => !p.left).map((p) => [p.id, p]))
    this.hooks.onChange()
    try {
      await this.openMedia()
      if (epoch !== this.epoch) return
      const pc = new RTCPeerConnection()
      this.pc = pc
      // Over it the server is told which pictures to send.
      this.channel = pc.createDataChannel('data', { id: 0 })
      this.channel.onopen = () => this.ask()
      const audioTrack = (this.mic ?? this.silence()).getAudioTracks()[0]
      pc.addTrack(audioTrack, new MediaStream([audioTrack]))
      const videoTrack = this.blank?.getVideoTracks()[0]
      this.cameraSender = videoTrack ? pc.addTrack(videoTrack, new MediaStream([videoTrack])) : null
      pc.ontrack = (e) => this.hear(e)
      pc.oniceconnectionstatechange = () => {
        if (pc !== this.pc) return
        const s = pc.iceConnectionState
        if (s === 'connected' || s === 'completed') {
          this.phase = 'connected'
          this.hooks.onChange()
        } else if (s === 'failed') {
          this.fail('The connection to the voice chat failed')
        }
      }
      const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true })
      await pc.setLocalDescription(offer)
      const payload = parseOffer(offer.sdp ?? '')
      if (!payload) throw new Error('the browser made an offer Telegram cannot read')
      this.ownSource = payload.ssrc ?? 0
      this.conference = {
        sessionId: Date.now(),
        audioExtensions: [],
        videoExtensions: [],
        audioPayloadTypes: [],
        videoPayloadTypes: [],
        transport: { candidates: [], pwd: '', ufrag: '', fingerprints: [] },
        sections: [
          { userId: '', main: true, video: false, endpoint: '0', mid: '0', groups: [{ sources: [payload.ssrc ?? 0] }] },
          ...(payload['ssrc-groups'] ? [{ userId: '', main: true, video: true, endpoint: '1', mid: '1', groups: payload['ssrc-groups'] }] : [])
        ]
      }
      this.startMeters()
      const { micMuted, deafened } = this.hooks.muted()
      const joined = await this.hooks.rpc({ op: 'join', bufferId: target.bufferId, call: target.call, params: JSON.stringify(payload), muted: micMuted || deafened || !this.mic })
      if (epoch !== this.epoch) return
      if (joined.connection) await this.connected(JSON.parse(joined.connection as string) as ConnectionData)
      // Who is in it now, with their sources, from Telegram.
      const now = await this.hooks.rpc({ op: 'participants', bufferId: target.bufferId, call: target.call })
      if (epoch === this.epoch) this.participants(now.participants as TelegramVoiceParticipant[], true)
    } catch (e) {
      if (epoch === this.epoch) this.fail(`Couldn't join the voice chat: ${(e as Error).message}`)
    }
  }

  async leave(): Promise<void> {
    const { target, ownSource } = this
    const was = this.phase
    this.epoch++
    this.teardown()
    if (!target || was === 'idle') return
    await this.hooks.rpc({ op: 'leave', bufferId: target.bufferId, call: target.call, source: ownSource }).catch(() => {})
  }

  private fail(message: string): void {
    this.hooks.toast('error', message)
    void this.leave()
  }

  private teardown(): void {
    if (this.meters) clearInterval(this.meters)
    this.meters = null
    this.pc?.close()
    this.pc = null
    this.dropScreen()
    for (const s of [this.mic, this.blank, this.camera]) s?.getTracks().forEach((t) => t.stop())
    this.mic = this.blank = this.camera = this.local = null
    this.cameraSender = null
    this.channel = null
    this.pictures.clear()
    this.shown.clear()
    for (const { el, source, analyser } of this.sinks.values()) {
      source?.disconnect()
      analyser?.disconnect()
      el.pause()
      el.srcObject = null
      el.remove()
    }
    this.sinks.clear()
    void this.audio?.close().catch(() => {})
    this.audio = null
    this.conference = null
    this.lastMid = 3
    this.phase = 'idle'
    this.target = null
    this.people.clear()
    this.speakers = new Set()
    this.forcedMute = false
    this.hooks.onChange()
  }

  private async openMedia(): Promise<void> {
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch {
      // Listening without a microphone is still being in the voice chat.
      this.mic = null
    }
    // A blank, disabled video track: Telegram's server expects one in the offer.
    try {
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 })
      canvas.getContext('2d')?.fillRect(0, 0, 640, 480)
      const stream = canvas.captureStream()
      stream.getVideoTracks().forEach((t) => (t.enabled = false))
      this.blank = stream
    } catch {
      this.blank = null
    }
    this.applyMute(false)
    this.look()
  }

  // --- Pictures ----------------------------------------------------------------------------------------------------

  get cameraOn(): boolean {
    return !!this.camera
  }

  get sharingScreen(): boolean {
    return !!this.screen
  }

  /** The stream this end's own tile shows. */
  private look(): void {
    this.local = new MediaStream([...(this.mic?.getTracks() ?? []), ...((this.screen ?? this.camera)?.getVideoTracks() ?? [])])
  }

  /** Asks the server for the pictures there are. */
  private ask(): void {
    if (this.channel?.readyState === 'open' && this.conference) this.channel.send(JSON.stringify(wanted(this.conference.sections)))
  }

  private say(params: Record<string, unknown>): Promise<any> {
    if (!this.target) return Promise.reject(new Error('you are not in the voice chat'))
    return this.hooks.rpc({ ...params, bufferId: this.target.bufferId, call: this.target.call })
  }

  /** Turns the camera on or off, and answers whether it is on. */
  async toggleCamera(): Promise<boolean> {
    if (this.camera) {
      const old = this.camera
      this.camera = null
      await this.cameraSender?.replaceTrack(this.blank?.getVideoTracks()[0] ?? null)
      old.getTracks().forEach((t) => t.stop())
      this.look()
      this.hooks.onChange()
      await this.say({ op: 'video', stopped: true }).catch(() => {})
      return false
    }
    if (this.phase !== 'connected' || !this.cameraSender) throw new Error('the voice chat is still connecting')
    if (this.forcedMute) throw new Error('an administrator muted you in this voice chat')
    const epoch = this.epoch
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
    const off = (): void => stream.getTracks().forEach((t) => t.stop())
    if (epoch !== this.epoch || !this.cameraSender) {
      off()
      return false
    }
    const track = stream.getVideoTracks()[0]
    await this.cameraSender.replaceTrack(track)
    try {
      await this.say({ op: 'video', stopped: false })
    } catch (e) {
      off()
      if (epoch === this.epoch) await this.cameraSender?.replaceTrack(this.blank?.getVideoTracks()[0] ?? null)
      throw e
    }
    if (epoch !== this.epoch) {
      off()
      return false
    }
    this.camera = stream
    track.onended = () => {
      if (this.camera === stream) void this.toggleCamera()
    }
    this.look()
    this.hooks.onChange()
    return true
  }

  /** Shares a screen already opened, or stops with null, and answers whether one is shared. */
  async setScreen(stream: MediaStream | null): Promise<boolean> {
    if (!stream) {
      if (!this.screen && !this.screenPc) return false
      this.dropScreen()
      this.look()
      this.hooks.onChange()
      await this.say({ op: 'stopPresenting' }).catch(() => {})
      return false
    }
    const off = (): void => stream.getTracks().forEach((t) => t.stop())
    if (this.phase !== 'connected' || !this.conference) {
      off()
      throw new Error('the voice chat is still connecting')
    }
    if (this.forcedMute) {
      off()
      throw new Error('an administrator muted you in this voice chat')
    }
    this.dropScreen()
    const pc = new RTCPeerConnection()
    this.screenPc = pc
    this.screen = stream
    const track = stream.getVideoTracks()[0]
    pc.addTrack(track, stream)
    track.onended = () => {
      if (this.screen === stream) void this.setScreen(null)
    }
    pc.oniceconnectionstatechange = () => {
      if (pc !== this.screenPc) return
      // Shown to the others once it can be: they are told the picture is there when it is.
      if (pc.iceConnectionState === 'connected') void this.say({ op: 'video', screenPaused: false }).catch(() => {})
      else if (pc.iceConnectionState === 'failed') {
        this.hooks.toast('error', 'The connection for your screen failed, so it is no longer shared')
        void this.setScreen(null)
      }
    }
    try {
      const made = await pc.createOffer()
      const sdp = withServerCodecs(made.sdp ?? '', this.conference.videoPayloadTypes, this.conference.videoExtensions)
      await pc.setLocalDescription({ type: 'offer', sdp })
      const payload = parseOffer(sdp)
      const groups = payload?.['ssrc-groups']
      if (!payload || !groups?.length) throw new Error('the browser made an offer Telegram cannot read')
      // Telegram wants a source for sound too, and there is none: the one before the picture's, as its web client has it.
      payload.ssrc ??= toTelegramSource(fromTelegramSource(groups[0].sources[0]) - 1)
      this.screenOffer = payload
      const { connection } = (await this.say({ op: 'present', params: JSON.stringify(payload) })) as { connection?: string | null }
      if (connection) await this.screenConnected(JSON.parse(connection) as ConnectionData)
    } catch (e) {
      if (pc === this.screenPc) {
        this.dropScreen()
        this.look()
        this.hooks.onChange()
      } else off()
      throw e
    }
    this.look()
    this.hooks.onChange()
    return this.screen === stream
  }

  /** The server's transport for the screen. */
  private async screenConnected(data: ConnectionData): Promise<void> {
    const { screenPc: pc, screenOffer: offer } = this
    if (!pc || !offer || pc.signalingState !== 'have-local-offer') return
    const conference: Conference = {
      sessionId: Date.now(),
      audioExtensions: [],
      audioPayloadTypes: [],
      videoExtensions: data.video['rtp-hdrexts'],
      videoPayloadTypes: videoTypes(data),
      transport: data.transport,
      sections: [{ userId: '', main: true, video: true, endpoint: '0', mid: '0', groups: offer['ssrc-groups'] ?? [] }]
    }
    await pc.setRemoteDescription({ type: 'answer', sdp: buildSdp(conference, true, true) })
  }

  private dropScreen(): void {
    this.screenPc?.close()
    this.screenPc = null
    this.screenOffer = null
    this.screen?.getTracks().forEach((t) => t.stop())
    this.screen = null
  }

  /**
   * Everybody on the stage: who shows something first, then who speaks, then who could. Their streams have the picture
   * alone, since the voices are played here.
   */
  tiles(): SfuParticipant[] {
    const out: (SfuParticipant & { rank: number })[] = []
    const sections = this.conference?.sections ?? []
    const stream = (key: string, track: MediaStreamTrack | undefined): MediaStream => {
      const had = this.shown.get(key)
      if (had && had.getVideoTracks()[0] === track) return had
      const made = new MediaStream(track ? [track] : [])
      this.shown.set(key, made)
      return made
    }
    for (const p of this.people.values()) {
      if (p.self) continue
      const picture = (screen: boolean): MediaStreamTrack | undefined => {
        if ((screen ? p.presentation : p.video)?.paused) return undefined
        const s = sections.find((s) => s.userId === p.id && s.video && !!s.screen === screen && !s.removed)
        return s && this.pictures.get(s.mid)
      }
      const speaking = this.speakers.has(p.id)
      const camera = picture(false)
      out.push({ key: p.id, userId: p.id, stream: stream(p.id, camera), hasVideo: !!camera, speaking, muted: p.muted, rank: camera ? 1 : speaking ? 2 : p.muted ? 4 : 3 })
      const screen = picture(true)
      if (screen) out.push({ key: `${p.id}:screen`, userId: `${p.id}:screen`, stream: stream(`${p.id}:screen`, screen), hasVideo: true, speaking: false, rank: 0 })
    }
    return out.sort((a, b) => a.rank - b.rank).slice(0, TILES).map(({ rank: _, ...tile }) => tile)
  }

  nameFor(userId: string): string | undefined {
    const [id, screen] = userId.split(':')
    const name = this.people.get(id)?.name || 'Somebody'
    return screen ? `${name}\u2019s screen` : name
  }

  /** The store's mute, which reaches `applyMute` on its own. */
  async setMuted(): Promise<void> {}

  /** What is arriving, for the check that says whether anybody can be heard. */
  async arriving(): Promise<{ identity: string; packets: number; samples: number }[]> {
    const rows: { identity: string; packets: number; samples: number }[] = []
    const stats = await this.pc?.getStats()
    stats?.forEach((r) => {
      if (r.type === 'inbound-rtp' && r.kind === 'audio') rows.push({ identity: String(r.mid ?? r.ssrc), packets: r.packetsReceived ?? 0, samples: r.totalSamplesReceived ?? 0 })
    })
    return rows
  }

  // --- Sound -------------------------------------------------------------------------------------------------------

  /** A silent audio track, when there is no microphone. */
  private silence(): MediaStream {
    this.audio ??= new AudioContext()
    const osc = this.audio.createOscillator()
    const dst = this.audio.createMediaStreamDestination()
    osc.connect(dst)
    osc.start()
    dst.stream.getAudioTracks().forEach((t) => (t.enabled = false))
    return dst.stream
  }

  /** Follows the footer's microphone and deafen buttons, and tells Telegram. */
  applyMute(tell = true): void {
    const { micMuted, deafened } = this.hooks.muted()
    const silent = micMuted || deafened || this.forcedMute
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !silent))
    for (const { el } of this.sinks.values()) el.muted = deafened
    if (tell && this.target && this.phase !== 'idle' && !this.forcedMute) {
      void this.hooks.rpc({ op: 'mute', bufferId: this.target.bufferId, call: this.target.call, muted: silent || !this.mic }).catch(() => {})
    }
  }

  /** The server's transport, which answers our offer. */
  private async connected(data: ConnectionData): Promise<void> {
    const pc = this.pc
    if (!pc || !this.conference) return
    this.conference = {
      ...this.conference,
      transport: data.transport,
      sessionId: Date.now(),
      audioExtensions: data.audio?.['rtp-hdrexts'] ?? this.conference.audioExtensions,
      audioPayloadTypes: data.audio?.['payload-types'] ?? this.conference.audioPayloadTypes,
      videoExtensions: data.video['rtp-hdrexts'],
      videoPayloadTypes: videoTypes(data)
    }
    await pc.setRemoteDescription({ type: 'answer', sdp: buildSdp(this.conference, true) })
  }

  /** People came, went, were muted or unmuted: the server's offer of their streams is made again. */
  private participants(list: TelegramVoiceParticipant[], whole = false): void {
    if (whole) this.people.clear()
    for (const p of list) {
      const known = this.people.get(p.id)
      const named = { ...p, name: p.name || known?.name || '' }
      if (p.left) this.people.delete(p.id)
      else this.people.set(p.id, named)
      if (p.self) {
        // Muted by an administrator, who has not let this side speak.
        const forced = p.muted && !p.canSelfUnmute
        if (forced !== this.forcedMute) {
          this.forcedMute = forced
          this.applyMute(false)
          if (forced) {
            this.hooks.toast('info', 'An administrator muted you in this voice chat')
            // Muted is not shown either: the server drops the pictures, so they are not taken.
            if (this.camera) void this.toggleCamera()
            if (this.screen) void this.setScreen(null)
          }
        }
      }
    }
    this.hooks.onChange()
    if (!this.conference?.transport.ufrag) return
    const { sections, lastMid } = withParticipants(this.conference.sections, list, this.lastMid)
    this.conference = { ...this.conference, sections }
    this.lastMid = lastMid
    this.negotiating = this.negotiating.then(() => this.offerAgain()).catch(() => {})
  }

  private async offerAgain(): Promise<void> {
    const pc = this.pc
    if (!pc || !this.conference) return
    await pc.setRemoteDescription({ type: 'offer', sdp: buildSdp(this.conference, false) })
    await pc.setLocalDescription(await pc.createAnswer())
    this.ask()
    this.hooks.onChange()
  }

  /** What Telegram says: a call starting or ending, the server's transport, who is in it. */
  handle(event: TelegramVoiceEvent): void {
    const d = event.data
    if (!this.target || event.accountId !== this.target.accountId) return
    switch (event.kind) {
      case 'connection':
        if (d.presentation) {
          try {
            void this.screenConnected(JSON.parse(d.params as string) as ConnectionData).catch((e: Error) => {
              this.hooks.toast('error', `Couldn't share the screen: ${e.message}`)
              void this.setScreen(null)
            })
          } catch {
            void this.setScreen(null)
          }
        }
        if (!d.presentation && this.conference && !this.conference.transport.ufrag) {
          try {
            void this.connected(JSON.parse(d.params as string) as ConnectionData).catch((e: Error) => this.fail(`The voice chat did not connect: ${e.message}`))
          } catch {
            this.fail('Telegram sent a connection moho could not read')
          }
        }
        break
      case 'participants':
        if (d.call === this.target.call) this.participants(d.participants as TelegramVoiceParticipant[])
        break
      case 'call':
        if (d.call === this.target.call && !d.active) {
          this.hooks.toast('info', 'The voice chat ended')
          this.epoch++
          this.teardown()
        }
        break
    }
  }

  /** Plays one person's audio, through an analyser that says when they speak; a picture is kept for its tile. */
  private hear(e: RTCTrackEvent): void {
    const section = this.conference?.sections.find((s) => s.mid === e.transceiver.mid)
    if (!section?.userId) return
    if (e.track.kind === 'video') {
      this.pictures.set(section.mid, e.track)
      this.hooks.onChange()
      return
    }
    const stream = new MediaStream([e.track])
    const old = this.sinks.get(section.userId)
    old?.source?.disconnect()
    old?.el.remove()
    const el = document.createElement('audio')
    el.autoplay = true
    el.srcObject = stream
    el.muted = this.hooks.muted().deafened
    el.style.display = 'none'
    document.body.appendChild(el)
    void el.play().catch(() => {})
    let analyser: AnalyserNode | null = null
    let source: MediaStreamAudioSourceNode | null = null
    try {
      this.audio ??= new AudioContext()
      source = this.audio.createMediaStreamSource(stream)
      analyser = this.audio.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
    } catch {
      analyser = null
    }
    this.sinks.set(section.userId, { el, analyser, source })
  }

  private startMeters(): void {
    const buf = new Uint8Array(512)
    this.meters = setInterval(() => {
      const now = new Set<string>()
      for (const [id, { analyser }] of this.sinks) {
        if (!analyser) continue
        analyser.getByteTimeDomainData(buf)
        let peak = 0
        for (const b of buf) peak = Math.max(peak, Math.abs(b - 128) / 128)
        if (peak > 0.04) now.add(id)
      }
      const same = now.size === this.speakers.size && [...now].every((s) => this.speakers.has(s))
      if (!same) {
        this.speakers = now
        this.hooks.onChange()
      }
    }, 150)
  }
}
