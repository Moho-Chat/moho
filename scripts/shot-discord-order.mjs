#!/usr/bin/env node
/**
 * Photographs Discord's order and folders in the rail, and its voice channels under their headings, for issue 375: with
 * made-up servers and people, in a scratch home, without a Discord account and without a window on any screen.
 *
 *   npx electron-vite build && node scripts/shot-discord-order.mjs <output directory>
 */
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, sleep, until } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
fs.mkdirSync(out, { recursive: true })
// No compositor to reach, so nothing can turn up on one.
for (const k of ['WAYLAND_DISPLAY', 'DISPLAY', 'HYPRLAND_INSTANCE_SIGNATURE']) delete process.env[k]
const { page, stop } = await launchApp({ env: { MOHO_UI_SHOTS: '1' }, args: ['--ozone-platform=headless', '--disable-gpu'] })
const shot = async (name, clip) => {
  await sleep(500)
  const { data } = await page.call('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { scale: 1, x: 0, y: 0, ...clip } } : {}) })
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'))
  console.log('wrote', name)
}
const ev = (code) => page.evaluate(code)
/** What the rail reads, top to bottom, folders open or not. */
const rail = () => ev(`[...document.querySelectorAll('.server-rail [data-rail-ref], .server-rail .rail-tile[aria-label]')].map((e) => e.getAttribute('aria-label')).filter((x, i, l) => l.indexOf(x) === i)`)
const list = () => ev(`[...document.querySelectorAll('.bufferlist .category-head, .bufferlist .buffer-row, .bufferlist .voice-channel-main, .bufferlist .voice-member, .bufferlist .voice-faces')].map((e) => (e.classList.contains('voice-faces') ? '    faces: ' + e.title : (e.classList.contains('category-head') ? '' : e.classList.contains('voice-member') ? '    ' : '  ') + e.innerText.replace(/\\s+/g, ' ').trim()))`)
const menu = (label) => ev(`(() => { const t = [...document.querySelectorAll('.server-rail .rail-tile')].find((x) => x.getAttribute('aria-label') === ${JSON.stringify(label)}); t?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 120 })); return !!t })()`)
const pick = (label) => ev(`(() => { const b = [...document.querySelectorAll('.context-menu button, .menu-item, [role=menuitem]')].find((x) => x.innerText.includes(${JSON.stringify(label)})); b?.click(); return !!b })()`)
try {
  await until(page, 'window.moho.rpc("listAccounts", {}).then(() => true)', 'the daemon')
  await sleep(1500)
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1100, height: 860, deviceScaleFactor: 1, mobile: false })
  await ev(`(() => {
    const id = 'discord:1000'
    const s = window.__mohoShots
    const g = (n) => id + '|guild:' + n
    const guild = (n, name, position) => ({ id: g(n), accountId: id, service: 'discord', kind: 'guild', name, position })
    const groups = [
      { id: 'account:' + id, accountId: id, service: 'discord', kind: 'account', name: 'Robin', position: 1000 },
      guild(1, 'Harbour Radio', 0), guild(2, 'Pixel Forge', 1), guild(3, 'Tabletop Tuesday', 2), guild(4, 'Speedrun Shed', 3),
      guild(5, 'Allotment Club', 4), guild(6, 'Open Maps', 5), guild(7, 'Rust Evenings', 6), guild(8, 'Birdwatch', 7)]
    const b = (name, category, position, extra = {}) => ({ id: id + '|Pixel Forge/#' + name, accountId: id, name: 'Pixel Forge/#' + name, kind: 'channel', groupId: g(2), category, position, unread: 0, mentions: 0, highlight: false, lastActivityTs: 0, ...extra })
    const buffers = [b('welcome', undefined, 0), b('general', 'Workshop', 10000), b('sprites', 'Workshop', 10010, { unread: 3 }), b('showcase', 'Releases', 30000), b('changelog', 'Releases', 30010),
      ...[1, 3, 4, 5, 6, 7, 8].map((n) => ({ ...b('general', undefined, 0), id: id + '|' + n + '/#general', name: n + '/#general', groupId: g(n) }))]
    const p = (userId, nick, x = {}) => ({ userId, nick, isSelf: false, ...x })
    window.__voice = [
      { id: '90', name: 'Lobby', userLimit: 0, category: null, position: 5000, members: [] },
      { id: '91', name: 'Bench', userLimit: 0, category: 'Workshop', position: 15000, members: [p('11', 'Ada'), p('12', 'Bo', { muted: true }), p('13', 'Cleo', { streaming: true })] },
      { id: '92', name: 'Quiet corner', userLimit: 4, category: 'Workshop', position: 15010, members: [] },
      { id: '93', name: 'Friday talk', userLimit: 0, stage: true, topic: 'Drawing with sixteen colours', category: 'Talks', position: 25000, members: [p('14', 'Dee'), p('15', 'Eli', { suppressed: true })] },
      { id: '94', name: 'Late shift', userLimit: 0, category: 'Talks', position: 25010, members: [] }
    ].map((v) => ({ occupants: v.members.length, empty: !v.members.length, ...v }))
    s.patch({
      accounts: [{ id, service: 'discord', displayName: 'Robin', state: 'connected' }], groups, buffers, activePanel: '',
      discordFolders: { [id]: [
        { id: id + '|folder:5', name: 'Making things', colour: '#e67e22', members: [g(2), g(3)] },
        { id: id + '|folder:6', name: 'Outdoors', colour: '#3ba55d', members: [g(5), g(6), g(8)] }] },
      activeGroupId: g(2), activeBufferId: buffers[1].id })
  })()`)
  await sleep(1500)
  const click = (label) => ev(`(() => { const t = [...document.querySelectorAll('.server-rail .rail-tile')].find((x) => x.getAttribute('aria-label') === ${JSON.stringify(label)}); t?.click(); return !!t })()`)
  await click('Robin')
  await sleep(300)
  await click('Making things')
  await sleep(300)
  await ev(`window.__mohoShots.store.selectGroup('discord:1000|guild:2')`)
  await sleep(1000)
  await ev(`window.__mohoShots.patch({ voiceChannels: window.__voice, voiceGuildId: '2', toasts: [] })`)
  await sleep(500)
  console.log('rail:', JSON.stringify(await rail()))
  console.log((await list()).join('\n'))
  await shot('discord-order-and-voice.png', { width: 700, height: 860 })

  for (const h of ['Workshop', 'Talks']) await ev(`[...document.querySelectorAll('.category-head')].find((x) => x.innerText.toLowerCase().includes(${JSON.stringify(h.toLowerCase())}))?.click()`)
  await sleep(300)
  console.log('--- folded\n' + (await list()).join('\n'))
  await shot('discord-voice-folded.png', { width: 700, height: 860 })

  console.log('menu:', await menu('Robin'))
  await shot('discord-order-menu.png', { width: 700, height: 500 })
  console.log('own order:', await pick('Use My Own Order'))
  await sleep(500)
  console.log('rail:', JSON.stringify(await rail()))
  await menu('Robin')
  await sleep(200)
  console.log("back to Discord's:", await pick("Use Discord's Order and Folders"))
  await sleep(500)
  console.log('rail:', JSON.stringify(await rail()))
} finally {
  await stop()
}
