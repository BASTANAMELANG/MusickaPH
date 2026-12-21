import { lookup } from 'node:dns/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';

const MIN_FULL_STREAM_DURATION_SEC = 61;
const MAX_SINGLE_DURATION_SEC = 480;
const STRICT_DURATION_TOLERANCE_SEC = 10;
const RELAXED_DURATION_TOLERANCE_SEC = 35;
const REQUEST_TIMEOUT_MS = 4500;
const SOUNDCLOUD_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const AUDIUS_HOSTS = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];
const AUDIO_HOST_SUFFIXES = [
  'saavncdn.com',
  'jiosaavn.com',
  'sndcdn.com',
  'soundcloud.com',
  'audius.co',
  'googlevideo.com',
  'piped.private.coffee',
  'ducks.party',
];

type StreamSource = 'jiosaavn' | 'soundcloud' | 'audius' | 'youtube';

interface StreamCandidate {
  url: string;
  directUrl?: string;
  source: StreamSource;
  mimeType: string;
  duration: number;
  title: string;
  artist: string;
  isPreview: false;
  verified206?: boolean;
  streamKind?: 'direct' | 'hls_mp4';
  matchConfidence?: number;
}

interface SaavnSong {
  name?: string;
  title?: string;
  duration?: number | string;
  primaryArtists?: string;
  artists?: { primary?: Array<{ name?: string }> };
  downloadUrl?: Array<{ quality?: string; link?: string; url?: string }>;
}

interface TrackMatch {
  accepted: boolean;
  durationDiff: number;
}

function cleanText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((official|lyric|lyrics|audio|video|music\s*video|visualizer|explicit|clean|remaster(?:ed)?|feat\.?|ft\.?|featuring|with|prod\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s*\|\s*(official|lyric|lyrics|audio|video|music\s*video|visualizer|hd|hq|4k|mv).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeKey(value: string): string {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function titleMatches(candidate: string, target: string, candidateArtist: string, targetArtist: string): boolean {
  const wanted = normalizeKey(target);
  const found = normalizeKey(candidate);
  if (wanted && found === wanted) return true;

  const parts = candidate.split(/\s+[-–—]\s+/);
  if (parts.length < 2) return false;
  const left = parts[0].trim();
  const right = parts.slice(1).join(' - ').trim();
  return (
    (artistMatches(left, targetArtist) && normalizeKey(right) === wanted) ||
    (artistMatches(right, targetArtist) && normalizeKey(left) === wanted) ||
    (artistMatches(left, candidateArtist) && normalizeKey(right) === wanted) ||
    (artistMatches(right, candidateArtist) && normalizeKey(left) === wanted)
  );
}

function artistMatches(candidate: string, target: string): boolean {
  const wanted = normalizeKey(target.replace(/\s*-\s*topic\s*$/i, '').replace(/\bvevo\b|\bofficial\b/gi, ''));
  const available = normalizeKey(candidate.replace(/\s*-\s*topic\s*$/i, '').replace(/\bvevo\b|\bofficial\b/gi, ''));
  if (!wanted || !available) return !wanted;
  if (wanted === available) return true;

  const parts = candidate
    .split(/\s*(?:,|;|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\band\b)\s*|\s+(?:&|x|×)\s+/i)
    .map(normalizeKey)
    .filter(Boolean);
  return parts.some((part) => part === wanted) || available.includes(wanted);
}

function matchesTrack(
  candidateTitle: string,
  candidateArtist: string,
  candidateDuration: number,
  title: string,
  artist: string,
  duration: number,
  tolerance = STRICT_DURATION_TOLERANCE_SEC
): TrackMatch {
  const versionTerms = /\b(live|cover|karaoke|instrumental|slowed|sped[\s-]?up|nightcore|8d|remix|bootleg|mashup|acoustic|demo|tribute)\b/i;
  const candidateHasVariant = versionTerms.test(candidateTitle);
  const targetHasVariant = versionTerms.test(title);
  const durationDiff = duration > 0 && candidateDuration > 0 ? Math.abs(candidateDuration - duration) : 0;
  const durationOk =
    candidateDuration >= MIN_FULL_STREAM_DURATION_SEC &&
    candidateDuration <= MAX_SINGLE_DURATION_SEC &&
    (!duration || durationDiff <= tolerance);
  const titleOk = titleMatches(candidateTitle, title, candidateArtist, artist);
  return {
    accepted:
      titleOk &&
      artistMatches(candidateArtist, artist) &&
      durationOk &&
      (!candidateHasVariant || targetHasVariant),
    durationDiff,
  };
}

function parseDuration(value: unknown): number {
  const duration = typeof value === 'number' ? value : Number.parseFloat(String(value || '0'));
  return Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0;
}

function isProxyableUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      AUDIO_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
    );
  } catch {
    return false;
  }
}

function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const octets = address.split('.').map(Number);
    const [a, b] = octets;
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 192 && b === 2) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0) ||
      a >= 224
    );
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith('::ffff:')) return isPublicIp(lower.slice(7));
    return lower !== '::' && lower !== '::1' &&
      !lower.startsWith('fc') && !lower.startsWith('fd') && !lower.startsWith('fe') &&
      !lower.startsWith('ff') &&
      !lower.startsWith('2001:db8:');
  }
  return false;
}

async function validateProxyUrl(value: string): Promise<URL | null> {
  if (!isProxyableUrl(value)) return null;
  const url = new URL(value);
  if (isIP(url.hostname)) return null;
  try {
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    if (addresses.length === 0 || addresses.some(({ address }) => !isPublicIp(address))) return null;
    return url;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function candidate(
  url: string,
  source: StreamSource,
  mimeType: string,
  duration: number,
  title: string,
  artist: string,
  matchConfidence = 90,
  directUrl?: string
): StreamCandidate {
  const streamUrl = `/api/audio-proxy?url=${encodeURIComponent(url)}`;
  return {
    url: streamUrl,
    directUrl: directUrl || url,
    source,
    mimeType,
    duration,
    title,
    artist,
    isPreview: false,
    streamKind: 'direct',
    matchConfidence,
  };
}

async function searchJioSaavn(
  title: string,
  artist: string,
  duration: number,
  quality: 'high' | 'saver'
): Promise<StreamCandidate[]> {
  const query = `${cleanText(title)} ${cleanText(artist)}`.trim();
  if (!query) return [];
  const endpoints = [
    'https://jiosavan-api-with-playlist.vercel.app/api/search/songs',
    'https://saavn.sumit.co/api/search/songs',
  ];

  const responses = await Promise.all(
    endpoints.map(async (endpoint) => {
      try {
        const url = new URL(endpoint);
        url.searchParams.set('query', query);
        url.searchParams.set('limit', '10');
        const response = await fetchWithTimeout(url.toString(), {
          headers: { Accept: 'application/json', 'User-Agent': 'MusickaStreamResolver/1.0' },
        });
        if (!response.ok || !(response.headers.get('content-type') || '').toLowerCase().includes('json')) {
          return [];
        }
        const json = (await response.json()) as { data?: { results?: SaavnSong[] } };
        return Array.isArray(json.data?.results) ? json.data.results : [];
      } catch {
        return [];
      }
    })
  );

  const matches: Array<{ song: SaavnSong; title: string; artist: string; duration: number; score: number }> = [];
  for (const songs of responses) {
    for (const song of songs) {
      const songTitle = cleanText(song.name || song.title || '');
      const songArtist = cleanText(
        song.primaryArtists || song.artists?.primary?.map((item) => item.name || '').filter(Boolean).join(', ') || ''
      );
      const songDuration = parseDuration(song.duration);
      if (!songTitle || !Array.isArray(song.downloadUrl)) continue;
      const match = matchesTrack(songTitle, songArtist, songDuration, title, artist, duration);
      const relaxedMatch =
        !match.accepted &&
        match.durationDiff > STRICT_DURATION_TOLERANCE_SEC &&
        match.durationDiff <= RELAXED_DURATION_TOLERANCE_SEC &&
        matchesTrack(songTitle, songArtist, songDuration, title, artist, duration, RELAXED_DURATION_TOLERANCE_SEC).accepted;
      if (!match.accepted && !relaxedMatch) continue;
      matches.push({ song, title: songTitle, artist: songArtist, duration: songDuration, score: match.accepted ? 1 : 0 });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  const candidates: StreamCandidate[] = [];
  const seen = new Set<string>();
  for (const match of matches.slice(0, 3)) {
    const downloads = (match.song.downloadUrl || [])
      .map((item) => ({
        quality: Number.parseInt(String(item.quality || '0').replace(/\D/g, ''), 10) || 0,
        url: (item.url || item.link || '').trim(),
      }))
      .filter((item) => isProxyableUrl(item.url))
      .sort((a, b) =>
        quality === 'saver'
          ? Math.abs(a.quality - 96) - Math.abs(b.quality - 96)
          : b.quality - a.quality
      );

    for (const download of downloads.slice(0, 2)) {
      if (seen.has(download.url)) continue;
      seen.add(download.url);
      candidates.push(candidate(download.url, 'jiosaavn', 'audio/mp4', match.duration, match.title, match.artist));
    }
  }
  return candidates.slice(0, 4);
}

async function searchAudius(title: string, artist: string, duration: number): Promise<StreamCandidate[]> {
  if (!artist.trim()) return [];
  const query = `${cleanText(title)} ${cleanText(artist)}`.trim();
  const results = await Promise.all(
    AUDIUS_HOSTS.map(async (host) => {
      try {
        const url = new URL('/v1/tracks/search', host);
        url.searchParams.set('query', query);
        url.searchParams.set('app_name', 'MusickaWebPlayer');
        url.searchParams.set('limit', '10');
        const response = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } });
        if (!response.ok) return [];
        const json = (await response.json()) as {
          data?: Array<{
            id?: string;
            title?: string;
            duration?: number;
            is_streamable?: boolean;
            user?: { name?: string; handle?: string };
          }>;
        };
        const candidates: StreamCandidate[] = [];
        for (const track of json.data || []) {
          if (!track.id || !track.title || track.is_streamable === false) continue;
          const trackArtist = track.user?.name?.trim() || track.user?.handle?.trim() || '';
          const trackDuration = parseDuration(track.duration);
          if (!matchesTrack(track.title, trackArtist, trackDuration, title, artist, duration, RELAXED_DURATION_TOLERANCE_SEC).accepted) {
            continue;
          }
          const streamUrl = new URL(`/v1/tracks/${encodeURIComponent(track.id)}/stream`, host);
          streamUrl.searchParams.set('app_name', 'MusickaWebPlayer');
          candidates.push(candidate(streamUrl.toString(), 'audius', 'audio/mpeg', trackDuration, track.title, trackArtist));
        }
        return candidates;
      } catch {
        return [];
      }
    })
  );
  return results.flat().slice(0, 3);
}

async function getSoundCloudClientId(): Promise<string | null> {
  try {
    const page = await fetchWithTimeout(
      'https://soundcloud.com/discover',
      { headers: { 'User-Agent': SOUNDCLOUD_USER_AGENT } },
      2500
    );
    if (!page.ok) return null;
    const html = await page.text();
    const scripts = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)]
      .map((match) => match[1])
      .reverse()
      .slice(0, 4);

    const scriptBodies = await Promise.all(
      scripts.map(async (url) => {
        try {
          const response = await fetchWithTimeout(url, { headers: { 'User-Agent': SOUNDCLOUD_USER_AGENT } }, 2000);
          return response.ok ? response.text() : '';
        } catch {
          return '';
        }
      })
    );
    for (const body of scriptBodies) {
      const match = body.match(/client_id[:=]"([a-zA-Z0-9]{32})"/);
      if (match?.[1]) return match[1];
    }
  } catch {
    return null;
  }
  return null;
}

async function searchSoundCloud(title: string, artist: string, duration: number): Promise<StreamCandidate[]> {
  const query = `${cleanText(title)} ${cleanText(artist)}`.trim();
  if (!query) return [];
  const clientId = await getSoundCloudClientId();
  if (!clientId) return [];

  try {
    const searchUrl = new URL('https://api-v2.soundcloud.com/search/tracks');
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('client_id', clientId);
    searchUrl.searchParams.set('limit', '18');
    const response = await fetchWithTimeout(
      searchUrl.toString(),
      { headers: { 'User-Agent': SOUNDCLOUD_USER_AGENT, Referer: 'https://soundcloud.com/' } },
      3000
    );
    if (!response.ok) return [];
    const json = (await response.json()) as {
      collection?: Array<{
        title?: string;
        duration?: number;
        streamable?: boolean;
        policy?: string;
        user?: { username?: string };
        media?: {
          transcodings?: Array<{
            url?: string;
            preset?: string;
            format?: { protocol?: string; mime_type?: string };
          }>;
        };
      }>;
    };

    const matches = (json.collection || [])
      .map((track) => ({
        track,
        title: cleanText(track.title || ''),
        artist: track.user?.username?.trim() || '',
        duration: Math.round((track.duration || 0) / 1000),
      }))
      .filter(({ track, title: trackTitle, artist: trackArtist, duration: trackDuration }) =>
        Boolean(trackTitle) &&
        track.streamable !== false &&
        track.policy !== 'SNIP' &&
        track.policy !== 'BLOCK' &&
        matchesTrack(trackTitle, trackArtist, trackDuration, title, artist, duration, RELAXED_DURATION_TOLERANCE_SEC).accepted
      )
      .slice(0, 3);

    const candidates = await Promise.all(
      matches.map(async ({ track, title: trackTitle, artist: trackArtist, duration: trackDuration }) => {
        const progressive = track.media?.transcodings?.find(
          (transcoding) => transcoding.url && transcoding.format?.protocol === 'progressive'
        );
        if (!progressive?.url || !isProxyableUrl(progressive.url)) return null;
        try {
          const transcodeUrl = new URL(progressive.url);
          transcodeUrl.searchParams.set('client_id', clientId);
          const transcode = await fetchWithTimeout(
            transcodeUrl.toString(),
            { headers: { 'User-Agent': SOUNDCLOUD_USER_AGENT } },
            3000
          );
          if (!transcode.ok) return null;
          const payload = (await transcode.json()) as { url?: string };
          if (!payload.url || !isProxyableUrl(payload.url)) return null;
          return candidate(payload.url, 'soundcloud', 'audio/mpeg', trackDuration, trackTitle, trackArtist);
        } catch {
          return null;
        }
      })
    );
    return candidates.filter((item): item is StreamCandidate => item !== null);
  } catch {
    return [];
  }
}

async function resolveYouTubeVideo(
  videoId: string,
  title: string,
  artist: string,
  duration: number
): Promise<StreamCandidate[]> {
  const mirrors = ['https://api.piped.private.coffee', 'https://pipedapi.ducks.party'];
  const results = await Promise.all(
    mirrors.map(async (mirror) => {
      try {
        const response = await fetchWithTimeout(`${mirror}/streams/${encodeURIComponent(videoId)}`, {}, 3500);
        if (!response.ok) return [];
        const payload = (await response.json()) as {
          duration?: number;
          audioStreams?: Array<{ url?: string; mimeType?: string; quality?: string; bitrate?: number }>;
        };
        const actualDuration = parseDuration(payload.duration) || duration;
        if (actualDuration < MIN_FULL_STREAM_DURATION_SEC || actualDuration > MAX_SINGLE_DURATION_SEC) return [];
        return (payload.audioStreams || [])
          .filter((stream) => stream.url && isProxyableUrl(stream.url) && (stream.mimeType || '').startsWith('audio/'))
          .slice(0, 3)
          .map((stream) =>
            candidate(
              stream.url!,
              'youtube',
              stream.mimeType || 'audio/mp4',
              actualDuration,
              title || 'Track',
              artist,
              90
            )
          );
      } catch {
        return [];
      }
    })
  );
  return results.flat().slice(0, 3);
}

function applyCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  res.setHeader('Vary', 'Origin');
  if (['capacitor://localhost', 'http://localhost', 'https://localhost'].includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, If-Range');
  res.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, Content-Length');
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

async function handleAudioProxy(req: IncomingMessage, res: ServerResponse, target: string): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  if (!target || target.length > 4096) {
    sendJson(res, 400, { error: 'Invalid audio URL' });
    return;
  }
  let upstreamUrl = target;
  let upstreamResponse: Response | undefined;
  for (let redirects = 0; redirects <= 4; redirects += 1) {
    const safeUrl = await validateProxyUrl(upstreamUrl);
    if (!safeUrl) {
      sendJson(res, 403, { error: 'Upstream URL blocked' });
      return;
    }

    const headers: Record<string, string> = {
      Accept: '*/*',
      'User-Agent': 'MusickaStreamProxy/1.0',
    };
    const range = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    if (/^bytes=\d*-\d*$/i.test(range)) headers.Range = range;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    res.once('close', () => controller.abort());
    try {
      upstreamResponse = await fetch(safeUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timeout);
      console.error(`[audio-proxy] Upstream request failed: ${error instanceof Error ? error.message : String(error)}`);
      sendJson(res, 502, { error: 'Audio stream mirror unreachable' });
      return;
    }
    clearTimeout(timeout);

    if ([301, 302, 303, 307, 308].includes(upstreamResponse.status)) {
      const location = upstreamResponse.headers.get('location');
      void upstreamResponse.body?.cancel();
      if (!location || redirects === 4) {
        sendJson(res, 502, { error: 'Audio stream redirect limit exceeded' });
        return;
      }
      upstreamUrl = new URL(location, safeUrl).toString();
      continue;
    }
    break;
  }

  if (!upstreamResponse || (!upstreamResponse.ok && upstreamResponse.status !== 206)) {
    res.statusCode = upstreamResponse?.status || 502;
    res.end();
    return;
  }
  const contentType = (upstreamResponse.headers.get('content-type') || 'audio/mpeg').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    sendJson(res, 502, { error: 'Invalid upstream audio payload' });
    return;
  }

  res.statusCode = upstreamResponse.status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', upstreamResponse.headers.get('accept-ranges') || 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=600');
  const contentLength = upstreamResponse.headers.get('content-length');
  const contentRange = upstreamResponse.headers.get('content-range');
  if (contentLength) res.setHeader('Content-Length', contentLength);
  if (contentRange) res.setHeader('Content-Range', contentRange);
  if (req.method === 'HEAD' || !upstreamResponse.body) {
    res.end();
    return;
  }

  const stream = Readable.fromWeb(upstreamResponse.body as import('node:stream/web').ReadableStream<Uint8Array>);
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.on('error', () => {
    if (!res.headersSent) res.statusCode = 502;
    res.end();
  });
  stream.pipe(res);
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  applyCors(req, res);
  const url = new URL(req.url || '/', 'http://localhost');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (url.pathname === '/api/audio-proxy') {
    await handleAudioProxy(req, res, url.searchParams.get('url') || '');
    return;
  }
  if (url.pathname !== '/api/resolve-stream') {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const title = (url.searchParams.get('title') || '').trim().slice(0, 200);
  const artist = (url.searchParams.get('artist') || '').trim().slice(0, 200);
  const videoId = (url.searchParams.get('videoId') || '').match(/^[\w-]{11}$/)?.[0] || '';
  const parsedDuration = Number.parseFloat(url.searchParams.get('duration') || '0');
  const duration = Number.isFinite(parsedDuration) && parsedDuration > 0 && parsedDuration < 3600 ? parsedDuration : 0;
  if (!title && !videoId) {
    sendJson(res, 400, { resolved: false, error: 'Missing title or videoId parameter', candidates: [] });
    return;
  }

  const quality = url.searchParams.get('quality') === 'saver' ? 'saver' : 'high';
  const diagnostics: Record<string, string> = {};
  const jobs: Array<Promise<{ source: StreamSource; candidates: StreamCandidate[] }>> = [];
  if (videoId) {
    jobs.push(resolveYouTubeVideo(videoId, title, artist, duration).then((candidates) => ({ source: 'youtube', candidates })));
  }
  if (title) {
    jobs.push(searchJioSaavn(title, artist, duration, quality).then((candidates) => ({ source: 'jiosaavn', candidates })));
    jobs.push(searchSoundCloud(title, artist, duration).then((candidates) => ({ source: 'soundcloud', candidates })));
    if (artist) jobs.push(searchAudius(title, artist, duration).then((candidates) => ({ source: 'audius', candidates })));
  }

  const settled = await Promise.all(
    jobs.map(async (job) => {
      try {
        return await job;
      } catch (error) {
        return { source: 'jiosaavn' as const, candidates: [], error: error instanceof Error ? error.message : String(error) };
      }
    })
  );
  const candidates = settled.flatMap((result) => {
    diagnostics[result.source] = result.candidates.length > 0 ? `matched:${result.candidates.length}` : 'no verified match';
    if ('error' in result) diagnostics[result.source] = `error:${result.error}`;
    return result.candidates;
  });
  const sourceRank: Record<StreamSource, number> = { jiosaavn: 0, soundcloud: 1, audius: 2, youtube: 3 };
  const ordered = [...new Map(candidates.map((item) => [item.url, item])).values()]
    .filter((item) => item.duration > 60 && item.isPreview === false)
    .sort((a, b) => sourceRank[a.source] - sourceRank[b.source] || (b.matchConfidence || 0) - (a.matchConfidence || 0))
    .slice(0, 8);

  if (ordered.length === 0) {
    sendJson(res, 200, {
      resolved: false,
      streamUrl: null,
      candidates: [],
      reason: 'No verified full-length match found',
      diagnostics,
    });
    return;
  }
  sendJson(res, 200, { resolved: true, streamUrl: ordered[0].url, candidates: ordered });
}
