// Outside Electron (opened in a normal browser) a mock lets you preview the UI.
const api = window.lekuk || mockApi();

const $ = (s) => document.querySelector(s);
const el = {
  notch: $('#notch'),
  mini: $('#mini'),
  miniArt: $('#mini-art'),
  miniText: $('#mini-text'),
  miniTrail: $('#mini-trail'),
  miniRing: $('#mini-ring'),
  icoVol: $('#ico-vol use'),
  hudFill: $('#hud-fill'),
  media: $('#media'),
  mediaEmpty: $('#media-empty'),
  art: $('#art'),
  source: $('#source'),
  title: $('#title'),
  artist: $('#artist'),
  lyric: $('#lyric'),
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
  aiDot: $('#ai-dot'),
};

// width, height of each pill state
const SIZE = {
  idle: [196, 32],
  media: [268, 32],
  lyric: [440, 36],
  ai: [330, 32],
  timer: [250, 32],
  hud: [330, 38],
  notice: [390, 38],
  open: [640, 236],
};

const st = {
  hover: false,
  open: false,
  drag: false,
  tab: 'home',
  media: {},
  mediaAt: 0,
  lyrics: null,
  hud: null,
  ai: {},
  volume: null,
  devices: { output: [], input: [] },
  clip: null,
};
let cfg = {
  pill: 'auto',
  priority: ['ai', 'timer', 'media'],
  lyrics: true,
  lyricsInPill: true,
  hudVolume: true,
  hudCharge: true,
  tabs: { focus: true, ai: true, clip: true, shelf: true, audio: true },
  focusMin: 25,
  breakMin: 5,
  sound: true,
  rimColor: '#ffffff',
};
let openT, closeT, hudT, dragT;

// ---------- which activity owns the pill ----------
function active() {
  return {
    media: !!(st.media.title && st.media.playing),
    ai: aiWorking().length > 0,
    timer: timer.running,
  };
}

function currentKind() {
  if (st.open) return 'open';
  if (st.hud) return st.hud.kind;
  const a = active();
  let k = null;
  if (cfg.pill === 'media' && st.media.title) k = 'media';
  else if (cfg.pill !== 'auto' && a[cfg.pill]) k = cfg.pill;
  else k = (cfg.priority || []).find((x) => a[x]) || null;
  if (k === 'media' && cfg.lyrics && cfg.lyricsInPill && lyricNow() !== null) return 'lyric';
  return k || 'idle';
}

const MODE_OF = { volume: 'hud', charge: 'hud', notice: 'notice' };

function layout() {
  const kind = currentKind();
  const mode = MODE_OF[kind] || kind;
  el.notch.dataset.mode = mode;
  el.mini.dataset.kind = kind;
  const [w, h] = SIZE[mode];
  el.notch.style.width = w + 'px';
  el.notch.style.height = h + 'px';
  // collapsed: a slightly larger hover target so it is easy to hit
  const hit = mode === 'open' ? [w + 16, h + 8] : [w + 40, h + 10];
  if (hit.join() !== lastHit) {
    lastHit = hit.join();
    api.setHit(...hit);
  }
  renderPill(kind);
}
let lastHit = '';

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function renderPill(kind) {
  const m = el.mini;
  if (kind === 'media' || kind === 'lyric') {
    m.dataset.lead = 'art';
    if (kind === 'lyric') {
      const line = lyricNow() || '♪';
      if (el.miniText.textContent !== line) {
        el.miniText.textContent = line;
        el.miniText.classList.remove('swap');
        void el.miniText.offsetWidth;
        el.miniText.classList.add('swap');
      }
    }
  } else if (kind === 'ai') {
    const w = aiWorking();
    m.dataset.lead = 'ai';
    m.dataset.tool = w[0]?.tool || 'claude';
    setText(el.miniText, w.length > 1 ? `${w.length} agen AI bekerja` : `${w[0].tool === 'codex' ? 'Codex' : 'Claude'} · ${w[0].name}`);
  } else if (kind === 'timer') {
    m.dataset.lead = 'timer';
    m.dataset.phase = timer.phase;
    setText(el.miniText, timer.phase === 'focus' ? 'Fokus' : 'Istirahat');
    setText(el.miniTrail, fmtClock(timerLeft() / 1000));
    el.miniRing.style.strokeDashoffset = String(56.55 * (1 - timerLeft() / timerTotal()));
  } else if (kind === 'volume') {
    const v = st.volume || { level: 0, muted: false };
    m.dataset.lead = 'vol';
    el.icoVol.setAttribute('href', v.muted || v.level === 0 ? '#i-muted' : '#i-speaker');
    el.hudFill.style.width = (v.muted ? 0 : v.level) + '%';
    setText(el.miniTrail, v.muted ? 'Bisu' : String(v.level));
  } else if (kind === 'charge') {
    m.dataset.lead = st.hud.charging ? 'charge' : 'plug';
    setText(el.miniText, st.hud.charging ? 'Mengisi daya' : 'Pengisi daya dilepas');
    setText(el.miniTrail, st.hud.pct + '%');
  } else if (kind === 'notice') {
    m.dataset.lead = st.hud.lead;
    setText(el.miniText, st.hud.text);
  } else {
    m.dataset.lead = 'none';
  }
}

function showHud(hud, ms) {
  if (st.open) return;
  clearTimeout(hudT);
  st.hud = hud;
  layout();
  hudT = setTimeout(() => {
    st.hud = null;
    layout();
  }, ms);
}

// ---------- hover / open ----------
api.onHover((v) => {
  st.hover = v;
  clearTimeout(openT);
  clearTimeout(closeT);
  if (v) {
    openT = setTimeout(() => {
      st.open = true;
      st.hud = null;
      layout();
      onTabShown();
    }, 80);
  } else {
    closeT = setTimeout(() => {
      if (st.drag) return;
      st.open = false;
      layout();
    }, 300);
  }
});

el.notch.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  api.notchMenu();
});

// ---------- tabs ----------
function setTab(tab) {
  if (tab !== 'home' && cfg.tabs && cfg.tabs[tab] === false) tab = 'home';
  st.tab = tab;
  document.body.dataset.tab = tab;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  onTabShown();
}
function onTabShown() {
  if (!st.open) return;
  if (st.tab === 'clip') api.bridge('clip');
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
$('#btn-settings').addEventListener('click', () => api.openSettings());

// ---------- media ----------
function prettyApp(id = '') {
  let s = id.split('!').pop().replace(/\.exe$/i, '');
  s = s.split('.').pop().split('_')[0];
  if (/^[0-9A-F]{12,}$/i.test(s)) return 'Browser';
  const known = { ZuneMusic: 'Media Player', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', Spotify: 'Spotify', SpotifyMusic: 'Spotify' };
  return known[s] || s;
}

const fmtClock = (t) => {
  t = Math.max(0, Math.round(t));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

function mediaPos() {
  const m = st.media;
  if (!m.title) return 0;
  const p = m.pos + (m.playing ? (performance.now() - st.mediaAt) / 1000 : 0);
  return m.dur > 0 ? Math.min(m.dur, p) : p;
}

api.onMedia((m) => {
  const prev = st.media;
  st.media = m;
  st.mediaAt = performance.now();
  const has = !!m.title;
  document.body.dataset.playing = has && m.playing;
  el.media.hidden = !has;
  el.mediaEmpty.hidden = has;
  if (has) {
    const app = m.appName || prettyApp(m.app);
    setText(el.title, m.title);
    // no artist (videos, browser tabs): say where it plays instead of leaving a gap
    setText(el.artist, m.artist || `Diputar di ${app}`);
    el.artist.classList.toggle('from', !m.artist);
    setText(el.source, app);
  }
  // a new song: briefly announce it, unless something else owns the pill
  const kindNow = currentKind();
  if (has && m.playing && prev.title !== undefined && m.title !== prev.title && (kindNow === 'media' || kindNow === 'lyric' || kindNow === 'idle')) {
    showHud({ kind: 'notice', lead: 'art', text: m.artist ? `${m.title} — ${m.artist}` : m.title }, 3500);
  }
  tickMedia();
  layout();
});

// Cover art when the source sends one, otherwise the app's own icon.
const artWrap = $('#art-wrap');
const phIcon = $('#art-ph-icon');
let cover = '';
let appIcon = '';

function renderArt() {
  artWrap.dataset.ph = !cover;
  if (cover) el.art.src = cover;
  else el.art.removeAttribute('src');
  appIcon ? (phIcon.src = appIcon) : phIcon.removeAttribute('src');
  const mini = cover || appIcon;
  mini ? (el.miniArt.src = mini) : el.miniArt.removeAttribute('src');
  el.miniArt.classList.toggle('icon', !cover && !!appIcon);
  if (!cover && !appIcon) document.documentElement.style.setProperty('--accent', '#f2f2f7');
}

api.onArt((a) => {
  cover = a.data ? 'data:image/png;base64,' + a.data : '';
  renderArt();
});
api.onAppIcon((a) => {
  appIcon = a.data ? 'data:image/png;base64,' + a.data : '';
  renderArt();
});

const setAccentFrom = (img) => document.documentElement.style.setProperty('--accent', accentFrom(img));
el.art.addEventListener('load', () => setAccentFrom(el.art));
phIcon.addEventListener('load', () => {
  if (!cover) setAccentFrom(phIcon);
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
      if (s > score) {
        score = s;
        best = [d[i], d[i + 1], d[i + 2]];
      }
    }
    const lift = (v) => Math.round(v + (255 - v) * 0.25);
    return `rgb(${best.map(lift).join(',')})`;
  } catch {
    return '#f2f2f7';
  }
}

// lyrics
api.onLyrics((l) => {
  st.lyrics = l;
  layout();
});

function lyricNow() {
  const l = st.lyrics;
  const m = st.media;
  if (!l || !l.synced || !l.lines.length || !m.title || l.key !== `${m.title}|${m.artist}`) return null;
  const pos = mediaPos() + 0.25;
  let line = null;
  for (const x of l.lines) {
    if (x.t > pos) break;
    line = x.text;
  }
  return line === null ? null : line || '♪';
}

function tickMedia() {
  const m = st.media;
  if (!m.title || !(m.dur > 0)) {
    el.progress.dataset.off = 'true';
  } else {
    el.progress.dataset.off = 'false';
    const pos = mediaPos();
    el.fill.style.width = (pos / m.dur) * 100 + '%';
    setText(el.cur, fmtClock(pos));
    setText(el.dur, fmtClock(m.dur));
  }
  setText(el.lyric, cfg.lyrics ? lyricNow() || '' : '');
}
setInterval(() => {
  tickMedia();
  const k = currentKind();
  if (k === 'lyric' || k === 'media') layout();
}, 250);

el.source.addEventListener('click', () => api.notchMenu());
document.querySelectorAll('.ctl[data-cmd]').forEach((b) =>
  b.addEventListener('click', () => {
    api.bridge(b.dataset.cmd);
    if (b.dataset.cmd === 'toggle' && st.media.title) {
      // optimistic: flip the icon now, the real state follows shortly
      st.media.pos = mediaPos();
      st.mediaAt = performance.now();
      st.media.playing = !st.media.playing;
      document.body.dataset.playing = st.media.playing;
    }
  })
);

// ---------- clock, calendar, battery ----------
function tickClock() {
  const now = new Date();
  setText(el.clock, now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  setText(el.calDay, now.toLocaleDateString([], { weekday: 'long' }));
  setText(el.calDate, now.toLocaleDateString([], { day: 'numeric', month: 'long' }));
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const today = d.toDateString() === now.toDateString();
    days.push(`<span class="${today ? 'today' : ''}">${d.toLocaleDateString([], { weekday: 'narrow' })}<b>${d.getDate()}</b></span>`);
  }
  const html = days.join('');
  if (el.week.innerHTML !== html) el.week.innerHTML = html;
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
    b.addEventListener('chargingchange', () => {
      draw();
      if (cfg.hudCharge) showHud({ kind: 'charge', charging: b.charging, pct: Math.round(b.level * 100) }, 2600);
    });
  });
} else {
  el.batt.hidden = true;
}

// ---------- volume + audio devices ----------
const volInput = $('#vol');
let volDragging = false;
let volSendT = 0;

api.onVolume((v) => {
  const prev = st.volume;
  st.volume = v;
  if (!volDragging) {
    volInput.value = v.level;
    volInput.style.setProperty('--v', v.level + '%');
  }
  setText($('#vol-pct'), String(v.level));
  document.body.dataset.muted = v.muted;
  $('#mute-ico use').setAttribute('href', v.muted ? '#i-muted' : '#i-speaker');
  const changed = prev && (prev.level !== v.level || prev.muted !== v.muted);
  if (changed && cfg.hudVolume && !volDragging) showHud({ kind: 'volume' }, 1600);
  else if (st.hud?.kind === 'volume') layout();
});

volInput.addEventListener('input', () => {
  volDragging = true;
  volInput.style.setProperty('--v', volInput.value + '%');
  setText($('#vol-pct'), volInput.value);
  const now = performance.now();
  if (now - volSendT > 50) {
    volSendT = now;
    api.bridge('vol ' + volInput.value);
  }
});
volInput.addEventListener('change', () => {
  api.bridge('vol ' + volInput.value);
  volDragging = false;
});
$('#mute').addEventListener('click', () => api.bridge('mute ' + (st.volume?.muted ? '0' : '1')));

api.onDevices((d) => {
  st.devices = d;
  renderDevices();
});

function renderDevices() {
  for (const [key, node] of [['output', $('#dev-out')], ['input', $('#dev-in')]]) {
    const list = st.devices[key] || [];
    node.replaceChildren(
      ...list.map((dev) => {
        const b = document.createElement('button');
        b.className = 'dev' + (dev.default ? ' on' : '');
        b.title = dev.name;
        const dot = document.createElement('i');
        const name = document.createElement('span');
        name.textContent = dev.name;
        b.append(dot, name);
        b.addEventListener('click', () => {
          if (dev.default) return;
          list.forEach((x) => (x.default = x === dev));
          renderDevices();
          api.bridge('default ' + dev.id);
        });
        return b;
      })
    );
    if (!list.length) {
      const none = document.createElement('div');
      none.className = 'agent-none';
      none.textContent = 'Tidak ada perangkat';
      node.append(none);
    }
  }
}

// ---------- clipboard history (Win+V) ----------
function timeAgo(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'baru saja';
  if (s < 3600) return Math.floor(s / 60) + ' mnt lalu';
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
  return Math.floor(s / 86400) + ' hari lalu';
}

api.onClip((c) => {
  st.clip = c;
  const list = $('#clip-list');
  const empty = $('#clip-empty');
  empty.hidden = c.enabled && c.items.length > 0;
  setText($('#clip-empty-title'), c.enabled ? 'Riwayat clipboard kosong' : 'Riwayat clipboard belum aktif');
  setText(
    $('#clip-empty-sub'),
    c.enabled ? 'Sama dengan daftar Win+V. Salin sesuatu dan ia muncul di sini.' : 'Tekan Win+V lalu pilih Aktifkan, kemudian buka tab ini lagi.'
  );
  list.replaceChildren(
    ...c.items.map((it, n) => {
      const b = document.createElement('button');
      b.className = 'clip-item';
      b.style.animationDelay = n * 25 + 'ms';
      if (it.kind === 'text') {
        const p = document.createElement('p');
        p.textContent = it.text;
        b.append(p);
      } else {
        const k = document.createElement('span');
        k.className = 'kind';
        k.innerHTML = `<svg><use href="#${it.kind === 'image' ? 'i-image' : 'i-file'}"/></svg>`;
        k.append(it.kind === 'image' ? 'Gambar' : it.kind === 'files' ? 'Berkas' : 'Item lain');
        b.append(k);
      }
      const t = document.createElement('time');
      t.textContent = timeAgo(it.time);
      b.append(t);
      b.addEventListener('click', () => api.bridge('clipuse ' + it.i));
      return b;
    })
  );
});
api.onClipUsed(({ i }) => {
  const node = $('#clip-list').children[i];
  if (!node) return;
  node.classList.remove('copied');
  void node.offsetWidth;
  node.classList.add('copied');
});

// ---------- pomodoro ----------
const timer = { phase: 'focus', running: false, endsAt: 0, left: 25 * 60_000 };
const timerTotal = () => (timer.phase === 'focus' ? cfg.focusMin : cfg.breakMin) * 60_000;
const timerLeft = () => (timer.running ? Math.max(0, timer.endsAt - Date.now()) : timer.left);

const todayKey = () => 'rounds-' + new Date().toDateString();
function rounds() {
  try {
    return Number(localStorage.getItem(todayKey())) || 0;
  } catch {
    return 0;
  }
}
function addRound() {
  try {
    localStorage.setItem(todayKey(), String(rounds() + 1));
  } catch {}
}

function timerStart() {
  timer.endsAt = Date.now() + timer.left;
  timer.running = true;
  renderTimer();
}
function timerPause() {
  timer.left = timerLeft();
  timer.running = false;
  renderTimer();
}
function timerReset(phase = timer.phase) {
  timer.phase = phase;
  timer.running = false;
  timer.left = timerTotal();
  renderTimer();
}

function timerFinish() {
  const wasFocus = timer.phase === 'focus';
  if (wasFocus) addRound();
  chime();
  // a finished focus block rolls straight into the break; after a break you start yourself
  timerReset(wasFocus ? 'break' : 'focus');
  if (wasFocus) timerStart();
  st.hud = null;
  showHud({ kind: 'notice', lead: 'done', text: wasFocus ? 'Fokus selesai · waktunya istirahat' : 'Istirahat selesai · siap fokus lagi' }, 5000);
}

function renderTimer() {
  const left = timerLeft();
  document.body.dataset.pomo = timer.running ? 'on' : 'off';
  document.body.dataset.phase = timer.phase;
  setText($('#pomo-phase'), timer.phase === 'focus' ? 'Fokus' : 'Istirahat');
  setText($('#pomo-time'), fmtClock(left / 1000));
  $('#pomo-fill').style.width = (1 - left / timerTotal()) * 100 + '%';
  setText($('#pomo-rounds'), String(rounds()));
  document.querySelectorAll('#presets button').forEach((b) =>
    b.classList.toggle('on', Number(b.dataset.f) === cfg.focusMin && Number(b.dataset.b) === cfg.breakMin)
  );
  layout();
}

setInterval(() => {
  if (!timer.running) return;
  if (timerLeft() <= 0) timerFinish();
  else renderTimer();
}, 250);

$('#pomo-toggle').addEventListener('click', () => (timer.running ? timerPause() : timerStart()));
$('#pomo-reset').addEventListener('click', () => timerReset());
$('#pomo-skip').addEventListener('click', () => timerReset(timer.phase === 'focus' ? 'break' : 'focus'));
document.querySelectorAll('#presets button').forEach((b) =>
  b.addEventListener('click', () => {
    api.settingsSet('focusMin', Number(b.dataset.f));
    api.settingsSet('breakMin', Number(b.dataset.b));
  })
);

function chime() {
  if (!cfg.sound) return;
  try {
    const ac = new AudioContext();
    [[880, 0], [1318.5, 0.18]].forEach(([f, at]) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, ac.currentTime + at);
      g.gain.linearRampToValueAtTime(0.18, ac.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + at + 0.9);
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + at);
      o.stop(ac.currentTime + at + 1);
    });
    setTimeout(() => ac.close(), 1500);
  } catch {}
}

// ---------- AI agents ----------
let aiSeen = false;
let aiBusy = new Map();

function aiWorking() {
  const out = [];
  for (const s of st.ai.claude?.sessions || []) if (s.working) out.push({ tool: 'claude', ...s });
  for (const s of st.ai.codex?.sessions || []) if (s.working) out.push({ tool: 'codex', ...s });
  return out;
}

const fmtTokens = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' jt' : n >= 1e3 ? Math.round(n / 1e3) + 'rb' : String(n));

function fmtReset(ms) {
  const s = (ms - Date.now()) / 1000;
  if (s <= 0) return 'sudah reset';
  if (s < 3600) return `reset ${Math.ceil(s / 60)} mnt lagi`;
  if (s < 86400) return `reset ${Math.floor(s / 3600)} j ${Math.floor((s % 3600) / 60)} mnt lagi`;
  return 'reset ' + new Date(ms).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

api.onAi((snap) => {
  st.ai = snap;
  const working = aiWorking();
  const nowBusy = new Map(working.map((w) => [w.tool + w.id, w]));
  if (aiSeen) {
    for (const [id, w] of aiBusy) {
      if (!nowBusy.has(id)) {
        showHud({ kind: 'notice', lead: 'done', text: `${w.tool === 'codex' ? 'Codex' : 'Claude'} selesai · ${w.name}` }, 4500);
        break;
      }
    }
  }
  aiBusy = nowBusy;
  aiSeen = true;
  el.aiDot.hidden = working.length === 0;
  renderAgent('claude', snap.claude);
  renderAgent('codex', snap.codex);
  layout();
});

function renderAgent(tool, data) {
  const card = $('#card-' + tool);
  const state = $('#' + tool + '-state');
  const list = $('#' + tool + '-list');
  const foot = $('#' + tool + '-usage');
  card.hidden = data === undefined;
  if (data === undefined) return;
  if (!data) {
    setText(state, 'tidak terdeteksi');
    state.className = 'chip';
    list.innerHTML = `<div class="agent-none">${tool === 'claude' ? 'Claude Code' : 'Codex'} belum terpasang di komputer ini.</div>`;
    foot.replaceChildren();
    return;
  }
  const sessions = data.sessions || [];
  const busy = sessions.filter((s) => s.working).length;
  setText(state, busy ? `${busy} bekerja` : sessions.length ? 'siaga' : 'tidak aktif');
  state.className = 'chip' + (busy ? ' busy' : '');

  list.replaceChildren(
    ...sessions.slice(0, 3).map((s) => {
      const row = document.createElement('div');
      row.className = 'agent-row' + (s.working ? ' busy' : '');
      row.title = s.cwd;
      const dot = document.createElement('i');
      const name = document.createElement('span');
      name.textContent = s.name;
      row.append(dot, name);
      return row;
    })
  );
  if (!sessions.length) list.innerHTML = '<div class="agent-none">Tidak ada sesi yang berjalan</div>';

  if (tool === 'claude') {
    const t = data.tokens || {};
    foot.innerHTML =
      `<div class="stat"><span>Token 5 jam terakhir</span><b>${fmtTokens(t.fiveHours || 0)}</b></div>` +
      `<div class="stat"><span>Token hari ini</span><b>${fmtTokens(t.today || 0)}</b></div>`;
  } else {
    const l = data.limits;
    if (!l) {
      foot.innerHTML = '<div class="agent-none">Belum ada data kuota</div>';
      return;
    }
    foot.replaceChildren(...[['Batas 5 jam', l.fiveHours], ['Batas mingguan', l.weekly]].filter(([, x]) => x).map(([label, x]) => limitRow(label, x)));
  }
}

function limitRow(label, x) {
  const expired = x.resetsAt && x.resetsAt < Date.now();
  const used = expired ? 0 : Math.round(x.used || 0);
  const row = document.createElement('div');
  row.className = 'limit';
  row.dataset.high = used >= 75;
  row.dataset.full = used >= 95;
  row.innerHTML = `<div class="stat"><span></span><b>${used}%</b></div><span class="track"><span></span></span>`;
  row.querySelector('.stat span').textContent = `${label} · ${x.resetsAt ? fmtReset(x.resetsAt) : ''}`;
  row.querySelector('.track span').style.width = used + '%';
  return row;
}

// ---------- shelf ----------
function renderShelf(items) {
  setText(el.shelfCount, items.length ? String(items.length) : '');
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
      tile.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        api.shelfReveal(f.path);
      });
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
  if (!st.drag && e.dataTransfer.types.includes('Files') && cfg.tabs.shelf !== false) {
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
    if (!st.hover) {
      st.open = false;
      layout();
    }
  }, 150);
});
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  clearTimeout(dragT);
  setDrag(false);
  const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (paths.length) renderShelf(await api.shelfAdd(paths));
});

// ---------- rim glow ----------
// A line traced along the notch outline (ears included). It is lit around the
// cursor and gets brighter the closer the cursor is to the notch.
const EAR = 12;
const RIM_RANGE = 300; // px from the notch where the glow starts
const rim = {
  svg: $('#rim'),
  line: $('#rim-line'),
  glow: $('#rim-glow'),
  grad: $('#rim-grad'),
  stops: [...document.querySelectorAll('#rim-grad stop')],
};
let cursor = null;
let smooth = null;
let rimA = 0;
let rimRaf = 0;

function notchShape() {
  const b = el.notch.getBoundingClientRect();
  const rad = Math.min(parseFloat(getComputedStyle(el.notch).borderBottomLeftRadius) || 0, b.height - EAR, b.width / 2);
  return { L: b.left, R: b.right, h: b.bottom, rad };
}

function notchPath({ L, R, h, rad }) {
  const e = EAR;
  return (
    `M${L - e} 0 A${e} ${e} 0 0 1 ${L} ${e} ` +
    `L${L} ${h - rad} A${rad} ${rad} 0 0 0 ${L + rad} ${h} ` +
    `L${R - rad} ${h} A${rad} ${rad} 0 0 0 ${R} ${h - rad} ` +
    `L${R} ${e} A${e} ${e} 0 0 1 ${R + e} 0`
  );
}

function edgeDistance(p, { L, R, h }) {
  if (p.x >= L && p.x <= R && p.y <= h) return Math.min(p.x - L, R - p.x, h - p.y);
  const dx = Math.max(L - EAR - p.x, 0, p.x - (R + EAR));
  const dy = Math.max(p.y - h, 0);
  return Math.hypot(dx, dy);
}

function rimFrame() {
  rimRaf = 0;
  const on = cursor && cfg.rimColor !== 'off';
  if (on) {
    smooth = smooth ? { x: smooth.x + (cursor.x - smooth.x) * 0.35, y: smooth.y + (cursor.y - smooth.y) * 0.35 } : { ...cursor };
  }
  const shape = notchShape();
  // gentle falloff so the line is already clearly visible at mid distance
  const want = on ? Math.pow(Math.max(0, 1 - edgeDistance(smooth, shape) / RIM_RANGE), 1.1) : 0;
  rimA += (want - rimA) * 0.18;
  if (!on && rimA < 0.01) {
    rimA = 0;
    smooth = null;
    rim.svg.style.opacity = 0;
    return;
  }
  const d = notchPath(shape);
  rim.line.setAttribute('d', d);
  rim.glow.setAttribute('d', d);
  if (smooth) {
    rim.grad.setAttribute('cx', smooth.x);
    rim.grad.setAttribute('cy', Math.min(smooth.y, shape.h));
    rim.grad.setAttribute('r', 60 + 90 * rimA);
  }
  const color =
    cfg.rimColor === 'accent' ? getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#fff' : cfg.rimColor;
  for (const s of rim.stops) s.setAttribute('stop-color', color);
  rim.svg.style.opacity = rimA.toFixed(3);
  rimRaf = requestAnimationFrame(rimFrame);
}
const kickRim = () => {
  if (!rimRaf) rimRaf = requestAnimationFrame(rimFrame);
};
api.onCursor((p) => {
  cursor = p;
  kickRim();
});

// ---------- settings ----------
function applySettings(s) {
  if (!s) return;
  const prevTimer = [cfg.focusMin, cfg.breakMin];
  cfg = { ...cfg, ...s, tabs: { ...cfg.tabs, ...s.tabs } };
  document.querySelectorAll('.tab').forEach((b) => (b.hidden = b.dataset.tab !== 'home' && cfg.tabs[b.dataset.tab] === false));
  if (st.tab !== 'home' && cfg.tabs[st.tab] === false) setTab('home');
  if (!timer.running && (prevTimer[0] !== cfg.focusMin || prevTimer[1] !== cfg.breakMin)) timerReset();
  else renderTimer();
  if (!cfg.lyrics) setText(el.lyric, '');
  kickRim();
  layout();
}
api.onSettings(applySettings);

// ---------- start ----------
setTab('home');
timerReset('focus');
api.settingsGet().then(applySettings);
api.shelfGet().then(renderShelf);
api.bridge('devices');

// ---------- browser preview ----------
function mockApi() {
  const h = {};
  const on = (k) => (cb) => (h[k] = cb);
  const q = new URLSearchParams(location.search);
  setTimeout(() => {
    h.media?.({ title: 'Langit Sore', artist: 'Contoh Artis', app: 'Spotify.exe', playing: true, pos: 42, dur: 214, sessions: [] });
    h.lyrics?.({ key: 'Langit Sore|Contoh Artis', synced: true, lines: [{ t: 0, text: 'Baris pertama' }, { t: 40, text: 'Senja turun pelan di atas kota' }, { t: 60, text: 'Baris berikutnya' }] });
    h.volume?.({ level: 65, muted: false });
    h.devices?.({
      output: [{ id: '1', name: 'Headphones (Realtek Audio)', default: true }, { id: '2', name: 'Speakers (HDMI)', default: false }],
      input: [{ id: '3', name: 'Microphone Array (Realtek)', default: true }],
    });
    h.ai?.({
      claude: {
        sessions: [{ id: 'a', name: 'Notch UI component', cwd: 'E:\\Side Project\\Lekuk', working: q.has('busy') }, { id: 'b', name: 'Video penjelasan proyek', working: false }],
        tokens: { fiveHours: 412374, today: 980000 },
      },
      codex: { sessions: [], limits: { fiveHours: { used: 9, resetsAt: Date.now() + 7.2e6 }, weekly: { used: 39, resetsAt: Date.now() + 3.2e8 } } },
    });
    h.clip?.({
      enabled: true,
      items: [
        { i: 0, kind: 'text', text: 'E:\\Side Project', time: Date.now() - 4e5 },
        { i: 1, kind: 'text', text: 'https://github.com/contoh/repo.git', time: Date.now() - 9e5 },
        { i: 2, kind: 'image', text: '', time: Date.now() - 4e6 },
      ],
    });
    if (q.has('open')) h.hover?.(true);
    if (q.get('tab')) setTab(q.get('tab'));
  }, 50);
  document.addEventListener('mousemove', (e) => h.cursor?.({ x: e.clientX, y: e.clientY }));
  document.addEventListener('mouseleave', () => h.cursor?.(null));
  return {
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
    setHit() {},
    notchMenu() {},
    bridge() {},
    settingsGet: async () => ({ rimColor: q.get('rim') || '#ffffff', pill: q.get('pill') || 'auto' }),
    settingsSet() {},
    openSettings() {},
    pathOf: () => '',
    shelfGet: async () => [],
    shelfAdd: async () => [],
    shelfRemove: async () => [],
    shelfOpen() {},
    shelfReveal() {},
    shelfDrag() {},
  };
}
