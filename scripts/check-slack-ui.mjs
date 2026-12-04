#!/usr/bin/env node
/**
 * Pictures of Slack in the window, against a real workspace: the sign-in form, a channel filed under the workspace with
 * mrkdwn, an app's Block Kit card and a file, the member list, a thread open beside the channel, a direct message, and
 * the join page.
 *
 * A scratch window and daemon (never the live one), signed in as the first account with the session the live moho
 * already keeps for it (read from ~/.config/nobilis/accounts.toml, never printed). The second account writes what is
 * read. Both accounts must be in the same workspace.
 *
 *   cargo build --release (in nobilis) && npx electron-vite build && node scripts/check-slack-ui.mjs <output directory>
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, sleep } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
fs.mkdirSync(out, { recursive: true })

/** The Slack accounts the live moho keeps, read from its accounts file. */
function accounts() {
  const text = fs.readFileSync(path.join(os.homedir(), '.config/nobilis/accounts.toml'), 'utf8')
  const blocks = text.split(/^\[\[slack_account\]\]$/m).slice(1).map((b) => b.split(/^\[\[/m)[0])
  return blocks.map((b) => Object.fromEntries([...b.matchAll(/^(\w+) = "((?:[^"\\]|\\.)*)"$/gm)].map((m) => [m[1], m[2]])))
}
const [a, b] = accounts()
if (!a || !b || a.team_id !== b.team_id) throw new Error('two Slack accounts in one workspace are needed')

/** One Web API call as an account. */
async function slack(who, method, args = {}) {
  const body = new URLSearchParams({ token: who.token, ...Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])) })
  const r = await fetch(`${who.url}/api/${method}`, { method: 'POST', body, headers: { Cookie: who.cookie } })
  const json = await r.json()
  if (!json.ok) throw new Error(`${method}: ${json.error}`)
  return json
}

const { page, stop } = await launchApp({ env: { MOHO_UI_SHOTS: '1' } })
const ev = (code) => page.evaluate(code)
const rpc = (method, params = {}) => ev(`window.moho.rpc(${JSON.stringify(method)}, ${JSON.stringify(params)})`)
const shot = async (name) => {
  await sleep(1500)
  const { data } = await page.call('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'))
  console.log('  shot', name)
}
const until = async (fn, ms = 30000) => {
  const t = Date.now()
  while (Date.now() - t < ms) {
    try {
      const v = await fn()
      if (v) return v
    } catch {
      /* not yet */
    }
    await sleep(300)
  }
  return null
}
let ok = true
try {
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  // The form.
  await ev(`window.__mohoShots.store.setActivePanel('accounts')`)
  await sleep(500)
  await ev(`document.querySelector('[data-add-account]')?.click()`)
  await sleep(500)
  await ev(`[...document.querySelectorAll('.service-tile')].find((x) => x.textContent.includes('Slack')).click()`)
  await shot('slack-form.png')

  // Something to read, written by the second account in the first channel they share.
  const channels = (await slack(b, 'users.conversations', { types: 'public_channel', limit: '50' })).channels
  const channel = channels.find((c) => !c.is_general) ?? channels[0]
  const root = await slack(b, 'chat.postMessage', {
    channel: channel.id,
    text: `Release notes for *1.7*, <@${a.user_id}>:\n• Slack ~beta~ alpha\n• \`npm run deploy\` :tada:\n> quoted line\n<https://example.org|the changelog>`
  })
  await slack(b, 'chat.postMessage', { channel: channel.id, thread_ts: root.ts, text: 'Thread reply one' })
  await slack(b, 'chat.postMessage', { channel: channel.id, thread_ts: root.ts, text: 'And _two_, also sent to the channel', reply_broadcast: 'true' })
  await slack(b, 'chat.postMessage', {
    channel: channel.id,
    text: 'Deploy finished',
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: 'Deploy finished' } },
      { type: 'section', text: { type: 'mrkdwn', text: '*moho 1.7* is live on all three hosts.' }, fields: [{ type: 'mrkdwn', text: '*Branch*\nprotocol/slack' }, { type: 'mrkdwn', text: '*Took*\n4m 12s' }] },
      { type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Roll back' }, action_id: 'x' }] }
    ]
  })
  await slack(b, 'reactions.add', { channel: channel.id, timestamp: root.ts, name: '+1' })
  const dm = await slack(b, 'conversations.open', { users: a.user_id })
  await slack(b, 'chat.postMessage', { channel: dm.channel.id, text: 'Are you coming to the call later? :wave:' })

  // Signed in, with the first account's session.
  const added = await rpc('addSlackAccount', { token: a.token, cookie: a.cookie, url: a.url })
  const account = await until(async () => (await rpc('listAccounts')).find((x) => x.service === 'slack' && x.state === 'connected'))
  ok = !!account && !!added && ok
  await ev(`window.__mohoShots.store.setActivePanel?.('chat')`)
  await ev(`window.__mohoShots?.store.refreshAccounts?.(); window.__mohoShots?.store.refreshBuffers?.()`)
  const buffer = await until(async () => (await rpc('listBuffers')).find((x) => x.accountId === account.id && x.remoteId === channel.id))
  await ev(`window.__mohoShots.store.selectBuffer(${JSON.stringify(buffer.id)})`)
  await rpc('requestMemberList', { bufferId: buffer.id })
  await shot('slack-channel.png')

  // The thread beside the channel.
  await ev(`window.__mohoShots.store.openThreadPanel(${JSON.stringify(buffer.id)}, ${JSON.stringify(root.ts)})`)
  await shot('slack-thread.png')
  await ev(`window.__mohoShots.store.closeThreadPanel?.()`)

  // The direct message.
  const direct = await until(async () => (await rpc('listBuffers')).find((x) => x.accountId === account.id && x.remoteId === dm.channel.id))
  if (direct) {
    await ev(`window.__mohoShots.store.selectBuffer(${JSON.stringify(direct.id)})`)
    await shot('slack-dm.png')
  } else ok = false

  // Rounds 4-9: the conversation's tools (Later, scheduled), the channel settings dialog, the account tab, Settings.
  const later = await rpc('slack', { action: 'schedule', bufferId: buffer.id, text: 'Standup notes go out at nine', at: Math.floor(Date.now() / 1000) + 3 * 3600 })
  await rpc('slack', { action: 'setSaved', bufferId: buffer.id, messageId: root.ts, saved: true })
  await ev(`window.__mohoShots.store.selectBuffer(${JSON.stringify(buffer.id)})`)
  await sleep(800)
  const click = (title) => ev(`document.querySelector('[title=${JSON.stringify(title)}]')?.click()`)
  await click('Later, reminders, scheduled messages and bookmarks')
  await shot('slack-later.png')
  await ev(`[...document.querySelectorAll('.search-scope button')].find((x) => x.textContent === 'Scheduled')?.click()`)
  await shot('slack-scheduled.png')
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(300)
  await click('Channel settings')
  await shot('slack-settings.png')
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await ev(`window.__mohoShots.store.setActivePanel('settings')`)
  await sleep(600)
  await ev(`[...document.querySelectorAll('button, a, [role=button]')].find((x) => x.textContent.trim() === 'Slack')?.click()`)
  await shot('slack-settings-page.png')
  // The account's own page, as the join page's Account button opens it, then its Slack tab (the last button saying Slack).
  await ev(`window.__mohoShots.store.setActivePanel('join', ${JSON.stringify(account.id)})`)
  await sleep(800)
  await ev(`[...document.querySelectorAll('button')].find((x) => x.textContent.trim().endsWith('Account'))?.click()`)
  await sleep(1000)
  await ev(`[...document.querySelectorAll('button, [role=tab]')].filter((x) => x.textContent.trim().endsWith('Slack')).pop()?.click()`)
  await sleep(1500)
  await shot('slack-account.png')
  if (later?.id) {
    const list = await rpc('slack', { action: 'scheduled', accountId: account.id })
    for (const s of list.scheduled ?? []) await rpc('slack', { action: 'unschedule', accountId: account.id, id: s.id, version: s.version })
  }
  await rpc('slack', { action: 'setSaved', bufferId: buffer.id, messageId: root.ts, saved: false })

  // The join page.
  await ev(`window.__mohoShots.store.setActivePanel('join', ${JSON.stringify(account.id)})`)
  await shot('slack-join.png')
} catch (e) {
  console.error(e)
  ok = false
} finally {
  await stop()
}
console.log(ok ? 'ok' : 'FAILED')
process.exit(ok ? 0 : 1)
