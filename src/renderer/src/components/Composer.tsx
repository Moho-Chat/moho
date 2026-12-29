import { FormatBar } from './FormatBar'
import { formatsFor, serialize, type FormatKind } from '../lib/composeFormat'
import { applyFormat, restoreSelectionAfterHistory } from '../lib/composeFormatDom'
import { useMediaUrl } from '../lib/route'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon, IconButton, MaskIcon } from './Icon'
import { ContextMenu, type MenuEntry } from './ContextMenu'
import torMark from '../assets/tor.svg'
import { PollComposer } from './PollComposer'
import { VideoClip } from './VideoClip'
import { StoryComposer } from './StoryComposer'
import { ContactCardComposer } from './ContactCardComposer'
import { Avatar } from './Avatar'
import { COMMON_EMOJI, emojiToken, EmojiPicker, type StickerEntry } from './EmojiPicker'
import { GifPicker } from './GifPicker'
import { ReplyBody } from './ReplyBody'
import { PlaceField } from './PlaceField'
import { VoiceRecorder } from './VoiceRecorder'
import { useActiveBuffer, useChat, useStore } from '../state/hooks'
import { emojiPreview } from '../lib/format'
import { StagedTray, type StagedAttachment } from './StagedTray'
import { fileKind } from '../lib/filekind'
import { bufferDisplayName, classes, fileNameOf, isImageFile } from '../lib/util'
import { completeNick, cyclePrefix, type Completion } from '../lib/completion'
import {
  channelQuery,
  mentionInsert,
  mentionKeywords,
  mentionQuery,
  rankMentions,
  type MentionTarget
} from '../lib/mentions'
import { STAGE_FILES, type StagedFile } from '../lib/staging'
import { withTone } from '../lib/skintone'
import { STEAM_FILE_TYPES, steamFileRefusal } from '../lib/steamfiles'
import { usePref } from '../state/hooks'
import { rankShortcodes, shortcodeQuery, unicodeTargets, type ShortcodeTarget } from '../lib/shortcodes'

/**
 * How often to repeat a typing notice while somebody keeps writing.
 *
 * Comfortably inside the ten seconds a notice stands for, so the indicator
 * never lapses mid-sentence, and far enough apart that a fast typist is not
 * sending a request per character.
 */
const TYPING_REPEAT_MS = 4000

/** The services whose conversations can take a GIF: the picker sends a link, and these show it as the picture. */
const GIF_SERVICES = new Set(['discord', 'matrix', 'kick', 'fluxer'])

/**
 * What the box holds, as the text that will be sent.
 *
 * An emoji sits in the box as a picture and leaves it as the token the service
 * expects, which is the whole reason this is an editable div rather than an
 * input: an input can hold text and nothing else, so choosing an emoji could
 * only ever put `<:lettyCrazy:1413156421880647762>` in front of the person who
 * chose it.
 */
export function composerText(root: HTMLElement): string {
  let out = ''
  const walk = (node: Node): void => {
    node.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) out += n.nodeValue ?? ''
      else if (n instanceof HTMLImageElement) out += n.dataset.token ?? ''
      else if (n instanceof HTMLBRElement) out += '\n'
      else if (n.nodeType === Node.ELEMENT_NODE) walk(n)
    })
  }
  walk(root)
  return out
}

/** Caret to the end, which is where anything just inserted belongs. */
function caretToEnd(el: HTMLElement): void {
  el.focus()
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

/**
 * The message input, plus the reply chip, staged attachments, and the Matrix
 * encryption indicator. A fixed bar rather than part of the scrolling message
 * area, so arriving messages can never visually intrude under it.
 */
/**
 * One command that can be typed here, whoever implements it.
 *
 * The daemon answers with its own and the channel's bots' in one list, since
 * somebody typing a slash is asking what happens next rather than which half
 * of the program answers.
 */
interface TypedCommand {
  name: string
  /** `<required> [optional]`, as a manual page would write it. */
  usage?: string
  description?: string
  /** "Built-in", or the bot that answers it. */
  source?: string
  kind: 'builtin' | 'application' | 'bot'
  /** Discord's own description of the command, handed back to run it. */
  command?: { options?: { name: string; type?: number; required?: boolean }[] }
}

/**
 * The message box. In a thread panel it is the same box answering the thread
 * rather than the room: it takes the open thread's conversation, sends through
 * the thread, and leaves alone what belongs to the room's own box - the
 * keyboard listeners for typing anywhere, files dropped on the window, a reply
 * in progress and the things that are a message of their own kind.
 */
export function Composer({ thread = false }: { thread?: boolean } = {}): JSX.Element | null {
  const store = useStore()
  const activeBuffer = useActiveBuffer()
  const threadBufferId = useChat((s) => s.openThread?.bufferId)
  const allBuffers = useChat((s) => s.buffers)
  const buffer = thread ? (allBuffers.find((b) => b.id === threadBufferId) ?? null) : activeBuffer
  const storedReply = useChat((s) => s.replyingTo)
  const storedWhisper = useChat((s) => s.whisperingTo)
  const replyingTo = thread ? null : storedReply
  const whisperingTo = thread ? null : storedWhisper
  const accounts = useChat((s) => s.accounts)
  const [text, setText] = useState('')
  const [silent, setSilent] = useState(false)
  const [staged, setStaged] = useState<StagedAttachment[]>([])
  /** Whether the poll dialog is up. */
  const [polling, setPolling] = useState(false)
  const [storying, setStorying] = useState(false)
  const [sharingContact, setSharingContact] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  /** The account's sticker packs, fetched when the picker is first opened. */
  const [stickers, setStickers] = useState<StickerEntry[]>([])
  const [stickerPicker, setStickerPicker] = useState(false)
  const [gifPicker, setGifPicker] = useState(false)
  const [discordTyping] = usePref<boolean>('discord.sendTyping', false)
  const [stoatTyping] = usePref<boolean>('stoat.sendTyping', true)
  const [fluxerTyping] = usePref<boolean>('fluxer.sendTyping', true)
  const [slackTyping] = usePref<boolean>('slack.sendTyping', true)
  /**
   * What to do with files dropped on the window: they land in the tray, to be
   * looked over and sent with the next message rather than going out on the
   * spot. Set further down, where the box's own staging is.
   */
  const takeFiles = useRef<(files: StagedFile[]) => void>(() => {})
  useEffect(() => {
    // Files dropped on the window go to the room's box, not to this one.
    if (thread) return
    const onStage = (e: Event): void => takeFiles.current((e as CustomEvent<StagedFile[]>).detail)
    window.addEventListener(STAGE_FILES, onStage)
    return () => window.removeEventListener(STAGE_FILES, onStage)
  }, [thread])
  // The pictures made for the tray are held for as long as it is, and let go
  // of when a card leaves it or the box is gone.
  const previews = useRef(new Set<string>())
  useEffect(() => {
    const kept = new Set(staged.map((a) => a.preview).filter((p): p is string => !!p))
    for (const url of staged.map((a) => a.preview)) if (url) previews.current.add(url)
    for (const url of [...previews.current]) {
      if (!kept.has(url)) {
        URL.revokeObjectURL(url)
        previews.current.delete(url)
      }
    }
  }, [staged])
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), [])
  /** The little form for sending a place, which is a field rather than a map. */
  const [placeOpen, setPlaceOpen] = useState(false)
  const seqRef = useRef(0)
  const typingSentAt = useRef(0)
  /**
   * Who is in this conversation, for completion. Most recent speakers first
   * would be better still; the roster's own order is what is in hand, and a
   * name that matches is far more use than no completion at all.
   */
  useEffect(() => {
    if (!buffer) return
    let live = true
    void window.moho
      .rpc<{ roles: { id: string; name: string; colour?: string }[] }>('listMentionRoles', {
        bufferId: buffer.id
      })
      .then((r) => live && setRoles(r.roles ?? []))
      .catch(() => live && setRoles([]))
    return () => {
      live = false
    }
  }, [buffer?.id])

  const roster = useChat((s) => s.presenceByBuffer)[buffer?.id ?? '']
  const nicks = roster?.map((m) => m.nick) ?? []

  const inputRef = useRef<HTMLDivElement>(null)
  /**
   * Where a completion cycle has got to, or null. A ref rather than state:
   * changing it must not redraw the box somebody is typing in.
   */
  const cycle = useRef<{ last: Completion; attempt: number } | null>(null)
  /** The "@..." being typed, and which suggestion is selected. */
  const [mention, setMention] = useState<{ query: string; index: number; channels?: boolean } | null>(null)
  /** The ":..." being typed, the same way. */
  const [shortcode, setShortcode] = useState<{ query: string; index: number } | null>(null)
  /**
   * The slash commands this channel offers, while one is being typed.
   *
   * Asked of the service rather than assembled here: these belong to whatever
   * bots a server has installed, they differ per channel, and there is no
   * list a client could hold. Only Discord has them.
   */
  const [commands, setCommands] = useState<TypedCommand[]>([])
  const [commandIndex, setCommandIndex] = useState(0)
  /** A Telegram bot's Menu, open over the box: the bot's commands, asked for without anything being typed. */
  const [botMenu, setBotMenu] = useState(false)
  /**
   * The application command whose name has been completed into the box.
   *
   * Held because what follows it is arguments rather than a message: without
   * this, finishing "/wordle" and pressing Enter would say "/wordle" out loud
   * in the channel. A built-in needs no such memory - the daemon reads those
   * out of the text itself, which is how they have always worked.
   */
  const [pendingCommand, setPendingCommand] = useState<TypedCommand | null>(null)
  /** Discord's mentionable roles here; empty everywhere else. */
  const [roles, setRoles] = useState<{ id: string; name: string; colour?: string }[]>([])
  const emojiButtonRef = useRef<HTMLButtonElement>(null)
  const stickerButtonRef = useRef<HTMLButtonElement>(null)
  const gifButtonRef = useRef<HTMLButtonElement>(null)
  const plusButtonRef = useRef<HTMLButtonElement>(null)
  /** The "+" menu, where it opened. */
  const [plusMenu, setPlusMenu] = useState<{ x: number; y: number } | null>(null)

  const smilies = useChat((s) => s.smilies)
  const bufferEmojiByBuffer = useChat((s) => s.bufferEmoji)

  const replyPing = useChat((s) => s.replyPing)
  // The message being answered, if it is on screen: for its author's face.
  const repliedTo = useChat((s) =>
    s.replyingTo?.id && buffer ? s.messagesByBuffer[buffer.id]?.find((m) => m.id === s.replyingTo?.id) : undefined
  )
  const account = buffer && accounts.find((a) => a.id === buffer.accountId)
  const service = account?.service
  const tunnelAll = useChat((s) => s.tunnelAll)

  // Mattermost and Slack keep unsent words on the account, for its other apps: what is typed here is kept there a moment after
  // typing stops (and taken off when it is sent or cleared), and words left in another app fill an empty box here.
  const threadRootId = useChat((s) => (thread ? s.openThread?.rootId : undefined))
  const draftSent = useRef('')
  useEffect(() => {
    if ((service !== 'mattermost' && service !== 'slack') || !buffer) return
    const words = text.trim()
    if (words === draftSent.current) return
    const timer = setTimeout(() => {
      draftSent.current = words
      void window.moho.rpc(service, { action: 'saveDraft', bufferId: buffer.id, rootId: threadRootId ?? '', text: words }).catch(() => {})
    }, 2000)
    return () => clearTimeout(timer)
  }, [text, service, buffer?.id, threadRootId])
  useEffect(() => {
    if ((service !== 'mattermost' && service !== 'slack') || !buffer) return
    return window.moho.onEvent((e) => {
      if (e.event !== 'serviceDraft') return
      const d = e.data as { bufferId?: string; rootId?: string; text?: string }
      if (d.bufferId !== buffer.id || (d.rootId || '') !== (threadRootId ?? '') || !d.text) return
      const el = inputRef.current
      if (!el || (el.textContent ?? '').trim() !== '') return
      el.textContent = d.text
      draftSent.current = d.text.trim()
      setText(d.text)
    })
  }, [service, buffer?.id, threadRootId])
  // A Slack conversation has its own unsent words: they are put in the box on coming to it, and kept on leaving - never
  // carried along into the next conversation, where they were not meant.
  const typed = useRef('')
  typed.current = text
  useEffect(() => {
    if (service !== 'slack' || !buffer) return
    const place = { bufferId: buffer.id, rootId: threadRootId ?? '' }
    let here = true
    void window.moho
      .rpc<{ text: string }>('slack', { action: 'draft', ...place })
      .then((d) => {
        const el = inputRef.current
        if (!here || !d.text || !el || (el.textContent ?? '').trim() !== '') return
        el.textContent = d.text
        draftSent.current = d.text.trim()
        setText(d.text)
      })
      .catch(() => {})
    return () => {
      here = false
      const words = typed.current.trim()
      if (words !== draftSent.current) void window.moho.rpc('slack', { action: 'saveDraft', ...place, text: words }).catch(() => {})
      draftSent.current = ''
      inputRef.current?.replaceChildren()
      setText('')
    }
  }, [service, buffer?.id, threadRootId])
  const [filming, setFilming] = useState(false)
  /** A thread's reply also said in the channel (Slack). */
  const [toChannel, setToChannel] = useState(false)
  const route = useChat((s) => s.route)
  const routed = tunnelAll || !!account?.useTor
  const media = useMediaUrl(account?.id)
  const hasStickers = service === 'matrix' || service === 'discord' || service === 'steam' || service === 'telegram' || service === 'signal' || service === 'fluxer'
  const formats = formatsFor(service)
  /**
   * The account's stickers, asked for when the picker opens - from either
   * button, since either can be switched to the Stickers tab. Not kept in
   * sync: a pack changes about as often as somebody adds one.
   */
  const loadStickers = (): void => {
    if (!hasStickers || !buffer) return
    void window.moho
      .rpc<StickerEntry[]>(
        service === 'discord' || service === 'fluxer'
          ? 'listDiscordStickers'
          : service === 'steam'
            ? 'listSteamStickers'
            : service === 'telegram'
              ? 'listTelegramStickers'
              : service === 'signal'
                ? 'listSignalStickers'
                : 'listMatrixStickers',
        { bufferId: buffer.id }
      )
      .then(setStickers)
      .catch(() => setStickers([]))
  }
  // Discord, Sneedchat and Matrix each carry a file natively. IRC has no idea
  // of an attachment at all, so a file there is uploaded and the link sent -
  // which is what people do by hand on IRC anyway, and is why it is offered
  // here rather than left as the one service where the button is dead.
  // Steam takes a picture or a short video, and says which and how big.
  const supportsAttachments =
    service === 'discord' || service === 'sneedchat' || service === 'matrix' || service === 'irc' || service === 'steam' || service === 'telegram' || service === 'stoat' || service === 'fluxer' || service === 'mattermost' || service === 'googlechat' || service === 'slack' || service === 'xmpp' || service === 'signal'

  // Starting a reply puts the cursor in the box: the next thing anybody does
  // is write the answer.
  const replyingId = useChat((s) => s.replyingTo?.id ?? '')
  useEffect(() => {
    if (replyingId) inputRef.current?.focus()
  }, [replyingId])

  // Refocus on buffer switch so typing works immediately after clicking a
  // channel, without a second click into the field.
  useEffect(() => {
    if (!thread) inputRef.current?.focus()
  }, [buffer?.id, thread])
  // And a thread opened is a thread to answer.
  const threadRoot = useChat((s) => s.openThread?.rootId)
  useEffect(() => {
    if (thread && threadRoot) inputRef.current?.focus()
  }, [thread, threadRoot])

  // Typing anywhere in an active window goes into the box, as it does in
  // every other chat client: no click first. Only when nothing else is being
  // typed into and nothing is open over the window - a dialog's own fields,
  // a picture being looked at - and never with a shortcut key held, which is
  // the app's own to answer.
  useEffect(() => {
    // The room's box alone listens: two would both take the same key.
    if (thread) return
    const free = (): boolean => {
      const active = document.activeElement
      if (active instanceof HTMLElement) {
        if (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return false
      }
      return !document.querySelector('.modal-scrim, [role="dialog"], [aria-modal="true"], .lightbox')
    }
    const onKey = (e: KeyboardEvent): void => {
      const el = inputRef.current
      if (!el || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.length !== 1 || !free()) return
      // A focused button or link takes Space as a press; that is its own.
      if (e.key === ' ' && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) return
      e.preventDefault()
      el.focus()
      // Put at the end, where a person who was not in the box would expect it.
      const range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      document.execCommand('insertText', false, e.key)
    }
    const onPaste = (e: ClipboardEvent): void => {
      const el = inputRef.current
      if (!el || e.defaultPrevented || !free()) return
      e.preventDefault()
      el.focus()
      void window.moho.editAction('paste')
    }
    // Back to the window: ready to type, which is what coming back to a chat
    // window means.
    const onWindowFocus = (): void => {
      if (free() && document.activeElement === document.body) inputRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('paste', onPaste)
    window.addEventListener('focus', onWindowFocus)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('paste', onPaste)
      window.removeEventListener('focus', onWindowFocus)
    }
  }, [thread])

  // Mattermost's and Slack's own completion (Slack's from the workspace's people and user groups the daemon knows): asked who matches what is typed after "@", so somebody not in the loaded
  // list of people can be named too.
  const [serverPeople, setServerPeople] = useState<MentionTarget[]>([])
  const typedMention = mention?.query ?? null
  const typedChannels = !!mention?.channels
  useEffect(() => {
    if ((service !== 'mattermost' && service !== 'slack') || !buffer || typedMention === null || (typedMention.length < 1 && !typedChannels)) {
      setServerPeople([])
      return
    }
    let live = true
    const timer = setTimeout(() => {
      void window.moho
        .rpc<{ username: string; id: string; name: string; avatarUrl?: string }[]>(service, { action: 'autocomplete', bufferId: buffer.id, accountId: buffer.accountId, teamId: (buffer.groupId ?? '').split('|team:')[1] ?? '', query: typedMention, channels: typedChannels })
        .then((list) =>
          live &&
          setServerPeople(
            typedChannels
              ? list.map((c) => ({ name: c.name, detail: 'Channel', kind: 'channel' as const }))
              : list.map((u) => ({ name: u.username, ...(u.name ? { detail: u.name } : {}), kind: 'member' as const, userId: u.id, avatarUrl: u.avatarUrl }))
          )
        )
        .catch(() => live && setServerPeople([]))
    }, 200)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [service, buffer?.id, typedMention, typedChannels])

  /**
   * Everything that can be tagged here: the people in the conversation, the
   * roles the service lets anybody ping, and its whole-room keywords.
   */
  const mentionTargets = useMemo((): MentionTarget[] => {
    // Mattermost reads a mention by username, whatever name it shows: the name goes beside it.
    const members: MentionTarget[] = (roster ?? []).map((m) => {
      const username = (m as { username?: string }).username
      return {
        name: (service === 'mattermost' || service === 'slack') && username ? username : m.nick,
        ...((service === 'mattermost' || service === 'slack') && username && username !== m.nick ? { detail: m.nick } : {}),
        kind: 'member' as const,
        userId: m.userId,
        avatarUrl: m.avatarUrl
      }
    })
    // And the people of the team the list here has not got, as the server finds them for what was typed.
    for (const p of serverPeople) if (!members.some((m) => m.userId === p.userId)) members.push(p)
    const roleTargets: MentionTarget[] = roles.map((r) => ({
      name: r.name,
      detail: 'Role',
      colour: r.colour,
      kind: 'role' as const
    }))
    const keywords: MentionTarget[] = mentionKeywords(service).map((k) => ({
      name: k.word,
      detail: k.detail,
      kind: 'keyword' as const
    }))
    return [...members, ...roleTargets, ...keywords]
  }, [roster, roles, service, serverPeople])

  const suggestions = useMemo(
    () => (mention ? rankMentions(mention.channels ? serverPeople.filter((t) => t.kind === 'channel') : mentionTargets, mention.query) : []),
    [mention, mentionTargets, serverPeople]
  )

  /**
   * Everything a ":word" can become here: the common Unicode set, this
   * channel's own emoji (a server's, or a Kick channel's) and, on Sneedchat,
   * its smilies - the same places the picker draws from.
   */
  const [tone] = usePref<number>('emoji.skinTone', 0)
  const bufferEmoji = bufferEmojiByBuffer[buffer?.id ?? ''] || []
  const shortcodeTargets = useMemo((): ShortcodeTarget[] => {
    const own: ShortcodeTarget[] = bufferEmoji.map((e) => ({ name: e.name, aliases: [], token: emojiToken(e) }))
    const sneed: ShortcodeTarget[] =
      service === 'sneedchat'
        ? smilies.flatMap((s) => {
            const [first, ...rest] = s.aliases ?? []
            return first ? [{ name: first.replace(/^:|:$/g, ''), aliases: rest.map((a) => a.replace(/^:|:$/g, '')), token: first }] : []
          })
        : []
    // The hands come in the tone chosen in the picker.
    const common = unicodeTargets(COMMON_EMOJI.map((e) => ({ ...e, emoji: withTone(e.emoji, tone) })))
    return [...own, ...sneed, ...common]
  }, [bufferEmoji, smilies, service, tone])
  const shortcodes = useMemo(
    () => (shortcode ? rankShortcodes(shortcodeTargets, shortcode.query) : []),
    [shortcode, shortcodeTargets]
  )

  // What has been typed as a command, if anything: a slash at the very start
  // and the word after it. Not mid-message - "and/or" is not a command.
  const typedCommand = /^\/\S*$/.test(text) ? text.slice(1) : null

  useEffect(() => {
    // The bot's Menu is open: its whole list, whatever is (or is not) in the box.
    const asking = botMenu ? '' : typedCommand
    if (asking === null || !buffer) {
      setCommands([])
      return
    }
    const timer = setTimeout(() => {
      void window.moho
        .rpc<{ commands: TypedCommand[] }>('listCommands', {
          bufferId: buffer.id,
          query: asking
        })
        .then((answer) => {
          setCommands(answer.commands || [])
          setCommandIndex(0)
        })
        .catch(() => {
          // A channel with no bots answers nothing useful, and a list that
          // could not be read is a list that stays closed rather than a
          // complaint about typing a slash.
          setCommands([])
        })
    }, botMenu ? 0 : 200)
    return () => clearTimeout(timer)
  }, [typedCommand, buffer?.id, botMenu])

  // The Menu belongs to the conversation it was opened in, and goes when anything else is clicked.
  useEffect(() => setBotMenu(false), [buffer?.id])
  useEffect(() => {
    if (!botMenu) return
    const away = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null
      if (!target?.closest('.command-picker, .composer-menu-button')) setBotMenu(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [botMenu])

  if (!buffer) return null

  /**
   * Tells the service somebody is writing, at most once every few seconds.
   *
   * One notice covers about ten seconds on both protocols that have them, so
   * this is rate-limited rather than sent per keystroke - a request per
   * character would be a lot of traffic to say one thing. The daemon ignores
   * it on services with no such notion, so there is nothing to check here.
   */
  const noteTyping = (): void => {
    // Not on Discord unless asked for: its own clients send it, but a third-party client that does is one more thing
    // Discord can tell it apart by, and Dissent does without it altogether. A setting in Settings > Discord.
    if (service === 'discord' && !discordTyping) return
    if (service === 'stoat' && !stoatTyping) return
    if (service === 'fluxer' && !fluxerTyping) return
    if (service === 'slack' && !slackTyping) return
    const now = Date.now()
    if (now - typingSentAt.current < TYPING_REPEAT_MS) return
    typingSentAt.current = now
    void window.moho.rpc('sendTyping', { bufferId: buffer.id }).catch(() => {})
  }

  const stage = (path: string, file?: File): void => {
    const name = fileNameOf(path)
    // Steam refuses most files, and what it takes is known: said now, at the
    // box, rather than once the message has gone and failed.
    if (service === 'steam') {
      const why = steamFileRefusal(name)
      if (why) {
        store.toast('error', why)
        return
      }
    }
    const id = ++seqRef.current
    const isImage = isImageFile(name)
    // A picture or a video shows itself on its card, and a sound says how long it is; the dropped file is what
    // those are read from.
    const preview = file && ['image', 'video', 'audio'].includes(fileKind(name)) ? URL.createObjectURL(file) : undefined
    setStaged((s) => [...s, { id, path, name, isImage, spoiler: false, preview }])
    // Its size is the main process's to read; the card says it when it comes.
    void window.moho.fileSize(path).then((size) => {
      const tooBig = service === 'steam' ? steamFileRefusal(name, size ?? undefined) : null
      if (tooBig) {
        store.toast('error', tooBig)
        setStaged((s) => s.filter((a) => a.id !== id))
        return
      }
      setStaged((s) => s.map((a) => (a.id === id ? { ...a, size } : a)))
    })
  }
  takeFiles.current = (files) => {
    if (!supportsAttachments) {
      store.toast('info', "Files can't be sent in this conversation")
      return
    }
    files.forEach((f) => stage(f.path, f.file))
    inputRef.current?.focus()
  }

  // Steam takes a short list of kinds of file, so the dialog offers those and
  // nothing else.
  const pickAndStage = (): void =>
    void window.moho.pickFile(service === 'steam' ? STEAM_FILE_TYPES : undefined).then((p) => p && stage(p))
  /**
   * What the "+" holds. A file everywhere it can go; and on Matrix the things
   * that are a message of their own kind rather than text - a place, a poll.
   * With nothing but the file, the button is that and skips the menu.
   */
  const plusEntries: MenuEntry[] = [
    {
      label: supportsAttachments ? 'Upload a file' : "Upload a file (not available here)",
      icon: 'upload_file',
      disabled: !supportsAttachments,
      onClick: pickAndStage
    },
    ...((service === 'telegram' || service === 'signal') && !thread
      ? ([{ label: 'Start a poll', icon: 'ballot', onClick: () => setPolling(true) }] as MenuEntry[])
      : []),
    ...(service === 'signal' && !thread && buffer.remoteId?.startsWith('g:')
      ? ([{ label: "Post to the group's story", icon: 'auto_stories', onClick: () => setStorying(true) }] as MenuEntry[])
      : []),
    ...(service === 'signal' && !thread && buffer.remoteId !== 'stories'
      ? ([
          {
            label: 'Send a location',
            icon: 'location_on',
            onClick: () => {
              setPickerOpen(false)
              setStickerPicker(false)
              setPlaceOpen(true)
            }
          },
          { label: 'Share a contact', icon: 'contact_page', onClick: () => setSharingContact(true) }
        ] as MenuEntry[])
      : []),
    ...(service === 'signal' && !thread && buffer.remoteId === 'stories'
      ? ([{ label: 'Post a story', icon: 'auto_stories', onClick: () => setStorying(true) }] as MenuEntry[])
      : []),
    ...(service === 'slack' ? ([{ label: 'Record a video message', icon: 'videocam', onClick: () => setFilming(true) }] as MenuEntry[]) : []),
    ...(service === 'matrix' && !thread
      ? ([
          {
            label: 'Send a location',
            icon: 'location_on',
            onClick: () => {
              setPickerOpen(false)
              setStickerPicker(false)
              setPlaceOpen(true)
            }
          },
          { label: 'Start a poll', icon: 'ballot', onClick: () => setPolling(true) }
        ] as MenuEntry[])
      : [])
  ]

  /** Sends to where this box answers: the room, or the thread it is the panel's. */
  const post = (body: string, attachment?: string | string[], spoilers?: string[]): Promise<void> =>
    thread ? store.sendToThread(body, attachment, spoilers, toChannel && !attachment) : store.sendMessage(buffer.id, body, attachment, spoilers, silent)

  const submit = (): void => {
    // The text as this service will read it: formatting in the box becomes
    // its markup here and nowhere earlier.
    const body = (inputRef.current ? serialize(inputRef.current, service) : text).trim()
    if (!body && staged.length === 0) return

    // A command whose name was completed into the box: what follows it is
    // arguments for a bot, not a line to say in the channel. Built-ins fall
    // through to the ordinary send, because the daemon reads those out of
    // the message text itself.
    if (pendingCommand && body.startsWith(`/${pendingCommand.name}`)) {
      runCommand(pendingCommand)
      return
    }

    // Aimed at one person rather than at the room. Attachments are not
    // carried: a whisper is a line of text on this service, and silently
    // posting somebody's picture to the whole room instead would be the worst
    // possible reading of "send".
    if (whisperingTo) {
      const account = store.accountFor(buffer.id)
      if (account) void store.sendWhisper(account.id, whisperingTo, body)
      if (inputRef.current) inputRef.current.replaceChildren()
      setText('')
      return
    }

    if (staged.length > 0) {
      // Each attachment is its own send; the typed text rides along as the
      // caption on the first one, matching how Discord treats a caption.
      if (service === 'discord') {
        // Discord carries up to ten files in one message, which is what its
        // own client makes of several chosen at once: one post, one caption,
        // one upload to watch. Past ten, the next ten make the next message.
        for (let i = 0; i < staged.length; i += 10) {
          const batch = staged.slice(i, i + 10)
          void post(
            i === 0 ? body : '',
            batch.map((att) => att.path),
            batch.filter((att) => att.spoiler).map((att) => att.path)
          )
        }
      } else if (service === 'steam') {
        // Steam sends the words and then each file as messages of their own,
        // all of them from one request, so one upload to watch and a caption
        // that always comes first.
        void post(
          body,
          staged.map((att) => att.path),
          staged.filter((att) => att.spoiler).map((att) => att.path)
        )
      } else if (service === 'stoat' || service === 'fluxer' || service === 'mattermost' || service === 'slack') {
        // Stoat, Fluxer, Mattermost and Slack carry several files in one message (Stoat up to five, the others ten; the daemon says if the account
        // is allowed fewer), and Stoat and Fluxer name a spoiler by the file's name, so each file's mark has to go with it.
        const per = service === 'stoat' ? 5 : 10
        for (let i = 0; i < staged.length; i += per) {
          const batch = staged.slice(i, i + per)
          void post(
            i === 0 ? body : '',
            batch.map((att) => att.path),
            batch.filter((att) => att.spoiler).map((att) => att.path)
          )
        }
      } else if (service === 'signal') {
        // Signal carries up to 32 files in one message, as a gallery with the words under it. A file marked view-once
        // goes alone and without words, as Signal's clients send one.
        const together = staged.filter((att) => !att.spoiler)
        const once = staged.filter((att) => att.spoiler)
        if (together.length === 0 && body.trim()) void post(body)
        for (let i = 0; i < together.length; i += 32) {
          void post(
            i === 0 ? body : '',
            together.slice(i, i + 32).map((att) => att.path)
          )
        }
        once.forEach((att) => void post('', att.path, [att.path]))
      } else {
        staged.forEach((att, i) => {
          void post(i === 0 ? body : '', att.path, att.spoiler ? [att.path] : undefined)
        })
      }
      setStaged([])
    } else {
      void post(body)
    }
    if (inputRef.current) inputRef.current.replaceChildren()
    setText('')
    if (silent) setSilent(false)
    if (toChannel) setToChannel(false)
    // Sending is the clearest possible "no longer writing". Matrix can say
    // so; Discord only expires, and ignores the false.
    typingSentAt.current = 0
    void window.moho.rpc('sendTyping', { bufferId: buffer.id, typing: false }).catch(() => {})
    inputRef.current?.focus()
  }

  /** Puts a picked emoji in the box: as its picture where there is one. */
  const insertEmoji = (token: string): void => {
    const el = inputRef.current
    if (!el) return
    const preview = emojiPreview(token, service === 'sneedchat' ? smilies : [])
    if (preview) {
      const img = document.createElement('img')
      img.className = 'composer-emoji'
      img.src = media(preview.src)
      img.alt = preview.label
      img.title = preview.label
      // What leaves the box when the message is sent. The picture is for the
      // person typing; the service only ever sees this.
      img.dataset.token = token
      el.appendChild(img)
    } else {
      el.appendChild(document.createTextNode(token))
    }
    setText(composerText(el))
    caretToEnd(el)
  }

  const onPaste = (e: React.ClipboardEvent): void => {
    // Nothing is ever pasted into this box by the browser. Whatever the
    // clipboard holds, what ends up here is decided below.
    //
    // Unconditional, where this used to depend on there being text. A
    // picture with no text alongside it fell through to the default paste
    // and landed in the input at full size - while also being staged in the
    // attachment tray - so it had to be backspaced out before anything could
    // be typed. Refusing the default outright is also steadier than asking
    // whether the clipboard holds an image: the answer here and the answer
    // Electron gives the staging call below come from two different views of
    // the clipboard, and they do not always agree.
    e.preventDefault()

    // Pasting into an editable div would otherwise bring the clipboard's own
    // markup with it - fonts, colours, whole tables. Only the text is wanted.
    // Line breaks kept: they are the person's, and what becomes of them is the
    // service's - a newline on Discord and Matrix, a batch or separate lines on
    // IRC, a space on Kick. Only the carriage returns a paste brings are tidied.
    const pasted = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
    if (pasted) {
      // Deprecated, and still the only way to insert at the caret while
      // keeping the box's own undo history intact. Chromium is the only
      // engine this runs on, so its removal is not a live risk.
      document.execCommand('insertText', false, pasted)
      if (inputRef.current) setText(composerText(inputRef.current))
    }
    if (!supportsAttachments) return
    void window.moho.readClipboardImage().then((path) => {
      if (path) stage(path)
    })
  }

  /**
   * Takes the highlighted command: writes its name into the box, and gets out
   * of the way so the arguments can be typed.
   *
   * Completing rather than running, because almost every command takes
   * something after it and a menu that fired on the first press would be a
   * menu you had to avoid. A command that takes nothing has nothing to wait
   * for, so that one runs.
   */
  const takeCommand = (command: TypedCommand): void => {
    const wants = (command.usage ?? '').trim().length > 0
    setCommands([])
    // A Telegram bot's command is sent the moment it is chosen, as Telegram's own apps do: it is a message to the bot,
    // and the menu is the bot's own list of what it understands.
    if (command.kind === 'bot' && buffer) {
      setBotMenu(false)
      setText('')
      if (inputRef.current) inputRef.current.textContent = ''
      void store.sendMessage(buffer.id, `/${command.name}`)
      return
    }
    if (!wants && command.kind === 'application') {
      setPendingCommand(command)
      runCommand(command, `/${command.name}`)
      return
    }
    const written = `/${command.name}${wants ? ' ' : ''}`
    setText(written)
    if (inputRef.current) {
      inputRef.current.textContent = written
      // The caret goes to the end, where the next thing typed belongs.
      const range = document.createRange()
      range.selectNodeContents(inputRef.current)
      range.collapse(false)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      inputRef.current.focus()
    }
    // Remembered only for the ones this client has to run itself; a built-in
    // is read out of the message text by the daemon, the way it always was.
    setPendingCommand(command.kind === 'application' ? command : null)
  }

  /**
   * Runs an application command with whatever was typed after its name, in
   * the order the command declares its arguments.
   *
   * Positional rather than a form: Discord's own client builds one out of the
   * command's description of itself, which is a great deal of interface for
   * something people type. What somebody writes after the name is what they
   * mean by the first argument.
   */
  const runCommand = (command: TypedCommand, typed = text): void => {
    const words = typed.trim().split(/\s+/).slice(1)
    const declared = (command.command?.options ?? []).filter((o) => (o.type ?? 3) <= 10)
    const options = declared
      .map((option, i) => ({ option, word: words[i] }))
      .filter((pair) => pair.word !== undefined)
      .map(({ option, word }) => ({
        type: option.type ?? 3,
        name: option.name,
        // Numbers and booleans are sent as themselves; everything else the
        // service resolves for itself from what was written.
        value:
          option.type === 4 || option.type === 10
            ? Number(word)
            : option.type === 5
              ? word.toLowerCase() === 'true'
              : word
      }))
    const missing = declared.find((o, i) => o.required && words[i] === undefined)
    if (missing) {
      store.toast('info', `/${command.name} needs ${missing.name}`)
      return
    }
    setText('')
    if (inputRef.current) inputRef.current.textContent = ''
    setCommands([])
    setPendingCommand(null)
    void window.moho
      .rpc('runDiscordCommand', { bufferId: buffer!.id, command: command.command, options })
      .catch((e: Error) => store.toast('error', e.message))
  }

  /** Reads the "@..." at the caret, so the list follows what is being typed. */
  const noteMention = (): void => {
    const selection = window.getSelection()
    const node = selection?.anchorNode
    if (!selection || !node || node.nodeType !== Node.TEXT_NODE) {
      setMention(null)
      setShortcode(null)
      return
    }
    const before = (node.textContent ?? '').slice(0, selection.anchorOffset)
    const query = mentionQuery(before.replace(/\u00a0/g, ' '), mentionTargets.map((t) => t.name))
    // Slack links a channel typed as "#name": the workspace's channels are offered for it.
    const channel = query === null && service === 'slack' ? channelQuery(before) : null
    setMention(query !== null ? { query, index: 0 } : channel !== null ? { query: channel, index: 0, channels: true } : null)
    const code = shortcodeQuery(before)
    setShortcode(code === null ? null : { query: code, index: 0 })
  }

  /**
   * Puts a chosen name in the box, in the form its service wants.
   *
   * Replaces the "@query" that was being typed rather than appending, so the
   * half-typed name does not survive its own completion.
   */
  const takeMention = (target: MentionTarget): void => {
    const selection = window.getSelection()
    const node = selection?.anchorNode
    if (!selection || !node || node.nodeType !== Node.TEXT_NODE || !mention) return

    const offset = selection.anchorOffset
    const text = node.textContent ?? ''
    const start = offset - mention.query.length - 1
    if (start < 0) return

    const atLineStart = text.slice(0, start).trim() === ''
    // A keyword is the service's own word and is always written with the "@",
    // even on IRC's own convention - though no IRC service offers one.
    const insert =
      target.kind === 'channel' ? `#${target.name} ` : target.kind === 'keyword' ? `@${target.name} ` : mentionInsert(service, target.name, atLineStart)

    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, offset)
    range.deleteContents()
    const inserted = document.createTextNode(insert)
    range.insertNode(inserted)
    range.setStartAfter(inserted)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)

    setMention(null)
    if (inputRef.current) setText(composerText(inputRef.current))
  }

  /**
   * Puts a chosen emoji in the box in place of the ":word" that was typed,
   * as its picture where there is one - as the picker's own choice would be.
   */
  const takeShortcode = (target: ShortcodeTarget): void => {
    const selection = window.getSelection()
    const node = selection?.anchorNode
    if (!selection || !node || node.nodeType !== Node.TEXT_NODE || !shortcode) return
    const offset = selection.anchorOffset
    const start = offset - shortcode.query.length - 1
    if (start < 0) return

    const preview = emojiPreview(target.token, service === 'sneedchat' ? smilies : [])
    let inserted: Node
    if (preview) {
      const img = document.createElement('img')
      img.className = 'composer-emoji'
      img.src = media(preview.src)
      img.alt = preview.label
      img.title = preview.label
      img.dataset.token = target.token
      inserted = img
    } else {
      inserted = document.createTextNode(target.token)
    }
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, offset)
    range.deleteContents()
    range.insertNode(inserted)
    range.setStartAfter(inserted)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)

    setShortcode(null)
    if (inputRef.current) setText(composerText(inputRef.current))
  }

  /**
   * Replaces the word before the caret with a roster name.
   *
   * Works on the text node the caret is in rather than on the component's
   * `text` state, because the box is contenteditable and may hold emoji
   * images: the state is the whole line, and what has to be replaced is a few
   * characters inside one node of it.
   */
  const completeAtCaret = (): void => {
    const selection = window.getSelection()
    const node = selection?.anchorNode
    if (!selection || !node || node.nodeType !== Node.TEXT_NODE) return

    const offset = selection.anchorOffset
    const before = (node.textContent ?? '').slice(0, offset)

    // A second Tab continues from the same prefix - the text now ends in the
    // last completion, not in what was typed.
    const continuing = cyclePrefix(before, cycle.current?.last ?? null)
    const source = continuing ?? before
    const attempt = continuing === null ? 0 : (cycle.current?.attempt ?? 0) + 1

    const completion = completeNick(source, nicks, attempt)
    if (!completion) return

    const range = document.createRange()
    const start = (continuing === null ? offset : offset - (cycle.current?.last.insert.length ?? 0)) - completion.replace
    if (start < 0) return
    range.setStart(node, start)
    range.setEnd(node, offset)
    range.deleteContents()
    const inserted = document.createTextNode(completion.insert)
    range.insertNode(inserted)
    range.setStartAfter(inserted)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)

    cycle.current = { last: completion, attempt }
    if (inputRef.current) setText(composerText(inputRef.current))
  }

  // Somewhere that can be read and not written in: a channel this account has
  // no permission to send to, or Discord's own notices. A box that every send
  // is refused from is a worse answer than saying so where it would be.
  // A channel's comments are written to its discussion group, which the channel's own lock says nothing about.
  if (buffer.readOnly && !(thread && (service === 'telegram' || (service === 'slack' && buffer.readOnly.includes('reply in threads'))))) {
    const official = buffer.readOnly.includes('official Discord')
    // Discord's first-word lock: the daemon opens it by itself once the account has spoken there.
    const firstWord = buffer.readOnly.includes("Discord's own app")
    return (
      <div className="composer">
        <div className="divider-h" />
        <div className="composer-readonly" role="status">
          <Icon name={official ? 'verified_user' : 'lock'} size={22} />
          <div className="composer-readonly-text">
            <span className="composer-readonly-title">{buffer.readOnly}</span>
            {official && (
              <span className="small">Discord will never ask you for your password or account token.</span>
            )}
            {firstWord && <span className="small">moho notices when you have, and opens this up by itself.</span>}
          </div>
        </div>
      </div>
    )
  }

  // A Kick account with no sign-in watches; it cannot talk. Offering the
  // box anyway meant typing a message the service was always going to refuse.
  if (account && (account.service === 'kick' || account.service === 'twitch') && !account.hasPassword) {
    return (
      <div className="composer">
        <div className="divider-h" />
        <div className="composer-watching small muted">
          <Icon name="visibility" size={16} />
          <span>Watching signed out. Sign in to {account.service === 'twitch' ? 'Twitch' : 'Kick'} to talk here.</span>
          <button type="button" className="button" onClick={() => store.setActivePanel('accounts')}>
            Sign in
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="composer">
      <div className="divider-h" />

      {/* Who can be tagged, above the box - the same place Discord and Element
          put it, and the only place it can go without covering what is being
          typed. Members first, then roles, then the service's whole-room
          words, because that is the order of how often each is meant. */}
      {/* What can be typed here, and what it takes. Above the box in the
          same place as the name picker, and with the same keys - two lists
          that behaved differently would be two things to learn.

          The heading names what was typed, because a fuzzy match can return
          something that looks nothing like it: "dv" finding "devoice" reads
          as a bug until the line above says what was searched for. */}
      {commands.length > 0 && (
        <div className="command-picker" role="listbox" aria-label="Run a command">
          <div className="picker-head small muted">
            {botMenu ? 'Commands' : <>Commands matching /{typedCommand}</>}
          </div>
          {commands.map((c, i) => (
            <button
              key={`${c.kind}:${c.name}`}
              type="button"
              role="option"
              aria-selected={i === commandIndex}
              className={classes('command-option', i === commandIndex && 'active')}
              onMouseDown={(e) => {
                e.preventDefault()
                takeCommand(c)
              }}
              onMouseEnter={() => setCommandIndex(i)}
            >
              <span className="command-glyph">
                <Icon name="terminal" size={16} />
              </span>
              <span className="command-text">
                <span className="command-name ellipsis">
                  /{c.name}
                  {c.usage && <span className="command-usage"> {c.usage}</span>}
                </span>
                {c.description && <span className="small muted ellipsis">{c.description}</span>}
              </span>
              {c.source && <span className="small muted command-source">{c.source}</span>}
            </button>
          ))}
        </div>
      )}

      {mention && suggestions.length > 0 && (
        <div className="mention-picker" role="listbox" aria-label="Tag somebody">
          <div className="picker-head small muted">Members matching @{mention.query}</div>
          {suggestions.map((target, i) => (
            <button
              key={`${target.kind}:${target.name}`}
              type="button"
              role="option"
              aria-selected={i === mention.index}
              className={classes('mention-option', i === mention.index && 'active')}
              // Chosen on mousedown rather than click: a click would first
              // move focus out of the box, and the caret with it.
              onMouseDown={(e) => {
                e.preventDefault()
                takeMention(target)
              }}
              onMouseEnter={() => setMention({ ...mention, index: i })}
            >
              {target.kind === 'member' ? (
                <Avatar name={target.name} url={target.avatarUrl} size={24} accountId={account?.id} />
              ) : (
                <span className="mention-glyph" style={target.colour ? { color: target.colour } : undefined}>
                  <Icon name={target.kind === 'role' ? 'group' : target.kind === 'channel' ? 'tag' : 'campaign'} size={16} />
                </span>
              )}
              <span className="ellipsis" style={target.colour ? { color: target.colour } : undefined}>
                {target.kind === 'keyword' ? `@${target.name}` : target.kind === 'channel' ? `#${target.name}` : target.name}
              </span>
              {target.detail && <span className="small muted ellipsis mention-detail">{target.detail}</span>}
            </button>
          ))}
        </div>
      )}

      {shortcode && shortcodes.length > 0 && (
        <div className="shortcode-picker" role="listbox" aria-label="Pick an emoji">
          <div className="picker-head small muted">Emoji matching :{shortcode.query}</div>
          {shortcodes.map((target, i) => {
            const preview = emojiPreview(target.token, service === 'sneedchat' ? smilies : [])
            return (
              <button
                key={`${target.token}:${target.name}`}
                type="button"
                role="option"
                aria-selected={i === shortcode.index}
                className={classes('shortcode-option', i === shortcode.index && 'active')}
                onMouseDown={(e) => {
                  e.preventDefault()
                  takeShortcode(target)
                }}
                onMouseEnter={() => setShortcode({ ...shortcode, index: i })}
              >
                <span className="shortcode-glyph">
                  {preview ? <img src={media(preview.src)} alt="" /> : target.glyph}
                </span>
                <span className="ellipsis">:{target.name}:</span>
              </button>
            )
          })}
        </div>
      )}

      <TypingLine bufferId={buffer.id} />

      {whisperingTo && (
        <div className="composer-reply composer-whisper small">
          <Icon name="lock" size={14} />
          <span className="ellipsis muted">
            Whispering to {whisperingTo} - only they will see this
          </span>
          <IconButton name="close" size={14} title="Stop whispering" onClick={() => store.cancelWhisper()} />
        </div>
      )}

      {replyingTo && (
        <div className="composer-reply small">
          <Icon name="reply" size={14} />
          {repliedTo?.avatarUrl && <img className="reply-avatar" src={media(repliedTo.avatarUrl)} alt="" />}
          <span className="ellipsis">
            Replying to <strong>{replyingTo.from}</strong>
            {replyingTo.body ? (
              <span className="muted">
                {': '}
                <ReplyBody text={replyingTo.body} service={service} />
              </span>
            ) : (
              ''
            )}
          </span>
          {/* Whether the one answered is told, as Discord's own bar has it.
              Only there: nothing else here can say it. */}
          {service === 'discord' && replyingTo.id && (
            <button
              type="button"
              className={classes('reply-ping', replyPing && 'on')}
              title={replyPing ? 'The author will be pinged. Click to answer without pinging them.' : 'The author will not be pinged. Click to ping them.'}
              aria-pressed={replyPing}
              onClick={() => store.toggleReplyPing()}
            >
              @ {replyPing ? 'ON' : 'OFF'}
            </button>
          )}
          <IconButton name="close" size={14} title="Cancel reply (Esc)" onClick={() => store.cancelReply()} />
        </div>
      )}

      {staged.length > 0 && <StagedTray staged={staged} onChange={setStaged} service={service ?? ''} />}

      <div className="composer-row">
       <div className="composer-box">
        {/* The bot's own menu, where Telegram puts it: ahead of the box. Opens the list of what the bot understands. */}
        {service === 'telegram' && buffer.nameIcon === 'smart_toy' && !thread && (
          <button
            type="button"
            className="composer-menu-button"
            title="Show this bot's commands"
            // Opens the list and nothing else: nothing is written into the box, and choosing a command sends it.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setBotMenu((open) => !open)}
          >
            Menu
          </button>
        )}
        {/* Everything that is not typed goes through here, inside the box on
            the left as in Discord. Where there is only the one thing - a
            file - it is that thing, without a menu in between. */}
        <button
          ref={plusButtonRef}
          type="button"
          className="icon-button composer-plus"
          title={plusEntries.length > 1 ? 'Add to the message' : supportsAttachments ? 'Attach a file' : "Attachments aren't supported for this service"}
          aria-haspopup={plusEntries.length > 1 ? 'menu' : undefined}
          disabled={plusEntries.length <= 1 && !supportsAttachments}
          onClick={(e) => {
            if (plusEntries.length > 1) {
              const r = e.currentTarget.getBoundingClientRect()
              setPlusMenu({ x: r.left, y: r.top - 6 })
            } else {
              pickAndStage()
            }
          }}
        >
          <Icon name="add_circle" size={22} fill />
        </button>

        {/* Where this conversation's traffic goes: through Tor, the account
            being routed or everything being. Beside the lock rather than
            instead of it - a Matrix room can be both encrypted and routed,
            and those are two different promises. */}
        {routed &&
          (route.kind === 'proxy' ? (
            <span
              className="composer-tor"
              title={`${tunnelAll ? 'Everything goes' : 'This account goes'} through your SOCKS5 proxy${route.address ? ` (${route.address})` : ''}`}
            >
              <Icon name="lan" size={16} color="var(--primary)" />
            </span>
          ) : (
            <span className="composer-tor" title={tunnelAll ? 'Everything goes through Tor' : 'This account goes through Tor'}>
              <MaskIcon src={torMark} size={16} color="var(--primary)" />
            </span>
          ))}
        {service === 'xmpp' && (buffer.kind === 'dm' || buffer.kind === 'channel') && (
          <button
            type="button"
            className="composer-lock"
            title={buffer.encrypted ? 'Encrypted with OMEMO. Click to turn it off' : 'Not encrypted. Click to turn on OMEMO'}
            onClick={() => void window.moho.rpc('xmppSetEncryption', { bufferId: buffer.id, on: !buffer.encrypted }).catch((e: Error) => store.toast('error', e.message))}
          >
            <Icon name={buffer.encrypted ? 'lock' : 'lock_open'} size={16} color={buffer.encrypted ? 'var(--primary)' : 'var(--surface-variant-text)'} />
          </button>
        )}
        {service === 'matrix' && (
          <span className="composer-lock" title={buffer.encrypted ? 'Encrypted' : 'Not encrypted'}>
            <Icon
              name={buffer.encrypted ? 'lock' : 'lock_open'}
              size={16}
              color={buffer.encrypted ? 'var(--primary)' : 'var(--surface-variant-text)'}
            />
          </span>
        )}

        <div className="composer-input-wrap">
          {/* Never given children by React: the box's contents are the
              person's, and re-rendering them from state would move the caret
              out from under them on every keystroke. */}
          <div
            ref={inputRef}
            className="text-field composer-input"
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={thread ? 'Reply in thread' : `Message ${bufferDisplayName(buffer.name)}`}
            onInput={(e) => {
              restoreSelectionAfterHistory(e.currentTarget, (e.nativeEvent as InputEvent).inputType)
              setText(composerText(e.currentTarget))
              noteTyping()
              noteMention()
            }}
            onKeyDown={(e) => {
              // Enter sends and Shift+Enter makes a new line. What a line break
              // becomes on the way out is the daemon's to decide per service -
              // IRC cannot carry one in a PRIVMSG, so it goes as a multiline
              // batch where the network has them and as separate lines where
              // it does not.
              // While the mention list is up it owns the keys somebody is
              // already using to drive it - a list you steer with the arrows
              // and take with Enter is one nobody has to be taught.
              if (commands.length > 0) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const step = e.key === 'ArrowDown' ? 1 : commands.length - 1
                  setCommandIndex((commandIndex + step) % commands.length)
                  return
                }
                // Both take it, and taking it means writing it into the box
                // rather than firing it: almost every command wants something
                // after its name.
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  takeCommand(commands[commandIndex])
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setCommands([])
                  setBotMenu(false)
                  return
                }
              }
              if (shortcode && shortcodes.length > 0) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const step = e.key === 'ArrowDown' ? 1 : shortcodes.length - 1
                  setShortcode({ ...shortcode, index: (shortcode.index + step) % shortcodes.length })
                  return
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  takeShortcode(shortcodes[shortcode.index])
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setShortcode(null)
                  return
                }
              }
              if (mention && suggestions.length > 0) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const step = e.key === 'ArrowDown' ? 1 : suggestions.length - 1
                  setMention({ ...mention, index: (mention.index + step) % suggestions.length })
                  return
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  takeMention(suggestions[mention.index])
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setMention(null)
                  return
                }
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                if (!e.shiftKey) submit()
                // Shift+Enter is a new line, on every service: what becomes of
                // it on the way out is the daemon's business per protocol.
                else document.execCommand('insertLineBreak')
                return
              }
              // Escape puts a reply down - after the lists above, which took
              // theirs first.
              if (e.key === 'Escape' && replyingTo) {
                e.preventDefault()
                store.cancelReply()
                return
              }
              // Up in an empty box opens your last message for editing, as in
              // Discord and Element: the quickest way to fix a typo.
              if (
                !thread &&
                e.key === 'ArrowUp' &&
                !e.shiftKey &&
                !e.ctrlKey &&
                !e.altKey &&
                !e.metaKey &&
                !text &&
                (service === 'discord' || service === 'sneedchat' || service === 'matrix' || service === 'telegram' || service === 'stoat' || service === 'fluxer' || service === 'mattermost' || service === 'googlechat' || service === 'slack' || service === 'xmpp' || service === 'signal')
              ) {
                const last = store.lastEditableOwn(buffer.id)
                if (last) {
                  e.preventDefault()
                  store.startEdit(last)
                  return
                }
              }
              // The browser would make its own bold and italic here, in markup
              // this service may not have. Taken over: the same keys, applied
              // as the formats this service carries, and nothing where it has
              // none.
              if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
                const shortcut: Record<string, FormatKind> = { b: 'bold', i: 'italic', u: 'underline' }
                const kind = shortcut[e.key.toLowerCase()]
                if (kind) {
                  e.preventDefault()
                  if (formats.includes(kind) && inputRef.current && applyFormat(inputRef.current, kind)) {
                    setText(composerText(inputRef.current))
                  }
                  return
                }
              }
              // Tab completes the name being typed, and completes it again on
              // the next press. Every IRC client does this and nothing here
              // did: on a network where people are called `[Fish]tank_` or
              // `nick|away`, typing a name exactly is most of the work of
              // saying anything to anyone.
              if (e.key === 'Tab' && !e.shiftKey) {
                e.preventDefault()
                completeAtCaret()
              }
            }}
            onPaste={onPaste}
            // A drop would bring the source's markup in the same way a paste
            // would, and nothing goes into this box that way. A file dropped
            // here still lands somewhere - FileDrop takes it from the window
            // and asks where it should go - which is why this only refuses
            // the default rather than stopping the event.
            onDrop={(e) => e.preventDefault()}
          />
          <FormatBar
            input={inputRef}
            formats={formats}
            onChange={() => inputRef.current && setText(composerText(inputRef.current))}
          />
          {!text.trim() && (
            <span className="composer-placeholder muted">
              {thread ? 'Reply in thread' : `Message ${bufferDisplayName(buffer.name)}`}
            </span>
          )}
        </div>

        {!thread && service === 'fluxer' && (
          <button
            type="button"
            className="icon-button"
            aria-label={silent ? 'Silent message on' : 'Send silently'}
            aria-pressed={silent}
            title={silent ? 'Sending silently (no notification) — click to notify normally' : 'Send silently (no notification)'}
            onClick={() => setSilent((v) => !v)}
          >
            <Icon name="notifications_off" size={18} color={silent ? 'var(--primary)' : undefined} />
          </button>
        )}

        <button
          ref={emojiButtonRef}
          type="button"
          className="icon-button"
          title="Emoji"
          onClick={() => {
            setStickerPicker(false)
            setGifPicker(false)
            if (!pickerOpen) loadStickers()
            setPickerOpen(!pickerOpen)
          }}
        >
          <Icon name="mood" size={18} />
        </button>

        {/* GIFs, wherever there is a Discord account to ask for them: the picker borrows that account's way of looking.
            What it finds is sent as a link, so it is offered only on the services that show a link to one as a picture
            (GIF_SERVICES): not IRC, Steam, Twitch or Sneedchat, which take none. Telegram has GIFs of its own - the account's
            saved ones and Telegram's GIF search - and gets the picker with those, asking Telegram rather than Discord. A service not on the list is
            one nobody has checked, and gets no button. */}
        {!thread && ((GIF_SERVICES.has(service ?? '') && accounts.some((a) => a.service === 'discord' && a.state === 'connected')) || service === 'telegram') && (
          <button
            ref={gifButtonRef}
            type="button"
            className="icon-button"
            title="GIFs"
            onClick={() => {
              setPickerOpen(false)
              setStickerPicker(false)
              setGifPicker(!gifPicker)
            }}
          >
            <Icon name="gif_box" size={18} />
          </button>
        )}

        {/* Its own button beside the emoji one, because it is its own
            gesture: an emoji goes into the line being written and a sticker
            is the message. Only where the service has them: Matrix, where a
            pack supplies them, and Discord, where each guild has its own. */}
        {!thread && hasStickers && (
          <button
            ref={stickerButtonRef}
            type="button"
            className="icon-button"
            title="Stickers"
            onClick={() => {
              const opening = !stickerPicker
              setPickerOpen(false)
              setGifPicker(false)
              setStickerPicker(opening)
              if (opening) loadStickers()
            }}
          >
            <Icon name="sticky_note_2" size={18} />
          </button>
        )}

        {/* Saying it rather than typing it. The two services that have voice
            messages at all: Discord's flag and base64 waveform, and Matrix's
            MSC3245 marker with integers. The daemon speaks both from one
            recording, so this is the same button either way. */}
        {!thread && (service === 'discord' || service === 'matrix' || service === 'telegram' || service === 'xmpp' || service === 'signal' || service === 'googlechat' || service === 'slack') && <VoiceRecorder bufferId={buffer.id} />}

        {/* Sending is the one thing the box does that its own Enter does not
            say, so it is only drawn when there is something to send. */}
        {(text.trim() || staged.length > 0) && (
          <button type="button" className="icon-button composer-send" title="Send (Enter)" onClick={submit}>
            <Icon name="send" size={20} fill />
          </button>
        )}
       </div>
      </div>

      {thread && service === 'slack' && buffer.kind === 'channel' && !buffer.readOnly && (
        <label className="check-row small muted composer-also">
          <input type="checkbox" checked={toChannel} disabled={staged.length > 0} onChange={(e) => setToChannel(e.target.checked)} />
          Also send to #{bufferDisplayName(buffer.name)}
        </label>
      )}

      {!thread && buffer.slowmodeSecs && buffer.slowmodeSecs > 0 && (
        <SlowmodeBar bufferId={buffer.id} seconds={buffer.slowmodeSecs} />
      )}

      {plusMenu && (
        <ContextMenu x={plusMenu.x} y={plusMenu.y} above entries={plusEntries} onClose={() => setPlusMenu(null)} />
      )}

      {placeOpen && (
        <PlaceField
          anchor={plusButtonRef.current}
          onClose={() => setPlaceOpen(false)}
          onSend={(place, label) => {
            setPlaceOpen(false)
            void window.moho
              .rpc(service === 'signal' ? 'signalSendLocation' : 'sendMatrixLocation', { bufferId: buffer.id, place, label })
              .catch((e: Error) => store.toast('error', e.message))
          }}
        />
      )}

      {filming && <VideoClip onTake={stage} onClose={() => setFilming(false)} />}
      {polling && <PollComposer bufferId={buffer.id} onClose={() => setPolling(false)} />}
      {storying && <StoryComposer bufferId={buffer.id} onClose={() => setStorying(false)} />}
      {sharingContact && <ContactCardComposer bufferId={buffer.id} onClose={() => setSharingContact(false)} />}


      {gifPicker && (
        <GifPicker
          anchor={gifButtonRef.current}
          bufferId={buffer.id}
          accountId={buffer.accountId}
          discord={service === 'discord'}
          telegram={service === 'telegram'}
          signal={service === 'signal'}
          onClose={() => setGifPicker(false)}
        />
      )}

      {(pickerOpen || stickerPicker) && (
        <EmojiPicker
          // Remounted when the other button is pressed, so it opens on that
          // button's tab beside that button.
          key={stickerPicker ? 'stickers' : 'emoji'}
          anchor={stickerPicker ? stickerButtonRef.current : emojiButtonRef.current}
          initialTab={stickerPicker ? 'stickers' : 'emoji'}
          // Only where the service has stickers, which is what decides
          // whether there is a Stickers tab at all.
          stickers={hasStickers ? stickers : undefined}
          // Steam gives an account a short set of its own and takes nothing else.
          fixedSet={service === 'steam'}
          onSticker={
            hasStickers
              ? (sticker) => {
                  setStickerPicker(false)
                  setPickerOpen(false)
                  const sent =
                    service === 'steam'
                      ? window.moho.rpc('sendSteamSticker', { bufferId: buffer.id, name: sticker.name })
                      : service === 'telegram'
                        ? window.moho.rpc('sendTelegramSticker', { bufferId: buffer.id, id: sticker.id })
                        : service === 'signal'
                        ? window.moho.rpc('sendSignalSticker', { bufferId: buffer.id, id: sticker.id })
                        : sticker.id
                        ? window.moho.rpc('sendDiscordSticker', { bufferId: buffer.id, stickerId: sticker.id })
                        : window.moho.rpc('sendMatrixSticker', { bufferId: buffer.id, mxc: sticker.mxc, body: sticker.body })
                  void sent.catch((e: Error) => store.toast('error', e.message))
                }
              : undefined
          }
          // Which conversation this is for. The picker asks the daemon what
          // this account can send anywhere, and the answer says which of it
          // reaches here - see #205.
          bufferId={buffer.id}
          // Only reached with a daemon too old to answer that, where this is
          // what the picker showed before it asked.
          customEmoji={bufferEmojiByBuffer[buffer.id] || []}
          // Recent picks belong to whoever is signed in here, not to the app.
          accountId={account?.id}
          // Smilies are Sneedchat-only; posting a shortcode anywhere else
          // would just send literal text nobody renders.
          smilies={service === 'sneedchat' ? smilies : []}
          onSelect={(emoji) => {
            insertEmoji(emoji)
            setPickerOpen(false)
            setStickerPicker(false)
          }}
          onClose={() => {
            setPickerOpen(false)
            setStickerPicker(false)
          }}
        />
      )}
    </div>
  )
}

/**
 * "Anna is typing…", under the divider and above the box.
 *
 * Expiry is on a timer rather than only on the next event, because the last
 * word somebody types produces no further notice: Discord never says anybody
 * stopped, and a Matrix client that closes mid-sentence never sends its
 * cancel. Without this the line would sit there indefinitely.
 */
function TypingLine({ bufferId }: { bufferId: string }): JSX.Element {
  const entry = useChat((s) => s.typingByBuffer[bufferId])
  const [, tick] = useState(0)

  useEffect(() => {
    if (!entry) return
    const left = entry.until - Date.now()
    if (left <= 0) return
    const t = setTimeout(() => tick((n) => n + 1), left)
    return () => clearTimeout(t)
  }, [entry])

  // Always drawn, empty or not: the strip keeps its height whether anybody is
  // writing or not, so the log above it is not shoved up and down as people
  // start and stop.
  if (!entry || entry.until <= Date.now() || entry.nicks.length === 0) {
    return <div className="composer-typing small muted" aria-live="polite" />
  }

  const names = entry.nicks
  const who =
    names.length === 1
      ? `${names[0]} is typing`
      : names.length === 2
        ? `${names[0]} and ${names[1]} are typing`
        : `${names.length} people are typing`

  return (
    <div className="composer-typing small muted" aria-live="polite">
      <span className="typing-dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      <span className="ellipsis">{who}</span>
    </div>
  )
}

function formatSlowmode(seconds: number): string {
  if (seconds >= 3600) {
    const h = Math.round(seconds / 3600)
    return `${h} ${h === 1 ? 'hour' : 'hours'}`
  }
  if (seconds >= 60) {
    const m = Math.round(seconds / 60)
    return `${m} ${m === 1 ? 'minute' : 'minutes'}`
  }
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
}

function SlowmodeBar({ bufferId, seconds }: { bufferId: string; seconds: number }): JSX.Element {
  const until = useChat((s) => s.slowmodeUntil[bufferId] ?? 0)
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)))
  useEffect(() => {
    const tick = (): void => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)))
    tick()
    if (until <= Date.now()) return
    const id = setInterval(tick, 500)
    return () => clearInterval(id)
  }, [until])
  return (
    <div
      className="composer-slowmode small muted"
      role="status"
      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 12px 0' }}
    >
      <Icon name="schedule" size={14} />
      <span>
        Slow mode is on — 1 message every {formatSlowmode(seconds)}
        {left > 0 ? ` · ${left}s until next send` : ''}
      </span>
    </div>
  )
}
