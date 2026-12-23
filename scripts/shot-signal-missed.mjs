#!/usr/bin/env node
/**
 * Photographs a Signal group message that did not reach everybody, before and after it is sent again to those it
 * missed, with made-up people in a scratch home (no Signal account, no shared daemon).
 *
 *   node scripts/shot-signal-missed.mjs <output directory>
 */
import fs from 'node:fs'
import path from 'node:path'
import { fakeIrc, launchApp, openIrcChannel, sleep } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
fs.mkdirSync(out, { recursive: true })
const irc = await fakeIrc({ people: ['alice'], onJoin: (c, _n, send) => send(`:alice!u@h PRIVMSG ${c} :hello there`) })
const { page, stop } = await launchApp({ env: { MOHO_UI_SHOTS: '1' }, args: process.env.MOHO_SHOT_ARGS?.split(' ') ?? [] })
const shot = async (name) => {
  const { data } = await page.call('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'))
  console.log('wrote', name)
}
try {
  await openIrcChannel(page, { port: irc.address().port, nick: 'checker', channels: ['#ui'], waitFor: 'hello there' })
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1100, height: 520, deviceScaleFactor: 1, mobile: false })
  await page.evaluate(`(() => {
    window.__asked = []
    window.__rpcFixture = { signalSendAgain: (p) => { window.__asked.push(p); return true } }
    const s = window.__mohoShots
    const st = s.state()
    const id = 'signal:00000000-0000-4000-8000-000000000001'
    const channel = st.buffers.find((b) => b.id.endsWith('|#ui'))
    const account = { ...st.accounts[0], id, service: 'signal', displayName: 'Sam Example', state: 'connected' }
    const group = { ...st.groups.find((g) => g.kind === 'account'), id: 'account:' + id, accountId: id, service: 'signal', name: 'Signal - Sam Example' }
    const buffer = { ...channel, id: id + '|climbing', accountId: id, name: 'Climbing', kind: 'channel', remoteId: 'g:' + '07'.repeat(32), groupId: group.id, category: 'Groups', position: 0, unread: 0, highlight: false, mentions: 0 }
    const at = Math.floor(Date.now() / 1000) - 60
    const row = (n, from, body, extra = {}) => ({ id: 'm' + n, bufferId: buffer.id, accountId: id, from, body, ts: at + n, kind: 'chat', isOwn: false, highlight: false, embeds: [], attachments: [], reactions: [], ...extra })
    window.__buffer = buffer.id
    s.patch({
      accounts: [...st.accounts, account], groups: [...st.groups, group], buffers: [...st.buffers, buffer], activeGroupId: group.id, activeBufferId: buffer.id,
      messagesByBuffer: { ...st.messagesByBuffer, [buffer.id]: [
        row(1, 'Ada Example', 'Are we still on for Saturday?'),
        row(2, 'Sam Example', 'Yes, ten at the wall', { isOwn: true, delivery: 'delivered' }),
        row(3, 'Signal', 'Not delivered to Bob Example (Signal asked for a pause: too many messages too quickly), Cy Example (that person is not on Signal any more)', { kind: 'system', id: 'line-1', components: [{ kind: 'button', customId: 'signal:sendagain', label: 'Send again to them', style: 'secondary', disabled: false, options: [], row: 0 }] })
      ] }
    })
  })()`)
  await sleep(1200)
  await shot('signal-missed.png')
  console.log('pressed:', await page.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Send again to them')); b && b.click(); return !!b })()`))
  await sleep(500)
  const asked = await page.evaluate(`JSON.stringify(window.__asked)`)
  console.log('asked:', asked)
  if (JSON.parse(asked)[0]?.messageId !== 'line-1') throw new Error('the button did not ask for the message to be sent again')
  // As the daemon says it went: the line's words, then its button gone.
  await page.evaluate(`(() => {
    const store = window.__mohoShots.store
    store.handleEvent({ event: 'messageUpdated', data: { bufferId: window.__buffer, id: 'line-1', body: 'Delivered to everyone, after it was sent again', edited: false, embeds: [] } })
    store.handleEvent({ event: 'messageComponents', data: { bufferId: window.__buffer, messageId: 'line-1', components: [] } })
  })()`)
  await sleep(500)
  await shot('signal-missed-sent-again.png')
} finally {
  await stop()
  irc.close()
}
