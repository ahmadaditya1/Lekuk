const { app, BrowserWindow, screen, ipcMain, shell, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

// The window is a fixed transparent canvas; the notch itself is drawn inside it.
const W = 720;
const H = 300;

let win = null;
let tray = null;
let media = null;
let quitting = false;
let hidden = false;
let hit = { w: 236, h: 40 };
let inside = false;

if (!app.requestSingleInstanceLock()) app.quit();

function place() {
  const d = screen.getPrimaryDisplay().bounds;
  win.setBounds({ x: Math.round(d.x + (d.width - W) / 2), y: d.y, width: W, height: H });
}

function createWindow() {
  win = new BrowserWindow({
    width: W,
    height: H,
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
  place();
  win.loadFile('index.html');
  screen.on('display-metrics-changed', place);
  screen.on('display-added', place);
  screen.on('display-removed', place);
}

// Mouse passes through the transparent area. We poll the cursor (this keeps working
// during OS drag-and-drop) and only catch the mouse while it is over the notch.
function startHoverPoll() {
  setInterval(() => {
    if (!win || hidden) return;
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const now = Math.abs(p.x - (b.x + b.width / 2)) <= hit.w / 2 && p.y >= b.y && p.y <= b.y + hit.h;
    if (now === inside) return;
    inside = now;
    win.setIgnoreMouseEvents(!now);
    win.webContents.send('hover', now);
  }, 40);
}

ipcMain.on('hit', (_, v) => {
  hit = { w: Number(v.w) || 200, h: Number(v.h) || 32 };
});

// ---- Now playing (PowerShell + Windows media session API) ----
function startMedia() {
  media = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'media.ps1')],
    { windowsHide: true }
  );
  let buf = '';
  media.stdout.setEncoding('utf8');
  media.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.type === 'media' || msg.type === 'art') win?.webContents.send(msg.type, msg);
      } catch {}
    }
  });
  media.on('exit', () => {
    media = null;
    if (!quitting) setTimeout(startMedia, 3000);
  });
}

ipcMain.on('media-cmd', (_, cmd) => {
  if (['toggle', 'next', 'prev'].includes(cmd)) media?.stdin.write(cmd + '\n');
});

// ---- Shelf (files parked in the notch) ----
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
ipcMain.handle('shelf:clear', () => {
  shelf = [];
  saveShelf();
  return [];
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

// ---- Tray ----
function pillIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  const r = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // white rounded pill, BGRA
      const inPill = y >= size * 0.3 && y < size * 0.7 && Math.hypot(Math.max(0, Math.abs(x + 0.5 - r) - size * 0.22), y + 0.5 - r) <= size * 0.2;
      if (inPill) px.fill(255, (y * size + x) * 4, (y * size + x) * 4 + 4);
    }
  }
  return nativeImage.createFromBitmap(px, { width: size, height: size });
}

function buildTray() {
  tray = new Tray(pillIcon(16));
  tray.setToolTip('Lekuk');
  const menu = () =>
    Menu.buildFromTemplate([
      {
        label: hidden ? 'Tampilkan notch' : 'Sembunyikan notch',
        click: () => {
          hidden = !hidden;
          hidden ? win.hide() : win.showInactive();
          tray.setContextMenu(menu());
        },
      },
      {
        label: 'Jalankan saat Windows mulai',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
      },
      { type: 'separator' },
      { label: 'Keluar', click: () => app.quit() },
    ]);
  tray.setContextMenu(menu());
}

app.whenReady().then(() => {
  fallbackIcon = pillIcon(32);
  loadShelf();
  createWindow();
  buildTray();
  startHoverPoll();
  startMedia();
});

app.on('before-quit', () => {
  quitting = true;
  media?.kill();
});
app.on('window-all-closed', () => app.quit());
