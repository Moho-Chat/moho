import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { useStore } from '../state/hooks'

/** Slack's own limit on a clip. */
const LONGEST = 5 * 60

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/**
 * Recording a video message: what the camera sees, a button that starts and stops, and the recording played back before it
 * is put in the tray to be sent. The camera is on only while this is open.
 */
export function VideoClip({ onTake, onClose }: { onTake: (path: string, file: File) => void; onClose: () => void }): JSX.Element {
  const store = useStore()
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const [ready, setReady] = useState(false)
  const [seconds, setSeconds] = useState<number | null>(null)
  const [made, setMade] = useState<{ blob: Blob; url: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let open = true
    void navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } })
      .then((s) => {
        if (!open) return s.getTracks().forEach((t) => t.stop())
        stream.current = s
        if (video.current) video.current.srcObject = s
        setReady(true)
      })
      .catch((e: Error) => {
        store.toast('error', `Couldn't open the camera: ${e.message}`)
        if (open) onClose()
      })
    return () => {
      open = false
      if (recorder.current?.state === 'recording') recorder.current.stop()
      stream.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])
  useEffect(() => () => void (made && URL.revokeObjectURL(made.url)), [made])
  // The camera's picture again after a recording is thrown away: the element drawn is a new one.
  useEffect(() => {
    if (!made && video.current && stream.current) video.current.srcObject = stream.current
  }, [made])
  const recording = seconds !== null
  useEffect(() => {
    if (!recording) return
    const timer = setInterval(() => setSeconds((s) => (s ?? 0) + 1), 1000)
    return () => clearInterval(timer)
  }, [recording])
  useEffect(() => {
    if ((seconds ?? 0) >= LONGEST) recorder.current?.stop()
  }, [seconds])

  const start = (): void => {
    if (!stream.current) return
    const parts: Blob[] = []
    const r = new MediaRecorder(stream.current, { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 2_000_000 })
    recorder.current = r
    r.ondataavailable = (e) => parts.push(e.data)
    r.onstop = () => {
      const blob = new Blob(parts, { type: 'video/webm' })
      setSeconds(null)
      if (blob.size > 0) setMade({ blob, url: URL.createObjectURL(blob) })
    }
    r.start(1000)
    setSeconds(0)
  }
  const take = (): void => {
    if (!made) return
    setBusy(true)
    void made.blob
      .arrayBuffer()
      .then((bytes) => window.moho.saveVideoClip(bytes))
      .then((path) => {
        onTake(path, new File([made.blob], 'video_message.webm', { type: 'video/webm' }))
        onClose()
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }

  return (
    <Modal title="Record a video message" icon="videocam" className="modal" onClose={onClose}>
      {made ? (
        <video key="made" className="video-clip" src={made.url} controls autoPlay />
      ) : (
        <video key="live" ref={video} className="video-clip mirrored" autoPlay muted playsInline />
      )}
      <div className="reason-prompt-actions">
        {recording && (
          <span className="tabular muted">
            <span className="voice-recording-dot" /> {clock(seconds)} of {clock(LONGEST)}
          </span>
        )}
        {made ? (
          <>
            <button type="button" className="button subtle" disabled={busy} onClick={() => setMade(null)}>
              Record again
            </button>
            <button type="button" className="button primary" disabled={busy} onClick={take}>
              Add to the message
            </button>
          </>
        ) : (
          <button type="button" className={recording ? 'button danger' : 'button primary'} disabled={!ready} onClick={recording ? () => recorder.current?.stop() : start}>
            <Icon name={recording ? 'stop' : 'fiber_manual_record'} size={16} /> {recording ? 'Stop' : 'Record'}
          </button>
        )}
      </div>
    </Modal>
  )
}
