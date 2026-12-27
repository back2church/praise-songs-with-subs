// Song files in and out: CCLI SongSelect (.txt, ChordPro), OpenLyrics XML (OpenLP, FreeShow and others)
// and plain text. A parsed song is { title, subtitle, lyrics, translation, ccli, version }.
import { arrangement, pairTranslation, splitTranslation } from './lyrics.js';

export const IMPORT_EXTENSIONS = '.json,.xml,.txt,.cho,.chopro,.chordpro,.pro,.crd';

// Section names used by SongSelect and ChordPro that the lyric parser only knows in [brackets].
const LABEL_RE = /^((?:pre[- ]?chorus|chorus|refrain|verse|vers|strophe|bridge|brücke|intro|outro|tag|ending|interlude|instrumental|coda|hook|vamp|misc|turnaround|post[- ]?chorus|refrain)(?:\s*\d+[a-z]?)?)\s*:?\s*(\(?x\s*\d+\)?|\(?\d+\s*x\)?)?$/i;
const label = (line) => {
  const m = line.match(LABEL_RE);
  return m ? `[${m[1]}]${m[2] ? ` ${m[2]}` : ''}` : null;
};

const credit = ({ authors = [], copyright = '', ccli = '' }) => [
  authors.join(', '),
  copyright && `© ${copyright.replace(/^(©|\(c\))\s*/i, '')}`,
  ccli && `CCLI Song # ${ccli}`,
].filter(Boolean).join(' · ');

const tidy = (lines) => lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
const song = (s) => ({ title: '', subtitle: '', lyrics: '', translation: '', ccli: '', version: '', ...s });

/** SongSelect text download, or any plain lyric sheet (then the file name is the title). */
export function parseText(text, name = '') {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim());
  const end = lines.findIndex((l) => /^CCLI Song\s*(#|No\.?|Number)/i.test(l));
  const fallback = name.replace(/\.[^.]+$/, '');
  if (end < 0) return song({ title: fallback, lyrics: tidy(lines) });

  const body = lines.slice(0, end);
  while (body.length && !body[0]) body.shift();
  const title = body.length && !label(body[0]) ? body.shift() : fallback;
  const ccli = lines[end].match(/\d+/)?.[0] || '';
  const footer = lines.slice(end + 1).filter(Boolean)
    .filter((l) => !/^(CCLI Licen[sc]e|For use solely|Note:|All rights reserved|www\.)/i.test(l));
  const copyright = footer.filter((l) => /^(©|\(c\))/i.test(l)).map((l) => l.replace(/^(©|\(c\))\s*/i, '')).join(', ');
  const authors = footer.filter((l) => !/^(©|\(c\))/i.test(l)).flatMap((l) => l.split(/\s*[|]\s*/));
  return song({ title, ccli, lyrics: tidy(body.map((l) => label(l) || l)), subtitle: credit({ authors, copyright, ccli }) });
}

/** ChordPro: chords are removed, directives become title, credits and section labels. */
export function parseChordPro(text, name = '') {
  const meta = { title: '', authors: [], copyright: '', ccli: '' };
  const out = [];
  let skip = false; // inside a tab or grid block
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#')) continue;
    const d = line.match(/^\{\s*([\w-]+)\s*(?::\s*|\s+)?(.*?)\s*\}$/);
    if (d) {
      const key = d[1].toLowerCase();
      const value = d[2].replace(/^label="(.*)"$/, '$1');
      if (key === 'title' || key === 't') meta.title = value;
      else if (['artist', 'composer', 'lyricist', 'author'].includes(key)) meta.authors.push(value);
      else if (key === 'copyright') meta.copyright = value;
      else if (key === 'ccli') meta.ccli = value.match(/\d+/)?.[0] || '';
      else if (/^(start_of_(tab|grid)|sot|sog)$/.test(key)) skip = true;
      else if (/^(end_of_(tab|grid)|eot|eog)$/.test(key)) skip = false;
      else if (/^(start_of_chorus|soc)$/.test(key)) out.push('', `[${value || 'Chorus'}]`);
      else if (/^(start_of_verse|sov)$/.test(key)) out.push('', `[${value || 'Verse'}]`);
      else if (/^(start_of_bridge|sob)$/.test(key)) out.push('', `[${value || 'Bridge'}]`);
      else if (/^(end_of_(chorus|verse|bridge)|eoc|eov|eob)$/.test(key)) out.push('');
      else if (key === 'chorus') out.push('', `[${value || 'Chorus'}]`, '');
      else if (['comment', 'c', 'ci', 'comment_italic', 'cb', 'comment_box'].includes(key) && label(value)) out.push('', label(value));
      continue;
    }
    if (skip) continue;
    if (/^CCLI (Song|Licen[sc]e)\s*(#|No\.?)/i.test(line)) {
      if (/song/i.test(line)) meta.ccli ||= line.match(/\d+/)?.[0] || '';
      continue;
    }
    if (!line) { out.push(''); continue; }
    const plain = line.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
    if (plain) out.push(label(plain) || plain); // lines with chords only are dropped
  }
  return song({
    title: meta.title || name.replace(/\.[^.]+$/, ''), ccli: meta.ccli,
    lyrics: tidy(out), subtitle: credit(meta),
  });
}

// ---------- OpenLyrics (https://docs.openlyrics.org) ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITIES[e] ?? all;
  const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});
const escapeXml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const elements = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g'))]
  .map((m) => ({ attrs: m[1] || '', body: m[2] || '' }));
const attr = (attrs, name) => unescapeXml(attrs.match(new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`))?.[2] || '');
const textOf = (xml) => unescapeXml(xml.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const first = (xml, tag) => textOf(elements(xml, tag)[0]?.body || '');

const VERSE_NAMES = { v: 'Verse', c: 'Chorus', b: 'Bridge', p: 'Pre-Chorus', i: 'Intro', e: 'Ending', o: 'Other' };
const verseLabel = (name) => {
  const m = name.match(/^([vcbpieo])(\d*[a-z]?)$/);
  return m ? `${VERSE_NAMES[m[1]]}${m[2] ? ` ${m[2]}` : ''}` : name;
};

export function parseOpenLyrics(xml, name = '') {
  const src = String(xml).replace(/<!--[\s\S]*?-->/g, '');
  if (!/<song[\s>]/.test(src) || !/<lyrics[\s>]/.test(src)) throw new Error(`${name || 'This file'} is not an OpenLyrics song.`);
  const props = elements(src, 'properties')[0]?.body || '';
  const verses = new Map(); // name -> [lines in first language, lines in second language]
  const langs = [];
  for (const v of elements(elements(src, 'lyrics')[0]?.body || '', 'verse')) {
    const key = attr(v.attrs, 'name');
    const lang = attr(v.attrs, 'lang');
    if (!langs.includes(lang)) langs.push(lang);
    const lines = elements(v.body, 'lines').flatMap((l) => l.body
      .replace(/<comment>[\s\S]*?<\/comment>/g, '')
      .replace(/\s*\r?\n\s*/g, ' ')
      .split(/<br\s*\/>/))
      .map(textOf).filter(Boolean);
    const entry = verses.get(key) || [[], []];
    if (langs.indexOf(lang) < 2) entry[langs.indexOf(lang)] = lines;
    verses.set(key, entry);
  }
  const order = first(props, 'verseOrder').split(/\s+/).filter((k) => verses.has(k));
  const seen = new Set();
  const blocks = (order.length ? order : [...verses.keys()]).map((key) => {
    const head = `[${verseLabel(key)}]`;
    if (seen.has(key)) return head;
    seen.add(key);
    const [a, b] = verses.get(key);
    return [head, ...a.map((line, i) => (b[i] ? `${line} // ${b[i]}` : line))].join('\n');
  });
  const ccli = first(props, 'ccliNo');
  return song({
    title: first(props, 'title') || name.replace(/\.[^.]+$/, ''), ccli, version: first(props, 'variant'), lyrics: blocks.join('\n\n'),
    subtitle: credit({ authors: elements(props, 'author').map((a) => textOf(a.body)).filter(Boolean), copyright: first(props, 'copyright'), ccli }),
  });
}

/** Sections of a library song with translations, plus the order they are sung in. */
function structure(s) {
  const trMap = s.translation ? pairTranslation(s.lyrics, s.translation).map : new Map();
  const sections = [];
  const order = [];
  const count = {};
  for (const sec of arrangement(s.timing && !s.lyrics ? s.timing : s.lyrics)) {
    const lines = sec.lines.map((l) => {
      const { text, tr } = splitTranslation(l);
      return { text, tr: tr || trMap.get(text) || '' };
    });
    const id = JSON.stringify([sec.label, lines]);
    let found = sections.find((x) => x.id === id);
    if (!found) {
      const low = (sec.label || 'verse').toLowerCase();
      const kind = Object.entries(VERSE_NAMES).sort((a, b) => b[1].length - a[1].length).find(([, n]) => low.startsWith(n.toLowerCase()))?.[0]
        || (/^(refrain)/.test(low) ? 'c' : /^(vers|strophe)/.test(low) ? 'v' : 'o');
      let key = `${kind}${low.match(/\d+[a-z]?/)?.[0] || ''}`;
      if (kind === 'v' && key === 'v') key = 'v1';
      while (sections.some((x) => x.key === key)) {
        count[kind] = (count[kind] || 1) + 1;
        key = `${kind}${count[kind]}`;
      }
      found = { id, key, label: sec.label, lines };
      sections.push(found);
    }
    order.push(found.key);
  }
  return { sections, order };
}

export function toOpenLyrics(s) {
  const { sections, order } = structure(s);
  const bilingual = sections.some((x) => x.lines.some((l) => l.tr));
  const verse = (key, lang, lines) => `    <verse name="${key}"${lang ? ` lang="${lang}"` : ''}>\n      <lines>${lines.map(escapeXml).join('<br/>')}</lines>\n    </verse>`;
  const verses = sections.flatMap((x) => [
    verse(x.key, bilingual ? 'x-original' : '', x.lines.map((l) => l.text)),
    ...(bilingual && x.lines.some((l) => l.tr) ? [verse(x.key, 'x-translation', x.lines.map((l) => l.tr || l.text))] : []),
  ]);
  const props = [
    `    <titles><title>${escapeXml(s.title || 'Untitled song')}</title></titles>`,
    s.subtitle && `    <authors><author>${escapeXml(s.subtitle)}</author></authors>`,
    s.ccli && `    <ccliNo>${escapeXml(s.ccli)}</ccliNo>`,
    s.version && `    <variant>${escapeXml(s.version)}</variant>`,
    order.length && `    <verseOrder>${order.join(' ')}</verseOrder>`,
  ].filter(Boolean).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<song xmlns="http://openlyrics.info/namespace/2009/song" version="0.9">\n  <properties>\n${props}\n  </properties>\n  <lyrics>\n${verses.join('\n')}\n  </lyrics>\n</song>\n`;
}

/** ChordPro without chords. Translations are written as "line // translation". */
export function toChordPro(s) {
  const { sections, order } = structure(s);
  const clean = (v) => String(v).replace(/[{}\r\n]/g, ' ').trim();
  const out = [`{title: ${clean(s.title || 'Untitled song')}}`];
  if (s.subtitle) out.push(`{artist: ${clean(s.subtitle)}}`);
  if (s.ccli) out.push(`{ccli: ${clean(s.ccli)}}`);
  const written = new Set();
  for (const key of order) {
    const sec = sections.find((x) => x.key === key);
    out.push('');
    if (sec.label) out.push(`{comment: ${clean(sec.label)}}`);
    if (sec.label && written.has(key)) continue;
    written.add(key);
    out.push(...sec.lines.map((l) => (l.tr ? `${l.text} // ${l.tr}` : l.text)));
  }
  return `${out.join('\n')}\n`;
}

/** Parse one imported song file by its name. */
export function parseSongFile(name, text) {
  const ext = name.toLowerCase().split('.').pop();
  const parsed = ext === 'xml' || /^\s*<\?xml/.test(text) ? parseOpenLyrics(text, name)
    : ['cho', 'chopro', 'chordpro', 'pro', 'crd'].includes(ext) || /^\s*\{(title|t)\s*:/im.test(text) ? parseChordPro(text, name)
      : parseText(text, name);
  if (!parsed.lyrics.trim()) throw new Error(`No lyrics found in ${name}.`);
  return parsed;
}
