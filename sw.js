// Offline support: the app works without internet once it has been opened.
// Own files: network first (updates arrive at once when online), cache as fallback.
// Versioned libraries from cdn.jsdelivr.net: cache first. AI models are cached by the library itself.
const CACHE = 'psws-app-v2';
const LIB_CACHE = 'psws-libs-v1';
const APP_FILES = [
  './',
  "css/fonts.css",
  "css/style.css",
  "fonts/dm-sans-latin-wght-normal.woff2",
  "fonts/inter-latin-ext-wght-normal.woff2",
  "fonts/inter-latin-wght-normal.woff2",
  "fonts/lato-latin-400-normal.woff2",
  "fonts/lato-latin-700-normal.woff2",
  "fonts/lora-latin-wght-normal.woff2",
  "fonts/merriweather-latin-wght-normal.woff2",
  "fonts/montserrat-latin-wght-normal.woff2",
  "fonts/nunito-latin-wght-normal.woff2",
  "fonts/open-sans-latin-wght-normal.woff2",
  "fonts/poppins-latin-400-normal.woff2",
  "fonts/poppins-latin-500-normal.woff2",
  "fonts/poppins-latin-600-normal.woff2",
  "fonts/poppins-latin-700-normal.woff2",
  "fonts/raleway-latin-wght-normal.woff2",
  "fonts/roboto-latin-wght-normal.woff2",
  "fonts/source-sans-3-latin-wght-normal.woff2",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/icon.svg",
  "icons/logo.png",
  "index.html",
  "js/aiserver.js",
  "js/app.js",
  "js/backgrounds.js",
  "js/chrometranslate.js",
  "js/correct.js",
  "js/library.js",
  "js/files.js",
  "js/folder.js",
  "js/header.js",
  "js/live.js",
  "js/lyrics.js",
  "js/output.js",
  "js/renderer.js",
  "js/sets.js",
  "js/setup.js",
  "js/sheet.js",
  "js/slides.js",
  "js/slideview.js",
  "js/songs.js",
  "js/transcribe-worker.js",
  "js/translate-worker.js",
  "js/wrap.js",
  "js/youtube.js",
  "js/ytsearch.js",
  "manifest.webmanifest",
  "output.html",
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('psws-') && k !== CACHE && k !== LIB_CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./'))));
  } else if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.open(LIB_CACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) c.put(req, res.clone());
      return res;
    }))));
  }
});
