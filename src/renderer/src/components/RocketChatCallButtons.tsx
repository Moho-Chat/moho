import { useEffect } from 'react'
import { IconButton } from './Icon'
import { useChat, useStore } from '../state/hooks'
import type { BufferEntry } from '../state/store'

/**
 * A Rocket.Chat conversation's call button: there where the server has a conference provider and lets this account start a
 * call in the room. While it rings at the other end the button stops it.
 */
export function RocketChatCallButtons({ buffer }: { buffer: BufferEntry }): JSX.Element | null {
  const store = useStore()
  const offer = useChat((s) => s.rocketchatOffers[buffer.id])
  const calling = useChat((s) => s.rocketchatCalling[buffer.id])
  const connected = useChat((s) => s.accounts.find((a) => a.id === buffer.accountId)?.state === 'connected')

  useEffect(() => {
    if (connected) void store.rocketchatCalls.look(buffer.id)
  }, [store, buffer.id, connected])

  if (calling) {
    return (
      <>
        <span className="small muted">Calling…</span>
        <IconButton name="call_end" title="Stop calling" className="calling" onClick={() => void store.rocketchatCalls.cancel(buffer.id)} />
      </>
    )
  }
  if (!connected || !offer?.name || !offer.canStart) return null
  const where = `on ${offer.name}, in your browser`
  // Only some providers take the camera's state along; for the others there is one way to begin.
  if (!offer.capabilities.cam) return <IconButton name="videocam" title={`Start a call ${where}`} onClick={() => void store.rocketchatCalls.start(buffer.id, false)} />
  return (
    <>
      <IconButton name="call" title={`Start a call ${where}, with the camera off`} onClick={() => void store.rocketchatCalls.start(buffer.id, false)} />
      <IconButton name="videocam" title={`Start a call ${where}, with the camera on`} onClick={() => void store.rocketchatCalls.start(buffer.id, true)} />
    </>
  )
}
