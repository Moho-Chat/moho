import { useRef, useState } from 'react'
import { IconButton } from './Icon'
import { HeaderPopover } from './HeaderPopover'
import { Modal } from './Modal'
import { RichText } from '../lib/richtext'
import { useChat, useStore } from '../state/hooks'
import { RouteAccount, useMediaUrl } from '../lib/route'
import { classes, formatFullTime } from '../lib/util'
import type { BufferEntry } from '../state/store'
import type { Message } from '../../../shared/wire'

/**
 * What a Slack account keeps beside its conversations, from a conversation's header: the threads it follows, Later (messages saved), its
 * reminders, the messages it has scheduled, this conversation's bookmarks, and its canvas, read only. Each list is asked
 * for when its tab is opened; a row goes to what it names.
 */
type Tab = 'threads' | 'later' | 'reminders' | 'scheduled' | 'bookmarks'

/** A thread the account follows: its first message, and what is new in it. */
type Followed = Message & { where?: string; replies?: number; unread: number; latest?: number }

interface Reminder {
  id: string
  text: string
  at?: number
  done: boolean
}

interface Scheduled {
  id: string
  version: string
  bufferId?: string
  where?: string
  text: string
  at?: number
}

/** A canvas, cut at its pictures (backend/slack/later.rs): markup to clean and draw, and pictures the daemon cached. */
interface Canvas {
  title: string
  parts: { html?: string; image?: string; name?: string }[]
  updated?: number
}

interface Bookmark {
  id: string
  title: string
  link?: string
  type: string
}

const LABELS: Record<Tab, string> = { threads: 'Threads', later: 'Later', reminders: 'Reminders', scheduled: 'Scheduled', bookmarks: 'Bookmarks' }

/** A message's first line as plain words for a row. */
function firstLine(body: string | undefined): string {
  const line = (body ?? '').split('\n').find((l) => l.trim() !== '') ?? ''
  return line.replace(/\*\*|__|~~|`/g, '').replace(/\[slack:emoji:([^:\]]+):[^\]]*\]/g, ':$1:').trim()
}

export function SlackTools({ buffer }: { buffer: BufferEntry }): JSX.Element | null {
  const store = useStore()
  const buffers = useChat((s) => s.buffers)
  const media = useMediaUrl(buffer.accountId)
  const [open, setOpen] = useState(false)
  // Slack keeps the rest for its own apps: an account connected through a Slack app has these.
  const ownApps = useChat((s) => s.slackWorkspaces[buffer.accountId]?.can?.ownApps !== false)
  const tabs = (Object.keys(LABELS) as Tab[]).filter((t) => ownApps || t === 'later' || t === 'bookmarks')
  const [chosen, setTab] = useState<Tab>('threads')
  const tab = tabs.includes(chosen) ? chosen : tabs[0]
  const [rows, setRows] = useState<unknown[] | null>(null)
  const [text, setText] = useState('')
  const [when, setWhen] = useState('')
  const [linkName, setLinkName] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [canvas, setCanvas] = useState<Canvas | null>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  const call = <T,>(action: string, params: Record<string, unknown> = {}): Promise<T> =>
    window.moho.rpc<T>('slack', { action, accountId: buffer.accountId, bufferId: buffer.id, ...params })
  const failed = (e: Error): void => store.toast('error', e.message)

  const load = (which: Tab): void => {
    setTab(which)
    setRows(null)
    setText('')
    setWhen('')
    const done = (list: unknown[]): void => setRows(list)
    const fail = (e: Error): void => {
      failed(e)
      setRows([])
    }
    if (which === 'threads') void call<{ threads: Followed[] }>('threads').then((a) => done(a.threads)).catch(fail)
    if (which === 'later') void call<{ posts: Message[] }>('saved').then((a) => done(a.posts)).catch(fail)
    if (which === 'reminders') void call<{ reminders: Reminder[] }>('reminders').then((a) => done(a.reminders)).catch(fail)
    if (which === 'scheduled') void call<{ scheduled: Scheduled[] }>('scheduled').then((a) => done(a.scheduled)).catch(fail)
    if (which === 'bookmarks') void call<{ bookmarks: Bookmark[] }>('bookmarks').then((a) => done(a.bookmarks)).catch(fail)
  }
  const go = (bufferId: string | undefined, messageId?: string): void => {
    if (!bufferId) return
    setOpen(false)
    void store.selectBuffer(bufferId).then(() => {
      if (messageId)
        void store.jumpToMessage(bufferId, messageId).then((there) => {
          if (there) store.setJumpTarget(messageId)
        })
    })
  }
  const nameOf = (bufferId?: string): string => buffers.find((b) => b.id === bufferId)?.name ?? ''

  return (
    <>
      <span ref={anchor} className="header-anchor">
        <IconButton
          name="dashboard"
          title={ownApps ? 'Threads, Later, reminders, scheduled messages and bookmarks' : 'Later and bookmarks'}
          className={open ? 'active' : undefined}
          onClick={() => {
            if (open) setOpen(false)
            else {
              setOpen(true)
              load(tab)
            }
          }}
        />
      </span>
      {buffer.kind === 'channel' && (
        <IconButton
          name="article"
          title="This channel's canvas"
          onClick={() =>
            void call<Canvas>('canvas')
              .then(setCanvas)
              .catch(failed)
          }
        />
      )}
      {canvas && (
        <Modal title={canvas.title} icon="article" className="room-settings" onClose={() => setCanvas(null)}>
          <RouteAccount.Provider value={buffer.accountId}>
          <div className="room-settings-body selectable">
            {canvas.updated ? <div className="small muted">Changed {formatFullTime(canvas.updated)} · read only</div> : null}
            {canvas.parts.map((p, i) =>
              p.image ? <img key={i} src={media(p.image)} alt={p.name ?? ''} style={{ maxWidth: '100%', display: 'block' }} /> : <RichText key={i} html={p.html ?? ''} />
            )}
          </div>
          </RouteAccount.Provider>
        </Modal>
      )}
      {open && (
        <HeaderPopover anchor={anchor.current} width={440} onClose={() => setOpen(false)}>
          <div className="mattermost-tools">
            <div className="search-scope small">
              {tabs.map((t) => (
                <button key={t} type="button" className={classes('link-button', tab === t && 'active')} onClick={() => load(t)}>
                  {LABELS[t]}
                </button>
              ))}
            </div>
            {rows === null && <div className="small muted">Looking…</div>}
            {rows?.length === 0 && <div className="small muted">Nothing here.</div>}

            {tab === 'threads' &&
              (rows as Followed[] | null)?.map((t) => (
                <button
                  key={t.bufferId + t.id}
                  type="button"
                  className="history-row"
                  onClick={() => {
                    setOpen(false)
                    void store.selectBuffer(t.bufferId).then(() => store.openThreadPanel(t.bufferId, t.id))
                  }}
                >
                  <span className="small">
                    <span className="search-result-from">{t.from}</span>{' '}
                    <span className="muted">
                      in {t.where} · {t.replies === 1 ? '1 reply' : `${t.replies ?? 0} replies`}
                      {t.latest ? `, the last ${formatFullTime(t.latest)}` : ''}
                    </span>
                    {t.unread > 0 && <b> · {t.unread} new</b>}
                  </span>
                  <span className="small ellipsis">{firstLine(t.body)}</span>
                </button>
              ))}

            {tab === 'later' &&
              (rows as Message[] | null)?.map((m) => (
                <div key={m.id} className="pinned-row">
                  <button type="button" className="history-row" onClick={() => go(m.bufferId, m.id)}>
                    <span className="small">
                      <span className="search-result-from">{m.from}</span> <span className="muted">in {nameOf(m.bufferId)} · {m.ts ? formatFullTime(m.ts) : ''}</span>
                    </span>
                    <span className="small ellipsis">{firstLine(m.body)}</span>
                  </button>
                  <IconButton
                    name="bookmark_remove"
                    size={14}
                    title="Remove from Later"
                    onClick={() => {
                      setRows((current) => (current as Message[]).filter((x) => x.id !== m.id))
                      void window.moho.rpc('slack', { action: 'setSaved', bufferId: m.bufferId, messageId: m.id, saved: false }).catch(failed)
                    }}
                  />
                </div>
              ))}

            {tab === 'reminders' && (
              <>
                {(rows as Reminder[] | null)?.map((r) => (
                  <div key={r.id} className="pinned-row">
                    <div className="history-row">
                      <span className="small muted">{r.at ? formatFullTime(r.at) : ''}</span>
                      <span className="small ellipsis">{r.text}</span>
                    </div>
                    <IconButton name="task_alt" size={14} title="Done" onClick={() => void call<{ reminders: Reminder[] }>('finishReminder', { id: r.id }).then((a) => setRows(a.reminders)).catch(failed)} />
                    <IconButton name="close" size={14} title="Delete this reminder" onClick={() => void call<{ reminders: Reminder[] }>('finishReminder', { id: r.id, delete: true }).then((a) => setRows(a.reminders)).catch(failed)} />
                  </div>
                ))}
                <div className="small muted">Remind yourself (when is Slack&apos;s own words: &quot;in 2 hours&quot;, &quot;tomorrow at 9am&quot;):</div>
                <div className="field-row">
                  <input className="text-field" placeholder="What" value={text} onChange={(e) => setText(e.target.value)} />
                  <input className="text-field" placeholder="When" value={when} onChange={(e) => setWhen(e.target.value)} />
                  <button
                    type="button"
                    className="button"
                    disabled={!text.trim() || !when.trim()}
                    onClick={() =>
                      void call('remind', { text: text.trim(), when: when.trim() })
                        .then(() => load('reminders'))
                        .catch(failed)
                    }
                  >
                    Remind me
                  </button>
                </div>
              </>
            )}

            {tab === 'scheduled' && (
              <>
                {(rows as Scheduled[] | null)?.map((p) => (
                  <div key={p.id} className="pinned-row">
                    <button type="button" className="history-row" onClick={() => go(p.bufferId)}>
                      <span className="small muted">
                        {p.where ?? ''} · {p.at ? formatFullTime(p.at) : ''}
                      </span>
                      <span className="small ellipsis">{firstLine(p.text)}</span>
                    </button>
                    <IconButton
                      name="close"
                      size={14}
                      title="Take this back"
                      onClick={() => void call<{ scheduled: Scheduled[] }>('unschedule', { id: p.id, version: p.version }).then((a) => setRows(a.scheduled)).catch(failed)}
                    />
                  </div>
                ))}
                <div className="small muted">Schedule a message here:</div>
                <div className="field-row">
                  <input className="text-field" placeholder="What to say" value={text} onChange={(e) => setText(e.target.value)} />
                  <input className="text-field" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                  <button
                    type="button"
                    className="button"
                    disabled={!text.trim() || !when}
                    onClick={() =>
                      void call('schedule', { text: text.trim(), at: Math.floor(new Date(when).getTime() / 1000) })
                        .then(() => load('scheduled'))
                        .catch(failed)
                    }
                  >
                    Schedule
                  </button>
                </div>
              </>
            )}

            {tab === 'bookmarks' && (
              <>
                {(rows as Bookmark[] | null)?.map((b) => (
                  <div key={b.id} className="pinned-row">
                    <button type="button" className="history-row" onClick={() => b.link && void window.moho.openExternal(b.link)}>
                      <span className="small search-result-from">{b.title}</span>
                      <span className="small ellipsis muted">{b.link ?? ''}</span>
                    </button>
                    <IconButton
                      name="close"
                      size={14}
                      title="Remove this bookmark"
                      onClick={() => {
                        setRows((current) => (current as Bookmark[]).filter((x) => x.id !== b.id))
                        void call('setBookmark', { id: b.id, remove: true }).catch(failed)
                      }}
                    />
                  </div>
                ))}
                <div className="field-row">
                  <input className="text-field" placeholder="Name" value={linkName} onChange={(e) => setLinkName(e.target.value)} />
                  <input className="text-field" placeholder="https://" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
                  <button
                    type="button"
                    className="button"
                    disabled={!/^https?:\/\//.test(linkUrl.trim())}
                    onClick={() =>
                      void call('setBookmark', { title: linkName.trim(), link: linkUrl.trim() })
                        .then(() => {
                          setLinkName('')
                          setLinkUrl('')
                          load('bookmarks')
                        })
                        .catch(failed)
                    }
                  >
                    Add
                  </button>
                </div>
              </>
            )}
          </div>
        </HeaderPopover>
      )}
    </>
  )
}
