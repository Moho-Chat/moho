/**
 * The window's half of scripts/check-googlemeet.mjs: the real `GoogleMeetCall` in a hidden window, against the real hidden
 * page and a stand-in for Meet's. Its microphone, camera and screen are drawn and played here; no device is opened.
 */
import { GoogleMeetCall, type MeetKnock } from '../../../src/renderer/src/lib/googlemeetcall'
import type { SfuParticipant } from '../../../src/renderer/src/lib/livekit'

interface Saw {
  mic: number
  camera: number[] | null
  screen: number[] | null
  screenSize: number
  screenGiven: number
  micOn: boolean
  cameraOn: boolean
  presenting: boolean
  left: boolean
  admitted: string[]
  refused: string[]
  guest?: string
  joinedWith?: { mic: boolean; camera: boolean }
}
declare global {
  interface Window {
    check: {
      saw(): Promise<Saw>
      fake(code: string): Promise<unknown>
      pages(): Promise<number>
      refuse(why: string | null): Promise<void>
      say(ok: boolean, what: string): void
      done(): void
    }
  }
}

const { check } = window
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (what: string, test: () => boolean | Promise<boolean>, ms = 12000): Promise<void> => {
  const end = Date.now() + ms
  const from = Date.now()
  while (Date.now() < end) {
    if (await test()) return check.say(true, `${what} (${((Date.now() - from) / 1000).toFixed(1)} s)`)
    await sleep(100)
  }
  check.say(false, `${what} - ${JSON.stringify(await check.saw())} ${JSON.stringify(last && { ...last, call: 0, people: last.people.length })}`)
}
let last: Held | null = null
const like = (c: number[] | null | undefined, want: number[]): boolean => !!c && c.every((v, i) => Math.abs(v - want[i]) < 45)

const sound = new AudioContext()
const tone = (hz: number): MediaStreamTrack => {
  const osc = sound.createOscillator()
  osc.frequency.value = hz
  const out = sound.createMediaStreamDestination()
  osc.connect(out)
  osc.start()
  return out.stream.getAudioTracks()[0]
}
const paint = (colour: string, width: number, height: number): MediaStream => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')!
  let n = 0
  setInterval(() => {
    g.fillStyle = colour
    g.fillRect(0, 0, width, height)
    g.fillStyle = '#000'
    g.fillRect((n++ * 8) % (width - 60), height / 2, 40, 40)
  }, 33)
  return canvas.captureStream(30)
}
navigator.mediaDevices.getUserMedia = async (c) => new MediaStream([...(c?.audio ? [tone(300)] : []), ...(c?.video ? paint('#00c000', 1280, 720).getVideoTracks() : [])])

/** The colour somebody's picture is, as it is drawn here. */
const colourOf = async (stream: MediaStream): Promise<number[] | null> => {
  const video = document.createElement('video')
  video.muted = true
  video.srcObject = stream
  await video.play().catch(() => {})
  for (let i = 0; i < 30 && !video.videoWidth; i++) await sleep(50)
  if (!video.videoWidth) return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 4
  const g = canvas.getContext('2d')!
  g.drawImage(video, 0, 0, 4, 4)
  video.srcObject = null
  return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)]
}
/** The loudest tone in a stream, in Hz, or 0 where it is silent. */
const pitchOf = async (stream: MediaStream): Promise<number> => {
  const player = new Audio()
  player.muted = true
  player.srcObject = stream
  void player.play()
  const analyser = sound.createAnalyser()
  analyser.fftSize = 8192
  const source = sound.createMediaStreamSource(stream)
  source.connect(analyser)
  await sleep(500)
  const data = new Uint8Array(analyser.frequencyBinCount)
  analyser.getByteFrequencyData(data)
  source.disconnect()
  player.srcObject = null
  const top = data.indexOf(Math.max(...data))
  return data[top] > 80 ? Math.round((top * sound.sampleRate) / analyser.fftSize) : 0
}

interface Held {
  call: GoogleMeetCall
  people: SfuParticipant[]
  connected: boolean
  over: boolean
  errors: string[]
  waiting: string | null
  knocks: MeetKnock[]
  mutedByCall: number
  screenStopped: number
}
const hold = async (way: string, { video = false, muted = false, account = 'googlechat:1' } = {}): Promise<Held> => {
  const h = { people: [], connected: false, over: false, errors: [], waiting: null, knocks: [], mutedByCall: 0, screenStopped: 0 } as unknown as Held
  h.call = new GoogleMeetCall({
    onParticipants: (p) => (h.people = p),
    onConnected: (c) => (c ? (h.connected = true) : (h.over = true)),
    onError: (m) => h.errors.push(m),
    onWaiting: (w) => (h.waiting = w),
    onKnocks: (k) => (h.knocks = k),
    onMuted: () => h.mutedByCall++,
    onScreenStopped: () => h.screenStopped++
  })
  last = h
  await h.call.join(`https://meet.google.com/${way}`, { accountId: account || undefined, name: 'Alex' }, video, muted)
  return h
}
const person = (h: Held, name: string): SfuParticipant | undefined => h.people.find((p) => !p.soundOnly && h.call.nameFor(p.userId) === name)
const gone = (what: string): Promise<void> => until(what, async () => (await check.pages()) === 0, 5000)

async function wholeCall(): Promise<void> {
  const h = await hold('abc-defg-hij')
  await until('joins, and is in the call', () => h.connected)
  const with_ = (await check.saw()).joinedWith
  check.say(with_?.mic === true && with_.camera === false, `went in with the microphone on and the camera off: ${JSON.stringify(with_)}`)
  await until('Meet hears the microphone', async () => (await check.saw()).mic > 0.05)
  await until('three mixed voices arrive', () => h.people.filter((p) => p.soundOnly).length === 3)
  const pitches = (await Promise.all(h.people.filter((p) => p.soundOnly).map((p) => pitchOf(p.stream)))).sort((a, b) => a - b)
  check.say(pitches.every((p, i) => Math.abs(p - [440, 660, 880][i]) < 15), `the three are the tones Meet sent: ${pitches} Hz`)
  await until('the others are named, and this account is not among them', () => !!person(h, 'Riley Brooks') && !!person(h, 'Jordan Park') && h.people.filter((p) => !p.soundOnly).length === 2)
  check.say(person(h, 'Jordan Park')?.muted === true && person(h, 'Riley Brooks')?.muted === false, 'who is muted is known')
  await check.fake('fake.speak(2, true)')
  await until('the one who speaks is marked', () => person(h, 'Riley Brooks')?.speaking === true && person(h, 'Jordan Park')?.speaking === false)
  await check.fake('fake.speak(2, false)')
  await until('and no longer once silent', () => person(h, 'Riley Brooks')?.speaking === false)

  await check.fake('fake.picture(2, true)')
  await until("Riley's camera arrives on Riley's tile", async () => !!person(h, 'Riley Brooks')?.hasVideo && like(await colourOf(person(h, 'Riley Brooks')!.stream), [0, 0, 255]))
  await check.fake('fake.picture(3, true)')
  await until("Jordan's on Jordan's", async () => !!person(h, 'Jordan Park')?.hasVideo && like(await colourOf(person(h, 'Jordan Park')!.stream), [255, 128, 0]))
  await check.fake('fake.screen(3)')
  await until("Jordan's screen is a tile of its own", async () => !!person(h, 'Jordan Park (screen)') && like(await colourOf(person(h, 'Jordan Park (screen)')!.stream), [160, 0, 255]))

  await h.call.toggleCamera()
  await until('Meet sees the camera', async () => like((await check.saw()).camera, [0, 192, 0]))
  await h.call.setScreen(paint('#e00000', 1920, 1080))
  await until('Meet is shown the screen, beside the camera', async () => {
    const s = await check.saw()
    return like(s.screen, [224, 0, 0]) && like(s.camera, [0, 192, 0])
  })
  await until('at its full size', async () => (await check.saw()).screenGiven === 1920)
  await h.call.setScreen(null)
  await until('the screen is taken away and the camera stays', async () => {
    const s = await check.saw()
    return !s.presenting && like(s.camera, [0, 192, 0])
  })
  await h.call.setScreen(paint('#e00000', 1920, 1080))
  await until('a screen is shared again', async () => (await check.saw()).presenting && like((await check.saw()).screen, [224, 0, 0]))
  await check.fake('fake.takesOver()')
  await until('somebody else presenting stops it here', () => h.screenStopped === 1 && !h.call.sharingScreen)
  await h.call.toggleCamera()
  await until('the camera is turned off, at Meet too', async () => !(await check.saw()).cameraOn && (await check.saw()).camera === null)

  await h.call.setMuted(true)
  await until('muting silences the microphone, and Meet shows it', async () => (await check.saw()).mic < 0.001 && !(await check.saw()).micOn)
  await h.call.setMuted(false)
  await until('unmuting brings it back', async () => (await check.saw()).mic > 0.05 && (await check.saw()).micOn)
  await sleep(1000)
  await check.fake('fake.mutedByHost()')
  await until('being muted by somebody is told', () => h.mutedByCall === 1)

  await check.fake(`fake.knock(5, 'Sam Rivera')`)
  await until('somebody at the door is told of', () => h.knocks[0]?.name === 'Sam Rivera')
  h.call.admit(h.knocks[0].id, true)
  await until('and let in', async () => (await check.saw()).admitted[0] === 'Sam Rivera' && !!person(h, 'Sam Rivera') && h.knocks.length === 0)
  await check.fake(`fake.knock(6, 'Casey Lane')`)
  await until('another', () => h.knocks[0]?.name === 'Casey Lane')
  h.call.admit(h.knocks[0].id, false)
  await until('is turned away', async () => (await check.saw()).refused[0] === 'Casey Lane' && h.knocks.length === 0)
  await check.fake('fake.goes(2)')
  await until('somebody leaving is gone', () => !person(h, 'Riley Brooks'))
  check.say(h.errors.length === 0, `nothing was said to be wrong: ${JSON.stringify(h.errors)}`)

  await h.call.leave()
  await until('leaving presses the button at Meet', async () => (await check.saw()).left, 3000)
  await gone('and the hidden page is closed')
}

async function endings(): Promise<void> {
  let h = await hold('abc-video-call', { video: true, muted: true })
  await until('a video call, muted, goes in as asked', async () => h.connected && !(await check.saw()).micOn && like((await check.saw()).camera, [0, 192, 0]))
  check.say(JSON.stringify((await check.saw()).joinedWith) === JSON.stringify({ mic: false, camera: true }), 'and was so before going in')
  await check.fake('fake.ends()')
  await until('a call that ends is over here', () => h.over && h.errors.length === 0)
  await gone('and its page is closed')

  h = await hold('ask-waiting-room')
  await until('waiting to be let in is said, and is not being in', () => /let you in/.test(h.waiting ?? '') && !h.connected)
  await check.fake('fake.letIn()')
  await until('let in', () => h.connected && h.waiting === null)
  await h.call.leave()
  await gone('left')

  h = await hold('ask-denied-call')
  await until('at the door', () => h.waiting !== null)
  await check.fake('fake.deny()')
  await until('being turned down is said', () => h.over && /turned down/.test(h.errors[0] ?? ''))
  await gone('closed')

  h = await hold('gone-meeting-code')
  await until('no such meeting is said', () => h.over && /no Google Meet call at this address/.test(h.errors[0] ?? ''))
  await gone('closed')

  h = await hold('signin-needed')
  await until('a session that is gone is said', () => h.over && /sign in again/.test(h.errors[0] ?? ''), 15000)
  await gone('closed')

  h = await hold('guest-with-account')
  await until('a page that takes this account for a guest is a session that is gone', () => h.over && /sign in again/.test(h.errors[0] ?? ''))
  await gone('closed')
  h = await hold('guest-no-account', { account: '' })
  await until('without an account, a guest by name', async () => h.waiting !== null && (await check.saw()).guest === 'Alex')
  await h.call.leave()
  await gone('left')

  await check.refuse('Calls are off for this account')
  const why = await hold('abc-routed-call').then(() => '', (e: Error) => e.message)
  check.say(/Calls are off/.test(why) && (await check.pages()) === 0, `a routed account's call is refused before any page is opened: ${why}`)
  await check.refuse(null)

}

async function strange(): Promise<void> {
  const h = await hold('strange-new-page')
  await until("a page nobody knows is said to have changed", () => h.over && /page has changed/.test(h.errors[0] ?? ''), 60000)
  await gone('closed')
  const next = await hold('abc-left-behind')
  await until('in a call', () => next.connected)
  sessionStorage.setItem('after', '1')
  location.reload()
  await sleep(60000)
}

void (async () => {
  try {
    if (sessionStorage.getItem('after')) {
      await until('a window that starts over leaves the call behind: the page says goodbye and is closed', async () => (await check.saw()).left && (await check.pages()) === 0, 6000)
    } else if (location.hash === '#call') await wholeCall()
    else if (location.hash === '#endings') await endings()
    else await strange()
  } catch (e) {
    check.say(false, `stopped: ${(e as Error).stack}`)
  }
  check.done()
})()
