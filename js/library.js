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

export const sortedSongs = (lib) => Object.values(lib.songs).sort((a, b) => (a.title || '').localeCompare(b.title || '', 'de'));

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
