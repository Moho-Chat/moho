import { describe, expect, it } from 'vitest'
import { callLinkKey, fromRingrtc, SignalCalls, uuidBytes } from './signal-calls'

describe('signal calls', () => {
  it('reads a UUID as its sixteen bytes', () => {
    expect(Array.from(uuidBytes('00000000-0000-4000-8000-000000000001'))).toEqual([0, 0, 0, 0, 0, 0, 64, 0, 128, 0, 0, 0, 0, 0, 0, 1])
    expect(() => uuidBytes('nope')).toThrow()
  })

  it("writes RingRTC's message for the daemon with 64-bit ids as text", () => {
    const wire = fromRingrtc({
      offer: { callId: 18446744073709551000n, type: 1, opaque: new Uint8Array([1, 2]) },
      iceCandidates: [{ callId: 5n, opaque: new Uint8Array([3]) }],
      hangup: { callId: 5n, type: 2, deviceId: 3 },
      destinationDeviceId: 2
    } as never)
    expect(wire).toEqual({
      offer: { callId: '18446744073709551000', type: 1, opaque: 'AQI=' },
      iceCandidates: [{ callId: '5', opaque: 'Aw==' }],
      hangup: { callId: '5', type: 2, deviceId: 3 },
      destinationDeviceId: 2
    })
  })

  it('offers nothing when RingRTC cannot be loaded', () => {
    const calls = new SignalCalls({
      request: async () => null,
      emit: () => {},
      frame: () => {},
      load: () => {
        throw new Error('no native library')
      }
    })
    expect(calls.available()).toBe(false)
    expect(calls.current()).toBeNull()
  })

  it('takes the key out of a call link address', () => {
    expect(callLinkKey('https://signal.link/call/#key=BCDF-ghkm-npqr')).toBe('bcdf-ghkm-npqr')
    expect(callLinkKey('signal.link/call#key=bcdf-ghkm')).toBe('bcdf-ghkm')
    expect(callLinkKey('https://signal.group/#abc')).toBeUndefined()
  })

  it('makes a call link, keeping it in the shared records before naming it', async () => {
    const asked: [string, Record<string, unknown>][] = []
    const order: string[] = []
    class Key {
      constructor(readonly bytes: Uint8Array) {}
      static generate(): Key {
        return new Key(new Uint8Array(16).fill(7))
      }
      static generateAdminPassKey(): Uint8Array {
        return new Uint8Array([9, 9])
      }
      deriveRoomId(): Uint8Array {
        return new Uint8Array([1])
      }
      toString(): string {
        return 'bcdf-ghkm'
      }
    }
    const state = (name: string) => ({ name, restrictions: 1, revoked: false, expiration: new Date(5000), rootKey: new Key(new Uint8Array(16).fill(7)) })
    const rtc = {
      CallLinkRootKey: Key,
      CallLinkRestrictions: { None: 0, AdminApproval: 1 },
      RingRTC: {
        createCallLink: async (_url: string, _p: Uint8Array, _k: Key, _a: Uint8Array, _pp: Uint8Array, restrictions: number) => {
          order.push(`create ${restrictions}`)
          return { success: true, value: state('') }
        },
        updateCallLinkName: async (_url: string, _p: Uint8Array, _k: Key, _a: Uint8Array, name: string) => {
          order.push(`name ${name}`)
          return { success: true, value: state(name) }
        }
      }
    }
    const calls = new SignalCalls({
      request: async (method, params) => {
        asked.push([method, params])
        if (method === 'signalCallLinkSave') order.push('save')
        if (method === 'signalCallLinkJoinInfo') return { accountId: 'a', presentation: 'AQ==', endorsementPublicKey: 'AQ==', sfuUrl: 'https://sfu', ownAci: 'x' }
        if (method === 'signalCallLinkCreateInfo') return { presentation: 'Ag==', publicParams: 'Aw==' }
        return true
      },
      emit: () => {},
      frame: () => {},
      load: () => rtc as never
    })
    ;(calls as unknown as { wire: () => void }).wire = () => {}
    const made = await calls.createCallLink('a', ' Book club ', true)
    expect(order).toEqual(['create 1', 'save', 'name Book club'])
    expect(made).toEqual({ link: 'https://signal.link/call/#key=bcdf-ghkm', rootKey: 'BwcHBwcHBwcHBwcHBwcHBw==', name: 'Book club', approval: true, revoked: false, expires: 5000, admin: true })
    expect(asked.find(([m]) => m === 'signalCallLinkSave')?.[1]).toEqual({ accountId: 'a', rootKey: 'BwcHBwcHBwcHBwcHBwcHBw==', adminPasskey: 'CQk=' })
    expect(asked.find(([m]) => m === 'signalCallLinkCreateInfo')?.[1]).toEqual({ accountId: 'a', rootKey: 'BwcHBwcHBwcHBwcHBwcHBw==', roomId: 'AQ==' })
  })

  /** RingRTC as far as one-to-one calls need it, and what the daemon was asked. */
  function engine(fail: { start?: boolean } = {}) {
    const sent: [string, Record<string, unknown>][] = []
    const events: { state: string }[] = []
    let nextId = 1n
    class Message {
      constructor(
        readonly callId: bigint,
        readonly type?: number
      ) {}
    }
    const makeCall = (remoteUserId: string, isVideoCall: boolean, isIncoming: boolean) => ({ callId: nextId++, remoteUserId, isVideoCall, isIncoming, state: 'idle', endedReason: undefined, handleStateChanged: () => {}, muted: undefined as boolean | undefined, setOutgoingVideoMuted(m: boolean) { this.muted = m }, audioMuted: true, accepted: 0, accept() { this.accepted++ }, setOutgoingAudioMuted(m: boolean) { this.audioMuted = m }, setOutgoingVideoIsScreenShare() {} })
    const calls = [] as ReturnType<typeof makeCall>[]
    const RingRTC = {
      setSelfUuid: () => {},
      handleCallingMessage: () => {},
      startOutgoingCall: (remote: string, video: boolean) => {
        if (fail.start) throw new Error('no microphone')
        const call = makeCall(remote, video, false)
        calls.push(call)
        return call
      }
    } as unknown as {
      handleOutgoingSignaling: (to: string, message: unknown) => Promise<boolean>
      handleIncomingCall: (call: unknown) => Promise<boolean>
    }
    const rtc = { RingRTC, CallingMessage: class {}, OfferMessage: Message, CallState: { Prering: 'idle', Ringing: 'ringing', Accepted: 'connected', Reconnecting: 'reconnecting', Ended: 'ended' }, CallEndReason: {}, CallLogLevel: { Warn: 1 } }
    const signal = new SignalCalls({
      request: async (method, params) => {
        sent.push([method, params])
        return { ownAci: ME, deviceId: 2, iceServers: [] }
      },
      emit: (_event, data) => events.push(data as { state: string }),
      frame: () => {},
      load: () => rtc as never
    })
    return { signal, RingRTC, sent, events, calls, makeCall }
  }
  const ME = '00000000-0000-4000-8000-000000000001'
  const ALICE = '11111111-1111-4111-8111-111111111111'
  const BOB = '22222222-2222-4222-8222-222222222222'
  const offerFrom = (accountId: string, sender: string) => ({ accountId, ownAci: ME, localDeviceId: 2, sender, senderDeviceId: 1, ageSec: 0, receivedAtMs: 0, senderIdentityKey: '', receiverIdentityKey: '', bufferId: null, message: { offer: { callId: '9', type: 0 } } })
  const hangup = { hangup: { callId: 1n, type: 0, deviceId: 2 } }

  it('sends the hangup after the call is over here, and a busy signal from the account that was called', async () => {
    const { signal, RingRTC, sent, calls } = engine()
    await signal.start('one', 'b', ALICE, false)
    signal.arrived(offerFrom('two', BOB))
    expect(await RingRTC.handleOutgoingSignaling(BOB, { busy: { callId: 9n } })).toBe(true)
    calls[0].state = 'ended'
    calls[0].handleStateChanged()
    expect(signal.current()).toBeNull()
    expect(await RingRTC.handleOutgoingSignaling(ALICE, hangup)).toBe(true)
    const out = sent.filter(([m]) => m === 'signalSendCallMessage').map(([, p]) => [p.accountId, p.to])
    expect(out).toEqual([['two', BOB], ['one', ALICE]])
  })

  it('is free for the next call when one could not be started, and starts one at a time', async () => {
    const broken = engine({ start: true })
    await expect(broken.signal.start('one', 'b', ALICE, false)).rejects.toThrow('no microphone')
    await expect(broken.signal.start('one', 'b', ALICE, false)).rejects.toThrow('no microphone')
    const { signal, calls } = engine()
    const both = await Promise.allSettled([signal.start('one', 'b', ALICE, false), signal.start('one', 'b', ALICE, false)])
    expect(both.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    expect(calls).toHaveLength(1)
  })

  it('sends sound from the start of a call placed here, and the camera only in a video call', async () => {
    for (const video of [false, true]) {
      const { signal, calls } = engine()
      await signal.start('one', 'b', ALICE, video)
      expect(calls[0]).toMatchObject({ audioMuted: false, muted: !video })
    }
  })

  it('keeps an answer given before RingRTC can take one', async () => {
    const { signal, RingRTC, makeCall } = engine()
    signal.arrived(offerFrom('one', ALICE))
    const theirs = makeCall(ALICE, false, true)
    await RingRTC.handleIncomingCall(theirs)
    signal.accept(false)
    expect(theirs.accepted).toBe(0)
    expect(signal.current()?.state).toBe('connecting')
    theirs.state = 'ringing'
    theirs.handleStateChanged()
    expect(theirs).toMatchObject({ accepted: 1, audioMuted: false })
    theirs.handleStateChanged()
    expect(theirs.accepted).toBe(1)
  })

  it("sends a call link call's media keys to each of the others", async () => {
    const { signal, RingRTC, sent } = engine()
    await signal.start('one', 'b', ALICE, false)
    const send = (RingRTC as unknown as { handleSendCallMessageToAdhocGroup: (m: Uint8Array, u: number, e: Date, r: unknown[]) => void }).handleSendCallMessageToAdhocGroup
    const uuid = (text: string): Uint8Array => new Uint8Array(Buffer.from(text.replace(/-/g, ''), 'hex'))
    send(new Uint8Array([2]), 1, new Date(), [ALICE, BOB].map((who) => ({ recipientId: uuid(who), endorsement: new Uint8Array() })))
    const out = sent.filter(([m]) => m === 'signalSendCallMessage').map(([, p]) => p)
    expect(out).toEqual([ALICE, BOB].map((to) => ({ accountId: 'one', to, message: { opaque: { data: 'Ag==', urgency: 1 } } })))
  })

  it('takes their call when both called at once, and the first says nothing more about it', async () => {
    const { signal, RingRTC, calls, makeCall } = engine()
    await signal.start('one', 'b', ALICE, false)
    signal.arrived(offerFrom('one', ALICE))
    calls[0].state = 'ended'
    calls[0].handleStateChanged()
    const theirs = makeCall(ALICE, false, true)
    expect(await RingRTC.handleIncomingCall(theirs)).toBe(true)
    expect(signal.current()).toMatchObject({ remote: ALICE, incoming: true, state: 'ringing' })
    calls[0].handleStateChanged()
    expect(signal.current()?.state).toBe('ringing')
  })

  it('keeps the shared screen on while the camera is turned off', async () => {
    const { signal, calls } = engine()
    await signal.start('one', 'b', ALICE, true)
    signal.share(true)
    signal.mute(undefined, true)
    expect(calls[0].muted).toBe(false)
    signal.share(false)
    expect(calls[0].muted).toBe(true)
  })
})
