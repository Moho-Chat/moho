import { SneedchatInvite } from './SneedchatInvite'
import { useEffect, useState } from 'react'
import { NamePrompt } from './NamePrompt'
import { HeaderTopic } from './HeaderTopic'
import { ContextMenu, useContextMenu, type MenuEntry } from './ContextMenu'
import { ExportDialog } from './ExportDialog'
import { ReasonPrompt } from './ReasonPrompt'
import { XmppRoomDialog } from './XmppRoomDialog'
import { XmppOmemoDialog } from './XmppOmemoDialog'
import { Avatar } from './Avatar'
import { bufferMenuEntries } from '../lib/buffermenu'
import { notifyLevelsFor } from '../lib/notifylevels'
import { dmStatus } from './BufferList'
import { activityLabel, dmActivity } from '../lib/activity'
import { bufferDisplayName, classes } from '../lib/util'
import { useChat, useStore } from '../state/hooks'
import { useIdSetPref, useMapPref, usePref } from '../state/hooks'
import type { BufferEntry } from '../state/store'

/**
 * The conversation's own name at the top of the window, and the menu behind it.
 *
 * Two things wanted a home and this is both. The header had a name that was
 * only a label, and export needed somewhere to live that was not the buffer
 * list's right-click menu - which is already long, and would have been made
 * longer for every user to serve the few who export anything.
 *
 * The menu is the same one the row carries, built by the same code (see
 * lib/buffermenu.ts), with export added. Same options on purpose: somebody who
 * has the conversation open should not have to go and find its row in a list
 * to mute it.
 *
 * The state behind it is read from the same preference hooks the list uses, so
 * there is one answer to what is pinned or hidden rather than two that have to
 * be kept in step.
 */
export function ConversationMenu({ buffer }: { buffer: BufferEntry }): JSX.Element {
  const store = useStore()
  const accounts = useChat((s) => s.accounts)
  const groups = useChat((s) => s.groups)
  const voiceSessions = useChat((s) => s.voiceSessions)
  const popouts = useChat((s) => s.popouts)
  const live = useChat((s) => s.kickStreams[buffer.id]?.live ?? false)
  const presence = useChat((s) => s.presenceByBuffer)
  const buffers = useChat((s) => s.buffers)
  const watched = useChat((s) => s.watching?.bufferId === buffer.id)

  const [reporting, setReporting] = useState(false)
  const [roomDialog, setRoomDialog] = useState(false)
  const [omemoDialog, setOmemoDialog] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const sneedchatGroup = useChat((s) => s.sneedchatPowers[buffer.id])
  const [, togglePin, isPinned] = useIdSetPref('pinnedBuffers')
  const [hidden, setHidden] = usePref<string[]>('hiddenBuffers', [])
  const [assignment, setAssignment] = useMapPref<string>('channelCategory')

  const { menu, open, close } = useContextMenu()
  const [exporting, setExporting] = useState(false)
  const [held, setHeld] = useState<{ oldest?: number; count?: number }>({})

  const account = accounts.find((a) => a.id === buffer.accountId)
  const name = bufferDisplayName(buffer.name)
  // Slack lets its own apps alone into huddles, not an account connected through a Slack app.
  const slackCalls = useChat((s) => s.slackWorkspaces[buffer.accountId]?.can?.ownApps !== false)
  // A Mattermost server calls only where the Calls plugin runs.
  const mattermostCalls = useChat((s) => !!s.mattermostServers[buffer.accountId]?.calls)
  const sneedchatSide = account?.service === 'sneedchat' && buffer.kind !== 'server' && !buffer.name.startsWith('#')
  useEffect(() => {
    if (sneedchatSide) store.ensureSneedchatPowers(buffer.id)
  }, [sneedchatSide, buffer.id, store])
  const activity = dmActivity(buffer, presence)
  const statusText = activity ? activityLabel(activity) : undefined

  const entries: MenuEntry[] = [
    ...bufferMenuEntries({
      buffer,
      account,
      pinned: isPinned(buffer.id),
      filed: !!assignment[buffer.id],
      inCall: voiceSessions.some((s) => s.bufferId === buffer.id),
      poppedOut: popouts.open.includes(buffer.id),
      canCall: (account?.service === 'discord' || account?.service === 'steam' || account?.service === 'stoat' || account?.service === 'fluxer' || account?.service === 'googlechat' || (account?.service === 'slack' && slackCalls) || (account?.service === 'mattermost' && mattermostCalls)) && buffer.kind === 'dm',
      live,
      watched,
      autojoins: store.autojoins(buffer.accountId, name),
      channelAutojoin: buffer.autojoin,
      notifyLive: buffer.notifyLive,
      spaces: groups.filter((g) => g.kind === 'space' && g.accountId === buffer.accountId),
      onTogglePin: () => togglePin(buffer.id),
      notifyLevels: notifyLevelsFor(account?.service, buffer),
      onSetNotify: (level) => void store.setNotifyLevel(buffer.id, level),
      onToggleAutojoin:
        buffer.kind === 'channel' && account?.service === 'irc'
          ? () => store.toggleAutojoin(buffer.accountId, name)
          : undefined,
      onToggleChannelAutojoin:
        buffer.kind === 'channel' && (account?.service === 'kick' || account?.service === 'twitch')
          ? () => void store.setChannelAutojoin(buffer.id, !buffer.autojoin)
          : undefined,
      onToggleNotifyLive:
        buffer.kind === 'channel' && (account?.service === 'kick' || account?.service === 'twitch')
          ? () => void store.setChannelNotifyLive(buffer.id, !buffer.notifyLive)
          : undefined,
      onSpace: (spaceId, child) =>
        void store.setMatrixSpaceChild(spaceId, buffer.id, child).catch((e: Error) => store.toast('error', e.message)),
      onWatch:
        buffer.kind === 'channel' && (buffer.accountId.startsWith('kick:') || buffer.accountId.startsWith('twitch:'))
          ? () => store.watchStream(buffer.id)
          : undefined,
      onStopWatching: () => store.stopWatching(),
      onOpenInBrowser:
        buffer.kind === 'channel' && buffer.accountId.startsWith('kick:')
          ? () => void window.moho.openExternal(`https://kick.com/${name}`)
          : buffer.kind === 'channel' && buffer.accountId.startsWith('twitch:')
            ? () => void window.moho.openExternal(`https://twitch.tv/${name}`)
            : undefined,
      onHide: () => {
        if (!hidden.includes(buffer.id)) setHidden([...hidden, buffer.id])
      },
      onClose: () => void store.closeBuffer(buffer.id),
      onCall: () => void store.callBuffer(buffer.id),
      onHangUp: () => void store.leaveVoice(buffer.accountId),
      onFile: (categoryId) => setAssignment(buffer.id, categoryId),
      onPopOut: () => store.popOut(buffer.id),
      onDock: () => store.dock(buffer.id),
      onMarkRead: () => void store.markBuffersRead([buffer.id]),
      onMarkUnread: account?.service === 'matrix' ? () => void store.markUnread(buffer.id) : undefined,
      onTag:
        account?.service === 'matrix'
          ? (tag, on) => void store.setRoomTag(buffer.id, tag, on)
          : undefined,
      markedUnread: buffer.markedUnread,
      onSteamFriend: account?.service === 'steam' && buffer.kind === 'dm' && buffer.remoteId ? (what) => store.askSteamFriend(what, buffer.id) : undefined,
    onProfile: account?.service === 'steam' && buffer.kind === 'dm' && buffer.remoteId ? () => store.showProfile(buffer.id, buffer.name, buffer.remoteId) : undefined
    }),
    { separator: true },
    // Last, and on its own. It is the one entry here that starts something
    // long rather than changing a setting, and the only one that writes
    // outside moho.
    {
      label: 'Export…',
      icon: 'download',
      onClick: () => {
        // Asked before the dialog opens so it can say what it will not be able
        // to reach, rather than finding out halfway through.
        void window.moho
          .rpc<{ count: number; oldestHeld: number | null }>('countMessageRange', {
            bufferId: buffer.id,
            after: 0
          })
          .then((a) => setHeld({ oldest: a.oldestHeld ?? undefined, count: a.count }))
          .catch(() => setHeld({}))
          .finally(() => setExporting(true))
      }
    },
    // A conversation with a person on XMPP can be encrypted (OMEMO), and has devices whose fingerprints can be compared.
    ...(account?.service === 'xmpp' && buffer.kind === 'dm'
      ? ([{ label: buffer.encrypted ? 'Encryption…' : 'Encrypt…', icon: buffer.encrypted ? 'lock' : 'lock_open', onClick: () => setOmemoDialog(true) }] as MenuEntry[])
      : []),
    // A Kiwi Farms side room (a private room, its listed rooms have a "#"): somebody can be invited into it.
    ...(account?.service === 'sneedchat' && buffer.kind !== 'server' && !buffer.name.startsWith('#')
      ? ([{ label: 'Invite someone…', icon: 'group_add', onClick: () => setInviting(true) }] as MenuEntry[])
      : []),
    // And a group chat can be named by whoever runs it - or the name taken off, so it goes by its people again.
    ...(sneedchatSide && sneedchatGroup?.group && sneedchatGroup.runGroup
      ? ([
          { label: 'Rename group…', icon: 'edit', onClick: () => setRenaming(true) },
          { label: "Clear the group's name", icon: 'backspace', onClick: () => void store.renameSneedchatGroup(buffer.id, '') }
        ] as MenuEntry[])
      : []),
    // An XMPP room has controls of its own: its settings, who holds what standing in it, an invitation, the subject.
    ...(account?.service === 'xmpp' && buffer.kind === 'channel'
      ? ([{ label: buffer.encrypted ? 'Stop encrypting this room' : 'Encrypt this room', icon: buffer.encrypted ? 'lock' : 'lock_open', onClick: () => void window.moho.rpc('xmppSetEncryption', { bufferId: buffer.id, on: !buffer.encrypted }).catch((e: Error) => store.toast('error', e.message)) }] as MenuEntry[])
      : []),
    ...(account?.service === 'xmpp' && buffer.kind === 'channel'
      ? ([{ label: 'Room settings…', icon: 'settings', onClick: () => setRoomDialog(true) }] as MenuEntry[])
      : []),
    // Matrix only, and about the room rather than anything in it. Reporting a
    // message says "this line was wrong"; there was no way to say "this place
    // is", which is the report a room made for something awful actually
    // needs. Offered to everybody, like the message report: it goes to the
    // homeserver's moderators and needs no power here.
    ...(account?.service === 'matrix'
      ? ([
          {
            label: 'Report this room…',
            icon: 'flag',
            danger: true,
            onClick: () => setReporting(true)
          }
        ] as MenuEntry[])
      : [])
  ]

  return (
    <>
      <button
        type="button"
        className={classes('header-nameplate', menu && 'open', buffer.topic && 'with-topic')}
        title={`${name} — options`}
        aria-haspopup="menu"
        onClick={(e) => open(e)}
      >
        {buffer.kind === 'dm' || buffer.avatarUrl ? (
          <Avatar
            accountId={buffer.accountId}
            name={buffer.name}
            url={buffer.avatarUrl}
            size={24}
            // Twitch has no presence for a whisper's other end; the badge says what it is instead.
            status={buffer.accountId.startsWith('twitch:') ? undefined : dmStatus(buffer, presence, buffers)}
            badge={buffer.kind === 'dm' ? 'mail' : undefined}
          />
        ) : null}
        <span className="main-header-title ellipsis">{name}</span>
        {buffer.ageRestricted && (
          <span className="buffer-age-mark small" title="Age-restricted: for adults only">
            18+
          </span>
        )}
        {/* What they are doing, beside the name: the game, or a state the dot's
            colour does not tell apart. */}
        {statusText && <span className="header-status small muted ellipsis">{statusText}</span>}
        {/* A whisper on Twitch is headed like a channel is - a picture and a name - so it says what it is. */}
        {buffer.kind === 'dm' && buffer.accountId.startsWith('twitch:') && <span className="header-status small muted">Whisper</span>}
      </button>

      {buffer.topic && <HeaderTopic topic={buffer.topic} service={account?.service} />}

      {menu && <ContextMenu x={menu.x} y={menu.y} entries={entries} onClose={close} />}

      {renaming && (
        <NamePrompt
          title="Rename group"
          detail="The name everybody in it sees, on the site and here."
          placeholder={name}
          confirmLabel="Rename"
          icon="edit"
          onConfirm={(title) => {
            setRenaming(false)
            void store.renameSneedchatGroup(buffer.id, title)
          }}
          onCancel={() => setRenaming(false)}
        />
      )}
      {inviting && <SneedchatInvite accountId={buffer.accountId} roomBufferId={buffer.id} onClose={() => setInviting(false)} />}
      {omemoDialog && buffer.remoteId && <XmppOmemoDialog bufferId={buffer.id} accountId={buffer.accountId} jid={buffer.remoteId} name={name} encrypted={!!buffer.encrypted} onClose={() => setOmemoDialog(false)} />}

      {roomDialog && <XmppRoomDialog bufferId={buffer.id} name={name} onClose={() => setRoomDialog(false)} />}

      {reporting && (
        <ReasonPrompt
          title={`Report ${name}`}
          detail="This goes to the people who run your homeserver, with the room. They see your reason and nothing else you have not said. Reporting a room does not leave it."
          placeholder="What is wrong with this room"
          confirmLabel="Report"
          danger
          onCancel={() => setReporting(false)}
          onConfirm={(reason) => {
            setReporting(false)
            void window.moho
              .rpc('reportMatrixRoom', { bufferId: buffer.id, reason })
              .then(() => store.toast('info', 'Reported to your homeserver'))
              .catch((e: Error) => store.toast('error', e.message))
          }}
        />
      )}

      {exporting && (
        <ExportDialog
          title={name}
          service={account?.service}
          oldestHeld={held.oldest}
          heldCount={held.count}
          onCancel={() => setExporting(false)}
          onConfirm={(range, opts) => {
            setExporting(false)
            void store.exportConversation(buffer.id, range, opts)
          }}
        />
      )}
    </>
  )
}
