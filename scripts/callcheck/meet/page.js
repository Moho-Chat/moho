/**
 * A stand-in for Google Meet's page, for scripts/check-googlemeet.mjs. Nothing here is Google's.
 *
 * It has what `shared/meetpage.js` works by: a lobby with Meet's button labels, one connection for the call and a second
 * for a shared screen, three audio streams coming in and pictures beside them, and a `collections` channel of gzipped
 * protobuf in the shapes felipefdl/working's tests give. "Google" - the other end of those connections - lives in a frame,
 * whose own RTCPeerConnection the script leaves alone. What it hears and sees is written to the console.
 *
 * One thing a page cannot do is have a browser's receiver report contributing sources, which Meet's servers put in the
 * packets: `getContributingSources` is replaced to say what the packets would.
 */
/* global document, window, location, navigator, performance, RTCRtpReceiver, CompressionStream */
;(() => {
  const way = location.pathname.slice(1)
  const saw = { mic: 0, camera: null, screen: null, screenSize: 0, screenGiven: 0, micOn: true, cameraOn: true, presenting: false, left: false, admitted: [], refused: [] }
  const report = () => console.log(`FAKE ${JSON.stringify(saw)}`)

  // --- protobuf, as little of it as is needed
  const varint = (n) => {
    const out = []
    do {
      out.push((n % 128) | (n >= 128 ? 128 : 0))
      n = Math.floor(n / 128)
    } while (n > 0)
    return out
  }
  const num = (field, n) => [...varint(field * 8), ...varint(n)]
  const len = (field, bytes) => {
    const b = typeof bytes === 'string' ? [...new TextEncoder().encode(bytes)] : bytes
    return [...varint(field * 8 + 2), ...varint(b.length), ...b]
  }
  const pushed = (list, kind, item) => len(1, len(2, len(list, len(kind, item))))
  const gzip = async (bytes) => new Uint8Array(await new Response(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())

  const DEVICE = (n) => `spaces/fake/devices/${n}`
  const device = (n, name, state, { self, presents, parent } = {}) =>
    pushed(13, 1, len(2, [...len(1, DEVICE(n)), ...len(2, name), ...len(3, 'https://example.org/p.png'), ...num(4, state), ...(self ? len(7, 'a-uuid') : []), ...(parent ? len(21, DEVICE(parent)) : []), ...(presents ? num(25, 2) : [])]))
  const stream = (n, ssrc, video, off = false) =>
    pushed(3, 2, [...num(1, 1), ...num(2, video ? 2 : 1), ...len(4, String(ssrc)), ...len(6, DEVICE(n)), ...len(8, num(1, ssrc)), ...len(10, num(1, off ? 1 : 0))])
  const ended = (ssrc) => pushed(3, 3, [...num(3, ssrc), ...num(4, 1)])

  // --- "Google", with a browser's own connections
  const frame = document.createElement('iframe')
  document.documentElement.append(frame)
  const There = frame.contentWindow.RTCPeerConnection
  const sound = new AudioContext()
  const tone = (hz) => {
    const osc = sound.createOscillator()
    osc.frequency.value = hz
    const out = sound.createMediaStreamDestination()
    osc.connect(out)
    osc.start()
    return out.stream.getAudioTracks()[0]
  }
  const paint = (colour) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1280
    canvas.height = 720
    const g = canvas.getContext('2d')
    let n = 0
    setInterval(() => {
      g.fillStyle = colour
      g.fillRect(0, 0, 1280, 720)
      g.fillStyle = '#000'
      g.fillRect((n++ * 8) % 1200, 340, 40, 40)
    }, 33)
    return canvas.captureStream(30).getVideoTracks()[0]
  }
  const look = (track, into) => {
    const video = document.createElement('video')
    video.muted = true
    video.srcObject = new MediaStream([track])
    video.play().catch(() => {})
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 4
    const g = canvas.getContext('2d', { willReadFrequently: true })
    let last = 0
    setInterval(() => {
      const frames = video.getVideoPlaybackQuality().totalVideoFrames
      if (frames === last || !video.videoWidth) return into(null, 0)
      last = frames
      g.drawImage(video, 0, 0, 4, 4)
      into([...g.getImageData(0, 0, 1, 1).data.slice(0, 3)], video.videoWidth)
    }, 400)
  }
  const listen = (track, into) => {
    const pump = new Audio()
    pump.muted = true
    pump.srcObject = new MediaStream([track])
    pump.play().catch(() => {})
    const analyser = sound.createAnalyser()
    sound.createMediaStreamSource(new MediaStream([track])).connect(analyser)
    const data = new Float32Array(analyser.fftSize)
    setInterval(() => {
      analyser.getFloatTimeDomainData(data)
      into(Math.sqrt(data.reduce((a, b) => a + b * b, 0) / data.length))
    }, 200)
  }
  const ssrcs = (pc) => {
    const out = {}
    for (const section of pc.localDescription.sdp.split(/^m=/m).slice(1)) {
      const mid = section.match(/^a=mid:(\S+)/m)?.[1]
      const ssrc = section.match(/^a=ssrc:(\d+)/m)?.[1]
      if (mid && ssrc) out[mid] = Number(ssrc)
    }
    return out
  }
  const join = async (here, there) => {
    here.onicecandidate = (e) => e.candidate && there.addIceCandidate(e.candidate).catch(() => {})
    there.onicecandidate = (e) => e.candidate && here.addIceCandidate(e.candidate).catch(() => {})
    await here.setLocalDescription()
    await there.setRemoteDescription(here.localDescription)
  }

  const speaking = new Set()
  RTCRtpReceiver.prototype.getContributingSources = function () {
    return this.track.kind === 'audio' ? [...speaking].map((source) => ({ source, timestamp: performance.now(), audioLevel: 0.4 })) : []
  }

  const call = { channel: null, main: null, there: null, voices: { 2: 7002, 3: 7003 }, pictures: {} }
  const tell = async (...frames) => {
    for (const f of frames) call.channel.send(await gzip(f))
  }

  // --- the page
  const button = (label, icon, text, press) => {
    const b = document.createElement('button')
    if (label) b.setAttribute('aria-label', label)
    if (icon) {
      const i = document.createElement('i')
      i.className = 'google-symbols'
      i.textContent = icon
      b.append(i)
    }
    if (text) {
      const s = document.createElement('span')
      s.textContent = text
      b.append(s)
    }
    b.onclick = press
    return b
  }
  const body = () => document.body
  const page = (...nodes) => body().replaceChildren(...nodes)
  const line = (text) => {
    const p = document.createElement('p')
    p.textContent = text
    return p
  }
  let mine = null
  const toggles = () => {
    const mic = button(saw.micOn ? 'Turn off microphone' : 'Turn on microphone', saw.micOn ? 'mic' : 'mic_off', '', () => {
      saw.micOn = !saw.micOn
      mic.replaceWith(toggles()[0])
      report()
    })
    const camera = button(saw.cameraOn ? 'Turn off camera' : 'Turn on camera', saw.cameraOn ? 'videocam' : 'videocam_off', '', async () => {
      saw.cameraOn = !saw.cameraOn
      camera.replaceWith(toggles()[1])
      // As Meet does: the camera is opened anew each time, and given up when it is turned off.
      const section = call.main?.getSenders().find((s) => s.camera)
      if (section) await section.replaceTrack(saw.cameraOn ? (await navigator.mediaDevices.getUserMedia({ video: true })).getVideoTracks()[0] : null)
      report()
    })
    return [mic, camera]
  }
  const leave = () => {
    saw.left = true
    call.main?.close()
    call.share?.close()
    page(line('You left the meeting'))
    report()
  }

  const inCall = () => {
    const tile = document.createElement('div')
    tile.setAttribute('data-participant-id', DEVICE(1))
    tile.append(line('Alex Morgan'))
    const present = button('Share screen', 'computer_arrow_up', '', async () => {
      const got = await navigator.mediaDevices.getDisplayMedia({ video: true }).catch(() => null)
      if (!got) return
      const track = got.getVideoTracks()[0]
      look(track.clone(), (_c, w) => (saw.screenGiven = w))
      const here = new RTCPeerConnection()
      const there = new There()
      call.share = here
      there.ontrack = (e) => look(e.track, (c, w) => ((saw.screen = c), (saw.screenSize = w)))
      here.addTrack(track, got)
      const joined = join(here, there)
      await joined
      await there.setLocalDescription()
      await here.setRemoteDescription(there.localDescription)
      saw.presenting = true
      const stop = button('', '', 'Stop presenting', () => call.stopShare(true))
      body().append(stop)
      call.stopShare = (byPage) => {
        if (!saw.presenting) return
        saw.presenting = false
        if (byPage) track.stop()
        stop.remove()
        here.close()
        report()
      }
      track.onended = () => call.stopShare(false)
      report()
    })
    page(tile, ...toggles(), present, button('Leave call', 'call_end', '', leave))
  }

  const enter = async () => {
    const here = (call.main = new RTCPeerConnection())
    const there = (call.there = new There())
    call.channel = null
    const channel = here.createDataChannel('collections')
    channel.binaryType = 'arraybuffer'
    here.ontrack = (e) => {
      if (e.track.kind !== 'audio') return
      const player = new Audio()
      player.srcObject = new MediaStream([e.track])
      player.play().catch(() => {})
    }
    here.addTrack(mine.getAudioTracks()[0], mine)
    here.addTransceiver('audio', { direction: 'recvonly' })
    here.addTransceiver('audio', { direction: 'recvonly' })
    const camera = here.addTransceiver('video', { direction: 'sendonly' })
    camera.sender.camera = true
    await camera.sender.replaceTrack(saw.cameraOn ? mine.getVideoTracks()[0] : null)
    for (let i = 0; i < 3; i++) here.addTransceiver('video', { direction: 'recvonly' })
    there.ontrack = (e) => (e.track.kind === 'audio' ? listen(e.track, (v) => (saw.mic = v)) : look(e.track, (c) => (saw.camera = c)))
    const open = new Promise((resolve) => (there.ondatachannel = (e) => ((call.channel = e.channel), (e.channel.onopen = resolve))))
    await join(here, there)
    const sections = there.getTransceivers()
    for (const [i, hz] of [[0, 440], [1, 660], [2, 880]]) {
      sections[i].direction = i === 0 ? 'sendrecv' : 'sendonly'
      await sections[i].sender.replaceTrack(tone(hz))
    }
    for (const t of sections.slice(4)) t.direction = 'sendonly'
    call.sections = sections.slice(4)
    await there.setLocalDescription()
    await here.setRemoteDescription(there.localDescription)
    await open
    call.ssrcs = ssrcs(there)
    await tell(device(1, 'Alex Morgan', 1, { self: true }), device(2, 'Riley Brooks', 1), device(3, 'Jordan Park', 1), stream(2, call.voices[2], false), stream(3, call.voices[3], false, true))
    inCall()
    report()
  }

  const lobby = async () => {
    mine = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
    page(
      line('Ready to join?'),
      ...toggles(),
      button('', '', way.startsWith('ask') ? 'Ask to join' : 'Join now', () => {
        saw.joinedWith = { mic: saw.micOn, camera: saw.cameraOn }
        if (!way.startsWith('ask')) return void enter()
        // Meet's waiting room has the call's buttons too, the red one among them.
        page(line('Asking to be let in...'), ...toggles(), button('Leave call', 'call_end', '', leave))
      })
    )
  }

  window.fake = {
    letIn: enter,
    deny: () => page(line('Someone in the call denied your request to join'), button('', '', 'Return to home screen', () => {})),
    async picture(n, on) {
      const at = Object.keys(call.pictures).length
      if (on) {
        const section = call.sections[at]
        await section.sender.replaceTrack(paint(n === 2 ? '#0000ff' : '#ff8000'))
        call.pictures[n] = { section, ssrc: call.ssrcs[section.mid] }
        await tell(stream(n, call.pictures[n].ssrc, true))
      } else {
        const { section, ssrc } = call.pictures[n]
        delete call.pictures[n]
        await section.sender.replaceTrack(null)
        await tell(ended(ssrc))
      }
    },
    async screen(n) {
      const section = call.sections[2]
      await section.sender.replaceTrack(paint('#a000ff'))
      await tell(device(9, 'Jordan Park', 1, { presents: true, parent: n }), stream(9, call.ssrcs[section.mid], true))
    },
    speak: (n, on) => (on ? speaking.add(call.voices[n]) : speaking.delete(call.voices[n])),
    mutes: (n, off) => tell(stream(n, call.voices[n], false, off)),
    goes: (n) => tell(device(n, '', 6)),
    async knock(n, name) {
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      const answer = (yes) => () => {
        ;(yes ? saw.admitted : saw.refused).push(name)
        dialog.remove()
        void tell(device(n, name, yes ? 1 : 4))
        report()
      }
      dialog.append(line(`${name} wants to join this call`), button('', '', 'Deny entry', answer(false)), button('', '', 'Admit', answer(true)))
      body().append(dialog)
      await tell(device(n, name, 3))
    },
    mutedByHost: () => document.querySelector('button[aria-label="Turn off microphone"]').click(),
    takesOver: () => call.stopShare(true),
    ends: () => {
      call.main.close()
      page(line('The meeting has ended'))
    }
  }

  setInterval(report, 300)
  if (way.startsWith('gone')) page(line('Check your meeting code'), line('Make sure you entered the correct meeting code in the URL'))
  else if (way.startsWith('strange')) page(line('Something quite new'))
  else if (way.startsWith('guest')) {
    const name = document.createElement('input')
    name.type = 'text'
    name.placeholder = 'Your name'
    name.oninput = () => (saw.guest = name.value)
    page(name, button('', '', 'Ask to join', () => page(line(`Asking to be let in`), button('Leave call', 'call_end', '', leave))))
  } else void lobby()
})()
