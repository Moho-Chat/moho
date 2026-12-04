#!/usr/bin/env node
/**
 * Slack Connect between two workspaces the live moho is signed in to: a channel of one is shared with somebody in the other,
 * accepted from the Invitations tile (Slack asks only the first time two people share one), written in from both sides, and
 * gone from the list when it stops being shared.
 *
 *   HOST=<team id> GUEST=<user id> CHANNEL=<the host's channel> node scripts/probe-slack-connect.mjs <output directory>
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, sleep } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
fs.mkdirSync(out, { recursive: true })
const results = []
const check = (what, ok, detail = '') => {
  results.push(!!ok)
  console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : detail)
}
const until = async (fn, ms = 40000) => {
  const t = Date.now()
  while (Date.now() - t < ms) {
    try {
      const v = await fn()
      if (v) return v
    } catch {
      /* not yet */
    }
    await sleep(400)
  }
  return null
}
const kept = fs
  .readFileSync(path.join(os.homedir(), '.config/nobilis/accounts.toml'), 'utf8')
  .split(/^\[\[slack_account\]\]$/m)
  .slice(1)
  .map((b) => Object.fromEntries([...b.split(/^\[\[/m)[0].matchAll(/^(\w+) = "((?:[^"\\]|\\.)*)"$/gm)].map((m) => [m[1], m[2]])))
const host = kept.find((a) => a.team_id === process.env.HOST)
const guest = kept.find((a) => a.user_id === process.env.GUEST)
const slack = async (a, method, args = {}) => (await fetch(`${a.url}/api/${method}`, { method: 'POST', body: new URLSearchParams({ token: a.token, ...args }), headers: { Cookie: a.cookie } })).json()
const app = await launchApp({ env: { MOHO_UI_SHOTS: '1' } })
const ev = (code) => Promise.race([app.page.evaluate(code), sleep(20000).then(() => Promise.reject(new Error(`no answer: ${code.slice(0, 80)}`)))])
const rpc = (method, params = {}) => ev(`window.moho.rpc(${JSON.stringify(method)}, ${JSON.stringify(params)})`)
const shot = async (n) => {
  await sleep(1500)
  fs.writeFileSync(path.join(out, n), Buffer.from((await app.page.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
}
const add = (a) => rpc('addSlackAccount', { token: a.token, cookie: a.cookie, url: a.url })
const press = (words) => ev(`(() => { const b = [...document.querySelectorAll('button')].filter((x) => x.offsetParent && x.innerText.trim().split('\\n').pop().trim() === ${JSON.stringify(words)}).pop(); b?.click(); return !!b })()`)
const tile = () => ev(`(() => { const t = [...document.querySelectorAll('.rail-tile')].find((x) => /^Invitation/.test(x.title || x.getAttribute('aria-label') || '')); t?.click(); return !!t })()`)
try {
  await sleep(2500)
  await app.page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await add(guest)
  const id = `slack:${guest.team_id}:${guest.user_id}`
  const shared = process.env.CHANNEL
  const asked = await slack(host, 'conversations.inviteShared', { channel: shared, user_ids: JSON.stringify([guest.user_id]), external_limited: 'false' })
  check('invited', asked.ok, asked.error)
  if (await until(tile, 10000)) {
    await until(() => ev(`document.body.innerText.includes('shares this channel')`))
    await shot('slack-connect-invitation.png')
    check('accepted', await press('Accept'))
  } else console.log('       Slack accepted it by itself: these two people have shared a channel before')
  const b = await until(async () => (await rpc('listBuffers')).find((x) => x.accountId === id && x.remoteId === shared))
  check('the channel is in the list, marked shared', b?.nameIcon === 'share', JSON.stringify([b, await ev('window.__mohoShots.state().toasts')]))
  await ev(`window.__mohoShots.store.selectBuffer(${JSON.stringify(b.id)})`)
  await sleep(2000)
  const hello = await slack(host, 'chat.postMessage', { channel: shared, text: 'Hello from the other workspace' })
  check('a message from the other workspace is heard', await until(() => ev(`document.body.innerText.includes('Hello from the other workspace')`)), hello.error)
  await rpc('sendMessage', { bufferId: b.id, body: 'And back from moho' })
  check('and one from here arrives there', await until(async () => (await slack(host, 'conversations.history', { channel: shared, limit: '3' })).messages?.some((m) => m.text === 'And back from moho')))
  await shot('slack-connect-channel.png')
  check('who added them is named', !(await ev(`/added by U[A-Z0-9]{8,}/.test(document.body.innerText)`)))
  await slack(host, 'conversations.disconnectShared', { channel: shared, leaving_team_ids: guest.team_id })
  check('no longer shared, it leaves the list', await until(async () => !(await rpc('listBuffers')).some((x) => x.accountId === id && x.remoteId === shared)))
} catch (e) {
  console.log('probe stopped:', e.stack)
  results.push(false)
} finally {
  await app.stop()
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'ALL OK')
process.exit(failed ? 1 : 0)
