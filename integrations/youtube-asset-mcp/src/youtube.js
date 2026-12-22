const YOUTUBE_API_BASE = 'https://youtube.googleapis.com/youtube/v3';
const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const HANDLE_PATTERN = /^@[A-Za-z0-9._-]{3,30}$/;

function assertApiKey(apiKey) {
  if (typeof apiKey !== 'string' || apiKey.trim().length < 10) {
    throw new Error('A valid YouTube Data API key is required.');
  }
}

function assertSuccessfulResponse(response, payload) {
  if (!response.ok) {
    const reason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || 'youtube_api_error';
    throw new Error('YouTube API request failed (' + response.status + '): ' + reason);
  }
}

export function parseChannelReference(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error('A YouTube channel ID, handle, or channel URL is required.');
  }

  const value = input.trim();
  if (CHANNEL_ID_PATTERN.test(value)) return { kind: 'channel_id', value };

  let url;
  try {
    url = new URL(value);
  } catch {
    if (HANDLE_PATTERN.test(value)) return { kind: 'handle', value: value.slice(1) };
    throw new Error('Invalid YouTube channel reference.');
  }

  const host = url.hostname.toLowerCase();
  if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
    throw new Error('Only youtube.com channel URLs are accepted.');
  }

  const channelMatch = url.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})\/?$/);
  if (channelMatch) return { kind: 'channel_id', value: channelMatch[1] };

  const handleMatch = url.pathname.match(/^\/@([A-Za-z0-9._-]{3,30})\/?$/);
  if (handleMatch) return { kind: 'handle', value: handleMatch[1] };

  throw new Error('Use a channel URL in /channel/UC… or /@handle form.');
}

export function parseVideoReference(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error('A YouTube video URL is required.');
  }

  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Invalid YouTube video URL.');
  }

  const host = url.hostname.toLowerCase();
  let videoId = null;

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = url.pathname.split('/').filter(Boolean)[0] || null;
  } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
    if (url.pathname === '/watch') videoId = url.searchParams.get('v');
    else {
      const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})\/?$/);
      videoId = match?.[1] || null;
    }
  }

  if (!videoId || !VIDEO_ID_PATTERN.test(videoId)) {
    throw new Error('The URL does not contain a valid YouTube video ID.');
  }

  return {
    videoId,
    canonicalUrl: 'https://www.youtube.com/watch?v=' + videoId,
  };
}

export async function resolveUploadsPlaylist(channelReference, apiKey, fetchImpl = fetch) {
  assertApiKey(apiKey);
  const parsed = parseChannelReference(channelReference);
  const url = new URL(YOUTUBE_API_BASE + '/channels');
  url.searchParams.set('part', 'contentDetails');
  url.searchParams.set(parsed.kind === 'channel_id' ? 'id' : 'forHandle', parsed.value);
  url.searchParams.set('key', apiKey);

  const response = await fetchImpl(url.toString());
  const payload = await response.json();
  assertSuccessfulResponse(response, payload);

  const channel = payload.items?.[0];
  const uploadsPlaylistId = channel?.contentDetails?.relatedPlaylists?.uploads;
  if (!channel?.id || !uploadsPlaylistId) {
    throw new Error('No accessible channel uploads playlist was returned.');
  }

  return {
    channelId: channel.id,
    uploadsPlaylistId,
  };
}

export async function previewPublicUploads(uploadsPlaylistId, apiKey, options = {}, fetchImpl = fetch) {
  assertApiKey(apiKey);
  if (typeof uploadsPlaylistId !== 'string' || !uploadsPlaylistId.trim()) {
    throw new Error('An uploads playlist ID is required.');
  }

  const maxResults = options.maxResults ?? 50;
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 50) {
    throw new Error('maxResults must be an integer between 1 and 50.');
  }

  const url = new URL(YOUTUBE_API_BASE + '/playlistItems');
  url.searchParams.set('part', 'snippet,contentDetails');
  url.searchParams.set('playlistId', uploadsPlaylistId);
  url.searchParams.set('maxResults', String(maxResults));
  if (options.pageToken) url.searchParams.set('pageToken', options.pageToken);
  url.searchParams.set('key', apiKey);

  const response = await fetchImpl(url.toString());
  const payload = await response.json();
  assertSuccessfulResponse(response, payload);

  const videos = (payload.items || []).flatMap((item) => {
    const videoId = item?.contentDetails?.videoId;
    if (!videoId || !VIDEO_ID_PATTERN.test(videoId)) return [];
    const snippet = item.snippet || {};
    const thumbnails = snippet.thumbnails || {};
    const thumbnail = thumbnails.medium || thumbnails.default || thumbnails.high;
    return [{
      videoId,
      url: 'https://www.youtube.com/watch?v=' + videoId,
      title: typeof snippet.title === 'string' ? snippet.title : '',
      description: typeof snippet.description === 'string' ? snippet.description : '',
      publishedAt: typeof snippet.publishedAt === 'string' ? snippet.publishedAt : null,
      thumbnailUrl: typeof thumbnail?.url === 'string' ? thumbnail.url : null,
    }];
  });

  return {
    retrievedAt: new Date().toISOString(),
    videos,
    nextPageToken: payload.nextPageToken || null,
    totalResults: Number.isInteger(payload.pageInfo?.totalResults) ? payload.pageInfo.totalResults : null,
  };
}
