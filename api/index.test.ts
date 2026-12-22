import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { test } from 'node:test';
import handler from './index.ts';

type FetchMock = (url: URL, init?: RequestInit) => Promise<Response>;
type ResolveOptions = { jamendoClientId?: string; streamResolverUrl?: string };

async function resolveWith(
  fetchMock: FetchMock,
  title = 'Song',
  artist = 'Artist',
  duration = 210,
  options: ResolveOptions = {}
): Promise<{ body: Record<string, unknown>; restore: () => void }> {
  const originalFetch = globalThis.fetch;
  const originalPiped = process.env.PIPED_INSTANCES;
  const originalInvidious = process.env.INVIDIOUS_INSTANCES;
  const originalJamendo = process.env.JAMENDO_CLIENT_ID;
  const originalStreamResolver = process.env.STREAM_RESOLVER_URL;
  globalThis.fetch = async (input, init) => fetchMock(new URL(String(input)), init);
  process.env.PIPED_INSTANCES = 'https://piped.test/base';
  process.env.INVIDIOUS_INSTANCES = 'https://invidious.test/base';
  if (options.jamendoClientId) process.env.JAMENDO_CLIENT_ID = options.jamendoClientId;
  else delete process.env.JAMENDO_CLIENT_ID;
  if (options.streamResolverUrl) process.env.STREAM_RESOLVER_URL = options.streamResolverUrl;
  else delete process.env.STREAM_RESOLVER_URL;

  const query = new URLSearchParams({ title, artist, duration: String(duration) });
  const req = {
    method: 'GET',
    url: `/api/resolve-stream?${query}`,
    headers: {},
  } as unknown as IncomingMessage;
  let responseBody = '';
  const res = {
    statusCode: 200,
    setHeader() {},
    end(value = '') {
      responseBody = String(value);
    },
  } as unknown as ServerResponse;
  await handler(req, res);

  return {
    body: JSON.parse(responseBody) as Record<string, unknown>,
    restore: () => {
      globalThis.fetch = originalFetch;
      if (originalPiped === undefined) delete process.env.PIPED_INSTANCES;
      else process.env.PIPED_INSTANCES = originalPiped;
      if (originalInvidious === undefined) delete process.env.INVIDIOUS_INSTANCES;
      else process.env.INVIDIOUS_INSTANCES = originalInvidious;
      if (originalJamendo === undefined) delete process.env.JAMENDO_CLIENT_ID;
      else process.env.JAMENDO_CLIENT_ID = originalJamendo;
      if (originalStreamResolver === undefined) delete process.env.STREAM_RESOLVER_URL;
      else process.env.STREAM_RESOLVER_URL = originalStreamResolver;
    },
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function emptyProviderResponse(url: URL): Promise<Response> {
  if (url.hostname === 'soundcloud.com') {
    return Promise.resolve(new Response('<html></html>', { headers: { 'content-type': 'text/html' } }));
  }
  if (url.hostname.endsWith('audius.co')) return Promise.resolve(jsonResponse({ data: [] }));
  if (url.hostname === 'archive.org') return Promise.resolve(jsonResponse({ response: { docs: [] } }));
  if (url.hostname.endsWith('jiosavan-api-with-playlist.vercel.app') || url.hostname === 'saavn.sumit.co') {
    return Promise.resolve(jsonResponse({ data: { results: [] } }));
  }
  return Promise.resolve(jsonResponse([]));
}

test('reports provider HTTP failures instead of generic no-match diagnostics', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname.endsWith('jiosavan-api-with-playlist.vercel.app') || url.hostname === 'saavn.sumit.co') {
      return jsonResponse({}, 429);
    }
    if (url.hostname === 'soundcloud.com') return jsonResponse({}, 503);
    if (url.hostname === 'piped.test') return jsonResponse({}, 403);
    if (url.hostname === 'pipedapi.ducks.party') return jsonResponse({}, 521);
    return emptyProviderResponse(url);
  });
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    assert.equal(result.body.resolved, false);
    assert.equal(diagnostics.jiosaavn, 'http_429');
    assert.equal(diagnostics.soundcloud, 'http_503');
    assert.equal(diagnostics.piped, 'http_521');
  } finally {
    result.restore();
  }
});

test('resolves a configured Piped instance and requires music signals when duration is unknown', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'piped.test' && url.pathname === '/base/search') {
      return jsonResponse([{
        url: '/watch?v=abcdefghijk',
        title: 'Song - Official Audio',
        uploaderName: 'Artist - Topic',
      }]);
    }
    if (url.hostname === 'piped.test' && url.pathname === '/base/streams/abcdefghijk') {
      return jsonResponse({
        title: 'Song - Official Audio',
        uploader: 'Artist - Topic',
        audioStreams: [{ url: 'https://rr1.googlevideo.com/videoplayback', mimeType: 'audio/mp4' }],
      });
    }
    return emptyProviderResponse(url);
  });
  try {
    const candidates = result.body.candidates as Array<{ source: string; duration: number }>;
    assert.equal(result.body.resolved, true);
    assert.equal(candidates[0].source, 'piped');
    assert.equal(candidates[0].duration, 210);
  } finally {
    result.restore();
  }
});

test('rejects compilation results and reports the filtering reason', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'piped.test' && url.pathname === '/base/search') {
      return jsonResponse([{
        url: '/watch?v=abcdefghijk',
        title: 'Song Full Album',
        uploaderName: 'Artist',
        duration: 210,
      }]);
    }
    return emptyProviderResponse(url);
  });
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    assert.equal(result.body.resolved, false);
    assert.equal(diagnostics.piped, 'filtered_compilation: Song Full Album (210s)');
  } finally {
    result.restore();
  }
});

test('does not reject normal-duration tracks for ordinary title terms', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'piped.test' && url.pathname === '/base/search') {
      return jsonResponse([{
        url: '/watch?v=abcdefghijk',
        title: 'Radio Remix Version Live',
        uploaderName: 'Artist',
        duration: 230,
      }]);
    }
    if (url.hostname === 'piped.test' && url.pathname === '/base/streams/abcdefghijk') {
      return jsonResponse({
        title: 'Radio Remix Version Live',
        uploader: 'Artist',
        duration: 230,
        audioStreams: [{ url: 'https://rr1.googlevideo.com/videoplayback', mimeType: 'audio/mp4' }],
      });
    }
    return emptyProviderResponse(url);
  }, 'Radio Remix Version Live', 'Artist', 205);
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    assert.equal(result.body.resolved, true);
    assert.match(diagnostics.piped, /^matched:/);
  } finally {
    result.restore();
  }
});

test('uses a strict 600-second compilation duration threshold', async () => {
  for (const [duration, expectedResolved] of [[600, true], [601, false]] as const) {
    const result = await resolveWith(async (url) => {
      if (url.hostname === 'piped.test' && url.pathname === '/base/search') {
        return jsonResponse([{
          url: '/watch?v=abcdefghijk',
          title: 'Song',
          uploaderName: 'Artist',
          duration,
        }]);
      }
      if (url.hostname === 'piped.test' && url.pathname === '/base/streams/abcdefghijk') {
        return jsonResponse({
          title: 'Song',
          uploader: 'Artist',
          duration,
          audioStreams: [{ url: 'https://rr1.googlevideo.com/videoplayback', mimeType: 'audio/mp4' }],
        });
      }
      return emptyProviderResponse(url);
    }, 'Song', 'Artist', duration);
    try {
      const diagnostics = result.body.diagnostics as Record<string, string>;
      assert.equal(result.body.resolved, expectedResolved);
      if (expectedResolved) assert.match(diagnostics.piped, /^matched:/);
      else assert.equal(diagnostics.piped, 'filtered_compilation: Song (601s)');
    } finally {
      result.restore();
    }
  }
});

test('resolves full-length YouTube audio through Innertube when public mirrors are unavailable', async () => {
  const title = 'Sa Susunod na Habang Buhay';
  const artist = 'Ben&Ben';
  const duration = 277;
  const searchQueries: string[] = [];
  const playerClients: string[] = [];
  const result = await resolveWith(async (url, init) => {
    if (url.hostname === 'www.youtube.com' && url.pathname === '/') {
      return new Response(
        '<script>ytcfg.set({"INNERTUBE_API_KEY":"test-api-key","INNERTUBE_CLIENT_VERSION":"2.test","VISITOR_DATA":"CgtTestVisitor%3D%3D"});</script>',
        { headers: { 'content-type': 'text/html' } }
      );
    }
    if (url.hostname === 'www.youtube.com' && url.pathname.endsWith('/search')) {
      assert.equal(url.searchParams.get('key'), 'test-api-key');
      assert.equal(new Headers(init?.headers).get('x-goog-visitor-id'), 'CgtTestVisitor%3D%3D');
      const body = JSON.parse(String(init?.body)) as {
        query: string;
        context: { client: { clientVersion: string; visitorData: string } };
      };
      assert.equal(body.context.client.clientVersion, '2.test');
      assert.equal(body.context.client.visitorData, 'CgtTestVisitor%3D%3D');
      searchQueries.push(body.query);
      if (body.query === `${title} ${artist}`) return jsonResponse({ contents: [] });
      return jsonResponse({
        contents: {
          videoRenderer: {
            videoId: 'abcdefghijk',
            title: { runs: [{ text: 'Sa Susunod Na Habang Buhay' }] },
            ownerText: { runs: [{ text: 'Ben & Ben' }] },
            lengthText: { simpleText: '4:37' },
          },
        },
      });
    }
    if (url.hostname === 'www.youtube.com' && url.pathname.endsWith('/player')) {
      assert.equal(url.searchParams.get('key'), 'test-api-key');
      assert.equal(new Headers(init?.headers).get('x-goog-visitor-id'), 'CgtTestVisitor%3D%3D');
      const body = JSON.parse(String(init?.body)) as {
        context: { client: { clientName: string; clientVersion: string; visitorData: string } };
      };
      const client = body.context.client;
      playerClients.push(`${client.clientName}/${client.clientVersion}`);
      assert.equal(client.visitorData, 'CgtTestVisitor%3D%3D');
      if (client.clientName === 'VISIONOS' && client.clientVersion === '0.1') {
        return jsonResponse({ error: { code: 400, message: 'Precondition check failed.' } }, 400);
      }
      const streamingData = client.clientName === 'VISIONOS' && client.clientVersion === '1.02'
        ? {
          formats: [{
            url: 'https://rr1.googlevideo.com/videoplayback?itag=140',
            mimeType: 'video/mp4',
          }],
        }
        : { adaptiveFormats: [] };
      return jsonResponse({
        videoDetails: { title: 'Sa Susunod Na Habang Buhay', author: 'Ben & Ben', lengthSeconds: String(duration) },
        streamingData,
      });
    }
    if (url.hostname.includes('piped')) return jsonResponse({}, 500);
    if (url.hostname.includes('invidious')) return jsonResponse({}, 403);
    return emptyProviderResponse(url);
  }, title, artist, duration);
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string; url: string; mimeType: string }>;
    assert.equal(result.body.resolved, true, JSON.stringify(diagnostics));
    assert.equal(diagnostics.youtube, 'matched:1');
    assert.equal(candidates[0].source, 'youtube');
    assert.equal(candidates[0].mimeType, 'video/mp4');
    assert.match(candidates[0].url, /^\/api\/audio-proxy\?url=/);
    assert.deepEqual(searchQueries, [`${title} ${artist}`, `${artist} ${title}`]);
    assert.deepEqual(playerClients, ['WEB/2.test', 'VISIONOS/0.1', 'VISIONOS/1.02']);
  } finally {
    result.restore();
  }
});

test('filters explicit compilation titles at normal durations', async () => {
  for (const phrase of ['Mix', 'Album', 'Full Album', 'Compilation', '1 Hour', '1-Hour', 'Mixtape', 'Megamix', 'Nonstop', 'DJ Set', 'Playlist']) {
    const title = `Song ${phrase}`;
    const result = await resolveWith(async (url) => {
      if (url.hostname === 'piped.test' && url.pathname === '/base/search') {
        return jsonResponse([{
          url: '/watch?v=abcdefghijk',
          title,
          uploaderName: 'Artist',
          duration: 210,
        }]);
      }
      return emptyProviderResponse(url);
    }, 'Song', 'Artist', 210);
    try {
      const diagnostics = result.body.diagnostics as Record<string, string>;
      assert.equal(diagnostics.piped, `filtered_compilation: ${title} (210s)`);
    } finally {
      result.restore();
    }
  }
});

test('keeps short-duration JioSaavn mismatches as lower-scored candidates with diagnostics', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'jiosavan-api-with-playlist.vercel.app' || url.hostname === 'saavn.sumit.co') {
      return jsonResponse({
        data: {
          results: [{
            name: 'Song',
            primaryArtists: 'Artist',
            duration: '140',
            downloadUrl: [{ quality: '320kbps', url: 'https://aac.saavncdn.com/707/song.mp4' }],
          }],
        },
      });
    }
    return emptyProviderResponse(url);
  });
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string; duration: number; matchConfidence: number }>;
    assert.equal(result.body.resolved, true);
    assert.equal(candidates[0].source, 'jiosaavn');
    assert.equal(candidates[0].duration, 140);
    assert.ok(candidates[0].matchConfidence < 90);
    assert.match(diagnostics.jiosaavn, /duration_mismatch: 140s vs 210s \(delta 70s\)/);
  } finally {
    result.restore();
  }
});

test('does not reject full tracks when the requested duration is at most 35 seconds', async () => {
  for (const targetDuration of [0, 20, 35]) {
    const result = await resolveWith(async (url) => {
      if (url.hostname === 'jiosavan-api-with-playlist.vercel.app' || url.hostname === 'saavn.sumit.co') {
        return jsonResponse({
          data: {
            results: [{
              name: 'Song',
              primaryArtists: 'Artist',
              duration: '210',
              downloadUrl: [{ quality: '320kbps', url: 'https://aac.saavncdn.com/707/song.mp4' }],
            }],
          },
        });
      }
      return emptyProviderResponse(url);
    }, 'Song', 'Artist', targetDuration);
    try {
      const diagnostics = result.body.diagnostics as Record<string, string>;
      const candidates = result.body.candidates as Array<{ source: string; duration: number }>;
      assert.equal(result.body.resolved, true);
      assert.equal(candidates[0].source, 'jiosaavn');
      assert.equal(candidates[0].duration, 210);
      assert.doesNotMatch(diagnostics.jiosaavn, /duration_mismatch/);
    } finally {
      result.restore();
    }
  }
});

test('reports candidate duration and delta for a SoundCloud duration mismatch', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'soundcloud.com' && url.pathname === '/discover') {
      return new Response('<script src="https://a-v2.sndcdn.com/assets/app.js"></script>', {
        headers: { 'content-type': 'text/html' },
      });
    }
    if (url.hostname === 'a-v2.sndcdn.com') {
      return new Response('client_id:"0123456789abcdef0123456789abcdef"');
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/search/tracks') {
      return jsonResponse({
        collection: [{
          title: 'Song',
          duration: 140_000,
          streamable: true,
          user: { username: 'Artist' },
          media: { transcodings: [{ url: 'https://api-v2.soundcloud.com/media/1/stream', format: { protocol: 'progressive' } }] },
        }],
      });
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/media/1/stream') {
      return jsonResponse({ url: 'https://cf-media.sndcdn.com/song.mp3' });
    }
    return emptyProviderResponse(url);
  });
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string; duration: number; matchConfidence: number }>;
    assert.equal(result.body.resolved, true);
    assert.equal(candidates[0].source, 'soundcloud');
    assert.equal(candidates[0].duration, 140);
    assert.ok(candidates[0].matchConfidence < 90);
    assert.match(diagnostics.soundcloud, /duration_mismatch: 140s vs 210s \(delta 70s\)/);
  } finally {
    result.restore();
  }
});

test('selects a later SoundCloud result and reports all rejected candidates', async () => {
  const searchQueries = new Set<string>();
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'soundcloud.com' && url.pathname === '/discover') {
      return new Response('<script src="https://a-v2.sndcdn.com/assets/app.js"></script>', {
        headers: { 'content-type': 'text/html' },
      });
    }
    if (url.hostname === 'a-v2.sndcdn.com') {
      return new Response('client_id:"0123456789abcdef0123456789abcdef"');
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/search/tracks') {
      const query = url.searchParams.get('q') || '';
      searchQueries.add(query);
      assert.equal(url.searchParams.get('limit'), '30');
      if (query !== 'Goo Goo Dolls Iris') return jsonResponse({ collection: [] });
      return jsonResponse({
        collection: [
          { title: 'Iris (Radio Version) [1 Hour]', duration: 3_730_000, streamable: true, user: { username: 'Goo Goo Dolls' } },
          { title: 'Iris (Radio Version)', duration: 290_000, streamable: true, user: { username: 'Wrong Artist' } },
          { title: 'Iris (Radio Version)', duration: 290_000, streamable: true, user: { username: 'Goo Goo Dolls' } },
          { title: 'Iris (Radio Version)', duration: 290_000, streamable: true, user: { username: 'Goo Goo Dolls' } },
          { title: 'Iris (Radio Version)', duration: 290_000, streamable: true, user: { username: 'Goo Goo Dolls' } },
          {
            title: 'Iris (Radio Version)',
            duration: 290_000,
            streamable: true,
            user: { username: 'Goo Goo Dolls' },
            media: { transcodings: [{ url: 'https://api-v2.soundcloud.com/media/iris/stream', format: { protocol: 'progressive' } }] },
          },
        ],
      });
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/media/iris/stream') {
      return jsonResponse({ url: 'https://cf-media.sndcdn.com/iris.mp3' });
    }
    return emptyProviderResponse(url);
  }, 'Iris (Radio Version)', 'Goo Goo Dolls', 290);
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string; directUrl?: string }>;
    assert.equal(result.body.resolved, true);
    assert.ok(candidates.some((candidate) =>
      candidate.source === 'soundcloud' && candidate.directUrl === 'https://cf-media.sndcdn.com/iris.mp3'
    ));
    assert.deepEqual([...searchQueries], ['Goo Goo Dolls Iris', 'Iris Goo Goo Dolls', 'Iris']);
    assert.match(diagnostics.soundcloud, /checked 4: 1 compilation, 1 artist_mismatch, 1 no_stream_url/);
  } finally {
    result.restore();
  }
});

test('falls back to another Piped instance when the configured one fails', async () => {
  const attemptedHosts = new Set<string>();
  const result = await resolveWith(async (url) => {
    if (url.pathname.endsWith('/search')) {
      attemptedHosts.add(url.hostname);
      if (url.hostname === 'piped.test') return jsonResponse({}, 521);
      if (url.hostname === 'pipedapi.kavin.rocks') {
        return jsonResponse([{
          url: '/watch?v=abcdefghijk',
          title: 'Song',
          uploaderName: 'Artist',
          duration: 210,
        }]);
      }
    }
    if (url.hostname === 'pipedapi.kavin.rocks' && url.pathname === '/streams/abcdefghijk') {
      return jsonResponse({
        title: 'Song',
        uploader: 'Artist',
        duration: 210,
        audioStreams: [{ url: 'https://rr1.googlevideo.com/videoplayback', mimeType: 'audio/mp4' }],
      });
    }
    return emptyProviderResponse(url);
  });
  try {
    const candidates = result.body.candidates as Array<{ source: string }>;
    assert.equal(result.body.resolved, true);
    assert.ok(attemptedHosts.has('piped.test'));
    assert.ok(attemptedHosts.has('pipedapi.kavin.rocks'));
    assert.ok(candidates.some((candidate) => candidate.source === 'piped'));
  } finally {
    result.restore();
  }
});

test('falls back to another Invidious instance when the configured one fails', async () => {
  const attemptedHosts = new Set<string>();
  const result = await resolveWith(async (url) => {
    if (url.pathname.endsWith('/search')) {
      attemptedHosts.add(url.hostname);
      if (url.hostname === 'invidious.test') return jsonResponse({}, 403);
      if (url.hostname === 'inv.nadeko.net') {
        return jsonResponse([{
          videoId: 'abcdefghijk',
          title: 'Song',
          author: 'Artist',
          lengthSeconds: 210,
        }]);
      }
    }
    if (url.hostname === 'inv.nadeko.net' && url.pathname === '/api/v1/videos/abcdefghijk') {
      return jsonResponse({
        title: 'Song',
        author: 'Artist',
        lengthSeconds: 210,
        adaptiveFormats: [{ url: 'https://rr1.googlevideo.com/videoplayback', type: 'audio/mp4' }],
      });
    }
    return emptyProviderResponse(url);
  });
  try {
    const candidates = result.body.candidates as Array<{ source: string }>;
    assert.equal(result.body.resolved, true);
    assert.ok(attemptedHosts.has('invidious.test'));
    assert.ok(attemptedHosts.has('inv.nadeko.net'));
    assert.ok(candidates.some((candidate) => candidate.source === 'invidious'));
  } finally {
    result.restore();
  }
});

test('searches JioSaavn with multiple title and artist query variants', async () => {
  const queries: string[] = [];
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'jiosavan-api-with-playlist.vercel.app' || url.hostname === 'saavn.sumit.co') {
      const query = url.searchParams.get('query') || '';
      queries.push(query);
      return jsonResponse({
        data: {
          results: query === 'Artist Song'
            ? [{ name: 'Song (Radio Version)', primaryArtists: 'Artist', duration: '210', downloadUrl: [{ quality: '320kbps', url: 'https://aac.saavncdn.com/707/song.mp4' }] }]
            : [],
        },
      });
    }
    return emptyProviderResponse(url);
  }, 'Song (Radio Version)', 'Artist', 210);
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string }>;
    assert.deepEqual(queries, [
      'Artist Song',
      'Song Artist',
      'Song',
      'Artist Song',
      'Song Artist',
      'Song',
    ]);
    assert.equal(result.body.resolved, true, JSON.stringify(diagnostics));
    assert.equal(candidates[0].source, 'jiosaavn');
    assert.match(diagnostics.jiosaavn, /^matched:/);
  } finally {
    result.restore();
  }
});

test('selects a later JioSaavn result and reports all rejected candidates', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'jiosavan-api-with-playlist.vercel.app' || url.hostname === 'saavn.sumit.co') {
      return jsonResponse({
        data: {
          results: [
            { name: 'Iris 1 Hour', primaryArtists: 'Goo Goo Dolls', duration: '3730', downloadUrl: [{ url: 'https://aac.saavncdn.com/707/compilation.mp4' }] },
            { name: 'Iris', primaryArtists: 'Wrong Artist', duration: '290', downloadUrl: [{ url: 'https://aac.saavncdn.com/707/wrong-artist.mp4' }] },
            { name: 'Iris', primaryArtists: 'Goo Goo Dolls', duration: '290', downloadUrl: [{ url: 'https://aac.saavncdn.com/707/iris.mp4' }] },
          ],
        },
      });
    }
    return emptyProviderResponse(url);
  }, 'Iris', 'Goo Goo Dolls', 290);
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string; directUrl?: string }>;
    assert.equal(result.body.resolved, true);
    assert.equal(candidates[0].source, 'jiosaavn');
    assert.equal(candidates[0].directUrl, 'https://aac.saavncdn.com/707/iris.mp4');
    assert.match(diagnostics.jiosaavn, /checked 3: 1 compilation, 1 artist_mismatch/);
  } finally {
    result.restore();
  }
});

test('searches SoundCloud query variants and finds a later matching result', async () => {
  const queries = new Set<string>();
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'soundcloud.com' && url.pathname === '/discover') {
      return new Response('<script src="https://a-v2.sndcdn.com/assets/app.js"></script>', {
        headers: { 'content-type': 'text/html' },
      });
    }
    if (url.hostname === 'a-v2.sndcdn.com') {
      return new Response('client_id:"0123456789abcdef0123456789abcdef"');
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/search/tracks') {
      const query = url.searchParams.get('q') || '';
      queries.add(query);
      if (query !== 'Artist Song') return jsonResponse({ collection: [] });
      return jsonResponse({
        collection: [
          { title: 'Song 1 Hour Playlist', duration: 3_730_000, streamable: true, user: { username: 'Artist' } },
          {
            title: 'Song',
            duration: 210_000,
            streamable: true,
            user: { username: 'Artist' },
            media: { transcodings: [{ url: 'https://api-v2.soundcloud.com/media/song/stream', format: { protocol: 'progressive' } }] },
          },
        ],
      });
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/media/song/stream') {
      return jsonResponse({ url: 'https://cf-media.sndcdn.com/song.mp3' });
    }
    return emptyProviderResponse(url);
  });
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string; directUrl?: string }>;
    assert.equal(result.body.resolved, true);
    assert.deepEqual([...queries], ['Artist Song', 'Song Artist', 'Song']);
    assert.ok(candidates.some((candidate) =>
      candidate.source === 'soundcloud' && candidate.directUrl === 'https://cf-media.sndcdn.com/song.mp3'
    ));
    assert.match(diagnostics.soundcloud, /1 compilation/);
  } finally {
    result.restore();
  }
});

test("normalizes metadata and credits and reports each provider's closest rejected track", async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'jiosavan-api-with-playlist.vercel.app' || url.hostname === 'saavn.sumit.co') {
      return jsonResponse({
        data: {
          results: [
            {
              name: 'Iris (Album Version) (Remastered) (Official Audio)',
              primaryArtists: 'The Goo Goo Dolls feat. John Rzeznik',
              duration: '289',
              downloadUrl: [{ url: 'https://aac.saavncdn.com/707/iris.mp4' }],
            },
            {
              name: 'Iris',
              primaryArtists: 'Goo Goo Dollz',
              duration: '289',
              downloadUrl: [{ url: 'https://aac.saavncdn.com/707/near-miss.mp4' }],
            },
            {
              name: 'Irish',
              primaryArtists: 'Goo Goo Dolls',
              duration: '289',
              downloadUrl: [{ url: 'https://aac.saavncdn.com/707/irish.mp4' }],
            },
          ],
        },
      });
    }
    if (url.hostname === 'soundcloud.com' && url.pathname === '/discover') {
      return new Response('<script src="https://a-v2.sndcdn.com/assets/app.js"></script>', {
        headers: { 'content-type': 'text/html' },
      });
    }
    if (url.hostname === 'a-v2.sndcdn.com') {
      return new Response('client_id:"0123456789abcdef0123456789abcdef"');
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/search/tracks') {
      return jsonResponse({
        collection: [
          {
            title: 'Iris (Album Version) (Remastered) (Official Audio)',
            duration: 289_000,
            streamable: true,
            user: { username: 'The Goo Goo Dolls feat. John Rzeznik' },
            media: { transcodings: [{ url: 'https://api-v2.soundcloud.com/media/iris/stream', format: { protocol: 'progressive' } }] },
          },
          {
            title: 'Iris',
            duration: 289_000,
            streamable: true,
            user: { username: 'Goo Goo Dollz' },
          },
          {
            title: 'Irish',
            duration: 289_000,
            streamable: true,
            user: { username: 'Goo Goo Dolls' },
          },
        ],
      });
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/media/iris/stream') {
      return jsonResponse({ url: 'https://cf-media.sndcdn.com/iris.mp3' });
    }
    return emptyProviderResponse(url);
  }, 'Iris', 'Goo Goo Dolls', 289);
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string; directUrl?: string }>;
    assert.equal(result.body.resolved, true);
    assert.ok(candidates.some((candidate) => candidate.source === 'jiosaavn'));
    assert.ok(candidates.some((candidate) => candidate.source === 'soundcloud'));
    assert.ok(!candidates.some((candidate) => candidate.directUrl?.includes('irish.mp4')));
    assert.match(diagnostics.jiosaavn, /top_reject: Iris - Goo Goo Dollz \(289s\) \[artist_mismatch\]/);
    assert.match(diagnostics.soundcloud, /top_reject: Iris - Goo Goo Dollz \(289s\) \[artist_mismatch\]/);
  } finally {
    result.restore();
  }
});

test('reports closest rejected metadata when neither provider resolves a stream', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'jiosavan-api-with-playlist.vercel.app' || url.hostname === 'saavn.sumit.co') {
      return jsonResponse({
        data: {
          results: [{
            name: 'Iris',
            primaryArtists: 'The Goo Goo Dollz',
            duration: '289',
            downloadUrl: [{ url: 'https://aac.saavncdn.com/707/near-miss.mp4' }],
          }],
        },
      });
    }
    if (url.hostname === 'soundcloud.com' && url.pathname === '/discover') {
      return new Response('<script src="https://a-v2.sndcdn.com/assets/app.js"></script>', {
        headers: { 'content-type': 'text/html' },
      });
    }
    if (url.hostname === 'a-v2.sndcdn.com') {
      return new Response('client_id:"0123456789abcdef0123456789abcdef"');
    }
    if (url.hostname === 'api-v2.soundcloud.com' && url.pathname === '/search/tracks') {
      return jsonResponse({
        collection: [{
          title: 'Iris',
          duration: 289_000,
          streamable: true,
          user: { username: 'The Goo Goo Dollz' },
        }],
      });
    }
    return emptyProviderResponse(url);
  }, 'Iris', 'Goo Goo Dolls', 289);
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    assert.equal(result.body.resolved, false);
    assert.match(diagnostics.jiosaavn, /top_reject: Iris - The Goo Goo Dollz \(289s\) \[artist_mismatch\]/);
    assert.match(diagnostics.soundcloud, /top_reject: Iris - The Goo Goo Dollz \(289s\) \[artist_mismatch\]/);
  } finally {
    result.restore();
  }
});

test('returns verified Jamendo and Internet Archive tracks as secondary candidates', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'api.jamendo.com') {
      return jsonResponse({
        results: [{
          name: 'Song',
          artist_name: 'Artist',
          duration: 210,
          audio: 'https://prod-1.storage.jamendo.com/download/song.mp3',
        }],
      });

    }
    if (url.hostname === 'archive.org' && url.pathname === '/advancedsearch.php') {
      return jsonResponse({ response: { docs: [{ identifier: 'song-archive', title: 'Song', creator: 'Artist' }] } });
    }
    if (url.hostname === 'archive.org' && url.pathname === '/metadata/song-archive') {
      return jsonResponse({
        metadata: { title: 'Song', creator: 'Artist', runtime: '3:30' },
        files: [{ name: 'Song.mp3' }],
      });
    }
    return emptyProviderResponse(url);
  }, 'Song', 'Artist', 210, { jamendoClientId: 'test-client-id' });
  try {
    const candidates = result.body.candidates as Array<{ source: string }>;
    assert.equal(result.body.resolved, true);
    assert.ok(candidates.some((candidate) => candidate.source === 'jamendo'));
    assert.ok(candidates.some((candidate) => candidate.source === 'internetarchive'));
  } finally {
    result.restore();
  }
});

test('uses the configured external resolver only for verified full-track metadata', async () => {
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'resolver.example') {
      assert.equal(url.pathname, '/api/resolve');
      assert.equal(url.searchParams.get('title'), 'Song');
      assert.equal(url.searchParams.get('artist'), 'Artist');
      assert.equal(url.searchParams.get('duration'), '210');
      return jsonResponse({
        candidates: [
          {
            title: 'Song Playlist',
            artist: 'Artist',
            duration: 210,
            url: 'https://resolver.example/stream/compilation',
          },
          {
            title: 'Song',
            artist: 'Artist',
            duration: 210,
            url: 'https://resolver.example/stream/song',
            mimeType: 'audio/mpeg',
          },
        ],
      });
    }
    return emptyProviderResponse(url);
  }, 'Song', 'Artist', 210, { streamResolverUrl: 'https://resolver.example/api/resolve' });
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string; directUrl?: string }>;
    assert.equal(result.body.resolved, true);
    assert.equal(diagnostics.external, 'matched:1');
    assert.ok(candidates.some((candidate) =>
      candidate.source === 'external' && candidate.directUrl === 'https://resolver.example/stream/song'
    ));
  } finally {
    result.restore();
  }
});
