import { useEffect, useMemo, useRef, useState } from 'react'
import { ACCENTS } from '../../lib/appearance'
import { ConfirmButton } from '../ConfirmButton'
import { Switch } from '../Switch'
import {
  ChoiceSetting,
  DirectorySetting,
  SavedMark,
  SettingsSection,
  DropdownSetting,
  SelectionSetting,
  StringSetting,
  ToggleSetting,
  useSavedFlash
} from './controls'
import { useChat, usePref, useStore } from '../../state/hooks'
import { Icon, ServiceMark } from '../Icon'
import { acceleratorLabel, acceleratorOf } from '../../lib/accelerator'
import { AccountsPanel } from '../AccountsPanel'
import { DownloadsPanel } from '../DownloadsPanel'
import { humanBytes, serviceIcon, classes } from '../../lib/util'
import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES, validTemplate } from '../../lib/searchengines'
import { TunnelAllSwitch, useNetSettings } from './Tunnel'
import { DebugSettings } from './DebugSettings'
import { FilterSettings } from './FilterSettings'
import { hotkeyRefusal } from '../../../../shared/hotkey'
import { ROUTE_KEPT } from '../../../../shared/routing'
import type { Account, DccPrefs } from '../../../../shared/wire'

/**
 * The words that count on every account.
 *
 * Not a `StringSetting`, which writes to this window's own preferences: a
 * highlight is decided in the daemon, where it becomes the flag the mentions
 * inbox reads and the notification that reaches a phone. So this reads and
 * writes the daemon's own list, and looks exactly like the settings either
 * side of it.
 */
function GlobalHighlightKeywords(): JSX.Element {
  const store = useStore()
  const [words, setWords] = useState('')
  const [saved, setSaved] = useState('')
  const [flashed, flash] = useSavedFlash()

  useEffect(() => {
    void window.moho
      .rpc<{ global: string[] }>('getHighlightKeywords')
      .then((answer) => {
        const text = (answer.global || []).join(', ')
        setWords(text)
        setSaved(text)
      })
      .catch(() => {
        /* An empty box is what somebody with no keywords sees anyway. */
      })
  }, [])

  const commit = (): void => {
    if (words === saved) return
    void window.moho
      .rpc<{ global: string[] }>('setHighlightKeywords', { keywords: words.split(',') })
      // The daemon tidies the list - blanks out, repeats out - so what it
      // says it kept is what the box should show.
      .then((answer) => {
        const text = (answer.global || []).join(', ')
        setWords(text)
        setSaved(text)
        flash()
      })
      .catch((e: Error) => store.toast('error', e.message))
  }

  return (
    <div className="setting-row">
      <div className="setting-text">
        <div>Words</div>
        <div className="small muted">
          Separated by commas. Whole words only, and case does not matter. They apply to messages
          that arrive after you add them.
        </div>
      </div>
      <SavedMark shown={flashed} />
      <input
        className="text-field setting-input"
        value={words}
        placeholder="a project, a surname, a name you also answer to"
        onChange={(e) => setWords(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </div>
  )
}

/**
 * Structured by service, so adding a protocol later means adding a rail entry
 * and its own panel rather than redesigning this file - a left-hand list of
 * categories swapping a content pane on the right, sized for a handful of
 * protocols rather than dozens of categories (hence no search).
 */
/**
 * The rail, and what each entry needs in order to be worth showing.
 *
 * `service` names the protocol an entry is about; an entry with one appears
 * only while there is an account on it. Somebody with no IRC account has no
 * use for a page of IRC settings, and a rail of pages that cannot apply to
 * anything is how a settings pane stops being readable.
 *
 * General, Tor and About carry no `service` and are always there. Tor stays
 * even with no account using it: it is how somebody arranges to reach a
 * network they cannot otherwise get to, so needing an account first would be
 * the wrong way round.
 *
 * Discord and Slack used to sit here marked "soon", which stopped being true
 * for Discord some thousands of lines ago - it has a backend, it just has no
 * settings of its own yet. An entry that exists only to say a thing that is
 * not so is worse than no entry, and this rule would have hidden them both
 * regardless.
 */
const CATEGORIES: { id: string; label: string; group: string; icon?: string; service?: Account['service'] }[] = [
  // Personal: the two things that are about you rather than about the app.
  { id: 'accounts', label: 'Accounts', group: 'Personal', icon: 'manage_accounts' },
  { id: 'downloads', label: 'Downloads', group: 'Personal', icon: 'download' },
  // The app itself.
  { id: 'general', label: 'General', group: 'App', icon: 'tune' },
  { id: 'appearance', label: 'Appearance', group: 'App', icon: 'palette' },
  { id: 'notifications', label: 'Notifications', group: 'App', icon: 'notifications' },
  { id: 'filters', label: 'Message filters', group: 'App', icon: 'filter_alt' },
  { id: 'keybinds', label: 'Keybinds', group: 'App', icon: 'keyboard' },
  // One page per network, each only while there is an account on it.
  { id: 'irc', label: 'IRC', group: 'Networks', service: 'irc' },
  { id: 'sneedchat', label: 'Sneedchat', group: 'Networks', service: 'sneedchat' },
  { id: 'tor', label: 'Tor', group: 'Networks', icon: 'vpn_lock' },
  { id: 'discord', label: 'Discord', group: 'Networks', service: 'discord' },
  { id: 'matrix', label: 'Matrix', group: 'Networks', service: 'matrix' },
  { id: 'kick', label: 'Kick', group: 'Networks', service: 'kick' },
  { id: 'twitch', label: 'Twitch', group: 'Networks', service: 'twitch' },
  { id: 'telegram', label: 'Telegram', group: 'Networks', service: 'telegram' },
  { id: 'stoat', label: 'Stoat', group: 'Networks', service: 'stoat' },
  { id: 'fluxer', label: 'Fluxer', group: 'Networks', service: 'fluxer' },
  { id: 'slack', label: 'Slack', group: 'Networks', service: 'slack' },
  { id: 'debug', label: 'Debug', group: 'About', icon: 'bug_report' },
  { id: 'about', label: 'About', group: 'About', icon: 'info' }
]

/**
 * Where files go on the services that cannot carry them.
 *
 * Neither IRC nor Sneedchat has any idea of an attachment, so sharing a file
 * on either means putting it somewhere and sending the link - which is what
 * people do by hand there anyway. This choice reaches both; it used to reach
 * IRC alone, while a Sneedchat send went to postimg.cc whatever was picked
 * here, and so refused every video. The list comes from
 * the daemon rather than being spelled out here, since the daemon is what
 * performs the upload and a client drawing the menu should not hold a second,
 * separately-maintained copy of the answer.
 */
/**
 * Which host a service sends a file to, for one kind of file.
 *
 * Split two ways because one answer never fitted. By kind, because the hosts
 * differ in what they will take at all - postimg.cc is images-only, so a
 * single choice meant either giving up its click-through page for pictures
 * or having video refused outright. And by service, because the right answer
 * genuinely differs: postimg is the convention on Sneedchat and means nothing
 * on IRC.
 *
 * Only hosts that will accept this kind are offered. Listing one that would
 * refuse the file is how somebody ends up picking it and finding out later.
 */
function UploadHostSetting({
  service,
  kind
}: {
  service: 'irc' | 'sneedchat'
  kind: 'images' | 'media'
}): JSX.Element {
  // The old single setting, kept as the starting point so nobody who chose a
  // host before this was split has to choose it again. Not for media on a
  // host that cannot take any: that would carry a broken choice forward.
  const [legacy] = usePref<string>('uploads.host', '')
  // Carried forward only where it can be honoured: postimg takes images and
  // nothing else, so it is never the answer for media.
  const legacyUsable = legacy === 'postimg' ? kind === 'images' : !!legacy
  // Sneedchat hosts files itself and takes any kind, so that is its default;
  // the old single setting never knew about it and does not override it.
  const fallback =
    service === 'sneedchat' ? 'native' : legacyUsable ? legacy : 'catbox'

  const [host, setHost] = usePref<string>(`uploads.${service}.${kind}`, fallback)
  const [hosts, setHosts] = useState<UploadHost[]>([])

  useEffect(() => {
    void window.moho
      .rpc<UploadHost[]>('listUploadHosts')
      .then(setHosts)
      // An older daemon has no such method; the stored choice still applies.
      .catch(() => setHosts([]))
  }, [])

  // Only what will take this kind of file, and only what this service can
  // use: the daemon says which hosts a service is kept from (imgur, whose
  // links Sneedchat does not show as pictures).
  const usable = hosts.filter((h) => (kind === 'images' || !h.imagesOnly) && !h.notFor?.includes(service))

  return (
    <ChoiceSetting
      label={kind === 'images' ? 'Upload images to' : 'Upload other files to'}
      description={
        kind === 'images'
          ? service === 'sneedchat'
            ? "Pictures are stored by the chat itself and shown as tiles. Choose another host to post a link instead - postimg.cc refuses avif, for instance, and such a picture goes to the host below."
            : 'Pictures sent here are uploaded anonymously and the link is posted. A picture this host will not take - postimg.cc refuses avif, for instance - goes to the one below instead.'
          : 'Everything that is not a picture - video, archives, documents. Hosts that only take images are not offered.'
      }
      value={host}
      options={
        usable.length ? usable.map((h) => ({ label: h.label, value: h.id })) : [{ label: host, value: host }]
      }
      onChange={setHost}
    />
  )
}

/** What listUploadHosts reports about somewhere a file can go. */
interface UploadHost {
  id: string
  label: string
  imagesOnly: boolean
  /** Services this host is not offered to. */
  notFor?: string[]
}

/** The page for one category of settings. Accounts and Downloads are whole pages of their own, shown in the same frame. */
function Page({ id }: { id: string }): JSX.Element | null {
  switch (id) {
    case 'general':
      return <GeneralSettings />
    case 'appearance':
      return <AppearanceSettings />
    case 'notifications':
      return <NotificationSettings />
    case 'keybinds':
      return <KeybindSettings />
    case 'filters':
      return <FilterSettings />
    case 'irc':
      return <IrcSettings />
    case 'sneedchat':
      return <SneedchatSettings />
    case 'tor':
      return <TorSettings />
    case 'matrix':
      return (
        <>
          <MatrixSettings />
          <MatrixReceiptSettings />
        </>
      )
    case 'discord':
      return <DiscordSettings />
    case 'kick':
      return <KickSettings />
    case 'twitch':
      return <TwitchSettings />
    case 'telegram':
      return <TelegramSettings />
    case 'stoat':
      return <StoatSettings />
    case 'fluxer':
      return <FluxerSettings />
    case 'slack':
      return <SlackPage />
    case 'debug':
      return <DebugSettings />
    case 'about':
      return <AboutSettings />
    default:
      return null
  }
}

/**
 * Settings, with Accounts and Downloads as pages of it rather than as separate
 * things behind a menu: one place to go, one click from the rail's cog.
 *
 * `page` is which of the three the window is showing (accounts and downloads
 * have their own panel names, which other parts of the app open directly); the
 * rest are pages within 'settings'.
 */
export function SettingsPanel({ page = 'settings' }: { page?: 'settings' | 'accounts' | 'downloads' }): JSX.Element {
  const store = useStore()
  const [selected, setSelected] = useState('general')
  const [query, setQuery] = useState('')
  const accounts = useChat((s) => s.accounts)
  const content = useRef<HTMLDivElement>(null)

  const shown = useMemo(() => {
    const have = new Set(accounts.map((a) => a.service))
    return CATEGORIES.filter((c) => !c.service || have.has(c.service))
  }, [accounts])

  // Removing the last account of a protocol takes its page away while
  // somebody may be reading it. Falling back rather than showing an empty
  // pane, because a rail with nothing selected looks broken.
  useEffect(() => {
    if (!shown.some((c) => c.id === selected)) setSelected('general')
  }, [shown, selected])

  const current = page === 'settings' ? selected : page
  const q = query.trim().toLowerCase()
  // Searching looks across every page that is made of settings, which it does
  // by showing them all and hiding the rows that do not match.
  const searching = q !== '' && page === 'settings'
  const searchable = shown.filter((c) => c.id !== 'accounts' && c.id !== 'downloads')

  useEffect(() => {
    const root = content.current
    if (!root) return
    const rows = root.querySelectorAll<HTMLElement>('.setting-row, .switch-row')
    for (const row of rows) row.hidden = searching && !(row.textContent ?? '').toLowerCase().includes(q)
    for (const section of root.querySelectorAll<HTMLElement>('.settings-section')) {
      const title = section.querySelector('.settings-section-title')?.textContent?.toLowerCase() ?? ''
      const any = [...section.querySelectorAll<HTMLElement>('.setting-row, .switch-row')].some((r) => !r.hidden)
      section.hidden = searching && !any && !title.includes(q)
    }
    for (const group of root.querySelectorAll<HTMLElement>('[data-settings-page]')) {
      group.hidden = searching && ![...group.querySelectorAll<HTMLElement>('.settings-section')].some((s) => !s.hidden)
    }
  })

  const go = (id: string): void => {
    setQuery('')
    if (id === 'accounts' || id === 'downloads') {
      store.setActivePanel(id)
      return
    }
    setSelected(id)
    store.setActivePanel('settings')
  }

  const groups = [...new Set(shown.map((c) => c.group))]

  return (
    <div className="settings">
      <div className="settings-rail">
        <label className="settings-search">
          <Icon name="search" size={16} />
          <input
            className="settings-search-input"
            placeholder="Search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (page !== 'settings') store.setActivePanel('settings')
            }}
          />
          {query && (
            <button type="button" className="icon-button" title="Clear" onClick={() => setQuery('')}>
              <Icon name="close" size={14} />
            </button>
          )}
        </label>
        {groups.map((group) => (
          <div key={group} className={`settings-rail-group${group === 'About' ? ' apart' : ''}`}>
            {group !== 'About' && <div className="settings-rail-heading small muted">{group}</div>}
            {shown
              .filter((c) => c.group === group)
              .map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`settings-rail-item${!searching && current === c.id ? ' active' : ''}`}
                  onClick={() => go(c.id)}
                >
                  {/* A network's page wears the network's own mark; the rest a glyph. */}
                  <span className="settings-rail-icon">
                    {c.service ? <ServiceMark icon={serviceIcon(c.service)} size={16} /> : <Icon name={c.icon ?? 'settings'} size={18} />}
                  </span>
                  {c.label}
                </button>
              ))}
          </div>
        ))}
      </div>

      <div className="divider-v" />

      <div
        ref={content}
        className={`settings-content${page !== 'settings' ? ' bare' : ''}`}
      >
        {page === 'accounts' && <AccountsPanel />}
        {page === 'downloads' && <DownloadsPanel />}
        {page === 'settings' &&
          (searching ? (
            <>
              {searchable.map((c) => (
                <div key={c.id} data-settings-page={c.id}>
                  <h3 className="settings-page-title">{c.label}</h3>
                  <Page id={c.id} />
                </div>
              ))}
              <NoMatches />
            </>
          ) : (
            // Keyed, so going to another page is that page arriving.
            <div key={selected} data-page={selected}>
              <h2 className="page-title settings-title">{shown.find((c) => c.id === selected)?.label}</h2>
              <Page id={selected} />
            </div>
          ))}
      </div>
    </div>
  )
}

/** Said only when the search found nothing: every page is hidden and the pane would be blank. */
function NoMatches(): JSX.Element {
  return <p className="settings-no-matches small muted">Nothing here matches.</p>
}

/**
 * Which microphone and speakers voice uses.
 *
 * These are the daemon's rather than this window's: it holds the connection
 * and does the encoding, so it is the only place that can act on the choice,
 * and a second window has to show the same answer.
 */
function VoiceSettings(): JSX.Element {
  const store = useStore()
  const devices = useChat((s) => s.audioDevices)
  const voice = useChat((s) => s.voicePrefs)

  useEffect(() => {
    void store.refreshAudioDevices()
    void store.refreshVoicePrefs()
  }, [store])

  const listFor = (kind: 'input' | 'output'): { label: string; value: string }[] => [
    // Following the system default is the right behaviour for anyone who has
    // not chosen, and has to stay reachable after they have.
    { label: 'System default', value: '' },
    ...devices
      .filter((d) => d.kind === kind)
      .map((d) => ({ label: d.isDefault ? `${d.name} (default)` : d.name, value: d.id }))
  ]

  const none = devices.length === 0

  return (
    <SettingsSection
      title="Voice"
      description={
        none
          ? "No sound devices were found. Voice needs a running sound server; everything else works without one."
          : 'Used for voice calls. A change takes effect on a call already in progress. Muting is on the status plaque at the foot of the channel list, and the call\'s volume on the call itself, where both stay reachable during one.'
      }
    >
      <ChoiceSetting
        label="Microphone"
        description="Monitor devices are deliberately not offered: they play back what you are already hearing, which would send the call back into itself."
        value={voice.input ?? ''}
        options={listFor('input')}
        onChange={(id) => void store.setVoiceDevice('input', id)}
        disabled={none}
      />
      <ChoiceSetting
        label="Output"
        value={voice.output ?? ''}
        options={listFor('output')}
        onChange={(id) => void store.setVoiceDevice('output', id)}
        disabled={none}
      />
      {/* What a Discord call's microphone goes through before it is sent -
          the processing a Matrix call gets from the browser. The call's
          volume is on the call itself, not here. */}
      <div className="setting-row">
        <div className="setting-text">
          <div>Echo cancellation</div>
          <div className="small muted">
            Takes what your speakers play back out of your microphone, so a call on speakers is not
            sent back into itself. Off only makes sense with headphones.
          </div>
        </div>
        <Switch
          checked={voice.echoCancellation ?? true}
          label="Echo cancellation"
          onChange={(on) => void store.setVoiceProcessing({ echoCancellation: on })}
        />
      </div>
      <div className="setting-row">
        <div className="setting-text">
          <div>Noise suppression</div>
          <div className="small muted">Takes steady background noise - a fan, a hum - out of your microphone.</div>
        </div>
        <Switch
          checked={voice.noiseSuppression ?? true}
          label="Noise suppression"
          onChange={(on) => void store.setVoiceProcessing({ noiseSuppression: on })}
        />
      </div>
    </SettingsSection>
  )
}

/**
 * Cross-protocol preferences - these apply to every buffer regardless of
 * backend, unlike the per-protocol message filters.
 */
/** What each group of stored things is, as Settings describes it. */
const STORAGE_GROUPS: { id: string; label: string; description: string; confirm?: string }[] = [
  {
    id: 'history',
    label: 'Chat history',
    description:
      'Messages kept on this computer. Discord, Matrix and IRC networks with history send theirs again as you scroll back; Kick and Sneedchat history is gone for good.',
    confirm: 'Delete every stored message?'
  },
  {
    id: 'media',
    label: 'Pictures and video',
    description: 'Attachments, thumbnails and Matrix media. Fetched again when you look at them.'
  },
  {
    id: 'avatars',
    label: 'Avatars and server icons',
    description: 'Sneedchat avatars and Discord server icons. Fetched again as they are shown.'
  },
  {
    id: 'emotes',
    label: 'Emotes, stickers and sounds',
    description: "Kick's emotes, Discord's animated stickers and soundboard sounds."
  },
  {
    id: 'web',
    label: 'Web cache',
    description: "Pictures and emoji the window loads straight from Discord's and Kick's servers."
  }
]

/**
 * How much moho keeps on disk, and a way to empty each part of it.
 *
 * Everything but chat history is a cache: held to a size and to thirty days by
 * the daemon, and fetched again when it is next looked at, so clearing it
 * costs some downloading and nothing else. History is asked about first,
 * because for two of the five services it cannot come back.
 */
function StorageSettings(): JSX.Element {
  const store = useStore()
  const [sizes, setSizes] = useState<Record<string, number> | null>(null)
  const [busy, setBusy] = useState('')
  const [confirming, setConfirming] = useState('')

  const absorb = (groups: { id: string; bytes: number }[], web?: number): void =>
    setSizes((old) => ({
      ...(old ?? {}),
      ...Object.fromEntries(groups.map((g) => [g.id, g.bytes])),
      ...(web === undefined ? {} : { web })
    }))

  const refresh = (): void => {
    void Promise.all([
      window.moho.rpc<{ id: string; bytes: number }[]>('storageUsage').catch(() => []),
      window.moho.webCacheSize().catch(() => 0)
    ]).then(([groups, web]) => absorb(groups, web))
  }
  useEffect(refresh, [])

  const clear = (id: string): void => {
    setConfirming('')
    setBusy(id)
    const done =
      id === 'web'
        ? window.moho.clearWebCache().then((web) => absorb([], web))
        : window.moho.rpc<{ id: string; bytes: number }[]>('clearStorage', { group: id }).then((groups) => absorb(groups))
    void done
      .catch((e: Error) => store.toast('error', e.message))
      .finally(() => setBusy(''))
  }

  const total = sizes ? Object.values(sizes).reduce((sum, b) => sum + b, 0) : null

  return (
    <SettingsSection
      title="Storage"
      description={`${total === null ? 'Measuring…' : `${humanBytes(total)} in all.`} Caches are kept for thirty days at most and each has a size limit, so none of them grows without end.`}
    >
      {STORAGE_GROUPS.map((group) => (
        <div key={group.id} className="setting-row storage-row">
          <div className="setting-text">
            <div>
              {group.label}
              <span className="muted storage-size">{sizes?.[group.id] === undefined ? '…' : humanBytes(sizes[group.id])}</span>
            </div>
            <div className="small muted">{group.description}</div>
          </div>
          {confirming === group.id ? (
            <div className="storage-confirm">
              <span className="small">{group.confirm}</span>
              <button type="button" className="button danger" onClick={() => clear(group.id)}>
                Delete
              </button>
              <button type="button" className="button subtle" onClick={() => setConfirming('')}>
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="button subtle"
              disabled={busy !== '' || !sizes?.[group.id]}
              onClick={() => (group.confirm ? setConfirming(group.id) : clear(group.id))}
            >
              {busy === group.id ? 'Clearing…' : 'Clear'}
            </button>
          )}
        </div>
      ))}
    </SettingsSection>
  )
}

/** One key cap, or several for a combination. */
function Keys({ keys }: { keys: string[] }): JSX.Element {
  return (
    <span className="keys">
      {keys.map((k, i) => (
        <kbd key={i} className="key">
          {k}
        </kbd>
      ))}
    </span>
  )
}

/**
 * The global show/hide hotkey, recorded by pressing it rather than typed as an
 * Electron accelerator. Clicking starts listening; the first combination with
 * a modifier in it is taken, and Escape gives up.
 */
function HotkeyRecorder(): JSX.Element {
  const [value, setValue] = usePref<string>('hotkey.toggle', 'Control+Shift+M')
  const [recording, setRecording] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)

  useEffect(() => {
    setRefused(null)
    if (!recording) return
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        setRecording(false)
        return
      }
      const accelerator = acceleratorOf(e)
      if (!accelerator) return
      const why = hotkeyRefusal(accelerator)
      setRefused(why)
      if (why) return
      setValue(accelerator)
      setRecording(false)
    }
    // Captured, ahead of the app's own shortcuts: what is pressed now is the answer.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, setValue])

  return (
    <div className="setting-row">
      <div className="setting-text">
        <div>Show or hide moho</div>
        <div className="small muted">
          Works from any program. Wayland compositors do not let an ordinary app grab keys globally, so this only takes
          effect under X11; on Wayland, bind your compositor to focus moho instead.
        </div>
        {refused && (
          <div className="small warn-text" role="alert">
            {refused}.
          </div>
        )}
      </div>
      <button
        type="button"
        className={`button hotkey-recorder${recording ? ' recording' : ''}`}
        onClick={() => setRecording(!recording)}
        aria-label="Record a new hotkey"
      >
        {recording ? 'Press the keys…' : value ? <Keys keys={acceleratorLabel(value)} /> : 'Not set'}
      </button>
      {value && !recording && (
        <button type="button" className="button subtle small" onClick={() => setValue('')}>
          Clear
        </button>
      )}
    </div>
  )
}

/** Every shortcut the app has, by what it is for. The one that can be changed is at the end. */
const SHORTCUTS: { title: string; rows: { keys: string[]; what: string }[] }[] = [
  {
    title: 'Moving around',
    rows: [
      { keys: ['Ctrl', 'K'], what: 'Jump to a conversation: search across every account' },
      { keys: ['Alt', '↑ / ↓'], what: 'The previous or next conversation in the list' },
      { keys: ['Alt', 'Shift', '↑ / ↓'], what: 'The previous or next one with something unread' },
      { keys: ['Ctrl', ','], what: 'Open Settings' },
      { keys: ['Esc'], what: 'Mark this conversation read and go to the latest message' },
      { keys: ['Shift', 'Esc'], what: 'Mark every conversation on this server read' }
    ]
  },
  {
    title: 'Writing',
    rows: [
      { keys: ['Enter'], what: 'Send' },
      { keys: ['Shift', 'Enter'], what: 'A new line' },
      { keys: ['↑'], what: 'In an empty box, edit your last message' },
      { keys: ['Tab'], what: 'Complete the name being typed; again for the next one' },
      { keys: ['Ctrl', 'B / I / U'], what: 'Bold, italic or underline, where the service has it' },
      { keys: ['@'], what: 'Name somebody: arrows to choose, Tab or Enter to take it' },
      { keys: [':'], what: 'An emoji by name, such as :fire' },
      { keys: ['/'], what: 'A command, at the start of a message' },
      { keys: ['Esc'], what: 'Put a reply down, or close a list that is open' }
    ]
  },
  {
    title: 'Emoji picker and viewer',
    rows: [
      { keys: ['↑ ↓ ← →'], what: 'Walk the picker; Enter picks, and picks the top result while searching' },
      { keys: ['← / →'], what: 'The previous or next picture in the viewer' },
      { keys: ['+', '-', '0'], what: 'Zoom the viewer in, out, and back to fit' }
    ]
  }
]

/** Every shortcut, and the one that can be changed. */
function KeybindSettings(): JSX.Element {
  return (
    <>
      {SHORTCUTS.map((group) => (
        <SettingsSection key={group.title} title={group.title}>
          {group.rows.map((row) => (
            <div key={row.what} className="setting-row">
              <div className="setting-text">{row.what}</div>
              <Keys keys={row.keys} />
            </div>
          ))}
        </SettingsSection>
      ))}
      <SettingsSection title="Anywhere on your computer">
        <HotkeyRecorder />
      </SettingsSection>
    </>
  )
}

/**
 * What the app does to get your attention. Which conversations may is decided
 * where it always was - muting a channel or a server from its menu - and these
 * are about how, for the ones that may.
 */
function NotificationSettings(): JSX.Element {
  return (
    <>
      <SettingsSection
        title="Alerts"
        description="For a direct message, or a message that mentions you or matches one of your highlight words, in a conversation you have not muted."
      >
        <ToggleSetting
          settingKey="notifications.desktop"
          label="Desktop notifications"
          description="A notification from your desktop, with the sender's picture. Clicking it opens the conversation."
          defaultValue={true}
        />
        <ToggleSetting
          settingKey="notifications.sound"
          label="Play a sound"
          description="Use the system's own notification sound. Off, they arrive silently."
          defaultValue={true}
        />
        <DropdownSetting
          settingKey="notifications.content"
          label="What a notification shows"
          description="Notifications can be seen by anybody looking at the screen, and some desktops keep them in a history."
          defaultValue="all"
          options={[
            { value: 'all', label: 'Who it is from, and the message' },
            { value: 'name', label: 'Who it is from, not the message' },
            { value: 'none', label: 'Only that something arrived' }
          ]}
        />
      </SettingsSection>

      <SettingsSection title="When moho is not in front">
        <ToggleSetting
          settingKey="notifications.flash"
          label="Flash the taskbar"
          description="Ask for attention on the taskbar or dock until you come back to the window."
          defaultValue={true}
        />
        <ToggleSetting
          settingKey="notifications.badge"
          label="Show an unread badge"
          description="A dot and a count on the tray icon, and on the launcher where your desktop has one. Off, the tray is just the tray."
          defaultValue={true}
        />
      </SettingsSection>
    </>
  )
}

/** How things look and read: the layout, the size, the spacing, motion and the clock. */
function AppearanceSettings(): JSX.Element {
  const [zoom, setZoom] = usePref<number>('appearance.zoom', 1)
  const [accent, setAccent] = usePref<string>('appearance.accent', 'blue')
  const [theme] = usePref<string>('appearance.theme', 'dark')
  return (
    <>
      <SettingsSection title="Colours">
        <SelectionSetting
          settingKey="appearance.theme"
          label="Theme"
          description="Dark, light, or whichever the system is set to."
          defaultValue="dark"
          options={[
            { label: 'Dark', value: 'dark' },
            { label: 'Light', value: 'light' },
            { label: 'System', value: 'system' }
          ]}
        />
        <div className="setting-row">
          <div className="setting-text">
            <div className="setting-label">Accent</div>
            <div className="small muted">The colour of what is chosen, pressed and pointed at.</div>
          </div>
          <div className="accent-swatches" role="radiogroup" aria-label="Accent">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={accent === a.id}
                title={a.label}
                className={classes('accent-swatch', accent === a.id && 'active')}
                style={{ ['--swatch' as string]: theme === 'light' ? a.light : a.dark }}
                onClick={() => setAccent(a.id)}
              />
            ))}
          </div>
        </div>
      </SettingsSection>
      <SettingsSection title="Messages">
        <SelectionSetting
          settingKey="display.messageMode"
          label="Display style"
          description="Classic: a compact IRC-style log, one line per message. Comfy: grouped by author with an avatar and more breathing room. Bubbles: phone-messaging style, yours on the right in green and theirs on the left on the plain surface, with the time inside each bubble."
          defaultValue="comfy"
          options={[
            { label: 'Classic', value: 'classic' },
            { label: 'Comfy', value: 'comfy' },
            { label: 'Bubbles', value: 'bubbles' }
          ]}
        />
        <SelectionSetting
          settingKey="appearance.density"
          label="Spacing"
          description="Compact fits more messages on the screen by tightening the space between them."
          defaultValue="cozy"
          options={[
            { label: 'Cozy', value: 'cozy' },
            { label: 'Compact', value: 'compact' }
          ]}
        />
      </SettingsSection>

      <SettingsSection title="Size">
        <div className="setting-row">
          <div className="setting-text">
            <div>Zoom</div>
            <div className="small muted">How large everything is drawn, text and all. 100% is as designed.</div>
          </div>
          <input
            type="range"
            className="setting-range"
            min={0.8}
            max={1.6}
            step={0.05}
            value={zoom}
            aria-label="Zoom"
            onChange={(e) => setZoom(Number(e.target.value))}
          />
          <span className="small tabular setting-range-value">{Math.round(zoom * 100)}%</span>
          {zoom !== 1 && (
            <button type="button" className="button subtle small" onClick={() => setZoom(1)}>
              Reset
            </button>
          )}
        </div>
      </SettingsSection>

      <SettingsSection title="Time">
        <SelectionSetting
          settingKey="display.hourFormat"
          label="Clock"
          description="How the time beside a message is written. 'System' follows your computer's own setting."
          defaultValue="24"
          options={[
            { label: '24-hour', value: '24' },
            { label: '12-hour', value: '12' },
            { label: 'System', value: 'auto' }
          ]}
        />
        <ToggleSetting
          settingKey="display.relativeTimestamps"
          label="Relative timestamps"
          description='Show "8m ago" instead of a clock time, switching to "Yesterday at 5:27 PM" after 23h and a short date after 47h. Hovering always shows the full date either way.'
          defaultValue={false}
        />
      </SettingsSection>

      <SettingsSection title="Motion">
        <ToggleSetting
          settingKey="appearance.reduceMotion"
          label="Reduce motion"
          description="Nothing slides, fades or grows. Also on whenever your system asks for less motion."
          defaultValue={false}
        />
      </SettingsSection>
    </>
  )
}

/**
 * Which search engine "Search for…" uses on selected text. The search opens in
 * the system's default browser, so moho sends the engine nothing itself - and
 * neither Tor nor a proxy set up here applies to it.
 */
function SearchSettings(): JSX.Element {
  const [engine] = usePref<string>('search.engine', DEFAULT_SEARCH_ENGINE)
  const [custom] = usePref<string>('search.customUrl', '')
  return (
    <SettingsSection
      title="Search"
      description="Select text in a message, right-click it and search for it on the web. The search opens in your default browser, outside moho, so it does not go through Tor or a proxy set here."
    >
      <DropdownSetting
        settingKey="search.engine"
        label="Search engine"
        defaultValue={DEFAULT_SEARCH_ENGINE}
        options={SEARCH_ENGINES.map((e) => ({ label: e.label, value: e.id }))}
      />
      {engine === 'custom' && (
        <StringSetting
          settingKey="search.customUrl"
          label="Address"
          description={
            custom && !validTemplate(custom)
              ? 'Not usable yet: it has to start with http:// or https:// and contain %s where the search goes.'
              : 'A web address with %s where the search goes, for example https://example.org/search?q=%s'
          }
          placeholder="https://example.org/search?q=%s"
        />
      )}
    </SettingsSection>
  )
}

function GeneralSettings(): JSX.Element {
  const [defaultDir, setDefaultDir] = useState('')
  useEffect(() => {
    void window.moho.defaultDownloadDir().then(setDefaultDir)
  }, [])

  return (
    <>
      <SettingsSection
        title="Highlight keywords"
        description="Words that light a message up and notify you, the same way your own name does. These apply on every account; an account can add its own in the Accounts pane, for words that only mean you on one network."
      >
        <GlobalHighlightKeywords />
      </SettingsSection>

      <SettingsSection title="Presence">
        <ToggleSetting
          settingKey="presence.autoIdle"
          label="Go idle when I step away"
          description="Shows you as Idle on Discord and IRC after a while with nothing touched, and back to Online when you return. Only while your status is Online: Idle, Do not disturb and Invisible stay where you put them until you set Online again. Not while you are in a call. moho looks only at how long it has been since the keyboard or mouse was used - never at what you do. Where the system will not say (some Wayland desktops), it goes by your use of moho's own windows."
          defaultValue={true}
        />
        <SelectionSetting
          settingKey="presence.autoIdleMinutes"
          label="Idle after"
          defaultValue="10"
          options={[
            { label: '5 min', value: '5' },
            { label: '10 min', value: '10' },
            { label: '15 min', value: '15' },
            { label: '30 min', value: '30' },
            { label: '1 hour', value: '60' }
          ]}
        />
      </SettingsSection>

      <SettingsSection title="Updates">
        <ToggleSetting
          settingKey="updates.notify"
          label="Tell me when a new version is out"
          description="Checks GitHub for a newer release at start and once a day, through Tor or your proxy whenever anything is routed, and says so in the mentions inbox"
          defaultValue={true}
        />
      </SettingsSection>

      <SearchSettings />

      <SettingsSection title="Media">
        <ToggleSetting
          settingKey="media.autoplay"
          label="Autoplay GIFs and WebP"
          description="Play animated images as soon as they're shown, instead of waiting for a click"
          defaultValue={true}
        />
        <ToggleSetting
          settingKey="media.loop"
          label="Loop videos"
          description="Keep replaying an inline video instead of stopping after one pass"
          defaultValue={true}
        />
        <ToggleSetting
          settingKey="media.contentSniffing"
          label="Embed unrecognized links by content type"
          description="Many image hosts use short, extensionless links that can't be identified from the URL text alone. When on, an unrecognized link is checked directly and embedded if it turns out to be media. Privacy note: this contacts the linked site the moment a message arrives, not only if you click it - and for Sneedchat it bypasses Tor entirely, since it's a plain network request. Turn off to only embed links with a recognizable file extension."
          defaultValue={true}
        />
      </SettingsSection>

      <SettingsSection title="Downloads">
        <DirectorySetting
          settingKey="downloads.directory"
          label="Save downloads to"
          description="Where the save button in the expanded media viewer puts files. Left unset, this follows your system's downloads folder."
          defaultPath={defaultDir}
        />
      </SettingsSection>

      <VoiceSettings />

      <StorageSettings />
    </>
  )
}

/**
 * Message-kind filters plus connection defaults. nobilis always emits and
 * persists every message regardless of kind - which to render is purely a
 * client decision, so toggling one takes effect immediately without any
 * reconnect or replay.
 */
function IrcSettings(): JSX.Element {
  return (
    <>
      <SettingsSection title="Message filters">
        <ToggleSetting settingKey="irc.showJoinMessages" label="Show join messages" description='"X entered the room"' defaultValue={true} />
        <ToggleSetting
          settingKey="irc.showPartMessages"
          label="Show part/quit messages"
          description='"X left the room" - PART and QUIT read identically once turned into text, so this covers both'
          defaultValue={true}
        />
        <ToggleSetting settingKey="irc.showNickChanges" label="Show nick changes" description='"X is now known as Y"' defaultValue={true} />
        <ToggleSetting settingKey="irc.showTopicChanges" label="Show topic changes" defaultValue={true} />
        <ToggleSetting
          settingKey="irc.renderColours"
          label="Show colours and formatting"
          description="IRC's own bold, italic, underline and colour codes. Off removes them rather than showing the control characters."
          defaultValue={true}
        />
        <ToggleSetting
          settingKey="irc.showModeChanges"
          label="Show mode changes"
          description="Channel and user mode notices (+o, +m, …) - often noisy on busy channels"
          defaultValue={true}
        />
      </SettingsSection>

      <SettingsSection
        title="Uploads"
        description="IRC carries text and nothing else, so a file is uploaded and the link sent - which is what people do by hand there anyway. postimg.cc posts a plain direct link here rather than the BBCode it gets on Sneedchat, since there is no markup on IRC to wrap it in."
      >
        <UploadHostSetting service="irc" kind="images" />
        <UploadHostSetting service="irc" kind="media" />
      </SettingsSection>

      <TransferSettings />

      <SettingsSection
        title="Connection defaults for new accounts"
        description="Applied when you connect a new IRC account. SASL, autojoin and NickServ auto-identify are per-account instead, from that account's own entry in the Accounts pane."
      >
        <ToggleSetting settingKey="irc.defaultSsl" label="Use TLS" defaultValue={true} />
        <StringSetting settingKey="irc.quitMessage" label="Quit message" defaultValue="Leaving." />
      </SettingsSection>
    </>
  )
}

/**
 * Receiving files people send over IRC.
 *
 * Backed by the daemon rather than by a stored pref, because the daemon is
 * what writes the files: a download folder held out here would mean a
 * network-driven write aimed by whichever window happened to ask last.
 */
function TransferSettings(): JSX.Element {
  const [prefs, setPrefs] = useState<DccPrefs | null>(null)

  useEffect(() => {
    void window.moho
      .rpc<DccPrefs>('getDccPrefs')
      .then(setPrefs)
      .catch(() => undefined)
  }, [])

  const save = (patch: Partial<DccPrefs>): void => {
    void window.moho
      .rpc<DccPrefs>('setDccPrefs', patch)
      .then(setPrefs)
      .catch(() => undefined)
  }

  return (
    <SettingsSection
      title="XDCC file transfers"
      description="XDCC bots and other people on IRC can offer you a file directly, and you can send one back from a name in the member list or from something they said. Receiving asks first, saves under a name of moho's own choosing rather than theirs, and only ever dials out - which is what lets it work on an account routed through Tor. Sending has to listen instead, so it is refused on such an account rather than quietly giving the address away."
    >
      <div className="setting-row">
        <div className="setting-text">
          <div>Save files to</div>
          <div className="small muted ellipsis">{prefs?.resolvedDirectory ?? '…'}</div>
        </div>
        <div className="setting-actions">
          <button
            type="button"
            className="button"
            onClick={() => void window.moho.pickDirectory().then((dir) => dir && save({ directory: dir }))}
          >
            Browse…
          </button>
          {prefs?.directory && (
            <button type="button" className="button" onClick={() => save({ directory: '' })}>
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <div>Largest file to accept</div>
          <div className="small muted">
            Anything offered above this is turned down without asking. A sender that goes past what it offered is cut
            off at the same limit.
          </div>
        </div>
        <div className="setting-actions">
          <select
            className="text-field"
            value={String(prefs?.maxBytes ?? 0)}
            onChange={(e) => save({ maxBytes: Number(e.target.value) })}
          >
            {[
              [100 * 1024 * 1024, '100 MB'],
              [1024 * 1024 * 1024, '1 GB'],
              [4 * 1024 * 1024 * 1024, '4 GB'],
              [16 * 1024 * 1024 * 1024, '16 GB'],
              [0, 'No limit']
            ].map(([bytes, label]) => (
              <option key={String(bytes)} value={String(bytes)}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <div>At most this many at once</div>
          <div className="small muted">Further offers are turned down while this many are already going.</div>
        </div>
        <div className="setting-actions">
          <select
            className="text-field"
            value={String(prefs?.maxTransfers ?? 3)}
            onChange={(e) => save({ maxTransfers: Number(e.target.value) })}
          >
            {[1, 2, 3, 5, 10].map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <div>Limit the speed</div>
          <div className="small muted">
            Across every transfer at once, not each. Worth setting where a download at full speed would make the rest
            of the connection unusable - which on a home line is most of them.
          </div>
        </div>
        <div className="setting-actions">
          <select
            className="text-field"
            value={String(prefs?.maxRate ?? 0)}
            onChange={(e) => save({ maxRate: Number(e.target.value) })}
          >
            {[
              [0, 'No limit'],
              [64 * 1024, '64 KB/s'],
              [256 * 1024, '256 KB/s'],
              [512 * 1024, '512 KB/s'],
              [1024 * 1024, '1 MB/s'],
              [5 * 1024 * 1024, '5 MB/s'],
              [20 * 1024 * 1024, '20 MB/s']
            ].map(([bytes, label]) => (
              <option key={String(bytes)} value={String(bytes)}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <div>Address to give out when sending</div>
          <div className="small muted">
            Sending a file means opening a port and telling the other person where to find it. Left blank, moho uses
            the address this machine reaches the server from - which is right on a machine facing the internet and
            wrong behind a router, where the address worth giving out is the one the router answers on.
          </div>
        </div>
        <div className="setting-actions">
          <input
            className="text-field"
            placeholder="automatic"
            defaultValue={prefs?.advertisedIp ?? ''}
            onBlur={(e) => save({ advertisedIp: e.target.value.trim() })}
          />
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <div>Accept offers without asking</div>
          {/* Worded so what it gives up is plain rather than implied. The
              limits above still apply - this only removes the question. */}
          <div className="small muted">
            Off by default, and worth leaving off: anyone who can message you can offer you a file, and this takes them
            all. The size and count limits still apply.
          </div>
        </div>
        <Switch checked={prefs?.autoAccept ?? false} label="Accept files automatically" onChange={(on) => save({ autoAccept: on })} />
      </div>
    </SettingsSection>
  )
}



/**
 * Sneedchat's own settings are per account and live on the account card.
 *
 * They used to be here, resolved with accounts.find(service === 'sneedchat') -
 * which silently edited the first Sneedchat account and left a second one with
 * no way in at all. Which rooms an account is connected to is part of that
 * account's configuration rather than an application preference, and the
 * daemon has always stored it per account; this pane was the only thing
 * pretending there was one of them.
 */
function SneedchatSettings(): JSX.Element {
  return (
    <>
      <SettingsSection
        title="Sneedchat"
        description="Channels are set per account - open the Accounts pane and expand the account you want. Sneedchat is Tor-only; transport and circuit options are in the Tor category."
      />

      <SettingsSection
        title="Uploads"
        description="Sneedchat's own protocol carries no files at all, so one is uploaded elsewhere and posted as a link. postimg.cc is what the site's regulars use and gives a picture a page to click through to - it takes images only, which is why the two are chosen separately."
      >
        <UploadHostSetting service="sneedchat" kind="images" />
        <UploadHostSetting service="sneedchat" kind="media" />
      </SettingsSection>
    </>
  )
}

/**
 * Kick's chat carries a great deal that nobody said.
 *
 * Redemptions, subscriptions, gifted subs, raids and polls all arrive as
 * events, and on a busy channel they can outnumber the conversation. Each is
 * worth having and not all are worth having at once, so they are separable -
 * the same reasoning as IRC's join and part filters, for the same reason.
 */
function ChannelAutojoinAllSetting({ service }: { service: 'kick' | 'twitch' }): JSX.Element {
  const store = useStore()
  const checked = useChat((s) =>
    service === 'kick' ? s.channelPrefs.kickAutojoinAll : s.channelPrefs.twitchAutojoinAll
  )
  const name = service === 'kick' ? 'Kick' : 'Twitch'
  const description = `Connects to every ${name} channel when Moho starts instead of waiting until you open it. Uses more bandwidth, and ${name} may rate limit you if you have many channels. While a channel is not connected, mentions in it cannot be noticed.`
  return (
    <SettingsSection title="Channel connections">
      <div className="setting-row">
        <div className="setting-text">
          <div className="setting-label">Join every channel automatically</div>
          <div className="setting-description">{description}</div>
        </div>
        <Switch
          checked={checked}
          label="Join every channel automatically"
          onChange={(on) =>
            void store.setChannelPrefs(service === 'kick' ? { kickAutojoinAll: on } : { twitchAutojoinAll: on })
          }
        />
      </div>
    </SettingsSection>
  )
}

function KickSettings(): JSX.Element {
  return (
    <>
      <SettingsSection
        title="Kick"
        description="Channels are watched per account - open the Accounts pane, expand a Kick account and use Sync my follows, or add one by handle with the + beside the account. Kick chat is public, so an account signed out still reads everything."
      />

      <ChannelAutojoinAllSetting service="kick" />

      <SettingsSection
        title="What to show besides chat"
        description="These are drawn on a plate of their own so they survive being scrolled past, which is also what makes them worth turning off individually."
      >
        <ToggleSetting
          settingKey="kick.showRedemptions"
          label="Show reward redemptions"
          description='"someone redeemed CAT PATS"'
          defaultValue={true}
        />
        <ToggleSetting
          settingKey="kick.showSubscriptions"
          label="Show subscriptions and gifted subs"
          defaultValue={true}
        />
        <ToggleSetting settingKey="kick.showRaids" label="Show raids" defaultValue={true} />
        <ToggleSetting
          settingKey="kick.showPolls"
          label="Show polls"
          description="The question and the running tally, as the streamer changes it"
          defaultValue={true}
        />
        <ToggleSetting
          settingKey="kick.showStreamEvents"
          label="Show going live and going offline"
          defaultValue={true}
        />
        <ToggleSetting
          settingKey="kick.showModeration"
          label="Show timeouts and bans"
          description="What a moderator did, which everybody in the channel can see happening anyway"
          defaultValue={true}
        />
      </SettingsSection>

      <SettingsSection
        title="Badges"
        description="Kick's level, founder and event badges, and a channel's own, drawn as pictures beside a name. Moderator, subscriber and the like stay as words."
      >
        <ToggleSetting
          settingKey="kick.showBadgePictures"
          label="Show badge pictures"
          description="Loaded from Kick's servers as they are shown"
          defaultValue={true}
        />
      </SettingsSection>

      <SettingsSection
        title="Messages Kick removes"
        description="When a moderator or Kick's automatic moderation takes a message down. The text is kept, so you can still see what was said."
      >
        <SelectionSetting
          settingKey="kick.removedMessages"
          label="Removed messages"
          description="Struck through in red keeps what was said beside the fact that it is gone"
          defaultValue="strike"
          options={[
            { label: 'Delete', value: 'remove' },
            { label: 'Strikethrough', value: 'strike' },
            { label: 'Replace with notice', value: 'replace' }
          ]}
        />
      </SettingsSection>
    </>
  )
}

/** Telegram. What is built is tracked in issue #26; this says how the parts that are not obvious behave. */
function TelegramSettings(): JSX.Element {
  return (
    <>
      <SettingsSection
        title="Telegram"
        description="Each account signs in with its own api_id and api_hash, which Telegram gives you at my.telegram.org/apps, and one session that moho keeps and reuses. It never asks for a new code just because the connection dropped. Add an account from the Accounts pane."
      />

      <SettingsSection
        title="Where moho shows up"
        description="Telegram lists every session of an account under Settings → Devices in its own apps, named after this computer, for example “moho (linux x86_64)”. Ending it there signs moho out; moho then says so and stops, rather than signing in again."
      />

      <SettingsSection
        title="Muting and notifications"
        description="Muting a chat from its menu is Telegram's own mute for the account, so it holds on your phone as well, and a chat you muted on your phone is muted here."
      />

      <SettingsSection
        title="What moho does not do"
        description="Stories, payments, Premium features, drafts, scheduled messages, reply keyboards, Mini Apps and bots' inline mode are not part of moho."
      />
    </>
  )
}

/**
 * Fluxer. What is built is in issue #57; this says how the parts that are not obvious behave.
 */
function FluxerSettings(): JSX.Element {
  return (
    <>
      <SettingsSection
        title="Fluxer"
        description="An account names its instance (fluxer.com, or one you or a friend host) and signs in once: with your password, or with a session token pasted from another app. moho keeps the session, never the password, and does not make accounts. A password sign-in includes the small proof of work Fluxer asks every app to do, which takes moho a moment and you nothing. Add an account from the Accounts pane."
      />

      <SettingsSection
        title="Typing"
        description="Fluxer's own apps tell the others when you are typing, and so does moho. Turn it off here if you would rather not."
      >
        <ToggleSetting settingKey="fluxer.sendTyping" label="Tell others when I am typing" defaultValue={true} />
      </SettingsSection>

      <SettingsSection
        title="Muting and notifications"
        description="Muting a conversation from its menu is kept in your Fluxer account's own settings, so it holds in the app on your phone as well, and one you muted there is muted here. A community you muted there silences its channels here too."
      />

      <SettingsSection
        title="Large communities"
        description="In a community of more than 250 people, Fluxer only sends an app the messages of the communities it has open. moho opens one when you open any of its conversations, and until then marks its channels unread when something new is said in them."
      />

      <SettingsSection
        title="Calls"
        description="Voice channels and direct messages use the instance's media servers: microphone, camera and a shared screen. Starting a call in a direct message or a group rings the others, and one that begins there rings here. A call whose people connect to each other directly (Fluxer's peer-to-peer calls) is not joined from moho: join it from Fluxer's own app."
      />

      <SettingsSection
        title="Communities you look after"
        description="Where your roles allow, a community's menu on the rail opens its settings (channels and categories, roles and what each may do, who may do what in one channel, webhooks and the audit log), and a member's menu offers kicking, banning, timing out and roles. Fluxer checks again and says why when it refuses."
      />
    </>
  )
}

/**
 * Stoat (formerly Revolt). What is built is in Gitea issue #32; this says how the parts that are not obvious behave.
 */
function StoatSettings(): JSX.Element {
  return (
    <>
      <SettingsSection
        title="Stoat"
        description="An account names its instance (the official one, or one you or a friend host) and signs in once with email and password, or with a session token pasted from another app. moho keeps the session, never the password, and does not make accounts or answer captchas: do that in Stoat's own app first. Add an account from the Accounts pane."
      />

      <SettingsSection
        title="Typing"
        description="Stoat's own apps tell the others when you are typing, and so does moho. Turn it off here if you would rather not."
      >
        <ToggleSetting settingKey="stoat.sendTyping" label="Tell others when I am typing" defaultValue={true} />
      </SettingsSection>

      <SettingsSection
        title="Muting and notifications"
        description="Muting a conversation from its menu is kept in your Stoat account's own settings, so it holds in the app on your phone as well, and one you muted there is muted here. A server you muted there silences its channels here too."
      />

      <SettingsSection
        title="Presence"
        description="Online, Idle, Do not disturb (Stoat's Busy) and Invisible from the status menu are Stoat's own presences for the account. The line you write beside your status is set under the account in the Accounts pane, with your display name, pronouns, about text and picture."
      />

      <SettingsSection
        title="Calls"
        description="Voice channels and direct messages use Stoat's media servers: microphone, camera and a shared screen. Starting a call in a direct message or a group rings the others on their phones, and one that begins there while you are away rings here. While an account is new (the instance says for how long) Stoat holds sound and video to lower limits, and moho says so as the call begins."
      />

      <SettingsSection
        title="Servers you look after"
        description="Where your permissions allow it, a server's menu opens its settings: name, picture and description, channels and their headings, roles and what each may do, who may do what in one channel, webhooks, and the record of what moderators did. moho shows only what you may do, and Stoat checks again and says why in words if it refuses."
      />

      <SettingsSection
        title="Limits"
        description="The instance says how long a message may be, how many files, how large each, how many servers, roles, channels and reactions, and how many friend requests may wait. moho keeps to them before it asks, and says which one it is when one applies."
      />

      <SettingsSection
        title="What moho does not do"
        description="Making or deleting accounts, changing the email or password, bots and their invites, the server discovery list, web push, and Stoat's plugin API are not part of moho. Stoat has no stickers, so there is no sticker button."
      />
    </>
  )
}

/** A Slack account's choices kept by the daemon (its `slack` `options`). */
interface SlackOptions {
  unfurl: boolean
  dndMinutes: number
  method: string
  url: string
  team: string
  enterprise: string
  username: string
  routed: boolean
}

/** One Slack account's choices and what its session is. */
function SlackAccountOptions({ account }: { account: Account }): JSX.Element {
  const store = useStore()
  const [o, setO] = useState<SlackOptions | null>(null)
  useEffect(() => {
    void window.moho
      .rpc<SlackOptions>('slack', { action: 'options', accountId: account.id })
      .then(setO)
      .catch(() => setO(null))
  }, [account.id])
  if (!o) return <div className="small muted">Looking…</div>
  const set = (change: Partial<{ unfurl: boolean; dndMinutes: number }>): void => {
    void window.moho
      .rpc<SlackOptions>('slack', { action: 'setOptions', accountId: account.id, ...change })
      .then(setO)
      .catch((e: Error) => store.toast('error', e.message))
  }
  return (
    <>
      <div className="setting-row">
        <div className="setting-text">
          <div>
            {o.team || 'A workspace'} <span className="muted">as @{o.username}</span>
          </div>
          <div className="small muted">
            {o.url} · {o.method === 'browser' ? "signed in on Slack's page (a browser session)" : 'a user token you made'}
            {o.enterprise ? ` · part of Enterprise Grid organisation ${o.enterprise}` : ''}
            {o.routed ? ' · through Tor or the proxy' : ''}
          </div>
        </div>
      </div>
      <div className="setting-row">
        <div className="setting-text">
          <div>Show previews of links I send</div>
          <div className="small muted">Slack fetches the page and shows its card under the message, for everyone.</div>
        </div>
        <Switch checked={o.unfurl} onChange={(v) => set({ unfurl: v })} label="Show previews of links I send" />
      </div>
      <div className="setting-row">
        <div className="setting-text">
          <div>Do not disturb pauses notifications for</div>
          <div className="small muted">Choosing Do not disturb in moho&apos;s status menu is Slack&apos;s snooze, for this long.</div>
        </div>
        <div className="setting-actions">
          <select className="text-field" value={o.dndMinutes || 1440} aria-label="Do not disturb pauses notifications for" onChange={(e) => set({ dndMinutes: Number(e.target.value) })}>
            <option value={60}>1 hour</option>
            <option value={240}>4 hours</option>
            <option value={480}>8 hours</option>
            <option value={1440}>A day</option>
            <option value={10080}>A week</option>
          </select>
        </div>
      </div>
    </>
  )
}

function SlackPage(): JSX.Element {
  const accounts = useChat((s) => s.accounts).filter((a) => a.service === 'slack')
  return (
    <>
      <SettingsSection
        title="Slack"
        description="Each workspace you sign in to is an account, signed in on Slack's own page (email code, password, Google, the workspace's single sign-on) or with a user token from a Slack app of your own. moho keeps the session, never a password, in a file only you can read, and never in an address or a log. Add one from the Accounts pane."
      />
      {accounts.map((a) => (
        <SettingsSection key={a.id} title={a.displayName}>
          <SlackAccountOptions account={a} />
        </SettingsSection>
      ))}
      <SettingsSection title="Typing" description="Slack's own apps tell the others when you are typing, and so does moho.">
        <ToggleSetting settingKey="slack.sendTyping" label="Tell others when I am typing" defaultValue={true} />
      </SettingsSection>
      <SettingsSection
        title="Notifications and muting"
        description="A conversation's level from its menu is kept in your Slack account, so it holds on your phone too, and one you muted there is muted here. Slack has no 'mentions only' for a single channel: moho's Mentions is Slack's mute, which still tells you when somebody names you. Words you asked Slack to notify you about highlight here too."
      />
      <SettingsSection
        title="Over Tor"
        description="An account can go through Tor or the SOCKS5 proxy (Accounts, the account's network). Slack's abuse checks may challenge or end a session that appears from Tor's exits, and a sign-in over Tor may be refused; moho says what Slack said when that happens."
      />
      <SettingsSection
        title="Huddles and calls"
        description="Start or join a huddle from a conversation's header: voice, camera and a shared screen, with who is in one listed beside its conversation. Slack sends everybody's voices mixed together, so one person's volume cannot be set on its own. Calls made with other apps (Zoom, Meet, Teams) show as cards with their link."
      />
      <SettingsSection
        title="What moho does not do"
        description="Making workspaces or accounts, billing and plans, Workflow Builder, Lists, Slack AI, installing apps, and pressing an app's buttons (they run the app's own code; moho names them and leaves them to Slack)."
      />
    </>
  )
}

function TwitchSettings(): JSX.Element {
  return (
    <>
      <SettingsSection
        title="Twitch"
        description="Channels are opened from the Join panel by name. Twitch's chat is public, so an account that never signs in still reads every channel; signing in adds talking and the channels you follow. Add an account from the Accounts pane."
      />

      <ChannelAutojoinAllSetting service="twitch" />

      <SettingsSection
        title="What to show besides chat"
        description="The same choices as Kick's: one setting covers a kind of event on both services."
      >
        <ToggleSetting settingKey="kick.showSubscriptions" label="Show subscriptions and gifted subs" defaultValue={true} />
        <ToggleSetting settingKey="kick.showRaids" label="Show raids" defaultValue={true} />
        <ToggleSetting
          settingKey="kick.showModeration"
          label="Show timeouts and bans"
          description="What a moderator did, which everybody in the channel can see happening anyway"
          defaultValue={true}
        />
        <SelectionSetting
          settingKey="kick.removedMessages"
          label="Removed messages"
          description="When a moderator takes a message down. The text is kept, so you can still see what was said."
          defaultValue="strike"
          options={[
            { label: 'Delete', value: 'remove' },
            { label: 'Strikethrough', value: 'strike' },
            { label: 'Replace with notice', value: 'replace' }
          ]}
        />
      </SettingsSection>

      <SettingsSection
        title="Badges"
        description="Twitch's own pictures beside a name: the channel's subscriber badge, moderator, VIP and the rest. With pictures off, the roles that have a short word are shown as that word."
      >
        <ToggleSetting
          settingKey="kick.showBadgePictures"
          label="Show badge pictures"
          description="Loaded from Twitch's servers as they are shown. The same switch as Kick's."
          defaultValue={true}
        />
      </SettingsSection>

      <SettingsSection
        title="Watching"
        description="Twitch gives channel points for time spent watching, and counts it from a short report its own player sends once a minute. Moho plays the video itself, so while a Twitch stream is playing in the window (not paused, minimised or hidden) and you are signed in, it sends that same report for the channel, once a minute, and nothing when the channel is not live. It claims nothing and sends no more often than that."
      >
        <ToggleSetting settingKey="twitch.reportWatching" label="Report watching to Twitch" defaultValue={true} />
      </SettingsSection>

      <SettingsSection
        title="Polls, predictions and raids"
        description="Shown as they happen, for every channel you have open, from the same live service twitch.tv's own pages use, which needs no account. You can vote and bet channel points from here, as your twitch.tv session; each only when you press its button. Moho does not claim the bonus chest and sends nothing to earn points faster."
      />

      <SettingsSection
        title="Recent messages"
        description="Twitch keeps no chat history, so a channel you open starts empty and fills as people speak."
      >
        <ToggleSetting
          settingKey="twitch.recentHistory"
          label="Fill a channel with its recent messages"
          description="Asks recent-messages.robotty.de, a service run by a third party that remembers each channel's last few hundred lines. It is told which channel you open, through the account's route. Off until you turn it on."
          defaultValue={false}
        />
      </SettingsSection>
    </>
  )
}

/**
 * There is exactly one embedded Tor client shared by the whole daemon, not one
 * per account, so everything here is daemon-global.
 */
function TorSettings(): JSX.Element {
  const store = useStore()
  const [settings, reload] = useNetSettings()
  const [useProxy, setUseProxy] = useState(false)
  const [proxy, setProxy] = useState('')

  // Filled from the daemon once it answers, and again whenever it does.
  useEffect(() => {
    if (!settings) return
    setUseProxy(settings.torMode === 'proxy')
    setProxy(settings.proxy ?? '')
  }, [settings])

  const call = (method: string, params: Record<string, unknown>, note: string): void => {
    void window.moho
      .rpc(method, params)
      .then(() => {
        store.toast('info', note)
        reload()
        void store.refreshAccounts()
        // Tor or a proxy decides the composer's route icon.
        void store.refreshNetSettings()
      })
      .catch((e: Error) => store.toast(e.message === ROUTE_KEPT ? 'info' : 'error', e.message))
  }

  return (
    <>
      <SettingsSection
        title="Tor"
        description="Used by every account whose Tor switch is on, and by everything when all traffic is sent through it. Embedded runs Tor inside moho with no setup; an external SOCKS5 proxy uses a Tor daemon, Tor Browser, or a proxy you host yourself."
      >
        <div className="setting-row">
          <div className="setting-text">Use an external SOCKS5 proxy instead of embedded Tor</div>
          <Switch checked={useProxy} label="Use an external SOCKS5 proxy" onChange={setUseProxy} />
        </div>
        {useProxy && (
          <input
            className="text-field"
            placeholder="socks5h://127.0.0.1:9050"
            value={proxy}
            onChange={(e) => setProxy(e.target.value)}
          />
        )}
        <button
          type="button"
          className="button"
          onClick={() =>
            call(
              'setNetSettings',
              { torMode: useProxy ? 'proxy' : 'embedded', proxy: useProxy ? proxy : '' },
              'Connection settings saved - reconnecting…'
            )
          }
        >
          Save connection settings
        </button>
      </SettingsSection>

      <SettingsSection title="All traffic">
        <TunnelAllSwitch />
      </SettingsSection>

      <SettingsSection
        title="Circuit"
        description="Regenerate gets a fresh circuit from the cached consensus and guard data (fast). Restart from scratch also wipes that cache for a full cold bootstrap, which can take up to a minute. Both reconnect every account that goes through Tor afterward."
      >
        <div className="button-row">
          <button
            type="button"
            className="button subtle"
            onClick={() => call('regenerateTorCircuit', {}, 'Regenerating Tor circuit…')}
          >
            Regenerate circuit
          </button>
          <ConfirmButton
            label="Restart Tor from scratch"
            question="Drop every Tor connection and start again?"
            confirmLabel="Restart Tor"
            onConfirm={() =>
              call('restartTorFromScratch', {}, 'Restarting Tor from scratch - this can take a minute…')
            }
          />
        </div>
      </SettingsSection>
    </>
  )
}

/**
 * Deliberately just the membership-announcement toggles. Account-level things
 * (session verification, recovery key, device management) live under each
 * account's own row in the Accounts pane instead - a room-open toggle isn't
 * tied to any one account the way those are.
 */
/**
 * Mending Discord scrollback.
 *
 * A sweep over every Discord conversation rather than a button in each,
 * because the messages a storage fault lost are by definition the ones
 * nobody knows to go looking for. It re-reads recent history and keeps only
 * what is missing, so running it when nothing is wrong costs a minute of
 * requests and changes nothing.
 */
function DiscordSettings(): JSX.Element {
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const repair = (): void => {
    setRunning(true)
    setResult(null)
    void window.moho
      .rpc<{ scanned: number; recovered: number; failed: number }>('refillDiscordHistory', {})
      .then(({ scanned, recovered, failed }) => {
        const found =
          recovered === 0
            ? 'nothing was missing'
            : `${recovered} missing message${recovered === 1 ? ' was' : 's were'} put back`
        const skipped = failed > 0 ? `; ${failed} could not be read` : ''
        setResult(`Checked ${scanned} conversation${scanned === 1 ? '' : 's'}: ${found}${skipped}.`)
      })
      .catch((e: Error) => setResult(`The repair stopped: ${e.message}`))
      .finally(() => setRunning(false))
  }

  return (
    <>
    <SettingsSection
      title="Typing"
      description="Discord's own apps tell others when you are typing. A client that is not Discord's own is told apart from them by exactly this kind of traffic, and accounts using one have been flagged, so moho does not send it unless you turn it on. You still see when other people are typing."
    >
      <ToggleSetting
        settingKey="discord.sendTyping"
        label="Tell others when I am typing"
        description="Sends Discord's typing notice, at most once every eight seconds in a conversation."
        defaultValue={false}
      />
    </SettingsSection>
    <SettingsSection
      title="Scrollback"
      description="Re-reads the last 50 messages of every Discord conversation on every account and stores any that are missing here. Nothing already stored is changed. A conversation takes about a third of a second, so a large account takes a few minutes."
    >
      <div className="setting-row">
        <button type="button" className="button subtle" disabled={running} onClick={repair}>
          {running ? 'Repairing…' : 'Repair scrollback'}
        </button>
        {running && <span className="spinner" aria-label="Repairing" />}
      </div>
      {result && <p className="small muted">{result}</p>}
    </SettingsSection>
    </>
  )
}

function MatrixSettings(): JSX.Element {
  return (
    <>
      {/* A switch for a switch, deliberately. Sliding sync is not something to
          choose without knowing what it costs, and putting it in every Matrix
          account's panel would charge every user the reading for a setting
          almost none of them want. This is where the explaining happens; the
          account panel just gets the lever. */}
      <SettingsSection title="Advanced">
        <ToggleSetting
          settingKey="matrix.showSlidingSync"
          label="Offer sliding sync"
          description="Adds a per-account switch for a much faster sync. Worth it in hundreds of rooms. Costs presence — nobody shows as online. Still new."
        />
      </SettingsSection>
      <SettingsSection
        title="Notices"
        description="m.notice is what bots, bridges and your homeserver's own announcements arrive as. It is the same kind of line as anything else in the room - it has a sender, and it can be replied to - but nobody typed it."
      >
        <ToggleSetting
          settingKey="matrix.highlightNotices"
          label="Highlight notices"
          description="Turquoise text and a rail down the left. Off leaves them looking like any other message, with the small “notice” label still there to tell them apart."
          defaultValue={true}
        />
      </SettingsSection>
      <SettingsSection
        title="Calls"
        description="A call between two networks needs help finding its way through each one's router. Your homeserver's relay is meant to do that; when it is missing, or listed and not answering, there is nothing to fall back on."
      >
        <ToggleSetting
          settingKey="matrix.fallbackStun"
          label="Use matrix.org as a backup for calls"
          description="Asks matrix.org's public STUN server what your address looks like from outside, alongside your homeserver's own relay. That tells matrix.org your IP address and nothing else: no audio or video passes through it, and there is no account or call detail in the request. It cannot rescue a call behind a strict router, where only a working relay helps. Off means a call connects only when both ends can already reach each other, or your homeserver's relay works."
          defaultValue={true}
        />
      </SettingsSection>
      <MembershipAnnouncements />
    </>
  )
}

function MembershipAnnouncements(): JSX.Element {
  return (
    <SettingsSection
      title="Membership announcements"
      description="Shown as chat messages in the room they happened in. nobilis records them regardless of these toggles, so turning one on retroactively reveals events that already happened while it was off."
    >
      <ToggleSetting settingKey="matrix.showJoinMessages" label="Show join messages" description='"X joined the room"' defaultValue={true} />
      <ToggleSetting settingKey="matrix.showInviteMessages" label="Show invite messages" description='"X was invited by Y"' defaultValue={true} />
      <ToggleSetting
        settingKey="matrix.showKickMessages"
        label="Show kick/ban messages"
        description='"X was kicked by Y", including the reason if one was given'
        defaultValue={true}
      />
      <ToggleSetting settingKey="matrix.showQuitMessages" label="Show quit messages" description='"X left the room"' defaultValue={true} />
    </SettingsSection>
  )
}

/**
 * The two halves of read receipts, which are separate choices: whether other
 * people are told where you have got to, and whether you are shown where they
 * have.
 *
 * Turning off sending does not stop moho telling *your own* devices - it sends
 * a private receipt instead of a public one, so a room read here still stops
 * being bold on your phone. Sending nothing at all would have been the
 * simpler code and would have quietly broken that.
 */
function MatrixReceiptSettings(): JSX.Element {
  return (
    <SettingsSection
      title="Read receipts"
      description="Matrix publishes how far each person has read. Both directions are separate: not telling people where you are does not hide where they are."
    >
      <ToggleSetting
        settingKey="matrix.sendReadReceipts"
        label="Let others see what I have read"
        description="Off sends a private receipt instead, so your own other devices still agree about what is unread."
        defaultValue={true}
      />
      <ToggleSetting
        settingKey="matrix.showReadReceipts"
        label="Show who has read each message"
        description="Faces in the right margin, beside the last message each person has reached."
        defaultValue={true}
      />
    </SettingsSection>
  )
}

/**
 * One fact about a build, with its value set in the face a hash wants.
 *
 * Selectable, because the reason to look at a commit is usually to paste it
 * somewhere - into a bug report, or next to `git show`.
 */
function BuildRow({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <div>{label}</div>
      </div>
      <span className="build-value selectable">{value}</span>
    </div>
  )
}

/**
 * What is actually running, and where.
 *
 * The two halves are built and deployed separately and either can be older
 * than the other with nothing looking wrong. An AppImage also keeps running
 * from its own mount after the file on disk has been replaced, so "did my
 * change land" is a real question with no other way to ask it from in here.
 *
 * Commits rather than version numbers, for that reason: the version has not
 * moved in a long time and would answer nothing.
 */
function AboutSettings(): JSX.Element {
  const store = useStore()
  const linkUp = useChat((s) => s.linkUp)
  const [status, setStatus] = useState<{ binaryPath: string; available: boolean } | null>(null)
  const [daemon, setDaemon] = useState<{ version: string; commit: string; opus?: string } | null>(null)

  useEffect(() => {
    void window.moho.daemonStatus().then(setStatus)
    void window.moho
      .rpc<{ version: string; commit: string; opus?: string }>('version')
      .then(setDaemon)
      // A daemon too old to answer cannot say - which is itself the useful
      // answer, since it means the two are out of step.
      .catch(() => setDaemon(null))
  }, [linkUp])

  return (
    <>
      <SettingsSection title="moho" description="This window - the client you are looking at.">
        <BuildRow label="Version" value={__APP_VERSION__} />
        <BuildRow label="Build" value={__BUILD_COMMIT__} />
        <BuildRow label="Built" value={new Date(__BUILD_DATE__).toLocaleString()} />
      </SettingsSection>

      <SettingsSection
        title="nobilis"
        description="The background daemon that actually speaks each protocol. It keeps connections, Tor circuits and Matrix sync alive while this window is closed."
      >
        <BuildRow label="Version" value={daemon?.version ?? (linkUp ? 'not reported' : '\u2014')} />
        <BuildRow label="Build" value={daemon?.commit ?? (linkUp ? 'older than this client' : '\u2014')} />
        {/* The C library that decodes every Discord voice packet and
            soundboard sound (#251): what a report about audio needs to name,
            and what to compare against libopus's own advisories. */}
        <BuildRow label="Audio decoder" value={daemon?.opus ?? (linkUp ? 'not reported' : '\u2014')} />
        <div className="setting-row">
          <div className="setting-text">
            <div>Status</div>
            <div className="small muted">{status?.binaryPath || '\u2026'}</div>
          </div>
          <span className={`daemon-status${linkUp ? ' up' : ''}`}>
            <Icon name={linkUp ? 'check_circle' : 'cloud_off'} size={15} />
            {linkUp ? 'connected' : 'not connected'}
          </span>
        </div>
        <ConfirmButton
          label="Restart daemon"
          question="Disconnect everything and restart nobilis?"
          confirmLabel="Restart"
          onConfirm={() => {
            void window.moho.restartDaemon()
            store.toast('info', 'Restarting nobilis\u2026')
          }}
        />
        {status && !status.available && (
          <p className="small" style={{ color: 'var(--warning)' }}>
            The nobilis binary wasn&apos;t found. Run <code>cargo build --release</code>, or start
            nobilis yourself.
          </p>
        )}
      </SettingsSection>
    </>
  )
}
