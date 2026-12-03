#!/usr/bin/env node
/**
 * A Slack huddle between two moho windows against a real workspace, with made-up microphones and cameras: the first
 * starts it in a channel, the second joins; each hears the other, sees a camera and a shared screen, and leaving ends it.
 *
 * Signed in with the sessions the live moho keeps (read from accounts.toml, never printed): two accounts of one workspace
 * where both are good, else one account twice, which Slack seats as two attendees.
 *
 *   npx electron-vite build && node scripts/probe-slack-huddle.mjs <output directory> [channel name]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, sleep } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
const where = process.argv[3] ?? 'new-channel'
fs.mkdirSync(out, { recursive: true })
// SPEECH=<wav file>: the made-up microphones say it, so captions have something to write.
const FAKE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.env.SPEECH ? [`--use-file-for-fake-audio-capture=${process.env.SPEECH}`] : [])]
const results = []
const check = (what, ok, detail = '') => {
  results.push(!!ok)
  if (typeof detail === 'function') return ok ? console.log('  ok  ', what) : detail().then((d) => console.log('  FAIL', what, d))
  console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : detail)
}
const until = async (fn, ms = 25000) => {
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
const text = fs.readFileSync(path.join(os.homedir(), '.config/nobilis/accounts.toml'), 'utf8')
const kept = text
  .split(/^\[\[slack_account\]\]$/m)
  .slice(1)
  .map((b) => Object.fromEntries([...b.split(/^\[\[/m)[0].matchAll(/^(\w+) = "((?:[^"\\]|\\.)*)"$/gm)].map((m) => [m[1], m[2]])))
const good = []
for (const a of kept) {
  const r = await fetch(`${a.url}/api/auth.test`, { method: 'POST', body: new URLSearchParams({ token: a.token }), headers: { Cookie: a.cookie } })
  if ((await r.json()).ok) good.push(a)
}
if (good.length === 0) throw new Error('no Slack account is signed in')
const [first, second] = [good[0], good[1] ?? good[0]]
console.log(first === second ? 'one account, twice' : 'two accounts')

async function window_(a, beside = false) {
  const app = await launchApp({ env: { MOHO_UI_SHOTS: '1', ...(beside ? { NOBILIS_HUDDLE_BESIDE: '1' } : {}) }, args: FAKE })
  // Each question has a time limit: one asked of a page that has gone would otherwise hold the whole run.
  const ev = (code) => Promise.race([app.page.evaluate(code), sleep(15000).then(() => Promise.reject(new Error(`no answer: ${code.slice(0, 80)}`)))])
  const rpc = (method, params = {}) => ev(`window.moho.rpc(${JSON.stringify(method)}, ${JSON.stringify(params)})`)
  await sleep(2500)
  await app.page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await ev(`window.__errors = []; addEventListener('securitypolicyviolation', (e) => window.__errors.push('csp ' + e.violatedDirective + ' ' + e.blockedURI)); const ce = console.error; console.error = (...x) => { window.__errors.push(x.map(String).join(' ').slice(0, 300)); ce(...x) }`)
  await rpc('addSlackAccount', { token: a.token, cookie: a.cookie, url: a.url })
  const buffer = await until(async () => (await rpc('listBuffers')).find((b) => b.accountId.startsWith('slack:') && b.name === where), 40000)
  await ev(`window.__mohoShots.store.refreshAccounts?.(); window.__mohoShots.store.refreshBuffers?.()`)
  await ev(`window.__mohoShots.store.selectBuffer(${JSON.stringify(buffer.id)})`)
  const join = (video) => ev(`window.__mohoShots.store.joinStoatCall(${JSON.stringify(buffer.id)}, ${video})`)
  const call = 'window.__mohoShots.store.stoatCall'
  const shot = async (n) => fs.writeFileSync(path.join(out, n), Buffer.from((await app.page.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  const why = async () => JSON.stringify([await ev('window.__errors'), await ev('window.__mohoShots.state().toasts?.map((t) => t.text ?? t.message)')])
  return { ...app, ev, rpc, buffer, join, call, shot, why }
}
/** Whether what plays the mixed sound holds a sound louder than silence. */
const loud = (w) => `(async () => {
  const mix = ${w.call}.people.find((p) => p.soundOnly)?.stream
  if (!mix) return false
  const ctx = new AudioContext(); const an = ctx.createAnalyser(); ctx.createMediaStreamSource(mix).connect(an)
  const buf = new Float32Array(an.fftSize); let top = 0
  for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 50)); an.getFloatTimeDomainData(buf); for (const x of buf) top = Math.max(top, Math.abs(x)) }
  await ctx.close(); return top > 0.005 ? top : 0
})()`
const seeing = (w, share) => `(async () => {
  const p = ${w.call}.people.find((x) => x.hasVideo && x.key.endsWith('#content') === ${share})
  if (!p) return 0
  const v = document.createElement('video'); v.muted = true; v.srcObject = p.stream; await v.play()
  await new Promise((r) => setTimeout(r, 1200)); const n = v.getVideoPlaybackQuality().totalVideoFrames; const w = v.videoWidth; v.srcObject = null; return n > 5 ? w : 0
})()`

const TILES = (w) => `JSON.stringify([${w.call}.sfu.cameraOn, window.__mohoShots.state().activeCall?.cameraOn, ${w.call}.people.map((p) => [p.key, p.hasVideo, p.stream.getVideoTracks().map((t) => t.readyState + t.muted)]), ${w.call}.sfu.session.audioVideo.getAllVideoTiles().map((t) => { const { boundVideoStream, boundVideoElement, ...s } = t.state(); return { ...s, stream: !!boundVideoStream } })])`
const tiles = async () => `${await a.ev(TILES(a))}\n${await b.ev(TILES(b))}`
const a = await window_(first)
const b = await window_(second, first === second)
try {
  await a.join(false)
  check('the first is in the huddle', await until(() => a.ev('window.__mohoShots.state().activeCall?.phase === "connected"'), 40000), await a.why())
  await b.join(false)
  check('the second is in it too', await until(() => b.ev('window.__mohoShots.state().activeCall?.phase === "connected"'), 40000), await b.why())
  check('the first sees the second', await until(() => a.ev(`${a.call}.people.filter((p) => !p.soundOnly).length === 1`)), await a.ev(`JSON.stringify(${a.call}.people.map((p) => [p.key, p.userId]))`))
  // Not muted: the made-up microphone beeps.
  for (const w of [a, b]) if (await w.ev('window.__mohoShots.state().activeCall?.muted')) await w.ev('window.__mohoShots.store.toggleCallMute()')
  check('the first hears the second', await until(() => a.ev(loud(a)), 20000), await a.why())
  check('the second hears the first', await until(() => b.ev(loud(b)), 20000), await b.why())
  check('who is in it is listed', await until(async () => ((await a.rpc('listStoatVoice', { accountId: a.buffer.accountId }))[a.buffer.id] ?? []).length > 0))
  await b.ev('window.__mohoShots.store.reactInCall("tada")')
  check('a reaction is seen', await until(() => a.ev('window.__mohoShots.state().callReactions.some((r) => r.emoji === "🎉" && r.name !== "You")')))
  if (process.env.SPEECH) {
    await a.ev('window.__mohoShots.store.toggleCallCaptions()')
    const said = await until(() => a.ev('window.__mohoShots.state().callCaptions.map((c) => c.name + ": " + c.text).join(" | ")'), 45000)
    check('captions are written', said, await a.why())
    console.log('      ', said)
    await b.ev('window.__mohoShots.store.reactInCall("clap")')
    await sleep(3000)
    await b.ev('window.__mohoShots.store.reactInCall("heart")')
    await sleep(700)
    await a.shot('slack-huddle-captions.png')
    await a.ev('window.__mohoShots.store.toggleCallCaptions()')
  }
  await b.ev('window.__mohoShots.store.toggleCamera()')
  await check('a camera is seen', await until(() => a.ev(seeing(a, false)), 25000), tiles)
  await sleep(1500)
  await a.shot('slack-huddle-call.png')
  await b.ev(`navigator.mediaDevices.getUserMedia({ video: true }).then((s) => ${b.call}.sfu.setScreen(s))`)
  await check('a shared screen is seen', await until(() => a.ev(seeing(a, true)), 25000), tiles)
  await b.ev(`${b.call}.sfu.setScreen(null)`)
  check('and gone when it stops', await until(() => a.ev(`!${a.call}.people.some((p) => p.key.endsWith('#content'))`)))
  await b.ev('window.__mohoShots.store.toggleCallMute()')
  check('muted is silent', await until(async () => !(await a.ev(loud(a))), 20000))
  await b.ev('window.__mohoShots.store.hangUpMatrixCall()')
  check('leaving takes them out', await until(() => a.ev(`${a.call}.people.filter((p) => !p.soundOnly).length === 0`)))
  await a.ev('window.__mohoShots.store.hangUpMatrixCall()')
  check('and the huddle ends', await until(async () => !((await a.rpc('listStoatVoice', { accountId: a.buffer.accountId }))[a.buffer.id] ?? []).length, 60000))
  check('and its message says so', await until(() => a.ev('[...document.querySelectorAll(".message-embed, .embed, .call-card, .message-row")].length && document.body.innerText.includes("Huddle ended") && !document.body.innerText.includes("Huddle going on")')), await a.ev('document.body.innerText.slice(-300)'))
  if (first !== second) {
    // A huddle in a direct message rings.
    const dms = async (w) => (await w.rpc('listBuffers')).filter((x) => x.accountId.startsWith('slack:') && x.kind === 'dm' && x.remoteId)
    const theirs = await dms(b)
    // The one both have: Slack gives a direct message the same id at both ends.
    const da = (await dms(a)).find((x) => theirs.some((y) => y.remoteId === x.remoteId))
    const db = theirs.find((x) => x.remoteId === da.remoteId)
    await b.ev(`window.__mohoShots.store.joinStoatCall(${JSON.stringify(db.id)}, false)`)
    check('a direct message’s huddle rings', await until(async () => (await a.rpc('getIncomingCalls')).some?.((c) => c.bufferId === da.id), 20000), JSON.stringify([da.id, await a.rpc('getIncomingCalls')]))
    await sleep(1000)
    await a.shot('slack-huddle-rings.png')
    await b.ev('window.__mohoShots.store.hangUpMatrixCall()')
    check('and stops when they hang up', await until(async () => !(await a.rpc('getIncomingCalls')).length, 20000))
  }
  console.log('errors:', await a.why(), await b.why())
} catch (e) {
  console.log('probe stopped:', e.stack)
  results.push(false)
} finally {
  await a.stop()
  await b.stop()
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'ALL OK')
process.exit(failed ? 1 : 0)
