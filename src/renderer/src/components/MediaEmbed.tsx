import { PLAYER_SANDBOX } from '../lib/player'
import { useContext, useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { Lightbox, type LightboxSource } from './Lightbox'
import { registerMedia } from '../lib/gallery'
import { VideoPlayer } from './VideoPlayer'
import { VoiceMessage } from './VoiceMessage'
import { LottieSticker, lottieStickerId } from './LottieSticker'
import { fullImageFor, knownFullImage } from '../lib/fullimage'
import { RouteAccount, useMediaUrl, useStrictRoute } from '../lib/route'
import { classes, humanSize } from '../lib/util'
import { mediaKey } from '../lib/mediaSpoiler'
import { useIdSetPref, useStore } from '../state/hooks'
import type { MediaItem } from '../lib/format'
import type { Attachment } from '../../../shared/wire'

/**
 * Inline preview for one piece of media, from either of two sources:
 *
 * - an Attachment, described by nobilis (a real file someone attached), or
 * - a MediaItem, detected by unfurling a URL someone typed into a message.
 *
 * The two differ in how much is known. An attachment arrives with a mimetype,
 * a filename and usually intrinsic dimensions, so its box can be reserved
 * before any bytes load and the message list doesn't reflow underneath the
 * reader. An unfurled link is a guess from the URL alone, so it can only be
 * laid out once the image reports its own size.
 */
interface Props {
  item?: MediaItem
  attachment?: Attachment
  autoplay: boolean
  loop: boolean
  /** Only needed for the expired-Discord-link fallback. */
  bufferId?: string
  messageId?: string
  /** Shown in the expanded view's header, so it stays attributable. */
  from?: string
  onOpenInDiscord?: (bufferId: string, messageId: string) => void
  /** Re-signs this message's links by asking Discord for it again. */
  onRefresh?: (bufferId: string, messageId: string) => Promise<void>
  /**
   * Says, without waiting, that this message's links have lapsed. Batched by
   * the caller with every other picture on screen that says the same.
   */
  onStale?: (bufferId: string, messageId: string) => void
  /**
   * One cell of a grid, where several pictures arrived in one message: it
   * fills the cell and crops to it rather than keeping its own shape.
   */
  tile?: boolean
  /** Present when the message this is in can be edited by this person: the video's pencil. */
  onEdit?: () => void
}

/** What Discord puts at the front of a file name to hide it behind a spoiler. */
const SPOILER_PREFIX = 'SPOILER_'

/**
 * Every cdn.discordapp.com / media.discordapp.net link Discord hands out is
 * signed with an ex=/is=/hm= query string that lapses roughly 24h after issue.
 * nobilis re-signs one by asking Discord for the message again, so an expired
 * link is a reload rather than a dead end.
 */
function isDiscordAttachment(url: string): boolean {
  return /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//i.test(url)
}

/**
 * `ex=` is the link's expiry as a hex unix timestamp. Reading it means a stale
 * link is known before it is requested - which matters once a cached preview
 * exists, because then the image never fails to load and nothing would
 * otherwise reveal that the original is gone.
 */
function linkExpired(url: string): boolean {
  const ex = /[?&]ex=([0-9a-f]+)/i.exec(url)?.[1]
  if (!ex) return false
  return Date.now() / 1000 >= parseInt(ex, 16)
}


/**
 * The shape an unmeasured picture is given to sit in.
 *
 * Four by three, because it has to be something and something wrong in the
 * ordinary direction is less jarring than a tall box round a wide photograph.
 * It is a starting size rather than a final one - see `measured` below - so
 * being wrong costs one small adjustment rather than a permanent letterbox.
 */
const UNKNOWN_RATIO = '4 / 3'

export function MediaEmbed({
  item,
  attachment,
  autoplay,
  loop,
  bufferId,
  messageId,
  from,
  onOpenInDiscord,
  onRefresh,
  onStale,
  tile,
  onEdit
}: Props): JSX.Element | null {
  // Through the account's route when it is strictly routed (#257).
  const media = useMediaUrl()
  const account = useContext(RouteAccount)
  const [failed, setFailed] = useState(false)
  /**
   * The locally cached preview is gone, so fall back to the original.
   *
   * This is routine rather than exceptional: the daemon caps its thumbnail
   * cache and sweeps the oldest files, while the stored message goes on naming
   * the file that was swept. Treating that as a broken attachment reports a
   * perfectly good link as expired and shows a broken image in place of a
   * picture that could be fetched.
   */
  const [previewGone, setPreviewGone] = useState(false)
  /** What the picture turned out to be, once it had loaded enough to say. */
  const [seen, setSeen] = useState<{ width: number; height: number } | null>(null)
  const [playing, setPlaying] = useState(false)
  // Hidden until it is clicked, as Discord does with a file sent as a spoiler.
  //
  // Or hidden here, by the person looking: somebody posted something they would rather not see. That is kept on this
  // computer per picture, and is not the sender's spoiler: it can be taken off again.
  const key = mediaKey(messageId, attachment?.filename ?? item?.url ?? attachment?.url)
  const [, toggleLocal, isLocal] = useIdSetPref('localSpoilers')
  const local = !!key && isLocal(key)
  const spoiler = !!attachment?.filename?.startsWith(SPOILER_PREFIX) || !!item?.spoiler || local
  const [revealed, setRevealed] = useState(false)
  // Hidden here means hidden now, even if it was open a moment ago.
  useEffect(() => {
    if (local) setRevealed(false)
  }, [local])
  /**
   * On the corner of a picture that is showing, while it is pointed at: cover it again - a spoiler of the sender's that
   * was opened, or one made here. For a picture the sender did not hide it is the way to hide it, and it is kept.
   */
  const spoilerButton =
    key && !spoiler ? (
      <button
        type="button"
        className="media-spoiler-button"
        title="Spoiler media (local): hide it here"
        aria-label="Spoiler media (local)"
        onClick={(e) => {
          e.stopPropagation()
          toggleLocal(key)
        }}
      >
        <Icon name="visibility_off" size={16} />
      </button>
    ) : spoiler && revealed ? (
      <button
        type="button"
        className="media-spoiler-button"
        title="Cover it again"
        aria-label="Cover it again"
        onClick={(e) => {
          e.stopPropagation()
          setRevealed(false)
        }}
      >
        <Icon name="visibility_off" size={16} />
      </button>
    ) : null
  const hidden = spoiler && !revealed
  // What it is called, less the marker: that is not part of the name.
  const shownName = spoiler ? attachment?.filename?.slice(SPOILER_PREFIX.length) : attachment?.filename
  const [expanded, setExpanded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState('')
  /**
   * The full-size picture behind a thumbnail, once the page holding it has
   * been asked.
   *
   * Starts at whatever is already known, so the second time somebody opens a
   * picture from a host they have opened one from before, it opens large
   * immediately.
   */
  const [fromPage, setFromPage] = useState<string | null>(() =>
    item?.page ? knownFullImage(item.page) : null
  )

  // An attachment knows its own kind; an unfurled link only has a guess.
  const kind = attachment?.kind ?? item?.kind ?? 'file'
  // Local cache first: for Sneedchat and Matrix the remote URL is unreachable
  // from here (Tor, or an access token we don't hold), so the path nobilis
  // fetched is the only way to show anything. Discord supplies no path and
  // its CDN URL loads directly.
  const fullSrc = attachment ? attachment.path || attachment.url || '' : item?.url || ''
  // A server-generated thumbnail is enough for a preview and much cheaper -
  // until it has been swept, after which the original is all there is.
  const previewSrc = (!previewGone && attachment?.thumbnailPath) || fullSrc
  /**
   * What the viewer shows, which is not always what the log shows.
   *
   * A forum post that wraps a thumbnail in a link to the bigger copy is
   * naming two pictures, and the small one is only the right answer for the
   * row. Opening it used to hand the viewer the thumbnail - a postage stamp
   * shown full-window, which reads as the viewer being broken.
   */
  const expandedSrc = item?.full || fromPage || fullSrc
  // And where the link went, for opening outside the app: the page an image
  // host wraps its thumbnail in is the page a person means to land on.
  const openTarget = attachment?.url || item?.full || item?.page || fullSrc

  const open = (): void => void window.moho.openExternal(openTarget)

  const store = useStore()
  // A file the daemon keeps for this message (a document, an archive...) is saved, not opened: openExternal takes only
  // web links, so a click on one did nothing at all. Fetched first if it is not on disk yet - never downloaded, or let
  // go by the cache.
  const cachedFile = attachment?.path?.startsWith('file:') ? attachment.path : undefined
  const save = async (): Promise<void> => {
    if (!cachedFile) return
    const name = attachment?.filename || 'attachment'
    let outcome = await window.moho.saveAttachment(cachedFile, name)
    if (outcome === 'missing') {
      const fetched = await window.moho
        .rpc<{ path: string }>('restoreMedia', { path: cachedFile, bufferId, messageId })
        .catch((e: Error) => {
          store.toast('error', `Couldn't fetch ${name}: ${e.message}`)
          return null
        })
      if (!fetched) return
      outcome = await window.moho.saveAttachment(fetched.path, name)
    }
    if (outcome === 'saved') store.toast('success', `Saved ${name}`)
    else if (outcome === 'missing' || outcome === 'refused') store.toast('error', `Couldn't save ${name}`)
  }

  /** What the viewer shows for this one: also what it shows when stepped to from another. */
  const viewerSource = (): LightboxSource =>
    kind === 'video'
      ? { kind: 'video', src: media(fullSrc), externalUrl: openTarget, filename: shownName, loop, from }
      : {
          kind: 'image',
          src: media(expandedSrc),
          externalUrl: openTarget,
          filename: shownName,
          width: attachment?.width,
          height: attachment?.height,
          from
        }
  // Part of the conversation's gallery for as long as it is on screen, so the
  // arrows in the viewer reach it from its neighbours.
  const wrapRef = useRef<HTMLSpanElement>(null)
  const viewerRef = useRef(viewerSource)
  viewerRef.current = viewerSource
  useEffect(() => {
    const el = wrapRef.current
    // Pictures only: a video goes full screen by itself and is not stepped to from the viewer.
    if (!el || kind !== 'image') return
    return registerMedia(el, () => viewerRef.current())
  }, [kind])

  /**
   * The size the picture is going to be, decided before it arrives.
   *
   * Where the service told us - Discord and Matrix both send dimensions with
   * an attachment - this is exact. Where it did not, which is every link a
   * message merely contains, the box was previously nothing at all: a row of
   * no height that became three hundred pixels the moment the image decoded,
   * shoving everything below it. On a channel where most messages are
   * pictures that is not an occasional jolt, it is the reading experience.
   *
   * So an unmeasured picture gets a placeholder shape to sit in until it can
   * be measured, and measures itself on load - one change, at a size the list
   * has already made room for, instead of one from nothing.
   */
  const measured = seen ?? (attachment?.width && attachment?.height
    ? { width: attachment.width, height: attachment.height }
    : null)
  const ratio = tile ? {} : { aspectRatio: measured ? `${measured.width} / ${measured.height}` : UNKNOWN_RATIO }
  /** The cover over a hidden picture: the click that takes it away is not a click on the picture. */
  const cover = hidden ? (
    <span className="spoiler-cover" title="Click to reveal" role="button" aria-label="Reveal the spoiler">
      <span className="spoiler-pill">SPOILER</span>
    </span>
  ) : null
  const reveal = hidden
    ? {
        onClickCapture: (e: React.MouseEvent): void => {
          e.stopPropagation()
          e.preventDefault()
          setRevealed(true)
        }
      }
    : {}

  const canRefresh = !!(isDiscordAttachment(openTarget) && bufferId && messageId && onRefresh)
  const lapsed = canRefresh && linkExpired(openTarget)

  // A lapsed link on screen asks for a fresh one by itself. The daemon
  // re-signs each page as it is read, but a window left open outlives the
  // links in it, and a sweep stops after a few pages - so without this the
  // repair waited for somebody to click. The fresh link arrives as a new
  // attachment, which remounts this embed.
  useEffect(() => {
    if (lapsed) onStale?.(bufferId!, messageId!)
    // Asked once per link, not once per render: the callback is a new
    // function every time the row draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lapsed, fullSrc])

  const refresh = (): void => {
    if (!canRefresh) return
    setRefreshing(true)
    setRefreshError('')
    void onRefresh(bufferId!, messageId!)
      .then(() => {
        // The daemon broadcasts the re-signed attachment, which arrives as a
        // prop; clearing the failure lets the new link be attempted.
        setFailed(false)
      })
      .catch((e: Error) => setRefreshError(e.message))
      .finally(() => setRefreshing(false))
  }

  // A Discord Lottie sticker. Not a link that can lapse - a sticker id names
  // one animation for good - so none of the re-signing below applies.
  const lottieId = kind === 'lottie' ? lottieStickerId(attachment?.url) : null
  if (lottieId && bufferId) {
    return (
      <div className="media-embed sticker">
        <LottieSticker
          accountId={bufferId.split('|')[0]}
          stickerId={lottieId}
          size={160}
          play={autoplay ? 'always' : 'hover'}
          label={attachment?.filename?.replace(/\.json$/, '') || 'sticker'}
        />
      </div>
    )
  }

  // A file the service is still converting. Its place is held at the size it
  // will be - a video is the whole player, as on the site - so the row does not
  // jump when it arrives, and it says what is happening.
  if (attachment?.processing) {
    const width = attachment.width ?? 560
    const height = attachment.height ?? 315
    return (
      <span
        className={classes('media-embed-wrap', 'media-processing', tile && 'tile')}
        style={tile ? undefined : { aspectRatio: `${width} / ${height}`, maxWidth: width }}
        role="status"
      >
        <span className="media-processing-label">
          <svg className="upload-ring" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <circle className="upload-ring-track" cx="8" cy="8" r="6" fill="none" />
            <circle className="upload-ring-arc" cx="8" cy="8" r="6" fill="none" />
          </svg>
          <span className="ellipsis">Processing: {attachment.filename || 'file'}</span>
        </span>
      </span>
    )
  }

  if (failed || !fullSrc) {
    // A cached preview outlives the signed link, so an expired attachment
    // still has something to show - click it to fetch the original again
    // rather than being told it is gone.
    const preview = previewGone ? '' : attachment?.thumbnailPath
    if (preview && canRefresh) {
      return (
        <button
          type="button"
          className="media-embed expired"
          style={ratio}
          title={refreshError || 'Link expired — click to reload from Discord'}
          onClick={refresh}
        >
          <img src={media(preview)} alt={attachment?.filename || ''} loading="lazy" />
          <span className="expired-overlay small">
            <Icon name={refreshing ? 'hourglass_empty' : 'refresh'} size={18} />
            {refreshing ? 'Reloading…' : refreshError || 'Click to reload'}
          </span>
        </button>
      )
    }
    return (
      <div className="media-embed failed small muted">
        <Icon name="broken_image" size={16} />
        {canRefresh ? (
          <>
            {/* Expired only when the link says so. A link still in date
                that will not load is one this player cannot handle - an
                iPhone's HEVC video, most often - and calling that expired
                sent people clicking Reload at something it cannot fix. */}
            <span>
              {refreshError ||
                (lapsed ? 'This attachment link has expired.' : "This couldn't be shown here.")}
            </span>
            <button type="button" className="link-button" disabled={refreshing} onClick={refresh}>
              {refreshing ? 'Reloading…' : 'Reload'}
            </button>
            {!lapsed && (
              <button type="button" className="link-button" onClick={open}>
                Open the file
              </button>
            )}
            {onOpenInDiscord && (
              <button
                type="button"
                className="link-button"
                onClick={() => onOpenInDiscord(bufferId!, messageId!)}
              >
                Open in Discord
              </button>
            )}
          </>
        ) : (
          <button type="button" className="link-button" onClick={open}>
            {attachment?.filename || "Couldn't load — open the link"}
          </button>
        )}
      </div>
    )
  }

  if (kind === 'image') {
    // Browsers give no pause control over an animated GIF, so "don't autoplay"
    // is expressed by not loading it until asked.
    const animated =
      attachment?.mimetype === 'image/gif' || /\.(gif|webp|avif)(\?\S*)?$/i.test(fullSrc)
    if (animated && !autoplay && !playing) {
      return (
        <button type="button" className="media-embed paused" onClick={() => setPlaying(true)}>
          <Icon name="play_circle" size={28} />
          <span className="small">Play animation</span>
        </button>
      )
    }

    // Show the cheap local copy until asked for the original.
    const showingPreview = !!attachment?.thumbnailPath && !previewGone && !playing
    const stale = canRefresh && linkExpired(openTarget)

    // Clicking a picture opens it large. The inline copy stays the cheap
    // preview either way - only the expanded view loads the original.
    const load = (): void => {
      if (stale) {
        // A lapsed link would expand into a broken box, so re-sign first and
        // only open once there is something that will actually load.
        setRefreshing(true)
        setRefreshError('')
        void onRefresh!(bufferId!, messageId!)
          .then(() => setExpanded(true))
          .catch((e: Error) => setRefreshError(e.message))
          .finally(() => setRefreshing(false))
        return
      }
      // Opened at once, with whatever is in hand. Where all the message named
      // was a page, that page is asked what it is showing at the same moment -
      // a request made because somebody clicked, and never before - and the
      // viewer swaps the thumbnail for the real picture when the answer lands.
      if (item?.page && !item.full && !fromPage) {
        void fullImageFor(item.page, account).then(setFromPage)
      }
      setExpanded(true)
    }

    return (
      <span
        ref={wrapRef}
        className={classes('media-embed-wrap', tile && 'tile', hidden && 'spoilered')}
        style={ratio}
        data-media-key={key ?? undefined}
        {...reveal}
      >
        <img
          className="media-embed"
          style={ratio}
          src={media(showingPreview ? previewSrc : fullSrc)}
          alt={attachment?.filename || ''}
          title={refreshError || attachment?.filename}
          loading="lazy"
          // Its real shape, the first moment there is one to have. Only for
          // pictures nobody told us about: where the service sent dimensions
          // they are already right, and re-measuring would swap an exact box
          // for a rounded one.
          onLoad={(e) => {
            if (measured) return
            const img = e.currentTarget
            if (img.naturalWidth && img.naturalHeight) {
              setSeen({ width: img.naturalWidth, height: img.naturalHeight })
            }
          }}
          // A failed preview means the cached file went away, which says
          // nothing about the link. Only a failure of the original itself is
          // the attachment actually being unreachable.
          onError={() => (showingPreview ? setPreviewGone(true) : setFailed(true))}
          onClick={load}
        />
        {cover}
        {!hidden && spoilerButton}
        {showingPreview && stale && (
          <span className="expired-overlay small">
            <Icon name={refreshing ? 'hourglass_empty' : 'refresh'} size={16} />
            {refreshing ? 'Reloading…' : refreshError || 'Click to reload'}
          </span>
        )}
        {expanded && (
          <Lightbox
            source={viewerSource()}
            anchor={wrapRef.current}
            onClose={() => setExpanded(false)}
          />
        )}
      </span>
    )
  }

  if (kind === 'video') {
    // Played in the log, the way every other client does it. The mimetype is
    // deliberately not consulted: Discord serves plenty of .mp4 files as
    // video/quicktime, which canPlayType refuses outright while the browser
    // then plays the file perfectly well once it looks inside. Letting it try
    // and handling the failure is the honest test.
    //
    // A Telegram video is not in the cache until it is fetched, and fetching is
    // the whole file: a feed of videos would pull hundreds of megabytes just to
    // be scrolled. So it is drawn as its preview, and fetched when played.
    const deferred =
      !attachment?.gif && !!attachment?.thumbnailPath && !previewGone && !playing && /[\\/]telegram-media[\\/]/.test(fullSrc)
    if (deferred) {
      return (
        <span className={classes('media-embed-wrap video', tile && 'tile', hidden && 'spoilered')} style={{ ...ratio, position: 'relative' }} data-media-key={key ?? undefined} {...reveal}>
          <img
            className="media-embed"
            style={ratio}
            src={media(previewSrc)}
            alt={attachment?.filename || ''}
            loading="lazy"
            onError={() => setPreviewGone(true)}
          />
          <button
            type="button"
            className="video-expand"
            title="Play"
            style={{ position: 'absolute', inset: 0, margin: 'auto', width: 48, height: 48 }}
            onClick={() => setPlaying(true)}
          >
            <Icon name="play_circle" size={32} />
          </button>
          {cover}
        </span>
      )
    }
    return (
      <>
        <span
          ref={wrapRef}
          className={classes('media-embed-wrap video', tile && 'tile', hidden && 'spoilered')}
          style={ratio}
          data-media-key={key ?? undefined}
          {...reveal}
        >
          {attachment?.gif ? (
            <video
              className="media-embed"
              style={ratio}
              src={media(fullSrc)}
              // A GIF is silent, runs on its own and goes round, and has no player to operate: it plays when it is
              // shown if autoplay is on, and otherwise while the pointer is over it.
              muted
              autoPlay={autoplay}
              loop
              onMouseEnter={(e) => !autoplay && void e.currentTarget.play().catch(() => {})}
              onMouseLeave={(e) => !autoplay && e.currentTarget.pause()}
              preload="metadata"
              playsInline
              onError={() => setFailed(true)}
            />
          ) : (
            // Any other video is a video, with the one set of controls every service gets.
            <VideoPlayer
              src={media(fullSrc)}
              className="media-embed"
              style={ratio}
              loop={loop}
              autoPlay={playing}
              filename={shownName}
              saveFrom={openTarget}
              onEdit={onEdit}
              onError={() => setFailed(true)}
            />
          )}
          {/* A video has its own full-screen button in its controls. One without controls (a silent looping clip)
              has none, so it gets this: the same full screen, never the viewer. */}
          {attachment?.gif && (
            <button
              type="button"
              className="video-expand"
              title="Full screen"
              onClick={(e) => void e.currentTarget.parentElement?.querySelector('video')?.requestFullscreen?.().catch(() => {})}
            >
              <Icon name="fullscreen" size={16} />
            </button>
          )}
          {cover}
          {!hidden && spoilerButton}
        </span>
      </>
    )
  }

  // Somebody speaking rather than a sound file somebody attached. The service
  // says which, and the two want different controls: a voice message is short,
  // has a length worth knowing before it is fetched, and comes with a picture
  // of itself.
  if (kind === 'audio' && attachment?.voice) {
    return <VoiceMessage attachment={attachment} />
  }

  if (kind === 'audio') {
    return (
      <div className="media-embed audio">
        <span className="small ellipsis">{attachment?.filename || 'audio'}</span>
        <audio src={media(fullSrc)} controls onError={() => setFailed(true)} />
      </div>
    )
  }

  if (kind === 'file') {
    // Nothing to preview - show what it is and let the user open it.
    return (
      <button
        type="button"
        className="media-embed file-card"
        onClick={cachedFile ? () => void save() : open}
        title={cachedFile ? 'Save…' : 'Open'}
      >
        <Icon name="description" size={22} />
        <span className="file-meta">
          <span className="ellipsis">{attachment?.filename || 'attachment'}</span>
          {attachment?.size !== undefined && (
            <span className="small muted">{humanSize(attachment.size)}</span>
          )}
        </span>
        <Icon name={cachedFile ? 'download' : 'open_in_new'} size={16} />
      </button>
    )
  }

  // youtube - a detected link, never an attachment
  return <YouTubeEmbed id={item?.youtubeId ?? ''} link={fullSrc} media={media} />
}

/** YouTube's pictures of a video, best first; a live one has only some. */
const YOUTUBE_PICTURES = ['hqdefault', 'hqdefault_live', 'mqdefault', 'default']

/**
 * A YouTube video: its thumbnail until pressed, then the player, in place.
 *
 * The player is YouTube's own page in a frame, from youtube-nocookie.com -
 * the address YouTube offers for embedding that sets no tracking cookie until
 * the video is played. A page is not something the strict route can carry:
 * pictures are fetched for the window one at a time, but a player is a whole
 * site loading what it likes. So on an account that routes strictly the video
 * opens in the browser instead, and says so, rather than reaching YouTube
 * from the reader's own address behind their back.
 */
function YouTubeEmbed({
  id,
  link,
  media
}: {
  id: string
  link: string
  media: (url: string) => string
}): JSX.Element {
  const strict = useStrictRoute()
  const [playing, setPlaying] = useState(false)
  // Which of YouTube's pictures of the video to try. A live broadcast, a
  // premiere that has not started and some shorts have no hqdefault - the
  // address answers 404 - and giving up there drew nothing at all for them.
  // The video is still a video; with no picture it is a dark frame to play.
  const [pictures, setPictures] = useState(0)
  const outside = (): void => void window.moho.openExternal(link)

  // No button of ours over the player: its corners are its own controls, and
  // its YouTube mark already opens the video outside.
  if (playing) {
    return (
      <div className="media-embed youtube playing">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`}
          title="YouTube video"
          sandbox={PLAYER_SANDBOX}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    )
  }

  return (
    <span className="media-embed youtube">
      <button
        type="button"
        className="youtube-thumb"
        onClick={strict ? outside : () => setPlaying(true)}
        title={
          strict
            ? 'Opens in your browser: this account routes strictly, and a video player cannot go through its route'
            : 'Play'
        }
      >
        {pictures < YOUTUBE_PICTURES.length ? (
          <img
            key={pictures}
            src={media(`https://i.ytimg.com/vi/${id}/${YOUTUBE_PICTURES[pictures]}.jpg`)}
            alt=""
            loading="lazy"
            onError={() => setPictures((n) => n + 1)}
          />
        ) : (
          <span className="youtube-blank" />
        )}
        <span className="youtube-play">
          <Icon name={strict ? 'open_in_new' : 'play_arrow'} size={28} fill />
        </span>
      </button>
      {!strict && (
        <button type="button" className="youtube-outside" title="Open on YouTube" onClick={outside}>
          <Icon name="open_in_new" size={16} />
        </button>
      )}
    </span>
  )
}
