import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSongFile, toOpenLyrics, toChordPro } from '../js/songs.js';
import { addSong, emptyLibrary, searchSongs, shareable, displayName } from '../js/library.js';
import { expandSections } from '../js/lyrics.js';

// Public-domain words ("Amazing Grace"); the credit lines are test data.
const SONGSELECT = `Amazing Grace

Verse 1
Amazing grace how sweet the sound
That saved a wretch like me

Vamp
Praise GOD

CCLI Song # 22025
John Newton
© Public Domain
For use solely with the SongSelect® Terms of Use.  All rights reserved. www.ccli.com
CCLI License # 999999
`;

test('SongSelect text: title, labels, credits, no own licence number', () => {
  const s = parseSongFile('ag.txt', SONGSELECT);
  assert.equal(s.title, 'Amazing Grace');
  assert.equal(s.ccli, '22025');
  assert.equal(s.subtitle, 'John Newton · © Public Domain · CCLI Song # 22025');
  assert.deepEqual(expandSections(s.lyrics), ['Amazing grace how sweet the sound', 'That saved a wretch like me', 'Praise GOD']);
  assert.ok(!s.lyrics.includes('999999') && !s.subtitle.includes('999999'));
});

test('plain text uses the file name as title', () => {
  const s = parseSongFile('My Song.txt', 'one\ntwo');
  assert.equal(s.title, 'My Song');
  assert.equal(s.lyrics, 'one\ntwo');
});

test('ChordPro: chords and tabs removed, chorus recalled', () => {
  const s = parseSongFile('x.cho', '{title: T}\n{artist: A}\n{ccli: 1}\n{soc}\n[G]Holy [D]holy\n[G] [C]\n{eoc}\n{sot}\ne|--0--|\n{eot}\n{comment: Verse 1}\nLORD [Am]GOD\n\n{chorus}\n');
  assert.equal(s.title, 'T');
  assert.equal(s.subtitle, 'A · CCLI Song # 1');
  assert.deepEqual(expandSections(s.lyrics), ['Holy holy', 'LORD GOD', 'Holy holy']);
});

test('OpenLyrics: verse order, chords, two languages, round trip', () => {
  const xml = `<?xml version="1.0"?><song xmlns="http://openlyrics.info/namespace/2009/song" version="0.9">
<properties><titles><title>Gnade &amp; Frieden</title></titles><ccliNo>7</ccliNo><variant>Live</variant><verseOrder>v1 c v1</verseOrder></properties>
<lyrics><verse name="c" lang="de"><lines>Kehrvers</lines></verse><verse name="c" lang="en"><lines>Chorus line</lines></verse>
<verse name="v1" lang="de"><lines><chord name="G"/>Zeile eins<br/>Zeile <chord root="D">zwei</chord></lines></verse>
<verse name="v1" lang="en"><lines>Line one<br/>Line two</lines></verse></lyrics></song>`;
  const s = parseSongFile('g.xml', xml);
  assert.equal(s.title, 'Gnade & Frieden');
  assert.equal(s.version, 'Live');
  const sung = expandSections(s.lyrics);
  assert.deepEqual(sung, ['Zeile eins // Line one', 'Zeile zwei // Line two', 'Kehrvers // Chorus line', 'Zeile eins // Line one', 'Zeile zwei // Line two']);
  const again = parseSongFile('g.xml', toOpenLyrics(s));
  assert.deepEqual(expandSections(again.lyrics), sung);
  assert.equal(again.title, s.title);
  assert.equal(again.ccli, '7');
  assert.deepEqual(expandSections(parseSongFile('g.cho', toChordPro(s)).lyrics), sung);
});

test('files that are not songs are refused', () => {
  assert.throws(() => parseSongFile('a.xml', '<?xml version="1.0"?><other/>'), /not an OpenLyrics/);
  assert.throws(() => parseSongFile('a.txt', ''), /No lyrics/);
});

test('import never overwrites: identical is skipped, different becomes a version', () => {
  const lib = emptyLibrary();
  const a = addSong(lib, { title: 'T', lyrics: 'one' }, 'a');
  assert.equal(addSong(lib, { title: 't', lyrics: 'one\n' }, 'b').added, false);
  const c = addSong(lib, { title: 'T', lyrics: 'two' }, 'c');
  const d = addSong(lib, { title: 'T', lyrics: 'three' }, 'd');
  assert.equal(a.asVersion, false);
  assert.equal(c.asVersion, true);
  assert.equal(lib.songs[d.id].group, 'a');
  assert.deepEqual(['a', 'c', 'd'].map((id) => displayName(lib.songs[id])), ['T', 'T (Version 2)', 'T (Version 3)']);
});

test('search and free-to-share filter', () => {
  const lib = emptyLibrary();
  addSong(lib, { title: 'Alpha', lyrics: 'grace and peace', shareable: true }, 'a');
  addSong(lib, { title: 'Beta', lyrics: 'joy' }, 'b');
  lib.service = ['b', 'a'];
  assert.deepEqual(searchSongs(lib, 'PEACE grace').map((s) => s.id), ['a']);
  assert.deepEqual(Object.keys(shareable(lib).songs), ['a']);
  assert.deepEqual(shareable(lib).service, ['a']);
});
