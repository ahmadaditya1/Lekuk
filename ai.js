// Reads what Claude Code and Codex already write to disk. Nothing is sent anywhere
// and no login tokens are touched.
//
// Claude Code: ~/.claude/sessions/<pid>.json has each running session's status
//              ("busy" while it works) and name. ~/.claude/projects/**/*.jsonl has
//              token usage per reply. Plan-limit percentages are not stored locally.
// Codex:       ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl has task_started /
//              task_complete events and rate_limits (5-hour and weekly % used).
const fs = require('fs');
const path = require('path');
const os = require('os');

const HOME = os.homedir();
const CLAUDE = path.join(HOME, '.claude');
const CODEX = path.join(HOME, '.codex');

const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
const tail = (file, bytes) => {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
};
const head = (file, bytes) => {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.toString('utf8', 0, n);
  } finally {
    fs.closeSync(fd);
  }
};

// ---------- Claude Code ----------
function claudeSessions() {
  const dir = path.join(CLAUDE, 'sessions');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return null; // Claude Code not installed
  }
  const out = [];
  for (const f of files) {
    const s = readJson(path.join(dir, f));
    if (!s || !s.pid || !alive(s.pid)) continue;
    out.push({
      id: s.sessionId || String(s.pid),
      name: s.name || path.basename(s.cwd || '') || 'Claude Code',
      cwd: s.cwd || '',
      status: s.status || 'idle',
      working: s.status === 'busy',
      updatedAt: s.updatedAt || 0,
    });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

// Token totals (input + output + cache writes; cache reads are left out because
// they are cheap and would dwarf everything else).
let claudeTokens = { fiveHours: 0, today: 0, at: 0 };
function claudeUsage() {
  const now = Date.now();
  if (now - claudeTokens.at < 60_000) return claudeTokens;
  const since5h = now - 5 * 3600_000;
  const midnight = new Date().setHours(0, 0, 0, 0);
  const from = Math.min(since5h, midnight);
  const seen = new Set();
  let fiveHours = 0;
  let today = 0;

  const root = path.join(CLAUDE, 'projects');
  let dirs = [];
  try {
    dirs = fs.readdirSync(root);
  } catch {}
  for (const d of dirs) {
    let files = [];
    try {
      files = fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const f of files) {
      const file = path.join(root, d, f);
      let st;
      try {
        st = fs.statSync(file);
      } catch {
        continue;
      }
      if (st.mtimeMs < from) continue;
      let text = '';
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      for (const line of text.split('\n')) {
        if (!line.includes('"usage"')) continue;
        let row;
        try {
          row = JSON.parse(line);
        } catch {
          continue;
        }
        const u = row.message?.usage;
        const t = Date.parse(row.timestamp);
        if (!u || !(t >= from)) continue;
        const key = (row.message.id || '') + (row.requestId || '');
        if (key && seen.has(key)) continue;
        seen.add(key);
        const n = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0);
        if (t >= since5h) fiveHours += n;
        if (t >= midnight) today += n;
      }
    }
  }
  claudeTokens = { fiveHours, today, at: now };
  return claudeTokens;
}

// ---------- Codex ----------
function codexFiles() {
  const root = path.join(CODEX, 'sessions');
  if (!fs.existsSync(root)) return null;
  const files = [];
  // today and the two days before are enough to find live work and the latest limits
  for (let back = 0; back < 3; back++) {
    const d = new Date(Date.now() - back * 86400_000);
    const dir = path.join(root, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue;
      const file = path.join(dir, n);
      try {
        files.push({ file, mtime: fs.statSync(file).mtimeMs });
      } catch {}
    }
  }
  return files.sort((a, b) => b.mtime - a.mtime);
}

let codexLimits = null;
function codexState() {
  const files = codexFiles();
  if (!files) return null;
  const sessions = [];
  const now = Date.now();
  for (const { file, mtime } of files.slice(0, 8)) {
    let text;
    try {
      text = tail(file, 256 * 1024);
    } catch {
      continue;
    }
    const started = text.lastIndexOf('"type":"task_started"');
    const done = Math.max(text.lastIndexOf('"type":"task_complete"'), text.lastIndexOf('"type":"turn_aborted"'));
    // a crashed run never writes task_complete; give up on it after 15 min of silence
    const working = started > done && now - mtime < 15 * 60_000;

    if (!codexLimits || mtime > codexLimits.mtime) {
      const i = text.lastIndexOf('"rate_limits"');
      if (i >= 0) {
        const lineStart = text.lastIndexOf('\n', i) + 1;
        const lineEnd = text.indexOf('\n', i);
        try {
          const row = JSON.parse(text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd));
          const rl = findKey(row, 'rate_limits');
          if (rl) codexLimits = { mtime, primary: rl.primary || null, secondary: rl.secondary || null };
        } catch {}
      }
    }

    if (now - mtime > 6 * 3600_000) continue;
    let cwd = '';
    try {
      cwd = (head(file, 8192).match(/"cwd":"((?:[^"\\]|\\.)*)"/) || [])[1] || '';
      cwd = JSON.parse(`"${cwd}"`);
    } catch {}
    sessions.push({ id: path.basename(file), name: path.basename(cwd) || 'Codex', cwd, working, updatedAt: mtime });
  }
  const limit = (l) => l && { used: l.used_percent, windowMin: l.window_minutes, resetsAt: l.resets_at ? l.resets_at * 1000 : null };
  return {
    sessions,
    limits: codexLimits ? { fiveHours: limit(codexLimits.primary), weekly: limit(codexLimits.secondary) } : null,
  };
}

function findKey(obj, key) {
  if (!obj || typeof obj !== 'object') return null;
  if (key in obj) return obj[key];
  for (const v of Object.values(obj)) {
    const r = findKey(v, key);
    if (r) return r;
  }
  return null;
}

function snapshot({ claude = true, codex = true } = {}) {
  const out = {};
  if (claude) {
    const sessions = claudeSessions();
    out.claude = sessions ? { sessions, tokens: claudeUsage() } : null;
  }
  if (codex) out.codex = codexState();
  return out;
}

module.exports = { snapshot };
