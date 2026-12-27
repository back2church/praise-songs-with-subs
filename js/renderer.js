import { activeIndex } from './lyrics.js';
import { drawBackground } from './backgrounds.js';
import { wrapText } from './wrap.js';

const FADE_IN = 0.35;
const FADE_OUT = 0.25;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** Wrap text at full size (shrinking the font if it needs more than maxLines). */
function layout(ctx, W, H, text, { size, font, weight = 600, maxLines = 3 }) {
  let lines;
  for (;;) {
    ctx.font = `${weight} ${size}px ${font}`;
    lines = wrapText(text, (w) => ctx.measureText(w).width, W * 0.8);
    if ((lines.length <= maxLines && lines.length * size * 1.25 <= H * 0.5) || size < H * 0.03) break;
    size *= 0.9;
  }
  return { lines, size, font: ctx.font, lh: size * 1.25, height: lines.length * size * 1.25 };
}

/** Remember the last results of a slow calculation (sizes and glows are the same in every frame of a line). */
function remember(cache, key, make, limit = 24) {
  if (cache.has(key)) return cache.get(key);
  if (cache.size >= limit) cache.delete(cache.keys().next().value);
  const value = make();
  cache.set(key, value);
  return value;
}
const fits = new Map();
const glows = new Map();

/** Wrap at exactly this size; null if it does not fit the width. */
function layoutAt(ctx, maxW, text, { size, font, weight = 600 }) {
  ctx.font = `${weight} ${size}px ${font}`;
  const lines = wrapText(text, (w) => ctx.measureText(w).width, maxW);
  if (lines.some((l) => ctx.measureText(l).width > maxW)) return null;
  return { lines, size, font: ctx.font, lh: size * 1.12, height: lines.length * size * 1.12 };
}

/** The largest size from `from` downwards for which make(size) returns something no higher than maxH. */
function largest(from, to, maxH, make) {
  let last = null;
  for (let size = from; ; size *= 0.94) {
    last = make(size) || last;
    if ((last && last.height <= maxH) || size < to) return last;
  }
}
/** Changes when a web font has finished loading, so that sizes are measured again. */
const fontMark = (ctx, font) => { ctx.font = `600 100px ${font}`; return ctx.measureText('Wgm').width; };

/** Width of the widest line of a painted block. */
function blockWidth(ctx, block) {
  ctx.font = block.font;
  return Math.max(0, ...block.lines.map((l) => ctx.measureText(l).width));
}

/**
 * The box or glow behind the text.
 * @param parts [{ blk, y }] text blocks with the centre of each
 * @param back { kind: 'box'|'glow', size: 0..1 (how far out), strength: 0..1, color }
 * @param room space above and below the text that a box may take at most
 */
function paintBacking(ctx, W, parts, back, alpha, room = Infinity) {
  if (!back || alpha <= 0.003 || !parts.length) return;
  const { size: reach, color } = back;
  const unit = parts[0].blk.size;
  ctx.save();
  if (back.kind === 'box') {
    ctx.globalAlpha = Math.min(1, alpha * back.strength);
    // Only around these lines, with rounded corners.
    const pad = Math.min(boxPad(unit, reach), room);
    const half = Math.min(W / 2 - unit * 0.1, Math.max(...parts.map((p) => blockWidth(ctx, p.blk))) / 2 + pad + unit * 0.2);
    const top = Math.min(...parts.map((p) => p.y - p.blk.height / 2)) - pad;
    const bottom = Math.max(...parts.map((p) => p.y + p.blk.height / 2)) + pad;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(W / 2 - half, top, half * 2, bottom - top, Math.min(unit * 0.4, (bottom - top) / 2));
    ctx.fill();
  } else {
    ctx.globalAlpha = Math.min(1, alpha * Math.min(1, back.strength * 1.25));
    for (const { blk, y } of parts) {
      const g = glowOf(blk, W, reach, color, unit);
      ctx.drawImage(g.canvas, 0, y - g.h / 2, W, g.h);
    }
  }
  ctx.restore();
}

/** Space between the text and the edge of its box. */
const boxPad = (unit, reach) => unit * (0.08 + reach * 0.7);

/** Blurred letters on their own canvas (a quarter of the size: soft anyway, and quick). */
function glowOf(blk, W, reach, color, unit) {
  const key = [W, blk.font, blk.lines.join('\n'), reach, color, unit].join('|');
  return remember(glows, key, () => {
    const q = 0.25;
    const thick = unit * (0.06 + reach * 1.1);
    const blur = unit * (0.3 + reach * 1.3);
    const h = blk.height + 2 * thick + 4 * blur;
    const c = document.createElement('canvas');
    c.width = Math.ceil(W * q);
    c.height = Math.ceil(h * q);
    const g = c.getContext('2d');
    // Only the shadow is wanted: the letters themselves are drawn outside the canvas.
    const away = c.width * 3;
    g.shadowColor = color;
    g.shadowBlur = blur * q;
    g.shadowOffsetX = away;
    g.scale(q, q);
    g.font = blk.font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = thick * 2;
    for (let pass = 0; pass < 3; pass++) {
      blk.lines.forEach((l, i) => g.strokeText(l, W / 2 - away / q, h / 2 + (i + 0.5) * blk.lh - blk.height / 2));
    }
    return { canvas: c, h };
  }, 12);
}

/** Style settings -> what paintBacking needs, or null for the plain shadow / nothing. */
const backingOf = (style) => (style.backing === 'box' || style.backing === 'glow'
  ? { kind: style.backing, size: clamp01(Number(style.backSize) || 0), strength: clamp01(Number(style.backStrength ?? 0.8)), color: /^#[0-9a-f]{6}$/i.test(style.backColor || '') ? style.backColor : '#000000' }
  : null);

/** Paint a layout centred on (W/2, cy), optionally scaled down (so previews wrap exactly like the full line). */
function paintBlock(ctx, W, block, cy, alpha, scale = 1, color = '#ffffff', shadow = true) {
  if (alpha <= 0.003) return;
  ctx.save();
  ctx.translate(W / 2, cy);
  ctx.scale(scale, scale);
  ctx.font = block.font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const n = parseInt(color.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255];
  if (shadow && 0.299 * r + 0.587 * g + 0.114 * b > 110) { // soft shadow keeps light text readable
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = block.size * 0.22 * scale;
    ctx.shadowOffsetY = block.size * 0.04 * scale;
  }
  ctx.fillStyle = `rgba(${r},${g},${b},${Math.min(1, alpha)})`;
  block.lines.forEach((l, i) => ctx.fillText(l, 0, (i + 0.5) * block.lh - block.height / 2));
  ctx.restore();
}

/**
 * A sung line with its optional translation below it.
 * Positions are given for the centre of the main text, so the translation can be
 * faded in or out without the main text moving.
 */
function lineLayout(ctx, W, H, cue, o) {
  if (o.fill) {
    const key = JSON.stringify([W, H, cue.text, o.showTr && cue.tr, o.font, o.trScale, o.tx(cue.text), fontMark(ctx, o.font)]);
    return remember(fits, key, () => largest(H * 0.5, H * 0.05, H * 0.74, (size) => {
      const main = layoutAt(ctx, W * 0.94, o.tx(cue.text), { size, font: o.font });
      const tr = o.showTr && cue.tr ? layoutAt(ctx, W * 0.94, o.tx(cue.tr), { size: size * o.trScale, font: o.font, weight: 500 }) : null;
      if (!main || (o.showTr && cue.tr && !tr)) return null;
      const gap = tr ? size * 0.12 : 0;
      return { main, tr, gap, height: main.height + (tr ? gap + tr.height : 0) };
    })) || lineLayout(ctx, W, H, cue, { ...o, fill: false });
  }
  const main = layout(ctx, W, H, o.tx(cue.text), { size: o.size, font: o.font });
  const tr = o.showTr && cue.tr ? layout(ctx, W, H, o.tx(cue.tr), { size: o.size * o.trScale, font: o.font, weight: 500 }) : null;
  const gap = tr ? o.size * 0.22 : 0;
  return { main, tr, gap, height: main.height + (tr ? gap + tr.height : 0) };
}

/** Main-text centre for a line whose whole block (text + translation) is centred on cy. */
const mainCentre = (blk, cy) => cy - (blk.height - blk.main.height) / 2;

const translationY = (blk, mainY, scale = 1) => mainY + (blk.main.height / 2 + blk.gap + (blk.tr?.height || 0) / 2) * scale;

function paintLineBacking(ctx, W, blk, mainY, alpha, colors) {
  paintBacking(ctx, W, [{ blk: blk.main, y: mainY }, ...(blk.tr ? [{ blk: blk.tr, y: translationY(blk, mainY) }] : [])], colors.back, alpha, colors.room);
}

function paintLine(ctx, W, blk, mainY, alpha, scale, colors, trAlpha = 1, backing = true) {
  const trY = translationY(blk, mainY, scale);
  const preview = scale <= 0.95; // the small next line has no box or glow, but stays readable
  const shadow = colors.shadow || (preview && !!colors.back);
  if (backing && !preview) paintLineBacking(ctx, W, blk, mainY, alpha, colors);
  paintBlock(ctx, W, blk.main, mainY, alpha, scale, colors.main, shadow);
  if (blk.tr) {
    paintBlock(ctx, W, blk.tr, trY, alpha * trAlpha, scale, colors.tr, shadow);
  }
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Settings of the upcoming line; its size is relative to the line being sung. */
const upcoming = (style) => ({
  scale: Math.min(0.9, Math.max(0.2, Number(style.nextScale) || 0.6)),
  alpha: clamp01(Number(style.nextAlpha ?? 0.5)),
  color: HEX.test(style.nextColor || '') ? style.nextColor : HEX.test(style.color || '') ? style.color : '#ffffff',
});
/** Colour between two #rrggbb colours. */
function mixColor(a, b, k) {
  const part = (c, i) => parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(lerp(part(a, i), part(b, i), k)).toString(16).padStart(2, '0')).join('')}`;
}
const HANDOVER = 0.35; // seconds for the next line to move up into place
const LONG_GAP = 15; // a line followed by a longer gap is taken off the screen by itself
const ease = (x) => x * x * (3 - 2 * x);
const lerp = (a, b, k) => a + (b - a) * k;
const hasText = (c) => !!(c && c.t != null && c.text);

/** Seconds a line stays up when nothing follows it for a long time (instrumental, song end). */
export function holdTime(cue, next, lead) {
  const gap = hasNextTime(next) ? next.t - cue.t : Infinity;
  if (gap <= LONG_GAP) return Infinity;
  const words = cue.text.split(/\s+/).length;
  return Math.max(4, Math.min(Math.max(8, words * 0.8 + 3), gap - lead - 1));
}
const hasNextTime = (c) => !!(c && c.t != null);

/**
 * Draw one complete frame.
 *
 * Timing model: a line is on screen for as long as it is sung (until the next line starts).
 * `lead` seconds before a line starts it already appears – below the current line, smaller
 * and dimmer, or in the main position if the screen is empty – so singers can read ahead
 * without losing the end of the line they are still singing.
 *
 * @param s {
 *   time: media time in seconds, bgTime: animation clock in seconds,
 *   cues, lead,
 *   bg: { theme, palette, media, dim },
 *   style: { font, scale, position: 'upper'|'center'|'lower', showNext, singCue, caps, color, showTr, trColor, trScale,
 *     nextScale, nextAlpha, nextColor (the upcoming line), fill (as big as fits), backing: 'shadow'|'glow'|'box'|'none', backSize, backStrength, backColor },
 *   top: part of the height at the top that is taken by the YouTube player (0..1, default 0),
 *   title, subtitle
 * }
 */
export function drawFrame(ctx, W, H, s) {
  drawBackground(ctx, W, H, s.bgTime, s.bg);
  ctx.save();
  ctx.translate(0, H * (s.top || 0));
  drawLyrics(ctx, W, H * (1 - (s.top || 0)), s);
  ctx.restore();
}

/** The text of a frame, in an area of W x H. */
function drawLyrics(ctx, W, H, s) {
  const { cues, lead, style, time: t } = s;
  const size = H * 0.078 * style.scale;
  const fill = !!style.fill;
  const gap = size * 0.35;
  const tx = (text) => (style.caps ? text.toLocaleUpperCase() : text);
  const hex = (c, d) => (HEX.test(c || '') ? c : d);
  const coming = upcoming(style);
  const back = backingOf(style);
  // Filled text leaves a strip for the upcoming line; a box must not reach into it.
  const colors = { main: hex(style.color, '#ffffff'), tr: hex(style.trColor, '#b8c7e0'), back, room: fill ? H * (0.105 - coming.scale * 0.1) : Infinity, shadow: (style.backing || 'shadow') === 'shadow' };
  const color = colors.main;
  const block = (cue) => lineLayout(ctx, W, H, cue, { fill, size, font: style.font, tx, showTr: style.showTr !== false, trScale: Number(style.trScale) || 0.6 });
  const paint = (c, w, blk, y, alpha, scale = 1) => paintBlock(c, w, blk, y, alpha, scale, color);
  // The next line is previewed below the whole current block (text and translation), without its own translation.
  const previewScale = (own) => (fill ? Math.min(1, (H * 0.2) / own.main.height) : 1) * coming.scale;
  const below = gap + (back?.kind === 'box' ? boxPad(size, back.size) : 0);
  /** Centre of a line with its translation. The upcoming line below it stays inside the picture. */
  const centre = (blk, at) => {
    if (fill) return H * 0.42;
    const after = hasText(cues[at + 1]) ? layout(ctx, W, H, tx(cues[at + 1].text), { size, font: style.font }).height : 0;
    const edge = H * 0.04;
    const highest = edge + blk.height / 2;
    const lowest = Math.max(highest, H - edge - blk.height / 2 - (after && below + after * coming.scale));
    // Below a YouTube video there is less room: use all of it, from right under the video to the bottom.
    if (s.top) return { upper: highest, lower: lowest }[style.position] ?? (highest + lowest) / 2;
    return Math.min(lowest, Math.max(highest, { upper: H * 0.3, lower: H * 0.68 }[style.position] ?? H * 0.5));
  };
  const previewY = (above, at, own) => (fill ? H * 0.9 : centre(above, at) + above.height / 2 + below + (own.main.height * coming.scale) / 2);

  const i = activeIndex(cues, t);
  const cur = cues[i], prev = cues[i - 1], next = cues[i + 1];
  // A line "hands over" to the next one when both are text and follow each other closely.
  const handsOver = (a, b) => hasText(a) && hasText(b) && b.t - a.t <= LONG_GAP;

  // Title card until the first line is announced.
  if (i < 0 && s.title) {
    const firstT = hasNextTime(cues[0]) ? cues[0].t : Infinity;
    const a = Math.min(clamp01(t / 0.8), clamp01((firstT - lead - t) / 0.6));
    const tb = layout(ctx, W, H, tx(s.title), { size: size * 1.15, font: style.font, weight: 700, maxLines: 2 });
    paint(ctx, W, tb, H * 0.47, a);
    if (s.subtitle) {
      const sb = layout(ctx, W, H, s.subtitle, { size: size * 0.45, font: style.font, weight: 400, maxLines: 2 });
      paint(ctx, W, sb, H * 0.47 + tb.height / 2 + size * 0.5, a * 0.75);
    }
  }

  let curBlock = null;
  if (hasText(cur)) {
    curBlock = block(cur);
    const age = t - cur.t;
    // Leave: just before a break cue, or by itself in a long gap.
    const hold = holdTime(cur, next, lead);
    let alpha = clamp01((cur.t + hold - t) / 0.5);
    if (hasNextTime(next) && !next.text) alpha = Math.min(alpha, clamp01((next.t - t) / 0.25));

    if (handsOver(prev, cur)) {
      // Arrive: slide up from the preview position while the previous line fades away;
      // the translation fades in as the line reaches its place.
      const k = ease(clamp01(age / HANDOVER));
      const prevBlock = block(prev);
      // The outgoing translation leaves first and the whole block moves up by its own height,
      // so it never crosses the incoming line.
      // Both boxes or glows are full halfway through, so the picture behind never flashes up.
      paintLineBacking(ctx, W, prevBlock, mainCentre(prevBlock, centre(prevBlock, i - 1)), Math.min(1, 2 * (1 - k)), colors);
      paintLineBacking(ctx, W, curBlock, mainCentre(curBlock, centre(curBlock, i)), alpha * Math.min(1, 2 * k), colors);
      paintLine(ctx, W, prevBlock, mainCentre(prevBlock, centre(prevBlock, i - 1)) - k * (size * 0.9 + prevBlock.height - prevBlock.main.height), 1 - k, 1, colors, clamp01(1 - 3 * k), false);
      paintLine(ctx, W, curBlock, lerp(previewY(prevBlock, i - 1, curBlock), mainCentre(curBlock, centre(curBlock, i)), k),
        alpha * lerp(coming.alpha, 1, k), lerp(previewScale(curBlock), 1, k), { ...colors, main: mixColor(coming.color, colors.main, k) }, k, false);
    } else {
      // Arrived on an empty screen (it was announced in place): brighten when it is sung.
      const sung = style.singCue && lead > 0 ? clamp01(age / 0.3) : 1;
      paintLine(ctx, W, curBlock, mainCentre(curBlock, centre(curBlock, i)), alpha * (lead > 0 ? lerp(0.7, 1, sung) : clamp01(age / 0.3)), 1, colors);
    }
  }

  // Announce the next line `lead` seconds early.
  if (hasText(next)) {
    const until = next.t - t;
    if (handsOver(cur, next)) {
      const window = style.showNext ? Infinity : lead;
      const a = style.showNext ? clamp01((t - cur.t) / 0.4) : clamp01((window - until) / 0.35);
      if (until <= window) {
        const nb = block(next);
        paintLine(ctx, W, nb, previewY(curBlock, i, nb), a * coming.alpha, previewScale(nb), { ...colors, main: coming.color }, 0);
      }
    } else if (until <= lead) {
      const nb = block(next);
      paintLine(ctx, W, nb, mainCentre(nb, centre(nb, i + 1)), clamp01((lead - until) / 0.35) * (style.singCue ? 0.7 : 1), 1, colors);
    }
  }
}

// ---------- Live slides ----------

/** Lay out a slide (each line followed by its translation) to fit the screen. */
function slideLayout(ctx, W, H, slide, style, roomBelow = false) {
  if (style.fill) {
    const key = JSON.stringify(['slide', W, H, slide.lines, style.font, style.caps, style.showTr, style.trScale, roomBelow, fontMark(ctx, style.font)]);
    const big = remember(fits, key, () => largest(H * 0.5, H * 0.04, H * (roomBelow ? 0.8 : 0.92), (size) => {
      const up = (text) => (style.caps ? text.toLocaleUpperCase() : text);
      const items = [];
      for (const l of slide.lines) {
        items.push({ blk: layoutAt(ctx, W * 0.94, up(l.text), { size, font: style.font }), tr: false });
        if (style.showTr !== false && l.tr) items.push({ blk: layoutAt(ctx, W * 0.94, up(l.tr), { size: size * (Number(style.trScale) || 0.6), font: style.font, weight: 500 }), tr: true });
      }
      if (items.some((it) => !it.blk)) return null;
      const gapLine = size * 0.16, gapTr = size * 0.06;
      const height = items.reduce((h, it, i) => h + it.blk.height + (i ? (it.tr ? gapTr : gapLine) : 0), 0);
      return { items, height, gapLine, gapTr, size };
    }));
    if (big) return big;
  }
  const tx = (text) => (style.caps ? text.toLocaleUpperCase() : text);
  const showTr = style.showTr !== false;
  const trScale = Number(style.trScale) || 0.6;
  const maxH = H * (style.position === 'center' ? 0.82 : 0.5);
  let size = H * 0.075 * (Number(style.scale) || 1);
  for (let guard = 0; guard < 20; guard++) {
    const items = [];
    for (const l of slide.lines) {
      items.push({ blk: layout(ctx, W, H, tx(l.text), { size, font: style.font, maxLines: 3 }), tr: false });
      if (showTr && l.tr) items.push({ blk: layout(ctx, W, H, tx(l.tr), { size: size * trScale, font: style.font, weight: 500, maxLines: 3 }), tr: true });
    }
    const gapLine = size * 0.35, gapTr = size * 0.12;
    let height = 0;
    items.forEach((it, i) => { height += it.blk.height + (i ? (it.tr ? gapTr : gapLine) : 0); });
    if (height <= maxH || size < H * 0.03) return { items, height, gapLine, gapTr, size };
    size *= 0.92;
  }
  return null;
}

/**
 * Draw one live-slide frame.
 * @param s { bgTime, bg, style, slide, prev, mix (0..1 crossfade from prev to slide), clear, black (0..1), nextLine }
 */
export function drawSlide(ctx, W, H, s) {
  drawBackground(ctx, W, H, s.bgTime, s.bg);
  const style = s.style;
  const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);
  const colors = { main: hex(style.color, '#ffffff'), tr: hex(style.trColor, '#b8c7e0') };
  const back = backingOf(style);
  const coming = upcoming(style);
  const shadow = (style.backing || 'shadow') === 'shadow';
  const cy = style.fill ? H * (s.nextLine ? 0.44 : 0.5) : { upper: H * 0.3, lower: H * 0.72 }[style.position] ?? H * 0.5;
  const paintSlide = (slide, alpha, backAlpha = alpha) => {
    if (!slide || alpha <= 0.003) return;
    const lay = slideLayout(ctx, W, H, slide, style, !!s.nextLine);
    if (!lay) return;
    let y = cy - lay.height / 2;
    const parts = lay.items.map((it, i) => {
      if (i) y += it.tr ? lay.gapTr : lay.gapLine;
      y += it.blk.height;
      return { ...it, y: y - it.blk.height / 2 };
    });
    paintBacking(ctx, W, parts, back, backAlpha);
    for (const p of parts) paintBlock(ctx, W, p.blk, p.y, alpha, 1, p.tr ? colors.tr : colors.main, shadow);
  };
  if (!s.clear) {
    const mix = s.mix ?? 1;
    const both = s.prev && s.slide; // when both show, the picture behind must not flash up
    paintSlide(s.prev, 1 - mix, both ? Math.min(1, 2 * (1 - mix)) : 1 - mix);
    paintSlide(s.slide, mix, both ? Math.min(1, 2 * mix) : mix);
    if (s.nextLine) {
      const blk = layout(ctx, W, H, style.caps ? s.nextLine.toLocaleUpperCase() : s.nextLine, { size: H * 0.053 * coming.scale, font: style.font, weight: 500, maxLines: 1 });
      paintBlock(ctx, W, blk, H * 0.94, coming.alpha * mix, 1, coming.color);
    }
  }
  if (s.black > 0) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, s.black)})`;
    ctx.fillRect(0, 0, W, H);
  }
}
