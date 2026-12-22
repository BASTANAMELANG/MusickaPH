import { lookup } from 'node:dns/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { createClient, type RedisClientType } from 'redis';

let cachedRedisClient: RedisClientType | null = null;
let cachedRedisConnectPromise: Promise<RedisClientType> | null = null;

async function getRedisClient(): Promise<RedisClientType | null> {
  const redisUrl = (process.env.REDIS_URL || '').trim();
  if (!redisUrl) return null;

  if (cachedRedisClient && cachedRedisClient.isOpen) {
    return cachedRedisClient;
  }
  if (cachedRedisConnectPromise) {
    return cachedRedisConnectPromise;
  }

  const client: RedisClientType = createClient({ url: redisUrl });
  client.on('error', (err) => {
    console.error(
      '[api/redis] client error:',
      err instanceof Error ? err.message : 'unknown error'
    );
  });

  cachedRedisConnectPromise = client
    .connect()
    .then(() => {
      cachedRedisClient = client;
      return client;
    })
    .catch((err) => {
      console.error(
        '[api/redis] connect failed:',
        err instanceof Error ? err.message : 'unknown error'
      );
      cachedRedisClient = null;
      throw err;
    })
    .finally(() => {
      cachedRedisConnectPromise = null;
    });

  return cachedRedisConnectPromise;
}

const MIN_FULL_STREAM_DURATION_SEC = 61;
const MAX_SINGLE_DURATION_SEC = 900;
const REQUEST_TIMEOUT_MS = 5000;
const EARLY_RESOLVE_GRACE_MS = 250;
const ANY_MATCH_GRACE_MS = 1200;
const RESOLVE_CACHE_TTL_MS = 5 * 60 * 1000;
const RESOLVE_CACHE_MAX_ENTRIES = 200;

interface CachedResolvePayload {
  payload: Record<string, unknown>;
  expiresAt: number;
}

// Keyed by globalThis.fetch reference so production shares one cache while mocked test fetches stay isolated.
const resolveCacheByFetch = new WeakMap<typeof fetch, Map<string, CachedResolvePayload>>();

function getResolveCache(): Map<string, CachedResolvePayload> {
  const key = globalThis.fetch;
  let cache = resolveCacheByFetch.get(key);
  if (!cache) {
    cache = new Map();
    resolveCacheByFetch.set(key, cache);
  }
  return cache;
}
const SOUNDCLOUD_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const AUDIUS_HOSTS = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];
const PIPED_FALLBACK_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
];
const INVIDIOUS_FALLBACK_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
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
  'jamendo.com',
  'jamendo.net',
  'archive.org',
];

type StreamSource = 'jiosaavn' | 'soundcloud' | 'audius' | 'youtube' | 'piped' | 'invidious' | 'jamendo' | 'internetarchive' | 'external';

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
  id?: string | number;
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
  reason: string;
  matchConfidence: number;
}

interface ProviderResult {
  candidates: StreamCandidate[];
  diagnostic: string;
}

interface JsonResult {
  payload?: unknown;
  diagnostic?: string;
}

function cleanText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((official|lyric|lyrics|audio|video|music\s*video|visualizer|explicit|clean|remaster(?:ed)?|feat\.?|ft\.?|featuring|with|prod\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s*\|\s*(official|lyric|lyrics|audio|video|music\s*video|visualizer|hd|hq|4k|mv).*$/i, '')
    .replace(/\s+(?:official\s+)?(?:audio|lyrics?|visualizer|music\s+video)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function providerSearchQuery(title: string, artist: string): string {
  const searchTitle = cleanText(title)
    .replace(/\s*(?:[-–—]\s*)?[\[(]?(?:radio|album|single|extended|original|remaster(?:ed)?)\s+(?:version|edit|mix)[\])]?\s*$/i, '')
    .replace(/\s+version\s*$/i, '')
    .trim();
  return `${cleanText(artist)} ${searchTitle}`.trim();
}

function providerSearchQueries(title: string, artist: string): string[] {
  const primary = providerSearchQuery(title, artist);
  const cleanTitle = cleanText(title)
    .replace(/\s*(?:[-–—]\s*)?[\[(]?(?:radio|album|single|extended|original|remaster(?:ed)?)\s+(?:version|edit|mix)[\])]?\s*$/i, '')
    .replace(/\s+version\s*$/i, '')
    .trim();
  const cleanArtist = cleanText(artist);
  return [...new Set([primary, `${cleanTitle} ${cleanArtist}`.trim(), cleanTitle].filter(Boolean))];
}

const MATCH_METADATA_SUFFIX =
  /\s*\((?:(?:official\s+)?(?:audio|lyric(?:\s+video)?|lyrics?(?:\s+video)?|music\s+video)|remaster(?:ed)?(?:\s+\d{4})?|single\s+version|album\s+version|(?:feat\.?|ft\.?|featuring)\s+[^)]*)\)\s*$/i;

function normalizeMatchTokens(value: string): string[] {
  let normalized = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  while (MATCH_METADATA_SUFFIX.test(normalized)) {
    normalized = normalized.replace(MATCH_METADATA_SUFFIX, '');
  }
  normalized = normalized.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, '');
  const tokens = normalized.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (tokens[0] === 'the') tokens.shift();
  return tokens;
}

function normalizeKey(value: string): string {
  return normalizeMatchTokens(cleanText(value)).join('');
}

function normalizedTokensMatch(candidate: string, target: string): boolean {
  const candidateTokens = normalizeMatchTokens(candidate);
  const targetTokens = normalizeMatchTokens(target);
  if (candidateTokens.length === 0 || targetTokens.length === 0) return false;
  const candidatePhrase = ` ${candidateTokens.join(' ')} `;
  const targetPhrase = ` ${targetTokens.join(' ')} `;
  return candidatePhrase.includes(targetPhrase) || targetTokens.every((token) => candidateTokens.includes(token));
}

function titleMatches(candidate: string, target: string, candidateArtist: string, targetArtist: string): boolean {
  if (normalizedTokensMatch(candidate, target)) return true;

  const parts = candidate.split(/\s+[-–—]\s+/);
  if (parts.length < 2) return false;
  const left = parts[0].trim();
  const right = parts.slice(1).join(' - ').trim();
  return (
    (artistMatches(left, targetArtist) && normalizedTokensMatch(right, target)) ||
    (artistMatches(right, targetArtist) && normalizedTokensMatch(left, target)) ||
    (artistMatches(left, candidateArtist) && normalizedTokensMatch(right, target)) ||
    (artistMatches(right, candidateArtist) && normalizedTokensMatch(left, target))
  );
}

function artistMatches(candidate: string, target: string): boolean {
  const wanted = normalizeMatchTokens(target.replace(/\s*-\s*topic\s*$/i, '').replace(/\bvevo\b|\bofficial\b/gi, ''));
  const available = normalizeMatchTokens(candidate.replace(/\s*-\s*topic\s*$/i, '').replace(/\bvevo\b|\bofficial\b/gi, ''));
  if (wanted.length === 0) return true;
  return ` ${available.join(' ')} `.includes(` ${wanted.join(' ')} `) ||
    wanted.every((token) => available.includes(token));
}

function durationTolerance(duration: number): number {
  return Math.max(45, duration * 0.3);
}

const COMPILATION_TERMS = /\b(?:full\s+album|album|compilation|mix|mixtape|megamix|1[\s-]+hour|nonstop|dj\s*set|playlist)\b/i;
const COMPILATION_DURATION_SEC = 600;
const STRONG_MUSIC_TERMS = /\b(official\s+(audio|music)|audio|topic|vevo)\b/i;

function compilationDiagnostic(title: string, duration: number): string {
  const displayTitle = title.replace(/\s+/g, ' ').trim() || 'unknown title';
  return `filtered_compilation: ${displayTitle} (${duration}s)`;
}

function isCompilationContent(title: string, duration: number): boolean {
  return duration > COMPILATION_DURATION_SEC || COMPILATION_TERMS.test(normalizeMatchTokens(title).join(' '));
}

interface RejectedCandidate {
  title: string;
  artist: string;
  duration: number;
  reason: string;
  closeness: number;
}

function trackCloseness(
  title: string,
  artist: string,
  duration: number,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number
): number {
  const overlap = (target: string, candidate: string): number => {
    const targetTokens = normalizeMatchTokens(target);
    if (targetTokens.length === 0) return 0;
    const candidateTokens = new Set(normalizeMatchTokens(candidate));
    return targetTokens.filter((token) => candidateTokens.has(token)).length / targetTokens.length;
  };
  const durationScore = targetDuration > 0 && duration > 0
    ? Math.max(0, 1 - Math.abs(duration - targetDuration) / Math.max(45, targetDuration * 0.3))
    : 0;
  return overlap(targetTitle, title) * 2 + overlap(targetArtist, artist) * 2 + durationScore;
}

function topRejectDiagnostic(rejected: RejectedCandidate[]): string {
  const closest = [...rejected].sort((a, b) => b.closeness - a.closeness)[0];
  if (!closest) return '';
  const title = closest.title.replace(/\s+/g, ' ').trim().slice(0, 100) || 'unknown title';
  const artist = closest.artist.replace(/\s+/g, ' ').trim().slice(0, 100) || 'unknown artist';
  return `top_reject: ${title} - ${artist} (${closest.duration}s) [${closest.reason}]`;
}

function recordRejection(
  rejected: RejectedCandidate[],
  title: string,
  artist: string,
  duration: number,
  reason: string,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number
): void {
  rejected.push({
    title,
    artist,
    duration,
    reason: reason.split(':')[0],
    closeness: trackCloseness(title, artist, duration, targetTitle, targetArtist, targetDuration),
  });
}

function candidateCountsDiagnostic(checked: number, failures: string[]): string {
  const counts = new Map<string, number>();
  for (const failure of failures) {
    const category = failure.startsWith('filtered_compilation:')
      ? 'compilation'
      : failure.startsWith('duration_mismatch:')
        ? 'duration_mismatch'
        : failure;
    counts.set(category, (counts.get(category) || 0) + 1);
  }
  const categories = ['compilation', 'duration_mismatch', 'artist_mismatch', 'title_mismatch', 'duration_unknown', 'duration_too_short', 'filtered_long_video', 'no_stream_url'];
  const orderedCategories = [
    ...categories,
    ...[...counts.keys()].filter((category) => !categories.includes(category)).sort(),
  ];
  const rejected = orderedCategories
    .filter((category) => counts.has(category))
    .map((category) => `${counts.get(category)} ${category}`);
  return `checked ${checked}${rejected.length ? `: ${rejected.join(', ')}` : ''}`;
}

function durationMismatchDiagnostic(candidateDuration: number, targetDuration: number): string {
  return `duration_mismatch: ${candidateDuration}s vs ${targetDuration}s (delta ${Math.abs(candidateDuration - targetDuration)}s)`;
}

function hasStrongMusicSignal(title: string, artist: string): boolean {
  return STRONG_MUSIC_TERMS.test(title) || STRONG_MUSIC_TERMS.test(artist);
}

function matchesTrack(
  candidateTitle: string,
  candidateArtist: string,
  candidateDuration: number,
  title: string,
  artist: string,
  duration: number,
  allowUnknownDuration = false
): TrackMatch {
  const durationDiff = duration > 0 && candidateDuration > 0 ? Math.abs(candidateDuration - duration) : 0;
  if (isCompilationContent(candidateTitle, candidateDuration)) {
    return { accepted: false, durationDiff, reason: compilationDiagnostic(candidateTitle, candidateDuration), matchConfidence: 0 };
  }
  if (candidateDuration > MAX_SINGLE_DURATION_SEC) {
    return { accepted: false, durationDiff, reason: 'filtered_long_video', matchConfidence: 0 };
  }
  if (candidateDuration > 0 && candidateDuration < MIN_FULL_STREAM_DURATION_SEC) {
    return { accepted: false, durationDiff, reason: 'duration_too_short', matchConfidence: 0 };
  }
  if (candidateDuration === 0 && !allowUnknownDuration) {
    return { accepted: false, durationDiff, reason: 'duration_unknown', matchConfidence: 0 };
  }
  const titleMatch = titleMatches(candidateTitle, title, candidateArtist, artist);
  const artistMatch = artistMatches(candidateArtist, artist);
  if (!titleMatch) {
    return { accepted: false, durationDiff, reason: 'title_mismatch', matchConfidence: 0 };
  }
  if (!artistMatch) {
    return { accepted: false, durationDiff, reason: 'artist_mismatch', matchConfidence: 0 };
  }
  const durationMismatch = duration > 35 && candidateDuration > 0 && durationDiff > durationTolerance(duration);
  if (durationMismatch && candidateDuration >= 12 * 60) {
    return {
      accepted: false,
      durationDiff,
      reason: durationMismatchDiagnostic(candidateDuration, duration),
      matchConfidence: 0,
    };
  }
  const titleScore = normalizeKey(candidateTitle) === normalizeKey(title) ? 50 : 45;
  const artistScore = normalizeKey(candidateArtist) === normalizeKey(artist) ? 30 : 25;
  const durationScore = candidateDuration > 0 && duration > 0
    ? Math.max(0, 20 * (1 - durationDiff / durationTolerance(duration)))
    : 0;
  return {
    accepted: true,
    durationDiff,
    reason: durationMismatch ? durationMismatchDiagnostic(candidateDuration, duration) : 'matched',
    matchConfidence: Math.round(titleScore + artistScore + durationScore),
  };
}

function parseDuration(value: unknown): number {
  const text = String(value || '').trim();
  const parts = text.split(':');
  const duration = typeof value === 'number'
    ? value
    : parts.length > 1 && parts.every((part) => /^\d+$/.test(part))
      ? parts.reduce((total, part) => total * 60 + Number(part), 0)
      : Number.parseFloat(text || '0');
  return Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0;
}

function getInstances(environmentKey: string, fallbacks: string[]): string[] {
  const configured = (process.env[environmentKey] || '')
    .split(',')
    .map((value) => {
      try {
        const url = new URL(value.trim());
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
        return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
      } catch {
        return '';
      }
    })
    .filter(Boolean);
  return [...new Set([...configured, ...fallbacks])];
}

function instanceUrl(instance: string, path: string): URL {
  const base = new URL(instance);
  return new URL(`${base.pathname.replace(/\/+$/, '')}${path}`, base.origin);
}

function isConfiguredMediaHost(hostname: string): boolean {
  const instanceHosts = [
    ...getInstances('PIPED_INSTANCES', PIPED_FALLBACK_INSTANCES),
    ...getInstances('INVIDIOUS_INSTANCES', INVIDIOUS_FALLBACK_INSTANCES),
  ].map((instance) => new URL(instance).hostname.toLowerCase());
  const resolver = process.env.STREAM_RESOLVER_URL?.trim();
  if (resolver) {
    try {
      const url = new URL(resolver);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        instanceHosts.push(url.hostname.toLowerCase());
      }
    } catch {
      // Invalid optional configuration is ignored; the resolver reports it separately.
    }
  }
  return instanceHosts.includes(hostname.toLowerCase());
}

function isProxyableUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (AUDIO_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`)) ||
        isConfiguredMediaHost(host))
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

async function fetchJson(
  url: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
  includeErrorDetail = false
): Promise<JsonResult> {
  try {
    const response = await fetchWithTimeout(url, init, timeoutMs);
    if (!response.ok) {
      if (!includeErrorDetail) return { diagnostic: `http_${response.status}` };
      const body = await response.text();
      let detail = '';
      try {
        const payload = JSON.parse(body) as { error?: { message?: string } };
        detail = payload.error?.message || '';
      } catch {
        detail = '';
      }
      return { diagnostic: `http_${response.status}${detail ? `:${detail.slice(0, 120)}` : ''}` };
    }
    if (!(response.headers.get('content-type') || '').toLowerCase().includes('json')) {
      return { diagnostic: 'invalid_content_type' };
    }
    try {
      return { payload: await response.json() };
    } catch {
      return { diagnostic: 'invalid_json' };
    }
  } catch (error) {
    return { diagnostic: error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network_error' };
  }
}

function summarizeDiagnostic(failures: string[], fallback = 'empty_results'): string {
  if (failures.length === 0) return fallback;
  const counts = new Map<string, number>();
  for (const failure of failures) counts.set(failure, (counts.get(failure) || 0) + 1);
  const priority = [
    'filtered_long_video',
    'filtered_compilation',
    'duration_mismatch',
    'duration_unknown',
    'artist_mismatch',
    'title_mismatch',
    'no_stream_url',
    'http_429',
    'http_403',
    'timeout',
    'network_error',
    'invalid_content_type',
    'invalid_json',
    'empty_results',
  ];
  return [...counts.keys()].sort((a, b) => {
    const aCode = a.startsWith('filtered_compilation:') ? 'filtered_compilation' : a;
    const bCode = b.startsWith('filtered_compilation:') ? 'filtered_compilation' : b;
    const normalizedACode = aCode.startsWith('duration_mismatch:') ? 'duration_mismatch' : aCode;
    const normalizedBCode = bCode.startsWith('duration_mismatch:') ? 'duration_mismatch' : bCode;
    const aPriority = priority.indexOf(normalizedACode) >= 0
      ? priority.indexOf(normalizedACode)
      : normalizedACode.startsWith('http_')
        ? priority.indexOf('http_429')
        : priority.length;
    const bPriority = priority.indexOf(normalizedBCode) >= 0
      ? priority.indexOf(normalizedBCode)
      : normalizedBCode.startsWith('http_')
        ? priority.indexOf('http_429')
        : priority.length;
    if (aPriority !== bPriority) return (aPriority < 0 ? priority.length : aPriority) - (bPriority < 0 ? priority.length : bPriority);
    return (counts.get(b) || 0) - (counts.get(a) || 0);
  })[0];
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
): Promise<ProviderResult> {
  const queries = providerSearchQueries(title, artist);
  if (queries.length === 0) return { candidates: [], diagnostic: 'empty_query' };
  const endpoints = [
    'https://jiosavan-api-with-playlist.vercel.app/api/search/songs',
    'https://saavn.sumit.co/api/search/songs',
  ];

  const search = async (): Promise<{ songs: SaavnSong[]; failures: string[] }> => {
    const responses = await Promise.all(
      endpoints.flatMap((endpoint) => queries.map(async (searchQuery) => {
        const url = new URL(endpoint);
        url.searchParams.set('query', searchQuery);
        url.searchParams.set('limit', '20');
        const result = await fetchJson(url.toString(), {
          headers: { Accept: 'application/json', 'User-Agent': 'MusickaStreamResolver/1.0' },
        });
        if (result.diagnostic) return { songs: [], failure: result.diagnostic };
        const payload = result.payload as { data?: { results?: SaavnSong[] } } | null;
        const songs = Array.isArray(payload?.data?.results) ? payload.data.results : [];
        return { songs, failure: songs.length > 0 ? '' : 'empty_results' };
      }))
    );
    const songsByKey = new Map<string, SaavnSong>();
    for (const response of responses) {
      for (const song of response.songs) {
        const key = song.id != null
          ? `id:${song.id}`
          : [
              normalizeKey(song.name || song.title || ''),
              normalizeKey(song.primaryArtists || song.artists?.primary?.map((item) => item.name || '').join(', ') || ''),
              parseDuration(song.duration),
              (song.downloadUrl || []).map((item) => item.url || item.link || '').sort().join(','),
            ].join(':');
        const current = songsByKey.get(key);
        if (!current || (!(current.downloadUrl?.length) && song.downloadUrl?.length)) {
          songsByKey.set(key, song);
        }
      }
    }
    return {
      songs: [...songsByKey.values()],
      failures: responses.map((response) => response.failure).filter(Boolean),
    };
  };

  const collectMatches = (songs: SaavnSong[]) => {
    const matches: Array<{
      song: SaavnSong;
      title: string;
      artist: string;
      duration: number;
      durationDiff: number;
      score: number;
      reason: string;
    }> = [];
    const failures: string[] = [];
    const rejected: RejectedCandidate[] = [];
    let checked = 0;
    for (const song of songs) {
      checked += 1;
      const rawTitle = song.name || song.title || '';
      const rawArtist = song.primaryArtists ||
        song.artists?.primary?.map((item) => item.name || '').filter(Boolean).join(', ') || '';
      const songTitle = cleanText(rawTitle);
      const songArtist = cleanText(rawArtist);
      const songDuration = parseDuration(song.duration);
      if (isCompilationContent(rawTitle, songDuration)) {
        const reason = compilationDiagnostic(rawTitle, songDuration);
        failures.push(reason);
        recordRejection(rejected, rawTitle, rawArtist, songDuration, reason, title, artist, duration);
        continue;
      }
      const match = matchesTrack(rawTitle, rawArtist, songDuration, title, artist, duration);
      if (!match.accepted) {
        failures.push(match.reason);
        recordRejection(rejected, rawTitle, rawArtist, songDuration, match.reason, title, artist, duration);
        continue;
      }
      if (!Array.isArray(song.downloadUrl) || song.downloadUrl.length === 0) {
        failures.push('no_stream_url');
        recordRejection(rejected, rawTitle, rawArtist, songDuration, 'no_stream_url', title, artist, duration);
        continue;
      }
      matches.push({
        song,
        title: songTitle,
        artist: songArtist,
        duration: songDuration,
        durationDiff: match.durationDiff,
        score: match.matchConfidence,
        reason: match.reason,
      });
    }
    return { matches, failures, rejected, checked };
  };

  const response = await search();
  const collected = collectMatches(response.songs);
  const failures = [...response.failures, ...collected.failures];
  const checked = collected.checked;
  const matches = collected.matches.sort((a, b) => b.score - a.score || a.durationDiff - b.durationDiff);
  const candidates: StreamCandidate[] = [];
  const seen = new Set<string>();
  const durationWarnings = new Set<string>();
  let foundStream = false;
  for (const match of matches) {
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

    if (downloads.length > 0) foundStream = true;
    else {
      failures.push('no_stream_url');
      recordRejection(
        collected.rejected,
        match.title,
        match.artist,
        match.duration,
        'no_stream_url',
        title,
        artist,
        duration
      );
    }
    for (const download of downloads.slice(0, 2)) {
      if (seen.has(download.url)) continue;
      seen.add(download.url);
      candidates.push(candidate(
        download.url,
        'jiosaavn',
        'audio/mp4',
        match.duration,
        match.title,
        match.artist,
        match.score
      ));
      if (match.reason.startsWith('duration_mismatch:')) durationWarnings.add(match.reason);
    }
  }
  const finalCandidates = candidates.slice(0, 4);
  const countDiagnostic = candidateCountsDiagnostic(checked, failures);
  const topReject = topRejectDiagnostic(collected.rejected);
  return {
    candidates: finalCandidates,
    diagnostic: finalCandidates.length
      ? `matched:${finalCandidates.length}${durationWarnings.size ? `; ${[...durationWarnings][0]}` : ''}; ${countDiagnostic}${topReject ? `; ${topReject}` : ''}`
      : `${summarizeDiagnostic(failures, matches.length > 0 && !foundStream ? 'no_stream_url' : 'empty_results')}${checked ? `; ${countDiagnostic}` : ''}${topReject ? `; ${topReject}` : ''}`,
  };
}

async function searchAudius(title: string, artist: string, duration: number): Promise<ProviderResult> {
  if (!artist.trim()) return { candidates: [], diagnostic: 'missing_artist' };
  const query = `${cleanText(title)} ${cleanText(artist)}`.trim();
  const responses = await Promise.all(
    AUDIUS_HOSTS.map(async (host) => {
      const url = new URL('/v1/tracks/search', host);
      url.searchParams.set('query', query);
      url.searchParams.set('app_name', 'MusickaWebPlayer');
      url.searchParams.set('limit', '10');
      const response = await fetchJson(url.toString(), { headers: { Accept: 'application/json' } });
      if (response.diagnostic) return { host, tracks: [], failure: response.diagnostic };
      const payload = response.payload as { data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        is_streamable?: boolean;
        user?: { name?: string; handle?: string };
      }> } | null;
      const tracks = Array.isArray(payload?.data) ? payload.data : [];
      return { host, tracks, failure: tracks.length ? '' : 'empty_results' };
    })
  );
  const candidates: StreamCandidate[] = [];
  const failures = responses.map((response) => response.failure).filter(Boolean);
  let sawStreamlessMatch = false;
  for (const { host, tracks } of responses) {
    for (const track of tracks) {
      const rawTitle = track.title || '';
      const trackArtist = track.user?.name?.trim() || track.user?.handle?.trim() || '';
      const trackDuration = parseDuration(track.duration);
      const match = matchesTrack(rawTitle, trackArtist, trackDuration, title, artist, duration);
      if (!match.accepted) {
        failures.push(match.reason);
        continue;
      }
      if (!track.id || track.is_streamable === false) {
        sawStreamlessMatch = true;
        continue;
      }
      const streamUrl = new URL(`/v1/tracks/${encodeURIComponent(track.id)}/stream`, host);
      streamUrl.searchParams.set('app_name', 'MusickaWebPlayer');
      candidates.push(candidate(
        streamUrl.toString(),
        'audius',
        'audio/mpeg',
        trackDuration,
        cleanText(rawTitle),
        trackArtist,
        match.matchConfidence
      ));
    }
  }
  const finalCandidates = [...new Map(candidates.map((item) => [item.url, item])).values()].slice(0, 3);
  return {
    candidates: finalCandidates,
    diagnostic: finalCandidates.length
      ? `matched:${finalCandidates.length}`
      : summarizeDiagnostic(failures, sawStreamlessMatch ? 'no_stream_url' : 'empty_results'),
  };
}

async function getSoundCloudClientId(): Promise<{ clientId: string | null; diagnostic: string }> {
  try {
    const page = await fetchWithTimeout(
      'https://soundcloud.com/discover',
      { headers: { 'User-Agent': SOUNDCLOUD_USER_AGENT } },
      2500
    );
    if (!page.ok) return { clientId: null, diagnostic: `http_${page.status}` };
    const html = await page.text();
    const scripts = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)]
      .map((match) => match[1])
      .reverse()
      .slice(0, 4);
    if (scripts.length === 0) return { clientId: null, diagnostic: 'no_client_id' };

    const scriptBodies = await Promise.all(
      scripts.map(async (url) => {
        try {
          const response = await fetchWithTimeout(url, { headers: { 'User-Agent': SOUNDCLOUD_USER_AGENT } }, 2000);
          return response.ok ? { body: await response.text(), failure: '' } : { body: '', failure: `http_${response.status}` };
        } catch (error) {
          return {
            body: '',
            failure: error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network_error',
          };
        }
      })
    );
    for (const { body } of scriptBodies) {
      const match = body.match(/client_id[:=]"([a-zA-Z0-9]{32})"/);
      if (match?.[1]) return { clientId: match[1], diagnostic: '' };
    }
    return {
      clientId: null,
      diagnostic: summarizeDiagnostic(scriptBodies.map((result) => result.failure).filter(Boolean), 'no_client_id'),
    };
  } catch (error) {
    return {
      clientId: null,
      diagnostic: error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network_error',
    };
  }
}

async function searchSoundCloud(title: string, artist: string, duration: number): Promise<ProviderResult> {
  const queries = providerSearchQueries(title, artist);
  if (queries.length === 0) return { candidates: [], diagnostic: 'empty_query' };
  const { clientId, diagnostic } = await getSoundCloudClientId();
  if (!clientId) return { candidates: [], diagnostic };

  type SoundCloudTrack = {
    id?: string | number;
    permalink_url?: string;
    title?: string;
    duration?: number;
    streamable?: boolean;
    policy?: string;
    user?: { username?: string };
    media?: { transcodings?: Array<{ url?: string; format?: { protocol?: string } }> };
  };
  const responses = await Promise.all(queries.map(async (query) => {
    const searchUrl = new URL('https://api-v2.soundcloud.com/search/tracks');
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('client_id', clientId);
    searchUrl.searchParams.set('limit', '30');
    const response = await fetchJson(
      searchUrl.toString(),
      { headers: { 'User-Agent': SOUNDCLOUD_USER_AGENT, Referer: 'https://soundcloud.com/' } },
      3000
    );
    if (response.diagnostic) return { tracks: [] as SoundCloudTrack[], failure: response.diagnostic };
    const json = response.payload as { collection?: SoundCloudTrack[] } | null;
    const tracks = Array.isArray(json?.collection) ? json.collection : [];
    return { tracks, failure: tracks.length > 0 ? '' : 'empty_results' };
  }));
  const tracksByKey = new Map<string, SoundCloudTrack>();
  for (const response of responses) {
    for (const track of response.tracks) {
      const key = track.id != null
        ? `id:${track.id}`
        : track.permalink_url ||
          `${normalizeKey(track.title || '')}:${normalizeKey(track.user?.username || '')}:${track.duration || 0}:${(track.media?.transcodings || []).map((item) => item.url || '').sort().join(',')}`;
      if (!tracksByKey.has(key)) tracksByKey.set(key, track);
    }
  }
  const collection = [...tracksByKey.values()];
  const failures = responses.map((response) => response.failure).filter(Boolean);
  if (collection.length === 0) {
    return { candidates: [], diagnostic: summarizeDiagnostic(failures) };
  }
  const rejected: RejectedCandidate[] = [];
  const matched: Array<{
    track: SoundCloudTrack;
    title: string;
    artist: string;
    duration: number;
    durationDiff: number;
    matchConfidence: number;
    matchReason: string;
  }> = [];
  for (const track of collection) {
    const rawTitle = track.title || '';
    const trackArtist = track.user?.username?.trim() || '';
    const trackDuration = Math.round((track.duration || 0) / 1000);
    if (isCompilationContent(rawTitle, trackDuration)) {
      const reason = compilationDiagnostic(rawTitle, trackDuration);
      failures.push(reason);
      recordRejection(rejected, rawTitle, trackArtist, trackDuration, reason, title, artist, duration);
      continue;
    }
    const match = matchesTrack(rawTitle, trackArtist, trackDuration, title, artist, duration);
    if (!match.accepted) {
      failures.push(match.reason);
      recordRejection(rejected, rawTitle, trackArtist, trackDuration, match.reason, title, artist, duration);
      continue;
    }
    if (track.streamable === false || track.policy === 'SNIP' || track.policy === 'BLOCK') {
      failures.push('no_stream_url');
      recordRejection(rejected, rawTitle, trackArtist, trackDuration, 'no_stream_url', title, artist, duration);
      continue;
    }
    matched.push({
      track,
      title: cleanText(rawTitle),
      artist: trackArtist,
      duration: trackDuration,
      durationDiff: match.durationDiff,
      matchConfidence: match.matchConfidence,
      matchReason: match.reason,
    });
  }

  const durationWarnings = new Set<string>();
  const streamResults = await Promise.all(
    matched
      .sort((a, b) => b.matchConfidence - a.matchConfidence || a.durationDiff - b.durationDiff)
      .map(async ({
        track,
        title: trackTitle,
        artist: trackArtist,
        duration: trackDuration,
        matchConfidence,
        matchReason,
      }) => {
        const progressive = track.media?.transcodings?.find(
          (transcoding) => transcoding.url && transcoding.format?.protocol === 'progressive'
        );
        if (!progressive?.url || !isProxyableUrl(progressive.url)) {
          recordRejection(rejected, trackTitle, trackArtist, trackDuration, 'no_stream_url', title, artist, duration);
          return { candidate: null, failure: 'no_stream_url' };
        }
        const transcodeUrl = new URL(progressive.url);
        transcodeUrl.searchParams.set('client_id', clientId);
        const result = await fetchJson(transcodeUrl.toString(), { headers: { 'User-Agent': SOUNDCLOUD_USER_AGENT } }, 3000);
        if (result.diagnostic) {
          recordRejection(rejected, trackTitle, trackArtist, trackDuration, result.diagnostic, title, artist, duration);
          return { candidate: null, failure: result.diagnostic };
        }
        const payload = result.payload as { url?: string } | null;
        if (!payload?.url || !isProxyableUrl(payload.url)) {
          recordRejection(rejected, trackTitle, trackArtist, trackDuration, 'no_stream_url', title, artist, duration);
          return { candidate: null, failure: 'no_stream_url' };
        }
        if (matchReason.startsWith('duration_mismatch:')) durationWarnings.add(matchReason);
        return {
          candidate: candidate(
            payload.url,
            'soundcloud',
            'audio/mpeg',
            trackDuration,
            trackTitle,
            trackArtist,
            matchConfidence
          ),
          failure: '',
        };
      })
  );
  const candidates = streamResults.flatMap((result) => result.candidate ? [result.candidate] : []).slice(0, 3);
  const allFailures = [...failures, ...streamResults.map((result) => result.failure).filter(Boolean)];
  const countDiagnostic = candidateCountsDiagnostic(collection.length, allFailures);
  const topReject = topRejectDiagnostic(rejected);
  return {
    candidates,
    diagnostic: candidates.length
      ? `matched:${candidates.length}${durationWarnings.size ? `; ${[...durationWarnings][0]}` : ''}; ${countDiagnostic}${topReject ? `; ${topReject}` : ''}`
      : `${summarizeDiagnostic(allFailures, matched.length ? 'no_stream_url' : 'empty_results')}; ${countDiagnostic}${topReject ? `; ${topReject}` : ''}`,
  };
}

function parseVideoId(value: unknown): string {
  const text = String(value || '');
  return text.match(/(?:[?&]v=|\/)([\w-]{11})(?:[&#/?]|$)/)?.[1] ||
    (text.match(/^[\w-]{11}$/) ? text : '');
}

interface VideoSearchItem {
  videoId?: string;
  id?: string;
  url?: string;
  title?: string;
  author?: string;
  uploader?: string;
  uploaderName?: string;
  duration?: number | string;
  lengthSeconds?: number | string;
}

interface VideoFormat {
  url?: string;
  signatureCipher?: string;
  cipher?: string;
  mimeType?: string;
  type?: string;
  bitrate?: number;
}

interface YouTubeSearchItem extends VideoSearchItem {
  videoId: string;
}

interface YouTubeRenderer {
  videoId?: string;
  title?: { runs?: Array<{ text?: string }>; simpleText?: string };
  ownerText?: { runs?: Array<{ text?: string }> };
  shortBylineText?: { runs?: Array<{ text?: string }> };
  lengthText?: { simpleText?: string };
}

interface YouTubeInnertubeConfig {
  apiKey: string;
  clientVersion: string;
  visitorData: string;
}

let youtubeInnertubeConfigCache: {
  config: YouTubeInnertubeConfig;
  fetchedAt: number;
} | null = null;

async function getYouTubeInnertubeConfig(): Promise<{ config?: YouTubeInnertubeConfig; diagnostic?: string }> {
  if (youtubeInnertubeConfigCache && Date.now() - youtubeInnertubeConfigCache.fetchedAt < 60 * 60 * 1000) {
    return { config: youtubeInnertubeConfigCache.config };
  }

  try {
    const response = await fetchWithTimeout('https://www.youtube.com/', {
      headers: {
        Accept: 'text/html',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (!response.ok) return { diagnostic: `http_${response.status}` };
    const html = await response.text();
    const apiKey = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/)?.[1];
    if (!apiKey) return { diagnostic: 'missing_api_key' };

    let visitorData = html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/)?.[1] || '';
    if (!visitorData) {
      const visitorResponse = await fetchWithTimeout('https://www.youtube.com/sw.js_data', {
        headers: {
          Accept: '*/*',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        },
      });
      if (!visitorResponse.ok) return { diagnostic: `visitor_http_${visitorResponse.status}` };
      const visitorBody = await visitorResponse.text();
      try {
        const visitorPayload = JSON.parse(visitorBody.slice(visitorBody.indexOf('['))) as unknown[][];
        const visitorStrings = visitorPayload[0]?.[2];
        visitorData = Array.isArray(visitorStrings)
          ? visitorStrings.find((value): value is string => typeof value === 'string' && /^Cg[ts]/.test(value)) || ''
          : '';
      } catch {
        return { diagnostic: 'invalid_visitor_data' };
      }
    }
    if (!visitorData) return { diagnostic: 'missing_visitor_data' };

    const config = {
      apiKey,
      clientVersion: html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/)?.[1] || '2.20240726.00.00',
      visitorData,
    };
    youtubeInnertubeConfigCache = { config, fetchedAt: Date.now() };
    return { config };
  } catch (error) {
    return {
      diagnostic: error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network_error',
    };
  }
}

function collectYouTubeSearchItems(node: unknown, items: YouTubeSearchItem[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectYouTubeSearchItems(item, items);
    return;
  }

  const record = node as Record<string, unknown>;
  const renderer = record.videoRenderer as YouTubeRenderer | undefined;
  if (renderer && typeof renderer === 'object') {
    const videoId = renderer.videoId || '';
    const title = renderer.title?.runs?.map((run) => run.text || '').join('').trim() ||
      renderer.title?.simpleText || '';
    const artist = renderer.ownerText?.runs?.[0]?.text ||
      renderer.shortBylineText?.runs?.[0]?.text || '';
    const duration = parseDuration(renderer.lengthText?.simpleText);
    if (videoId && title && duration > 0) {
      items.push({ videoId, title, author: artist, duration });
    }
  }

  for (const value of Object.values(record)) {
    if (value && typeof value === 'object') collectYouTubeSearchItems(value, items);
  }
}

async function searchYouTubeInnertube(title: string, artist: string, duration: number): Promise<ProviderResult> {
  const cleanTitle = cleanText(title);
  const cleanArtist = cleanText(artist);
  const queries = [...new Set([`${cleanTitle} ${cleanArtist}`, `${cleanArtist} ${cleanTitle}`].filter(Boolean))];
  if (queries.length === 0) return { candidates: [], diagnostic: 'empty_query' };
  const innertubeConfigResult = await getYouTubeInnertubeConfig();
  if (!innertubeConfigResult.config) {
    return {
      candidates: [],
      diagnostic: `config_${innertubeConfigResult.diagnostic || 'missing_api_key'}`,
    };
  }
  const { apiKey, clientVersion } = innertubeConfigResult.config;
  const { visitorData } = innertubeConfigResult.config;

  let items: YouTubeSearchItem[] = [];
  let searchDiagnostic = 'empty_results';
  for (const query of queries) {
    const searchUrl = new URL('https://www.youtube.com/youtubei/v1/search');
    searchUrl.searchParams.set('prettyPrint', 'false');
    searchUrl.searchParams.set('key', apiKey);
    const searchResult = await fetchJson(
      searchUrl.toString(),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          'X-Goog-Api-Format-Version': '1',
          'X-Goog-Visitor-Id': visitorData,
          'X-Origin': 'https://www.youtube.com',
          'X-YouTube-Client-Name': '1',
          'X-YouTube-Client-Version': clientVersion,
          Referer: 'https://www.youtube.com/',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion,
              visitorData,
              hl: 'en',
              gl: 'US',
            },
          },
          query,
        }),
      }
    );
    if (searchResult.diagnostic) {
      searchDiagnostic = `search_${searchResult.diagnostic}`;
      continue;
    }

    const found: YouTubeSearchItem[] = [];
    collectYouTubeSearchItems(searchResult.payload, found);
    items = [...items, ...found];
    if (found.some((item) =>
      matchesTrack(item.title || '', item.author || '', parseDuration(item.duration), title, artist, duration).accepted
    )) break;
  }

  const matches = [...new Map(items
    .filter((item) =>
      !isCompilationContent(item.title || '', parseDuration(item.duration)) &&
      parseDuration(item.duration) <= MAX_SINGLE_DURATION_SEC &&
      matchesTrack(item.title || '', item.author || '', parseDuration(item.duration), title, artist, duration).accepted
    )
    .map((item) => [item.videoId, item])).values()];
  if (matches.length === 0) {
    const failures = items.map((item) =>
      matchesTrack(item.title || '', item.author || '', parseDuration(item.duration), title, artist, duration).reason
    );
    return {
      candidates: [],
      diagnostic: items.length
        ? `${summarizeDiagnostic(failures)}; checked ${items.length}`
        : searchDiagnostic,
    };
  }

  const playerClients = [
    {
      client: { clientName: 'WEB', clientVersion },
      clientId: '1',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    },
    {
      client: {
        clientName: 'VISIONOS',
        clientVersion: '0.1',
        osName: 'visionOS',
        osVersion: '1.3.21O771',
        deviceMake: 'Apple',
        deviceModel: 'RealityDevice14,1',
      },
      clientId: '101',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    },
    {
      client: {
        clientName: 'VISIONOS',
        clientVersion: '1.02',
        osName: 'visionOS',
        osVersion: '26.5.23O471',
        deviceMake: 'Apple',
        deviceModel: 'RealityDevice17,1',
      },
      clientId: '101',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    },
  ];
  const resolved = await Promise.all(matches.slice(0, 2).map(async (item) => {
    const clientAttempts = playerClients.map(async (playerClient) => {
      const playerUrl = new URL('https://www.youtube.com/youtubei/v1/player');
      playerUrl.searchParams.set('prettyPrint', 'false');
      playerUrl.searchParams.set('key', apiKey);
      const playerResult = await fetchJson(
        playerUrl.toString(),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'User-Agent': playerClient.userAgent,
            'Accept-Language': 'en-US,en;q=0.9',
            'X-Goog-Api-Format-Version': '1',
            'X-Goog-Visitor-Id': visitorData,
            'X-Origin': 'https://www.youtube.com',
            'X-YouTube-Client-Name': playerClient.clientId,
            'X-YouTube-Client-Version': playerClient.client.clientVersion,
            Referer: 'https://www.youtube.com/',
          },
          body: JSON.stringify({
            videoId: item.videoId,
            context: {
              client: { ...playerClient.client, visitorData, hl: 'en', gl: 'US' },
            },
            contentCheckOk: true,
            racyCheckOk: true,
          }),
        },
        3500,
        true
      );
      if (playerResult.diagnostic) {
        throw new Error(`player_${playerResult.diagnostic}`);
      }

      const payload = playerResult.payload as {
        videoDetails?: { title?: string; author?: string; lengthSeconds?: string };
        playabilityStatus?: { status?: string; reason?: string };
        streamingData?: { adaptiveFormats?: VideoFormat[]; formats?: VideoFormat[] };
      } | null;
      const actualTitle = payload?.videoDetails?.title || item.title || '';
      const actualArtist = payload?.videoDetails?.author || item.author || '';
      const actualDuration = parseDuration(payload?.videoDetails?.lengthSeconds || item.duration);
      const match = matchesTrack(actualTitle, actualArtist, actualDuration, title, artist, duration);
      if (!match.accepted) {
        throw new Error(match.reason);
      }

      const audioFormats = (payload?.streamingData?.adaptiveFormats || [])
        .filter((format) =>
          format.url &&
          String(format.mimeType || format.type || '').toLowerCase().startsWith('audio/') &&
          isProxyableUrl(format.url)
        )
        .slice(0, 2);
      const formats = audioFormats.length
        ? audioFormats
        : (payload?.streamingData?.formats || [])
          .filter((format) =>
            format.url &&
            /^(audio|video)\//i.test(String(format.mimeType || format.type || '')) &&
            isProxyableUrl(format.url)
          )
          .slice(0, 2);
      if (formats.length === 0) {
        const adaptiveCount = payload?.streamingData?.adaptiveFormats?.length || 0;
        const progressiveCount = payload?.streamingData?.formats?.length || 0;
        const cipheredCount = [
          ...(payload?.streamingData?.adaptiveFormats || []),
          ...(payload?.streamingData?.formats || []),
        ].filter((format) => Boolean(format.signatureCipher || format.cipher)).length;
        const status = payload?.playabilityStatus?.status || 'unknown';
        const reason = payload?.playabilityStatus?.reason?.slice(0, 80);
        throw new Error(`no_stream_url:${status}; adaptive=${adaptiveCount}; progressive=${progressiveCount}; ciphered=${cipheredCount}${reason ? `; ${reason}` : ''}`);
      }
      return formats.map((format) => candidate(
        format.url!,
        'youtube',
        String(format.mimeType || format.type || 'audio/mp4').split(';')[0],
        actualDuration,
        cleanText(actualTitle),
        cleanText(actualArtist),
        match.matchConfidence
      ));
    });
    try {
      const winner = await Promise.any(clientAttempts);
      return { candidates: winner, failure: '' };
    } catch (aggregate) {
      const reasons =
        aggregate instanceof AggregateError
          ? aggregate.errors.map((err) => (err instanceof Error ? err.message : String(err)))
          : ['no_stream_url'];
      return { candidates: [], failure: reasons[reasons.length - 1] || 'no_stream_url' };
    }
  }));
  const candidates = [...new Map(resolved.flatMap((result) => result.candidates).map((item) => [item.url, item])).values()].slice(0, 3);
  const failures = resolved.map((result) => result.failure).filter(Boolean);
  return {
    candidates,
    diagnostic: candidates.length
      ? `matched:${candidates.length}`
      : summarizeDiagnostic(failures, 'no_stream_url'),
  };
}

async function resolveVideoFromInstance(
  source: 'piped' | 'invidious',
  instance: string,
  videoId: string,
  searchItem: VideoSearchItem | undefined,
  title: string,
  artist: string,
  duration: number
): Promise<{ candidates: StreamCandidate[]; failures: string[] }> {
  const detailsUrl = source === 'piped'
    ? instanceUrl(instance, `/streams/${encodeURIComponent(videoId)}`)
    : instanceUrl(instance, `/api/v1/videos/${encodeURIComponent(videoId)}`);
  const result = await fetchJson(detailsUrl.toString());
  if (result.diagnostic) return { candidates: [], failures: [result.diagnostic] };

  const payload = result.payload as {
    title?: string;
    uploader?: string;
    uploaderName?: string;
    author?: string;
    duration?: number | string;
    lengthSeconds?: number | string;
    audioStreams?: VideoFormat[];
    adaptiveFormats?: VideoFormat[];
  } | null;
  if (!payload) return { candidates: [], failures: ['invalid_json'] };
  const actualTitle = payload.title || searchItem?.title || '';
  const actualArtist = payload.uploader || payload.uploaderName || payload.author ||
    searchItem?.uploader || searchItem?.uploaderName || searchItem?.author || '';
  const actualDuration = parseDuration(payload.duration || payload.lengthSeconds || searchItem?.duration);
  const targetTitle = title || actualTitle;
  const targetArtist = artist || actualArtist;
  const trackMatch = matchesTrack(actualTitle, actualArtist, actualDuration, targetTitle, targetArtist, duration, !actualDuration);
  if (!trackMatch.accepted) return { candidates: [], failures: [trackMatch.reason] };
  if (!actualDuration && (!duration || !hasStrongMusicSignal(actualTitle, actualArtist))) {
    return { candidates: [], failures: ['duration_unknown'] };
  }

  const formats = [
    ...(Array.isArray(payload.audioStreams) ? payload.audioStreams : []),
    ...(Array.isArray(payload.adaptiveFormats) ? payload.adaptiveFormats : []),
  ].filter((format) => format.url && String(format.mimeType || format.type || '').toLowerCase().startsWith('audio/'));
  const streamUrls = [...new Map(
    formats
      .filter((format) => isProxyableUrl(format.url || ''))
      .map((format) => [format.url, format] as const)
  ).values()].slice(0, 3);
  if (streamUrls.length === 0) return { candidates: [], failures: ['no_stream_url'] };

  return {
    candidates: streamUrls.map((format) => candidate(
      format.url!,
      source,
      String(format.mimeType || format.type || 'audio/mp4').split(';')[0],
      actualDuration || duration,
      cleanText(actualTitle),
      cleanText(actualArtist),
      Math.min(trackMatch.matchConfidence, hasStrongMusicSignal(actualTitle, actualArtist) ? 96 : 88)
    )),
    failures: [],
  };
}

async function searchVideoProvider(
  source: 'piped' | 'invidious',
  title: string,
  artist: string,
  duration: number,
  videoId = ''
): Promise<ProviderResult> {
  const instances = source === 'piped'
    ? getInstances('PIPED_INSTANCES', PIPED_FALLBACK_INSTANCES)
    : getInstances('INVIDIOUS_INSTANCES', INVIDIOUS_FALLBACK_INSTANCES);
  const query = `${cleanText(title)} ${cleanText(artist)}`.trim();
  const results = await Promise.all(instances.map(async (instance) => {
    let items: VideoSearchItem[] = [];
    if (videoId) {
      items = [{ videoId, title, author: artist }];
    } else {
      const searchUrl = source === 'piped'
        ? instanceUrl(instance, '/search')
        : instanceUrl(instance, '/api/v1/search');
      if (source === 'piped') {
        searchUrl.searchParams.set('q', query);
        searchUrl.searchParams.set('filter', 'videos');
      } else {
        searchUrl.searchParams.set('q', query);
        searchUrl.searchParams.set('type', 'video');
      }
      const searchResult = await fetchJson(searchUrl.toString());
      if (searchResult.diagnostic) return { candidates: [], failures: [searchResult.diagnostic] };
      const payload = searchResult.payload;
      const found = Array.isArray(payload)
        ? payload
        : (payload as { items?: unknown[] } | null)?.items;
      items = Array.isArray(found) ? found as VideoSearchItem[] : [];
      if (items.length === 0) return { candidates: [], failures: ['empty_results'] };
    }

    const resolvedItems = await Promise.all(items.slice(0, videoId ? 1 : 3).map(async (item) => {
      const itemTitle = item.title || '';
      const itemArtist = item.uploader || item.uploaderName || item.author || '';
      const itemDuration = parseDuration(item.duration || item.lengthSeconds);
      if (isCompilationContent(itemTitle, itemDuration)) {
        return { candidates: [], failures: [compilationDiagnostic(itemTitle, itemDuration)] };
      }
      if (itemDuration > MAX_SINGLE_DURATION_SEC) {
        return { candidates: [], failures: ['filtered_long_video'] };
      }
      const id = parseVideoId(item.videoId || item.id || item.url);
      if (!id) return { candidates: [], failures: ['no_stream_url'] };
      const candidateResult = await resolveVideoFromInstance(source, instance, id, item, title, artist, duration);
      return candidateResult;
    }));
    return {
      candidates: resolvedItems.flatMap((result) => result.candidates).slice(0, 3),
      failures: resolvedItems.flatMap((result) => result.failures),
    };
  }));
  const candidates = [...new Map(results.flatMap((result) => result.candidates).map((item) => [item.url, item])).values()].slice(0, 3);
  const failures = results.flatMap((result) => result.failures);
  const compilationFailure = [...failures].reverse().find((failure) => failure.startsWith('filtered_compilation:'));
  const lastHttpFailure = [...failures].reverse().find((failure) => /^http_\d+$/.test(failure));
  return {
    candidates,
    diagnostic: candidates.length
      ? `matched:${candidates.length}`
      : compilationFailure
        ? `${compilationFailure}${lastHttpFailure ? `; ${lastHttpFailure}` : ''}`
        : lastHttpFailure || summarizeDiagnostic(failures, 'empty_results'),
  };
}

async function searchJamendo(title: string, artist: string, duration: number): Promise<ProviderResult> {
  const clientId = (process.env.JAMENDO_CLIENT_ID || '').trim();
  if (!clientId) return { candidates: [], diagnostic: 'not_configured' };
  const url = new URL('https://api.jamendo.com/v3.0/tracks/');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '20');
  url.searchParams.set('namesearch', `${cleanText(title)} ${cleanText(artist)}`.trim());
  url.searchParams.set('audioformat', 'mp32');
  const result = await fetchJson(url.toString());
  if (result.diagnostic) return { candidates: [], diagnostic: result.diagnostic };
  const payload = result.payload as { results?: Array<{
    name?: string;
    artist_name?: string;
    duration?: number;
    audio?: string;
    audiodownload?: string;
  }> } | null;
  const tracks = Array.isArray(payload?.results) ? payload.results : [];
  if (tracks.length === 0) return { candidates: [], diagnostic: 'empty_results' };
  const failures: string[] = [];
  const candidates: StreamCandidate[] = [];
  for (const track of tracks) {
    const rawTitle = track.name || '';
    const rawArtist = track.artist_name || '';
    const trackDuration = parseDuration(track.duration);
    if (isCompilationContent(rawTitle, trackDuration)) {
      failures.push(compilationDiagnostic(rawTitle, trackDuration));
      continue;
    }
    const match = matchesTrack(rawTitle, rawArtist, trackDuration, title, artist, duration);
    if (!match.accepted) {
      failures.push(match.reason);
      continue;
    }
    const streamUrl = track.audio || track.audiodownload || '';
    if (!streamUrl || !isProxyableUrl(streamUrl)) {
      failures.push('no_stream_url');
      continue;
    }
    candidates.push(candidate(
      streamUrl,
      'jamendo',
      'audio/mpeg',
      trackDuration,
      cleanText(rawTitle),
      cleanText(rawArtist),
      match.matchConfidence
    ));
  }
  const unique = [...new Map(candidates.map((item) => [item.url, item])).values()].slice(0, 3);
  return {
    candidates: unique,
    diagnostic: unique.length ? `matched:${unique.length}` : summarizeDiagnostic(failures),
  };
}

async function searchExternalResolver(title: string, artist: string, duration: number): Promise<ProviderResult> {
  const configuredUrl = (process.env.STREAM_RESOLVER_URL || '').trim();
  if (!configuredUrl) return { candidates: [], diagnostic: 'not_configured' };

  let url: URL;
  try {
    url = new URL(configuredUrl);
    if (url.protocol !== 'https:' || url.username || url.password) {
      return { candidates: [], diagnostic: 'invalid_configuration' };
    }
  } catch {
    return { candidates: [], diagnostic: 'invalid_configuration' };
  }

  url.searchParams.set('title', title);
  url.searchParams.set('artist', artist);
  url.searchParams.set('duration', String(duration));
  const result = await fetchJson(url.toString(), { headers: { Accept: 'application/json' } }, 3500);
  if (result.diagnostic) return { candidates: [], diagnostic: result.diagnostic };

  const payload = result.payload as {
    title?: string;
    artist?: string;
    duration?: number | string;
    streamUrl?: string;
    url?: string;
    mimeType?: string;
    candidates?: Array<{
      title?: string;
      artist?: string;
      duration?: number | string;
      streamUrl?: string;
      url?: string;
      mimeType?: string;
    }>;
  } | null;
  const entries = Array.isArray(payload?.candidates) && payload.candidates.length > 0
    ? payload.candidates
    : payload && (payload.streamUrl || payload.url)
      ? [payload]
      : [];
  if (entries.length === 0) return { candidates: [], diagnostic: 'empty_results' };

  const failures: string[] = [];
  const candidates: StreamCandidate[] = [];
  for (const entry of entries) {
    const rawTitle = entry.title || '';
    const rawArtist = entry.artist || '';
    const trackDuration = parseDuration(entry.duration);
    if (isCompilationContent(rawTitle, trackDuration)) {
      failures.push(compilationDiagnostic(rawTitle, trackDuration));
      continue;
    }
    const match = matchesTrack(rawTitle, rawArtist, trackDuration, title, artist, duration);
    if (!match.accepted) {
      failures.push(match.reason);
      continue;
    }
    const streamUrl = (entry.streamUrl || entry.url || '').trim();
    if (!streamUrl || !isProxyableUrl(streamUrl)) {
      failures.push('no_stream_url');
      continue;
    }
    const mimeType = (entry.mimeType || 'audio/mpeg').toLowerCase();
    candidates.push(candidate(
      streamUrl,
      'external',
      mimeType.startsWith('audio/') ? mimeType : 'audio/mpeg',
      trackDuration,
      cleanText(rawTitle),
      cleanText(rawArtist),
      match.matchConfidence
    ));
  }
  const unique = [...new Map(candidates.map((item) => [item.url, item])).values()].slice(0, 3);
  return {
    candidates: unique,
    diagnostic: unique.length ? `matched:${unique.length}` : summarizeDiagnostic(failures),
  };
}

async function searchInternetArchive(title: string, artist: string, duration: number): Promise<ProviderResult> {
  const searchUrl = new URL('https://archive.org/advancedsearch.php');
  searchUrl.searchParams.set('q', `title:"${cleanText(title)}" AND mediatype:audio`);
  searchUrl.searchParams.set('fl[]', 'identifier,title,creator,mediatype');
  searchUrl.searchParams.set('rows', '10');
  searchUrl.searchParams.set('output', 'json');
  const searchResult = await fetchJson(searchUrl.toString());
  if (searchResult.diagnostic) return { candidates: [], diagnostic: searchResult.diagnostic };
  const searchPayload = searchResult.payload as {
    response?: { docs?: Array<{ identifier?: string; title?: string; creator?: string | string[] }> };
  } | null;
  const documents = searchPayload?.response?.docs || [];
  if (documents.length === 0) return { candidates: [], diagnostic: 'empty_results' };

  const results = await Promise.all(documents.slice(0, 8).map(async (document) => {
    if (!document.identifier) return { candidates: [], failures: ['no_stream_url'] };
    const metadataResult = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(document.identifier)}`);
    if (metadataResult.diagnostic) return { candidates: [], failures: [metadataResult.diagnostic] };
    const metadata = metadataResult.payload as {
      metadata?: { title?: string; creator?: string | string[]; runtime?: string | number };
      files?: Array<{ name?: string; format?: string; duration?: string | number }>;
    } | null;
    const trackTitle = metadata?.metadata?.title || document.title || '';
    const creator = metadata?.metadata?.creator || document.creator || '';
    const trackArtist = Array.isArray(creator) ? creator.join(', ') : creator;
    const audioFiles = (metadata?.files || []).filter((file) =>
      /\.(mp3|m4a|mp4|ogg|opus|flac|wav|aac)$/i.test(file.name || '') &&
      !/thumbnail|sample|preview/i.test(file.name || '')
    );
    if (audioFiles.length === 0) return { candidates: [], failures: ['no_stream_url'] };
    const failures: string[] = [];
    const candidates: StreamCandidate[] = [];
    for (const file of audioFiles) {
      const fileDuration = parseDuration(file.duration || metadata?.metadata?.runtime);
      const match = matchesTrack(trackTitle, trackArtist, fileDuration, title, artist, duration, !fileDuration);
      if (!match.accepted) {
        failures.push(match.reason);
        continue;
      }
      const encodedFile = (file.name || '').split('/').map(encodeURIComponent).join('/');
      const streamUrl = `https://archive.org/download/${encodeURIComponent(document.identifier!)}/${encodedFile}`;
      candidates.push(candidate(
        streamUrl,
        'internetarchive',
        'audio/mpeg',
        fileDuration || duration,
        cleanText(trackTitle),
        cleanText(trackArtist),
        Math.min(match.matchConfidence, hasStrongMusicSignal(trackTitle, trackArtist) ? 96 : 85)
      ));
      break;
    }
    return { candidates, failures };
  }));
  const candidates = [...new Map(results.flatMap((result) => result.candidates).map((item) => [item.url, item])).values()].slice(0, 3);
  const failures = results.flatMap((result) => result.failures);
  return {
    candidates,
    diagnostic: candidates.length ? `matched:${candidates.length}` : summarizeDiagnostic(failures),
  };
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

const INVITE_MAX_USES_DEFAULT = 150;
const inviteUsesMap = new Map<string, number>();

function getDefaultInviteMaxUses(): number {
  const raw = process.env.INVITE_MAX_USES || process.env.BETA_INVITE_MAX_USES || '';
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : INVITE_MAX_USES_DEFAULT;
}

function getConfiguredInviteCodes(): Map<string, number> {
  const codes = new Map<string, number>();
  const raw = (process.env.INVITE_CODES || '').trim();
  if (!raw) return codes;

  const defaultLimit = getDefaultInviteMaxUses();
  for (const entry of raw.split(',')) {
    const [rawCode, rawLimit] = entry.split(':').map((s) => s.trim());
    if (!rawCode) continue;
    const parsedLimit = Number.parseInt(rawLimit || '', 10);
    codes.set(rawCode, Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : defaultLimit);
  }
  return codes;
}

async function consumeInviteUse(code: string, maxUses: number): Promise<{ allowed: boolean; remainingUses: number }> {
  const kvUrl = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
  const kvToken = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();

  if (kvUrl && kvToken) {
    try {
      const key = encodeURIComponent(`invite_uses:${code}`);
      const res = await fetch(`${kvUrl}/incr/${key}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${kvToken}` },
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: number };
        const count = typeof json.result === 'number' ? json.result : Number(json.result || 0);
        if (Number.isFinite(count) && count > maxUses) {
          // Best-effort rollback so counter stays at maxUses
          void fetch(`${kvUrl}/decr/${key}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${kvToken}` },
          }).catch(() => {});
          return { allowed: false, remainingUses: 0 };
        }
        return { allowed: true, remainingUses: Math.max(0, maxUses - count) };
      }
    } catch {
      // Fall through to in-memory counter if KV is unreachable
    }
  }

  const used = inviteUsesMap.get(code) || 0;
  if (used >= maxUses) {
    return { allowed: false, remainingUses: 0 };
  }
  const nextUsed = used + 1;
  inviteUsesMap.set(code, nextUsed);
  return { allowed: true, remainingUses: Math.max(0, maxUses - nextUsed) };
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 16 * 1024) break;
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  applyCors(req, res);
  const url = new URL(req.url || '/', 'http://localhost');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (url.pathname === '/api/verify-invite') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { valid: false, error: 'Method not allowed' });
      return;
    }
    const body = await readJsonBody(req);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) {
      sendJson(res, 400, { valid: false, error: 'Invite code is required.' });
      return;
    }
    const configured = getConfiguredInviteCodes();
    const maxUses = configured.get(code);
    if (maxUses === undefined) {
      sendJson(res, 403, { valid: false, error: 'Invalid beta invite code.' });
      return;
    }
    const usage = await consumeInviteUse(code, maxUses);
    if (!usage.allowed) {
      sendJson(res, 403, { valid: false, error: 'This invite code has reached its max uses.' });
      return;
    }
    sendJson(res, 200, {
      valid: true,
      code,
      maxUses,
      remainingUses: usage.remainingUses,
    });
    return;
  }
  if (url.pathname === '/api/ping') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
      return;
    }
    const body = await readJsonBody(req);
    const anonId = typeof body.anon_id === 'string' ? body.anon_id.trim().slice(0, 80) : '';
    if (!anonId) {
      sendJson(res, 400, { ok: false, error: 'anon_id is required' });
      return;
    }
    const userId = typeof body.user_id === 'string' ? body.user_id.trim().slice(0, 80) : '';
    const platform = body.platform === 'android_apk' ? 'android_apk' : 'web';
    const versionCode =
      typeof body.versionCode === 'number' && Number.isFinite(body.versionCode)
        ? Math.floor(body.versionCode)
        : 0;
    const now = Date.now();
    const dayKey = new Date(now).toISOString().slice(0, 10);
    const DAU_TTL_SECONDS = 90 * 24 * 60 * 60;

    // Privacy-safe Redis persistence (no PII, no raw IPs, no secret logging).
    // Supports REDIS_URL (e.g. Vercel Redis integration) with Upstash/Vercel KV REST fallback.
    const redisUrl = (process.env.REDIS_URL || '').trim();
    const kvUrl = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
    const kvToken = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    const effectiveId = userId || anonId;
    let stored = false;

    if (redisUrl) {
      try {
        const redis = await getRedisClient();
        if (redis) {
          await redis.sAdd('metrics:all_anon', anonId);
          await redis.sAdd(`metrics:dau:${dayKey}`, effectiveId);
          await redis.expire(`metrics:dau:${dayKey}`, DAU_TTL_SECONDS);
          if (userId) {
            await redis.sAdd('metrics:all_users', userId);
            await redis.hSet('metrics:anon_to_user', anonId, userId);
          }
          stored = true;
        }
      } catch (err) {
        console.error(
          '[api/ping] REDIS_URL write failed:',
          err instanceof Error ? err.message : 'unknown error'
        );
      }
    } else if (kvUrl && kvToken) {
      try {
        const headers = { Authorization: `Bearer ${kvToken}` };
        const writes = [
          fetch(`${kvUrl}/sadd/metrics:all_anon/${encodeURIComponent(anonId)}`, { method: 'POST', headers }),
          fetch(`${kvUrl}/sadd/metrics:dau:${dayKey}/${encodeURIComponent(effectiveId)}`, { method: 'POST', headers }),
          fetch(`${kvUrl}/expire/metrics:dau:${dayKey}/${DAU_TTL_SECONDS}`, { method: 'POST', headers }),
        ];
        if (userId) {
          writes.push(
            fetch(`${kvUrl}/sadd/metrics:all_users/${encodeURIComponent(userId)}`, { method: 'POST', headers }),
            fetch(`${kvUrl}/hset/metrics:anon_to_user/${encodeURIComponent(anonId)}/${encodeURIComponent(userId)}`, { method: 'POST', headers })
          );
        }
        const results = await Promise.all(writes);
        const failed = results.find((r) => !r.ok);
        if (failed) {
          console.error(`[api/ping] KV REST write failed with HTTP ${failed.status}`);
        } else {
          stored = true;
        }
      } catch (err) {
        console.error(
          '[api/ping] KV REST write failed:',
          err instanceof Error ? err.message : 'unknown error'
        );
      }
    } else {
      console.warn('[api/ping] No Redis env var configured (REDIS_URL or KV_REST_API_URL/TOKEN)');
    }

    sendJson(res, 200, { ok: true, stored, platform, versionCode, linked: Boolean(userId) });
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
  const cacheKey = `${normalizeKey(title)}|${normalizeKey(artist)}|${Math.round(duration)}|${videoId}|${quality}`;
  const resolveCache = getResolveCache();
  const cached = resolveCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('Cache-Control', 'public, max-age=180, s-maxage=300');
    sendJson(res, 200, cached.payload);
    return;
  }

  const diagnostics: Record<string, string> = {};
  const jobs: Array<{ source: StreamSource; search: Promise<ProviderResult> }> = [];
  if (title || videoId) {
    jobs.push(
      { source: 'piped', search: searchVideoProvider('piped', title, artist, duration, videoId) },
      { source: 'invidious', search: searchVideoProvider('invidious', title, artist, duration, videoId) },
      ...(videoId ? [] : [{ source: 'youtube' as const, search: searchYouTubeInnertube(title, artist, duration) }])
    );
  }
  if (title) {
    jobs.push(
      { source: 'jiosaavn', search: searchJioSaavn(title, artist, duration, quality) },
      { source: 'soundcloud', search: searchSoundCloud(title, artist, duration) },
      { source: 'audius', search: searchAudius(title, artist, duration) },
      { source: 'jamendo', search: searchJamendo(title, artist, duration) },
      { source: 'external', search: searchExternalResolver(title, artist, duration) },
      { source: 'internetarchive', search: searchInternetArchive(title, artist, duration) }
    );
  }

  const sourceRank: Record<StreamSource, number> = {
    jiosaavn: 0,
    soundcloud: 1,
    audius: 2,
    piped: 3,
    invidious: 4,
    youtube: 3,
    external: 5,
    jamendo: 6,
    internetarchive: 7,
  };

  const isPlayableCandidate = (item: StreamCandidate): boolean =>
    item.duration >= MIN_FULL_STREAM_DURATION_SEC &&
    item.duration <= MAX_SINGLE_DURATION_SEC &&
    item.isPreview === false &&
    !isCompilationContent(item.title, item.duration);

  // Return as soon as a fast verified stream arrives (after a short grace window to pick a better peer)
  // rather than blocking playback on the slowest provider or dead mirrors.
  const collectedCandidates: StreamCandidate[] = [];
  await new Promise<void>((resolveRace) => {
    let remaining = jobs.length;
    let finished = false;
    let earlyTimer: ReturnType<typeof setTimeout> | null = null;
    let anyMatchTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = () => {
      if (finished) return;
      finished = true;
      if (earlyTimer) clearTimeout(earlyTimer);
      if (anyMatchTimer) clearTimeout(anyMatchTimer);
      resolveRace();
    };

    if (remaining === 0) {
      finish();
      return;
    }

    for (const { source, search } of jobs) {
      void search
        .catch((error): ProviderResult => ({
          candidates: [],
          diagnostic: error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'provider_error',
        }))
        .then((result) => {
          remaining -= 1;
          if (finished) return;

          diagnostics[source] = result.diagnostic;
          for (const item of result.candidates) {
            if (isCompilationContent(item.title, item.duration)) {
              diagnostics[item.source] = compilationDiagnostic(item.title, item.duration);
              continue;
            }
            if (isPlayableCandidate(item)) {
              collectedCandidates.push(item);
            }
          }

          if (remaining === 0) {
            finish();
            return;
          }

          const hasFastHighConfidence = collectedCandidates.some(
            (item) => (item.matchConfidence || 0) >= 85
          );
          if (hasFastHighConfidence && !earlyTimer) {
            earlyTimer = setTimeout(finish, EARLY_RESOLVE_GRACE_MS);
          } else if (collectedCandidates.length > 0 && !anyMatchTimer) {
            anyMatchTimer = setTimeout(finish, ANY_MATCH_GRACE_MS);
          }
        });
    }
  });

  const ordered = [...new Map(collectedCandidates.map((item) => [item.url, item])).values()]
    .sort((a, b) => (b.matchConfidence || 0) - (a.matchConfidence || 0) || sourceRank[a.source] - sourceRank[b.source])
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

  const responsePayload = {
    resolved: true,
    streamUrl: ordered[0].url,
    candidates: ordered,
    reason: null,
    diagnostics,
  };
  if (resolveCache.size >= RESOLVE_CACHE_MAX_ENTRIES) {
    const oldestKey = resolveCache.keys().next().value;
    if (oldestKey !== undefined) resolveCache.delete(oldestKey);
  }
  resolveCache.set(cacheKey, {
    payload: responsePayload,
    expiresAt: Date.now() + RESOLVE_CACHE_TTL_MS,
  });
  res.setHeader('Cache-Control', 'public, max-age=180, s-maxage=300');
  sendJson(res, 200, responsePayload);
}
