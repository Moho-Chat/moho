#!/usr/bin/env node
/**
 * The rest of Slack against a real workspace, with two accounts of it in one window: a channel only admins may post in, as
 * a member sees it; a video recorded in the box; a call from another app; a link that shares a channel with another
 * organisation; bookmarks. Pictures of each. Sessions are read from accounts.toml, never printed.
 *
 *   npx electron-vite build && node scripts/probe-slack-rest.mjs <output directory> [channel both are in]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, sleep } from './lib/harness.mjs'

const [out = '.', where = 'new-channel'] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const results = []
const check = (what, ok, detail = '') => {
  results.push(!!ok)
  console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : detail)
}
const until = async (fn, ms = 20000) => {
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
const slack = async (a, method, args = {}) => {
  const r = await fetch(`${a.url}/api/${method}`, { method: 'POST', body: new URLSearchParams({ token: a.token, ...args }), headers: { Cookie: a.cookie } })
  return r.json()
}
// The admin first.
const admins = []
const members = []
for (const a of kept) {
  const u = (await slack(a, 'users.info', { user: a.user_id })).user
  if (u) (u.is_admin ? admins : members).push(a)
}
const [admin, member] = [admins[0], members[0]]
if (!admin || !member) throw new Error('an admin and a member of one workspace are needed')

const { page, stop } = await launchApp({ env: { MOHO_UI_SHOTS: '1' }, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const ev = (code) => Promise.race([page.evaluate(code), sleep(20000).then(() => Promise.reject(new Error(`no answer: ${code.slice(0, 80)}`)))])
const rpc = (method, params = {}) => ev(`window.moho.rpc(${JSON.stringify(method)}, ${JSON.stringify(params)})`)
const S = 'window.__mohoShots.store'
const shot = async (n) => {
  await sleep(1200)
  fs.writeFileSync(path.join(out, n), Buffer.from((await page.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
}
const click = (label) => ev(`[...document.querySelectorAll('button, [role=menuitem], .menu-item')].find((b) => b.title === ${JSON.stringify(label)} || b.textContent.trim().endsWith(${JSON.stringify(label)})).click()`)
const key = (k, code, n) => page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: n })
const setPosting = (id, who) => slack(admin, 'admin.conversations.setConversationPrefs', { channel_id: id, prefs: JSON.stringify({ who_can_post: `type:${who}`, can_thread: 'type:ra', enable_at_here: 'true', enable_at_channel: 'true' }) })
let channel
try {
  await sleep(2500)
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false })
  for (const a of [admin, member]) await rpc('addSlackAccount', { token: a.token, cookie: a.cookie, url: a.url })
  const find = (a) => until(async () => (await rpc('listBuffers')).find((b) => b.accountId.startsWith('slack:') && b.accountId.endsWith(a.user_id) && b.name === where), 40000)
  const mine = await find(admin)
  const theirs = await find(member)
  channel = mine.remoteId
  await sleep(4000)
  const open = async (b) => {
    await ev(`${S}.selectBuffer(${JSON.stringify(b.id)})`)
    await sleep(1500)
  }

  // Only admins post: a member's box closes, and a thread's stays open.
  const root = await slack(admin, 'chat.postMessage', { channel, text: 'Read this, and answer in the thread' })
  await setPosting(channel, 'admin')
  const now = async (b) => (await rpc('listBuffers')).find((x) => x.id === b.id).readOnly ?? ''
  check('a member may not post', await until(async () => (await now(theirs)).includes('reply in threads')), await now(theirs))
  check('an admin may', !(await now(mine)))
  await open(theirs)
  await ev(`${S}.openThreadPanel(${JSON.stringify(theirs.id)}, ${JSON.stringify(root.ts)})`)
  await sleep(1500)
  check('the box is closed and the thread’s is open', await ev(`!!document.querySelector('.composer-readonly') && !!document.querySelector('.thread-pane .composer [contenteditable]')`))
  await shot('slack-member-locked.png')
  await ev(`document.querySelector('.thread-pane .composer [contenteditable]').focus()`)
  await page.call('Input.insertText', { text: 'Read it' })
  await key('Enter', 'Enter', 13)
  check('and a reply goes', await until(async () => (await slack(admin, 'conversations.replies', { channel, ts: root.ts })).messages?.some((m) => m.text === 'Read it' && m.user === member.user_id)))
  await ev(`${S}.closeThreadPanel()`)
  await setPosting(channel, 'ra')
  check('opened up, the member may post again', await until(async () => !(await now(theirs))), await now(theirs))

  // A video recorded in the box.
  await open(mine)
  await click('Add to the message')
  await sleep(400)
  await click('Record a video message')
  await until(() => ev(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim().endsWith('Record') && !b.disabled)`))
  await click('Record')
  await sleep(3500)
  await shot('slack-video-recording.png')
  await click('Stop')
  await until(() => ev(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Add to the message' && b.closest('.modal, [role=dialog]'))`))
  await ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add to the message' && b.closest('.modal, [role=dialog]')).click()`)
  await until(() => ev(`!!document.querySelector('.composer-send')`))
  await shot('slack-video-staged.png')
  await click('Send (Enter)')
  const clip = await until(async () => {
    const m = (await slack(admin, 'conversations.history', { channel, limit: '2' })).messages.find((x) => x.files?.[0]?.subtype === 'slack_video')
    return m && m.files[0]
  }, 40000)
  check('Slack has it as a video clip', clip, JSON.stringify((await slack(admin, 'conversations.history', { channel, limit: '1' })).messages[0].files?.map((f) => [f.name, f.subtype])))
  await sleep(5000)
  await open(theirs)
  check('and the other account plays it', await until(() => ev(`[...document.querySelectorAll('video')].length > 0`)))
  await shot('slack-video-clip.png')

  // A call from another app: its link opens outside.
  await open(mine)
  await slack(admin, 'chat.postMessage', { channel, text: 'Standup: https://meet.google.com/abc-defg-hij' })
  check('a call’s link is there to open', await until(() => ev(`[...document.querySelectorAll('a')].some((a) => a.href.includes('meet.google.com'))`)))

  // Bookmarks.
  await rpc('slack', { action: 'setBookmark', bufferId: mine.id, title: 'The plan', link: 'https://example.org/plan' })
  await click('Threads, Later, reminders, scheduled messages and bookmarks')
  await sleep(500)
  await click('Bookmarks')
  check('a bookmark is listed', await until(() => ev(`document.querySelector('.mattermost-tools')?.textContent.includes('The plan')`)))
  await shot('slack-bookmarks.png')
  const b = (await rpc('slack', { action: 'bookmarks', bufferId: mine.id })).bookmarks.filter((x) => x.title === 'The plan')
  for (const x of b) await rpc('slack', { action: 'setBookmark', bufferId: mine.id, id: x.id, remove: true })
  await key('Escape', 'Escape', 27)

  // Slack Connect: a link made and taken back; and an invitation's row (made up here: a real one needs another workspace).
  await click('Channel settings')
  await until(() => ev(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Share with another organisation')`))
  await click('Share with another organisation')
  await sleep(300)
  await click('Make a link')
  check('a link shares the channel', await until(() => ev(`[...document.querySelectorAll('input')].some((i) => i.value.startsWith('https://join.slack.com/share/'))`)))
  await ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Take it back').scrollIntoView()`)
  await shot('slack-connect-link.png')
  await click('Take it back')
  check('and is taken back', await until(async () => !((await slack(admin, 'connectInvites.list', { invite_types: '["channel"]' })).connect_invites ?? []).some((i) => i.status === 'sent')))
} catch (e) {
  console.log('probe stopped:', e.stack)
  results.push(false)
  await shot('slack-probe-stopped.png').catch(() => {})
} finally {
  if (channel) await setPosting(channel, 'ra')
  await stop()
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'ALL OK')
process.exit(failed ? 1 : 0)
