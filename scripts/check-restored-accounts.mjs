#!/usr/bin/env node
/**
 * An accounts file that was sealed and has an unsealed one in its place (issue 372, D8), with the real daemon and the
 * real app: headless, in a scratch home, with one invented IRC account on a port of this machine nothing listens on.
 *
 *   npx electron-vite build && (cd nobilis && cargo build --release) && node scripts/check-restored-accounts.mjs
 */
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { launchApp, root, sleep } from './lib/harness.mjs'

const binary = path.join(root, 'nobilis', 'target', 'release', 'nobilis')
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`)
}
const account = (nick) => `[[account]]\nnick = "${nick}"\nhost = "127.0.0.1"\nport = 1\nssl = false\n`

/** As the app starts the daemon: the same scratch folders, and nothing of this user's. */
const envOf = (scratch) => ({
  ...process.env,
  HOME: scratch,
  XDG_CONFIG_HOME: path.join(scratch, 'config'),
  XDG_CACHE_HOME: path.join(scratch, 'cache'),
  XDG_DATA_HOME: path.join(scratch, 'data'),
  XDG_STATE_HOME: path.join(scratch, 'state'),
  XDG_RUNTIME_DIR: path.join(scratch, 'run')
})
const run = (scratch, seconds, args = []) => spawnSync('timeout', ['-s', 'TERM', String(seconds), binary, ...args], { env: envOf(scratch), encoding: 'utf8' })

/** One start that seals the file, then an unsealed one put in its place. */
let sealed
function seed(scratch) {
  const dir = path.join(scratch, 'config', 'nobilis')
  const file = path.join(dir, 'accounts.toml')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(file, account('wren'))
  run(scratch, 3)
  sealed = fs.readFileSync(file)
  fs.writeFileSync(file, account('mallory'))
}

function ask(scratch, method) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(path.join(scratch, 'run', 'nobilis', 'nobilis.sock'), () => sock.write(JSON.stringify({ id: 1, method, params: {} }) + '\n'))
    let said = ''
    sock.on('error', reject)
    sock.on('data', (chunk) => {
      said += chunk
      for (const line of said.split('\n').slice(0, -1)) {
        const msg = JSON.parse(line)
        if (msg.id === 1) {
          sock.destroy()
          resolve(msg.result ?? msg.error)
        }
      }
    })
  })
}

let scratch
let exited = false
const logs = () =>
  fs
    .readdirSync(scratch, { recursive: true })
    .filter((f) => String(f).endsWith('.log'))
    .map((f) => fs.readFileSync(path.join(scratch, String(f)), 'utf8'))
    .join('\n')

// Read all along: the app may quit, and its folder go, before the harness has seen its window.
let log = ''
const reading = setInterval(() => {
  try {
    log = logs() || log
  } catch {
    /* not there yet, or gone */
  }
}, 100)
const launched = launchApp({
  env: { MOHO_UI_SHOTS: '1', MOHO_DIALOG_ANSWERS: 'cancel', WAYLAND_DISPLAY: '', DISPLAY: '', HYPRLAND_INSTANCE_SIGNATURE: '' },
  args: ['--ozone-platform=headless', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
  seed: (at) => {
    scratch = at
    seed(at)
  }
}).catch(() => null)
try {
  check('the first start sealed the file', !sealed.includes('wren'))
  for (let i = 0; i < 40 && !log.includes('moho quitting'); i++) await sleep(250)
  const asked = log.split('\n').find((l) => l.includes('[ask] Your saved accounts were replaced')) ?? ''
  check('moho asks, and says what the choices are', asked.includes('Quit moho, Use the file that is there'), asked.slice(asked.indexOf('[ask]')))
  check('the safe answer quits', log.includes('moho quitting'))
} finally {
  clearInterval(reading)
  // The harness waits for a window for as long as it takes, and here there is none any more.
  const app = await Promise.race([launched, sleep(3000)])
  if (app) await app.stop()
  fs.rmSync(scratch, { recursive: true, force: true })
}

// The daemon on its own, for the other answer: the harness only ever gives the safe one.
const home = fs.mkdtempSync('/tmp/moho-restored-')
fs.mkdirSync(path.join(home, 'run'), { mode: 0o700 })
let child
try {
  seed(home)
  const file = path.join(home, 'config', 'nobilis', 'accounts.toml')
  const refused = run(home, 5)
  check('the daemon refuses to start, and says why in one line', refused.status === 78 && refused.stdout.includes('nobilis-startup-problem {'), `exit ${refused.status}`)
  check('the file is left as it was', fs.readFileSync(file, 'utf8') === account('mallory'))
  child = spawn(binary, ['--accept-restored'], { env: envOf(home), stdio: 'ignore' })
  child.on('exit', () => (exited = true))
  await sleep(2500)
  check('told to use it, it starts with it', !exited && JSON.stringify(await ask(home, 'listAccounts')).includes('mallory'))
  check('and seals it', !fs.readFileSync(file).includes('mallory'))
  check('it answers what it has to tell', Array.isArray(await ask(home, 'storageNotices')))
  await ask(home, 'shutdown')
  await sleep(1500)
  check('it stops when asked', exited)
  fs.rmSync(path.join(home, 'config', 'nobilis', 'vault.key'))
  const noKey = run(home, 5)
  check('without its key it says so, with nothing to accept', noKey.status === 78 && noKey.stdout.includes('"accept":null'), `exit ${noKey.status}`)
} finally {
  child?.kill('SIGKILL')
  fs.rmSync(home, { recursive: true, force: true })
}
process.exit(results.includes(false) ? 1 : 0)
