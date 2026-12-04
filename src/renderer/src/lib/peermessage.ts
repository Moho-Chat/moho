/**
 * A reaction in a Slack huddle, as Slack's apps say one to each other: a small protobuf on the call's data channel
 * (`PeerMessage`: field 1 the reaction - its emoji's name and kind - and field 4 the attendee it is from). Everything else
 * they say there (drawing, backgrounds, songs) is passed over.
 */
const STANDARD = 2

function bytesField(field: number, value: Uint8Array): number[] {
  const out = [(field << 3) | 2]
  let n = value.length
  while (n > 127) {
    out.push((n & 127) | 128)
    n >>>= 7
  }
  return [...out, n, ...value]
}

export function encodeReaction(emoji: string, attendeeId: string): Uint8Array {
  const utf8 = new TextEncoder()
  const reaction = Uint8Array.from([...bytesField(1, utf8.encode(emoji)), (2 << 3) | 0, STANDARD])
  return Uint8Array.from([...bytesField(1, reaction), ...bytesField(4, utf8.encode(attendeeId))])
}

/** The fields of a message that hold bytes; nothing where it is not one. */
function fields(data: Uint8Array): Map<number, Uint8Array> | null {
  const out = new Map<number, Uint8Array>()
  let at = 0
  const varint = (): number => {
    let n = 0
    for (let shift = 0; shift < 64; shift += 7) {
      if (at >= data.length) throw new Error('cut short')
      const b = data[at++]
      n += (b & 127) * 2 ** shift
      if (b < 128) return n
    }
    throw new Error('too long')
  }
  try {
    while (at < data.length) {
      const tag = varint()
      const kind = tag & 7
      if (kind === 0) varint()
      else if (kind === 1) at += 8
      else if (kind === 5) at += 4
      else if (kind === 2) {
        const length = varint()
        if (at + length > data.length) return null
        out.set(tag >>> 3, data.subarray(at, at + length))
        at += length
      } else return null
    }
  } catch {
    return null
  }
  return out
}

/** The name of the emoji somebody reacted with; nothing for anything else said there. */
export function decodeReaction(data: Uint8Array): string | null {
  const reaction = fields(data)?.get(1)
  const emoji = reaction && fields(reaction)?.get(1)
  const name = emoji ? new TextDecoder().decode(emoji).replace(/^:|:$/g, '') : ''
  // A picture's address is another kind of reaction, and is not fetched for being sent here.
  return name && name.length <= 100 && !name.includes('/') ? name : null
}
