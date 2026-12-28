import { useEffect } from 'react'
import { Icon } from './Icon'
import { useChat, useStore } from '../state/hooks'
import { embedColor } from '../lib/format'
import { nickColor } from '../lib/util'
import type { Embed } from '../../../shared/wire'

/** The embed kinds the daemon draws as these cards instead of as a link preview. */
export const KICK_EVENT_KINDS = ['kicks', 'gift-sub', 'raid', 'redeem', 'subscribe', 'moderation', 'stream', 'raid-out']

/** The glyphs of a moderation card that is a penalty: red. The rest (a mode, an unban, a shoutout) are not. */
const PUNISHING = ['gavel', 'timer_off', 'delete', 'block']

export function isKickEvent(embed: Embed): boolean {
  return !!embed.kind && KICK_EVENT_KINDS.includes(embed.kind)
}

/** Kick's own mark: a K on a disc. Drawn rather than fetched - it is a few shapes. */
function KicksMark({ size = 16 }: { size?: number }): JSX.Element {
  return (
    <span className="kicks-mark" style={{ width: size, height: size, fontSize: size * 0.68 }} aria-hidden="true">
      K
    </span>
  )
}

/**
 * What somebody did on a Kick stream, as the card Kick draws it - a bar down
 * the edge, a mark for what it was, who did it in bold, and the words - on this
 * client's own surfaces and tokens rather than Kick's page.
 *
 * Every kind of event a Kick channel has, all from the daemon
 * (nobilis/src/backend/kick/chat.rs): KICKs sent, a subscription and one gifted
 * to somebody, a raid, a channel reward redeemed - which keeps the colour the
 * streamer gave it - a ban, a timeout or a chat cleared, and the stream going
 * live or ending.
 */
export function KickEventCard({ embed, bufferId }: { embed: Embed; bufferId?: string }): JSX.Element | null {
  const store = useStore()
  const who = embed.author
  if (!who) return null
  const name = (colour?: string): JSX.Element => (
    <strong className="kick-event-name" style={{ color: colour ?? embed.authorColor ?? nickColor(who) }}>
      {who}
    </strong>
  )
  const accent = embedColor(embed.color) || undefined
  const tint = accent ? ({ '--kick-accent': accent } as React.CSSProperties) : undefined

  if (embed.kind === 'kicks') {
    return (
      <div className="kick-event kicks selectable" style={tint}>
        <div className="kick-event-main">
          <div className="kick-event-line">
            {name()}
            <span className="kick-event-verb">sent</span>
            <KicksMark />
            <strong className="kick-event-amount">{embed.title}</strong>
            {embed.provider && <span className="kick-event-gift small muted">{embed.provider}</span>}
          </div>
          {embed.description && <div className="kick-event-message">{embed.description}</div>}
        </div>
        <span className="kick-event-badge">
          <KicksMark size={30} />
        </span>
      </div>
    )
  }

  if (embed.kind === 'raid') {
    return (
      <div className="kick-event raid selectable">
        <span className="kick-event-badge lead">
          <Icon name="groups" size={20} />
        </span>
        <div className="kick-event-main">
          <div className="kick-event-line">
            {name()}
            <span className="kick-event-verb">
              {embed.title ? 'has raided with' : 'has raided the channel'}
            </span>
            {embed.title && (
              <>
                <strong className="kick-event-amount">{embed.title}</strong>
                <span className="kick-event-verb">{embed.title === '1' ? 'viewer.' : 'viewers.'}</span>
              </>
            )}
          </div>
          {embed.description && <div className="kick-event-message">{embed.description}</div>}
        </div>
      </div>
    )
  }

  // Twitch: the channel being watched is sending its viewers to another (the embed's title is how many, its
  // description the other channel's login), and the card offers to go along.
  if (embed.kind === 'raid-out') {
    const account = bufferId ? store.accountFor(bufferId) : undefined
    return (
      <div className="kick-event raid selectable">
        <span className="kick-event-badge lead">
          <Icon name="groups" size={20} />
        </span>
        <div className="kick-event-main">
          <div className="kick-event-line">
            <span className="kick-event-verb">Raiding</span>
            {name()}
            {embed.title && (
              <>
                <span className="kick-event-verb">with</span>
                <strong className="kick-event-amount">{embed.title}</strong>
                <span className="kick-event-verb">{embed.title === '1' ? 'viewer.' : 'viewers.'}</span>
              </>
            )}
          </div>
          {account && embed.description && (
            <div className="kick-event-message">
              <button type="button" className="button subtle" onClick={() => void store.joinAndOpen(account.id, embed.description ?? '')}>
                Open {who}'s chat
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  if (embed.kind === 'redeem') {
    return (
      <div className="kick-event redeem selectable" style={tint}>
        <span className="kick-event-badge lead">
          <Icon name="stars" size={22} />
        </span>
        <div className="kick-event-main">
          {name(accent)}
          <div className="kick-event-line">
            <span className="kick-event-verb">has redeemed</span>
            <strong>{embed.title}</strong>
          </div>
          {embed.description && <div className="kick-event-message">{embed.description}</div>}
        </div>
      </div>
    )
  }

  if (embed.kind === 'subscribe') {
    return (
      <div className="kick-event subscribe selectable">
        <span className="kick-event-badge lead">
          <Icon name="workspace_premium" size={22} />
        </span>
        <div className="kick-event-line">
          {name()}
          <span className="kick-event-verb">subscribed</span>
          {embed.title && (
            <>
              <span className="kick-event-verb">-</span>
              <strong>{embed.title}</strong>
              <span className="kick-event-verb">months</span>
            </>
          )}
        </div>
      </div>
    )
  }

  if (embed.kind === 'moderation') {
    return (
      <div className={`kick-event moderation selectable${PUNISHING.includes(embed.icon ?? 'gavel') ? '' : ' soft'}`}>
        <span className="kick-event-badge lead">
          <Icon name={embed.icon || 'gavel'} size={20} />
        </span>
        <div className="kick-event-line">
          <strong className="kick-event-name">{who}</strong>
          <span className="kick-event-verb">{embed.title}</span>
          {embed.description && (
            <>
              <span className="kick-event-verb">by</span>
              <strong>{embed.description}</strong>
            </>
          )}
        </div>
      </div>
    )
  }

  if (embed.kind === 'stream') {
    const live = embed.icon === 'live'
    return (
      <div className={`kick-event stream selectable ${live ? 'live' : 'offline'}`}>
        <span className="kick-event-badge lead">
          <Icon name={live ? 'sensors' : 'sensors_off'} size={20} />
        </span>
        <div className="kick-event-line">
          <strong className="kick-event-name">{who}</strong>
          <span className="kick-event-verb">{embed.title}</span>
        </div>
      </div>
    )
  }

  const count = Number(embed.title) || 1
  const recipients = (embed.description ?? '').split('\n').filter(Boolean)
  return (
    <div className="kick-event gift selectable">
      <span className="kick-event-badge lead">
        <Icon name="redeem" size={22} />
      </span>
      <div className="kick-event-main">
        <div className="kick-event-line">
          {name()}
          <span className="kick-event-verb">gifted {count === 1 ? 'a sub' : `${count} subs`}</span>
          {recipients.length === 1 && (
            <>
              <span className="kick-event-verb">to</span>
              <strong style={{ color: nickColor(recipients[0]) }}>{recipients[0]}</strong>
            </>
          )}
        </div>
        {recipients.length > 1 && (
          <div className="kick-event-recipients">
            <span className="kick-event-verb">to</span>
            {recipients.map((r) => (
              <strong key={r} className="kick-event-recipient" style={{ color: nickColor(r) }}>
                {r}
              </strong>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * A call in the history: how it went, how long it lasted, and calling back. The message's own words are a copy's and a
 * search's; the daemon says the same in the embed, with the glyph for it (Telegram's: `call_line` in its messages.rs).
 */
export function CallCard({ embed, bufferId }: { embed: Embed; bufferId: string }): JSX.Element {
  const store = useStore()
  const busy = useChat((s) => !!s.activeCall)
  const routed = useChat((s) => s.accounts.find((a) => a.id === s.buffers.find((b) => b.id === bufferId)?.accountId)?.useTor ?? false)
  const video = embed.target === 'video'
  if (!bufferId.startsWith('telegram:')) return <ConferenceCard embed={embed} bufferId={bufferId} />
  return (
    <NotificationCard icon={embed.icon ?? 'call'} warning={embed.icon?.includes('missed')} call>
      <strong>{embed.title}</strong>
      {embed.description && <span className="small muted">{embed.description}</span>}
      <button type="button" className="button quiet" disabled={busy || routed} title={routed ? 'Calls are off for an account that goes through Tor' : `${video ? 'Video' : 'Voice'} call`} onClick={() => void store.callTelegram(bufferId, video)}>
        <Icon name={video ? 'videocam' : 'call'} size={14} /> Call
      </button>
    </NotificationCard>
  )
}

/**
 * A call held elsewhere: Slack's huddles and Rocket.Chat's conferences. Its button is the daemon's: with an address it is a
 * page to open; Rocket.Chat's have none, and join the call the card is about or start another.
 */
function ConferenceCard({ embed, bufferId }: { embed: Embed; bufferId: string }): JSX.Element {
  const store = useStore()
  const { cta, target: callId } = embed
  const rocketchat = bufferId.startsWith('rocketchat:')
  // A card kept from before may say a call goes on that is long over.
  useEffect(() => {
    if (rocketchat && callId && embed.icon !== 'call_end' && embed.icon !== 'phone_missed') store.rocketchatCalls.refresh(bufferId, callId)
    // Once for each time it is shown: what changes after that the daemon says by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, bufferId, callId])
  const canStart = useChat((s) => (s.rocketchatOffers[bufferId]?.canStart ?? false) && !s.rocketchatCalling[bufferId])
  const press = (): void => {
    if (cta?.url) void window.moho.openExternal(cta.url)
    else if (cta?.label === 'Join' && callId) void store.rocketchatCalls.join(bufferId, callId, false)
    else void store.rocketchatCalls.start(bufferId, false)
  }
  return (
    <NotificationCard icon={embed.icon ?? 'call'} warning={embed.icon?.includes('missed')} call>
      <strong>{embed.title}</strong>
      {embed.description && <span className="small muted">{embed.description}</span>}
      {cta && (cta.url || cta.label === 'Join' || canStart) && (
        <button type="button" className="button quiet" title={cta.url || cta.label === 'Join' ? 'Opens in your browser' : undefined} onClick={press}>
          <Icon name={cta.label === 'Join' ? 'videocam' : 'call'} size={14} /> {cta.label}
        </button>
      )}
    </NotificationCard>
  )
}

/**
 * A line the service wrote rather than somebody saying it - a join, a topic change, a notice about the
 * conversation - as the same card the events above are, so every protocol's notifications look alike and a
 * protocol added later gets them by sending a line that is not speech. It carries the words as the log draws
 * them (links and emoji in place), a mark for what kind of line it was, and takes the red of a warning.
 */
export function NotificationCard({ icon, warning, call, children }: { icon: string; warning?: boolean; call?: boolean; children: React.ReactNode }): JSX.Element {
  return (
    <div className={`kick-event notification selectable${warning ? ' warning' : ''}${call ? ' call' : ''}`}>
      <span className="kick-event-badge lead">
        <Icon name={icon} size={18} />
      </span>
      <div className="kick-event-line">{children}</div>
    </div>
  )
}
