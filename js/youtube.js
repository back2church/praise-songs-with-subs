// YouTube as a song source: the official IFrame player, wrapped so it behaves like an
// HTMLMediaElement (currentTime, duration, paused, play(), pause(), events).
// YouTube's terms allow nothing in front of the player, so lyrics are drawn below it; the video is never copied.

/** Video id from a YouTube link (watch, youtu.be, shorts, embed, live, music) or a bare id. */
export function parseYouTubeId(input) {
  const s = String(input || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  let url;
  try { url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  if (host === 'youtu.be') return url.pathname.slice(1, 12).match(/^[\w-]{11}$/)?.[0] || null;
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  const v = url.searchParams.get('v');
  if (v && /^[\w-]{11}$/.test(v)) return v;
  return url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/)?.[1] || null;
}

let apiPromise = null;
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ||= new Promise((resolve, reject) => {
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { before?.(); resolve(window.YT); };
    const script = Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api', async: true });
    script.onerror = () => { apiPromise = null; reject(new Error('YouTube could not be reached. Check the internet connection.')); };
    document.head.append(script);
  });
  return apiPromise;
}

/** Title and channel of a video (YouTube oEmbed allows browser requests). */
export async function videoInfo(id) {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`);
    if (!res.ok) return { title: '', author: '' };
    const j = await res.json();
    return { title: j.title || '', author: j.author_name || '' };
  } catch { return { title: '', author: '' }; }
}

export class YouTubeMedia extends EventTarget {
  constructor(host, id) {
    super();
    this.id = id;
    this.videoWidth = 16; // "has video"
    this.videoHeight = 9;
    this._state = -1;
    this._pendingSeek = null;
    this.ready = loadApi().then((YT) => new Promise((resolve, reject) => {
      const el = document.createElement('div');
      host.append(el);
      this.player = new YT.Player(el, {
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: { controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 0 },
        events: {
          onReady: () => { this.dispatchEvent(new Event('loadedmetadata')); resolve(this); },
          onStateChange: (e) => {
            this._state = e.data;
            if (e.data === 5 && this._cued) { // the new video is ready
              this.dispatchEvent(new Event('loadedmetadata'));
              this._cued.resolve(this);
              this._cued = null;
            }
            if (e.data === YT.PlayerState.PLAYING) {
              // YouTube's own captions would show the lyrics a second time.
              try { this.player.unloadModule('captions'); this.player.unloadModule('cc'); } catch { /* not available */ }
              this.dispatchEvent(new Event('play'));
            }
            else if (e.data === YT.PlayerState.PAUSED) this.dispatchEvent(new Event('pause'));
            else if (e.data === YT.PlayerState.ENDED) { this.dispatchEvent(new Event('pause')); this.dispatchEvent(new Event('ended')); }
          },
          onError: (e) => {
            const why = { 2: 'the link is not valid', 5: 'it cannot be played here', 100: 'it was not found or is private', 101: 'its owner does not allow embedding', 150: 'its owner does not allow embedding' }[e.data] || 'of an unknown error';
            const err = new Error(`This YouTube video cannot be played because ${why}.`);
            this.error = err;
            this.dispatchEvent(new Event('error'));
            reject(err);
            this._cued?.reject(err);
            this._cued = null;
          },
        },
      });
    }));
  }

  /** Another video in the same player, which keeps the permission to play with sound. */
  change(id) {
    this.id = id;
    this.error = null;
    this._state = -1;
    this._pendingSeek = null;
    this.ready = new Promise((resolve, reject) => { this._cued = { resolve, reject }; });
    this.ready.catch(() => {});
    this.player.cueVideoById(id);
  }

  get currentTime() {
    if (this._pendingSeek != null) return this._pendingSeek;
    return this.player?.getCurrentTime?.() || 0;
  }

  set currentTime(t) {
    if (!this.player?.seekTo) return;
    this._pendingSeek = t;
    this.player.seekTo(Math.max(0, t), true);
    setTimeout(() => { this._pendingSeek = null; this.dispatchEvent(new Event('seeked')); }, 250);
  }

  get duration() { return this.player?.getDuration?.() || 0; }
  get paused() { return this._state !== 1 && this._state !== 3; } // playing or buffering
  play() { this.player?.playVideo?.(); return Promise.resolve(); }
  pause() { this.player?.pauseVideo?.(); }
  load() {}

  destroy() {
    try { this.player?.destroy?.(); } catch { /* already gone */ }
    this.player = null;
  }
}
