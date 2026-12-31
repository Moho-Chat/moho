import { useMediaUrl } from '../lib/route'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { bufferLink } from '../lib/bufferlink'
import { Icon, IconButton, ServiceMark } from './Icon'
import { ContextMenu, useContextMenu, type MenuEntry } from './ContextMenu'
import { bufferMenuEntries } from '../lib/buffermenu'
import { notifyLevelsFor, type NotifyLevel } from '../lib/notifylevels'
import { UserFooter } from './UserFooter'
import { GuildVoice, VoiceChannelRow, useGuildVoiceChannels, type RowFiling } from './VoiceChannels'
import { StoatVoiceWho } from './StoatVoiceWho'
import { SteamVoiceRooms } from './SteamVoiceRooms'
import { VoicePanel } from './VoicePanel'
import { presenceClass, presenceLabel } from '../lib/presence'
import { activityLabel, dmActivity } from '../lib/activity'
import { ActivityLine } from './ActivityLine'
import { steamCategoryId, parseSteamCategory } from '../lib/steamgroups'
import {
  folderAssignment,
  folderCategories,
  folderOrder,
  isPendingCategory,
  parseTelegramCategory,
  pendingCategoryId
} from '../lib/telegramfolders'
import { NamePrompt } from './NamePrompt'
import { useChat, useComfy, useIdSetPref, useInvitations, useMapPref, usePref, useServerSettings, useStore } from '../state/hooks'
import {
  compareInBand,
  disconnectedAccountIds,
  dmGroup,
  DM_GROUP_ID,
  isDirectMessage,
  isMutedBuffer,
  INVITATIONS_GROUP_ID,
  MENTIONS_GROUP_ID,
  PINNED_GROUP_ID,
  pinnedGroup,
  waitingCount,
  visibleGroups,
  type RailGroup
} from '../lib/groups'
import { isJoining, type BufferEntry } from '../state/store'
import type { BufferGroup } from '../../../shared/wire'
import {
  bufferDisplayName,
  bufferKindGlyph,
  serviceRoomGlyph,
  classes,
  serviceIcon,
  serviceLabel
} from '../lib/util'
import type { Account, Member } from '../../../shared/wire'
import { Avatar } from './Avatar'
import { currentInvitation } from '../lib/invitations'
import {
  arrangedHere,
  categoryKey,
  LOOSE_KEY,
  moveChannel,
  reorderCategories,
  sections,
  type CategorySection,
  type ChannelDrop,
  type ChannelRow,
  type CustomCategory
} from '../lib/categories'

/**
 * Buffers grouped under a collapsible header per account, rather than one flat
 * list - "which service" is first-class everywhere else in this client, so the
 * sidebar reads that way too. Discord channels get a second level of grouping
 * per guild, because a single guild can easily carry 30+ text channels that
 * would otherwise flood every other account's rows.
 */
/**
 * What is being carried in the channel list.
 *
 * Two things can be, and they end on the same heading: a heading being put in
 * a new position, and a channel being put under one. Tagged rather than
 * guessed from the payload, because the heading has to know which it is being
 * offered before it decides whether to take it.
 */
interface Dragged {
  kind: 'category' | 'buffer'
  /** A heading's key, or a channel row's. */
  id: string
}

const NO_ASSIGNMENT: Record<string, string> = {}

export function BufferList(): JSX.Element {
  const store = useStore()
  const buffers = useChat((s) => s.buffers)
  const accounts = useChat((s) => s.accounts)
  const activeBufferId = useChat((s) => s.activeBufferId)
  const groups = useChat((s) => s.groups)
  const activeGroupId = useChat((s) => s.activeGroupId)
  const voiceSessions = useChat((s) => s.voiceSessions)
  const presence = useChat((s) => s.presenceByBuffer)
  const popouts = useChat((s) => s.popouts)
  const activeInvitationKey = useChat((s) => s.activeInvitationKey)

  const [pinned, togglePin, isPinned] = useIdSetPref('pinnedBuffers')
  const [muted] = useIdSetPref('mutedBuffers')
  const [hidden, , isHidden] = useIdSetPref('hiddenBuffers')
  const [mutedGroups] = usePref<string[]>('mutedGroups', [])
  // Headings a person made, per rail entry, and which channel goes under
  // which. Kept here rather than in the daemon: a heading you invented is not
  // something any other client of the same account would agree about.
  const [customCats, setCustomCats] = useMapPref<CustomCategory[]>('customCategories')
  const [assignment, setAssignments] = usePref<Record<string, string>>('channelCategory', NO_ASSIGNMENT)
  const setAssignment = (key: string, place: string): void => setAssignments({ ...assignment, [key]: place })
  const [categoryOrder, setCategoryOrder] = useMapPref<string[]>('categoryOrder')
  // What was changed about a server's own arrangement: the headings of its that were taken away, and the channels put in
  // an order of one's own. Only here; see lib/categories.ts.
  const [removedCategories, setRemovedCategories] = useMapPref<string[]>('removedCategories')
  const [channelOrder, setChannelOrder] = useMapPref<string[]>('channelOrder')
  const [, toggleCollapsed, isCollapsed] = useIdSetPref('collapsedCategories')
  const [, setHidden] = usePref<string[]>('hiddenBuffers', [])

  const disconnected = useMemo(() => disconnectedAccountIds(accounts), [accounts])
  const visible = useMemo(
    () => buffers.filter((b) => !hidden.includes(b.id) && !disconnected.has(b.accountId)),
    [buffers, hidden, disconnected]
  )
  const activeGroups = useMemo(
    () => groups.filter((g) => !disconnected.has(g.accountId)),
    [groups, disconnected]
  )

  // A stale selection (a guild that went away, a first run) resolves to the
  // first entry rather than an empty pane. The pinned page is added the same
  // way the rail adds it, so both agree on what is selectable.
  const shownGroups = useMemo(() => {
    const list: RailGroup[] = [...visibleGroups(activeGroups, visible)]
    if (visible.some(isDirectMessage)) list.push(dmGroup())
    if (visible.some((b) => pinned.includes(b.id))) list.push(pinnedGroup())
    return list
  }, [activeGroups, visible, pinned])
  /**
   * The mentions page has no rail tile and belongs to no server, so there is
   * no group for this pane to show.
   *
   * Called out rather than left to the fallback below, which exists for a
   * selection that has gone stale and lands on the first entry. That is right
   * for a guild that was left, and wrong here: the mentions page is a real
   * destination, and falling back filled the sidebar with an unrelated
   * server's channels and put its account on the plaque - an identity nobody
   * had selected.
   */
  const onMentionsPage = activeGroupId === MENTIONS_GROUP_ID
  /**
   * Where to go when the selected entry is no longer in the rail.
   *
   * Whatever is being read, if it is still somewhere. An account's tile
   * disappears the moment its first direct message arrives - its buffers now
   * live on the shared direct messages page rather than in the account, and
   * that is what the tile was for - so a conversation open at the time would
   * otherwise take the pane to whichever server happens to sit first in the
   * rail. Being moved to an unrelated server because somebody sent a message
   * is a worse answer than any of the alternatives.
   *
   * A direct message's own group is folded away in the rail, so it answers
   * with the page that replaced it.
   */
  const openBufferGroup = useMemo(() => {
    const open = buffers.find((b) => b.id === activeBufferId && !disconnected.has(b.accountId))
    if (!open) return undefined
    return isDirectMessage(open) ? DM_GROUP_ID : open.groupId
  }, [buffers, activeBufferId, disconnected])

  // The invitations page is selected the same way the mentions page is: a rail
  // entry with no group behind it. Without this the lookup below fails to find
  // it, falls back to some real group, and the effect writes that back - so
  // choosing it landed on whichever server happened to be first. Only while
  // something is waiting: with nothing left the page has nothing to say, and
  // falling back is the way off it.
  const invitations = useInvitations()
  const onInvite = activeGroupId === INVITATIONS_GROUP_ID && invitations.length > 0
  const shownInvitation = currentInvitation(invitations, activeInvitationKey)

  const activeGroup =
    onMentionsPage || onInvite
      ? undefined
      : shownGroups.find((g) => g.id === activeGroupId) ||
        shownGroups.find((g) => g.id === openBufferGroup) ||
        shownGroups[0]
  /**
   * Settles a selection that had to be resolved by falling back.
   *
   * Without this the fallback is re-run on every render, so the pane sits on
   * a group nothing has actually selected and moves the moment the rail
   * changes shape - a direct message arriving is enough, since it adds an
   * entry and can take an account's own tile away. Writing the answer back
   * once means the next change has a real selection to keep.
   */
  useEffect(() => {
    if (onMentionsPage || onInvite || !activeGroup) return
    if (activeGroup.id !== activeGroupId) store.selectGroup(activeGroup.id)
  }, [activeGroup, activeGroupId, onMentionsPage, onInvite, store])

  const isPinnedPage = activeGroup?.id === PINNED_GROUP_ID
  const isDmPage = activeGroup?.id === DM_GROUP_ID
  // A Steam account's own page: its friends sit under the folders Steam keeps for the account.
  const steamPage = activeGroup?.kind === 'account' && accounts.find((a) => a.id === activeGroup.accountId)?.service === 'steam'
  // A Telegram account's own page: its conversations sit under the chat folders the account keeps, which are kept in step
  // with the categories both ways.
  const telegramPage = activeGroup?.kind === 'account' && accounts.find((a) => a.id === activeGroup.accountId)?.service === 'telegram'
  /** A Signal account's page: its chat folders are drawn as Telegram's are, and changed only on the phone. */
  const signalPage = activeGroup?.kind === 'account' && accounts.find((a) => a.id === activeGroup.accountId)?.service === 'signal'
  const folderPage = telegramPage || signalPage
  const pageService = accounts.find((a) => a.id === activeGroup?.accountId)?.service
  /** Any channel of this page can go anywhere on it, and any heading can be taken away. */
  const arrangedPage = arrangedHere(activeGroup, pageService)
  const arranged = useMemo(
    () =>
      arrangedPage && activeGroup
        ? { removed: removedCategories[activeGroup.id] ?? [], channels: channelOrder[activeGroup.id] ?? [] }
        : undefined,
    [arrangedPage, activeGroup, removedCategories, channelOrder]
  )
  /**
   * Whose identity the plaque shows.
   *
   * The direct-messages and pinned pages deliberately belong to no account -
   * they gather conversations from every service - so there is no group
   * account to read. Falling back to the account of whatever is open keeps
   * the plaque present on those pages, which matters beyond the name on it:
   * the microphone and speaker buttons live there, and losing them because
   * of which page you happen to be on leaves no way to mute during a call.
   */
  const activeBuffer = buffers.find((b) => b.id === activeBufferId)
  const groupAccount =
    // The mentions page is nobody's: it gathers every service, and the fallback
    // chain below would put the account of whatever happens to be open behind
    // it onto the plaque. The one exception is a live call - the microphone and
    // speaker buttons live on the plaque and nowhere else, and taking them away
    // because of which page is open leaves no way to mute mid-call.
    onMentionsPage && voiceSessions.length === 0
      ? undefined
      : (accounts.find((a) => a.id === activeGroup?.accountId) ??
        (onInvite ? accounts.find((a) => a.id === shownInvitation?.accountId) : undefined) ??
        accounts.find((a) => a.id === activeBuffer?.accountId && !a.disconnected) ??
        accounts.find((a) => !a.disconnected) ??
        accounts[0])

  /**
   * What the pane lists, in reading order: pinned first, then direct messages,
   * then channels. Direct messages go by most recent activity; channels hold
   * their place (see `compareInBand`).
   *
   * The pinned page is the same list unfiltered by group - a pin is a
   * cross-service shortcut, so its page is the one place they all appear
   * together.
   */
  const groupBuffers = useMemo(() => {
    if (!activeGroup) return []
    const inScope = isPinnedPage
      ? visible.filter((b) => pinned.includes(b.id))
      : isDmPage
        ? visible.filter(isDirectMessage)
        : visible.filter((b) => b.groupId === activeGroup.id)

    // Server buffer above everything; then favourites and pins, DMs,
    // channels, and last whatever the account has pushed down.
    //
    // A favourite sits with the pins because it is the same intent said in a
    // different place: the pin was made in this window, the favourite on the
    // account - very likely in another client - and somebody who starred four
    // rooms in Element expects to find them at the top here too. Low priority
    // is the same idea pointing the other way, and it loses to a pin made
    // here: an explicit local gesture beats a filing decision made elsewhere.
    const band = (b: BufferEntry): number => {
      if (b.kind === 'server') return 0
      if (!isPinnedPage && (pinned.includes(b.id) || b.favourite)) return 1
      if (b.lowPriority) return 4
      if (b.kind === 'dm') return 2
      return 3
    }
    return [...inScope].sort((a, b) => band(a) - band(b) || compareInBand(a, b))
  }, [visible, activeGroup, isPinnedPage, isDmPage, pinned])

  /**
   * The rows, under their headings.
   *
   * Every page can have them, the pinned and direct-message pages included.
   * They were left out on the grounds that each is already one flat idea, but
   * that is exactly backwards for the pages that gather everything: a guild's
   * channels arrive sorted into the server's own categories, while the direct
   * message page is one undifferentiated column of every conversation on
   * every service, which is where a person most wants to impose some order.
   *
   * Ordinary channels sort by the service's own position within a heading,
   * since that is the order the server arranged them in and the reason it
   * supplies one. The gathered pages keep the order they were sorted into.
   */
  /**
   * The headings this page draws under its own, and where each conversation is filed.
   *
   * A Steam account's own page has Steam's folders for the account, as its own client lists them
   * (without the "Steam - " some carry), and each friend is under the one Steam has them in:
   * what Steam says wins over anything filed here, and a change made here is made on Steam. Every
   * other page has the headings somebody made.
   */
  const [naming, setNaming] = useState<{ id: string; name: string } | null>(null)
  const [makingFolder, setMakingFolder] = useState(false)
  const steamGroups = useChat((s) => s.steamGroups)
  const steamFolders = useMemo<CustomCategory[]>(
    () =>
      steamPage && activeGroup
        ? (steamGroups[activeGroup.accountId] ?? [])
            .map((g) => ({ id: steamCategoryId(activeGroup.accountId, g.id), name: g.name.replace(/^Steam - /, '').trim() }))
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [steamPage, activeGroup, steamGroups]
  )
  const telegramFolders = useChat((s) => s.telegramFolders)
  /** Categories made on this page that are not Telegram folders yet: Telegram keeps no empty one. */
  const [pendingFolders, setPendingFolders] = useState<CustomCategory[]>([])
  const tgFolders = useMemo(() => (folderPage && activeGroup ? (telegramFolders[activeGroup.accountId] ?? []) : []), [folderPage, activeGroup, telegramFolders])
  const myCategories = useMemo(
    () =>
      steamPage
        ? steamFolders
        : folderPage && activeGroup
          ? [...folderCategories(activeGroup.accountId, tgFolders), ...pendingFolders.filter((p) => p.id.startsWith(`tfnew:${activeGroup.accountId}:`))]
          : activeGroup
            ? (customCats[activeGroup.id] ?? [])
            : [],
    [steamPage, steamFolders, telegramPage, activeGroup, tgFolders, pendingFolders, customCats]
  )
  const viewAssignment = useMemo(() => {
    if (folderPage && activeGroup) return folderAssignment(activeGroup.accountId, tgFolders, groupBuffers)
    if (!steamPage || !activeGroup) return assignment
    const folders = [...(steamGroups[activeGroup.accountId] ?? [])].sort((a, b) => a.id - b.id)
    const next = { ...assignment }
    for (const b of groupBuffers) {
      if (b.kind !== 'dm' || !b.remoteId) continue
      const home = folders.find((g) => g.members.includes(b.remoteId!))
      if (home) next[b.id] = steamCategoryId(activeGroup.accountId, home.id)
      else delete next[b.id]
    }
    return next
  }, [steamPage, telegramPage, tgFolders, activeGroup, steamGroups, assignment, groupBuffers])
  /** Files a conversation under a heading: on Steam for a Steam page, on Telegram for a Telegram one, in the preferences for the rest. */
  const fileBuffer = (bufferId: string, categoryId: string): void => {
    if (signalPage) {
      store.toast('info', "Signal's chat folders are made and changed on the phone")
      return
    }
    if (steamPage) {
      store.moveSteamFriend(bufferId, parseSteamCategory(categoryId)?.groupId ?? null)
    } else if (telegramPage) {
      const pending = pendingFolders.find((p) => p.id === categoryId)
      if (pending) {
        // The first conversation in it is what makes it a folder on Telegram.
        void store.createTelegramFolder(bufferId, pending.name).then((made) => {
          if (made) setPendingFolders((list) => list.filter((p) => p.id !== categoryId))
        })
      } else {
        store.fileTelegramChat(bufferId, parseTelegramCategory(categoryId)?.folderId ?? null)
      }
    } else {
      setAssignment(bufferId, categoryId)
    }
  }

  const guildVoice = useGuildVoiceChannels(activeGroup)
  const stoatVoice = useChat((s) => s.stoatVoice)
  const grouped = useMemo(() => {
    if (!activeGroup) return null
    // Telegram's own order stands on its page: a heading dragged here is moved there, and comes back in that order.
    const list = sections(groupBuffers, myCategories, viewAssignment, folderPage ? [] : (categoryOrder[activeGroup.id] ?? []), guildVoice, activeGroup.id, arranged)
    // The gathered pages keep the order they were sorted into, and an arranged one is in its own.
    if (steamPage || folderPage) for (const s of list) s.rows.sort((a, b) => (a.buffer?.position || 0) - (b.buffer?.position || 0))
    return list
  }, [activeGroup, steamPage, folderPage, groupBuffers, myCategories, viewAssignment, categoryOrder, guildVoice, arranged])

  const isEffectivelyMuted = (buffer: BufferEntry): boolean =>
    isMutedBuffer(buffer, muted, mutedGroups)

  const { menu: groupMenu, open: openGroupMenuAt, close: closeGroupMenu } = useContextMenu()
  const settings = useServerSettings(activeGroup, groupMenu ? 'menu' : 'page')
  const [catMenu, setCatMenu] = useState<{ x: number; y: number; section: CategorySection } | null>(null)

  const writeCategories = (next: CustomCategory[]): void => {
    if (activeGroup) setCustomCats(activeGroup.id, next)
  }

  const openGroupMenu = (e: React.MouseEvent): void => openGroupMenuAt(e)

  // The Discord guild on screen, if it is one: where events come from.
  const eventGuild =
    activeGroup?.kind === 'guild' && activeGroup.accountId?.startsWith('discord:')
      ? { accountId: activeGroup.accountId, guildId: activeGroup.id.split('|guild:')[1] ?? '' }
      : null
  const eventCounts = useChat((s) => s.discordEventCounts)
  const eventCount = eventGuild ? (eventCounts[`${eventGuild.accountId}|${eventGuild.guildId}`] ?? 0) : 0
  const liveEvents = useChat((s) => s.discordLiveEvents)
  const dismissedLive = useChat((s) => s.dismissedLiveEvents)
  const live = eventGuild
    ? (liveEvents[`${eventGuild.accountId}|${eventGuild.guildId}`] ?? []).filter((e) => !dismissedLive.includes(e.id))
    : []
  /** Whether the name above the list has anything to open. */
  const hasGroupMenu = !!(grouped || eventGuild || settings)
  useEffect(() => {
    if (eventGuild?.guildId) void store.refreshEventCount(eventGuild.accountId, eventGuild.guildId)
  }, [store, eventGuild?.accountId, eventGuild?.guildId])
  const openCategoryMenu = (e: React.MouseEvent, section: CategorySection): void => {
    e.preventDefault()
    setCatMenu({ x: e.clientX, y: e.clientY, section })
  }

  const renderRow = (b: BufferEntry, filing: RowFiling, folded = false): JSX.Element => (
    <Fragment key={b.id}>
    <BufferRow
      buffer={b}
      active={b.id === activeBufferId}
      muted={isEffectivelyMuted(b)}
      pinned={isPinned(b.id)}
      accounts={accounts}
      // The pinned page gathers rooms from every service, so each says which
      // one it is from - `#general` on Discord and on IRC look the same
      // otherwise. A conversation with a person keeps their face instead.
      showServiceIcon={isPinnedPage && b.kind !== 'dm'}
      // Already on the page being shown; keep the rail where it is. A room
      // still being joined has nothing behind it to select - it exists in
      // this window only - so the row is there to be seen rather than opened.
      onSelect={() => !isJoining(b) && void store.selectBuffer(b.id, false)}
      onTogglePin={() => togglePin(b.id)}
      // How much it may interrupt. Written where the service keeps it - the
      // account for Matrix, Discord, Stoat, Steam and Telegram, the daemon for
      // the rest - and read back from there, so a change made on a phone shows
      // here and the row never claims what the account does not hold.
      notifyLevels={notifyLevelsFor(accounts.find((a) => a.id === b.accountId)?.service, b)}
      onSetNotify={(level) => void store.setNotifyLevel(b.id, level)}
      onToggleAutojoin={
        b.kind === 'channel' && accounts.find((a) => a.id === b.accountId)?.service === 'irc'
          ? () => store.toggleAutojoin(b.accountId, bufferDisplayName(b.name))
          : undefined
      }
      autojoins={store.autojoins(b.accountId, bufferDisplayName(b.name))}
      onToggleChannelAutojoin={
        b.kind === 'channel' && (b.accountId.startsWith('kick:') || b.accountId.startsWith('twitch:'))
          ? () => void store.setChannelAutojoin(b.id, !b.autojoin)
          : undefined
      }
      onToggleNotifyLive={
        b.kind === 'channel' && (b.accountId.startsWith('kick:') || b.accountId.startsWith('twitch:'))
          ? () => void store.setChannelNotifyLive(b.id, !b.notifyLive)
          : undefined
      }
      // Which spaces this account has, so a room can be put in one. Matrix
      // only: a Discord guild is not something a channel is moved between.
      spaces={groups.filter((g) => g.kind === 'space' && g.accountId === b.accountId)}
      onSpace={(spaceId, child) =>
        void store
          .setMatrixSpaceChild(spaceId, b.id, child)
          .catch((e: Error) => store.toast('error', e.message))
      }
      onWatch={
        b.kind === 'channel' && (b.accountId.startsWith('kick:') || b.accountId.startsWith('twitch:'))
          ? () => store.watchStream(b.id)
          : undefined
      }
      onStopWatching={() => store.stopWatching()}
      onOpenInBrowser={
        b.kind === 'channel' && b.accountId.startsWith('kick:')
          ? () => void window.moho.openExternal(`https://kick.com/${bufferDisplayName(b.name)}`)
          : b.kind === 'channel' && b.accountId.startsWith('twitch:')
            ? () => void window.moho.openExternal(`https://twitch.tv/${bufferDisplayName(b.name)}`)
            : undefined
      }
      onHide={() => hideBuffer(b.id)}
      onClose={() => void store.closeBuffer(b.id)}
      inCall={voiceSessions.some((s) => s.bufferId === b.id)}
      status={dmStatus(b, presence, buffers)}
      onCall={() => void store.callBuffer(b.id)}
      onHangUp={() => void store.leaveVoice(b.accountId)}
      poppedOut={popouts.open.includes(b.id)}
      onPopOut={() => store.popOut(b.id)}
      onDock={() => store.dock(b.id)}
      onMarkUnread={() => void store.markUnread(b.id)}
      onTag={(tag, on) => void store.setRoomTag(b.id, tag, on)}
      filing={filing}
    />
    {/* Who is in a Stoat or Fluxer voice channel, or a Slack conversation's huddle, under it. */}
    {(((b.accountId.startsWith('stoat:') || b.accountId.startsWith('fluxer:')) && b.nameIcon === 'volume_up') || b.accountId.startsWith('slack:')) && (
      <StoatVoiceWho bufferId={b.id} accountId={b.accountId} channelName={bufferDisplayName(b.name)} folded={folded} />
    )}
    </Fragment>
  )

  // What is in flight lives in a ref as well as in state, for the reason the
  // rail's does: dragstart and drop are separate events, and reading the value
  // out of state means depending on a re-render having happened in between.
  // State mirrors it only so the list restyles while dragging.
  //
  // Tagged rather than two refs, because both kinds of drag end on the same
  // heading and it has to know which one it is being offered.
  const draggedRef = useRef<Dragged | null>(null)
  const [dragging, setDragging] = useState<Dragged | null>(null)
  const [overCategory, setOverCategory] = useState('')
  /** Where the channel being carried would land. */
  const [landing, setLanding] = useState<ChannelDrop | null>(null)

  const beginDrag = (kind: Dragged['kind'], id: string): void => {
    draggedRef.current = { kind, id }
    setDragging({ kind, id })
  }

  const endDrag = (): void => {
    draggedRef.current = null
    setDragging(null)
    setOverCategory('')
    setLanding(null)
  }

  /**
   * Whether a heading would take what is currently being dragged.
   *
   * A heading always accepts another heading, and on a page that is arranged
   * here any channel as well: it is this list that changes, not the server.
   * Elsewhere it takes a channel only if it is one somebody made. Refusing it
   * here - by declining the drop rather than accepting and ignoring - is what
   * makes the cursor say so.
   */
  const accepts = (section: CategorySection): boolean => {
    const held = draggedRef.current
    if (!held) return false
    return held.kind === 'category' ? section.key !== held.id : !!arranged || section.custom
  }

  /** Where a channel let go of here would land: beside the row under the pointer, or under the heading. */
  const landingAt = (e: React.DragEvent, section: CategorySection): ChannelDrop => {
    const row = arranged && e.target instanceof Element ? e.target.closest<HTMLElement>('[data-channel]') : null
    if (!row) return { section: section.key }
    const box = row.getBoundingClientRect()
    return { section: section.key, row: row.dataset.channel, after: e.clientY > box.top + box.height / 2 }
  }

  const dropChannel = (to: ChannelDrop): void => {
    const held = draggedRef.current
    endDrag()
    if (held?.kind !== 'buffer' || !grouped || !activeGroup) return
    if (!arranged) return fileBuffer(held.id, to.section)
    const moved = moveChannel(grouped, held.id, to, arranged.channels)
    if (!moved) return
    setAssignment(held.id, moved.place)
    setChannelOrder(activeGroup.id, moved.channels)
  }

  /** What a row's menu and the drag of it do: the same for a conversation and a Discord voice channel. */
  const filingOf = (row: ChannelRow, section: CategorySection): RowFiling => {
    // Taken from a place, it is no longer in the order given to that place either.
    const place = (at: string): void => {
      if (!arranged || !activeGroup) return fileBuffer(row.key, at)
      setAssignment(row.key, at)
      if (arranged.channels.includes(row.key)) setChannelOrder(activeGroup.id, arranged.channels.filter((k) => k !== row.key))
    }
    return {
      // Only where there is somewhere to drop it: a drag that can only ever
      // be refused is worse than one the row does not offer.
      draggable: !!arranged || myCategories.length > 0,
      lifted: dragging?.kind === 'buffer' && dragging.id === row.key,
      onDragStart: () => beginDrag('buffer', row.key),
      onDragEnd: endDrag,
      onUnfile: (arranged ? section.name : section.custom) ? () => place(arranged && row.home !== LOOSE_KEY ? LOOSE_KEY : '') : undefined,
      onPutBack: arranged && section.key !== row.home && row.home !== LOOSE_KEY ? () => place('') : undefined
    }
  }

  const removeCategory = (section: CategorySection): void => {
    if (!activeGroup) return
    if (!section.custom) {
      setRemovedCategories(activeGroup.id, [...(removedCategories[activeGroup.id] ?? []), section.key])
    } else {
      writeCategories(myCategories.filter((c) => c.id !== section.key))
      setAssignments(Object.fromEntries(Object.entries(assignment).filter(([, at]) => at !== section.key)))
    }
    // What was under it goes where it belongs now, not to where it was among the others here.
    const held = new Set(section.rows.map((r) => r.key))
    if (arranged?.channels.some((k) => held.has(k))) setChannelOrder(activeGroup.id, arranged.channels.filter((k) => !held.has(k)))
  }

  /** Forgets every place on this page. The headings made here stay, with nothing in them. */
  const resetArrangement = (): void => {
    if (!activeGroup || !grouped) return
    const mine = new Set(myCategories.map((c) => c.id))
    const here = new Set(groupBuffers.map((b) => b.id))
    setAssignments(
      Object.fromEntries(
        Object.entries(assignment).filter(
          ([key, at]) => !(key.startsWith(`${activeGroup.id}|`) || mine.has(at) || (here.has(key) && (at === LOOSE_KEY || at.startsWith('svc:'))))
        )
      )
    )
    setChannelOrder(activeGroup.id, [])
    setRemovedCategories(activeGroup.id, [])
    setCategoryOrder(activeGroup.id, [])
  }
  const rearranged =
    !!arranged &&
    (arranged.removed.length > 0 ||
      arranged.channels.length > 0 ||
      (categoryOrder[activeGroup!.id]?.length ?? 0) > 0 ||
      !!grouped?.some((s) => s.rows.some((r) => r.home !== s.key)))
  const [resetAt, setResetAt] = useState<{ x: number; y: number } | null>(null)

  const dropOnCategory = (section: CategorySection): void => {
    const held = draggedRef.current
    endDrag()
    if (!held || !grouped || !activeGroup) return
    if (held.kind === 'category') {
      if (held.id === section.key) return
      if (signalPage) {
        store.toast('info', "Signal's chat folders are made and changed on the phone")
        return
      }
      const order = reorderCategories(grouped, held.id, section.key)
      if (telegramPage) store.reorderTelegramFolders(activeGroup.accountId, folderOrder(order))
      else setCategoryOrder(activeGroup.id, order)
    }
  }

  const hideBuffer = (id: string): void => {
    if (!isHidden(id)) setHidden([...hidden, id])
  }

  return (
    <div className="bufferlist">
      <div className="bufferlist-scroll">
        {accounts.length === 0 && (
          <div className="bufferlist-empty muted small">
            No accounts yet. Add one to get started.
          </div>
        )}

        {/* Not on the mentions page, which is deliberately server-less: the
            pane is empty there because there is nothing to list, not because
            something still needs picking. */}
        {accounts.length > 0 && !activeGroup && !onMentionsPage && !onInvite && (
          <div className="bufferlist-empty muted small">Select a server on the left.</div>
        )}

        {onInvite && (
          <>
            <div className="group-title">
              <span className="ellipsis group-title-name">Invitations</span>
            </div>
            {invitations.map((invitation) => (
              <button
                key={invitation.key}
                type="button"
                className={classes('buffer-row', invitation.key === shownInvitation?.key && 'active', 'unread')}
                title={`${invitation.name} — ${invitation.detail}`}
                onClick={() => store.selectInvitation(invitation.key)}
              >
                <Avatar name={invitation.name} url={invitation.avatarUrl ?? undefined} size={22} accountId={invitation.accountId} />
                <span className="ellipsis buffer-name">{invitation.name}</span>
                <ServiceMark icon={serviceIcon(invitation.service)} size={15} />
              </button>
            ))}
          </>
        )}

        {activeGroup && (
          <>
            <div className="group-title">
              <button
                type="button"
                className="ellipsis group-title-name"
                title={settings ? activeGroup.name : `${activeGroup.name} — organise this list`}
                onClick={hasGroupMenu ? openGroupMenu : undefined}
                disabled={!hasGroupMenu}
              >
                {activeGroup.name}
                {hasGroupMenu && <Icon name="expand_more" size={14} />}
              </button>
              {/* Only where the page is actually one account's. The direct
                  messages and pinned pages gather several, so a single
                  connection light there says nothing about any of them - and
                  says it in the confident green of something that means
                  something. */}
              {activeGroup.accountId && groupAccount && <ConnectionDot state={groupAccount.state} />}
            </div>

            {/* What is on right now, above everything, as Discord shows it:
                its name, where, and the way in. */}
            {eventGuild &&
              live.map((event) => {
                const here =
                  !!event.channelId &&
                  voiceSessions.some((v) => v.accountId === eventGuild.accountId && v.channelId === event.channelId)
                const link = event.where === 'external' && /^https?:\/\//.test(event.location ?? '') ? event.location! : null
                return (
                  <div key={event.id} className="live-event">
                    <div className="live-event-head">
                      <span className="live-event-dot" />
                      <span className="live-event-label">Live Now</span>
                      <span className="events-pane-spacer" />
                      <IconButton name="close" size={16} title="Hide this" onClick={() => store.dismissLiveEvent(event.id)} />
                    </div>
                    <button
                      type="button"
                      className="live-event-name ellipsis"
                      title="See the event"
                      onClick={() => store.openEvents(eventGuild.accountId, eventGuild.guildId)}
                    >
                      {event.name}
                    </button>
                    <div className="live-event-where small muted">
                      <Icon name={event.where === 'stage' ? 'podium' : event.where === 'voice' ? 'volume_up' : 'location_on'} size={15} />
                      <span className="ellipsis">{event.where === 'external' ? event.location : event.channelName ?? 'A channel'}</span>
                    </div>
                    {event.channelId ? (
                      <button
                        type="button"
                        className="live-event-join"
                        disabled={here}
                        onClick={() => void store.joinVoice(eventGuild.accountId, eventGuild.guildId, event.channelId!)}
                      >
                        {here ? 'Joined' : 'Join'}
                      </button>
                    ) : link ? (
                      <button type="button" className="live-event-join" onClick={() => void window.moho.openExternal(link)}>
                        Open
                      </button>
                    ) : null}
                  </div>
                )
              })}

            {/* A Discord guild's events, at the top of its list as Discord
                puts them - and only when there are some: a row reading
                "0 Events" is a row nobody needs. */}
            {eventGuild && eventCount > 0 && (
              <button
                type="button"
                className="bufferlist-events"
                onClick={() => store.openEvents(eventGuild.accountId, eventGuild.guildId)}
              >
                <Icon name="calendar_month" size={18} />
                <span>
                  {eventCount} Event{eventCount === 1 ? '' : 's'}
                </span>
              </button>
            )}

            {groupBuffers.length === 0 && guildVoice.length === 0 && (
              <div className="bufferlist-empty muted small">Nothing here yet.</div>
            )}

            <GuildVoice group={activeGroup}>
            {grouped
              ? grouped.map((section) => {
                  const key = categoryKey(activeGroup.id, section)
                  const folded = isCollapsed(key)
                  return (
                    <div
                      key={section.key}
                      // A conversation held over a heading that will take it lights the whole
                      // category, so what is about to happen is the heading and its people
                      // being added to - not a line that could be read as "put it above".
                      className={classes('category', landing?.section === section.key && landing.row === undefined && 'drop-into')}
                      // A channel is let go of anywhere in the category: beside a row, it goes there.
                      onDragOver={(e) => {
                        if (draggedRef.current?.kind !== 'buffer' || !accepts(section)) return
                        e.preventDefault()
                        e.dataTransfer.dropEffect = 'move'
                        const to = landingAt(e, section)
                        setLanding((was) => (was && was.section === to.section && was.row === to.row && was.after === to.after ? was : to))
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setLanding((was) => (was?.section === section.key ? null : was))
                      }}
                      onDrop={(e) => {
                        if (draggedRef.current?.kind !== 'buffer' || !accepts(section)) return
                        e.preventDefault()
                        dropChannel(landingAt(e, section))
                      }}
                    >
                      {naming?.id === section.key ? (
                        <CategoryNameField
                          value={naming.name}
                          onChange={(name) => setNaming({ id: naming.id, name })}
                          onCommit={() => {
                            const name = naming.name.trim()
                            if (name && signalPage) {
                              store.toast('info', "Signal's chat folders are made and changed on the phone")
                            } else if (name && steamPage && activeGroup) {
                              const group = parseSteamCategory(naming.id)?.groupId
                              if (group !== undefined) store.renameSteamFolder(activeGroup.accountId, group, name)
                            } else if (name && telegramPage && activeGroup) {
                              // A category not yet a folder is only named; a folder is renamed on Telegram.
                              if (isPendingCategory(naming.id)) setPendingFolders((list) => list.map((p) => (p.id === naming.id ? { ...p, name } : p)))
                              else {
                                const folder = parseTelegramCategory(naming.id)?.folderId
                                // The same name is not a change: nothing is asked of Telegram.
                                if (folder !== undefined && name !== section.name) store.renameTelegramFolder(activeGroup.accountId, folder, name)
                              }
                            } else if (name) {
                              writeCategories(
                                myCategories.map((c) => (c.id === naming.id ? { ...c, name } : c))
                              )
                            }
                            setNaming(null)
                          }}
                          onCancel={() => setNaming(null)}
                        />
                      ) : (
                        section.name && (
                        <button
                          type="button"
                          className={classes(
                            'category-head',
                            'small',
                            dragging?.kind === 'category' && dragging.id === section.key && 'lifted',
                            overCategory === section.key && dragging?.kind !== 'buffer' && 'drop-target'
                          )}
                          onClick={() => toggleCollapsed(key)}
                          onContextMenu={(e) => openCategoryMenu(e, section)}
                          // Every heading moves, the service's included. Its
                          // own order is the server's opinion about its own
                          // categories, which is a fine default and no reason
                          // to be stuck with it here.
                          draggable
                          onDragStart={(e) => {
                            // Chromium abandons a drag whose dataTransfer was
                            // never written to.
                            e.dataTransfer.setData('text/plain', section.key)
                            e.dataTransfer.effectAllowed = 'move'
                            beginDrag('category', section.key)
                          }}
                          onDragOver={(e) => {
                            // Not preventing the default is how a drop is
                            // refused, and it is the refusal the cursor shows.
                            if (draggedRef.current?.kind !== 'category' || !accepts(section)) return
                            e.preventDefault()
                            e.dataTransfer.dropEffect = 'move'
                            setOverCategory(section.key)
                          }}
                          onDragLeave={() => setOverCategory((k) => (k === section.key ? '' : k))}
                          onDrop={(e) => {
                            if (draggedRef.current?.kind !== 'category') return
                            e.preventDefault()
                            dropOnCategory(section)
                          }}
                          onDragEnd={endDrag}
                          title={
                            section.custom
                              ? 'Your heading — drop channels here, drag to reorder, right-click to rename or remove'
                              : arranged
                                ? `${section.name} — drop channels here, drag to reorder, right-click to remove`
                                : `${section.name} — drag to reorder, right-click to mark as read`
                          }
                        >
                          <Icon name="expand_more" size={14} className={classes('fold-chevron', folded && 'folded')} />
                          <span className="ellipsis">{section.name}</span>
                          {folded && section.rows.length > 0 && (() => {
                            // What is waiting in what is folded away, which is
                            // the thing worth knowing about a closed heading;
                            // how many channels it has is the fallback.
                            const waiting = section.rows.flatMap((r) => r.buffer ?? []).filter((b) => waitingCount(b, isEffectivelyMuted(b)) > 0)
                            const unread = waiting.reduce((n, b) => n + waitingCount(b, isEffectivelyMuted(b)), 0)
                            return unread > 0 ? (
                              <span
                                className={classes('unread-badge category-count', waiting.some((b) => b.highlight) && 'highlight')}
                                title={`${unread} ${unread === 1 ? 'mention' : 'mentions'} in ${waiting.length} ${waiting.length === 1 ? 'channel' : 'channels'}`}
                              >
                                {unread > 99 ? '99+' : unread}
                              </span>
                            ) : (
                              <span className="muted category-count">{section.rows.length}</span>
                            )
                          })()}
                        </button>
                        )
                      )}

                      {/* A collapsed heading still shows the channel you are
                          reading, or selecting it from elsewhere would appear
                          to do nothing - and the ones with something waiting,
                          or folding a category would hide exactly what the
                          list is for. */}
                      {section.rows
                        .filter(
                          ({ buffer: b }) =>
                            !folded ||
                            // A Discord voice channel answers for itself.
                            !b ||
                            b.id === activeBufferId ||
                            // A Stoat or Fluxer voice channel with people in it, as a Discord one stays.
                            (b.nameIcon === 'volume_up' && (stoatVoice[b.id]?.length ?? 0) > 0) ||
                            (b.unread > 0 && (!isEffectivelyMuted(b) || b.highlight))
                        )
                        .map((row) => {
                          const filing = filingOf(row, section)
                          const beside = landing?.row === row.key && !filing.lifted
                          return (
                            <div
                              key={row.key}
                              data-channel={row.key}
                              className={classes('channel-slot', beside && (landing.after ? 'drop-after' : 'drop-before'))}
                            >
                              {row.buffer ? (
                                renderRow(row.buffer, filing, folded)
                              ) : (
                                <VoiceChannelRow channel={row.voice} folded={folded && !!section.name} filing={filing} />
                              )}
                            </div>
                          )
                        })}
                      {section.name && section.rows.length === 0 && !folded && (
                        <div className="category-empty small muted">Drag a channel onto this heading</div>
                      )}
                    </div>
                  )
                })
              : null}
            </GuildVoice>

            <SteamVoiceRooms group={activeGroup} />
          </>
        )}
      </div>

      {groupMenu && activeGroup && (
        <ContextMenu
          x={groupMenu.x}
          y={groupMenu.y}
          entries={[
            ...(settings ? [settings] : []),
            // The way into the create panel.
            ...(eventGuild
              ? [
                  {
                    label: 'Create Event',
                    icon: 'calendar_add_on',
                    onClick: () => store.openEventCreate(eventGuild.accountId, eventGuild.guildId)
                  },
                  { separator: true as const }
                ]
              : []),
            ...(grouped ? [{
              label: 'New category',
              icon: 'create_new_folder',
              onClick: () => {
                if (signalPage) {
                  store.toast('info', "Signal's chat folders are made and changed on the phone")
                  return
                }
                // On Steam it is made on Steam, once it has a name.
                if (steamPage) {
                  setMakingFolder(true)
                  return
                }
                // On Telegram it is made there with its first conversation, so until then it is only drawn.
                if (telegramPage) {
                  const id = pendingCategoryId(activeGroup.accountId)
                  setPendingFolders((list) => [...list, { id, name: 'New category' }])
                  setNaming({ id, name: 'New category' })
                  return
                }
                const id = `cat-${Date.now().toString(36)}`
                // At the top, not the end. The command was given from the
                // group's own title at the top of this list, and a heading
                // that appears twenty rows below where it was asked for is a
                // heading somebody has to go and find. It can be dragged
                // anywhere afterwards.
                writeCategories([{ id, name: 'New category' }, ...myCategories])
                // Named in the saved order too, or the ordering rule would
                // sort a heading nobody has placed to the bottom - which is
                // exactly where this one must not go.
                const order = categoryOrder[activeGroup.id]
                if (order?.length) setCategoryOrder(activeGroup.id, [id, ...order])
                // Straight into renaming it: a heading called "New category"
                // is not one anybody meant to keep.
                setNaming({ id, name: 'New category' })
              }
            }] : []),
            ...(arranged && activeGroup && arranged.removed.length > 0
              ? [{ label: 'Bring Back Removed Categories', icon: 'restore', onClick: () => setRemovedCategories(activeGroup.id, []) }]
              : []),
            ...(rearranged
              ? [{ label: `Use ${serviceLabel(pageService ?? '')}'s Arrangement…`, icon: 'sync', onClick: () => setResetAt({ x: groupMenu.x, y: groupMenu.y }) }]
              : [])
          ]}
          onClose={closeGroupMenu}
        />
      )}

      {/* Asked where it was chosen: there is no getting the places back. */}
      {resetAt && activeGroup && (
        <ContextMenu
          x={resetAt.x}
          y={resetAt.y}
          entries={[
            { heading: 'Undo everything moved or removed here?' },
            { label: `Use ${serviceLabel(pageService ?? '')}'s Arrangement`, icon: 'sync', danger: true, onClick: resetArrangement },
            { label: 'Keep Mine', icon: 'close', onClick: () => setResetAt(null) }
          ]}
          onClose={() => setResetAt(null)}
        />
      )}

      {catMenu && (
        <ContextMenu
          x={catMenu.x}
          y={catMenu.y}
          entries={[
            {
              label: 'Mark as read',
              icon: 'mark_chat_read',
              disabled: !catMenu.section.rows.some((r) => r.buffer && (r.buffer.unread > 0 || r.buffer.highlight)),
              onClick: () => void store.markBuffersRead(catMenu.section.rows.flatMap((r) => r.buffer?.id ?? []))
            },
            // Any heading can be taken away here; only one you made is yours to
            // rename.
            ...(catMenu.section.custom || arranged
              ? ([
                  { separator: true },
                  ...(catMenu.section.custom
                    ? [
                        {
                          label: 'Rename',
                          icon: 'edit',
                          onClick: () => setNaming({ id: catMenu.section.key, name: catMenu.section.name ?? '' })
                        }
                      ]
                    : []),
                  {
                    label: 'Remove',
                    icon: 'delete',
                    danger: true,
                    // The channels stay; only the heading goes, and they fall back
                    // to wherever the service filed them.
                    onClick: () => {
                      if (signalPage) {
                        store.toast('info', "Signal's chat folders are made and changed on the phone")
                        return
                      }
                      const group = parseSteamCategory(catMenu.section.key)
                      const folder = parseTelegramCategory(catMenu.section.key)
                      if (steamPage && activeGroup && group) store.deleteSteamFolder(activeGroup.accountId, group.groupId)
                      else if (telegramPage && activeGroup && isPendingCategory(catMenu.section.key)) setPendingFolders((list) => list.filter((p) => p.id !== catMenu.section.key))
                      else if (telegramPage && activeGroup && folder) store.deleteTelegramFolder(activeGroup.accountId, folder.folderId)
                      else removeCategory(catMenu.section)
                    }
                  }
                ] as MenuEntry[])
              : [])
          ]}
          onClose={() => setCatMenu(null)}
        />
      )}

      {makingFolder && activeGroup && (
        <NamePrompt
          title="New category"
          detail="Made on Steam, so it is on this account in every Steam client. Steam's own client only reads its folders when it signs in, so it shows a folder or a move made here after it is restarted."
          placeholder="Name"
          confirmLabel="Create"
          onCancel={() => setMakingFolder(false)}
          onConfirm={(name) => {
            setMakingFolder(false)
            store.createSteamFolder(activeGroup.accountId, name)
          }}
        />
      )}

      {/* Outside the group above, so a call stays visible and hangable-up
          wherever you navigate. */}
      <VoicePanel />

      <div className="divider-h" />
      <UserFooter account={groupAccount} />
    </div>
  )
}

/**
 * Naming a heading, where the heading is.
 *
 * In the flow rather than floating over the list, which is what the box that
 * used to do this got wrong twice over: it sat at a fixed offset from the
 * bottom, so renaming a heading at the top of a long list meant crossing the
 * window to type - and it was positioned against nothing, so it spanned the
 * whole viewport. Both stop being possible once the field simply takes the
 * heading's place.
 *
 * That also settles where a brand new heading is named: it is made at the top
 * of the list, right under the group title the command was given from, so the
 * field appears where the cursor already is.
 */
function CategoryNameField({
  value,
  onChange,
  onCommit,
  onCancel
}: {
  value: string
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
}): JSX.Element {
  return (
    <input
      autoFocus
      className="category-name-field"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      // Selected on focus, because the name it opens with is either the old
      // one being replaced or the placeholder nobody meant to keep. Either
      // way the first keystroke should replace it rather than append to it.
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel()
        if (e.key === 'Enter') onCommit()
      }}
      // Clicking away keeps what was typed rather than discarding it: the
      // field is in the list rather than over it, so a click elsewhere reads
      // as moving on, not as calling it off. Escape is the way to call it off.
      onBlur={onCommit}
    />
  )
}

/**
 * The other person's status in a direct message.
 *
 * Three sources, in descending order of directness. A DM's own roster is the
 * people in it other than you, so for a one-to-one conversation there is
 * exactly one and it is them - that is Discord and Matrix, which report
 * presence properly.
 *
 * IRC reports none, but it does say who is in a channel, and somebody sitting
 * in a channel with you is by definition connected. So a query with a nick
 * visible anywhere else on the same account counts as online - or away, which
 * IRC does have. This is why the lookup is worth doing rather than showing a
 * permanent grey dot on every IRC conversation.
 *
 * Failing both, they are reported offline: for a protocol where presence is
 * knowable, not knowing means not there.
 */
export function dmStatus(
  buffer: BufferEntry,
  presence: Record<string, Member[]>,
  buffers: BufferEntry[]
): string | undefined {
  if (buffer.kind !== 'dm') return undefined

  const own = presence[buffer.id]
  if (own?.length === 1 && own[0].status) return own[0].status

  const name = buffer.name.toLowerCase()
  for (const b of buffers) {
    if (b.accountId !== buffer.accountId) continue
    const member = presence[b.id]?.find((m) => m.nick.toLowerCase() === name)
    if (member) return member.away ? 'idle' : 'online'
  }
  return 'offline'
}

/**
 * What closing this conversation will actually do.
 *
 * It used to say "Close" everywhere and mean "stop drawing this", which was
 * the bug: on Matrix you stayed in the room and it reappeared on the next
 * sync. Now it leaves for real, so the menu has to say so - and say the right
 * thing, since what leaving means differs. A guild's channel is the exception
 * and is honest about it: you are in it because you are in the guild, so there
 * is nothing to leave and this only hides it.
 */
function ConnectionDot({ state }: { state: string }): JSX.Element {
  // The same dot as a person's, because it says the same kind of thing: here,
  // being reached, or not.
  return <span className={`connection-dot ${presenceClass(state)}`} title={presenceLabel(state)} />
}

interface BufferRowProps {
  buffer: BufferEntry
  active: boolean
  muted: boolean
  pinned: boolean
  accounts: Account[]
  /** Pinned rows sit outside their account group, so they carry the service
   * mark instead of the buffer-kind glyph to show where they belong. */
  showServiceIcon?: boolean
  onSelect: () => void
  onTogglePin: () => void
  /** Which notification levels it can be set to, and how to set one. */
  notifyLevels: NotifyLevel[]
  onSetNotify: (level: NotifyLevel) => void
  /** IRC channels only: rejoin this on every connect, or stop doing so. */
  onToggleAutojoin?: () => void
  /** Kick and Twitch channels only: per-channel autojoin and live alerts. */
  onToggleChannelAutojoin?: () => void
  onToggleNotifyLive?: () => void
  /** Kick channels only: watch the stream where streams are watched. */
  onOpenInBrowser?: () => void
  /** Kick channels only: play the stream in this window, or stop. */
  onWatch?: () => void
  onStopWatching?: () => void
  /** The spaces this room could belong to, for the services that have them. */
  spaces?: BufferGroup[]
  /** Puts this room in a space, or takes it out of one. */
  onSpace?: (spaceId: string, child: boolean) => void
  /** Whether it is in that list now. */
  autojoins?: boolean
  onHide: () => void
  onClose: () => void
  onCall: () => void
  onHangUp: () => void
  /** A call is already up in this conversation. */
  inCall: boolean
  /** This conversation has a window of its own. */
  poppedOut: boolean
  onPopOut: () => void
  onDock: () => void
  /** Matrix only: leave it unread on purpose. */
  onMarkUnread?: () => void
  onTag?: (tag: 'favourite' | 'lowPriority', on: boolean) => void
  filing: RowFiling
  /** The other person's presence, for a direct message. */
  status?: string
}

function BufferRow({
  buffer,
  active,
  muted,
  pinned,
  accounts,
  showServiceIcon,
  onSelect,
  onTogglePin,
  notifyLevels,
  onSetNotify,
  onToggleAutojoin,
  onToggleChannelAutojoin,
  onToggleNotifyLive,
  autojoins,
  onOpenInBrowser,
  onWatch,
  onStopWatching,
  spaces,
  onSpace,
  onHide,
  onClose,
  onCall,
  onHangUp,
  inCall,
  status,
  poppedOut,
  onPopOut,
  onDock,
  onMarkUnread,
  onTag,
  filing
}: BufferRowProps): JSX.Element {
  const { menu, open, close } = useContextMenu()
  const store = useStore()
  const account = accounts.find((a) => a.id === buffer.accountId)
  // A DM's picture comes off the service's CDN; through the route for a
  // strictly routed account (#257).
  const media = useMediaUrl(buffer.accountId)
  // Whether this channel is on air. Selected down to the one boolean rather
  // than the map, so a viewer count ticking over in one channel does not
  // re-render every row in the list.
  const live = useChat((s) => s.kickStreams[buffer.id]?.live ?? false)
  // Whether this conversation is receiving - see lib/bufferlink. Not
  // connected reads in italics, with a spinner while something is trying.
  const accountDetail = useChat((s) => s.connectionDetail[buffer.accountId])
  const link = bufferLink(buffer, account, accountDetail)
  // Whether this channel's stream is the one in the window. Selected down to
  // a boolean for the same reason as `live` above.
  const watched = useChat((s) => s.watching?.bufferId === buffer.id)
  // What the person is doing: under their name in comfy, and in the tooltip
  // either way. Selected as the one object rather than a copy of it, so the row
  // redraws when it changes and not on every presence update in the window.
  const activity = useChat((s) => dmActivity(buffer, s.presenceByBuffer))
  const comfy = useComfy()
  // The one conversation Discord itself writes to, which the daemon marks read-only for that reason.
  const isOfficial = account?.service === 'discord' && !!buffer.readOnly?.includes('official Discord')
  const doing = activity ? activityLabel(activity) : undefined

  // Under an account header the row's own kind is what's worth showing (a
  // channel vs a DM vs the server buffer). A pinned row has no header above
  // it, so it shows the service instead - the Discord or Matrix mark, or the
  // "#" that IRC channels already use - rather than repeating the account
  // name as text in front of every entry.
  const service = serviceIcon(account?.service ?? '')
  const leading = showServiceIcon ? (
    <ServiceMark icon={service} size={15} />
  ) : buffer.kind === 'dm' ? (
    // A conversation with a person is headed by that person, whatever
    // protocol they are on: their picture where there is one, their initial
    // where there is not.
    <Avatar name={buffer.name} url={buffer.avatarUrl} size={22} status={account?.service === 'twitch' ? undefined : status} badge="mail" accountId={buffer.accountId} />
  ) : buffer.avatarUrl ? (
    <img className="buffer-avatar" src={media(buffer.avatarUrl)} alt="" />
  ) : buffer.serviceRoom ? (
    // The server's own room. Marked here because the fact worth knowing is
    // that it is not one of the others - a notice about a quota is easy to
    // scroll past when it arrives in what looks like a room a stranger made.
    <Icon name={serviceRoomGlyph()} size={15} />
  ) : buffer.forum ? (
    // A forum is posts, not a place to talk, and says so in the glyph.
    <Icon name="forum" size={15} />
  ) : (
    <Icon name={bufferKindGlyph(buffer.kind)} size={15} />
  )

  // A channel's own name starts with the "#" that the row's glyph already is,
  // so with the glyph in front it is said once. Kept where the row leads with
  // the service's mark instead (a pinned row), which says nothing of the kind.
  const hashGlyph =
    !showServiceIcon &&
    buffer.kind !== 'dm' &&
    buffer.kind !== 'server' &&
    !buffer.avatarUrl &&
    !buffer.serviceRoom
  const shownName = bufferDisplayName(buffer.name)
  const rowName = hashGlyph && shownName.length > 1 ? shownName.replace(/^#/, '') : shownName

  // A Mattermost server calls only where the Calls plugin runs.
  const mattermostCalls = useChat((s) => !!s.mattermostServers[buffer.accountId]?.calls)
  // Slack lets its own apps alone into huddles, not an account connected through a Slack app.
  const slackCalls = useChat((s) => s.slackWorkspaces[buffer.accountId]?.can?.ownApps !== false)
  // Calling from the row it belongs to, as well as from the header of the
  // conversation once it is open - the list is where you look for somebody
  // you want to reach, so it is where reaching them should be offered.
  const canCall = (account?.service === 'discord' || account?.service === 'steam' || account?.service === 'stoat' || account?.service === 'fluxer' || (account?.service === 'slack' && slackCalls) || (account?.service === 'mattermost' && mattermostCalls)) && buffer.kind === 'dm'

  // The same entries the header's nameplate opens - see lib/buffermenu.ts for
  // why they live there rather than here.
  const entries = bufferMenuEntries({
    buffer,
    account,
    pinned,
    onUnfile: filing.onUnfile,
    onPutBack: filing.onPutBack,
    inCall,
    poppedOut,
    canCall,
    live,
    watched,
    autojoins,
    channelAutojoin: buffer.autojoin,
    notifyLive: buffer.notifyLive,
    spaces,
    onTogglePin,
    notifyLevels,
    onSetNotify,
    onToggleAutojoin,
    onToggleChannelAutojoin,
    onToggleNotifyLive,
    onSpace,
    onWatch,
    onStopWatching,
    onOpenInBrowser,
    onHide,
    onClose,
    onCall,
    onHangUp,
    onPopOut,
    onDock,
    onMarkRead: () => void store.markBuffersRead([buffer.id]),
    onMarkUnread: account?.service === 'matrix' ? onMarkUnread : undefined,
    onTag: account?.service === 'matrix' ? onTag : undefined,
    markedUnread: buffer.markedUnread,
    onSteamFriend: account?.service === 'steam' && buffer.kind === 'dm' && buffer.remoteId ? (what) => store.askSteamFriend(what, buffer.id) : undefined,
    onProfile: account?.service === 'steam' && buffer.kind === 'dm' && buffer.remoteId ? () => store.showProfile(buffer.id, buffer.name, buffer.remoteId) : undefined
  })

  return (
    <>
      <button
        type="button"
        className={classes(
          'buffer-row',
          active && 'active',
          buffer.highlight && 'highlight',
          // Said by the name, not only by a number beside it: bold, and a bar
          // at the edge. Not for a muted room, which asked not to be told.
          ((buffer.unread > 0 && (!muted || buffer.highlight)) || (buffer.markedUnread && !muted)) && 'unread',
          muted && 'muted-row',
          filing.lifted && 'lifted',
          link && 'unlinked'
        )}
        onClick={onSelect}
        onContextMenu={open}
        draggable={filing.draggable}
        onDragStart={(e) => {
          // Chromium abandons a drag whose dataTransfer was never written to.
          e.dataTransfer.setData('text/plain', buffer.id)
          e.dataTransfer.effectAllowed = 'move'
          filing.onDragStart()
        }}
        onDragEnd={filing.onDragEnd}
        title={link ? `${buffer.name} — ${link.detail}` : filing.draggable ? `${buffer.name} — drag to move it` : doing ? `${buffer.name} — ${doing}` : buffer.name}
      >
        {/* What kind of conversation it is, ahead of its picture: a horn for a broadcast channel, a robot for a bot. */}
        {buffer.nameIcon && <Icon name={buffer.nameIcon} size={15} className="buffer-kind-icon" />}
        {leading}
        {isOfficial ? (
          // Discord's own conversation: marked so a notice that arrives here can be trusted as Discord's, and a message
          // that merely claims to be Discord's cannot borrow it - the mark belongs to this conversation alone.
          <span className="buffer-text">
            <span className="ellipsis buffer-name">
              {rowName}
              <span className="buffer-official-mark">
                <Icon name="check" size={11} />
                OFFICIAL
              </span>
            </span>
            <span className="small ellipsis">Official Discord Message</span>
          </span>
        ) : comfy && activity ? (
          <span className="buffer-text">
            <span className="ellipsis buffer-name">{rowName}</span>
            <ActivityLine activity={activity} />
          </span>
        ) : (
          <span className="ellipsis buffer-name">{rowName}</span>
        )}
        {buffer.ageRestricted && (
          <span className="buffer-age-mark small" title="Age-restricted: for adults only">
            18+
          </span>
        )}
        {/* So a conversation with no unread count and no traffic in it is
            explained rather than merely quiet: it is being read elsewhere. */}
        {/* Still filling in - a Matrix room between joining it and the server
            saying what is in it. A moving thing rather than a static mark,
            because what it says is "wait", not "note". */}
        {buffer.syncing && <span className="spinner" aria-label="Synchronising" />}
        {link &&
          !buffer.syncing &&
          (link.retrying ? (
            <span className="spinner" aria-label="Connecting" />
          ) : (
            <Icon name="link_off" size={13} className="buffer-muted-icon" />
          ))}
        {poppedOut && <Icon name="open_in_new" size={13} className="buffer-muted-icon" />}
        {muted && <Icon name="notifications_off" size={13} className="buffer-muted-icon" />}
        {/* Told only of what names you: not silent, so not drawn muted, but
            not an ordinary row either. */}
        {!muted && buffer.notify === 'mentions' && <Icon name="alternate_email" size={13} className="buffer-muted-icon" />}
        {!muted && buffer.notify === 'direct' && <Icon name="person" size={13} className="buffer-muted-icon" />}
        {/* One badge, and being on air wins it: a live channel says LIVE,
            an off-air one says how much was said while you were away. The
            two flickering against each other in the same slot as messages
            arrive is worse than either on its own. */}
        {live ? (
          <span className="live-badge">LIVE</span>
        ) : waitingCount(buffer, muted) > 0 ? (
          <span className={classes('unread-badge', (buffer.highlight || muted) && 'highlight')}>
            {waitingCount(buffer, muted) > 99 ? '99+' : waitingCount(buffer, muted)}
          </span>
        ) : (
          // Left unread on purpose, with nothing new in it. A dot rather than
          // a count, because there is no number to show - the room was read
          // and then deliberately put back, and what it is saying is "come
          // back to this", not "there are four of something".
          buffer.markedUnread &&
          !muted && <span className="unread-dot" aria-label="Marked as unread" />
        )}
      </button>
      {menu && <ContextMenu x={menu.x} y={menu.y} entries={entries} onClose={close} />}
    </>
  )
}
