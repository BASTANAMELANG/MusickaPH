import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { test } from 'node:test';
import handler from './index.ts';

type FetchMock = (url: URL) => Promise<Response>;
type ResolveOptions = { jamendoClientId?: string };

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
  globalThis.fetch = async (input) => fetchMock(new URL(String(input)));
  process.env.PIPED_INSTANCES = 'https://piped.test/base';
  process.env.INVIDIOUS_INSTANCES = 'https://invidious.test/base';
  if (options.jamendoClientId) process.env.JAMENDO_CLIENT_ID = options.jamendoClientId;
  else delete process.env.JAMENDO_CLIENT_ID;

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
        title: 'Radio Mix Remix Version Album Live',
        uploaderName: 'Artist',
        duration: 230,
      }]);
    }
    if (url.hostname === 'piped.test' && url.pathname === '/base/streams/abcdefghijk') {
      return jsonResponse({
        title: 'Radio Mix Remix Version Album Live',
        uploader: 'Artist',
        duration: 230,
        audioStreams: [{ url: 'https://rr1.googlevideo.com/videoplayback', mimeType: 'audio/mp4' }],
      });
    }
    return emptyProviderResponse(url);
  }, 'Radio Mix Remix Version Album Live', 'Artist', 205);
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

test('filters the explicit compilation phrases at normal durations', async () => {
  for (const phrase of ['Nonstop', 'DJ Set', '1 Hour', '2 Hours', 'Playlist', 'Megamix']) {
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

test('retries JioSaavn with the title alone when the combined query misses', async () => {
  const queries: string[] = [];
  const result = await resolveWith(async (url) => {
    if (url.hostname === 'jiosavan-api-with-playlist.vercel.app' || url.hostname === 'saavn.sumit.co') {
      const query = url.searchParams.get('query') || '';
      queries.push(query);
      return jsonResponse({
        data: {
          results: query === 'Song'
            ? [{ name: 'Song', primaryArtists: 'Artist', duration: '210', downloadUrl: [{ quality: '320kbps', url: 'https://aac.saavncdn.com/707/song.mp4' }] }]
            : [],
        },
      });
    }
    return emptyProviderResponse(url);
  });
  try {
    const diagnostics = result.body.diagnostics as Record<string, string>;
    const candidates = result.body.candidates as Array<{ source: string }>;
    assert.ok(queries.includes('Song Artist'));
    assert.ok(queries.includes('Song'));
    assert.equal(result.body.resolved, true);
    assert.equal(candidates[0].source, 'jiosaavn');
    assert.match(diagnostics.jiosaavn, /^matched:/);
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
