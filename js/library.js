// Song library and sets of songs, kept in this browser (localStorage) and exportable as JSON.

const KEY = 'psws-library';

export function emptyLibrary() {
  return { songs: {}, sets: {}, set: null, deleted: {} };
}

export function loadLibrary(storage = globalThis.localStorage) {
  try {
    const lib = JSON.parse(storage.getItem(KEY) || 'null');
    if (lib && typeof lib.songs === 'object') {
      const { service, ...rest } = lib;
      const out = { ...emptyLibrary(), ...rest };
      // Before there were sets, there was one service order.
      if (!lib.sets && service?.length) newSet(out, { name: 'Service', date: '', songs: service });
      cleanSets(out);
      return out;
    }
  } catch { /* storage unavailable or damaged */ }
  return emptyLibrary();
}

/** Returns false when the browser refuses to store (private mode, quota). */
export function saveLibrary(lib, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(lib)); return true; } catch { return false; }
}

export const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** "Title (version)", so that versions of one song can be told apart. */
export const displayName = (song) => `${song.title || 'Untitled song'}${song.version ? ` (${song.version})` : ''}`;

export const sortedSongs = (lib) => Object.values(lib.songs).sort((a, b) => displayName(a).localeCompare(displayName(b), 'de'));

/** Songs containing every word of the query in title, version, credits or words. */
export function searchSongs(lib, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  return sortedSongs(lib).filter((s) => {
    const all = [s.title, s.version, s.subtitle, s.ccli, s.lyrics, s.translation].join('\n').toLowerCase();
    return words.every((w) => all.includes(w));
  });
}

/** Versions of one song share a group (the id of the first one). */
export const groupOf = (song) => song.group || song.id;

const same = (a, b) => String(a || '').trim().replace(/\r/g, '').toLowerCase() === String(b || '').trim().replace(/\r/g, '').toLowerCase();

/**
 * Add a song from a file. Nothing is overwritten: an identical song is skipped, a different
 * one with the same title or CCLI number becomes another version. Returns { id, added, asVersion }.
 */
export function addSong(lib, song, id = newId()) {
  const matches = Object.values(lib.songs).filter((s) => (song.ccli && s.ccli === song.ccli) || same(s.title, song.title));
  const twin = matches.find((s) => same(s.lyrics, song.lyrics) && same(s.translation, song.translation));
  if (twin) return { id: twin.id, added: false, asVersion: false };
  const entry = { ...song, id, updated: Date.now() };
  if (matches.length) {
    entry.group = groupOf(matches[0]);
    matches[0].group = entry.group;
    matches[0].updated = entry.updated;
    const used = new Set(Object.values(lib.songs).filter((s) => groupOf(s) === entry.group).map((s) => s.version || ''));
    let version = entry.version;
    for (let n = 2; !version || used.has(version); n++) version = `${entry.version ? `${entry.version} ` : 'Version '}${n}`;
    entry.version = version;
  }
  lib.songs[id] = entry;
  return { id, added: true, asVersion: matches.length > 0 };
}

/** The part of the library marked as free to share (public domain or own songs). */
export function shareable(lib) {
  const songs = Object.fromEntries(Object.entries(lib.songs).filter(([, s]) => s.shareable));
  return { songs };
}

// ---------- Sets: songs in the order they are sung, usually with a date ----------

/** The next Sunday (today, if it is one) as YYYY-MM-DD. */
export function nextSunday(from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + ((7 - from.getDay()) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Add a set and open it. */
export function newSet(lib, { name = '', date = nextSunday(), songs = [] } = {}) {
  const id = newId();
  lib.sets[id] = { id, name, date, songs: [...songs], updated: Date.now() };
  lib.set = id;
  return lib.sets[id];
}

export const currentSet = (lib) => lib.sets[lib.set] || null;

/** "Sun, 3 Jan 2027 · Christmas" */
export function setLabel(set) {
  const [y, m, d] = String(set.date || '').split('-').map(Number);
  const date = y ? new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return [date, set.name].filter(Boolean).join(' · ') || 'Set without a name';
}

/** Newest date first, sets without a date last. */
export const sortedSets = (lib) => Object.values(lib.sets).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.name || '').localeCompare(b.name || ''));

/** Has the song something to play: a YouTube video or a file? */
export const playable = (song) => !!(song && (song.youtube || song.media));

/** Only songs that exist, and an open set that exists. */
function cleanSets(lib) {
  for (const [id, s] of Object.entries(lib.sets)) {
    if (!s || !Array.isArray(s.songs)) delete lib.sets[id];
    else s.songs = s.songs.filter((song) => lib.songs[song]);
  }
  if (!lib.sets[lib.set]) lib.set = null;
}

/** Deleting is remembered, so that the song does not come back from the song folder. */
export function removeSong(lib, id) {
  delete lib.songs[id];
  lib.deleted[id] = Date.now();
  for (const s of Object.values(lib.sets)) {
    if (!s.songs.includes(id)) continue;
    s.songs = s.songs.filter((x) => x !== id);
    s.updated = Date.now();
  }
}

export function removeSet(lib, id) {
  delete lib.sets[id];
  lib.deleted[id] = Date.now();
  if (lib.set === id) lib.set = null;
}

/**
 * Take over what is newer in `other` (a file of the song folder), including deletions.
 * Returns the ids that changed.
 */
export function mergeNewest(lib, other) {
  const changed = [];
  for (const kind of ['songs', 'sets']) {
    for (const [id, theirs] of Object.entries(other[kind] || {})) {
      if (!theirs || (kind === 'songs' ? typeof theirs.lyrics !== 'string' : !Array.isArray(theirs.songs))) continue;
      const time = theirs.updated || 0;
      if (time <= (lib.deleted[id] || -1) || (lib[kind][id] && time <= (lib[kind][id].updated || 0))) continue;
      lib[kind][id] = { ...theirs, id };
      changed.push(id);
    }
  }
  for (const [id, time] of Object.entries(other.deleted || {})) {
    if (time > (lib.deleted[id] || 0)) lib.deleted[id] = time;
    for (const kind of ['songs', 'sets']) if (lib[kind][id] && (lib[kind][id].updated || 0) <= time) { delete lib[kind][id]; changed.push(id); }
  }
  return changed;
}

/** Merge an imported library file: songs and sets with the same id are replaced. */
export function mergeLibrary(lib, imported) {
  if (!imported || typeof imported.songs !== 'object') throw new Error('This is not a song library file.');
  let count = 0;
  for (const [id, song] of Object.entries(imported.songs)) {
    if (!song || typeof song.lyrics !== 'string') continue;
    const replaced = lib.songs[id];
    lib.songs[id] = { ...song, id };
    if (replaced) lib.songs[id].updated = Date.now(); // counts as the newest, also in the song folder
    if (lib.deleted?.[id]) { delete lib.deleted[id]; lib.songs[id].updated = Date.now(); } // wanted again
    count++;
  }
  for (const [id, set] of Object.entries(imported.sets || {})) {
    if (!set || !Array.isArray(set.songs)) continue;
    lib.sets[id] = { ...set, id, songs: set.songs.filter((s) => lib.songs[s]) };
    if (lib.deleted?.[id]) { delete lib.deleted[id]; lib.sets[id].updated = Date.now(); }
  }
  return count;
}
