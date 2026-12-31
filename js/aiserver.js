// Own AI server (e.g. Ollama or LM Studio on a Mac mini), reached through the OpenAI-compatible
// API both offer: /v1/models, /v1/chat/completions and – for speech servers – /v1/audio/transcriptions.

/** Google's Gemini offers the same API. It needs a key of one's own. */
export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
export const GEMINI_MODEL = 'gemini-3.8-flash';

export const LANG = { de: 'German', en: 'English' };

/** "https://host:11434" or ".../v1/" -> "https://host:11434/v1" */
export function apiBase(url) {
  let u = String(url || '').trim().replace(/\/+$/, '');
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = `http://${u}`;
  return /\/(v1|openai)$/i.test(u) ? u : `${u}/v1`;
}

/** Browsers block plain-http addresses from an https page, except this computer itself. */
export function blockedByBrowser(url, pageProtocol = globalThis.location?.protocol) {
  try {
    const u = new URL(apiBase(url));
    return pageProtocol === 'https:' && u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch { return false; }
}

async function call(cfg, path, init = {}, timeoutMs = 300000) {
  if (!cfg.url) throw new Error('Enter the address of your AI server first.');
  if (blockedByBrowser(cfg.url)) throw new Error('The browser blocks http:// addresses from this page. Use an https:// address (for example with Tailscale, see the guide).');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const headers = { ...(init.headers || {}) };
  if (cfg.key) headers.Authorization = `Bearer ${cfg.key}`;
  let res;
  try {
    res = await fetch(apiBase(cfg.url) + path, { ...init, headers, signal: ctl.signal });
  } catch (err) {
    throw new Error(err.name === 'AbortError' ? 'The AI took too long to answer.'
      : cfg.url === GEMINI_URL ? 'Google Gemini is not reachable. Is this computer online?'
      : 'The AI server is not reachable. Is it running, is the address right, and does it allow this website (OLLAMA_ORIGINS / “Enable CORS”)?');
  } finally { clearTimeout(timer); }
  if (!res.ok) {
    let detail = '';
    try { const j = await res.json(); detail = (Array.isArray(j) ? j[0] : j)?.error?.message || ''; } catch { /* no JSON */ }
    const err = new Error(`${cfg.url === GEMINI_URL ? 'Google Gemini' : 'The AI server'} answered with error ${res.status}${detail ? `: ${detail}` : ''}.`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export async function listModels(cfg) {
  const j = await call(cfg, '/models', {}, 15000);
  return (j.data || []).map((m) => String(m.id || '').replace(/^models\//, '')).filter(Boolean).sort();
}

const stripThinking = (s) => String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

export async function chat(cfg, messages, { schema = null } = {}) {
  const body = { model: cfg.model, messages, stream: false };
  if (cfg.url !== GEMINI_URL) body.temperature = 0.3; // Gemini works best with its own setting
  if (schema) body.response_format = { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } };
  let j;
  try {
    j = await call(cfg, '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch (err) {
    if (!schema || err.status !== 400) throw err;
    delete body.response_format; // some servers do not support structured output: plain request
    j = await call(cfg, '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  return stripThinking(j.choices?.[0]?.message?.content);
}

/** Pull `n` lines out of a model answer: {"lines":[…]}, a bare array, or numbered lines. */
export function parseLines(text, n) {
  const t = stripThinking(text).replace(/^```(?:json)?\s*|\s*```$/g, '');
  for (const candidate of [t, t.match(/\{[\s\S]*\}/)?.[0], t.match(/\[[\s\S]*\]/)?.[0]]) {
    if (!candidate) continue;
    try {
      const j = JSON.parse(candidate);
      const arr = Array.isArray(j) ? j : Array.isArray(j.lines) ? j.lines : null;
      if (arr) return arr.map((x) => String(typeof x === 'object' && x ? x.text ?? x.translation ?? '' : x).trim());
    } catch { /* try the next form */ }
  }
  const numbered = t.split(/\r?\n/).map((l) => l.match(/^\s*(\d+)[.):]\s*(.*)$/)).filter(Boolean);
  if (numbered.length === n) return numbered.map((m) => m[2].trim());
  return t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

export const HOUSE_RULES = 'Write all names of GOD in capitals (GOD, LORD, JESUS, CHRIST – in German GOTT, HERR, JESUS, CHRISTUS). Capitalise titles of GOD (King, Father, Saviour, Holy Spirit – in German also Heiliger Geist) and pronouns that refer to GOD (He, Him, His, You, Your – in German Er, Ihn, Ihm, Sein, Du, Dich, Dir, Dein), but not pronouns that refer to people. Write German in Swiss spelling: ss instead of ß, quotation marks « ».';
export const DEFAULT_STYLE = `Natural, reverent and singable where possible. ${HOUSE_RULES}`;

/** `song` is the whole song: a line on its own often has no clear meaning. */
export function translationMessages(lines, from, to, style = DEFAULT_STYLE, song = '') {
  return [
    {
      role: 'system',
      content: `You translate Christian worship song lyrics from ${LANG[from]} to ${LANG[to]} for projection under the original lines during a church service. `
        + 'First understand the whole song: who is speaking to whom, which sentences run over several lines, and which Bible passages it quotes. '
        + `Then translate the meaning in natural ${LANG[to]}, as a native speaker would say it in church, not word by word. Replace idioms and unusual word order. `
        + `Where a line quotes the Bible, use the wording familiar from ${LANG[to]} Bibles. Keep the same word for the same idea in the whole song. Add nothing that the song does not say. `
        + 'Each translation is shown under its own line, so it must fit that line, also when the sentence goes on in the next one. '
        + `Keep the order of the lines. Answer only with JSON of the form {"lines": ["…", …]} containing exactly ${lines.length} strings – one per input line, never merged or split, no notes. `
        + `Style: ${style}`,
    },
    { role: 'user', content: JSON.stringify(song ? { song, lines } : { lines }) },
  ];
}

export function correctionMessages(lines) {
  return [
    {
      role: 'system',
      content: 'You proofread German and English worship song lyrics. Correct only spelling, grammar and capital letters; never change the wording, the language or the order of words. '
        + `${HOUSE_RULES} `
        + `Answer only with JSON of the form {"lines": ["…", …]} containing exactly ${lines.length} strings – one per input line, never merged or split, unchanged lines included, no notes.`,
    },
    { role: 'user', content: JSON.stringify({ lines }) },
  ];
}

/** Translate lyric lines with the server. */
export const translateLines = (cfg, lines, { from, to, style, song, onProgress } = {}) => askLines(cfg, lines, (batch) => translationMessages(batch, from, to, style, song), onProgress);

/** Proofread lyric lines with the server. */
export const proofreadLines = (cfg, lines, { onProgress } = {}) => askLines(cfg, lines, correctionMessages, onProgress);

/** Send lines in batches; each batch must come back with the same number of lines. */
async function askLines(cfg, lines, messages, onProgress = () => {}) {
  const out = [];
  const schema = { type: 'object', properties: { lines: { type: 'array', items: { type: 'string' } } }, required: ['lines'], additionalProperties: false };
  for (let i = 0; i < lines.length; i += 30) {
    const batch = lines.slice(i, i + 30);
    onProgress(i, lines.length);
    let got = parseLines(await chat(cfg, messages(batch), { schema }), batch.length);
    if (got.length !== batch.length) {
      // One more try, then line by line – a missing line would shift all following lines.
      got = parseLines(await chat(cfg, messages(batch), { schema }), batch.length);
      if (got.length !== batch.length) {
        got = [];
        for (const line of batch) got.push(parseLines(await chat(cfg, messages([line]), { schema }), 1)[0] || '');
      }
    }
    out.push(...got);
  }
  return out;
}

/** 16-bit mono WAV from samples (sent instead of a large video file). */
export function wavBlob(samples, sampleRate = 16000) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}

/** Words with times from an OpenAI-style verbose_json transcription (word list, or segments split evenly). */
export function wordsFromTranscription(j) {
  const fromList = (list) => list.map((w) => ({ text: String(w.word ?? w.text ?? '').trim(), start: Number(w.start), end: Number(w.end) }))
    .filter((w) => w.text && Number.isFinite(w.start));
  if (Array.isArray(j.words) && j.words.length) return fromList(j.words);
  const words = [];
  for (const seg of j.segments || []) {
    if (Array.isArray(seg.words) && seg.words.length) { words.push(...fromList(seg.words)); continue; }
    const parts = String(seg.text || '').trim().split(/\s+/).filter(Boolean);
    const step = (seg.end - seg.start) / Math.max(1, parts.length);
    parts.forEach((p, k) => words.push({ text: p, start: seg.start + k * step, end: seg.start + (k + 1) * step }));
  }
  return words;
}

export async function transcribe(cfg, wav, { language = '' } = {}) {
  const form = new FormData();
  form.append('file', wav, 'song.wav');
  form.append('model', cfg.model || 'whisper-1');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  if (language) form.append('language', language);
  return wordsFromTranscription(await call(cfg, '/audio/transcriptions', { method: 'POST', body: form }, 900000));
}
