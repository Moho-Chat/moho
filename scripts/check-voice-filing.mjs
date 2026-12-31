#!/usr/bin/env node
/**
 * Drags a Discord server's channels, voice ones included, onto a heading made here and takes them out again: with made-up
 * servers, in a scratch home, without a Discord account and without a window on any screen.
 *
 *   npx electron-vite build && node scripts/check-voice-filing.mjs [output directory for pictures]
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, sleep, until } from './lib/harness.mjs'

const out = process.argv[2]
if (out) fs.mkdirSync(out, { recursive: true })
// No compositor to reach, so nothing can turn up on one.
for (const k of ['WAYLAND_DISPLAY', 'DISPLAY', 'HYPRLAND_INSTANCE_SIGNATURE']) delete process.env[k]
const { page, stop } = await launchApp({ env: { MOHO_UI_SHOTS: '1' }, args: ['--ozone-platform=headless', '--disable-gpu'] })
const ev = (code) => page.evaluate(code)
const shot = async (name) => {
  if (!out) return
  const { data } = await page.call('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 700, height: 620, scale: 1 } })
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'))
  console.log('wrote', path.join(out, name))
}
/** Each heading and what is under it, top to bottom. */
const outline = () => ev(`[...document.querySelectorAll('.bufferlist .category')].map((c) => {
  const text = (e) => (e?.innerText ?? '').replace(/\\s+/g, ' ').trim()
  const head = text(c.querySelector('.category-head .ellipsis')).toLowerCase() || '-'
  return head + ': ' + [...c.querySelectorAll('.buffer-row .buffer-name, .voice-channel-main .ellipsis')].map((e) => (e.closest('.voice-channel') ? '(' + text(e) + ')' : text(e))).join(' ')
})`)
const ROW = (name) => `[...document.querySelectorAll('.bufferlist .buffer-row, .bufferlist .voice-channel-main')].find((e) => e.querySelector('.ellipsis').innerText.trim() === ${JSON.stringify(name)})`
const HEAD = (name) => `[...document.querySelectorAll('.bufferlist .category-head')].find((e) => e.querySelector('.ellipsis').innerText.trim().toLowerCase() === ${JSON.stringify(name)})`
/** The drag events a browser sends, in turn; says whether the heading took it. */
const drag = async (row, heading, during) => {
  await ev(`(() => { window.__dt = new DataTransfer(); window.__row = ${ROW(row)}; if (!__row.draggable) throw new Error('not draggable'); __row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: __dt })) })()`)
  await sleep(100)
  const took = await ev(`(() => { const e = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: __dt }); ${HEAD(heading)}.dispatchEvent(e); return e.defaultPrevented })()`)
  await sleep(100)
  if (during) await shot(during)
  if (took) await ev(`${HEAD(heading)}.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: __dt }))`)
  await ev(`__row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: __dt }))`)
  await sleep(200)
  return took
}
try {
  await until(page, 'window.moho.rpc("listAccounts", {}).then(() => true)', 'the daemon')
  await sleep(1500)
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false })
  await ev(`(() => {
    const id = 'discord:1000', g = id + '|guild:2'
    const b = (name, category, position) => ({ id: id + '|Pixel Forge/#' + name, accountId: id, name: 'Pixel Forge/#' + name, kind: 'channel', groupId: g, category, position, unread: 0, mentions: 0, highlight: false, lastActivityTs: 0 })
    const buffers = [b('welcome', undefined, 0), b('general', 'Workshop', 10000), b('sprites', 'Workshop', 10010), b('showcase', 'Releases', 30000)]
    const p = (userId, nick) => ({ userId, nick, isSelf: false })
    window.__voice = [
      { id: '90', name: 'Lobby', userLimit: 0, category: null, position: 5000, members: [] },
      { id: '91', name: 'Bench', userLimit: 0, category: 'Workshop', position: 15000, members: [p('11', 'Ada'), p('12', 'Bo')] },
      { id: '92', name: 'Quiet corner', userLimit: 4, category: 'Workshop', position: 15010, members: [] }
    ].map((v) => ({ occupants: v.members.length, empty: !v.members.length, ...v }))
    window.__mohoShots.patch({
      accounts: [{ id, service: 'discord', displayName: 'Robin', state: 'connected' }],
      groups: [{ id: 'account:' + id, accountId: id, service: 'discord', kind: 'account', name: 'Robin', position: 1000 }, { id: g, accountId: id, service: 'discord', kind: 'guild', name: 'Pixel Forge', position: 1 }],
      buffers, activePanel: '', activeGroupId: g, activeBufferId: buffers[1].id })
  })()`)
  await sleep(1500)
  await ev(`window.__mohoShots.patch({ voiceChannels: window.__voice, voiceGuildId: '2', toasts: [] })`)
  await sleep(500)
  const own = ['-: welcome (Lobby)', 'workshop: general sprites (Bench) (Quiet corner)', 'releases: showcase']
  assert.deepEqual(await outline(), own)

  // A heading of one's own, made from the server's name.
  await ev(`document.querySelector('.group-title-name').click()`)
  await sleep(300)
  await ev(`[...document.querySelectorAll('.context-menu button, .menu-item, [role=menuitem]')].find((x) => x.innerText.includes('New category')).click()`)
  await sleep(300)
  // Its name is kept as it is. The field may have closed by itself: this window never has the focus.
  await ev(`document.querySelector('.category-name-field')?.blur()`)
  await sleep(300)

  assert.equal(await drag('Bench', 'releases'), false, "a server's own heading takes nothing")
  assert.equal(await drag('Bench', 'new category', 'voice-filing-drag.png'), true)
  assert.equal(await drag('Lobby', 'new category'), true)
  assert.equal(await drag('sprites', 'new category'), true)
  assert.deepEqual(await outline(), ['-: welcome', 'new category: sprites (Lobby) (Bench)', 'workshop: general (Quiet corner)', 'releases: showcase'])
  await shot('voice-filing-done.png')

  await ev(`${ROW('Bench')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 160, clientY: 160 }))`)
  await sleep(300)
  await shot('voice-filing-menu.png')
  await ev(`[...document.querySelectorAll('.context-menu button, .menu-item, [role=menuitem]')].find((x) => x.innerText.includes('Remove from category')).click()`)
  await sleep(300)
  assert.deepEqual(await outline(), ['-: welcome', 'new category: sprites (Lobby)', 'workshop: general (Bench) (Quiet corner)', 'releases: showcase'])
  console.log('ok: text and voice channels are filed, and taken out again')
} finally {
  await stop()
}
