import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetLines, joinSheet, editLine, editTranslation } from '../js/sheet.js';
import { parseLyrics, pairTranslation, applyTranslations } from '../js/lyrics.js';

const SHEET = 'Verse 1\r\nHoly is the LORD x2\r\n  We sing // Wir singen\r\n\r\nChorus\r\nHalleluja\r\n\r\nChorus x2\r\n';

test('a sheet is put back exactly as it was', () => {
  for (const s of [SHEET, '[00:01.00]a // b\n[ti:X]\n', '1\n00:00:01,000 --> 00:00:02,000\nHello\nworld\n', '']) assert.equal(joinSheet(sheetLines(s)), s);
});

test('editing a line changes it everywhere and keeps labels, repeats and times', () => {
  const cues = parseLyrics(SHEET).cues;
  cues.forEach((c, i) => { c.t = i; });
  const out = editLine(SHEET, cues, 'Holy is the LORD', 'Holy is our LORD');
  assert.equal(out, SHEET.replace('the LORD', 'our LORD'));
  assert.deepEqual(cues.slice(0, 2), [{ t: 0, text: 'Holy is our LORD' }, { t: 1, text: 'Holy is our LORD' }]);
  assert.equal(editLine(SHEET, cues, 'Halleluja', '  '), SHEET); // an empty line is ignored
});

test('translation behind the line', () => {
  const cues = parseLyrics(SHEET).cues;
  assert.match(editTranslation(SHEET, '', cues, 'We sing', 'Wir singen Dir').lyrics, / {2}We sing \/\/ Wir singen Dir\r\n/);
  assert.equal(cues.find((c) => c.text === 'We sing').tr, 'Wir singen Dir');
  assert.match(editTranslation(SHEET, '', cues, 'Holy is the LORD', 'Heilig').lyrics, /Holy is the LORD \/\/ Heilig x2/);
  assert.match(editTranslation(SHEET, '', cues, 'We sing', '').lyrics, / {2}We sing\r\n/);
});

test('translation in its own sheet: by position, else merged into the lyrics', () => {
  const lyrics = 'Verse\na\nb\n\nChorus\nc', translation = 'Verse\nx\nx\n\nChorus\nz';
  const out = editTranslation(lyrics, translation, [], 'b', 'y');
  assert.deepEqual(out, { lyrics, translation: 'Verse\nx\ny\n\nChorus\nz' });
  const removed = editTranslation(lyrics, translation, [], 'b', '');
  assert.deepEqual(removed, { lyrics: 'Verse\na // x\nb\n\nChorus\nc // z', translation: '' });
  const cues = parseLyrics(removed.lyrics).cues;
  assert.deepEqual(cues.map((c) => c.tr), ['x', undefined, 'z']);
  assert.equal(applyTranslations(cues, pairTranslation(lyrics, '').map), 0);
});
