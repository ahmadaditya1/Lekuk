const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (ch) => (cb) => ipcRenderer.on(ch, (_, v) => cb(v));

contextBridge.exposeInMainWorld('lekuk', {
  // events from main
  onHover: on('hover'),
  onCursor: on('cursor'),
  onMedia: on('media'),
  onArt: on('art'),
  onAppIcon: on('appicon'),
  onLyrics: on('lyrics'),
  onVolume: on('volume'),
  onDevices: on('devices'),
  onClip: on('clip'),
  onClipUsed: on('clipused'),
  onAi: on('ai'),
  onSettings: on('settings'),

  // notch
  setHit: (w, h) => ipcRenderer.send('hit', { w, h }),
  notchMenu: () => ipcRenderer.send('menu:notch'),
  bridge: (cmd) => ipcRenderer.send('bridge', cmd),

  // settings
  settingsGet: () => ipcRenderer.invoke('settings:get'),
  settingsSet: (key, value) => ipcRenderer.send('settings:set', { key, value }),
  settingsReset: () => ipcRenderer.send('settings:reset'),
  openSettings: () => ipcRenderer.send('settings:open'),
  displays: () => ipcRenderer.invoke('displays'),

  // shelf
  pathOf: (file) => webUtils.getPathForFile(file),
  shelfGet: () => ipcRenderer.invoke('shelf:get'),
  shelfAdd: (paths) => ipcRenderer.invoke('shelf:add', paths),
  shelfRemove: (p) => ipcRenderer.invoke('shelf:remove', p),
  shelfOpen: (p) => ipcRenderer.send('shelf:open', p),
  shelfReveal: (p) => ipcRenderer.send('shelf:reveal', p),
  shelfDrag: (p) => ipcRenderer.send('shelf:drag', p),
});
