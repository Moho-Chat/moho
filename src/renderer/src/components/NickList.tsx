import { SneedchatInvite } from './SneedchatInvite'
import { activityLabel } from '../lib/activity'
import { ActivityLine } from './ActivityLine'
import { useEffect, useMemo, useState } from 'react'
import { Avatar } from './Avatar'
import { Icon, IconButton } from './Icon'
import { ContextMenu, useContextMenu, type MenuEntry } from './ContextMenu'
import { useActiveBuffer, useChat, useComfy, useIdSetPref, useStore } from '../state/hooks'
import { RouteAccount } from '../lib/route'
import { classes, hasDirectMessages, ignoreLabel, nickColor } from '../lib/util'
import { TwitchPoints } from './TwitchPoints'
import { KickPoints } from './KickPoints'
import { ReasonPrompt } from './ReasonPrompt'
import { Modal } from './Modal'
import type { Member } from '../../../shared/wire'
import { steamRoomIds, type SteamChatGroup } from '../lib/steamchat'
import { profileHoverProps } from '../lib/profilehover'

/**
 * The member list for the active channel. Two grouping modes, both driven off
 * the same protocol-agnostic presenceChange shape:
 *
 * - "presence": online / offline, used whenever the roster carries a status -
 *   Matrix and Discord today. Sorted by power level where the protocol has
 *   one, then alphabetically.
 * - "tier": owner / moderator / regular by rank prefix, alphabetical within
 *   each. Used where there is no presence to report, which is also where rank
 *   is the more useful thing to show - IRC, and Sneedchat's site owner.
 *
 * Chosen from the data rather than from the service name, so a protocol that
 * starts reporting presence needs no change here. The one exception is an
 * XMPP room, grouped by its own five standings (see XMPP_RANKS): everybody in
 * it is present by being there, so presence would not divide it.
 */
/**
 * What a member-list menu can ask for.
 *
 * `mute` is the one that means different things: on Matrix it lowers somebody
 * below the send threshold, on IRC it takes their voice in a moderated
 * channel. Same intent, so the same word, resolved where it is sent.
 */
export type ModerationAction = 'kick' | 'ban' | 'mute' | 'unmute' | 'op' | 'deop' | 'voice'

/**
 * A rank word shortened to something that fits beside a name.
 *
 * Deliberately the same abbreviations the message byline uses, so the same
 * person reads the same way in both places. An unfamiliar word keeps its own
 * first letters rather than being dropped.
 */
/**
 * What hovering a member says about them.
 *
 * Everything the network has actually told us, and nothing it has not. On IRC
 * that is now a hostmask and a services account where the server offered them
 * — the two facts that say which *person* a nick belongs to — and on every
 * other service it stays what it was.
 */
function memberTitle(member: Member): string {
  const lines = [member.nick]
  if (member.activity) lines.push(activityLabel(member.activity))
  if (member.account) lines.push(`identified as ${member.account}`)
  if (member.host) lines.push(member.host)
  if (lines.length === 1 && member.userId) return member.userId
  return lines.join('\n')
}

function shortBadge(prefix: string): string {
  const short: Record<string, string> = {
    broadcaster: 'HOST',
    moderator: 'MOD',
    subscriber: 'SUB',
    founder: 'FDR',
    og: 'OG',
    vip: 'VIP',
    staff: 'STAFF'
  }
  return short[prefix] ?? prefix.slice(0, 3).toUpperCase()
}

/**
 * An XMPP room's standings, highest first, as the daemon names them: the
 * lasting affiliations owner and admin, then the moderator and visitor roles.
 * A participant - the ordinary occupant with voice - has no word. A visitor
 * is somebody the room will not let speak, which is "muted" here as it is
 * everywhere else in moho. The group a member is in is the whole of how their
 * standing is shown: no badge beside the name repeats it.
 */
const XMPP_RANKS: Record<string, { group: string; order: number }> = {
  owner: { group: 'Owners', order: 0 },
  admin: { group: 'Admins', order: 1 },
  moderator: { group: 'Moderators', order: 2 },
  '': { group: 'Participants', order: 3 },
  visitor: { group: 'Muted', order: 4 }
}

/**
 * A Sneedchat room's member list as the site lists it: a group per rank the
 * chat names (Staff), in the order the daemon gives them, then everybody else
 * under Online. Alphabetical within each.
 */
function sneedchatGroups(members: Member[]): { label: string; members: Member[] }[] {
  // `watching` is the daemon's section for those watching the room's featured stream, after the ranks.
  const labels: Record<string, string> = { staff: 'Staff', moderator: 'Moderators', watching: 'Watching' }
  const order: string[] = []
  for (const m of members) if (m.prefix && !order.includes(m.prefix)) order.push(m.prefix)
  const byName = (a: Member, b: Member): number => a.nick.localeCompare(b.nick)
  return [
    ...order.map((rank) => ({
      label: labels[rank] ?? rank.charAt(0).toUpperCase() + rank.slice(1),
      members: members.filter((m) => m.prefix === rank).sort(byName)
    })),
    { label: 'Online', members: members.filter((m) => !m.prefix).sort(byName) }
  ].filter((g) => g.members.length > 0)
}

/** An XMPP room's member list, one group per standing, alphabetical within each. */
function xmppGroups(members: Member[]): { label: string; members: Member[] }[] {
  const rankOf = (m: Member): (typeof XMPP_RANKS)[string] => XMPP_RANKS[m.prefix ?? ''] ?? XMPP_RANKS['']
  return Object.values(XMPP_RANKS)
    .sort((a, b) => a.order - b.order)
    .map((rank) => ({
      label: rank.group,
      members: members.filter((m) => rankOf(m) === rank).sort((a, b) => a.nick.localeCompare(b.nick))
    }))
    .filter((g) => g.members.length > 0)
}

/**
 * What the local user may do in a Kick channel.
 *
 * Read off their own badge in the list, which is only there once they have
 * spoken - so a moderator who has said nothing yet is offered nothing. That
 * is the honest reading: nothing here knows they are a moderator until Kick
 * says so, and the alternative is offering actions that come back refused.
 */
function kickPermissions(members: Member[], me: string): Record<string, boolean> {
  if (!me) return {}
  const mine = members.find((m) => m.nick.toLowerCase() === me.toLowerCase())?.prefix ?? ''
  const moderator = mine === 'moderator' || mine === 'broadcaster'
  return { canKick: moderator, canBan: moderator, canMute: moderator }
}

/**
 * Why the list says what it says, for the one service where it needs saying.
 */
function rosterNote(service: string | undefined, total: number, listed: number): string | undefined {
  // A server too large to list whole: those online, the most senior first.
  if (service === 'stoat') return total > listed ? `${total.toLocaleString()} are online. Only the ${listed.toLocaleString()} most senior are listed` : undefined
  if (service !== 'kick' && service !== 'twitch') return undefined
  const base = `${service === 'twitch' ? 'Twitch' : 'Kick'} has no viewer list — this counts everybody who has spoken here since you opened it`
  return total > listed ? `${base}. The ${listed.toLocaleString()} most recent are listed.` : base
}

/**
 * What the local user may do in an IRC channel, read off their own prefix.
 *
 * `~` founder, `&` admin, `@` operator, `%` halfop, `+` voice - the ranks in
 * descending order, of which the top three can throw somebody out and halfop
 * usually can. Deliberately generous at the halfop boundary: networks disagree
 * about what a halfop may do, and offering an action the server then refuses
 * is a better failure than hiding one it would have allowed.
 */
function ircPermissions(members: Member[], currentNick: string): Record<string, boolean> {
  if (!currentNick) return {}
  const me = members.find((m) => m.nick.toLowerCase() === currentNick.toLowerCase())
  const prefix = me?.prefix ?? ''
  const operator = /[~&@]/.test(prefix)
  const halfop = prefix.includes('%')
  return {
    canKick: operator || halfop,
    canBan: operator || halfop,
    // "Mute" on IRC is taking somebody's voice in a moderated channel, which
    // is an operator's job rather than a halfop's on most networks.
    canMute: operator,
    canOp: operator
  }
}

/** What a Discord account may do in the guild a conversation belongs to. */
interface DiscordPowers {
  canKick?: boolean
  canBan?: boolean
  canMute?: boolean
  canAssignRoles?: boolean
  roles?: { id: string; name: string; colour?: string | null }[]
}

export function NickList(): JSX.Element {
  const store = useStore()
  const comfy = useComfy()
  const buffer = useActiveBuffer()
  const presenceByBuffer = useChat((s) => s.presenceByBuffer)
  const accounts = useChat((s) => s.accounts)
  const permissions = useChat((s) => s.matrixPermissions)
  const [blocked, toggleBlocked, isBlocked] = useIdSetPref('blockedNicks')
  const [searchActive, setSearchActive] = useState(false)
  // Somebody being invited to a Kiwi Farms side room, from their name here.
  const [inviting, setInviting] = useState<{ id: string; name: string } | null>(null)
  const [query, setQuery] = useState('')

  const members = (buffer && presenceByBuffer[buffer.id]) || []
  const total = useChat((s) => (buffer ? s.presenceTotalByBuffer[buffer.id] : undefined)) ?? members.length
  const account = buffer && accounts.find((a) => a.id === buffer.accountId)
  // Any protocol that reports presence gets the online/offline split.
  const hasPresence = members.some((m) => m.status !== undefined)
  // Calling is Discord-only for now, and needs an account id to place from.
  const canCall = account?.service === 'discord'
  // Somebody can be added to a group message from the header, and until now
  // could never be taken out again from anywhere. The same test the add side
  // uses: a Discord direct message with more than one other person in it is a
  // group, and a one-to-one is not something anybody can be removed from.
  const sneedchatPowers = useChat((s) => (buffer ? s.sneedchatPowers[buffer.id] : undefined))
  useEffect(() => {
    if (account?.service === 'sneedchat' && buffer) store.ensureSneedchatPowers(buffer.id)
  }, [account?.service, buffer, store])
  const isGroupDm =
    (account?.service === 'discord' && buffer?.kind === 'dm' && members.filter((m) => m.userId).length > 1) ||
    // A Fluxer group is listed under its own heading; its own row is left without the button.
    (account?.service === 'fluxer' && buffer?.category === 'Groups')
  // Matrix answers this from the server, which is where its power levels live.
  // IRC's answer is already on screen: the member list carries every nick's
  // prefix, including ours, so what we may do is whatever our own prefix says.
  // Both are advisory - the server re-checks either way and refuses if we were
  // wrong, exactly as any other client would be refused.
  // Kick answers this from the badges it already sent: the local user is a
  // moderator of a channel if their own row says so. Matched on the name Kick
  // knows, never the local one - renaming yourself must not cost you your own
  // moderator buttons. Same shape as IRC's,
  // and advisory in the same way - Kick re-checks and refuses if we were
  // wrong, which it explains far better than a status code would.
  // Discord answers this from the roles it has already sent - it has no
  // endpoint for "what may I do", so its own client works this out the same
  // way. Advisory like the rest: the service re-checks and refuses.
  const [discordPowers, setDiscordPowers] = useState<DiscordPowers | null>(null)
  useEffect(() => {
    setDiscordPowers(null)
    if ((account?.service !== 'discord' && account?.service !== 'stoat' && account?.service !== 'fluxer' && account?.service !== 'xmpp') || !buffer) return
    void window.moho
      .rpc<DiscordPowers>(account.service === 'stoat' || account.service === 'fluxer' ? 'getStoatPowers' : account.service === 'xmpp' ? 'getXmppPowers' : 'getDiscordPowers', { bufferId: buffer.id })
      .then(setDiscordPowers)
      .catch(() => {
        /* advisory only: no answer means no moderation entries */
      })
  }, [account?.service, account?.id, buffer?.id])

  // Steam answers from the group: what the account's roles allow there.
  const [steamPowers, setSteamPowers] = useState<Record<string, boolean>>({})
  const steamRoom = account?.service === 'steam' ? steamRoomIds(buffer) : null
  useEffect(() => {
    setSteamPowers({})
    if (!steamRoom || !account) return
    let live = true
    void window.moho
      .rpc<SteamChatGroup[]>('steamChatGroups', { accountId: account.id, groupId: steamRoom.group })
      .then((g) => live && g[0] && setSteamPowers({ canKick: g[0].mayModerate, canBan: g[0].mayModerate, canMute: false }))
      .catch(() => {
        /* advisory only: no answer means no moderation entries */
      })
    return () => {
      live = false
    }
  }, [account?.id, steamRoom?.group])

  const perms =
    account?.service === 'steam'
      ? steamPowers
      : account?.service === 'irc'
      ? ircPermissions(members, account.currentNick)
      : account?.service === 'kick'
        ? kickPermissions(members, account.currentNick)
        : account?.service === 'discord' || account?.service === 'stoat' || account?.service === 'fluxer' || account?.service === 'xmpp'
          ? discordPowers ?? {}
          : (buffer && permissions[buffer.id]) || {}

  const groups = useMemo(() => {
    const filtered = query
      ? members.filter((m) => m.nick.toLowerCase().includes(query.toLowerCase()))
      : members

    // Everybody in an XMPP room is present by being there, so online/offline
    // would be one group of everybody. Standing is what tells them apart; the
    // dot on each face still says who is away.
    if (account?.service === 'xmpp' && buffer?.kind === 'channel') return xmppGroups(filtered)
    // Sneedchat's own grouping, by the rank the chat gives each member.
    if (account?.service === 'sneedchat') return sneedchatGroups(filtered)

    if (hasPresence) {
      const byPower = (a: Member, b: Member): number =>
        (b.powerLevel ?? 0) - (a.powerLevel ?? 0) || a.nick.localeCompare(b.nick)
      // Roles listed apart come first, highest first, each with whoever online holds it as their highest; everybody
      // else is online or offline as usual. A role is only a heading while somebody online is under it.
      const hoisted = filtered.filter((m) => !m.away && m.hoist)
      const headings = Array.from(new Map(hoisted.map((m) => [m.hoist as string, m.hoistRank ?? 0])).entries()).sort((a, b) => b[1] - a[1])
      return [
        ...headings.map(([label]) => ({ label, members: hoisted.filter((m) => m.hoist === label).sort(byPower) })),
        { label: 'Online', members: filtered.filter((m) => !m.away && !m.hoist).sort(byPower) },
        { label: 'Offline', members: filtered.filter((m) => m.away).sort(byPower) }
      ].filter((g) => g.members.length > 0)
    }

    const byName = (a: Member, b: Member): number => a.nick.localeCompare(b.nick)
    // Guard the empty prefix explicitly: indexOf('') is 0, which is the
    // owner slot, so every unranked member - all of Sneedchat, and any
    // ordinary IRC user - was being filed under Owners.
    //
    // Kick says the same thing in words rather than symbols, since its badges
    // have names and no agreed sigils. Mapped onto the same ranks so one
    // grouping serves both rather than each protocol growing its own.
    const rank = (m: Member): number => {
      if (!m.prefix) return -1
      const named: Record<string, number> = { broadcaster: 0, moderator: 2, vip: 3, og: 4, founder: 4, subscriber: 4 }
      return m.prefix in named ? named[m.prefix] : '~&@%+'.indexOf(m.prefix)
    }
    return [
      { label: 'Owners', members: filtered.filter((m) => rank(m) === 0).sort(byName) },
      { label: 'Moderators', members: filtered.filter((m) => rank(m) > 0 && rank(m) < 4).sort(byName) },
      { label: 'Members', members: filtered.filter((m) => rank(m) === -1 || rank(m) === 4).sort(byName) }
    ].filter((g) => g.members.length > 0)
  }, [members, hasPresence, query, account?.service, buffer?.kind])

  return (
    <RouteAccount.Provider value={buffer ? buffer.accountId : undefined}>
    <div className="nicklist">
      {inviting && account && <SneedchatInvite accountId={account.id} person={inviting} onClose={() => setInviting(null)} />}
      <div className="nicklist-header">
        {searchActive ? (
          <input
            className="text-field small"
            autoFocus
            placeholder="Filter…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchActive(false)
                setQuery('')
              }
            }}
          />
        ) : (
          // Named for what the list actually is. Kick has no viewer list to
          // ask for - it is built from who has spoken - and calling that
          // "members" would claim to know something nobody here can know.
          <span className="small muted ellipsis" title={rosterNote(account?.service, total, members.length)}>
            {total.toLocaleString()} {account?.service === 'kick' || account?.service === 'twitch' ? 'recently talking' : account?.service === 'stoat' && !members.some((m) => m.away) ? 'online' : total === 1 ? 'member' : 'members'}
          </span>
        )}
        <IconButton
          name={searchActive ? 'close' : 'search'}
          size={15}
          title={searchActive ? 'Clear filter' : 'Filter members'}
          onClick={() => {
            setSearchActive(!searchActive)
            if (searchActive) setQuery('')
          }}
        />
      </div>

      <div className="nicklist-scroll">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="nicklist-group small muted">
              {/* The count is in the head already when this is the only group there is. */}
              {groups.length > 1 ? `${group.label} — ${group.members.length}` : group.label}
            </div>
            {group.members.map((member) => (
              <MemberRow
                key={member.userId || member.nick}
                member={member}
                comfy={comfy}
                blockKey={`${buffer?.accountId}|${member.nick}`}
                blocked={isBlocked(`${buffer?.accountId}|${member.nick}`)}
                canOpenDm={hasDirectMessages(account?.service)}
                canSendFile={account?.service === 'irc'}
                canCall={canCall && !!member.userId}
                onRemoveFromGroup={
                  // A Kiwi Farms group chat: its owner may take people out (one nobody owns, anybody in it).
                  account?.service === 'sneedchat' && sneedchatPowers?.runGroup && member.nick !== account.currentNick && member.nick !== account.displayName
                    ? () => buffer && void store.removeSneedchatMember(buffer.id, member.userId || member.nick, member.nick)
                    : isGroupDm && member.userId && `${account?.service}:${member.userId}` !== account?.id
                    ? () => {
                        if (!buffer || !account) return
                        void window.moho
                          .rpc('removeFromDiscordGroupDm', {
                            accountId: account.id,
                            bufferId: buffer.id,
                            userId: member.userId
                          })
                          .then(() => store.toast('info', `Removed ${member.nick} from this group.`))
                          .catch((e: Error) => store.toast('error', e.message))
                      }
                    : undefined
                }
                perms={perms}
                service={account?.service}
                onSetPower={(level) => {
                  if (!buffer || !account) return
                  void window.moho
                    .rpc('setMatrixPowerLevel', {
                      accountId: account.id,
                      bufferId: buffer.id,
                      userId: member.userId || member.nick,
                      level
                    })
                    .catch((e: Error) => store.toast('error', e.message))
                }}
                onReport={
                  account?.service === 'matrix' && member.userId
                    ? (reason) => {
                        void window.moho
                          .rpc('reportMatrixUser', {
                            accountId: account.id,
                            userId: member.userId,
                            reason
                          })
                          .then(() => store.toast('info', 'Reported to your homeserver'))
                          .catch((e: Error) => store.toast('error', e.message))
                      }
                    : undefined
                }
                onUnfriend={
                  (account?.service === 'stoat' || account?.service === 'fluxer') && member.relationship === 'Friend' && member.userId
                    ? () => {
                        void window.moho
                          .rpc('answerStoatFriendRequest', { accountId: account.id, userId: member.userId, accept: false })
                          .then(() => store.toast('info', `${member.nick} is no longer a friend`))
                          .catch((e: Error) => store.toast('error', e.message))
                      }
                    : undefined
                }
                onToggleBlock={toggleBlocked}
                onIgnore={(ignored) => {
                  if (!account) return
                  // The protocol id where the service has one - a display
                  // name can be changed and reused, and on IRC it is all
                  // there is.
                  store.setIgnored(account.id, member.userId || member.nick, ignored, member.nick)
                }}
                onMention={() => store.startReply('', member.nick, '')}
                onModerate={(action) => {
                  if (!buffer || !account) return
                  // Each protocol says this its own way. Matrix has an RPC per
                  // action because power levels are state events; IRC has the
                  // commands it has always had, typed into the channel - which
                  // is exactly what this menu existed to save somebody doing
                  // by hand, and did not, because it only ever spoke Matrix.
                  if (account.service === 'irc') {
                    // "Mute" on IRC is taking somebody's voice, which is what
                    // it means in a moderated channel - there is no separate
                    // mute to give.
                    const command = action === 'mute' ? 'devoice' : action
                    void window.moho
                      .rpc('sendMessage', { bufferId: buffer.id, body: `/${command} ${member.nick}` })
                      .catch((e: Error) => store.toast('error', e.message))
                    return
                  }
                  if (account.service === 'kick') {
                    // "Kick" is a timeout on Kick - there is nothing to
                    // remove somebody from - and "mute" means the same thing,
                    // so both become the short ban that they are.
                    const kickAction = action === 'ban' ? 'ban' : 'timeout'
                    void window.moho
                      .rpc('moderateKickUser', {
                        accountId: account.id,
                        bufferId: buffer.id,
                        username: member.nick,
                        action: kickAction,
                        minutes: 10
                      })
                      .catch((e: Error) => store.toast('error', e.message))
                    return
                  }
                  if (account.service === 'telegram') {
                    if (action === 'voice' || action === 'unmute') return
                    const said = { ban: 'Banned', mute: 'Muted for 10 minutes', kick: 'Removed', op: 'Made an administrator:', deop: 'No longer an administrator:' }[action]
                    void window.moho
                      .rpc('moderateTelegramMember', { bufferId: buffer.id, userId: member.userId, action })
                      .then(() => {
                        store.toast('info', `${said} ${member.nick}`)
                        // The marks in the list come from Telegram: read them again.
                        if (action === 'op' || action === 'deop') void window.moho.rpc('requestMemberList', { bufferId: buffer.id }).catch(() => undefined)
                      })
                      .catch((e: Error) => store.toast('error', e.message))
                    return
                  }
                  if (account.service === 'steam') {
                    const group = steamRoomIds(buffer)?.group
                    if (!group || !member.userId || (action !== 'kick' && action !== 'ban' && action !== 'mute')) return
                    // Mute is ten minutes, as it is on Discord; kick and ban are
                    // the group's own.
                    void window.moho
                      .rpc('steamChatGroupAction', {
                        accountId: account.id,
                        groupId: group,
                        action,
                        steamid: member.userId,
                        seconds: action === 'mute' ? 600 : 3600,
                        banned: true
                      })
                      .then(() => store.toast('info', `${action === 'ban' ? 'Banned' : action === 'mute' ? 'Muted' : 'Removed'} ${member.nick}`))
                      .catch((e: Error) => store.toast('error', e.message))
                    return
                  }
                  if (account.service === 'xmpp') {
                    // A role is by nickname and standing by address, which the room only shows where it is not anonymous.
                    const mapped: Record<string, string> = { kick: 'kick', ban: 'ban', mute: 'mute', voice: 'voice', op: 'moderator', deop: 'voice' }
                    const act = mapped[action]
                    if (!act) return
                    void window.moho
                      .rpc('xmppRoomAction', { bufferId: buffer.id, action: act, nick: member.nick, jid: member.userId && member.userId.includes('@') && !member.userId.includes('/') ? member.userId : undefined })
                      .then(() => store.toast('info', `${act === 'ban' ? 'Banned' : act === 'kick' ? 'Removed' : 'Changed'} ${member.nick}`))
                      .catch((e: Error) => store.toast('error', e.message))
                    return
                  }
                  if (account.service === 'stoat' || account.service === 'fluxer') {
                    if (action !== 'kick' && action !== 'ban' && action !== 'mute' && action !== 'unmute') return
                    void window.moho
                      .rpc('moderateStoatMember', { bufferId: buffer.id, userId: member.userId, action, minutes: 10 })
                      .then(() =>
                        store.toast(
                          'info',
                          action === 'ban'
                            ? `Banned ${member.nick}`
                            : action === 'mute'
                              ? `${member.nick} is ${account.service === 'fluxer' ? 'timed out' : 'muted'} for 10 minutes`
                              : action === 'unmute'
                                ? `${member.nick} can talk again`
                                : `Removed ${member.nick}`
                        )
                      )
                      .catch((e: Error) => store.toast('error', e.message))
                    return
                  }
                  if (account.service === 'discord') {
                    // Discord's own three, and "mute" is a timeout there -
                    // the same word this menu uses everywhere, meaning what
                    // the service means by it.
                    void window.moho
                      .rpc('moderateDiscordMember', {
                        bufferId: buffer.id,
                        userId: member.userId || member.nick,
                        action,
                        minutes: 10
                      })
                      .catch((e: Error) => store.toast('error', e.message))
                    return
                  }
                  if (action === 'op' || action === 'deop' || action === 'voice') {
                    store.toast('error', 'Only IRC has channel ranks')
                    return
                  }
                  const method =
                    action === 'kick'
                      ? 'kickMatrixMember'
                      : action === 'ban'
                        ? 'banMatrixMember'
                        : 'muteMatrixMember'
                  void window.moho
                    .rpc(method, {
                      accountId: account.id,
                      bufferId: buffer.id,
                      userId: member.userId || member.nick
                    })
                    .catch((e: Error) => store.toast('error', e.message))
                }}
                onSetRole={(roleId, give) => {
                  if (!buffer) return
                  void window.moho
                    .rpc(account?.service === 'stoat' || account?.service === 'fluxer' ? 'setStoatMemberRole' : 'setDiscordMemberRole', {
                      bufferId: buffer.id,
                      userId: member.userId || member.nick,
                      roleId,
                      give
                    })
                    .catch((e: Error) => store.toast('error', e.message))
                }}
                onCall={() => {
                  if (!account) return
                  store.toast('info', `Calling ${member.nick}…`)
                  void window.moho
                    .rpc<{ bufferId: string }>('callDiscordUser', {
                      accountId: account.id,
                      userId: member.userId
                    })
                    // Go to the conversation the call is in, which is where
                    // hanging up and everything else about it lives.
                    .then((r) => store.selectBuffer(r.bufferId))
                    .catch((e: Error) => store.toast('error', `Couldn't call: ${e.message}`))
                }}
                onProfile={
                  buffer ? (anchor) => store.showProfile(buffer.id, member.nick, member.userId, { anchor }) : undefined
                }
                profileHover={buffer ? profileHoverProps(store, buffer.id, member.nick, member.userId) : undefined}
                onSendFile={() => account && void store.sendFileTo(account.id, member.nick)}
                onOpenDm={() => {
                  if (!account) return
                  // Which method each service wants, and whether it can work
                  // from a name or needs an id, is settled in one place rather
                  // than at every call site that offers this.
                  void store.openDirectMessage(account.id, member.userId ?? '', member.nick)
                }}
                onSecretChat={
                  account?.service === 'telegram' && member.userId && !member.bot
                    ? () => void store.startTelegramSecretChat(account.id, member.userId ?? '')
                    : undefined
                }
                onInvite={
                  account?.service === 'sneedchat' && member.nick !== account.currentNick && member.nick !== account.displayName
                    ? () => setInviting({ id: member.userId ?? '', name: member.nick })
                    : undefined
                }
              />
            ))}
          </div>
        ))}
        {members.length === 0 && <div className="nicklist-empty small muted">No member list yet.</div>}
        {blocked.length > 0 && <div className="nicklist-group small muted">{blocked.length} blocked</div>}
      </div>
      {/* Kick's own plaque, at the foot of the list where Kick puts it. Only
          on Kick, and only in a channel - it is a standing in this room, and
          there is no such thing in a whisper. */}
      {account?.service === 'kick' && buffer?.kind === 'channel' && buffer && (
        <KickPoints bufferId={buffer.id} />
      )}
      {/* Twitch's, for an account that has the twitch.tv session that can see them. */}
      {account?.service === 'twitch' && account.webSession && buffer?.kind === 'channel' && buffer && (
        <TwitchPoints bufferId={buffer.id} />
      )}
    </div>
    </RouteAccount.Provider>
  )
}

interface MemberRowProps {
  member: Member
  /**
   * Comfy draws the list as Discord does - a face on everybody, with what
   * they are doing under their name - on every service. Classic draws names,
   * as IRC and Sneedchat always have.
   */
  comfy: boolean
  blockKey: string
  blocked: boolean
  /** The protocol can start a conversation from a member list. */
  canOpenDm: boolean
  /** IRC carries a file directly between two people; nothing else here does. */
  canSendFile: boolean
  /**
   * Taking somebody out of a group message. Present only where that is a real
   * thing to do - a Discord group, never a one-to-one, and never for somebody
   * with no id to name them by.
   */
  onRemoveFromGroup?: () => void
  perms: {
    canKick?: boolean
    canBan?: boolean
    canMute?: boolean
    canOp?: boolean
    canAssignRoles?: boolean
    roles?: { id: string; name: string; colour?: string | null }[]
  }
  /** Which service this row belongs to, so an action is named as it acts. */
  service: string | undefined
  onToggleBlock: (key: string) => void
  /** Tells the service, where the service has anything to be told. */
  onIgnore: (ignored: boolean) => void
  onMention: () => void
  onModerate: (action: ModerationAction) => void
  /** Gives this member a role, or takes it away. Discord only. */
  onSetRole: (roleId: string, give: boolean) => void
  /** Matrix only: give this member a power level outright. */
  onSetPower: (level: number) => void
  onOpenDm: () => void
  /** Telegram only: ask this member for a secret chat. */
  onSecretChat?: () => void
  /** Kiwi Farms only: invite this member to a side room. */
  onInvite?: () => void
  onSendFile: () => void
  /** Only where the protocol supports it and the member is identifiable. */
  canCall: boolean
  /** Ask the service who this is. Every service answers something. */
  onProfile?: (anchor?: Element) => void
  /** Resting the pointer on the row opens their card too (#339). */
  profileHover?: ReturnType<typeof profileHoverProps>
  /** Matrix only: tell the homeserver's moderators about this person. */
  onReport?: (reason: string) => void
  /** Stoat only: stop being friends with somebody who is one. */
  onUnfriend?: () => void
  onCall: () => void
}

function MemberRow({
  member,
  comfy,
  blockKey,
  blocked,
  canOpenDm,
  canSendFile,
  perms,
  service,
  onSetPower,
  onToggleBlock,
  onIgnore,
  onMention,
  onModerate,
  onSetRole,
  onOpenDm,
  onSecretChat,
  onInvite,
  onSendFile,
  canCall,
  onCall,
  onProfile,
  profileHover,
  onReport,
  onUnfriend,
  onRemoveFromGroup
}: MemberRowProps): JSX.Element {
  const { menu, open, close } = useContextMenu()
  const [reporting, setReporting] = useState(false)
  const [confirming, setConfirming] = useState<'kick' | 'ban' | null>(null)

  // Moderation is only *offered* where the cached permissions say it would
  // work; the server is still the actual authority and re-checks regardless.
  // IRC says rank in sigils; an XMPP room in words, where a participant - no
  // word at all - is the one with voice and a visitor the one without.
  const isOperator =
    service === 'xmpp' ? ['owner', 'admin', 'moderator'].includes(member.prefix ?? '') : !!member.prefix?.includes('@')
  const isVoiced = service === 'xmpp' ? member.prefix !== 'visitor' : !!member.prefix?.includes('+')
  const entries: MenuEntry[] = [
    // First, because it is what a right click on a person is usually for -
    // and because everything under it acts on somebody, which is a thing to
    // decide after seeing who they are rather than before.
    ...(onProfile ? ([{ label: 'Profile', icon: 'person_search', onClick: () => onProfile() }] as MenuEntry[]) : []),
    { label: 'Mention', icon: 'alternate_email', onClick: onMention },
    ...(canCall ? ([{ label: 'Call', icon: 'call', onClick: onCall }] as MenuEntry[]) : []),
    ...(canOpenDm ? ([{ label: 'Open DM', icon: 'chat', onClick: onOpenDm }] as MenuEntry[]) : []),
    ...(onSecretChat ? ([{ label: 'Secret chat', icon: 'lock', onClick: onSecretChat }] as MenuEntry[]) : []),
    ...(onInvite ? ([{ label: 'Invite to side room…', icon: 'group_add', onClick: onInvite }] as MenuEntry[]) : []),
    ...(canSendFile ? ([{ label: 'Send a file', icon: 'upload_file', onClick: onSendFile }] as MenuEntry[]) : []),
    { separator: true },
    // Not hearing from them. This used to be a list in this window's own
    // preferences, which hid the lines and nothing else: they still counted
    // as unread, still notified, still went into the log. It goes to the
    // daemon now, which tells Matrix and Discord - both of which have a real
    // list of their own - and keeps one itself for the services that have
    // none. The window-local list stays only as the thing that hides what is
    // already on screen.
    {
      label: ignoreLabel(service, member.nick, blocked),
      icon: blocked ? 'check_circle' : 'block',
      danger: !blocked,
      onClick: () => {
        onToggleBlock(blockKey)
        onIgnore(!blocked)
      }
    },
    // Beside ignoring rather than with the moderation below it: a group
    // message has no moderators, and this is not a power anybody was granted -
    // Discord lets everybody in a group remove everybody else.
    ...(onRemoveFromGroup
      ? ([
          {
            label: `Remove ${member.nick} from this group`,
            icon: 'person_remove',
            danger: true,
            onClick: onRemoveFromGroup
          }
        ] as MenuEntry[])
      : []),
    ...(perms.canMute
      ? ([
          // A Fluxer member already timed out is offered the way back instead.
          member.timedOut
            ? { label: 'Lift the timeout', icon: 'volume_up', onClick: () => onModerate('unmute') }
            : { label: service === 'fluxer' ? 'Time out for 10 minutes' : 'Mute', icon: 'volume_off', onClick: () => onModerate('mute') }
        ] as MenuEntry[])
      : []),
    ...(perms.canKick
      ? ([
          {
            // Named for what it does on this service. There is nobody to
            // remove from a livestream chat, so on Kick it is a timeout.
            label: service === 'kick' ? 'Time out for 10 minutes' : 'Kick',
            icon: 'logout',
            danger: true,
            onClick: () => (service === 'kick' ? onModerate('kick') : setConfirming('kick'))
          }
        ] as MenuEntry[])
      : []),
    ...(perms.canBan
      ? ([{ label: 'Ban', icon: 'gavel', danger: true, onClick: () => setConfirming('ban') }] as MenuEntry[])
      : []),
    // Matrix ranks are a number rather than a flag, so they are offered as
    // the three the protocol's own defaults are built around: 0 is everybody,
    // 50 is what "moderator" means to every other client, 100 is the room's
    // owner. Only where this account may change them at all.
    ...(service === 'matrix' && perms.canMute
      ? ([
          { separator: true },
          { label: 'Make moderator', icon: 'shield', onClick: () => onSetPower(50) },
          { label: 'Make admin', icon: 'star', onClick: () => onSetPower(100) },
          { label: 'Reset to default', icon: 'person', onClick: () => onSetPower(0) }
        ] as MenuEntry[])
      : []),
    // Channel ranks, which only IRC has. Both directions offered rather than
    // one toggle: the member's own prefix says which way round it should be,
    // and a menu that guessed wrong would take op from somebody by accident.
    // Discord's roles, offered as entries rather than a submenu: a guild has
    // a handful worth giving by hand, and the rest are managed by bots and
    // were filtered out before they got here.
    ...((service === 'discord' || service === 'stoat' || service === 'fluxer') && perms.canAssignRoles && (perms.roles?.length ?? 0) > 0
      ? ([
          { separator: true },
          // Only the roles they do not hold already: the ones they hold are offered to take away below.
          ...(perms.roles ?? []).filter((role) => !(member.roles ?? []).includes(role.name)).slice(0, 12).map((role) => ({
            label: `Give ${role.name}`,
            icon: 'shield',
            onClick: () => onSetRole(role.id, true)
          })),
          ...(member.roles ?? [])
            .filter((held) => (perms.roles ?? []).some((r) => r.name === held))
            .map((held) => ({
              label: `Take ${held}`,
              icon: 'remove_moderator',
              onClick: () => {
                const role = (perms.roles ?? []).find((r) => r.name === held)
                if (role) onSetRole(role.id, false)
              }
            }))
        ] as MenuEntry[])
      : []),
    // An XMPP owner or admin is a moderator by standing, which no role change
    // can take away, so the room would refuse either entry for them.
    // Telegram's administrators: made with the rights its own apps tick, taken
    // back to an ordinary member. Its owner is nobody's to demote.
    ...(service === 'telegram' && perms.canOp && member.prefix !== '👑'
      ? ([
          { separator: true },
          isOperator
            ? { label: 'Take administrator', icon: 'remove_moderator', onClick: () => onModerate('deop') }
            : { label: 'Make administrator', icon: 'shield', onClick: () => onModerate('op') }
        ] as MenuEntry[])
      : []),
    ...(perms.canOp && service !== 'telegram' && !(service === 'xmpp' && (member.prefix === 'owner' || member.prefix === 'admin'))
      ? ([
          { separator: true },
          { label: isOperator ? 'Take operator' : 'Give operator', icon: 'shield', onClick: () => onModerate(isOperator ? 'deop' : 'op') },
          { label: isVoiced ? 'Take voice' : 'Give voice', icon: 'campaign', onClick: () => onModerate(isVoiced ? 'mute' : 'voice') }
        ] as MenuEntry[])
      : []),
    // Last, and about the person rather than this room. Ignoring them is what
    // somebody does for themselves; kicking and banning need power here and
    // reach only this room. This is the one that reaches whoever can act
    // across all of them, and anybody may send it.
    ...(onUnfriend ? ([{ separator: true }, { label: 'Remove friend', icon: 'person_remove', danger: true, onClick: onUnfriend }] as MenuEntry[]) : []),
    ...(onReport
      ? ([
          { separator: true },
          {
            label: `Report ${member.nick}…`,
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
        className={classes('nick-row', comfy && 'comfy', member.away && 'away', blocked && 'blocked')}
        onContextMenu={open}
        // Who they are is the click, as in Discord, Slack and Element;
        // mentioning is Shift+click and the menu's own entry.
        onClick={(e) => (onProfile && !e.shiftKey ? onProfile(e.currentTarget) : onMention())}
        {...profileHover}
        title={profileHover ? undefined : memberTitle(member)}
      >
        {/* A face on everybody in comfy, with a dot where the service has
            presence to report; classic is a list of names, and a column of
            initials on those would be decoration. */}
        {comfy && <Avatar name={member.nick} url={member.avatarUrl} size={32} status={member.status} />}
        {/* IRC's rank is one character and sits in a fixed slot before the
            name. Kick's is a word - "moderator", "subscriber" - which
            overflowed that eight-pixel slot and painted straight over the
            nick beside it. A word is drawn as a badge instead, after the
            name, the same way it is drawn in a message. */}
        {member.prefix && member.prefix.length === 1 && (
          <span className="nick-prefix">{member.prefix}</span>
        )}
        {comfy ? (
          <span className="nick-text">
            <span className="ellipsis" style={{ color: member.colour || nickColor(member.nick) }}>
              {member.nick}
            </span>
            {member.activity && <ActivityLine activity={member.activity} />}
          </span>
        ) : (
          <span className="ellipsis" style={{ color: member.colour || nickColor(member.nick) }}>
            {member.nick}
          </span>
        )}
        {/* An XMPP room's standing is said by the group it is listed under. */}
        {member.prefix && member.prefix.length > 1 && service !== 'xmpp' && (
          <span className={`sender-badge small ${member.prefix}`} title={member.prefix}>
            {shortBadge(member.prefix)}
          </span>
        )}
        {/* The network's own word for it, not a guess from the name. Drawn
            after the nick like any other badge, and only where the network
            actually said so. */}
        {member.hats?.map((hat) => (
          <span key={hat} className="sender-badge small" title={`${hat} in this room`}>
            {hat}
          </span>
        ))}
        {member.bot && (
          <span className="sender-badge small bot" title="The network says this one is a program">
            BOT
          </span>
        )}
        {blocked && <Icon name="block" size={12} />}
      </button>
      {menu && <ContextMenu x={menu.x} y={menu.y} entries={entries} onClose={close} />}
      {confirming && (
        <Modal
          title={`${confirming === 'ban' ? 'Ban' : 'Kick'} ${member.nick}?`}
          icon={confirming === 'ban' ? 'gavel' : 'logout'}
          iconColor="var(--danger)"
          onClose={() => setConfirming(null)}
          className="leave-confirm"
        >
          <p className="small">
            {confirming === 'ban'
              ? `${member.nick} will be removed and cannot rejoin until the ban is lifted.`
              : `${member.nick} will be removed. They can rejoin with an invite.`}
          </p>
          <div className="leave-confirm-actions">
            <button type="button" className="button subtle" onClick={() => setConfirming(null)} autoFocus>
              Cancel
            </button>
            <button
              type="button"
              className="button danger"
              onClick={() => {
                const action = confirming
                setConfirming(null)
                onModerate(action)
              }}
            >
              {confirming === 'ban' ? 'Ban' : 'Kick'}
            </button>
          </div>
        </Modal>
      )}
      {reporting && onReport && (
        <ReasonPrompt
          title={`Report ${member.nick}`}
          detail="This goes to the people who run your homeserver, with this person's Matrix id. It is about them rather than about this room, and it does not ignore them - do that as well if you want to stop seeing them."
          placeholder="What has this person done"
          confirmLabel="Report"
          danger
          onCancel={() => setReporting(false)}
          onConfirm={(reason) => {
            setReporting(false)
            onReport(reason)
          }}
        />
      )}
    </>
  )
}
