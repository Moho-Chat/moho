import { EditMenu, PictureMenu } from './components/EditMenu'
import { useEffect, useRef, useState } from 'react'
import { TitleBar } from './components/TitleBar'
import { BufferList } from './components/BufferList'
import { ServerRail } from './components/ServerRail'
import { ForumPane } from './components/ForumPane'
import { MessageList } from './components/MessageList'
import { MentionsInbox } from './components/MentionsInbox'
import { MentionsPage } from './components/MentionsPage'
import { disconnectedAccountIds, INVITATIONS_GROUP_ID, MENTIONS_GROUP_ID } from './lib/groups'
import { trayCount } from './lib/traycount'
import { Composer } from './components/Composer'
import { MembershipGate } from './components/MembershipGate'
import { NickList } from './components/NickList'
import { ColumnResizer, useColumnWidth } from './components/ColumnResizer'
import { ThreadPanel } from './components/ThreadPanel'
import { InvitePanel } from './components/InvitePanel'
import { SlackSignedIn } from './components/SlackSignedIn'
import { SteamFriendDialogs } from './components/SteamFriendDialogs'
import { VerificationDialog } from './components/VerificationDialog'
import { ProfileCard } from './components/ProfileCard'
import { ConversationTools, HEADER_TRAY_HOST } from './components/ConversationTools'
import { AccountsPanel } from './components/AccountsPanel'
import { SettingsPanel } from './components/settings/SettingsPanel'
import { JoinPanel } from './components/JoinPanel'
import { PeekBar, PeekView } from './components/PeekView'
import { Toasts } from './components/Toasts'
import { IncomingCallPanel } from './components/IncomingCallPanel'
import { TelegramRating } from './components/TelegramCall'
import { CallAudio, CallStage, ScreenPicker } from './components/CallStage'
import { CallWindowHost } from './components/stage/CallWindowHost'
import { StreamStage, StreamWindowHost } from './components/StreamStage'
import { SEARCH_PANE_HOST } from './components/SearchPane'
import { useAppearance } from './lib/useAppearance'
import { OPEN_SWITCHER } from './components/QuickSwitcher'
import { DeepLinkAccountModal } from './components/DeepLinkAccountModal'
import { EventCreatePanel, EventsPane } from './components/DiscordEvents'
import { DiscordModal } from './components/DiscordModal'
import { FileDrop } from './components/FileDrop'
import { TransferPanel } from './components/TransferPanel'
import { Icon, IconButton } from './components/Icon'
import { ConversationMenu } from './components/ConversationMenu'
import { watchDelta, watchedKickBuffers } from './lib/kickwatch'
import { useActiveBuffer, useChat, usePref, usePrefsReady, useStore } from './state/hooks'
import { RouteAccount } from './lib/route'
import { useDmCategories } from './state/useDmCategories'
import { bufferDisplayName, setHourFormat } from './lib/util'
import type { BufferEntry } from './state/store'
import { loadLocalEmotes, recoverMissingEmotes } from './lib/emotecache'
import { restoreMissingMedia } from './lib/mediarestore'
import { useShortcuts } from './lib/shortcuts'
import { useEscapeLayer } from './lib/layers'
import { installDialogFocus } from './lib/dialogs'
import { QuickSwitcher } from './components/QuickSwitcher'
import { ViewOnceViewer } from './components/ViewOnceViewer'
import { SignalCallPanel, SignalGroupCallPanel } from './components/SignalCallPanel'

export default function App(): JSX.Element {
  useShortcuts()
  useEffect(() => installDialogFocus(), [])
  // The full-page panels - Settings, Accounts, Downloads, Join - go away on
  // Escape like everything else that opens over the window, but underneath
  // whatever opened on top of them.
  const panelOpen = useChat((s) => s.activePanel !== '')
  useEscapeLayer(() => store.setActivePanel(''), panelOpen)
  const store = useStore()
  const prefsReady = usePrefsReady()
  // Every account's direct messages under a heading of its own.
  useDmCategories()
  const [booted, setBooted] = useState(false)

  const accounts = useChat((s) => s.accounts)
  const allBuffers = useChat((s) => s.buffers)
  const activePanel = useChat((s) => s.activePanel)
  const activeBufferId = useChat((s) => s.activeBufferId)
  // A call whose conversation is not the one on screen. The stage lives in
  // the conversation; this is the corner it retreats to.
  const activeCall = useChat((s) => s.activeCall)
  const activeGroupId = useChat((s) => s.activeGroupId)
  // A stream being watched, which walks away the same way a call does.
  const watching = useChat((s) => s.watching)
  const buffer = useActiveBuffer()
  // Shown in the corner only when the conversation it belongs to is not the
  // one being read - and not while a panel is covering the log either, since
  // that is walking away from it too.
  const callElsewhere = !!activeCall && (activeCall.bufferId !== activeBufferId || activePanel !== '')
  const streamPoppedOut = useChat((s) => s.streamPoppedOut)
  const watchMinimized = useChat((s) => s.watchMinimized)
  const streamElsewhere = !!watching && (watching.bufferId !== activeBufferId || activePanel !== '')

  const [sidebarFolded, setSidebarFolded] = usePref<boolean>('ui.sidebarFolded', false)
  // How the window looks, from the appearance settings: how large, how close
  // together, whether things move, how the clock is written.
  useAppearance()
  const [zoom] = usePref<number>('appearance.zoom', 1)
  const [density] = usePref<string>('appearance.density', 'cozy')
  const [reduceMotion] = usePref<boolean>('appearance.reduceMotion', false)
  // The two side columns, as they were last dragged.
  const [sidebarWidth, setSidebarWidth] = useColumnWidth('ui.sidebarWidth', 220)
  const [nicklistWidth, setNicklistWidth] = useColumnWidth('ui.nicklistWidth', 180)
  const [hourFormat] = usePref<string>('display.hourFormat', '24')
  setHourFormat(hourFormat)
  useEffect(() => window.moho.setZoom(zoom), [zoom])
  useEffect(() => {
    document.documentElement.dataset.density = density
    if (reduceMotion) document.documentElement.dataset.reduceMotion = ''
    else delete document.documentElement.dataset.reduceMotion
  }, [density, reduceMotion])
  const [userListFolded, setUserListFolded] = usePref<boolean>('ui.userListFolded', false)

  // What the tray says is waiting, which is whatever the rail would add up to:
  // the same rule, from the same lists, said to the main process whenever the
  // answer changes. Told only when it has, since most changes to the buffers
  // are not to what is waiting.
  const [trayMuted, setLegacyMutes] = usePref<string[]>('mutedBuffers', [])
  const [trayHidden] = usePref<string[]>('hiddenBuffers', [])
  const [trayMutedGroups] = usePref<string[]>('mutedGroups', [])
  const lastTray = useRef('')
  useEffect(() => {
    const disconnected = disconnectedAccountIds(accounts)
    const activeBuffers = allBuffers.filter((b) => !disconnected.has(b.accountId))
    const count = trayCount(activeBuffers, trayMuted, trayHidden, trayMutedGroups)
    const said = JSON.stringify(count)
    if (said === lastTray.current) return
    lastTray.current = said
    window.moho.setTrayUnread(count)
  }, [allBuffers, accounts, trayMuted, trayHidden, trayMutedGroups])
  // The mutes this window used to keep for itself go to the daemon, once the
  // conversations they name are known. Run again only if the list changes: what
  // could not be moved yet is asked about next launch, not in a loop.
  const migratingMutes = useRef(false)
  const haveBuffers = allBuffers.length > 0
  useEffect(() => {
    if (!haveBuffers || trayMuted.length === 0 || migratingMutes.current) return
    migratingMutes.current = true
    void store
      .migrateMutedBuffers(trayMuted)
      .then((keep) => {
        if (keep.length !== trayMuted.length) setLegacyMutes(keep)
      })
      .finally(() => {
        migratingMutes.current = false
      })
  }, [haveBuffers, trayMuted, store])
  const [savedBufferId] = usePref<string>('ui.activeBufferId', '')
  const [savedGroupId] = usePref<string>('ui.activeGroupId', '')

  // Boot once prefs have loaded, so the restored buffer selection is available
  // before the store asks nobilis for its backlog.
  useEffect(() => {
    if (!prefsReady || booted) return
    setBooted(true)
    void store.init(savedBufferId, savedGroupId)
    // What the daemon has already shrunk, asked for once. Without it every
    // Kick emote would be drawn at its full 500x500 once per session before
    // its small copy was noticed - the cache is on disk and outlives the
    // window, so there is no reason to rediscover it a megabyte at a time.
    void loadLocalEmotes()
    return () => store.dispose()
  }, [prefsReady, booted, savedBufferId, savedGroupId, store])

  // For the life of the window, and so its own effect: the one above is torn
  // down the moment `booted` flips, which took this listener with it.
  useEffect(() => recoverMissingEmotes(), [])
  useEffect(() => restoreMissingMedia(), [])

  /**
   * The mentions page is showing, so nothing in the window is scoped to one
   * conversation - the header face, the conversation's own tools and the
   * composer all belong to a buffer that is not on screen.
   */
  const onMentionsPage = activePanel === '' && activeGroupId === MENTIONS_GROUP_ID
  // The invitations page likewise stands where a conversation would, so nothing of the last one open is offered there.
  const onInvitations = activePanel === '' && activeGroupId === INVITATIONS_GROUP_ID
  const onPage = onMentionsPage || onInvitations
  // A room being looked into stands where the conversation would. It has no
  // buffer, so everything below that acts on the open conversation is off.
  const peek = useChat((s) => s.peek)
  const peeking = !!peek && activePanel === ''

  const activeAccountId = activePanel === '' && !onPage && !peeking && buffer ? buffer.accountId : null
  const lastReportedAccount = useRef<string | null | undefined>(undefined)
  // Tell main synchronously which account this window is showing before React
  // commits DOM for a strict conversation, so the C11 main guard never lags a frame.
  if (lastReportedAccount.current !== activeAccountId) {
    lastReportedAccount.current = activeAccountId
    window.moho?.setActiveAccount?.(activeAccountId)
  }

  // Which Kick channels are actually being watched, told to the daemon as it
  // changes. Kick counts watch time from an authenticated subscription and
  // only this side knows what is on screen - see lib/kickwatch.ts for why it
  // is exactly the open conversation plus anything playing video, and nothing
  // more.
  const linkUp = useChat((s) => s.linkUp)
  const watchedRef = useRef<string[]>([])
  useEffect(() => {
    if (!booted) return
    // The whole list, not just the open one: picture-in-picture plays a
    // channel that is deliberately not the conversation on screen, and
    // looking it up in a list of one would have silently skipped exactly the
    // case the scoping promises to cover.
    const serviceOf = (id: string): string | undefined =>
      accounts.find((a) => a.id === allBuffers.find((b) => b.id === id)?.accountId)?.service
    const now = watchedKickBuffers(
      allBuffers,
      activePanel === '' && !onPage && !peeking ? activeBufferId : '',
      watching?.bufferId,
      serviceOf
    )
    const { start, stop } = watchDelta(watchedRef.current, now)
    watchedRef.current = now
    for (const bufferId of stop) {
      void window.moho.rpc('setKickWatching', { bufferId, watching: false }).catch(() => {})
    }
    for (const bufferId of start) {
      // Quietly: a channel that is not live cannot be watched, which the
      // daemon answers rather than treats as a failure.
      void window.moho.rpc('setKickWatching', { bufferId, watching: true }).catch(() => {})
    }
  }, [booted, allBuffers, accounts, activeBufferId, activePanel, onPage, peeking, watching])

  // Tell the daemon which on-demand Kick/Twitch channel this window is
  // currently showing (and separately which one its stream player is playing)
  // so channels connect on demand and go idle an hour after nobody holds them.
  const shownChannelRef = useRef('')
  useEffect(() => {
    if (!booted || !linkUp) return
    const shownId = activePanel === '' && !onPage && !peeking ? activeBufferId : ''
    const shownBuf = allBuffers.find((b) => b.id === shownId)
    const next =
      shownBuf &&
      shownBuf.kind === 'channel' &&
      (shownBuf.accountId.startsWith('kick:') || shownBuf.accountId.startsWith('twitch:'))
        ? shownBuf.id
        : ''
    if (next === shownChannelRef.current) return
    shownChannelRef.current = next
    void window.moho.rpc('setChannelViewing', { viewerId: 'main', bufferIds: next ? [next] : [] }).catch(() => {})
  }, [booted, linkUp, allBuffers, activeBufferId, activePanel, onPage, peeking])

  const streamChannelRef = useRef('')
  useEffect(() => {
    if (!booted || !linkUp) return
    const watchId = watching?.bufferId ?? ''
    const watchBuf = allBuffers.find((b) => b.id === watchId)
    const next =
      watchBuf &&
      watchBuf.kind === 'channel' &&
      (watchBuf.accountId.startsWith('kick:') || watchBuf.accountId.startsWith('twitch:'))
        ? watchBuf.id
        : ''
    if (next === streamChannelRef.current) return
    streamChannelRef.current = next
    void window.moho
      .rpc('setChannelViewing', { viewerId: 'stream:main', bufferIds: next ? [next] : [] })
      .catch(() => {})
  }, [booted, linkUp, allBuffers, watching])

  // Re-assert on daemon reconnect so the daemon never loses track of what is open.
  useEffect(() => {
    if (!booted || !linkUp) return
    if (shownChannelRef.current) {
      void window.moho.rpc('setChannelViewing', { viewerId: 'main', bufferIds: [shownChannelRef.current] }).catch(() => {})
    }
    if (streamChannelRef.current) {
      void window.moho
        .rpc('setChannelViewing', { viewerId: 'stream:main', bufferIds: [streamChannelRef.current] })
        .catch(() => {})
    }
  }, [booted, linkUp])

  const openThread = useChat((s) => s.openThread)

  // A pane has the window: one that was opened, or - with no account yet -
  // the page for adding the first.
  const paneOpen = activePanel !== '' || accounts.length === 0
  // Theatre: the lists either side fold for a stream being watched in this conversation, and come back when it
  // stops or the conversation changes. The server rail stays.
  const [theatre] = usePref<boolean>('ui.theatre', false)
  const theatreOn = theatre && !!watching && !streamElsewhere && !streamPoppedOut && !watchMinimized
  // Nor on the mentions page, which has no channels to list: it brings its own list of places.
  const sidebarShown = !sidebarFolded && !paneOpen && !theatreOn && !onMentionsPage

  // A stale restored id is harmless: it simply resolves to no buffer and the
  // empty state shows, exactly as it would for "".
  // A stream's chat has no member list until somebody has spoken: the column would be a heading over nothing.
  const nobodyListed = useChat((s) => (s.presenceByBuffer[activeBufferId]?.length ?? 0) === 0)
  const streamService = accounts.find((a) => a.id === buffer?.accountId)?.service
  const noMemberList = (streamService === 'kick' || streamService === 'twitch') && nobodyListed
  const showNickList =
    !userListFolded && !theatreOn && !noMemberList && activePanel === '' && !onPage && !peeking && buffer?.kind === 'channel'

  const searchShown = useChat((s) => s.searchPane) && activePanel === '' && !onPage && !peeking && !!buffer

  const headerTitle =
    peeking
      ? `Looking · ${peek?.name || peek?.alias || ''}`
      : activePanel === 'accounts' || activePanel === 'settings' || activePanel === 'downloads'
        ? 'Settings'
        : activePanel === 'join'
        ? 'Add or join'
        : onMentionsPage
          ? 'Mentions'
          : onInvitations
          ? 'Invitations'
          : buffer
            ? bufferDisplayName(buffer.name)
            : ''

  return (
    <div className="app" style={{ '--sidebar-width': `${sidebarWidth}px`, '--nicklist-width': `${nicklistWidth}px` } as React.CSSProperties}>
      <TitleBar />

      <div className="app-body">
        {/* The servers are always here (#339): they are how the window is got
            around, and a pane that hid them left only its own close button as
            the way out. */}
        <ServerRail />
        {/* The channel list is not: it folds away by hand, and gives its room
            up whenever a pane - Settings, Accounts, Downloads, "+" - has the
            window, since nothing in it belongs to what the pane is showing. */}
        {sidebarShown && (
          <>
            <div className="sidebar">
              <BufferList />
            </div>
            <ColumnResizer width={sidebarWidth} onWidth={setSidebarWidth} min={160} max={520} grows="right" label="Channel list width" />
          </>
        )}

        <RouteAccount.Provider value={buffer ? buffer.accountId : undefined}>
        <div className="main-column">
          <div className="main-header">
            {/* Not while a pane has folded the list for itself: there is nothing for it to fold. */}
            {!paneOpen && !onMentionsPage && (
              <IconButton
                name={sidebarFolded ? 'chevron_right' : 'chevron_left'}
                title={sidebarFolded ? 'Show channel list' : 'Hide channel list'}
                onClick={() => setSidebarFolded(!sidebarFolded)}
              />
            )}
            {/* A conversation is headed by whoever it is with, the same way
                its row in the list is - the picture and the name together,
                and both are the way into its menu. The row in the list is
                somewhere you go to find a conversation; this is where you
                already are when you want to do something to the one you are
                reading. */}
            {activePanel === '' && !onPage && !peeking && buffer ? (
              <ConversationMenu buffer={buffer} />
            ) : (
              <span className="main-header-title ellipsis">{headerTitle}</span>
            )}

            {/* The face, the search and the call button all act on the open
                conversation, which the mentions page is not showing - leaving
                them there would offer to search a channel that isn't on
                screen. */}
            {activePanel === '' && !onPage && !peeking && buffer && (
              <ConversationTools buffer={buffer} />
            )}

            {/* The inbox is about everywhere rather than about this
                conversation, so it sits outside the conversation's own tools -
                but beside them, because the header is where the things you
                glance at live. Shown on every page for the same reason: a
                mention does not stop mattering because you are reading a
                direct message. */}
            {activePanel === '' && <MentionsInbox />}

            {activePanel === '' && !onPage && !peeking && buffer?.kind === 'channel' && (
              <IconButton
                name="group"
                title={noMemberList ? 'Nobody to list yet: it fills as people talk' : userListFolded ? 'Show members' : 'Hide members'}
                disabled={noMemberList}
                className={userListFolded || noMemberList ? undefined : 'active'}
                onClick={() => setUserListFolded(!userListFolded)}
              />
            )}

            {/* Beside the member list toggle rather than among the
                conversation's own tools: both of these are about how this
                conversation is being shown, not about the conversation. Last,
                because it is the one that opens something. */}
            {activePanel === '' && !onPage && !peeking && buffer && <PopOutButton buffer={buffer} />}
            {(activePanel !== '' || peeking) && (
              <IconButton
                name="close"
                title={peeking ? 'Stop looking' : 'Back to chat'}
                onClick={() => (peeking ? store.stopPeek() : store.setActivePanel(''))}
              />
            )}
          </div>

          {/* Where a narrow header's other tools are laid out when asked for: see ConversationTools. */}
          <div className="header-tray" id={HEADER_TRAY_HOST} />

          <div className="main-body">
            <Body
              activePanel={activePanel}
              hasAccounts={accounts.length > 0}
              hasBuffer={!!activeBufferId}
              activeGroupId={activeGroupId}
              peeking={peeking}
            />
          </div>

          {/* Where the box would be: what this pane is, and the way in. */}
          {peeking && <PeekBar />}

          {/* No box while looking: there is nobody here to say it as. */}
          {activePanel === '' && !peeking && activeBufferId !== '' && !onPage && (
            <>
              {/* Above the box, saying why it will not work here yet. */}
              {buffer && <MembershipGate buffer={buffer} />}
              {/* A forum has no box: what is said in it is said in a post. */}
              {!buffer?.forum && <Composer />}
            </>
          )}
        </div>

        {/* A thread stands where the member list would, and closes it while
            it is open: both are a column beside the conversation, and two of
            them at once leaves the conversation itself too narrow to read. */}
        {openThread && (
          <>
            <div className="divider-v" />
            <ThreadPanel />
          </>
        )}

        {/* What a search found stands there too, for as long as it has anything: beside the log it is
            about, so a result can be gone to and the next one tried. */}
        {!openThread && searchShown && (
          <>
            <div className="divider-v" />
            <div className="search-pane" id={SEARCH_PANE_HOST} />
          </>
        )}

        {!openThread && !searchShown && showNickList && (
          <>
            <ColumnResizer width={nicklistWidth} onWidth={setNicklistWidth} min={140} max={420} grows="left" label="Member list width" />
            <div className="nicklist-pane">
              <NickList />
            </div>
          </>
        )}
        </RouteAccount.Provider>
      </div>

      {/* Over everything: an answer to something just asked. */}
      <ProfileCard />

      {/* Over everything, because a verification can now start somewhere
          else entirely - another of your sessions, or another person in a
          room you share - and a dialog only the account panel can show is a
          request nobody can answer. */}
      <VerificationDialog />
      <SteamFriendDialogs />
      <SlackSignedIn />

      {/* Over everything: a call arrives while you are looking elsewhere. */}
      <IncomingCallPanel />
      <TelegramRating />
      {/* A Matrix call rings here too, but is answered by this window rather
          than by the daemon - the media is the window's. */}
      <ScreenPicker />
      {/* A form a Discord bot asked for. Over everything, because it is the
          answer to something just pressed and it expires. */}
      <DiscordModal />
      {/* A guild's events, and making one: over everything, opened from
          its channel list. */}
      <EventsPane />
      <EventCreatePanel />
      {/* Where a call goes when you walk away from it: a corner of its own,
          the way a phone keeps the picture in the corner. In the conversation
          it belongs to it sits above the log instead - see MessageList - so
          the two are never both on screen. */}
      {callElsewhere && <CallStage mode="pip" />}
      {/* The call's sound, played from here whatever is drawing its pictures,
          and the window a call can be popped out into. */}
      <CallAudio />
      <CallWindowHost />
      {/* A stream keeps playing when you go and read something else, and goes
          to the same corner - it is the same surface, differently fed. */}
      {streamElsewhere && !streamPoppedOut && <StreamStage mode="pip" />}
      {/* Or out of moho altogether, in a window of its own. */}
      <StreamWindowHost />
      {/* Over everything for the same reason: a file is offered while you are
          reading something else, and often in a conversation you are not. */}
      <TransferPanel />
      <FileDrop />
      <ViewOnceViewer />
      <SignalCallPanel />
      <SignalGroupCallPanel />
      <Toasts />
      <QuickSwitcher />
      <DeepLinkAccountModal />
      <EditMenu />
      <PictureMenu />
    </div>
  )
}

/**
 * Sends this conversation to a window of its own, or raises the one it has.
 *
 * One window per conversation: two views of the same channel would each mark
 * it read and each have an opinion about where its window belongs, so asking
 * again for one that is already out brings it forward instead.
 */
function PopOutButton({ buffer }: { buffer: BufferEntry }): JSX.Element {
  const store = useStore()
  const popouts = useChat((s) => s.popouts)
  const out = popouts.open.includes(buffer.id)
  return (
    <IconButton
      name="open_in_new"
      title={out ? 'Show this conversation’s window' : 'Watch this in a window of its own'}
      className={out ? 'active' : undefined}
      onClick={() => store.popOut(buffer.id)}
    />
  )
}

function Body({
  activePanel,
  hasAccounts,
  hasBuffer,
  activeGroupId,
  peeking
}: {
  activePanel: string
  hasAccounts: boolean
  hasBuffer: boolean
  activeGroupId: string
  peeking: boolean
}): JSX.Element {
  const activeBuffer = useActiveBuffer()
  // Settings, with Accounts and Downloads as pages of it. Above the
  // no-accounts case below: a finished download is still worth looking at on
  // a machine whose accounts have since been removed.
  if (activePanel === 'settings' || activePanel === 'accounts' || activePanel === 'downloads') {
    return <SettingsPanel page={activePanel} />
  }
  // With no accounts at all, the accounts panel is the only useful thing to
  // show - there is nothing to chat in yet.
  if (!hasAccounts) return <AccountsPanel />
  if (activePanel === 'join') return <JoinPanel />
  // A room being looked into: the pane's own view, with nothing to type into.
  if (peeking) return <PeekView />
  // The mentions page replaces the log rather than sitting beside it: it is a
  // list of places to go, and every row leads into a conversation.
  if (activeGroupId === MENTIONS_GROUP_ID) return <MentionsPage />
  // An invitation stands where the conversation would, because it is the
  // conversation being offered.
  if (activeGroupId === INVITATIONS_GROUP_ID) return <InvitePanel />
  // A forum is a list of posts, not a log.
  if (hasBuffer && activeBuffer?.forum) return <ForumPane buffer={activeBuffer} />
  if (hasBuffer) return <MessageList />
  return <NothingOpen />
}

/**
 * Nothing is open: the two things there are to do about that, offered, rather than a sentence saying so.
 */
function NothingOpen(): JSX.Element {
  const store = useStore()
  return (
    <div className="placeholder nothing-open">
      <span className="nothing-open-mark">
        <Icon name="forum" size={30} />
      </span>
      <span className="nothing-open-title">Nothing is open</span>
      <span className="small muted">Pick a conversation from the list, or:</span>
      <div className="nothing-open-actions">
        <button type="button" className="button primary" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_SWITCHER))}>
          <Icon name="search" size={16} /> Go to a conversation
          <kbd>Ctrl K</kbd>
        </button>
        <button type="button" className="button" onClick={() => store.setActivePanel('join')}>
          <Icon name="add" size={16} /> Add or join
        </button>
      </div>
    </div>
  )
}

