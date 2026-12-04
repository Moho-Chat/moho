#!/usr/bin/env node
/**
 * What a Slack channel's settings and the account keep at Slack, against a real workspace: who may post, public and
 * private, unsent words (both ways), a message sent on, a reply also sent to the channel, the threads list, the profile's
 * own fields. Pictures of each. Needs an admin's session (read from accounts.toml, never printed) on a paid plan or trial.
 *
 *   npx electron-vite build && node scripts/probe-slack-paid.mjs <output directory> [channel] [another channel]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, sleep } from './lib/harness.mjs'

const [out = '.', where = 'moho-probe-renamed', other = 'new-channel'] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const results = []
const check = (what, ok, detail = '') => {
  results.push(!!ok)
  console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : detail)
}
const until = async (fn, ms = 15000) => {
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
const text = fs.readFileSync(path.join(os.homedir(), '.config/nobilis/accounts.toml'), 'utf8')
const kept = text
  .split(/^\[\[slack_account\]\]$/m)
  .slice(1)
  .map((b) => Object.fromEntries([...b.split(/^\[\[/m)[0].matchAll(/^(\w+) = "((?:[^"\\]|\\.)*)"$/gm)].map((m) => [m[1], m[2]])))
let a
const slack = async (method, args = {}) => {
  const r = await fetch(`${a.url}/api/${method}`, { method: 'POST', body: new URLSearchParams({ token: a.token, ...args }), headers: { Cookie: a.cookie } })
  return r.json()
}
for (a of kept) if ((await slack('users.info', { user: a.user_id })).user?.is_admin) break

const { page, stop } = await launchApp({ env: { MOHO_UI_SHOTS: '1' } })
const ev = (code) => Promise.race([page.evaluate(code), sleep(20000).then(() => Promise.reject(new Error(`no answer: ${code.slice(0, 80)}`)))])
const rpc = (method, params = {}) => ev(`window.moho.rpc(${JSON.stringify(method)}, ${JSON.stringify(params)})`)
const S = 'window.__mohoShots.store'
const shot = async (n) => {
  await sleep(1200)
  fs.writeFileSync(path.join(out, n), Buffer.from((await page.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
}
const boxText = (thread = false) => ev(`(document.querySelector('${thread ? '.thread-pane ' : ''}.composer [contenteditable]')?.textContent ?? '')`)
const type = async (words, thread = false) => {
  await ev(`document.querySelector('${thread ? '.thread-pane ' : ''}.composer [contenteditable]').focus()`)
  await page.call('Input.insertText', { text: words })
}
const enter = async () => {
  for (const t of ['keyDown', 'keyUp']) await page.call('Input.dispatchKeyEvent', { type: t, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
}
const click = (label) => ev(`[...document.querySelectorAll('button, label')].find((b) => b.title === ${JSON.stringify(label)} || b.textContent.trim() === ${JSON.stringify(label)}).click()`)
const pick = (value) => ev(`(() => { const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'regular')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
try {
  await sleep(2500)
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false })
  await rpc('addSlackAccount', { token: a.token, cookie: a.cookie, url: a.url })
  const find = (name) => until(async () => (await rpc('listBuffers')).find((b) => b.accountId.startsWith('slack:') && b.name === name), 40000)
  const here = await find(where)
  const there = await find(other)
  await ev(`${S}.refreshBuffers?.()`)
  await sleep(4000)
  const id = here.remoteId
  const info = async () => (await slack('conversations.info', { channel: id })).channel
  await ev(`${S}.selectBuffer(${JSON.stringify(here.id)})`)
  await sleep(1500)

  // Who may post.
  await click('Channel settings')
  await until(() => ev(`[...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.value === 'regular'))`))
  await pick('admin')
  check('admins only, as Slack has it', await until(async () => (await info()).properties?.posting_restricted_to?.type?.[0] === 'admin'))
  await shot('slack-posting.png')
  await pick('ra')
  check('and everyone again', await until(async () => (await info()).properties?.posting_restricted_to?.type?.[0] === 'ra'))
  check('the box is open again', !(await rpc('listBuffers')).find((b) => b.id === here.id).readOnly)
  // Public and private.
  await sleep(1000)
  await click('Make the channel private')
  await sleep(300)
  await click('Make private')
  check('made private', await until(async () => (await info()).is_private))
  await until(() => ev(`[...document.querySelectorAll('button')].some((b) => b.textContent === 'Make the channel public')`))
  await click('Make the channel public')
  await sleep(300)
  await click('Make public')
  check('made public', await until(async () => !(await info()).is_private))
  check('and its lock is gone here', await until(() => ev(`!${'window.__mohoShots.state()'}.buffers.find((b) => b.id === ${JSON.stringify(here.id)}).nameIcon`)))
  await ev(`document.querySelector('.modal [title="Close"], .modal-close')?.click()`)
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(600)

  // Unsent words.
  const drafts = async () => ((await slack('drafts.list')).drafts ?? []).filter((d) => !d.is_deleted && !d.is_sent && !d.is_from_composer && d.destinations[0]?.channel_id === id)
  await type('half a thought')
  check('unsent words are kept at Slack', await until(async () => JSON.stringify(await drafts()).includes('half a thought')))
  await ev(`${S}.selectBuffer(${JSON.stringify(there.id)})`)
  await sleep(1500)
  check('and are not carried into the next conversation', (await boxText()) === '', await boxText())
  await ev(`${S}.selectBuffer(${JSON.stringify(here.id)})`)
  check('and are there on coming back', await until(async () => (await boxText()) === 'half a thought'), await boxText())
  await enter()
  check('sent, the draft is gone', await until(async () => (await drafts()).length === 0))
  check('and the box stays empty', (await boxText()) === '', await boxText())
  const blocks = JSON.stringify([{ type: 'rich_text', elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text: 'left on the phone' }] }] }])
  const made = await slack('drafts.create', { blocks, client_msg_id: crypto.randomUUID(), destinations: JSON.stringify([{ channel_id: id }]), file_ids: '[]', is_from_composer: 'false' })
  check('words left in another app fill the box', await until(async () => (await boxText()) === 'left on the phone'), JSON.stringify(made).slice(0, 200))
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  check('rubbed out, they are gone at Slack', await until(async () => (await drafts()).length === 0))

  // A message sent on, and a reply also in the channel.
  const post = await slack('chat.postMessage', { channel: there.remoteId, text: 'Something worth sending on' })
  await until(async () => (await rpc('getBacklog', { bufferId: there.id, limit: 20 })).some?.((m) => m.id === post.ts), 5000)
  await rpc('forwardMessage', { fromBufferId: there.id, messageId: post.ts, toBufferId: here.id })
  check('a message is sent on', await until(async () => JSON.stringify(await slack('conversations.history', { channel: id, limit: '3' })).includes('Something worth sending on')))
  await ev(`${S}.selectBuffer(${JSON.stringify(there.id)})`)
  await sleep(1500)
  await ev(`${S}.openThreadPanel(${JSON.stringify(there.id)}, ${JSON.stringify(post.ts)})`)
  await sleep(1500)
  await type('An answer for everyone', true)
  await ev(`document.querySelector('.thread-pane .check-row input').click()`)
  await shot('slack-also-to-channel.png')
  await enter()
  check('a reply also goes to the channel', await until(async () => (await slack('conversations.history', { channel: there.remoteId, limit: '3' })).messages.some((m) => m.subtype === 'thread_broadcast' && m.text === 'An answer for everyone')))
  await ev(`${S}.closeThreadPanel()`)
  await ev(`${S}.selectBuffer(${JSON.stringify(here.id)})`)
  await shot('slack-forwarded.png')
  await click('Threads, Later, reminders, scheduled messages and bookmarks')
  check('threads followed are listed', await until(() => ev(`document.querySelector('.mattermost-tools')?.textContent.includes('repl')`)), await ev(`document.querySelector('.mattermost-tools')?.textContent`))
  await shot('slack-threads.png')

  // The profile's own fields.
  const p = await rpc('slack', { action: 'profile', accountId: here.accountId })
  console.log('   fields:', p.details.map((d) => `${d.label} (${d.kind})`).join(', '))
  const field = p.details.find((d) => d.kind === 'text')
  await rpc('slack', { action: 'setProfile', accountId: here.accountId, title: 'Tester of moho', details: { [field.id]: 'jay' } })
  const after = await rpc('slack', { action: 'profile', accountId: here.accountId })
  check('the title is kept', after.title === 'Tester of moho', after.title)
  check('and a field of the workspace', after.details.find((d) => d.id === field.id).value === 'jay')
  await rpc('slack', { action: 'setProfile', accountId: here.accountId, title: '', details: { [field.id]: '' } })
  await ev(`${S}.setActivePanel('accounts')`)
} catch (e) {
  console.log('probe stopped:', e.stack)
  results.push(false)
  await shot('slack-probe-stopped.png').catch(() => {})
} finally {
  await stop()
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'ALL OK')
process.exit(failed ? 1 : 0)
