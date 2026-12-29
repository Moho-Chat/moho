/**
 * A call held on a media server, which is what Element's calls are.
 *
 * The mesh beside this connects everybody to everybody: fine for a handful of
 * people, and nothing any other Matrix client speaks. Element Call sends one
 * stream up to a LiveKit SFU and gets everybody else's back down, which costs
 * one upload however many people are in the room - and, more to the point, is
 * where the people using Element already are.
 *
 * moho is a LiveKit client here and nothing more: the daemon has already
 * turned this account's identity into a URL and a token (see calls.rs), and
 * what happens after that is the SFU's own protocol rather than Matrix's.
 *
 * Deliberately not a second implementation of the tiles. It hands back the
 * same shape the mesh does - a list of people and their streams - so the grid,
 * the speaking ring and the corner view do not know which kind of call they
 * are drawing.
 */

import {
  BaseKeyProvider,
  ConnectionState,
  ExternalE2EEKeyProvider,
  ParticipantEvent,
  Room,
  RoomEvent,
  Track,
  type RemoteTrack,
  type RemoteTrackPublication
} from 'livekit-client'
import E2EEWorker from 'livekit-client/e2ee-worker?worker'
import H264TidyWorker from './h264tidy.worker?worker'

/** One person on the media server, and what they are sending. */
export interface SfuParticipant {
  /** LiveKit's own identity, which the JWT service sets to `user:device`. */
  key: string
  userId: string
  stream: MediaStream
  hasVideo: boolean
  /** Said by a service that knows; measured from the stream where it does not say. */
  speaking?: boolean
  /** Their microphone is off, where the service says so. */
  muted?: boolean
  /** Heard and not drawn: a call whose voices come mixed into one. */
  soundOnly?: boolean
}

/**
 * The keys a call's media is encrypted with, as Matrix hands them around.
 *
 * The media server forwards frames it cannot read: each participant makes a
 * key, sends it to the devices in the call over Matrix, and everybody's
 * player is told which key belongs to which participant. This is the provider
 * LiveKit asks for those keys, filled from the daemon's side of that
 * exchange - see calls.rs.
 *
 * The window sizes are Element's own, because a key provider that ratchets
 * differently from the other clients in a call is a key provider that decodes
 * nothing.
 */
class MatrixKeyProvider extends BaseKeyProvider {
  constructor() {
    super({ ratchetWindowSize: 10, keyringSize: 256 })
  }

  /** Somebody's key, for the participant the media server knows them as. */
  async setParticipantKey(identity: string, index: number, keyBase64: string): Promise<void> {
    let raw: Uint8Array
    try {
      raw = Uint8Array.from(atob(keyBase64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    } catch {
      return
    }
    // Imported as HKDF material rather than as a key: LiveKit derives the
    // cipher key from it, and Element hands it the same material, which is
    // what makes the two agree.
    const material = await crypto.subtle.importKey('raw', raw as BufferSource, 'HKDF', false, [
      'deriveBits',
      'deriveKey'
    ])
    this.onSetEncryptionKey(material, identity, index)
  }
}

export interface SfuHandlers {
  /** Somebody joined, left, or started sending something different. */
  onParticipants: (people: SfuParticipant[]) => void
  /** Whether this end is on the server, which is what "connected" means for
   *  a call held on one - being alone in it is still being in it. */
  onConnected: (connected: boolean) => void
  onError: (message: string) => void
  /** Somebody reacted, by the emoji's name on the service. */
  onReaction?: (userId: string, emoji: string) => void
  /** What somebody is saying, written down: said again as it is put right, and `done` once it is. */
  onCaption?: (id: string, userId: string, text: string, done: boolean) => void
}

/**
 * The Matrix user behind a LiveKit identity.
 *
 * The JWT service sets the identity to `@user:server:DEVICEID`, so the user id
 * is everything up to the last colon - which is not the same as splitting on
 * the first, because a Matrix id has a colon in it already.
 */
export function userFromIdentity(identity: string): string {
  // Fluxer names a participant `user_<id>_<connection>`.
  const fluxer = identity.match(/^user_(\d+)_/)
  if (fluxer) return fluxer[1]
  const cut = identity.lastIndexOf(':')
  return cut > 0 ? identity.slice(0, cut) : identity
}

export class SfuCall {
  private room: Room
  private handlers: SfuHandlers
  /** Where the keys go, for an encrypted call. Absent means one in the clear. */
  private keys: MatrixKeyProvider | null = null
  /** This end's own capture, so the tile shows what is being sent. */
  local: MediaStream | null = null

  /** A room key the server handed out (Fluxer's encrypted call media), set once the room is joined. */
  private sharedKey: string | null = null
  private shared: ExternalE2EEKeyProvider | null = null
  /**
   * Where every sender's and receiver's encoded frames pass, so received H.264
   * can be tidied for the hardware decoder (h264tidy.ts). Absent in an
   * encrypted call, where LiveKit's own worker has the frames, and where the
   * browser has no encoded streams.
   */
  private tidy: Worker | null = null
  /** The senders and receivers already routed: each gives up its encoded streams once, and LiveKit reuses them. */
  private routed = new WeakSet<RTCRtpSender | RTCRtpReceiver>()

  constructor(handlers: SfuHandlers, encrypted: boolean, sharedKey?: string | null) {
    this.handlers = handlers
    this.keys = encrypted ? new MatrixKeyProvider() : null
    this.sharedKey = sharedKey || null
    this.shared = this.sharedKey ? new ExternalE2EEKeyProvider() : null
    this.room = new Room({
      // Let LiveKit decide what to send as the window and the connection
      // change: it can see the packet loss and this cannot.
      adaptiveStream: true,
      dynacast: true,
      // A call in an encrypted room is encrypted between the people in it,
      // with the server forwarding frames it cannot read. The worker is where
      // the frames are actually enciphered - the browser will only let a
      // transform touch them off the main thread.
      ...(this.keys
        ? { e2ee: { keyProvider: this.keys as unknown as BaseKeyProvider, worker: new E2EEWorker() } }
        : this.shared
          ? { e2ee: { keyProvider: this.shared, worker: new E2EEWorker() } }
          : {})
    })
    if (!this.keys && !this.shared && 'createEncodedStreams' in RTCRtpSender.prototype) {
      this.tidy = new H264TidyWorker()
      this.room.localParticipant.on(ParticipantEvent.LocalSenderCreated, (sender) => this.route(sender, false))
    }
    const announce = (): void => this.handlers.onParticipants(this.people())
    this.room
      .on(RoomEvent.TrackSubscribed, (track) => {
        if (track.receiver) this.route(track.receiver, track.kind === Track.Kind.Video)
        announce()
      })
      .on(RoomEvent.TrackUnsubscribed, announce)
      .on(RoomEvent.ParticipantConnected, announce)
      .on(RoomEvent.ParticipantDisconnected, announce)
      .on(RoomEvent.Disconnected, () => {
        this.handlers.onParticipants([])
        this.handlers.onConnected(false)
      })
      // Frames arriving that cannot be read. In an encrypted call that means
      // somebody's key never got here, or theirs and ours disagree - which
      // looks exactly like a working call with silence in it, so it is worth
      // saying rather than leaving people to wonder why nobody is talking.
      .on(RoomEvent.EncryptionError, (error) =>
        this.handlers.onError(`Cannot read what somebody in the call is sending: ${error.message}`)
      )
      .on(RoomEvent.ConnectionStateChanged, (state) => {
        // Being on the server is what connected means here, whether or not
        // anybody else has arrived - unlike the mesh, where there is nothing
        // to be connected *to* until somebody answers.
        this.handlers.onConnected(state === ConnectionState.Connected)
        announce()
      })
  }

  /** Whether this call's media is encrypted end to end. */
  get encrypted(): boolean {
    return this.keys !== null
  }

  /** This end's own key, which everybody else has to be told about. */
  async useOwnKey(identity: string, index: number, keyBase64: string): Promise<void> {
    if (!this.keys) return
    await this.keys.setParticipantKey(identity, index, keyBase64)
    await this.room.setE2EEEnabled(true)
  }

  /** Somebody else's key, as it arrives over Matrix. */
  async useTheirKey(identity: string, index: number, keyBase64: string): Promise<void> {
    await this.keys?.setParticipantKey(identity, index, keyBase64)
  }

  /**
   * Joins the media server and starts sending. A call joined `muted` does not
   * open the microphone at all until it is unmuted.
   */
  async join(url: string, token: string, video: boolean, muted = false): Promise<void> {
    if (this.shared && this.sharedKey) {
      await this.shared.setKey(this.sharedKey)
      await this.room.setE2EEEnabled(true)
    }
    // With encoded streams on, the browser holds every frame until it is
    // taken (see `route`), so nothing reaches a decoder before it is tidied -
    // including a sender's first keyframe, which may be its only one.
    await this.room.connect(url, token, this.tidy ? { rtcConfig: { encodedInsertableStreams: true } as RTCConfiguration } : undefined)
    if (!muted) {
      try {
        await this.room.localParticipant.setMicrophoneEnabled(true)
      } catch (e) {
        // A machine with no microphone still belongs in the call as a listener.
        this.handlers.onError(`Couldn't open the microphone: ${(e as Error).message}`)
      }
    }
    if (video) {
      try {
        await this.room.localParticipant.setCameraEnabled(true)
      } catch (e) {
        // A machine with no camera still belongs in the call.
        this.handlers.onError(`Couldn't open the camera: ${(e as Error).message}`)
      }
    }
    this.local = this.ownStream()
    this.handlers.onConnected(this.room.state === ConnectionState.Connected)
    this.handlers.onParticipants(this.people())
  }

  /** Everybody else, with whatever they are currently sending. */
  people(): SfuParticipant[] {
    const out: SfuParticipant[] = []
    for (const participant of this.room.remoteParticipants.values()) {
      const stream = new MediaStream()
      let hasVideo = false
      for (const publication of participant.trackPublications.values()) {
        const track = (publication as RemoteTrackPublication).track as RemoteTrack | undefined
        if (!track?.mediaStreamTrack) continue
        stream.addTrack(track.mediaStreamTrack)
        if (track.kind === Track.Kind.Video) hasVideo = true
      }
      if (stream.getTracks().length === 0) continue
      out.push({
        key: participant.identity,
        userId: userFromIdentity(participant.identity),
        stream,
        hasVideo
      })
    }
    return out
  }

  /** What this end is sending, for its own tile. */
  private ownStream(): MediaStream | null {
    const stream = new MediaStream()
    for (const publication of this.room.localParticipant.trackPublications.values()) {
      const track = publication.track?.mediaStreamTrack
      if (track) stream.addTrack(track)
    }
    return stream.getTracks().length > 0 ? stream : null
  }

  /** Silences the microphone, or lets it speak again. Returns muted. */
  async toggleMute(): Promise<boolean> {
    const on = this.room.localParticipant.isMicrophoneEnabled
    await this.room.localParticipant.setMicrophoneEnabled(!on)
    return on
  }

  /** Silences the microphone, or lets it speak, whichever it is now. */
  async setMuted(muted: boolean): Promise<void> {
    if (this.room.localParticipant.isMicrophoneEnabled === !muted) return
    await this.room.localParticipant.setMicrophoneEnabled(!muted)
    this.local = this.ownStream()
  }

  /**
   * Turns the camera on, or off. Returns whether it is on.
   *
   * A call could be *joined* with video and never changed after - the camera
   * was a decision made once, before anybody was on screen, which is the
   * moment nobody knows yet whether they want to be seen.
   */
  async toggleCamera(): Promise<boolean> {
    const on = this.room.localParticipant.isCameraEnabled
    await this.room.localParticipant.setCameraEnabled(!on)
    // The local tile shows what this end is sending, so it has to be rebuilt
    // when that changes - the same reason toggleScreen does it.
    this.local = this.ownStream()
    return !on
  }

  /** Whether this end is sending a picture at all. */
  get cameraOn(): boolean {
    return this.room.localParticipant.isCameraEnabled
  }

  /** Whether this end is sharing a screen. */
  get sharingScreen(): boolean {
    return this.room.localParticipant.isScreenShareEnabled
  }

  /**
   * Shares a screen that has already been opened, or stops with null.
   * Returns whether one is being shared.
   *
   * Opened by the caller rather than by LiveKit, so that a share here is
   * chosen and checked exactly as it is in a call between two people or on
   * Discord - one picker, and nothing published until a picture exists.
   */
  async setScreen(stream: MediaStream | null): Promise<boolean> {
    const participant = this.room.localParticipant
    if (!stream) {
      for (const publication of [...participant.trackPublications.values()]) {
        if (publication.source === Track.Source.ScreenShare && publication.track) {
          await participant.unpublishTrack(publication.track, true)
        }
      }
    } else {
      const track = stream.getVideoTracks()[0]
      if (track) await participant.publishTrack(track, { source: Track.Source.ScreenShare, name: 'screen' })
    }
    this.local = this.ownStream()
    return participant.isScreenShareEnabled
  }

  /**
   * What the connection says is actually arriving, per participant.
   *
   * Tracks existing is not the same as tracks being readable: an undecodable
   * stream is still a stream, with silence in it. The receiver's own counters
   * are what tell the two apart.
   */
  async arriving(): Promise<{ identity: string; packets: number; samples: number }[]> {
    const out: { identity: string; packets: number; samples: number }[] = []
    for (const participant of this.room.remoteParticipants.values()) {
      let packets = 0
      let samples = 0
      for (const publication of participant.trackPublications.values()) {
        const receiver = (publication as RemoteTrackPublication).track?.receiver
        if (!receiver) continue
        const stats = await receiver.getStats()
        stats.forEach((report) => {
          if (report.type !== 'inbound-rtp') return
          packets += (report as { packetsReceived?: number }).packetsReceived ?? 0
          samples += (report as { totalSamplesReceived?: number }).totalSamplesReceived ?? 0
        })
      }
      out.push({ identity: participant.identity, packets, samples })
    }
    return out
  }

  /** Leaves, letting go of the camera and the microphone. */
  async leave(): Promise<void> {
    await this.room.disconnect()
    this.local = null
    this.tidy?.terminate()
    this.tidy = null
  }

  /**
   * Hands a sender's or receiver's encoded frames to the tidy worker: somebody
   * else's video to be tidied, everything else straight through. Every one of
   * them must come here once encoded streams are on, or its media stops.
   *
   * Why not an RTCRtpScriptTransform on the receiver: on a LiveKit server's
   * receivers, whose streams are not named in the SDP until their first packet,
   * Chromium sends the frames around it - not one reached the worker, however
   * early it was set - while these streams carry every frame.
   */
  private route(endpoint: RTCRtpSender | RTCRtpReceiver, video: boolean): void {
    if (!this.tidy || this.routed.has(endpoint)) return
    this.routed.add(endpoint)
    try {
      const { readable, writable } = (endpoint as unknown as { createEncodedStreams(): { readable: ReadableStream; writable: WritableStream } }).createEncodedStreams()
      this.tidy.postMessage({ readable, writable, video }, [readable, writable])
    } catch {
      // Already given up (a reused receiver keeps its first pipe), or the
      // browser will not: it decodes as it always did.
    }
  }

  /**
   * Whether the media server is telling us it cannot read what is arriving.
   *
   * Element encrypts a call's media per sender in an encrypted room, with the
   * keys shared over Matrix. moho does not do that yet, so a call in such a
   * room is one where everybody is connected and nobody can hear anybody -
   * which is worth saying rather than leaving people to wonder.
   */
  get anyoneUndecodable(): boolean {
    return [...this.room.remoteParticipants.values()].some((p) =>
      [...p.trackPublications.values()].some((pub) => pub.isEncrypted && !pub.isSubscribed)
    )
  }
}
