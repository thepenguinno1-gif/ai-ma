const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('card', {
  onShow: cb => ipcRenderer.on('card:show', (_e, s) => cb(s)),
  onNudge: cb => ipcRenderer.on('card:nudge', (_e, s) => cb(s)),
  onHide: cb => ipcRenderer.on('card:hide', () => cb()),
  act: name => ipcRenderer.send('card:act', name),
  hover: on => ipcRenderer.send('card:hover', !!on),
  moveBy: (dx, dy) => ipcRenderer.send('card:moveBy', dx, dy),
  pinned: () => ipcRenderer.send('card:pinned'),
  reattach: () => ipcRenderer.send('card:reattach'),
})
