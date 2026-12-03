import { useState } from 'react'
import { Icon, IconButton } from './Icon'
import { Asking } from './AccountList'
import { ConfirmButton } from './ConfirmButton'
import { Modal } from './Modal'
import { useChat, useStore } from '../state/hooks'
import { classes, formatFullTime } from '../lib/util'
import type { BufferEntry } from '../state/store'

/** Who may post: everybody (`ra`), everybody but guests, or admins - and people named beside them, kept as they are. */
interface Posting {
  who: 'ra' | 'regular' | 'admin'
  people: string[]
  threads: boolean
  mentions: boolean
}

/** A Slack conversation's settings, as the daemon reads them (backend/slack/manage.rs). */
interface Settings {
  id: string
  name: string
  topic: string
  purpose: string
  kind: 'public' | 'private' | 'im' | 'mpim'
  archived: boolean
  general: boolean
  shared: boolean
  orgWide?: boolean
  members?: number
  creator?: string
  created?: number
  posting: Posting
  /** Who looks after the channel beside the admins. */
  managers: string[]
  /** How long messages are kept: as the workspace does (0), or for some days (1). Absent where the plan or the account has no say. */
  retention?: { type: number; days: number } | null
  /** Whether huddles can be held here; absent where the account has no say. */
  huddles?: boolean | null
  powers: { convert?: boolean; posting?: boolean; share?: boolean; managers?: boolean; inviteNew?: boolean; inviteGuests?: boolean; rename?: boolean; topic?: boolean; archive?: boolean; invite?: boolean; remove?: boolean }
}

type Tab = 'channel' | 'members'

/**
 * A Slack channel's settings, from the conversation's header: its name, topic and description, archiving it, and who is
 * in it - inviting people and removing them. What is offered follows the account's role; Slack has the last word, and
 * says no in words.
 */
export function SlackSettings({ buffer }: { buffer: BufferEntry }): JSX.Element {
  const store = useStore()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('channel')
  const [info, setInfo] = useState<Settings | null>(null)
  const [form, setForm] = useState({ name: '', topic: '', purpose: '' })
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)
  /** How many days of messages to keep, asked about before it deletes any. */
  const [keeping, setKeeping] = useState<number | null>(null)
  const [newcomer, setNewcomer] = useState({ email: '', as: 'member' })
  /** The link that shares this channel (Slack Connect), once made. */
  const [link, setLink] = useState<{ id: string; url: string } | null>(null)
  const members = useChat((s) => s.presenceByBuffer[buffer.id])
  const call = <T,>(action: string, params: Record<string, unknown> = {}): Promise<T> => window.moho.rpc<T>('slack', { action, bufferId: buffer.id, ...params })
  const failed = (e: Error): void => store.toast('error', e.message)
  const take = (s: Settings): void => {
    setInfo(s)
    setForm({ name: s.name, topic: s.topic, purpose: s.purpose })
  }
  const load = (): void => {
    void call<Settings>('settings')
      .then(take)
      .catch((e: Error) => {
        failed(e)
        setOpen(false)
      })
  }
  const change = (what: string, value: string, done: string, after?: () => void): void => {
    setBusy(true)
    void call<Settings>('change', { what, value })
      .then((s) => {
        take(s)
        if (done) store.toast('info', done)
        after?.()
      })
      .catch(failed)
      .finally(() => setBusy(false))
  }
  const p = info?.powers ?? {}
  const personal = info?.kind === 'im' || info?.kind === 'mpim'
  const changed = (['name', 'topic', 'purpose'] as const).filter((k) => info && form[k] !== info[k])
  const words = { name: 'Name', topic: 'Topic', purpose: 'Description' } as const

  return (
    <>
      <span className="header-anchor">
        <IconButton
          name="tune"
          title="Channel settings"
          className={open ? 'active' : undefined}
          onClick={() => {
            if (open) setOpen(false)
            else {
              setOpen(true)
              setInfo(null)
              setLink(null)
              setTab('channel')
              load()
            }
          }}
        />
      </span>
      {open && (
        <Modal title={info ? (personal ? 'Conversation' : `#${info.name}`) : 'Channel settings'} icon="tune" className="room-settings" onClose={() => setOpen(false)}>
          <div className="room-settings-body">
            {!info && <Asking what="Slack" />}
            {info && (
              <>
                <div className="search-scope small">
                  {(['channel', 'members'] as Tab[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={classes('link-button', tab === t && 'active')}
                      onClick={() => {
                        setTab(t)
                        if (t === 'members') void window.moho.rpc('requestMemberList', { bufferId: buffer.id }).catch(failed)
                      }}
                    >
                      {t === 'channel' ? (personal ? 'About' : 'Channel') : 'Members'}
                    </button>
                  ))}
                </div>

                {tab === 'channel' && (
                  <section className="page-section">
                    <div className="card card-fields">
                      {(['name', 'topic', 'purpose'] as const)
                        .filter((k) => !(personal && k === 'name'))
                        .map((k) => (
                          <label key={k} className="field">
                            <span className="field-label">{words[k]}</span>
                            <input className="text-field" value={form[k]} disabled={busy || info.archived || (k === 'name' ? !p.rename : !p.topic)} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                          </label>
                        ))}
                      <div className="field-row">
                        <button
                          type="button"
                          className="button primary"
                          disabled={busy || changed.length === 0}
                          onClick={() => {
                            // One change at a time, as Slack takes them; the name last, since the conversation is renamed with it.
                            const order: ('name' | 'topic' | 'purpose')[] = [...changed.filter((k) => k !== 'name'), ...changed.filter((k) => k === 'name')]
                            const next = (i: number): void => {
                              if (i >= order.length) return
                              const k = order[i]
                              change(k === 'name' ? 'rename' : k, form[k], i === order.length - 1 ? 'Channel changed' : '', () => next(i + 1))
                            }
                            next(0)
                          }}
                        >
                          Save
                        </button>
                      </div>
                      <div className="small muted">
                        {info.kind === 'private' ? 'Private' : info.kind === 'public' ? 'Public to the workspace' : 'A conversation'}
                        {info.shared ? ' · shared with another organisation' : ''}
                        {info.orgWide ? ' · shared across the organisation’s workspaces' : ''}
                        {info.members != null ? ` · ${info.members} members` : ''}
                        {info.creator ? ` · made by ${info.creator}` : ''}
                        {info.created ? ` ${formatFullTime(info.created)}` : ''}
                        {info.archived ? ' · archived' : ''}
                        {info.general ? ' · the workspace’s general channel' : ''}
                      </div>
                      {p.posting && (
                        <>
                          <label className="field">
                            <span className="field-label">Who can post</span>
                            <select className="text-field" value={info.posting.who} disabled={busy} onChange={(e) => change('posting', JSON.stringify({ ...info.posting, who: e.target.value }), 'Posting changed')}>
                              <option value="ra">Everyone</option>
                              <option value="regular">Everyone but guests</option>
                              <option value="admin">Admins only</option>
                            </select>
                          </label>
                          {info.posting.who !== 'ra' && (
                            <label className="check-row small">
                              <input type="checkbox" checked={info.posting.threads} disabled={busy} onChange={(e) => change('posting', JSON.stringify({ ...info.posting, threads: e.target.checked }), 'Posting changed')} />
                              Everyone can reply in threads
                            </label>
                          )}
                          <label className="check-row small">
                            <input type="checkbox" checked={info.posting.mentions} disabled={busy} onChange={(e) => change('posting', JSON.stringify({ ...info.posting, mentions: e.target.checked }), 'Posting changed')} />
                            @channel and @here can be used
                          </label>
                        </>
                      )}
                      {info.huddles != null && (
                        <label className="check-row small">
                          <input type="checkbox" checked={info.huddles} disabled={busy} onChange={(e) => change('huddles', String(e.target.checked), 'Huddles changed')} />
                          Huddles can be held here
                        </label>
                      )}
                      {info.retention && (
                        <label className="field">
                          <span className="field-label">Keep messages</span>
                          <select
                            className="text-field"
                            value={info.retention.type === 1 ? `1:${info.retention.days}` : String(info.retention.type)}
                            disabled={busy}
                            onChange={(e) => {
                              const [type, days] = e.target.value.split(':').map(Number)
                              // Shorter than now deletes what is already said: asked first.
                              if (type === 1) setKeeping(days)
                              else change('retention', JSON.stringify({ type }), 'Changed how long messages are kept')
                            }}
                          >
                            <option value="0">As the workspace does</option>
                            {[...new Set([30, 90, 180, 365, 730, ...(info.retention.type === 1 ? [info.retention.days] : [])])]
                              .sort((a, b) => a - b)
                              .map((d) => (
                                <option key={d} value={`1:${d}`}>
                                  For {d} days
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                      {keeping !== null && (
                        <div className="confirm-button" role="alertdialog" aria-label="Delete older messages?">
                          <span className="small">Slack will delete everything here older than {keeping} days, for everybody and for good.</span>
                          <button
                            type="button"
                            className="button danger"
                            disabled={busy}
                            onClick={() => {
                              change('retention', JSON.stringify({ type: 1, days: keeping }), 'Changed how long messages are kept')
                              setKeeping(null)
                            }}
                          >
                            Delete them
                          </button>
                          <button type="button" className="button subtle" onClick={() => setKeeping(null)}>
                            Cancel
                          </button>
                        </div>
                      )}
                      {p.share &&
                        (link ? (
                          <div className="field-row">
                            <input className="text-field" readOnly value={link.url} onFocus={(e) => e.target.select()} />
                            <button type="button" className="button" onClick={() => void window.moho.copyText(link.url)}>
                              Copy
                            </button>
                            <button
                              type="button"
                              className="button subtle"
                              onClick={() =>
                                void call('unshare', { id: link.id })
                                  .then(() => setLink(null))
                                  .catch(failed)
                              }
                            >
                              Take it back
                            </button>
                          </div>
                        ) : (
                          <ConfirmButton
                            label="Share with another organisation"
                            question="Somebody in another Slack workspace who has the link can join this channel."
                            confirmLabel="Make a link"
                            onConfirm={() =>
                              void call<{ id: string; url: string }>('share')
                                .then(setLink)
                                .catch(failed)
                            }
                          />
                        ))}
                      {p.convert && (
                        <ConfirmButton
                          label={info.kind === 'private' ? 'Make the channel public' : 'Make the channel private'}
                          question={info.kind === 'private' ? 'Everyone in the workspace will be able to read all of it.' : 'Only its members will find and read it.'}
                          confirmLabel={info.kind === 'private' ? 'Make public' : 'Make private'}
                          onConfirm={() => change(info.kind === 'private' ? 'public' : 'private', '', info.kind === 'private' ? 'The channel is public' : 'The channel is private')}
                        />
                      )}
                      {p.archive && !info.archived && (
                        <button type="button" className="button danger" disabled={busy} onClick={() => change('archive', '', 'Channel archived', () => setOpen(false))}>
                          <Icon name="inventory_2" size={16} /> Archive the channel
                        </button>
                      )}
                      {p.archive && info.archived && (
                        <button type="button" className="button" disabled={busy} onClick={() => change('unarchive', '', 'Channel unarchived')}>
                          Unarchive the channel
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {tab === 'members' && (
                  <section className="page-section">
                    <div className="card">
                      {!members && <div className="small muted">Looking…</div>}
                      {members?.map((m) => (
                        <div key={m.userId ?? m.nick} className="device-row">
                          <Icon name={m.roles?.length ? 'shield_person' : 'person'} size={18} />
                          <div className="setting-text">
                            <div>{m.nick}</div>
                            <div className="small muted">
                              {[...(m.roles ?? []), ...(m.userId && info.managers.includes(m.userId) ? ['Channel manager'] : [])].join(', ')}
                            </div>
                          </div>
                          {p.managers && m.userId && (
                            <button
                              type="button"
                              className="button subtle"
                              disabled={busy}
                              onClick={() =>
                                info.managers.includes(m.userId ?? '')
                                  ? change('notManager', m.userId ?? '', 'No longer a manager of the channel')
                                  : change('manager', m.userId ?? '', 'Now a manager of the channel')
                              }
                            >
                              {info.managers.includes(m.userId) ? 'Not a manager' : 'Make a manager'}
                            </button>
                          )}
                          {p.remove && m.userId && (
                            <button type="button" className="button subtle" disabled={busy} onClick={() => change('remove', m.userId ?? '', 'Removed from the channel', () => void window.moho.rpc('requestMemberList', { bufferId: buffer.id }))}>
                              Remove
                            </button>
                          )}
                        </div>
                      ))}
                      {p.invite && (
                        <div className="field-row">
                          <input className="text-field" placeholder="names, @handles or emails, separated by commas" value={adding} onChange={(e) => setAdding(e.target.value)} />
                          <button
                            type="button"
                            className="button"
                            disabled={busy || !adding.trim()}
                            onClick={() =>
                              change('invite', adding.trim(), 'Added to the channel', () => {
                                setAdding('')
                                void window.moho.rpc('requestMemberList', { bufferId: buffer.id })
                              })
                            }
                          >
                            Add
                          </button>
                        </div>
                      )}
                      {p.inviteNew && (
                        <>
                          <div className="small muted">Invite somebody who is not in the workspace yet. Slack emails them.</div>
                          <div className="field-row">
                            <input className="text-field" type="email" placeholder="email address" value={newcomer.email} onChange={(e) => setNewcomer({ ...newcomer, email: e.target.value })} />
                            {p.inviteGuests && (
                              <select className="text-field" value={newcomer.as} onChange={(e) => setNewcomer({ ...newcomer, as: e.target.value })}>
                                <option value="member">As a member</option>
                                <option value="guest">As a guest</option>
                                <option value="here">As a guest of this channel only</option>
                              </select>
                            )}
                            <button
                              type="button"
                              className="button"
                              disabled={busy || !/^\S+@\S+$/.test(newcomer.email.trim())}
                              onClick={() =>
                                void call('inviteNew', { email: newcomer.email.trim(), as: newcomer.as })
                                  .then(() => {
                                    store.toast('info', `Invited ${newcomer.email.trim()}`)
                                    setNewcomer({ ...newcomer, email: '' })
                                  })
                                  .catch(failed)
                              }
                            >
                              Invite
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
