import { describe, expect, it, vi } from 'vitest'
import { ChatStore } from './store'

/** The store, with a conversation already in its list, and the daemon's update for it applied. */
function after(update: Record<string, unknown>, before: Record<string, unknown> = {}): Record<string, unknown> {
  const store = new ChatStore() as unknown as {
    state: { buffers: unknown[] }
    handleBufferListChange: (data: unknown) => void
  }
  const base = { id: 'm|!r', accountId: 'm', kind: 'channel', name: '!r', lastActivityTs: 0, unread: 0, highlight: false, mentions: 0 }
  store.state = { ...store.state, buffers: [{ ...base, ...before }] }
  // What the daemon sends carries no unread tally: that is this window's own.
  store.handleBufferListChange({ id: base.id, accountId: base.accountId, kind: base.kind, name: base.name, lastActivityTs: 0, ...update })
  return store.state.buffers[0] as Record<string, unknown>
}

describe('an update to a conversation the window already has', () => {
  it('takes a level off when the daemon leaves it out', () => {
    // The daemon leaves the default out, so absent has to mean cleared: a room
    // set back to its default on the account stayed ticked as muted here, with
    // a choice that had nothing left to do.
    expect(after({}, { notify: 'mute' }).notify).toBeUndefined()
    expect(after({ notify: 'mute' }, {}).notify).toBe('mute')
    expect(after({}, { notifyApplied: 'mute' }).notifyApplied).toBeUndefined()
  })

  it('clears the other flags the same way, and keeps the unread count it holds', () => {
    const b = after({}, { favourite: true, lowPriority: true, readOnly: 'No permission', forum: true, autojoin: true, notifyLive: true, priorChatEnd: { messageId: 'm1', ts: 10 }, unread: 4, mentions: 2, highlight: true })
    expect([b.favourite, b.lowPriority, b.readOnly, b.forum, b.autojoin, b.notifyLive, b.priorChatEnd]).toEqual([false, false, undefined, false, false, false, undefined])
    expect([b.unread, b.mentions, b.highlight]).toEqual([4, 2, true])
  })

  it('updates channelState, priorChatEnd and channelPrefs from daemon events', () => {
    vi.stubGlobal('window', { moho: { rpc: vi.fn().mockResolvedValue(undefined), prefs: { getAll: vi.fn().mockResolvedValue({}) } } })
    const store = new ChatStore() as unknown as {
      state: { buffers: Record<string, unknown>[]; channelPrefs: { kickAutojoinAll: boolean; twitchAutojoinAll: boolean } }
      handleEvent: (f: { event: string; data: unknown }) => void
    }
    store.state = {
      ...store.state,
      buffers: [{ id: 'kick:a|room', accountId: 'kick:a', kind: 'channel', name: 'room', lastActivityTs: 0, unread: 0, highlight: false, mentions: 0, channelState: 'idle' }]
    }
    store.handleEvent({
      event: 'channelStateChange',
      data: { bufferId: 'kick:a|room', state: 'connecting', priorChatEnd: { messageId: 'm9', ts: 1234 } }
    })
    expect(store.state.buffers[0].channelState).toBe('connecting')
    expect(store.state.buffers[0].priorChatEnd).toEqual({ messageId: 'm9', ts: 1234 })

    store.handleEvent({
      event: 'channelStateChange',
      data: { bufferId: 'kick:a|room', state: 'idle' }
    })
    expect(store.state.buffers[0].channelState).toBe('idle')
    expect(store.state.buffers[0].priorChatEnd).toBeUndefined()

    store.handleEvent({
      event: 'channelPrefsChanged',
      data: { kickAutojoinAll: true, twitchAutojoinAll: false }
    })
    expect(store.state.channelPrefs).toEqual({ kickAutojoinAll: true, twitchAutojoinAll: false })
    vi.unstubAllGlobals()
  })
})

describe('scrolling to the top of a conversation', () => {
  function withHistory(rows: unknown[][]): { store: ChatStore; rpc: ReturnType<typeof vi.fn> } {
    const rpc = vi.fn()
    for (const answer of rows) rpc.mockResolvedValueOnce(answer)
    ;(globalThis as unknown as { window: unknown }).window = { moho: { rpc } }
    const store = new ChatStore() as unknown as { state: Record<string, unknown> }
    store.state = { ...store.state, messagesByBuffer: { b: [{ id: 'm1', ts: 100, bufferId: 'b', body: 'hello' }] }, loadingMore: {} }
    return { store: store as unknown as ChatStore, rpc }
  }

  it('asks for what is older once and, told there is none, does not ask again at the next scroll', async () => {
    const { store, rpc } = withHistory([[], []])
    await store.loadMoreHistory('b')
    await store.loadMoreHistory('b')
    await store.loadMoreHistory('b')
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('asks again once older messages have arrived, since what is oldest has changed', async () => {
    const { store, rpc } = withHistory([[{ id: 'm0', ts: 50, bufferId: 'b', body: 'before' }], []])
    await store.loadMoreHistory('b')
    await store.loadMoreHistory('b')
    await store.loadMoreHistory('b')
    expect(rpc).toHaveBeenCalledTimes(2)
  })
})

describe('a conversation whose service keeps its own unread count', () => {
  it('starts the count from it when it first appears', () => {
    // A conversation new to the window is subscribed to, which asks the daemon.
    vi.stubGlobal('window', { moho: { rpc: vi.fn().mockResolvedValue(undefined) } })
    const store = new ChatStore() as unknown as { state: { buffers: Record<string, unknown>[] }; handleBufferListChange: (data: unknown) => void }
    store.handleBufferListChange({ id: 't|g:5', accountId: 't', kind: 'channel', name: 'Group/#Topic', lastActivityTs: 0, unreadSeed: 7, mentionsSeed: 2 })
    const b = store.state.buffers.find((x) => x.id === 't|g:5')!
    expect([b.unread, b.mentions, b.highlight]).toEqual([7, 2, true])
    vi.unstubAllGlobals()
  })

  it('sets the count when the service moves it, and leaves it alone when it has not', () => {
    const seeded = { unreadSeed: 7, mentionsSeed: 2, unread: 9, mentions: 3, highlight: true }
    // Two more were heard since the service last said seven: not a change, so the window keeps counting.
    let b = after({ unreadSeed: 7, mentionsSeed: 2 }, seeded)
    expect([b.unread, b.mentions]).toEqual([9, 3])
    // The service says it was all read elsewhere: the seed goes away and so does the count.
    b = after({}, seeded)
    expect([b.unread, b.mentions, b.highlight, b.unreadSeed]).toEqual([0, 0, false, 0])
    // The service says there are now ten.
    b = after({ unreadSeed: 10 }, seeded)
    expect([b.unread, b.mentions, b.highlight]).toEqual([10, 0, false])
  })

  it('does not put a count on the conversation being read', () => {
    const store = new ChatStore() as unknown as { state: { buffers: Record<string, unknown>[]; activeBufferId: string | null }; handleBufferListChange: (data: unknown) => void }
    store.state = { ...store.state, activeBufferId: 'm|!r', buffers: [{ id: 'm|!r', accountId: 'm', kind: 'channel', name: '!r', lastActivityTs: 0, unread: 0, highlight: false, mentions: 0 }] }
    store.handleBufferListChange({ id: 'm|!r', accountId: 'm', kind: 'channel', name: '!r', lastActivityTs: 0, unreadSeed: 4 })
    expect(store.state.buffers[0].unread).toBe(0)
  })
})

describe('a verification request that was accepted', () => {
  type Held = { incoming?: boolean; state?: string; emoji?: unknown[] } | null
  const accountId = 'matrix:@a:b'
  const verificationId = 'flow1'
  function asked(): { store: ChatStore; held: () => Held; push: (event: string, data: Record<string, unknown>) => void } {
    const rpc = vi.fn().mockResolvedValue(undefined)
    ;(globalThis as unknown as { window: unknown }).window = { moho: { rpc } }
    const store = new ChatStore() as unknown as { state: { matrixVerification: Held }; handleEvent: (f: { event: string; data: unknown }) => void }
    const push = (event: string, data: Record<string, unknown>): void => store.handleEvent({ event, data: { accountId, verificationId, ...data } })
    push('matrixVerificationIncoming', { fromUser: '@a:b', fromDevice: 'D', isSelf: true })
    return { store: store as unknown as ChatStore, held: () => store.state.matrixVerification, push }
  }
  const invitation = { kind: 'verification', accountId, id: verificationId, service: 'matrix' } as unknown as Parameters<ChatStore['answerInvitation']>[0]

  it('stops waiting on the Invitations tile when the daemon moved on before the reply to the accept arrived', async () => {
    // The daemon pushes "ready" as soon as it has sent the accept, and that
    // can reach the window ahead of the reply to the call that caused it.
    const { store, held, push } = asked()
    const answering = store.answerInvitation(invitation, true)
    push('matrixVerificationStatus', { state: 'ready' })
    await answering
    expect(held()?.incoming).toBe(false)
  })

  it('shows its emoji rather than keeping them behind the request', () => {
    const { held, push } = asked()
    push('matrixVerificationStatus', { state: 'ready' })
    push('matrixVerificationEmoji', { emoji: [{ symbol: 'x', description: 'x' }] })
    expect(held()?.incoming).toBe(false)
    expect(held()?.emoji).toHaveLength(1)
  })

  it('never puts the emoji of one verification under the id of another', () => {
    const { held, push } = asked()
    push('matrixVerificationEmoji', { emoji: [{ symbol: 'x', description: 'x' }], otherUser: '@a:b' })
    for (const other of [{ verificationId: 'flow2' }, { accountId: 'matrix:@c:d' }]) {
      push('matrixVerificationStatus', { state: 'started', otherUser: '@mallory:example.org', ...other })
      expect(held()).toMatchObject({ otherUser: '@mallory:example.org', ...other })
      expect(held()?.emoji).toBeUndefined()
      push('matrixVerificationEmoji', { emoji: [{ symbol: 'x', description: 'x' }], otherUser: '@a:b' })
      expect(held()).toMatchObject({ verificationId, accountId, otherUser: '@a:b' })
    }
  })

  it('keeps the check on screen when another one is asked for or ends, and offers the waiting one after it', () => {
    const { held, push } = asked()
    push('matrixVerificationEmoji', { emoji: [{ symbol: 'x', description: 'x' }] })
    const other = { accountId: 'matrix:@c:d', verificationId: 'flow2' }
    push('matrixVerificationResult', { success: false, error: 'cancelled', verificationId: 'flow0' })
    push('matrixVerificationIncoming', { fromUser: '@e:f', fromDevice: 'E', isSelf: false, ...other })
    expect(held()).toMatchObject({ verificationId, accountId, state: 'emoji' })
    push('matrixVerificationResult', { success: false, error: 'cancelled' })
    expect(held()).toMatchObject({ ...other, incoming: true, otherUser: '@e:f' })
    push('matrixVerificationResult', { success: false, error: 'cancelled', ...other })
    expect(held()).toBeNull()
  })
})

describe('a message we send on IRC, and the server echoing it', () => {
  type S = {
    state: { buffers: unknown[]; accounts: unknown[]; messagesByBuffer: Record<string, { id: string; pending?: boolean; failed?: boolean; body: string }[]> }
    handleEvent: (f: { event: string; data: unknown }) => void
    sendMessage: (b: string, body: string) => Promise<void>
  }
  const bufferId = 'Salastil@irc.libera.chat|#archlinux'
  const real = { id: 'srv-1', bufferId, from: 'Salastil', body: 'a', ts: 1, isAction: false, isHighlight: false, kind: 'chat', isOwn: true }
  function ready(rpc: () => Promise<unknown>): S {
    ;(globalThis as unknown as { window: unknown }).window = { moho: { rpc: vi.fn(rpc) } }
    const store = new ChatStore() as unknown as S
    store.state = {
      ...store.state,
      accounts: [{ id: 'Salastil@irc.libera.chat', service: 'irc', name: 'Salastil', state: 'connected' }],
      buffers: [{ id: bufferId, accountId: 'Salastil@irc.libera.chat', kind: 'channel', name: '#archlinux', lastActivityTs: 0, unread: 0, highlight: false, mentions: 0 }]
    }
    return store
  }

  it('replaces the pending row when the echo arrives after the send returns', async () => {
    const store = ready(() => Promise.resolve({ ok: true }))
    await store.sendMessage(bufferId, 'a')
    store.handleEvent({ event: 'message', data: real })
    expect(store.state.messagesByBuffer[bufferId].map((m) => [m.id, m.pending])).toEqual([['srv-1', undefined]])
  })

  it('replaces it when the echo arrives before the send returns', async () => {
    let done!: (v: unknown) => void
    const store = ready(() => new Promise((r) => (done = r)))
    const sent = store.sendMessage(bufferId, 'a')
    store.handleEvent({ event: 'message', data: real })
    done({ ok: true })
    await sent
    expect(store.state.messagesByBuffer[bufferId].map((m) => [m.id, m.pending])).toEqual([['srv-1', undefined]])
  })
})

describe('an edit to a styled message', () => {
  function edited(update: Record<string, unknown>): { body?: string; html?: string } {
    const store = new ChatStore() as unknown as { state: Record<string, unknown> & { messagesByBuffer: Record<string, { body?: string; html?: string }[]> }; handleEvent: (f: { event: string; data: unknown }) => void }
    store.state = { ...store.state, messagesByBuffer: { b: [{ id: 'm1', ts: 100, bufferId: 'b', body: 'old words', html: '<b>old</b> words' } as never] } }
    store.handleEvent({ event: 'messageUpdated', data: { bufferId: 'b', id: 'm1', ...update } })
    return store.state.messagesByBuffer.b[0]
  }

  it('shows the new styles, or none, and never the old words', () => {
    expect(edited({ body: 'new words', html: '<b>new</b> words' }).html).toBe('<b>new</b> words')
    expect(edited({ body: 'new words', html: null }).html).toBeUndefined()
    expect(edited({ body: 'new words' }).html).toBeUndefined()
  })

  it('keeps the styles when only a picture or a card arrived', () => {
    expect(edited({ attachments: [] }).html).toBe('<b>old</b> words')
    expect(edited({ body: 'old words', embeds: [] }).html).toBe('<b>old</b> words')
  })
})

describe('what another program says to this one', () => {
  type S = { state: { buffers: { unread: number }[] }; handleEvent: (f: { event: string; data: unknown }) => void }
  function ready(): { store: S; openExternal: ReturnType<typeof vi.fn> } {
    const openExternal = vi.fn()
    vi.stubGlobal('window', { moho: { rpc: vi.fn().mockResolvedValue(undefined), openExternal } })
    const store = new ChatStore() as unknown as S
    store.state = { ...store.state, buffers: [{ id: 'i|#a', accountId: 'i', kind: 'channel', name: '#a', lastActivityTs: 500, unread: 3, highlight: true, mentions: 1 } as never] }
    return { store, openExternal }
  }

  it('is read once another client read past the newest message, and not before', () => {
    const { store } = ready()
    store.handleEvent({ event: 'readMarker', data: { bufferId: 'i|#a', ts: 499 } })
    expect(store.state.buffers[0]).toMatchObject({ unread: 3, mentions: 1 })
    store.handleEvent({ event: 'readMarker', data: { bufferId: 'i|#a', ts: 500 } })
    expect(store.state.buffers[0]).toMatchObject({ unread: 0, highlight: false, mentions: 0 })
  })

  it('opens the page a command answers with', () => {
    const { store, openExternal } = ready()
    store.handleEvent({ event: 'openUrl', data: { accountId: 'x', url: 'https://example.org/p' } })
    expect(openExternal).toHaveBeenCalledWith('https://example.org/p')
  })
})

describe('asking to see an account or a server while a pane has the window (#374)', () => {
  function inSettings(activeGroupId: string): { store: ChatStore; state: () => Record<string, unknown> } {
    vi.stubGlobal('window', { moho: { prefs: { set: vi.fn().mockResolvedValue(undefined) } } })
    const store = new ChatStore()
    const held = store as unknown as { state: Record<string, unknown> }
    held.state = { ...held.state, activePanel: 'settings', activeGroupId }
    return { store, state: () => held.state }
  }

  it('closes Settings and selects it', () => {
    const { store, state } = inSettings('account:a')
    store.openGroup('account:b')
    expect([state().activePanel, state().activeGroupId]).toEqual(['', 'account:b'])
    vi.unstubAllGlobals()
  })

  it('closes Settings for the one already chosen behind it', () => {
    const { store, state } = inSettings('account:a')
    store.openGroup('account:a')
    expect(state().activePanel).toBe('')
    vi.unstubAllGlobals()
  })

  it('leaves Settings open when the rail moves by itself', () => {
    const { store, state } = inSettings('account:a')
    store.selectGroup('account:b')
    expect(state().activePanel).toBe('settings')
    vi.unstubAllGlobals()
  })
})

describe('deep-link account selection in store (D19)', () => {
  function setup(accounts: Record<string, unknown>[]): {
    store: ChatStore
    rpc: ReturnType<typeof vi.fn>
    openExternal: ReturnType<typeof vi.fn>
  } {
    const rpc = vi.fn().mockResolvedValue({ accountId: 'telegram:2', bufferId: 'telegram:2|c', messageId: null })
    const openExternal = vi.fn()
    vi.stubGlobal('window', {
      moho: {
        rpc,
        openExternal,
        markBufferRead: vi.fn().mockResolvedValue(undefined),
        prefs: { set: vi.fn().mockResolvedValue(undefined) }
      }
    })
    const store = new ChatStore()
    const held = store as unknown as { state: Record<string, unknown> }
    held.state = { ...held.state, accounts }
    return { store, rpc, openExternal }
  }

  it('asks which connected Telegram account to use before sending openTelegramLink', async () => {
    const { store, rpc } = setup([
      { id: 'telegram:1', service: 'telegram', displayName: 'Personal', state: 'connected' },
      { id: 'telegram:2', service: 'telegram', displayName: 'Anon', state: 'connected', useTor: true }
    ])
    store.followDeepLink('https://t.me/examplegroup')
    await Promise.resolve()
    // Must not have guessed or called the daemon before the user picks.
    expect(rpc).not.toHaveBeenCalled()
    expect(store.getSnapshot().deepLinkChoice?.accounts.map((a) => a.id)).toEqual(['telegram:2', 'telegram:1'])

    store.resolveDeepLinkChoice('telegram:2')
    await new Promise((r) => setTimeout(r, 0))
    expect(rpc).toHaveBeenCalledWith('openTelegramLink', {
      url: 'https://t.me/examplegroup',
      accountId: 'telegram:2'
    })
    vi.unstubAllGlobals()
  })

  it('never uses a disconnected account for a deep link', async () => {
    const { store, rpc, openExternal } = setup([
      { id: 'telegram:1', service: 'telegram', displayName: 'Offline', state: 'disconnected' }
    ])
    store.followDeepLink('https://t.me/examplegroup')
    await new Promise((r) => setTimeout(r, 0))
    expect(rpc).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
    expect(store.getSnapshot().deepLinkChoice).toBeNull()
    vi.unstubAllGlobals()
  })

  it('cancelling the account chooser sends no RPC', async () => {
    const { store, rpc } = setup([
      { id: 'xmpp:a@example.org', service: 'xmpp', displayName: 'Alice', state: 'connected' },
      { id: 'xmpp:b@example.org', service: 'xmpp', displayName: 'Bob', state: 'connected' }
    ])
    store.followDeepLink('xmpp:room@conference.example.org?join')
    await Promise.resolve()
    expect(store.getSnapshot().deepLinkChoice).not.toBeNull()
    store.resolveDeepLinkChoice(null)
    await new Promise((r) => setTimeout(r, 0))
    expect(rpc).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('asks before joining even when only one account fits, naming the parsed target and account (C3)', async () => {
    const { store, rpc } = setup([
      { id: 'stoat:1', service: 'stoat', displayName: 'Alice', state: 'connected' }
    ])
    store.followDeepLink('https://stoat.chat/invite/gJhyqXTt', undefined, { x: 100, y: 200, w: 80, h: 20 })
    await Promise.resolve()
    expect(rpc).not.toHaveBeenCalled()
    const prompt = store.getSnapshot().deepLinkChoice
    expect(prompt?.title).toBe('Join Stoat server?')
    expect(prompt?.target).toBe('stoat.chat/invite/gJhyqXTt')
    expect(prompt?.accounts.map((a) => a.id)).toEqual(['stoat:1'])
    expect(prompt?.anchor).toEqual({ x: 100, y: 200, w: 80, h: 20 })

    // Cancel sends no RPC.
    store.resolveDeepLinkChoice(null)
    await new Promise((r) => setTimeout(r, 0))
    expect(rpc).not.toHaveBeenCalled()

    // Confirming sends joinBuffer.
    store.followDeepLink('https://stoat.chat/invite/gJhyqXTt')
    await Promise.resolve()
    // OS-delivered / unanchored link has no anchor.
    expect(store.getSnapshot().deepLinkChoice?.anchor).toBeUndefined()
    store.resolveDeepLinkChoice('stoat:1')
    await new Promise((r) => setTimeout(r, 0))
    expect(rpc).toHaveBeenCalledWith('joinBuffer', { accountId: 'stoat:1', name: 'https://stoat.chat/invite/gJhyqXTt' })
    vi.unstubAllGlobals()
  })

  it('does not ask when opening an already-joined channel or Telegram private post link (C3)', async () => {
    const { store, rpc } = setup([
      { id: 'alice@irc.libera.chat', service: 'irc', displayName: 'alice', state: 'connected' },
      { id: 'telegram:1', service: 'telegram', displayName: 'Personal', state: 'connected' }
    ])
    const held = store as unknown as { state: Record<string, unknown> }
    held.state = {
      ...held.state,
      buffers: [
        { id: 'alice@irc.libera.chat|#moho', accountId: 'alice@irc.libera.chat', kind: 'channel', name: '#moho', lastActivityTs: 0 }
      ]
    }
    store.followDeepLink('ircs://irc.libera.chat/#moho')
    await new Promise((r) => setTimeout(r, 0))
    expect(store.getSnapshot().deepLinkChoice).toBeNull()
    expect(rpc).not.toHaveBeenCalledWith('joinBuffer', expect.anything())

    store.followDeepLink('https://t.me/c/1234567/89')
    await new Promise((r) => setTimeout(r, 0))
    expect(store.getSnapshot().deepLinkChoice).toBeNull()
    expect(rpc).toHaveBeenCalledWith('openTelegramLink', {
      url: 'https://t.me/c/1234567/89',
      accountId: 'telegram:1'
    })
    vi.unstubAllGlobals()
  })

  it('confirms Google Meet cards with parsed meeting code, account or guest, and refuses non-Meet URLs (C15)', async () => {
    const { store } = setup([
      { id: 'googlechat:1', service: 'googlechat', displayName: 'Alice', state: 'connected' }
    ])
    const joinSpy = vi.spyOn(store, 'joinGoogleMeetCall').mockResolvedValue(undefined)

    // Non-Meet URL is refused without opening a prompt or joining.
    await store.requestGoogleMeetCall('b1', 'https://evil.example/meet', { video: true })
    expect(store.getSnapshot().deepLinkChoice).toBeNull()
    expect(joinSpy).not.toHaveBeenCalled()

    // Valid Meet card asks before joining, naming parsed meeting code and camera/mic.
    const pending = store.requestGoogleMeetCall('b1', 'https://meet.google.com/abc-defg-hij', {
      video: true,
      anchor: { x: 40, y: 50, w: 60, h: 24 }
    })
    await Promise.resolve()
    const prompt = store.getSnapshot().deepLinkChoice
    expect(prompt?.title).toBe('Join Google Meet call with video?')
    expect(prompt?.target).toBe('meet.google.com/abc-defg-hij')
    expect(prompt?.accounts.map((a) => a.id)).toEqual(['googlechat:1'])
    expect(joinSpy).not.toHaveBeenCalled()

    store.resolveDeepLinkChoice(null)
    await pending
    expect(joinSpy).not.toHaveBeenCalled()

    // Confirming proceeds with the validated Meet URL and chosen account.
    const second = store.requestGoogleMeetCall('b1', 'https://meet.google.com/abc-defg-hij', { video: false })
    await Promise.resolve()
    store.resolveDeepLinkChoice('googlechat:1')
    await second
    expect(joinSpy).toHaveBeenCalledWith('b1', 'https://meet.google.com/abc-defg-hij', 'googlechat:1', false)
    vi.unstubAllGlobals()
  })

  it('confirms InviteCard joins before calling joinAndOpen (C3)', async () => {
    const { store, rpc } = setup([
      { id: 'stoat:1', service: 'stoat', displayName: 'Alice', state: 'connected' }
    ])
    const pending = store.requestInviteJoin('stoat:1', 'https://stoat.chat/invite/gJhyqXTt', 'Design Club')
    await Promise.resolve()
    expect(rpc).not.toHaveBeenCalled()
    expect(store.getSnapshot().deepLinkChoice?.target).toBe('stoat.chat/invite/gJhyqXTt')
    store.resolveDeepLinkChoice(null)
    expect(await pending).toBe(false)
    expect(rpc).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('deleting what others wrote in a Discord server', () => {
  const asked = async (answer: Record<string, unknown>): Promise<{ methods: string[]; kept: unknown }> => {
    const rpc = vi.fn().mockResolvedValue(answer)
    vi.stubGlobal('window', { moho: { rpc, prefs: { getAll: vi.fn().mockResolvedValue({}) } } })
    const store = new ChatStore() as unknown as {
      state: { accounts: unknown[]; buffers: unknown[]; matrixPermissions: Record<string, unknown> }
      refreshMatrixPermissions: (bufferId: string) => Promise<void>
    }
    store.state = {
      ...store.state,
      accounts: [{ id: 'discord:1', service: 'discord' }],
      buffers: [{ id: 'discord:1|9', accountId: 'discord:1', kind: 'channel', name: 'general' }]
    }
    await store.refreshMatrixPermissions('discord:1|9')
    return { methods: rpc.mock.calls.map((c) => c[0] as string), kept: store.state.matrixPermissions['discord:1|9'] }
  }

  it('is offered to somebody whose roles allow it, and only that', async () => {
    const { methods, kept } = await asked({ canRedactOthers: true, canKick: true })
    expect(methods).toContain('getDiscordPowers')
    expect(kept).toEqual({ canRedactOthers: true })
  })

  it('is asked about again when the roles do not allow it, or are not known yet', async () => {
    expect((await asked({ canRedactOthers: false })).kept).toBeUndefined()
  })
})
