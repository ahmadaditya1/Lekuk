const api = window.lekuk;
const $ = (s) => document.querySelector(s);
let cfg = {};

const LABELS = { ai: 'AI sedang bekerja', timer: 'Pomodoro', media: 'Musik / media' };
const RIM = [
  ['Putih', '#ffffff'],
  ['Biru', '#5ac8fa'],
  ['Ungu', '#bf5af2'],
  ['Hijau', '#30d158'],
  ['Pink', '#ff6fb5'],
  ['Oranye', '#ff9f0a'],
  ['Ikuti sampul lagu', 'accent'],
  ['Mati', 'off'],
];
const SWITCHES = ['openAtLogin', 'hideFullscreen', 'lyrics', 'lyricsInPill', 'hudVolume', 'hudCharge', 'sound', 'claude', 'codex'];
const TABS = ['focus', 'ai', 'clip', 'shelf', 'audio'];

function render() {
  for (const k of SWITCHES) $('#' + k).checked = !!cfg[k];
  for (const t of TABS) $('#tab-' + t).checked = cfg.tabs?.[t] !== false;
  $('#pill').value = cfg.pill;
  $('#scale').value = String(cfg.scale);
  $('#display').value = String(cfg.display);
  if (!$('#display').value) $('#display').value = 'primary';
  $('#offset').value = cfg.offset;
  $('#offset-val').textContent = cfg.offset ? `${cfg.offset > 0 ? '+' : ''}${cfg.offset} px dari tengah` : 'di tengah';
  $('#focusMin').value = cfg.focusMin;
  $('#breakMin').value = cfg.breakMin;

  const order = $('#priority');
  order.replaceChildren(
    ...cfg.priority.map((k, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<b>${i + 1}</b><span></span><button aria-label="Naikkan">↑</button><button aria-label="Turunkan">↓</button>`;
      li.querySelector('span').textContent = LABELS[k];
      const [up, down] = li.querySelectorAll('button');
      up.disabled = i === 0;
      down.disabled = i === cfg.priority.length - 1;
      up.onclick = () => move(i, -1);
      down.onclick = () => move(i, 1);
      return li;
    })
  );

  $('#rimColor').replaceChildren(
    ...RIM.map(([label, value]) => {
      const b = document.createElement('button');
      b.className = cfg.rimColor === value ? 'on' : '';
      const dot = document.createElement('i');
      dot.style.background =
        value === 'accent' ? 'conic-gradient(#ff6fb5, #ff9f0a, #30d158, #5ac8fa, #bf5af2, #ff6fb5)' : value === 'off' ? 'transparent' : value;
      b.append(dot, label);
      b.onclick = () => api.settingsSet('rimColor', value);
      return b;
    })
  );
}

function move(i, dir) {
  const p = [...cfg.priority];
  [p[i], p[i + dir]] = [p[i + dir], p[i]];
  api.settingsSet('priority', p);
}

for (const k of SWITCHES) $('#' + k).addEventListener('change', (e) => api.settingsSet(k, e.target.checked));
for (const t of TABS)
  $('#tab-' + t).addEventListener('change', (e) => api.settingsSet('tabs', { ...cfg.tabs, [t]: e.target.checked }));
$('#pill').addEventListener('change', (e) => api.settingsSet('pill', e.target.value));
$('#scale').addEventListener('change', (e) => api.settingsSet('scale', Number(e.target.value)));
$('#display').addEventListener('change', (e) => api.settingsSet('display', e.target.value));
$('#offset').addEventListener('input', (e) => api.settingsSet('offset', Number(e.target.value)));
$('#offset-center').addEventListener('click', () => api.settingsSet('offset', 0));
for (const [id, max] of [['focusMin', 180], ['breakMin', 60]]) {
  $('#' + id).addEventListener('change', (e) => {
    const v = Math.max(1, Math.min(max, Math.round(Number(e.target.value) || 1)));
    api.settingsSet(id, v);
  });
}
$('#reset').addEventListener('click', () => api.settingsReset());

api.onSettings((s) => {
  cfg = s;
  render();
});

Promise.all([api.displays(), api.settingsGet()]).then(([displays, s]) => {
  const sel = $('#display');
  const primary = document.createElement('option');
  primary.value = 'primary';
  primary.textContent = 'Layar utama';
  sel.append(primary);
  for (const d of displays) {
    const o = document.createElement('option');
    o.value = d.id;
    o.textContent = d.label;
    sel.append(o);
  }
  cfg = s;
  render();
});
