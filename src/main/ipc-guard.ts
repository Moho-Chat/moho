import { ipcMain, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { log } from './log'
import { isOwnPage } from './own-page'

/**
 * `ipcMain`, for moho's own page only (issue 372, C1).
 *
 * Every channel does something for the window: reads its accounts, sends as them, opens a file. Which page is asking is
 * checked here, before any handler runs, rather than in each of them: it must be a window's page itself, not a frame in
 * it, on moho's own page, in moho's own session. Anything else gets an error, and nothing is done.
 *
 * Used under the name `ipcMain` by the modules that answer the window, so a channel added later is checked too. Only a
 * bridge to a page that is not moho's (google-meet.ts) takes Electron's own, and checks its sender itself.
 */

type Asker = Pick<IpcMainEvent | IpcMainInvokeEvent, 'sender' | 'senderFrame'>

export function fromOwnPage(event: Asker): boolean {
  try {
    const frame = event.senderFrame
    // No frame is one that has already gone somewhere else.
    if (!frame || frame.parent !== null || !isOwnPage(frame.url)) return false
    return event.sender.session === session.defaultSession
  } catch {
    // A window that is gone.
    return false
  }
}

const told = new Set<string>()
function refused(channel: string): void {
  if (told.has(channel)) return
  told.add(channel)
  log.warn(`[ipc] refused ${channel} from a page that is not moho's own`)
}

type Handler = (event: IpcMainInvokeEvent, ...args: any[]) => unknown
type Listener = (event: IpcMainEvent, ...args: any[]) => void

const guarded = {
  handle(channel: string, handler: Handler): void {
    ipcMain.handle(channel, (event, ...args) => {
      if (fromOwnPage(event)) return handler(event, ...args)
      refused(channel)
      throw new Error('Only moho itself may ask for this')
    })
  },
  removeHandler(channel: string): void {
    ipcMain.removeHandler(channel)
  },
  on(channel: string, listener: Listener): void {
    ipcMain.on(channel, (event, ...args) => {
      if (fromOwnPage(event)) return listener(event, ...args)
      refused(channel)
      // A page that asked with sendSync waits until it is answered.
      event.returnValue = null
    })
  }
}

export { guarded as ipcMain }
