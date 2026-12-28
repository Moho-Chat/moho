import type { Account, Buffer as WireBuffer, IncomingCall, RocketChatCallOffer, RocketChatCalling } from '../../../shared/wire'

/**
 * Rocket.Chat's conference calls, as far as a window has a part in them.
 *
 * The call is held on the page of whatever provider the server has (Jitsi, BigBlueButton, Google Meet, Pexip...), which
 * opens in the browser; the ringing, and everything between the two ends, is the daemon's (`rocketchat/calls.rs`). What
 * is left here is asking before a page is opened outside an account's Tor or proxy, and opening it once: a call placed is
 * told to every window when it is answered, and only the one that placed it goes there.
 */
export interface CallsHost {
  rpc: <T>(method: string, params: Record<string, unknown>) => Promise<T>
  open: (url: string) => void
  confirm: (question: string) => boolean
  toast: (kind: 'info' | 'error', text: string) => void
  account: (id: string) => Account | undefined
  buffer: (id: string) => WireBuffer | undefined
  tunnelAll: () => boolean
  offers: () => Record<string, RocketChatCallOffer>
  setOffers: (offers: Record<string, RocketChatCallOffer>) => void
  calling: () => Record<string, RocketChatCalling>
  setCalling: (calling: Record<string, RocketChatCalling>) => void
}

/** How a call placed from here came to nothing, in words. */
const ENDINGS: Record<string, string> = {
  declined: 'turned the call down',
  unanswered: 'did not answer',
  ended: 'did not answer before the server ended the call'
}

export const LEAVES_ROUTE =
  'This account goes through Tor or a proxy. The call is held on a web page that opens in your browser, which does not: the page, and possibly the other people in the call, would see your real IP address.\n\nOpen it anyway?'

export class RocketChatCalls {
  /** The calls this window placed, and whether with the camera. */
  private mine = new Map<string, boolean>()

  constructor(private host: CallsHost) {}

  /** Asks what the conversation's call button is to be. */
  async look(bufferId: string): Promise<void> {
    const buffer = this.host.buffer(bufferId)
    if (!buffer?.remoteId) return
    try {
      const offer = await this.host.rpc<RocketChatCallOffer>('rocketchatVideoConfCapabilities', { accountId: buffer.accountId, roomId: buffer.remoteId })
      this.host.setOffers({ ...this.host.offers(), [bufferId]: offer })
      // A call going out already, from another window or from before this one was opened.
      if (offer.calling && !this.host.calling()[bufferId]) this.host.setCalling({ ...this.host.calling(), [bufferId]: { callId: offer.calling } })
    } catch {
      // Not connected, or a daemon from before this: no button.
      const { [bufferId]: _, ...rest } = this.host.offers()
      this.host.setOffers(rest)
    }
  }

  async start(bufferId: string, camera: boolean): Promise<void> {
    const buffer = this.host.buffer(bufferId)
    if (!buffer?.remoteId) return
    const route = this.agreed(buffer.accountId)
    if (!route) return
    try {
      const begun = await this.host.rpc<{ callId: string; rings: boolean; url: string | null }>('rocketchatVideoConfStart', {
        accountId: buffer.accountId,
        roomId: buffer.remoteId,
        mic: true,
        cam: camera,
        ...route
      })
      if (begun.url) this.host.open(begun.url)
      // Rings there first: the page opens when they accept.
      else if (begun.rings) {
        this.mine.set(begun.callId, camera)
        this.host.setCalling({ ...this.host.calling(), [bufferId]: { callId: begun.callId } })
      }
    } catch (e) {
      this.host.toast('error', `Couldn't start the call: ${(e as Error).message}`)
    }
  }

  /** Joins a call going on, from its message. */
  async join(bufferId: string, callId: string, camera: boolean): Promise<void> {
    const buffer = this.host.buffer(bufferId)
    const route = buffer && this.agreed(buffer.accountId)
    if (!buffer || !route) return
    await this.enter('rocketchatVideoConfJoin', buffer.accountId, callId, camera, route)
  }

  /** Answers a call ringing here. False when the person thought better of it, and it is to ring on. */
  async answer(call: IncomingCall, camera: boolean): Promise<boolean> {
    const route = this.agreed(call.accountId)
    if (!route || !call.callId) return false
    await this.enter('rocketchatVideoConfAnswer', call.accountId, call.callId, camera, route)
    return true
  }

  async decline(call: IncomingCall): Promise<void> {
    if (!call.callId) return
    await this.host.rpc('rocketchatVideoConfDecline', { accountId: call.accountId, callId: call.callId })
  }

  /** Stops calling. */
  async cancel(bufferId: string): Promise<void> {
    const calling = this.host.calling()[bufferId]
    const buffer = this.host.buffer(bufferId)
    if (!calling || !buffer) return
    this.over(bufferId, calling.callId)
    await this.host.rpc('rocketchatVideoConfCancel', { accountId: buffer.accountId, callId: calling.callId }).catch(() => {})
  }

  /** Has the daemon look at how a call stands, and with that bring its message up to date. */
  refresh(bufferId: string, callId: string): void {
    const accountId = this.host.buffer(bufferId)?.accountId
    if (accountId) void this.host.rpc('rocketchatVideoConfInfo', { accountId, callId }).catch(() => {})
  }

  /** The daemon's word on a call placed from this account. */
  told(data: { accountId: string; bufferId: string; callId: string; state: string }): void {
    if (data.state === 'calling') {
      this.host.setCalling({ ...this.host.calling(), [data.bufferId]: { callId: data.callId } })
      return
    }
    const camera = this.mine.get(data.callId)
    this.over(data.bufferId, data.callId)
    if (camera === undefined) return
    if (data.state === 'answered') {
      // Agreed to when the call was placed.
      void this.enter('rocketchatVideoConfJoin', data.accountId, data.callId, camera, this.routed(data.accountId) ? { leaveRoute: true } : {})
      return
    }
    const name = this.host.buffer(data.bufferId)?.name ?? 'The other person'
    if (data.state === 'lost') this.host.toast('error', 'The connection to Rocket.Chat was lost, so the call was given up')
    else if (ENDINGS[data.state]) this.host.toast('info', `${name} ${ENDINGS[data.state]}`)
  }

  private over(bufferId: string, callId: string): void {
    this.mine.delete(callId)
    const { [bufferId]: held, ...rest } = this.host.calling()
    if (held?.callId === callId) this.host.setCalling(rest)
  }

  private async enter(method: string, accountId: string, callId: string, camera: boolean, route: Record<string, unknown>): Promise<void> {
    try {
      const { url } = await this.host.rpc<{ url: string }>(method, { accountId, callId, mic: true, cam: camera, ...route })
      this.host.open(url)
    } catch (e) {
      this.host.toast('error', `Couldn't join the call: ${(e as Error).message}`)
    }
  }

  private routed(accountId: string): boolean {
    return this.host.tunnelAll() || (this.host.account(accountId)?.useTor ?? false)
  }

  /** What to tell the daemon about leaving the route; nothing when the person will not. */
  private agreed(accountId: string): Record<string, unknown> | null {
    if (!this.routed(accountId)) return {}
    return this.host.confirm(LEAVES_ROUTE) ? { leaveRoute: true } : null
  }
}
