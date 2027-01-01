import { parseLyrics, parseLrcMeta, listSections, retimeFrom, splitTranslation, pairTranslation, applyTranslations, translationsOf, guessLanguage, translationJob, parseTime, formatTime, activeIndex, toLrc, toSrt, alignLyrics, wordsToCues } from './lyrics.js';
import { THEMES, PALETTES, customPalette } from './backgrounds.js';
import { drawFrame } from './renderer.js';
import { loadLibrary, saveLibrary, newId, searchSongs, mergeLibrary, addSong, displayName, groupOf, shareable, currentSet, removeSong, playable } from './library.js';
import { initSets } from './sets.js';
import { keepFile, keptFile, dropFile, keepHandle, keptHandle } from './files.js';
import { SongFolder, canUseFolder } from './folder.js';
import { setupLink, readSetup, SETUP_FIELDS } from './setup.js';
import { parseSongFile, toOpenLyrics, toChordPro } from './songs.js';
import { initLive } from './live.js';
import { parseYouTubeId, videoInfo, YouTubeMedia } from './youtube.js';
import { searchVideos, searchPage, looksLikeLink } from './ytsearch.js';
import { canChromeTranslate, chromeTranslate } from './chrometranslate.js';
import { cleanVideoTitle, rankLyrics, clearMatch } from './slides.js';
import { corrections, applyCorrections, textLines } from './correct.js';
import { editLine, editTranslation } from './sheet.js';
import { listModels, translateLines, proofreadLines, transcribe, wavBlob, DEFAULT_STYLE, GEMINI_URL, GEMINI_MODEL, blockedByBrowser } from './aiserver.js';

const $ = (id) => document.getElementById(id);
const videoEl = $('media');
let media = videoEl; // the audio/video file, or a YouTubeMedia with the same interface
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const stage = $('stage');
const FULL_FRAME = [1920, 1080];

const state = {
  cues: [],
  file: null,
  hasVideo: false,
  bgMedia: null, // user-supplied background image / video
  tap: null, // { index } while tap-sync is running
  recorder: null,
  busy: false, // auto-sync running
  sections: [], // sections of the lyric sheet, for inserting repeats while tapping
  bgFile: null, // the file behind bgMedia (sent to the live screen window)
  songId: null, // library song shown in the editor (null = not saved yet)
  youtube: null, // YouTubeMedia while the song comes from YouTube
  videoId: null, // its video id; stored with the song
  mediaName: '', // name of the song's own audio/video file; the file itself is kept in the browser
};

let setPlay = null; // { index, id, started } while a set is played

// ---------- Settings (remembered between visits) ----------

const LOOK = ['linesPerSlide', 'nextOnScreen', 'showTr', 'trColor', 'trScale', 'lead', 'theme', 'palette', 'position', 'font', 'scale', 'fill', 'backing', 'backSize', 'backStrength', 'backColor', 'dim', 'singCue', 'showNext', 'nextAlpha', 'nextScale', 'nextColor', 'caps', 'textColor', 'bgColor', 'customA', 'customB'];
const SETTINGS = [...LOOK, 'ripple', 'language', 'model', 'resolution', 'aiEngine', 'aiUrl', 'aiModel', 'aiKey', 'aiStyle', 'geminiKey', 'geminiModel', 'ytKey', 'sttEngine', 'sttUrl', 'sttModel'];
$('aiStyle').value = DEFAULT_STYLE;

for (const [key, t] of Object.entries(THEMES)) $('theme').add(new Option(t.name, key));
for (const [key, p] of Object.entries(PALETTES)) $('palette').add(new Option(p.name, key));
$('palette').add(new Option('Own colours…', 'custom'));

function readStore(key) {
  try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { return {}; } // storage unavailable
}

function applySettings(saved, ids) {
  for (const id of ids) {
    const el = $(id);
    if (!(id in saved)) continue;
    if (el.type === 'checkbox') el.checked = !!saved[id];
    else if (el.tagName !== 'SELECT' || [...el.options].some((o) => o.value === saved[id])) el.value = saved[id];
  }
  // Looks saved before the upcoming line had its own colour.
  if (ids.includes('nextColor') && !saved.nextColor && saved.textColor) $('nextColor').value = saved.textColor;
}

const loadSettings = () => applySettings(readStore('psws-settings'), SETTINGS);
const currentValues = (ids) => Object.fromEntries(ids.map((id) => [id, $(id).type === 'checkbox' ? $(id).checked : $(id).value]));

function saveSettings() {
  try { localStorage.setItem('psws-settings', JSON.stringify(currentValues(SETTINGS))); } catch { /* storage unavailable */ }
}

loadSettings();
if (/^Natural, reverent and singable where possible\. Keep names and titles of God as written/.test($('aiStyle').value)) $('aiStyle').value = DEFAULT_STYLE; // the earlier default
for (const id of SETTINGS) $(id).addEventListener('input', () => { saveSettings(); refresh(); });

// ---------- Templates: named sets of the "Look" settings, kept in this browser ----------

function renderTemplates(selected = '') {
  const sel = $('template');
  sel.length = 1;
  for (const name of Object.keys(readStore('psws-templates')).sort()) sel.add(new Option(name, name));
  sel.value = selected;
  $('templateDelete').disabled = !sel.value;
}

$('template').addEventListener('change', () => {
  const tpl = readStore('psws-templates')[$('template').value];
  if (tpl) { applySettings(tpl, LOOK); saveSettings(); }
  $('templateDelete').disabled = !$('template').value;
  refresh();
});

$('templateSave').addEventListener('click', () => {
  const name = (prompt('Name for this template (an existing name is overwritten):', $('template').value || '') || '').trim();
  if (!name) return;
  const all = readStore('psws-templates');
  all[name] = currentValues(LOOK);
  try { localStorage.setItem('psws-templates', JSON.stringify(all)); } catch { return setStatus('Templates cannot be saved in this browser (storage is blocked).', true); }
  renderTemplates(name);
});

$('templateDelete').addEventListener('click', () => {
  const all = readStore('psws-templates');
  delete all[$('template').value];
  try { localStorage.setItem('psws-templates', JSON.stringify(all)); } catch { /* storage unavailable */ }
  renderTemplates();
});

renderTemplates();

// ---------- Helpers ----------

function setStatus(text, error = false) {
  const el = $('status');
  el.hidden = !text;
  el.textContent = text || '';
  el.classList.toggle('error', error);
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function baseName() {
  const raw = $('title').value.trim() || (state.file ? state.file.name.replace(/\.[^.]+$/, '') : 'worship-song');
  return raw.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'worship-song';
}

const timedCount = () => state.cues.filter((c) => c.t != null).length;

/** Keep timed cues in time order, untimed ones after them in their original order. */
function sortCues() {
  const timed = state.cues.filter((c) => c.t != null).sort((a, b) => a.t - b.t);
  state.cues = [...timed, ...state.cues.filter((c) => c.t == null)];
}

function refresh() {
  const hasMedia = !!state.file;
  const hasTimed = timedCount() > 0;
  const rec = !!state.recorder;
  $('leadValue').textContent = `${Number($('lead').value).toFixed(1)} s`;
  $('play').disabled = $('seek').disabled = !hasMedia || rec;
  $('tapSync').disabled = !hasMedia || !state.cues.length || rec || state.busy;
  $('autoSync').disabled = !hasMedia || rec || state.busy || !!state.tap;
  $('present').disabled = !hasMedia || rec;
  $('record').disabled = !hasMedia || !!state.tap || state.busy || !!state.youtube;
  $('record').title = state.youtube ? 'Not possible with YouTube videos (they cannot be copied). Use “Full screen”, or save subtitles (.srt).' : '';
  $('saveLrc').disabled = $('saveSrt').disabled = !hasTimed;
  $('tapSync').textContent = state.tap ? 'Stop tapping' : 'Tap along';
  $('tapSync').classList.toggle('active', !!state.tap);
  $('record').textContent = rec ? 'Stop & save' : 'Export video';
  $('record').classList.toggle('active', rec);
  $('tapHelp').hidden = !state.tap;
  $('recBadge').hidden = !rec;
  $('bgClear').hidden = !state.bgMedia;
  $('play').textContent = media.paused ? '▶' : '❚❚';
  const plain = $('theme').value === 'solid' && !state.bgMedia;
  $('bgColorLabel').style.visibility = plain ? 'visible' : 'hidden';
  $('palette').disabled = $('dim').disabled = plain;
  $('customColors').hidden = plain || $('palette').value !== 'custom';
  const backing = $('backing').value;
  $('backingOptions').hidden = backing !== 'glow' && backing !== 'box';
  $('backSizeLabel').textContent = backing === 'box' ? 'Space inside the box' : 'How far the glow reaches';
  $('scale').disabled = $('position').disabled = $('fill').checked; // the size follows from the text
  $('startHint').hidden = hasMedia || state.cues.length > 0;
  const lines = state.cues.filter((c) => c.text);
  const timed = lines.filter((c) => c.t != null).length;
  $('stepSongInfo').textContent = $('title').value.trim() || (hasMedia ? state.file.name : '');
  $('stepLyricsInfo').textContent = lines.length ? `${lines.length} lines` : '';
  $('stepTimingInfo').textContent = !lines.length ? '' : timed === lines.length ? 'Done' : `${timed} of ${lines.length}`;
}

/** Open one step of the panel (the others close). */
function openStep(id) {
  for (const step of document.querySelectorAll('.step')) step.open = step.id === id;
}
$('status').addEventListener('click', () => setStatus(''));
$('title').addEventListener('input', refresh);
$('startYt').addEventListener('click', () => { openStep('stepSong'); $('ytUrl').focus(); });

// ---------- Song ----------

$('mediaFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  stopTap();
  stopSet();
  useFile(file);
  if (state.songId) rememberFile(state.songId);
  openStep(!state.cues.length ? 'stepLyrics' : timedCount() ? 'stepLook' : 'stepTiming');
});

/** Play an audio or video file; resolves when it is ready (or cannot be played). */
function useFile(file) {
  useYouTube(null);
  $('ytUrl').value = '';
  state.file = file;
  state.mediaName = file.name;
  $('mediaName').textContent = file.name;
  if (videoEl.src) URL.revokeObjectURL(videoEl.src);
  videoEl.src = URL.createObjectURL(file);
  videoEl.load();
  return new Promise((resolve) => { for (const ev of ['loadedmetadata', 'error']) videoEl.addEventListener(ev, resolve, { once: true }); });
}

/** Keep the file with its song, so that the song can be played again another day. */
function rememberFile(songId) {
  if (!(state.file instanceof File)) return;
  keepFile(songId, state.file).catch(() => setStatus(`“${state.file?.name}” is too big to be kept in this browser. Choose it again next time.`, true));
}

function bindMedia(m) {
  m.addEventListener('loadedmetadata', () => {
    state.hasVideo = m.videoWidth > 0 && !state.youtube;
    $('seek').max = m.duration || 1;
    const opt = [...$('theme').options].find((o) => o.value === 'source');
    if (state.hasVideo && !opt) $('theme').add(new Option('Video from the song file', 'source'));
    if (!state.hasVideo && opt) { if ($('theme').value === 'source') $('theme').value = 'aurora'; opt.remove(); }
    refresh();
  });
  m.addEventListener('error', () => {
    if (m.error?.message && state.youtube) setStatus(m.error.message, true);
    else if (state.file) setStatus(`This browser cannot play “${state.file.name}”. Try MP3, M4A, WAV or MP4.`, true);
  });
  for (const ev of ['play', 'pause', 'ended']) m.addEventListener(ev, refresh);
  m.addEventListener('play', () => { $('seek').max = m.duration || 1; }); // YouTube may know it only now
  // In a set, the next song follows; a song that cannot be played is passed over.
  m.addEventListener('ended', () => { if (setPlay?.started && m === media) stepSet(1); });
  m.addEventListener('error', () => { if (setPlay?.started && m === media) stepSet(1); });
}
bindMedia(videoEl);

// ---------- YouTube ----------

/** Switch the song source to a YouTube video (id), or back to files (null). */
function useYouTube(id, { reuse = false } = {}) {
  state.mediaName = '';
  if (id && reuse && state.youtube?.player?.cueVideoById) {
    state.youtube.change(id);
    state.videoId = id;
    return state.youtube;
  }
  if (state.youtube) {
    state.youtube.destroy();
    state.youtube = null;
    $('ytHost').textContent = '';
  }
  document.body.classList.toggle('youtube', !!id);
  state.videoId = id || null;
  [canvas.width, canvas.height] = FULL_FRAME;
  if (!id) { media = videoEl; return null; }
  if (!videoEl.paused) videoEl.pause();
  const yt = new YouTubeMedia($('ytHost'), id);
  bindMedia(yt);
  state.youtube = yt;
  media = yt;
  return yt;
}

/** Take the audio/video file or YouTube video out of the player. */
function unloadMedia() {
  stopTap();
  useYouTube(null);
  if (videoEl.src) {
    videoEl.pause();
    URL.revokeObjectURL(videoEl.src);
    videoEl.removeAttribute('src');
    videoEl.load();
  }
  state.file = null;
  state.hasVideo = false;
  const opt = [...$('theme').options].find((o) => o.value === 'source');
  if (opt) { if ($('theme').value === 'source') $('theme').value = 'aurora'; opt.remove(); }
  $('mediaFile').value = $('ytUrl').value = '';
  $('ytResults').textContent = '';
  showLinkButton();
  $('mediaName').textContent = 'Choose audio or video file…';
  $('seek').value = 0;
  $('clock').textContent = '0:00 / 0:00';
}

/** The YouTube sign-in is in another tab: afterwards load the player again, so that it sees the account. */
let signingIn = false;
$('ytSignIn').addEventListener('click', () => { signingIn = true; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !signingIn) return;
  signingIn = false;
  if (!state.youtube || !media.paused || state.tap) return;
  const at = media.currentTime;
  const { info } = state.youtube;
  const yt = useYouTube(state.videoId);
  yt.info = info;
  yt.ready.then(() => { if (at > 0 && state.youtube === yt) yt.currentTime = at; }, () => {});
});

/** The video id of the link in the field; the field can also hold words to search for. */
const linkedVideo = () => (looksLikeLink($('ytUrl').value) ? parseYouTubeId($('ytUrl').value) : null);
function showLinkButton() { $('ytLoad').textContent = looksLikeLink($('ytUrl').value) ? 'Load' : 'Search'; }
const searchOrLoad = () => (looksLikeLink($('ytUrl').value) ? loadYouTubeLink() : searchYouTube());
$('ytLoad').addEventListener('click', searchOrLoad);
$('ytUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') searchOrLoad(); });
$('ytUrl').addEventListener('input', showLinkButton);
$('ytUrl').addEventListener('paste', () => setTimeout(() => { // a pasted link needs no click on Load
  const id = linkedVideo();
  if (id && id !== state.youtube?.id && document.body.dataset.mode === 'video') loadYouTubeLink();
}));

/** Load the video in the link field. For a saved song (`saved`) only the video is loaded, its lyrics are there. */
async function loadYouTubeLink({ saved = false } = {}) {
  const id = linkedVideo();
  showLinkButton();
  if (!id) return setStatus('That is not a YouTube link. Copy the address of the video, e.g. https://www.youtube.com/watch?v=…', true);
  $('ytResults').textContent = '';
  stopTap();
  if (!saved) stopSet();
  const yt = useYouTube(id, { reuse: saved });
  state.file = { name: 'YouTube video', youtube: true };
  $('mediaName').textContent = 'Choose audio or video file…';
  if (!saved) setStatus('Loading the YouTube video…');
  if (!saved && !state.cues.length) openStep('stepLyrics');
  refresh();
  const looking = videoInfo(id);
  if (saved) { // ready as soon as the player is; the name can follow
    looking.then((info) => { if (state.youtube === yt && yt.id === id) yt.info = info; });
    await yt.ready.catch(() => null);
    return refresh();
  }
  const [info] = await Promise.all([looking, yt.ready.catch(() => null)]);
  if (state.youtube !== yt || yt.id !== id || yt.error) return refresh();
  state.file.name = info.title || 'YouTube video';
  yt.info = info;
  if (!$('title').value.trim() && info.title) $('title').value = cleanVideoTitle(info.title, info.author).track || info.title;
  setStatus(`“${state.file.name}” loaded. Lyrics are shown below the video; time them with Tap along. Saving a video file is not possible with YouTube.`);
  refresh();
  findLyrics({ auto: true });
}

/** 245 -> "4:05" */
const minutes = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Words in the link field: search YouTube, here with an own key, otherwise in another tab. */
let ytSearch = 0;
async function searchYouTube() {
  const query = $('ytUrl').value.trim() || [$('title').value, $('subtitle').value].map((s) => s.trim()).filter(Boolean).join(' ');
  if (!query) return setStatus('Type a song title (and artist) to search on YouTube.', true);
  const key = $('ytKey').value.trim();
  if (!key) {
    window.open(searchPage(query), '_blank', 'noopener');
    return setStatus('The search is open on YouTube. Copy the link of the right video there and paste it here.');
  }
  $('ytUrl').value = query;
  const box = $('ytResults');
  const search = ++ytSearch;
  setStatus('');
  box.textContent = 'Searching…';
  let videos;
  try {
    videos = await searchVideos(query, key);
  } catch (err) {
    if (search !== ytSearch) return;
    box.textContent = `${err.message} `;
    box.append(Object.assign(document.createElement('a'), { href: searchPage(query), target: '_blank', rel: 'noopener', textContent: 'Search on YouTube' }));
    return;
  }
  if (search !== ytSearch || $('ytUrl').value !== query) return;
  box.textContent = videos.length ? '' : 'Nothing found. Try other words.';
  for (const v of videos) {
    const b = Object.assign(document.createElement('button'), { className: 'result', type: 'button' });
    const text = Object.assign(document.createElement('span'), { className: 'text', textContent: v.title });
    text.append(Object.assign(document.createElement('span'), { className: 'meta', textContent: [v.author, v.seconds ? minutes(v.seconds) : ''].filter(Boolean).join(' · ') }));
    if (v.thumb) b.append(Object.assign(document.createElement('img'), { src: v.thumb, alt: '', loading: 'lazy' }));
    b.append(text);
    b.addEventListener('click', () => { $('ytUrl').value = `https://youtu.be/${v.id}`; loadYouTubeLink(); });
    box.append(b);
  }
  const terms = Object.assign(document.createElement('p'), { className: 'muted' });
  const link = (href, textContent) => Object.assign(document.createElement('a'), { href, textContent, target: '_blank', rel: 'noopener' });
  terms.append('Results from YouTube. ', link('https://www.youtube.com/t/terms', 'YouTube terms'), ' · ', link('https://policies.google.com/privacy', 'Google privacy policy'));
  if (videos.length) box.append(terms);
}

// ---------- Lyrics from LRCLIB (free lyrics database) ----------

const LRCLIB_CLIENT = 'PraiseSongsWithSubs/1.0 (https://github.com/back2church/praise-songs-with-subs)';

function lyricsQuery() {
  const info = state.youtube?.info;
  if (info?.title) {
    const { artist, track } = cleanVideoTitle(info.title, info.author);
    return { q: `${artist} ${track}`.trim(), artist, track };
  }
  const track = $('title').value.trim();
  return { q: track, artist: '', track };
}

/** Search LRCLIB; with auto, apply a clear match to an empty editor and otherwise just list the results. */
async function findLyrics({ auto = false } = {}) {
  const query = auto || !$('lyricsQuery').value.trim() ? lyricsQuery() : { q: $('lyricsQuery').value.trim(), artist: '', track: $('lyricsQuery').value.trim() };
  if (!query.q) return setStatus('Type the song title (and artist) to search for lyrics.', true);
  $('lyricsQuery').value = query.q;
  $('lyricsFind').open = true;
  const box = $('lyricsResults');
  box.textContent = 'Searching…';
  let results;
  try {
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query.q)}`, { headers: { 'Lrclib-Client': LRCLIB_CLIENT } });
    if (!res.ok) throw new Error(res.status === 429 ? 'too many searches, wait a minute' : `error ${res.status}`);
    results = await res.json();
  } catch (err) {
    box.textContent = `The lyrics search is not reachable (${err.message}).`;
    return;
  }
  const duration = state.file ? media.duration : 0;
  const ranked = rankLyrics(results, { track: query.track, artist: query.artist, duration });
  box.textContent = '';
  if (!ranked.length) { box.textContent = 'Nothing found. Try fewer words, or the English title.'; return; }
  const best = clearMatch(ranked, duration);
  for (const r of ranked.slice(0, 8)) {
    const b = document.createElement('button');
    b.className = 'result' + (r === best ? ' best' : '');
    const len = r.duration ? `${Math.floor(r.duration / 60)}:${String(Math.round(r.duration % 60)).padStart(2, '0')}` : '';
    const diff = duration && r.duration ? Math.round(r.duration - duration) : null;
    b.append(Object.assign(document.createElement('b'), { textContent: r.trackName }), ` – ${r.artistName}`,
      Object.assign(document.createElement('span'), {
        className: 'meta',
        textContent: [len, r.syncedLyrics ? 'timed' : r.plainLyrics ? 'text only' : 'no lyrics', diff != null && Math.abs(diff) <= 2 ? 'same length' : diff != null ? `${diff > 0 ? '+' : ''}${diff} s` : ''].filter(Boolean).join(' · '),
      }));
    b.addEventListener('click', () => applyFound(r));
    box.append(b);
  }
  if (auto && best && !$('lyricsText').value.trim()) applyFound(best, true);
  else if (auto) setStatus('Lyrics search done – pick the right version under “Find lyrics online”.');
}

function applyFound(r, auto = false) {
  const text = r.syncedLyrics || r.plainLyrics;
  if (!text) return setStatus('This entry has no lyrics.', true);
  if ($('lyricsText').value.trim() && !auto && !confirm('Replace the lyrics in the editor with this version?')) return;
  $('lyricsText').value = text;
  if (!$('title').value.trim()) $('title').value = r.trackName;
  if (!$('subtitle').value.trim()) $('subtitle').value = r.artistName;
  state.cues = []; // no "replace timing?" question: this is new lyrics
  applyLyrics();
  live.songChanged();
  setStatus(r.syncedLyrics
    ? `Timed lyrics for “${r.trackName}” applied${auto ? ' (exact match)' : ''}. If the video starts later or earlier than the recording, use “Shift all”. Lyrics: LRCLIB.`
    : `Lyrics for “${r.trackName}” applied (text only – time them with Tap along). Lyrics: LRCLIB.`);
}

$('lyricsSearch').addEventListener('click', () => findLyrics());
$('lyricsQuery').addEventListener('keydown', (e) => { if (e.key === 'Enter') findLyrics(); });
$('lyricsFind').addEventListener('toggle', () => {
  if ($('lyricsFind').open && !$('lyricsQuery').value.trim()) $('lyricsQuery').value = lyricsQuery().q;
});

function togglePlay() {
  if (!state.file || state.recorder) return;
  if (media.paused) media.play(); else media.pause();
}
$('play').addEventListener('click', togglePlay);
$('seek').addEventListener('input', () => { media.currentTime = Number($('seek').value); });

// ---------- Lyrics ----------

$('lyricsFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $('lyricsText').value = await file.text();
  e.target.value = '';
  applyLyrics();
});
$('applyLyrics').addEventListener('click', applyLyrics);

function applyLyrics() {
  const text = $('lyricsText').value;
  const { cues, timed } = parseLyrics(text);
  if (!cues.length) return setStatus('No lyrics found – paste some text first.', true);
  if (timedCount() && !timed && !confirm('Replace the current lyrics and their timing?')) return;
  stopTap();
  state.cues = cues;
  state.sections = timed ? [] : listSections(text);
  applyTranslationText(false);
  const meta = parseLrcMeta(text);
  if (meta.ti && !$('title').value) $('title').value = meta.ti;
  if (meta.ar && !$('subtitle').value) $('subtitle').value = meta.ar;
  setStatus(timed ? `${cues.filter((c) => c.text).length} timed lines loaded.` : `${cues.length} lines loaded (repeats written out). ${state.file ? 'Now set the timing: tap along or auto-sync.' : 'Now choose the song file or YouTube video.'}`);
  renderCues();
  refresh();
  if (document.body.dataset.mode === 'video') openStep(!state.file ? 'stepSong' : timed ? 'stepLook' : 'stepTiming');
}

// ---------- Translation ----------

/** Match the translation box line by line to the lyrics box and put each translation on its line. */
function applyTranslationText(rerender = true) {
  const trText = $('trText').value;
  if (!trText.trim()) { $('trInfo').textContent = ''; return; }
  const { map, lyricsCount, translationCount } = pairTranslation($('lyricsText').value, trText);
  const matched = applyTranslations(state.cues, map);
  const total = state.cues.filter((c) => c.text).length;
  $('trInfo').textContent = lyricsCount === translationCount
    ? `${matched} of ${total} lines have a translation.`
    : `Lyrics have ${lyricsCount} lines, the translation ${translationCount}: check that they line up. ${matched} of ${total} lines matched.`;
  if (rerender) renderCues();
}

// Pre-select the direction from the language of the lyrics.
$('trDetails').addEventListener('toggle', () => {
  if ($('trDetails').open && $('lyricsText').value.trim()) $('trDirection').value = guessLanguage($('lyricsText').value) === 'de' ? 'de-en' : 'en-de';
});

$('trSettings').addEventListener('click', () => {
  $('aiDetails').open = true;
  $('aiDetails').scrollIntoView({ block: 'center', behavior: 'smooth' });
  $('aiEngine').focus({ preventScroll: true });
});

let trWorker = null;
$('trAuto').addEventListener('click', async () => {
  const job = translationJob($('lyricsText').value);
  if (!job.lines.length) return setStatus('Paste the lyrics first, then translate.', true);
  if ($('trText').value.trim() && !confirm('Replace the translation in the box with a machine translation?')) return;
  $('trAuto').disabled = true;
  try {
    const [from, to] = $('trDirection').value.split('-');
    const chromeCan = !usesAi() && await canChromeTranslate(from, to);
    const lines = usesAi()
      ? await translateLines(aiConfig(), job.lines, {
        from, to, style: $('aiStyle').value.trim() || DEFAULT_STYLE, song: $('lyricsText').value,
        onProgress: (i, n) => setStatus(`${aiName()} is translating… ${i} of ${n} lines`),
      })
      : chromeCan
        ? await chromeTranslate(job.lines, { from, to, onStatus: setStatus })
        : await browserTranslate(job.lines);
    $('trText').value = job.build(lines);
    const fixes = corrections(textLines($('trText').value));
    $('trText').value = applyCorrections($('trText').value, new Map(fixes.map((f) => [f.from, f.to])));
    applyTranslationText();
    setStatus(`Draft translation of ${job.lines.length} lines ready. Please check it in the translation box${usesAi() ? '.' : ' – machine translation is often too literal for songs. Google Gemini or your own AI server translates better (see “Change”).'}`);
  } catch (err) {
    setStatus(`Translation failed: ${err.message}`, true);
  } finally {
    $('trAuto').disabled = false;
  }
});

function browserTranslate(lines) {
  trWorker ||= new Worker(new URL('./translate-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
      trWorker.onmessage = ({ data }) => {
        if (data.type === 'status') setStatus(data.text);
        else if (data.type === 'done') resolve(data.lines);
        else reject(new Error(data.text));
      };
      trWorker.onerror = (err) => reject(new Error(err.message || 'The translation model could not be loaded (internet needed the first time).'));
    trWorker.postMessage({ lines, direction: $('trDirection').value });
  });
}

// ---------- Correct spelling and capitals ----------

let fixes = [];

/** A line with the changed words in bold. */
function changedWords(from, to) {
  const el = document.createElement('span');
  const old = from.split(/\s+/);
  to.split(/\s+/).forEach((w, i) => {
    if (i) el.append(' ');
    el.append(old.includes(w) ? w : Object.assign(document.createElement('b'), { textContent: w }));
  });
  return el;
}

function showFixes(list) {
  fixes = list;
  $('fixBox').hidden = !list.length;
  $('fixList').textContent = '';
  for (const f of list) {
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
    f.box = box;
    const text = document.createElement('span');
    text.append(changedWords(f.from, f.to));
    if (f.check) text.append(Object.assign(document.createElement('span'), { className: 'check', textContent: 'Please check. Before: ' + f.from }));
    const label = document.createElement('label');
    label.append(box, text);
    const li = document.createElement('li');
    li.append(label);
    $('fixList').append(li);
  }
}

$('fixText').addEventListener('click', async () => {
  // The text boxes and the timed lines, which may have been edited. Lyrics and translation
  // are looked at separately, because each has its own language.
  const sung = state.cues.flatMap((c) => String(c.text || '').split('\n')).filter(Boolean);
  const translated = state.cues.map((c) => c.tr).filter(Boolean);
  const groups = [[...new Set([...textLines($('lyricsText').value), ...sung])], [...new Set([...textLines($('trText').value), ...translated])]];
  const title = $('title').value.trim();
  if (title) groups[0].push(title);
  if (!groups.flat().length) return setStatus('Paste the lyrics first.', true);
  $('fixText').disabled = true;
  let note = '';
  try {
    const found = new Map();
    for (const lines of groups) {
      let suggested = null;
      if (lines.length && usesAi() && !note) {
        try {
          suggested = await proofreadLines(aiConfig(), lines, { onProgress: (i, n) => setStatus(`${aiName()} is reading the text… ${i} of ${n} lines`) });
        } catch (err) { note = ` Your AI server did not help: ${err.message}`; }
      }
      for (const f of corrections(lines, lines.join('\n'), suggested)) if (!found.has(f.from)) found.set(f.from, f);
    }
    showFixes([...found.values()]);
    setStatus((found.size ? `${found.size} line${found.size === 1 ? '' : 's'} to correct. Look through the list, then press “Correct”.` : 'Nothing to correct.') + note, !!note);
  } finally {
    $('fixText').disabled = false;
  }
});
$('fixCancel').addEventListener('click', () => { showFixes([]); setStatus(''); });
$('fixApply').addEventListener('click', () => {
  const map = new Map(fixes.filter((f) => f.box.checked).map((f) => [f.from, f.to]));
  const fix = (line) => map.get(line) ?? line;
  for (const id of ['lyricsText', 'trText']) $(id).value = applyCorrections($(id).value, map);
  $('title').value = fix($('title').value.trim());
  for (const c of state.cues) { // the times stay
    if (c.text) c.text = c.text.split('\n').map(fix).join('\n');
    if (c.tr) c.tr = fix(c.tr);
  }
  if (state.sections.length) state.sections = listSections($('lyricsText').value);
  showFixes([]);
  renderCues();
  refresh();
  live.songChanged();
  setStatus(`${map.size} line${map.size === 1 ? '' : 's'} corrected. The timing is unchanged.`);
});

// ---------- Own AI server ----------

const usesAi = () => $('aiEngine').value !== 'browser';
const aiName = () => ($('aiEngine').value === 'gemini' ? 'Google Gemini' : 'Your AI server');
const aiConfig = () => ($('aiEngine').value === 'gemini'
  ? { url: GEMINI_URL, key: $('geminiKey').value.trim(), model: $('geminiModel').value.trim() || GEMINI_MODEL }
  : serverConfig());
const serverConfig = () => ({ url: $('aiUrl').value.trim(), key: $('aiKey').value.trim(), model: $('aiModel').value.trim() });
const sttConfig = () => ({ url: $('sttUrl').value.trim() || $('aiUrl').value.trim(), key: $('aiKey').value.trim(), model: $('sttModel').value.trim() || 'whisper-1' });

function refreshAi() {
  $('aiServerFields').hidden = $('aiEngine').value !== 'server';
  $('geminiFields').hidden = $('geminiInfo').hidden = $('aiEngine').value !== 'gemini';
  $('aiStyleField').hidden = !usesAi();
  $('trEngine').textContent = {
    browser: 'Translated in this browser: free, but basic and often too literal.',
    gemini: 'Translated by Google Gemini.',
    server: 'Translated by your AI server.',
  }[$('aiEngine').value];
  $('aiInfo').hidden = $('aiLink').hidden = $('aiEngine').value !== 'server' && $('sttEngine').value !== 'server';
  $('sttServerFields').hidden = $('sttEngine').value !== 'server';
  $('aiTest').hidden = !usesAi() && $('sttEngine').value !== 'server';
  const warn = [$('aiUrl').value, $('sttUrl').value].some((u) => u && blockedByBrowser(u));
  $('aiInfo').classList.toggle('warn', warn);
  if (warn) $('aiInfo').textContent = 'This page is https, so the browser will block an http:// server address (except localhost). Use an https:// address, e.g. with Tailscale – see the setup guide in the README.';
}
for (const id of ['aiEngine', 'sttEngine', 'aiUrl', 'sttUrl']) $(id).addEventListener('input', refreshAi);
refreshAi();

$('aiTest').addEventListener('click', async () => {
  $('aiTest').disabled = true;
  try {
    const msgs = [];
    if ($('aiEngine').value === 'gemini') {
      if (!$('geminiKey').value.trim()) throw new Error('Paste your Gemini key first.');
      const models = (await listModels(aiConfig())).filter((m) => m.startsWith('gemini-'));
      $('geminiModels').replaceChildren(...models.map((m) => new Option(m, m)));
      msgs.push(models.includes(aiConfig().model) ? 'Google Gemini works.' : `The key works, but the model “${aiConfig().model}” is not offered. Pick another one from the list.`);
    }
    if ($('aiEngine').value === 'server') {
      const models = await listModels(aiConfig());
      $('aiModels').textContent = '';
      for (const m of models) $('aiModels').append(new Option(m, m));
      if (!$('aiModel').value && models.length) { $('aiModel').value = models[0]; saveSettings(); }
      if (models.length && $('aiModel').value && !models.includes($('aiModel').value)) msgs.push(`Connected, but the model “${$('aiModel').value}” is not on the server.`);
      else msgs.push(`Connected – ${models.length} model${models.length === 1 ? '' : 's'} available${models.length ? ` (${models.slice(0, 4).join(', ')}${models.length > 4 ? ', …' : ''})` : ''}.`);
    }
    if ($('sttEngine').value === 'server') {
      await listModels(sttConfig());
      msgs.push('Speech server reachable.');
    }
    setStatus(msgs.join(' '));
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    $('aiTest').disabled = false;
  }
});

let trTimer = 0;
$('trText').addEventListener('input', () => {
  clearTimeout(trTimer);
  trTimer = setTimeout(() => applyTranslationText(), 300);
});

// ---------- Cue list ----------

let shownCurrent = -2;

function renderCues() {
  const hasTranslations = state.cues.some((c) => c.tr) || !!$('trText').value.trim();
  const list = $('cueList');
  list.textContent = '';
  shownCurrent = -2;
  state.cues.forEach((cue, i) => {
    const li = document.createElement('li');
    const time = Object.assign(document.createElement('input'), { className: 'time', value: formatTime(cue.t), placeholder: '–:––', title: 'Start time' });
    const text = Object.assign(document.createElement('input'), { value: cue.text, placeholder: '(break – empty screen)' });
    const tr = Object.assign(document.createElement('input'), { className: 'tr', value: cue.tr || '', placeholder: cue.text ? 'translation' : '' });
    tr.setAttribute('aria-label', `Translation of line ${i + 1}`);
    tr.hidden = !cue.text || !hasTranslations;
    tr.addEventListener('input', () => { cue.tr = tr.value.trim() || undefined; });
    const texts = document.createElement('div');
    texts.className = 'texts';
    texts.append(text, tr);
    const del = Object.assign(document.createElement('button'), { textContent: '×', title: 'Delete line' });
    const stamp = Object.assign(document.createElement('button'), { textContent: '⏱', className: 'stamp', title: 'Set to the current song position' });
    time.setAttribute('aria-label', `Start time of line ${i + 1}`);
    text.setAttribute('aria-label', `Text of line ${i + 1}`);
    // Clicking anywhere on a line jumps the song to it.
    li.addEventListener('click', (e) => {
      if (e.target !== del && e.target !== stamp && cue.t != null && state.file && !state.recorder && !state.tap) media.currentTime = cue.t;
    });
    time.addEventListener('change', () => {
      const t = time.value.trim() === '' ? null : parseTime(time.value);
      if (t == null) cue.t = null;
      else setCueTime(cue, t);
      sortCues();
      renderCues();
      refresh();
    });
    stamp.addEventListener('click', () => {
      if (!state.file || state.tap) return;
      setCueTime(cue, media.currentTime);
      sortCues();
      renderCues();
      refresh();
    });
    text.addEventListener('input', () => { cue.text = text.value; });
    del.addEventListener('click', () => {
      state.cues.splice(state.cues.indexOf(cue), 1);
      renderCues();
      refresh();
    });
    li.append(time, texts, stamp, del);
    list.append(li);
  });
  renderEditor();
}

/** Set one line's start; with "move following lines" on, later lines keep their spacing. */
function setCueTime(cue, t) {
  const i = state.cues.indexOf(cue);
  // Breaks only end the line before them, so moving one never moves the rest of the song.
  if (!$('ripple').checked || cue.t == null || !cue.text) { cue.t = Math.max(0, t); return; }
  const d = retimeFrom(state.cues, i, t);
  if (Math.abs(d) >= 0.05) setStatus(`Line ${i + 1} and all lines after it moved ${d > 0 ? 'later' : 'earlier'} by ${Math.abs(d).toFixed(2)} s.`);
}

/**
 * Add a line or break at the current song position. If the song sits at (or just after)
 * the start of a line – e.g. after clicking that line – the new cue goes after it instead,
 * so it never takes that line's place.
 */
function addCue(text) {
  let t = state.file ? media.currentTime : null;
  let note = '';
  if (t != null) {
    const i = activeIndex(state.cues, t + 0.001);
    const cur = state.cues[i];
    if (cur && t - cur.t < 0.5) {
      const next = state.cues.slice(i + 1).find((c) => c.t != null);
      const words = cur.text ? cur.text.split(/\s+/).length : 0;
      t = cur.t + Math.max(2, words * 0.6 + 1);
      if (next) t = Math.min(t, cur.t + (next.t - cur.t) / 2);
      note = ` after “${cur.text || 'break'}”`;
    }
    while (state.cues.some((c) => c.t != null && Math.abs(c.t - t) < 0.05)) t += 0.1;
  }
  const cue = { t, text };
  state.cues.push(cue);
  sortCues();
  renderCues();
  refresh();
  if (t != null) {
    setStatus(`${text ? 'Line' : 'Break'} added at ${formatTime(t)}${note}. To place it exactly: play to the spot, pause and click ⏱ on it.`);
    $('cueList').children[state.cues.indexOf(cue)]?.scrollIntoView({ block: 'nearest' });
  }
}
$('addCue').addEventListener('click', () => addCue('New line'));
$('addBlank').addEventListener('click', () => addCue(''));

document.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => {
  const d = Number(b.dataset.shift);
  for (const c of state.cues) if (c.t != null) c.t = Math.max(0, c.t + d);
  renderCues();
}));

function highlight(current) {
  const want = state.tap ? state.tap.index : current;
  if (want === shownCurrent) return;
  shownCurrent = want;
  [...$('cueList').children].forEach((li, i) => {
    li.classList.toggle('current', !state.tap && i === want);
    li.classList.toggle('tap', !!state.tap && i === want);
  });
  const li = $('cueList').children[want];
  if (li && !$('cueList').contains(document.activeElement)) li.scrollIntoView({ block: 'nearest' });
}

// ---------- Line by line editor: lyrics and translation side by side ----------

let editorRows = []; // [{ text, tr, t, li }], every line once
let editorShown = '';

function renderEditor() {
  if ($('editor').hidden) return;
  const cues = state.cues.some((c) => c.text) ? state.cues : parseLyrics($('lyricsText').value).cues;
  const rows = [];
  for (const c of cues) if (c.text && !rows.some((r) => r.text === c.text)) rows.push({ text: c.text, tr: c.tr || '', t: c.t });
  const key = JSON.stringify(rows);
  if (key === editorShown) return; // keep the cursor where it is
  editorShown = key;
  editorRows = rows;
  $('editRows').textContent = '';
  for (const row of rows) {
    row.li = document.createElement('li');
    const jump = Object.assign(document.createElement('button'), { textContent: row.t == null ? '–' : formatTime(row.t, 0), title: 'Jump to this line', disabled: row.t == null });
    jump.addEventListener('click', () => { if (state.file && !state.recorder && !state.tap) media.currentTime = row.t; });
    const field = (label, value, save) => {
      const el = Object.assign(document.createElement('textarea'), { value, rows: 1 });
      el.setAttribute('aria-label', `${label}: ${row.text}`);
      el.addEventListener('input', () => fitHeight(el));
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault(); // Enter goes on to the same field of the next line
        const next = row.li.nextElementSibling?.querySelectorAll('textarea')[label === 'Lyrics' ? 0 : 1];
        if (next) next.focus(); else el.blur();
      });
      el.addEventListener('change', () => { save(el.value); editorChanged(); });
      return el;
    };
    const text = field('Lyrics', row.text, (value) => {
      $('lyricsText').value = editLine($('lyricsText').value, state.cues, row.text, value);
      if (value.trim()) row.text = value.replace(/\s*\/\/\s*/g, ' / ').trim();
      text.value = row.text; // an empty line is not possible
      fitHeight(text);
    });
    const tr = field('Translation', row.tr, (value) => {
      const out = editTranslation($('lyricsText').value, $('trText').value, state.cues, row.text, value);
      $('lyricsText').value = out.lyrics;
      $('trText').value = out.translation;
      row.tr = value.trim();
    });
    row.li.append(jump, text, tr);
    $('editRows').append(row.li);
  }
  for (const el of $('editRows').querySelectorAll('textarea')) fitHeight(el);
}

function fitHeight(el) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

function editorChanged() {
  if (state.sections.length) state.sections = listSections($('lyricsText').value);
  editorShown = JSON.stringify(editorRows.map(({ text, tr, t }) => ({ text, tr, t }))); // already on the page
  showFixes([]);
  renderCues();
  refresh();
  live.songChanged();
}

function openEditor(open) {
  if (open && !$('lyricsText').value.trim() && !state.cues.length) return setStatus('Paste the lyrics first.', true);
  // On small screens the editor covers the picture; a YouTube video may not play behind it.
  if (open && state.youtube && matchMedia('(max-width: 1100px)').matches) media.pause();
  $('editor').hidden = !open;
  document.body.classList.toggle('editing', open);
  $('editOpen').classList.toggle('active', open);
  editorShown = '';
  renderEditor();
}
$('editOpen').addEventListener('click', () => openEditor($('editor').hidden));
$('editClose').addEventListener('click', () => openEditor(false));
addEventListener('resize', () => { for (const el of $('editRows').querySelectorAll('textarea')) fitHeight(el); });

/** Mark the line being sung, and keep it in view unless somebody is typing. */
function markEditorRow(cue) {
  if ($('editor').hidden) return;
  for (const row of editorRows) {
    const on = !!cue?.text && row.text === cue.text;
    if (on === row.li.classList.contains('current')) continue;
    row.li.classList.toggle('current', on);
    if (on && !$('editor').contains(document.activeElement)) row.li.scrollIntoView({ block: 'nearest' });
  }
}

// ---------- Tap-sync ----------

function startTap() {
  let index = state.cues.findIndex((c) => c.t == null);
  if (index < 0) {
    if (!confirm('All lines are timed already. Clear the timing and tap again from the start?')) return;
    state.cues = state.cues.filter((c) => c.text).map((c) => ({ t: null, text: c.text }));
    index = 0;
  }
  stopSet();
  if (document.activeElement) document.activeElement.blur();
  state.tap = { index };
  setStatus('');
  renderTapSections();
  media.currentTime = index > 0 ? Math.max(0, state.cues[index - 1].t - 3) : 0;
  media.play();
  renderCues();
  refresh();
}

function renderTapSections() {
  const box = $('tapSectionButtons');
  box.textContent = '';
  const secs = (state.sections || []).slice(0, 9);
  $('tapSections').hidden = !secs.length;
  secs.forEach((sec, k) => {
    const b = document.createElement('button');
    b.title = sec.lines.join(' / ');
    b.append(Object.assign(document.createElement('kbd'), { textContent: String(k + 1) }), sec.label);
    b.addEventListener('mousedown', (e) => e.preventDefault()); // keep keyboard focus off the button
    b.addEventListener('click', () => { insertSection(k); renderCues(); });
    box.append(b);
  });
}

/** Insert a section's lines (untimed) before the line that is due to be tapped next. */
function insertSection(k) {
  const sec = state.sections[k];
  if (!state.tap || !sec) return;
  const known = translationsOf(state.cues);
  state.cues.splice(state.tap.index, 0, ...sec.lines.map((line) => {
    const c = { t: null, ...splitTranslation(line) };
    if (!c.tr && known.has(c.text)) c.tr = known.get(c.text);
    if (!c.tr) delete c.tr;
    return c;
  }));
  setStatus(`${sec.label} inserted – tap its first line when it starts.`);
}

function stopTap() {
  if (!state.tap) return;
  state.tap = null;
  $('tapNext').hidden = true;
  renderCues();
  refresh();
}

function tapKey(e) {
  const tap = state.tap;
  const now = media.currentTime;
  const atEnd = tap.index >= state.cues.length;
  if (e.key === ' ' || e.key === 'Enter') {
    if (atEnd) return e.preventDefault();
    state.cues[tap.index].t = now;
    tap.index++;
  } else if (e.key.toLowerCase() === 'b') {
    state.cues.splice(tap.index, 0, { t: now, text: '' });
    tap.index++;
  } else if (e.key.toLowerCase() === 's') {
    if (atEnd) return e.preventDefault();
    state.cues.splice(tap.index, 1); // this line is not sung here
  } else if (/^[1-9]$/.test(e.key) && state.sections?.[Number(e.key) - 1]) {
    insertSection(Number(e.key) - 1);
  } else if (e.key === 'Backspace') {
    if (tap.index > 0) {
      tap.index--;
      if (state.cues[tap.index].text) state.cues[tap.index].t = null;
      else state.cues.splice(tap.index, 1);
      media.currentTime = Math.max(0, (tap.index > 0 ? state.cues[tap.index - 1].t : 0) - 2);
    }
  } else if (e.key === 'Escape') {
    media.pause();
    setStatus(atEnd ? 'All lines timed. Play it back and fine-tune with ⏱ or by editing a time.' : 'Tapping stopped. Press “Tap along” to continue from the first untimed line.');
    return stopTap();
  } else return;
  e.preventDefault();
  if (tap.index >= state.cues.length && !(state.sections || []).length) {
    stopTap();
    setStatus('All lines timed. Play it back and fine-tune with ⏱ or by editing a time.');
  } else {
    if (tap.index >= state.cues.length) setStatus('All lines tapped. If the song goes on, insert a section; otherwise press Esc to finish.');
    renderCues();
  }
}

for (const b of document.querySelectorAll('[data-tap]')) {
  b.addEventListener('mousedown', (e) => e.preventDefault()); // keep keyboard focus off the button
  b.addEventListener('click', () => { if (state.tap) tapKey({ key: b.dataset.tap, preventDefault() {} }); });
}
$('tapSync').addEventListener('click', () => (state.tap ? (media.pause(), stopTap()) : startTap()));

document.addEventListener('keydown', (e) => {
  if (document.body.dataset.mode === 'live') {
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.metaKey && !e.ctrlKey && !e.altKey) live.handleKey(e);
    return;
  }
  if (state.tap) return tapKey(e);
  if (e.key === ' ' && !/^(INPUT|TEXTAREA|SELECT|BUTTON|SUMMARY)$/.test(e.target.tagName)) {
    e.preventDefault();
    togglePlay();
  }
  if (e.key.toLowerCase() === 'v' && state.youtube && !e.metaKey && !e.ctrlKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) setVideoSize(videoSize > 0 ? 0 : largeSize);
  if (setPlay && /^[np]$/i.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) stepSet(e.key.toLowerCase() === 'n' ? 1 : -1);
  if (/^[+\-−]$/.test(e.key) && state.youtube && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) setVideoSize(videoSize + (e.key === '+' ? 0.1 : -0.1));
});

// ---------- Auto-sync (speech recognition in the browser) ----------

let worker = null;

async function decodeAudio(file) {
  const ac = new AudioContext({ sampleRate: 16000 });
  try {
    const buf = await ac.decodeAudioData(await file.arrayBuffer());
    const mono = new Float32Array(buf.length);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < data.length; i++) mono[i] += data[i] / buf.numberOfChannels;
    }
    return mono;
  } finally {
    ac.close();
  }
}

$('autoSync').addEventListener('click', () => {
  if (state.youtube) $('syncFile').click(); // the browser cannot listen to a YouTube video
  else autoSync(state.file);
});
$('syncFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) autoSync(file);
});

async function autoSync(file) {
  const lines = state.cues.filter((c) => c.text.trim()).map((c) => c.text);
  if (timedCount() && !confirm('Replace the current timing with an automatic one?')) return;
  state.busy = true;
  refresh();
  try {
    setStatus('Reading the audio…');
    const audio = await decodeAudio(file);
    const words = $('sttEngine').value === 'server'
      ? (setStatus('Your speech server is listening to the song… this can take a few minutes.'),
        await transcribe(sttConfig(), wavBlob(audio), { language: { english: 'en', german: 'de', french: 'fr', italian: 'it', spanish: 'es', portuguese: 'pt' }[$('language').value] || '' }))
      : await browserTranscribe(audio);
    if (!words.length) throw new Error('No singing was recognised in this file.');
    applyAutoSync(words, lines);
    if (state.youtube) setStatus('Timing found. If the video starts earlier or later than your file, use “Shift all” under “Correct the timing”.');
  } catch (err) {
    setStatus(`Auto-sync failed: ${err.message}`, true);
  } finally {
    state.busy = false;
    refresh();
  }
}

function browserTranscribe(audio) {
  worker ||= new Worker(new URL('./transcribe-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.type === 'status') setStatus(data.text);
      else if (data.type === 'done') resolve(data.words);
      else reject(new Error(data.text));
    };
    worker.onerror = (err) => reject(new Error(err.message || 'The speech model could not be loaded (internet needed the first time).'));
    worker.postMessage({ audio, model: $('model').value, language: $('language').value }, [audio.buffer]);
  });
}

/** Turn recognised words into timing: align them to the lyrics, or write lyrics from them. */
function applyAutoSync(words, lines) {
  if (lines.length) {
    const cues = alignLyrics(lines, words);
    if (cues.every((c) => c.t == null)) throw new Error('The lyrics do not seem to match what is sung. Check the text or use “Tap along”.');
    applyTranslations(cues, translationsOf(state.cues));
    state.cues = cues;
    const extra = cues.filter((c) => c.text).length - lines.length;
    setStatus(`Timing found${extra > 0 ? `, including ${extra} repeated line${extra > 1 ? 's' : ''} that the sheet lists only once` : ''}. Play it back to check – every time can be edited.`);
  } else {
    state.cues = wordsToCues(words);
    $('lyricsText').value = state.cues.filter((c) => c.text).map((c) => c.text).join('\n');
    setStatus('Lyrics written from the recording. Please proofread – sung words are often misheard.');
  }
  renderCues();
}

// ---------- Background ----------

function clearBg() {
  state.bgFile = null;
  if (!state.bgMedia) return;
  if (state.bgMedia.pause) state.bgMedia.pause();
  URL.revokeObjectURL(state.bgMedia.src);
  state.bgMedia = null;
}

$('bgFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  clearBg();
  state.bgFile = file;
  const url = URL.createObjectURL(file);
  if (file.type.startsWith('video/')) {
    const v = Object.assign(document.createElement('video'), { src: url, muted: true, loop: true, playsInline: true });
    v.play().catch(() => {});
    state.bgMedia = v;
  } else {
    state.bgMedia = Object.assign(new Image(), { src: url });
  }
  refresh();
});
$('bgClear').addEventListener('click', () => { clearBg(); refresh(); });

// ---------- Present ----------

let idleTimer = 0;
$('present').addEventListener('click', async () => {
  if (stage.requestFullscreen) await stage.requestFullscreen().catch(() => {});
  else setPresenting(true);
  showTools();
  media.play();
});
/** iPhones have no full screen for web pages: fill the window instead. */
function setPresenting(on) {
  document.body.classList.toggle('presenting', on);
  $('presentClose').hidden = !on;
}
$('presentClose').addEventListener('click', (e) => { e.stopPropagation(); setPresenting(false); media.pause(); });
/** Show the mouse and the size slider for a moment. */
function showTools() {
  stage.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => stage.classList.add('idle'), 2500);
}
stage.addEventListener('mousemove', showTools);
$('stageTools').addEventListener('click', (e) => e.stopPropagation()); // a click on the picture is play / pause
stage.addEventListener('click', () => { if (document.fullscreenElement === stage || document.body.classList.contains('presenting')) togglePlay(); });

// ---------- Size of the YouTube video ----------
// The player may not be covered or hidden while it plays, but it may be small: 200 x 200 px at least.

const SMALLEST = 200;
let videoSize = 0.9; // 0 = as small as YouTube allows, 1 = most of the height
let largeSize = 0.9; // to return to with V
try {
  const saved = localStorage.getItem('psws-yt-size');
  if (saved != null) videoSize = Math.min(1, Math.max(0, Number(saved) || 0));
  else if (localStorage.getItem('psws-yt-small')) videoSize = 0;
} catch { /* storage unavailable */ }

function layoutVideo() {
  const { clientWidth: w, clientHeight: h } = stage;
  const widest = Math.max(SMALLEST, Math.min(w, (h * 0.7 * 16) / 9));
  const width = SMALLEST + (widest - SMALLEST) * videoSize;
  $('ytHost').style.width = `${width}px`;
  $('ytHost').style.height = `${Math.max(SMALLEST, (width * 9) / 16)}px`;
}

function setVideoSize(size) {
  videoSize = Math.min(1, Math.max(0, size));
  if (videoSize > 0.1) largeSize = videoSize;
  for (const el of document.querySelectorAll('[data-video-size]')) el.value = videoSize;
  layoutVideo();
  try { localStorage.setItem('psws-yt-size', String(videoSize)); } catch { /* storage unavailable */ }
}
for (const el of document.querySelectorAll('[data-video-size]')) {
  el.addEventListener('input', () => { showTools(); setVideoSize(Number(el.value)); });
  el.addEventListener('change', () => el.blur()); // the space bar is play / pause again
}
setVideoSize(videoSize);
new ResizeObserver(layoutVideo).observe(stage);

// Scrolling (or swiping) down on the lyrics makes the video smaller, up makes it larger.
stage.addEventListener('wheel', (e) => {
  if (!state.youtube) return;
  e.preventDefault();
  setVideoSize(videoSize - (e.deltaMode ? e.deltaY * 30 : e.deltaY) / 400);
}, { passive: false });
let swipeY = null;
stage.addEventListener('touchstart', (e) => { swipeY = state.youtube && !e.target.closest('#stageTools') ? e.touches[0].clientY : null; }, { passive: true });
stage.addEventListener('touchmove', (e) => {
  if (swipeY == null) return;
  e.preventDefault();
  const y = e.touches[0].clientY;
  setVideoSize(videoSize + (y - swipeY) / 250);
  swipeY = y;
}, { passive: false });
stage.addEventListener('touchend', () => { swipeY = null; });

// ---------- Export ----------

let audioGraph = null;
function audioStream() {
  if (!audioGraph) {
    const actx = new AudioContext();
    const source = actx.createMediaElementSource(media);
    const dest = actx.createMediaStreamDestination();
    source.connect(actx.destination); // keep hearing the song
    source.connect(dest);
    audioGraph = { actx, dest };
  }
  audioGraph.actx.resume();
  return audioGraph.dest.stream;
}

const MIME_TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

async function startRecording() {
  const mimeType = window.MediaRecorder && MIME_TYPES.find((m) => MediaRecorder.isTypeSupported(m));
  if (!mimeType) return setStatus('This browser cannot record video. Please use a current Chrome, Edge or Firefox.', true);
  stopTap();
  stopSet();
  const [w, h] = $('resolution').value.split('x').map(Number);
  canvas.width = w;
  canvas.height = h;

  media.pause();
  media.currentTime = 0;
  await new Promise((r) => media.addEventListener('seeked', r, { once: true }));
  if (state.bgMedia?.play) state.bgMedia.currentTime = 0;

  const stream = canvas.captureStream(30);
  for (const track of audioStream().getAudioTracks()) stream.addTrack(track);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: h >= 1080 ? 8e6 : 5e6, audioBitsPerSecond: 192000 });
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    stream.getVideoTracks().forEach((t) => t.stop());
    media.removeEventListener('ended', finish);
    media.pause();
    state.recorder = null;
    const ext = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
    download(new Blob(chunks, { type: mimeType.split(';')[0] }), `${baseName()}.${ext}`);
    setStatus(`Video saved as ${baseName()}.${ext}.`);
    refresh();
  };
  const finish = () => setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), 400);
  media.addEventListener('ended', finish);
  state.recorder = recorder;
  recorder.start(1000);
  await media.play();
  setStatus('Recording… keep this tab visible until the song has finished.');
  refresh();
}

$('record').addEventListener('click', () => {
  if (state.recorder) state.recorder.stop();
  else startRecording().catch((err) => setStatus(`Export failed: ${err.message}`, true));
});

$('saveLrc').addEventListener('click', () => {
  download(new Blob([toLrc(state.cues, { ti: $('title').value.trim(), ar: $('subtitle').value.trim() })], { type: 'text/plain' }), `${baseName()}.lrc`);
});
$('saveSrt').addEventListener('click', () => {
  download(new Blob([toSrt(state.cues, Number($('lead').value), media.duration || Infinity)], { type: 'text/plain' }), `${baseName()}.srt`);
});

// ---------- Render loop ----------

/** The current look, for the lyric video and for live slides. */
function look(forLive = false) {
  const useSource = !forLive && $('theme').value === 'source' && state.hasVideo;
  const theme = forLive && $('theme').value === 'source' ? 'aurora' : $('theme').value;
  return {
    bg: { theme, palette: $('palette').value, color: $('bgColor').value, custom: $('palette').value === 'custom' ? customPalette($('customA').value, $('customB').value) : null, media: state.bgMedia || (useSource ? media : null), dim: Number($('dim').value) },
    style: { font: $('font').value, scale: Number($('scale').value), position: $('position').value, showNext: $('showNext').checked, nextAlpha: Number($('nextAlpha').value), nextScale: Number($('nextScale').value), nextColor: $('nextColor').value, singCue: $('singCue').checked, caps: $('caps').checked, color: $('textColor').value, showTr: $('showTr').checked, trColor: $('trColor').value, trScale: Number($('trScale').value), fill: $('fill').checked, backing: $('backing').value, backSize: Number($('backSize').value), backStrength: Number($('backStrength').value), backColor: $('backColor').value },
  };
}

/**
 * The look with a YouTube video. YouTube allows nothing in front of its player, so the lyrics
 * use the part of the stage below it.
 */
function youtubeLook() {
  const { clientWidth: w, clientHeight: h } = canvas;
  const height = w ? Math.round((canvas.width * h) / w) : canvas.height;
  if (Math.abs(canvas.height - height) > 2) canvas.height = height; // same shape as its box, so nothing is letterboxed
  const { bg, style } = look();
  const top = Math.min(0.9, $('ytHost').offsetHeight / (h || 1));
  const free = canvas.height * (1 - top);
  const size = w < 600 ? 112 : 46 + Math.min(1000, free) * 0.058; // text height in canvas pixels
  return {
    top,
    bg: { ...bg, media: state.bgMedia },
    style: { ...style, scale: (style.scale * size) / (free * 0.078) },
  };
}

function frame() {
  if (document.body.dataset.mode === 'live') return requestAnimationFrame(frame);
  const time = state.file ? media.currentTime : 0;
  const lead = state.tap ? 0 : Number($('lead').value); // while tapping, show lines exactly as stamped
  drawFrame(ctx, canvas.width, canvas.height, {
    time,
    bgTime: performance.now() / 1000,
    cues: state.cues,
    lead,
    ...(state.youtube ? youtubeLook() : look()),
    title: state.youtube ? '' : $('title').value.trim(),
    subtitle: $('subtitle').value.trim(),
  });

  if (state.file) {
    if (document.activeElement !== $('seek')) $('seek').value = time;
    $('clock').textContent = `${formatTime(time, 0)} / ${formatTime(media.duration || 0, 0)}`;
  }
  const now = activeIndex(state.cues, time);
  highlight(now);
  markEditorRow(state.cues[now]);
  if (state.tap) {
    const cue = state.cues[state.tap.index];
    $('tapNext').hidden = false;
    $('tapNext').innerHTML = '';
    if (cue) $('tapNext').append('Tap when you hear: ', Object.assign(document.createElement('b'), { textContent: cue.text || '(break)' }));
    else $('tapNext').append('End of the lyrics – insert a section (1–9) or press ', Object.assign(document.createElement('b'), { textContent: 'Esc' }), ' to finish.');
  }
  requestAnimationFrame(frame);
}

// ---------- Song library ----------

let library = loadLibrary();
const saveLib = () => {
  if (!saveLibrary(library)) setStatus('This browser does not allow saving (private window or storage full).', true);
  writeFolderSoon();
};

function editorSong() {
  return {
    title: $('title').value.trim(),
    subtitle: $('subtitle').value.trim(),
    lyrics: $('lyricsText').value,
    translation: $('trText').value,
    version: $('version').value.trim(),
    shareable: $('shareable').checked,
    timing: timedCount() ? toLrc(state.cues) : '',
    youtube: linkedVideo() || state.videoId || '', // also a link that was not loaded yet
    media: state.mediaName,
  };
}
const songTitle = (s) => s.title || parseLyrics(s.lyrics).cues.find((c) => c.text)?.text || 'Untitled song'; // else the first sung line

function renderSongSelect() {
  const sel = $('songSelect');
  sel.length = 1;
  const found = searchSongs(library, $('songSearch').value);
  const current = library.songs[state.songId];
  if (current && !found.includes(current)) found.unshift(current); // the open song stays selectable
  for (const song of found) sel.add(new Option(displayName(song), song.id));
  sel.value = state.songId || '';
  $('songDelete').disabled = $('songVersion').disabled = !state.songId;
  $('songSave').disabled = !!state.songId; // a saved song saves itself
  $('songSave').textContent = state.songId ? 'Saved' : 'Save song';
  $('songSearch').hidden = Object.keys(library.songs).length < 6;
}

/**
 * Store the editor in the library. A new song unless one is selected; with versionOf, another
 * version of that song. Returns its id, or null without lyrics.
 */
function saveEditor({ asNew = false, versionOf = null } = {}) {
  const data = editorSong();
  if (!data.lyrics.trim()) { setStatus('Paste lyrics first, then save the song.', true); return null; }
  const id = !asNew && !versionOf && state.songId ? state.songId : newId();
  const family = versionOf ? { group: groupOf(versionOf), ccli: versionOf.ccli || '' } : {};
  if (versionOf) { versionOf.group = family.group; versionOf.updated = Date.now(); }
  library.songs[id] = { ...library.songs[id], ...family, ...data, id, title: songTitle(data), updated: Date.now() };
  if (!data.title) $('title').value = library.songs[id].title;
  if (state.songId !== id) rememberFile(id);
  state.songId = id;
  saveLib();
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear the songs by itself
  renderSongSelect();
  return id;
}

function showSongFields(song = {}) {
  for (const id of ['title', 'subtitle', 'version']) $(id).value = song[id] || '';
  $('lyricsText').value = song.lyrics || '';
  $('trText').value = song.translation || '';
  $('shareable').checked = !!song.shareable;
}

/** Autosave: keep the selected library song in step with the editor. */
function autosave() {
  if (!state.songId || !library.songs[state.songId]) return;
  const data = editorSong();
  const old = library.songs[state.songId];
  if (['title', 'subtitle', 'lyrics', 'translation', 'timing', 'version', 'shareable', 'youtube', 'media'].every((k) => (old[k] || '') === (data[k] || ''))) return;
  library.songs[state.songId] = { ...old, ...data, title: data.title || old.title, updated: Date.now() };
  saveLib();
  if (displayName(old) !== displayName(library.songs[state.songId])) renderSongSelect();
}
setInterval(autosave, 1500);

function loadSong(id) {
  const song = library.songs[id];
  if (!song) return;
  stopTap();
  if (setPlay && setPlay.id !== id) stopSet();
  // Something that was only just loaded may be meant for this song; the video or file of another song is not.
  const video = parseYouTubeId(song.youtube);
  const keep = !playable(song) && !state.songId && !$('lyricsText').value.trim();
  if (video) {
    $('ytUrl').value = `https://youtu.be/${video}`;
    showLinkButton();
    if (state.videoId !== video || state.youtube?.id !== video) {
      if (!media.paused) media.pause();
      state.file = null; // loadSavedMedia() puts the new video into the same player
      state.videoId = video;
      state.mediaName = '';
    }
  } else if (!keep) {
    unloadMedia();
    state.mediaName = song.media || '';
  }
  state.songId = id;
  showFixes([]);
  showSongFields(song);
  state.cues = parseLyrics(song.timing || song.lyrics || '').cues;
  state.sections = listSections(song.lyrics || '');
  applyTranslationText(false);
  loadSavedMedia();
  renderCues();
  renderSongSelect();
  refresh();
}

/** Load the video or file of the open song; live slides do not need it, so there it waits. */
let mediaLoading = Promise.resolve();
function loadSavedMedia() {
  if (state.file || document.body.dataset.mode !== 'video') return;
  if (state.videoId) mediaLoading = loadYouTubeLink({ saved: true });
  else if (state.mediaName) mediaLoading = loadKeptFile(state.songId, state.mediaName);
}

async function loadKeptFile(songId, name) {
  const file = await keptFile(songId).catch(() => null);
  if (state.songId !== songId || state.file || state.mediaName !== name) return;
  if (!file) return setStatus(`The file “${name}” is not in this browser. Choose it again under “Song”.`, true);
  await useFile(file);
}

/** Never lose an unsaved song when switching to another one. */
function keepUnsaved() {
  if (state.songId || !$('lyricsText').value.trim()) return;
  const kept = saveEditor({ asNew: true });
  if (kept) setStatus(`“${library.songs[kept].title}” was saved to your songs.`);
}

function selectSong(id) {
  autosave();
  if (id && id === state.songId) { live.songChanged(); return; }
  keepUnsaved();
  if (id) loadSong(id);
  sets.render();
  live.songChanged();
}

$('songSelect').addEventListener('change', () => selectSong($('songSelect').value || null));
function savedMessage(id) {
  if (!id) return;
  setStatus(`Saved “${displayName(library.songs[id])}”${folder && folderOpen ? ` in the folder “${folder.name}”` : ''}. Further changes are saved automatically.`);
  sets.render();
  live.songChanged();
}
$('songSave').addEventListener('click', async () => {
  if ($('lyricsText').value.trim()) await askForFolder(); // the first time: where on the computer?
  savedMessage(saveEditor());
});
$('songVersion').addEventListener('click', () => {
  autosave();
  const old = library.songs[state.songId];
  if (!old) return;
  const name = (prompt('Name of the new version (e.g. Acoustic, Deutsch, Key of G):', '') || '').trim();
  if (!name) return;
  $('version').value = name;
  savedMessage(saveEditor({ versionOf: old }));
});
$('songNew').addEventListener('click', () => {
  autosave();
  setStatus('');
  stopSet();
  keepUnsaved();
  unloadMedia();
  openEditor(false);
  state.songId = null;
  showFixes([]);
  showSongFields();
  state.cues = [];
  state.sections = [];
  $('trInfo').textContent = $('lyricsQuery').value = $('lyricsResults').textContent = '';
  openStep(document.body.dataset.mode === 'live' ? 'stepLyrics' : 'stepSong');
  renderCues();
  renderSongSelect();
  refresh();
  live.songChanged();
});
$('songDelete').addEventListener('click', () => {
  const song = library.songs[state.songId];
  if (!song || !confirm(`Delete “${song.title}” from your songs${folderOpen ? ' and from the song folder' : ''}? It stays in the editor until you start a new song.`)) return;
  removeSong(library, state.songId);
  dropFile(state.songId).catch(() => {});
  state.songId = null;
  saveLib();
  renderSongSelect();
  sets.render();
  live.songChanged();
});
function exportLibrary(songs, suffix = '') {
  const data = { app: 'praise-songs-with-subs', version: 1, exported: new Date().toISOString(), ...songs };
  download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `song-library${suffix}-${new Date().toISOString().slice(0, 10)}.json`);
}
$('libExport').addEventListener('click', () => { autosave(); exportLibrary(library); });
$('libExportFree').addEventListener('click', () => {
  autosave();
  const free = shareable(library);
  if (!Object.keys(free.songs).length) return setStatus('No song is marked “free to share” yet.', true);
  exportLibrary(free, '-to-share');
});

function exportSong(toText, extension, type) {
  const data = editorSong();
  if (!data.lyrics.trim()) return setStatus('There are no lyrics to export.', true);
  const text = toText({ ...library.songs[state.songId], ...data, title: songTitle(data) });
  download(new Blob([text], { type }), `${baseName()}${data.version ? ` (${data.version.replace(/[\\/:*?"<>|]+/g, ' ')})` : ''}.${extension}`);
}
$('songXml').addEventListener('click', () => exportSong(toOpenLyrics, 'xml', 'application/xml'));
$('songCho').addEventListener('click', () => exportSong(toChordPro, 'cho', 'text/plain'));

$('libImport').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  autosave();
  let count = 0, versions = 0, skipped = 0, last = null;
  const failed = [];
  for (const file of files) {
    try {
      const text = await file.text();
      if (/\.json$/i.test(file.name)) { count += mergeLibrary(library, JSON.parse(text)); continue; }
      const result = addSong(library, parseSongFile(file.name, text));
      last = result.id;
      if (!result.added) skipped++;
      else { count++; if (result.asVersion) versions++; }
    } catch (err) {
      failed.push(`${file.name}: ${err.message}`);
    }
  }
  saveLib();
  $('songSearch').value = '';
  renderSongSelect();
  sets.render();
  // Open a single imported song; unsaved work in the editor is kept by selectSong.
  if (files.length === 1 && last) selectSong(last);
  else if (state.songId) loadSong(state.songId); // a .json import may have replaced the open song
  live.songChanged();
  const note = [versions && `${versions} as a new version`, skipped && `${skipped} already there`].filter(Boolean).join(', ');
  const summary = `${count} song${count === 1 ? '' : 's'} imported${note ? ` (${note})` : ''}.`;
  setStatus(failed.length ? `${summary} Import failed for ${failed.join('; ')}` : summary, failed.length > 0);
});

$('songSearch').addEventListener('input', renderSongSelect);

// Look the song up elsewhere: the link is filled with the title just before it opens.
const SEARCH_SITES = {
  findSongSelect: (q) => `https://songselect.ccli.com/search/results?search=${q}`,
  findHymnary: (q) => `https://hymnary.org/search?qu=${q}`,
  findWeb: (q) => `https://duckduckgo.com/?q=${q}+lyrics`,
};
for (const [id, url] of Object.entries(SEARCH_SITES)) {
  const link = $(id);
  const fill = () => { link.href = url(encodeURIComponent($('songSearch').value.trim() || $('title').value.trim())); };
  for (const ev of ['pointerdown', 'focus', 'click']) link.addEventListener(ev, fill);
}

// Slides follow the editor while typing.
let liveTimer = 0;
for (const id of ['title', 'lyricsText', 'trText', 'version']) {
  $(id).addEventListener('input', () => { clearTimeout(liveTimer); liveTimer = setTimeout(() => live.songChanged(), 300); });
}

/** The song in the editor, saved if it is new; null without lyrics. */
function addEditor() {
  autosave();
  return state.songId || saveEditor();
}

// ---------- Sets ----------

const sets = initSets({
  $,
  lib: () => library,
  saveLib,
  selectedId: () => state.songId,
  addEditor,
  selectSong,
  play: (index) => (index == null ? endSet('') : startSet(index)),
  playingIndex: () => setPlay?.index ?? null,
  changed: () => { showSetBar(); live.songChanged(); },
});

let passedOver = [];
function startSet(index) {
  passedOver = [];
  if (document.body.dataset.mode !== 'video') setMode('video');
  return playSetSong(index, 1);
}

/** Play song `index` of the open set; songs without video or file are passed over in the direction of `step`. */
async function playSetSong(index, step) {
  const songs = currentSet(library)?.songs || [];
  const id = songs[index];
  if (!id) {
    const note = passedOver.length ? ` Passed over: ${passedOver.join(', ')} (no video or sound file that can be played).` : '';
    return endSet(`The set is finished.${note}`);
  }
  stopTap();
  const me = setPlay = { index, id, started: false };
  const song = library.songs[id];
  selectSong(id);
  showSetBar();
  let ready = false;
  if (state.file || playable(song)) {
    const late = new Promise((resolve) => { setTimeout(resolve, 15000); });
    await Promise.race([mediaLoading, late]);
    if (setPlay !== me) return;
    ready = !!state.file && !media.error && (!state.youtube || !!media.player);
  }
  if (!ready) {
    passedOver.push(displayName(song));
    return playSetSong(index + step, step);
  }
  if (media.currentTime > 0.5) media.currentTime = 0;
  me.started = true;
  await media.play().catch(() => {});
  setTimeout(() => { if (setPlay === me && media.paused && media.currentTime < 0.5) setStatus('The browser did not start the song by itself. Press ▶ to go on.', true); }, 4000);
}

function stepSet(step) {
  if (setPlay) playSetSong(Math.max(0, setPlay.index + step), step);
}

/** No longer follow the set; the song goes on. */
function stopSet() {
  if (!setPlay) return;
  setPlay = null;
  showSetBar();
}
function endSet(text) {
  if (!media.paused) media.pause();
  stopSet();
  setStatus(text);
}

function showSetBar() {
  if (setPlay) { // the order may have changed meanwhile
    const songs = currentSet(library)?.songs || [];
    if (songs[setPlay.index] !== setPlay.id) setPlay.index = songs.indexOf(setPlay.id);
    if (setPlay.index < 0) setPlay = null;
  }
  document.body.classList.toggle('playing-set', !!setPlay);
  for (const el of document.querySelectorAll('[data-set-now]')) el.textContent = setPlay ? `Song ${setPlay.index + 1} of ${currentSet(library).songs.length}` : '';
  sets.render();
}
for (const b of document.querySelectorAll('[data-set-step]')) b.addEventListener('click', () => stepSet(Number(b.dataset.setStep)));

// ---------- Live slides ----------

const live = initLive({
  $,
  lib: () => library,
  saveLib,
  selectedId: () => state.songId,
  selectSong,
  editorSong: () => ({ ...editorSong(), title: songTitle(editorSong()) }),
  addEditor,
  setChanged: () => sets.touch(),
  look: () => look(true),
  bgFile: () => (state.bgFile ? { blob: state.bgFile, kind: state.bgFile.type.startsWith('video/') ? 'video' : 'image' } : null),
  setStatus,
});

function setMode(mode) {
  document.body.dataset.mode = mode;
  for (const b of document.querySelectorAll('#appbar [data-mode]')) b.setAttribute('aria-current', String(b.dataset.mode === mode));
  try { localStorage.setItem('psws-mode', mode); } catch { /* storage unavailable */ }
  if (mode === 'live') {
    setPresenting(false);
    if ($('stepSong').open || $('stepTiming').open || $('stepSave').open) openStep('stepLyrics');
    if (!media.paused) media.pause();
    stopTap();
    stopSet();
    live.activate();
  } else { live.deactivate(); loadSavedMedia(); }
}
for (const b of document.querySelectorAll('#appbar [data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
let savedMode = 'video';
try { savedMode = localStorage.getItem('psws-mode') || 'video'; } catch { /* storage unavailable */ }
renderSongSelect();
setMode(savedMode === 'live' ? 'live' : 'video');
for (const id of ['linesPerSlide', 'nextOnScreen']) $(id).addEventListener('input', () => live.songChanged());

// ---------- Light and dark mode of the app (not of the lyrics picture) ----------

function setTheme(light) {
  if (light) document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  for (const b of document.querySelectorAll('[data-theme-choice]')) b.setAttribute('aria-pressed', String((b.dataset.themeChoice === 'light') === light));
  document.querySelector('meta[name=theme-color]').content = light ? '#ffffff' : '#000000';
}
setTheme(document.documentElement.dataset.theme === 'light');
for (const button of document.querySelectorAll('[data-theme-choice]')) {
  button.addEventListener('click', () => {
    const light = button.dataset.themeChoice === 'light';
    setTheme(light);
    try { localStorage.setItem('psws-theme', light ? 'light' : 'dark'); } catch { /* storage unavailable */ }
  });
}

// ---------- Song folder on the computer ----------

let folder = null; // SongFolder
let folderOpen = false; // the browser allows using it now
let folderTimer = 0;

function showFolder() {
  $('folderInfo').textContent = !canUseFolder()
    ? 'Songs are kept in this browser on this device only: this browser cannot save into a folder by itself (Chrome and Edge can). “Export all” below makes a backup.'
    : !folder ? 'Songs are kept in this browser on this device only.'
      : folderOpen ? `Songs are saved in the folder “${folder.name}”.`
        : `The browser asks again before it may use the folder “${folder.name}”. Until then, songs are saved in this browser only.`;
  $('folderChoose').hidden = !canUseFolder();
  $('folderChoose').textContent = folder ? 'Change' : 'Choose a folder';
  $('folderAllow').hidden = !folder || folderOpen;
}

const folderFailed = (err) => setStatus(`The song folder cannot be used (${err.message}). Your songs are still in this browser.`, true);

/** Read the folder, then write what is newer here. */
async function syncFolder() {
  if (!folder || !folderOpen) return;
  autosave();
  const changed = await folder.read(library);
  if (changed.length) {
    saveLib();
    if (changed.includes(state.songId)) { if (library.songs[state.songId]) { if (!setPlay && !state.tap) loadSong(state.songId); } else state.songId = null; }
    renderSongSelect();
    sets.render();
    live.songChanged();
  }
  await folder.write(library);
}

function writeFolderSoon() {
  if (!folderOpen) return;
  clearTimeout(folderTimer);
  folderTimer = setTimeout(() => folder.write(library).catch(folderFailed), 800);
}

async function openFolder(ask) {
  folderOpen = (await folder.permission(ask)) === 'granted';
  showFolder();
  await syncFolder();
}

async function chooseFolder() {
  let handle;
  try {
    handle = await window.showDirectoryPicker({ id: 'songs', mode: 'readwrite', startIn: 'documents' });
  } catch (err) {
    if (err.name !== 'AbortError') folderFailed(err);
    return false;
  }
  folder = new SongFolder(handle);
  keepHandle('songs', handle).catch(() => {});
  await openFolder(true).catch(folderFailed);
  return true;
}

/** "Save as" for the very first song: ask once where songs should go. */
async function askForFolder() {
  if (!canUseFolder() || folder) return;
  try { if (localStorage.getItem('psws-folder-asked')) return; localStorage.setItem('psws-folder-asked', '1'); } catch { return; }
  setStatus('Choose the folder on your computer where your songs should be saved.');
  await chooseFolder();
}
$('folderChoose').addEventListener('click', async () => { if (await chooseFolder() && folderOpen) setStatus(`Your songs are now saved in the folder “${folder.name}”.`); });
$('folderAllow').addEventListener('click', () => openFolder(true).catch(folderFailed));
// Songs changed on another computer arrive when this window is looked at again.
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncFolder().catch(folderFailed); });
if (canUseFolder()) {
  keptHandle('songs').then((handle) => {
    if (!handle || folder) return;
    folder = new SongFolder(handle);
    return openFolder(false);
  }).catch(() => {});
}
showFolder();

// ---------- AI settings from a setup link ----------

$('aiLink').addEventListener('click', async () => {
  const values = currentValues(SETUP_FIELDS);
  if (values.aiStyle === DEFAULT_STYLE) delete values.aiStyle;
  const link = setupLink(location.href, values);
  try {
    await navigator.clipboard.writeText(link);
    setStatus('Setup link copied. Open it once in the browser of the other computer. It contains the address of your AI, but no key.');
  } catch { prompt('Copy this link:', link); }
});

function applySetupLink() {
  const setup = readSetup(location.hash);
  if (!setup) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (!confirm(`Use the AI server ${setup.aiUrl || setup.sttUrl} in this browser?\n\nLyrics you translate or correct are sent there. Only agree if you know who gave you this link.`)) return;
  applySettings(setup, SETUP_FIELDS);
  saveSettings();
  refreshAi();
  $('aiDetails').open = true;
  setStatus('AI settings filled in. Press “Test connection” to try them.');
}
addEventListener('hashchange', applySetupLink);
setTimeout(applySetupLink); // after everything is ready

// ---------- Installable app (works offline once opened) ----------

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('installApp').hidden = false; });
$('installApp').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  $('installApp').hidden = true;
});

// Fonts used only on the canvas are not fetched by the browser on their own: load the chosen one.
function loadFont() {
  const family = $('font').value.split(',')[0].trim();
  for (const w of [400, 500, 600, 700]) document.fonts?.load(`${w} 40px ${family}`).catch(() => {});
}
$('font').addEventListener('change', loadFont);
$('template').addEventListener('change', loadFont);
loadFont();
refresh();
requestAnimationFrame(frame);
