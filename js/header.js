// The header's two dropdowns (menu and "Aa" settings), letter size and the install hint.
// Dark/light, the views and the install button are handled in app.js.

const pills = [...document.querySelectorAll('[data-drop]')];
const drops = [...new Set(pills.map((p) => document.getElementById(p.dataset.drop)))];

function show(drop) {
  for (const d of drops) d.hidden = d !== drop;
  for (const p of pills) p.setAttribute('aria-expanded', String(!!drop && p.dataset.drop === drop.id));
}

for (const pill of pills) {
  pill.addEventListener('click', () => {
    const drop = document.getElementById(pill.dataset.drop);
    show(drop.hidden ? drop : null);
  });
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#appbar')) show(null); });
// Escape closes an open dropdown before the app's own keys see it.
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || drops.every((d) => d.hidden)) return;
  e.stopPropagation();
  show(null);
}, true);
for (const row of document.querySelectorAll('.drop-row')) row.addEventListener('click', () => show(null));

const sizes = [...document.querySelectorAll('[data-size-choice]')];
function setSize(size) {
  if (size === 'm') delete document.documentElement.dataset.size;
  else document.documentElement.dataset.size = size;
  for (const b of sizes) b.setAttribute('aria-pressed', String(b.dataset.sizeChoice === size));
}
setSize(document.documentElement.dataset.size || 'm');
for (const b of sizes) {
  b.addEventListener('click', () => {
    setSize(b.dataset.sizeChoice);
    try { localStorage.setItem('psws-size', b.dataset.sizeChoice); } catch { /* storage unavailable */ }
    dispatchEvent(new Event('resize')); // the YouTube player measures its place again
  });
}

// iPhones and iPads have no install button: say how to do it.
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
if (ios && !matchMedia('(display-mode: standalone)').matches && !navigator.standalone) document.getElementById('iosHint').hidden = false;
