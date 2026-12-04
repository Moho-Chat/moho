#!/usr/bin/env node
/**
 * A Slack account added with a Slack app's tokens, typed into the form as a person would: what it hears, what it is not
 * offered, that removing it leaves the token good, and that signing out ends it. Slack gives the tokens once the app the
 * form links to is made and installed; each is in a file, never printed, and the user token is revoked at the end.
 *
 *   npx electron-vite build && node scripts/probe-slack-token.mjs <output directory> <xoxp file> <xapp file> [channel]
 *
 * KEEP=1 leaves the token good (no signing out). A second account's session in accounts.toml, in the same workspace, writes.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, sleep } from './lib/harness.mjs'

const [out, userFile, appFile, where = 'new-channel'] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const token = fs.readFileSync(userFile, 'utf8').trim()
const appToken = fs.readFileSync(appFile, 'utf8').trim()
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
    await sleep(300)
  }
  return null
}
const slack = async (a, method, args = {}) => {
  const r = await fetch(`${a.url ?? 'https://slack.com'}/api/${method}`, { method: 'POST', body: new URLSearchParams({ token: a.token, ...args }), headers: a.cookie ? { Cookie: a.cookie } : {} })
  return r.json()
}
const me = await slack({ token }, 'auth.test')
if (!me.ok) throw new Error(`the user token is not good: ${me.error}`)
const text = fs.readFileSync(path.join(os.homedir(), '.config/nobilis/accounts.toml'), 'utf8')
const other = text
  .split(/^\[\[slack_account\]\]$/m)
  .slice(1)
  .map((b) => Object.fromEntries([...b.split(/^\[\[/m)[0].matchAll(/^(\w+) = "((?:[^"\\]|\\.)*)"$/gm)].map((m) => [m[1], m[2]])))
  .find((a) => a.team_id === me.team_id && a.user_id !== me.user_id)

const app = await launchApp({ env: { MOHO_UI_SHOTS: '1' } })
const ev = (code) => Promise.race([app.page.evaluate(code), sleep(20000).then(() => Promise.reject(new Error(`no answer: ${code.slice(0, 80)}`)))])
const rpc = (method, params = {}) => ev(`window.moho.rpc(${JSON.stringify(method)}, ${JSON.stringify(params)})`)
const S = 'window.__mohoShots.store'
const shot = async (n) => {
  await sleep(800)
  fs.writeFileSync(path.join(out, n), Buffer.from((await app.page.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
}
const press = (words) => ev(`(() => { const b = [...document.querySelectorAll('button, summary')].find((x) => x.offsetParent && x.textContent.trim().startsWith(${JSON.stringify(words)})); b?.click(); return !!b })()`)
const fill = async (hint, value) => {
  await ev(`document.querySelector('input[placeholder^="${hint}"]').focus()`)
  await app.page.call('Input.insertText', { text: value })
}
const toasts = () => ev(`document.querySelector('.toasts, .toast-stack, .toast')?.parentElement?.innerText ?? ''`)
const account = () => rpc('listAccounts').then((l) => l.find((a) => a.service === 'slack'))
const buffer = () => rpc('listBuffers').then((l) => l.find((b) => b.accountId.startsWith('slack:') && b.name === where))
try {
  await sleep(2500)
  await app.page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  await ev(`${S}.setActivePanel('accounts')`)
  await sleep(800)
  if (!(await ev(`[...document.querySelectorAll('summary')].some((s) => s.textContent.startsWith('Use a Slack app'))`))) {
    await ev(`[...document.querySelectorAll('button')].find((x) => x.offsetParent && /Slack/.test(x.innerText) && x.innerText.includes('chevron_right'))?.click()`)
    await sleep(500)
  }
  check('the form offers an app’s tokens', await press('Use a Slack app'), await ev('document.body.innerText.slice(0, 600)'))
  await ev(`document.querySelector('input[placeholder^="xapp"]').scrollIntoView({ block: 'center' })`)
  await shot('slack-token-form.png')
  await fill('xoxp', token)
  await press('Add')
  check('one token alone is explained', await until(() => ev(`document.body.innerText.includes('not hear new messages')`)), await toasts())
  check('and not kept', !(await account()))
  await fill('xapp', appToken)
  await ev(`document.querySelector('input[placeholder^="xapp"]').form.requestSubmit()`)
  const b = await until(buffer, 40000)
  check('both connect it', b && (await until(async () => (await account()).state === 'connected')), JSON.stringify([await account(), await toasts()]))
  await ev(`${S}.setActivePanel(null)`)
  await ev(`${S}.refreshAccounts?.(); ${S}.refreshBuffers?.()`)
  await ev(`${S}.selectBuffer(${JSON.stringify(b.id)})`)
  const can = await until(() => ev(`window.__mohoShots.state().slackWorkspaces[${JSON.stringify(b.accountId)}]?.can`), 20000)
  check('what Slack keeps for its own apps is off', can && !can.ownApps && !can.posting && !can.guests && can.groups, JSON.stringify(can))
  check('no huddle is offered', !(await ev(`!!document.querySelector('button[title="Join the call"]')`)))
  if (other) {
    const words = `heard live ${Date.now()}`
    const sent = await slack(other, 'chat.postMessage', { channel: b.remoteId, text: words })
    check('a message is heard', await until(() => ev(`document.body.innerText.includes(${JSON.stringify(words)})`)), JSON.stringify(sent.error))
    await slack(other, 'chat.update', { channel: b.remoteId, ts: sent.ts, text: `${words} changed` })
    check('its edit too', await until(() => ev(`document.body.innerText.includes(${JSON.stringify(`${words} changed`)})`)))
    await rpc('sendMessage', { bufferId: b.id, body: 'Written with the app’s tokens' })
    const mine = await until(() => ev(`(() => { const r = [...document.querySelectorAll('.message-row')].filter((x) => x.innerText.includes('Written with the app')).pop(); return r && r.innerText })()`))
    check('what it sends is the person’s, not an app’s', mine && !/\bApp\b/.test(mine.split('\n').slice(0, 3).join(' ').replace('Written with the app', '')), mine)
    await shot('slack-token-live.png')
    await slack(other, 'chat.delete', { channel: b.remoteId, ts: sent.ts })
    check('its deletion too', await until(() => ev(`!document.body.innerText.includes(${JSON.stringify(words)})`)))
  }
  await rpc('removeAccount', { accountId: b.accountId })
  await sleep(3000)
  check('removing the account leaves the token good', (await slack({ token }, 'auth.test')).ok)
  if (!process.env.KEEP) {
    await rpc('addSlackAccount', { token, appToken })
    await until(buffer, 40000)
    await rpc('slack', { action: 'signOut', accountId: b.accountId })
    check('signing out ends it', await until(async () => (await slack({ token }, 'auth.test')).ok === false), '')
  }
} catch (e) {
  console.log('probe stopped:', e.stack)
  results.push(false)
} finally {
  await app.stop()
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'ALL OK')
process.exit(failed ? 1 : 0)
