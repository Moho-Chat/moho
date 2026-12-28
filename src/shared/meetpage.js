/**
 * Google Meet's page, driven for a call that is drawn somewhere else.
 *
 * Meet publishes no way to be in a call but its own page. So a hidden page is in the call, and this script, put into it
 * before any of Meet's own, carries the call out: everybody's voices and pictures to the program that shows it, and that
 * program's microphone, camera and screen in. Moho puts it in a hidden Electron window (main/google-meet.ts); it needs
 * nothing of Electron and can as well be put in a system browser over the DevTools protocol.
 *
 *
 * PUTTING IT IN
 *
 * This file is one function expression: no imports, nothing filled in, nothing left on `window`. Its source is evaluated
 * with a port:
 *
 *     (<this file>)({ post(text) { ... }, listen(deliver) { ... } })
 *
 * `post` is given each message for the host, as a JSON string; `listen` is called once with a function that takes each
 * message from the host, as a JSON string. It must run in the page's own world at the start of EVERY document of the tab
 * (signing in and joining each move the page), and it does nothing in a frame inside one.
 *
 *   - Electron: a preload runs it with `webFrame.executeJavaScript` (preload/meetbridge.ts).
 *   - DevTools protocol: `Runtime.addBinding` with an unguessable name, then `Page.addScriptToEvaluateOnNewDocument` with
 *         (<this file>)({ post: window[NAME], listen: (deliver) => { window[NAME + 'In'] = deliver } })
 *     and `Runtime.evaluate` of `window[NAME + 'In'](text)` to deliver. The page can see such a name, so what comes from
 *     it is to be read as a stranger's words: it can lie about the call it is in, and must be able to do nothing else.
 *
 * What the host's browser needs:
 *   - Meet's address with `hl=en` in it: buttons are found by their English labels first.
 *   - sound without a click (`--autoplay-policy=no-user-gesture-required`), and the tab's own sound off: the host plays it.
 *   - no permission for the real microphone, camera or screen. The script answers for them and never asks the browser.
 *   - its local addresses come as `.local` names unless `--disable-features=WebRtcHideLocalIpsWithMdns` is given. A host
 *     that is not a browser wants the flag, or to look the names up.
 *   - a page that is not slowed for being hidden (`--disable-background-timer-throttling`,
 *     `--disable-renderer-backgrounding`, `--disable-backgrounding-occluded-windows`).
 *
 *
 * THE TALK
 *
 * Every message is an object with a `type`. What is not known is to be passed over, on both sides.
 *
 * To the host:
 *   {type:'ready'}
 *       A document has started. The host answers with `init`, and drops any peer connection it had: one starts anew.
 *   {type:'signal', data:{type:'offer', sdp} | {type:'candidate', candidate}}
 *       The connection between page and host, on this machine only and with no ICE servers. ONLY THE PAGE OFFERS; the
 *       host answers each offer, in order. See SECTIONS.
 *   {type:'state', state, code?, detail?}
 *       joining    on the way in.
 *       waiting    asked to be let in; `detail` says so in words. Somebody in the call has to answer.
 *       connected  in the call.
 *       ended      over, and nothing went wrong: `code` is left | over | removed.
 *       error      over, or never begun. `code` is
 *                    signed-out   Google asks to sign in: the account's session is gone
 *                    not-found    no such meeting
 *                    refused      Meet would not have this account in the call
 *                    denied       somebody in the call said no
 *                    no-answer    nobody answered the asking
 *                    full         the call has no room
 *                    lost         the connection to Meet was lost and did not come back
 *                    changed      nothing on the page was known: Meet has changed it
 *       After `ended` and `error` nothing more comes, and the host closes the page.
 *   {type:'participants', participants:[{id, name, picture?, self, muted?, camera?, speaking, presenting}]}
 *       Everybody in the call, this account's own device among them (`self`), whole each time. `muted` and `camera` are
 *       absent where Meet has not said.
 *   {type:'tracks', tracks:[{mid, kind, participant}]}
 *       What the page now sends in which section, whole each time. `kind` is
 *         voice    a mix of several people: Meet sends the call's sound as three mixed streams and never one person's,
 *                  so `participant` is '' and who speaks is said by `participants`.
 *         picture  the camera of `participant`.
 *         screen   what `participant` shares.
 *       A section that is not listed carries nothing. A picture whose owner is not known has `participant: ''`.
 *   {type:'knocks', knocks:[{id, name, picture?}]}
 *       People who ask to be let in, whole each time. Answered with the `admit` control.
 *   {type:'muted', value:true}     somebody in the call muted this account.
 *   {type:'screen', on:bool}       Meet took the screen, or stopped showing it (somebody else presents).
 *   {type:'notice', code:'recorded', detail}   the call is recorded, or notes are taken of it; Meet asked and was told yes.
 *   {type:'problem', code, detail}
 *       Something asked for did not happen; the call goes on. `code` is screen | mute | camera | admit.
 *
 * To the page:
 *   {type:'init', muted:bool, video:bool, signedIn:bool, name?}
 *       How to join: microphone and camera as given. With `signedIn`, a page that asks for a name is a session that is
 *       gone, and is an error; without it, `name` is given to Meet as a guest's.
 *   {type:'signal', data:{type:'answer', sdp} | {type:'candidate', candidate}}
 *   {type:'control', control:'mute', value:bool}
 *   {type:'control', control:'camera', value:bool}
 *   {type:'control', control:'screen', value:bool, audio?:bool}
 *       The host puts the track in its section FIRST, then says so. With `audio`, the shared sound's section is used too.
 *   {type:'control', control:'admit', id, value:bool}
 *   {type:'control', control:'leave'}     `ended` with `left` follows, within two seconds.
 *
 *
 * SECTIONS
 *
 * The first offer's first four sections are what the page takes from the host, always there and always in this order:
 *     0 microphone (audio)   1 camera (video)   2 screen (video)   3 the screen's sound (audio)
 * The host answers them `sendonly` and puts a track in or takes it out with `replaceTrack`, without a new offer. The host
 * mutes at its own end (a disabled track sends silence): Meet's button is pressed too, for the others to see, but no
 * change of Meet's page can leave a microphone open. Every section after them is sent by the page and named by `tracks`.
 *
 *
 * WHERE MEET'S SIDE COMES FROM
 *
 * Who is in the call and whose stream is whose come from the page's own `collections` data channel: protobuf, gzipped.
 * Google publishes no schema for it. The shapes read here are those the open client felipefdl/working reads and writes
 * (crates/core/src/meet/frames.rs, MIT); two fields of a device (7, "this is you", and 21, whose screen this is) are as
 * attendee-labs/attendee names them. The labels of Meet's buttons and the words of its lobby are those Vexa-ai/vexa
 * (Apache-2.0) keeps current. When Meet changes any of it the call says so (`changed`), or goes on without names.
 */
(function mohoMeetPage(port) {
  'use strict'
  if (window.top !== window) return

  const post = (message) => {
    try {
      port.post(JSON.stringify(message))
    } catch {
      // The host has gone; the page is about to.
    }
  }

  /** Runs what must never break Meet's own code. */
  const quietly = (f) => {
    try {
      return f()
    } catch {
      return undefined
    }
  }

  const RealPeer = window.RTCPeerConnection
  const devices = navigator.mediaDevices
  const onMeet = location.hostname === 'meet.google.com'

  // How the call is wanted.
  let begun = null
  let wantMuted = true
  let wantCamera = false
  let wantScreen = false
  let wantScreenSound = false

  // How it stands.
  let state = ''
  let over = false
  let leaving = false
  let everConnected = false
  let knocked = 0
  const started = Date.now()

  // ---------------------------------------------------------------------------------------------------------------------
  // The connection to the host

  let link = null
  const inbound = {}
  let answered = Promise.resolve()
  const early = []
  /** Sections the page sends in: {section, track}. A section whose track has ended is used again. */
  const sent = []
  let tracksSaid = ''

  /** A local connection has no network to spare: without this it starts at 300 kbit/s, and a screen is a blur for the
   *  first seconds. */
  const quick = (sdp) =>
    sdp.replace(/^a=rtpmap:(\d+) (?:VP8|VP9|AV1|H264)\/90000\r\n(?:a=(?:rtcp-fb|fmtp):\1 .*\r\n)*/gm, (block, type) =>
      /a=fmtp:/.test(block)
        ? block.replace(/(a=fmtp:\d+ .*)\r\n/, '$1;x-google-start-bitrate=4000\r\n')
        : `${block}a=fmtp:${type} x-google-start-bitrate=4000\r\n`
    )

  /** VP8 only: it is always done in software, so no graphics driver has a say in whether there is a picture. */
  const plainVideo = (section) => {
    const codecs = RTCRtpReceiver.getCapabilities('video')?.codecs ?? []
    const wanted = codecs.filter((c) => /\/(VP8|rtx|red|ulpfec)$/i.test(c.mimeType))
    if (wanted.some((c) => /VP8/i.test(c.mimeType))) quietly(() => section.setCodecPreferences(wanted))
  }

  const connect = () => {
    if (link) return
    link = new RealPeer({ iceServers: [] })
    for (const [name, kind] of [['mic', 'audio'], ['camera', 'video'], ['screen', 'video'], ['screenSound', 'audio']]) {
      const section = link.addTransceiver(kind, { direction: 'recvonly' })
      if (kind === 'video') plainVideo(section)
      inbound[name] = section.receiver.track
    }
    // Chromium gives out the sound of a remote track only while something plays it.
    for (const name of ['mic', 'screenSound']) {
      const player = new Audio()
      player.muted = true
      player.srcObject = new MediaStream([inbound[name]])
      const play = player.play()
      play?.catch(() => {})
      inbound[`${name}Player`] = player
    }
    link.onicecandidate = (e) => {
      if (e.candidate) post({ type: 'signal', data: { type: 'candidate', candidate: e.candidate.toJSON() } })
    }
    link.onnegotiationneeded = () => {
      answered = answered.then(offer).catch(() => {})
    }
  }

  let gotAnswer = null
  const offer = async () => {
    if (!link || link.signalingState !== 'stable') return
    await link.setLocalDescription()
    const answer = new Promise((resolve) => (gotAnswer = resolve))
    post({ type: 'signal', data: { type: 'offer', sdp: quick(link.localDescription.sdp) } })
    await answer
  }

  const signal = async (data) => {
    if (!link || !data) return
    if (data.type === 'candidate') {
      if (link.remoteDescription) await link.addIceCandidate(data.candidate).catch(() => {})
      else early.push(data.candidate)
    } else if (data.type === 'answer' && link.signalingState === 'have-local-offer') {
      try {
        await link.setRemoteDescription({ type: 'answer', sdp: quick(data.sdp) })
        for (const c of early.splice(0)) await link.addIceCandidate(c).catch(() => {})
      } finally {
        gotAnswer?.()
      }
    }
  }

  /** Sends one of Meet's tracks on to the host. */
  const forward = (track) => {
    if (!link || sent.some((s) => s.track === track)) return
    const free = sent.find((s) => !s.track && s.kind === track.kind)
    if (free) {
      free.track = track
      free.section.sender.replaceTrack(track).catch(() => {})
      return
    }
    const section = link.addTransceiver(track, { direction: 'sendonly' })
    if (track.kind === 'video') plainVideo(section)
    sent.push({ section, track, kind: track.kind })
  }

  const sayTracks = () => {
    const tracks = []
    for (const s of sent) {
      if (s.track && s.track.readyState === 'ended') {
        s.track = null
        s.section.sender.replaceTrack(null).catch(() => {})
      }
      if (!s.track || s.section.mid === null) continue
      if (s.kind === 'audio') {
        tracks.push({ mid: s.section.mid, kind: 'voice', participant: '' })
        continue
      }
      // Meet keeps a section for a picture it no longer sends; its track is then muted.
      if (s.track.muted) continue
      const device = ownerOf(s.track)
      const shared = device && people.get(device)?.presents
      tracks.push({ mid: s.section.mid, kind: shared ? 'screen' : 'picture', participant: shared ? presenterOf(device) : device })
    }
    const text = JSON.stringify(tracks)
    if (text === tracksSaid) return
    tracksSaid = text
    post({ type: 'tracks', tracks })
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // The microphone, camera and screen Meet is given

  const LABELS = { mic: 'Moho microphone', camera: 'Moho camera', screen: 'screen:0:0', screenSound: 'System audio' }
  /** The screen's tracks Meet holds. */
  const shown = new Set()

  /** A copy of the host's track, dressed as a device of this machine: Meet reads a device's id and size off it. */
  const dress = (track, name) => {
    const size = () => (name === 'screen' ? { width: 1920, height: 1080 } : { width: 1280, height: 720 })
    const settings = () =>
      track.kind === 'audio'
        ? { deviceId: 'default', groupId: 'moho', sampleRate: 48000, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : name === 'screen'
          ? { deviceId: LABELS.screen, ...size(), frameRate: 30, displaySurface: 'monitor', logicalSurface: true, cursor: 'always' }
          : { deviceId: 'moho-camera', groupId: 'moho', ...size(), aspectRatio: 16 / 9, frameRate: 30, resizeMode: 'none' }
    const give = (key, value) => quietly(() => Object.defineProperty(track, key, { configurable: true, ...value }))
    const realClone = track.clone.bind(track)
    const realStop = track.stop.bind(track)
    give('label', { get: () => LABELS[name] })
    // Nothing has come from the host yet, or its camera is off: that is not a device another program holds.
    give('muted', { get: () => false })
    give('getSettings', { value: settings })
    give('getConstraints', { value: () => ({}) })
    give('getCapabilities', { value: () => (track.kind === 'audio' ? { deviceId: 'default', groupId: 'moho' } : { deviceId: settings().deviceId, width: { min: 1, max: size().width }, height: { min: 1, max: size().height }, frameRate: { min: 0, max: 30 } }) })
    give('applyConstraints', { value: () => Promise.resolve() })
    give('clone', { value: () => dress(realClone(), name) })
    if (name === 'screen') {
      // Text is to stay sharp rather than smooth, in Meet's encoder as in the host's.
      track.contentHint = 'detail'
      shown.add(track)
      give('stop', {
        value: () => {
          realStop()
          shown.delete(track)
          // Meet put the screen away itself: somebody else presents, or its own button was pressed.
          if (shown.size === 0 && wantScreen) {
            wantScreen = false
            post({ type: 'screen', on: false })
          }
        }
      })
    }
    return track
  }

  const given = (name) => dress(inbound[name].clone(), name)

  const refused = (name, message) => Promise.reject(new DOMException(message, name))

  const replace = (target, name, value) =>
    quietly(() => Object.defineProperty(target, name, { configurable: true, writable: true, enumerable: true, value }))

  if (devices && onMeet) {
    replace(devices, 'getUserMedia', async (constraints) => {
      await readyToJoin
      if (!constraints?.audio && !constraints?.video) throw new TypeError('At least one of audio and video must be requested')
      return new MediaStream([...(constraints.audio ? [given('mic')] : []), ...(constraints.video ? [given('camera')] : [])])
    })
    replace(devices, 'getDisplayMedia', () => {
      if (!wantScreen) return refused('NotAllowedError', 'Permission denied')
      screenTaken = true
      post({ type: 'screen', on: true })
      return Promise.resolve(new MediaStream([given('screen'), ...(wantScreenSound ? [given('screenSound')] : [])]))
    })
    replace(devices, 'enumerateDevices', async () => {
      const device = (kind, deviceId, label) => {
        const like = Object.create(window.MediaDeviceInfo?.prototype ?? Object.prototype)
        const all = { deviceId, groupId: 'moho', kind, label }
        for (const key of Object.keys(all)) Object.defineProperty(like, key, { enumerable: true, value: all[key] })
        Object.defineProperty(like, 'toJSON', { value: () => all })
        return like
      }
      // "default" for the speaker is the one name an element's setSinkId always takes.
      return [device('audioinput', 'default', LABELS.mic), device('videoinput', 'moho-camera', LABELS.camera), device('audiooutput', 'default', 'Moho')]
    })
  }

  // The permissions Meet looks up are this script's to give; the browser is told to refuse the real ones.
  if (navigator.permissions && onMeet) {
    const real = navigator.permissions.query.bind(navigator.permissions)
    replace(navigator.permissions, 'query', (what) => {
      if (!['camera', 'microphone', 'display-capture', 'speaker-selection'].includes(what?.name)) return real(what)
      const status = new EventTarget()
      Object.assign(status, { name: what.name, state: 'granted', onchange: null })
      return Promise.resolve(status)
    })
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Meet's own connections

  const peers = new Set()

  const watchPeer = (pc) => {
    peers.add(pc)
    pc.addEventListener('track', (e) => {
      if (over) return
      const track = e.track
      streamOf.set(track, e.streams[0]?.id ?? '')
      // A section Meet has only made ready carries nothing; it is passed on when it does.
      if (track.muted) track.addEventListener('unmute', () => forward(track), { once: true })
      else forward(track)
      for (const change of ['mute', 'unmute', 'ended']) track.addEventListener(change, () => setTimeout(sayTracks, 0))
    })
    pc.addEventListener('datachannel', (e) => watchChannel(e.channel))
    const make = pc.createDataChannel
    replace(pc, 'createDataChannel', function (...args) {
      const channel = make.apply(this, args)
      watchChannel(channel)
      return channel
    })
  }

  if (RealPeer && onMeet) {
    const Peer = new Proxy(RealPeer, {
      construct(target, args, asked) {
        const pc = Reflect.construct(target, args, asked)
        quietly(() => watchPeer(pc))
        return pc
      }
    })
    replace(window, 'RTCPeerConnection', Peer)
    if ('webkitRTCPeerConnection' in window) replace(window, 'webkitRTCPeerConnection', Peer)
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // What Meet says of the call: its `collections` channel

  /** Devices by name (`spaces/<id>/devices/<n>`): {name, picture, state, self, presents, parent}. */
  const people = new Map()
  /** Streams by SSRC: {device, video, off, id}. */
  const streams = new Map()
  /** The stream id each of Meet's remote tracks came under. */
  const streamOf = new WeakMap()
  let peopleSaid = ''
  let knocksSaid = ''

  // A device's states, as Meet numbers them.
  const JOINED = 1
  const WAITING = 3
  const DENIED = 4
  const LEFT = 6

  /** A protobuf message's fields, as [number, value]: a number, or the bytes of a longer one. Null where it is not one. */
  const read = (bytes) => {
    const fields = []
    let at = 0
    const varint = () => {
      let value = 0
      let scale = 1
      for (let i = 0; i < 10; i++) {
        if (at >= bytes.length) return -1
        const b = bytes[at++]
        value += (b & 0x7f) * scale
        scale *= 128
        if (b < 0x80) return value
      }
      return -1
    }
    while (at < bytes.length) {
      const key = varint()
      const number = Math.floor(key / 8)
      if (key < 0 || number === 0) return null
      const kind = key % 8
      if (kind === 0) {
        const value = varint()
        if (value < 0) return null
        fields.push([number, value])
      } else if (kind === 2) {
        const size = varint()
        if (size < 0 || at + size > bytes.length) return null
        fields.push([number, bytes.subarray(at, at + size)])
        at += size
      } else if (kind === 1 || kind === 5) {
        at += kind === 1 ? 8 : 4
        if (at > bytes.length) return null
      } else {
        return null
      }
    }
    return fields
  }

  const utf8 = new TextDecoder('utf-8', { fatal: true })
  const number = (fields, n) => fields.find(([k, v]) => k === n && typeof v === 'number')?.[1] ?? 0
  const longer = (fields, n) => fields.filter(([k, v]) => k === n && typeof v !== 'number').map(([, v]) => v)
  const text = (fields, n) => {
    const found = longer(fields, n)[0]
    return found ? (quietly(() => utf8.decode(found)) ?? '') : ''
  }
  const inside = (fields, n) => longer(fields, n).map(read).filter(Boolean)

  const DEVICE = /^spaces\/[^/]+\/devices\/[^/]+$/

  /** Takes a device or a stream wherever in a message it is: Meet nests the same shapes in several places. */
  const scan = (fields, depth) => {
    const name = text(fields, 1)
    if (DEVICE.test(name) && number(fields, 4) !== 0) {
      const known = people.get(name)
      people.set(name, {
        name: text(fields, 2) || known?.name || '',
        picture: text(fields, 3) || known?.picture || '',
        state: number(fields, 4),
        self: longer(fields, 7).length > 0 || known?.self === true,
        presents: number(fields, 25) === 2 || text(fields, 21) !== '',
        parent: text(fields, 21)
      })
      return
    }
    const device = text(fields, 6)
    const kind = number(fields, 2)
    // `1: 1` is a stream of another device's; `1: 2` would be one this device sends.
    if (DEVICE.test(device) && number(fields, 1) === 1 && (kind === 1 || kind === 2)) {
      const ssrc = number(inside(fields, 8)[0] ?? [], 1)
      if (ssrc) {
        const off = inside(fields, 10).some((s) => number(s, 1) === 1)
        streams.set(ssrc, { device, video: kind === 2, off, id: text(fields, 4) })
      }
      return
    }
    if (depth >= 10) return
    for (const [, value] of fields) {
      if (typeof value === 'number' || value.length < 4) continue
      const inner = read(value)
      if (inner) scan(inner, depth + 1)
    }
  }

  const take = (message) => {
    const fields = read(message)
    if (!fields) return
    // `{1: {2: {3: {3: {3: ssrc}}}}}`: a stream that ended, which has no shape of its own.
    for (const pushed of inside(fields, 1).flatMap((m) => inside(m, 2))) {
      for (const ended of inside(pushed, 3).flatMap((m) => inside(m, 3))) streams.delete(number(ended, 3))
    }
    scan(fields, 0)
    sayPeople()
    sayTracks()
  }

  const unzip = async (bytes) => {
    const out = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')))
    return new Uint8Array(await out.arrayBuffer())
  }

  const zipped = (bytes) => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b

  let reading = Promise.resolve()

  const watchChannel = (channel) => {
    if (channel.label !== 'collections') return
    channel.addEventListener('message', (e) => {
      const data = e.data
      if (typeof data === 'string') return
      // One after another: a person's joining and leaving must not change places.
      reading = reading
        .then(async () => {
          let bytes = new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data.slice(0))
          if (!zipped(bytes)) {
            const inner = read(bytes)
            const only = inner?.length === 1 && inner[0][0] === 2 && typeof inner[0][1] !== 'number' ? inner[0][1] : null
            if (only && zipped(only)) bytes = only
          }
          take(zipped(bytes) ? await unzip(bytes) : bytes)
        })
        .catch(() => {})
    })
  }

  const presenterOf = (device) => {
    const screen = people.get(device)
    if (!screen) return device
    if (screen.parent && people.has(screen.parent)) return screen.parent
    // Without a parent named, a screen is a second device under the same person's name.
    for (const [id, p] of people) if (!p.presents && p.state === JOINED && p.name === screen.name) return id
    return device
  }

  /** The device whose picture a track of Meet's is. A picture's section has the SSRC, and the stream name, of the picture
   *  itself; one of Meet's own tiles showing it says as much. */
  const ownerOf = (track) => {
    const id = streamOf.get(track) ?? ''
    for (const [ssrc, s] of streams) if (s.video && id && (s.id === id || String(ssrc) === id)) return s.device
    for (const pc of peers) {
      const receiver = pc.getReceivers().find((r) => r.track === track)
      if (!receiver) continue
      for (const source of [...receiver.getContributingSources(), ...receiver.getSynchronizationSources()]) {
        const s = streams.get(source.source)
        if (s?.video) return s.device
      }
    }
    for (const video of document.querySelectorAll('[data-participant-id] video')) {
      if (video.srcObject?.getTracks?.().includes(track)) return video.closest('[data-participant-id]').getAttribute('data-participant-id')
    }
    return ''
  }

  /** The devices heard in the last moment: each of the three mixes names the streams that are in it. */
  const speakers = () => {
    const heard = new Set()
    for (const pc of peers) {
      if (pc.connectionState === 'closed') continue
      for (const receiver of pc.getReceivers()) {
        if (receiver.track.kind !== 'audio') continue
        for (const source of receiver.getContributingSources()) {
          const s = streams.get(source.source)
          // Counted from 1970 or from the page's own start, by the browser's version.
          const now = performance.now() + (source.timestamp > 1e11 ? performance.timeOrigin : 0)
          if (s && now - source.timestamp < 700 && (source.audioLevel === undefined || source.audioLevel > 0.003)) heard.add(s.device)
        }
      }
    }
    return heard
  }

  const sayPeople = () => {
    const heard = speakers()
    const voice = new Map()
    const camera = new Map()
    const sharing = new Set()
    for (const s of streams.values()) (s.video ? camera : voice).set(s.device, !s.off)
    for (const [id, p] of people) if (p.presents && p.state === JOINED) sharing.add(presenterOf(id))
    const participants = []
    for (const [id, p] of people) {
      if (p.state !== JOINED || p.presents) continue
      participants.push({
        id,
        name: p.name,
        picture: p.picture || undefined,
        self: p.self,
        muted: voice.has(id) ? !voice.get(id) : undefined,
        camera: camera.get(id),
        speaking: heard.has(id),
        presenting: sharing.has(id)
      })
    }
    // Nothing on the channel: the page's tiles at least have names.
    if (people.size === 0) {
      const seen = new Set()
      for (const tile of document.querySelectorAll('[data-participant-id]')) {
        const id = tile.getAttribute('data-participant-id')
        const name = tile.querySelector('.notranslate')?.textContent?.trim() ?? ''
        if (!id || !name || seen.has(id)) continue
        seen.add(id)
        participants.push({ id, name, self: tile.querySelector('[data-self-name]') !== null, speaking: false, presenting: false })
      }
    }
    const all = JSON.stringify(participants)
    if (all !== peopleSaid) {
      peopleSaid = all
      post({ type: 'participants', participants })
    }
    const knocks = [...people].filter(([, p]) => p.state === WAITING && !p.self).map(([id, p]) => ({ id, name: p.name, picture: p.picture || undefined }))
    const asked = JSON.stringify(knocks)
    if (asked !== (knocksSaid || '[]')) {
      knocksSaid = asked
      post({ type: 'knocks', knocks })
    }
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // The page's buttons and words

  const visible = (el) => {
    const box = el.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden'
  }

  const ICON = 'i, svg, [class*="material-icons"], [class*="material-symbols"], .google-symbols'

  const buttons = (within = document) =>
    [...within.querySelectorAll('button, [role="button"], [role="menuitem"]')].filter(
      (b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && visible(b)
    )

  /** What a button says, without the names of its icons, which are text in Meet's icon font. */
  const says = (b) => {
    const copy = b.cloneNode(true)
    for (const icon of copy.querySelectorAll(ICON)) icon.remove()
    return copy.textContent.replace(/\s+/g, ' ').trim()
  }

  const labelled = (label) => buttons().find((b) => label.test(b.getAttribute('aria-label') ?? ''))
  const saying = (words, within) => buttons(within).find((b) => words.test(says(b)))
  /** By the name of its icon, which is the same in every language. */
  const pictured = (...icons) => buttons().find((b) => [...b.querySelectorAll(ICON)].some((i) => icons.includes(i.textContent.trim())))

  const toggles = {
    mic: () => labelled(/^turn (on|off) (your )?microphone/i) ?? pictured('mic', 'mic_off'),
    camera: () => labelled(/^turn (on|off) (your )?camera/i) ?? pictured('videocam', 'videocam_off')
  }
  const isOn = (toggle) => {
    const said = toggle.getAttribute('data-is-muted')
    if (said === 'true' || said === 'false') return said === 'false'
    const label = toggle.getAttribute('aria-label') ?? ''
    if (/^turn off/i.test(label)) return true
    if (/^turn on/i.test(label)) return false
    return ![...toggle.querySelectorAll(ICON)].some((i) => /_off$/.test(i.textContent.trim()))
  }
  const callEnd = () => labelled(/^leave call/i) ?? pictured('call_end')
  const presentButton = () =>
    labelled(/^(share screen|present now|present|start presenting)\b/i) ?? pictured('computer_arrow_up', 'present_to_all', 'screen_share')
  const stopPresenting = () =>
    saying(/^stop (presenting|sharing)$/i) ?? labelled(/^stop (presenting|sharing|screen sharing)/i) ?? pictured('cancel_presentation', 'stop_screen_share')

  const lastPressed = new WeakMap()
  /** Presses a button, and not again while the page is still making up its mind. */
  const press = (button) => {
    if (!button || Date.now() - (lastPressed.get(button) ?? 0) < 4000) return false
    lastPressed.set(button, Date.now())
    button.click()
    return true
  }

  const words = () => (document.body?.innerText ?? '').replace(/\u2019/g, "'")

  /** In the call and not at its door: a waiting room has the leave, microphone and camera buttons too. */
  const admitted = () => document.querySelector('[data-participant-id], [data-self-name]') !== null || presentButton() !== undefined

  // ---------------------------------------------------------------------------------------------------------------------
  // Joining, and how the call stands

  const say = (next, code, detail) => {
    if (over || state === next) return
    state = next
    if (next === 'connected') everConnected = true
    post({ type: 'state', state: next, ...(code ? { code } : {}), ...(detail ? { detail } : {}) })
    if (next === 'ended' || next === 'error') close()
  }

  const close = () => {
    over = true
    clearInterval(clock)
    setTimeout(() => {
      for (const pc of peers) quietly(() => pc.close())
      quietly(() => link?.close())
    }, 300)
  }

  /** The ways a call does not begin, or is over, as Meet's page words them. */
  const ENDINGS = [
    [/check your meeting code|invalid video call name|your meeting code has expired|meeting code (that )?you entered doesn't work|meeting not found/i, 'error', 'not-found', 'There is no Google Meet call at this address'],
    [/denied your request to join|request to join was denied|you can't join this call|weren't allowed to join/i, 'error', 'denied', 'Somebody in the call turned down your request to join'],
    [/no one (has )?responded to your request to join/i, 'error', 'no-answer', 'Nobody answered your request to join the call'],
    [/(call|meeting) is full|too many people/i, 'error', 'full', 'The call is full'],
    [/you can't join this video call|there is a problem connecting to this video call|not allowed to join/i, 'error', 'refused', 'Google Meet would not let this account into the call'],
    [/you've been removed from the (meeting|call)|removed you from the (meeting|call)/i, 'ended', 'removed', 'You were removed from the call'],
    [/you left the meeting|(the|your) (video )?(meeting|call) (has )?ended|call ended|meeting ended/i, 'ended', 'over', 'The call ended']
  ]

  const SIGNED_OUT = 'Google asks this account to sign in again before it can join calls'

  const nameField = () =>
    [...document.querySelectorAll('input[type="text"]')].find((i) => visible(i) && /name/i.test(`${i.getAttribute('aria-label') ?? ''} ${i.placeholder}`))

  const JOIN = [/^join now$/i, /^join the call now$/i, /^join here too$/i, /^switch here$/i, /^ask to join$/i, /^join anyway$/i, /^ask to join anyway$/i, /^join$/i]

  const enter = () => {
    const name = nameField()
    if (name) {
      if (begun.signedIn) return say('error', 'signed-out', SIGNED_OUT)
      if (!name.value) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(name, begun.name || 'Guest')
        name.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }
    press(saying(/^(got it|dismiss|not now|continue as guest)$/i))
    // Set before going in: nobody hears or sees a moment that was not meant for them.
    settle()
    for (const way of JOIN) {
      const button = saying(way)
      if (!button) continue
      if (press(button)) {
        knocked = knocked || Date.now()
        say('joining')
      }
      return
    }
  }

  /** Meet asks everybody who joins a call that is recorded or noted; to join it is to say yes, and the host is told. */
  const agree = () => {
    for (const dialog of document.querySelectorAll('[role="dialog"], [role="alertdialog"]')) {
      if (!visible(dialog)) continue
      if (!/taking notes|being recorded|will be shared with|being transcribed|recording/i.test(dialog.innerText)) continue
      if (press(saying(/^(join now|join|got it|continue|ok)$/i, dialog))) {
        post({ type: 'notice', code: 'recorded', detail: 'This call is being recorded, or notes are being taken of it' })
      }
    }
  }

  // Meet's own buttons, pressed for the others to see. Each is asked for once and then only watched: one that changes by
  // itself was changed by somebody in the call.
  const settled = { mic: null, camera: null }
  const askedAt = { mic: 0, camera: 0 }
  const settle = () => {
    for (const [which, want] of [['mic', !wantMuted], ['camera', wantCamera]]) {
      const toggle = toggles[which]()
      if (!toggle) {
        failed(which, want)
        continue
      }
      const now = isOn(toggle)
      if (now === want) {
        settled[which] = want
        askedAt[which] = 0
      } else if (settled[which] === want && which === 'mic' && want && state === 'connected') {
        wantMuted = true
        settled.mic = false
        post({ type: 'muted', value: true })
      } else {
        settled[which] = null
        if (!askedAt[which]) askedAt[which] = Date.now()
        if (!failed(which, want) && Date.now() - (lastPressed.get(toggle) ?? 0) > 1200) {
          lastPressed.set(toggle, Date.now())
          toggle.click()
        }
      }
    }
  }
  const told = {}
  const failed = (which, want) => {
    if (state !== 'connected') return false
    if (!askedAt[which]) {
      if (settled[which] !== want) askedAt[which] = Date.now()
      return false
    }
    if (Date.now() - askedAt[which] < 8000) return false
    if (told[which] !== want) {
      told[which] = want
      // Muting holds whatever Meet does, the host having stopped the sound; only what is wanted ON has failed.
      if (want) post({ type: 'problem', code: which === 'mic' ? 'mute' : 'camera', detail: `Google Meet did not turn the ${which === 'mic' ? 'microphone' : 'camera'} on` })
    }
    return true
  }

  // Sharing a screen.
  let screenAsked = 0
  let screenTaken = false
  let stopSeen = false
  let stopGone = 0
  /** Meet may keep a copy of a screen it no longer shows; its button to stop is then gone. */
  const stillShown = () => {
    if (!wantScreen || !screenTaken) return
    if (stopPresenting()) {
      stopSeen = true
      stopGone = 0
    } else if (stopSeen) {
      stopGone = stopGone || Date.now()
      if (Date.now() - stopGone < 2000) return
      setScreen(false, false)
      post({ type: 'screen', on: false })
    }
  }

  const share = () => {
    stillShown()
    if (!screenAsked) return
    if (screenTaken) {
      screenAsked = 0
      return
    }
    if (Date.now() - screenAsked > 8000) {
      screenAsked = 0
      wantScreen = false
      post({ type: 'screen', on: false })
      post({ type: 'problem', code: 'screen', detail: 'Google Meet did not take the screen' })
      return
    }
    // Older pages open a menu; one where somebody else presents asks first.
    const dialog = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]')].find(visible)
    const further = dialog && saying(/^(share now|present now|share screen|your entire screen|a window|start sharing)$/i, dialog)
    press(further ?? presentButton())
  }

  const setScreen = (on, sound) => {
    if (on === wantScreen) return
    wantScreen = on
    wantScreenSound = sound
    screenTaken = stopSeen = false
    stopGone = 0
    screenAsked = on ? Date.now() : 0
    if (on) return share()
    const held = [...shown]
    const button = stopPresenting()
    for (const track of held) {
      track.stop()
      // A track stopped by the page says nothing; one whose device went away does, and that is what this is.
      quietly(() => track.dispatchEvent(new Event('ended')))
    }
    button?.click()
  }

  // Letting people in.
  let answering = null
  const answer = () => {
    if (!answering) return
    const { id, value, since } = answering
    const person = people.get(id)
    if (!person || person.state !== WAITING) {
      answering = null
      return
    }
    const wanted = value ? /^admit( \d+ guests?)?$/i : /^(deny|deny entry|decline)$/i
    const waiting = [...people.values()].filter((p) => p.state === WAITING && !p.self)
    const all = buttons().filter((b) => wanted.test(says(b)))
    // The answer beside their name; any will do where only they ask.
    const beside = all.find((b) => {
      for (let el = b.parentElement, up = 0; el && up < 6; el = el.parentElement, up++) {
        const near = el.innerText ?? ''
        if (near.includes(person.name)) return !waiting.some((p) => p !== person && near.includes(p.name))
      }
      return false
    })
    if (press(beside ?? (waiting.length === 1 ? all[0] : undefined))) return
    if (all.length === 0) press(saying(/^(view|view all|review)$/i) ?? labelled(/^(people|show everyone)/i) ?? pictured('people', 'group'))
    if (Date.now() - since > 8000) {
      answering = null
      post({ type: 'problem', code: 'admit', detail: `Google Meet did not take the answer to ${person.name || 'the person asking to join'}` })
    }
  }

  let lostAt = 0
  const PATIENCE = 45000

  const look = () => {
    if (!begun || over || leaving) return
    if (!onMeet) {
      // Passing through Google's sign-in is ordinary; staying there is being signed out.
      const asks = [...document.querySelectorAll('input[type="email"], input[type="password"], #identifierId')].some(visible)
      if (asks || Date.now() - started > 10000) say('error', begun.signedIn ? 'signed-out' : 'refused', begun.signedIn ? SIGNED_OUT : 'Google Meet lets only people who are signed in into this call')
      return
    }
    const self = [...people.values()].find((p) => p.self && !p.presents)
    const alive = [...peers].filter((pc) => pc.connectionState !== 'closed')
    const live = alive.some((pc) => pc.connectionState === 'connected')
    const end = callEnd()
    const said = words()
    const asking = /asking to be let in|you'll join the call when someone lets you|please wait until a meeting host|waiting for the host to (join|let you in)|you're in the waiting room/i.test(said)
    const inCall = end !== undefined && admitted() && (!asking || self?.state === JOINED)

    if (!inCall) {
      // Only where there is no call on the page: the words could else be somebody's, in its chat.
      for (const [wording, next, code, detail] of ENDINGS) {
        if (!wording.test(said)) continue
        // "You left" at the door is somebody's no.
        if (code === 'over' && !everConnected) return say('error', 'denied', 'The call could not be joined: it ended, or somebody in it said no')
        return say(next, code, detail)
      }
    }
    if (self?.state === DENIED && !everConnected) return say('error', 'denied', 'Somebody in the call turned down your request to join')
    if (self?.state === LEFT && everConnected && !live) return say('ended', 'over', 'The call ended')

    agree()
    if (inCall) {
      if (alive.length > 0 && !live && everConnected) {
        lostAt = lostAt || Date.now()
        if (Date.now() - lostAt > 30000) return say('error', 'lost', 'The connection to Google Meet was lost')
      } else {
        lostAt = 0
      }
      say('connected')
      settle()
      share()
      answer()
      sayPeople()
      sayTracks()
      return
    }
    if (asking || self?.state === WAITING) {
      say('waiting', undefined, /waiting for the host to join/i.test(said) ? 'Waiting for the host to start the call' : 'Waiting for somebody in the call to let you in')
      return
    }
    if (state === 'connected') {
      // The page is between two looks, or the call is gone without a word.
      lostAt = lostAt || Date.now()
      if (Date.now() - lostAt > 15000) say('ended', 'over', 'The call ended')
      return
    }
    enter()
    if (over) return
    if (Date.now() - (knocked || started) > PATIENCE && state !== 'waiting') {
      say('error', 'changed', knocked ? 'Google Meet took too long to let you into the call' : "Google Meet's page has changed, and Moho did not find the way into the call")
    }
  }

  const leave = () => {
    if (over || leaving) return
    leaving = true
    callEnd()?.click()
    // Whoever started the call is asked whether it should end for everybody.
    setTimeout(() => quietly(() => saying(/^(just leave the call|leave( call)?)$/i)?.click()), 400)
    setTimeout(() => say('ended', 'left'), 1200)
  }

  const control = (message) => {
    if (message.control === 'mute') {
      wantMuted = message.value === true
      told.mic = undefined
      askedAt.mic = 0
      settled.mic = null
      if (state === 'connected') settle()
    } else if (message.control === 'camera') {
      wantCamera = message.value === true
      told.camera = undefined
      askedAt.camera = 0
      settled.camera = null
      if (state === 'connected') settle()
    } else if (message.control === 'screen') {
      setScreen(message.value === true, message.audio === true)
    } else if (message.control === 'admit') {
      answering = { id: String(message.id), value: message.value === true, since: Date.now() }
      answer()
    } else if (message.control === 'leave') {
      leave()
    }
  }

  let begin = null
  /** Meet is not given a device before the host has said how the call is to begin. */
  const readyToJoin = new Promise((resolve) => (begin = resolve))

  port.listen((said) => {
    const message = quietly(() => JSON.parse(said))
    if (!message || over) return
    if (message.type === 'init' && !begun) {
      begun = { signedIn: message.signedIn === true, name: typeof message.name === 'string' ? message.name : '' }
      wantMuted = message.muted !== false
      wantCamera = message.video === true
      if (onMeet) quietly(connect)
      begin()
    } else if (message.type === 'signal') {
      signal(message.data).catch(() => {})
    } else if (message.type === 'control') {
      quietly(() => control(message))
    }
  })

  const clock = setInterval(() => quietly(look), 400)
  // Who speaks changes faster than the rest.
  const ear = setInterval(() => {
    if (over) clearInterval(ear)
    else if (state === 'connected') quietly(sayPeople)
  }, 200)

  post({ type: 'ready' })
})
