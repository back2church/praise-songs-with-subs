// House rules for lyrics: names of GOD in capitals, titles and pronouns for GOD capitalised,
// German in Swiss spelling. Works on words only, so the lines and their timing stay as they are.
import { languageScore } from './lyrics.js';
import { sheetLines, joinSheet } from './sheet.js';

const set = (s) => new Set(s.split(' '));

const RULES = {
  en: {
    names: set('god lord jesus christ yahweh jehovah immanuel emmanuel adonai elohim yeshua'),
    titles: set('saviour savior redeemer messiah almighty'),
    maybeTitles: set('father son king lamb creator shepherd spirit healer deliverer'), // also said of people and things
    pronouns: set('you your yours yourself he him his himself thee thou thy thine'),
  },
  de: {
    names: set('gott gottes herr herrn jesus jesu christus christi christe christum jahwe jahwes jehova immanuel emmanuel adonai elohim jeschua'),
    titles: set('heiland erlöser retter messias könig vater sohn lamm schöpfer richter hirte tröster'),
    maybeTitles: set(''),
    pronouns: set('du dich dir dein deine deinen deinem deiner deines er ihn ihm seine seinen seinem seiner seines'),
  },
};

const capital = (w) => w.charAt(0).toLocaleUpperCase() + w.slice(1);

/** ß -> ss, „…“ -> «…», no space before a comma. */
function swiss(text) {
  let s = text.replace(/ß/g, 'ss').replace(/ẞ/g, 'SS');
  if (/»[^«»]*«/.test(s) && !/«[^«»]*»/.test(s)) s = s.replace(/[«»]/g, (q) => (q === '»' ? '«' : '»'));
  s = s.replace(/„/g, '«').replace(/‚(?=\p{L})/gu, '‹');
  if (s.includes('‹')) s = s.replace(/‘/g, '›');
  if (s.includes('«')) s = s.replace(/[“”]/g, '»');
  return s.replace(/“([^“”]*)”/g, '«$1»').replace(/"([^"]*)"/g, '«$1»');
}

/**
 * Correct one line. Returns { text, check }: check is true when a word was changed that can also
 * mean a person ("you", "he", "father"), so somebody should look at it.
 */
export function correctLine(line, lang) {
  const { names, titles, maybeTitles, pronouns } = RULES[lang];
  let check = false;
  let text = (lang === 'de' ? swiss(line) : line).replace(/(\S) +([,.!?;:])(?=\s|$)/g, '$1$2').replace(/(\S) {2,}(?=\S)/g, '$1 ');
  text = text.replace(/\p{L}+/gu, (word, at, all) => {
    const low = word.toLocaleLowerCase();
    const before = all.slice(0, at), after = all.slice(at + word.length);
    const change = (to, unsure) => { if (to !== word && unsure) check = true; return to; };
    if (word.length > 1 && word === word.toLocaleUpperCase()) return word; // already in capitals
    if (names.has(low)) {
      // Other gods stay small; "no God like You" is a matter of who is meant.
      if ((low === 'god' || low === 'gott') && /(?:^|\s)(?:no|any|a|other|another|false|foreign|kein\p{L}*|ein|ander\p{L}*|andr\p{L}*|fremde\p{L}*|falsche\p{L}*)\s+$/iu.test(before)) {
        return word === low ? word : change(word.toLocaleUpperCase(), true);
      }
      return word.toLocaleUpperCase();
    }
    if (lang === 'en') {
      if (word === 'i' && !/[\p{L}.]$/u.test(before) && !after.startsWith('.')) return 'I';
      if (low === 'holy' && /^\s+(?:spirit|ghost)(?!\p{L})/iu.test(after)) return 'Holy';
      if ((low === 'spirit' || low === 'ghost') && /(?:^|\s)holy\s+$/i.test(before)) return capital(word);
      if ((low === 'most' && /^\s+high(?!\p{L})/i.test(after) && /(?:^|\s)the\s+$/i.test(before))
        || (low === 'high' && /(?:^|\s)the\s+most\s+$/i.test(before) && !/^\s+\p{L}/u.test(after))) return capital(word);
      if (low === 'judge' && /(?:^|\s)(?:the|my|our|righteous|just)\s+$/i.test(before)) return change(capital(word), true);
      if (low === 'you' && (/(?:^|\s)all\s+$/i.test(before) || /^\s+(?:all|saints|people|peoples|nations|heavens|angels|servants|children|sinners|who)(?!\p{L})/i.test(after))) return word;
    } else {
      if (/^heilige[rnms]?$/.test(low) && /^\s+geist(?:es)?(?!\p{L})/i.test(after)) return capital(word);
      // "sein" is also the verb: only before a noun ("sein Name", "sein heiliger Name").
      if (low === 'sein' && /^\s+(?:\p{Ll}+\s+)?\p{Lu}/u.test(after)) return change(capital(word), true);
    }
    if (titles.has(low)) return capital(word);
    if (maybeTitles.has(low) || pronouns.has(low)) return change(capital(word), true);
    return word;
  });
  return { text, check };
}

/** The different lines of text in a sheet (lyrics and translations), without labels and times. */
export const textLines = (sheet) => [...new Set(sheetLines(sheet).flatMap((l) => [l.text, l.tr]).filter(Boolean))];

/** Put corrected lines (Map from -> to) back into a sheet. */
export function applyCorrections(sheet, map) {
  const lines = sheetLines(sheet);
  for (const l of lines) {
    if (l.text) l.text = map.get(l.text) ?? l.text;
    if (l.tr) l.tr = map.get(l.tr) ?? l.tr;
  }
  return joinSheet(lines);
}

/** Language of a line; short or mixed lines count as the language of the whole text. */
export function lineLanguage(line, whole) {
  const own = languageScore(line);
  return (Math.abs(own) >= 2 ? own : languageScore(whole)) > 0 ? 'de' : 'en';
}

/**
 * Corrections for lines: [{ from, to, check }], only for lines that change.
 * `suggested` are lines a language model has already corrected (same order); the rules are applied on top.
 */
export function corrections(lines, whole = lines.join('\n'), suggested = null) {
  return lines.map((from, i) => {
    const base = suggested?.[i] || from;
    const { text: to, check } = correctLine(base, lineLanguage(from, whole));
    return { from, to, check: check || base !== from };
  }).filter((c) => c.from !== c.to);
}
