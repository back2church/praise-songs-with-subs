// Live slides: turn a song into slides, and helpers for finding lyrics online.
import { arrangement, splitTranslation } from './lyrics.js';

/**
 * Build the slides of a song in sung order.
 * @param text lyric sheet (labels, repeats, "line // translation" and LRC all work)
 * @param trMap Map of line -> translation (from the translation box), optional
 * @param perSlide maximum lines on one slide
 * @returns [{ label, part, parts, section, lines: [{ text, tr }] }]
 */
export function buildSlides(text, trMap = new Map(), perSlide = 2) {
  const slides = [];
  const per = Math.max(1, Math.min(8, Math.round(perSlide) || 2));
  arrangement(text).forEach((sec, si) => {
    const lines = sec.lines.map((l) => {
      const { text: t, tr } = splitTranslation(l);
      return { text: t, tr: tr || trMap.get(t) || '' };
    });
    // Split into chunks of at most `per` lines, as evenly as possible (5 lines at 2 → 2+2+1 → 2+2+1).
    const parts = Math.ceil(lines.length / per);
    const size = Math.ceil(lines.length / parts);
    for (let k = 0; k < parts; k++) {
      slides.push({ label: sec.label, section: si, part: k + 1, parts, lines: lines.slice(k * size, (k + 1) * size) });
    }
  });
  return slides.filter((s) => s.lines.length);
}

/** Short name for a slide in the operator view, e.g. "Chorus 2/3" or "Part 4". */
export function slideName(slide) {
  const base = slide.label || `Part ${slide.section + 1}`;
  return slide.parts > 1 ? `${base} ${slide.part}/${slide.parts}` : base;
}

// ---------- Online lyrics (LRCLIB) ----------

const NOISE = /\b(official|video|lyrics?|lyric video|live|audio|hd|4k|music video|visuali[sz]er|acoustic|session|performance|with lyrics|songtext|deutsch|german|english)\b/i;

/** Guess artist and track from a YouTube title (and channel name). */
export function cleanVideoTitle(title, author = '') {
  let t = String(title || '');
  t = t.replace(/[([][^)\]]*[)\]]/g, (m) => (NOISE.test(m) ? ' ' : m)); // "(Official Live Video)"
  t = t.split(/\s[|•]\s/)[0]; // "Song | Live at …"
  t = t.replace(/\s+(ft\.?|feat\.?)\s.*$/i, '');
  let artist = '', track = t;
  const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) { artist = m[1]; track = m[2]; }
  track = track.replace(/[([][^)\]]*[)\]]/g, ' ').replace(NOISE, ' ').replace(/\s+/g, ' ').trim();
  artist = (artist || String(author).replace(/\s*-\s*Topic$/i, '').replace(/\b(VEVO|official)\b/gi, ' ')).replace(/\s+/g, ' ').trim();
  return { artist, track };
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Order LRCLIB results: synced lyrics, matching length and matching title first. */
export function rankLyrics(results, { track = '', artist = '', duration = 0 } = {}) {
  const tq = norm(track), aq = norm(artist);
  const score = (r) => {
    let s = 0;
    if (r.syncedLyrics) s += 3;
    else if (r.plainLyrics) s += 1;
    if (r.instrumental) s -= 10;
    const tn = norm(r.trackName);
    if (tq && tn === tq) s += 4;
    else if (tq && (tn.includes(tq) || tq.includes(tn))) s += 2;
    const an = norm(r.artistName);
    if (aq && an && (an.includes(aq) || aq.includes(an))) s += 2;
    if (duration && r.duration) {
      const d = Math.abs(r.duration - duration);
      s += d <= 2 ? 4 : d <= 8 ? 2 : d <= 30 ? 0 : -2;
    }
    return s;
  };
  return results.map((r) => ({ ...r, score: score(r) })).sort((a, b) => b.score - a.score);
}

/** The best result, if it clearly matches (same length within 2 s and synced). */
export function clearMatch(ranked, duration) {
  const r = ranked[0];
  return r && r.syncedLyrics && duration && r.duration && Math.abs(r.duration - duration) <= 2 && r.score >= 9 ? r : null;
}
