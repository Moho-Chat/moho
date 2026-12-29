#!/usr/bin/env node
/**
 * Photographs every page of Discord's server settings window for issue 375, plus the two-factor / captcha stop
 * banner with its button to discord.com: made-up server ("Harbour Radio") and invented people, in a scratch home,
 * without a Discord account and without a window on any screen.
 *
 *   npx electron-vite build && ulimit -c 0 && node scripts/shot-discord-server-settings.mjs <output directory> [dark|light, for a contrast theme]
 */
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, sleep, until } from './lib/harness.mjs'

const out = process.argv[2] ?? '.'
/** `dark` or `light`: as under a Windows contrast theme of that kind. */
const contrast = process.argv[3] ?? ''
fs.mkdirSync(out, { recursive: true })
for (const k of ['WAYLAND_DISPLAY', 'DISPLAY', 'HYPRLAND_INSTANCE_SIGNATURE', 'ELECTRON_RUN_AS_NODE']) delete process.env[k]

const { page, stop } = await launchApp({ env: { MOHO_UI_SHOTS: '1' }, args: ['--ozone-platform=headless', '--disable-gpu'] })
const ev = (code) => page.evaluate(code)
const shot = async (name) => {
  await sleep(450)
  const rect = await ev(`(() => {
    const m = document.querySelector('.stoat-server')
    if (!m) return null
    const r = m.getBoundingClientRect()
    return { x: Math.max(0, Math.floor(r.left - 16)), y: Math.max(0, Math.floor(r.top - 16)), width: Math.ceil(r.width + 32), height: Math.ceil(r.height + 32) }
  })()`)
  const { data } = await page.call('Page.captureScreenshot', { format: 'png', ...(rect ? { clip: { scale: 1, ...rect } } : {}) })
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'))
  console.log('wrote', name)
}
const clickTab = (label) =>
  ev(`(() => { const b = [...document.querySelectorAll('.room-settings-tab')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); b?.click(); return !!b })()`)

/** Left edge and width of every tool button, by its column: each column has to have one of each. */
const columns = async (page) => {
  const found = JSON.parse(await ev(`(() => {
    const at = {}
    for (const tools of document.querySelectorAll('.stoat-server .server-tools')) {
      if (tools.querySelector('.confirm-button')) continue
      for (const el of tools.children) {
        const r = (el.matches('button') ? el : el.querySelector('button')).getBoundingClientRect()
        const k = [...el.classList].find((c) => c.startsWith('tool-'))
        ;(at[k] ??= new Set()).add(r.left.toFixed(1) + '+' + r.width.toFixed(1))
      }
    }
    return JSON.stringify(Object.fromEntries(Object.entries(at).map(([k, v]) => [k, [...v]])))
  })()`))
  console.log(page, 'button columns:', JSON.stringify(found))
  if (!Object.keys(found).length || Object.values(found).some((v) => v.length !== 1)) throw new Error(`the buttons on ${page} do not line up`)
}
/** Presses the first Delete or Remove, pictures its question, and says no. */
const askDelete = async (name) => {
  await ev(`document.querySelector('.stoat-server .tool-delete button').click()`)
  await shot(name)
  await ev(`[...document.querySelectorAll('.stoat-server .confirm-button button')].find((b) => b.textContent.trim() === 'Cancel').click()`)
  await sleep(200)
}

try {
  await until(page, 'window.moho.rpc("listAccounts", {}).then(() => true)', 'the daemon')
  await sleep(1200)
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false })
  if (contrast) {
    await page.call('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-color-scheme', value: contrast }] })
  }

  await ev(`(() => {
    const id = 'discord:1000'
    const gid = id + '|guild:100'
    const bufId = id + '|Harbour Radio/#general'
    const now = Math.floor(Date.now() / 1000)
    const permissions = [
      { key: 'ADMINISTRATOR', label: 'Administrator (every permission, everywhere)', group: 'Server', channel: false },
      { key: 'MANAGE_GUILD', label: 'Manage the server', group: 'Server', channel: false },
      { key: 'MANAGE_CHANNELS', label: 'Manage channels', group: 'Server', channel: true },
      { key: 'MANAGE_ROLES', label: 'Manage roles and channel permissions', group: 'Server', channel: true },
      { key: 'VIEW_AUDIT_LOG', label: 'View the audit log', group: 'Server', channel: false },
      { key: 'KICK_MEMBERS', label: 'Kick members', group: 'Members', channel: false },
      { key: 'BAN_MEMBERS', label: 'Ban members', group: 'Members', channel: false },
      { key: 'MODERATE_MEMBERS', label: 'Time members out', group: 'Members', channel: false },
      { key: 'VIEW_CHANNEL', label: 'See the channel', group: 'Text', channel: true },
      { key: 'SEND_MESSAGES', label: 'Send messages', group: 'Text', channel: true },
      { key: 'MANAGE_MESSAGES', label: 'Delete others\\' messages', group: 'Text', channel: true },
      { key: 'ATTACH_FILES', label: 'Attach files', group: 'Text', channel: true },
      { key: 'CONNECT', label: 'Join calls', group: 'Voice', channel: true },
      { key: 'SPEAK', label: 'Speak', group: 'Voice', channel: true }
    ]
    const overview = {
      serverId: '100',
      name: 'Harbour Radio',
      description: 'Community radio schedules, studio notes, and listener chat at harbour.example.org.',
      iconUrl: null,
      can: {
        owner: false,
        server: true,
        channels: true,
        roles: true,
        permissions: true,
        bans: true,
        invites: true,
        revokeInvites: true,
        webhooks: false,
        audit: true,
        allPermissions: false
      },
      ownPermissions: ['MANAGE_GUILD', 'MANAGE_CHANNELS', 'MANAGE_ROLES', 'VIEW_AUDIT_LOG', 'BAN_MEMBERS', 'VIEW_CHANNEL', 'SEND_MESSAGES', 'MANAGE_MESSAGES', 'CONNECT', 'SPEAK'],
      canEditEveryone: true,
      categories: [
        { id: '200', title: 'Studio', position: 0, channels: ['201', '202', '203'] },
        { id: '210', title: 'Archive', position: 1, channels: ['211'] }
      ],
      channels: [
        { id: '199', name: 'welcome', description: 'Station rules and schedule', voice: false, channelType: 0, nsfw: false, slowmode: 0, position: 0, category: null, roles: [], default: { allow: ['VIEW_CHANNEL'], deny: ['SEND_MESSAGES'] } },
        { id: '201', name: 'general', description: 'Daily studio chat', voice: false, channelType: 0, nsfw: false, slowmode: 10, position: 0, category: '200', roles: [], default: { allow: [], deny: [] } },
        { id: '202', name: 'requests', description: 'Song requests for live shows', voice: false, channelType: 0, nsfw: false, slowmode: 30, position: 1, category: '200', roles: [], default: { allow: [], deny: [] } },
        { id: '203', name: 'On Air', description: '', voice: true, channelType: 2, nsfw: false, slowmode: 0, position: 0, category: '200', roles: [], default: { allow: [], deny: [] } },
        { id: '211', name: 'late-night', description: 'After-hours recordings', voice: false, channelType: 0, nsfw: true, slowmode: 0, position: 0, category: '210', roles: [], default: { allow: [], deny: [] } }
      ],
      roles: [
        { id: '301', name: 'Station Director', colour: '#e67e22', hoist: true, rank: 0, position: 5, managed: false, editable: false, deletable: false, allow: ['ADMINISTRATOR'], deny: [] },
        { id: '302', name: 'Producer', colour: '#3498db', hoist: true, rank: 1, position: 3, managed: false, editable: false, deletable: false, allow: ['MANAGE_GUILD', 'MANAGE_CHANNELS', 'MANAGE_ROLES', 'BAN_MEMBERS', 'VIEW_AUDIT_LOG'], deny: [] },
        { id: '304', name: 'Schedule Bot', colour: null, hoist: false, rank: 2, position: 2, managed: true, editable: true, deletable: false, allow: ['SEND_MESSAGES'], deny: [] },
        { id: '303', name: 'Host', colour: '#2ecc71', hoist: true, rank: 3, position: 1, managed: false, editable: true, deletable: true, allow: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'CONNECT', 'SPEAK'], deny: [] }
      ],
      defaultPermissions: ['VIEW_CHANNEL', 'SEND_MESSAGES', 'CONNECT', 'SPEAK'],
      permissions,
      limits: { channels: 500, roles: 250 }
    }
    window.__rpcFixture = {
      getDiscordPowers: () => ({ canOpenSettings: true }),
      discordManage: (p) => {
        if (p.action === 'overview') return overview
        if (p.action === 'bans') return {
          bans: [
            { userId: '801', name: 'Spam Bot 9000', username: 'spambot9000', reason: 'Posting scam links in #requests' },
            { userId: '802', name: 'Impersonator', username: 'fake_host', reason: 'Impersonating a station host' }
          ],
          hasMore: false
        }
        if (p.action === 'invites') return {
          invites: [
            { code: 'harbour24', link: 'https://discord.gg/harbour24', channel: 'welcome', by: 'Ada', uses: 14, maxUses: 50, maxAge: 86400, createdAt: new Date(Date.now() - 3600 * 1000 * 4).toISOString(), temporary: false },
            { code: 'studio7d', link: 'https://discord.gg/studio7d', channel: 'general', by: 'Bo', uses: 2, maxUses: 0, maxAge: 604800, createdAt: new Date(Date.now() - 3600 * 1000 * 30).toISOString(), temporary: false }
          ]
        }
        if (p.action === 'auditLog') return {
          entries: [
            { id: '1322000000000000005', text: 'Ada edited #requests', ts: now - 900 },
            { id: '1322000000000000004', text: 'Ada banned Spam Bot 9000 (Posting scam links in #requests)', ts: now - 3600 },
            { id: '1322000000000000003', text: 'Bo gave Cleo the role Host', ts: now - 7200 },
            { id: '1322000000000000002', text: 'Ada revoked invite oldlink9', ts: now - 14400 },
            { id: '1322000000000000001', text: 'Ada changed the server settings', ts: now - 86400 }
          ]
        }
        if (p.action === 'editServer') return {
          ok: false,
          blocked: 'mfa',
          message: 'Discord asked for two-factor verification before editing the server. Complete it on discord.com instead.',
          url: 'https://discord.com/channels/100'
        }
        return { ok: true }
      }
    }
    window.__mohoShots.patch({
      accounts: [{ id, service: 'discord', displayName: 'Robin', state: 'connected' }],
      groups: [
        { id: 'account:' + id, accountId: id, service: 'discord', kind: 'account', name: 'Robin', position: 1000 },
        { id: gid, accountId: id, service: 'discord', kind: 'guild', name: 'Harbour Radio', position: 0 }
      ],
      buffers: [
        { id: bufId, accountId: id, name: 'Harbour Radio/#general', kind: 'channel', groupId: gid, category: 'Studio', position: 10000, unread: 0, mentions: 0, highlight: false, lastActivityTs: 0 }
      ],
      activeGroupId: gid,
      activeBufferId: bufId,
      activePanel: ''
    })
  })()`)
  await sleep(1000)

  // Expand the account badge folder so the server tile is visible, then open its context menu and click "Server settings".
  await ev(`(() => {
    const tile = (name) => [...document.querySelectorAll('.server-rail .rail-tile')].find((x) => x.getAttribute('aria-label') === name)
    if (!tile('Harbour Radio')) tile('Robin')?.click()
  })()`)
  await sleep(400)
  await ev(`(() => {
    const t = [...document.querySelectorAll('.server-rail .rail-tile')].find((x) => x.getAttribute('aria-label') === 'Harbour Radio')
    t?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 160 }))
  })()`)
  await sleep(500)
  const opened = await ev(`(() => {
    const b = [...document.querySelectorAll('.context-menu button, [role=menuitem]')].find((x) => x.textContent.includes('Server settings'))
    b?.click()
    return !!b
  })()`)
  console.log('opened Server settings from rail menu:', opened)
  await until(page, '!!document.querySelector(".stoat-server .room-settings-tab")', 'Server settings modal')

  // The same window from the server's name above the channel list.
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await until(page, '!document.querySelector(".stoat-server")', 'the settings to close')
  await ev(`document.querySelector('.group-title-name').click()`)
  await sleep(300)
  await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 90, y: 24 })
  await shot('discord-name-menu.png')
  const fromName = await ev(`(() => {
    const b = [...document.querySelectorAll('.context-menu button, [role=menuitem]')].find((x) => x.textContent.includes('Server settings'))
    b?.click()
    return !!b
  })()`)
  if (!fromName) throw new Error("no Server settings behind the server's name")
  await until(page, '!!document.querySelector(".stoat-server .room-settings-tab")', 'Server settings from the name')

  // 1. Overview
  await shot('discord-settings-overview.png')

  // 2. Channels (expand Edit on #requests to show topic, age-restricted, slowmode, heading)
  await clickTab('Channels')
  await sleep(300)
  await columns('Channels')
  {
    const at = JSON.parse(await ev(`(() => { const r = document.querySelectorAll('.stoat-server .tool-edit')[1].getBoundingClientRect(); return JSON.stringify([r.left + 20, r.top + 10]) })()`))
    await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] })
  }
  await askDelete('discord-settings-remove.png')
  await ev(`(() => {
    const row = [...document.querySelectorAll('.stoat-server .steam-group-person')].find((x) => x.textContent.includes('requests'))
    const btn = [...(row?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === 'Edit')
    btn?.click()
  })()`)
  await shot('discord-settings-channels.png')

  // 3. Roles (expand Edit on Host to show role position gating and own-permission gating)
  await clickTab('Roles')
  await sleep(300)
  await columns('Roles')
  await ev(`(() => {
    const row = [...document.querySelectorAll('.stoat-server .steam-group-person')].find((x) => x.textContent.includes('Host'))
    const btn = [...(row?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === 'Edit')
    btn?.click()
  })()`)
  await shot('discord-settings-roles.png')

  // 4. Bans
  await clickTab('Bans')
  await sleep(300)
  await shot('discord-settings-bans.png')

  // 5. Invites
  await clickTab('Invites')
  await sleep(300)
  await shot('discord-settings-invites.png')

  // 6. Audit log
  await clickTab('Audit log')
  await sleep(300)
  await shot('discord-settings-audit.png')

  // 7. A channel is renamed: its conversation, the only one here, goes away as it does from the daemon, and what is
  // asked is refused unless it names the server. The window has to stay, on its page, with the new name.
  await clickTab('Channels')
  await ev(`(() => {
    const before = window.__rpcFixture.discordManage
    let renamed = null
    window.__asked = []
    window.__rpcFixture.discordManage = (p) => {
      window.__asked.push([p.action, p.groupId, 'bufferId' in p])
      if (p.groupId !== 'discord:1000|guild:100') return Promise.reject(new Error('discordManage requires a server\\'s "groupId"'))
      if (p.action === 'editChannel') {
        renamed = p
        window.__mohoShots.patch({ buffers: [] })
        return { ok: true }
      }
      const r = before(p)
      return p.action === 'overview' && renamed ? { ...r, channels: r.channels.map((c) => (c.id === renamed.channelId ? { ...c, name: renamed.name } : c)) } : r
    }
  })()`)
  await ev(`[...document.querySelectorAll('.stoat-server button')].find((b) => b.textContent.trim() === 'Edit')?.click()`)
  await sleep(300)
  await ev(`(() => {
    const input = [...document.querySelectorAll('.stoat-server input.text-field')][0]
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, 'renamed-here')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await sleep(200)
  await ev(`[...document.querySelectorAll('.stoat-server button')].find((b) => b.textContent.trim() === 'Save' && !b.disabled)?.click()`)
  await sleep(700)
  const after = JSON.parse(await ev(`JSON.stringify({
    open: !!document.querySelector('.stoat-server'),
    tab: document.querySelector('.stoat-server .room-settings-tab.active')?.textContent.trim(),
    named: document.querySelector('.stoat-server')?.textContent.includes('renamed-here') ?? false,
    toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent),
    asked: window.__asked
  })`))
  console.log('after a rename:', JSON.stringify(after))
  if (!after.open || after.tab !== 'Channels' || !after.named || !after.asked.some(([a]) => a === 'editChannel')) throw new Error('the settings window did not outlive a rename')
  await shot('discord-settings-renamed.png')

  // 8. Two-factor / captcha stop banner on Overview
  await clickTab('Overview')
  await sleep(300)
  await ev(`(() => {
    const input = document.querySelector('.stoat-server input.text-field')
    if (input) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, 'Harbour FM')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
  })()`)
  await sleep(200)
  await ev(`(() => {
    const btn = [...document.querySelectorAll('.stoat-server button')].find((b) => b.textContent.trim() === 'Save' && !b.disabled)
    btn?.click()
  })()`)
  await sleep(400)
  await shot('discord-settings-challenge.png')
} finally {
  await stop()
}
