import { useEffect, useRef } from 'react'
import { Icon } from './Icon'
import { Avatar } from './Avatar'
import { useChat, useStore } from '../state/hooks'
import { Ringtone } from '../lib/ringtone'
import { bufferDisplayName } from '../lib/util'

/**
 * Somebody is calling.
 *
 * Floats over everything rather than living in the conversation it belongs to,
 * because a call arrives while you are looking somewhere else - that is what
 * makes it a call rather than a message. Answering opens that conversation on
 * the way in, so the panel doesn't have to be the only place the call exists.
 *
 * Several at once are stacked rather than collapsed into a count: each is a
 * different person waiting on a different answer, and there is no sensible
 * single button for two of them. Discord's and Matrix's are in the one list,
 * in the one container - two containers at the same corner drew a Discord call
 * and a Matrix call on top of each other.
 */

/** One ring, whichever service it came from. */
interface Ring {
  key: string
  name: string
  avatarUrl?: string
  accountId?: string
  /** Who is ringing and on which account, said under the name. */
  detail: string
  /** Absent where moho cannot take the call (Signal's are answered on the phone). */
  answer?: () => void
  /** Only where the offer carries a camera: answering with it is its own choice. */
  answerWithVideo?: () => void
  decline: () => void
  /** The decline button only silences the ring here: nothing is sent. */
  silenceOnly?: boolean
}
export function IncomingCallPanel({ silent = false }: { silent?: boolean } = {}): JSX.Element | null {
  const store = useStore()
  const calls = useChat((s) => s.incomingCalls)
  const matrix = useChat((s) => s.ringingCall)
  const steamRings = useChat((s) => s.steamRings)
  const buffers = useChat((s) => s.buffers)
  const accounts = useChat((s) => s.accounts)
  const signalCall = useChat((s) => s.signalCall)
  const groupRings = useChat((s) => s.signalGroupRings)
  const telegramCalls = useChat((s) => s.telegramCalls)
  const telegramHere = useChat((s) => s.telegramCallHere)
  const ringtone = useRef<Ringtone>()

  const rings: Ring[] = [
    ...steamRings.map((ring): Ring => {
      const buffer = buffers.find((b) => b.accountId === ring.accountId && b.remoteId === ring.steamid)
      const account = accounts.find((a) => a.id === ring.accountId)
      return {
        key: `s:${ring.voiceChatId}`,
        name: buffer ? bufferDisplayName(buffer.name) : 'Someone',
        avatarUrl: buffer?.avatarUrl,
        accountId: ring.accountId,
        detail: `Incoming call${account ? ` · ${account.displayName || account.id}` : ''}`,
        answer: () => void store.answerSteamCall(ring),
        decline: () => void store.declineSteamCall(ring)
      }
    }),
    ...calls.map((call): Ring => {
      const buffer = buffers.find((b) => b.id === call.bufferId)
      // A Signal call RingRTC is ringing with here can be answered here.
      const takenHere = !!call.answerElsewhere && signalCall?.state === 'ringing' && signalCall.callId === call.callId
      const account = accounts.find((a) => a.id === call.accountId)
      // Rocket.Chat's calls are held on a web page, which answering opens.
      const inBrowser = call.accountId.startsWith('rocketchat:')
      return {
        key: `d:${call.bufferId}`,
        // A call from a conversation this window has not loaded yet still has
        // to say something. The channel is not a name, but it is not nothing.
        name: buffer ? bufferDisplayName(buffer.name) : 'Someone',
        avatarUrl: buffer?.avatarUrl,
        accountId: buffer?.accountId,
        detail: call.answerElsewhere
          ? `${call.video ? 'Video' : 'Voice'} call${takenHere ? '' : ' · answer it on your phone'}${account ? ` · ${account.displayName || account.id}` : ''}`
          : `${inBrowser ? 'Call in your browser' : 'Incoming call'}${account ? ` · ${account.displayName || account.id}` : ''}`,
        answer: !call.answerElsewhere
          ? () => void store.acceptCall(call.bufferId)
          : takenHere
            ? () => void store.answerSignalCall(call.bufferId, false)
            : undefined,
        answerWithVideo: !call.video
          ? undefined
          : takenHere
            ? () => void store.answerSignalCall(call.bufferId, true)
            : inBrowser
              ? () => void store.acceptCall(call.bufferId, true)
              : undefined,
        decline: () => void store.declineCall(call.bufferId),
        silenceOnly: call.answerElsewhere && !takenHere
      }
    }),
    ...Object.entries(telegramCalls)
      .filter(([, call]) => call.state === 'incoming' && call.id !== telegramHere?.callId)
      .map(([accountId, call]): Ring => {
        const account = accounts.find((a) => a.id === accountId)
        return {
          key: `t:${call.id}`,
          name: call.name,
          avatarUrl: call.avatarUrl ?? undefined,
          accountId,
          detail: `${call.video ? 'Video' : 'Voice'} call${account ? ` · ${account.displayName || account.id}` : ''}`,
          answer: () => void store.answerTelegramCall(accountId, false),
          answerWithVideo: call.video ? () => void store.answerTelegramCall(accountId, true) : undefined,
          decline: () => void store.declineTelegramCall(accountId)
        }
      }),
    ...groupRings.map((ring): Ring => {
      const buffer = buffers.find((b) => b.id === ring.bufferId)
      const caller = buffers.find((b) => b.accountId === ring.accountId && b.remoteId === `p:${ring.sender}`)
      const account = accounts.find((a) => a.id === ring.accountId)
      return {
        key: `sg:${ring.ringId}`,
        // Who is ringing is the news; which group is where (#339).
        name: caller ? bufferDisplayName(caller.name) : buffer ? bufferDisplayName(buffer.name) : 'A Signal group',
        avatarUrl: caller?.avatarUrl ?? buffer?.avatarUrl,
        accountId: ring.accountId,
        detail: `${caller ? `Calling ${buffer ? bufferDisplayName(buffer.name) : 'the group'}` : 'Somebody is calling the group'}${account ? ` · ${account.displayName || account.id}` : ''}`,
        answer: ring.bufferId ? () => store.answerSignalGroupRing(ring, false) : undefined,
        answerWithVideo: ring.bufferId ? () => store.answerSignalGroupRing(ring, true) : undefined,
        decline: () => store.declineSignalGroupRing(ring)
      }
    }),
    ...(matrix
      ? [
          ((): Ring => {
            const buffer = buffers.find((b) => b.id === matrix.bufferId)
            const account = accounts.find((a) => a.id === matrix.accountId)
            return {
              key: `m:${matrix.callId}`,
              // In a room, the caller is the headline and the room is where; a direct call's name is already the caller.
              name: buffer && buffer.kind !== 'channel' ? bufferDisplayName(buffer.name) : matrix.from,
              avatarUrl: buffer && buffer.kind !== 'channel' ? buffer.avatarUrl : undefined,
              accountId: buffer?.accountId ?? matrix.accountId,
              detail: `${buffer?.kind === 'channel' ? `Calling ${bufferDisplayName(buffer.name)}` : 'Incoming call'}${matrix.video ? ' · video' : ''}${account ? ` · ${account.displayName || account.id}` : ''}`,
              answer: () => void store.answerMatrixCall(false),
              answerWithVideo: matrix.video ? () => void store.answerMatrixCall(true) : undefined,
              decline: () => store.declineMatrixCall()
            }
          })()
        ]
      : [])
  ]

  // One ringtone for any number of calls: two people calling at once should
  // not ring twice as loudly and out of phase with each other.
  useEffect(() => {
    if (silent) return
    if (!ringtone.current) ringtone.current = new Ringtone()
    if (rings.length > 0) ringtone.current.start()
    else ringtone.current.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rings.length, silent])

  // Silence on the way out. Without this a window closed mid-ring leaves an
  // oscillator running with nothing on screen to explain it.
  useEffect(() => () => ringtone.current?.stop(), [])

  if (rings.length === 0) return null

  return (
    <div className="incoming-calls">
      {rings.map((ring) => (
        <div key={ring.key} className="incoming-call">
          <Avatar name={ring.name} url={ring.avatarUrl} size={44} accountId={ring.accountId} />
          <div className="incoming-call-who">
            <span className="ellipsis incoming-call-name">{ring.name}</span>
            <span className="small muted ellipsis">{ring.detail}</span>
          </div>
          {ring.answer && (
            <button type="button" className="call-answer" title={`Answer ${ring.name}`} onClick={ring.answer}>
              <Icon name="call" size={20} />
            </button>
          )}
          {ring.answerWithVideo && (
            <button
              type="button"
              className="call-answer"
              title={`Answer ${ring.name} with video`}
              onClick={ring.answerWithVideo}
            >
              <Icon name="videocam" size={20} />
            </button>
          )}
          <button
            type="button"
            className="call-decline"
            title={ring.silenceOnly ? `Silence ${ring.name}'s call here (it still rings on your phone)` : `Decline ${ring.name}`}
            onClick={ring.decline}
          >
            <Icon name={ring.silenceOnly ? 'notifications_off' : 'call_end'} size={20} />
          </button>
        </div>
      ))}
    </div>
  )
}
