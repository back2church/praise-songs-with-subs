// Editing a lyric sheet line by line, without touching its labels, times and repeats.
import { isLabel, splitRepeat, pairTranslation } from './lyrics.js';

/**
 * The lines of a sheet as { head, text, sep, tr, tail }, or { keep } for everything that is not text.
 * head holds a time, tail a repeat ("x2") and the line end. joinSheet() puts them back exactly.
 */
export function sheetLines(sheet) {
  sheet = String(sheet || '');
  const timed = /-->/.test(sheet) || /^\s*\[\d+:\d+(?:[.:]\d+)?\]/m.test(sheet); // there "x2" is part of the text
  return sheet.split(/(\r?\n)/).map((raw) => {
    const line = raw.trim();
    if (!line || /-->/.test(line) || /^\d+$/.test(line) || /^WEBVTT/.test(line) || /^\[[a-z]+:[^\]]*\]$/i.test(line)) return { keep: raw };
    const [, head, all, end] = raw.match(/^(\s*(?:\[\d+:\d+(?:[.:]\d+)?\]\s*)*)(.*?)(\s*)$/s);
    if (!all || isLabel(all)) return { keep: raw };
    const [body, repeat] = timed ? [all, ''] : splitRepeat(all);
    const [text, sep = '', ...rest] = body.split(/(\s+\/\/\s+)/);
    return { head, text, sep, tr: rest.join(''), tail: repeat + end };
  });
}

export const joinSheet = (lines) => lines.map((l) => (l.text == null ? l.keep : l.head + l.text + l.sep + l.tr + l.tail)).join('');

/** "//" separates the translation, so it cannot be part of a line. */
const clean = (s) => String(s || '').replace(/\s*\/\/\s*/g, ' / ').trim();

/** Change the words of a line wherever it stands in the song. Cues are changed in place; returns the new sheet. */
export function editLine(lyrics, cues, from, to) {
  to = clean(to);
  if (!to || to === from) return lyrics;
  for (const c of cues) if (c.text === from) c.text = to;
  // A subtitle file can have several rows in one line.
  const a = from.split('\n'), b = to.split('\n');
  if (a.length !== b.length) return lyrics;
  const map = new Map(a.map((l, i) => [l, b[i]]));
  const lines = sheetLines(lyrics);
  for (const l of lines) if (l.text) l.text = map.get(l.text) ?? l.text;
  return joinSheet(lines);
}

/**
 * Change the translation of a line wherever it is sung. Cues are changed in place.
 * It stays in the translation sheet if it is there; a sheet that cannot hold the change (a line
 * without a translation) is merged into the lyrics as "line // translation".
 * Returns { lyrics, translation }.
 */
export function editTranslation(lyrics, translation, cues, line, tr) {
  tr = clean(tr).replace(/\n/g, ' ');
  for (const c of cues) if (c.text === line) { if (tr) c.tr = tr; else delete c.tr; }
  const own = sheetLines(lyrics);
  const rows = own.filter((l) => l.text);
  if (String(translation || '').trim()) {
    const other = sheetLines(translation);
    const otherRows = other.filter((l) => l.text);
    const { map } = pairTranslation(lyrics, translation);
    if (tr && map.has(line) && rows.length === otherRows.length && rows.some((l) => l.text === line)) {
      rows.forEach((l, i) => { if (l.text === line) otherRows[i].text = tr; });
      return { lyrics, translation: joinSheet(other) };
    }
    for (const l of rows) if (map.has(l.text)) { l.tr = map.get(l.text); l.sep = ' // '; }
    translation = '';
  }
  for (const l of rows) if (l.text === line) { l.tr = tr; l.sep = tr ? ' // ' : ''; }
  return { lyrics: joinSheet(own), translation };
}
