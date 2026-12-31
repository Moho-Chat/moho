import type { MenuEntry } from '../components/ContextMenu'
import { serviceLabel } from './util'
import { appliedLevelOf, levelIcon, levelLabel, levelOf, type NotifyLevel } from './notifylevels'
import type { Account, BufferGroup } from '../../../shared/wire'
import type { BufferEntry } from '../state/store'

/**
 * The menu a conversation carries, in one place because two things open it.
 *
 * It began inline in the buffer list's own row, which was right while the row
 * was the only way to reach it. The header's nameplate opens the same menu
 * now, and a second copy of a hundred lines of entries is the kind of thing
 * that agrees with the first until somebody edits one of them.
 *
 * A bag of values rather than a component's props: the two callers know
 * different amounts about a conversation - the row knows it is being dragged,
 * the header knows it is the one on screen - and what they share is exactly
 * what is below.
 */
export interface BufferMenuInput {
  buffer: BufferEntry
  account?: Account
  pinned: boolean
  inCall: boolean
  poppedOut: boolean
  canCall: boolean
  /** Kick only: whether the channel is on air, and whether it is the one playing here. */
  live: boolean
  watched: boolean
  autojoins?: boolean
  /** Kick and Twitch channels only: per-channel autojoin and live notification flags. */
  channelAutojoin?: boolean
  notifyLive?: boolean
  spaces?: BufferGroup[]
  onTogglePin: () => void
  /**
   * Which of the four notification levels this conversation can be set to,
   * and how to set one. Only what the service can keep: see notifyLevelsFor.
   */
  notifyLevels: NotifyLevel[]
  onSetNotify: (level: NotifyLevel) => void
  /**
   * Filing the conversation on the account rather than in this window -
   * Matrix's room tags. Absent for every service that has no such idea, which
   * is how the entries stay off menus where they would do nothing.
   */
  onTag?: (tag: 'favourite' | 'lowPriority', on: boolean) => void
  onToggleAutojoin?: () => void
  /** Kick and Twitch channels only: ticked "Join automatically" entry. */
  onToggleChannelAutojoin?: () => void
  /** Kick and Twitch channels only: ticked "Notify me when live" entry. */
  onToggleNotifyLive?: () => void
  onSpace?: (spaceId: string, child: boolean) => void
  onWatch?: () => void
  onStopWatching?: () => void
  onOpenInBrowser?: () => void
  onHide: () => void
  onClose: () => void
  onCall: () => void
  onHangUp: () => void
  /** Takes it out of the heading it is under; absent when it is under none. */
  onUnfile?: () => void
  /** Puts it back where its service has it; absent when it is there, or when that is what taking it out does. */
  onPutBack?: () => void
  onPopOut: () => void
  onDock: () => void
  /**
   * Leave it unread on purpose. Absent where the service has nowhere to keep
   * such a mark - only Matrix has account data for it, and an entry that
   * silently did nothing anywhere else would be worse than no entry.
   */
  onMarkUnread?: () => void
  /** Already marked, so the entry has nothing left to offer. */
  markedUnread?: boolean
  /** Clears what is waiting here; offered only while something is. */
  onMarkRead?: () => void
  /**
   * What can be done about a Steam friend - what to call them, ending the
   * friendship, blocking them. Present only on a conversation with one.
   */
  onSteamFriend?: (what: 'nickname' | 'remove' | 'block') => void
  /**
   * Opens the card for the person this conversation is with, the one a name
   * opens everywhere else. Steam's: a direct message there has no member list
   * to click a name in, so the way to it is the conversation's own menu.
   */
  onProfile?: () => void
}

/**
 * How much this conversation may interrupt, as a group of choices with the
 * current one ticked.
 *
 * One list for every service, which is the point: where the service keeps the
 * setting on the account it is the account's answer being ticked, and where it
 * does not it is the daemon's own - and either way the same four words, in the
 * service's own where it has them.
 *
 * What is ticked is what was set on *this* conversation. A channel left on its
 * default inside a server somebody muted is ticked as the default and is
 * silent all the same, and the entry below says why rather than leaving a menu
 * that claims one thing and a row that does another.
 */
export function notifyEntries(
  buffer: BufferEntry,
  service: string | undefined,
  levels: NotifyLevel[],
  onSet: (level: NotifyLevel) => void
): MenuEntry[] {
  const now = levelOf(buffer)
  const entries: MenuEntry[] = levels.map((level) => ({
    label: levelLabel(level, service, buffer.kind),
    icon: levelIcon(level),
    checked: level === now,
    onClick: () => onSet(level)
  }))
  const applied = appliedLevelOf(buffer)
  const silencedElsewhere = applied === 'mute' && now !== 'mute'
  return [
    { heading: 'Notifications' },
    ...entries,
    ...(silencedElsewhere
      ? ([
          {
            label: service ? `Silenced by its ${serviceLabel(service)} server` : 'Silenced by its server',
            icon: 'info',
            disabled: true,
            onClick: () => {}
          }
        ] as MenuEntry[])
      : [])
  ]
}

/** What leaving is called, which depends on what is being left. */
export function leaveLabel(buffer: BufferEntry, service?: string): string {
  // A Discord or Fluxer direct message is only put away, and comes back with the next message.
  if (buffer.kind === 'dm') return service === 'discord' || service === 'fluxer' ? 'Close conversation' : 'Leave conversation'
  // A Fluxer group is left: the others are told.
  if (service === 'fluxer' && buffer.category === 'Groups') return 'Leave group'
  if (service === 'matrix') return 'Leave room'
  if (service === 'irc') return 'Leave channel'
  // A room of a Steam group is left by leaving the group.
  if (service === 'steam') return 'Leave group…'
  if (service === 'discord') return 'Remove from list'
  return 'Close'
}

/** What a menu offers about the heading a channel is under: a conversation's, and a Discord voice channel's. */
export function filingEntries({
  service,
  onUnfile,
  onPutBack
}: Pick<BufferMenuInput, 'onUnfile' | 'onPutBack'> & { service?: string }): MenuEntry[] {
  if (!onUnfile && !onPutBack) return []
  return [
    { separator: true },
    ...(onUnfile ? ([{ label: 'Remove from category', icon: 'folder_off', onClick: onUnfile }] as MenuEntry[]) : []),
    ...(onPutBack
      ? ([{ label: `Put back where ${service ? serviceLabel(service) : 'the server'} has it`, icon: 'undo', onClick: onPutBack }] as MenuEntry[])
      : []),
    { separator: true }
  ]
}

export function bufferMenuEntries({
  buffer,
  account,
  pinned,
  inCall,
  poppedOut,
  canCall,
  live,
  watched,
  autojoins,
  channelAutojoin,
  notifyLive,
  spaces,
  onTogglePin,
  notifyLevels,
  onSetNotify,
  onTag,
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
  onUnfile,
  onPutBack,
  onPopOut,
  onDock,
  onMarkRead,
  onMarkUnread,
  markedUnread,
  onSteamFriend,
  onProfile
}: BufferMenuInput): MenuEntry[] {
  return [
    // First: it is the one that goes and looks at the person, where everything
    // below acts on the conversation.
    ...(onProfile
      ? ([{ label: 'Profile', icon: 'person', onClick: onProfile }, { separator: true }] as MenuEntry[])
      : []),
    ...(canCall
      ? ([
          inCall
            ? { label: 'Hang up', icon: 'call_end', danger: true, onClick: onHangUp }
            : { label: 'Call', icon: 'call', onClick: onCall }
        ] as MenuEntry[])
      : []),
    ...(canCall ? ([{ separator: true }] as MenuEntry[]) : []),
    // Above pin and mute because it is the one that opens something: the two
    // below change how this row behaves, and this one goes somewhere.
    poppedOut
      ? { label: 'Close its window', icon: 'close_fullscreen', onClick: onDock }
      : { label: 'Open in a new window', icon: 'open_in_new', onClick: onPopOut },
    // A Kick channel is a stream as well as a chat, and the stream is not
    // something this client shows - so the way to watch it belongs on the
    // row, next to the way to open its chat in a window.
    // Which space this room belongs to. A space is the server's own grouping,
    // unlike the categories above it, so this writes to the room rather than
    // to this window - and a room can be in more than one, which is why the
    // one it is in now is offered for removal rather than swapped silently.
    ...(spaces && spaces.length > 0 && buffer.kind !== 'server'
      ? ([
          ...spaces
            .filter((space) => space.id !== buffer.groupId)
            .map((space) => ({
              label: `Add to ${space.name}`,
              icon: 'move_to_inbox',
              onClick: () => void onSpace?.(space.id, true)
            })),
          ...(spaces.some((space) => space.id === buffer.groupId)
            ? [
                {
                  label: `Remove from ${spaces.find((s) => s.id === buffer.groupId)?.name ?? 'this space'}`,
                  icon: 'outbox',
                  onClick: () => void onSpace?.(buffer.groupId ?? '', false)
                }
              ]
            : []),
          { separator: true }
        ] as MenuEntry[])
      : []),
    // Watching is offered only while there is something to watch: an offline
    // channel's playlist is a signed URL to nothing, and an entry that fails
    // a few seconds after being pressed is worse than one that isn't there.
    ...(onWatch && (live || watched)
      ? ([
          watched
            ? { label: 'Stop watching', icon: 'stop_circle', danger: true, onClick: onStopWatching! }
            : { label: 'Watch the stream', icon: 'live_tv', onClick: onWatch }
        ] as MenuEntry[])
      : []),
    ...(onOpenInBrowser
      ? ([{ label: 'Open in browser', icon: 'public', onClick: onOpenInBrowser }] as MenuEntry[])
      : []),
    { separator: true },
    // Which channels an account rejoins on connect is a property of the
    // channels, so it is set on one - it used to be a comma-separated field
    // in the add-account form, typed once and never seen again.
    ...(onToggleAutojoin
      ? ([
          {
            label: autojoins ? 'Do not join automatically' : 'Join automatically',
            icon: autojoins ? 'bookmark_remove' : 'bookmark_add',
            onClick: onToggleAutojoin
          }
        ] as MenuEntry[])
      : []),
    ...(onToggleChannelAutojoin
      ? ([
          {
            label: 'Join automatically',
            icon: 'bookmark_add',
            checked: !!channelAutojoin,
            onClick: onToggleChannelAutojoin
          }
        ] as MenuEntry[])
      : []),
    ...(onToggleNotifyLive
      ? ([
          {
            label: 'Notify me when live',
            icon: 'notifications',
            checked: !!notifyLive,
            onClick: onToggleNotifyLive
          }
        ] as MenuEntry[])
      : []),
    // Above pin and mute because it is about this conversation now, where
    // those two are about it always. Offered only where it can be kept, and
    // not offered again once it is set - reading the room is what takes it
    // off, which is the gesture somebody already has.
    ...(onMarkRead && (buffer.unread > 0 || buffer.highlight || buffer.markedUnread)
      ? ([{ label: 'Mark as read', icon: 'mark_chat_read', onClick: onMarkRead }] as MenuEntry[])
      : []),
    ...(onMarkUnread && !markedUnread
      ? ([{ label: 'Mark as unread', icon: 'mark_chat_unread', onClick: onMarkUnread }] as MenuEntry[])
      : []),
    { label: pinned ? 'Unpin' : 'Pin', icon: 'push_pin', onClick: onTogglePin },
    // Beneath the pin, and deliberately beside it: they are the same intent
    // said in two places. A pin is this window's, a favourite is the
    // account's - it was quite possibly set in another client, and it is what
    // somebody who organised their rooms there expects to find here.
    //
    // The two are exclusive, because being at the top and at the bottom is
    // not a state, and because Element treats them that way - so starring a
    // room that was low priority takes the low priority off.
    ...(onTag
      ? ([
          {
            label: buffer.favourite ? 'Remove from favourites' : 'Favourite',
            icon: 'star',
            onClick: () => onTag('favourite', !buffer.favourite)
          },
          {
            label: buffer.lowPriority ? 'Restore priority' : 'Low priority',
            icon: 'low_priority',
            onClick: () => onTag('lowPriority', !buffer.lowPriority)
          }
        ] as MenuEntry[])
      : []),
    { separator: true },
    ...notifyEntries(buffer, account?.service, notifyLevels, onSetNotify),
    { separator: true },
    // Filing is a drag, not an entry per heading. That list grew with the
    // number of headings and had no ceiling - on a server with twenty
    // categories the menu was taller than the screen, which made every other
    // entry on it unreachable.
    //
    // Taking a channel out has no gesture while no other is under no heading,
    // since that part of the list is not drawn then - so it is here too.
    ...filingEntries({ service: account?.service, onUnfile, onPutBack }),
    ...(onSteamFriend
      ? ([
          { separator: true },
          { label: 'Set nickname…', icon: 'edit', onClick: () => onSteamFriend('nickname') },
          { label: 'Remove friend', icon: 'person_remove', danger: true, onClick: () => onSteamFriend('remove') },
          { label: 'Block', icon: 'block', danger: true, onClick: () => onSteamFriend('block') },
          { separator: true }
        ] as MenuEntry[])
      : []),
    { label: 'Hide', icon: 'visibility_off', onClick: onHide },
    ...(buffer.kind === 'server'
      ? []
      : buffer.serviceRoom
        ? // The server's own room, which the server will not let anybody
          // leave. Said rather than hidden: an entry that is simply absent
          // reads as a client that forgot, where this reads as the fact it
          // is - and hiding it would leave somebody hunting for the gesture.
          ([
            {
              label: 'Your server keeps this room open',
              icon: 'lock',
              disabled: true,
              onClick: () => {}
            }
          ] as MenuEntry[])
        : ([
            {
              label: leaveLabel(buffer, account?.service),
              icon: 'close',
              danger: true,
              onClick: onClose
            }
          ] as MenuEntry[]))
  ]
}
