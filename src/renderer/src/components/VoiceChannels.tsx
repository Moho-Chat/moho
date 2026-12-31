import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Icon, IconButton } from './Icon'
import { ContextMenu, useContextMenu } from './ContextMenu'
import { VoiceFaces } from './VoiceFaces'
import { VoiceMemberRow, type VoiceModAction, type VoiceModPowers } from './VoiceMemberRow'
import type { VoiceChannel } from '../../../shared/wire'
import { useChat, useStore } from '../state/hooks'
import type { RailGroup } from '../lib/groups'
import { classes } from '../lib/util'
import { filingEntries } from '../lib/buffermenu'

/** How many occupants to show inline before folding the rest behind a toggle. */
const INLINE_MEMBER_CAP = 12

/** The Discord guild a rail entry is, if it is one. The id carries it after the pipe - see nobilis's guild_group_id. */
const guildOf = (group: RailGroup | undefined): string =>
  group?.kind === 'guild' && group.accountId.startsWith('discord:') ? (group.id.split('|guild:')[1] ?? '') : ''

const NONE: VoiceChannel[] = []

/** The voice channels of the guild on screen, for the channel list to put under their headings. */
export function useGuildVoiceChannels(group: RailGroup | undefined): VoiceChannel[] {
  const store = useStore()
  const channels = useChat((s) => s.voiceChannels)
  const shownFor = useChat((s) => s.voiceGuildId)
  const guild = guildOf(group)
  const accountId = group?.accountId ?? ''
  useEffect(() => {
    if (!guild) return
    void store.refreshVoiceChannels(accountId, guild)
    void store.refreshVoiceSessions()
  }, [store, accountId, guild])
  // While a switch is in flight the previous guild's channels are still in the
  // store; showing them under the new guild's name would be a lie.
  return guild && shownFor === guild ? channels : NONE
}

/** What every voice channel row of one guild needs to know, asked for once. */
interface GuildVoiceState {
  group: RailGroup
  guild: string
  /** Any text buffer in this guild anchors profile lookups and guild moderation. */
  guildBufferId?: string
  powers: VoiceModPowers
  speaking: Set<string>
}

const GuildVoiceContext = createContext<GuildVoiceState | null>(null)

/** Around the channel list of a guild: who may be moderated in its voice channels, and who is talking. */
export function GuildVoice({ group, children }: { group: RailGroup; children: ReactNode }): JSX.Element {
  const sessions = useChat((s) => s.voiceSessions)
  const buffers = useChat((s) => s.buffers)
  const activeBufferId = useChat((s) => s.activeBufferId)
  const [powers, setPowers] = useState<VoiceModPowers>({})
  const guild = guildOf(group)
  const speaking = useSpeaking(group.accountId, !!guild && sessions.some((s) => s.accountId === group.accountId))
  const guildBufferId =
    buffers.find((b) => b.id === activeBufferId && b.groupId === group.id)?.id ??
    buffers.find((b) => b.groupId === group.id)?.id

  useEffect(() => {
    setPowers({})
    if (!guild || !guildBufferId) return
    let alive = true
    void window.moho
      .rpc<VoiceModPowers>('getDiscordPowers', { bufferId: guildBufferId })
      .then((p) => {
        if (alive && p) setPowers(p)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [guild, guildBufferId])

  return <GuildVoiceContext.Provider value={{ group, guild, guildBufferId, powers, speaking }}>{children}</GuildVoiceContext.Provider>
}

/** Moving a row of the channel list, by dragging it or from its menu. */
export interface RowFiling {
  draggable: boolean
  /** Being carried right now. */
  lifted: boolean
  onDragStart: () => void
  onDragEnd: () => void
  /** Out of the heading it is under; absent when it is under none. */
  onUnfile?: () => void
  /** Where its service has it; absent when it is there, or when taking it out does that. */
  onPutBack?: () => void
}

/**
 * One of a Discord guild's voice channels, in the channel list under its heading.
 *
 * Who is in a channel is shown before you join rather than after, because that
 * is the whole basis on which anyone decides whether to. Under a folded
 * heading an empty one is hidden; one with people in it stays, with their
 * faces in a row in place of the list, as Discord has it - and the one you are
 * in stays as it was, as a folded heading keeps its open channel.
 */
export function VoiceChannelRow({ channel, folded, filing }: { channel: VoiceChannel; folded: boolean; filing: RowFiling }): JSX.Element | null {
  const ctx = useContext(GuildVoiceContext)
  return ctx?.guild ? <ChannelRow c={channel} folded={folded} filing={filing} {...ctx} /> : null
}

function ChannelRow({
  c,
  folded,
  filing,
  group,
  guild,
  guildBufferId,
  powers,
  speaking
}: GuildVoiceState & { c: VoiceChannel; folded: boolean; filing: RowFiling }): JSX.Element | null {
  const store = useStore()
  const sessions = useChat((s) => s.voiceSessions)
  const watching = useChat((s) => s.discordWatching)
  const [expanded, setExpanded] = useState(false)
  const { menu, open: openMenu, close: closeMenu } = useContextMenu()

  const session = sessions.find((s) => s.accountId === group.accountId)

  const moderateUser = (userId: string, nick: string, action: 'kick' | 'ban' | 'mute' | VoiceModAction): void => {
    if (!guildBufferId) return
    void window.moho
      .rpc('moderateDiscordMember', {
        bufferId: guildBufferId,
        userId,
        action,
        minutes: action === 'mute' ? 10 : undefined
      })
      .then(() => {
        const verb: Record<string, string> = {
          kick: 'Kicked',
          ban: 'Banned',
          mute: 'Timed out',
          voice_mute: 'Server muted',
          voice_unmute: 'Server unmuted',
          voice_deafen: 'Server deafened',
          voice_undeafen: 'Server undeafened',
          voice_disconnect: 'Disconnected'
        }
        store.toast('info', `${verb[action] ?? 'Updated'} ${nick}`)
      })
      .catch((e: Error) => store.toast('error', e.message))
  }

  const here = session?.channelId === c.id
  // On a stage the speakers come first and the audience after, which
  // is the order anybody deciding whether to listen reads it in.
  const members = c.stage
    ? [...(c.members ?? [])].sort((a, b) => Number(!!a.suppressed) - Number(!!b.suppressed))
    : (c.members ?? [])
  const crowded = members.length > INLINE_MEMBER_CAP
  const showAll = !crowded || expanded
  // When a channel is crowded, surface yourself, active speakers, and
  // people sharing a screen or camera before truncating the rest.
  const visibleMembers = showAll
    ? members
    : [...members]
        .sort((a, b) => {
          const rank = (m: typeof a): number =>
            (m.isSelf ? 16 : 0) +
            (speaking.has(m.userId) ? 8 : 0) +
            (m.streaming || m.video ? 4 : 0) +
            (c.stage && !m.suppressed ? 2 : 0) +
            (m.handRaised ? 1 : 0)
          return rank(b) - rank(a)
        })
        .slice(0, INLINE_MEMBER_CAP)
  const hiddenCount = members.length - visibleMembers.length
  const showLimit = c.userLimit > 0 && members.length >= c.userLimit - 1
  const compact = folded && !here
  if (compact && members.length === 0) return null
  const does = here ? `Show ${c.name}` : c.stage ? `Listen to ${c.name}` : `Join ${c.name}`
  return (
    <div className={classes('voice-channel', here && 'active', filing.lifted && 'lifted')}>
      {/* The row and the way out of it are siblings: a button inside a
          button is not valid, and the click that meant "disconnect"
          also reached the row's own handler. */}
      <div className="voice-channel-row" onContextMenu={filing.onUnfile || filing.onPutBack ? openMenu : undefined}>
        <button
          type="button"
          className="voice-channel-main"
          draggable={filing.draggable}
          onDragStart={(e) => {
            // Chromium abandons a drag whose dataTransfer was never written to.
            e.dataTransfer.setData('text/plain', c.name)
            e.dataTransfer.effectAllowed = 'move'
            filing.onDragStart()
          }}
          onDragEnd={filing.onDragEnd}
          title={filing.draggable ? `${does} — drag to move it` : does}
          onClick={() =>
            here ? store.focusVoiceStage(group.accountId, guild) : void store.joinVoice(group.accountId, guild, c.id)
          }
        >
          <Icon name={c.stage ? 'podium' : 'volume_up'} size={15} />
          <span className="ellipsis">{c.name}</span>
          {/* A limit only means something once it is close to being hit;
              for a crowded channel without one, show the total count. */}
          {showLimit ? (
            <span className="small muted voice-limit">
              {members.length}/{c.userLimit}
            </span>
          ) : (
            crowded && <span className="small muted voice-limit">{members.length}</span>
          )}
        </button>
        {here && <IconButton name="call_end" size={16} title="Disconnect" onClick={() => void store.leaveVoice(group.accountId)} />}
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          entries={filingEntries({ service: 'discord', onUnfile: filing.onUnfile, onPutBack: filing.onPutBack }).filter((e) => !('separator' in e))}
          onClose={closeMenu}
        />
      )}
      {/* What a live stage is about. A stage with no topic is not on. */}
      {c.stage && c.topic && <div className="voice-stage-topic small muted ellipsis">{c.topic}</div>}

      {compact && <VoiceFaces accountId={group.accountId} people={members.map((m) => ({ userId: m.userId, name: m.nick, avatarUrl: m.avatarUrl }))} />}

      {!compact && visibleMembers.map((m) => {
        const streamWatched = !!watching[`${group.accountId}|${m.userId}`]
        const previewKey = `${group.accountId}|guild:${guild}:${c.id}:${m.userId}`
        return (
          <VoiceMemberRow
            key={m.userId}
            accountId={group.accountId}
            service="discord"
            userId={m.userId}
            nick={m.nick}
            avatarUrl={m.avatarUrl}
            isSelf={m.isSelf}
            speaking={speaking.has(m.userId)}
            muted={!!m.muted}
            deafened={!!m.deafened}
            streaming={!!m.streaming}
            video={!!m.video}
            channelName={c.name}
            inChannel={here}
            profileBufferId={guildBufferId}
            watchingStream={streamWatched}
            supportsUserVolume
            streamPreviewKey={previewKey}
            fetchStreamPreview={
              m.streaming
                ? () =>
                    window.moho
                      .rpc<{ url?: string | null }>('getDiscordStreamPreview', {
                        accountId: group.accountId,
                        guildId: guild,
                        channelId: c.id,
                        userId: m.userId
                      })
                      .then((r) => r?.url ?? null)
                      .catch(() => null)
                : undefined
            }
            onWatchStream={
              m.streaming && !m.isSelf
                ? () => {
                    const watch = (): void => {
                      void store.watchDiscordStream(group.accountId, m.userId, m.nick, {
                        channelId: c.id,
                        guildId: guild
                      })
                      store.focusVoiceStage(group.accountId, guild)
                    }
                    if (here) watch()
                    else void store.joinVoice(group.accountId, guild, c.id).then(watch)
                  }
                : undefined
            }
            onStopWatching={
              streamWatched
                ? () => void store.stopWatchingDiscordStream(group.accountId, m.userId)
                : undefined
            }
            onDisconnectSelf={here ? () => void store.leaveVoice(group.accountId) : undefined}
            perms={powers}
            onModerate={guildBufferId ? (action) => moderateUser(m.userId, m.nick, action) : undefined}
            onVoiceModerate={guildBufferId ? (action) => moderateUser(m.userId, m.nick, action) : undefined}
          >
            {c.stage && m.suppressed && !m.handRaised && <span className="muted voice-you">listening</span>}
            {c.stage && m.handRaised && (
              <span className="muted" title={`${m.nick} has asked to speak`}>
                <Icon name="front_hand" size={13} />
              </span>
            )}
            {/* Muted and deafened say so, the way Discord's own list does. */}
            {m.deafened ? (
              <span className="voice-state" title={`${m.nick} has deafened themselves`}>
                <Icon name="headset_off" size={13} />
              </span>
            ) : (
              m.muted && (
                <span className="voice-state" title={`${m.nick} is muted`}>
                  <Icon name="mic_off" size={13} />
                </span>
              )
            )}
            {m.streaming && (
              <span className="muted" title={`${m.nick} is sharing a screen`}>
                <Icon name="screen_share" size={13} />
              </span>
            )}
            {m.video && (
              <span className="muted" title={`${m.nick} has a camera on`}>
                <Icon name="videocam" size={13} />
              </span>
            )}
          </VoiceMemberRow>
        )
      })}
      {!compact && crowded && (
        <button
          type="button"
          className="voice-member-more small muted"
          onClick={() => setExpanded(!expanded)}
        >
          {showAll ? 'Show fewer' : `+${hiddenCount} more`}
        </button>
      )}
    </div>
  )
}

/**
 * Who is audible right now in the call this account is in, by user id.
 *
 * Asked of the daemon several times a second, but only while there is a call
 * to ask about and the window is showing: the levels exist only for a
 * connection this machine holds.
 */
function useSpeaking(accountId: string, inCall: boolean): Set<string> {
  const [speaking, setSpeaking] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!inCall) {
      setSpeaking((s) => (s.size ? new Set() : s))
      return
    }
    const tick = async (): Promise<void> => {
      // What the screenshot harness says is being heard (scripts/ui-shots.mjs);
      // only in a window it started.
      const staged = window.moho.uiShots
        ? (window as unknown as { __shotsSpeakers?: string[] }).__shotsSpeakers
        : undefined
      if (staged) {
        const now = new Set(staged)
        setSpeaking((was) => (was.size === now.size && [...now].every((id) => was.has(id)) ? was : now))
        return
      }
      try {
        const levels = await window.moho.rpc<
          { accountId: string; speakers?: { userId: string; peak: number }[] }[]
        >('getVoiceLevels')
        const mine = levels.find((l) => l.accountId === accountId)
        const now = new Set((mine?.speakers ?? []).filter((s) => s.peak > 0.01).map((s) => s.userId))
        setSpeaking((was) => (was.size === now.size && [...now].every((id) => was.has(id)) ? was : now))
      } catch {
        // No answer is no ring.
      }
    }
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void tick()
    }, 200)
    return () => clearInterval(timer)
  }, [accountId, inCall])
  return speaking
}
