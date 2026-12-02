// Renders the SVG icons in assets/ to PNG with Electron's own Chromium.
// Run: npm run icons
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const JOBS = [
  ['assets/logo.svg', 'assets/icon.png', 256],
  ['assets/logo.svg', 'assets/icon-512.png', 512],
  ['assets/tray.svg', 'assets/tray.png', 16],
  ['assets/tray.svg', 'assets/tray@2x.png', 32],
];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<canvas></canvas>');
  for (const [src, out, size] of JOBS) {
    const svg = Buffer.from(fs.readFileSync(path.join(root, src))).toString('base64');
    const png = await win.webContents.executeJavaScript(`new Promise((done, fail) => {
      const img = new Image();
      img.onload = () => {
        const c = document.querySelector('canvas');
        c.width = c.height = ${size};
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, ${size}, ${size});
        ctx.drawImage(img, 0, 0, ${size}, ${size});
        done(c.toDataURL('image/png'));
      };
      img.onerror = () => fail('could not load ${src}');
      img.src = 'data:image/svg+xml;base64,${svg}';
    })`);
    fs.writeFileSync(path.join(root, out), Buffer.from(png.split(',')[1], 'base64'));
    console.log('wrote', out, size + 'px');
  }
  app.quit();
});
