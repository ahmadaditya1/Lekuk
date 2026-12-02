// Synced lyrics from LRCLIB (free, no key). Only the song title, artist, album and
// duration are sent.
const cache = new Map();
const HEADERS = { 'User-Agent': 'Lekuk/0.2 (desktop notch)' };

function parseLrc(lrc) {
  const lines = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text });
  }
  return lines.sort((a, b) => a.t - b.t);
}

// "Song (Official Video) [HD]" -> "Song"
const clean = (s = '') =>
  s
    .replace(/\s*[\(\[][^\)\]]*(official|video|audio|lyric|lirik|hd|4k|mv|visualizer|remaster)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+-\s+topic$/i, '')
    .trim();

async function getJson(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('lrclib ' + res.status);
  return res.json();
}

async function lookup({ title, artist, album, dur }) {
  const key = `${title}|${artist}`;
  if (cache.has(key)) return cache.get(key);

  let found = null;
  try {
    if (artist) {
      const q = new URLSearchParams({ track_name: title, artist_name: artist });
      if (album) q.set('album_name', album);
      if (dur > 0) q.set('duration', Math.round(dur));
      found = await getJson('https://lrclib.net/api/get?' + q);
    }
    if (!found?.syncedLyrics) {
      // browser players often put "Artist - Song" in the title and leave artist empty
      const q = new URLSearchParams({ q: clean(`${artist ? artist + ' ' : ''}${title}`) });
      const list = (await getJson('https://lrclib.net/api/search?' + q)) || [];
      found =
        list.find((x) => x.syncedLyrics && (!dur || Math.abs(x.duration - dur) < 4)) ||
        list.find((x) => x.syncedLyrics) ||
        null;
    }
  } catch {
    return null; // network trouble: try again next time the song comes up
  }

  const result = found?.syncedLyrics
    ? { synced: true, lines: parseLrc(found.syncedLyrics) }
    : { synced: false, lines: [] };
  cache.set(key, result);
  return result;
}

module.exports = { lookup };
