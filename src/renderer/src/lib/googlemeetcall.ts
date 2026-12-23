/**
 * A Google Meet / Google Chat Huddle call bridged into moho's own CallStage.
 *
 * The main process runs a hidden Google Meet engine (main/google-meet.ts + preload/meetbridge.ts)
 * signed in with the Google Chat account's cookies. This class holds the local loopback
 * RTCPeerConnection on the renderer side, captures the user's mic, camera, and screen share with
 * moho's own controls, and exposes the same `SfuCall` / `MattermostCall` interface so CallStage,
 * CallAudio (per-user volume & deafen), PiP, and pop-out windows work identically to every other
 * call in moho.
 */
import type { SfuHandlers, SfuParticipant } from './livekit'

interface BridgeParticipant {
  id: string
  name: string
}

export class GoogleMeetCall {
  readonly callId = `gmeet-${Math.random().toString(36).slice(2, 10)}`
  private pc: RTCPeerConnection | null = null
  private mic: MediaStreamTrack | null = null
  private cam: MediaStreamTrack | null = null
  private camSender: RTCRtpSender | null = null
  private screen: MediaStream | null = null
  private screenTrack: MediaStreamTrack | null = null
  private remote = new Map<string, { track: MediaStreamTrack; streamId: string }>()
  private participantNames: BridgeParticipant[] = []
  private pendingIce: RTCIceCandidateInit[] = []
  private off: (() => void) | null = null
  private muted = true
  private _cameraOn = false
  private makingOffer = false
  private closed = false
  local: MediaStream | null = null

  constructor(private handlers: SfuHandlers) {}

  get cameraOn(): boolean {
    return this._cameraOn
  }

  get sharingScreen(): boolean {
    return !!this.screen
  }

  /** Resolves a remote participant display name from the bridge's scraped participant roster. */
  nameFor(userId: string): string | undefined {
    const exact = this.participantNames.find((p) => p.id === userId)
    if (exact?.name) return exact.name
    // Stream IDs from Google Meet don't always match DOM participant IDs; map positional fallback.
    const idx = [...this.streamIds()].indexOf(userId)
    if (idx >= 0 && this.participantNames[idx]?.name) {
      return this.participantNames[idx].name
    }
    return undefined
  }

  private streamIds(): Set<string> {
    const ids = new Set<string>()
    for (const r of this.remote.values()) {
      if (r.track.readyState !== 'ended') ids.add(r.streamId)
    }
    return ids
  }

  private rebuildLocal(): void {
    const tracks: MediaStreamTrack[] = []
    if (this.mic && !this.muted && this.mic.readyState === 'live') tracks.push(this.mic)
    if (this.screenTrack && this.screenTrack.readyState === 'live') tracks.push(this.screenTrack)
    else if (this.cam && this._cameraOn && this.cam.readyState === 'live') tracks.push(this.cam)
    this.local = tracks.length > 0 ? new MediaStream(tracks) : null
  }

  async join(url: string, accountId: string | undefined, video: boolean, muted: boolean): Promise<void> {
    const pc = new RTCPeerConnection({ iceServers: [] })
    this.pc = pc

    this.off = window.moho.onMeetCallEvent((ev) => {
      if (ev.callId !== this.callId || this.closed) return
      if (ev.type === 'signal' && ev.data) {
        void this.onSignal(ev.data as Record<string, unknown>).catch(() => {})
      } else if (ev.type === 'participants' && Array.isArray(ev.participants)) {
        this.participantNames = (ev.participants as BridgeParticipant[]).filter((p) => p && typeof p.name === 'string')
        this.handlers.onParticipants(this.people())
      } else if (ev.type === 'state') {
        if (ev.state === 'connected') {
          this.handlers.onConnected(true)
        } else if (ev.state === 'waiting' && typeof ev.detail === 'string') {
          this.handlers.onError(ev.detail)
        } else if (ev.state === 'error') {
          if (typeof ev.detail === 'string' && ev.detail) this.handlers.onError(ev.detail)
          this.handlers.onConnected(false)
        } else if (ev.state === 'ended') {
          this.handlers.onConnected(false)
        }
      }
    })

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        void window.moho.meetCall('signal', {
          callId: this.callId,
          data: { type: 'candidate', candidate: ev.candidate.toJSON() }
        }).catch(() => {})
      }
    }

    pc.onnegotiationneeded = () => {
      void this.offer()
    }

    pc.ontrack = (ev) => {
      const track = ev.track
      const streamId = ev.streams[0]?.id ?? track.id
      this.remote.set(track.id, { track, streamId })
      track.onended = () => {
        this.remote.delete(track.id)
        this.handlers.onParticipants(this.people())
      }
      track.onmute = () => this.handlers.onParticipants(this.people())
      track.onunmute = () => this.handlers.onParticipants(this.people())
      this.handlers.onParticipants(this.people())
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false
      })
      this.mic = stream.getAudioTracks()[0] ?? null
      this.cam = stream.getVideoTracks()[0] ?? null
    } catch (e) {
      this.handlers.onError(`Couldn't open microphone/camera: ${(e as Error).message}`)
    }

    this.muted = muted || !this.mic
    this._cameraOn = Boolean(video && this.cam)

    if (this.mic) {
      this.mic.enabled = !this.muted
      pc.addTrack(this.mic, new MediaStream([this.mic]))
    }
    if (this.cam) {
      this.cam.enabled = this._cameraOn
      this.camSender = pc.addTrack(this.cam, new MediaStream([this.cam]))
    }
    this.rebuildLocal()

    await window.moho.meetCall('join', {
      callId: this.callId,
      url,
      accountId,
      video: this._cameraOn,
      muted: this.muted
    })
    await this.offer()
    this.handlers.onParticipants(this.people())
  }

  private async offer(): Promise<void> {
    const pc = this.pc
    if (!pc || this.makingOffer || this.closed) return
    try {
      this.makingOffer = true
      await pc.setLocalDescription()
      if (pc.localDescription) {
        await window.moho.meetCall('signal', {
          callId: this.callId,
          data: { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
        })
      }
    } catch {
      // Ignore transient glare
    } finally {
      this.makingOffer = false
    }
  }

  private async onSignal(msg: Record<string, unknown>): Promise<void> {
    const pc = this.pc
    if (!pc || this.closed) return
    if (msg.type === 'candidate' && msg.candidate) {
      const cand = msg.candidate as RTCIceCandidateInit
      if (pc.remoteDescription?.type) await pc.addIceCandidate(cand).catch(() => {})
      else this.pendingIce.push(cand)
      return
    }
    if (msg.type === 'offer' || msg.type === 'answer') {
      await pc.setRemoteDescription(msg as unknown as RTCSessionDescriptionInit)
      for (const c of this.pendingIce.splice(0)) {
        await pc.addIceCandidate(c).catch(() => {})
      }
      if (msg.type === 'offer') {
        await pc.setLocalDescription()
        if (pc.localDescription) {
          await window.moho.meetCall('signal', {
            callId: this.callId,
            data: { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
          })
        }
      }
    }
  }

  people(): SfuParticipant[] {
    const byStream = new Map<string, MediaStream>()
    const hasVid = new Set<string>()
    for (const { track, streamId } of this.remote.values()) {
      if (track.readyState === 'ended') continue
      const stream = byStream.get(streamId) ?? new MediaStream()
      stream.addTrack(track)
      byStream.set(streamId, stream)
      if (track.kind === 'video' && !track.muted) hasVid.add(streamId)
    }
    return [...byStream.entries()].map(([streamId, stream]) => ({
      key: streamId,
      userId: streamId,
      stream,
      hasVideo: hasVid.has(streamId)
    }))
  }

  async setMuted(muted: boolean): Promise<void> {
    if (!this.mic && !muted) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        })
        this.mic = s.getAudioTracks()[0] ?? null
        if (this.mic && this.pc) {
          this.pc.addTrack(this.mic, new MediaStream([this.mic]))
        }
      } catch (e) {
        this.handlers.onError(`Couldn't open microphone: ${(e as Error).message}`)
        return
      }
    }
    this.muted = muted || !this.mic
    if (this.mic) this.mic.enabled = !this.muted
    this.rebuildLocal()
    await window.moho.meetCall('control', { callId: this.callId, control: 'mute', value: this.muted }).catch(() => {})
  }

  async toggleCamera(): Promise<boolean> {
    if (this._cameraOn) {
      this._cameraOn = false
      if (this.cam) {
        this.cam.stop()
        this.cam = null
      }
      if (this.camSender && !this.screenTrack) {
        await this.camSender.replaceTrack(null).catch(() => {})
      }
      this.rebuildLocal()
      await window.moho.meetCall('control', { callId: this.callId, control: 'camera', value: false }).catch(() => {})
      return false
    }
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
    const track = stream.getVideoTracks()[0]
    if (!track) return false
    this.cam = track
    this._cameraOn = true
    if (this.pc) {
      if (this.camSender) await this.camSender.replaceTrack(track).catch(() => {})
      else this.camSender = this.pc.addTrack(track, new MediaStream([track]))
    }
    this.rebuildLocal()
    await window.moho.meetCall('control', { callId: this.callId, control: 'camera', value: true }).catch(() => {})
    return true
  }

  async setScreen(stream: MediaStream | null): Promise<boolean> {
    const pc = this.pc
    if (!pc) return false
    if (!stream) {
      this.screen?.getTracks().forEach((t) => t.stop())
      this.screen = null
      this.screenTrack = null
      if (this.camSender) {
        await this.camSender.replaceTrack(this._cameraOn ? this.cam : null).catch(() => {})
      }
      this.rebuildLocal()
      if (!this._cameraOn) {
        await window.moho.meetCall('control', { callId: this.callId, control: 'camera', value: false }).catch(() => {})
      }
      return false
    }
    const track = stream.getVideoTracks()[0]
    if (!track) return false
    this.screen = stream
    this.screenTrack = track
    if (this.camSender) await this.camSender.replaceTrack(track).catch(() => {})
    else this.camSender = pc.addTrack(track, stream)
    this.rebuildLocal()
    await window.moho.meetCall('control', { callId: this.callId, control: 'camera', value: true }).catch(() => {})
    return true
  }

  async arriving(): Promise<{ identity: string; packets: number; samples: number }[]> {
    const pc = this.pc
    if (!pc) return []
    const out = new Map<string, { identity: string; packets: number; samples: number }>()
    for (const receiver of pc.getReceivers()) {
      const entry = this.remote.get(receiver.track.id)
      if (!entry) continue
      const row = out.get(entry.streamId) ?? { identity: entry.streamId, packets: 0, samples: 0 }
      const stats = await receiver.getStats()
      stats.forEach((report) => {
        if (report.type !== 'inbound-rtp') return
        row.packets += (report as { packetsReceived?: number }).packetsReceived ?? 0
        row.samples += (report as { totalSamplesReceived?: number }).totalSamplesReceived ?? 0
      })
      out.set(entry.streamId, row)
    }
    return [...out.values()]
  }

  async leave(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.off?.()
    this.off = null
    await window.moho.meetCall('leave', { callId: this.callId }).catch(() => {})
    this.mic?.stop()
    this.cam?.stop()
    this.screen?.getTracks().forEach((t) => t.stop())
    this.mic = null
    this.cam = null
    this.screen = null
    this.screenTrack = null
    this.local = null
    this.pc?.close()
    this.pc = null
  }
}
