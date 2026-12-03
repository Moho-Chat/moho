/**
 * A Slack huddle: an Amazon Chime meeting, joined with Amazon's own client library.
 *
 * The daemon asks Slack for the meeting and this account's place in it (backend/slack/huddles.rs); the rest is between
 * this window and Amazon. The library is large and only this needs it, so it is loaded when a huddle is joined.
 *
 * Chime sends everybody's voices as one mixed track rather than one each. It is carried by an entry of its own that is
 * heard and not drawn, so a person's own volume cannot be set in a huddle, and who is speaking is what Chime says.
 *
 * It answers to the same calls as the LiveKit client (`SfuCall`), so the call bar, the tiles, mute, camera, screen
 * sharing and hang-up are the window's own for this call too.
 */
import { decodeReaction, encodeReaction } from './peermessage'
import type { SfuHandlers, SfuParticipant } from './livekit'
import type { AudioVideoObserver, DefaultMeetingSession, VideoTileState } from 'amazon-chime-sdk-js'

/** What the daemon hands over: Chime's own records, and Slack's id for the huddle. */
interface Way {
  meeting: Record<string, unknown>
  attendee: { AttendeeId?: string; Attendee?: { AttendeeId: string } } & Record<string, unknown>
  roomId: string
}

/** The Slack person an attendee is: Slack names them `<team>-<room>-<user>`, with `#content` for what they share, and a
 *  number after the person where they are in it on more than one device. */
export function slackUserOf(externalUserId: string): string {
  return externalUserId.replace(/#.*$/, '').split('-')[2] ?? externalUserId
}

/** Why a huddle stopped, in words, where it was not simply over (MeetingSessionStatusCode). */
export function stopped(code: number): string {
  if (code === 2) return 'You joined the huddle on another device'
  if (code === 22) return 'You were removed from the huddle'
  if (code === 4) return 'The huddle is full'
  return code === 0 || code === 1 || code === 5 ? '' : 'The huddle was cut off'
}

/** The mixed sound of everybody else. */
export const MIX = 'huddle-sound'

const CONTENT = '#content'

/** The part of the call's data channel Slack's apps talk to each other on. */
const TALK = 'data-channel'

export class SlackHuddle {
  private session: DefaultMeetingSession | null = null
  private attendeeId = ''
  private roomId = ''
  private attendees = new Map<string, string>()
  private videos = new Map<number, VideoTileState>()
  private empty = new Map<string, MediaStream>()
  private speaking = new Set<string>()
  private mix: MediaStream | null = null
  private mic: MediaStream | null = null
  private cam: MediaStream | null = null
  private screen: MediaStream | null = null
  private muted = true
  private left = false
  private stats: RTCStatsReport | null = null
  local: MediaStream | null = null

  constructor(
    private bufferId: string,
    private handlers: SfuHandlers
  ) {}

  get cameraOn(): boolean {
    return !!this.cam
  }

  get sharingScreen(): boolean {
    return !!this.screen
  }

  private tell(): void {
    this.handlers.onParticipants(this.people())
  }

  async join(muted: boolean, video = false): Promise<void> {
    const way = await window.moho.rpc<Way>('slack', { action: 'huddleJoin', bufferId: this.bufferId })
    this.roomId = way.roomId
    const chime = await import('amazon-chime-sdk-js')
    if (this.left) return
    const logger = new chime.ConsoleLogger('huddle', chime.LogLevel.WARN)
    const configuration = new chime.MeetingSessionConfiguration(way.meeting, way.attendee)
    this.attendeeId = configuration.credentials?.attendeeId ?? ''
    const session = new chime.DefaultMeetingSession(configuration, logger, new chime.DefaultDeviceController(logger))
    this.session = session
    // The library would pass the media through a worker of its own, only to count it and to send speech twice. The
    // window's content policy does not let it make one, and is not loosened for that: it is told not to try.
    const workers = session as unknown as Record<string, { disable(): Promise<void> } | undefined>
    await workers.encodedTransformWorkerManager?.disable()
    await workers.contentShareEncodedTransformWorkerManager?.disable()
    const av = session.audioVideo
    const observer: AudioVideoObserver = {
      audioVideoDidStart: () => this.handlers.onConnected(true),
      audioVideoDidStop: (status) => {
        if (this.left) return
        const why = stopped(status.statusCode())
        if (why) this.handlers.onError(why)
        this.handlers.onConnected(false)
      },
      metricsDidReceive: (report) => {
        this.stats = report.getRTCStatsReport()
      },
      videoTileDidUpdate: (tile) => {
        if (tile.tileId === null || tile.localTile || !tile.boundAttendeeId || tile.boundAttendeeId === this.attendeeId + CONTENT) return
        this.videos.set(tile.tileId, tile)
        this.tell()
      },
      videoTileWasRemoved: (id) => {
        if (this.videos.delete(id)) this.tell()
      }
    }
    av.addObserver(observer)
    av.addAudioMixObserver({
      meetingAudioStreamBecameActive: (stream) => {
        this.mix = stream
        this.tell()
      },
      meetingAudioStreamBecameInactive: () => {
        this.mix = null
        this.tell()
      }
    })
    // The library says what the mix is only where it has an element to put it in. The window plays it in its own, with
    // the output device and deafening it has for every call, so this one is silent and never shown.
    const unheard = new Audio()
    unheard.muted = true
    await av.bindAudioElement(unheard)
    av.realtimeSubscribeToAttendeeIdPresence((id, present, external) => {
      // What somebody shares is an attendee of its own, and is drawn from its picture.
      if (id === this.attendeeId || id.endsWith(CONTENT)) return
      if (present && external && !this.attendees.has(id)) {
        this.attendees.set(id, slackUserOf(external))
        av.realtimeSubscribeToVolumeIndicator(id, (_id, volume) => {
          if (volume === null) return
          if (volume > 0.1) this.speaking.add(id)
          else this.speaking.delete(id)
          this.tell()
        })
      } else if (!present) {
        this.attendees.delete(id)
        this.speaking.delete(id)
        av.realtimeUnsubscribeFromVolumeIndicator(id)
      }
      this.tell()
    })
    av.realtimeSubscribeToReceiveDataMessage(TALK, (message) => {
      if (message.senderAttendeeId === this.attendeeId) return
      const emoji = decodeReaction(message.data)
      if (emoji) this.handlers.onReaction?.(slackUserOf(message.senderExternalUserId), emoji)
    })
    av.transcriptionController?.subscribeToTranscriptEvent((event) => {
      if (!('results' in event)) return
      for (const r of event.results) {
        const said = r.alternatives[0]
        const who = said?.items.find((i) => i.attendee)?.attendee.externalUserId ?? ''
        if (said?.transcript) this.handlers.onCaption?.(r.resultId, slackUserOf(who), said.transcript, !r.isPartial)
      }
    })
    this.muted = true
    if (!muted) await this.setMuted(false)
    av.start()
    if (video) await this.toggleCamera().catch((e: Error) => this.handlers.onError(`Couldn't open the camera: ${e.message}`))
    this.tell()
  }

  /** Everybody else: a tile each, one more for a screen they share, and their voices together. */
  people(): SfuParticipant[] {
    const out: SfuParticipant[] = []
    const pictures = [...this.videos.values()].filter((t) => t.boundVideoStream)
    for (const [id, userId] of this.attendees) {
      const camera = pictures.find((t) => t.boundAttendeeId === id)
      if (!this.empty.has(id)) this.empty.set(id, new MediaStream())
      out.push({ key: id, userId, stream: camera?.boundVideoStream ?? this.empty.get(id)!, hasVideo: !!camera, speaking: this.speaking.has(id) })
    }
    for (const t of pictures.filter((p) => p.isContent && p.boundAttendeeId)) {
      out.push({ key: t.boundAttendeeId!, userId: slackUserOf(t.boundExternalUserId ?? ''), stream: t.boundVideoStream!, hasVideo: true, speaking: false })
    }
    if (this.mix) out.push({ key: MIX, userId: '', stream: this.mix, hasVideo: false, soundOnly: true })
    return out
  }

  private rebuildLocal(): void {
    const tracks = [...(this.muted ? [] : (this.mic?.getTracks() ?? [])), ...((this.screen ?? this.cam)?.getVideoTracks() ?? [])]
    this.local = tracks.length > 0 ? new MediaStream(tracks) : null
  }

  /** Reacts with an emoji, by its name at Slack, for everybody in the huddle to see. */
  react(emoji: string): void {
    this.session?.audioVideo.realtimeSendDataMessage(TALK, encodeReaction(emoji, this.attendeeId))
  }

  /** Captions on or off, for everybody in the huddle. */
  async setCaptions(on: boolean): Promise<void> {
    await window.moho.rpc('slack', { action: 'huddleCaptions', bufferId: this.bufferId, roomId: this.roomId, on })
  }

  async toggleMute(): Promise<boolean> {
    await this.setMuted(!this.muted)
    return this.muted
  }

  /** The microphone is opened when it is first wanted, not before. */
  async setMuted(muted: boolean): Promise<void> {
    const av = this.session?.audioVideo
    if (!av) return
    if (!muted && !this.mic) {
      try {
        this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        await av.startAudioInput(this.mic)
      } catch (e) {
        this.handlers.onError(`Couldn't open the microphone: ${(e as Error).message}`)
        return
      }
    }
    if (muted) av.realtimeMuteLocalAudio()
    else av.realtimeUnmuteLocalAudio()
    this.muted = muted
    this.rebuildLocal()
  }

  async toggleCamera(): Promise<boolean> {
    const av = this.session?.audioVideo
    if (!av) return false
    if (this.cam) {
      av.stopLocalVideoTile()
      await av.stopVideoInput()
      this.cam.getTracks().forEach((t) => t.stop())
      this.cam = null
    } else {
      this.cam = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
      await av.startVideoInput(this.cam)
      av.startLocalVideoTile()
    }
    this.rebuildLocal()
    return this.cameraOn
  }

  /** Shares a screen already opened, or stops with null. */
  async setScreen(stream: MediaStream | null): Promise<boolean> {
    const av = this.session?.audioVideo
    if (!av) return false
    if (stream) {
      await av.startContentShare(stream)
    } else {
      av.stopContentShare()
      this.screen?.getTracks().forEach((t) => t.stop())
    }
    this.screen = stream
    this.rebuildLocal()
    return this.sharingScreen
  }

  /** What is arriving: the meeting's sound comes as one, so it is said of the mix. */
  async arriving(): Promise<{ identity: string; packets: number; samples: number }[]> {
    const row = { identity: MIX, packets: 0, samples: 0 }
    this.stats?.forEach((report) => {
      if (report.type !== 'inbound-rtp') return
      row.packets += (report as { packetsReceived?: number }).packetsReceived ?? 0
      row.samples += (report as { totalSamplesReceived?: number }).totalSamplesReceived ?? 0
    })
    return [row]
  }

  async leave(): Promise<void> {
    if (this.left) return
    this.left = true
    const session = this.session
    this.session = null
    if (session) {
      session.audioVideo.stopContentShare()
      session.audioVideo.stopLocalVideoTile()
      session.audioVideo.stop()
      await Promise.allSettled([session.audioVideo.stopAudioInput(), session.audioVideo.stopVideoInput()])
    }
    for (const s of [this.mic, this.cam, this.screen]) s?.getTracks().forEach((t) => t.stop())
    await session?.destroy().catch(() => {})
    if (this.roomId) await window.moho.rpc('slack', { action: 'huddleLeave', bufferId: this.bufferId, roomId: this.roomId, attendeeId: this.attendeeId }).catch(() => {})
  }
}
