// The audience screen: shows whatever the operator window sends over a BroadcastChannel.
import { SlideView } from './slideview.js';

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const hint = document.getElementById('hint');
const view = new SlideView();
const channel = new BroadcastChannel('psws-live');
let media = null;
let mediaUrl = '';

function setMedia(blob, kind) {
  if (media?.pause) media.pause();
  if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  media = null; mediaUrl = '';
  if (!blob) return;
  mediaUrl = URL.createObjectURL(blob);
  if (kind === 'video') {
    media = Object.assign(document.createElement('video'), { src: mediaUrl, muted: true, loop: true, playsInline: true });
    media.play().catch(() => {});
  } else media = Object.assign(new Image(), { src: mediaUrl });
}

channel.onmessage = ({ data }) => {
  if (data.type === 'state') {
    const family = data.state.style?.font?.split(',')[0].trim();
    if (family) for (const w of [400, 500, 600, 700]) document.fonts.load(`${w} 40px ${family}`).catch(() => {});
    view.setState(data.state);
  } else if (data.type === 'bgMedia') setMedia(data.blob, data.kind);
  else if (data.type === 'close') window.close();
};
channel.postMessage({ type: 'hello' });
addEventListener('pagehide', () => channel.postMessage({ type: 'bye' }));

function resize() {
  // Render at the real screen resolution (up to 4K) for sharp text.
  const r = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(Math.min(3840, innerWidth * r)), h = Math.round(w * 9 / 16);
  if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
}
addEventListener('resize', resize);
resize();

const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
addEventListener('dblclick', fullscreen);
addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'f') fullscreen();
  else channel.postMessage({ type: 'key', key: e.key }); // a clicker plugged into this computer still works
});
let idle = 0;
addEventListener('mousemove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => document.body.classList.add('idle'), 2000);
});
setTimeout(() => hint.classList.add('gone'), 6000);
document.addEventListener('fullscreenchange', () => hint.classList.add('gone'));

(function frame() {
  view.draw(ctx, canvas.width, canvas.height, media);
  requestAnimationFrame(frame);
})();
