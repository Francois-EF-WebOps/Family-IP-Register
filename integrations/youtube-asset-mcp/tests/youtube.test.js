import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseChannelReference,
  parseVideoReference,
  resolveUploadsPlaylist,
  previewPublicUploads,
} from '../src/youtube.js';

test('parses channel IDs and handle URLs', () => {
  assert.deepEqual(parseChannelReference('UC1234567890123456789012'), {
    kind: 'channel_id',
    value: 'UC1234567890123456789012',
  });
  assert.deepEqual(parseChannelReference('https://www.youtube.com/@creator.test'), {
    kind: 'handle',
    value: 'creator.test',
  });
});

test('rejects non-channel and hostile channel references', () => {
  assert.throws(() => parseChannelReference('https://example.com/@creator'));
  assert.throws(() => parseChannelReference('https://youtube.com/watch?v=abcdefghijk'));
  assert.throws(() => parseChannelReference('javascript:alert(1)'));
});

test('parses supported YouTube video URL forms', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=abcdefghijk',
    'https://youtu.be/abcdefghijk',
    'https://youtube.com/shorts/abcdefghijk',
    'https://www.youtube.com/embed/abcdefghijk',
  ]) {
    assert.equal(parseVideoReference(url).videoId, 'abcdefghijk');
  }
});

test('rejects invalid video URLs', () => {
  assert.throws(() => parseVideoReference('https://example.com/watch?v=abcdefghijk'));
  assert.throws(() => parseVideoReference('https://youtube.com/watch?v=bad'));
});

test('resolves an uploads playlist using channels.list', async () => {
  let requested;
  const fakeFetch = async (url) => {
    requested = new URL(url);
    return new Response(JSON.stringify({
      items: [{
        id: 'UC1234567890123456789012',
        contentDetails: { relatedPlaylists: { uploads: 'UU1234567890123456789012' } },
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const result = await resolveUploadsPlaylist('UC1234567890123456789012', 'test-api-key-12345', fakeFetch);
  assert.equal(requested.pathname.endsWith('/channels'), true);
  assert.equal(requested.searchParams.get('id'), 'UC1234567890123456789012');
  assert.deepEqual(result, {
    channelId: 'UC1234567890123456789012',
    uploadsPlaylistId: 'UU1234567890123456789012',
  });
});

test('previews uploads with pagination and without storing the API response', async () => {
  let requested;
  const fakeFetch = async (url) => {
    requested = new URL(url);
    return new Response(JSON.stringify({
      items: [{
        contentDetails: { videoId: 'abcdefghijk' },
        snippet: {
          title: 'Demo video',
          description: 'Preview only',
          publishedAt: '2026-12-01T00:00:00Z',
          thumbnails: { medium: { url: 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg' } },
        },
      }],
      nextPageToken: 'next-page',
      pageInfo: { totalResults: 51 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const result = await previewPublicUploads('UU1234567890123456789012', 'test-api-key-12345', {
    maxResults: 50,
    pageToken: 'page-1',
  }, fakeFetch);
  assert.equal(requested.searchParams.get('maxResults'), '50');
  assert.equal(requested.searchParams.get('pageToken'), 'page-1');
  assert.equal(result.videos[0].videoId, 'abcdefghijk');
  assert.equal(result.nextPageToken, 'next-page');
  assert.equal(result.totalResults, 51);
  assert.equal(typeof result.retrievedAt, 'string');
});

test('rejects API requests without a key or invalid page size', async () => {
  await assert.rejects(() => resolveUploadsPlaylist('UC1234567890123456789012', '', async () => {}));
  await assert.rejects(() => previewPublicUploads('UU1234567890123456789012', 'test-api-key-12345', { maxResults: 51 }));
});

test('surfaces YouTube API errors without exposing response bodies', async () => {
  const fakeFetch = async () => new Response(JSON.stringify({
    error: { errors: [{ reason: 'quotaExceeded' }] },
  }), { status: 403 });
  await assert.rejects(
    () => resolveUploadsPlaylist('UC1234567890123456789012', 'test-api-key-12345', fakeFetch),
    /quotaExceeded/,
  );
});
