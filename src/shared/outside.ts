/**
 * What may be handed to the system to open: a web page in the browser, or a letter in the mail program.
 *
 * A link can come from anywhere - a message, a page in a player's frame, an article - and the system would as happily
 * open a file or start another program by its scheme. So this answers with an address rebuilt from what is known to be
 * harmless, or with null.
 */
export function outsideUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol === 'https:' || url.protocol === 'http:') return url.hostname ? url.href : null
  if (url.protocol === 'mailto:') return letter(url)
  return null
}

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * A `mailto:` link with whom it is to, its subject and its words, and nothing else (C8). The rest of what RFC 6068 lets
 * such a link carry is headers, and some mail programs take one of their own for a file to attach.
 */
function letter(url: URL): string | null {
  // An address with one of these in it could be read as the start of the headers being left out, or as another line.
  const to = url.pathname
    .split(',')
    .map((one) => decoded(one).trim())
    .filter((one) => /^[^\s?&#,;:<>"'\\]+@[^\s?&#,;:<>"'\\]+$/.test(one))
  const kept: string[] = []
  for (const name of ['subject', 'body']) {
    // By hand: in a mailto link a plus sign is a plus sign, which URLSearchParams would make a space.
    const found = url.search
      .slice(1)
      .split('&')
      .find((part) => part.split('=', 1)[0].toLowerCase() === name)
    if (found === undefined) continue
    let text = decoded(found.slice(name.length + 1))
    if (name === 'subject') text = text.replace(/[\r\n]+/g, ' ')
    kept.push(`${name}=${encodeURIComponent(text)}`)
  }
  if (to.length === 0 && kept.length === 0) return null
  return `mailto:${to.map((one) => encodeURIComponent(one).replace(/%40/g, '@')).join(',')}${kept.length ? `?${kept.join('&')}` : ''}`
}
