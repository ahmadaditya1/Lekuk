// Outside Electron (opened in a normal browser) a small mock lets you preview the UI.
const api = window.lekuk || mockApi();

const $ = (s) => document.querySelector(s);
const el = {
  notch: $('#notch'),
  miniArt: $('#mini-art'),
  miniText: $('#mini-text'),
  media: $('#media'),
  empty: $('#media-empty'),
  art: $('#art'),
  source: $('#source'),
  title: $('#title'),
  artist: $('#artist'),
  progress: $('#progress'),
  fill: $('#bar-fill'),
  cur: $('#t-cur'),
  dur: $('#t-dur'),
  clock: $('#clock'),
  batt: $('#batt'),
  battFill: $('#batt-fill'),
  battPct: $('#batt-pct'),
  calDay: $('#cal-day'),
  calDate: $('#cal-date'),
  week: $('#week'),
  shelf: $('#shelf-list'),
  shelfEmpty: $('#shelf-empty'),
  shelfCount: $('#shelf-count'),
};

// width, height of each state
const SIZE = { idle: [196, 32], live: [268, 32], pulse: [372, 40], open: [620, 214] };

const st = { hover: false, open: false, pulse: false, drag: false, media: {}, mediaAt: 0, shelf: [] };
let openT, closeT, pulseT, dragT;

// ---------- layout ----------
function mode() {
  if (st.open) return 'open';
  if (st.pulse) return 'pulse';
  if (st.media.title && st.media.playing) return 'live';
  return 'idle';
}

function layout() {
  const m = mode();
  const [w, h] = SIZE[m];
  el.notch.dataset.mode = m;
  el.notch.style.width = w + 'px';
  el.notch.style.height = h + 'px';
  // collapsed: a slightly larger hover target so it is easy to hit
  api.setHit(m === 'open' ? w + 16 : w + 40, m === 'open' ? h + 8 : h + 10);
}

function setTab(tab) {
  document.body.dataset.tab = tab;
}

api.onHover((v) => {
  st.hover = v;
  clearTimeout(openT);
  clearTimeout(closeT);
  if (v) {
    openT = setTimeout(() => { st.open = true; layout(); }, 80);
  } else {
    closeT = setTimeout(() => {
      if (st.drag) return;
      st.open = false;
      layout();
    }, 300);
  }
});

document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

// ---------- media ----------
function prettyApp(id = '') {
  let s = id.split('!').pop().replace(/\.exe$/i, '');
  s = s.split('.').pop().split('_')[0];
  const known = { ZuneMusic: 'Media Player', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', Spotify: 'Spotify', SpotifyMusic: 'Spotify' };
  if (/^[0-9A-F]{12,}$/i.test(s)) return 'Browser'; // installed web apps report a hash
  return known[s] || s;
}

const fmt = (t) => {
  t = Math.max(0, Math.floor(t));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

api.onMedia((m) => {
  const prev = st.media.title;
  st.media = m;
  st.mediaAt = performance.now();
  const has = !!m.title;
  document.body.dataset.playing = has && m.playing;
  el.media.hidden = !has;
  el.empty.hidden = has;
  if (has) {
    el.title.textContent = m.title;
    el.artist.textContent = m.artist || '';
    el.source.textContent = prettyApp(m.app);
    el.miniText.textContent = m.artist ? `${m.title} — ${m.artist}` : m.title;
  }
  // a new song: briefly widen the pill to announce it
  if (has && m.title !== prev && prev !== undefined && !st.open) {
    st.pulse = true;
    clearTimeout(pulseT);
    pulseT = setTimeout(() => { st.pulse = false; layout(); }, 3500);
  }
  tickProgress();
  layout();
});

api.onArt((a) => {
  const src = a.data ? 'data:image/png;base64,' + a.data : '';
  for (const img of [el.art, el.miniArt]) src ? (img.src = src) : img.removeAttribute('src');
  if (!src) document.documentElement.style.setProperty('--accent', '#f2f2f7');
});

el.art.addEventListener('load', () => {
  const c = accentFrom(el.art);
  document.documentElement.style.setProperty('--accent', c);
});

// Most vivid colour of the cover, lifted a bit so it reads on black.
function accentFrom(img) {
  try {
    const n = 16;
    const cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0, n, n);
    const d = ctx.getImageData(0, 0, n, n).data;
    let best = [242, 242, 247];
    let score = 0.12;
    for (let i = 0; i < d.length; i += 4) {
      const mx = Math.max(d[i], d[i + 1], d[i + 2]);
      const mn = Math.min(d[i], d[i + 1], d[i + 2]);
      const s = mx ? ((mx - mn) / mx) * (mx / 255) : 0;
      if (s > score) { score = s; best = [d[i], d[i + 1], d[i + 2]]; }
    }
    const lift = (v) => Math.round(v + (255 - v) * 0.25);
    return `rgb(${best.map(lift).join(',')})`;
  } catch {
    return '#f2f2f7';
  }
}

function tickProgress() {
  const m = st.media;
  if (!m.title || !(m.dur > 0)) { el.progress.dataset.off = 'true'; return; }
  el.progress.dataset.off = 'false';
  const pos = Math.min(m.dur, m.pos + (m.playing ? (performance.now() - st.mediaAt) / 1000 : 0));
  el.fill.style.width = (pos / m.dur) * 100 + '%';
  el.cur.textContent = fmt(pos);
  el.dur.textContent = fmt(m.dur);
}
setInterval(tickProgress, 500);

document.querySelectorAll('.ctl').forEach((b) =>
  b.addEventListener('click', () => {
    api.media(b.dataset.cmd);
    if (b.dataset.cmd === 'toggle' && st.media.title) {
      // optimistic: flip the icon now, the real state follows shortly
      st.media.playing = !st.media.playing;
      document.body.dataset.playing = st.media.playing;
    }
  })
);

// ---------- clock, calendar, battery ----------
function tickClock() {
  const now = new Date();
  el.clock.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  el.calDay.textContent = now.toLocaleDateString([], { weekday: 'long' });
  el.calDate.textContent = now.toLocaleDateString([], { day: 'numeric', month: 'long' });

  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const today = d.toDateString() === now.toDateString();
    const label = d.toLocaleDateString([], { weekday: 'narrow' });
    days.push(`<span class="${today ? 'today' : ''}">${label}<b>${d.getDate()}</b></span>`);
  }
  el.week.innerHTML = days.join('');
}
tickClock();
setInterval(tickClock, 1000);

if (navigator.getBattery) {
  navigator.getBattery().then((b) => {
    const draw = () => {
      const pct = Math.round(b.level * 100);
      el.battPct.textContent = pct + '%';
      el.battFill.style.width = pct + '%';
      el.batt.dataset.low = pct <= 20 && !b.charging;
      el.batt.dataset.charging = b.charging && pct < 100;
    };
    draw();
    b.addEventListener('levelchange', draw);
    b.addEventListener('chargingchange', draw);
  });
} else {
  el.batt.hidden = true;
}

// ---------- shelf ----------
function renderShelf(items) {
  st.shelf = items;
  el.shelfCount.textContent = items.length || '';
  el.shelfEmpty.hidden = items.length > 0;
  el.shelf.replaceChildren(
    ...items.map((f) => {
      const tile = document.createElement('div');
      tile.className = 'file';
      tile.draggable = true;
      tile.title = f.path;

      const img = document.createElement('img');
      img.src = f.icon;
      const name = document.createElement('span');
      name.textContent = f.name;
      const x = document.createElement('button');
      x.className = 'x';
      x.textContent = '×';
      x.setAttribute('aria-label', 'Hapus dari rak');

      x.addEventListener('click', async (e) => {
        e.stopPropagation();
        renderShelf(await api.shelfRemove(f.path));
      });
      tile.addEventListener('dblclick', () => api.shelfOpen(f.path));
      tile.addEventListener('contextmenu', () => api.shelfReveal(f.path));
      tile.addEventListener('dragstart', (e) => {
        e.preventDefault();
        api.shelfDrag(f.path);
      });
      tile.append(img, name, x);
      return tile;
    })
  );
}

function setDrag(v) {
  st.drag = v;
  document.body.dataset.drag = v;
}

document.addEventListener('dragover', (e) => {
  e.preventDefault();
  clearTimeout(dragT);
  if (!st.drag && e.dataTransfer.types.includes('Files')) {
    setDrag(true);
    setTab('shelf');
    st.open = true;
    layout();
  }
});
document.addEventListener('dragleave', () => {
  clearTimeout(dragT);
  dragT = setTimeout(() => {
    setDrag(false);
    if (!st.hover) { st.open = false; layout(); }
  }, 150);
});
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  clearTimeout(dragT);
  setDrag(false);
  const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (paths.length) renderShelf(await api.shelfAdd(paths));
});

api.shelfGet().then(renderShelf);
layout();

// ---------- browser preview ----------
function mockApi() {
  const handlers = {};
  const on = (k) => (cb) => (handlers[k] = cb);
  setTimeout(() => {
    handlers.media?.({ title: 'Langit Sore', artist: 'Contoh Artis', app: 'Spotify.exe', playing: true, pos: 42, dur: 214 });
    const p = new URLSearchParams(location.search);
    if (p.has('open')) handlers.hover?.(true);
    if (p.get('tab')) setTab(p.get('tab'));
  }, 50);
  return {
    onHover: on('hover'),
    onMedia: on('media'),
    onArt: on('art'),
    setHit() {},
    media() {},
    pathOf: () => '',
    shelfGet: async () => [],
    shelfAdd: async () => [],
    shelfRemove: async () => [],
    shelfOpen() {},
    shelfReveal() {},
    shelfDrag() {},
  };
}
