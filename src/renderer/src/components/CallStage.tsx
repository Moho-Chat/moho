import { useEffect, useRef, useState } from 'react'
import { Icon, IconButton } from './Icon'
import { Modal } from './Modal'
import { VideoStage } from './VideoStage'
import { Stage, fitTiles, type StageButton, type StageTile } from './stage/Stage'
import { Avatar } from './Avatar'
import { useChat, useStore } from '../state/hooks'
import type { CallTile } from '../state/store'
import { bufferDisplayName, classes, resolveMediaUrl } from '../lib/util'
import { serviceEmojiOf } from '../lib/reactions'
import { StagePanel } from './CallView'
import { TelegramEmojis } from './TelegramCall'

/**
 * A call with pictures in it, over the conversation it belongs to.
 *
 * Two tiles: the other end large, and this end small in the corner - the
 * arrangement every video call has settled on, because the person you are
 * looking at is the one you are talking to and the picture of yourself is
 * only there to check you are in frame.
 *
 * Above the log rather than instead of it, for the reason the voice call view
 * gives: a call and the conversation it is in are the same conversation, and
 * people type links into a channel while talking in it.
 *
 * Deliberately not Matrix-shaped. It draws two streams and a row of buttons,
 * which is what a call is on any service - the screen-share button here is the
 * same button Discord's will be, and the tiles are the same tiles.
 */
export { fitTiles } from './stage/Stage'

/** The reactions offered in a call, with their names at Slack. */
const REACTIONS: [string, string][] = [
  ['👍', '+1'],
  ['❤️', 'heart'],
  ['😂', 'joy'],
  ['🎉', 'tada'],
  ['👏', 'clap'],
  ['😮', 'open_mouth'],
  ['👀', 'eyes'],
  ['✋', 'raised_hand']
]

/** What people say without speaking, over the pictures: reactions just made, and captions. */
function CallSays(): JSX.Element {
  const reactions = useChat((s) => s.callReactions)
  const captions = useChat((s) => s.callCaptions)
  const knocks = useChat((s) => s.activeCall?.knocks)
  const store = useStore()
  return (
    <>
      {knocks && knocks.length > 0 && (
        <div className="call-knocks">
          {knocks.map((k) => (
            <div key={k.id}>
              <span className="small ellipsis">
                <b>{k.name}</b> asks to join
              </span>
              <button type="button" className="button primary" onClick={() => store.answerMeetKnock(k.id, true)}>
                Let in
              </button>
              <button type="button" className="button subtle" onClick={() => store.answerMeetKnock(k.id, false)}>
                Turn away
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="call-reactions" aria-live="polite">
        {reactions.map((r) => {
          const own = serviceEmojiOf(r.emoji)
          return (
            <span key={r.key} className="call-reaction">
              {own ? <img src={resolveMediaUrl(own.path)} alt={own.name} /> : <span className="call-reaction-emoji">{r.emoji}</span>}
              <span className="small">{r.name}</span>
            </span>
          )
        })}
      </div>
      {captions.length > 0 && (
        <div className="call-captions">
          {captions.map((c) => (
            <div key={c.id}>
              <b>{c.name}</b> {c.text}
            </div>
          ))}
        </div>
      )}
    </>
  )
}

/** The gap between tiles in the corner player. */
const TILE_GAP = 6

export function CallStage({ mode = 'inline' }: { mode?: 'inline' | 'pip' | 'window' }): JSX.Element | null {
  const store = useStore()
  const call = useChat((s) => s.activeCall)
  const minimized = useChat((s) => s.callMinimized)
  const poppedOut = useChat((s) => s.callPoppedOut)
  const buffers = useChat((s) => s.buffers)
  const videos = useRef(new Map<string, HTMLVideoElement>())
  const grid = useRef<HTMLDivElement>(null)
  const [tiles, setTiles] = useState<CallTile[]>([])
  const captionsOn = useChat((s) => s.callCaptionsOn)
  const [reacting, setReacting] = useState(false)
  /** How wide the corner player's grid is, which decides its layout. */
  const [room, setRoom] = useState({ width: 320, height: 180 })
  /** Whose picture the corner player is showing large, if anybody. */
  const [focused, setFocused] = useState<string | null>(null)

  useEffect(() => {
    const el = grid.current
    if (!el || mode !== 'pip') return
    const measure = (): void => setRoom({ width: el.clientWidth, height: Math.min(window.innerHeight * 0.3, 260) })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [mode, minimized])

  // The streams are not state: they are live objects whose tracks change under
  // a call - somebody turning a camera on, somebody starting to share - so the
  // elements are pointed at them rather than re-rendered from them. Every
  // element showing a person is kept pointed at their stream, however many
  // places they are drawn at once.
  useEffect(() => {
    if (!call) return
    const attach = (): void => {
      const current = store.callTiles().filter((t) => !t.soundOnly)
      setTiles((was) =>
        was.length === current.length &&
        was.every(
          (t, i) =>
            t.id === current[i].id &&
            t.hasVideo === current[i].hasVideo &&
            t.speaking === current[i].speaking &&
            t.muted === current[i].muted &&
            t.label === current[i].label
        )
          ? was
          : current
      )
      for (const tile of current) {
        for (const [key, el] of videos.current) {
          // The place is after the last '#': a person's shared screen has one in its own id.
          if (key.slice(0, key.lastIndexOf('#')) === tile.id && tile.stream && el.srcObject !== tile.stream) el.srcObject = tile.stream
        }
      }
    }
    attach()
    const timer = setInterval(attach, 300)
    return () => clearInterval(timer)
  }, [call, store])

  if (!call) return null

  // In a window of its own: the conversation keeps a line saying so, and the
  // corner keeps nothing.
  if (mode !== 'window' && poppedOut) {
    if (mode === 'pip') return null
    return (
      <div className="stage-away">
        <Icon name="open_in_new" size={16} />
        <span className="small">The call is in its own window.</span>
        <button type="button" className="button subtle" onClick={() => store.setCallPoppedOut(false)}>
          Bring it back
        </button>
      </div>
    )
  }

  const where = buffers.find((b) => b.id === call.bufferId)?.name ?? ''
  const phase =
    call.phase === 'ringing' ? 'Ringing…' : call.phase === 'connecting' ? (call.note ?? 'Connecting…') : 'Connected'

  /**
   * A video element for one person in one place. Always muted: the call's
   * sound is played once, by CallAudio, not by every picture of every person
   * - two pictures of one person would otherwise be two voices.
   */
  const video = (tile: CallTile, slot: string, className: string): JSX.Element => (
    <video
      ref={(el) => {
        const key = `${tile.id}#${slot}`
        if (el) {
          videos.current.set(key, el)
          if (tile.stream && el.srcObject !== tile.stream) el.srcObject = tile.stream
        } else videos.current.delete(key)
      }}
      className={className}
      autoPlay
      playsInline
      muted
    />
  )

  const buttons: StageButton[] = [
    {
      icon: call.muted ? 'mic_off' : 'mic',
      label: call.muted ? 'Unmute' : 'Mute',
      off: call.muted,
      onClick: () => store.toggleCallMute()
    },
    {
      icon: call.cameraOn ? 'videocam' : 'videocam_off',
      label: call.cameraOn ? 'Turn the camera off' : 'Turn the camera on',
      off: !call.cameraOn,
      onClick: () => void store.toggleCamera()
    },
    {
      icon: call.sharingScreen ? 'stop_screen_share' : 'screen_share',
      label: call.sharingScreen ? 'Stop sharing' : 'Share your screen',
      active: call.sharingScreen,
      onClick: () => void store.toggleScreenShare()
    },
    ...(store.callTalks
      ? [
          {
            icon: 'add_reaction',
            label: 'React',
            active: reacting,
            onClick: () => setReacting(!reacting),
            popover: reacting ? (
              <StagePanel onClose={() => setReacting(false)} label="React">
                <div className="call-react-row">
                  {REACTIONS.map(([emoji, name]) => (
                    <button
                      key={name}
                      type="button"
                      className="icon-button"
                      title={name}
                      onClick={() => {
                        store.reactInCall(name)
                        setReacting(false)
                      }}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </StagePanel>
            ) : null
          },
          {
            icon: captionsOn ? 'closed_caption' : 'closed_caption_disabled',
            label: captionsOn ? 'Turn captions off for everybody' : 'Turn captions on for everybody',
            active: captionsOn,
            onClick: () => void store.toggleCallCaptions()
          }
        ]
      : []),
    { icon: 'call_end', label: 'Hang up', danger: true, onClick: () => store.hangUpMatrixCall() }
  ]

  if (mode !== 'pip') {
    const stageTiles: StageTile[] = tiles.map((tile) => ({
      id: tile.id,
      name: tile.label,
      speaking: tile.speaking,
      muted: tile.muted,
      picture: tile.hasVideo ? (slot) => video(tile, slot, 'stage-picture') : undefined
    }))
    return (
      <Stage
        title={bufferDisplayName(where) || 'Call'}
        subtitle={phase}
        tiles={stageTiles}
        buttons={buttons}
        where={mode}
        onPopOut={() => store.setCallPoppedOut(true)}
        onBringBack={() => store.setCallPoppedOut(false)}
        overlay={
          <>
            <TelegramEmojis />
            <CallSays />
          </>
        }
      />
    )
  }

  // The corner player, for a call you have walked away from.
  const stage = tiles.find((t) => t.id === focused) ?? null
  const layout = fitTiles(Math.max(tiles.length, 1), room.width, room.height)
  const stripHeight = 42
  const stageFit = fitTiles(1, room.width, room.height - (tiles.length > 1 ? stripHeight + TILE_GAP : 0), Infinity)
  const everybody = tiles.map((t) => t.label).join(', ')

  const drawTile = (
    tile: CallTile,
    slot: 'stage' | 'strip',
    opts: { width?: number; onClick: () => void }
  ): JSX.Element => (
    <button
      key={`${tile.id}#${slot}`}
      type="button"
      className={classes('video-tile', tile.speaking && 'speaking', slot === 'strip' && 'small-tile')}
      style={opts.width ? { width: `${opts.width}px` } : undefined}
      title={stage?.id === tile.id ? 'Back to everybody' : `Look at ${tile.label}`}
      onClick={opts.onClick}
    >
      {video(tile, `pip-${slot}`, classes('video-tile-picture', !tile.hasVideo && 'audio-only'))}
      {!tile.hasVideo && (
        <div className="video-tile-face">
          <Avatar name={tile.label} size={slot === 'strip' ? 24 : 32} />
        </div>
      )}
      {slot !== 'strip' && (
        <span className="video-tile-name small ellipsis">
          {tile.muted && <Icon name="mic_off" size={12} />}
          {tile.label}
        </span>
      )}
    </button>
  )

  return (
    <VideoStage
      mode="pip"
      title={everybody}
      subtitle={`${phase}${where ? ` · ${bufferDisplayName(where)}` : ''}`}
      minimized={minimized}
      onMinimized={(m) => store.setCallMinimized(m)}
      onGoTo={() => void store.selectBuffer(call.bufferId)}
      onEnd={() => store.hangUpMatrixCall()}
      endLabel="Hang up"
      controls={
        <>
          {buttons.slice(0, 3).map((b) => (
            <IconButton
              key={b.label}
              name={b.icon}
              title={b.label}
              className={b.active ? 'active' : b.off ? 'calling' : undefined}
              onClick={b.onClick}
            />
          ))}
          <IconButton name="open_in_new" title="Pop out into its own window" onClick={() => store.setCallPoppedOut(true)} />
        </>
      }
    >
      {stage ? (
        <div className="video-stage" ref={grid}>
          {drawTile(stage, 'stage', { width: Math.floor(stageFit.tileWidth), onClick: () => setFocused(null) })}
          {tiles.length > 1 && (
            <div className="video-strip" style={{ height: `${stripHeight}px` }}>
              {tiles
                .filter((t) => t.id !== stage.id)
                .map((tile) =>
                  drawTile(tile, 'strip', { width: Math.round((stripHeight * 16) / 9), onClick: () => setFocused(tile.id) })
                )}
            </div>
          )}
        </div>
      ) : (
        <div
          className="video-grid"
          ref={grid}
          style={{ gridTemplateColumns: `repeat(${layout.columns}, ${Math.floor(layout.tileWidth)}px)` }}
        >
          {tiles.map((tile) => drawTile(tile, 'stage', { onClick: () => setFocused(tile.id) }))}
        </div>
      )}
    </VideoStage>
  )
}

/**
 * The call's sound: one hidden element per other person, in the main window.
 *
 * Kept apart from the pictures so that where the call is drawn - over the
 * conversation, in the corner, in a window of its own - never decides whether
 * it can be heard, and so that a person drawn twice is heard once.
 */
export function CallAudio(): JSX.Element | null {
  const store = useStore()
  const call = useChat((s) => s.activeCall)
  const voicePrefs = useChat((s) => s.voicePrefs)
  const [people, setPeople] = useState<CallTile[]>([])
  const sinks = useRef(new Map<string, HTMLAudioElement>())

  useEffect(() => {
    if (!call) return
    const attach = (): void => {
      const others = store.callTiles().filter((t) => !t.self)
      setPeople((was) => (was.length === others.length && was.every((t, i) => t.id === others[i].id) ? was : others))
      for (const tile of others) {
        const el = sinks.current.get(tile.id)
        if (el && tile.stream && el.srcObject !== tile.stream) el.srcObject = tile.stream
      }
    }
    attach()
    const timer = setInterval(attach, 500)
    return () => clearInterval(timer)
  }, [call, store])

  useEffect(() => {
    const deaf = !!voicePrefs.deafened
    const master = voicePrefs.outputVolume ?? 1
    for (const tile of people) {
      const el = sinks.current.get(tile.id)
      if (!el) continue
      const userVol = tile.userId ? (voicePrefs.userVolumes?.[tile.userId] ?? 1) : 1
      el.muted = deaf || userVol <= 0.001 || master <= 0.001
      el.volume = Math.min(1, Math.max(0, userVol * master))
    }
  }, [people, voicePrefs])

  if (!call) return null
  return (
    <>
      {people.map((tile) => (
        <audio
          key={tile.id}
          autoPlay
          ref={(el) => {
            if (el) {
              sinks.current.set(tile.id, el)
              const userVol = tile.userId ? (voicePrefs.userVolumes?.[tile.userId] ?? 1) : 1
              const master = voicePrefs.outputVolume ?? 1
              el.muted = !!voicePrefs.deafened || userVol <= 0.001 || master <= 0.001
              el.volume = Math.min(1, Math.max(0, userVol * master))
              if (tile.stream && el.srcObject !== tile.stream) el.srcObject = tile.stream
            } else sinks.current.delete(tile.id)
          }}
        />
      ))}
    </>
  )
}

/**
 * A call already happening in this room, and the way into it.
 *
 * A group call has no invitation: it is a piece of room state saying people
 * are in one, so the only way anybody learns of it is by being shown that
 * they could join. Which is what this is - the bar Element shows at the top
 * of a room, in the place a call would appear.
 */
export function RoomCallBar({ bufferId }: { bufferId: string }): JSX.Element | null {
  const store = useStore()
  const members = useChat((s) => s.callMembers[bufferId]) ?? []
  const routed = useChat((s) => s.accounts.find((a) => a.id === s.buffers.find((b) => b.id === bufferId)?.accountId)?.useTor ?? false)
  const activeCall = useChat((s) => s.activeCall)
  const buffers = useChat((s) => s.buffers)

  // Nothing to offer while this end is already in it, and nothing to offer
  // when nobody is.
  if (members.length === 0 || activeCall?.bufferId === bufferId) return null
  // Whose account this is, out of its id: a Matrix account is named for the
  // user it signs in as, and this end being in the call from another device
  // is still this end being in it.
  const accountId = buffers.find((b) => b.id === bufferId)?.accountId ?? ''
  const ownUserId = accountId.replace(/^(matrix|xmpp):/, '')
  const others = members.filter((m) => m.user_id !== ownUserId)
  if (others.length === 0) return null

  const who =
    others.length === 1
      ? `${others[0].user_id} is in a call`
      : `${others.length} people are in a call`

  // Where the call is held, which is worth saying: on a media server it is
  // the same call Element's people are in, and on the mesh it is one between
  // whoever is in the room.
  const onServer = members.some((m) => m.transports?.includes('livekit'))

  return (
    <div className="room-call-bar">
      <Icon name="videocam" size={16} />
      <span className="small ellipsis">
        {who}
        {onServer ? ' · on a media server' : ''}
      </span>
      {routed ? (
        <span className="small muted">Calls are off for this account because it goes through Tor: a call would go around Tor and show your real IP address</span>
      ) : (
        <>
          <button type="button" className="button" onClick={() => void store.joinMatrixGroupCall(bufferId, false)}>
            Join
          </button>
          <button type="button" className="button" onClick={() => void store.joinMatrixGroupCall(bufferId, true)}>
            Join with video
          </button>
        </>
      )}
    </div>
  )
}

/**
 * A Stoat conversation's call, and the way into it.
 *
 * A voice room, a direct message and a group can each be called into; who is in the call is said by the daemon as
 * they come and go, so a room says who is talking before anybody joins. The call itself is held on a media server and
 * drawn by the same stage every other call is.
 */
export function StoatCallBar({ bufferId }: { bufferId: string }): JSX.Element | null {
  const store = useStore()
  const buffer = useChat((s) => s.buffers).find((b) => b.id === bufferId)
  const members = useChat((s) => s.stoatVoice[bufferId]) ?? []
  const activeCall = useChat((s) => s.activeCall)
  // Slack lets its own apps alone into huddles, not an account connected through a Slack app.
  const joinable = useChat((s) => s.slackWorkspaces[bufferId.split('|')[0]]?.can?.ownApps !== false)
  if (!buffer?.accountId.startsWith('stoat:') && !buffer?.accountId.startsWith('fluxer:') && !buffer?.accountId.startsWith('slack:')) return null
  // Any Slack conversation can hold a huddle.
  const callable = buffer.nameIcon === 'volume_up' || buffer.kind === 'dm' || buffer.category === 'Groups' || buffer.accountId.startsWith('slack:')
  if (!callable) return null
  const inIt = activeCall?.bufferId === bufferId
  // A conversation nobody is calling in has no bar: a direct message is called from its header, and a voice room has
  // its own entry beside the box.
  if (members.length === 0 && buffer.nameIcon !== 'volume_up') return null
  const who =
    members.length === 0
      ? 'Nobody is in the voice room yet'
      : members.length === 1
        ? `${members[0].name} is in the call`
        : `${members.length} people are in the call: ${members.map((m) => m.name).join(', ')}`
  return (
    <div className="room-call-bar">
      <Icon name={members.some((m) => m.camera || m.screen) ? 'videocam' : 'volume_up'} size={16} />
      <span className="small ellipsis">{who}</span>
      {!inIt && joinable && (
        <>
          <button type="button" className="button" onClick={() => void store.joinStoatCall(bufferId, false)}>
            Join voice
          </button>
          <button type="button" className="button" onClick={() => void store.joinStoatCall(bufferId, true)}>
            Join with video
          </button>
        </>
      )}
    </div>
  )
}

/** A call or huddle going on in a Google Chat conversation, and the way into it. */
export function GoogleChatHuddleBar({ bufferId }: { bufferId: string }): JSX.Element | null {
  const store = useStore()
  const buffer = useChat((s) => s.buffers).find((b) => b.id === bufferId)
  const huddle = useChat((s) => s.googleChatHuddles[bufferId])
  const activeCall = useChat((s) => s.activeCall)
  const routed = useChat((s) => s.tunnelAll || (s.accounts.find((a) => a.id === buffer?.accountId)?.useTor ?? false))
  if (!buffer?.accountId.startsWith('googlechat:') || !huddle || !huddle.active || activeCall?.bufferId === bufferId) return null

  // Google Chat says a call was started and by whom, and never who is in it.
  const what = huddle.kind === 'huddle' ? 'huddle' : 'call'
  const who = huddle.starterName ? `${huddle.starterName} started a ${what}` : `A ${what} is going on`
  const code = huddle.meetingCode || huddle.meetingUrl.replace(/^https?:\/\//, '')

  return (
    <div className="room-call-bar huddle-bar">
      <span className="huddle-badge" aria-hidden="true">
        <Icon name={huddle.kind === 'huddle' ? 'headphones' : 'videocam'} size={16} />
      </span>
      <div className="huddle-info">
        <span className="small ellipsis huddle-who">{who}</span>
        {code && <span className="small muted ellipsis">{code}</span>}
      </div>
      {routed ? (
        <span className="small muted">Calls are off for this account because it goes through Tor: a call would go around Tor and show your real IP address</span>
      ) : (
        <div className="huddle-actions">
          <button
            type="button"
            className="icon-button"
            title="Copy the link to the call"
            onClick={() => {
              void window.moho.copyText(huddle.meetingUrl)
              store.toast('info', 'Link copied')
            }}
          >
            <Icon name="content_copy" size={15} />
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => void store.joinGoogleChatHuddle(bufferId, false)}
          >
            {`Join ${what}`}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => void store.joinGoogleChatHuddle(bufferId, true)}
          >
            Join with video
          </button>
          <button
            type="button"
            className="icon-button"
            title="Put this away"
            onClick={() => void store.dismissGoogleChatHuddle(bufferId)}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Which screen or window to show the room.
 *
 * A grid of what is actually open, with a still of each, because the names
 * alone do not distinguish two browser windows - and showing the wrong window
 * to a room is the mistake this dialog exists to prevent.
 */
export function ScreenPicker(): JSX.Element | null {
  const store = useStore()
  const sources = useChat((s) => s.screenSources)
  if (!sources) return null

  return (
    <Modal title="Share a screen or window" icon="screen_share" className="screen-picker" onClose={() => store.chooseScreenSource(null)}>
        <div className="screen-picker-grid">
          {sources.map((source) => (
            <button
              key={source.id}
              type="button"
              className="screen-source"
              onClick={() => store.chooseScreenSource({ id: source.id, name: source.name })}
            >
              <img src={source.thumbnail} alt="" />
              <span className="small ellipsis">{source.name}</span>
            </button>
          ))}
        </div>
    </Modal>
  )
}

