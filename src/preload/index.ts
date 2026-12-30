import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'
import { IPC, POPOUT_FLAG, UI_SHOTS_FLAG, type EditAction, type EditMenuRequest, type LogUploadInfo, type PopoutState, type ScreenSource } from '../shared/ipc'
import type { NobilisEvent } from '../shared/wire'

/**
 * The conversation this window was opened to show, or null in the main window.
 *
 * Read from the arguments main gave this window rather than from its URL, so a
 * reload cannot lose it and the dev server and a packaged build are told the
 * same way.
 */
const popoutBufferId =
  process.argv.find((a) => a.startsWith(POPOUT_FLAG))?.slice(POPOUT_FLAG.length) || null

/**
 * The entire surface the renderer gets. Deliberately narrow: no `ipcRenderer`
 * passthrough and no filesystem access, so a hostile message body rendered in
 * the page has nothing privileged to reach for.
 */
const api = {
  /**
   * Resolves to nobilis's result, or rejects with nobilis's own error text.
   * Main refuses some calls from here outright - the ones only main makes, and
   * files or folders the person did not choose (see main/rpc-guard.ts).
   * Errors travel as values over IPC (see main's handler) and are re-thrown
   * here so callers can just try/catch.
   */
  async rpc<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const res = await ipcRenderer.invoke(IPC.rpc, method, params)
    if (!res.ok) throw new Error(res.error)
    return res.result as T
  },

  /**
   * Signs in through the service's own login page, in a real browser window.
   *
   * Only the outcome comes back. The credential the window captures goes
   * straight from main to the daemon and is deliberately never returned here -
   * the renderer has no reason to hold a token, so it never does.
   */
  browserLogin(
    service: string,
    accountId?: string,
    options?: { useTor?: boolean; routed?: boolean; server?: string; prefill?: { username?: string; password?: string } }
  ): Promise<{ ok: boolean; error?: string }> {
    return ipcRenderer.invoke(IPC.browserLogin, service, accountId, options)
  },

  rocketchatSsoLogin(
    serverUrl: string,
    options?: { useTor?: boolean }
  ): Promise<{ ok: boolean; error?: string }> {
    return ipcRenderer.invoke(IPC.rocketchatSsoLogin, serverUrl, options)
  },

  /** Signs in to Twitch for chat and video at once, in one window. Resolves when it is done or given up. */
  twitchSignIn(options: { useTor?: boolean }): Promise<{ ok: boolean; error?: string }> {
    return ipcRenderer.invoke(IPC.twitchSignIn, options)
  },

  /** A Signal call action (RingRTC, in main): available, current, start, accept, decline, hangup, mute. */
  async signalCall<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const res = await ipcRenderer.invoke(IPC.signalCall, action, params)
    if (!res.ok) throw new Error(res.error)
    return res.result as T
  },

  /** The other side's picture in a Signal call, frame by frame (RGBA). */
  onSignalCallFrame(cb: (width: number, height: number, rgba: Uint8Array, demuxId?: number) => void): () => void {
    const handler = (_e: unknown, width: number, height: number, rgba: Uint8Array, demuxId?: number): void => cb(width, height, rgba, demuxId)
    ipcRenderer.on(IPC.signalCallFrame, handler)
    return () => ipcRenderer.off(IPC.signalCallFrame, handler)
  },

  /** A frame of this side's camera for a Signal call (RGBA). */
  sendSignalCallFrame(width: number, height: number, rgba: Uint8Array): void {
    ipcRenderer.send(IPC.signalCallFrame, width, height, rgba)
  },

  onEvent(cb: (frame: NobilisEvent) => void): () => void {
    const handler = (_e: unknown, frame: NobilisEvent): void => cb(frame)
    ipcRenderer.on(IPC.event, handler)
    return () => ipcRenderer.off(IPC.event, handler)
  },

  onLinkChange(cb: (up: boolean) => void): () => void {
    const handler = (_e: unknown, up: boolean): void => cb(up)
    ipcRenderer.on(IPC.link, handler)
    return () => ipcRenderer.off(IPC.link, handler)
  },

  /**
   * An `irc://` link opened somewhere else on the machine - a browser, a mail
   * client - that the desktop handed to moho.
   */
  onDeepLink(cb: (url: string) => void): () => void {
    const handler = (_e: unknown, url: string): void => cb(url)
    ipcRenderer.on(IPC.deepLink, handler)
    return () => ipcRenderer.off(IPC.deepLink, handler)
  },

  /**
   * A right click on a place text is typed - the box a message is written in,
   * a settings field. Chromium knows what is misspelled there and what could
   * replace it; the page does not, so it is told.
   */
  onEditMenu(cb: (menu: EditMenuRequest) => void): () => void {
    const handler = (_e: unknown, menu: EditMenuRequest): void => cb(menu)
    ipcRenderer.on(IPC.editMenu, handler)
    return () => ipcRenderer.off(IPC.editMenu, handler)
  },

  onActivateBuffer(cb: (bufferId: string) => void): () => void {
    const handler = (_e: unknown, id: string): void => cb(id)
    ipcRenderer.on(IPC.activateBuffer, handler)
    return () => ipcRenderer.off(IPC.activateBuffer, handler)
  },

  /** The tray menu asking this window to open Settings, or to set a status on every account. */
  onTrayCommand(cb: (command: 'settings' | 'status' | 'mentions' | 'markAllRead', arg?: string) => void): () => void {
    const handler = (_e: unknown, command: 'settings' | 'status' | 'mentions' | 'markAllRead', arg?: string): void => cb(command, arg)
    ipcRenderer.on(IPC.trayCommand, handler)
    return () => ipcRenderer.off(IPC.trayCommand, handler)
  },

  /**
   * Says what status each connected account is at, which statuses any of them
   * can be set to, and the one to show as checked: for the tray menu, and for
   * main to stay quiet for an account on Do not disturb.
   */
  setAccountStatuses(statuses: Record<string, string>, offered: string[], shown: string | null, invisibleName: string): void {
    ipcRenderer.send(IPC.trayStatus, statuses, offered, shown, invisibleName)
  },

  /** Says what is waiting, counted the way the rail counts it, for the tray's number. */
  setTrayUnread(count: { dms: number; mentions: number; latest: string | null; waiting?: { id: string; name: string; count: number; direct: boolean }[] }): void {
    ipcRenderer.send(IPC.trayUnread, count)
  },

  onMaximizeChange(cb: (maximized: boolean) => void): () => void {
    const handler = (_e: unknown, v: boolean): void => cb(v)
    ipcRenderer.on(IPC.maximizeChanged, handler)
    return () => ipcRenderer.off(IPC.maximizeChanged, handler)
  },

  prefs: {
    getAll: (): Promise<Record<string, unknown>> => ipcRenderer.invoke(IPC.prefsGetAll),
    set: (key: string, value: unknown): Promise<void> => ipcRenderer.invoke(IPC.prefsSet, key, value),
    /** A setting changed in one of the other windows. */
    onChange(cb: (key: string, value: unknown) => void): () => void {
      const handler = (_e: unknown, key: string, value: unknown): void => cb(key, value)
      ipcRenderer.on(IPC.prefsChanged, handler)
      return () => ipcRenderer.off(IPC.prefsChanged, handler)
    }
  },

  window: {
    minimize: (): Promise<void> => ipcRenderer.invoke(IPC.windowMinimize),
    toggleMaximize: (): Promise<boolean> => ipcRenderer.invoke(IPC.windowToggleMaximize),
    close: (): Promise<void> => ipcRenderer.invoke(IPC.windowClose),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke(IPC.windowIsMaximized)
  },

  openExternal: (url: string): Promise<void> => ipcRenderer.invoke(IPC.openExternal, url),

  /**
   * A finished transfer's file: opened with whatever the system opens it with
   * ('open'), or shown selected in the file manager ('reveal'). With no id,
   * 'folder' opens the folder downloads are saved to. The window names the
   * transfer and main finds where it landed from the daemon, so nothing here
   * can be made to open a path of somebody else's choosing.
   */
  transferFile: (action: 'open' | 'reveal' | 'folder', id = ''): Promise<{ error?: string }> =>
    ipcRenderer.invoke(IPC.transferFile, action, id),

  /** A finished document (a Telegram Instant View) in a window of its own. */
  openArticle: (title: string, html: string): Promise<void> => ipcRenderer.invoke(IPC.openArticle, title, html),

  /** Headless Google Meet / Huddle call bridge into moho's own CallStage. */
  meetCall: (action: string, params: Record<string, unknown> = {}): Promise<unknown> =>
    ipcRenderer.invoke(IPC.meetCall, action, params),
  onMeetCallEvent: (cb: (event: Record<string, unknown>) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, event: Record<string, unknown>): void => cb(event)
    ipcRenderer.on(IPC.meetCallEvent, handler)
    return () => ipcRenderer.off(IPC.meetCallEvent, handler)
  },

  /**
   * Which picture a page is showing, read from its own OpenGraph tag.
   *
   * Here rather than in the window because the window is a `file://` document
   * and a fetch from one carries no origin any host will answer: the reply
   * comes back and the browser refuses to let the page read it. The main
   * process has no such rule, being the thing that would enforce it.
   */
  resolveImagePage: (url: string, accountId?: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.resolveImagePage, url, accountId),

  /** Puts a line of text on the system clipboard. */
  /** How large everything is drawn: 1 is as designed. */
  setZoom: (factor: number): void => webFrame.setZoomFactor(factor),
  copyText: (text: string): Promise<void> => ipcRenderer.invoke(IPC.writeClipboardText, text),
  /**
   * Where a dropped file actually lives.
   *
   * A File from a drop carries no usable path of its own any more - Electron
   * removed the `path` property it used to have - and this is the sanctioned
   * replacement. It reads a path the OS already handed us for a file the
   * person themself dragged in; it cannot be pointed at anything else, so it
   * opens no door a hostile message body could walk through.
   *
   * Main is told the path too, as it is told of a picked or pasted one: the
   * window may have the daemon send only files the person handed over (#346).
   * A File the page made itself has no path, so there is nothing to tell.
   */
  pathForFile: (file: File): string => {
    const found = webUtils.getPathForFile(file)
    if (found) ipcRenderer.sendSync(IPC.droppedFile, found)
    return found
  },

  pickFile: (extensions?: string[]): Promise<string | null> => ipcRenderer.invoke(IPC.pickFile, extensions),
  /**
   * Answers the main process when it needs a screen or window chosen.
   *
   * Asked in the middle of a `getDisplayMedia`, on the desktops where moho
   * draws its own picker - see main/screenshare.ts. The handler resolves with
   * the chosen source's id, or null for nothing.
   */
  onScreenPick(cb: (sources: ScreenSource[]) => Promise<string | null>): () => void {
    const handler = (_e: unknown, question: number, sources: ScreenSource[]): void => {
      void cb(sources)
        .catch(() => null)
        .then((id) => ipcRenderer.send(IPC.screenPicked, question, id))
    }
    ipcRenderer.on(IPC.screenPick, handler)
    return () => ipcRenderer.off(IPC.screenPick, handler)
  },
  pickSavePath: (suggested?: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.pickSavePath, suggested),
  /** Saves an attachment the daemon keeps in its cache where the person chooses (see main's saveAttachment). */
  saveAttachment: (cachedPath: string, name: string): Promise<'saved' | 'cancelled' | 'missing' | 'refused'> =>
    ipcRenderer.invoke(IPC.saveAttachment, cachedPath, name),
  pickDirectory: (): Promise<string | null> => ipcRenderer.invoke(IPC.pickDirectory),
  importGroupIcon: (groupId: string): Promise<{ path?: string; error?: string }> =>
    ipcRenderer.invoke(IPC.importGroupIcon, groupId),
  defaultDownloadDir: (): Promise<string> => ipcRenderer.invoke(IPC.defaultDownloadDir),
  /**
   * Puts a picture on the system clipboard: from its pixels where the page
   * could read them, otherwise from where it lives.
   */
  /** How big a file is, for the tray it is staged in; null for what cannot be read. */
  fileSize: (path: string): Promise<number | null> => ipcRenderer.invoke(IPC.fileSize, path),
  copyImage: (source: string, dataUrl?: string, accountId?: string): Promise<{ error?: string }> =>
    ipcRenderer.invoke(IPC.copyImage, source, dataUrl, accountId),
  downloadMedia: (source: string, filename?: string, accountId?: string): Promise<{ path?: string; error?: string }> =>
    ipcRenderer.invoke(IPC.downloadMedia, source, filename, accountId),
  readClipboardImage: (): Promise<string | null> => ipcRenderer.invoke(IPC.readClipboardImage),
  /** Keeps a video recorded in the box as a file, to be sent like one picked. */
  saveVideoClip: (webm: ArrayBuffer): Promise<string> => ipcRenderer.invoke(IPC.saveVideoClip, webm),
  editAction: (action: EditAction): Promise<void> => ipcRenderer.invoke(IPC.editAction, action),
  replaceMisspelling: (word: string): Promise<void> => ipcRenderer.invoke(IPC.replaceMisspelling, word),
  addToDictionary: (word: string): Promise<void> => ipcRenderer.invoke(IPC.addToDictionary, word),
  restartDaemon: (): Promise<void> => ipcRenderer.invoke(IPC.restartDaemon),
  daemonStatus: (): Promise<{ binaryPath: string; available: boolean; linkUp: boolean }> =>
    ipcRenderer.invoke(IPC.daemonStatus),
  /** Anonymized log export, Downloads save, and paste.gg upload management (#343). */
  logs: {
    preview: (): Promise<{ text: string; sizeBytes: number; linesOmitted: number }> =>
      ipcRenderer.invoke(IPC.logsPreview),
    save: (): Promise<{ path?: string; sizeBytes?: number; error?: string }> =>
      ipcRenderer.invoke(IPC.logsSave),
    upload: (): Promise<{ upload?: LogUploadInfo; uploads?: LogUploadInfo[]; error?: string; cancelled?: true }> =>
      ipcRenderer.invoke(IPC.logsUpload),
    list: (): Promise<LogUploadInfo[]> => ipcRenderer.invoke(IPC.logsList),
    check: (): Promise<LogUploadInfo[]> => ipcRenderer.invoke(IPC.logsCheck),
    remove: (id: string): Promise<{ uploads: LogUploadInfo[]; error?: string }> =>
      ipcRenderer.invoke(IPC.logsDelete, id),
    forget: (id: string): Promise<LogUploadInfo[]> => ipcRenderer.invoke(IPC.logsForget, id)
  },
  smiliesDir: (): Promise<string> => ipcRenderer.invoke(IPC.smiliesDir),
  /** The pictures the window fetched itself from a CDN, in bytes. */
  webCacheSize: (): Promise<number> => ipcRenderer.invoke(IPC.webCacheSize),
  /** Empties that cache; answers what is left. */
  clearWebCache: (): Promise<number> => ipcRenderer.invoke(IPC.clearWebCache),
  /**
   * False when this process is running without Chromium's sandbox.
   *
   * Asked of main rather than read here: `process.sandboxed` describes
   * this preload's own context and answers true even under --no-sandbox,
   * so it says nothing about whether the OS sandbox is actually on.
   */
  sandboxed: (): Promise<boolean> => ipcRenderer.invoke(IPC.sandboxState),
  markBufferRead: (bufferId: string): Promise<void> =>
    ipcRenderer.invoke(IPC.markBufferRead, bufferId),

  /** Conversations in windows of their own. */
  /** Whether the screenshot harness started this window - see UI_SHOTS_FLAG. */
  uiShots: process.argv.includes(UI_SHOTS_FLAG),

  setActiveAccount: (accountId: string | null): void => {
    ipcRenderer.sendSync(IPC.activeAccount, accountId ?? null)
  },

  popout: {
    /** Set only in a popped-out window, naming the conversation it shows. */
    bufferId: popoutBufferId,
    open: (bufferId: string, title?: string): Promise<void> =>
      ipcRenderer.invoke(IPC.popoutOpen, bufferId, title),
    /** `andShow` opens the conversation in the main window on the way back. */
    close: (bufferId: string, andShow = false): Promise<void> =>
      ipcRenderer.invoke(IPC.popoutClose, bufferId, andShow),
    list: (): Promise<PopoutState> => ipcRenderer.invoke(IPC.popoutList),
    onChange(cb: (state: PopoutState) => void): () => void {
      const handler = (_e: unknown, state: PopoutState): void => cb(state)
      ipcRenderer.on(IPC.popoutsChanged, handler)
      return () => ipcRenderer.off(IPC.popoutsChanged, handler)
    }
  }
}

/**
 * Tells main that somebody is using this window.
 *
 * Only that it happened - the event's kind and what it touched are not looked
 * at, and nothing about them is sent. It is what lets moho know the person has
 * stepped away, which is the one thing it wants to know, and it is sent at most
 * every few seconds however much is going on.
 */
let lastActivityPing = 0
const noteActivity = (): void => {
  const now = Date.now()
  if (now - lastActivityPing < 5000) return
  lastActivityPing = now
  ipcRenderer.send(IPC.activity)
}
for (const kind of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
  ;(globalThis as unknown as EventTarget).addEventListener(kind, noteActivity, { capture: true, passive: true })
}

contextBridge.exposeInMainWorld('moho', api)

export type MohoApi = typeof api
