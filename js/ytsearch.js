// Search on YouTube with the official YouTube Data API. It needs a free key of one's own (about 100
// searches a day). Without a key the search opens on YouTube itself, in another tab.

const API = 'https://www.googleapis.com/youtube/v3';

export const searchPage = (query) => `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;

/** Does the text look like an address (and not like words to search for)? */
export const looksLikeLink = (text) => /^\s*(https?:\/\/|\S+\.\S+\/)\S*\s*$/i.test(String(text || ''));

/** "PT1H2M3S" -> 3723 seconds */
export function isoSeconds(iso) {
  const m = String(iso || '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}

/** The API sends titles with HTML entities: "Holy &amp; Mighty". */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const plainTitle = (s) => String(s || '').replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi,
  (_, dec, hex, name) => (name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))));

function problem(status, error = {}) {
  const reason = [error.status, ...(error.errors || []).map((e) => e.reason), ...(error.details || []).map((d) => d.reason)].join(' ');
  if (/quotaExceeded|rateLimitExceeded|RESOURCE_EXHAUSTED/i.test(reason) || status === 429) return 'Today’s searches with your YouTube key are used up. They start again tomorrow morning.';
  if (/API_KEY_INVALID|keyInvalid/i.test(reason)) return 'YouTube does not accept this key. Please check it.';
  if (/REFERRER|ipRefererBlocked/i.test(reason)) return 'Your YouTube key does not allow this website. Add its address in the Google Cloud Console.';
  if (/SERVICE_DISABLED|accessNotConfigured/i.test(reason)) return 'Switch on “YouTube Data API v3” for your key in the Google Cloud Console.';
  return `The YouTube search answered with error ${status}.`;
}

async function get(path, params) {
  let res;
  try {
    res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`);
  } catch { throw new Error('The YouTube search is not reachable. Is this computer online?'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(problem(res.status, j.error));
  return j;
}

/** Videos that may be played in other websites: [{ id, title, author, thumb, seconds }] */
export async function searchVideos(query, key) {
  const found = await get('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true', safeSearch: 'strict', maxResults: '8', q: query, key });
  const videos = (found.items || []).filter((i) => i.id?.videoId).map((i) => ({
    id: i.id.videoId,
    title: plainTitle(i.snippet?.title),
    author: plainTitle(i.snippet?.channelTitle),
    thumb: i.snippet?.thumbnails?.medium?.url || i.snippet?.thumbnails?.default?.url || '',
    seconds: 0,
  }));
  if (videos.length) { // the lengths help to find the right recording; the list is useful without them
    const details = await get('videos', { part: 'contentDetails', id: videos.map((v) => v.id).join(','), key }).catch(() => ({}));
    const seconds = new Map((details.items || []).map((i) => [i.id, isoSeconds(i.contentDetails?.duration)]));
    for (const v of videos) v.seconds = seconds.get(v.id) || 0;
  }
  return videos;
}
