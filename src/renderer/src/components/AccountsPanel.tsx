import { outsideUrl } from '../../../shared/outside'
import { visibleName } from '../../../shared/filenames'
import { ROUTE_KEPT } from '../../../shared/routing'
import { MattermostAccountTools } from './MattermostAccountTools'
import { SwitchRow } from './Switch'
import { useEffect, useRef, useState } from 'react'
import { Icon, ServiceMark } from './Icon'
import { AccountFace, AccountList, MasterDetail, StatePill, Tabs, accountState, accountWhere, takeAccountsAsk } from './AccountList'
import { SavedMark, useSavedFlash } from './settings/controls'
import { MatrixAccountTools } from './MatrixAccountTools'
import { RocketChatAccountTools } from './RocketChatAccountTools'
import { GoogleChatAccountTools } from './GoogleChatAccountTools'
import { SlackAccountTools } from './SlackAccountTools'
import { StoatAccountTools } from './StoatAccountTools'
import { TelegramAccountTools } from './TelegramAccountTools'
import { SignalAccountTools } from './SignalAccountTools'
import { XmppAccountTools } from './XmppAccountTools'
import { XmppDataForm, type XmppForm } from './XmppDataForm'
import { SteamAccountTools } from './SteamAccountTools'
import { TwitchSignIn } from './TwitchSignIn'
import { IgnoreList } from './IgnoreList'
import { BlockedList } from './BlockedList'
import { TunnelAllSwitch } from './settings/Tunnel'
import { useChat, useConnectionDetail, usePref, useStore } from '../state/hooks'
import { useMediaUrl } from '../lib/route'
import { slackAppUrl } from '../lib/slackapp'
import { bufferDisplayName, classes, resolveMediaUrl, serviceIcon, serviceLabel } from '../lib/util'
import { IRC_NETWORKS, ircNetworkFor } from '../lib/networks'
import type { Account } from '../../../shared/wire'

/**
 * The services this window can draw a sign-in form for.
 *
 * Not a list of what moho supports - that is the daemon's to say, and it says
 * it through `listProtocols`. This is the other half of the question, which
 * only the window can answer: a protocol the daemon speaks but this has no
 * form for cannot be added from here, and a chip that opens nothing would be
 * worse than no chip.
 *
 * What is offered is the intersection, in the daemon's order. So a protocol
 * that gains a backend appears here as soon as it gains a form, and one the
 * daemon stops offering disappears without this file being touched.
 */
const FORMS = ['irc', 'discord', 'sneedchat', 'matrix', 'kick', 'steam', 'twitch', 'telegram', 'stoat', 'fluxer', 'mattermost', 'rocketchat', 'googlechat', 'slack', 'xmpp', 'signal'] as const
type AddableService = (typeof FORMS)[number]

/** What `listProtocols` answers with. */
interface Protocol {
  id: string
  name: string
  available: boolean
}

/** Single-line description of each service: what somebody choosing one wants to know first. */
const SERVICE_BLURB: Record<AddableService, string> = {
  irc: 'A classic well proven protocol',
  discord: 'Popular chat service for gamers and communities',
  sneedchat: 'Kiwi Farms live chat service',
  matrix: 'Decentralized, secure, and encrypted messaging protocol',
  kick: 'Live streaming platform with interactive chat',
  steam: 'Gaming platform for friends and group chats',
  twitch: 'Live streaming platform for gaming and entertainment',
  telegram: 'Cloud-based messaging with channels and groups',
  stoat: 'Self hosted chat service designed to be an alternative to Discord',
  fluxer: 'Self hosted chat service designed to be an alternative to Discord',
  mattermost: 'Open-source, self-hosted team collaboration and chat',
  xmpp: 'Open, federated instant messaging protocol',
  signal: 'Privacy-focused messaging with end-to-end encryption',
  rocketchat: 'Open-source, self-hosted team communication platform',
  googlechat: "Google's messaging for Gmail and Google Workspace",
  slack: 'Team messaging for workplaces and communities'
}

/**
 * How far along a service's support is, said beside its name wherever an
 * account is added - so nobody signs an account they care about into
 * something still being built without being told. Red is a warning, green a
 * service that works but is still settling.
 */
const SERVICE_STAGE: Partial<Record<AddableService, { words: string; tone: 'red' | 'green' }>> = {
  signal: { words: '(Alpha) (DANGEROUS)', tone: 'red' },
  sneedchat: { words: '(Beta)', tone: 'green' },
  fluxer: { words: '(Beta)', tone: 'green' },
  mattermost: { words: '(Beta)', tone: 'green' },
  googlechat: { words: '(Beta)', tone: 'green' },
  slack: { words: '(Alpha)', tone: 'red' }
}

function ServiceStage({ service }: { service: AddableService }): JSX.Element | null {
  const stage = SERVICE_STAGE[service]
  if (!stage) return null
  return <span className={`service-stage service-stage-${stage.tone}`}>{stage.words}</span>
}

/** What the right-hand side is showing: an account's page, or the way to add one. */
type View = { kind: 'account'; id: string } | { kind: 'add'; service: AddableService | null }

/**
 * Settings → Accounts: every account down the left, the chosen one's page on
 * the right (#339).
 *
 * It used to be a card per account that folded open in place, inside a group
 * per service that folded too. One open card was two screens long, pushed
 * every other account off the page, and scrolled its own Connect button away;
 * and what was in it came in a different order on every service. The list now
 * stays where it is, and an account's settings are tabs of one page - the same
 * tabs on every service, with the service's own things in one of their own.
 */
export function AccountsPanel(): JSX.Element {
  const accounts = useChat((s) => s.accounts)
  const pendingLink = useChat((s) => s.pendingLink)
  // A link that could not be followed because there is no account on that
  // network yet opens this page with its form already showing. Nothing else
  // on the page would explain why you are here.
  const [view, setView] = useState<View | null>(() => {
    const asked = takeAccountsAsk()
    if (pendingLink) return { kind: 'add', service: 'irc' }
    if (asked && 'add' in asked) return { kind: 'add', service: null }
    if (asked && 'accountId' in asked) return { kind: 'account', id: asked.accountId }
    return null
  })
  useEffect(() => {
    if (pendingLink) setView({ kind: 'add', service: 'irc' })
  }, [pendingLink])

  // Which protocols the daemon offers, asked once. The two are deployed
  // separately and either can be older than the other, which is the whole
  // reason to ask rather than to assume.
  const [protocols, setProtocols] = useState<Protocol[] | null>(null)
  useEffect(() => {
    void window.moho
      .rpc<Protocol[]>('listProtocols')
      // A daemon too old to answer leaves the window with what it can draw,
      // which is what it did before it asked at all.
      .catch(() => null)
      .then(setProtocols)
  }, [])

  const addable: AddableService[] = (
    protocols
      ? protocols.filter((p) => p.available).map((p) => p.id)
      : (FORMS as readonly string[]).slice()
  ).filter((id): id is AddableService => (FORMS as readonly string[]).includes(id))

  const nameFor = (service: string): string =>
    protocols?.find((p) => p.id === service)?.name ?? serviceLabel(service)

  // By service, in the order the picker offers them, so the two halves of
  // this page agree about what order services come in. An account on a
  // service this window cannot add is still listed, after the rest.
  const order = (a: Account): number => {
    const at = (addable as string[]).indexOf(a.service)
    return at < 0 ? addable.length : at
  }
  const listed = [...accounts].sort((a, b) => order(a) - order(b))

  /**
   * The account that was just added, chosen once it appears.
   *
   * A form says it is done before the list has the new account in it, and the
   * new account's id is the daemon's to make up. So what is remembered is who
   * was here before, and the first one who was not is the one.
   */
  const before = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!before.current) return
    const fresh = accounts.find((a) => !before.current!.has(a.id))
    if (!fresh) return
    before.current = null
    setView({ kind: 'account', id: fresh.id })
  }, [accounts])
  const added = (): void => {
    before.current = new Set(accounts.map((a) => a.id))
    setView(null)
    // If nothing new turns up, nothing is waited for.
    setTimeout(() => (before.current = null), 15_000)
  }

  // What is on the right when nobody has chosen: the account that most needs
  // looking at, else the first - or, with no accounts at all, the way to add one.
  const fallback =
    listed.find((a) => a.state === 'auth_failed' || a.state === 'error') ?? listed.find((a) => a.state === 'connecting') ?? listed[0]
  const shown: View =
    view?.kind === 'add'
      ? view
      : view && accounts.some((a) => a.id === view.id)
        ? view
        : fallback
          ? { kind: 'account', id: fallback.id }
          : { kind: 'add', service: null }
  const account = shown.kind === 'account' ? accounts.find((a) => a.id === shown.id) : undefined

  return (
    <MasterDetail
      chosen={view !== null || accounts.length === 0}
      solo={accounts.length === 0}
      onBack={() => setView(null)}
      backLabel="Accounts"
      pageKey={shown.kind === 'account' ? shown.id : `add:${shown.service ?? ''}`}
      list={
        <AccountList
          accounts={listed}
          selected={shown.kind === 'account' ? shown.id : null}
          onSelect={(id) => setView({ kind: 'account', id })}
          nameFor={nameFor}
          label="Accounts"
        >
          <button
            type="button"
            data-add-account
            className={classes('account-list-add', shown.kind === 'add' && 'active')}
            onClick={() => setView({ kind: 'add', service: null })}
          >
            <span className="account-list-add-mark">
              <Icon name="add" size={18} />
            </span>
            Add an account
          </button>
        </AccountList>
      }
    >
      {account ? (
        <AccountPage account={account} serviceName={nameFor(account.service)} />
      ) : (
        <AddAccount
          service={shown.kind === 'add' ? shown.service : null}
          addable={addable}
          nameFor={nameFor}
          first={accounts.length === 0}
          onPick={(service) => setView({ kind: 'add', service })}
          onDone={added}
          onCancel={accounts.length ? () => setView(null) : undefined}
        />
      )}
    </MasterDetail>
  )
}

/**
 * Adding an account: which service, then that service's own form.
 *
 * Two steps rather than a row of chips with a form opening under it. The
 * services have a line each describing what they are, and the form deserves
 * the page to itself rather than the gap between the chips and the list.
 */
function AddAccount({
  service,
  addable,
  nameFor,
  first,
  onPick,
  onDone,
  onCancel
}: {
  service: AddableService | null
  addable: AddableService[]
  nameFor: (service: string) => string
  /** Whether this would be the first account, which is when the page has to explain itself. */
  first: boolean
  onPick: (service: AddableService | null) => void
  onDone: () => void
  onCancel?: () => void
}): JSX.Element {
  if (!service) {
    return (
      <div className="page">
        <header className="page-head">
          <div className="page-head-text">
            <h2 className="page-title">Add an account</h2>
            <p className="page-sub">
              {first
                ? 'Pick a service to connect. moho stays connected in the background, even with this window closed.'
                : 'Pick a service. You can have as many accounts on each as you like.'}
            </p>
          </div>
        </header>
        <div className="service-grid">
          {addable.map((id) => (
            <button key={id} type="button" data-add-service={id} className="service-tile" onClick={() => onPick(id)}>
              <span className="service-tile-mark">
                <ServiceMark icon={serviceIcon(id)} size={22} />
              </span>
              <span className="service-tile-text">
                <span className="service-tile-name">
                  {nameFor(id)}
                  <ServiceStage service={id} />
                </span>
                <span className="service-tile-blurb">{SERVICE_BLURB[id]}</span>
              </span>
              <Icon name="chevron_right" size={18} className="service-tile-go" />
            </button>
          ))}
        </div>
        {/* Before the first account rather than after: adding one is the
            first thing that fetches anything, and somebody who needs all
            of it through Tor needs that from the start. Settings → Tor
            has the same switch for the rest of the time. */}
        {first && (
          <section className="page-section">
            <h4 className="section-label">Before you connect</h4>
            <div className="card">
              <TunnelAllSwitch />
            </div>
          </section>
        )}
      </div>
    )
  }

  return (
    <div className="page">
      <header className="page-head">
        <span className="page-head-mark">
          <ServiceMark icon={serviceIcon(service)} size={26} />
        </span>
        <div className="page-head-text">
          <h2 className="page-title">
            Add {/^[aeiou]/i.test(nameFor(service)) || ['IRC', 'XMPP'].includes(nameFor(service)) ? 'an' : 'a'} {nameFor(service)} account
            <ServiceStage service={service} />
          </h2>
          <p className="page-sub">{SERVICE_BLURB[service]}</p>
        </div>
        <button type="button" className="button quiet" onClick={() => onPick(null)}>
          <Icon name="apps" size={16} /> All services
        </button>
      </header>
      <div className="add-account-form">
        {service === 'irc' && <IrcForm onDone={onDone} />}
        {service === 'discord' && <DiscordForm />}
        {service === 'sneedchat' && <SneedChatForm />}
        {service === 'matrix' && <MatrixForm />}
        {service === 'kick' && <KickForm onDone={onDone} />}
        {service === 'steam' && <SteamForm onDone={onDone} />}
        {service === 'twitch' && <TwitchForm onDone={onDone} />}
        {service === 'telegram' && <TelegramForm onDone={onDone} />}
        {service === 'stoat' && <StoatForm onDone={onDone} />}
        {service === 'fluxer' && <FluxerForm onDone={onDone} />}
        {service === 'mattermost' && <MattermostForm onDone={onDone} />}
        {service === 'signal' && <SignalForm onDone={onDone} />}
        {service === 'xmpp' && <XmppForm onDone={onDone} />}
        {service === 'rocketchat' && <RocketChatForm onDone={onDone} />}
        {service === 'googlechat' && <GoogleChatForm onDone={onDone} />}
        {service === 'slack' && <SlackForm onDone={onDone} />}
      </div>
      {onCancel && (
        <div className="page-foot">
          <button type="button" className="button quiet" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Muted and hidden channels for one account, and the only way back from
 * either.
 *
 * Hiding a buffer removes its row, which also removes the context menu that
 * hid it - so without a list somewhere else, a hidden channel is gone for
 * good. Muting has the same problem one step removed: muting a server buffer
 * silences the whole account, and if that server buffer is *also* hidden there
 * is no row left holding the toggle that would undo it.
 */
function HiddenAndMuted({ accountId }: { accountId: string }): JSX.Element | null {
  const buffers = useChat((s) => s.buffers)
  const [muted, setMuted] = usePref<string[]>('mutedBuffers', [])
  const [hidden, setHidden] = usePref<string[]>('hiddenBuffers', [])

  const store = useStore()
  // Muted by the old list in this window, or by the level the daemon keeps now.
  const isMutedNow = (b: { id: string; notify?: string }): boolean => muted.includes(b.id) || b.notify === 'mute'
  const mine = buffers.filter((b) => b.accountId === accountId && (isMutedNow(b) || hidden.includes(b.id)))
  if (!mine.length) return null

  const drop = (list: string[], id: string): string[] => list.filter((x) => x !== id)

  return (
    <details className="recover-list">
      <summary className="small">
        Hidden and muted channels <span className="muted">({mine.length})</span>
      </summary>
      {mine.map((b) => {
        const isHidden = hidden.includes(b.id)
        const isMuted = isMutedNow(b)
        return (
          <div key={b.id} className="recover-row">
            <span className="ellipsis recover-name" title={b.name}>
              {bufferDisplayName(b.name)}
            </span>
            <span className="small muted recover-state">
              {[isHidden && 'hidden', isMuted && 'muted'].filter(Boolean).join(' · ')}
            </span>
            {isHidden && (
              <button type="button" className="button subtle" onClick={() => setHidden(drop(hidden, b.id))}>
                Show
              </button>
            )}
            {isMuted && (
              <button
                type="button"
                className="button subtle"
                onClick={() => {
                  if (muted.includes(b.id)) setMuted(drop(muted, b.id))
                  if (b.notify === 'mute') void store.setNotifyLevel(b.id, 'default')
                }}
              >
                Unmute
              </button>
            )}
          </div>
        )
      })}
    </details>
  )
}

/**
 * Per-server icon overrides for one account.
 *
 * Lives here rather than in Settings because the thing being renamed belongs
 * to an account - and because a rail tile is too small to hang an edit
 * affordance off without getting in the way of dragging it.
 *
 * Discord and Matrix supply icons of their own; this outranks them, and is the
 * only way to give an icon to something that has none - an IRC network, a
 * Sneedchat account, a guild whose owner never set one.
 */
function GroupIcons({ accountId }: { accountId: string }): JSX.Element | null {
  const store = useStore()
  const media = useMediaUrl(accountId)
  const groups = useChat((s) => s.groups)
  const [icons, setIcons] = usePref<Record<string, string>>('groupIcons', {})

  const mine = groups.filter((g) => g.accountId === accountId)
  if (!mine.length) return null

  const choose = (groupId: string): void => {
    void window.moho.importGroupIcon(groupId).then((res) => {
      if (res.error) store.toast('error', res.error)
      // No path and no error means the picker was dismissed.
      else if (res.path) setIcons({ ...icons, [groupId]: res.path })
    })
  }

  const clear = (groupId: string): void => {
    const next = { ...icons }
    delete next[groupId]
    setIcons(next)
  }

  return (
    <div className="group-icons">
      <div className="small muted">Server icons</div>
      {mine.map((g) => {
        const custom = icons[g.id]
        const shown = custom || g.iconUrl
        return (
          <div key={g.id} className="group-icon-row">
            <span className="group-icon-preview">
              {shown ? (
                <img src={media(shown)} alt="" />
              ) : (
                <Icon name={g.kind === 'dms' ? 'forum' : 'tag'} size={16} />
              )}
            </span>
            <span className="ellipsis group-icon-name">{g.name}</span>
            <button type="button" className="button subtle" onClick={() => choose(g.id)}>
              {custom ? 'Replace' : 'Upload'}
            </button>
            {custom && (
              <button type="button" className="button subtle" onClick={() => clear(g.id)}>
                Reset
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** The parts of an account's page. The same on every service; each is shown only when it has something in it. */
type AccountTab = 'general' | 'connection' | 'servers' | 'ignored' | 'service'

/** The services with things of their own to manage, and what their tab holds. */
const SERVICE_TAB: Partial<Record<Account['service'], string>> = {
  matrix: 'Sessions, keys and your profile on the homeserver',
  steam: 'What Steam says about the account, and where it is signed in',
  stoat: 'Your profile and sessions on this instance',
  fluxer: 'Your profile on this instance',
  mattermost: 'Your profile, status, threads and sessions on this server',
  telegram: 'Your profile and where the account is signed in',
  signal: 'Linked devices, your username, stories and call links',
  xmpp: 'The server, your profile, and what it publishes for you',
  twitch: 'Video, moderation and whispers',
  kick: 'The channels you follow',
  rocketchat: 'Server, E2EE keys, presence and Omnichannel',
  googlechat: 'Status, DND, direct messages, Spaces and invitations',
  slack: 'Your profile, status, paused notifications, and signing out'
}

/**
 * One account's page: a head that stays put, and tabs under it.
 *
 * The head carries what the account is and the one thing done to it most -
 * connecting and disconnecting - so neither scrolls away. What the daemon
 * says about a connection that is not working is a banner under it, with the
 * way past it, rather than a grey line among the settings.
 */
function AccountPage({ account, serviceName }: { account: Account; serviceName: string }): JSX.Element {
  const store = useStore()
  const groups = useChat((s) => s.groups)
  const buffers = useChat((s) => s.buffers)
  const [hidden] = usePref<string[]>('hiddenBuffers', [])
  const [muted] = usePref<string[]>('mutedBuffers', [])
  const reauthing = useChat((s) => s.discordReauthAccountId) === account.id
  const tunnelAll = useChat((s) => s.tunnelAll)
  const googleChatBlocked = account.service === 'googlechat' && (account.useTor || tunnelAll)
  const connected = account.state === 'connected'
  /**
   * A connection attempt in progress is a third state, not a variety of
   * "disconnected".
   *
   * Treating it as one meant the button read Connect while an attempt was
   * already running, and pressing it started another - which leaves the state
   * exactly where it was, so a connection stuck retrying looked like a dead
   * button. What is wanted there is a way to stop.
   */
  const connecting = account.state === 'connecting'
  const state = accountState(account)
  // What the daemon last said about why. Only meaningful while something is
  // wrong, which is exactly when the state alone explains nothing.
  const detail = useConnectionDetail(account.id)
  const held = account.service === 'discord' && !!detail?.startsWith('Holding the Discord connection')

  const call = (method: string, params: Record<string, unknown>): void => {
    void window.moho
      .rpc(method, params)
      .then(() => store.refreshAccounts())
      .catch((e: Error) => store.toast(e.message === ROUTE_KEPT ? 'info' : 'error', e.message))
  }

  const hasServers =
    groups.some((g) => g.accountId === account.id) ||
    buffers.some((b) => b.accountId === account.id && (hidden.includes(b.id) || muted.includes(b.id) || b.notify === 'mute'))
  const serviceTab = SERVICE_TAB[account.service]
  // An XMPP account that was turned away is put right in its own tab: the
  // certificate to look at, the password to replace.
  const stoppedXmpp = account.service === 'xmpp' && account.state === 'auth_failed'
  const tabs: { id: AccountTab; label: string; icon: string; badge?: boolean }[] = [
    { id: 'general', label: 'General', icon: 'person' },
    { id: 'connection', label: 'Connection', icon: 'lan', badge: account.service === 'discord' && account.state === 'auth_failed' },
    ...(hasServers ? [{ id: 'servers' as const, label: 'Servers', icon: 'dns' }] : []),
    { id: 'ignored', label: 'Ignored', icon: 'block' },
    ...(serviceTab ? [{ id: 'service' as const, label: serviceName, icon: 'tune', badge: stoppedXmpp }] : [])
  ]
  const [wanted, setTab] = useState<AccountTab>(stoppedXmpp ? 'service' : 'general')
  // Signing in to Discord again happens on Connection, wherever it was asked for.
  useEffect(() => {
    if (reauthing) setTab('connection')
  }, [reauthing])
  const tab = tabs.some((t) => t.id === wanted) ? wanted : 'general'

  const route = <RouteLevel account={account} onChange={(level) => call('setAccountRoute', { accountId: account.id, level })} />

  return (
    <div className="page account-page">
      <header className="page-head">
        <AccountFace account={account} size={48} />
        <div className="page-head-text">
          <h2 className="page-title ellipsis">{account.displayName || account.id}</h2>
          <p className="page-sub">
            <StatePill account={account} />
            <span className="ellipsis">{accountWhere(account, serviceName)}</span>
          </p>
        </div>
        {connecting && (
          <button
            type="button"
            className="button quiet"
            // Starting over, for an attempt that is retrying without getting
            // anywhere: the daemon tears the old one down before starting.
            title="Stop this attempt and start again"
            onClick={() => {
              call('setAccountConnected', { accountId: account.id, connected: false })
              setTimeout(() => call('setAccountConnected', { accountId: account.id, connected: true }), 400)
            }}
          >
            <Icon name="refresh" size={16} /> Retry
          </button>
        )}
        <button
          type="button"
          className={connected || connecting ? 'button quiet' : 'button primary'}
          onClick={() =>
            call('setAccountConnected', {
              accountId: account.id,
              // Stopping covers both being connected and trying to be.
              connected: !connected && !connecting
            })
          }
        >
          <Icon name={connected || connecting ? 'power_settings_new' : 'bolt'} size={16} />
          {connected ? 'Disconnect' : connecting ? 'Cancel' : 'Connect'}
        </button>
      </header>

      {/* Whatever is in the way, and the way past it. */}
      {(state.tone === 'bad' || (detail && state.tone !== 'ok')) && (
        <div className={classes('page-banner', `tone-${state.tone}`, held && 'held')} role="status">
          <Icon name={state.tone === 'busy' ? 'hourglass_top' : state.tone === 'off' ? 'info' : 'error'} size={20} />
          <div className="page-banner-text">
            <div className="page-banner-title">{state.words}</div>
            {detail && <div className="page-banner-detail account-detail selectable">{detail}</div>}
            {!detail && account.service === 'discord' && account.state === 'auth_failed' && (
              <div className="page-banner-detail">Discord revoked this login. Sign in again to reconnect; nothing else about the account is lost.</div>
            )}
            {!detail && account.service === 'sneedchat' && account.state === 'auth_failed' && (
              <div className="page-banner-detail">The forum wants its sign-in check done in a browser.</div>
            )}
            {!detail && account.service === 'slack' && account.state === 'auth_failed' && (
              <div className="page-banner-detail">
                Slack signed this session out (from Slack&apos;s own list of sessions, a password change, or the workspace),
                so moho stopped trying. Sign in again to reconnect; nothing else about the account is lost.
              </div>
            )}
            {!detail && account.service === 'googlechat' && account.state === 'auth_failed' && (
              <div className="page-banner-detail">
                Google signed this session out (from another device, a password change, or Google&apos;s own checks), so moho
                stopped trying. Sign in again to reconnect; nothing else about the account is lost.
              </div>
            )}
          </div>
          {/* Held for having logged in too often (see nobilis's identify_budget): said in full, with the way past it. */}
          {held && (
            <button
              type="button"
              className="button quiet"
              title="Many fresh logins can get an account flagged as spam by Discord. This one is counted."
              onClick={() => call('connectDiscordAnyway', { accountId: account.id })}
            >
              Connect anyway
            </button>
          )}
          {account.service === 'sneedchat' && account.state === 'auth_failed' && (
            <SneedChatBrowserLogin accountId={account.id} useTor={account.useTor} bare />
          )}
          {account.service === 'discord' && account.state === 'auth_failed' && (
            <button type="button" className="button primary" onClick={() => store.setDiscordReauth(account.id)}>
              Sign in again
            </button>
          )}
          {account.service === 'slack' && account.state === 'auth_failed' && (
            <button
              type="button"
              className="button primary"
              onClick={() =>
                void window.moho.browserLogin('slack', account.id).then((r) => {
                  if (r.ok) store.refreshAccounts()
                  else if (r.error && r.error !== 'cancelled') store.toast('error', r.error)
                })
              }
            >
              Sign in again
            </button>
          )}
          {account.service === 'googlechat' && account.state === 'auth_failed' && (
            <>
              <button
                type="button"
                className="button primary"
                disabled={googleChatBlocked}
                title={googleChatBlocked ? 'Google Chat signs in through your web browser, which moho cannot send through Tor or a proxy.' : undefined}
                onClick={() =>
                  void window.moho.browserLogin('googlechat', account.id).then((r) => {
                    if (r.ok) store.refreshAccounts()
                    else if (r.error && r.error !== 'cancelled') store.toast('error', r.error)
                  })
                }
              >
                Sign in again
              </button>
              {googleChatBlocked && (
                <p className="small muted">
                  Google Chat signs in through your web browser, which moho cannot send through Tor or a proxy. Turn off routing to sign in.
                </p>
              )}
            </>
          )}
          {stoppedXmpp && tab !== 'service' && (
            <button type="button" className="button primary" onClick={() => setTab('service')}>
              Put it right
            </button>
          )}
        </div>
      )}

      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Account settings" />

      <div key={tab} className="page-tab" role="tabpanel">
        {tab === 'general' && (
          <>
            <section className="page-section">
              <h4 className="section-label">How moho shows you</h4>
              <div className="card card-fields">
                {/* Local, and it says so: the service is never told, and being
                    addressed is still decided against the name the service knows
                    you by - so calling yourself "You" cannot stop anyone reaching
                    you. It changes what moho calls you, mentions of you included. */}
                <LabeledInput
                  label="Display name"
                  help="Only here. Mentions of you are shown with this name; who can ping you does not change."
                  defaultValue={account.displayName}
                  placeholder="What moho calls you here"
                  onCommit={(name) => call('setAccountDisplayName', { accountId: account.id, name })}
                />
                {/* The other half of being addressed: your name is simply the one
                    word everybody has. Per account rather than everywhere, because
                    a word that means you on one network is somebody's ordinary
                    vocabulary on another - the words that apply everywhere are in
                    Settings. */}
                <LabeledInput
                  label="Highlight keywords"
                  help="Separate them with commas. Whole words only, and case does not matter. They apply to messages that arrive after you add them."
                  defaultValue={(account.highlightKeywords ?? []).join(', ')}
                  placeholder="a project, a name you also answer to"
                  onCommit={(words) =>
                    call('setHighlightKeywords', {
                      accountId: account.id,
                      keywords: words.split(',')
                    })
                  }
                />
              </div>
            </section>
            <section className="page-section">
              <h4 className="section-label danger">Remove</h4>
              <RemoveAccount account={account} />
            </section>
          </>
        )}

        {tab === 'connection' && (
          <>
            {account.service === 'irc' && (
              <section className="page-section">
                <h4 className="section-label">Signing in</h4>
                <div className="card card-fields">
                  <LabeledInput
                    label="Autojoin channels"
                    help="Joined each time this account connects."
                    defaultValue={account.autojoin}
                    placeholder="#one,#two"
                    onCommit={(channels) => call('setAccountAutojoin', { accountId: account.id, channels })}
                  />
                  <IrcSasl account={account} call={call} />
                  <LabeledInput
                    label="NickServ password"
                    help="Sent to NickServ after connecting, for networks without SASL."
                    type="password"
                    placeholder={account.hasNickservPassword ? '(set)' : 'unset'}
                    onCommit={(password) => call('setAccountNickservPassword', { accountId: account.id, password })}
                  />
                </div>
              </section>
            )}
            {account.service === 'discord' && (
              <section className="page-section">
                <h4 className="section-label">Signing in</h4>
                <div className="card">
                  <DiscordReauth account={account} />
                </div>
              </section>
            )}
            {account.service === 'sneedchat' && (
              <section className="page-section">
                <h4 className="section-label">Signing in</h4>
                <div className="card">
                  <SneedChatBrowserLogin accountId={account.id} useTor={account.useTor} />
                </div>
              </section>
            )}
            <section className="page-section">
              <h4 className="section-label">Where its traffic goes</h4>
              <div className="card">{route}</div>
            </section>
          </>
        )}

        {tab === 'servers' && (
          <section className="page-section">
            <h4 className="section-label">Servers and channels</h4>
            <div className="card">
              <GroupIcons accountId={account.id} />
              <HiddenAndMuted accountId={account.id} />
            </div>
          </section>
        )}

        {tab === 'ignored' && (
          <section className="page-section">
            <h4 className="section-label">People you ignore</h4>
            <div className="card">
              {/* Every service. Ignoring is cross-protocol and has been since
                  #131; reading the list back was Matrix-only, which made it a
                  setting somebody could switch on and never find again. */}
              <IgnoreList account={account} showEmpty />
            </div>
            {/* The other kind of shutting somebody out, where the service has one. */}
            {(account.service === 'steam' || account.service === 'stoat' || account.service === 'fluxer') && (
              <>
                <h4 className="section-label section-label-next">People the account has blocked</h4>
                <div className="card">
                  <BlockedList account={account} />
                </div>
              </>
            )}
          </section>
        )}

        {/* XMPP has more of its own than a card holds: a section each, down the side. */}
        {tab === 'service' && account.service === 'xmpp' && <XmppAccountTools account={account} />}
        {tab === 'service' && account.service === 'signal' && <SignalAccountTools account={account} />}
        {tab === 'service' && account.service === 'matrix' && <MatrixAccountTools account={account} />}
        {tab === 'service' && account.service === 'telegram' && <TelegramAccountTools account={account} />}

        {tab === 'service' && !['xmpp', 'signal', 'matrix', 'telegram'].includes(account.service) && (
          <section className="page-section">
            <h4 className="section-label">{serviceTab}</h4>
            <div className="card">
              {account.service === 'steam' && <SteamAccountTools account={account} />}
              {(account.service === 'stoat' || account.service === 'fluxer') && <StoatAccountTools account={account} />}
              {account.service === 'twitch' && <TwitchAccountTools account={account} />}
              {account.service === 'kick' && <KickFollowSync account={account} />}
              {account.service === 'mattermost' && <MattermostAccountTools account={account} />}
              {account.service === 'rocketchat' && <RocketChatAccountTools account={account} />}
              {account.service === 'googlechat' && <GoogleChatAccountTools account={account} />}
              {account.service === 'slack' && <SlackAccountTools account={account} />}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

/**
 * Taking an account off. Asked first, in place: removing takes the saved
 * sign-in, the history kept here and - for Matrix - this device's keys, and
 * none of it comes back; it used to happen on the first click.
 */
function RemoveAccount({ account }: { account: Account }): JSX.Element {
  const store = useStore()
  const [confirming, setConfirming] = useState(false)
  return (
    <div className="card danger-zone">
      {confirming ? (
        <div className="remove-confirm" role="alertdialog" aria-label="Remove this account?">
          <span>
            Remove {account.displayName || account.id}? Its saved sign-in and the history kept here are deleted
            {account.service === 'matrix' ? ', and so are this device’s keys, so encrypted history stays unreadable if you add it again' : ''}
            .
          </span>
          <div className="field-row">
            <button
              type="button"
              className="button danger"
              onClick={() => {
                // Its conversations and its rail entry with it, once it
                // is gone. An account's own entry is listed for as long
                // as the account exists, and nothing announces it going,
                // so a removed account's tile stayed until a restart.
                void window.moho
                  .rpc('removeAccount', { accountId: account.id })
                  .then(() => Promise.all([store.refreshAccounts(), store.refreshBuffers(), store.refreshGroups()]))
                  .catch((e: Error) => store.toast('error', e.message))
              }}
            >
              <Icon name="delete" size={16} /> Remove
            </button>
            <button type="button" className="button quiet" autoFocus onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <div className="setting-row">
          <div className="setting-text">
            <div>Remove this account from moho</div>
            <div className="small muted">Deletes its saved sign-in and the history kept on this machine. The account itself is untouched.</div>
          </div>
          <button type="button" className="button danger-quiet" onClick={() => setConfirming(true)}>
            <Icon name="delete" size={16} /> Remove account
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Signing in to an IRC network with SASL rather than by messaging NickServ.
 *
 * Worth preferring where it exists: it happens during registration, so the
 * account is identified before the first channel is joined - which is what
 * makes cloaks and invite-only channels work on the first attempt instead of
 * after a race with NickServ that IRC gives no way to wait on.
 *
 * All four fields are one settings call, because the daemon stores them
 * together and sending them apart would let a half-applied change - a username
 * without the password it goes with - decide a connection attempt.
 */
function IrcSasl({
  account,
  call
}: {
  account: Account
  call: (method: string, params: Record<string, unknown>) => void
}): JSX.Element {
  const [username, setUsername] = useState(account.saslUsername)
  const [password, setPassword] = useState('')
  const [allowPlaintext, setAllowPlaintext] = useState(account.allowPlaintextSasl)

  const apply = (patch: {
    enabled?: boolean
    saslUser?: string
    allowPlaintextSasl?: boolean
    saslMechanism?: string
    saslCertPath?: string
  }): void =>
    call('setAccountSasl', {
      accountId: account.id,
      enabled: account.saslEnabled,
      saslUser: username,
      // Empty means "leave the stored one alone" - the daemon never reads a
      // password back out, so there is nothing to prefill and clearing the
      // box must not be read as clearing the credential.
      password,
      allowPlaintextSasl: allowPlaintext,
      ...patch
    })

  return (
    <div className="sasl-block">
      <SwitchRow
        title="Authenticate with SASL"
        description="Identifies during connection, before any channel is joined"
        checked={account.saslEnabled}
        onChange={(on) => apply({ enabled: on })}
      />

      {account.saslEnabled && (
        <>
          <LabeledInput
            label="SASL username"
            defaultValue={account.saslUsername}
            placeholder={account.id.split('@')[0] || 'your account name'}
            onCommit={(value) => {
              setUsername(value)
              apply({ saslUser: value })
            }}
          />
          <LabeledInput
            label="SASL password"
            type="password"
            placeholder={account.hasPassword ? '(set)' : 'unset'}
            onCommit={(value) => {
              setPassword(value)
              call('setAccountSasl', {
                accountId: account.id,
                enabled: true,
                saslUser: username,
                password: value,
                allowPlaintextSasl: allowPlaintext
              })
            }}
          />

          {/* How the password is proved, where it is proved at all.
              Defaulted rather than chosen, because the default is right for
              nearly everyone and the alternatives each need something the
              network has to support first. */}
          <label className="field">
            <span className="small muted">Mechanism</span>
            <select
              className="text-field"
              value={account.saslMechanism}
              onChange={(e) => apply({ saslMechanism: e.target.value })}
            >
              <option value="">Automatic — a certificate if set, otherwise PLAIN</option>
              <option value="plain">PLAIN — the password, inside TLS</option>
              <option value="scram-sha-256">SCRAM-SHA-256 — proves the password without sending it</option>
              <option value="external">EXTERNAL — the client certificate, no password at all</option>
            </select>
          </label>

          {/* Only where the mechanism needs one. EXTERNAL is the certificate;
              everything else ignores it, and a path field beside PLAIN would
              read as something that does nothing. */}
          {(account.saslMechanism === 'external' || account.hasSaslCertificate) && (
            // Chosen in the system's picker rather than typed: the window may hand the daemon only a file the person
            // chose (#346), and a typed path is not one.
            <div className="field">
              <span className="field-label">Client certificate</span>
              <div className="field-row">
                <span className="small muted">{account.hasSaslCertificate ? 'A certificate is set' : 'None chosen'}</span>
                <button
                  type="button"
                  className="button subtle small"
                  onClick={() => void window.moho.pickFile().then((path) => path && apply({ saslCertPath: path }))}
                >
                  {account.hasSaslCertificate ? 'Choose another…' : 'Choose…'}
                </button>
                {account.hasSaslCertificate && (
                  <button type="button" className="button subtle small" onClick={() => apply({ saslCertPath: '' })}>
                    Remove
                  </button>
                )}
              </div>
            </div>
          )}

          {/* SCRAM proves the password to the server without sending it, and
              proves the server knew it too - worth saying, because that second
              half is the part people do not expect from a login. */}
          {account.saslMechanism === 'scram-sha-256' && (
            <p className="small muted">
              Few IRC networks offer SCRAM — Ergo does, Libera and Rizon do not. If this server
              refuses it and says what it does accept, moho falls back to that automatically.
            </p>
          )}

          {/* Only where it is a live question. On a TLS connection the
              allowance decides nothing, and offering it there would be a
              switch that appears to weaken something and does not. */}
          {!account.ssl && (
            <SwitchRow
              title="Send SASL credentials over this unencrypted connection"
              description="SASL PLAIN is the password with base64 round it, not encryption. Without this, connecting is refused rather than done quietly in the clear."
              checked={account.allowPlaintextSasl}
              onChange={(on) => {
                setAllowPlaintext(on)
                apply({ allowPlaintextSasl: on })
              }}
            />
          )}

          {/* The live login is tried first and needs no setting: this is only
              the last resort, for a server that refuses it, and it costs a
              moment out of every channel - hence off unless asked for. */}
          <SwitchRow
            title="Reconnect to log in when services come back"
            description="If the network's services were down when moho connected, it logs in as soon as they return. A few servers only accept that login while connecting; this lets moho reconnect for them, which briefly drops you from your channels."
            checked={account.reconnectForSasl}
            onChange={(on) => call('setIrcReconnectForSasl', { accountId: account.id, enabled: on })}
          />
        </>
      )}
    </div>
  )
}

function LabeledInput({
  label,
  help,
  defaultValue,
  placeholder,
  type,
  onCommit
}: {
  label: string
  /** What the field means, under it: part of the field rather than a loose line after it. */
  help?: string
  defaultValue?: string
  placeholder?: string
  type?: string
  onCommit: (value: string) => void
}): JSX.Element {
  const [value, setValue] = useState(defaultValue ?? '')
  const [saved, flash] = useSavedFlash()
  const commit = (): void => {
    onCommit(value)
    flash()
  }
  return (
    <label className="field">
      <span className="field-label">
        {label}
        <SavedMark shown={saved} />
      </span>
      <input
        className="text-field"
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => value !== (defaultValue ?? '') && commit()}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {help && <span className="field-help">{help}</span>}
    </label>
  )
}

function IrcForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  // What a link already knew. Everything it carries is filled in; the nick is
  // the one thing it cannot supply, which is why the form is shown at all
  // rather than the account simply being made.
  const link = useChat((s) => s.pendingLink)
  const [nick, setNick] = useState('')
  const [host, setHost] = useState(link?.host ?? '')
  const [port, setPort] = useState(String(link?.port ?? (link?.tls === false ? 6667 : 6697)))
  const [ssl, setSsl] = useState(link?.tls ?? true)
  // What a link asked to join, carried straight through. There is no field
  // for it: which channels an account joins on connect is a property of the
  // channels, and is set on them - see the buffer list's own menu.
  const autojoin = link?.channels.join(',') ?? ''
  /**
   * How this account proves who it is, if at all.
   *
   * Asked here rather than left to the account's settings afterwards, because
   * a nick that is registered and not identified is a nick you lose to the
   * ghost of your last session - which happens on the first connection, well
   * before anybody goes looking for a settings pane.
   *
   * SASL and NickServ are both offered because networks differ: SASL
   * identifies before anything else happens, which is what a channel with
   * +r wants, and the older networks have only NickServ.
   */
  const [auth, setAuth] = useState<'none' | 'sasl' | 'nickserv'>('none')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [useTor, setUseTor] = useState(false)
  // Only a network nobody picked from the tiles needs its address typed, and
  // showing those fields for one that was picked invites editing a hostname
  // that is already right.
  const chosen = ircNetworkFor(host)

  const submit = async (): Promise<void> => {
    if (!nick || !host) return
    setBusy(true)
    try {
      await window.moho.rpc('addAccount', {
        nick,
        host,
        port: Number(port) || undefined,
        ssl,
        autojoin,
        useTor,
        // SASL's own password field is the account password; NickServ's is
        // sent as a message after connecting, which is a different thing and
        // a different call.
        ...(auth === 'sasl' ? { sasl: true, saslUser: nick, password } : {})
      })
      if (auth === 'nickserv' && password) {
        await window.moho.rpc('setAccountNickservPassword', {
          accountId: `${nick}@${host}`,
          password
        })
      }
      await store.refreshAccounts()
      store.clearPendingLink()
      onDone()
      // On to choosing a channel, as for Kick - a network with nothing to
      // join on connect is otherwise a server tab and the accounts page.
      // Not when channels were named here: those arrive by themselves.
      if (!autojoin.trim()) store.setActivePanel('join', `${nick}@${host}`)
    } catch (e) {
      store.toast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="add-form">
      {/* Typing a hostname and port correctly is the one step here where a
          small mistake looks like the server being down, so the networks
          people actually join are offered ready-made. Choosing one fills
          the fields rather than hiding them: they stay editable, and a
          network not on the list is typed in exactly as before. */}
      <div className="field">
        <span className="small muted">Network</span>
        {/* Tiles rather than a dropdown, now that these carry the networks'
            own logos: a list of names says nothing a person recognises,
            and a wall of marks is how anybody actually finds the network
            they are on. "Other" stays first, because a network not on the
            list is typed in exactly as before. */}
        <div className="network-grid">
          <button
            type="button"
            className={classes('network-tile', !ircNetworkFor(host) && 'active')}
            onClick={() => setHost('')}
          >
            <span className="network-mark network-mark-other">
              <Icon name="add" size={18} />
            </span>
            <span className="small ellipsis">Other</span>
          </button>
          {IRC_NETWORKS.map((n) => (
            <button
              key={n.id}
              type="button"
              className={classes('network-tile', ircNetworkFor(host)?.id === n.id && 'active')}
              title={`${n.host}:${n.port}`}
              onClick={() => {
                setHost(n.host)
                setPort(String(n.port))
                setSsl(n.tls)
                if (n.sasl) setAuth('sasl')
              }}
            >
              <span className="network-mark" style={{ background: n.colour }}>
                {n.logo ? <img src={n.logo} alt="" /> : n.mark}
              </span>
              <span className="small ellipsis">{n.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field-row">
        <label className="field">
          <span className="small muted">Nickname</span>
          <input className="text-field" value={nick} onChange={(e) => setNick(e.target.value)} />
        </label>
        {/* Only for a network that was not picked. A chosen one has its
            address already, and a field showing it invites editing something
            that is right. */}
        {!chosen && (
          <>
            <label className="field">
              <span className="small muted">Server</span>
              <input
                className="text-field"
                placeholder="irc.example.net"
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
            </label>
            <label className="field port">
              <span className="small muted">Port</span>
              <input className="text-field" value={port} onChange={(e) => setPort(e.target.value)} />
            </label>
          </>
        )}
      </div>
      {/* How to identify. Three choices rather than two switches, because
          they are alternatives: a network wants one or the other, and asking
          for both would be asking somebody to type their password twice. */}
      <div className="field">
        <span className="small muted">Sign in</span>
        <div className="setting-segmented" role="radiogroup" aria-label="Sign in">
          {(
            [
              ['none', 'No account'],
              ['sasl', 'SASL'],
              ['nickserv', 'NickServ']
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={auth === value}
              className={auth === value ? 'active' : undefined}
              onClick={() => setAuth(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {auth !== 'none' && (
          <input
            className="text-field"
            type="password"
            placeholder={auth === 'sasl' ? 'Account password' : 'NickServ password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
        {auth === 'sasl' && (
          <span className="small muted">
            Identifies before joining anything, using your nickname as the account name.
          </span>
        )}
        {auth === 'nickserv' && (
          <span className="small muted">
            Sent to NickServ after connecting, and used to reclaim your nick from a stale session.
          </span>
        )}
      </div>

      {!chosen && (
        <SwitchRow title="Use TLS" checked={ssl} onChange={setSsl} />
      )}
      <TorSwitch service="irc" on={useTor} onChange={setUseTor} />
      <button type="button" className="button" disabled={busy || !nick || !host} onClick={() => void submit()}>
        Connect
      </button>
    </div>
  )
}

/**
 * Discord's own cross-device QR login - the same flow discord.com/app offers.
 * Inherently multi-step and asynchronous: the RPC just kicks it off, and the
 * QR image plus the eventual result arrive as push events.
 */
/**
 * Re-authentication for an existing Discord account, folded out in place.
 *
 * This is where it is actually needed: a revoked token shows up as the account
 * sitting at "auth_failed" in this list, so the fix belongs on the row that
 * reports the problem rather than in the add-an-account section, where it
 * would read as adding a second copy.
 */
function DiscordReauth({ account }: { account: Account }): JSX.Element {
  const store = useStore()
  const reauthing = useChat((s) => s.discordReauthAccountId) === account.id
  const revoked = account.state === 'auth_failed'

  if (!reauthing) {
    return (
      <div className="setting-row">
        <div className="setting-text">
          <div>Sign-in</div>
          <div className="small muted">
            {revoked
              ? 'Discord revoked this login. Re-authenticate to reconnect.'
              : 'Replace this account\u2019s login without removing it.'}
          </div>
        </div>
        <button
          type="button"
          className={revoked ? 'button' : 'button subtle'}
          onClick={() => store.setDiscordReauth(account.id)}
        >
          Re-authenticate
        </button>
      </div>
    )
  }

  return (
    <div className="matrix-tools">
      <DiscordForm accountId={account.id} />
      <button type="button" className="button subtle" onClick={() => store.setDiscordReauth('')}>
        Cancel
      </button>
    </div>
  )
}

/**
 * Discord sign-in, in either of the two ways Discord itself allows, plus the
 * two-factor step that either can land on.
 *
 * Doubles as the re-authentication form: when `accountId` is set the login is
 * bound to that existing account, so a revoked token is replaced rather than a
 * second copy of the account appearing beside the dead one.
 */
function DiscordForm({ accountId }: { accountId?: string }): JSX.Element {
  const store = useStore()
  const qrPath = useChat((s) => s.discordQrPath)
  const status = useChat((s) => s.discordLoginStatus)
  const [method, setMethod] = useState<'qr' | 'browser'>('qr')
  // No password state any more, deliberately: the password is typed into
  // Discord's own page in the sign-in window, so this process never holds one.
  const [busy, setBusy] = useState(false)
  // Only for a new account: re-authenticating keeps the account's own setting.
  const [useTor, setUseTor] = useState(false)

  const target = accountId ? { accountId } : { useTor }
  const fail = (e: Error): void => {
    store.toast('error', e.message)
    setBusy(false)
  }

  return (
    <div className="add-form">
      {/* Said before anything is entered, the way Dissent's README says it: this is the risk, and what moho does and does
          not do about it. */}
      {!accountId && (
        <p className="small muted discord-risk" role="note">
          Discord does not allow third-party clients, and an account using one can be flagged and logged out, or banned.
          moho is careful - it says what it is, makes few requests, and will not send the first message to a server or a
          person - but nothing it does can make that risk nothing. Use an account you can afford to lose, and see the
          first message in each new place from Discord&apos;s own app.
        </p>
      )}
      {!accountId && <TorSwitch service="discord" on={useTor} onChange={setUseTor} />}
      <div className="setting-segmented">
        <button
          type="button"
          className={method === 'qr' ? 'active' : undefined}
          onClick={() => setMethod('qr')}
        >
          QR code
        </button>
        <button
          type="button"
          className={method === 'browser' ? 'active' : undefined}
          onClick={() => setMethod('browser')}
        >
          Password
        </button>
      </div>

      {method === 'qr' ? (
        <>
          <p className="small muted">
            Scan this with the Discord mobile app (Settings → Scan QR Code), then approve the login
            on your phone.
          </p>
          {qrPath ? (
            <img className="qr-image" src={resolveMediaUrl(qrPath)} alt="Discord login QR code" />
          ) : (
            <button
              type="button"
              className="button"
              onClick={() =>
                void window.moho
                  .rpc('addDiscordAccount', target)
                  .then(() => store.setDiscordLoginStatus('Waiting for a code…'))
                  .catch(fail)
              }
            >
              {accountId ? 'Re-authenticate with QR' : 'Start QR login'}
            </button>
          )}
        </>
      ) : (
        <>
          {/* The password route, and the only one: a password typed into a
              form of moho's own was tried and removed, because Discord
              refuses it from a third-party client and counts each attempt
              against the account. */}
          <p className="small muted">
            Sign in with your email or phone and password on Discord&apos;s own page, in a window
            moho opens. Your password goes into their form and never passes through moho — and
            because it is their page, their captcha, two-factor and new-device checks all work as
            they do anywhere. The window is thrown away afterwards, session and all.
          </p>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              store.setDiscordLoginStatus('Waiting for the sign-in window…')
              void window.moho
                .browserLogin('discord', accountId || undefined, accountId ? undefined : { useTor })
                .then((r) => {
                  setBusy(false)
                  // Closing the window is a decision, not a failure worth
                  // shouting about.
                  if (r.ok) store.setDiscordLoginStatus('Signed in.')
                  else if (r.error === 'cancelled') store.setDiscordLoginStatus('')
                  else fail(new Error(r.error || 'Sign-in failed'))
                })
                .catch(fail)
            }}
          >
            {busy ? 'Waiting…' : accountId ? 'Re-authenticate on discord.com' : 'Sign in on discord.com'}
          </button>
        </>
      )}
      {status && <p className="small muted">{status}</p>}
    </div>
  )
}

/**
 * Reads this account's Kick follows again.
 *
 * Here rather than automatic, and that is the trade being made explicit: the
 * follows are read once, when the account is first connected, because a list
 * re-read on every connect would put back every channel the person had closed.
 * The cost of that is a streamer followed later never turning up on its own -
 * so this is the way to ask, and it is the person asking.
 *
 * Adds only. By now the list belongs to whoever is using it, and a sync that
 * also removed things would be the same overreach in the other direction - so
 * un-following on Kick closes nothing here.
 *
 * It will, though, reopen a channel that was closed earlier, because from
 * here that channel is simply one you follow and are not watching. That is
 * what the button says it does, and it is said plainly below rather than left
 * to be discovered: the automatic sync is the one that must never resurrect a
 * closed channel, since nobody asked it to run.
 */
function KickFollowSync({ account }: { account: Account }): JSX.Element {
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')

  const sync = (): void => {
    setBusy(true)
    setResult('')
    void window.moho
      .rpc<{ added: number; channels: string[]; connected: boolean }>('syncKickFollows', {
        accountId: account.id
      })
      .then((r) => {
        // Named rather than counted where there are few enough to read: "3
        // added" sends somebody looking for which three.
        if (r.added === 0) setResult('Already watching everything you follow.')
        else if (r.channels.length <= 4) setResult(`Now watching ${r.channels.join(', ')}.`)
        else setResult(`Now watching ${r.added} more channels.`)
        // Persisted either way, so this is a note about when rather than an
        // error about whether.
        if (r.added > 0 && !r.connected) setResult((s) => `${s} They will open when the account reconnects.`)
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="sasl-block">
      <span className="small muted">Follows</span>
      <p className="small muted">
        Your follows were read in when this account was added, and not since — so anyone you have
        followed after that is not here yet. This opens them, along with any followed channel you
        closed earlier. Un-following on Kick closes nothing here.
      </p>
      <button type="button" className="button" disabled={busy} onClick={sync}>
        {busy ? 'Reading your follows…' : 'Sync my follows'}
      </button>
      {result && <p className="small muted">{result}</p>}
    </div>
  )
}

/**
 * Kick is the only account here that is useful without signing in, so this
 * form offers both and puts watching first.
 *
 * That ordering is the honest one rather than a nudge: Kick's chat is public,
 * so a reader needs no credential and asking for one before showing them
 * anything would be asking for a password that buys nothing they came for.
 * Signing in buys two specific things, and they are named rather than implied.
 */
function KickForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [useTor, setUseTor] = useState(false)

  const add = (token?: string): void => {
    setBusy(true)
    void window.moho
      .rpc<{ accountId: string }>('addKickAccount', token ? { token, useTor } : { useTor })
      .then((r) => {
        onDone()
        // Straight to choosing a streamer. A new Kick account watches
        // nothing, so it has no conversations and no rail entry yet - and
        // left on the accounts page, a first-time user was looking at
        // "select a server on the left" with nothing on the left, the way
        // forward being a small + in the footer. Signing in may bring the
        // account's follows with it; this is still where the next one is
        // added.
        if (r?.accountId) store.setActivePanel('join', r.accountId)
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="add-form">
      <p className="small muted">
        Kick chat is public, so you can watch any streamer without an account. Signing in adds
        two things: talking, and the subscriber emotes of the channels you subscribe to.
      </p>
      <TorSwitch service="kick" on={useTor} onChange={setUseTor} />
      <div className="field-row">
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void window.moho
              .browserLogin('kick', undefined, { useTor })
              .then((r) => {
                setBusy(false)
                // Closing the window is a decision, not a failure worth
                // shouting about - the same rule as Discord's above.
                if (r.ok) onDone()
                else if (r.error && r.error !== 'cancelled') store.toast('error', r.error)
              })
              .catch((e: Error) => {
                setBusy(false)
                store.toast('error', e.message)
              })
          }}
        >
          {busy ? 'Waiting…' : 'Sign in with a browser'}
        </button>
        <button type="button" className="button" disabled={busy} onClick={() => add()}>
          Just watch
        </button>
      </div>
      <p className="small muted">
        Signing in opens Kick&apos;s own page in a browser window. Your password goes into their
        form and never passes through moho, and the window is thrown away afterwards.
      </p>
    </div>
  )
}

/**
 * Google Chat: signing in on Google's own pages in a window of its own, which is the only way in. Google gives a
 * client like this no OAuth for Chat - its public Chat API is for Workspace apps with a Cloud project of their own -
 * so the account is the session that sign-in leaves, as the web app itself uses it. 2-Step Verification, passkeys
 * and a Workspace's single sign-on all happen in that window, on Google's pages.
 */
function GoogleChatForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const tunnelAll = useChat((s) => s.tunnelAll)
  const [busy, setBusy] = useState(false)
  const [useTor, setUseTor] = useState(false)
  const blocked = useTor || tunnelAll
  return (
    <div className="add-form">
      <p className="small muted">
        Works with a personal Gmail account and with Google Workspace. moho speaks the protocol the Google Chat web app
        speaks; Google offers no other way in for a client like this one.
      </p>
      <TorSwitch service="googlechat" on={useTor} onChange={setUseTor} />
      <div className="field-row">
        <button
          type="button"
          className="button primary"
          disabled={busy || blocked}
          title={blocked ? 'Google Chat signs in through your web browser, which moho cannot send through Tor or a proxy.' : undefined}
          onClick={() => {
            setBusy(true)
            void window.moho
              .browserLogin('googlechat', undefined, { useTor })
              .then((r) => {
                setBusy(false)
                if (r.ok) {
                  store.toast('info', 'Google Chat account added.')
                  onDone()
                } else if (r.error && r.error !== 'cancelled') store.toast('error', r.error)
              })
              .catch((e: Error) => {
                setBusy(false)
                store.toast('error', e.message)
              })
          }}
        >
          {busy ? 'Waiting…' : 'Sign in with Google'}
        </button>
      </div>
      {blocked && (
        <p className="small muted">
          Google Chat signs in through your web browser, which moho cannot send through Tor or a proxy. Turn off routing to sign in.
        </p>
      )}
      <p className="small muted">
        Google will not sign anybody in from inside an app like moho, so this opens Google&apos;s sign-in in your web
        browser - your default one, with a fresh profile of its own, so your everyday browsing and its sign-ins are not
        touched. Your password and second factor go into Google&apos;s page and never pass through moho. Once Google Chat
        has opened in it, moho takes the session, closes that browser and deletes its profile - and if the browser does
        not close by itself (Chrome and Edge on Windows), close it yourself and moho takes the session then. Signing out of that session
        elsewhere (Google Account → Security → Your devices) signs moho out too. Works with Firefox, Chrome, Edge, Brave,
        Vivaldi, Chromium and their relatives; if your default is another, an installed one of those is used.
      </p>
    </div>
  )
}

/**
 * Slack: signing in on Slack's own page in a window of its own - email and code, password, the workspace's single
 * sign-on, two-factor - after which every workspace signed in to there becomes an account. Or the tokens of
 * a Slack app of the person's own, pasted.
 */
function SlackForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [useTor, setUseTor] = useState(false)
  const [token, setToken] = useState('')
  const [appToken, setAppToken] = useState('')
  const [pasting, setPasting] = useState(false)
  return (
    <div className="add-form">
      <p className="small muted">
        Sign in to your Slack workspaces. Making an account or a workspace is done on Slack first. moho speaks what
        Slack&apos;s own web app speaks, with the session Slack&apos;s sign-in page gives it.
      </p>
      <TorSwitch service="slack" on={useTor} onChange={setUseTor} />
      <div className="field-row">
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void window.moho
              .browserLogin('slack', undefined, { useTor })
              .then((r) => {
                setBusy(false)
                if (r.ok) {
                  store.setSlackSignedIn(true)
                  onDone()
                } else if (r.error && r.error !== 'cancelled') store.toast('error', r.error)
              })
              .catch((e: Error) => {
                setBusy(false)
                store.toast('error', e.message)
              })
          }}
        >
          {busy ? 'Waiting…' : 'Sign in with Slack'}
        </button>
      </div>
      <p className="small muted">
        This opens Slack&apos;s own sign-in page in a window of its own. Your password, code and second factor go into
        Slack&apos;s page and never pass through moho. Every workspace your email
        belongs to becomes an account. One you join later shows up once you sign out and in again, and one you are no longer in is removed. Once you are in, the window goes on to Slack&apos;s web app by itself, takes the session and closes.
      </p>
      {useTor && <p className="small warn-text">Slack&apos;s abuse checks may challenge or refuse a sign-in over Tor.</p>}
      <details className="tool-details">
        <summary>Use a Slack app&apos;s tokens instead</summary>
        <ol className="small muted">
          <li>
            <button type="button" className="link-button" onClick={() => void window.moho.openExternal(slackAppUrl())}>
              Make the Slack app
            </button>{' '}
            (its settings are filled in) and install it to your workspace.
          </li>
          <li>Under Install App, copy the user token (xoxp-).</li>
          <li>Under Basic Information, generate an app-level token (xapp-) with connections:write.</li>
        </ol>
        <p className="small muted">
          Slack allows an app less: no huddles, scheduled messages, reminders or typing, and what you read elsewhere stays unread here.
        </p>
        <form
          className="field-row slack-tokens"
          onSubmit={(e) => {
            e.preventDefault()
            if (!token.trim()) return
            setPasting(true)
            void window.moho
              .rpc('addSlackAccount', { token: token.trim(), appToken: appToken.trim(), useTor })
              .then(() => {
                setPasting(false)
                setToken('')
                setAppToken('')
                store.toast('info', 'Slack account added.')
                store.refreshAccounts()
                onDone()
              })
              .catch((err: Error) => {
                setPasting(false)
                store.toast('error', err.message)
              })
          }}
        >
          <label className="field grow">
            <span className="small muted">User token</span>
            <input className="text-field" type="password" autoComplete="off" spellCheck={false} value={token} placeholder="xoxp-…" onChange={(e) => setToken(e.target.value)} />
          </label>
          <label className="field grow">
            <span className="small muted">App-level token</span>
            <input className="text-field" type="password" autoComplete="off" spellCheck={false} value={appToken} placeholder="xapp-…" onChange={(e) => setAppToken(e.target.value)} />
          </label>
          <button type="submit" className="button" disabled={pasting || !token.trim()}>
            {pasting ? 'Checking…' : 'Add'}
          </button>
        </form>
      </details>
    </div>
  )
}

/** What Steam can ask for to let a sign-in through; any one of them will do. */
interface SteamOption {
  kind: 'deviceCode' | 'emailCode' | 'approval' | 'emailApproval'
  hint?: string
}

/**
 * Signing in to Steam.
 *
 * A conversation rather than a request, because Steam may want something from
 * the person's phone or inbox: the daemon answers with a login id and the rest
 * arrives as events (see nobilis backend/steam/login.rs). So the form has
 * three shapes - the credentials, then whatever Steam is waiting for, then
 * nothing, because the account exists and the form closes itself.
 *
 * The password is typed here, goes to the daemon once, and is forgotten when
 * this form is: the account keeps the token Steam hands back, never the
 * password.
 */
function SteamForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [useTor, setUseTor] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loginId, setLoginId] = useState('')
  const [detail, setDetail] = useState('')
  const [needs, setNeeds] = useState<{ options: SteamOption[]; error?: string } | null>(null)
  const [code, setCode] = useState('')
  // The picture of the code a phone scans, while a sign-in by scanning waits.
  const [qr, setQr] = useState<{ path: string; at: number } | null>(null)

  // The id lives in a ref as well as state, because the first event can be
  // handled before the render that follows the answer to the request that
  // started the sign-in. Nothing else is signing in from this form, so an
  // event arriving before the id is known can only be this one's.
  const current = useRef('')
  const setId = (id: string): void => {
    current.current = id
    setLoginId(id)
  }

  useEffect(() => {
    const off = window.moho.onEvent((e) => {
      const d = e.data as {
        loginId?: string
        detail?: string
        options?: SteamOption[]
        error?: string
        success?: boolean
        path?: string
      }
      if (!e.event.startsWith('steamLogin')) return
      if (current.current && d.loginId !== current.current) return
      if (e.event === 'steamLoginQr' && d.path) {
        // The same file is written again when the code is replaced, so the
        // moment is part of what is drawn.
        setQr({ path: d.path, at: Date.now() })
      } else if (e.event === 'steamLoginStatus') {
        setDetail(d.detail || '')
      } else if (e.event === 'steamLoginNeeds') {
        setNeeds({ options: d.options ?? [], error: d.error })
        setCode('')
      } else if (e.event === 'steamLoginResult') {
        setNeeds(null)
        setQr(null)
        setId('')
        setBusy(false)
        setDetail('')
        if (d.success) {
          setPassword('')
          void store.refreshAccounts()
          onDone()
        } else {
          store.toast('error', d.error || 'Steam sign-in failed')
        }
      }
    })
    return off
  }, [onDone, store])

  // Closing the form on a sign-in that is still waiting tells the daemon
  // nobody is, so it stops asking Steam and frees what it was holding.
  useEffect(
    () => () => {
      if (current.current) void window.moho.rpc('cancelSteamLogin', { loginId: current.current }).catch(() => {})
    },
    []
  )

  const begin = (): void => {
    setBusy(true)
    setDetail('')
    setNeeds(null)
    current.current = ''
    void window.moho
      .rpc<{ loginId: string }>('addSteamAccount', { username, password, useTor })
      .then((r) => setId(r.loginId))
      .catch((e: Error) => {
        setBusy(false)
        store.toast('error', e.message)
      })
  }

  // Signing in by scanning a code with the Steam app: nothing is typed.
  const beginQr = (): void => {
    setBusy(true)
    setDetail('')
    setNeeds(null)
    setQr(null)
    current.current = ''
    void window.moho
      .rpc<{ loginId: string }>('addSteamAccountQr', { useTor })
      .then((r) => setId(r.loginId))
      .catch((e: Error) => {
        setBusy(false)
        store.toast('error', e.message)
      })
  }

  const send = (): void => {
    const typed = code.trim()
    if (!typed || !loginId) return
    void window.moho
      .rpc('submitSteamGuardCode', { loginId, code: typed })
      .then(() => setDetail('checking the code'))
      .catch((e: Error) => store.toast('error', e.message))
  }

  const cancel = (): void => {
    if (current.current) void window.moho.rpc('cancelSteamLogin', { loginId: current.current }).catch(() => {})
    setId('')
    setQr(null)
    setNeeds(null)
    setDetail('')
    setBusy(false)
  }

  if (qr) {
    return (
      <div className="add-form">
        <p>Scan this with the Steam app on your phone.</p>
        <p className="small muted">
          In the app, open Steam Guard and choose the scan option (the QR icon), point the phone
          at the code, and approve the sign-in. moho keeps only the token Steam hands back.
        </p>
        <img className="qr-image" src={resolveMediaUrl(`file://${qr.path}#${qr.at}`)} alt="Steam sign-in QR code" />
        {detail && <p className="small muted">{detail}…</p>}
        <div className="field-row">
          <button type="button" className="button" onClick={cancel}>
            Cancel sign-in
          </button>
        </div>
      </div>
    )
  }

  const takesCode = !!needs?.options.some((o) => o.kind === 'deviceCode' || o.kind === 'emailCode')
  const approvals = needs?.options.filter((o) => o.kind === 'approval' || o.kind === 'emailApproval') ?? []

  if (needs) {
    return (
      <div className="add-form">
        <p>Steam wants to check that this is you.</p>
        {approvals.map((o) => (
          <p key={o.kind} className="small muted">
            {o.kind === 'approval'
              ? `Approve the sign-in in the Steam app on your phone${o.hint ? ` (${o.hint})` : ''}.`
              : `Approve the sign-in from the email Steam sent${o.hint ? ` to ${o.hint}` : ''}.`}
          </p>
        ))}
        {takesCode && (
          <label className="field">
            <span className="small muted">
              {needs.options.some((o) => o.kind === 'deviceCode')
                ? 'Code from your Steam Guard authenticator'
                : 'Code Steam emailed you'}
            </span>
            <input
              className="text-field"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === 'Enter') send()
              }}
            />
          </label>
        )}
        {needs.error && (
          <div className="warning-note">
            <Icon name="warning" size={16} />
            <span>{needs.error}</span>
          </div>
        )}
        {detail && <p className="small muted">{detail}…</p>}
        <div className="field-row">
          {takesCode && (
            <button type="button" className="button primary" disabled={!code.trim()} onClick={send}>
              Submit code
            </button>
          )}
          <button type="button" className="button" onClick={cancel}>
            Cancel sign-in
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="add-form">
      <p className="small muted">
        Sign in with your Steam account name — the one you type at the Steam login, not the
        display name your friends see. moho signs in as a desktop client of its own, the way other
        third-party Steam clients do, and shows up in your Steam devices as "moho on" your
        computer's name. Your password goes to Steam and is not kept; moho keeps only the token
        Steam hands back.
      </p>
      <TorSwitch service="steam" on={useTor} onChange={setUseTor} />
      <div className="field-row">
        <label className="field">
          <span className="small muted">Account name</span>
          <input
            className="text-field"
            autoComplete="off"
            spellCheck={false}
            value={username}
            disabled={busy}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="small muted">Password</span>
          <input
            className="text-field"
            type="password"
            value={password}
            disabled={busy}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && username.trim() && password && !busy) begin()
            }}
          />
        </label>
      </div>
      <div className="field-row">
        <button
          type="button"
          className="button primary"
          disabled={busy || !username.trim() || !password}
          onClick={begin}
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <button
          type="button"
          className="button subtle"
          disabled={busy}
          title="Sign in by scanning a code with the Steam app on your phone, with no password typed here"
          onClick={beginQr}
        >
          Sign in with a QR code
        </button>
        {busy && (
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      {busy && detail && <p className="small muted">{detail}…</p>}
    </div>
  )
}

/**
 * Adding a Telegram account: an api_id and api_hash, a phone number, then the code Telegram sends and, if the account
 * has one, its cloud password.
 *
 * Telegram gives one api_id and api_hash to a phone number's owner, and every client sends them. moho has none of its
 * own, so the ones typed here are kept with the account, as private as the session is. Nothing typed here is sent
 * anywhere but Telegram.
 */
function TelegramForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [apiId, setApiId] = useState('')
  const [apiHash, setApiHash] = useState('')
  const [phone, setPhone] = useState('')
  const [useTor, setUseTor] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loginId, setLoginId] = useState('')
  const [detail, setDetail] = useState('')
  const [needs, setNeeds] = useState<{ step: 'code' | 'password'; hint?: string; error?: string } | null>(null)
  const [typed, setTyped] = useState('')
  /** A QR code to scan, and when it was drawn (Telegram renews it about every half minute). */
  const [qr, setQr] = useState<{ path: string; at: number } | null>(null)

  // Held in a ref as well: the first event can be handled before the render that follows the answer that started the
  // sign-in. Nothing else is signing in from this form, so an event with no id known yet is this one's.
  const current = useRef('')
  const setId = (id: string): void => {
    current.current = id
    setLoginId(id)
  }

  useEffect(() => {
    const off = window.moho.onEvent((e) => {
      const d = e.data as { loginId?: string; text?: string; step?: 'code' | 'password'; hint?: string; error?: string; success?: boolean }
      if (!e.event.startsWith('telegramLogin')) return
      if (current.current && d.loginId !== current.current) return
      if (e.event === 'telegramLoginStatus') {
        setDetail(d.text || '')
      } else if (e.event === 'telegramLoginQr') {
        const q = e.data as { path?: string }
        if (q.path) setQr({ path: q.path, at: Date.now() })
        setDetail('')
      } else if (e.event === 'telegramLoginNeeds') {
        setQr(null)
        setNeeds({ step: d.step ?? 'code', hint: d.hint ?? undefined, error: d.error ?? undefined })
        setTyped('')
        setDetail('')
      } else if (e.event === 'telegramLoginResult') {
        setNeeds(null)
        setQr(null)
        setId('')
        setBusy(false)
        setDetail('')
        if (d.success) {
          setApiHash('')
          void store.refreshAccounts()
          onDone()
        } else {
          store.toast('error', d.error || 'Telegram sign-in failed')
        }
      }
    })
    return off
  }, [onDone, store])

  // Closing the form on a sign-in that is still waiting tells the daemon nobody is.
  useEffect(
    () => () => {
      if (current.current) void window.moho.rpc('cancelTelegramLogin', { loginId: current.current }).catch(() => {})
    },
    []
  )

  const begin = (): void => {
    setBusy(true)
    setDetail('')
    setNeeds(null)
    current.current = ''
    void window.moho
      .rpc<{ loginId: string }>('addTelegramAccount', { apiId: apiId.trim(), apiHash: apiHash.trim(), phone, useTor })
      .then((r) => setId(r.loginId))
      .catch((e: Error) => {
        setBusy(false)
        store.toast('error', e.message)
      })
  }

  const beginQr = (): void => {
    setBusy(true)
    setDetail('')
    setNeeds(null)
    setQr(null)
    current.current = ''
    void window.moho
      .rpc<{ loginId: string }>('addTelegramAccountQr', { apiId: apiId.trim(), apiHash: apiHash.trim(), useTor })
      .then((r) => setId(r.loginId))
      .catch((e: Error) => {
        setBusy(false)
        store.toast('error', e.message)
      })
  }

  const send = (): void => {
    const value = needs?.step === 'password' ? typed : typed.trim()
    if (!value || !loginId || !needs) return
    void window.moho
      .rpc(needs.step === 'password' ? 'submitTelegramPassword' : 'submitTelegramCode', { loginId, value })
      .then(() => setDetail('checking'))
      .catch((e: Error) => store.toast('error', e.message))
  }

  const cancel = (): void => {
    if (current.current) void window.moho.rpc('cancelTelegramLogin', { loginId: current.current }).catch(() => {})
    setId('')
    setNeeds(null)
    setQr(null)
    setDetail('')
    setBusy(false)
  }

  if (qr && !needs) {
    return (
      <div className="add-form">
        <p>Scan this with Telegram on your phone.</p>
        <p className="small muted">
          In the app, open Settings, then Devices, then Link Desktop Device, and point the phone at the code. The code
          changes about every half minute, and the picture here changes with it. If the account has a cloud password,
          it is asked for next.
        </p>
        <img className="qr-image" src={resolveMediaUrl(`file://${qr.path}#${qr.at}`)} alt="Telegram sign-in QR code" />
        {detail && <p className="small muted">{detail}…</p>}
        <div className="field-row">
          <button type="button" className="button" onClick={cancel}>
            Cancel sign-in
          </button>
        </div>
      </div>
    )
  }

  if (needs) {
    const password = needs.step === 'password'
    return (
      <div className="add-form">
        <p>
          {password
            ? 'This account has a cloud password.'
            : 'Telegram sent a code to your other Telegram app, or by SMS.'}
        </p>
        <label className="field">
          <span className="small muted">{password ? `Password${needs.hint ? ` (hint: ${needs.hint})` : ''}` : 'Code'}</span>
          <input
            className="text-field"
            type={password ? 'password' : 'text'}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            inputMode={password ? undefined : 'numeric'}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') send()
            }}
          />
        </label>
        {needs.error && (
          <div className="warning-note">
            <Icon name="warning" size={16} />
            <span>{needs.error}</span>
          </div>
        )}
        {detail && <p className="small muted">{detail}…</p>}
        <div className="field-row">
          <button type="button" className="button primary" disabled={!typed.trim()} onClick={send}>
            {password ? 'Submit password' : 'Submit code'}
          </button>
          <button type="button" className="button" onClick={cancel}>
            Cancel sign-in
          </button>
        </div>
      </div>
    )
  }

  const ready = apiId.trim() !== '' && apiHash.trim() !== '' && phone.trim() !== ''
  return (
    <div className="add-form">
      <p className="small muted">
        Telegram gives one <strong>api_id</strong> and <strong>api_hash</strong> to the owner of a phone number, at{' '}
        <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer">
          my.telegram.org/apps
        </a>
        , and every Telegram app a person uses can share them. moho has none of its own: the ones you type here are kept
        with the account, as private as the session. Telegram then sends a code, and asks for the account's cloud
        password if it has one.
      </p>
      <TorSwitch service="telegram" on={useTor} onChange={setUseTor} />
      <div className="field-row">
        <label className="field">
          <span className="small muted">api_id</span>
          <input
            className="text-field"
            autoComplete="off"
            spellCheck={false}
            inputMode="numeric"
            value={apiId}
            disabled={busy}
            onChange={(e) => setApiId(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="small muted">api_hash</span>
          <input
            className="text-field"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiHash}
            disabled={busy}
            onChange={(e) => setApiHash(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span className="small muted">Phone number, with its country code (not needed for a QR code)</span>
        <input
          className="text-field"
          autoComplete="off"
          placeholder="+1 555 123 4567"
          value={phone}
          disabled={busy}
          onChange={(e) => setPhone(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ready && !busy) begin()
          }}
        />
      </label>
      <div className="field-row">
        <button type="button" className="button primary" disabled={busy || !ready} onClick={begin}>
          {busy ? 'Signing in…' : 'Send the code'}
        </button>
        <button type="button" className="button" disabled={busy || apiId.trim() === '' || apiHash.trim() === ''} onClick={beginQr}>
          Sign in with a QR code
        </button>
        {busy && (
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      {busy && detail && <p className="small muted">{detail}…</p>}
    </div>
  )
}

/**
 * Linking a Signal account: moho becomes a linked device of the account on a phone, the way Signal Desktop does. Nothing
 * is typed; a code is drawn here and scanned with Signal on the phone. moho never makes a Signal account, asks for a
 * number or answers a captcha - an account that does not exist yet is made in Signal's own app first.
 */
function SignalForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState('')
  /** The code to scan, and when it was drawn (a new one replaces it every couple of minutes). */
  const [qr, setQr] = useState<{ path: string; at: number } | null>(null)
  const [useTor, setUseTor] = useState(false)
  /** Bringing back an account exported from moho before: the file and its passphrase. */
  const [restoring, setRestoring] = useState<{ path: string; passphrase: string } | null>(null)

  const restore = (): void => {
    if (!restoring) return
    setBusy(true)
    void window.moho
      .rpc('importSignalAccount', { path: restoring.path, passphrase: restoring.passphrase })
      .then(() => {
        void store.refreshAccounts()
        store.toast('info', 'The account is back, as the same linked device')
        onDone()
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }

  // Held in a ref as well: the first event can be handled before the render that follows the answer that started the
  // link. Nothing else is linking from this form, so an event with no id known yet is this one's.
  const current = useRef('')

  useEffect(() => {
    const off = window.moho.onEvent((e) => {
      const d = e.data as { loginId?: string; text?: string; path?: string; success?: boolean; error?: string }
      if (!e.event.startsWith('signalLink')) return
      if (current.current && d.loginId !== current.current) return
      if (e.event === 'signalLinkStatus') {
        setDetail(d.text || '')
      } else if (e.event === 'signalLinkQr') {
        if (d.path) setQr({ path: d.path, at: Date.now() })
      } else if (e.event === 'signalLinkResult') {
        current.current = ''
        setQr(null)
        setBusy(false)
        setDetail('')
        if (d.success) {
          void store.refreshAccounts()
          onDone()
        } else {
          store.toast('error', d.error || 'Linking Signal failed')
        }
      }
    })
    return off
  }, [onDone, store])

  // Closing the form on a link that is still waiting tells the daemon nobody is.
  useEffect(
    () => () => {
      if (current.current) void window.moho.rpc('cancelSignalLink', { loginId: current.current }).catch(() => {})
    },
    []
  )

  const begin = (): void => {
    setBusy(true)
    setDetail('')
    setQr(null)
    current.current = ''
    void window.moho
      .rpc<{ loginId: string }>('addSignalAccount', { useTor })
      .then((r) => {
        current.current = r.loginId
      })
      .catch((e: Error) => {
        setBusy(false)
        store.toast('error', e.message)
      })
  }

  const cancel = (): void => {
    if (current.current) void window.moho.rpc('cancelSignalLink', { loginId: current.current }).catch(() => {})
    current.current = ''
    setQr(null)
    setDetail('')
    setBusy(false)
  }

  if (qr) {
    return (
      <div className="add-form">
        <p>Scan this with Signal on your phone.</p>
        <p className="small muted">
          In the app, open Settings, then Linked devices, then Link new device, and point the phone at the code. It is
          replaced with a new one if it is not scanned in a couple of minutes.
        </p>
        <img className="qr-image" src={resolveMediaUrl(`file://${qr.path}#${qr.at}`)} alt="Signal link QR code" />
        {detail && <p className="small muted">{detail}</p>}
        <div className="field-row">
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="add-form">
      <p className="small muted">
        moho links to your Signal account as a second device, the way Signal Desktop does: you scan a code with Signal on
        your phone. It never makes an account, asks for your number or answers a captcha - make the account in
        Signal&apos;s own app first. The device is named &ldquo;moho (your system)&rdquo; in the phone&apos;s list of linked
        devices, where it can be removed at any time.
      </p>
      <p className="small muted">
        Signal does not make third-party apps welcome: it may unlink one, and what a linked device can do is whatever
        Signal&apos;s libraries offer. A linked device that stays away for about a month is unlinked by Signal itself.
      </p>
      <TorSwitch service="signal" on={useTor} onChange={setUseTor} />
      <div className="field-row">
        <button type="button" className="button primary" disabled={busy} onClick={begin}>
          {busy ? 'Linking…' : 'Link with a QR code'}
        </button>
        {busy && (
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      {busy && detail && <p className="small muted">{detail}</p>}
      {!busy && !restoring && (
        <div className="field-row">
          <button
            type="button"
            className="button subtle small"
            onClick={() =>
              void window.moho.pickFile(['mohosignal']).then((path) => {
                if (path) setRestoring({ path, passphrase: '' })
              })
            }
          >
            Bring back an account exported from moho…
          </button>
        </div>
      )}
      {restoring && (
        <>
          <p className="small muted">
            This puts back the same linked device the file was made from. Only do it where that copy of moho is gone: two
            copies of one device break each other.
          </p>
          <div className="field-row">
            <input
              className="text-field"
              type="password"
              placeholder="The passphrase it was exported with"
              value={restoring.passphrase}
              autoFocus
              disabled={busy}
              onChange={(e) => setRestoring({ ...restoring, passphrase: e.target.value })}
            />
            <button type="button" className="button primary" disabled={busy || !restoring.passphrase} onClick={restore}>
              {busy ? 'Bringing back…' : 'Bring back'}
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => setRestoring(null)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/**
 * Adding a Stoat account (formerly Revolt): an email and password, then the code of its authenticator app or a recovery
 * code if the account has a second factor; or a session token pasted from another app.
 *
 * Stoat can be hosted by anybody, so the instance can be named; left empty it is the official one. Nothing typed here
 * is kept but the session Stoat issues, and moho does not make accounts: that is done in Stoat's own app, where its
 * captcha and email check are.
 */
function StoatForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [instance, setInstance] = useState('')
  const [method, setMethod] = useState<'password' | 'token'>('password')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [token, setToken] = useState('')
  const [useTor, setUseTor] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loginId, setLoginId] = useState('')
  const [detail, setDetail] = useState('')
  const [needs, setNeeds] = useState<{ methods: string[]; error?: string } | null>(null)
  const [typed, setTyped] = useState('')

  // Held in a ref as well: the first event can be handled before the render that follows the answer that started the
  // sign-in. Nothing else is signing in from this form, so an event with no id known yet is this one's.
  const current = useRef('')
  const setId = (id: string): void => {
    current.current = id
    setLoginId(id)
  }

  useEffect(() => {
    const off = window.moho.onEvent((e) => {
      const d = e.data as { loginId?: string; text?: string; methods?: string[]; error?: string; success?: boolean }
      if (!e.event.startsWith('stoatLogin')) return
      if (current.current && d.loginId !== current.current) return
      if (e.event === 'stoatLoginStatus') {
        setDetail(d.text || '')
      } else if (e.event === 'stoatLoginNeeds') {
        setNeeds({ methods: d.methods ?? [], error: d.error ?? undefined })
        setTyped('')
        setDetail('')
      } else if (e.event === 'stoatLoginResult') {
        setNeeds(null)
        setId('')
        setBusy(false)
        setDetail('')
        if (d.success) {
          setPassword('')
          setToken('')
          void store.refreshAccounts()
          onDone()
        } else {
          store.toast('error', d.error || 'Stoat sign-in failed')
        }
      }
    })
    return off
  }, [onDone, store])

  // Closing the form on a sign-in that is still waiting tells the daemon nobody is.
  useEffect(
    () => () => {
      if (current.current) void window.moho.rpc('cancelStoatLogin', { loginId: current.current }).catch(() => {})
    },
    []
  )

  const begin = (): void => {
    setBusy(true)
    setDetail('')
    setNeeds(null)
    current.current = ''
    const call =
      method === 'password'
        ? window.moho.rpc<{ loginId: string }>('addStoatAccount', { instance: instance.trim(), email: email.trim(), password, useTor })
        : window.moho.rpc<{ loginId: string }>('addStoatAccountToken', { instance: instance.trim(), token: token.trim(), useTor })
    void call
      .then((r) => setId(r.loginId))
      .catch((e: Error) => {
        setBusy(false)
        store.toast('error', e.message)
      })
  }

  const send = (): void => {
    const value = typed.trim()
    if (!value || !loginId || !needs) return
    void window.moho
      .rpc('submitStoatCode', { loginId, value })
      .then(() => setDetail('checking'))
      .catch((e: Error) => store.toast('error', e.message))
  }

  const cancel = (): void => {
    if (current.current) void window.moho.rpc('cancelStoatLogin', { loginId: current.current }).catch(() => {})
    setId('')
    setNeeds(null)
    setDetail('')
    setBusy(false)
  }

  if (needs) {
    return (
      <div className="add-form">
        <p>This account has a second factor. Type the six-digit code from your authenticator app, or a recovery code.</p>
        <label className="field">
          <span className="small muted">Code</span>
          <input
            className="text-field"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') send()
            }}
          />
        </label>
        {needs.error && (
          <div className="warning-note">
            <Icon name="warning" size={16} />
            <span>{needs.error}</span>
          </div>
        )}
        {detail && <p className="small muted">{detail}…</p>}
        <div className="field-row">
          <button type="button" className="button primary" disabled={!typed.trim()} onClick={send}>
            Submit code
          </button>
          <button type="button" className="button" onClick={cancel}>
            Cancel sign-in
          </button>
        </div>
      </div>
    )
  }

  const ready = method === 'password' ? email.trim() !== '' && password !== '' : token.trim() !== ''
  return (
    <div className="add-form">
      <p className="small muted">
        Sign in to your Stoat (formerly Revolt) account. Making an account, and answering its captcha or email check, is
        done in Stoat&apos;s own app first. moho keeps only the session Stoat issues, never the password.
      </p>
      <p className="small muted">
        What a third-party client does here: it signs in once and keeps that session, shown in Stoat&apos;s own list of sessions
        as &ldquo;moho (your system)&rdquo;, and it never signs in again to get over a dropped connection. Ending the session in Stoat signs moho out.
        It keeps to the instance&apos;s limits, tells you when one applies, and does not make accounts, run bots or answer captchas.
      </p>
      <TorSwitch service="stoat" on={useTor} onChange={setUseTor} />
      <label className="field">
        <span className="small muted">Instance (leave empty for the official one, stoat.chat)</span>
        <input
          className="text-field"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://api.stoat.chat"
          value={instance}
          disabled={busy}
          onChange={(e) => setInstance(e.target.value)}
        />
      </label>
      <div className="segmented">
        <button type="button" className={method === 'password' ? 'active' : undefined} disabled={busy} onClick={() => setMethod('password')}>
          Email and password
        </button>
        <button type="button" className={method === 'token' ? 'active' : undefined} disabled={busy} onClick={() => setMethod('token')}>
          Session token
        </button>
      </div>
      {method === 'password' ? (
        <div className="field-row">
          <label className="field">
            <span className="small muted">Email</span>
            <input className="text-field" type="email" autoComplete="off" spellCheck={false} value={email} disabled={busy} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span className="small muted">Password</span>
            <input
              className="text-field"
              type="password"
              autoComplete="off"
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && ready && !busy) begin()
              }}
            />
          </label>
        </div>
      ) : (
        <label className="field">
          <span className="small muted">Session token</span>
          <input
            className="text-field"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            disabled={busy}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ready && !busy) begin()
            }}
          />
        </label>
      )}
      <div className="field-row">
        <button type="button" className="button primary" disabled={busy || !ready} onClick={begin}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {busy && (
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      {busy && detail && <p className="small muted">{detail}…</p>}
    </div>
  )
}

/**
 * Adding a Mattermost account. A Mattermost server is anybody's, so its address comes first; then one of three ways in:
 * a username or email and password (then the six-digit code if the account has a second factor), a personal access
 * token made in the account's own settings (Profile → Security), or the server's own sign-in page in a window - the way
 * for single sign-on (GitLab, SAML, OpenID, LDAP), whose session moho takes when the page is done.
 *
 * Nothing typed here is kept but the token the server issues, and moho does not make accounts.
 */
function MattermostForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [server, setServer] = useState('')
  const [method, setMethod] = useState<'password' | 'token' | 'page'>('password')
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [token, setToken] = useState('')
  const [useTor, setUseTor] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loginId, setLoginId] = useState('')
  const [detail, setDetail] = useState('')
  const [needs, setNeeds] = useState<{ error?: string } | null>(null)
  const [typed, setTyped] = useState('')

  const current = useRef('')
  const setId = (id: string): void => {
    current.current = id
    setLoginId(id)
  }

  useEffect(() => {
    const off = window.moho.onEvent((e) => {
      const d = e.data as { loginId?: string; text?: string; error?: string; success?: boolean }
      if (!e.event.startsWith('mattermostLogin')) return
      if (current.current && d.loginId !== current.current) return
      if (e.event === 'mattermostLoginStatus') {
        setDetail(d.text || '')
      } else if (e.event === 'mattermostLoginNeeds') {
        if (d.loginId) setId(d.loginId)
        setNeeds({ error: d.error ?? undefined })
        setTyped('')
        setDetail('')
      } else if (e.event === 'mattermostLoginResult') {
        setNeeds(null)
        setId('')
        setBusy(false)
        setDetail('')
        if (d.success) {
          setPassword('')
          setToken('')
          void store.refreshAccounts()
          onDone()
        } else {
          store.toast('error', d.error || 'Mattermost sign-in failed')
        }
      }
    })
    return off
  }, [onDone, store])

  useEffect(
    () => () => {
      if (current.current) void window.moho.rpc('cancelMattermostLogin', { loginId: current.current }).catch(() => {})
    },
    []
  )

  const begin = (): void => {
    setBusy(true)
    setDetail('')
    setNeeds(null)
    current.current = ''
    if (method === 'page') {
      // The server's own page in a window; what it leaves behind goes from that window to the daemon, never through here.
      setDetail('Waiting for the sign-in window')
      void window.moho
        .browserLogin('mattermost', undefined, { useTor, server: server.trim() })
        .then((r) => {
          if (!r.ok) {
            setBusy(false)
            setDetail('')
            if (r.error) store.toast('error', r.error)
          }
        })
        .catch((e: Error) => {
          setBusy(false)
          store.toast('error', e.message)
        })
      return
    }
    const call =
      method === 'password'
        ? window.moho.rpc<{ loginId: string }>('addMattermostAccount', { server: server.trim(), login: login.trim(), password, useTor })
        : window.moho.rpc<{ loginId: string }>('addMattermostAccountToken', { server: server.trim(), token: token.trim(), useTor })
    void call
      .then((r) => setId(r.loginId))
      .catch((e: Error) => {
        setBusy(false)
        store.toast('error', e.message)
      })
  }

  const send = (): void => {
    const value = typed.trim()
    if (!value || !loginId || !needs) return
    void window.moho
      .rpc('submitMattermostCode', { loginId, value })
      .then(() => setDetail('Checking'))
      .catch((e: Error) => store.toast('error', e.message))
  }

  const cancel = (): void => {
    if (current.current) void window.moho.rpc('cancelMattermostLogin', { loginId: current.current }).catch(() => {})
    setId('')
    setNeeds(null)
    setDetail('')
    setBusy(false)
  }

  if (needs) {
    return (
      <div className="add-form">
        <p>This account has a second factor. Type the six-digit code from your authenticator app.</p>
        <label className="field">
          <span className="small muted">Code</span>
          <input
            className="text-field"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            inputMode="numeric"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') send()
            }}
          />
        </label>
        {needs.error && (
          <div className="warning-note">
            <Icon name="warning" size={16} />
            <span>{needs.error}</span>
          </div>
        )}
        {detail && <p className="small muted">{detail}…</p>}
        <div className="field-row">
          <button type="button" className="button primary" disabled={!typed.trim()} onClick={send}>
            Submit code
          </button>
          <button type="button" className="button" onClick={cancel}>
            Cancel sign-in
          </button>
        </div>
      </div>
    )
  }

  const ready = server.trim() !== '' && (method === 'page' || (method === 'password' ? login.trim() !== '' && password !== '' : token.trim() !== ''))
  return (
    <div className="add-form">
      <p className="small muted">
        Sign in to your account on a Mattermost server. Making an account is done on the server first. moho keeps only the
        session or token the server issues, never the password.
      </p>
      <p className="small muted">
        A password or the sign-in page makes a session of moho&apos;s own, listed among the account&apos;s sessions, which
        moho ends when the account is removed here. A personal access token is the account&apos;s to keep: removing the
        account here leaves it working.
      </p>
      <TorSwitch service="mattermost" on={useTor} onChange={setUseTor} />
      <label className="field">
        <span className="small muted">Server address</span>
        <input
          className="text-field"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://chat.example.org"
          value={server}
          disabled={busy}
          onChange={(e) => setServer(e.target.value)}
        />
      </label>
      <div className="segmented">
        <button type="button" className={method === 'password' ? 'active' : undefined} disabled={busy} onClick={() => setMethod('password')}>
          Password
        </button>
        <button type="button" className={method === 'token' ? 'active' : undefined} disabled={busy} onClick={() => setMethod('token')}>
          Access token
        </button>
        <button type="button" className={method === 'page' ? 'active' : undefined} disabled={busy} onClick={() => setMethod('page')}>
          Sign-in page (SSO)
        </button>
      </div>
      {method === 'password' && (
        <div className="field-row">
          <label className="field">
            <span className="small muted">Username or email</span>
            <input className="text-field" autoComplete="off" spellCheck={false} value={login} disabled={busy} onChange={(e) => setLogin(e.target.value)} />
          </label>
          <label className="field">
            <span className="small muted">Password</span>
            <input
              className="text-field"
              type="password"
              autoComplete="off"
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && ready && !busy) begin()
              }}
            />
          </label>
        </div>
      )}
      {method === 'token' && (
        <label className="field">
          <span className="small muted">Personal access token (Profile → Security in Mattermost)</span>
          <input
            className="text-field"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            disabled={busy}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ready && !busy) begin()
            }}
          />
        </label>
      )}
      {method === 'page' && (
        <p className="small muted">
          The server&apos;s own sign-in page opens in a window of its own: sign in there however the server asks (GitLab,
          SAML, OpenID, LDAP or a password), and the window closes by itself when it is done.
        </p>
      )}
      <div className="field-row">
        <button type="button" className="button primary" disabled={busy || !ready} onClick={begin}>
          {busy ? 'Signing in…' : method === 'page' ? 'Open the sign-in page' : 'Sign in'}
        </button>
        {busy && (
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      {busy && detail && <p className="small muted">{detail}…</p>}
    </div>
  )
}

/**
 * Adding a Fluxer account. Three ways: a code shown here and approved in a Fluxer app where the person is already
 * signed in (nothing secret is typed into moho); a username or email and password, then the code of an authenticator or
 * a backup code if the account has a second factor; or a session token pasted from another app.
 *
 * Fluxer can be hosted by anybody, so the instance can be named; left empty it is the official one, fluxer.com. Nothing
 * typed here is kept but the session Fluxer issues, and moho does not make accounts.
 */
function FluxerForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [instance, setInstance] = useState('')
  const [method, setMethod] = useState<'password' | 'token'>('password')
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [token, setToken] = useState('')
  const [useTor, setUseTor] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loginId, setLoginId] = useState('')
  const [detail, setDetail] = useState('')
  const [needs, setNeeds] = useState<{ step: string; code?: string; error?: string } | null>(null)
  const [typed, setTyped] = useState('')

  const current = useRef('')
  const setId = (id: string): void => {
    current.current = id
    setLoginId(id)
  }

  useEffect(() => {
    const off = window.moho.onEvent((e) => {
      const d = e.data as { loginId?: string; text?: string; step?: string; code?: string; error?: string; success?: boolean }
      if (!e.event.startsWith('fluxerLogin')) return
      if (current.current && d.loginId !== current.current) return
      if (e.event === 'fluxerLoginStatus') {
        setDetail(d.text || '')
      } else if (e.event === 'fluxerLoginNeeds') {
        setNeeds({ step: d.step || 'mfa', code: d.code, error: d.error ?? undefined })
        setTyped('')
        setDetail('')
      } else if (e.event === 'fluxerLoginResult') {
        setNeeds(null)
        setId('')
        setBusy(false)
        setDetail('')
        if (d.success) {
          setPassword('')
          setToken('')
          void store.refreshAccounts()
          onDone()
        } else {
          store.toast('error', d.error || 'Fluxer sign-in failed')
        }
      }
    })
    return off
  }, [onDone, store])

  useEffect(
    () => () => {
      if (current.current) void window.moho.rpc('cancelFluxerLogin', { loginId: current.current }).catch(() => {})
    },
    []
  )

  const begin = (): void => {
    setBusy(true)
    setDetail('')
    setNeeds(null)
    current.current = ''
    const call =
      method === 'password'
        ? window.moho.rpc<{ loginId: string }>('addFluxerAccount', { instance: instance.trim(), login: login.trim(), password, useTor })
        : window.moho.rpc<{ loginId: string }>('addFluxerAccountToken', { instance: instance.trim(), token: token.trim(), useTor })
    void call
      .then((r) => setId(r.loginId))
      .catch((e: Error) => {
        setBusy(false)
        store.toast('error', e.message)
      })
  }

  const send = (): void => {
    const value = typed.trim()
    if (!value || !loginId || !needs) return
    void window.moho
      .rpc('submitFluxerCode', { loginId, value })
      .then(() => setDetail('Checking'))
      .catch((e: Error) => store.toast('error', e.message))
  }

  const cancel = (): void => {
    if (current.current) void window.moho.rpc('cancelFluxerLogin', { loginId: current.current }).catch(() => {})
    setId('')
    setNeeds(null)
    setDetail('')
    setBusy(false)
  }

  if (needs?.step === 'email') {
    return (
      <div className="add-form">
        <p>Fluxer has emailed a link to approve signing in from here. Open it, and moho carries on by itself.</p>
        <div className="field-row">
          <button type="button" className="button" onClick={cancel}>
            Cancel sign-in
          </button>
        </div>
      </div>
    )
  }

  if (needs) {
    return (
      <div className="add-form">
        <p>This account has a second factor. Type the six-digit code from your authenticator app, or a backup code.</p>
        <label className="field">
          <span className="small muted">Code</span>
          <input
            className="text-field"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') send()
            }}
          />
        </label>
        {needs.error && (
          <div className="warning-note">
            <Icon name="warning" size={16} />
            <span>{needs.error}</span>
          </div>
        )}
        {detail && <p className="small muted">{detail}…</p>}
        <div className="field-row">
          <button type="button" className="button primary" disabled={!typed.trim()} onClick={send}>
            Submit code
          </button>
          <button type="button" className="button" onClick={cancel}>
            Cancel sign-in
          </button>
        </div>
      </div>
    )
  }

  const ready = method === 'password' ? login.trim() !== '' && password !== '' : token.trim() !== ''
  return (
    <div className="add-form">
      <p className="small muted">
        Sign in to your Fluxer account. Making an account is done in Fluxer&apos;s own app first. moho keeps only the session
        Fluxer issues, never the password.
      </p>
      <p className="small muted">
        What a third-party client does here: it signs in once and keeps that session, shown in Fluxer&apos;s own list of
        devices as moho, and resumes it after a dropped connection instead of signing in again. Ending the session in Fluxer
        signs moho out. A password sign-in includes the small proof of work Fluxer asks every app to do; moho makes no
        accounts and runs no bots.
      </p>
      <TorSwitch service="fluxer" on={useTor} onChange={setUseTor} />
      <label className="field">
        <span className="small muted">Instance (leave empty for the official one, fluxer.com)</span>
        <input
          className="text-field"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://fluxer.com"
          value={instance}
          disabled={busy}
          onChange={(e) => setInstance(e.target.value)}
        />
      </label>
      <div className="segmented">
        <button type="button" className={method === 'password' ? 'active' : undefined} disabled={busy} onClick={() => setMethod('password')}>
          Password
        </button>
        <button type="button" className={method === 'token' ? 'active' : undefined} disabled={busy} onClick={() => setMethod('token')}>
          Session token
        </button>
      </div>
      {method === 'password' && (
        <div className="field-row">
          <label className="field">
            <span className="small muted">Username or email</span>
            <input className="text-field" autoComplete="off" spellCheck={false} value={login} disabled={busy} onChange={(e) => setLogin(e.target.value)} />
          </label>
          <label className="field">
            <span className="small muted">Password</span>
            <input
              className="text-field"
              type="password"
              autoComplete="off"
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && ready && !busy) begin()
              }}
            />
          </label>
        </div>
      )}
      {method === 'token' && (
        <label className="field">
          <span className="small muted">Session token</span>
          <input
            className="text-field"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            disabled={busy}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ready && !busy) begin()
            }}
          />
        </label>
      )}
      <div className="field-row">
        <button type="button" className="button primary" disabled={busy || !ready} onClick={begin}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {busy && (
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
      {busy && detail && <p className="small muted">{detail}…</p>}
    </div>
  )
}

/**
 * Adding a Twitch account: sign in, or only read.
 *
 * Twitch's chat is public, so an account that never signs in still reads every
 * channel it is pointed at - the same choice Kick's form offers. Signing in is
 * what buys sending, the channels you follow and the emotes you can use.
 */
function TwitchForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [useTor, setUseTor] = useState(false)
  const [busy, setBusy] = useState(false)

  const readOnly = (): void => {
    setBusy(true)
    void window.moho
      .rpc('addTwitchAccount', { useTor })
      .then(() => {
        void store.refreshAccounts()
        onDone()
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="add-form">
      <TorSwitch service="twitch" on={useTor} onChange={setUseTor} />
      <TwitchSignIn useTor={useTor} onDone={onDone}>
        <button
          type="button"
          className="button subtle"
          disabled={busy}
          title="Read channels without an account. Twitch's chat is public; sending needs a sign-in."
          onClick={readOnly}
        >
          Read without signing in
        </button>
      </TwitchSignIn>
    </div>
  )
}

/**
 * What a Twitch account can be asked to do from its own card.
 *
 * Signing in (for one that only reads, or whose sign-in Twitch has stopped accepting; the new sign-in is a
 * Twitch account of its own under the login that approved it, so an anonymous reader is left where it
 * was), opening the channels the account follows.
 *
 * Video needs the website's own session, because Twitch's player takes only a token its own website made: the one
 * moho gets for chat and the official API is refused there. It is not a second sign-in - one window signs in on
 * twitch.tv and approves the code, and the session it saw on the way is kept with the account (see TwitchSignIn).
 * It is the person's own website session, and says so - what it can do is what being signed in there can do - and
 * it is what makes their Turbo or their subscriptions count, so ads they are not meant to see are not shown.
 */
function TwitchAccountTools({ account }: { account: Account }): JSX.Element {
  const store = useStore()
  const refused = account.state === 'auth_failed'
  const [busy, setBusy] = useState('')

  const run = (what: string, work: () => Promise<void>): void => {
    setBusy(what)
    void work()
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(''))
  }

  const follows = (liveOnly: boolean): void =>
    run('follows', async () => {
      const r = await window.moho.rpc<{ count: number }>('syncTwitchFollows', { accountId: account.id, liveOnly })
      store.toast('info', r.count === 0 ? 'You follow no channels that are on air right now' : `Opening ${r.count} channel${r.count === 1 ? '' : 's'}`)
    })

  return (
    <div className="account-tools">
      {(!account.hasPassword || refused) && (
        <>
          <p className="small muted">
            {refused
              ? 'Twitch no longer accepts this sign-in. Signing in again keeps its channels and settings.'
              : 'This account only reads. Sign in to send messages and to see the channels you follow.'}
          </p>
          <TwitchSignIn useTor={account.useTor} onDone={() => undefined} label={refused ? 'Sign in again' : 'Sign in'} />
        </>
      )}
      {account.hasPassword && !refused && (
        <div className="field-row">
          <button type="button" className="button subtle" disabled={busy !== ''} onClick={() => follows(true)} title="Open the channels you follow that are streaming now">
            Open followed channels that are live
          </button>
          <button type="button" className="button subtle" disabled={busy !== ''} onClick={() => follows(false)} title="Open everyone you follow, up to 200">
            Open everyone I follow
          </button>
        </div>
      )}
      {account.hasPassword && !refused && (!account.moderation || !account.webSession) && (
        <>
          <p className="small muted">
            This sign-in was made before {account.moderation ? 'video' : account.webSession ? 'moderation, whispers, shoutouts and blocking' : 'video, moderation, whispers, shoutouts and blocking'}{' '}
            {account.moderation || account.webSession ? 'was' : 'were'} part of signing in. Signing in again adds {account.moderation || account.webSession ? 'it' : 'them'}, in the same one
            window; nothing else changes.
          </p>
          <TwitchSignIn useTor={account.useTor} onDone={() => undefined} label="Sign in again" />
        </>
      )}
      <p className="small muted">
        {account.webSession
          ? 'Video plays as you: signed in on twitch.tv, so your Turbo or your subscriptions count and their ads are not shown.'
          : 'Video plays without a twitch.tv sign-in, so Twitch puts ads in streams. Signing in again signs in on twitch.tv too, which lets your Turbo or your subscriptions count.'}
      </p>
      {account.webSession && (
        <p className="small muted">
          It is your twitch.tv login session, so what it can do is what being signed in there can do. Removing this account
          forgets it here; to end it on Twitch, use Sign out everywhere in twitch.tv's security settings.
        </p>
      )}
    </div>
  )
}

/**
 * Whether an account's connections go through Tor or a SOCKS5 proxy.
 *
 * A switch rather than a checkbox because it is a choice between two ways of
 * connecting. Which of Tor and a proxy is used is the one network setting in
 * Settings → Tor, shared by every account. Nothing is started for an account
 * with this off.
 *
 * The warning is the point of the switch being here at all: what it costs
 * differs by service, and somebody turning it on should know before the
 * connection fails rather than after. Shown only when it is on.
 */
type Level = 'clearnet' | 'service' | 'strict'

const LEVELS: { id: Level; label: string }[] = [
  { id: 'clearnet', label: 'Clearnet' },
  { id: 'service', label: 'Service tunnel' },
  { id: 'strict', label: 'Strict' }
]

/**
 * Where an account's traffic goes, in three positions (#257).
 *
 * The middle one is what a Tor switch used to mean: the connection to the
 * service, and the media the daemon fetches for it, go through the route -
 * but everything the window loads for itself (a linked picture, an avatar,
 * the check on a link) goes out directly, and anybody who can post a link
 * learns the address. Strict closes that: those go through the route too, and
 * nothing loads if the route is down.
 */
function RouteLevel({ account, onChange }: { account: Account; onChange: (level: Level) => void }): JSX.Element {
  const level: Level = account.routeLevel ?? (account.useTor ? 'service' : 'clearnet')
  const sneedchat = account.service === 'sneedchat'
  const via = sneedchat ? 'Tor' : 'Tor or the SOCKS5 proxy'
  const describe: Record<Level, string> = {
    clearnet: sneedchat
      ? 'Reaches kiwifarms.st directly over the open internet. Tor is not started.'
      : 'Connects directly. Tor is not started.',
    service: `The connection, and the media moho fetches for it, go through ${via}. Pictures, links and avatars the window loads itself still come directly from your address.`,
    strict: `Everything for this account goes through ${via} - the connection, and every picture, link check, avatar and emoji its conversations load. If the route is down, they do not load.`
  }
  const index = LEVELS.findIndex((l) => l.id === level)
  return (
    <div className="tor-switch">
      <div className="route-level-head">
        <span>Routing</span>
      </div>
      <div className="route-level" role="radiogroup" aria-label="Routing" style={{ '--route-index': index } as React.CSSProperties}>
        <span className="route-level-thumb" aria-hidden="true" />
        {LEVELS.map((l) => (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={level === l.id}
            className={level === l.id ? 'route-level-option on' : 'route-level-option'}
            onClick={() => level !== l.id && onChange(l.id)}
          >
            {l.label}
          </button>
        ))}
      </div>
      <p className="small muted route-level-desc">{describe[level]}</p>
      {level !== 'clearnet' && <TorWarning service={account.service} />}
    </div>
  )
}

/**
 * Adding an XMPP account. XMPP has no operator: the account is an address on a server of its own choosing, so there is
 * no sign-in page to open, only the address and the password. The server is found from the address by DNS; the
 * advanced section is for a server that DNS does not describe, or one with a certificate of its own.
 */
function XmppForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [jid, setJid] = useState('')
  const [password, setPassword] = useState('')
  const [useTor, setUseTor] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [security, setSecurity] = useState<'starttls' | 'direct' | 'websocket'>('starttls')
  const [caPem, setCaPem] = useState('')
  const [pin, setPin] = useState('')
  const [resource, setResource] = useState('')
  const [clientCert, setClientCert] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [busy, setBusy] = useState(false)

  // An invitation link that was opened (xmpp:server?register;preauth=…) starts the form on making that account.
  const invitation = useChat((s) => s.xmppRegistration)
  const [making, setMaking] = useState(!!invitation)
  const [server, setServer] = useState(invitation?.server ?? '')
  const [asked, setAsked] = useState<{ form: XmppForm | null; instructions: string; web: string | null } | null>(null)
  const advancedParams = (): Record<string, unknown> => ({ jid: server.trim(), host: host.trim(), port: port.trim() ? Number(port) : 0, security, caPem: caPem.trim(), useTor, preauth: invitation && invitation.server === server.trim() ? invitation.preauth : '', inviter: invitation && invitation.server === server.trim() ? invitation.inviter ?? '' : '' })
  const ask = (): void => {
    setBusy(true)
    void window.moho
      .rpc<{ form: XmppForm | null; instructions: string; web: string | null }>('xmppRegistrationForm', advancedParams())
      .then(setAsked)
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }
  const make = (answers: Record<string, unknown>): void => {
    setBusy(true)
    void window.moho
      .rpc('xmppRegister', { ...advancedParams(), answers })
      .then(() => {
        store.clearXmppRegistration()
        void store.refreshAccounts()
        onDone()
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }
  // An account needs its address and a password - or a client certificate in place of the password; signing in with no account
  // needs only the server's address.
  const ready = anonymous ? /^[^@\s/]+\.[^@\s/]+$/.test(jid.trim()) : /^[^@\s/]+@[^@\s/]+$/.test(jid.trim()) && (password !== '' || clientCert.trim() !== '')
  const add = (): void => {
    setBusy(true)
    void window.moho
      .rpc('addXmppAccount', {
        jid: jid.trim(),
        password,
        host: host.trim(),
        port: port.trim() ? Number(port) : 0,
        security,
        caPem: caPem.trim(),
        pinSha256: pin.trim(),
        resource: resource.trim(),
        clientCertPem: clientCert.trim(),
        anonymous,
        useTor
      })
      .then(() => {
        setPassword('')
        void store.refreshAccounts()
        onDone()
      })
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="add-form">
      <p className="small muted">
        Sign in to an XMPP account on any server. The server is found from the address; moho connects only over TLS, checks the
        server&apos;s certificate, and keeps the password only on this computer. Choose &ldquo;Make one&rdquo; to ask a server for an account.
      </p>
      <div className="field-row" hidden={making}>
        <label className="field">
          <span className="small muted">{anonymous ? 'Server' : 'Address'}</span>
          <input
            className="text-field"
            autoComplete="off"
            spellCheck={false}
            placeholder={anonymous ? 'example.org' : 'you@example.org'}
            value={jid}
            disabled={busy}
            onChange={(e) => setJid(e.target.value)}
          />
        </label>
        <label className="field" hidden={anonymous}>
          <span className="small muted">Password{clientCert.trim() ? ' (not needed with a certificate)' : ''}</span>
          <input
            className="text-field"
            type="password"
            autoComplete="off"
            value={password}
            disabled={busy}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ready && !busy) add()
            }}
          />
        </label>
      </div>
      <div className="segmented">
        <button type="button" className={!making ? 'active' : undefined} onClick={() => setMaking(false)}>
          I have an account
        </button>
        <button type="button" className={making ? 'active' : undefined} onClick={() => setMaking(true)}>
          Make one
        </button>
      </div>
      {making && (
        <div className="add-form">
          <label className="field">
            <span className="small muted">Server to make it on</span>
            <input className="text-field" autoComplete="off" spellCheck={false} placeholder="example.org" value={server} disabled={busy} onChange={(e) => setServer(e.target.value)} />
          </label>
          {invitation && invitation.server === server.trim() && invitation.preauth && <p className="small muted">With the invitation you opened: the server may let you in where it would not otherwise.</p>}
          {!asked && (
            <button type="button" className="button primary" disabled={busy || !server.trim()} onClick={ask}>
              {busy ? 'Asking…' : 'See what it asks for'}
            </button>
          )}
          {/* The server's own words, so shown as text and only ever opened in the browser: never followed in this window (#372). */}
          {asked?.web && (
            <p className="small muted">
              This server wants its own page used:{' '}
              {outsideUrl(asked.web) ? (
                <button type="button" className="link-button" title="Opens in your browser" onClick={() => void window.moho.openExternal(asked.web!)}>
                  {visibleName(asked.web)}
                </button>
              ) : (
                visibleName(asked.web)
              )}
              {useTor && ' Your browser opens it from your own address, not through Tor.'}
            </p>
          )}
          {asked?.form && <XmppDataForm form={asked.form} submitLabel="Make the account" busy={busy} onSubmit={make} onCancel={() => setAsked(null)} />}
          <p className="small muted">A captcha, an e-mail check or a page to visit is for the server&apos;s own page: moho does not answer captchas.</p>
        </div>
      )}
      <TorSwitch service="xmpp" on={useTor} onChange={setUseTor} />
      <button type="button" className="button subtle small" onClick={() => setAdvanced(!advanced)}>
        {advanced ? 'Fewer settings' : 'More settings'}
      </button>
      {advanced && (
        <div className="add-form-advanced">
          <div className="field-row">
            <label className="field">
              <span className="small muted">{security === 'websocket' ? 'WebSocket address (wss://…, or empty to look it up)' : 'Server (leave empty to look it up)'}</span>
              <input className="text-field" autoComplete="off" spellCheck={false} placeholder="xmpp.example.org" value={host} disabled={busy} onChange={(e) => setHost(e.target.value)} />
            </label>
            <label className="field">
              <span className="small muted">Port</span>
              <input className="text-field" inputMode="numeric" placeholder={security === 'direct' ? '5223' : '5222'} value={port} disabled={busy} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} />
            </label>
          </div>
          <div className="segmented">
            <button type="button" className={security === 'starttls' ? 'active' : undefined} disabled={busy} onClick={() => setSecurity('starttls')}>
              STARTTLS
            </button>
            <button type="button" className={security === 'direct' ? 'active' : undefined} disabled={busy} onClick={() => setSecurity('direct')}>
              Direct TLS
            </button>
            <button type="button" className={security === 'websocket' ? 'active' : undefined} disabled={busy} onClick={() => setSecurity('websocket')} title="For a server that offers only the web: give its wss:// address as the server, or leave it empty to look it up">
              WebSocket
            </button>
          </div>
          <label className="field">
            <span className="small muted">Certificate authority to trust, besides the system&apos;s (PEM) — for a server with a private one</span>
            <textarea className="text-field" rows={4} spellCheck={false} placeholder="-----BEGIN CERTIFICATE-----" value={caPem} disabled={busy} onChange={(e) => setCaPem(e.target.value)} />
          </label>
          <label className="field">
            <span className="small muted">Or one certificate to trust whatever signed it (its SHA-256 fingerprint) — a self-signed server whose fingerprint you were given</span>
            <input className="text-field mono" autoComplete="off" spellCheck={false} placeholder="ab:cd:… (64 hex digits)" value={pin} disabled={busy} onChange={(e) => setPin(e.target.value)} />
          </label>
          <label className="field">
            <span className="small muted">Resource (this device&apos;s name to the server; empty for one made up, and a server that offers Bind 2 chooses it)</span>
            <input className="text-field mono" autoComplete="off" spellCheck={false} placeholder="moho.…" value={resource} disabled={busy} onChange={(e) => setResource(e.target.value)} />
          </label>
          <label className="field">
            <span className="small muted">Client certificate and its key (PEM) — for a server that signs you in by certificate (SASL EXTERNAL)</span>
            <textarea className="text-field" rows={3} spellCheck={false} placeholder="-----BEGIN CERTIFICATE----- … -----BEGIN PRIVATE KEY-----" value={clientCert} disabled={busy} onChange={(e) => setClientCert(e.target.value)} />
          </label>
          <label className="check-row">
            <input type="checkbox" checked={anonymous} disabled={busy} onChange={(e) => setAnonymous(e.target.checked)} />
            <span>No account: sign in anonymously, where the server lets anybody in — it gives a new address each time</span>
          </label>
        </div>
      )}
      <div className="field-row" hidden={making}>
        <button type="button" className="button primary" disabled={busy || !ready} onClick={add}>
          {busy ? 'Adding…' : 'Add account'}
        </button>
      </div>
    </div>
  )
}

function TorSwitch({
  service,
  on,
  onChange
}: {
  service: Account['service']
  on: boolean
  onChange: (on: boolean) => void
}): JSX.Element {
  const sneedchat = service === 'sneedchat'
  return (
    <div className="tor-switch">
      <div className="switch-row">
        <div className="switch-text">
          <span>{sneedchat ? 'Connect through Tor' : 'Connect through Tor or a SOCKS5 proxy'}</span>
          <span className="small muted">
            {sneedchat
              ? on
                ? 'Reaches the forum at its onion address. Tor starts when this account connects, which can take up to a minute the first time.'
                : 'Reaches kiwifarms.st directly over the open internet. Tor is not started.'
              : on
                ? "Goes through moho's own Tor, or the SOCKS5 proxy set in Settings → Tor. Tor starts when this account connects."
                : 'Connects directly. Tor is not started.'}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={sneedchat ? 'Connect through Tor' : 'Connect through Tor or a SOCKS5 proxy'}
          className={on ? 'switch on' : 'switch'}
          onClick={() => onChange(!on)}
        >
          <span className="switch-knob" />
        </button>
      </div>
      {on && <TorWarning service={service} />}
    </div>
  )
}

/** What routing an account costs on its service, said before it is tried. */
function TorWarning({ service }: { service: Account['service'] }): JSX.Element | null {
  let text: string
  if (service === 'discord') {
    text =
      "Discord blocks Tor's exit points, so a connection through moho's own Tor will most likely be refused. A SOCKS5 proxy you host yourself may work. Calls and screen sharing need UDP, which neither carries, so they are turned off for this account."
  } else if (service === 'kick') {
    text =
      "Kick blocks Tor's exit points, so a connection through moho's own Tor will most likely be refused. A SOCKS5 proxy you host yourself may work."
  } else if (service === 'telegram') {
    text =
      "Telegram often challenges or limits a sign-in that comes from Tor or a VPN, and signing in from a new address can put the account's other sessions on alert. Sign in once from your usual connection, then route it if you need to."
  } else if (service === 'googlechat') {
    text =
      'Google often challenges, or signs out, a session that is suddenly used from Tor or a proxy. The session is made in your web browser over your own connection - moho does not route your browser - so using it from Tor afterwards may end it. Calls are turned off for this account: a call would go around Tor and show your real IP address.'
  } else if (service === 'irc' || service === 'matrix') {
    text = `Each ${service === 'irc' ? 'network' : 'homeserver'} has its own policy on Tor, and many block its exit points. A SOCKS5 proxy you host yourself may be accepted where Tor is not.`
  } else {
    return null
  }
  return (
    <div className="warning-note">
      <Icon name="warning" size={16} />
      <span>
        {text}
        {(service === 'discord' || service === 'kick') &&
          ' The sign-in window goes the same way, so it may be refused as well.'}
      </span>
    </div>
  )
}

/**
 * The forum's own sign-in page in a window, and what comes back from it handed to the daemon.
 *
 * `prefill` is put into the page's form: the name, and the password too where it was typed just now.
 */
function signInOnKiwiFarms(
  store: ReturnType<typeof useStore>,
  accountId: string | undefined,
  useTor: boolean,
  prefill?: { username?: string; password?: string }
): Promise<void> {
  return window.moho
    .browserLogin('sneedchat', accountId, { ...(accountId ? {} : { useTor }), prefill })
    .then((r) => {
      if (r.ok) {
        store.setSneedChatLoginStatus('')
        store.toast('info', 'Signed in. Connecting…')
        void store.refreshAccounts()
        // Closing the window is a decision rather than a failure.
      } else if (r.error && r.error !== 'cancelled') {
        store.toast('error', r.error)
      }
    })
    .catch((e: Error) => store.toast('error', e.message))
}

/**
 * Signing in to the forum by hand, on its own page.
 *
 * The daemon answers the proof of work on the login form, but the same service can ask for a bandwidth check or a
 * browser fingerprint check instead, and those are done on the forum's page. What comes back from the window is the
 * session, which is all the daemon ever wanted a password for.
 *
 * For an account on Tor the window goes through the daemon's route as well -
 * moho's Tor, or the proxy set in Settings → Tor - and signs in on the forum's
 * onion address, which is where the account then connects (#360). Without
 * Tor it reaches kiwifarms.st directly, as the chat does.
 *
 * `useTor` is the account's choice - or, on the add form, the choice about
 * to be made. It is sent along for a new account, so the account the window
 * creates connects the way the form said; for an existing one, main reads the
 * account's own setting.
 */
function SneedChatBrowserLogin({ accountId, useTor, bare }: { accountId?: string; useTor: boolean; bare?: boolean }): JSX.Element {
  const store = useStore()
  const [busy, setBusy] = useState(false)

  const button = (
    <button
      type="button"
      className={bare ? 'button quiet' : 'button'}
      disabled={busy}
      onClick={() => {
        setBusy(true)
        const username = accountId?.slice('sneedchat:'.length)
        void signInOnKiwiFarms(store, accountId, useTor, username ? { username } : undefined).finally(() => setBusy(false))
      }}
    >
      {busy ? 'Waiting for the sign-in window…' : 'Sign in with a browser'}
    </button>
  )
  if (bare) return button

  return (
    <>
      {button}
      <div className="small muted">
        It opens the forum&apos;s login page in a window; moho keeps the session that comes back, and your password
        goes into their form.
      </div>
      {useTor && (
        <div className="small muted">
          The sign-in window goes through Tor too, and opens the forum at its onion address, so
          the site never sees your own address. It can take a minute to load while Tor starts.
        </div>
      )}
    </>
  )
}

/**
 * Signing in to the forum with an account, the ordinary way.
 *
 * It connects over the open internet, or through Tor if the switch is on, and
 * has two challenges to grind through before the password is even
 * offered - the site's gate, then the form's - so it can take anywhere from a
 * few seconds to over a minute, which is why it reports progress rather than
 * just sitting there.
 *
 * Where the form's challenge turns out to be one for a browser, the sign-in window opens with what was typed here
 * already in it, so what is left is the forum's check and its Log in button.
 */
function SneedChatForm(): JSX.Element {
  const store = useStore()
  const status = useChat((s) => s.sneedChatLoginStatus)
  const pending = useChat((s) => s.sneedChatLoginPending)
  const needsBrowser = useChat((s) => s.sneedChatNeedsBrowser)
  const [useTor, setUseTor] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [totpSecret, setTotpSecret] = useState('')
  // The sign-in this form started, so that only its own opens the window.
  const [loginId, setLoginId] = useState('')

  useEffect(() => {
    if (!needsBrowser || needsBrowser !== loginId) return
    setLoginId('')
    const name = username.trim()
    void signInOnKiwiFarms(store, `sneedchat:${name}`, useTor, { username: name, password })
  }, [needsBrowser, loginId, store, username, password, useTor])

  return (
    <div className="add-form">
      <div className="field-row">
        <label className="field">
          <span className="small muted">Username</span>
          <input
            className="text-field"
            autoComplete="username"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="small muted">Password</span>
          <input
            className="text-field"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span className="small muted">TOTP secret (optional, if 2FA is on)</span>
        <input
          className="text-field"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={totpSecret}
          onChange={(e) => setTotpSecret(e.target.value)}
        />
      </label>
      <TorSwitch service="sneedchat" on={useTor} onChange={setUseTor} />
      <button
        type="button"
        className="button"
        disabled={pending || !username.trim() || !password}
        onClick={() => {
          // Pending from the click, not from the answer: the answer is only
          // "started", and a second click before it would start a second
          // sign-in grinding through the same gate and captcha.
          store.setSneedChatLoginStatus(useTor ? 'Bootstrapping Tor…' : 'Connecting…', true)
          void window.moho
            .rpc<{ loginId: string }>('addSneedChatAccount', {
              username: username.trim(),
              password,
              useTor,
              ...(totpSecret.trim() ? { totpSecret: totpSecret.trim() } : {})
            })
            .then((r) => setLoginId(r.loginId))
            .catch((e: Error) => {
              store.setSneedChatLoginStatus('')
              store.toast(e.message === ROUTE_KEPT ? 'info' : 'error', e.message)
            })
        }}
      >
        Connect
      </button>
      {status && <p className="small muted">{status}</p>}

      {/* Second because it is the fallback rather than the way in. */}
      <p className="small muted account-alternative">Or sign in on the forum&apos;s own page:</p>
      <SneedChatBrowserLogin useTor={useTor} />
    </div>
  )
}

function MatrixForm(): JSX.Element {
  const store = useStore()
  const status = useChat((s) => s.matrixLoginStatus)
  const [homeserverUrl, setHomeserverUrl] = useState('https://matrix.org')
  // Asked first, because the form talks to the homeserver while it is being
  // filled in - its sign-in options, its registration rules - and all of that
  // goes the way this says.
  const [useTor, setUseTor] = useState(false)
  const [userId, setUserId] = useState('')
  const [password, setPassword] = useState('')
  // What this homeserver will actually accept, asked before anything is
  // typed. A server offering only SSO has no password to take, and a password
  // form drawn there is a form nobody can complete - which reads as a wrong
  // password rather than as the wrong question.
  //
  // `null` while nothing is known: both ways in stay offered then, because
  // guessing wrong in that direction merely fails at the end, while guessing
  // wrong the other way hides the only door there is.
  const [flows, setFlows] = useState<string[] | null>(null)
  /** Whether this homeserver's accounts live with an OAuth provider. */
  const [delegated, setDelegated] = useState(false)
  /**
   * Where a delegating server signs people up: its account service's own
   * site. matrix.org is one - closed to registration through the API this
   * form uses, open to anyone through account.matrix.org.
   */
  const [signUpSite, setSignUpSite] = useState('')
  /** Whether the homeserver keeps QR sign-in mailboxes (MSC4108). */
  const [qrOffered, setQrOffered] = useState(false)
  /** A QR sign-in under way: the code to show, and whether it now wants digits. */
  const [qr, setQr] = useState<{ loginId: string; path: string; wantsDigits: boolean } | null>(null)
  const [digits, setDigits] = useState('')
  // What it takes to make an account here, which is a different question
  // again: a homeserver can be perfectly happy to sign people in and take no
  // new accounts at all, and a private one takes them only from somebody
  // holding an invitation token.
  const [registration, setRegistration] = useState<{
    open: boolean
    needsToken: boolean
    wants: string[]
  } | null>(null)
  /** The invitation token, where the homeserver asks for one. */
  const [registrationToken, setRegistrationToken] = useState('')
  /** The code to type, while a code sign-in is waiting to be approved. */
  const [deviceCode, setDeviceCode] = useState<{ userCode: string; uri: string } | null>(null)
  const [asking, setAsking] = useState(false)

  // Asked a moment after typing stops rather than on every keystroke: a
  // homeserver name is typed a character at a time and most of the prefixes
  // are not servers.
  useEffect(() => {
    const url = homeserverUrl.trim()
    if (!url) {
      setFlows(null)
      return
    }
    setAsking(true)
    const timer = setTimeout(() => {
      void window.moho
        .rpc<{ flows: string[] }>('matrixLoginFlows', { useTor, homeserverUrl: url })
        .then((a) => setFlows(a.flows))
        // A server that cannot be reached or will not say is not a server
        // with no ways in - it is one nothing is known about, and both
        // buttons stay offered so somebody can try anyway.
        .catch(() => setFlows(null))
        .finally(() => setAsking(false))
      // Asked separately because it is a different question: the login flows
      // say what the homeserver itself accepts, and this says whether it has
      // handed its accounts to somebody else entirely.
      void window.moho
        .rpc<{ delegated: boolean; qr?: boolean; issuer?: string }>('matrixAuthMetadata', { useTor, homeserverUrl: url })
        .then((a) => {
          setDelegated(!!a.delegated)
          setQrOffered(!!a.qr)
          setSignUpSite(a.delegated && a.issuer && /^https:\/\//.test(a.issuer) ? a.issuer : '')
        })
        .catch(() => {
          setDelegated(false)
          setSignUpSite('')
        })
      void window.moho
        .rpc<{ open: boolean; needsToken: boolean; wants: string[] }>('matrixRegistrationFlows', { useTor,
          homeserverUrl: url
        })
        .then((a) => setRegistration(a))
        // Same reasoning as the flows above: nothing known is not the same as
        // nothing offered, so the button stays live and fails honestly.
        .catch(() => setRegistration(null))
    }, 600)
    return () => clearTimeout(timer)
  }, [homeserverUrl, useTor])

  // The code the daemon got, while one is outstanding. Cleared when the
  // sign-in ends either way, so a stale code cannot sit on screen looking
  // like it is still worth typing.
  useEffect(() => {
    const off = window.moho.onEvent((e) => {
      if (e.event === 'matrixDeviceCode') {
        const d = e.data as { userCode?: string; verificationUri?: string }
        if (d.userCode) setDeviceCode({ userCode: d.userCode, uri: d.verificationUri || '' })
      }
      if (e.event === 'matrixQrCode') {
        const d = e.data as { loginId: string; qrPath: string }
        setQr({ loginId: d.loginId, path: d.qrPath, wantsDigits: false })
        setDigits('')
      }
      if (e.event === 'matrixQrCheckCode') {
        const d = e.data as { loginId: string }
        setQr((q) => (q && q.loginId === d.loginId ? { ...q, wantsDigits: true } : q))
      }
      if (e.event === 'matrixLoginResult') {
        setDeviceCode(null)
        setQr(null)
      }
    })
    return off
  }, [])

  const takesPassword = !flows || flows.includes('m.login.password')
  const takesSso = !flows || flows.some((f) => f === 'm.login.sso' || f === 'm.login.cas')

  return (
    <div className="add-form">
      <TorSwitch service="matrix" on={useTor} onChange={setUseTor} />
      <label className="field">
        <span className="small muted">Homeserver</span>
        <input
          className="text-field"
          placeholder="matrix.org"
          value={homeserverUrl}
          onChange={(e) => setHomeserverUrl(e.target.value)}
        />
      </label>
      {/* Said here because the two ways this goes wrong both look like a
          wrong password. The daemon asks the server where its client API is,
          so the domain from your address is usually the right answer even
          when the API lives elsewhere - and :8448 never is, because that is
          the port servers talk to each other on. */}
      <p className="small muted">
        The domain from your Matrix address is usually right — moho asks the server where its
        client API actually lives. Not the :8448 port, which is for server-to-server traffic.
      </p>
      {/* Drawn only where it can be completed. A server that offers no
          password login is not one somebody should be typing a password at:
          the attempt would come back refused, and a refusal here is
          indistinguishable from having got the password wrong. */}
      {takesPassword && (
        <div className="field-row">
          <label className="field">
            <span className="small muted">Username</span>
            <input
              className="text-field"
              // Just the localpart. nobilis sends this as an m.id.user identifier,
              // which the homeserver resolves against itself, and the login
              // response hands back the full MXID - so there's nothing for the
              // user to type twice.
              placeholder="you"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="small muted">Password</span>
            <input
              className="text-field"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        </div>
      )}
      {!takesPassword && (
        <p className="small muted">
          This homeserver signs people in through its own page rather than with a password
          here.
        </p>
      )}
      {/* Only where the homeserver's own registration flow asks for one. A
          private server hands these out instead of opening the door to
          everybody, and without this field the only way in was the server's
          own sign-up page - which a private server often does not publish
          either. Not a password field: it is typed off a note somebody was
          given, usually badly, and hiding it hides the typo. */}
      {registration?.needsToken && (
        <label className="field">
          <span className="small muted">Invitation token (to make a new account)</span>
          <input
            className="text-field"
            value={registrationToken}
            onChange={(e) => setRegistrationToken(e.target.value)}
          />
        </label>
      )}
      {/* A server that hands its accounts to an account service is closed to
          the registration API and open on that service's site - matrix.org
          is. Said as "not accepting new accounts", a new user's first look at
          Matrix told them sign-up was impossible. */}
      {signUpSite ? (
        <p className="small muted">
          This server signs people up on its own website, {safeUrlHost(signUpSite)}. Make the
          account there, then come back and use Sign in with a code.
        </p>
      ) : (
        registration?.open === false && (
          <p className="small muted">This homeserver is not accepting new accounts.</p>
        )
      )}
      {/* While a code sign-in is waiting. The code is the whole of what
          somebody needs, so it is the largest thing here and selectable -
          reading six characters off a screen and typing them into a phone is
          the actual task, and a code that cannot be copied makes it worse. */}
      {deviceCode && (
        <div className="device-code">
          <p className="small">
            Open <span className="device-code-uri">{deviceCode.uri}</span> and enter this code.
            Nothing is signed in until you approve it there.
          </p>
          <code className="device-code-code">{deviceCode.userCode}</code>
          <button
            type="button"
            className="button subtle small"
            onClick={() => {
              void window.moho
                .copyText(deviceCode.userCode)
                .then(() => store.toast('info', 'Code copied'))
                .catch(() => store.toast('info', deviceCode.userCode))
            }}
          >
            Copy the code
          </button>
        </div>
      )}

      {/* While a QR sign-in is under way. The code is for the phone to
          read; after it has, the phone shows two digits, and typing them here
          is what proves the phone and this screen are talking to each other
          rather than to somebody who copied the code. */}
      {qr && (
        <div className="device-code">
          {!qr.wantsDigits ? (
            <>
              <p className="small">
                On your phone, open Element X and go to Settings → Link new device → Desktop
                computer, then scan this code.
              </p>
              <img className="qr-image" src={resolveMediaUrl(qr.path)} alt="Matrix sign-in QR code" />
            </>
          ) : (
            <>
              <p className="small">Your phone now shows two digits. Enter them here.</p>
              <div className="field-row">
                <input
                  id="matrix-qr-digits"
                  className="text-field qr-digits"
                  inputMode="numeric"
                  maxLength={2}
                  autoFocus
                  value={digits}
                  onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 2))}
                />
                <button
                  type="button"
                  className="button"
                  disabled={digits.length !== 2}
                  onClick={() =>
                    void window.moho
                      .rpc('confirmMatrixQrCode', { loginId: qr.loginId, code: Number(digits) })
                      .then(() => setQr((q) => (q ? { ...q, wantsDigits: false, path: '' } : q)))
                      .catch((e: Error) => store.toast('error', e.message))
                  }
                >
                  Confirm
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="field-row">
        <button
          type="button"
          className="button"
          hidden={!takesPassword}
          disabled={!userId || !password || asking}
          onClick={() =>
            void window.moho
              .rpc('addMatrixAccount', { useTor,
                homeserverUrl,
                // Tolerate a pasted full MXID as well as a bare username:
                // strip the leading @ and anything from the first ':' onward.
                userId: userId.replace(/^@/, '').split(':')[0],
                password
              })
              .then(() => store.setMatrixLoginStatus('Logging in…'))
              .catch((e: Error) => store.toast('error', e.message))
          }
        >
          Log in
        </button>
        {/* The other way in, and for many homeservers the only way: the
            server's own web login in a browser, coming back with a one-time
            token. Needs no username or password here because the point is
            that somebody else asks for them. */}
        {/* A homeserver that keeps its accounts with an OAuth provider can
            sign somebody in without a password ever being typed here: this
            asks for a short code, and the approval happens on a page they are
            already signed in to. Offered only where the provider actually
            advertises the device grant - saying it and then failing would be
            worse than not offering it. */}
        <button
          type="button"
          className="button subtle"
          hidden={!delegated}
          disabled={!homeserverUrl || asking || !!deviceCode}
          title="Approve this sign-in from a browser instead of typing a password"
          onClick={() =>
            void window.moho
              .rpc('addMatrixAccountDeviceCode', { useTor, homeserverUrl })
              .then(() => store.setMatrixLoginStatus('Asking for a code…'))
              .catch((e: Error) => store.toast('error', e.message))
          }
        >
          Sign in with a code
        </button>
        {/* Offered only where the homeserver says it keeps the mailboxes this
            needs. moho shows the code; a phone that is already signed in
            scans it, approves, and hands over the account's keys - so the
            new session starts verified, with its history readable. */}
        <button
          type="button"
          className="button subtle"
          hidden={!delegated || !qrOffered}
          disabled={!homeserverUrl || asking || !!qr}
          title="Scan a code with Element X on your phone instead of typing a password"
          onClick={() =>
            void window.moho
              .rpc('addMatrixAccountQr', { useTor, homeserverUrl })
              .then(() => store.setMatrixLoginStatus('Making a code…'))
              .catch((e: Error) => store.toast('error', e.message))
          }
        >
          Sign in with a QR code
        </button>
        <button
          type="button"
          className="button subtle"
          hidden={!takesSso}
          disabled={!homeserverUrl || asking}
          onClick={() =>
            void window.moho
              .rpc('addMatrixAccountSso', { useTor, homeserverUrl })
              .then(() => store.setMatrixLoginStatus('Opening your browser…'))
              .catch((e: Error) => store.toast('error', e.message))
          }
        >
          Sign in with SSO
        </button>
        {/* For somebody who has no account at all. Registration is
            user-interactive auth, so what this can complete is the flow with
            no stages - which is what an open homeserver asks for. Where the
            server wants a captcha, an email or its terms agreed to, the
            daemon says which and says to sign up on the server's own page,
            because those need a person somewhere this window is not. */}
        {signUpSite ? (
          <button
            type="button"
            className="button subtle"
            title={`Opens ${signUpSite} in your browser`}
            onClick={() => void window.moho.openExternal(signUpSite)}
          >
            Create account <Icon name="open_in_new" size={14} />
          </button>
        ) : (
        <button
          type="button"
          className="button subtle"
          disabled={
            !homeserverUrl ||
            !userId ||
            !password ||
            registration?.open === false ||
            (!!registration?.needsToken && !registrationToken.trim())
          }
          title={
            registration?.open === false
              ? 'This homeserver is not accepting new accounts'
              : registration?.needsToken
                ? 'This homeserver needs an invitation token'
                : 'Make a new account on this homeserver'
          }
          onClick={() =>
            void window.moho
              .rpc('registerMatrixAccount', { useTor,
                homeserverUrl,
                username: userId.replace(/^@/, '').split(':')[0],
                password,
                registrationToken: registrationToken.trim()
              })
              .then(() => store.setMatrixLoginStatus('Making the account…'))
              .catch((e: Error) => store.toast('error', e.message))
          }
        >
          Create account
        </button>
        )}
      </div>
      {status && <p className="small muted">{status}</p>}
      <p className="small muted">
        New sessions start unverified. Once logged in, verify this device from another signed-in
        session so encrypted history decrypts.
      </p>
    </div>
  )
}

function RocketChatForm({ onDone }: { onDone: () => void }): JSX.Element {
  const store = useStore()
  const [serverUrl, setServerUrl] = useState('')
  const [mode, setMode] = useState<'password' | 'pat' | 'sso'>('password')
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [needsTotp, setNeedsTotp] = useState(false)
  const [patUserId, setPatUserId] = useState('')
  const [patToken, setPatToken] = useState('')
  const [e2eePassphrase, setE2eePassphrase] = useState('')
  const [useTor, setUseTor] = useState(false)
  const [busy, setBusy] = useState(false)
  const [discovered, setDiscovered] = useState<{
    site_name?: string
    version?: { raw?: string }
    e2ee_enabled?: boolean
    sso_providers?: { id: string; name: string; kind: string }[]
  } | null>(null)

  const discover = async (): Promise<void> => {
    if (!serverUrl.trim()) return
    setBusy(true)
    try {
      const res = await window.moho.rpc<typeof discovered>('rocketchatDiscover', {
        serverUrl: serverUrl.trim(),
        useTor
      })
      setDiscovered(res)
    } catch (e) {
      store.toast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  const submitPassword = async (): Promise<void> => {
    if (!serverUrl.trim() || !user.trim() || !password) return
    setBusy(true)
    try {
      const res = await window.moho.rpc<{ ok?: boolean; totpRequired?: boolean; method?: string }>(
        'addRocketChatAccount',
        {
          serverUrl: serverUrl.trim(),
          user: user.trim(),
          password,
          code: totpCode.trim() || undefined,
          e2eePassphrase: e2eePassphrase.trim() || undefined,
          useTor
        }
      )
      if (res.totpRequired) {
        setNeedsTotp(true)
        store.toast('info', `Enter your ${res.method || '2FA'} verification code to complete sign-in.`)
      } else {
        store.toast('info', 'Rocket.Chat account added.')
        onDone()
      }
    } catch (e) {
      store.toast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  const submitPat = async (): Promise<void> => {
    if (!serverUrl.trim() || !patUserId.trim() || !patToken.trim()) return
    setBusy(true)
    try {
      await window.moho.rpc('addRocketChatAccountToken', {
        serverUrl: serverUrl.trim(),
        userId: patUserId.trim(),
        authToken: patToken.trim(),
        e2eePassphrase: e2eePassphrase.trim() || undefined,
        useTor
      })
      store.toast('info', 'Rocket.Chat account added.')
      onDone()
    } catch (e) {
      store.toast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  const launchSso = async (): Promise<void> => {
    if (!serverUrl.trim()) return
    setBusy(true)
    try {
      const res = await window.moho.rocketchatSsoLogin(serverUrl.trim(), { useTor })
      if (!res.ok) {
        store.toast('error', res.error || 'Rocket.Chat SSO sign-in failed')
      } else {
        store.toast('info', 'Rocket.Chat SSO account added.')
        onDone()
      }
    } catch (e) {
      store.toast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="form-stack">
      <p className="small muted">
        Connect to any self-hosted or cloud Rocket.Chat workspace. Credentials and optional E2EE passphrases are stored
        locally in 0600 storage and never logged.
      </p>
      <TorSwitch service="rocketchat" on={useTor} onChange={setUseTor} />
      <label className="field-label">
        <span className="small muted">Server URL</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            placeholder="https://open.rocket.chat"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            disabled={busy}
          />
          <button type="button" className="button subtle" onClick={() => void discover()} disabled={busy || !serverUrl.trim()}>
            Check server
          </button>
        </div>
      </label>
      {discovered && (
        <p className="small muted">
          Connected to <strong>{discovered.site_name || 'Rocket.Chat'}</strong>
          {discovered.version?.raw ? ` v${discovered.version.raw}` : ''}
          {discovered.e2ee_enabled ? ' · E2EE enabled' : ''}
          {discovered.sso_providers?.length
            ? ` · SSO: ${discovered.sso_providers.map((p) => p.name).join(', ')}`
            : ''}
        </p>
      )}
      <div className="segmented-row" style={{ display: 'flex', gap: 6 }}>
        <button type="button" className={classes('button', mode === 'password' ? 'primary' : 'subtle')} onClick={() => setMode('password')}>
          Password + 2FA
        </button>
        <button type="button" className={classes('button', mode === 'pat' ? 'primary' : 'subtle')} onClick={() => setMode('pat')}>
          Personal Access Token
        </button>
        <button type="button" className={classes('button', mode === 'sso' ? 'primary' : 'subtle')} onClick={() => setMode('sso')}>
          SSO / OAuth / SAML
        </button>
      </div>

      {mode === 'password' && (
        <>
          <label className="field-label">
            <span className="small muted">Username or email</span>
            <input type="text" value={user} onChange={(e) => setUser(e.target.value)} disabled={busy} />
          </label>
          <label className="field-label">
            <span className="small muted">Password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
          </label>
          {needsTotp && (
            <label className="field-label">
              <span className="small muted">2FA / TOTP / Email code</span>
              <input type="text" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} disabled={busy} />
            </label>
          )}
          <label className="field-label">
            <span className="small muted">E2EE passphrase (optional, for encrypted rooms)</span>
            <input
              type="password"
              value={e2eePassphrase}
              onChange={(e) => setE2eePassphrase(e.target.value)}
              disabled={busy}
            />
          </label>
          <div className="form-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void submitPassword()}
              disabled={busy || !serverUrl.trim() || !user.trim() || !password}
            >
              Sign in
            </button>
          </div>
        </>
      )}

      {mode === 'pat' && (
        <>
          <label className="field-label">
            <span className="small muted">User ID (X-User-Id)</span>
            <input type="text" value={patUserId} onChange={(e) => setPatUserId(e.target.value)} disabled={busy} />
          </label>
          <label className="field-label">
            <span className="small muted">Auth Token (X-Auth-Token)</span>
            <input type="password" value={patToken} onChange={(e) => setPatToken(e.target.value)} disabled={busy} />
          </label>
          <label className="field-label">
            <span className="small muted">E2EE passphrase (optional)</span>
            <input
              type="password"
              value={e2eePassphrase}
              onChange={(e) => setE2eePassphrase(e.target.value)}
              disabled={busy}
            />
          </label>
          <div className="form-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void submitPat()}
              disabled={busy || !serverUrl.trim() || !patUserId.trim() || !patToken.trim()}
            >
              Connect with token
            </button>
          </div>
        </>
      )}

      {mode === 'sso' && (
        <>
          <p className="small muted">
            Opens an isolated, memory-only browser window to your Rocket.Chat server&apos;s OAuth, SAML, OIDC, or LDAP
            login page and captures the session token automatically.
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void launchSso()}
              disabled={busy || !serverUrl.trim()}
            >
              Open SSO sign-in window
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/** Host of a server-supplied URL, or the raw text if it cannot be parsed (C2). */
function safeUrlHost(raw: string): string {
  try {
    return new URL(raw).host || raw
  } catch {
    return raw
  }
}
