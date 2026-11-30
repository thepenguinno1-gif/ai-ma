const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('chat', {
  platform: process.platform,
  state: () => ipcRenderer.invoke('chat:state'),
  onState: cb => ipcRenderer.on('chat:state', (_e, s) => cb(s)),
  send: text => ipcRenderer.send('chat:send', text),
  stop: () => ipcRenderer.send('chat:stop'),
  act: name => ipcRenderer.send('chat:act', name),
})
