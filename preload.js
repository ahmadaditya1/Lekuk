const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (ch) => (cb) => ipcRenderer.on(ch, (_, v) => cb(v));

contextBridge.exposeInMainWorld('lekuk', {
  onHover: on('hover'),
  onMedia: on('media'),
  onArt: on('art'),
  setHit: (w, h) => ipcRenderer.send('hit', { w, h }),
  media: (cmd) => ipcRenderer.send('media-cmd', cmd),
  pathOf: (file) => webUtils.getPathForFile(file),
  shelfGet: () => ipcRenderer.invoke('shelf:get'),
  shelfAdd: (paths) => ipcRenderer.invoke('shelf:add', paths),
  shelfRemove: (p) => ipcRenderer.invoke('shelf:remove', p),
  shelfClear: () => ipcRenderer.invoke('shelf:clear'),
  shelfOpen: (p) => ipcRenderer.send('shelf:open', p),
  shelfReveal: (p) => ipcRenderer.send('shelf:reveal', p),
  shelfDrag: (p) => ipcRenderer.send('shelf:drag', p),
});
