#!/usr/bin/env node
/**
 * A whole Google Meet call without Google: the real hidden page, its bridge script (src/shared/meetpage.js) and the
 * window's `GoogleMeetCall`, against a stand-in for Meet's page (scripts/callcheck/meet/page.js).
 *
 * Every address is answered inside the process and anything else is a failure; no account, no network, and no microphone,
 * camera or screen of this machine - tones and coloured pictures stand in for them, and are looked for at the other end.
 * No window is shown.
 *
 *   npx electron-vite build && node scripts/check-googlemeet.mjs
 */
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const from = path.join(root, 'scripts/callcheck/meet')
// Beside out/preload, where the bridge looks for its preload.
const out = path.join(root, 'out/meetcheck')
if (!fs.existsSync(path.join(root, 'out/preload/meetbridge.js'))) throw new Error('build first: npx electron-vite build')
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
const shared = { bundle: true, logLevel: 'warning', external: ['electron'] }
await build({ ...shared, entryPoints: [path.join(from, 'main.ts'), path.join(from, 'preload.ts')], platform: 'node', format: 'cjs', outdir: out })
await build({ ...shared, entryPoints: [path.join(from, 'window.ts')], format: 'iife', outdir: out })
fs.copyFileSync(path.join(from, 'page.js'), path.join(out, 'page.js'))

const run = (part) =>
  new Promise((resolve) => {
    const lines = []
    const env = { ...process.env, MEETCHECK_DIR: out, MEETCHECK_PART: part }
    const child = spawn(electron, ['--ozone-platform-hint=auto', path.join(out, 'main.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(() => child.kill('SIGKILL'), 240_000)
    const take = (chunk) => lines.push(chunk.toString())
    child.stdout.on('data', take)
    child.stderr.on('data', (chunk) => process.env.MEETCHECK_LOUD && take(chunk))
    child.on('close', (code) => {
      clearTimeout(timer)
      console.log(`--- ${part}\n${lines.join('')}`)
      resolve(code === 0)
    })
  })
const wanted = process.argv[2] ? [process.argv[2]] : ['call', 'endings', 'strange']
const went = await Promise.all(wanted.map(run))
fs.rmSync(out, { recursive: true, force: true })
console.log(went.every(Boolean) ? 'all well' : 'something is wrong')
process.exit(went.every(Boolean) ? 0 : 1)
