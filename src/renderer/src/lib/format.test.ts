import { describe, expect, it } from 'vitest'
import {
  buildSmilieIndex,
  cheerUrl,
  discordEmojiUrl,
  embedColor,
  emojiPreview,
  escapeHtml,
  extractCodeBlocks,
  extractMedia,
  extractQuoteBlocks,
  formatMessage,
  isForumUpload,
  isGifPage,
  hostnameOf,
  ircFormat,
  normalizeBBCode,
  sneedGreentext,
  sneedSameText,
  sourcePick,
  stoatSameText,
  fluxerSameText,
  stripCodeBlocks,
  stripEmbeddedUrls,
  stripQuoteBlocks,
  thumbnailLinks,
  youtubeId
} from './format'

describe('emoji and emotes', () => {
  it('asks Discord for the animated WebP, whatever the emoji claims', () => {
    expect(discordEmojiUrl('123')).toBe('https://cdn.discordapp.com/emojis/123.webp?size=44&animated=true')
  })

  it('shows a stand-in as the picture it stands for', () => {
    expect(emojiPreview('<:lettyCrazy:1413156421880647762>')).toEqual({
      src: discordEmojiUrl('1413156421880647762'),
      label: ':lettyCrazy:'
    })
    expect(emojiPreview('[emote:39261:catJAM]')?.label).toBe(':catJAM:')
    // A Unicode emoji is its own picture.
    expect(emojiPreview('😂')).toBeNull()
  })

  it('draws Discord custom emoji and Kick emotes inline on their own services', () => {
    const discordHtml = formatMessage('hi <a:dance:42>', { service: 'discord' })
    expect(discordHtml).toContain(`<img src="${discordEmojiUrl('42', 48)}" class="custom-emoji" alt=":dance:">`)
    const kickHtml = formatMessage('and [emote:7:wave]', { service: 'kick' })
    expect(kickHtml).toContain('alt=":wave:"')
    expect(kickHtml).toContain('files.kick.com/emotes/7/fullsize')
  })

  it('ignores every service-specific emoji token on other services or when no service is given (C2)', () => {
    const tokens = [
      '<a:dance:42>',
      '[stoat:emoji:x:file:///home/me/.cache/nobilis/stoat-media/a.png]',
      '[stoat:emoji:x:file:///%/stoat-media/a]',
      '[fluxer:emoji:x:file:///home/me/.cache/nobilis/fluxer-media/a.png]',
      '[mattermost:emoji:x:file:///home/me/.cache/nobilis/mattermost-media/a.png]',
      '[slack:emoji:x:file:///home/me/.cache/nobilis/slack-media/a.png]',
      '[emote:7:wave]',
      '[twitch:emote:25:Kappa]',
      '[twitch:cheer:cheer:100]',
      '[steam:emote:steamhappy]',
      '[steam:sticker:CatSurprise]'
    ]
    for (const token of tokens) {
      expect(formatMessage(token), `omitted service: ${token}`).not.toContain('<img')
      expect(formatMessage(token, { service: 'irc' }), `irc: ${token}`).not.toContain('<img')
      expect(formatMessage(token, { service: 'matrix' }), `matrix: ${token}`).not.toContain('<img')
    }
    // Cross-service check: Stoat token is ignored on Discord and Discord token is ignored on Stoat.
    expect(formatMessage('[stoat:emoji:party:file:///home/me/.cache/nobilis/stoat-media/a.png]', { service: 'discord' })).not.toContain('<img')
    expect(formatMessage('<:wave:42>', { service: 'stoat' })).not.toContain('<img')
  })

  it('replaces the longest Sneedchat shortcode first', () => {
    const index = buildSmilieIndex([
      { aliases: [':lol:'], label: 'lol', url: 'a.png' } as never,
      { aliases: [':lolol:'], label: 'lolol', url: 'b.png' } as never
    ])
    const html = formatMessage('x :lolol: y', { isSneedchat: true, smilies: index })
    expect(html).toContain('src="b.png"')
    expect(html).not.toContain('src="a.png"')
  })
})

describe('IRC formatting codes', () => {
  it('strips them for every protocol that does not use them', () => {
    expect(ircFormat('\u0002bold\u0002 \u000304red\u0003 plain', 'strip')).toBe('bold red plain')
    expect(ircFormat('no codes here', 'strip')).toBe('no codes here')
  })

  it('renders bold and colour, and closes what it opens', () => {
    const html = ircFormat('\u0002b\u000f \u000304,01x\u0003', 'render')
    expect(html).toContain('font-weight:600')
    expect(html).toContain('color:#ff0000')
    expect(html).toContain('background:#000000')
    expect(html.match(/<span/g)?.length).toBe(html.match(/<\/span>/g)?.length)
  })

  it('renders strikethrough and monospace, which this client also sends', () => {
    const html = ircFormat('\u001ewrong\u001e \u0011code\u0011', 'render')
    expect(html).toContain('text-decoration:line-through')
    expect(html).toContain('monospace')
    expect(ircFormat('\u001ea\u001e\u0011b\u0011', 'strip')).toBe('ab')
  })

  it('strips them before formatting even when not rendering them', () => {
    expect(formatMessage('https://ex\u0002ample.com')).toContain('href="https://example.com"')
  })
})

describe('BBCode', () => {
  it('keeps back-to-back picture links apart', () => {
    const body =
      '[url=https://i.x/u/a.webp][img]https://i.x/u/a.webp[/img][/url][url=https://i.x/u/b.webp][img]https://i.x/u/b.webp[/img][/url]\ntext'
    const items = extractMedia(normalizeBBCode(body), {}).map((i) => i.url)
    expect(items).toEqual(['https://i.x/u/a.webp', 'https://i.x/u/b.webp'])
  })

  it('unwraps pictures to bare URLs a link scan can find', () => {
    expect(normalizeBBCode('[img]https://a/x.png[/img][img]https://a/y.png[/img]').split('\n').filter(Boolean)).toEqual([
      'https://a/x.png',
      'https://a/y.png'
    ])
  })

  it('turns quotes, spoilers, code and line breaks into the shared conventions', () => {
    expect(normalizeBBCode('a[br]b')).toBe('a\nb')
    expect(normalizeBBCode('[spoiler]boo[/spoiler]')).toBe('||boo||')
    expect(normalizeBBCode('[quote]one\ntwo[/quote]')).toBe('\n> one\n> two\n')
    expect(normalizeBBCode('[php]x[/php]')).toBe('```x```')
    expect(normalizeBBCode('[code]x[/code]')).toBe('`x`')
  })

  it('pairs a thumbnail with the different page it links to', () => {
    expect(thumbnailLinks('[url=https://host/page][img]https://host/t.jpg[/img][/url]')).toEqual({
      'https://host/t.jpg': 'https://host/page'
    })
    expect(thumbnailLinks('[url=https://host/t.jpg][img]https://host/t.jpg[/img][/url]')).toEqual({})
  })

  it('formats greentext colour and strips tags it does not know', () => {
    const html = formatMessage('[color=#72ff72]>implying[/color] [blink]x[/blink]', { isSneedchat: true })
    expect(html).toContain('<span style="color:#72ff72">&gt;implying</span>')
    expect(html).not.toContain('[blink]')
  })
})

describe('formatMessage', () => {
  it('numbers spoilers in order and reveals by number', () => {
    const html = formatMessage('||one|| ||two||', { revealedSpoilers: { 1: true } })
    expect(html).toContain('<a href="spoiler:0" class="spoiler">one</a>')
    expect(html).toContain('<span class="spoiler revealed">two</span>')
  })

  it('keeps inline code literal and escaped', () => {
    expect(formatMessage('`**not bold** <b>`')).toContain('&lt;b&gt;')
    expect(formatMessage('`**not bold**`')).not.toContain('<b>')
  })

  it('links Discord channel mentions it knows, and says so when it does not', () => {
    const channels = { '55': { bufferId: 'discord:1|g/#general', name: '#general' } }
    expect(formatMessage('see <#55>', { service: 'discord', channels })).toContain(
      `<a href="channel:${encodeURIComponent('discord:1|g/#general')}" class="channel-mention">#general</a>`
    )
    expect(formatMessage('see <#99>', { service: 'discord' })).toContain('#unknown-channel')
    expect(formatMessage('see <#99>', { service: 'irc' })).not.toContain('#unknown-channel')
  })

  it('turns markdown and bare links into markup', () => {
    const html = formatMessage('**b** *i* ~~s~~ https://example.com/x')
    expect(html).toContain('<b>b</b>')
    expect(html).toContain('<i>i</i>')
    expect(html).toContain('<s>s</s>')
    expect(html).toContain('<a href="https://example.com/x">https://example.com/x</a>')
  })

  it('does not italicise snake_case in the middle of a word', () => {
    expect(formatMessage('a snake_case_name here')).not.toContain('<i>')
  })

  it('escapes what it is asked to', () => {
    expect(escapeHtml('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;')
  })
})

describe('third-party text is text (#247)', () => {
  it('shows a typed tag instead of drawing it', () => {
    for (const typed of [
      '<img src="file:///etc/passwd">',
      '<img src=/home/me/.config/nobilis/accounts.toml>',
      '<img src="moho-media://file/?p=/etc/passwd">',
      '<a href="file:///etc/passwd">click</a>',
      '<script>alert(1)</script>'
    ]) {
      const html = formatMessage(typed)
      expect(html, typed).not.toMatch(/<(img|a|script)\b/)
      expect(html, typed).toContain('&lt;')
    }
  })

  it('does not link or embed a file:// URL from a message', () => {
    expect(formatMessage('see file:///etc/passwd')).not.toContain('<a')
    expect(extractMedia('file:///home/me/x.png file:///etc/passwd.jpg')).toEqual([])
  })

  it('keeps a URL inside its own attribute', () => {
    const html = formatMessage('https://x.com/"onmouseover=alert(1)')
    expect(html).not.toContain('"onmouseover')
  })

  it('still draws what it built itself', () => {
    expect(formatMessage('<:ok:1>', { service: 'discord' })).toContain('<img src="https://cdn.discordapp.com/emojis/1.webp')
    expect(formatMessage('<#5>', { channels: { '5': { bufferId: 'b', name: 'c' } } })).toContain('class="channel-mention"')
    expect(formatMessage('a & b < c')).toBe('a &amp; b &lt; c')
  })
})

describe('media in a message', () => {
  it('finds YouTube in every form a link arrives in', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube.com/live/dQw4w9WgXcQ',
      'https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch?t=30&list=PLx&v=dQw4w9WgXcQ&index=2',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=x',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      'https://youtube.com/watch/dQw4w9WgXcQ'
    ]) {
      expect(youtubeId(url), url).toBe('dQw4w9WgXcQ')
    }
    expect(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull()
  })

  it('takes only an address whose host is YouTube\'s (#372 C10)', () => {
    for (const url of [
      'https://grabber.example/youtube.com/watch?v=dQw4w9WgXcQ',
      'https://evilyoutube.com/watch?v=dQw4w9WgXcQ',
      'https://notyoutu.be/dQw4w9WgXcQ',
      'https://youtube.com.grabber.example/youtu.be/dQw4w9WgXcQ',
      'https://grabber.example/?u=https://youtu.be/dQw4w9WgXcQ',
      'https://youtube.com@grabber.example/watch?v=dQw4w9WgXcQ',
      'https://user@youtube.com/watch?v=dQw4w9WgXcQ',
      'https://grabber.example\\@youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com:8443/watch?v=dQw4w9WgXcQ',
      'https://youtube.com./watch?v=dQw4w9WgXcQ',
      'https://youtu.be.grabber.example/dQw4w9WgXcQ',
      'ftp://youtube.com/watch?v=dQw4w9WgXcQ'
    ]) {
      expect(youtubeId(url), url).toBeNull()
    }
    expect(youtubeId('https://m.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ')
  })

  it('classifies pictures, video and YouTube, once each', () => {
    const items = extractMedia(
      'https://a.com/x.png?w=1 https://a.com/v.webm https://youtu.be/dQw4w9WgXcQ https://www.youtube.com/watch?v=dQw4w9WgXcQ https://a.com/x.png?w=1.'
    )
    expect(items.map((i) => i.kind)).toEqual(['image', 'video', 'youtube'])
  })

  it('asks for a sniff only for links it cannot classify, and only when allowed', () => {
    const asked: string[] = []
    extractMedia('https://a.com/page', { contentSniffing: true, onNeedSniff: (u) => asked.push(u) })
    extractMedia('https://a.com/other', { onNeedSniff: (u) => asked.push(u) })
    expect(asked).toEqual(['https://a.com/page'])
  })

  it('gives a thumbnail the full-size copy it was linked to', () => {
    const items = extractMedia('https://h/t.jpg', { thumbnails: { 'https://h/t.jpg': 'https://h/full.jpg' } })
    expect(items).toEqual([{ url: 'https://h/t.jpg', kind: 'image', full: 'https://h/full.jpg' }])
  })

  it('takes embedded links out of the text, YouTube by video rather than by URL', () => {
    const text = 'look https://youtu.be/dQw4w9WgXcQ\nand https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    const items = extractMedia(text)
    expect(stripEmbeddedUrls(text, items)).toBe('look\nand')
  })

  it('reads a hostname without its port, in lower case', () => {
    expect(hostnameOf('https://I.DDOS.LGBT:8443/x')).toBe('i.ddos.lgbt')
    expect(hostnameOf('not a url')).toBe('')
  })
})

describe('blocks', () => {
  it('pulls fenced code out, language line and all', () => {
    const text = 'before\n```rust\nfn main() {}\n```\nafter'
    expect(extractCodeBlocks(text)).toEqual(['fn main() {}'])
    expect(stripCodeBlocks(text)).toBe('before\n\nafter')
  })

  it('groups consecutive quote lines into one quote', () => {
    const text = '> a\n> b\nmiddle\n> c'
    expect(extractQuoteBlocks(text)).toEqual(['a\nb', 'c'])
    expect(stripQuoteBlocks(text)).toBe('middle')
  })

  it('writes Discord embed colours as hex', () => {
    expect(embedColor(0x5865f2)).toBe('#5865f2')
    expect(embedColor(255)).toBe('#0000ff')
    expect(embedColor(undefined)).toBeUndefined()
  })
})

describe('links to the pages GIFs are shared from', () => {
  it('knows Tenor, Giphy and Klipy pages when it sees one', () => {
    for (const url of [
      'https://tenor.com/view/cat-gif-22954713',
      'https://tenor.com/de/view/cat-gif-22954713',
      'https://giphy.com/gifs/cat-Z7wFi5b2VEAr6',
      'https://giphy.com/embed/Z7wFi5b2VEAr6',
      'https://klipy.com/gifs/friends-joey-53',
      'https://klipy.com/clips/angry-8'
    ]) {
      expect(isGifPage(url), url).toBe(true)
    }
    expect(isGifPage('https://tenor.com/')).toBe(false)
    expect(isGifPage('https://example.com/view/cat')).toBe(false)
  })

  it('does not ask a page what it is, which is a request to a third party for nothing', () => {
    const asked: string[] = []
    const media = extractMedia('look https://tenor.com/view/cat-gif-1 and https://klipy.com/gifs/x-1', {
      contentSniffing: true,
      onNeedSniff: (url) => asked.push(url)
    })
    expect(media).toEqual([])
    expect(asked).toEqual([])
  })

  it('still draws a direct file from those hosts, like any other', () => {
    const media = extractMedia('https://media.tenor.com/abc/cat.mp4 https://media.giphy.com/media/Z7wFi5b2VEAr6/giphy.gif', {})
    expect(media.map((m) => m.kind)).toEqual(['video', 'image'])
  })
})

describe('the forum\'s own files', () => {
  const picture = 'https://uploads.kiwifarms.st/data/attachments/9671/9671535-a2e5ae0d55aadd338162770b3fa79f97-alt.avif?hash=-d_TarFo41'

  it('are known by where they are', () => {
    expect(isForumUpload(picture)).toBe(true)
    expect(isForumUpload('https://kiwifarms.st/data/video/9667/9667943-abc.mp4?hash=x')).toBe(true)
    expect(isForumUpload('https://kiwifarms.st/threads/a-thread.123/')).toBe(false)
    expect(isForumUpload('https://example.com/data/attachments/1/2-a.avif')).toBe(false)
  })

  it('are not loaded by the window, which would ask for them from the reader\'s own address', () => {
    expect(extractMedia(`[img]${picture}[/img]`, {})).toEqual([])
    expect(extractMedia(`look ${picture}`, { contentSniffing: true, onNeedSniff: () => { throw new Error('asked') } })).toEqual([])
  })

  it('leave other pictures and an AVIF anywhere else as they were', () => {
    expect(extractMedia('https://i.ibb.co/JRkN8BFv/photo.avif', {}).map((m) => m.kind)).toEqual(['image'])
  })
})

describe("Twitch's emotes and cheers in a message", () => {
  it("draws Twitch's own, still and moving, and reads a stored third-party emote as its word", () => {
    const html = formatMessage('[twitch:emote:25:Kappa] [twitch:aemote:emotesv2_abc:Dance] [twitch:bttv:a1:OMEGALUL] [twitch:7tv:01AB:GAMBA]', { service: 'twitch' })
    expect(html).toContain('emoticons/v2/25/default/dark/2.0')
    expect(html).toContain('emoticons/v2/emotesv2_abc/animated/dark/2.0')
    expect(html).toContain('OMEGALUL GAMBA')
    expect(html).not.toContain('cdn.7tv.app')
    expect(html).not.toContain('[twitch:')
    expect(html).toContain('alt="Kappa"')
  })

  it('draws a cheer as its picture and its amount, at the tier the amount reaches', () => {
    const html = formatMessage('[twitch:cheer:cheer:250] [twitch:cheer:kappa:5]', { service: 'twitch' })
    expect(html).toContain('actions/cheer/dark/animated/100/2.gif')
    expect(html).toContain('actions/kappa/dark/animated/1/2.gif')
    expect(html).toContain('<span class="cheer-amount">250</span>')
    expect(cheerUrl('Cheer', 10000)).toContain('/cheer/dark/animated/10000/')
    expect(cheerUrl('cheer', 999)).toContain('/animated/100/')
  })

  it('shows what the composer would put for one, and nothing for what is not a token', () => {
    expect(emojiPreview('[twitch:emote:25:Kappa]')?.label).toBe('Kappa')
    expect(emojiPreview('[twitch:7tv:01AB:GAMBA]')).toBeNull()
    expect(emojiPreview('[twitch:nonsense:1:x]')).toBeNull()
    // An id with a slash in it is not an id, and cannot build another address.
    expect(formatMessage('[twitch:emote:../x:y]', { service: 'twitch' })).not.toContain('emoticons/v2/..')
  })
})

describe("Sneedchat's greentext", () => {
  it('is a line that starts with ">", in 4chan\'s green, on that line only', () => {
    const html = formatMessage('plain\n>be me\nstill plain', { isSneedchat: true })
    expect(html).toBe('plain<br><span class="greentext">&gt;be me</span><br>still plain')
    // Anywhere else it is just a character.
    expect(formatMessage('>not green')).not.toContain('greentext')
  })

  it("is the same thing whether the site wrapped it in its own colour or not, and its echo matches what was sent", () => {
    expect(sneedGreentext('[color=#72ff72]>archlinuxwoman')).toBe('>archlinuxwoman')
    expect(sneedGreentext('[color=#72ff72]>a\nb')).toBe('>a\nb')
    expect(sneedGreentext('[color=#72ff72]>wrapped[/color]')).toBe('>wrapped')
    expect(sneedGreentext('[color=#ff0000]red stays')).toBe('[color=#ff0000]red stays')
    expect(sneedSameText('>archlinuxwoman', '[color=#72ff72]>archlinuxwoman')).toBe(true)
    expect(sneedSameText('hello', '[color=#72ff72]>hello')).toBe(false)
  })
})

describe('markdown escapes', () => {
  const on = { markdownEscapes: true }
  it('drops the backslash of an escaped mark, and keeps the mark as text', () => {
    expect(formatMessage('The Austin Police \\(APD\\) is aware\\. Call 911\\.', on)).toBe('The Austin Police (APD) is aware. Call 911.')
    expect(formatMessage('a \\* b \\* c', on)).toBe('a * b * c')
    expect(formatMessage('one \\\\ backslash', on)).toBe('one \\ backslash')
    expect(formatMessage('Q \\& A', on)).toBe('Q &amp; A')
  })
  it('keeps an escaped asterisk from starting bold', () => {
    expect(formatMessage('\\*not bold\\*', on)).toBe('*not bold*')
  })
  it('leaves backslashes alone where nobody asked', () => {
    expect(formatMessage('a regex \\d+\\.\\d', {})).toBe('a regex \\d+\\.\\d')
  })
  it('leaves a backslash before a letter alone even when asked', () => {
    expect(formatMessage('C:\\Users\\me', on)).toBe('C:\\Users\\me')
  })
})

describe('what a picker section sends back', () => {
  it("is Discord's own token for a custom emoji, never the bare number that names it", () => {
    expect(sourcePick('discord', { id: '1413156421880647762', name: 'lettyCrazy' })).toBe('<:lettyCrazy:1413156421880647762>')
    expect(sourcePick('discord', { id: '99', name: 'dance', animated: true })).toBe('<a:dance:99>')
  })
  it('leaves the other services as they were', () => {
    expect(sourcePick('sneedchat', { id: ':lol:' })).toBe(':lol:')
    expect(sourcePick('steam', { id: 'steam:steambored' })).toBe('[steam:emote:steambored]')
  })
})

describe('Fluxer text', () => {
  it('a custom emoji sent by id or typed by name is the picture token logged', () => {
    const logged = 'yay [fluxer:emoji:party:file:///home/me/.cache/nobilis/fluxer-media/abc.webp]'
    expect(fluxerSameText('yay <:party:1501320000000000000>', logged)).toBe(true)
    expect(fluxerSameText('yay :party:', logged)).toBe(true)
    expect(fluxerSameText('yay :other:', logged)).toBe(false)
  })

  it('a Fluxer custom emoji is picked in the form Fluxer parses', () => {
    expect(sourcePick('fluxer', { id: '1501320000000000000', name: 'party' })).toBe('<:party:1501320000000000000>')
  })
})

describe('Stoat text', () => {
  it('a spoiler typed with !! is the one logged with ||', () => {
    expect(stoatSameText('the !!end!! is near', 'the ||end|| is near')).toBe(true)
    expect(stoatSameText('plain', 'plain  ')).toBe(true)
    expect(stoatSameText('one', 'two')).toBe(false)
  })

  it('a custom emoji typed by name is the picture token logged', () => {
    expect(stoatSameText('yay :party:', 'yay [stoat:emoji:party:file:///home/me/.cache/nobilis/stoat-media/abc.png]')).toBe(true)
    expect(stoatSameText('yay :other:', 'yay [stoat:emoji:party:file:///home/me/.cache/nobilis/stoat-media/abc.png]')).toBe(false)
  })

  it('draws a custom emoji from the daemon’s own cache folder and from nowhere else', () => {
    const own = formatMessage('hi [stoat:emoji:party:file:///home/me/.cache/nobilis/stoat-media/abc.png]', { service: 'stoat' })
    expect(own).toContain('<img src="file:///home/me/.cache/nobilis/stoat-media/abc.png" class="custom-emoji" alt=":party:">')
    const forged = formatMessage('hi [stoat:emoji:x:file:///etc/passwd]', { service: 'stoat' })
    expect(forged).not.toContain('<img')
  })

  it('draws a custom emoji from a Windows cache path too', () => {
    const own = formatMessage('hi [stoat:emoji:party:file://C:\\Users\\me\\AppData\\Local\\nobilis\\stoat-media\\abc.png]', { service: 'stoat' })
    expect(own).toContain('class="custom-emoji"')
    expect(own).not.toContain('[stoat:emoji')
  })

  // #345: a network path in an emoji token would be fetched over SMB on Windows and leak the NetNTLM hash.
  it.each([
    ['stoat', 'hi [stoat:emoji:x:file://\\\\evil\\share\\stoat-media\\a.png]'],
    ['fluxer', 'hi [fluxer:emoji:x:file:////evil/share/fluxer-media/a.png]'],
    ['stoat', 'hi [stoat:emoji:x:file:///\\evil\\share\\stoat-media\\a.png]'],
    ['mattermost', 'hi [mattermost:emoji:x:file://\\\\evil\\share\\mattermost-media\\a.png]'],
    ['mattermost', 'hi [mattermost:emoji:x:file:////evil/share/mattermost-media/a.png]']
  ])('draws no emoji from a network share: %s', (service, text) => {
    expect(formatMessage(text, { service })).not.toContain('<img')
  })

  it('still draws Mattermost and Fluxer emoji from a local cache', () => {
    expect(formatMessage('hi [mattermost:emoji:smile:file:///home/me/.cache/nobilis/mattermost-media/a.png]', { service: 'mattermost' })).toContain('class="custom-emoji"')
    expect(formatMessage('hi [fluxer:emoji:smile:file://C:\\Users\\me\\AppData\\Local\\nobilis\\fluxer-media\\a.png]', { service: 'fluxer' })).toContain('class="custom-emoji"')
  })

  it('is picked by name between colons', () => {
    expect(sourcePick('stoat', { id: '01ABC', name: 'party' })).toBe(':party:')
  })
})

import { xmppStyle } from './format'
describe('XEP-0393 styling', () => {
  it('draws the four marks where they open and close a word', () => {
    expect(xmppStyle('a *bold* and _slanted_ and ~gone~ word')).toBe('a <b>bold</b> and <i>slanted</i> and <s>gone</s> word')
    expect(xmppStyle('*bold at the start*, and (_in brackets_).')).toBe('<b>bold at the start</b>, and (<i>in brackets</i>).')
  })
  it('leaves what is only shaped like it', () => {
    expect(xmppStyle('2*3*4 and snake_case_name and a * b * c')).toBe('2*3*4 and snake_case_name and a * b * c')
    expect(xmppStyle('** empty **')).toBe('** empty **')
    expect(xmppStyle('* spaced *')).toBe('* spaced *')
  })
})
