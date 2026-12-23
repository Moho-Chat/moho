/**
 * A Google Meet call or a Google Chat huddle, in Moho's own call view.
 *
 * Meet's page is in the call, hidden (main/google-meet.ts), and `shared/meetpage.js` in it carries the call here over a
 * peer connection on this machine. This is that connection's other end: it gives the page the microphone, camera and
 * screen Moho opened, and takes the call's voices and pictures and who they are. The messages are described at the top of
 * that file. What the page says is read as a stranger's words: it can be wrong about its call and nothing else.
 *
 * Meet sends the voices as three mixed streams, never one person's. They are carried by entries that are heard and not
 * drawn, so nobody's own volume can be set, and who is speaking is what Meet says.
 *
 * It answers to the same calls as the LiveKit client (`SfuCall`), so the call bar, the tiles, mute, camera, screen
 * sharing and hang-up are the window's own for this call too.
 */
import type { SfuHandlers, SfuParticipant } from './livekit'

/** Somebody at the call's door. */
export interface MeetKnock {
  id: string
  name: string
}

export interface MeetHandlers extends SfuHandlers {
  /** What the call waits for, in words, or null when it no longer does. */
  onWaiting?: (why: string | null) => void
  onKnocks?: (knocks: MeetKnock[]) => void
  /** Somebody in the call muted this account. */
  onMuted?: () => void
  /** Meet stopped showing the shared screen. */
  onScreenStopped?: () => void
  onNotice?: (message: string) => void
}

export interface MeetPerson {
  id: string
  name: string
  self: boolean
  muted?: boolean
  speaking: boolean
  presenting: boolean
}

export interface MeetTrack {
  mid: string
  kind: 'voice' | 'picture' | 'screen'
  participant: string
}

const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])
const word = (v: unknown, most = 200): string => (typeof v === 'string' ? v.slice(0, most) : '')

/** Who is in the call, out of the page's message. */
export function meetPeople(v: unknown): MeetPerson[] {
  return list(v)
    .filter((p) => word(p.id))
    .slice(0, 500)
    .map((p) => ({
      id: word(p.id),
      name: word(p.name),
      self: p.self === true,
      muted: typeof p.muted === 'boolean' ? p.muted : undefined,
      speaking: p.speaking === true,
      presenting: p.presenting === true
    }))
}

export function meetTracks(v: unknown): MeetTrack[] {
  return list(v)
    .filter((t) => word(t.mid) && (t.kind === 'voice' || t.kind === 'picture' || t.kind === 'screen'))
    .slice(0, 100)
    .map((t) => ({ mid: word(t.mid), kind: t.kind as MeetTrack['kind'], participant: word(t.participant) }))
}

const SCREEN = '#screen'

/** A tile each for the others, one more for what somebody shares, one for a picture nobody is known to own, and the voices
 *  together, heard and not drawn. */
export function meetTiles(people: MeetPerson[], tracks: MeetTrack[], stream: (mid: string) => MediaStream | null, nothing: (key: string) => MediaStream): SfuParticipant[] {
  const out: SfuParticipant[] = []
  const others = people.filter((p) => !p.self)
  for (const p of others) {
    const picture = tracks.find((t) => t.kind === 'picture' && t.participant === p.id)
    const shown = picture ? stream(picture.mid) : null
    out.push({ key: p.id, userId: p.id, stream: shown ?? nothing(p.id), hasVideo: !!shown, speaking: p.speaking, muted: p.muted })
  }
  for (const t of tracks) {
    const arriving = stream(t.mid)
    if (!arriving) continue
    if (t.kind === 'voice') out.push({ key: `voice:${t.mid}`, userId: '', stream: arriving, hasVideo: false, soundOnly: true })
    else if (t.kind === 'screen') out.push({ key: `${t.participant || t.mid}${SCREEN}`, userId: `${t.participant}${SCREEN}`, stream: arriving, hasVideo: true, speaking: false })
    else if (!others.some((p) => p.id === t.participant)) out.push({ key: `picture:${t.mid}`, userId: t.participant, stream: arriving, hasVideo: true, speaking: false })
  }
  return out
}

/** Names a tile's person, for the ids `meetTiles` gives out. */
export function meetName(people: MeetPerson[], userId: string): string {
  const screen = userId.endsWith(SCREEN)
  const name = people.find((p) => p.id === (screen ? userId.slice(0, -SCREEN.length) : userId))?.name || 'Somebody in the call'
  return screen ? `${name} (screen)` : name
}

/** The page's sections that are filled from here, in the order they are offered. */
const SENT = ['mic', 'camera', 'screen'] as const

export class GoogleMeetCall {
  /** The meeting's address, once joining. */
  url = ''
  /** Meet said there is no such meeting. */
  missing = false
  readonly callId = crypto.randomUUID()
  private pc: RTCPeerConnection | null = null
  private mic: MediaStreamTrack | null = null
  private cam: MediaStreamTrack | null = null
  private screen: MediaStream | null = null
  private everybody: MeetPerson[] = []
  private tracks: MeetTrack[] = []
  private streams = new Map<string, MediaStream>()
  private early: RTCIceCandidateInit[] = []
  private signalled: Promise<void> = Promise.resolve()
  private off: (() => void) | null = null
  private muted = true
  private closed = false
  local: MediaStream | null = null

  constructor(private handlers: MeetHandlers) {}

  get cameraOn(): boolean {
    return !!this.cam
  }

  get sharingScreen(): boolean {
    return !!this.screen
  }

  nameFor(userId: string): string {
    return meetName(this.everybody, userId)
  }

  private tell(): void {
    this.handlers.onParticipants(this.people())
  }

  private control(control: string, more: Record<string, unknown>): void {
    void window.moho.meetCall('control', { callId: this.callId, control, ...more }).catch(() => {})
  }

  /** `accountId` is the Google Chat account to be in the call as; `fromAccountId` the one whose conversation it is in. */
  async join(url: string, who: { accountId?: string; fromAccountId?: string; name?: string }, video: boolean, muted: boolean): Promise<void> {
    this.url = url
    this.off = window.moho.onMeetCallEvent((e) => {
      if (e.callId === this.callId && !this.closed) this.hear(e)
    })
    this.muted = muted
    if (!muted) await this.openMic()
    if (video) await this.openCamera().catch((e: Error) => this.handlers.onError(`Couldn't open the camera: ${e.message}`))
    if (this.closed) return
    this.rebuildLocal()
    await window.moho.meetCall('join', { callId: this.callId, url, ...who, video: !!this.cam, muted: this.muted })
  }

  private hear(e: Record<string, unknown>): void {
    if (e.type === 'ready') this.connect()
    else if (e.type === 'signal') {
      const pc = this.pc
      this.signalled = this.signalled.then(() => this.signal(pc, (e.data ?? {}) as Record<string, unknown>)).catch(() => {})
    } else if (e.type === 'participants') {
      this.everybody = meetPeople(e.participants)
      this.tell()
    } else if (e.type === 'tracks') {
      this.tracks = meetTracks(e.tracks)
      this.tell()
    } else if (e.type === 'knocks') {
      this.handlers.onKnocks?.(list(e.knocks).map((k) => ({ id: word(k.id), name: word(k.name) || 'Somebody' })))
    } else if (e.type === 'state') {
      this.handlers.onWaiting?.(e.state === 'waiting' ? word(e.detail) || 'Waiting to be let in' : null)
      if (e.state === 'connected') this.handlers.onConnected(true)
      if (e.code === 'not-found') this.missing = true
      if (e.state === 'error' || e.code === 'removed') this.handlers.onError(word(e.detail) || 'The call was cut off')
      if (e.state === 'error' || e.state === 'ended') this.handlers.onConnected(false)
    } else if (e.type === 'muted') {
      this.handlers.onMuted?.()
    } else if (e.type === 'screen') {
      if (e.on === false && this.screen) {
        this.stopScreen()
        this.handlers.onScreenStopped?.()
      }
    } else if (e.type === 'notice') {
      this.handlers.onNotice?.(word(e.detail))
    } else if (e.type === 'problem') {
      this.handlers.onError(word(e.detail))
    }
  }

  /** The page has started, or started over: what was connected to the last one is gone. */
  private connect(): void {
    this.pc?.close()
    this.streams.clear()
    this.tracks = []
    this.early = []
    const pc = new RTCPeerConnection({ iceServers: [] })
    this.pc = pc
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send({ type: 'candidate', candidate: e.candidate.toJSON() })
    }
    pc.ontrack = () => this.tell()
  }

  private send(data: Record<string, unknown>): void {
    void window.moho.meetCall('signal', { callId: this.callId, data }).catch(() => {})
  }

  private async signal(pc: RTCPeerConnection | null, data: Record<string, unknown>): Promise<void> {
    // Said of a connection that has since been replaced.
    if (!pc || pc !== this.pc || pc.signalingState === 'closed') return
    if (data.type === 'candidate') {
      const candidate = data.candidate as RTCIceCandidateInit
      if (pc.remoteDescription) await pc.addIceCandidate(candidate).catch(() => {})
      else this.early.push(candidate)
      return
    }
    if (data.type !== 'offer' || typeof data.sdp !== 'string') return
    const first = !pc.remoteDescription
    await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp })
    if (first) {
      for (const t of pc.getTransceivers().slice(0, SENT.length + 1)) t.direction = 'sendonly'
      await this.fill()
    }
    await pc.setLocalDescription()
    this.send({ type: 'answer', sdp: pc.localDescription!.sdp })
    for (const c of this.early.splice(0)) await pc.addIceCandidate(c).catch(() => {})
  }

  /** Puts what is open into the page's sections, and nothing where it is not. */
  private async fill(): Promise<void> {
    const sections = this.pc?.getTransceivers() ?? []
    const open = { mic: this.mic, camera: this.cam, screen: this.screen?.getVideoTracks()[0] ?? null }
    await Promise.all(SENT.map((name, i) => sections[i]?.sender.replaceTrack(open[name])))
  }

  private stream(mid: string): MediaStream | null {
    const track = this.pc?.getTransceivers().find((t) => t.mid === mid)?.receiver.track
    if (!track) return null
    if (!this.streams.has(mid)) this.streams.set(mid, new MediaStream([track]))
    return this.streams.get(mid)!
  }

  people(): SfuParticipant[] {
    return meetTiles(this.everybody, this.tracks, (mid) => this.stream(mid), (key) => {
      if (!this.streams.has(key)) this.streams.set(key, new MediaStream())
      return this.streams.get(key)!
    })
  }

  private rebuildLocal(): void {
    const picture = this.screen?.getVideoTracks()[0] ?? this.cam
    const tracks = [...(this.mic && !this.muted ? [this.mic] : []), ...(picture ? [picture] : [])]
    this.local = tracks.length > 0 ? new MediaStream(tracks) : null
  }

  /** The microphone is opened when it is first wanted, not before. */
  private async openMic(): Promise<void> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      this.mic = stream.getAudioTracks()[0] ?? null
      if (this.closed) this.mic?.stop()
    } catch (e) {
      this.muted = true
      this.handlers.onError(`Couldn't open the microphone: ${(e as Error).message}`)
      this.handlers.onMuted?.()
    }
  }

  private async openCamera(): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
    this.cam = stream.getVideoTracks()[0] ?? null
    if (this.closed) this.cam?.stop()
  }

  /** Muting is done here, at the source: Meet's own button is pressed only for the others to see it. */
  async setMuted(muted: boolean): Promise<void> {
    this.muted = muted
    if (!muted && !this.mic) await this.openMic()
    if (this.closed) return
    if (this.mic) this.mic.enabled = !this.muted
    await this.fill()
    this.rebuildLocal()
    this.control('mute', { value: this.muted })
  }

  async toggleCamera(): Promise<boolean> {
    if (this.cam) {
      this.cam.stop()
      this.cam = null
    } else {
      await this.openCamera()
    }
    await this.fill()
    this.rebuildLocal()
    this.control('camera', { value: !!this.cam })
    return this.cameraOn
  }

  private stopScreen(): void {
    this.screen?.getTracks().forEach((t) => t.stop())
    this.screen = null
    void this.fill()
    this.rebuildLocal()
  }

  /** Shares a screen already opened, or stops with null. */
  async setScreen(stream: MediaStream | null): Promise<boolean> {
    if (!stream) {
      if (this.screen) this.control('screen', { value: false })
      this.stopScreen()
      return false
    }
    const track = stream.getVideoTracks()[0]
    if (!track) return false
    // Text is to stay sharp rather than smooth.
    track.contentHint = 'detail'
    track.addEventListener('ended', () => {
      if (this.screen !== stream) return
      void this.setScreen(null)
      this.handlers.onScreenStopped?.()
    })
    this.screen = stream
    await this.fill()
    this.rebuildLocal()
    this.control('screen', { value: true })
    return true
  }

  /** Answers somebody who asks to be let in. */
  admit(id: string, letIn: boolean): void {
    this.control('admit', { id, value: letIn })
  }

  /** What is arriving: the voices come mixed, so it is said of the mixes. */
  async arriving(): Promise<{ identity: string; packets: number; samples: number }[]> {
    const pc = this.pc
    if (!pc) return []
    const voices = pc.getTransceivers().filter((t) => this.tracks.some((k) => k.kind === 'voice' && k.mid === t.mid))
    return Promise.all(
      voices.map(async (t) => {
        const row = { identity: `voice:${t.mid}`, packets: 0, samples: 0 }
        ;(await t.receiver.getStats()).forEach((report) => {
          if (report.type !== 'inbound-rtp') return
          row.packets += (report as { packetsReceived?: number }).packetsReceived ?? 0
          row.samples += (report as { totalSamplesReceived?: number }).totalSamplesReceived ?? 0
        })
        return row
      })
    )
  }

  async leave(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.off?.()
    for (const track of [this.mic, this.cam, ...(this.screen?.getTracks() ?? [])]) track?.stop()
    this.local = null
    this.pc?.close()
    this.pc = null
    await window.moho.meetCall('leave', { callId: this.callId }).catch(() => {})
  }
}
