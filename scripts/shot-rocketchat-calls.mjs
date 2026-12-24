#!/usr/bin/env node
/**
 * Photographs Rocket.Chat's calls (issue 365) with invented people, in a scratch home: a conversation's call buttons,
 * a call going out, a call ringing, and calls in a room's history. Nothing is contacted.
 *
 * Needs `npx electron-vite build` first. It has no window at all, so there is nothing to see or hear while it runs.
 *
 *   node scripts/shot-rocketchat-calls.mjs <output directory>
 */
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, sleep } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
fs.mkdirSync(out, { recursive: true })
const { page, stop } = await launchApp({ env: { MOHO_UI_SHOTS: '1' }, args: ['--ozone-platform=headless', '--mute-audio'] })
const ev = (code) => page.evaluate(code)
const shot = async (name) => {
  const { data } = await page.call('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'))
  console.log('wrote', name)
}
try {
  await sleep(2000)
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
  await ev(`(() => {
    const s = window.__mohoShots.store
    const id = 'rocketchat:1000'
    const now = Math.floor(Date.now() / 1000)
    window.__rpcFixture = {
      rocketchatVideoConfCapabilities: () => ({ providerName: 'jitsi', name: 'Jitsi', capabilities: { mic: true, cam: true, title: true }, canStart: true, calling: null }),
      rocketchatVideoConfInfo: () => ({})
    }
    const account = { id, service: 'rocketchat', displayName: 'Sam', nick: 'Sam', host: '', port: 0, state: 'connected', hasPassword: false }
    const group = { id: 'account:' + id, accountId: id, service: 'rocketchat', kind: 'account', name: 'Example Works', position: 0 }
    const buffer = (bid, name, kind, category) => ({ id: id + '|' + bid, accountId: id, name, kind, remoteId: bid, groupId: group.id, category, position: 0, unread: 0, highlight: false, mentions: 0, lastActivityTs: now })
    const buffers = [buffer('plans', 'planning', 'channel', 'Channels'), buffer('ada', 'Ada Lovelace', 'dm', 'Direct Messages'), buffer('grace', 'Grace Hopper', 'dm', 'Direct Messages')]
    let n = 0
    const m = (at, from, body, ago, extra = {}) => ({ id: 'm' + ++n, bufferId: buffers[at].id, from, body, ts: now - ago, kind: 'chat', isAction: false, isHighlight: false, isOwn: from === 'Sam', edited: false, ...extra })
    // As card() in the daemon's rocketchat/calls.rs writes them.
    const call = (at, from, ago, embed) => m(at, from, 'A video call was started', ago, { embeds: [{ kind: 'call', target: 'c' + n, ...embed }] })
    const over = { title: 'Call ended', icon: 'call_end' }
    const messages = [
      m(0, 'Grace Hopper', 'Shall we go through the list together?', 9000),
      call(0, 'Grace Hopper', 8900, { ...over, description: 'Grace Hopper, Ada Lovelace and Sam joined' }),
      m(0, 'Ada Lovelace', 'Notes are in the usual place. Same again after lunch', 5000),
      call(0, 'Ada Lovelace', 60, { title: 'Call going on', icon: 'videocam', description: 'Ada Lovelace and Grace Hopper joined', cta: { label: 'Join' } })
    ]
    const direct = [
      m(1, 'Ada Lovelace', 'Are you free to go over the notes?', 4000),
      call(1, 'Ada Lovelace', 3900, { title: 'Call ended', description: 'Nobody answered', icon: 'phone_missed', cta: { label: 'Call back' } }),
      m(1, 'Sam', 'Sorry, was on the train. Calling now', 100)
    ]
    s.set({ accounts: [account], groups: [group], buffers, messagesByBuffer: { [buffers[0].id]: messages, [buffers[1].id]: direct, [buffers[2].id]: [] } })
    s.selectGroup(group.id)
    s.set({ activeBufferId: buffers[0].id })
    window.__rc = { id, buffers }
  })()`)
  await sleep(1200)
  await shot('moho1-rocketchat-room-call.png')

  await ev(`(() => { const s = window.__mohoShots.store; const { id, buffers } = window.__rc
    s.set({ activeBufferId: buffers[1].id })
    s.rocketchatCalls.told({ accountId: id, bufferId: buffers[1].id, callId: 'c90', state: 'calling' }) })()`)
  await sleep(800)
  await shot('moho1-rocketchat-calling.png')

  await ev(`(() => { const s = window.__mohoShots.store; const { id, buffers } = window.__rc
    s.set({ rocketchatCalling: {}, activeBufferId: buffers[0].id, incomingCalls: [{ accountId: id, bufferId: buffers[2].id, channelId: 'grace', ringing: true, callId: 'c91', video: true }] }) })()`)
  await sleep(800)
  await shot('moho1-rocketchat-ringing.png')
} finally {
  await stop()
}
