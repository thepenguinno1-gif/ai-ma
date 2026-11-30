const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('aima', {
  platform: process.platform,
  state: () => ipcRenderer.invoke('ui:state'),
  onState: cb => ipcRenderer.on('ui:state', (_e, s) => cb(s)),
  act: (name, arg) => ipcRenderer.send('ui:act', name, arg),
  ask: (name, arg) => ipcRenderer.invoke('ui:ask', name, arg),
  onOpenSetup: cb => ipcRenderer.on('ui:open-setup', (_e, step) => cb(step)),
})
