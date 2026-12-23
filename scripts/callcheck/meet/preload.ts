import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../../../src/shared/ipc'

contextBridge.exposeInMainWorld('moho', {
  meetCall: (action: string, params: unknown) => ipcRenderer.invoke(IPC.meetCall, action, params),
  onMeetCallEvent: (cb: (e: unknown) => void) => {
    const hear = (_e: unknown, data: unknown): void => cb(data)
    ipcRenderer.on(IPC.meetCallEvent, hear)
    return () => ipcRenderer.off(IPC.meetCallEvent, hear)
  }
})
contextBridge.exposeInMainWorld('check', {
  saw: () => ipcRenderer.invoke('check:saw'),
  fake: (code: string) => ipcRenderer.invoke('check:fake', code),
  pages: () => ipcRenderer.invoke('check:pages'),
  refuse: (why: string | null) => ipcRenderer.invoke('check:refuse', why),
  say: (ok: boolean, what: string) => ipcRenderer.send('check:say', ok, what),
  done: () => ipcRenderer.send('check:done')
})
