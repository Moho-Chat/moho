import { describe, expect, it, vi } from 'vitest'
import { RocketChatCalls, type CallsHost } from './rocketchatcalls'
import type { IncomingCall, RocketChatCallOffer, RocketChatCalling } from '../../../shared/wire'

const accountId = 'rocketchat:chat.example.org:me'
const bufferId = `${accountId}|ada`

function window(answers: Record<string, unknown>, options: { tor?: boolean; agrees?: boolean } = {}) {
  let offers: Record<string, RocketChatCallOffer> = {}
  let calling: Record<string, RocketChatCalling> = {}
  const rpc = vi.fn(async (method: string, _params: Record<string, unknown>) => {
    const answer = answers[method]
    if (answer instanceof Error) throw answer
    return answer
  })
  const host = { open: vi.fn(), confirm: vi.fn(() => options.agrees ?? false), toast: vi.fn() }
  const calls = new RocketChatCalls({
    ...host,
    rpc: rpc as unknown as CallsHost['rpc'],
    account: (id) => ({ id, useTor: options.tor ?? false }) as ReturnType<CallsHost['account']>,
    buffer: (id) => (id === bufferId ? ({ id, accountId, remoteId: 'dm', name: 'ada' } as ReturnType<CallsHost['buffer']>) : undefined),
    tunnelAll: () => false,
    offers: () => offers,
    setOffers: (o) => (offers = o),
    calling: () => calling,
    setCalling: (c) => (calling = c)
  })
  return { calls, rpc, ...host, offers: () => offers, calling: () => calling }
}

const told = (state: string, callId = 'c1'): Parameters<RocketChatCalls['told']>[0] => ({ accountId, bufferId, callId, state })
const settled = (): Promise<void> => new Promise((done) => setTimeout(done))
const ring: IncomingCall = { accountId, bufferId, channelId: 'dm', ringing: true, callId: 'c1', video: true }

describe("Rocket.Chat's calls in the window", () => {
  it('opens the page of a room call straight away', async () => {
    const w = window({ rocketchatVideoConfStart: { callId: 'c1', rings: false, url: 'https://meet.example.org/c1' } })
    await w.calls.start(bufferId, true)
    expect(w.rpc).toHaveBeenCalledWith('rocketchatVideoConfStart', { accountId, roomId: 'dm', mic: true, cam: true })
    expect(w.open).toHaveBeenCalledWith('https://meet.example.org/c1')
    expect(w.calling()).toEqual({})
  })

  it('waits for a direct call to be answered, and opens it once', async () => {
    const w = window({ rocketchatVideoConfStart: { callId: 'c1', rings: true, url: null }, rocketchatVideoConfJoin: { url: 'https://meet.example.org/c1' } })
    await w.calls.start(bufferId, true)
    expect(w.calling()[bufferId]).toEqual({ callId: 'c1' })
    expect(w.open).not.toHaveBeenCalled()
    w.calls.told(told('answered'))
    w.calls.told(told('answered'))
    await settled()
    expect(w.open).toHaveBeenCalledTimes(1)
    expect(w.rpc).toHaveBeenLastCalledWith('rocketchatVideoConfJoin', { accountId, callId: 'c1', mic: true, cam: true })
    expect(w.calling()).toEqual({})
  })

  it('shows a call another window placed, and leaves its page to that one', async () => {
    const w = window({})
    w.calls.told(told('calling'))
    expect(w.calling()[bufferId]).toEqual({ callId: 'c1' })
    w.calls.told(told('answered'))
    await settled()
    expect(w.open).not.toHaveBeenCalled()
    expect(w.calling()).toEqual({})
  })

  it('says how a call came to nothing, but not when it was hung up here', async () => {
    const w = window({ rocketchatVideoConfStart: { callId: 'c1', rings: true, url: null } })
    await w.calls.start(bufferId, false)
    w.calls.told(told('declined'))
    expect(w.toast).toHaveBeenLastCalledWith('info', 'ada turned the call down')
    await w.calls.start(bufferId, false)
    await w.calls.cancel(bufferId)
    w.calls.told(told('cancelled'))
    expect(w.rpc).toHaveBeenLastCalledWith('rocketchatVideoConfCancel', { accountId, callId: 'c1' })
    expect(w.toast).toHaveBeenCalledTimes(1)
    expect(w.calling()).toEqual({})
  })

  it('asks before a page is opened outside Tor, and does nothing without a yes', async () => {
    const no = window({}, { tor: true })
    await no.calls.start(bufferId, false)
    await no.calls.join(bufferId, 'c1', false)
    expect(await no.calls.answer(ring, false)).toBe(false)
    expect(no.confirm).toHaveBeenCalledTimes(3)
    expect(no.rpc).not.toHaveBeenCalled()

    const yes = window({ rocketchatVideoConfAnswer: { url: 'https://meet.example.org/c1' } }, { tor: true, agrees: true })
    expect(await yes.calls.answer(ring, true)).toBe(true)
    expect(yes.rpc).toHaveBeenCalledWith('rocketchatVideoConfAnswer', { accountId, callId: 'c1', mic: true, cam: true, leaveRoute: true })
    expect(yes.open).toHaveBeenCalledWith('https://meet.example.org/c1')
  })

  it("passes on the daemon's words when a call cannot be joined, and has no button without a provider", async () => {
    const w = window({ rocketchatVideoConfJoin: new Error('That call is over.'), rocketchatVideoConfCapabilities: { name: null, capabilities: {}, canStart: false, calling: null } })
    await w.calls.join(bufferId, 'c1', false)
    expect(w.toast).toHaveBeenCalledWith('error', "Couldn't join the call: That call is over.")
    expect(w.open).not.toHaveBeenCalled()
    await w.calls.look(bufferId)
    expect(w.offers()[bufferId].name).toBeNull()
  })
})
