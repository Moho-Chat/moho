#!/usr/bin/env node
/**
 * A Telegram call between two people, both ends of it on this machine, with nobody called and Telegram never spoken to.
 *
 * Two windows' worth of media (src/renderer/src/lib/telegramcall.ts) run in one hidden Electron page with Chromium's
 * made-up microphone and camera; everything they say to each other goes through the daemon's own signaling, both ends of
 * it: encrypted with an agreed key, framed, dropped on the way and sent again (nobilis `telegram::calls`, whose ignored
 * test `bridge` speaks it over stdin).
 *
 *   node scripts/check-telegram-call.mjs [--web-a /path/to/telegram-tt] [--only 0] [--sdp]
 *
 * With a checkout of Telegram Web A, its own engine is also put at either end against moho's.
 */

import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'
import { build } from 'esbuild'

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname))
const at = process.argv.indexOf('--web-a')
const webA = at > 0 ? path.resolve(process.argv[at + 1]) : null

// The daemon's test binary, as cargo last built it (or builds it now).
const built = execFileSync('cargo', ['test', '--release', '--no-run', '--message-format=json'], {
  cwd: path.join(root, 'nobilis'),
  maxBuffer: 1 << 28,
  stdio: ['ignore', 'pipe', 'ignore']
})
const bridge = built
  .toString()
  .split('\n')
  .filter((l) => l.includes('"compiler-artifact"'))
  .map((l) => JSON.parse(l))
  .filter((a) => a.executable && a.profile.test && a.target.name === 'nobilis')
  .map((a) => a.executable)
  .find((exe) => execFileSync(exe, ['--list', '--ignored']).toString().includes('calls::tests::bridge'))
if (!bridge) throw new Error("the daemon's tests have no bridge in them")

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moho-telegram-call-'))
const bundle = (contents, name, extra = {}) =>
  build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, format: 'iife', globalName: name, footer: { js: `window.${name} = ${name}` }, platform: 'browser', outfile: path.join(dir, `${name}.js`), logLevel: 'error', ...extra })
await bundle(`export { TelegramCall } from './src/renderer/src/lib/telegramcall'`, 'moho')
// Twice, since it keeps the one call it can have in its module.
for (const name of webA ? ['webA', 'webB'] : []) {
  await bundle(`export * from '${webA}/src/lib/vibecalls/phone/phoneCall'`, name, {
    plugins: [
      {
        name: 'quiet',
        setup: (b) => {
          b.onLoad({ filter: /src\/config\.ts$/ }, () => ({ contents: 'export const DEBUG_CALLS = false; export const DEBUG = false', loader: 'ts' }))
          b.onLoad({ filter: /src\/util\/debugConsole\.ts$/ }, () => ({ contents: 'export function logDebugMessage() {}', loader: 'ts' }))
        }
      }
    ]
  })
}

/** What runs in the page. */
async function page(bridge, dump, scenarios) {
  const { spawn } = require('node:child_process')
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const lines = []
  const say = (line) => lines.push(line)
  const until = async (what, test, ms = 7000) => {
    const end = performance.now() + ms
    for (;;) {
      if (await test()) return
      if (performance.now() > end) throw new Error(`not in ${ms / 1000} s: ${what}`)
      await sleep(100)
    }
  }
  // Every connection made, so what arrives on it can be read whichever engine made it.
  const made = []
  const Real = window.RTCPeerConnection
  window.RTCPeerConnection = class extends Real {
    constructor(...args) {
      super(...args)
      made.push(this)
      // Played, as the window plays it: Chromium decodes nothing nobody listens to or looks at.
      this.addEventListener('track', (e) => {
        const el = Object.assign(document.createElement(e.track.kind), { autoplay: true, muted: e.track.kind === 'video', srcObject: new MediaStream([e.track]) })
        document.body.append(el)
      })
    }
  }
  /** Frames shown and sound heard at one end so far. */
  const got = async (pc) => {
    const out = { frames: 0, sound: 0, packets: 0 }
    for (const r of (await pc.getStats()).values()) {
      if (r.type !== 'inbound-rtp') continue
      out.packets += r.packetsReceived
      if (r.kind === 'video') out.frames += r.framesDecoded ?? 0
      else out.sound += r.totalAudioEnergy ?? 0
    }
    return out
  }
  const screen = () => {
    const c = Object.assign(document.createElement('canvas'), { width: 800, height: 600 })
    let n = 0
    const draw = () => {
      const g = c.getContext('2d')
      g.fillStyle = `hsl(${(n += 7) % 360} 80% 50%)`
      g.fillRect(0, 0, 800, 600)
    }
    draw()
    setInterval(draw, 50)
    return c.captureStream(20)
  }

  /** One end, moho's engine or Web A's, behind the same few calls. */
  const ends = {
    moho: (say) => {
      const seen = { connected: false, errors: [] }
      const call = new moho.TelegramCall('1', 'telegram:1000', { userId: '7', name: 'Ada' }, {
        say,
        onConnected: (c) => (seen.connected = c),
        onChange: () => {},
        onError: (m) => seen.errors.push(m)
      })
      return {
        seen,
        start: (outgoing, video) => call.start({ outgoing, video, p2p: true, iceServers: [], muted: false }),
        hear: (m) => call.receive(m),
        camera: async (on) => { if (call.cameraOn !== on) await call.toggleCamera() },
        screen: (on) => call.setScreen(on ? screen() : null),
        mute: (m) => call.setMuted(m),
        restart: () => { call.pc.restartIce(); call.wantOffer() },
        shows: () => {
          const [them, theirScreen] = call.people()
          return { voice: !!them?.stream.getAudioTracks().length, camera: !!them?.hasVideo, screen: !!theirScreen, muted: !!them?.muted }
        },
        stop: () => call.leave()
      }
    },
    webA: (say, webA = window.webA) => {
      const seen = { connected: false, errors: [] }
      const pending = []
      let up = false
      let remote = {}
      return {
        seen,
        start: async (outgoing, video) => {
          const done = webA.joinPhoneCall([], say, outgoing, video, true, (u) => {
            if (u['@type'] === 'updatePhoneCallConnectionState') seen.connected = u.connectionState === 'connected'
            if (u['@type'] === 'updatePhoneCallMediaState') remote = u
          })
          up = true
          for (const m of pending.splice(0)) void webA.processSignalingMessage(m)
          await done
        },
        hear: (m) => (up ? void webA.processSignalingMessage(m) : pending.push(m)),
        camera: (on) => webA.toggleStreamP2p('video', on),
        screen: (on) => webA.toggleStreamP2p('presentation', on),
        mute: (m) => webA.toggleStreamP2p('audio', !m),
        shows: () => {
          const s = webA.getStreams() ?? {}
          return { voice: !!s.audio, camera: !!s.video && remote.videoState !== 'inactive', screen: !!s.presentation && remote.screencastState !== 'inactive', muted: !!remote.isMuted }
        },
        stop: () => webA.stopPhoneCall()
      }
    },
    webB: (say) => ends.webA(say, window.webB)
  }
  navigator.mediaDevices.getDisplayMedia = async () => screen()

  let failed = 0
  for (const [aKind, bKind, video, drop] of scenarios) {
    say(`\n${aKind} calls ${bKind}${video ? ' with video' : ''}${drop ? `, the first ${drop} packets lost` : ''}`)
    made.length = 0
    const child = spawn(bridge, ['--ignored', '--exact', 'backend::telegram::calls::tests::bridge', '--nocapture'])
    const write = (o) => child.stdin.write(`${JSON.stringify(o)}\n`)
    const sides = {}
    const said = []
    let emojis
    let rest = ''
    child.stdout.on('data', (d) => {
      const lines = (rest + d).split('\n')
      rest = lines.pop()
      for (const l of lines) {
        const m = l.indexOf('@bridge ')
        if (m < 0) continue
        const o = JSON.parse(l.slice(m + 8))
        if (o.ready) emojis = o.ready
        else sides[o.side].hear(o.hear)
      }
    })
    for (const [side, kind] of [['a', aKind], ['b', bKind]]) {
      sides[side] = ends[kind]((message) => {
        said.push(`${side} ${message['@type']} ${message.exchangeId ?? ''} ${(message.contents ?? []).map((c) => c.type)}`)
        write({ side, say: message })
      })
    }
    // Called, Web A drops what it was receiving when either end describes itself again: only the voice is asked of it.
    const theirs = (what) => !what.startsWith('the two ends') && !what.startsWith('they connect') && !what.startsWith('nothing went')
    const step = async (what, work, tests) => {
      // Looking closely at one failure: what comes after it is not worth waiting for.
      if (dump && failed) return
      const begun = performance.now()
      try {
        await work()
        for (const [name, test, ms] of tests) await until(name, test, ms)
        say(`  ok   ${what} (${((performance.now() - begun) / 1000).toFixed(1)} s)`)
      } catch (e) {
        // What Web A, being called, does not manage with itself either (see --baseline).
        if (bKind === 'webA' && theirs(what)) return say(`  --   ${what}: ${e.message}. Web A called by Web A does not either`)
        failed++
        say(`  FAIL ${what}: ${e.message}`)
        say(said.slice(-14).map((l) => `         ${l}`).join('\n'))
        say(`         a shows ${JSON.stringify(sides.a.shows())}, b shows ${JSON.stringify(sides.b.shows())}, states ${made.map((p) => `${p.connectionState}/${p.signalingState}`)}, arrived ${JSON.stringify(await Promise.all(made.map(got)))}`)
        if (dump) {
          for (const p of made) {
            for (const r of (await p.getStats()).values()) {
              if (/^(in|out)bound-rtp$/.test(r.type)) say(`         ${r.type} ${r.kind} mid ${r.mid} ssrc ${r.ssrc} codec ${r.codecId} packets ${r.packetsSent ?? r.packetsReceived} frames ${r.framesEncoded ?? r.framesDecoded} keyframes ${r.keyFramesEncoded ?? r.keyFramesDecoded} pli ${r.pliCount} fir ${r.firCount} nack ${r.nackCount} active ${r.active} ${r.encoderImplementation ?? r.decoderImplementation ?? ''}`)
              if (r.type === 'inbound-rtp' && r.kind === 'video') say(`         ${JSON.stringify(r)}`)
              if (r.type === 'transport') say(`         transport received ${r.packetsReceived} sent ${r.packetsSent}`)
            }
          }
        }
        if (dump) for (const p of made) for (const d of [p.localDescription, p.remoteDescription]) say(`--- ${d.type}\n${d.sdp}`)
      }
    }
    /** More of it arrives than had: pictures that move, sound that is there. */
    const more = (index, key) => {
      let was
      return async () => {
        const now = (await got(made[index]))[key]
        was ??= now
        return now > was + (key === 'frames' ? 5 : 0.0001)
      }
    }
    const { a, b } = sides
    await step('the two ends agree on a key and its emojis', async () => {}, [['ready', () => emojis?.a.length === 4 && `${emojis.a}` === `${emojis.b}`]])
    if (drop) write({ drop })
    await step(
      'they connect, and each hears the other',
      async () => {
        await Promise.all([a.start(true, video), b.start(false, video)])
      },
      [
        ['connected', () => a.seen.connected && b.seen.connected, 15000],
        ['a hears b', more(0, 'sound')],
        ['b hears a', more(1, 'sound')]
      ]
    )
    if (video) {
      await step('each sees the other', async () => {}, [['a sees b', () => a.shows().camera], ['b sees a', () => b.shows().camera], ['pictures at a', more(0, 'frames')], ['pictures at b', more(1, 'frames')]])
    } else {
      await step('nobody is shown before a camera is on', async () => {}, [['no picture', () => !a.shows().camera && !b.shows().camera]])
      await step('a turns a camera on', () => a.camera(true), [['b sees it', () => b.shows().camera], ['pictures', more(1, 'frames')]])
      await step('b turns a camera on', () => b.camera(true), [['a sees it', () => a.shows().camera], ['pictures', more(0, 'frames')]])
    }
    await step('a mutes', () => a.mute(true), [['b is told', () => b.shows().muted]])
    await step('a unmutes', () => a.mute(false), [['b is told', () => !b.shows().muted], ['sound', more(1, 'sound')]])
    await step('a shares a screen in place of the camera', () => a.screen(true), [
      // Web A shows a screen that comes alone in the camera's place.
      ['b sees a screen', () => b.shows().screen || (bKind === 'webA' && b.shows().camera)],
      ['pictures', more(1, 'frames')]
    ])
    if (aKind === 'moho' && bKind === 'moho') {
      await step('the camera went off with it', async () => {}, [['no camera', () => !b.shows().camera]])
    }
    await step('a stops the screen and turns the camera on again', async () => { await a.screen(false); await a.camera(true) }, [['b sees the camera', () => b.shows().camera], ['pictures', more(1, 'frames')]])
    await step('b turns the camera off', () => b.camera(false), bKind === 'moho' && aKind === 'moho' ? [['a sees none', () => !a.shows().camera]] : [])
    if (aKind === 'moho' && bKind === 'moho') {
      await step('both turn a picture on at the same moment', async () => { await a.camera(false); await sleep(300); await Promise.all([a.screen(true), b.screen(true)]) }, [
        ['a sees a screen', () => a.shows().screen],
        ['b sees a screen', () => b.shows().screen],
        ['pictures at a', more(0, 'frames')],
        ['pictures at b', more(1, 'frames')]
      ])
      await step('the way between them is found anew', () => a.restart(), [['pictures at b', more(1, 'frames')], ['sound at a', more(0, 'sound')], ['settled', () => made.every((p) => p.signalingState === 'stable' && p.connectionState === 'connected')]])
    }
    await step('nothing went wrong on the way', async () => {}, [[`errors: ${[...a.seen.errors, ...b.seen.errors]}`, () => !a.seen.errors.length && !b.seen.errors.length, 0]])
    await a.stop()
    await b.stop()
    child.kill()
  }
  return { failed, text: lines.join('\n') }
}

const only = process.argv.indexOf('--only')
const scenarios = [
  ['moho', 'moho', false, 0],
  ['moho', 'moho', true, 3],
  ...(webA ? [['moho', 'webA', false, 0], ['webA', 'moho', false, 0], ['moho', 'webA', true, 0], ['webA', 'moho', true, 0]] : []),
  ...(webA && process.argv.includes('--baseline') ? [['webA', 'webB', false, 0], ['webA', 'webB', true, 0]] : [])
].filter((_, i) => only < 0 || i === Number(process.argv[only + 1]))
fs.writeFileSync(path.join(dir, 'page.html'), `<!doctype html><meta charset="utf-8"><script src="moho.js"></script>${webA ? '<script src="webA.js"></script><script src="webB.js"></script>' : ''}`)
fs.writeFileSync(path.join(dir, 'package.json'), '{"main":"main.js"}')
fs.writeFileSync(
  path.join(dir, 'main.js'),
  `const { app, BrowserWindow } = require('electron')
app.setPath('userData', ${JSON.stringify(path.join(dir, 'data'))})
const one = async (i) => {
  // Each in a page of its own, so they run side by side.
  const w = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false, partition: 'call' + i } })
  const warned = []
  w.webContents.on('console-message', (e) => { if ((e.level === 'warning' || e.level === 'error') && !e.message.includes('Electron Security')) warned.push('  page: ' + e.message) })
  await w.loadFile('page.html')
  const done = await w.webContents.executeJavaScript(${JSON.stringify(`(${page})(${JSON.stringify(bridge)}, ${process.argv.includes('--sdp')}, [${JSON.stringify(scenarios)}[INDEX]])`)}.replace('[INDEX]', '[' + i + ']'), true).catch((e) => ({ failed: 1, text: String(e) }))
  console.log([done.text, ...warned].join('\\n'))
  return done.failed
}
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  const failed = (await Promise.all(${JSON.stringify(scenarios.map((_, i) => i))}.map(one))).reduce((a, b) => a + b, 0)
  console.log(failed ? '\\n' + failed + ' failed' : '\\nall of it holds')
  app.exit(failed ? 1 : 0)
})`
)
const child = spawn(electronPath, [...(process.env.CHROMIUM_FLAGS?.split(' ') ?? []), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--mute-audio', dir], { stdio: 'inherit' })
child.on('exit', (code) => {
  fs.rmSync(dir, { recursive: true, force: true })
  process.exit(code ?? 1)
})
