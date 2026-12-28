#!/usr/bin/env node
/**
 * Two accounts calling each other on a local Rocket.Chat, each on a scratch daemon of its own (every XDG directory its own;
 * no window, no browser): ringing, answering, declining, giving up, a room's call and its message.
 *
 * The server (Community, up to 6.13: from 7 on it takes no private apps) needs an administrator `rcadmin` /
 * `Admin-pass-123` and, for a provider, Rocket.Chat's own test app (`apps/meteor/tests/data/apps/app-packages/
 * appsrocketchattester.zip` in its source):
 *
 *   RC=http://127.0.0.1:3911 RC_APP=<the zip> node scripts/probe-rocketchat-calls.mjs
 *
 * Only a licensed server makes a direct message's call one that rings (`type: "direct"`); Community answers `start` with a
 * call to join. For the ringing the daemons talk to the server through a door here that changes that one answer: everything
 * after it - the notices between the two and the server's checks of them - is the server's own. The test app's addresses
 * have no host (`test/videoconference/...`), so the door puts one in front.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER = process.env.RC ?? 'http://127.0.0.1:3911'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (what, ok, detail = '') => {
  results.push(!!ok)
  console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : detail)
}
const until = async (fn, ms = 15000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn()
    if (v) return v
    await sleep(100)
  }
  return null
}

const signIn = async (user, password) => (await api(null, 'POST', 'login', { user, password })).data
async function api(who, method, what, body) {
  const headers = { ...(who ? { 'X-Auth-Token': who.authToken, 'X-User-Id': who.userId } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }
  const r = await fetch(`${SERVER}/api/${what.startsWith('apps') ? '' : 'v1/'}${what}`, { method, headers, body: body && JSON.stringify(body) })
  return r.json()
}

/** The door: passes everything on, but makes the call of a direct message one that rings and an address a whole one. */
let direct = null
const target = new URL(SERVER)
const door = http.createServer((req, res) => {
  const start = req.url.endsWith('video-conference.start')
  const join = req.url.endsWith('video-conference.join')
  const headers = { ...req.headers, host: target.host, ...(start || join ? { 'accept-encoding': 'identity' } : {}) }
  const on = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers }, (answer) => {
    if (!join && !(start && direct)) {
      res.writeHead(answer.statusCode, answer.headers)
      answer.pipe(res)
      return
    }
    let text = ''
    answer.on('data', (d) => (text += d)).on('end', () => {
      const v = JSON.parse(text)
      if (v.url) v.url = `https://call.example.org/${v.url}`
      if (v.data) v.data = { type: 'direct', callId: v.data.callId, calleeId: direct, providerName: v.data.providerName }
      res.writeHead(answer.statusCode, { 'content-type': 'application/json' }).end(JSON.stringify(v))
    })
  })
  req.pipe(on)
  on.on('error', () => res.destroy())
})
door.on('upgrade', (req, socket, head) => {
  const on = net.connect(Number(target.port), target.hostname, () => {
    on.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries({ ...req.headers, host: target.host }).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
    on.write(head)
    socket.pipe(on).pipe(socket)
  })
  for (const s of [on, socket]) s.on('error', () => (on.destroy(), socket.destroy()))
})
await new Promise((r) => door.listen(0, '127.0.0.1', r))
const DOOR = `http://127.0.0.1:${door.address().port}`

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'moho-rc-calls-'))
const daemons = []
async function daemon(name) {
  const home = path.join(scratch, name)
  const at = (d) => path.join(home, d)
  fs.mkdirSync(at('run'), { recursive: true, mode: 0o700 })
  const env = { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: at('config'), XDG_DATA_HOME: at('data'), XDG_CACHE_HOME: at('cache'), XDG_STATE_HOME: at('state'), XDG_RUNTIME_DIR: at('run') }
  const log = fs.openSync(at('log'), 'w')
  daemons.push(spawn(process.env.NOBILIS ?? path.join(root, 'nobilis/target/release/nobilis'), [], { env, stdio: ['ignore', log, log] }))
  const sock = path.join(at('run'), 'nobilis', 'nobilis.sock')
  if (!(await until(() => fs.existsSync(sock)))) throw new Error(`${name}: no daemon`)
  const conn = net.connect(sock)
  const waiting = new Map()
  const events = []
  let next = 1
  let held = ''
  conn.on('data', (d) => {
    held += d
    const lines = held.split('\n')
    held = lines.pop()
    for (const line of lines.filter(Boolean)) {
      const m = JSON.parse(line)
      if (m.event) events.push(m)
      else waiting.get(m.id)?.(m)
    }
  })
  const rpc = (method, params = {}) =>
    new Promise((done, fail) => {
      const id = next++
      waiting.set(id, (m) => (m.error ? fail(new Error(m.error.message ?? m.error)) : done(m.result)))
      conn.write(JSON.stringify({ id, method, params }) + '\n')
    })
  const said = (event, test = () => true) => until(() => events.find((e) => e.event === event && test(e.data)))
  return { rpc, events, said, name }
}

try {
  const admin = await signIn('rcadmin', 'Admin-pass-123')
  await api(admin, 'POST', 'settings/API_Enable_Rate_Limiter', { value: false })
  const stamp = Date.now().toString(36)
  const [ada, bo] = [`ada${stamp}`, `bo${stamp}`]
  const ids = {}
  for (const [username, name] of [[ada, 'Ada Example'], [bo, 'Bo Sample']]) {
    ids[username] = (await api(admin, 'POST', 'users.create', { username, name, email: `${username}@example.org`, password: `Pass-${username}-1`, verified: true })).user._id
  }
  const asAda = await signIn(ada, `Pass-${ada}-1`)
  const dm = (await api(asAda, 'POST', 'im.create', { username: bo })).room._id ?? (await api(asAda, 'POST', 'im.create', { username: bo })).room.rid
  const room = (await api(asAda, 'POST', 'groups.create', { name: `room${stamp}`, members: [bo] })).group._id

  const [a, b] = [await daemon('a'), await daemon('b')]
  for (const [d, user] of [[a, ada], [b, bo]]) {
    d.account = (await d.rpc('addRocketChatAccount', { serverUrl: DOOR, user, password: `Pass-${user}-1` })).accountId
    const find = async (rid) => (await d.rpc('listBuffers')).find((x) => x.remoteId === rid)
    d.dm = (await until(() => find(dm)))?.id
    d.room = (await until(() => find(room)))?.id
  }
  check('both accounts are connected, in a direct message and a room', a.dm && b.dm && a.room && b.room)
  const offer = (d, roomId) => d.rpc('rocketchatVideoConfCapabilities', { accountId: d.account, roomId })

  const app = (await api(admin, 'GET', 'apps/installed')).apps?.find((x) => x.name === 'Apps.RocketChat.Tester')
  if (!app) {
    const none = await offer(a, dm)
    check('no provider, no button', none.name === null && none.canStart === false, JSON.stringify(none))
    const refused = await a.rpc('rocketchatVideoConfStart', { accountId: a.account, roomId: dm }).catch((e) => e.message)
    check('and a start is refused in words', /administrator/.test(refused), JSON.stringify(refused))
    const form = new FormData()
    form.append('app', new Blob([fs.readFileSync(process.env.RC_APP)]), 'app.zip')
    const put = await (await fetch(`${SERVER}/api/apps`, { method: 'POST', headers: { 'X-Auth-Token': admin.authToken, 'X-User-Id': admin.userId }, body: form })).json()
    if (!put.success) throw new Error(`the test app: ${JSON.stringify(put).slice(0, 400)}`)
  }
  await api(admin, 'POST', 'settings/VideoConf_Default_Provider', { value: 'test' })
  // The daemon keeps the answer about the provider for a minute, so this may take that long.
  const has = await until(async () => {
    const o = await offer(a, dm).catch(() => null)
    return o?.name && o
  }, 70000)
  check('with a provider the call is offered', has?.canStart === true && has.capabilities.mic === true, JSON.stringify(has))
  await until(async () => (await offer(b, dm).catch(() => null))?.name, 70000)

  // A room's call: joined at once, with a message everybody can join from.
  const begun = await a.rpc('rocketchatVideoConfStart', { accountId: a.account, roomId: room, mic: true, cam: false })
  check("a room's call has its page straight away, with the microphone on and the camera off", /^https:.*\/mic$/.test(begun.url ?? '') && begun.rings === false, JSON.stringify(begun))
  const card = (d, buffer, test) =>
    until(async () => {
      const rows = await d.rpc('getBacklog', { bufferId: buffer, limit: 30 })
      const e = (rows.messages ?? rows).flatMap((m) => m.embeds ?? []).filter((x) => x.kind === 'call').at(-1)
      return e && test(e) && e
    })
  const seen = await card(b, b.room, (e) => e.cta?.label === 'Join')
  check('the other sees it in the room, with Join', seen?.title === 'Call going on' && /Ada Example/.test(seen.description), JSON.stringify(seen))
  const joined = await b.rpc('rocketchatVideoConfJoin', { accountId: b.account, callId: seen?.target ?? '' })
  check('and joins it', /^https?:/.test(joined.url), JSON.stringify(joined))

  // The direct message, through the door.
  direct = ids[bo]
  const place = async () => {
    a.events.length = b.events.length = 0
    const placed = await a.rpc('rocketchatVideoConfStart', { accountId: a.account, roomId: dm })
    const rang = await b.said('incomingCall', (d) => d.ringing && d.callId === placed.callId)
    return { placed, rang }
  }
  const how = (state) => a.said('rocketchatCall', (d) => d.state === state)
  let { placed, rang } = await place()
  check('a direct call rings at the other end', placed.rings && rang?.data.bufferId === b.dm, JSON.stringify([placed, rang]))
  const t = Date.now()
  await sleep(11500)
  check('and is still ringing after more than ten seconds, for the caller goes on calling', !b.events.some((e) => e.event === 'incomingCall' && !e.data.ringing) && (await b.rpc('getIncomingCalls')).length === 1)
  const answered = await b.rpc('rocketchatVideoConfAnswer', { accountId: b.account, callId: placed.callId })
  check('answering waits for the caller and gives the page', /^https?:/.test(answered.url), JSON.stringify(answered))
  check('the caller hears it was answered', await how('answered'), `${Date.now() - t} ms`)
  check('and may join', /^https?:/.test((await a.rpc('rocketchatVideoConfJoin', { accountId: a.account, callId: placed.callId })).url))
  check('nothing rings any more', (await b.rpc('getIncomingCalls')).length === 0)

  ;({ placed } = await place())
  await b.rpc('rocketchatVideoConfDecline', { accountId: b.account, callId: placed.callId })
  check('a call turned down is told to the caller', await how('declined'))
  await sleep(3500)
  check('and stays quiet', b.events.filter((e) => e.event === 'incomingCall' && e.data.ringing).length === 1)

  ;({ placed } = await place())
  await a.rpc('rocketchatVideoConfCancel', { accountId: a.account, callId: placed.callId })
  check('hanging up stops the ringing there', await b.said('incomingCall', (d) => !d.ringing))
  const late = await b.rpc('rocketchatVideoConfAnswer', { accountId: b.account, callId: placed.callId }).catch((e) => e.message)
  check('and answering then says so', /no longer ringing/.test(late), JSON.stringify(late))

  const since = Date.now()
  ;({ placed } = await place())
  const gave = await until(() => a.events.find((e) => e.event === 'rocketchatCall' && e.data.state === 'unanswered'), 35000)
  const took = (Date.now() - since) / 1000
  check('nobody answers: given up after half a minute', gave && took > 28 && took < 33, `${took} s`)
  check('which stops the ringing', await b.said('incomingCall', (d) => !d.ringing))
} catch (e) {
  check('the run went through', false, e.stack)
} finally {
  for (const d of daemons) d.kill('SIGTERM')
  door.close()
  door.closeAllConnections()
  await sleep(1500)
  if (process.env.KEEP) console.log(scratch)
  else fs.rmSync(scratch, { recursive: true, force: true })
}
console.log(`${results.filter(Boolean).length}/${results.length}`)
process.exit(results.every(Boolean) ? 0 : 1)
