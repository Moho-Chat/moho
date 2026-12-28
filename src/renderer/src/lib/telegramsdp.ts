/**
 * The SDP of a Telegram call between two people: what is read out of this end's, and the other end's made up from what
 * their app said. Telegram's apps never send SDP to each other; they send which channels they have (`NegotiateChannels`)
 * and how to reach them (`InitialSetup`), and each builds the other's description for its own WebRTC.
 *
 * After Telegram Web A (Ajaxy/telegram-tt at 293ede7, GPL-3.0, as moho is): `src/lib/vibecalls/sdp/common.ts` and the
 * builder in `src/lib/vibecalls/phone/phoneCall.ts`, whose calls Telegram's own apps answer.
 */

export interface P2pFingerprint {
  hash: string
  setup: string
  fingerprint: string
}

export interface P2pPayloadType {
  id: number
  name: string
  clockrate: number
  channels: number
  parameters?: Record<string, string>
  feedbackTypes?: { type: string; subtype?: string }[]
}

export interface P2pExtension {
  id: number
  uri: string
}

/** One stream one side sends: a microphone, a camera or a screen (a second video). */
export interface MediaContent {
  type: 'audio' | 'video'
  ssrc: string
  ssrcGroups?: { semantics?: string; ssrcs: number[] }[]
  payloadTypes?: P2pPayloadType[]
  rtpExtensions?: P2pExtension[]
}

export interface InitialSetup {
  '@type': 'InitialSetup'
  ufrag: string
  pwd: string
  renomination: boolean
  fingerprints: P2pFingerprint[]
}

export interface NegotiateChannels {
  '@type': 'NegotiateChannels'
  exchangeId: string
  contents: MediaContent[]
}

export interface P2pCandidate {
  sdpString: string
  sdpMid?: string
  sdpMLineIndex?: number
  usernameFragment?: string
}

export interface Candidates {
  '@type': 'Candidates'
  exchangeId?: string
  ufrag?: string
  candidates: P2pCandidate[]
}

export interface MediaState {
  '@type': 'MediaState'
  muted: boolean
  videoState: 'inactive' | 'active' | 'suspended'
  videoRotation: 0 | 90 | 180 | 270
  screencastState: 'inactive' | 'active' | 'suspended'
  lowBattery: boolean
}

export type P2pMessage = InitialSetup | NegotiateChannels | Candidates | MediaState

export interface SdpSection {
  kind: string
  lines: string[]
  mid?: string
}

// --- Reading ---------------------------------------------------------------------------------------------------

export function sectionsOf(sdp: string): SdpSection[] {
  return sdp
    .split(/\r?\nm=/)
    .map((s, i) => (i === 0 ? s : `m=${s}`))
    .map((s) => {
      const lines = s.split(/\r?\n/).filter(Boolean)
      return { kind: lines[0]?.match(/^m=(\S+)/)?.[1] ?? 'session', lines, mid: after(lines, 'a=mid:') }
    })
}

/** The media sections alone. */
export const mediaSectionsOf = (sdp: string): SdpSection[] => sectionsOf(sdp).filter((s) => s.kind !== 'session')

function after(lines: string[], prefix: string): string | undefined {
  return lines.find((l) => l.startsWith(prefix))?.slice(prefix.length)
}

const namesSection = (uri: string): boolean => uri.startsWith('urn:ietf:params:rtp-hdrext:sdes:')

export const bundleOf = (sdp: string): string[] | undefined => after(sdp.split(/\r?\n/), 'a=group:BUNDLE ')?.split(' ').filter(Boolean)

export const directionOf = (s: SdpSection): string | undefined => s.lines.find((l) => /^a=(sendrecv|sendonly|recvonly|inactive)$/.test(l))?.slice(2)

export const portOf = (s: SdpSection): number => Number(s.lines[0]?.split(' ')[1] ?? 0)

export function ssrcsOf(s: SdpSection): number[] {
  const out = new Set<number>()
  for (const l of s.lines) {
    const n = l.match(/^a=ssrc:(\d+)/)?.[1]
    if (n) out.add(Number(n))
  }
  return [...out]
}

/**
 * The header extensions of a section, but for those that name the section or the stream in every packet. Each app
 * numbers the sections itself, so the other's number means nothing here, and a browser throws away a packet that names a
 * section it does not have. What a packet belongs to is told by its source, which the two do agree on.
 */
export function extensionsOf(s: SdpSection): P2pExtension[] {
  return s.lines.flatMap((l) => {
    const m = l.match(/^a=extmap:(\d+)(?:\/\S+)?\s(.+)$/)
    return m && !namesSection(m[2]) ? [{ id: Number(m[1]), uri: m[2] }] : []
  })
}

export function payloadTypesOf(s: SdpSection): P2pPayloadType[] {
  return s.lines.flatMap((l) => {
    const m = l.match(/^a=rtpmap:(\d+)\s([^/]+)\/(\d+)(?:\/(\d+))?/)
    if (!m) return []
    const type: P2pPayloadType = { id: Number(m[1]), name: m[2], clockrate: Number(m[3]), channels: m[4] ? Number(m[4]) : 0 }
    const parameters: Record<string, string> = {}
    for (const item of (after(s.lines, `a=fmtp:${type.id} `) ?? '').split(';')) {
      const [key, ...value] = item.trim().split('=')
      if (key && value.length) parameters[key] = value.join('=')
    }
    if (Object.keys(parameters).length) type.parameters = parameters
    const prefix = `a=rtcp-fb:${type.id} `
    const feedback = s.lines.filter((x) => x.startsWith(prefix)).map((x) => {
      const [kind, subtype] = x.slice(prefix.length).split(' ')
      return { type: kind, subtype: subtype ?? '' }
    })
    if (feedback.length) type.feedbackTypes = feedback
    return [type]
  })
}

/** The sources of a section, in the groups they were given in. */
export function groupsOf(s: SdpSection): { semantics?: string; ssrcs: number[] }[] {
  const groups = s.lines
    .filter((l) => l.startsWith('a=ssrc-group:'))
    .map((l) => {
      const [semantics, ...ssrcs] = l.slice('a=ssrc-group:'.length).split(' ')
      return { semantics, ssrcs: ssrcs.map(Number) }
    })
  return groups.length ? groups : ssrcsOf(s).map((ssrc) => ({ ssrcs: [ssrc] }))
}

/** How this end is reached, as the other app is told it. */
export function setupOf(sdp: string): InitialSetup {
  const sections = sectionsOf(sdp)
  const session = sections.find((s) => s.kind === 'session')?.lines ?? []
  const find = (prefix: string): string | undefined => sections.map((s) => after(s.lines, prefix)).find(Boolean)
  const ufrag = find('a=ice-ufrag:')
  const pwd = find('a=ice-pwd:')
  const fingerprints = new Map<string, P2pFingerprint>()
  for (const s of sections) {
    if (s.kind === 'session') continue
    const [hash, value] = (after(s.lines, 'a=fingerprint:') ?? after(session, 'a=fingerprint:') ?? '').split(' ')
    const setup = after(s.lines, 'a=setup:') ?? after(session, 'a=setup:') ?? 'actpass'
    if (hash && value) fingerprints.set(`${hash}:${value}:${setup}`, { hash, setup, fingerprint: value })
  }
  if (!ufrag || !pwd || !fingerprints.size) throw new Error('the browser made a description of the call with no way to reach it')
  return { '@type': 'InitialSetup', ufrag, pwd, renomination: !!find('a=ice-options:')?.split(' ').includes('renomination'), fingerprints: [...fingerprints.values()] }
}

/** What a section sends (or, given what the other side offered, which of it this end takes). */
export function contentOf(section: SdpSection, type: MediaContent['type'], offered?: MediaContent): MediaContent {
  const groups = groupsOf(section).filter((g): g is { semantics: string; ssrcs: number[] } => !!g.semantics)
  const ssrc = groups[0]?.ssrcs[0] ?? ssrcsOf(section)[0] ?? Number(offered?.ssrc)
  if (!ssrc) throw new Error('the browser made a description of the call with no source in it')
  return {
    type,
    ssrc: offered?.ssrc ?? String(ssrc),
    ssrcGroups: offered ? (offered.ssrcGroups ?? []) : groups,
    payloadTypes: payloadTypesOf(section),
    rtpExtensions: extensionsOf(section)
  }
}

/** The microphone, the camera and the screen, by the order Telegram's apps list them in: the second video is the screen. */
export function ordered(contents: MediaContent[]): { audio?: MediaContent; video?: MediaContent; screen?: MediaContent } {
  const videos = contents.filter((c) => c.type === 'video')
  return { audio: contents.find((c) => c.type === 'audio'), video: videos[0], screen: videos[1] }
}

/** The one video codec used for what they send, and its retransmission: VP8 where there is a choice. */
export function chosenVideo(types: P2pPayloadType[] | undefined, supported: Set<string>): P2pPayloadType[] | undefined {
  const known = (types ?? []).filter((t) => t.name.toUpperCase() !== 'RTX' && supported.has(t.name.toUpperCase()))
  const best = known.find((t) => t.name.toUpperCase() === 'VP8') ?? known[0]
  if (!best) return undefined
  const again = types?.find((t) => t.name.toUpperCase() === 'RTX' && Number(t.parameters?.apt) === best.id)
  return again ? [best, again] : [best]
}

/** Which part of the call an ICE candidate is for: only the first component is used, RTCP being muxed. */
export function usableCandidate(line: string | undefined): string | undefined {
  return line && line.match(/^candidate:\S+ (\d+) /)?.[1] !== '2' ? line : undefined
}

// --- Writing ---------------------------------------------------------------------------------------------------

/** One section of the other end's description. */
export interface Entry {
  mid: string
  video: boolean
  /** Nothing of theirs is in it. */
  removed?: boolean
  /** It is here only for what this end sends. */
  localOnly?: boolean
  direction?: string
  groups: { semantics?: string; ssrcs: number[] }[]
}

export function entryFor(content: MediaContent | undefined, mid: string, video: boolean): Entry {
  if (!content) return { mid, video, removed: true, groups: [] }
  return { mid, video, groups: content.ssrcGroups?.length ? content.ssrcGroups : [{ ssrcs: [Number(content.ssrc)] }] }
}

export interface Described {
  setup: InitialSetup
  answer: boolean
  entries: Entry[]
  dataMid: string
  audioTypes: P2pPayloadType[]
  audioExtensions: P2pExtension[]
  videoTypes: P2pPayloadType[]
  videoExtensions: P2pExtension[]
  /** The sections as they stand (or as offered, for an answer), whose order may not change. */
  order?: SdpSection[]
  /** The mids this end offered in one bundle, for an answer. */
  bundle?: string[]
  /** An answer to this end's offer, for a section that carries what they send already: its sources, which it says again. */
  arriving?: (section: SdpSection) => Entry['groups'] | undefined
}

/** The DTLS role that answers an offered one. */
function answeringRole(order: SdpSection[] | undefined, mid: string | undefined, theirs: string): string {
  const offered = after(order?.find((s) => s.mid === mid)?.lines ?? [], 'a=setup:')
  if (offered === 'active') return 'passive'
  if (offered === 'passive') return 'active'
  return theirs === 'active' || theirs === 'passive' ? theirs : 'passive'
}

/** The other end's description, as an offer or as the answer to this end's. */
export function describe(d: Described): string {
  const out: string[] = []
  const transport = (mid?: string): void => {
    out.push(`a=ice-ufrag:${d.setup.ufrag}`, `a=ice-pwd:${d.setup.pwd}`)
    for (const f of d.setup.fingerprints) {
      out.push(`a=fingerprint:${f.hash} ${f.fingerprint}`, `a=setup:${d.answer ? answeringRole(d.order, mid, f.setup) : f.setup}`)
    }
  }
  const accepted = (s: SdpSection): boolean =>
    !!s.mid && (!d.bundle || d.bundle.includes(s.mid)) && !(portOf(s) === 0 && !s.lines.includes('a=bundle-only'))

  const media = (entry: Entry, reject: boolean, direction?: string): void => {
    const types = entry.video ? d.videoTypes : d.audioTypes
    const off = !!entry.removed && reject
    out.push(`m=${entry.video ? 'video' : 'audio'} ${off ? 0 : 9} UDP/TLS/RTP/SAVPF ${types.map((t) => t.id).join(' ')}`, 'c=IN IP4 0.0.0.0', `a=mid:${entry.mid}`)
    if (off) {
      out.push('a=inactive')
      return
    }
    out.push('b=AS:1300', 'a=rtcp-mux')
    for (const t of types) {
      out.push(`a=rtpmap:${t.id} ${t.name}/${t.clockrate}${t.channels ? `/${t.channels}` : ''}`)
      const parameters = Object.entries(t.parameters ?? {}).map(([k, v]) => `${k}=${v}`)
      if (parameters.length) out.push(`a=fmtp:${t.id} ${parameters.join(';')}`)
      for (const f of t.feedbackTypes ?? []) out.push(`a=rtcp-fb:${t.id} ${f.type}${f.subtype ? ` ${f.subtype}` : ''}`)
    }
    out.push('a=rtcp:1 IN IP4 0.0.0.0')
    if (entry.video) out.push('a=rtcp-rsize')
    for (const e of entry.video ? d.videoExtensions : d.audioExtensions) if (!namesSection(e.uri)) out.push(`a=extmap:${e.id} ${e.uri}`)
    transport(entry.mid)
    if (entry.removed) {
      out.push('a=inactive')
      return
    }
    const way = direction ?? entry.direction ?? (d.answer ? 'recvonly' : 'sendonly')
    out.push(`a=${way}`)
    if (way === 'recvonly') return
    for (const g of entry.groups) {
      if (g.semantics) out.push(`a=ssrc-group:${g.semantics} ${g.ssrcs.join(' ')}`)
      for (const ssrc of g.ssrcs) out.push(`a=ssrc:${ssrc} cname:${entry.mid}`, `a=ssrc:${ssrc} msid:${entry.mid} ${entry.mid}`)
    }
  }
  const data = (mid: string, reject = false): void => {
    out.push(`m=application ${reject ? 0 : 9} UDP/DTLS/SCTP webrtc-datachannel`, 'c=IN IP4 0.0.0.0', `a=mid:${mid}`)
    if (reject) {
      out.push('a=inactive')
      return
    }
    transport(mid)
    out.push('a=ice-options:trickle', 'a=sctp-port:5000', 'a=max-message-size:262144')
  }

  /** How a section that stands already is written, given what they send now. */
  const placed = (s: SdpSection): { entry: Entry; reject: boolean; direction?: string } => {
    const entry = d.entries.find((e) => e.mid === s.mid) ?? entryFor(undefined, s.mid ?? '', s.kind === 'video')
    const way = directionOf(s)
    // They send nothing in it, and this end does (or receives in it): it stays.
    const local = !d.answer && !!entry.removed && portOf(s) !== 0 && (way === 'recvonly' || way === 'sendrecv')
    const remote = d.answer && entry.removed ? d.arriving?.(s) : undefined
    const refused = d.answer && !accepted(s)
    const kept: Entry = { ...entry, groups: remote ?? entry.groups, removed: refused || (!!entry.removed && !local && !remote) }
    return { entry: kept, reject: d.answer && !!kept.removed, direction: remote ? 'sendonly' : entry.localOnly || local ? 'recvonly' : undefined }
  }
  const added = d.entries.filter((e) => !d.order?.some((s) => s.mid === e.mid))
  const bundled = d.order
    ? d.order.flatMap((s) => {
        if (s.kind === 'application') return d.answer && !accepted(s) ? [] : [s.mid ?? d.dataMid]
        const { entry, reject } = placed(s)
        return entry.removed && reject ? [] : [entry.mid]
      })
    : [...d.entries.filter((e) => !e.removed).map((e) => e.mid), d.dataMid]
  if (!d.answer) bundled.push(...added.filter((e) => !e.removed).map((e) => e.mid))

  out.push('v=0', `o=- ${Date.now()} 2 IN IP4 0.0.0.0`, 's=-', 't=0 0', 'a=ice-options:trickle', 'a=msid-semantic:WMS *', `a=group:BUNDLE ${[...new Set(bundled)].join(' ')}`)
  if (d.order?.length) {
    for (const s of d.order) {
      if (s.kind === 'application') data(s.mid ?? d.dataMid, d.answer && !accepted(s))
      else {
        const { entry, reject, direction } = placed(s)
        media(entry, reject, direction)
      }
    }
    for (const e of added) media(e, true, e.localOnly ? 'recvonly' : undefined)
  } else {
    for (const e of d.entries) media(e, true, e.localOnly ? 'recvonly' : undefined)
    data(d.dataMid)
  }
  return `${out.join('\r\n')}\r\n`
}
