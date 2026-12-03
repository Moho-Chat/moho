#!/usr/bin/env node
/**
 * What a Slack workspace's plan turns on, offered; and what it turns off, not. Two scratch windows on the same real
 * workspace: one as Slack says it is, one told the answers of a free plan (NOBILIS_SLACK_FEATURES). In the first, as an
 * admin, each paid setting is changed and compared with Slack's own answer, and put back.
 *
 *   npx electron-vite build && node scripts/probe-slack-plan.mjs <output directory> [channel]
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
const slack = async (a, method, args = {}) => {
  const r = await fetch(`${a.url}/api/${method}`, { method: 'POST', body: new URLSearchParams({ token: a.token, ...args }), headers: { Cookie: a.cookie } })
  return r.json()
}
let who
let admin = false
for (const a of kept) {
  const u = (await slack(a, 'users.info', { user: a.user_id })).user
  if (u && (!who || u.is_admin)) [who, admin] = [a, u.is_admin]
}
if (!who) throw new Error('no Slack account is signed in')
// A channel keeps its messages for a time of its own only where the workspace allows it: allowed here for the test, and put back.
const overrides = async () => (await slack(who, 'team.prefs.get')).prefs?.allow_retention_override
const allowed = admin ? await overrides() : null
const allow = (on) => slack(who, 'team.prefs.set', { prefs: JSON.stringify({ allow_retention_override: on }) })
if (admin) console.log('   overrides allowed:', allowed, JSON.stringify(await allow(true)).slice(0, 120), await overrides())
console.log(admin ? 'as an admin' : 'as a member (the admin is signed out: the settings an admin changes are not tried)')

const FREE = { manage_channel_posting__access: { is_enabled: false }, retention_custom_setting__access: { is_enabled: false }, user_groups__manage: { is_enabled: false }, slack_connect_channel__access: { is_enabled: false }, slack_connect_dm__access: { is_enabled: false }, huddle__start: { is_enabled: true, additional_limits: { huddle_limit: 'two_users' } }, paid: false }
const S = 'window.__mohoShots.store'

async function open(env) {
  const app = await launchApp({ env: { MOHO_UI_SHOTS: '1', ...env } })
  const ev = (code) => Promise.race([app.page.evaluate(code), sleep(20000).then(() => Promise.reject(new Error(`no answer: ${code.slice(0, 80)}`)))])
  const rpc = (method, params = {}) => ev(`window.moho.rpc(${JSON.stringify(method)}, ${JSON.stringify(params)})`)
  await sleep(2500)
  await app.page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false })
  await rpc('addSlackAccount', { token: who.token, cookie: who.cookie, url: who.url })
  const buffer = await until(async () => (await rpc('listBuffers')).find((b) => b.accountId.startsWith('slack:') && b.name === where), 40000)
  await until(() => ev(`window.__mohoShots.state().slackWorkspaces[${JSON.stringify(buffer.accountId)}]?.can`), 30000)
  await sleep(3000)
  const shot = async (n) => {
    await sleep(1000)
    fs.writeFileSync(path.join(out, n), Buffer.from((await app.page.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  }
  const settings = async () => {
    await ev(`${S}.selectBuffer(${JSON.stringify(buffer.id)})`)
    await sleep(1200)
    await ev(`[...document.querySelectorAll('button')].find((b) => b.title === 'Channel settings').click()`)
    await until(() => ev(`!!document.querySelector('.room-settings .card-fields')`))
    return ev(`document.querySelector('.room-settings').innerText`)
  }
  const tools = async () => {
    await ev(`${S}.setActivePanel('accounts')`)
    await sleep(1000)
    return rpc('slack', { action: 'workspace', accountId: buffer.accountId })
  }
  const change = (what, value) => rpc('slack', { action: 'change', bufferId: buffer.id, what, value })
  return { ...app, ev, rpc, buffer, shot, settings, tools, change }
}

const paid = await open({})
const free = await open({ NOBILIS_SLACK_FEATURES: JSON.stringify(FREE) })
try {
  const has = await paid.settings()
  const lacks = await free.settings()
  await paid.shot('slack-plan-paid.png')
  await free.shot('slack-plan-free.png')
  const only = ['Share with another organisation', ...(admin ? ['Who can post', 'Keep messages'] : [])]
  for (const w of only) check(`“${w}” is offered where the plan has it, and not where it does not`, has.includes(w) && !lacks.includes(w), JSON.stringify([has.includes(w), lacks.includes(w)]))
  const [p, f] = [await paid.tools(), await free.tools()]
  check('the same of user groups and links to write to the account', p.can.groups && p.can.shareDms && !f.can.groups && !f.can.shareDms, JSON.stringify([p.can, f.can]))
  check('guests and managers too', p.can.guests && !f.can.guests, JSON.stringify([p.can, f.can]))
  check('a huddle of two on the free plan', !p.can.pairsOnly && f.can.pairsOnly)

  const link = await paid.rpc('slack', { action: 'shareDm', accountId: paid.buffer.accountId })
  check('a link to write to the account is made', link.url?.startsWith('https://join.slack.com/shareDM/'), JSON.stringify(link))
  await paid.rpc('slack', { action: 'unshare', accountId: paid.buffer.accountId, id: link.id, direct: true })
  check('and taken back', !((await slack(who, 'connectInvites.list', { invite_types: '["im"]' })).connect_invites ?? []).some((i) => i.id === link.id && i.status === 'sent'))
  const uninvited = await paid.rpc('slack', { action: 'inviteNew', bufferId: paid.buffer.id, email: 'nobody@invalid', as: 'member' }).catch((e) => e.message)
  console.log('   an address Slack will not take:', JSON.stringify(uninvited))

  if (admin) {
    const id = paid.buffer.remoteId
    const kept = async () => (await slack(who, 'conversations.getRetention', { channel: id })).retention
    const was = await kept()
    let s
    s = await paid.change('retention', JSON.stringify({ type: 1, days: 3650 }))
    check('or for ten years', String((await kept()).retention_duration) === '3650' && s.retention?.days === 3650, JSON.stringify([await kept(), s.retention]))
    await paid.change('retention', JSON.stringify({ type: Number(was.retention_type), days: Number(was.retention_duration) || undefined }))
    check('and as it was', String((await kept()).retention_type) === String(was.retention_type), JSON.stringify([was, await kept()]))
    await allow(false)
    check('not offered where the workspace does not allow it', await until(async () => !(await paid.rpc('slack', { action: 'settings', bufferId: paid.buffer.id })).retention, 20000))
    const huddles = async () => (await slack(who, 'channels.prefs.get', { channel_id: id, pref_name: 'can_huddle' })).pref_value?.enabled
    s = await paid.change('huddles', 'false')
    check('huddles turned off here', (await huddles()) === false && s.huddles === false, JSON.stringify([await huddles(), s.huddles]))
    const refused = await paid.rpc('slack', { action: 'huddleJoin', bufferId: paid.buffer.id }).then(() => 'joined', (e) => e.message)
    check('and joining one says so', refused.includes('turned off'), refused)
    await paid.change('huddles', 'true')
    check('and on', (await huddles()) !== false)
    const other = kept_other()
    if (other) {
      s = await paid.change('manager', other.user_id)
      check('a member made a manager of the channel', s.managers.includes(other.user_id), JSON.stringify(s.managers))
      s = await paid.change('notManager', other.user_id)
      check('and no longer', !s.managers.includes(other.user_id), JSON.stringify(s.managers))
    }
  }
} catch (e) {
  console.log('probe stopped:', e.stack)
  results.push(false)
} finally {
  if (admin) await allow(allowed)
  await paid.stop()
  await free.stop()
}
function kept_other() {
  return kept.find((a) => a.user_id !== who.user_id && a.team_id === who.team_id)
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'ALL OK')
process.exit(failed ? 1 : 0)
