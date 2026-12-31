#!/usr/bin/env node
/**
 * Arranges a Discord server's list by hand - channels under any heading and in any order, headings taken away - and puts
 * it all back: with made-up servers, in a scratch home, without a Discord account and without a window on any screen.
 *
 *   npx electron-vite build && node scripts/check-channel-arrangement.mjs [output directory for pictures]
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
  const { data } = await page.call('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 700, height: 520, scale: 1 } })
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
/** The drag events a browser sends, in turn, onto a heading or (`edge`) the upper or lower half of a row. */
const drag = async (row, target, { edge, during } = {}) => {
  await ev(`(() => { window.__dt = new DataTransfer(); window.__row = ${ROW(row)}; if (!__row.draggable) throw new Error('not draggable'); __row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: __dt })) })()`)
  await sleep(60)
  const send = (type) =>
    ev(`(() => {
      const onto = ${edge ? ROW(target) : HEAD(target)}
      const box = (${edge ? 'onto.closest("[data-channel]")' : 'onto'}).getBoundingClientRect()
      const e = new DragEvent('${type}', { bubbles: true, cancelable: true, dataTransfer: __dt, clientX: box.left + 20, clientY: ${edge === 'after' ? 'box.bottom - 2' : 'box.top + 2'} })
      onto.dispatchEvent(e)
      return e.defaultPrevented
    })()`)
  assert.equal(await send('dragover'), true, `${target} takes ${row}`)
  await sleep(60)
  if (during) await shot(during)
  await send('drop')
  await ev(`__row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: __dt }))`)
  await sleep(100)
}
/** Right-clicks something, picks an entry, and says what the menu offered. */
const menu = async (on, pick, picture) => {
  await ev(`(() => { const b = (${on}).getBoundingClientRect(); (${on}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 90, clientY: b.top + 12 })) })()`)
  await sleep(200)
  return choose(pick, picture)
}
const ENTRIES = `[...document.querySelectorAll('.context-menu button')]`
const choose = async (pick, picture) => {
  if (picture) await shot(picture)
  const offered = await ev(`${ENTRIES}.map((b) => b.innerText.replace(/\\s+/g, ' ').trim())`)
  if (pick) assert.ok(await ev(`(() => { const b = ${ENTRIES}.find((x) => x.innerText.includes(${JSON.stringify(pick)})); b?.click(); return !!b })()`), `${pick} is offered, among ${offered}`)
  await sleep(200)
  return offered
}
const nameMenu = async (pick, picture) => {
  await ev(`document.querySelector('.group-title-name').click()`)
  await sleep(200)
  return choose(pick, picture)
}
try {
  await until(page, 'window.moho.rpc("listAccounts", {}).then(() => true)', 'the daemon')
  await sleep(1500)
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false })
  await ev(`(() => {
    const id = 'discord:1000', g = id + '|guild:2'
    const b = (name, category, position) => ({ id: id + '|Pixel Forge/#' + name, accountId: id, name: 'Pixel Forge/#' + name, kind: 'channel', groupId: g, category, remoteId: 'ch-' + name, position, unread: 0, mentions: 0, highlight: false, lastActivityTs: 0 })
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

  // No gap between two rows: let go anywhere below a heading, a channel lands beside one.
  const gaps = await ev(`[...document.querySelectorAll('.bufferlist .category')].flatMap((c) => { const r = [...c.querySelectorAll('.channel-slot')].map((e) => e.getBoundingClientRect()); return r.slice(1).map((b, i) => b.top - r[i].bottom) })`)
  assert.ok(gaps.length > 0 && gaps.every((g) => Math.abs(g) < 0.5), `gaps between rows: ${gaps}`)

  // Channels go under the server's own headings, beside any row, with none of one's own made.
  await drag('sprites', 'showcase', { edge: 'before', during: 'arrange-1-between.png' })
  await drag('Bench', 'releases', { during: 'arrange-2-heading.png' })
  await drag('Lobby', 'welcome', { edge: 'before' })
  assert.deepEqual(await outline(), ['-: (Lobby) welcome', 'workshop: general (Quiet corner)', 'releases: sprites showcase (Bench)'])

  // One of one's own, from the server's name.
  await nameMenu('New category')
  // Its name is kept as it is. The field may have closed by itself: this window never has the focus.
  await ev(`document.querySelector('.category-name-field')?.blur()`)
  await sleep(200)
  await drag('general', 'new category')
  await drag('Quiet corner', 'general', { edge: 'before' })
  // A heading everything was taken out of stays, to be put in again or taken away.
  assert.deepEqual(await outline(), ['-: (Lobby) welcome', 'new category: (Quiet corner) general', 'workshop: ', 'releases: sprites showcase (Bench)'])
  await shot('arrange-3-moved.png')

  // The server's headings are taken away, and what is at home there goes above the rest.
  await menu(HEAD('workshop'), 'Remove', 'arrange-4-remove.png')
  assert.deepEqual(await outline(), ['-: (Lobby) welcome', 'new category: (Quiet corner) general', 'releases: sprites showcase (Bench)'])
  await menu(HEAD('releases'), 'Remove')
  assert.deepEqual(await outline(), ['-: (Lobby) (Bench) welcome sprites showcase', 'new category: (Quiet corner) general'])
  await nameMenu('Bring Back Removed Categories')
  assert.deepEqual(await outline(), ['-: (Lobby) welcome', 'new category: (Quiet corner) general', 'workshop: ', 'releases: showcase sprites (Bench)'])

  // Out of a heading and back where it was, from a row's menu.
  assert.ok(!(await menu(ROW('welcome'))).some((l) => /category|Put back/.test(l)), 'welcome is where it belongs')
  await ev(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await sleep(200)
  await menu(ROW('Bench'), 'Remove from category', 'arrange-5-row.png')
  await menu(ROW('general'), 'Put back where Discord has it')
  assert.deepEqual(await outline(), ['-: (Lobby) (Bench) welcome', 'new category: (Quiet corner)', 'workshop: general', 'releases: showcase sprites'])

  // A renamed server keeps its places; its channels' own ids do not change.
  await ev(`(() => { const s = window.__mohoShots; const b = s.state().buffers.map((x) => ({ ...x, id: x.id.replace('Pixel Forge', 'Pixel Foundry'), name: x.name.replace('Pixel Forge', 'Pixel Foundry') })); s.patch({ buffers: b, activeBufferId: b[1].id }) })()`)
  await sleep(300)
  assert.deepEqual(await outline(), ['-: (Lobby) (Bench) welcome', 'new category: (Quiet corner)', 'workshop: general', 'releases: showcase sprites'])

  // And everything as Discord has it, once asked twice.
  await nameMenu("Use Discord's Arrangement")
  await choose("Use Discord's Arrangement", 'arrange-6-reset.png')
  assert.deepEqual(await outline(), [own[0], 'new category: ', ...own.slice(1)])
  await menu(HEAD('new category'), 'Remove')
  assert.deepEqual(await outline(), own)
  assert.ok(!(await nameMenu()).some((l) => /Arrangement|Bring Back/.test(l)), 'nothing left to put back')
  console.log('ok: channels and headings are arranged by hand, and put back')
} finally {
  await stop()
}
