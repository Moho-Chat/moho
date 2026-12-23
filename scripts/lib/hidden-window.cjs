// Loaded into Electron's main process ahead of the app (NODE_OPTIONS=--require): no window it opens is ever shown, so a
// picture can be taken on the desktop of somebody who is using it. moho creates every window hidden and shows it once
// it has painted; that second step is what goes.
// Electron's own modules are not there yet when this is read, and are by the next turn of the loop, before any window.
if (process.versions.electron) {
  setImmediate(() => {
    if (process.type !== 'browser') return
    require('electron').app.on('browser-window-created', (_event, win) => {
      for (const name of ['show', 'showInactive', 'focus', 'maximize', 'restore']) win[name] = () => {}
      // A hidden window stops painting and a picture of it is then waited for without end; somebody watching keeps it at it.
      win.webContents.setBackgroundThrottling(false)
      win.webContents.once('did-finish-load', () => win.webContents.beginFrameSubscription(false, () => {}))
    })
  })
}
