#!/usr/bin/env node
/**
 * Photographs Google Chat's calls and space settings (issue 30) with made-up people, in a scratch home and a window that
 * is never shown: no Google account, no call, no camera. The faces are drawn on canvases here.
 *
 *   npx electron-vite build && node scripts/shot-googlechat-calls.mjs <output directory>
 */
import fs from 'node:fs'
import path from 'node:path'
import { fakeIrc, launchApp, openIrcChannel, root, sleep } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
fs.mkdirSync(out, { recursive: true })
const irc = await fakeIrc({ people: ['alice'], onJoin: (c, _n, send) => send(`:alice!u@h PRIVMSG ${c} :hello there`) })
const { page, stop } = await launchApp({
  env: { MOHO_UI_SHOTS: '1', NODE_OPTIONS: `--require ${path.join(root, 'scripts/lib/hidden-window.cjs')}` },
  args: ['--mute-audio', '--ozone-platform=x11']
})
const shot = async (name) => {
  const { data } = await page.call('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'))
  console.log('wrote', name)
}
const clickTitle = (title) => page.evaluate(`(() => { const b = [...document.querySelectorAll('button[title]')].find((x) => x.title.startsWith(${JSON.stringify(title)})); b && b.click(); return !!b })()`)
try {
  await openIrcChannel(page, { port: irc.address().port, nick: 'checker', channels: ['#ui'], waitFor: 'hello there' })
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await page.evaluate(`(() => {
    const now = Math.floor(Date.now() / 1000)
    window.__rpcFixture = { googlechat: (p) => p.action !== 'spaceSettings' ? {} : {
      isSpace: true, name: 'Harbour Launch', emoji: '⛵', description: 'Everything for the harbour launch in May', guidelines: 'Decisions go in a thread of their own.', historyOn: true, manager: false,
      permissions: [
        { label: 'Post messages', managers: true, members: true }, { label: 'Reply to messages', managers: true, members: true },
        { label: 'Mention everyone with @all', managers: true, members: false }, { label: 'Add and remove people', managers: true, members: false },
        { label: 'Change the space\\'s name, picture and details', managers: true, members: false }, { label: 'Turn history on and off', managers: true, members: false }] } }
    const s = window.__mohoShots
    const st = s.state()
    const ircAccount = st.accounts[0]
    const ircGroup = st.groups.find((g) => g.kind === 'account')
    const channel = st.buffers.find((b) => b.id.endsWith('|#ui'))
    const like = st.messagesByBuffer[channel.id].find((m) => m.from === 'alice')
    const id = 'googlechat:1000'
    const account = { ...ircAccount, id, service: 'googlechat', displayName: 'Robin Vale', currentNick: 'Robin Vale', state: 'connected', useTor: false }
    const group = { ...ircGroup, id: 'account:' + id, accountId: id, service: 'googlechat', name: 'Google Chat - Robin Vale' }
    const buffer = (bid, name, kind, category) => ({ ...channel, id: id + '|' + bid, accountId: id, name, kind, remoteId: (kind === 'dm' ? 'dm/' : 'space/') + bid, groupId: group.id, category, position: 0, unread: 0, highlight: false, mentions: 0, topic: '' })
    const space = buffer('harbour', 'Harbour Launch', 'channel', 'Spaces')
    const dm = buffer('juno', 'Juno Park', 'dm', 'Direct Messages')
    const said = (b, n, from, body, more = {}) => ({ ...like, id: 'm' + b.id + n, bufferId: b.id, from, nick: from, body, timestamp: now - 600 + n * 60, ...more })
    const meet = { kind: 'meet', title: 'Google Meet', provider: 'Google Meet', url: 'https://meet.google.com/abc-defg-hij', cta: { label: 'Join', url: 'https://meet.google.com/abc-defg-hij' } }
    window.__gc = { space, dm }
    s.patch({ accounts: [...st.accounts, account], groups: [...st.groups, group], buffers: [...st.buffers, space, dm], activeGroupId: group.id, activeBufferId: space.id,
      loadedBuffers: { ...st.loadedBuffers, [space.id]: true, [dm.id]: true },
      messagesByBuffer: { ...st.messagesByBuffer,
        [space.id]: [said(space, 1, 'Juno Park', 'The berth plan is ready to look at'), said(space, 2, 'Theo Marsh', 'Shall we go through it now?'), said(space, 3, 'Juno Park', '', { embeds: [meet] })],
        [dm.id]: [said(dm, 1, 'Juno Park', 'Have you a minute for the harbour drawings?')] },
      googleChatHuddles: { [space.id]: { bufferId: space.id, messageId: 'm3', meetingUrl: meet.url, meetingCode: 'abc-defg-hij', starterId: '2', starterName: 'Juno Park', participants: [], startedAt: now - 60, active: true, kind: 'huddle', stated: true } } })

    // A face, or a drawing being shown, moving a little so that a video element has frames.
    const canvas = (w, h, draw) => {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
      const x = c.getContext('2d')
      let t = 0
      const paint = () => { draw(x, w, h, t++) }
      paint(); setInterval(paint, 100)
      return c.captureStream(10)
    }
    const face = (wall, skin, hair, shirt) => canvas(640, 360, (x, w, h, t) => {
      x.fillStyle = wall; x.fillRect(0, 0, w, h)
      x.fillStyle = 'rgba(255,255,255,.14)'; x.fillRect(40, 40, 130, 170); x.fillRect(480, 70, 110, 120)
      const y = Math.sin(t / 8) * 2
      const dot = (cx, cy, rx, ry, c) => { x.fillStyle = c; x.beginPath(); x.ellipse(cx, cy + y, rx, ry, 0, 0, 7); x.fill() }
      dot(320, 390, 170, 130, shirt); dot(320, 160, 88, 100, hair); dot(320, 180, 70, 84, skin)
      dot(295, 172, 6, 8, '#222'); dot(345, 172, 6, 8, '#222')
      x.strokeStyle = '#222'; x.lineWidth = 4; x.beginPath(); x.arc(320, 200 + y, 22, 0.3, 2.8); x.stroke()
    })
    const plan = () => canvas(1280, 720, (x, w, h) => {
      x.fillStyle = '#f7f9fb'; x.fillRect(0, 0, w, h)
      x.fillStyle = '#22384d'; x.font = 'bold 44px sans-serif'; x.fillText('Harbour berth plan', 60, 90)
      x.fillStyle = '#9fc6dd'; x.fillRect(60, 130, 1160, 520)
      x.fillStyle = '#c9b48c'; for (let i = 0; i < 6; i++) x.fillRect(120 + i * 185, 130, 34, 330)
      x.fillStyle = '#fff'; for (let i = 0; i < 5; i++) { x.beginPath(); x.ellipse(228 + i * 185, 300, 42, 110, 0, 0, 7); x.fill() }
      x.fillStyle = '#22384d'; x.font = '26px sans-serif'; for (let i = 0; i < 5; i++) x.fillText('B' + (i + 1), 214 + i * 185, 310)
    })
    const quiet = () => new MediaStream()
    window.__call = (buffer, people, local, more) => {
      s.store.stoatCall = { bufferId: buffer.id, people, local, sfu: { local, leave: async () => {} } }
      s.patch({ activeBufferId: buffer.id, stoatVoice: { [buffer.id]: people.map((p) => ({ userId: p.userId, name: p.name })) },
        activeCall: { accountId: id, bufferId: buffer.id, phase: 'connected', video: true, muted: false, sharingScreen: false, cameraOn: true, onServer: true, ...more } })
    }
    const own = face('#3f5c74', '#e0b18f', '#5a3520', '#d8dde2')
    window.__spaceCall = () => window.__call(space, [
      { key: 'juno#screen', userId: 'juno#screen', name: 'Juno Park (screen)', stream: plan(), hasVideo: true, speaking: false },
      { key: 'juno', userId: 'juno', name: 'Juno Park', stream: face('#6b7f5e', '#c98f6b', '#1f1a17', '#e2a03f'), hasVideo: true, speaking: true, muted: false },
      { key: 'theo', userId: 'theo', name: 'Theo Marsh', stream: face('#7a5b6e', '#f0c9a8', '#a5642a', '#2f6f73'), hasVideo: true, speaking: false, muted: true },
      { key: 'ines', userId: 'ines', name: 'Ines Holt', stream: quiet(), hasVideo: false, speaking: false, muted: true }
    ], own, { knocks: [{ id: 'k1', name: 'Marlow Finch' }] })
    window.__videoCall = () => window.__call(dm, [
      { key: 'juno', userId: 'juno', name: 'Juno Park', stream: face('#6b7f5e', '#c98f6b', '#1f1a17', '#e2a03f'), hasVideo: true, speaking: true, muted: false }], own)
  })()`)
  await sleep(1200)
  await shot('googlechat-space-huddle-bar.png')

  await page.evaluate(`window.__mohoShots.patch({ activeBufferId: window.__gc.space.id })`)
  console.log('settings:', await clickTitle('Space settings'))
  await sleep(700)
  await page.evaluate(`document.querySelector('.room-settings-body')?.scrollTo(0, 9999)`)
  await sleep(200)
  await shot('googlechat-space-settings.png')
  await page.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await sleep(300)

  await page.evaluate(`window.__mohoShots.patch({ incomingCalls: [{ accountId: 'googlechat:1000', bufferId: window.__gc.dm.id, channelId: 'dm/juno', ringing: true }] })`)
  await sleep(700)
  await shot('googlechat-ringing.png')
  await page.evaluate(`window.__mohoShots.patch({ incomingCalls: [] })`)

  await page.evaluate(`window.__spaceCall()`)
  await sleep(1500)
  await shot('googlechat-space-call.png')

  await page.evaluate(`window.__videoCall()`)
  await sleep(1500)
  await shot('googlechat-video-call.png')
} finally {
  await stop()
  irc.close()
}
