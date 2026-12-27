// Saving songs into a folder on the computer: one .json file per song and one for the sets.
// The folder is read as well, so songs changed on another computer (iCloud Drive, Nextcloud …)
// arrive here; the newest version of a song wins. Needs Chrome or Edge.
import { displayName, mergeNewest } from './library.js';

export const canUseFolder = () => 'showDirectoryPicker' in globalThis;

const APP = 'praise-songs-with-subs';
export const SETS_FILE = 'Song sets.json';
const fileTitle = (song) => displayName(song).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100) || 'Song';

export class SongFolder {
  constructor(handle) {
    this.handle = handle;
    this.files = new Map(); // song id -> { name, updated }
    this.taken = new Set(); // all file names in the folder, in small letters
    this.seen = new Map(); // file name -> lastModified, to read only what changed
    this.sets = null; // what the sets file holds
    this.queue = Promise.resolve();
  }

  get name() { return this.handle.name; }

  /** 'granted' | 'prompt' | 'denied'; with ask, the browser asks the user (needs a click). */
  async permission(ask = false) {
    const mode = { mode: 'readwrite' };
    const now = await (this.handle.queryPermission?.(mode) ?? 'granted');
    return ask && now !== 'granted' ? this.handle.requestPermission(mode) : now;
  }

  /** One thing at a time, also after a failure. */
  #next(work) {
    const done = this.queue.then(work);
    this.queue = done.catch(() => {});
    return done;
  }

  /** Read new and changed files into the library. Returns the ids that changed there. */
  read(lib) {
    return this.#next(async () => {
      const changed = [];
      const names = new Set();
      for await (const [name, entry] of this.handle.entries()) {
        names.add(name.toLowerCase());
        if (entry.kind !== 'file' || !/\.json$/i.test(name)) continue;
        const file = await entry.getFile();
        if (this.seen.get(name) === file.lastModified) continue;
        let data;
        try { data = JSON.parse(await file.text()); } catch { continue; } // half synchronised, or not ours: look again next time
        this.seen.set(name, file.lastModified);
        if (data?.app !== APP) continue;
        if (name === SETS_FILE) this.sets = JSON.stringify({ sets: data.sets || {}, deleted: data.deleted || {} });
        const own = Object.values(data.songs || {});
        if (name !== SETS_FILE && own.length === 1 && own[0]?.id) this.files.set(own[0].id, { name, updated: own[0].updated || 0 });
        changed.push(...mergeNewest(lib, data));
      }
      this.taken = names;
      return changed;
    });
  }

  /** Write songs and sets that are newer than their file, and remove the files of deleted songs. */
  write(lib) {
    return this.#next(async () => {
      for (const [id, file] of [...this.files]) if (!lib.songs[id] && lib.deleted?.[id]) { await this.#remove(file.name); this.files.delete(id); }
      for (const song of Object.values(lib.songs)) {
        const old = this.files.get(song.id);
        const updated = song.updated || 0;
        if (old && old.updated >= updated) continue;
        const name = this.#nameFor(song, old?.name);
        await this.#put(name, { app: APP, version: 1, songs: { [song.id]: song } });
        this.files.set(song.id, { name, updated });
        if (old && old.name !== name) await this.#remove(old.name);
      }
      const sets = { sets: lib.sets || {}, deleted: lib.deleted || {} };
      const json = JSON.stringify(sets);
      if (json !== this.sets && (this.sets || Object.keys(sets.sets).length || Object.keys(sets.deleted).length)) {
        await this.#put(SETS_FILE, { app: APP, version: 1, songs: {}, ...sets });
        this.sets = json;
      }
    });
  }

  /** "Title (Version).json"; a number is added when another file already has that name. */
  #nameFor(song, old) {
    const title = fileTitle(song);
    for (let n = 1; ; n++) {
      const name = `${title}${n > 1 ? ` ${n}` : ''}.json`;
      if (old && name.toLowerCase() === old.toLowerCase()) return old;
      if (name !== SETS_FILE && !this.taken.has(name.toLowerCase())) return name;
    }
  }

  async #put(name, data) {
    const entry = await this.handle.getFileHandle(name, { create: true });
    const out = await entry.createWritable();
    await out.write(JSON.stringify(data, null, 2));
    await out.close();
    this.taken.add(name.toLowerCase());
    this.seen.set(name, (await entry.getFile()).lastModified);
  }

  async #remove(name) {
    await this.handle.removeEntry(name).catch((err) => { if (err.name !== 'NotFoundError') throw err; });
    this.taken.delete(name.toLowerCase());
    this.seen.delete(name);
  }
}
