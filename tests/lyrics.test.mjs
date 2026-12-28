import test from 'node:test';
import assert from 'node:assert/strict';
import { expandSections, parseLyrics, parseTime, formatTime, activeIndex, toLrc, toSrt, alignLyrics, wordsToCues, parseLrcMeta } from '../js/lyrics.js';

test('parseTime / formatTime', () => {
  assert.equal(parseTime('1:02.50'), 62.5);
  assert.equal(parseTime('00:01:02,500'), 62.5);
  assert.equal(parseTime('12.3'), 12.3);
  assert.equal(parseTime('abc'), null);
  assert.equal(formatTime(62.5), '1:02.50');
  assert.equal(formatTime(5, 0), '0:05');
});

test('plain text gives untimed cues and skips blank lines', () => {
  const { cues, timed } = parseLyrics('Line one\n\n  Line two  \n');
  assert.equal(timed, false);
  assert.deepEqual(cues, [{ t: null, text: 'Line one' }, { t: null, text: 'Line two' }]);
});

test('LRC with meta, repeated stamps and blank cue', () => {
  const src = '[ti:My Song]\n[00:10.00][00:30.00]Chorus\n[00:20.50]Verse\n[00:25.00]\n';
  const { cues, timed } = parseLyrics(src);
  assert.equal(timed, true);
  assert.deepEqual(cues.map((c) => [c.t, c.text]), [[10, 'Chorus'], [20.5, 'Verse'], [25, ''], [30, 'Chorus']]);
  assert.equal(parseLrcMeta(src).ti, 'My Song');
});

test('SRT / VTT: multi-line text, blank cue after long gap', () => {
  const src = 'WEBVTT\n\n1\n00:00:05,000 --> 00:00:08,000\nFirst\nline\n\n2\n00:00:08.200 --> 00:00:11.000\n<i>Second</i>\n\n3\n00:00:30,000 --> 00:00:33,000\nThird\n';
  const { cues } = parseLyrics(src);
  assert.deepEqual(cues.map((c) => [c.t, c.text]), [[5, 'First\nline'], [8.2, 'Second'], [11.5, ''], [30, 'Third'], [33.5, '']]);
});

test('activeIndex ignores untimed cues', () => {
  const cues = [{ t: 1, text: 'a' }, { t: 5, text: 'b' }, { t: null, text: 'c' }];
  assert.equal(activeIndex(cues, 0.5), -1);
  assert.equal(activeIndex(cues, 1), 0);
  assert.equal(activeIndex(cues, 99), 1);
});

test('LRC round trip and SRT export with lead', () => {
  const cues = [{ t: 10, text: 'One' }, { t: 14, text: '' }, { t: 20, text: 'Two' }];
  assert.deepEqual(parseLyrics(toLrc(cues, { ti: 'T' })).cues, cues);
  const srt = toSrt(cues, 1.5, 24);
  assert.match(srt, /1\n00:00:08,500 --> 00:00:14,000\nOne/);
  assert.match(srt, /2\n00:00:18,500 --> 00:00:24,000\nTwo/);
});

test('alignLyrics tolerates misheard and missing words', () => {
  const lines = ['Amazing grace how sweet the sound', 'That saved a wretch like me', 'I once was lost but now am found', 'Was blind but now I see'];
  const heard = 'amazing grace how sweet the sound that saved a wrench like me oh I once was lost but now found was blind but now I see';
  const starts = { 0: 10, 6: 16, 12: 22, 20: 40 }; // index of heard word -> time ("oh" at 22 is an ad-lib)
  let t = 0;
  const words = heard.split(' ').map((text, i) => {
    if (starts[i] != null) t = starts[i];
    const w = { text, start: t, end: t + 0.4 };
    t += 0.5;
    return w;
  });
  const cues = alignLyrics(lines, words);
  const sung = cues.filter((c) => c.text);
  assert.deepEqual(sung.map((c) => c.text), lines);
  [10, 16, 22.5, 40].forEach((want, i) => assert.ok(Math.abs(sung[i].t - want) < 0.6, `line ${i} at ${sung[i].t}, want ~${want}`));
  // long instrumental gap before the last line clears the screen
  assert.equal(cues[cues.indexOf(sung[3]) - 1].text, '');
});

test('alignLyrics interpolates lines that were not recognised at all', () => {
  const words = [{ text: 'first', start: 5, end: 5.5 }, { text: 'third', start: 15, end: 15.5 }];
  const cues = alignLyrics(['first', 'zzz', 'third'], words).filter((c) => c.text);
  assert.deepEqual(cues.map((c) => c.t), [5, 10, 15]);
});

test('alignLyrics reports failure with untimed cues', () => {
  const cues = alignLyrics(['hello world'], [{ text: 'xyz', start: 1, end: 2 }]);
  assert.deepEqual(cues, [{ t: null, text: 'hello world' }]);
});

test('wordsToCues breaks on pauses and length', () => {
  const words = [
    { text: ' Holy', start: 1, end: 1.4 }, { text: ' holy', start: 1.5, end: 1.9 },
    { text: ' LORD', start: 3, end: 3.5 },
  ];
  const cues = wordsToCues(words).filter((c) => c.text);
  assert.deepEqual(cues.map((c) => [c.t, c.text]), [[1, 'Holy holy'], [3, 'LORD']]);
});

test('section labels, repeated sections and x2', () => {
  const sheet = `Verse 1
v1 a
v1 b

[Chorus]
c a
c b x2

Verse 2:
v2 a

Chorus

Bridge (x2)
b a

chorus x2`;
  assert.deepEqual(expandSections(sheet), [
    'v1 a', 'v1 b', 'c a', 'c b', 'c b', 'v2 a', 'c a', 'c b', 'c b', 'b a', 'b a',
    'c a', 'c b', 'c b', 'c a', 'c b', 'c b',
  ]);
  assert.equal(parseLyrics(sheet).cues.length, 17);
});

function sing(parts) { // [[startTime, 'words words'], ...] -> recognised words
  const words = [];
  for (const [start, text] of parts) text.split(' ').forEach((w, k) => words.push({ text: w, start: start + k * 0.5, end: start + k * 0.5 + 0.4 }));
  return words;
}

test('alignLyrics repeats a chorus that is written once but sung three times', () => {
  const lines = [
    'Amazing grace how sweet the sound', 'That saved a wretch like me',
    'Praise the LORD oh my soul', 'Worship His holy name',
    'Through many dangers toils and snares', 'I have already come',
  ];
  const [v1a, v1b, c1, c2, v2a, v2b] = lines;
  const words = sing([[10, v1a], [15, v1b], [20, c1], [25, c2], [30, v2a], [35, v2b], [40, c1], [45, c2], [50, c1], [55, c2]]);
  const cues = alignLyrics(lines, words).filter((c) => c.text);
  assert.deepEqual(cues.map((c) => c.text), [v1a, v1b, c1, c2, v2a, v2b, c1, c2, c1, c2]);
  assert.deepEqual(cues.map((c) => Math.round(c.t)), [10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
});

test('alignLyrics jumps forward to a later verse after a repeated chorus and keeps unsung lines', () => {
  const lines = ['first verse line one here', 'chorus of praise we sing', 'second verse line two there', 'never sung closing words today'];
  const [v1, c, v2, x] = lines;
  const words = sing([[5, v1], [10, c], [15, c], [20, v2], [25, c]]);
  const cues = alignLyrics(lines, words).filter((k) => k.text);
  assert.deepEqual(cues.slice(0, 4).map((k) => [k.text, Math.round(k.t)]), [[v1, 5], [c, 10], [c, 15], [v2, 20]]);
  assert.equal(cues.filter((k) => k.text === c).length, 3);
  assert.equal(cues.filter((k) => k.text === x).length, 1);
});

test('alignLyrics does not invent repeats from a few stray words', () => {
  const lines = ['holy holy holy', 'LORD GOD almighty'];
  const words = sing([[5, 'holy holy holy'], [10, 'LORD GOD almighty'], [20, 'yeah oh holy yeah']]);
  assert.deepEqual(alignLyrics(lines, words).filter((c) => c.text).map((c) => c.text), lines);
});

import { breakLines, wrapText } from '../js/wrap.js';
const measure = (w) => w.length; // 1 unit per character

test('wrapping balances lines and breaks between phrases', () => {
  assert.deepEqual(wrapText('Short line', measure, 30), ['Short line']);
  // greedy filling would leave "Thee" alone on the second line
  const two = wrapText('Early in the morning our song shall rise to Thee', measure, 44);
  assert.equal(two.length, 2);
  assert.ok(Math.abs(two[0].length - two[1].length) <= 8, two.join(' / '));
  // prefers the comma over a perfectly even split
  assert.deepEqual(wrapText('Holy, holy, holy, merciful and mighty', measure, 30), ['Holy, holy, holy,', 'merciful and mighty']);
  // does not end a line on "the"
  assert.ok(!/ (the|of|to)$/i.test(wrapText('We lift our voices to the King of all the earth', measure, 30)[0]));
  // manual break with |
  assert.deepEqual(wrapText('Holy | holy holy', measure, 30), ['Holy', 'holy holy']);
  // never wider than allowed
  for (const l of wrapText('GOD in three Persons blessed Trinity forever and ever amen amen', measure, 20)) assert.ok(l.length <= 20, l);
  assert.deepEqual(breakLines(['Supercalifragilistic'], [20], 1, 10), ['Supercalifragilistic']);
});

import { listSections, retimeFrom } from '../js/lyrics.js';

test('listSections: labelled sections once each, unlabelled stanzas named by first words', () => {
  const secs = listSections('Verse 1\nv1 a\nv1 b\n\n[Chorus]\nc a x2\n\nChorus\n\nlast stanza with many words here\nend');
  assert.deepEqual(secs.map((s) => s.label), ['Verse 1', 'Chorus', '“last stanza with many …”']);
  assert.deepEqual(secs[1].lines, ['c a', 'c a']);
  assert.deepEqual(listSections('[00:01.00]timed'), []);
});

test('retimeFrom moves the line and every later line by the same amount', () => {
  const cues = [{ t: 1, text: 'a' }, { t: 5, text: 'b' }, { t: 8, text: '' }, { t: 12, text: 'c' }, { t: null, text: 'd' }];
  assert.equal(retimeFrom(cues, 1, 6.5), 1.5);
  assert.deepEqual(cues.map((c) => c.t), [1, 6.5, 9.5, 13.5, null]);
  retimeFrom(cues, 1, 0); // never negative
  assert.deepEqual(cues.map((c) => c.t), [1, 0, 3, 7, null]);
});

test('a break with the same time as the line before it does not hide that line', () => {
  const cues = [{ t: 10, text: 'JESUS ich bin ganz DEIN' }, { t: 10, text: '' }, { t: 14, text: 'Öffne die Himmel' }];
  assert.equal(activeIndex(cues, 11), 0);
  assert.equal(activeIndex(cues, 14), 2);
  const later = [{ t: 10, text: 'a' }, { t: 12, text: '' }];
  assert.equal(activeIndex(later, 13), 1);
});

import { splitTranslation, pairTranslation, applyTranslations } from '../js/lyrics.js';

test('inline translations with //', () => {
  assert.deepEqual(splitTranslation('Öffne die Himmel // Open the heavens'), { text: 'Öffne die Himmel', tr: 'Open the heavens' });
  assert.deepEqual(splitTranslation('no translation'), { text: 'no translation' });
  assert.deepEqual(splitTranslation('http://example.com'), { text: 'http://example.com' });
  const { cues } = parseLyrics('Chorus\nÖffne die Himmel // Open the heavens\n\nChorus');
  assert.deepEqual(cues.map((c) => [c.text, c.tr]), [['Öffne die Himmel', 'Open the heavens'], ['Öffne die Himmel', 'Open the heavens']]);
  assert.ok(!('tr' in parseLyrics('plain').cues[0]));
});

test('translation box is paired line by line, with labels and repeats', () => {
  const de = 'Strophe 1\nJESUS ich bin ganz DEIN\nÖffne die Himmel\n\nRefrain\nWeite das Tor\n\nRefrain';
  const en = 'Verse 1\nJESUS I am all Yours\nOpen the heavens\n\nChorus\nWiden the gate\n\nChorus';
  const { map, lyricsCount, translationCount } = pairTranslation(de, en);
  assert.equal(lyricsCount, 4); assert.equal(translationCount, 4);
  const cues = [{ t: 1, text: 'JESUS ich bin ganz DEIN' }, { t: 3, text: '' }, { t: 5, text: 'Weite das Tor' }, { t: 9, text: 'Weite das Tor' }];
  assert.equal(applyTranslations(cues, map), 3);
  assert.deepEqual(cues.map((c) => c.tr), ['JESUS I am all Yours', undefined, 'Widen the gate', 'Widen the gate']);
});

test('LRC and SRT keep translations', () => {
  const cues = [{ t: 2, text: 'Öffne die Himmel', tr: 'Open the heavens' }, { t: 6, text: 'Weite das Tor' }];
  assert.deepEqual(parseLyrics(toLrc(cues)).cues, cues);
  assert.match(toSrt(cues), /Öffne die Himmel\nOpen the heavens\n/);
});

import { guessLanguage, translationJob } from '../js/lyrics.js';

test('guessLanguage', () => {
  assert.equal(guessLanguage('Öffne die Himmel\nWeite das Tor\nJESUS ich bin ganz DEIN'), 'de');
  assert.equal(guessLanguage('Open the heavens\nJESUS I am all Yours'), 'en');
});

test('translationJob keeps labels, blank lines and x2, and translates each line once', () => {
  const sheet = 'Strophe 1\nÖffne die Himmel x2\nWeite das Tor // old\n\nRefrain\nÖffne die Himmel\n\nRefrain';
  const job = translationJob(sheet);
  assert.deepEqual(job.lines, ['Öffne die Himmel', 'Weite das Tor']);
  const out = job.build(['Open the heavens', 'Widen the gate']);
  assert.equal(out, 'Strophe 1\nOpen the heavens x2\nWiden the gate\n\nRefrain\nOpen the heavens\n\nRefrain');
  // the result pairs line by line with the original
  const { map, lyricsCount, translationCount } = pairTranslation(sheet, out);
  assert.equal(lyricsCount, translationCount);
  assert.equal(map.get('Weite das Tor'), 'Widen the gate');
});

test('translationJob on timed lyrics follows the cue order', () => {
  const lrc = '[00:01.00]Eins\n[00:02.00]\n[00:03.00]Zwei\n[00:04.00]Eins';
  const job = translationJob(lrc);
  assert.deepEqual(job.lines, ['Eins', 'Zwei']);
  assert.equal(job.build(['One', 'Two']), 'One\nTwo\nOne');
  assert.equal(pairTranslation(lrc, job.build(['One', 'Two'])).map.get('Zwei'), 'Two');
});

test('translationJob tidies machine output', () => {
  const job = translationJob('JESUS ich bin ganz DEIN\nDas hat mich gerettet\nHalleluja!');
  assert.equal(job.build(["JESUS I'm all YOURs", 'That saved me.', 'Hallelujah!']), "JESUS I'm all YOURS\nThat saved me\nHallelujah!");
});

import { arrangement } from '../js/lyrics.js';
import { buildSlides, slideName, cleanVideoTitle, rankLyrics, clearMatch } from '../js/slides.js';

test('arrangement keeps sections in sung order with repeats', () => {
  const sheet = 'Verse 1\na\nb\n\nChorus\nc x2\n\nVerse 2\nd\n\nChorus x2\n\nloose stanza\ne';
  assert.deepEqual(arrangement(sheet).map((s) => [s.label, s.lines.join(',')]),
    [['Verse 1', 'a,b'], ['Chorus', 'c,c'], ['Verse 2', 'd'], ['Chorus', 'c,c'], ['Chorus', 'c,c'], [null, 'loose stanza,e']]);
  assert.deepEqual(arrangement('[00:01.00]a\n[00:02.00]b\n[00:03.00]\n[00:04.00]c').map((s) => s.lines), [['a', 'b'], ['c']]);
});

test('buildSlides splits sections evenly and attaches translations', () => {
  const sheet = 'Strophe\nl1\nl2\nl3\nl4\nl5\n\nRefrain\nÖffne die Himmel // Open the heavens\nWeite das Tor';
  const slides = buildSlides(sheet, new Map([['Weite das Tor', 'Widen the gate']]), 2);
  assert.deepEqual(slides.map((s) => [slideName(s), s.lines.map((l) => l.text).join('+')]),
    [['Strophe 1/3', 'l1+l2'], ['Strophe 2/3', 'l3+l4'], ['Strophe 3/3', 'l5'], ['Refrain', 'Öffne die Himmel+Weite das Tor']]);
  assert.deepEqual(slides[3].lines.map((l) => l.tr), ['Open the heavens', 'Widen the gate']);
  assert.equal(buildSlides('a\nb\nc', undefined, 4).length, 1);
  assert.equal(slideName(buildSlides('a\n\nb')[1]), 'Part 2');
});

test('cleanVideoTitle', () => {
  assert.deepEqual(cleanVideoTitle('Leeland - Way Maker (Official Live Video)'), { artist: 'Leeland', track: 'Way Maker' });
  assert.deepEqual(cleanVideoTitle('Way Maker | Live at Church', 'Leeland - Topic'), { artist: 'Leeland', track: 'Way Maker' });
  assert.deepEqual(cleanVideoTitle('Graves Into Gardens (feat. Brandon Lake) [Lyrics]', 'Elevation Worship'), { artist: 'Elevation Worship', track: 'Graves Into Gardens' });
});

test('rankLyrics prefers synced, same title and same length', () => {
  const results = [
    { trackName: 'Way Maker', artistName: 'Leeland', duration: 503, syncedLyrics: '[00:01.00]x' },
    { trackName: 'Way Maker', artistName: 'Leeland', duration: 206, syncedLyrics: '[00:01.00]x' },
    { trackName: 'Way Maker (Remix)', artistName: 'Someone', duration: 207, plainLyrics: 'x' },
  ];
  const ranked = rankLyrics(results, { track: 'Way Maker', artist: 'Leeland', duration: 207 });
  assert.equal(ranked[0].duration, 206);
  assert.equal(clearMatch(ranked, 207).duration, 206);
  assert.equal(clearMatch(rankLyrics(results, { track: 'Way Maker', duration: 300 }), 300), null);
});

import { loadLibrary, saveLibrary, mergeLibrary } from '../js/library.js';

test('library load/save/merge', () => {
  const mem = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; } };
  const lib = loadLibrary(mem);
  assert.deepEqual(lib, { songs: {}, sets: {}, set: null, deleted: {} });
  lib.songs.a = { id: 'a', title: 'A', lyrics: 'x' };
  lib.sets.s = { id: 's', songs: ['a', 'gone'] };
  assert.equal(saveLibrary(lib, mem), true);
  assert.deepEqual(loadLibrary(mem).sets.s.songs, ['a']);
  assert.equal(mergeLibrary(lib, { songs: { b: { title: 'B', lyrics: 'y' }, bad: { title: 'no lyrics' } } }), 1);
  assert.equal(lib.songs.b.id, 'b');
  assert.throws(() => mergeLibrary(lib, { nope: 1 }));
  assert.equal(saveLibrary(lib, { setItem() { throw new Error('quota'); } }), false);
});

import { parseYouTubeId } from '../js/youtube.js';

test('parseYouTubeId', () => {
  const id = 'dQw4w9WgXcQ';
  for (const u of [id, `https://www.youtube.com/watch?v=${id}&t=30s`, `youtu.be/${id}?si=abc`, `https://youtube.com/shorts/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`, `https://music.youtube.com/watch?v=${id}&list=x`, `https://m.youtube.com/live/${id}`]) {
    assert.equal(parseYouTubeId(u), id, u);
  }
  assert.equal(parseYouTubeId('https://vimeo.com/123'), null);
  assert.equal(parseYouTubeId('not a link'), null);
});

import { apiBase, blockedByBrowser, parseLines, wordsFromTranscription, translationMessages, wavBlob } from '../js/aiserver.js';

test('AI server helpers', () => {
  assert.equal(apiBase('https://mac-mini.tail1234.ts.net/'), 'https://mac-mini.tail1234.ts.net/v1');
  assert.equal(apiBase('localhost:11434'), 'http://localhost:11434/v1');
  assert.equal(apiBase('http://x:1234/v1/'), 'http://x:1234/v1');
  assert.equal(blockedByBrowser('http://192.168.1.5:11434', 'https:'), true);
  assert.equal(blockedByBrowser('http://localhost:11434', 'https:'), false);
  assert.equal(blockedByBrowser('https://mac.ts.net', 'https:'), false);
  assert.equal(blockedByBrowser('http://192.168.1.5:11434', 'http:'), false);
  assert.deepEqual(parseLines('<think>hmm</think>```json\n{"lines":["a","b"]}\n```', 2), ['a', 'b']);
  assert.deepEqual(parseLines('Here you go: ["a", "b"]', 2), ['a', 'b']);
  assert.deepEqual(parseLines('1. a\n2) b', 2), ['a', 'b']);
  const msgs = translationMessages(['x', 'y'], 'de', 'en');
  assert.match(msgs[0].content, /from German to English/);
  assert.match(msgs[0].content, /exactly 2 strings/);
  assert.deepEqual(wordsFromTranscription({ words: [{ word: ' Holy', start: 1, end: 1.4 }] }), [{ text: 'Holy', start: 1, end: 1.4 }]);
  assert.deepEqual(wordsFromTranscription({ segments: [{ start: 0, end: 2, text: 'a b' }] }).map((w) => [w.text, w.start, w.end]), [['a', 0, 1], ['b', 1, 2]]);
  assert.equal(wavBlob(new Float32Array(16000)).size, 44 + 32000);
});

import fs from 'node:fs';
import path from 'node:path';

test('the offline cache lists every app file, and Pages publishes them', () => {
  const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const wanted = ['index.html', 'output.html', 'manifest.webmanifest'];
  for (const dir of ['css', 'js', 'fonts', 'icons']) {
    for (const f of fs.readdirSync(path.join(root, dir))) if (/\.(css|js|woff2|png|svg)$/.test(f)) wanted.push(`${dir}/${f}`);
  }
  for (const f of wanted) assert.ok(sw.includes(`"${f}"`), `sw.js is missing ${f}`);
  const wf = fs.readFileSync(path.join(root, '.github/workflows/pages.yml'), 'utf8');
  for (const f of ['index.html', 'output.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'fonts', 'icons']) assert.match(wf, new RegExp(`\\b${f.replace('.', '\\.')}\\b`));
});
