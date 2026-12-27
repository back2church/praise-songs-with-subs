// Song sets in the panel: choose or make a set, give it a date, put songs in order, play it.
import { displayName, sortedSongs, sortedSets, setLabel, currentSet, newSet, removeSet, playable } from './library.js';

/**
 * @param app { $, lib(), saveLib(), selectedId(), addEditor() -> id | null, selectSong(id),
 *   play(index), playingIndex() -> number | null, changed() }
 */
export function initSets(app) {
  const { $ } = app;
  const set = () => currentSet(app.lib());

  function touch() {
    const s = set();
    if (s) s.updated = Date.now();
    app.saveLib();
    render();
    app.changed();
  }

  function render() {
    const lib = app.lib();
    const s = set();
    const sel = $('setSelect');
    sel.length = 1;
    for (const one of sortedSets(lib)) sel.add(new Option(setLabel(one), one.id));
    sel.value = s?.id || '';
    $('setEdit').hidden = !s;
    if (!s) return;
    if (document.activeElement !== $('setName')) $('setName').value = s.name || '';
    if (document.activeElement !== $('setDate')) $('setDate').value = s.date || '';
    const list = $('setList');
    list.textContent = '';
    s.songs.forEach((id, k) => {
      const song = lib.songs[id];
      const li = document.createElement('li');
      li.classList.toggle('selected', id === app.selectedId());
      li.classList.toggle('onair', k === app.playingIndex());
      const name = Object.assign(document.createElement('span'), { className: 'name', textContent: displayName(song) });
      const count = Object.assign(document.createElement('span'), { className: 'count', textContent: playable(song) ? '' : 'no sound', title: playable(song) ? '' : 'Load a YouTube link or a sound file for this song' });
      const btn = (text, title, fn, disabled = false) => {
        const b = Object.assign(document.createElement('button'), { textContent: text, title, disabled });
        b.setAttribute('aria-label', `${title}: ${displayName(song)}`);
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        return b;
      };
      const move = (to) => () => { s.songs.splice(to, 0, s.songs.splice(k, 1)[0]); touch(); };
      li.append(name, count, btn('↑', 'Move up', move(k - 1), k === 0), btn('↓', 'Move down', move(k + 1), k === s.songs.length - 1),
        btn('×', 'Take out of the set', () => { s.songs.splice(k, 1); touch(); }));
      li.addEventListener('click', () => app.selectSong(id));
      list.append(li);
    });
    $('setPlay').disabled = !s.songs.some((id) => playable(lib.songs[id]));
    $('setPlay').textContent = app.playingIndex() == null ? '▶ Play set' : 'Stop set';
    const add = $('setAdd');
    add.length = 1;
    for (const song of sortedSongs(lib)) add.add(new Option(displayName(song), song.id));
  }

  $('setSelect').addEventListener('change', () => { app.lib().set = $('setSelect').value || null; app.saveLib(); render(); app.changed(); });
  $('setNew').addEventListener('click', () => { newSet(app.lib()); touch(); $('setName').focus(); });
  $('setName').addEventListener('input', () => { set().name = $('setName').value.trim(); touch(); });
  $('setDate').addEventListener('change', () => { set().date = $('setDate').value; touch(); });
  $('setAdd').addEventListener('change', () => {
    const id = $('setAdd').value;
    $('setAdd').value = '';
    if (id) { set().songs.push(id); touch(); }
  });
  $('setAddCurrent').addEventListener('click', () => { const id = app.addEditor(); if (id) { set().songs.push(id); touch(); } });
  $('setDelete').addEventListener('click', () => {
    if (!confirm(`Delete the set “${setLabel(set())}”? The songs stay.`)) return;
    removeSet(app.lib(), set().id);
    touch();
  });
  $('setPlay').addEventListener('click', () => app.play(app.playingIndex() == null ? 0 : null));

  render();
  return { render, touch };
}
