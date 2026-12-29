import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { useChat, useStore } from '../state/hooks'
import { useMediaUrl } from '../lib/route'
import { formatFullTime } from '../lib/util'
import type { Account } from '../../../shared/wire'

/** What the account looks like to everybody in the workspace, and how it stands (the daemon's `slack` `profile`). */
interface OwnProfile {
  displayName: string
  realName: string
  title: string
  pronouns: string
  /** Whether the workspace keeps pronouns at all. */
  pronounsKept?: boolean
  /** The workspace's other profile fields, as the account fills them in. */
  details?: { id: string; label: string; kind: 'text' | 'date' | 'link'; value: string }[]
  phone: string
  email?: string
  avatarUrl?: string | null
  statusText: string
  statusEmoji: string
  statusExpiration: number
  presence: string
  dnd: { scheduled: boolean; start: number; end: number; snoozeUntil: number; activeUntil: number | null }
  workspace: { name: string; url: string; plan: string; role?: string | null; enterprise?: { id: string; name: string } | null }
}

/** One of the workspace's user groups (`@designers`). */
interface Group {
  id: string
  name: string
  handle: string
  description: string
  disabled: boolean
  people: { id: string; name: string }[]
}

/** How long a custom status lasts: until cleared, or for a while. */
const DURATIONS: { label: string; hours: number }[] = [
  { label: "Don't clear", hours: 0 },
  { label: '30 minutes', hours: 0.5 },
  { label: '1 hour', hours: 1 },
  { label: '4 hours', hours: 4 },
  { label: 'Today', hours: -1 },
  { label: 'This week', hours: 24 * 7 }
]

/** How long notifications are paused for (Slack's snooze). */
const SNOOZES: { label: string; minutes: number }[] = [
  { label: '30 minutes', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '2 hours', minutes: 120 },
  { label: 'Until tomorrow', minutes: -1 },
  { label: 'One week', minutes: 60 * 24 * 7 }
]

/**
 * A Slack account's own things, in its Accounts tab: its profile in the workspace (names, title, pronouns, picture),
 * its custom status, paused notifications (do not disturb), and signing the session out at Slack.
 */
export function SlackAccountTools({ account }: { account: Account }): JSX.Element | null {
  const store = useStore()
  const media = useMediaUrl(account.id)
  const [profile, setProfile] = useState<OwnProfile | null>(null)
  const [form, setForm] = useState({ displayName: '', realName: '', title: '', pronouns: '' })
  const [details, setDetails] = useState<Record<string, string>>({})
  const [status, setStatus] = useState({ emoji: '', text: '', hours: 0 })
  const [snooze, setSnooze] = useState(60)
  const [busy, setBusy] = useState(false)
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [newGroup, setNewGroup] = useState({ name: '', handle: '' })
  const can = useChat((s) => s.slackWorkspaces[account.id]?.can)
  const [dmLink, setDmLink] = useState<{ id: string; url: string } | null>(null)
  const [people, setPeople] = useState<Record<string, string>>({})
  const call = <T,>(action: string, params: Record<string, unknown> = {}): Promise<T> => window.moho.rpc<T>('slack', { action, accountId: account.id, ...params })

  const take = (p: OwnProfile): void => {
    setProfile(p)
    setForm({ displayName: p.displayName ?? '', realName: p.realName ?? '', title: p.title ?? '', pronouns: p.pronouns ?? '' })
    setDetails(Object.fromEntries((p.details ?? []).map((d) => [d.id, d.value])))
    setStatus({ emoji: (p.statusEmoji ?? '').replace(/^:|:$/g, ''), text: p.statusText ?? '', hours: 0 })
  }
  const load = (): void => {
    if (account.state !== 'connected') return
    void call<OwnProfile>('profile').then(take).catch(() => setProfile(null))
    void call<{ groups: Group[] }>('groups')
      .then((g) => setGroups(g.groups))
      .catch(() => setGroups(null))
  }
  const group = (what: string, groupId: string, fields: Record<string, unknown>, words: string): void => {
    setBusy(true)
    void call<{ groups: Group[] }>('changeGroup', { do: what, groupId, ...fields })
      .then((g) => {
        setGroups(g.groups)
        store.toast('info', words)
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }
  useEffect(load, [account.id, account.state])

  const failed = (e: Error): void => store.toast('error', e.message)
  const signOut = (
    <div className="setting-row">
      <div className="setting-text">
        <div>Sign out of Slack</div>
        <div className="small muted">Ends this session at Slack (moho&apos;s own; your other devices stay signed in). The account stays here, to sign in again.</div>
      </div>
      <button
        type="button"
        className="button subtle"
        disabled={busy}
        onClick={() =>
          void call('signOut')
            .then(() => {
              store.toast('info', 'Signed out of Slack')
              store.refreshAccounts()
            })
            .catch(failed)
        }
      >
        Sign out
      </button>
    </div>
  )
  if (account.state === 'auth_failed') return <p className="small muted">Slack has signed this session out. Sign in again, above, to see your profile and status here.</p>
  if (!profile) return <div className="account-tools">{signOut}</div>
  const changed = (Object.keys(form) as (keyof typeof form)[]).filter((k) => form[k].trim() !== (profile[k] ?? '').trim())
  const filled = (profile.details ?? []).filter((d) => (details[d.id] ?? '').trim() !== d.value.trim())
  const run = (p: Promise<unknown>, words: string): void => {
    setBusy(true)
    void p
      .then((answer) => {
        store.toast('info', words)
        if (answer && typeof answer === 'object' && 'dnd' in answer) take(answer as OwnProfile)
        else load()
      })
      .catch(failed)
      .finally(() => setBusy(false))
  }
  const setStatusNow = (clear: boolean): void => {
    let until = 0
    if (!clear && status.hours !== 0) {
      const end = new Date()
      if (status.hours < 0) end.setHours(23, 59, 59, 0)
      else end.setTime(end.getTime() + status.hours * 3_600_000)
      until = Math.floor(end.getTime() / 1000)
    }
    const emoji = status.emoji.trim().replace(/^:|:$/g, '')
    run(
      call('setProfile', clear ? { statusText: '', statusEmoji: '', statusExpiration: 0 } : { statusText: status.text.trim(), statusEmoji: emoji ? `:${emoji}:` : '', statusExpiration: until }),
      clear ? 'Status cleared' : 'Status set'
    )
  }
  const field = (key: keyof typeof form, label: string, placeholder = ''): JSX.Element => (
    <label className="field">
      <span className="small muted">{label}</span>
      <input className="text-field" type="text" placeholder={placeholder} value={form[key]} disabled={busy} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  )
  const dndUntil = profile.dnd.activeUntil
  const ws = profile.workspace

  return (
    <div className="account-tools">
      <div className="setting-row">
        <div className="setting-text">
          <div>Your profile in {ws?.name || 'the workspace'}</div>
          <div className="small muted">
            Changing these changes them for everyone in the workspace.{ws?.role ? ` You are its ${ws.role}.` : ''}
            {ws?.enterprise ? ` Part of ${ws.enterprise.name || 'an Enterprise Grid organisation'}.` : ''} {ws?.url}
          </div>
        </div>
      </div>
      <div className="device-row">
        {profile.avatarUrl ? <img className="account-avatar" src={media(profile.avatarUrl)} alt="" /> : <Icon name="account_circle" size={18} />}
        <div className="setting-text" />
        <button
          type="button"
          className="button subtle"
          disabled={busy}
          onClick={() =>
            void window.moho.pickFile(['png', 'jpg', 'jpeg', 'gif']).then((path) => {
              if (path) run(call('setPhoto', { path }), 'Picture changed')
            })
          }
        >
          Change picture
        </button>
        <button type="button" className="button subtle" disabled={busy} onClick={() => run(call('setPhoto', {}), 'Picture taken off')}>
          Remove
        </button>
      </div>
      <div className="field-row">
        {field('displayName', 'Display name', 'What people see')}
        {field('realName', 'Full name')}
      </div>
      <div className="field-row">
        {field('title', 'Title', 'What you do')}
        {profile.pronounsKept && field('pronouns', 'Pronouns')}
      </div>
      {(profile.details ?? []).length > 0 && (
        <div className="field-row">
          {profile.details?.map((d) => (
            <label key={d.id} className="field">
              <span className="small muted">{d.label}</span>
              <input className="text-field" type={d.kind === 'date' ? 'date' : 'text'} value={details[d.id] ?? ''} disabled={busy} onChange={(e) => setDetails({ ...details, [d.id]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      <div className="field-row">
        <button
          type="button"
          className="button primary"
          disabled={busy || changed.length + filled.length === 0}
          onClick={() =>
            run(
              call('setProfile', {
                ...Object.fromEntries(changed.map((k) => [k, form[k].trim()])),
                ...(filled.length > 0 ? { details: Object.fromEntries(filled.map((d) => [d.id, (details[d.id] ?? '').trim()])) } : {})
              }),
              'Profile changed'
            )
          }
        >
          Save
        </button>
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <div>Custom status</div>
          <div className="small muted">An emoji and a few words beside your name, for everyone in the workspace.</div>
        </div>
      </div>
      <div className="field-row">
        <label className="field">
          <span className="small muted">Emoji name</span>
          <input className="text-field" placeholder="calendar" value={status.emoji} disabled={busy} onChange={(e) => setStatus({ ...status, emoji: e.target.value })} />
        </label>
        <label className="field">
          <span className="small muted">Words</span>
          <input className="text-field" placeholder="In a meeting" maxLength={100} value={status.text} disabled={busy} onChange={(e) => setStatus({ ...status, text: e.target.value })} />
        </label>
        <label className="field">
          <span className="small muted">Clear after</span>
          <select className="text-field" value={status.hours} disabled={busy} onChange={(e) => setStatus({ ...status, hours: Number(e.target.value) })}>
            {DURATIONS.map((d) => (
              <option key={d.label} value={d.hours}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="field-row">
        <button type="button" className="button primary" disabled={busy || (!status.text.trim() && !status.emoji.trim())} onClick={() => setStatusNow(false)}>
          Set status
        </button>
        {(profile.statusText || profile.statusEmoji) && (
          <button type="button" className="button" disabled={busy} onClick={() => setStatusNow(true)}>
            Clear it
          </button>
        )}
        {profile.statusExpiration > 0 && (profile.statusText || profile.statusEmoji) && <span className="small muted">Clears {formatFullTime(profile.statusExpiration)}</span>}
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <div>Pause notifications</div>
          <div className="small muted">
            {dndUntil ? `Paused until ${formatFullTime(dndUntil)}. ` : 'Not paused. '}
            {profile.dnd.scheduled ? `Your schedule in Slack pauses them from ${formatFullTime(profile.dnd.start)} to ${formatFullTime(profile.dnd.end)}. ` : ''}
            Choosing Do not disturb from moho&apos;s status menu pauses them for as long as Settings › Slack says (a day unless changed).
          </div>
        </div>
      </div>
      <div className="field-row">
        <select className="text-field" value={snooze} disabled={busy} onChange={(e) => setSnooze(Number(e.target.value))}>
          {SNOOZES.map((s) => (
            <option key={s.label} value={s.minutes}>
              {s.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => {
            let minutes = snooze
            if (minutes < 0) {
              const morning = new Date()
              morning.setDate(morning.getDate() + 1)
              morning.setHours(9, 0, 0, 0)
              minutes = Math.max(1, Math.round((morning.getTime() - Date.now()) / 60000))
            }
            run(call('snooze', { minutes }), 'Notifications paused')
          }}
        >
          Pause
        </button>
        {dndUntil && (
          <button type="button" className="button" disabled={busy} onClick={() => run(call('endDnd', { schedule: !profile.dnd.snoozeUntil }), 'Notifications resumed')}>
            Resume now
          </button>
        )}
      </div>
      {can?.shareDms && (
        <>
          <div className="setting-row">
            <div className="setting-text">
              <div>Messages from outside the workspace</div>
              <div className="small muted">A link with which somebody in another Slack workspace can write to you here.</div>
            </div>
            {!dmLink && (
              <button type="button" className="button subtle" disabled={busy} onClick={() => void call<{ id: string; url: string }>('shareDm').then(setDmLink).catch(failed)}>
                Make a link
              </button>
            )}
          </div>
          {dmLink && (
            <div className="field-row">
              <input className="text-field" readOnly value={dmLink.url} onFocus={(e) => e.target.select()} />
              <button type="button" className="button" onClick={() => void window.moho.copyText(dmLink.url)}>
                Copy
              </button>
              <button
                type="button"
                className="button subtle"
                onClick={() =>
                  void call('unshare', { id: dmLink.id, direct: true })
                    .then(() => setDmLink(null))
                    .catch(failed)
                }
              >
                Take it back
              </button>
            </div>
          )}
        </>
      )}
      {groups && can?.groups !== false && (
        <>
          <div className="setting-row">
            <div className="setting-text">
              <div>User groups</div>
              <div className="small muted">Groups anybody can name at once (@designers). Whether you may make or change them is the workspace&apos;s call.</div>
            </div>
          </div>
          {groups.map((g) => (
            <div key={g.id} className="device-row">
              <Icon name="group" size={18} />
              <div className="setting-text">
                <div>
                  @{g.handle} <span className="small muted">· {g.name}{g.disabled ? ' · turned off' : ''}</span>
                </div>
                <input
                  className="text-field"
                  value={people[g.id] ?? g.people.map((p) => p.name).join(', ')}
                  disabled={busy || g.disabled}
                  onChange={(e) => setPeople({ ...people, [g.id]: e.target.value })}
                />
              </div>
              {people[g.id] !== undefined && (
                <button type="button" className="button subtle" disabled={busy} onClick={() => group('people', g.id, { people: people[g.id] }, 'Group changed')}>
                  Save people
                </button>
              )}
              <button type="button" className="button subtle" disabled={busy} onClick={() => group(g.disabled ? 'enable' : 'disable', g.id, {}, g.disabled ? 'Group turned on' : 'Group turned off')}>
                {g.disabled ? 'Turn on' : 'Turn off'}
              </button>
            </div>
          ))}
          <div className="field-row">
            <input className="text-field" placeholder="Group name" value={newGroup.name} disabled={busy} onChange={(e) => setNewGroup({ ...newGroup, name: e.target.value })} />
            <input className="text-field" placeholder="handle (no @)" value={newGroup.handle} disabled={busy} onChange={(e) => setNewGroup({ ...newGroup, handle: e.target.value })} />
            <button
              type="button"
              className="button"
              disabled={busy || !newGroup.name.trim()}
              onClick={() => {
                group('create', '', newGroup, 'Group made')
                setNewGroup({ name: '', handle: '' })
              }}
            >
              Make a group
            </button>
          </div>
        </>
      )}
      {signOut}
    </div>
  )
}
