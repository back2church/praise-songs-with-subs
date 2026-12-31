import test from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeLink, isoSeconds, plainTitle, searchPage, searchVideos } from '../js/ytsearch.js';
import { apiBase, chat, translationMessages, GEMINI_URL } from '../js/aiserver.js';

test('YouTube field: links and words', () => {
  for (const s of ['https://youtu.be/dQw4w9WgXcQ', 'youtube.com/watch?v=dQw4w9WgXcQ', ' https://x ']) assert.equal(looksLikeLink(s), true, s);
  for (const s of ['', 'hallelujahs', 'Holy, Holy, Holy', 'Psalm 23/24 choir', 'St. Paul']) assert.equal(looksLikeLink(s), false, s);
  assert.equal(searchPage('Grosser GOTT & HERR'), 'https://www.youtube.com/results?search_query=Grosser%20GOTT%20%26%20HERR');
  assert.equal(isoSeconds('PT4M5S'), 245);
  assert.equal(isoSeconds('PT1H2S'), 3602);
  assert.equal(isoSeconds('nonsense'), 0);
  assert.equal(plainTitle('Holy &amp; Mighty &#39;live&#39; &amp;lt;'), "Holy & Mighty 'live' &lt;");
});

const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });

test('YouTube search: results with lengths, and clear errors', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url) => (url.includes('/search?')
    ? answer(200, { items: [{ id: { videoId: 'aaaaaaaaaaa' }, snippet: { title: 'A &amp; B', channelTitle: 'C', thumbnails: { medium: { url: 't' } } } }, { id: {} }] })
    : answer(200, { items: [{ id: 'aaaaaaaaaaa', contentDetails: { duration: 'PT3M' } }] }));
  assert.deepEqual(await searchVideos('x', 'k'), [{ id: 'aaaaaaaaaaa', title: 'A & B', author: 'C', thumb: 't', seconds: 180 }]);
  globalThis.fetch = async () => answer(403, { error: { errors: [{ reason: 'quotaExceeded' }] } });
  await assert.rejects(searchVideos('x', 'k'), /used up/);
  globalThis.fetch = async () => answer(400, { error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
  await assert.rejects(searchVideos('x', 'k'), /does not accept this key/);
});

test('Gemini: address, own temperature, the whole song as context', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const sent = [];
  globalThis.fetch = async (url, init) => { sent.push([url, JSON.parse(init.body)]); return answer(200, { choices: [{ message: { content: 'ok' } }] }); };
  assert.equal(apiBase(GEMINI_URL), GEMINI_URL);
  await chat({ url: GEMINI_URL, key: 'k', model: 'm' }, []);
  await chat({ url: 'http://localhost:11434', model: 'm' }, []);
  assert.equal(sent[0][0], `${GEMINI_URL}/chat/completions`);
  assert.equal(sent[0][1].temperature, undefined);
  assert.equal(sent[1][1].temperature, 0.3);
  assert.deepEqual(JSON.parse(translationMessages(['a'], 'de', 'en', 's', 'a\nb')[1].content), { song: 'a\nb', lines: ['a'] });
});
