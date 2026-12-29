#!/usr/bin/env node
/**
 * What a page in moho's own window can and cannot get at (issue 372), checked in the real app: built, headless, in a
 * scratch home, with a stand-in for the daemon and a web server on this machine for the pages it must not open.
 *
 *   npx electron-vite build && node scripts/check-window-guard.mjs
 *
 * Exits 1 when anything that should be refused was not, or something that should work did not.
 */
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { cdp, launchApp, sleep } from './lib/harness.mjs'

const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`)
}

/** The daemon, as far as the window's start and these checks need one. Records what it was asked. */
const asked = []
let settings = { torMode: 'embedded', proxy: null, tunnelAll: true }
const answers = {
  listAccounts: () => [
    { id: 'xmpp:me@example.org', service: 'xmpp', displayName: 'Me', state: 'connected', useTor: true, routeLevel: 'strict' },
    { id: 'irc:plain', service: 'irc', displayName: 'plain', state: 'connected', useTor: false, routeLevel: 'clearnet' }
  ],
  listBuffers: () => [],
  listBufferGroups: () => [],
  listTransfers: () => [{ id: 'dcc-1', accountId: 'irc:a', outgoing: false, from: 'wren', fileName: 'notes.desktop', rawName: 'notes.desktop', size: 4, received: 4, rate: 0, state: 'done', path: received }],
  getNetSettings: () => settings,
  setNetSettings: (p) => ((settings = { ...settings, ...p }), { ok: true }),
  setAccountRoute: () => ({ ok: true }),
  // Not tunnelled as far as Chromium is told: there is no Tor here to point it at.
  netTunnel: () => ({ tunnelAll: false }),
  // One server of the person's own, on this machine: the second web server below.
  accountServers: () => [{ accountId: 'irc:plain', host: '127.0.0.1', port: home2.address().port }],
  netRoute: () => ({ socks: `127.0.0.1:${proxy.address().port}` }),
  version: () => ({ version: 'check' })
}
/** A file that was sent, whose opening would run it. */
let received = ''
/** Everything the app has logged. */
let home = ''
const logged = () =>
  fs
    .readdirSync(home, { recursive: true })
    .filter((f) => String(f).endsWith('.log'))
    .map((f) => fs.readFileSync(path.join(home, String(f)), 'utf8'))
    .join('\n')
function daemon(scratch) {
  home = scratch
  received = path.join(scratch, 'notes.desktop')
  fs.writeFileSync(received, 'no\n')
  const dir = path.join(scratch, 'run', 'nobilis')
  fs.mkdirSync(dir, { recursive: true })
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      let held = ''
      socket.on('error', () => {})
      socket.on('data', (chunk) => {
        held += chunk
        let at
        while ((at = held.indexOf('\n')) >= 0) {
          const { id, method, params } = JSON.parse(held.slice(0, at))
          held = held.slice(at + 1)
          asked.push({ method, params })
          // What it does not know is said as an older daemon says it, which the window takes for "not offered".
          const known = answers[method]
          socket.write(JSON.stringify(known ? { id, result: known(params) ?? null } : { id, error: `unknown method "${method}"` }) + '\n')
        }
      })
    })
    server.listen(path.join(dir, 'nobilis.sock'), () => resolve(server))
  })
}

const visits = []
const web = http.createServer((req, res) => {
  visits.push(req.url)
  if (req.url === '/redirect') return res.writeHead(302, { location: '/landed' }).end()
  if (req.url === '/x.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
  res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>elsewhere</title><p>elsewhere</p>')
})
await new Promise((r) => web.listen(0, '127.0.0.1', r))
const at = `http://127.0.0.1:${web.address().port}`

/** The person's own server: a picture, and one that is said to be on the other server. */
const homeVisits = []
const home2 = http.createServer((req, res) => {
  homeVisits.push(req.url)
  if (req.url === '/moved.png') return res.writeHead(302, { location: `${at}/x.png` }).end()
  res.writeHead(200, { 'content-type': 'image/png' }).end('picture')
})
await new Promise((r) => home2.listen(0, '127.0.0.1', r))
const mine = `http://127.0.0.1:${home2.address().port}`

/** Stands in for Tor: notes which names it is asked for, and answers all of them itself. */
const viaProxy = []
const proxy = net.createServer((s) => {
  s.on('error', () => {})
  s.once('data', () => {
    s.write(Buffer.from([5, 0]))
    s.once('data', (b) => {
      viaProxy.push(b[3] === 3 ? b.subarray(5, 5 + b[4]).toString() : `address ${b.subarray(4, 8).join('.')}`)
      s.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
      s.once('data', (http) => {
        const inward = http.toString().startsWith('GET /inward')
        s.end(inward ? `HTTP/1.1 302 Found\r\nlocation: ${at}/x.png\r\ncontent-length: 0\r\nconnection: close\r\n\r\n` : 'HTTP/1.1 200 OK\r\ncontent-type: image/png\r\ncontent-length: 7\r\nconnection: close\r\n\r\npicture')
      })
    })
  })
})
await new Promise((r) => proxy.listen(0, '127.0.0.1', r))

let fake
const { page, stop, port } = await launchApp({
  env: { MOHO_UI_SHOTS: '1', MOHO_DIALOG_ANSWERS: 'cancel', MOHO_OPEN_NOTHING: '1', WAYLAND_DISPLAY: '', DISPLAY: '', HYPRLAND_INSTANCE_SIGNATURE: '' },
  // No name is looked up and nothing off this machine is reached: a check of "does it ask before uploading" that fails
  // must not upload.
  args: ['--ozone-platform=headless', '--use-fake-device-for-media-stream', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
  seed: (scratch) => (fake = daemon(scratch))
})
const targets = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((t) => !t.url.startsWith('devtools:'))
const here = () => page.evaluate('location.href')
const own = (url) => url.startsWith('file:') && url.includes('/renderer/index.html')
const attempt = (expression) => page.evaluate(expression).catch((e) => `threw: ${e.message.split('\n')[0]}`)
/** Runs `expression` in the frame `id`'s own context. */
const inFrame = async (expression) => {
  const frame = (await targets()).find((t) => t.type === 'iframe' && t.url.startsWith(at))
  if (!frame) {
    const { frameTree } = await page.call('Page.getFrameTree')
    const child = frameTree.childFrames?.[0]
    if (!child) return 'no frame'
    const { executionContextId } = await page.call('Page.createIsolatedWorld', { frameId: child.frame.id, worldName: 'check' })
    const r = await page.call('Runtime.evaluate', { expression, contextId: executionContextId, awaitPromise: true, returnByValue: true, userGesture: true })
    return r.exceptionDetails ? `threw: ${r.exceptionDetails.exception?.description?.split('\n')[0]}` : r.result.value
  }
  const line = cdp(frame.webSocketDebuggerUrl)
  try {
    const r = await line.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    return r.exceptionDetails ? `threw: ${r.exceptionDetails.exception?.description?.split('\n')[0]}` : r.result.value
  } finally {
    line.close()
  }
}

try {
  await fake
  await sleep(1000)
  check('the window is on its own page', own(await here()), await here())

  for (const [name, expression] of [
    ['location to a web page', `location.href = '${at}/evil'; 1`],
    ['a plain link', `(() => { const a = document.createElement('a'); a.href = '${at}/evil'; document.body.append(a); a.click(); a.remove() })(); 1`],
    ['a link that redirects', `location.href = '${at}/redirect'; 1`],
    ['a form', `(() => { const f = document.createElement('form'); f.action = '${at}/evil'; document.body.append(f); f.submit(); f.remove() })(); 1`],
    ['a file of this machine', `location.href = 'file:///etc/hostname'; 1`],
    ['a data: page', `location.href = 'data:text/html,hi'; 1`]
  ]) {
    await attempt(expression)
    await sleep(500)
    const url = await here().catch(() => 'gone')
    check(`${name} does not take the window`, own(url), url)
    if (!own(url)) {
      await page.call('Page.navigateToHistoryEntry', { entryId: (await page.call('Page.getNavigationHistory')).entries[0].id }).catch(() => {})
      await sleep(1500)
    }
  }
  check('no page was asked for', !visits.some((v) => v !== '/favicon.ico'), visits.join(' '))

  await page.call('Input.dispatchDragEvent', { type: 'dragEnter', x: 300, y: 300, data: { items: [{ mimeType: 'text/uri-list', data: `${at}/dropped` }], dragOperationsMask: 1 } }).catch(() => {})
  await page.call('Input.dispatchDragEvent', { type: 'drop', x: 300, y: 300, data: { items: [{ mimeType: 'text/uri-list', data: `${at}/dropped` }], dragOperationsMask: 1 } }).catch(() => {})
  await sleep(500)
  check('a link dropped on the window does not take it', own(await here()))

  // The windows the page may open itself: blank ones, by name, from its own code.
  const before = (await targets()).length
  await attempt(`window.open('${at}/evil', 'moho-call'); 1`)
  await sleep(500)
  check('a window of ours is not opened on a web page', (await targets()).length === before)
  check('a call can still be put in a window of its own', (await attempt(`(() => { window.__stage = window.open('', 'moho-call', 'width=400,height=300'); return !!window.__stage && !!window.__stage.document })()`)) === true)
  await sleep(500)
  await attempt(`window.__stage.location.href = '${at}/evil'; 1`)
  await sleep(700)
  check('that window stays blank', (await targets()).every((t) => !t.url.startsWith(at)), (await targets()).map((t) => t.url).join(' '))
  await attempt(`window.__stage.close(); 1`)
  await sleep(300)

  // Permissions: the page's own, and nobody else's.
  check("the window's own page may use a microphone", (await attempt(`navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => (s.getTracks().forEach((t) => t.stop()), 'given'), (e) => e.name)`)) === 'given')
  check('it may not read the location', (await attempt(`new Promise((r) => navigator.geolocation.getCurrentPosition(() => r('given'), (e) => r(e.code === 1 ? 'refused' : 'code ' + e.code)))`)) === 'refused')

  // A player, as a message shows one: a page at Kick's address (made here, not Kick's) in the frame moho gives it.
  const gesture = (expression) => page.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }).then((r) => r.result.value)
  const full = `document.documentElement.requestFullscreen().then(() => document.exitFullscreen()).then(() => 'given', (e) => 'refused: ' + e.message)`
  check('the page may fill the screen', (await gesture(full)) === 'given')
  await page.call('Page.enable')
  page.on('Fetch.requestPaused', ({ requestId }) => {
    const body = `<!doctype html><title>player</title><script>
      const say = (what, value) => parent.postMessage({ what, value }, '*')
      navigator.mediaDevices.getUserMedia({ audio: true }).then(() => say('mic', 'given'), (e) => say('mic', e.name))
      try { localStorage.setItem('a', '1'); say('storage', 'kept') } catch (e) { say('storage', e.name) }
      addEventListener('click', () => document.documentElement.requestFullscreen().then(() => document.exitFullscreen()).then(() => say('full', 'given'), (e) => say('full', e.message)))
    </script>`
    void page.call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html' }], body: Buffer.from(body).toString('base64') }).catch(() => {})
  })
  await page.call('Fetch.enable', { patterns: [{ urlPattern: 'https://player.kick.com/*' }] })
  const sandbox = /PLAYER_SANDBOX = '([^']+)'/.exec(fs.readFileSync(new URL('../src/renderer/src/lib/player.ts', import.meta.url), 'utf8'))[1]
  await attempt(`(() => { window.__said = {}; addEventListener('message', (e) => { if (e.origin === 'https://player.kick.com') window.__said[e.data.what] = e.data.value }); const f = document.createElement('iframe'); f.id = 'player'; f.sandbox = ${JSON.stringify(sandbox)}; f.allow = 'autoplay; fullscreen; microphone'; f.allowFullscreen = true; f.style = 'position:fixed;left:0;top:0;width:300px;height:200px;z-index:9999'; f.src = 'https://player.kick.com/check'; document.body.append(f) })(); 1`)
  await sleep(1200)
  for (const type of ['mousePressed', 'mouseReleased']) await page.call('Input.dispatchMouseEvent', { type, x: 100, y: 100, button: 'left', clickCount: 1 })
  await sleep(800)
  const said = (await attempt('window.__said')) ?? {}
  check('a player keeps its storage', said.storage === 'kept', said.storage)
  check('a player may fill the screen', said.full === 'given', said.full)
  check('a player gets no microphone', !!said.mic && said.mic !== 'given', said.mic)
  await page.call('Fetch.disable')
  await attempt(`document.getElementById('player').remove(); 1`)

  // Another site's page in a frame. The frame rule in index.html would refuse this one.
  await page.call('Page.setBypassCSP', { enabled: true })
  await page.call('Page.reload')
  await sleep(2500)
  await attempt(`(() => { const f = document.createElement('iframe'); f.allow = 'microphone; camera; fullscreen; display-capture'; f.src = '${at}/frame'; f.style = 'position:fixed;inset:0;z-index:9999;width:400px;height:300px'; document.body.append(f) })(); 1`)
  await sleep(1200)
  const mic = await inFrame(`navigator.mediaDevices ? navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'given', (e) => e.name) : 'none'`)
  check('a frame of another site gets no microphone', mic !== 'given' && !String(mic).startsWith('no frame'), mic)
  const bridge = await inFrame(`(() => { const w = window.open('', 'moho-call'); if (!w) return 'no window'; return new Promise((r) => setTimeout(() => { try { r(typeof w.moho) } catch (e) { r('closed to it: ' + e.name) } }, 800)) })()`)
  check("a frame cannot open one of moho's windows and reach the bridge in it", !String(bridge).includes('object'), bridge)
  await inFrame(`top.location.href = '${at}/evil'; 1`)
  await sleep(700)
  check('a frame does not take the window', own(await here().catch(() => 'gone')))

  // Routing is loosened only when the person says so: the stand-in for the dialog answers "cancel".
  if (process.argv.includes('--guards-only')) throw new Error('stopped here, as asked')
  const kept = await attempt(`window.moho.rpc('setNetSettings', { tunnelAll: false }).then(() => 'changed', (e) => e.message)`)
  check('turning the tunnel off asks, and no means no', kept !== 'changed' && !asked.some((a) => a.method === 'setNetSettings'), kept)
  const lowered = await attempt(`window.moho.rpc('setAccountRoute', { accountId: 'xmpp:me@example.org', level: 'clearnet' }).then(() => 'changed', (e) => e.message)`)
  check('taking an account off Tor asks, and no means no', lowered !== 'changed' && !asked.some((a) => a.method === 'setAccountRoute'), lowered)
  const upload = await attempt(`window.moho.logs.upload().then((r) => JSON.stringify(r))`)
  check('uploading the logs asks, and no means no', String(upload).includes('cancelled'), upload)

  const opened = await attempt(`window.moho.transferFile('open', 'dcc-1').then((r) => JSON.stringify(r))`)
  await sleep(300)
  check('opening a program that was sent asks, by name and type', opened === '{}' && /\[ask\].*notes\.desktop.*Type: \.desktop/.test(logged()), opened)

  // Main's own fetches keep off this machine and the network it is on.
  settings = { ...settings, tunnelAll: false }
  visits.length = 0
  const save = (url, account) => attempt(`window.moho.downloadMedia('${url}', 'x.png', ${JSON.stringify(account)}).then((r) => r.error || 'saved')`)
  const saved = await save(`${at}/x.png`, 'irc:plain')
  check('nothing is fetched from this machine for a download', /does not fetch from this computer/.test(saved) && visits.length === 0, saved)
  const copied = await attempt(`window.moho.copyImage('${at}/x.png', undefined, 'irc:plain').then((r) => r.error || 'copied')`)
  check('nor for a picture to copy', /does not fetch from this computer/.test(copied) && visits.length === 0, copied)
  const ownServer = await save(`${mine}/x.png`, 'irc:plain')
  check("a server of the person's own is", ownServer === 'saved' && homeVisits.includes('/x.png'), ownServer)
  const moved = await save(`${mine}/moved.png`, 'irc:plain')
  check('but not where it sends one on to', moved !== 'saved' && homeVisits.includes('/moved.png') && visits.length === 0, moved)
  const strict = await save('http://pictures.example/x.png', 'xmpp:me@example.org')
  check('an account held to Tor has its pictures saved through it', strict === 'saved' && viaProxy.join() === 'pictures.example', `${strict}, asked for ${viaProxy}`)
  viaProxy.length = 0
  const unnamed = await save('http://elsewhere.example/x.png')
  check('and so has a picture nobody says the account of', unnamed === 'saved' && viaProxy.join() === 'elsewhere.example', unnamed)
  viaProxy.length = 0
  const drawn = await attempt(`fetch('moho-routed://fetch/?u=' + encodeURIComponent('http://drawn.example/x.png')).then((r) => r.status + ' ' + r.headers.get('content-type'))`)
  check('what the window draws for such an account still comes that way', drawn === '200 image/png' && viaProxy.join() === 'drawn.example', drawn)
  viaProxy.length = 0
  const inward = await save('http://pictures.example/inward', 'xmpp:me@example.org')
  const literal = await save(`${at}/x.png`, 'xmpp:me@example.org')
  check('nothing on the route leads back to this machine', inward !== 'saved' && literal !== 'saved' && viaProxy.join() === 'pictures.example' && visits.length === 0, `${inward}; ${literal}; asked for ${viaProxy}`)
  check('the size of a file nobody chose is not said', (await attempt(`window.moho.fileSize('/etc/hostname')`)) === null)
} catch (e) {
  if (!process.argv.includes('--guards-only')) check('the run finished', false, e.message)
} finally {
  await stop()
  web.close()
  home2.close()
  proxy.close()
  ;(await fake)?.close()
}
const failed = results.filter((ok) => !ok).length
console.log(`${results.length - failed} of ${results.length} as they should be`)
process.exit(failed ? 1 : 0)
