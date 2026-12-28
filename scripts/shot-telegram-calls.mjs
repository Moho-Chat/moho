#!/usr/bin/env node
/**
 * Photographs Telegram's calls (issue 26) with invented people, in a scratch home: a call ringing, a voice call with
 * its four emoji, a video call, a group's video chat with a shared screen, and calls in a conversation's history.
 * Nothing is contacted and no microphone or camera is opened: the pictures of people are drawn here.
 *
 * Needs `npx electron-vite build` first. It has no window at all, so there is nothing to see or hear while it runs.
 *
 *   node scripts/shot-telegram-calls.mjs <output directory>
 */
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, sleep } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
fs.mkdirSync(out, { recursive: true })
const { page, stop } = await launchApp({
  env: { MOHO_UI_SHOTS: '1' },
  args: ['--ozone-platform=headless', '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required']
})
const ev = (code) => page.evaluate(code)
const shot = async (name) => {
  const { data } = await page.call('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'))
  console.log('wrote', name)
}
try {
  await sleep(2000)
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await ev(`(() => {
    const s = window.__mohoShots.store
    const id = 'telegram:1000'
    const now = Math.floor(Date.now() / 1000)
    window.__rpcFixture = { telegramCall: () => ({ available: true, video: true, private: false }), telegramVoice: () => ({ active: true }) }
    const account = { id, service: 'telegram', displayName: 'Sam', nick: 'Sam', host: '', port: 0, state: 'connected', hasPassword: false }
    const group = { id: 'account:' + id, accountId: id, service: 'telegram', kind: 'account', name: 'Telegram - Sam', position: 0 }
    const buffer = (bid, name, kind, remoteId, category) => ({ id: id + '|' + bid, accountId: id, name, kind, remoteId, groupId: group.id, category, position: 0, unread: 0, highlight: false, mentions: 0, lastActivityTs: now })
    const buffers = [buffer('ada', 'Ada Lovelace', 'dm', '11', 'Direct Messages'), buffer('grace', 'Grace Hopper', 'dm', '12', 'Direct Messages'), buffer('lunch', 'Lunch Club', 'channel', '-1001234', 'Groups')]
    const ada = buffers[0].id
    let n = 0
    const m = (from, body, ago, extra = {}) => ({ id: 'm' + ++n, bufferId: ada, from, body, ts: now - ago, kind: 'chat', isAction: false, isHighlight: false, isOwn: from === 'Sam', edited: false, ...extra })
    // As call_line in the daemon's messages.rs writes them.
    const call = (from, title, description, icon, target, ago) => m(from, title + (description ? ', ' + description : ''), ago, { embeds: [{ kind: 'call', title, description, icon, target }] })
    const messages = [
      m('Ada Lovelace', 'Are you free to go over the notes?', 9000),
      call('Ada Lovelace', 'Missed voice call', undefined, 'phone_missed', 'voice', 8400),
      m('Sam', 'Sorry, was on the train. Calling now', 7800),
      call('Sam', 'Outgoing voice call', '12 minutes 4 seconds', 'call_made', 'voice', 7000),
      call('Ada Lovelace', 'Incoming video call', '3 minutes 20 seconds', 'call_received', 'video', 4000),
      call('Sam', 'Outgoing video call, declined', undefined, 'call_end', 'video', 900),
      m('Ada Lovelace', 'In a meeting, ten minutes', 860)
    ]
    s.set({ accounts: [account], groups: [group], buffers, messagesByBuffer: { [ada]: messages, [buffers[2].id]: [] }, activeBufferId: ada })
    s.selectGroup(group.id)
    s.set({ activeBufferId: ada })

    // Somebody at their camera: a room, shoulders and a head, moving a little so the stream has frames.
    const moving = (draw) => {
      const c = document.createElement('canvas')
      c.width = 1280
      c.height = 720
      const g = c.getContext('2d')
      let t = 0
      const frame = () => draw(g, (t += 0.1))
      frame()
      setInterval(frame, 100)
      return c.captureStream(10)
    }
    window.__person = (wall, shirt, skin, hair) => moving((g, t) => {
      const y = Math.sin(t) * 4
      g.fillStyle = wall
      g.fillRect(0, 0, 1280, 720)
      g.fillStyle = 'rgba(255,255,255,.18)'
      g.fillRect(90, 70, 260, 330)
      g.fillStyle = 'rgba(0,0,0,.18)'
      g.fillRect(900, 200, 300, 18)
      for (let i = 0; i < 9; i++) g.fillRect(915 + i * 30, 110 + (i % 3) * 14, 22, 90 - (i % 3) * 14)
      g.fillStyle = shirt
      g.beginPath(); g.ellipse(640, 740 + y, 330, 250, 0, 0, 7); g.fill()
      g.fillStyle = skin
      g.fillRect(590, 440 + y, 100, 90)
      g.fillStyle = hair
      g.beginPath(); g.ellipse(640, 300 + y, 158, 180, 0, 0, 7); g.fill()
      g.fillStyle = skin
      g.beginPath(); g.ellipse(640, 335 + y, 122, 150, 0, 0, 7); g.fill()
      g.fillStyle = '#222'
      for (const x of [595, 685]) { g.beginPath(); g.arc(x, 320 + y, 9, 0, 7); g.fill() }
      g.lineWidth = 7
      g.strokeStyle = '#8a3b3b'
      g.beginPath(); g.arc(640, 385 + y, 38, 0.3, 2.84); g.stroke()
    })
    window.__screen = () => moving((g) => {
      g.fillStyle = '#f7f7f4'
      g.fillRect(0, 0, 1280, 720)
      g.fillStyle = '#2b5d8a'
      g.fillRect(0, 0, 1280, 64)
      g.fillStyle = '#fff'
      g.font = '30px sans-serif'
      g.fillText('Where to eat - votes', 32, 43)
      g.font = '28px sans-serif'
      ;[['Noodle bar', 9], ['The bakery', 6], ['Curry house', 4], ['Sandwiches', 2]].forEach(([name, votes], i) => {
        g.fillStyle = '#333'
        g.fillText(name, 60, 170 + i * 130)
        g.fillStyle = '#4a90c2'
        g.fillRect(300, 130 + i * 130, votes * 90, 60)
        g.fillStyle = '#333'
        g.fillText(String(votes), 320 + votes * 90, 170 + i * 130)
      })
    })
    window.__info = (more) => ({ id: '900', userId: '11', name: 'Ada Lovelace', avatarUrl: null, bufferId: ada, outgoing: false, video: false, state: 'incoming', emojis: [], p2p: false, iceServers: [], connectedAt: null, reason: null, words: '', duration: 0, needsRating: false, ...more })
    // A call this window holds, by the way every call takes; only its media is stood in for.
    window.__hold = (info, video, theirs, ours) => {
      s.holdTelegramCall(id, { ...info, state: 'ringing' }, video)
      const call = s.stoatCall.sfu
      call.start = async () => {}
      s.telegramCallIs(id, { ...info, state: 'active', emojis: ['🐢', '🚀', '🍉', '🎻'], connectedAt: now })
      s.stoatCall.people = [{ key: '11', userId: '11', stream: theirs ?? new MediaStream(), hasVideo: !!theirs, speaking: true, muted: false }]
      Object.defineProperty(call, 'local', { value: ours ?? null, configurable: true })
      s.set({ activeCall: { ...s.state.activeCall, phase: 'connected', cameraOn: !!ours } })
    }
    window.__tg = { id, buffers, now }
  })()`)
  await sleep(1200)
  await shot('telegram-call-history.png')

  await ev(`window.__mohoShots.store.telegramCallEvent({ accountId: 'telegram:1000', kind: 'state', call: window.__info({ video: true }) })`)
  await sleep(700)
  await shot('telegram-call-ringing.png')
  await ev(`window.__mohoShots.store.forgetTelegramCall('telegram:1000')`)

  await ev(`window.__hold(window.__info({ id: '901', outgoing: true }), false)`)
  await sleep(1200)
  await shot('telegram-call-voice.png')
  await ev(`window.__mohoShots.store.hangUpMatrixCall()`)
  await sleep(300)

  await ev(`window.__hold(window.__info({ id: '902', outgoing: true, video: true }), true, window.__person('#6d8b74', '#b5533c', '#e0ac85', '#4a2f1d'), window.__person('#51607a', '#3a6ea5', '#c68863', '#1f1a17'))`)
  await sleep(1800)
  await shot('telegram-call-video.png')
  await ev(`window.__mohoShots.store.hangUpMatrixCall()`)
  await sleep(300)

  // The group's video chat: the voice chat's own object, told who is there and what their pictures are.
  await ev(`(() => {
    const s = window.__mohoShots.store
    const { id, buffers } = window.__tg
    const v = s.telegramVoice
    s.set({ activeBufferId: buffers[2].id, telegramVoiceCalls: { [buffers[2].id]: true } })
    v.target = { accountId: id, bufferId: buffers[2].id, call: '1:2', name: 'Friday chat' }
    v.phase = 'connected'
    const person = (id, name, more = {}) => ({ id, name, self: false, muted: true, canSelfUnmute: true, left: false, source: Number(id), videoJoined: true, ...more })
    const people = [
      person('11', 'Ada Lovelace', { muted: false, presentation: { endpoint: 's', sourceGroups: [] } }),
      person('12', 'Grace Hopper', { video: { endpoint: 'g', sourceGroups: [] } }),
      person('13', 'Alan Turing', { muted: false, video: { endpoint: 'a', sourceGroups: [] } }),
      person('14', 'Mary Jackson', { video: { endpoint: 'm', sourceGroups: [] } }),
      person('15', 'Katherine Johnson')
    ]
    v.people = new Map(people.map((p) => [p.id, p]))
    v.speakers = new Set(['11'])
    const section = (mid, userId, screen) => ({ mid, userId, video: true, screen, endpoint: mid, groups: [] })
    v.conference = { sections: [section('4', '11', true), section('5', '12', false), section('6', '13', false), section('7', '14', false)] }
    v.pictures = new Map([
      ['4', window.__screen()],
      ['5', window.__person('#7a5c61', '#46617a', '#e8bd9b', '#7d7d80')],
      ['6', window.__person('#5b6d5b', '#57504a', '#e3b18f', '#3b2a20')],
      ['7', window.__person('#6b6385', '#a87c2c', '#8a5a3c', '#19120e')]
    ].map(([mid, stream]) => [mid, stream.getVideoTracks()[0]]))
    s.syncTelegramVoice()
  })()`)
  await sleep(1800)
  await shot('telegram-group-video.png')
} finally {
  await stop()
}
