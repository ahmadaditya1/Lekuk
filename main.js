const { app, BrowserWindow, screen, ipcMain, shell, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const lyrics = require('./lyrics');
const ai = require('./ai');

// The window is a fixed transparent canvas; the notch is drawn inside it.
const BASE_W = 760;
const BASE_H = 320;

let win = null;
let settingsWin = null;
let tray = null;
let bridge = null;
let quitting = false;
let userHidden = false;
let fullscreen = false;
let hit = { w: 236, h: 42 };
let inside = false;
let lastMedia = null;

const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();

// ---------- settings ----------
const DEFAULTS = {
  rimColor: '#ffffff',
  display: 'primary',
  offset: 0,
  scale: 1,
  hideFullscreen: true,
  pill: 'auto', // auto | media | ai | timer
  priority: ['ai', 'timer', 'media'],
  mediaSource: 'auto',
  lyrics: true,
  lyricsInPill: true,
  hudVolume: true,
  hudCharge: true,
  tabs: { focus: true, ai: true, clip: true, shelf: true, audio: true },
  focusMin: 25,
  breakMin: 5,
  sound: true,
  claude: true,
  codex: true,
};
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = structuredClone(DEFAULTS);

function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    for (const k of Object.keys(DEFAULTS)) if (k in saved) settings[k] = saved[k];
    settings.tabs = { ...DEFAULTS.tabs, ...settings.tabs };
  } catch {}
}

function broadcast(ch, v) {
  for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send(ch, v);
}

function setSetting(key, value) {
  if (!(key in DEFAULTS)) return;
  settings[key] = value;
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  broadcast('settings', publicSettings());
  if (['display', 'offset', 'scale'].includes(key)) place();
  if (key === 'hideFullscreen') applyVisibility();
  if (key === 'mediaSource') send(`src ${value}`);
  if (key === 'rimColor' || key === 'pill') tray?.setContextMenu(trayMenu());
}

const publicSettings = () => ({ ...settings, openAtLogin: app.getLoginItemSettings().openAtLogin });

ipcMain.handle('settings:get', () => publicSettings());
ipcMain.on('settings:set', (_, { key, value }) => {
  if (key === 'openAtLogin') {
    app.setLoginItemSettings({ openAtLogin: !!value });
    broadcast('settings', publicSettings());
  } else setSetting(key, value);
});
ipcMain.on('settings:reset', () => {
  settings = structuredClone(DEFAULTS);
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  broadcast('settings', publicSettings());
  place();
  send('src auto');
});
ipcMain.handle('displays', () => {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    label: `Layar ${i + 1} · ${d.size.width}×${d.size.height}${d.id === primary ? ' (utama)' : ''}`,
  }));
});
ipcMain.on('settings:open', openSettings);

// ---------- notch window ----------
function targetDisplay() {
  const all = screen.getAllDisplays();
  return all.find((d) => String(d.id) === String(settings.display)) || screen.getPrimaryDisplay();
}

function place() {
  if (!win) return;
  const s = settings.scale || 1;
  const w = Math.round(BASE_W * s);
  const h = Math.round(BASE_H * s);
  const d = targetDisplay().bounds;
  const maxShift = (d.width - w) / 2;
  const shift = Math.max(-maxShift, Math.min(maxShift, Number(settings.offset) || 0));
  win.setBounds({ x: Math.round(d.x + (d.width - w) / 2 + shift), y: d.y, width: w, height: h });
  win.webContents.setZoomFactor(s);
}

function createWindow() {
  win = new BrowserWindow({
    width: BASE_W,
    height: BASE_H,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.loadFile('index.html');
  win.webContents.on('did-finish-load', place);
  place();
  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, place);
}

function applyVisibility() {
  if (!win) return;
  const hide = userHidden || (settings.hideFullscreen && fullscreen);
  if (hide && win.isVisible()) win.hide();
  if (!hide && !win.isVisible()) win.showInactive();
}

// Mouse passes through the transparent area. The cursor is polled (this keeps
// working during OS drag-and-drop): the notch catches the mouse only while the
// cursor is over it, and the rim glow gets the cursor position while it is near.
const GLOW_RANGE = 360; // must cover the renderer's RIM_RANGE below the notch
let cursorNear = false;
let lastCursor = '';

function startHoverPoll() {
  setInterval(() => {
    if (!win || !win.isVisible()) return;
    const s = settings.scale || 1;
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();

    const x = (p.x - b.x) / s;
    const y = (p.y - b.y) / s;
    const near = x > -GLOW_RANGE && x < BASE_W + GLOW_RANGE && y > -GLOW_RANGE && y < BASE_H + GLOW_RANGE;
    if (near) {
      const key = Math.round(x) + ',' + Math.round(y);
      if (key !== lastCursor) {
        lastCursor = key;
        win.webContents.send('cursor', { x, y });
      }
    } else if (cursorNear) {
      lastCursor = '';
      win.webContents.send('cursor', null);
    }
    cursorNear = near;

    const now = Math.abs(p.x - (b.x + b.width / 2)) <= (hit.w * s) / 2 && p.y >= b.y && p.y <= b.y + hit.h * s;
    if (now === inside) return;
    inside = now;
    win.setIgnoreMouseEvents(!now);
    win.webContents.send('hover', now);
  }, 16);
}

ipcMain.on('hit', (_, v) => {
  hit = { w: Number(v.w) || 200, h: Number(v.h) || 32 };
});

// ---------- system bridge (media, audio, clipboard, fullscreen) ----------
function send(cmd) {
  bridge?.stdin.write(cmd + '\n');
}

function startBridge() {
  bridge = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'bridge.ps1')],
    { windowsHide: true }
  );
  let buf = '';
  bridge.stdout.setEncoding('utf8');
  bridge.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onBridge(line);
    }
  });
  bridge.on('exit', () => {
    bridge = null;
    if (!quitting) setTimeout(startBridge, 3000);
  });
  if (settings.mediaSource !== 'auto') send(`src ${settings.mediaSource}`);
}

function onBridge(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  switch (msg.type) {
    case 'media':
      onMedia(msg);
      break;
    case 'fullscreen':
      fullscreen = msg.on;
      applyVisibility();
      break;
    case 'devices':
    case 'volume':
      broadcast(msg.type, msg);
      break;
    default:
      win?.webContents.send(msg.type, msg);
  }
}

let lyricKey = '';
function onMedia(m) {
  lastMedia = m;
  win?.webContents.send('media', m);
  if (!m.title || !settings.lyrics) return;
  const key = `${m.title}|${m.artist}`;
  if (key === lyricKey) return;
  lyricKey = key;
  win?.webContents.send('lyrics', { key, lines: [] });
  lyrics.lookup(m).then((r) => {
    if (r && key === lyricKey) win?.webContents.send('lyrics', { key, ...r });
  });
}

const BRIDGE_CMDS = /^(toggle|next|prev|vol \d{1,3}|mute [01]|devices|default \{[0-9.]+\}\.\{[0-9a-fA-F-]+\}|clip|clipuse \d{1,2})$/;
ipcMain.on('bridge', (_, cmd) => {
  if (typeof cmd === 'string' && BRIDGE_CMDS.test(cmd)) send(cmd);
});

// ---------- AI activity ----------
function startAiPoll() {
  const tick = () => {
    try {
      win?.webContents.send('ai', ai.snapshot({ claude: settings.claude, codex: settings.codex }));
    } catch {}
  };
  tick();
  setInterval(tick, 1500);
}

// ---------- right-click picker on the notch ----------
const PILL_CHOICES = [
  ['auto', 'Otomatis (ikut prioritas)'],
  ['media', 'Musik / media'],
  ['ai', 'AI sedang bekerja'],
  ['timer', 'Pomodoro'],
];

function appLabel(id = '') {
  let s = id.split('!').pop().replace(/\.exe$/i, '');
  s = s.split('.').pop().split('_')[0];
  if (/^[0-9A-F]{12,}$/i.test(s)) return 'Aplikasi web (browser)';
  const known = { ZuneMusic: 'Media Player', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', SpotifyMusic: 'Spotify' };
  return known[s] || s;
}

ipcMain.on('menu:notch', () => {
  const sessions = lastMedia?.sessions || [];
  const menu = Menu.buildFromTemplate([
    { label: 'Tampilkan di notch', enabled: false },
    ...PILL_CHOICES.map(([value, label]) => ({
      label,
      type: 'radio',
      checked: settings.pill === value,
      click: () => setSetting('pill', value),
    })),
    { type: 'separator' },
    { label: 'Sumber musik', enabled: false },
    {
      label: 'Otomatis (yang sedang diputar)',
      type: 'radio',
      checked: settings.mediaSource === 'auto',
      click: () => setSetting('mediaSource', 'auto'),
    },
    ...sessions.map((s) => ({
      label: `${appLabel(s.app)}${s.title ? ' · ' + s.title.slice(0, 40) : ''}${s.playing ? '  ▶' : ''}`,
      type: 'radio',
      checked: settings.mediaSource === s.app,
      click: () => setSetting('mediaSource', s.app),
    })),
    { type: 'separator' },
    { label: 'Pengaturan…', click: openSettings },
  ]);
  menu.popup({ window: win });
});

// ---------- shelf (files parked in the notch) ----------
const shelfFile = () => path.join(app.getPath('userData'), 'shelf.json');
let shelf = [];
const icons = new Map();
let fallbackIcon;

function loadShelf() {
  try {
    shelf = JSON.parse(fs.readFileSync(shelfFile(), 'utf8')).filter((p) => fs.existsSync(p));
  } catch {
    shelf = [];
  }
}
function saveShelf() {
  fs.writeFileSync(shelfFile(), JSON.stringify(shelf));
}
async function shelfItems() {
  return Promise.all(
    shelf.map(async (p) => {
      if (!icons.has(p)) {
        try {
          icons.set(p, await app.getFileIcon(p, { size: 'large' }));
        } catch {
          icons.set(p, nativeImage.createEmpty());
        }
      }
      return { path: p, name: path.basename(p) || p, icon: icons.get(p).toDataURL() };
    })
  );
}

ipcMain.handle('shelf:get', shelfItems);
ipcMain.handle('shelf:add', (_, paths) => {
  for (const p of paths) if (typeof p === 'string' && fs.existsSync(p) && !shelf.includes(p)) shelf.push(p);
  saveShelf();
  return shelfItems();
});
ipcMain.handle('shelf:remove', (_, p) => {
  shelf = shelf.filter((x) => x !== p);
  saveShelf();
  return shelfItems();
});
ipcMain.on('shelf:open', (_, p) => {
  if (shelf.includes(p)) shell.openPath(p);
});
ipcMain.on('shelf:reveal', (_, p) => {
  if (shelf.includes(p)) shell.showItemInFolder(p);
});
ipcMain.on('shelf:drag', (e, p) => {
  if (!shelf.includes(p)) return;
  const icon = icons.get(p);
  e.sender.startDrag({ file: p, icon: icon && !icon.isEmpty() ? icon : fallbackIcon });
});

// ---------- settings window ----------
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 620,
    height: 720,
    minWidth: 480,
    minHeight: 480,
    title: 'Pengaturan Lekuk',
    backgroundColor: '#111113',
    autoHideMenuBar: true,
    icon: pillIcon(32),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  settingsWin.loadFile('settings.html');
  settingsWin.on('closed', () => (settingsWin = null));
}

// ---------- tray ----------
function pillIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  const r = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inPill =
        y >= size * 0.3 && y < size * 0.7 && Math.hypot(Math.max(0, Math.abs(x + 0.5 - r) - size * 0.22), y + 0.5 - r) <= size * 0.2;
      if (inPill) px.fill(255, (y * size + x) * 4, (y * size + x) * 4 + 4);
    }
  }
  return nativeImage.createFromBitmap(px, { width: size, height: size });
}

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Pengaturan…', click: openSettings },
    {
      label: userHidden ? 'Tampilkan notch' : 'Sembunyikan notch',
      click: () => {
        userHidden = !userHidden;
        applyVisibility();
        tray.setContextMenu(trayMenu());
      },
    },
    { type: 'separator' },
    { label: 'Keluar', click: () => app.quit() },
  ]);
}

function buildTray() {
  tray = new Tray(pillIcon(16));
  tray.setToolTip('Lekuk');
  tray.setContextMenu(trayMenu());
  tray.on('double-click', openSettings);
}

app.whenReady().then(() => {
  if (!primaryInstance) return; // a second launch only asks the running one to open settings
  fallbackIcon = pillIcon(32);
  loadSettings();
  loadShelf();
  createWindow();
  buildTray();
  startHoverPoll();
  startBridge();
  startAiPoll();
});

app.on('second-instance', openSettings);
app.on('before-quit', () => {
  quitting = true;
  bridge?.kill();
});
app.on('window-all-closed', () => app.quit());
