import test from 'node:test';
import assert from 'node:assert/strict';
import { correctLine, corrections, applyCorrections, textLines, lineLanguage } from '../js/correct.js';
import { parseLyrics } from '../js/lyrics.js';

const de = (s) => correctLine(s, 'de').text;
const en = (s) => correctLine(s, 'en').text;

test('German: names of GOD, pronouns, Swiss spelling', () => {
  assert.equal(de('Keiner ist wie du, Jesus'), 'Keiner ist wie Du, JESUS');
  assert.equal(de('Groß ist unser Gott, der Herr der Herren'), 'Gross ist unser GOTT, der HERR der Herren');
  assert.equal(de('Lobe den Herrn, denn seine Gnade ist süß'), 'Lobe den HERRN, denn Seine Gnade ist süss');
  assert.equal(de('Komm, heiliger Geist, in Gottes Herrlichkeit'), 'Komm, Heiliger Geist, in GOTTES Herrlichkeit');
  assert.equal(de('Er sprach: „Kommt zu mir“'), 'Er sprach: «Kommt zu mir»');
  assert.equal(de('Ich will bei dir sein'), 'Ich will bei Dir sein');
  assert.equal(de('Heilig ist sein Name'), 'Heilig ist Sein Name');
  assert.equal(de('Ein Christ in Christus'), 'Ein Christ in CHRISTUS');
  assert.equal(de('Ihr Kinder, freut euch'), 'Ihr Kinder, freut euch');
});

test('English: names of GOD, titles, pronouns', () => {
  assert.equal(en("There's no one like you, Jesus"), "There's no one like You, JESUS");
  assert.equal(en('Praise the Lord, he is King of kings and Lord of lords'), 'Praise the LORD, He is King of kings and LORD of lords');
  assert.equal(en('holy spirit, my saviour, i love you'), 'Holy Spirit, my Saviour, I love You');
  assert.equal(en("God's love, the Most High"), "GOD's love, the Most High");
  assert.equal(en('Come, all you saints, before your God'), 'Come, all you saints, before Your GOD');
  assert.equal(en('We have no other god'), 'We have no other god');
  assert.equal(en('PRAISE THE LORD'), 'PRAISE THE LORD');
});

test('words that can mean people are marked for checking', () => {
  assert.equal(correctLine('Praise the Lord', 'en').check, false);
  assert.equal(correctLine('I love you', 'en').check, true);
  assert.equal(correctLine('Already You', 'en').check, false);
});

test('a corrected line stays corrected', () => {
  for (const s of ['Keiner ist wie du, Jesus, „mein Gott“', 'Groß ist er']) assert.equal(de(de(s)), de(s));
  assert.equal(en(en('Lord, you are god')), en('Lord, you are god'));
});

test('labels, times and repeats stay; both languages in one sheet', () => {
  const sheet = 'Verse 1\n[00:01.50]Du bist mein Herr // You are my Lord\n\nChorus x2\nHeilig ist der Herr x2\n';
  const lines = textLines(sheet);
  assert.deepEqual(lines, ['Du bist mein Herr', 'You are my Lord', 'Heilig ist der Herr x2']);
  const map = new Map(corrections(lines).map((c) => [c.from, c.to]));
  const out = applyCorrections(sheet, map);
  assert.equal(out, 'Verse 1\n[00:01.50]Du bist mein HERR // You are my LORD\n\nChorus x2\nHeilig ist der HERR x2\n');
  assert.deepEqual(parseLyrics(out).cues.map((c) => c.t), parseLyrics(sheet).cues.map((c) => c.t));
  assert.equal(applyCorrections(sheet, new Map()), sheet);
  assert.equal(applyCorrections('a\r\n b \r\n', new Map([['b', 'c']])), 'a\r\n c \r\n');
});

test('language of a line, and suggestions of a language model', () => {
  assert.equal(lineLanguage('In Christus allein', 'Der Herr ist mein Gott und ich bin sein'), 'de');
  assert.equal(lineLanguage('You are the one for me', 'Der Herr ist mein Gott und ich bin sein'), 'en');
  assert.deepEqual(corrections(['Der Herr is gut'], 'der die das', ['Der Herr ist gut']), [{ from: 'Der Herr is gut', to: 'Der HERR ist gut', check: true }]);
});
