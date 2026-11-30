const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('viewer', {
  onShow: cb => ipcRenderer.on('viewer:show', (_e, p) => cb(p)),
  ready: () => ipcRenderer.send('viewer:ready'),
  act: name => ipcRenderer.send('viewer:act', name),
})
