// Song library and service order, kept in this browser (localStorage) and exportable as JSON.

const KEY = 'psws-library';

export function emptyLibrary() {
  return { songs: {}, service: [] };
}

export function loadLibrary(storage = globalThis.localStorage) {
  try {
    const lib = JSON.parse(storage.getItem(KEY) || 'null');
    if (lib && typeof lib.songs === 'object' && Array.isArray(lib.service)) {
      lib.service = lib.service.filter((id) => lib.songs[id]);
      return lib;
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
  return { songs, service: lib.service.filter((id) => songs[id]) };
}

/** Merge an imported library file: songs with the same id are replaced, the service order is kept. */
export function mergeLibrary(lib, imported) {
  if (!imported || typeof imported.songs !== 'object') throw new Error('This is not a song library file.');
  let count = 0;
  for (const [id, song] of Object.entries(imported.songs)) {
    if (!song || typeof song.lyrics !== 'string') continue;
    lib.songs[id] = { ...song, id };
    count++;
  }
  return count;
}
