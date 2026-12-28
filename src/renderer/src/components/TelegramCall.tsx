import { useEffect, useState } from 'react'
import { Icon, IconButton } from './Icon'
import { Modal } from './Modal'
import { ask } from '../lib/ask'
import { useChat, useStore } from '../state/hooks'
import type { BufferEntry } from '../state/store'

/**
 * Calling the person a Telegram conversation is with: by voice or with video, beside the conversation's name.
 *
 * Whether they take calls is their own setting, which Telegram says when asked; it is asked once a conversation is
 * open, and a call Telegram refuses all the same says why.
 */
export function TelegramCallButtons({ buffer, callsOff }: { buffer: BufferEntry; callsOff: string | null }): JSX.Element | null {
  const store = useStore()
  const call = useChat((s) => s.activeCall)
  const connected = useChat((s) => s.accounts.find((a) => a.id === buffer.accountId)?.state === 'connected')
  const [can, setCan] = useState<{ available: boolean; video: boolean; private: boolean } | null>(null)

  useEffect(() => {
    setCan(null)
    if (callsOff || !connected) return
    let gone = false
    void ask<{ available: boolean; video: boolean; private: boolean }>('telegramCall', { op: 'info', bufferId: buffer.id })
      .then((answer) => !gone && setCan(answer))
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [buffer.id, callsOff, connected])

  if (call?.bufferId === buffer.id) return <IconButton name="call_end" title="Hang up" className="calling" onClick={() => store.hangUpMatrixCall()} />
  // A bot, or the account's own saved messages: nobody to call.
  if (call || (can && !can.available && !can.private)) return null
  const off = callsOff ?? (can?.private ? `${buffer.name}'s privacy settings do not let you call them` : null)
  return (
    <>
      <IconButton name="call" title={off ?? 'Voice call'} disabled={!!off} onClick={() => void store.callTelegram(buffer.id, false)} />
      {can?.video !== false && <IconButton name="videocam" title={off ?? 'Video call'} disabled={!!off} onClick={() => void store.callTelegram(buffer.id, true)} />}
    </>
  )
}

/** The four emoji of the call's key, in the corner of its stage: the same at both ends when nobody is in the middle. */
export function TelegramEmojis(): JSX.Element | null {
  const here = useChat((s) => s.telegramCallHere)
  const call = useChat((s) => (here ? s.telegramCalls[here.accountId] : undefined))
  if (!call || call.id !== here?.callId || call.emojis.length === 0) return null
  return (
    <div className="call-emojis" title={`If ${call.name} sees the same four, nobody else can hear this call.`}>
      <Icon name="lock" size={14} />
      <span className="call-emojis-four">{call.emojis.join(' ')}</span>
      <span className="small">Compare with {call.name}</span>
    </div>
  )
}

/** How the call was, when Telegram asks after it. */
export function TelegramRating(): JSX.Element | null {
  const store = useStore()
  const asked = useChat((s) => s.telegramRating)
  const [stars, setStars] = useState(0)
  const [comment, setComment] = useState('')
  useEffect(() => {
    setStars(0)
    setComment('')
  }, [asked?.callId])
  if (!asked) return null
  return (
    <Modal title={`How was the call with ${asked.name}?`} icon="call" onClose={() => void store.rateTelegramCall(null)}>
      <div className="room-settings-body">
        <div className="call-stars" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={stars === n} className="icon-button" title={`${n} of 5`} onClick={() => setStars(n)}>
              <Icon name="star" size={28} fill={n <= stars} color={n <= stars ? 'var(--warning)' : undefined} />
            </button>
          ))}
        </div>
        {/* Telegram asks what was wrong, and only of a call that was not good. */}
        {stars > 0 && stars < 5 && <input className="input" placeholder="What was wrong with it? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />}
        <p className="small muted">Telegram asks this of some calls. The rating goes to Telegram, not to {asked.name}.</p>
        <div className="reason-prompt-actions">
          <button type="button" className="button subtle" onClick={() => void store.rateTelegramCall(null)}>
            Not now
          </button>
          <button type="button" className="button primary" disabled={!stars} onClick={() => void store.rateTelegramCall(stars, stars < 5 ? comment : '')}>
            Send
          </button>
        </div>
      </div>
    </Modal>
  )
}
