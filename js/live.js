// Live slides operator: service order, slide grid, current/next preview, projector window.
import { buildSlides, slideName } from './slides.js';
import { pairTranslation } from './lyrics.js';
import { drawSlide } from './renderer.js';
import { SlideView } from './slideview.js';
import { displayName, sortedSongs, currentSet, newSet, setLabel } from './library.js';

const EDITOR = '__editor__'; // the song in the editor that is not saved in the library yet

const sectionKind = (label) => {
  const l = (label || '').toLowerCase();
  if (/chorus|refrain/.test(l)) return 'chorus';
  if (/bridge|brücke/.test(l)) return 'bridge';
  if (/verse|vers|strophe/.test(l)) return 'verse';
  if (/tag|ending|outro|coda|intro/.test(l)) return 'tag';
  return 'other';
};

/**
 * @param app {
 *   $, lib(), saveLib(), selectedId() (library id or null), selectSong(id), editorSong() -> { title, lyrics, translation },
 *   addEditor() -> id, setChanged(), look() -> { style, bg }, bgFile() -> { blob, kind } | null, setStatus(text, error)
 * }
 */
export function initLive(app) {
  const { $ } = app;
  const channel = new BroadcastChannel('psws-live');
  const live = { songId: null, index: -1, clear: false, black: false };
  const nowView = new SlideView();
  const nowCtx = $('liveNow').getContext('2d');
  const nextCtx = $('liveNext').getContext('2d');
  let active = false;
  let connected = false;
  let lastSent = '';
  let sentMedia = null;
  const cache = new Map();

  const shownId = () => app.selectedId() || EDITOR;
  const songOf = (id) => (id === EDITOR || id === app.selectedId() ? app.editorSong() : app.lib().songs[id]);
  const perSlide = () => Number($('linesPerSlide').value) || 2;

  function slidesOf(id) {
    const song = songOf(id);
    if (!song) return [];
    const key = `${perSlide()}\u0000${song.lyrics}\u0000${song.translation || ''}`;
    const hit = cache.get(id);
    if (hit && hit.key === key) return hit.slides;
    const map = song.translation?.trim() ? pairTranslation(song.lyrics, song.translation).map : new Map();
    const slides = buildSlides(song.lyrics, map, perSlide());
    cache.set(id, { key, slides });
    return slides;
  }

  const serviceIds = () => currentSet(app.lib())?.songs || [];
  /** The songs of the open set; without one, a new set for the next Sunday. */
  const wantSet = () => (currentSet(app.lib()) || newSet(app.lib())).songs;

  /** The slide after (step=1) or before (step=-1) the one on screen, crossing into the next/previous song of the service. */
  function neighbour(step) {
    if (live.songId == null) {
      const id = shownId();
      return slidesOf(id).length ? { songId: id, index: step > 0 ? 0 : slidesOf(id).length - 1 } : null;
    }
    const slides = slidesOf(live.songId);
    const i = live.index + step;
    if (i >= 0 && i < slides.length) return { songId: live.songId, index: i };
    const ids = serviceIds();
    const pos = ids.indexOf(live.songId);
    if (pos < 0) return null;
    const otherId = ids[pos + step];
    if (otherId == null) return null;
    const other = slidesOf(otherId);
    return other.length ? { songId: otherId, index: step > 0 ? 0 : other.length - 1 } : null;
  }

  function go(target) {
    if (!target) return;
    live.songId = target.songId;
    live.index = target.index;
    live.clear = false;
    live.black = false;
    if (target.songId !== shownId() && target.songId !== EDITOR) app.selectSong(target.songId); // follow into the next song
    render();
  }
  const next = () => go(neighbour(1));
  const prev = () => go(neighbour(-1));

  function screenState() {
    const slides = live.songId != null ? slidesOf(live.songId) : [];
    const slide = slides[live.index] || null;
    const after = neighbour(1);
    const nextSlide = after ? slidesOf(after.songId)[after.index] : null;
    const { style, bg } = app.look();
    return {
      slide,
      nextSlide,
      state: {
        slide,
        nextLine: $('nextOnScreen').checked && nextSlide ? nextSlide.lines[0]?.text || '' : '',
        clear: live.clear,
        black: live.black,
        style,
        bg: { ...bg, media: null },
      },
    };
  }

  function sync(force = false) {
    const { state } = screenState();
    const json = JSON.stringify(state);
    if (force || json !== lastSent) {
      lastSent = json;
      channel.postMessage({ type: 'state', state });
    }
    nowView.setState(state);
    const file = app.bgFile();
    if (force || file?.blob !== sentMedia) {
      sentMedia = file?.blob || null;
      channel.postMessage({ type: 'bgMedia', blob: file?.blob || null, kind: file?.kind || '' });
    }
  }

  // ----- Service order -----

  function renderService() {
    const list = $('serviceList');
    list.textContent = '';
    const lib = app.lib();
    const ids = serviceIds();
    const set = currentSet(lib);
    $('serviceTitle').textContent = set ? setLabel(set) : 'Set';
    ids.forEach((id, k) => {
      const song = songOf(id) || {};
      const li = document.createElement('li');
      li.classList.toggle('selected', id === shownId());
      li.classList.toggle('onair', id === live.songId);
      const name = Object.assign(document.createElement('span'), { className: 'name', textContent: displayName(song) });
      const count = Object.assign(document.createElement('span'), { className: 'count', textContent: `${slidesOf(id).length}` });
      const btn = (text, title, fn, disabled = false) => {
        const b = Object.assign(document.createElement('button'), { textContent: text, title, disabled });
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        return b;
      };
      li.append(name, count,
        btn('↑', 'Move up', () => { ids.splice(k - 1, 0, ids.splice(k, 1)[0]); app.setChanged(); }, k === 0),
        btn('↓', 'Move down', () => { ids.splice(k + 1, 0, ids.splice(k, 1)[0]); app.setChanged(); }, k === ids.length - 1),
        btn('×', 'Take out of the set (stays in the library)', () => { ids.splice(k, 1); app.setChanged(); }));
      li.addEventListener('click', () => { app.selectSong(id); });
      list.append(li);
    });
    $('serviceEmpty').hidden = ids.length > 0;
    const sel = $('serviceAdd');
    sel.length = 1;
    for (const song of sortedSongs(lib)) {
      sel.add(new Option(displayName(song), song.id));
    }
  }

  $('serviceAdd').addEventListener('change', () => {
    const id = $('serviceAdd').value;
    $('serviceAdd').value = '';
    if (!id) return;
    wantSet().push(id);
    app.setChanged();
  });
  $('serviceAddCurrent').addEventListener('click', () => {
    const id = app.addEditor();
    if (id) { wantSet().push(id); app.setChanged(); }
  });

  // ----- Slide grid -----

  function renderGrid() {
    const grid = $('slideGrid');
    grid.textContent = '';
    const id = shownId();
    const slides = slidesOf(id);
    $('gridTitle').textContent = (songOf(id)?.title || 'Untitled song') + (slides.length ? '' : ' – no lyrics yet');
    slides.forEach((slide, i) => {
      const card = document.createElement('button');
      card.className = `slide kind-${sectionKind(slide.label)}`;
      card.dataset.index = i;
      card.append(Object.assign(document.createElement('span'), { className: 'label', textContent: `${i + 1} · ${slideName(slide)}` }));
      for (const l of slide.lines) {
        card.append(Object.assign(document.createElement('span'), { className: 'line', textContent: l.text }));
        if (l.tr) card.append(Object.assign(document.createElement('span'), { className: 'tr', textContent: l.tr }));
      }
      card.addEventListener('click', () => go({ songId: id, index: i }));
      grid.append(card);
    });
    markGrid();
  }

  function markGrid() {
    const id = shownId();
    const after = neighbour(1);
    for (const card of $('slideGrid').children) {
      const i = Number(card.dataset.index);
      card.classList.toggle('onair', live.songId === id && live.index === i);
      card.classList.toggle('upnext', !!after && after.songId === id && after.index === i);
    }
    const onair = $('slideGrid').querySelector('.onair');
    if (onair && !$('slideGrid').matches(':hover')) onair.scrollIntoView({ block: 'nearest' });
  }

  function render() {
    renderService();
    renderGrid();
    $('liveClear').classList.toggle('active', live.clear);
    $('liveBlack').classList.toggle('active', live.black);
    sync();
  }

  // ----- Output window -----

  async function openOutput() {
    let features = 'popup,width=1280,height=720';
    try {
      // Chrome/Edge: put the window straight onto the second screen (asks for permission once).
      if ('getScreenDetails' in window) {
        const sd = await window.getScreenDetails();
        const other = sd.screens.find((s) => s !== sd.currentScreen);
        if (other) features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
      }
    } catch { /* permission refused: normal window */ }
    const win = window.open('output.html', 'psws-output', features);
    if (!win) app.setStatus('The browser blocked the screen window. Allow pop-ups for this site and try again.', true);
  }

  function setConnected(on) {
    connected = on;
    $('liveScreenState').textContent = on ? 'Screen window open' : 'Screen window not open';
    $('liveScreenState').classList.toggle('on', on);
  }

  channel.onmessage = ({ data }) => {
    if (data.type === 'hello') { setConnected(true); sync(true); }
    else if (data.type === 'bye') setConnected(false);
    else if (data.type === 'key') handleKey({ key: data.key, preventDefault() {} });
  };
  setConnected(false);

  // ----- Controls -----

  function handleKey(e) {
    const k = e.key;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); prev(); }
    else if (k === 'c' || k === 'C') { live.clear = !live.clear; render(); }
    else if (k === 'b' || k === 'B' || k === '.') { e.preventDefault(); live.black = !live.black; render(); } // "." is the blank key on most clickers
    else if (k === 'Home') { e.preventDefault(); go({ songId: shownId(), index: 0 }); }
    else return false;
    return true;
  }

  $('liveOpen').addEventListener('click', openOutput);
  $('liveNextBtn').addEventListener('click', next);
  $('livePrevBtn').addEventListener('click', prev);
  $('liveClear').addEventListener('click', () => { live.clear = !live.clear; render(); });
  $('liveBlack').addEventListener('click', () => { live.black = !live.black; render(); });

  function loop() {
    if (!active) return;
    sync();
    nowView.draw(nowCtx, nowCtx.canvas.width, nowCtx.canvas.height, app.look().bg.media);
    const { nextSlide } = screenState();
    const { style, bg } = app.look();
    drawSlide(nextCtx, nextCtx.canvas.width, nextCtx.canvas.height, { bgTime: performance.now() / 1000, bg, style, slide: nextSlide });
    requestAnimationFrame(loop);
  }

  return {
    activate() { if (!active) { active = true; render(); requestAnimationFrame(loop); } },
    deactivate() { active = false; },
    /** The song in the editor changed (selection or text). */
    songChanged() { if (active) { cache.delete(EDITOR); cache.delete(app.selectedId()); render(); } },
    /** Keyboard while in live mode (not typing). Returns true when the key was used. */
    handleKey,
    isActive: () => active,
  };
}
