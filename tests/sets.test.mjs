import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLibrary, loadLibrary, newSet, currentSet, sortedSets, setLabel, nextSunday, removeSong, removeSet, mergeNewest, mergeLibrary } from '../js/library.js';
import { SongFolder, SETS_FILE } from '../js/folder.js';
import { setupLink, readSetup } from '../js/setup.js';

const song = (id, title, updated = 1, more = {}) => ({ id, title, lyrics: `words of ${title}`, updated, ...more });

test('sets: next Sunday, order by date, songs that are gone', () => {
  assert.equal(nextSunday(new Date(2026, 11, 28)), '2027-01-03');
  assert.equal(nextSunday(new Date(2026, 11, 27)), '2026-12-27');
  const lib = emptyLibrary();
  lib.songs.a = song('a', 'A');
  const one = newSet(lib, { name: 'Christmas', date: '2026-12-25', songs: ['a', 'a'] });
  const two = newSet(lib, { date: '2027-01-03' });
  assert.equal(currentSet(lib), two);
  assert.deepEqual(sortedSets(lib), [two, one]);
  assert.equal(setLabel(one), 'Fri, 25 Dec 2026 · Christmas');
  removeSong(lib, 'a');
  assert.deepEqual(one.songs, []);
  removeSet(lib, two.id);
  assert.equal(currentSet(lib), null);
});

test('the earlier service order becomes a set', () => {
  const old = JSON.stringify({ songs: { a: song('a', 'A') }, service: ['a', 'gone'] });
  const lib = loadLibrary({ getItem: () => old });
  assert.deepEqual(currentSet(lib).songs, ['a']);
  assert.equal(lib.service, undefined);
});

test('the newest version of a song wins, deletions count', () => {
  const lib = emptyLibrary();
  lib.songs.a = song('a', 'mine', 5);
  assert.deepEqual(mergeNewest(lib, { songs: { a: song('a', 'old', 4), b: song('b', 'B', 3) } }), ['b']);
  assert.deepEqual(mergeNewest(lib, { songs: { a: song('a', 'new', 6) }, deleted: { b: 4 } }), ['a', 'b']);
  assert.deepEqual(Object.values(lib.songs).map((s) => s.title), ['new']);
  assert.deepEqual(mergeNewest(lib, { songs: { b: song('b', 'B', 3) } }), []); // stays deleted
  mergeLibrary(lib, { songs: { b: song('b', 'B', 3) } }); // but can be imported again
  assert.equal(lib.songs.b.title, 'B');
  assert.ok(lib.songs.b.updated > 4);
});

/** A folder in memory with the functions of the File System Access API that are used. */
function fakeFolder() {
  const files = new Map();
  let clock = 0;
  const entry = (name) => ({
    kind: 'file',
    getFile: async () => ({ lastModified: files.get(name).at, text: async () => files.get(name).text }),
    createWritable: async () => { let text = ''; return { write: async (t) => { text += t; }, close: async () => { files.set(name, { text, at: ++clock }); } }; },
  });
  return {
    name: 'Songs', files,
    async* entries() { for (const name of [...files.keys()]) yield [name, entry(name)]; },
    getFileHandle: async (name) => { if (!files.has(name)) files.set(name, { text: '', at: ++clock }); return entry(name); },
    removeEntry: async (name) => { files.delete(name); },
    put(name, text) { files.set(name, { text, at: ++clock }); },
  };
}

test('song folder: write, rename, delete, and pass on to another computer', async () => {
  const dir = fakeFolder();
  dir.put('T.json', '{"not":"ours"}');
  dir.put('broken.json', '{');
  const lib = emptyLibrary();
  lib.songs.a = song('a', 'T');
  lib.songs.b = song('b', 'Who/What?', 1, { version: 'Acoustic' });
  newSet(lib, { date: '2027-01-03', songs: ['b', 'a'] });
  const here = new SongFolder(dir);
  await here.read(lib);
  await here.write(lib);
  assert.deepEqual([...dir.files.keys()].sort(), [SETS_FILE, 'T 2.json', 'T.json', 'Who What (Acoustic).json', 'broken.json'].sort());
  assert.equal(dir.files.get('T.json').text, '{"not":"ours"}'); // other files are left alone

  const other = emptyLibrary();
  const there = new SongFolder(dir);
  await there.read(other);
  assert.deepEqual(Object.keys(other.songs).sort(), ['a', 'b']);
  assert.deepEqual(Object.values(other.sets)[0].songs, ['b', 'a']);

  other.songs.a = song('a', 'New name', 2);
  removeSong(other, 'b');
  await there.write(other);
  assert.deepEqual([...dir.files.keys()].sort(), ['New name.json', SETS_FILE, 'T.json', 'broken.json'].sort());
  await here.read(lib);
  assert.deepEqual(Object.values(lib.songs).map((s) => s.title), ['New name']);

  const before = JSON.stringify([...dir.files]);
  await here.write(lib);
  await there.write(other);
  assert.equal(JSON.stringify([...dir.files].map(([n]) => n)), JSON.stringify(JSON.parse(before).map(([n]) => n)));
});

test('setup link: round trip, no key, nothing odd accepted', () => {
  const link = setupLink('https://x.org/app/#old', { aiEngine: 'server', aiUrl: 'https://mac.example:8443', aiModel: 'qwen', aiStyle: 'würdig « »', aiKey: 'secret', sttUrl: '' });
  assert.match(link, /^https:\/\/x\.org\/app\/#ai=[\w-]+$/);
  assert.deepEqual(readSetup(new URL(link).hash), { aiEngine: 'server', aiUrl: 'https://mac.example:8443', aiModel: 'qwen', aiStyle: 'würdig « »' });
  assert.equal(readSetup('#ai=abc'), null);
  assert.equal(readSetup(new URL(setupLink('https://x.org', { aiUrl: 'javascript:alert(1)' })).hash), null);
});
