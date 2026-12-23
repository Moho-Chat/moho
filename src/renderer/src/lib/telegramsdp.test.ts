import { describe as group, expect, it } from 'vitest'
import { chosenVideo, contentOf, describe, entryFor, extensionsOf, groupsOf, mediaSectionsOf, ordered, payloadTypesOf, setupOf, usableCandidate, type Described, type InitialSetup } from './telegramsdp'

const OFFER = [
  'v=0',
  's=-',
  'a=group:BUNDLE 0 1 2',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111',
  'a=ice-ufrag:abcd',
  'a=ice-pwd:secretpassword',
  'a=ice-options:trickle renomination',
  'a=fingerprint:sha-256 AA:BB',
  'a=setup:actpass',
  'a=mid:0',
  'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level',
  'a=extmap:4 urn:ietf:params:rtp-hdrext:sdes:mid',
  'a=sendrecv',
  'a=rtpmap:111 opus/48000/2',
  'a=rtcp-fb:111 transport-cc',
  'a=fmtp:111 minptime=10;useinbandfec=1',
  'a=ssrc:3000000000 cname:x',
  'm=video 9 UDP/TLS/RTP/SAVPF 96 97 98',
  'a=mid:1',
  'a=setup:actpass',
  'a=fingerprint:sha-256 AA:BB',
  'a=extmap:13 urn:3gpp:video-orientation',
  'a=extmap:10/sendonly urn:ietf:params:rtp-hdrext:sdes:rtp-stream-id',
  'a=sendrecv',
  'a=rtpmap:96 VP8/90000',
  'a=rtcp-fb:96 nack pli',
  'a=rtpmap:97 rtx/90000',
  'a=fmtp:97 apt=96',
  'a=rtpmap:98 VP9/90000',
  'a=ssrc-group:FID 51 52',
  'a=ssrc:51 cname:x',
  'a=ssrc:52 cname:x',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'a=mid:2',
  ''
].join('\r\n')

const theirs: InitialSetup = { '@type': 'InitialSetup', ufrag: 'wxyz', pwd: 'theirpassword', renomination: false, fingerprints: [{ hash: 'sha-256', setup: 'actpass', fingerprint: 'CC:DD' }] }
const [audio, video] = mediaSectionsOf(OFFER)
const described = (over: Partial<Described>): string[] =>
  describe({ setup: theirs, answer: false, entries: [], dataMid: '3', audioTypes: payloadTypesOf(audio), audioExtensions: [], videoTypes: payloadTypesOf(video), videoExtensions: [], ...over }).split(/\r?\n/)
/** The lines of the section with this mid. */
const section = (lines: string[], mid: string): string[] => mediaSectionsOf(lines.join('\r\n')).find((s) => s.mid === mid)?.lines ?? []

group("what the other app is told of this end's description", () => {
  it('says how it is reached, once', () => {
    expect(setupOf(OFFER)).toEqual({ '@type': 'InitialSetup', ufrag: 'abcd', pwd: 'secretpassword', renomination: true, fingerprints: [{ hash: 'sha-256', setup: 'actpass', fingerprint: 'AA:BB' }] })
    expect(() => setupOf('v=0\r\nm=audio 9 X 111')).toThrow()
  })

  it('says each stream with its sources, codecs and extensions', () => {
    expect(contentOf(audio, 'audio')).toEqual({
      type: 'audio',
      ssrc: '3000000000',
      ssrcGroups: [],
      payloadTypes: [{ id: 111, name: 'opus', clockrate: 48000, channels: 2, parameters: { minptime: '10', useinbandfec: '1' }, feedbackTypes: [{ type: 'transport-cc', subtype: '' }] }],
      rtpExtensions: [{ id: 1, uri: 'urn:ietf:params:rtp-hdrext:ssrc-audio-level' }]
    })
    expect(contentOf(video, 'video')).toMatchObject({ ssrc: '51', ssrcGroups: [{ semantics: 'FID', ssrcs: [51, 52] }] })
  })

  it('names the sources that were offered when it answers', () => {
    expect(contentOf(audio, 'audio', { type: 'audio', ssrc: '77', ssrcGroups: [] })).toMatchObject({ ssrc: '77', ssrcGroups: [] })
  })

  it('leaves out the extensions that name a section in every packet: the numbers are each app\u2019s own', () => {
    expect(extensionsOf(video)).toEqual([{ id: 13, uri: 'urn:3gpp:video-orientation' }])
    const lines = described({ entries: [entryFor(contentOf(audio, 'audio'), '0', false)], audioExtensions: [{ id: 4, uri: 'urn:ietf:params:rtp-hdrext:sdes:mid' }] })
    expect(lines.some((l) => l.includes('sdes:mid'))).toBe(false)
  })

  it('takes only the first component of a candidate', () => {
    expect(usableCandidate('candidate:1 1 udp 1 192.0.2.1 5 typ host')).toBeTruthy()
    expect(usableCandidate('candidate:1 2 udp 1 192.0.2.1 5 typ host')).toBeUndefined()
    expect(usableCandidate(undefined)).toBeUndefined()
  })
})

group("the other end's description, made from what their app says", () => {
  it('uses VP8 with its retransmission where it can, and what is known where it cannot', () => {
    const types = payloadTypesOf(video)
    expect(chosenVideo(types, new Set(['VP8', 'VP9', 'RTX']))?.map((t) => t.id)).toEqual([96, 97])
    expect(chosenVideo(types, new Set(['VP9']))?.map((t) => t.id)).toEqual([98])
    expect(chosenVideo(types, new Set(['H264']))).toBeUndefined()
  })

  it('takes the second video for the screen', () => {
    const v = contentOf(video, 'video')
    expect(ordered([v, contentOf(audio, 'audio'), { ...v, ssrc: '60' }])).toMatchObject({ audio: { type: 'audio' }, video: { ssrc: '51' }, screen: { ssrc: '60' } })
  })

  it('offers what they send, sendonly, with the sources and the way to them', () => {
    const lines = described({ entries: [{ ...entryFor(contentOf(audio, 'audio'), '0', false), direction: 'sendrecv' }, entryFor(contentOf(video, 'video'), '51', true)] })
    expect(lines).toContain('a=group:BUNDLE 0 51 3')
    expect(section(lines, '0')).toEqual(expect.arrayContaining(['a=sendrecv', 'a=ssrc:3000000000 cname:0', 'a=ice-ufrag:wxyz', 'a=setup:actpass']))
    expect(section(lines, '51')).toEqual(expect.arrayContaining(['a=sendonly', 'a=ssrc-group:FID 51 52', 'a=rtpmap:96 VP8/90000', 'a=fmtp:97 apt=96']))
    expect(section(lines, '3')).toContain('a=sctp-port:5000')
  })

  it('answers in the order this end offered, refusing what they did not take', () => {
    const order = mediaSectionsOf(OFFER)
    const lines = described({ answer: true, order, bundle: ['0', '1', '2'], entries: [entryFor(contentOf(audio, 'audio'), '0', false)] })
    expect(lines.filter((l) => l.startsWith('a=mid:'))).toEqual(['a=mid:0', 'a=mid:1', 'a=mid:2'])
    expect(section(lines, '0')).toEqual(expect.arrayContaining(['a=recvonly', 'a=setup:passive']))
    expect(section(lines, '1')[0]).toMatch(/^m=video 0 /)
    expect(lines).toContain('a=group:BUNDLE 0 2')
  })

  it('says the sources of what is arriving again in an answer: left out, the browser drops them', () => {
    const order = mediaSectionsOf(OFFER.replace('a=mid:1', 'a=mid:51').replace(/(VP9\/90000)/, '$1').replace(/(a=mid:51[\s\S]*?)a=sendrecv/, '$1a=recvonly'))
    const lines = described({ answer: true, order, entries: [entryFor(contentOf(audio, 'audio'), '0', false)], arriving: (s) => (s.mid === '51' ? groupsOf(video) : undefined) })
    expect(section(lines, '51')).toEqual(expect.arrayContaining(['a=sendonly', 'a=ssrc-group:FID 51 52', 'a=ssrc:52 msid:51 51']))
  })

  it('keeps a section this end sends in when they offer nothing of their own in it', () => {
    const order = mediaSectionsOf(OFFER.replace(/a=sendrecv/g, 'a=recvonly'))
    const lines = described({ order, entries: [entryFor(undefined, '0', false), entryFor(contentOf(video, 'video'), '51', true)] })
    expect(section(lines, '0')).toContain('a=recvonly')
    expect(section(lines, '51')).toContain('a=sendonly')
  })
})
