#!/usr/bin/env node
/**
 * One sign-in's workspaces on the rail: given the session of only one of them, moho finds the others and adds them; one
 * removed here leaves the rail and stays off it; signing in to it again brings it back. The sign-in is the one the live moho
 * keeps (accounts.toml, never printed), which must have two workspaces.
 *
 *   npx electron-vite build && node scripts/probe-slack-workspaces.mjs <output directory>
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
const first = kept.find((a) => a.jar && kept.some((b) => b !== a && b.cookie === a.cookie))
if (!first) throw new Error('no sign-in with two workspaces is kept')
const second = kept.find((b) => b !== first && b.cookie === first.cookie)

const app = await launchApp({ env: { MOHO_UI_SHOTS: '1' } })
const ev = (code) => Promise.race([app.page.evaluate(code), sleep(20000).then(() => Promise.reject(new Error(`no answer: ${code.slice(0, 80)}`)))])
const rpc = (method, params = {}) => ev(`window.moho.rpc(${JSON.stringify(method)}, ${JSON.stringify(params)})`)
const shot = async (n) => {
  await sleep(1500)
  fs.writeFileSync(path.join(out, n), Buffer.from((await app.page.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
}
const add = (a) => rpc('addSlackAccount', { token: a.token, cookie: a.cookie, url: a.url, jar: a.jar })
const names = [first, second].map((a) => a.team_name)
// The tiles themselves, not inside a folder somebody has to open.
const rail = () => ev(`[...document.querySelectorAll('.rail-tile')].map((b) => (b.title || b.getAttribute('aria-label') || '').split(',')[0]).filter((t) => ${JSON.stringify(names)}.includes(t))`)
try {
  await sleep(2500)
  await app.page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await add(first)
  check('the other workspace appears on the rail', await until(async () => (await rail()).length === 2), JSON.stringify(await rail()))
  const b = await until(async () => (await rpc('listBuffers')).find((x) => x.accountId === `slack:${second.team_id}:${second.user_id}` && x.kind === 'channel'))
  await ev(`window.__mohoShots.store.selectBuffer(${JSON.stringify(b.id)})`)
  await shot('slack-two-workspaces.png')
  await rpc('removeAccount', { accountId: b.accountId })
  await ev('Promise.all([window.__mohoShots.store.refreshAccounts(), window.__mohoShots.store.refreshGroups(), window.__mohoShots.store.refreshBuffers()])')
  check('removed here, it leaves the rail', await until(async () => (await rail()).length === 1), JSON.stringify(await rail()))
  // Signing in again asks at once, as five minutes passing would.
  await add(first)
  await sleep(12000)
  check('and stays off it', (await rail()).length === 1, JSON.stringify(await rail()))
  await add(second)
  check('until it is signed in to again', await until(async () => (await rail()).length === 2), JSON.stringify(await rail()))
} catch (e) {
  console.log('probe stopped:', e.stack)
  results.push(false)
} finally {
  await app.stop()
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'ALL OK')
process.exit(failed ? 1 : 0)
