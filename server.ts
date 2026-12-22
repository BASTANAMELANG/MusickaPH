import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const IS_VERCEL = Boolean(process.env.VERCEL);

const PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
];

const INVIDIOUS_INSTANCES: string[] = [];

const AUDIUS_APP_NAME = 'MusickaWebPlayer';
const AUDIUS_HOSTS = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];

const MIN_FULL_STREAM_DURATION_SEC = 61;
const MAX_SINGLE_DURATION_SEC = 480;
const STREAM_CACHE_TTL_MS = 20 * 60 * 1000;
const RESOLVE_CACHE_TTL_MS = 12 * 60 * 1000;
const MAX_PROXY_ENTRIES = 600;
const MAX_RESOLVE_CACHE_ENTRIES = 300;
const MIRROR_COOLDOWN_MS = 5 * 60 * 1000;

interface RegisteredProxyStream {
  id: string;
  upstreamUrl: string;
  mimeType: string;
  userAgent?: string;
  kind?: 'direct' | 'hls_mp4';
  createdAt: number;
}

interface ResolvedStreamCandidate {
  url: string;
  directUrl?: string;
  source: 'jiosaavn' | 'soundcloud' | 'audius' | 'youtube' | 'jamendo' | 'external';
  mimeType: string;
  duration: number;
  title: string;
  artist: string;
  isPreview: false;
  verified206?: boolean;
  streamKind?: 'direct' | 'hls_mp4';
  matchConfidence?: number;
}

const NEGATIVE_CACHE_TTL_MS = 2 * 60 * 1000;
const MIRROR_TIMEOUT_MS = 2000;
const PROBE_TIMEOUT_MS = 2000;
const YOUTUBE_FALLBACK_BUDGET_MS = 4500;
const STRICT_DURATION_TOLERANCE_SEC = 10;
const RELAXED_DURATION_TOLERANCE_SEC = 35;

interface ResolveCacheEntry {
  candidates: ResolvedStreamCandidate[];
  fetchedAt: number;
  negative?: boolean;
}

interface SearchMatchCandidate {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
}

interface UpstreamAudioFormat {
  url: string;
  mimeType: string;
  bitrate: number;
  userAgent?: string;
  verified206?: boolean;
}

const MAX_HLS_BUFFER_CACHE_ENTRIES = 8;
const MAX_HLS_ASSEMBLY_BYTES = 16 * 1024 * 1024;
const proxyStreamRegistry = new Map<string, RegisteredProxyStream>();
const resolveResponseCache = new Map<string, ResolveCacheEntry>();
const assembledHlsCache = new Map<string, { buffer: Buffer; mimeType: string; createdAt: number }>();

const SOUNDCLOUD_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
let cachedSoundCloudClientId: string | null = null;
let soundCloudClientIdFetchedAt = 0;

let lastHealthyPipedHost: string | null = null;
let lastHealthyInvidiousHost: string | null = null;

// Circuit breaker for failing upstream mirrors so dead hosts do not burn timeout seconds per track
const deadHostCooldowns = new Map<string, number>();

function normalizeHostKey(hostOrUrl: string): string {
  try {
    return (hostOrUrl.includes('://') ? new URL(hostOrUrl).hostname : hostOrUrl).toLowerCase();
  } catch {
    return hostOrUrl.toLowerCase();
  }
}

function isHostCoolingDown(hostOrUrl: string): boolean {
  const key = normalizeHostKey(hostOrUrl);
  const until = deadHostCooldowns.get(key);
  if (!until) return false;
  if (Date.now() >= until) {
    deadHostCooldowns.delete(key);
    return false;
  }
  return true;
}

function markHostFailure(hostOrUrl: string, cooldownMs = MIRROR_COOLDOWN_MS): void {
  const key = normalizeHostKey(hostOrUrl);
  if (deadHostCooldowns.size > 200) {
    const oldestKey = deadHostCooldowns.keys().next().value;
    if (oldestKey) deadHostCooldowns.delete(oldestKey);
  }
  deadHostCooldowns.set(key, Date.now() + cooldownMs);
}

function markHostSuccess(hostOrUrl: string): void {
  deadHostCooldowns.delete(normalizeHostKey(hostOrUrl));
}

// Lightweight in-memory per-IP rate limiter
function createRateLimiter(maxRequests: number, windowMs = 60_000) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
    const existing = buckets.get(ip);
    if (!existing || now >= existing.resetAt) {
      if (buckets.size > 2000) {
        for (const [k, v] of buckets.entries()) {
          if (now >= v.resetAt) buckets.delete(k);
        }
      }
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: 'Too many requests, please retry shortly' });
      return;
    }
    existing.count += 1;
    next();
  };
}

function isPrivateIpAddress(ip: string): boolean {
  const cleaned = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (cleaned === '::1' || cleaned === '::' || cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) {
    return true;
  }
  const mappedV4 = cleaned.startsWith('::ffff:') ? cleaned.slice(7) : cleaned;
  const parts = mappedV4.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length === 4 && parts.every((n) => Number.isFinite(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
  }
  return false;
}

const dnsCheckCache = new Map<string, { ok: boolean; expiresAt: number }>();

async function assertDnsHostIsPublic(hostname: string): Promise<{ ok: boolean; reason?: string }> {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isPrivateOrDisallowedHost(lower)) {
    return { ok: false, reason: `private/disallowed host "${lower}"` };
  }
  if (net.isIP(lower)) {
    return isPrivateIpAddress(lower)
      ? { ok: false, reason: `private IP literal "${lower}"` }
      : { ok: true };
  }

  const cached = dnsCheckCache.get(lower);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.ok ? { ok: true } : { ok: false, reason: `DNS resolved "${lower}" to private IP` };
  }

  try {
    const records = await dns.lookup(lower, { all: true, verbatim: true });
    if (records.length === 0) {
      return { ok: false, reason: `DNS lookup returned no addresses for "${lower}"` };
    }
    const hasPrivate = records.some((rec) => isPrivateIpAddress(rec.address));
    if (dnsCheckCache.size > 500) {
      const oldestKey = dnsCheckCache.keys().next().value;
      if (oldestKey) dnsCheckCache.delete(oldestKey);
    }
    dnsCheckCache.set(lower, { ok: !hasPrivate, expiresAt: Date.now() + 2 * 60 * 1000 });
    if (hasPrivate) {
      return { ok: false, reason: `DNS resolved "${lower}" to private/loopback IP` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `DNS resolution failed for "${lower}": ${err instanceof Error ? err.message : String(err)}` };
  }
}

function pruneRegistry(): void {
  const now = Date.now();
  for (const [key, entry] of proxyStreamRegistry.entries()) {
    if (now - entry.createdAt > STREAM_CACHE_TTL_MS) {
      proxyStreamRegistry.delete(key);
    }
  }
  while (proxyStreamRegistry.size > MAX_PROXY_ENTRIES) {
    const oldestKey = proxyStreamRegistry.keys().next().value;
    if (!oldestKey) break;
    proxyStreamRegistry.delete(oldestKey);
  }
}

function pruneResolveCache(): void {
  const now = Date.now();
  for (const [key, entry] of resolveResponseCache.entries()) {
    if (now - entry.fetchedAt > RESOLVE_CACHE_TTL_MS) {
      resolveResponseCache.delete(key);
    }
  }
  while (resolveResponseCache.size > MAX_RESOLVE_CACHE_ENTRIES) {
    const oldestKey = resolveResponseCache.keys().next().value;
    if (!oldestKey) break;
    resolveResponseCache.delete(oldestKey);
  }
}

function isPrivateOrDisallowedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !lower ||
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '::1' ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd')
  ) {
    return true;
  }

  // Block IPv4 literals in loopback, link-local (metadata), and RFC1918 private ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }

  return false;
}

const TRUSTED_MEDIA_HOST_SUFFIXES = [
  '.saavncdn.com',
  '.jiosaavn.com',
  '.googlevideo.com',
  '.youtube.com',
  '.ytimg.com',
  '.audius.co',
  '.jamendo.com',
  '.mzstatic.com',
  '.dzcdn.net',
  '.soundcloud.cloud',
  '.soundcloud.com',
  '.sndcdn.com',
  '.piped.video',
  '.piped.yt',
  '.private.coffee',
  '.ducks.party',
  '.privacy.com.de',
  '.f5.si',
  '.perditum.com',
  '.artemislena.eu',
  '.tiekoetter.com',
  '.chocolatemoo53.com',
  '.fdn.fr',
  '.privacyredirect.com',
];

const INVIDIOUS_HOST_PATTERN = /^(?:[a-z0-9-]+\.)*invidious\.[a-z0-9-]+(?:\.[a-z0-9-]+)?$/i;

function configuredResolverHost(): string {
  try {
    const url = new URL(process.env.STREAM_RESOLVER_URL || '');
    return url.protocol === 'https:' && !url.username && !url.password ? url.hostname.toLowerCase() : '';
  } catch {
    return '';
  }
}

const dynamicAllowedMediaHosts = new Set<string>(
  [...PIPED_INSTANCES, ...INVIDIOUS_INSTANCES, ...AUDIUS_HOSTS, ...(configuredResolverHost() ? [`https://${configuredResolverHost()}`] : [])]
    .map((u) => {
      try {
        return new URL(u).hostname.toLowerCase();
      } catch {
        return '';
      }
    })
    .filter(Boolean)
);

function allowDynamicMediaHost(rawUrl: string): void {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' && !isPrivateOrDisallowedHost(parsed.hostname)) {
      if (dynamicAllowedMediaHosts.size < 250) {
        dynamicAllowedMediaHosts.add(parsed.hostname.toLowerCase());
      }
    }
  } catch {
    // Ignore malformed URL
  }
}

function isAllowlistedMediaHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (isPrivateOrDisallowedHost(lower)) return false;
  if (dynamicAllowedMediaHosts.has(lower)) return true;
  if (INVIDIOUS_HOST_PATTERN.test(lower)) return true;
  return TRUSTED_MEDIA_HOST_SUFFIXES.some(
    (suffix) => lower === suffix.slice(1) || lower.endsWith(suffix)
  );
}

function isSafeExternalMediaUrl(rawUrl: string): { ok: boolean; reason?: string; host?: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return { ok: false, reason: `disallowed protocol "${parsed.protocol}"`, host: parsed.hostname };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, reason: 'embedded credentials not allowed', host: parsed.hostname };
    }
    if (isPrivateOrDisallowedHost(parsed.hostname)) {
      return { ok: false, reason: `private/loopback/disallowed host "${parsed.hostname}"`, host: parsed.hostname };
    }
    return { ok: true, host: parsed.hostname };
  } catch {
    return { ok: false, reason: 'malformed URL' };
  }
}

function isSafeAllowlistedProxyUrl(rawUrl: string): { ok: boolean; reason?: string; host?: string } {
  const base = isSafeExternalMediaUrl(rawUrl);
  if (!base.ok || !base.host) return base;
  if (!isAllowlistedMediaHost(base.host)) {
    return { ok: false, reason: `host "${base.host}" is not in media allowlist`, host: base.host };
  }
  return { ok: true, host: base.host };
}

function pruneHlsCache(): void {
  const now = Date.now();
  for (const [key, entry] of assembledHlsCache.entries()) {
    if (now - entry.createdAt > STREAM_CACHE_TTL_MS) {
      assembledHlsCache.delete(key);
    }
  }
  while (assembledHlsCache.size > MAX_HLS_BUFFER_CACHE_ENTRIES) {
    const oldestKey = assembledHlsCache.keys().next().value;
    if (!oldestKey) break;
    assembledHlsCache.delete(oldestKey);
  }
}

function registerProxyStream(
  upstreamUrl: string,
  mimeType: string,
  userAgent?: string,
  kind: 'direct' | 'hls_mp4' = 'direct'
): string | null {
  const check = isSafeExternalMediaUrl(upstreamUrl);
  if (!check.ok) {
    console.log(`[stream-registry] REJECTED url (${check.reason}): ${upstreamUrl.slice(0, 140)}`);
    return null;
  }
  allowDynamicMediaHost(upstreamUrl);
  // On Vercel serverless functions, prefer stateless allowlisted /api/audio-proxy URLs for direct streams
  // so playback never 404s when /api/resolve-stream and proxy requests hit different instances.
  if (IS_VERCEL && kind === 'direct' && isSafeAllowlistedProxyUrl(upstreamUrl).ok) {
    return `/api/audio-proxy?url=${encodeURIComponent(upstreamUrl)}`;
  }
  pruneRegistry();

  // Reuse active ID if identical upstream URL is already registered
  const now = Date.now();
  for (const entry of proxyStreamRegistry.values()) {
    if (
      entry.upstreamUrl === upstreamUrl &&
      entry.userAgent === userAgent &&
      (entry.kind || 'direct') === kind &&
      now - entry.createdAt < STREAM_CACHE_TTL_MS / 2
    ) {
      return `/api/stream-proxy?id=${entry.id}`;
    }
  }

  const id = crypto.randomBytes(16).toString('hex');
  proxyStreamRegistry.set(id, {
    id,
    upstreamUrl,
    mimeType: mimeType || 'audio/mp4',
    userAgent,
    kind,
    createdAt: now,
  });
  return `/api/stream-proxy?id=${id}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 4500
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function orderMirrors(hosts: string[], preferred: string | null): string[] {
  if (!preferred || !hosts.includes(preferred)) return hosts;
  return [preferred, ...hosts.filter((h) => h !== preferred)];
}

async function fetchFirstHealthyFromMirrors<T>(
  hosts: string[],
  buildUrl: (host: string) => string,
  validate: (data: T) => boolean,
  onHealthyHost?: (host: string) => void,
  timeoutMs = 4000,
  batchSize = 5,
  label = 'mirror'
): Promise<{ host: string; data: T } | null> {
  const activeHosts = hosts.filter((h) => !isHostCoolingDown(h));
  const candidateHosts = activeHosts.length > 0 ? activeHosts : [];
  if (candidateHosts.length === 0) {
    console.log(`[resolve-stream][${label}] SKIP all ${hosts.length} mirrors cooling down`);
    return null;
  }

  for (let i = 0; i < candidateHosts.length; i += batchSize) {
    const batch = candidateHosts.slice(i, i + batchSize);
    try {
      const result = await Promise.any(
        batch.map(async (host) => {
          const targetUrl = buildUrl(host);
          try {
            const res = await fetchWithTimeout(
              targetUrl,
              {
                headers: {
                  Accept: 'application/json',
                  'User-Agent': 'MusickaStreamResolver/1.0',
                },
              },
              timeoutMs
            );
            if (!res.ok) {
              console.log(`[resolve-stream][${label}] FAIL ${host} -> HTTP ${res.status}`);
              if (res.status === 403 || res.status === 410 || res.status >= 500) {
                markHostFailure(host);
              }
              throw new Error(`HTTP ${res.status}`);
            }
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (!ct.includes('json')) {
              console.log(`[resolve-stream][${label}] FAIL ${host} -> HTTP ${res.status} non-JSON (${ct || 'unknown'})`);
              markHostFailure(host);
              throw new Error(`Non-JSON content-type: ${ct}`);
            }
            const json = (await res.json()) as T;
            if (!validate(json)) {
              console.log(`[resolve-stream][${label}] MISS ${host} -> HTTP ${res.status} (empty/invalid payload)`);
              throw new Error('Invalid mirror payload');
            }
            console.log(`[resolve-stream][${label}] OK ${host} -> HTTP ${res.status}`);
            markHostSuccess(host);
            onHealthyHost?.(host);
            return { host, data: json };
          } catch (err) {
            if (err instanceof Error && !err.message.startsWith('HTTP ') && !err.message.startsWith('Non-JSON') && err.message !== 'Invalid mirror payload') {
              markHostFailure(host);
              if (err.name === 'AbortError') {
                console.log(`[resolve-stream][${label}] TIMEOUT ${host} after ${timeoutMs}ms (cooldown 5m)`);
              } else {
                console.log(`[resolve-stream][${label}] SKIP ${host} -> ${err.name}: ${err.message} (cooldown 5m)`);
              }
            }
            throw err;
          }
        })
      );
      return result;
    } catch {
      // Try next batch
    }
  }
  return null;
}

const FORBIDDEN_SINGLE_RULES: Array<{ pattern: RegExp; allowIfQueryMatches: RegExp }> = [
  { pattern: /\bnon[\s-]*stop\b/i, allowIfQueryMatches: /\bnon[\s-]*stop\b/i },
  { pattern: /\bcompilation\b/i, allowIfQueryMatches: /\bcompilation\b/i },
  { pattern: /\bmegamix\b/i, allowIfQueryMatches: /\bmegamix\b/i },
  { pattern: /\bplaylist\b/i, allowIfQueryMatches: /\bplaylist\b/i },
  { pattern: /\bmedley\b/i, allowIfQueryMatches: /\bmedley\b/i },
  { pattern: /\bfull\s+album\b/i, allowIfQueryMatches: /\bfull\s+album\b/i },
  {
    pattern: /\b(\d+\s*(hr|hrs|hour|hours)|1\s*h\b|hour\s*loop)\b/i,
    allowIfQueryMatches: /\b(\d+\s*(hr|hrs|hour|hours)|hour)\b/i,
  },
  { pattern: /\bslowed\b/i, allowIfQueryMatches: /\bslowed\b/i },
  { pattern: /\breverb\b/i, allowIfQueryMatches: /\breverb\b/i },
  { pattern: /\bsped\s*up\b/i, allowIfQueryMatches: /\bsped\s*up\b/i },
  { pattern: /\b8d(\s+audio)?\b/i, allowIfQueryMatches: /\b8d\b/i },
  { pattern: /\bnightcore\b/i, allowIfQueryMatches: /\bnightcore\b/i },
  { pattern: /\bbass\s*boosted\b/i, allowIfQueryMatches: /\bbass\s*boosted\b/i },
  { pattern: /\bmashup\b/i, allowIfQueryMatches: /\bmashup\b/i },
  { pattern: /\bdj\s*(set|mix)\b/i, allowIfQueryMatches: /\b(dj|mix)\b/i },
  { pattern: /\bmix\b/i, allowIfQueryMatches: /\b(mix|remix|megamix)\b/i },
  {
    pattern: /\b(remix|bootleg|vip\s*mix|club\s*mix|lo-?fi\s*flip)\b/i,
    allowIfQueryMatches: /\b(remix|bootleg|mix)\b/i,
  },
  {
    pattern: /\b(podcast|episode|ep\.?\s*\d+|interview|reaction|tutorial|unboxing|vlog|teaser|trailer|shorts|#shorts|fancam|karaoke|instrumental\s*version|making\s*of|behind\s*the\s*scenes)\b/i,
    allowIfQueryMatches: /\b(podcast|interview|reaction|tutorial|karaoke|instrumental)\b/i,
  },
  {
    pattern: /\b(cover\s*by|guitar\s*cover|piano\s*cover|drum\s*cover|violin\s*cover|ukulele\s*cover)\b/i,
    allowIfQueryMatches: /\bcover\b/i,
  },
];

const BENIGN_TITLE_NOISE_WORDS = new Set([
  'official',
  'audio',
  'lyric',
  'lyrics',
  'video',
  'music',
  'visualizer',
  'hd',
  'hq',
  '4k',
  'mv',
  'topic',
  'vevo',
  'full',
  'version',
  'single',
  'explicit',
  'clean',
  'remastered',
  'remaster',
  'original',
  'by',
  'prod',
  'ft',
  'feat',
  'featuring',
]);

function stripDiacritics(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function cleanQueryPart(input: string): string {
  return stripDiacritics(input)
    .replace(/\((official|lyric|lyrics|audio|video|music\s*video|visualizer|explicit|clean|remaster(?:ed)?|feat\.?|ft\.?|featuring|with|prod\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s*\|\s*(official|lyric|lyrics|audio|video|music\s*video|visualizer|hd|hq|4k|mv).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function providerSearchQueries(title: string, artist: string): string[] {
  const cleanTitle = cleanQueryPart(title)
    .replace(/\s*(?:[-–—]\s*)?[\[(]?(?:radio|album|single|extended|original|remaster(?:ed)?)\s+(?:version|edit|mix)[\])]?\s*$/i, '')
    .replace(/\s+version\s*$/i, '')
    .trim();
  const cleanArtist = cleanQueryPart(artist);
  return [...new Set([`${cleanArtist} ${cleanTitle}`.trim(), `${cleanTitle} ${cleanArtist}`.trim(), cleanTitle].filter(Boolean))];
}

function normalizeKey(input: string): string {
  return cleanQueryPart(input)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const COMPILATION_CANDIDATE_TERMS = /\b(?:full\s+album|album|mix|mixtape|megamix|compilation|1[\s-]+hour|nonstop|dj\s*set|playlist)\b/i;

function isCompilationCandidate(title: string, duration: number): boolean {
  return duration > 600 || COMPILATION_CANDIDATE_TERMS.test(title);
}

function tokenizeWords(input: string): string[] {
  return cleanQueryPart(input)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 1);
}

function normalizeArtistName(artist: string): string {
  return stripDiacritics(artist)
    .replace(/\s*-\s*topic\s*$/i, '')
    .replace(/\bvevo\b/i, '')
    .replace(/\bofficial\b/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits multi-artist credits while preserving band names without spaced ampersands
 * (e.g., "Ben&Ben" stays intact, while "Artist A & Artist B" splits cleanly).
 */
function splitArtistTokens(artist: string): string[] {
  const cleaned = normalizeArtistName(artist);
  if (!cleaned) return [];
  const rawParts = cleaned
    .split(/\s*(?:,|;|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\band\b)\s*|\s+(?:&|x|×)\s+/i)
    .map((s) => s.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter((s) => s.length >= 2);
  return Array.from(new Set(rawParts));
}

function getArtistWordSets(artist: string): string[][] {
  const cleaned = normalizeArtistName(artist);
  if (!cleaned) return [];
  return cleaned
    .split(/\s*(?:,|;|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\band\b)\s*|\s+(?:&|x|×)\s+/i)
    .map((part) =>
      part
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 1)
    )
    .filter((arr) => arr.length > 0);
}

function parseEmbeddedArtistAndTitle(rawTitle: string): { embeddedArtist: string; embeddedTitle: string } | null {
  const stripped = stripDiacritics(rawTitle)
    .replace(/\((official|lyric|lyrics|audio|video|music\s*video|visualizer|explicit|clean|remaster(?:ed)?|feat\.?|ft\.?|featuring|with|prod\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s*\|\s*.*$/, '')
    .trim();
  const parts = stripped.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    const first = parts[0].trim();
    const rest = parts.slice(1).join(' - ').trim();
    if (first && rest) {
      return { embeddedArtist: first, embeddedTitle: rest };
    }
  }
  return null;
}

function isCleanFullLengthTrack(title: string, duration: number, query = ''): boolean {
  if (!title.trim()) return false;
  if (
    !Number.isFinite(duration) ||
    duration < MIN_FULL_STREAM_DURATION_SEC ||
    duration > MAX_SINGLE_DURATION_SEC
  ) {
    return false;
  }
  const lowerQuery = query.toLowerCase();
  for (const rule of FORBIDDEN_SINGLE_RULES) {
    if (rule.pattern.test(title) && !rule.allowIfQueryMatches.test(lowerQuery)) {
      return false;
    }
  }
  // Also reject acoustic/live/slowed/sped-up edits unless requested in the query
  const extraVariantRules: Array<{ pattern: RegExp; allow: RegExp }> = [
    { pattern: /\bslowed\b|\breverb\b|\bsped\s*up\b|\b8d\b/i, allow: /\b(slowed|reverb|sped|8d)\b/i },
    { pattern: /\bacoustic\b/i, allow: /\bacoustic\b/i },
    { pattern: /\blive\b(?!\s+(?:in|forever|while|free|fast))/i, allow: /\blive\b/i },
  ];
  for (const rule of extraVariantRules) {
    if (rule.pattern.test(title) && !rule.allow.test(lowerQuery)) {
      return false;
    }
  }
  return true;
}

interface TrackMatchEvaluation {
  accepted: boolean;
  artistMatched: boolean;
  titleMatched: boolean;
  exactArtist: boolean;
  exactTitle: boolean;
  durationOk: boolean;
  durationDiff: number;
  confidence: number;
  reason?: 'invalid_duration' | 'title_mismatch' | 'artist_mismatch' | 'duration_mismatch' | 'forbidden_variant';
}

function matchSingleArtistName(
  candidateArtistStr: string,
  targetPrimaryKey: string,
  targetArtistKeys: string[]
): { matched: boolean; exact: boolean } {
  if (!targetPrimaryKey && targetArtistKeys.length === 0) {
    return { matched: true, exact: false };
  }
  const normCand = normalizeArtistName(candidateArtistStr).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!normCand) return { matched: false, exact: false };

  const candTokens = splitArtistTokens(candidateArtistStr);
  const candWordSets = getArtistWordSets(candidateArtistStr);
  const allCandWords = new Set(candWordSets.flat());

  // 1. Exact primary artist match (strictest)
  if (targetPrimaryKey) {
    if (normCand === targetPrimaryKey || candTokens.includes(targetPrimaryKey)) {
      return { matched: true, exact: true };
    }
    // Allow YouTube/SoundCloud uploader naming like "NobitaOfficial", "NOBITA Music", or "Nobita PH"
    // ONLY when the primary artist matches a whole word boundary inside candidate artist
    const primaryWords = getArtistWordSets(targetPrimaryKey).flat();
    if (targetPrimaryKey.length >= 3 && primaryWords.length === 1 && allCandWords.has(primaryWords[0])) {
      return { matched: true, exact: true };
    }
    // Match multi-word exact phrase boundary (e.g. "silent sanctuary" in "silent sanctuary official")
    const candSpaceNorm = normalizeArtistName(candidateArtistStr).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const targetSpaceNorm = targetPrimaryKey.length >= 3
      ? stripDiacritics(targetPrimaryKey).toLowerCase().replace(/[^a-z0-9]/g, '')
      : '';
    if (targetSpaceNorm && candTokens.some((tok) => tok === targetSpaceNorm)) {
      return { matched: true, exact: true };
    }
    if (candSpaceNorm && candSpaceNorm.replace(/\s+/g, '') === targetPrimaryKey) {
      return { matched: true, exact: true };
    }
  }

  // 2. Reject if the target primary artist doesn't match — don't accept random featured-only overlaps
  //    unless it is one of the full exact artist tokens of a multi-artist track credit.
  if (targetArtistKeys.length > 1) {
    const matchedAllTokens = targetArtistKeys.filter((ta) => candTokens.includes(ta));
    if (matchedAllTokens.length >= 1 && targetPrimaryKey && candTokens.includes(targetPrimaryKey)) {
      return { matched: true, exact: true };
    }
  }

  return { matched: false, exact: false };
}

function matchStrictTitle(
  candTitleStr: string,
  targetTitle: string,
  targetArtist: string
): { matched: boolean; exact: boolean } {
  const normCand = normalizeKey(candTitleStr);
  const normTarget = normalizeKey(targetTitle);
  if (!normCand || !normTarget) return { matched: false, exact: false };

  if (normCand === normTarget) {
    return { matched: true, exact: true };
  }

  const targetWords = tokenizeWords(targetTitle);
  if (targetWords.length === 0) return { matched: false, exact: false };

  const candWords = tokenizeWords(candTitleStr);
  const artistWordSet = new Set(tokenizeWords(targetArtist));
  const targetWordSet = new Set(targetWords);

  // Every target word must appear as a whole word in the candidate title
  const candWordSet = new Set(candWords);
  const allTargetWordsPresent = targetWords.every((w) => candWordSet.has(w));
  if (!allTargetWordsPresent) {
    return { matched: false, exact: false };
  }

  // Reject extra non-noise, non-artist words so "Ikaw Lang Sa Habang Buhay" never matches "Ikaw Lang"
  const extraMeaningfulWords = candWords.filter(
    (w) => !targetWordSet.has(w) && !BENIGN_TITLE_NOISE_WORDS.has(w) && !artistWordSet.has(w)
  );
  if (extraMeaningfulWords.length > 0) {
    return { matched: false, exact: false };
  }

  return { matched: true, exact: false };
}

/**
 * Unified strict identity & duration verification used across JioSaavn, SoundCloud,
 * Audius, and YouTube.
 * - `structured: true` (JioSaavn, Audius): requires the artist field itself to match the primary artist.
 * - `structured: false` (SoundCloud, YouTube): allows `"Artist - Title"` parsing while still strictly
 *   requiring exact whole-token artist and title matching.
 */
function evaluateTrackMatch(
  candTitle: string,
  candArtist: string,
  candDuration: number,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number,
  options: { structured: boolean; maxDurationDiff?: number }
): TrackMatchEvaluation {
  const maxDurationDiff = options.maxDurationDiff ?? STRICT_DURATION_TOLERANCE_SEC;
  const durationDiff =
    targetDuration > 0 && candDuration > 0 ? Math.abs(candDuration - targetDuration) : 0;

  if (!isCleanFullLengthTrack(candTitle, candDuration, `${targetTitle} ${targetArtist}`)) {
    return {
      accepted: false,
      artistMatched: false,
      titleMatched: false,
      exactArtist: false,
      exactTitle: false,
      durationOk: false,
      durationDiff,
      confidence: 0,
      reason: 'forbidden_variant',
    };
  }

  const targetPrimaryTokens = splitArtistTokens(targetArtist);
  const targetPrimaryKey = targetPrimaryTokens[0] || normalizeArtistName(targetArtist).toLowerCase().replace(/[^a-z0-9]/g, '');

  // Check primary title match directly (and also parsed "Artist - Title" for unstructured uploads)
  const parsedSplit = !options.structured ? parseEmbeddedArtistAndTitle(candTitle) : null;

  let titleRes = matchStrictTitle(candTitle, targetTitle, targetArtist);
  let artistRes = matchSingleArtistName(candArtist, targetPrimaryKey, targetPrimaryTokens);
  let usedEmbeddedArtist = false;

  if (parsedSplit) {
    const splitTitleRes = matchStrictTitle(parsedSplit.embeddedTitle, targetTitle, targetArtist);
    const splitArtistRes = matchSingleArtistName(
      parsedSplit.embeddedArtist,
      targetPrimaryKey,
      targetPrimaryTokens
    );
    // Support reversed upload format "Title - Artist" too
    const revTitleRes = matchStrictTitle(parsedSplit.embeddedArtist, targetTitle, targetArtist);
    const revArtistRes = matchSingleArtistName(
      parsedSplit.embeddedTitle,
      targetPrimaryKey,
      targetPrimaryTokens
    );

    if (splitTitleRes.matched) {
      titleRes = splitTitleRes;
      if (!artistRes.matched && splitArtistRes.matched) {
        artistRes = splitArtistRes;
        usedEmbeddedArtist = true;
      }
    } else if (revTitleRes.matched && revArtistRes.matched) {
      titleRes = revTitleRes;
      artistRes = revArtistRes;
      usedEmbeddedArtist = true;
    }
  }

  // For multi-word primary artists (e.g. "Silent Sanctuary"), also accept exact multi-word phrase match in artist metadata
  if (!artistRes.matched && targetArtist.trim()) {
    const targetPhrase = tokenizeWords(normalizeArtistName(targetArtist)).join(' ');
    const candPhrase = tokenizeWords(normalizeArtistName(candArtist)).join(' ');
    if (
      targetPhrase.length >= 3 &&
      candPhrase &&
      (candPhrase === targetPhrase ||
        ` ${candPhrase} `.includes(` ${targetPhrase} `))
    ) {
      artistRes = { matched: true, exact: true };
    } else if (parsedSplit) {
      const embPhrase = tokenizeWords(normalizeArtistName(parsedSplit.embeddedArtist)).join(' ');
      if (
        targetPhrase.length >= 3 &&
        embPhrase &&
        (embPhrase === targetPhrase || ` ${embPhrase} `.includes(` ${targetPhrase} `))
      ) {
        artistRes = { matched: true, exact: true };
        usedEmbeddedArtist = true;
      }
    }
  }

  const durationOk =
    targetDuration <= 0 || candDuration <= 0 || durationDiff <= maxDurationDiff;

  let confidence = 0;
  if (titleRes.matched) confidence += titleRes.exact ? 42 : 36;
  if (artistRes.matched) confidence += usedEmbeddedArtist ? 44 : 48;
  if (targetDuration > 0 && candDuration > 0) {
    if (durationDiff <= 2) confidence += 10;
    else if (durationDiff <= 5) confidence += 8;
    else if (durationDiff <= 10) confidence += 6;
    else if (durationDiff <= 20) confidence += 3;
    else if (durationDiff <= 35) confidence += 1;
  } else {
    confidence += 4;
  }
  confidence = Math.min(100, confidence);

  if (!titleRes.matched) {
    return {
      accepted: false,
      artistMatched: artistRes.matched,
      titleMatched: false,
      exactArtist: artistRes.exact,
      exactTitle: false,
      durationOk,
      durationDiff,
      confidence,
      reason: 'title_mismatch',
    };
  }
  if (!artistRes.matched) {
    return {
      accepted: false,
      artistMatched: false,
      titleMatched: true,
      exactArtist: false,
      exactTitle: titleRes.exact,
      durationOk,
      durationDiff,
      confidence,
      reason: 'artist_mismatch',
    };
  }
  if (!durationOk) {
    return {
      accepted: false,
      artistMatched: true,
      titleMatched: true,
      exactArtist: artistRes.exact,
      exactTitle: titleRes.exact,
      durationOk: false,
      durationDiff,
      confidence,
      reason: 'duration_mismatch',
    };
  }

  return {
    accepted: true,
    artistMatched: true,
    titleMatched: true,
    exactArtist: artistRes.exact,
    exactTitle: titleRes.exact,
    durationOk: true,
    durationDiff,
    confidence,
  };
}

function isExactTitleAndArtistMatch(
  candTitle: string,
  candArtist: string,
  targetTitle: string,
  targetArtist: string,
  candDuration: number,
  targetDuration: number
): boolean {
  return evaluateTrackMatch(candTitle, candArtist, candDuration, targetTitle, targetArtist, targetDuration, {
    structured: true,
    maxDurationDiff: STRICT_DURATION_TOLERANCE_SEC,
  }).accepted;
}

function scoreMatchCandidate(
  cand: SearchMatchCandidate,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number
): number {
  const targetTitleKey = normalizeKey(targetTitle);
  const candTitleKey = normalizeKey(cand.title);
  const targetArtistKey = normalizeKey(targetArtist);
  const candArtistKey = normalizeKey(cand.artist);

  let score = 0;
  if (targetTitleKey && candTitleKey) {
    if (candTitleKey === targetTitleKey) score += 260;
    else if (candTitleKey.includes(targetTitleKey) || targetTitleKey.includes(candTitleKey)) {
      score += 150;
    }
  }
  if (targetArtistKey && candArtistKey) {
    if (candArtistKey === targetArtistKey) score += 140;
    else if (candArtistKey.includes(targetArtistKey) || targetArtistKey.includes(candArtistKey)) {
      score += 90;
    }
  }

  const targetWords = tokenizeWords(targetTitle);
  const haystack = `${cand.title} ${cand.artist}`.toLowerCase();
  if (targetWords.length > 0) {
    const matched = targetWords.filter((w) => haystack.includes(w)).length;
    score += Math.round((matched / targetWords.length) * 160);
  }

  if (/\b(official\s*audio|topic|vevo|lyric)\b/i.test(`${cand.title} ${cand.artist}`)) {
    score += 75;
  }

  if (targetDuration > 0) {
    const diff = Math.abs(cand.duration - targetDuration);
    if (diff <= 3) score += 360;
    else if (diff <= 10) score += 280 - diff * 6;
    else if (diff <= 25) score += 160 - diff * 3;
    else if (diff <= 45) score += 60 - diff;
    else score -= 120;
  }

  return score;
}

function extractYouTubeVideoId(urlOrId?: string): string | null {
  if (!urlOrId) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(urlOrId)) return urlOrId;
  const queryMatch = urlOrId.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (queryMatch) return queryMatch[1];
  const pathMatch = urlOrId.match(/(?:youtu\.be\/|\/vi\/|\/watch\/)([a-zA-Z0-9_-]{11})/);
  return pathMatch ? pathMatch[1] : null;
}

function scoreAudioFormat(mimeType = '', bitrate = 0): number {
  const lower = mimeType.toLowerCase();
  let score = 0;
  if (lower.includes('audio/mp4') || lower.includes('mp4a')) score += 1000;
  else if (lower.includes('audio/webm') || lower.includes('opus')) score += 700;
  else if (lower.startsWith('audio/')) score += 400;

  if (bitrate >= 96000 && bitrate <= 256000) score += 300;
  else if (bitrate >= 48000) score += 150;
  score += Math.min(200, Math.round(bitrate / 1000));
  return score;
}

function parseDurationTextToSeconds(text?: string): number {
  if (!text) return 0;
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

async function searchAudiusExact(
  title: string,
  artist: string,
  duration: number
): Promise<ResolvedStreamCandidate[]> {
  const cleanTitle = cleanQueryPart(title) || title;
  const cleanArtist = cleanQueryPart(artist) || artist;
  const query = `${cleanTitle} ${cleanArtist}`.trim();
  if (!query || !cleanArtist) return [];

  const activeHosts = AUDIUS_HOSTS.filter((h) => !isHostCoolingDown(h));
  if (activeHosts.length === 0) {
    console.log('[resolve-stream][audius] SKIP all mirrors cooling down');
    return [];
  }

  const params = new URLSearchParams({
    query,
    app_name: AUDIUS_APP_NAME,
    limit: '10',
  });

  try {
    return await Promise.any(
      activeHosts.map(async (host) => {
        try {
          const res = await fetchWithTimeout(
            `${host}/v1/tracks/search?${params.toString()}`,
            {},
            MIRROR_TIMEOUT_MS
          );
          if (!res.ok) {
            console.log(`[resolve-stream][audius] FAIL ${host} -> HTTP ${res.status}`);
            if (res.status === 403 || res.status >= 500) markHostFailure(host);
            throw new Error(`HTTP ${res.status}`);
          }
          markHostSuccess(host);
          const json = (await res.json()) as {
            data?: Array<{
              id?: string;
              title?: string;
              duration?: number;
              is_streamable?: boolean;
              user?: { name?: string; handle?: string };
            }>;
          };
          const items = json.data || [];
          const out: ResolvedStreamCandidate[] = [];
          for (const item of items) {
            if (!item.id || !item.title || item.is_streamable === false) continue;
            const candArtist = item.user?.name?.trim() || item.user?.handle || '';
            const candDur = typeof item.duration === 'number' ? item.duration : 0;
            if (
              !isExactTitleAndArtistMatch(
                item.title,
                candArtist,
                cleanTitle,
                cleanArtist,
                candDur,
                duration
              )
            ) {
              continue;
            }
            const directUrl = `${host}/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=${AUDIUS_APP_NAME}`;
            const proxiedUrl = registerProxyStream(directUrl, 'audio/mpeg');
            out.push({
              url: proxiedUrl || directUrl,
              directUrl,
              source: 'audius',
              mimeType: 'audio/mpeg',
              duration: candDur,
              title: item.title,
              artist: candArtist,
              isPreview: false,
              streamKind: 'direct',
            });
          }
          console.log(`[resolve-stream][audius] ${host} -> HTTP ${res.status}, raw=${items.length}, matched=${out.length}`);
          if (out.length === 0) throw new Error('No exact match');
          return out;
        } catch (err) {
          if (!(err instanceof Error) || (!err.message.startsWith('HTTP ') && err.message !== 'No exact match')) {
            markHostFailure(host);
            console.log(`[resolve-stream][audius] ERR ${host} -> ${err instanceof Error ? err.message : String(err)} (cooldown 5m)`);
          }
          throw err;
        }
      })
    );
  } catch {
    return [];
  }
}

async function getSoundCloudClientId(): Promise<string | null> {
  const now = Date.now();
  if (cachedSoundCloudClientId && now - soundCloudClientIdFetchedAt < 6 * 60 * 60 * 1000) {
    return cachedSoundCloudClientId;
  }

  try {
    const pageRes = await fetchWithTimeout(
      'https://soundcloud.com/discover',
      { headers: { 'User-Agent': SOUNDCLOUD_UA } },
      4500
    );
    if (!pageRes.ok) {
      console.log(`[resolve-stream][soundcloud] client_id page HTTP ${pageRes.status}`);
      return null;
    }
    const html = await pageRes.text();
    const scriptUrls = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map(
      (m) => m[1]
    );

    for (const scriptUrl of scriptUrls.reverse().slice(0, 6)) {
      try {
        const jsRes = await fetchWithTimeout(scriptUrl, { headers: { 'User-Agent': SOUNDCLOUD_UA } }, 4000);
        if (!jsRes.ok) continue;
        const js = await jsRes.text();
        const match = js.match(/client_id[:=]"([a-zA-Z0-9]{32})"/);
        if (match?.[1]) {
          cachedSoundCloudClientId = match[1];
          soundCloudClientIdFetchedAt = now;
          console.log('[resolve-stream][soundcloud] Extracted public client_id');
          return cachedSoundCloudClientId;
        }
      } catch {
        // Try next bundle
      }
    }
  } catch (err) {
    console.log(`[resolve-stream][soundcloud] client_id ERR -> ${err instanceof Error ? err.message : String(err)}`);
  }

  return null;
}

function matchesSoundCloudTrack(
  rawTitle: string,
  uploader: string,
  candDur: number,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number,
  maxDurationDiff = STRICT_DURATION_TOLERANCE_SEC
): TrackMatchEvaluation {
  // Also reject common acoustic/cover/edit variants unless explicitly asked
  const queryLower = `${targetTitle} ${targetArtist}`.toLowerCase();
  if (
    /\b(cover|acoustic\s+cover|edit|bootleg|flip|bass\s*edit|jersey\s*club|budots|mashup)\b/i.test(rawTitle) &&
    !/\b(cover|acoustic|edit|bootleg|flip|budots|mashup)\b/i.test(queryLower)
  ) {
    return {
      accepted: false,
      artistMatched: false,
      titleMatched: false,
      exactArtist: false,
      exactTitle: false,
      durationOk: false,
      durationDiff: targetDuration > 0 ? Math.abs(candDur - targetDuration) : 0,
      confidence: 0,
      reason: 'forbidden_variant',
    };
  }

  return evaluateTrackMatch(rawTitle, uploader, candDur, targetTitle, targetArtist, targetDuration, {
    structured: false,
    maxDurationDiff,
  });
}

async function searchSoundCloudFullStreams(
  title: string,
  artist: string,
  duration: number
): Promise<ResolvedStreamCandidate[]> {
  const cleanTitle = cleanQueryPart(title) || title;
  const cleanArtist = cleanQueryPart(artist) || artist;
  const queries = providerSearchQueries(cleanTitle, cleanArtist);
  if (queries.length === 0) return [];

  const clientId = await getSoundCloudClientId();
  if (!clientId) return [];
  const scHost = 'api-v2.soundcloud.com';
  if (isHostCoolingDown(scHost)) {
    console.log(`[resolve-stream][soundcloud] SKIP ${scHost} (cooldown active)`);
    return [];
  }

  try {
    type SoundCloudSearchItem = {
      id?: string | number;
      permalink_url?: string;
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
    };
    const responses = await Promise.all(queries.map(async (query) => {
      try {
        const searchUrl = `https://${scHost}/search/tracks?q=${encodeURIComponent(query)}&client_id=${encodeURIComponent(clientId)}&limit=30`;
        const res = await fetchWithTimeout(
          searchUrl,
          { headers: { 'User-Agent': SOUNDCLOUD_UA, Referer: 'https://soundcloud.com/' } },
          MIRROR_TIMEOUT_MS
        );
        if (!res.ok) {
          console.log(`[resolve-stream][soundcloud] search FAIL query="${query}" -> HTTP ${res.status}`);
          if (res.status === 401 || res.status === 403) cachedSoundCloudClientId = null;
          if (res.status >= 500) markHostFailure(scHost, MIRROR_COOLDOWN_MS);
          return [] as SoundCloudSearchItem[];
        }
        markHostSuccess(scHost);
        const json = (await res.json()) as { collection?: SoundCloudSearchItem[] };
        return Array.isArray(json.collection) ? json.collection : [];
      } catch (error) {
        console.log(`[resolve-stream][soundcloud] search ERR query="${query}" -> ${error instanceof Error ? error.message : String(error)}`);
        return [] as SoundCloudSearchItem[];
      }
    }));
    const itemsByKey = new Map<string, SoundCloudSearchItem>();
    for (const items of responses) {
      for (const item of items) {
        const key = item.id != null
          ? `id:${item.id}`
          : item.permalink_url ||
            `${normalizeKey(item.title || '')}:${normalizeKey(item.user?.username || '')}:${item.duration || 0}:${(item.media?.transcodings || []).map((transcoding) => transcoding.url || '').sort().join(',')}`;
        if (!itemsByKey.has(key)) itemsByKey.set(key, item);
      }
    }
    const rawItems = [...itemsByKey.values()];
    if (rawItems.length === 0) return [];
    const strictMatched: Array<{ rawTitle: string; uploader: string; candDur: number; transcodings: NonNullable<NonNullable<(typeof rawItems)[number]['media']>['transcodings']>; score: number; confidence: number }> = [];
    const relaxedMatched: typeof strictMatched = [];

    for (const item of rawItems) {
      const rawTitle = (item.title || '').trim();
      const uploader = (item.user?.username || '').trim();
      const candDur = Math.round((item.duration || 0) / 1000);
      if (isCompilationCandidate(rawTitle, candDur)) continue;
      if (!rawTitle || item.streamable === false || item.policy === 'SNIP' || item.policy === 'BLOCK') {
        continue;
      }
      const transcodings = item.media?.transcodings || [];
      if (transcodings.length === 0) continue;

      const strictEval = matchesSoundCloudTrack(
        rawTitle,
        uploader,
        candDur,
        cleanTitle,
        cleanArtist,
        duration,
        STRICT_DURATION_TOLERANCE_SEC
      );
      if (strictEval.accepted) {
        let score = scoreMatchCandidate(
          { videoId: rawTitle, title: rawTitle, artist: uploader, duration: candDur },
          cleanTitle,
          cleanArtist,
          duration
        );
        if (/\bofficial\s*audio\b/i.test(rawTitle)) score += 120;
        strictMatched.push({ rawTitle, uploader, candDur, transcodings, score, confidence: strictEval.confidence });
        continue;
      }

      if (strictEval.reason === 'duration_mismatch' && strictEval.artistMatched && strictEval.titleMatched) {
        const relaxedEval = matchesSoundCloudTrack(
          rawTitle,
          uploader,
          candDur,
          cleanTitle,
          cleanArtist,
          duration,
          RELAXED_DURATION_TOLERANCE_SEC
        );
        if (relaxedEval.accepted) {
          const score = scoreMatchCandidate(
            { videoId: rawTitle, title: rawTitle, artist: uploader, duration: candDur },
            cleanTitle,
            cleanArtist,
            duration
          );
          relaxedMatched.push({ rawTitle, uploader, candDur, transcodings, score, confidence: relaxedEval.confidence });
        }
      }
    }

    strictMatched.sort((a, b) => b.score - a.score);
    relaxedMatched.sort((a, b) => b.score - a.score);
    const matched = strictMatched.length > 0 ? strictMatched : relaxedMatched;

    console.log(
      `[resolve-stream][soundcloud] search OK -> unique=${rawItems.length}, strict=${strictMatched.length}, relaxed=${relaxedMatched.length}`
    );
    if (matched.length === 0) return [];

    const results: ResolvedStreamCandidate[] = [];
    for (const candidate of matched.slice(0, 5)) {
      const candConfidence = computeMatchConfidence(
        candidate.rawTitle,
        candidate.uploader,
        candidate.candDur,
        cleanTitle,
        cleanArtist,
        duration
      );
      const progressive = candidate.transcodings.find(
        (tr) => tr.url && tr.format?.protocol === 'progressive'
      );
      const hlsAac = candidate.transcodings.find(
        (tr) =>
          tr.url &&
          tr.format?.protocol === 'hls' &&
          (tr.preset === 'aac_96k' ||
            tr.preset === 'aac_160k' ||
            (tr.format?.mime_type || '').toLowerCase().includes('audio/mp4'))
      );

      if (progressive?.url) {
        try {
          const trRes = await fetchWithTimeout(
            `${progressive.url}?client_id=${encodeURIComponent(clientId)}`,
            { headers: { 'User-Agent': SOUNDCLOUD_UA } },
            MIRROR_TIMEOUT_MS
          );
          if (trRes.ok) {
            const trJson = (await trRes.json()) as { url?: string };
            if (trJson.url && isSafeExternalMediaUrl(trJson.url).ok) {
              const proxyUrl = registerProxyStream(trJson.url, 'audio/mpeg', SOUNDCLOUD_UA, 'direct');
              if (proxyUrl) {
                console.log(
                  `[resolve-stream][soundcloud] RESOLVED progressive MP3 "${candidate.rawTitle}" (${candidate.candDur}s, conf=${candConfidence})`
                );
                results.push({
                  url: proxyUrl,
                  directUrl: trJson.url,
                  source: 'soundcloud',
                  mimeType: 'audio/mpeg',
                  duration: candidate.candDur,
                  title: candidate.rawTitle,
                  artist: candidate.uploader,
                  isPreview: false,
                  streamKind: 'direct',
                  matchConfidence: candConfidence,
                });
                continue;
              }
            }
          } else {
            console.log(`[resolve-stream][soundcloud] progressive transcoding FAIL -> HTTP ${trRes.status}`);
          }
        } catch (err) {
          console.log(`[resolve-stream][soundcloud] progressive transcoding ERR -> ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (hlsAac?.url) {
        try {
          const trRes = await fetchWithTimeout(
            `${hlsAac.url}?client_id=${encodeURIComponent(clientId)}`,
            { headers: { 'User-Agent': SOUNDCLOUD_UA } },
            MIRROR_TIMEOUT_MS
          );
          if (trRes.ok) {
            const trJson = (await trRes.json()) as { url?: string };
            if (trJson.url && isSafeExternalMediaUrl(trJson.url).ok) {
              const proxyUrl = registerProxyStream(trJson.url, 'audio/mp4', SOUNDCLOUD_UA, 'hls_mp4');
              if (proxyUrl) {
                console.log(
                  `[resolve-stream][soundcloud] RESOLVED hls_mp4 "${candidate.rawTitle}" (${candidate.candDur}s, conf=${candConfidence})`
                );
                results.push({
                  url: proxyUrl,
                  source: 'soundcloud',
                  mimeType: 'audio/mp4',
                  duration: candidate.candDur,
                  title: candidate.rawTitle,
                  artist: candidate.uploader,
                  isPreview: false,
                  streamKind: 'hls_mp4',
                  matchConfidence: candConfidence,
                });
              }
            }
          } else {
            console.log(`[resolve-stream][soundcloud] hls transcoding FAIL -> HTTP ${trRes.status}`);
          }
        } catch (err) {
          console.log(`[resolve-stream][soundcloud] hls transcoding ERR -> ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    return results;
  } catch (err) {
    markHostFailure(scHost, MIRROR_COOLDOWN_MS);
    console.log(`[resolve-stream][soundcloud] ERR -> ${err instanceof Error ? err.message : String(err)} (cooldown 5m)`);
    return [];
  }
}

async function assembleHlsMp4Buffer(entry: RegisteredProxyStream): Promise<{ buffer: Buffer; mimeType: string }> {
  pruneHlsCache();
  const cached = assembledHlsCache.get(entry.id);
  if (cached && Date.now() - cached.createdAt < STREAM_CACHE_TTL_MS) {
    return { buffer: cached.buffer, mimeType: cached.mimeType };
  }

  const startedAt = Date.now();
  const m3u8Res = await fetchSafeExternalMedia(
    entry.upstreamUrl,
    { headers: { 'User-Agent': entry.userAgent || SOUNDCLOUD_UA, Accept: '*/*' } },
    8000,
    3,
    { enforceAllowlist: true, logTag: 'hls-playlist' }
  );
  if (!m3u8Res.ok) {
    throw new Error(`HLS playlist HTTP ${m3u8Res.status}`);
  }
  const m3u8Text = await m3u8Res.text();
  const mapMatch = m3u8Text.match(/#EXT-X-MAP:URI="([^"]+)"/);
  const segLines = m3u8Text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  if (!mapMatch?.[1] || segLines.length === 0) {
    throw new Error('HLS playlist missing init segment or media segments');
  }

  const absoluteUrls = [mapMatch[1], ...segLines]
    .map((u) => new URL(u, entry.upstreamUrl).toString())
    .slice(0, 60);

  for (const segUrl of absoluteUrls) {
    const check = isSafeAllowlistedProxyUrl(segUrl);
    if (!check.ok) {
      console.log(`[stream-proxy][hls_mp4] REJECTED segment (${check.reason}): ${segUrl.slice(0, 120)}`);
      throw new Error(`Blocked HLS segment URL: ${check.reason}`);
    }
  }

  let totalBytes = 0;
  const chunks: Buffer[] = await Promise.all(
    absoluteUrls.map(async (segUrl) => {
      const segRes = await fetchSafeExternalMedia(
        segUrl,
        { headers: { 'User-Agent': entry.userAgent || SOUNDCLOUD_UA, Accept: '*/*' } },
        10000,
        2,
        { enforceAllowlist: true, logTag: 'hls-seg' }
      );
      if (!segRes.ok) {
        throw new Error(`HLS segment HTTP ${segRes.status}`);
      }
      const arr = Buffer.from(await segRes.arrayBuffer());
      totalBytes += arr.length;
      if (totalBytes > MAX_HLS_ASSEMBLY_BYTES) {
        throw new Error('HLS stream exceeds maximum allowed size');
      }
      return arr;
    })
  );

  const buffer = Buffer.concat(chunks);
  console.log(
    `[stream-proxy][hls_mp4] ASSEMBLED id=${entry.id.slice(0, 8)} segments=${chunks.length - 1} bytes=${buffer.length} time=${Date.now() - startedAt}ms`
  );
  assembledHlsCache.set(entry.id, { buffer, mimeType: 'audio/mp4', createdAt: Date.now() });
  return { buffer, mimeType: 'audio/mp4' };
}

async function searchDeezerDiagnostic(title: string, artist: string): Promise<void> {
  const q = `${cleanQueryPart(title) || title} ${cleanQueryPart(artist) || artist}`.trim();
  if (!q) return;
  try {
    const res = await fetchWithTimeout(
      `https://api.deezer.com/search?limit=3&q=${encodeURIComponent(q)}`,
      { headers: { Accept: 'application/json' } },
      3500
    );
    if (!res.ok) {
      console.log(`[resolve-stream][deezer] FAIL -> HTTP ${res.status}`);
      return;
    }
    const json = (await res.json()) as {
      data?: Array<{ title?: string; duration?: number; artist?: { name?: string }; preview?: string }>;
    };
    const first = json.data?.[0];
    if (first) {
      console.log(
        `[resolve-stream][deezer] HTTP ${res.status} found="${first.title} - ${first.artist?.name}" (${first.duration}s) [note: public API only offers 30s preview]`
      );
    } else {
      console.log(`[resolve-stream][deezer] HTTP ${res.status} no matches for "${q}"`);
    }
  } catch (err) {
    console.log(`[resolve-stream][deezer] ERR -> ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function extractCobaltAudioFormats(videoId: string): Promise<UpstreamAudioFormat[]> {
  const configuredUrl = (process.env.COBALT_API_URL || '').trim();
  const cobaltKey = (process.env.COBALT_API_KEY || '').trim();
  // Public api.cobalt.tools now requires JWT authentication (error.api.auth.jwt.missing).
  // Only call Cobalt when a custom self-hosted URL or API key is explicitly configured.
  if (!configuredUrl && !cobaltKey) {
    return [];
  }
  const cobaltEndpoint = configuredUrl || 'https://api.cobalt.tools/';
  if (isHostCoolingDown(cobaltEndpoint)) {
    return [];
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (cobaltKey) {
    headers.Authorization = `Api-Key ${cobaltKey}`;
  }

  try {
    const res = await fetchWithTimeout(
      cobaltEndpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: `https://www.youtube.com/watch?v=${videoId}`,
          downloadMode: 'audio',
          audioFormat: 'mp3',
        }),
      },
      MIRROR_TIMEOUT_MS
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      markHostFailure(cobaltEndpoint, MIRROR_COOLDOWN_MS);
      console.log(`[resolve-stream][cobalt] FAIL ${cobaltEndpoint} -> HTTP ${res.status} ${errText.slice(0, 120)}`);
      return [];
    }
    const json = (await res.json()) as { status?: string; url?: string };
    if ((json.status === 'tunnel' || json.status === 'redirect' || json.status === 'stream') && json.url) {
      const check = isSafeExternalMediaUrl(json.url);
      if (!check.ok) {
        console.log(`[resolve-stream][cobalt] REJECTED url (${check.reason})`);
        return [];
      }
      markHostSuccess(cobaltEndpoint);
      console.log(`[resolve-stream][cobalt] OK ${cobaltEndpoint} -> status=${json.status}`);
      return [{ url: json.url, mimeType: 'audio/mpeg', bitrate: 192000 }];
    }
    console.log(`[resolve-stream][cobalt] MISS ${cobaltEndpoint} -> status=${json.status || 'unknown'}`);
    return [];
  } catch (err) {
    markHostFailure(cobaltEndpoint, MIRROR_COOLDOWN_MS);
    console.log(`[resolve-stream][cobalt] ERR ${cobaltEndpoint} -> ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

interface SaavnSongItem {
  id?: string | number;
  name?: string;
  title?: string;
  duration?: number | string;
  primaryArtists?: string;
  artists?: {
    primary?: Array<{ name?: string }>;
  };
  downloadUrl?: Array<{
    quality?: string;
    link?: string;
    url?: string;
  }>;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function computeMatchConfidence(
  candTitle: string,
  candArtist: string,
  candDuration: number,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number,
  structured = false
): number {
  return evaluateTrackMatch(
    candTitle,
    candArtist,
    candDuration,
    targetTitle,
    targetArtist,
    targetDuration,
    { structured, maxDurationDiff: RELAXED_DURATION_TOLERANCE_SEC }
  ).confidence;
}

function matchesSongIdentityForFullStream(
  candTitle: string,
  candArtist: string,
  candDuration: number,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number,
  maxDurationDiff = STRICT_DURATION_TOLERANCE_SEC
): TrackMatchEvaluation {
  // JioSaavn provides structured song title + primary artist fields:
  // strictly enforce artist + title + ±10s duration match so wrong-artist OPM
  // tracks (e.g. a different song named "Ikaw Lang") are immediately rejected.
  return evaluateTrackMatch(
    candTitle,
    candArtist,
    candDuration,
    targetTitle,
    targetArtist,
    targetDuration,
    { structured: true, maxDurationDiff }
  );
}

async function searchJioSaavnFullStreams(
  title: string,
  artist: string,
  duration: number,
  quality: 'high' | 'saver' = 'high'
): Promise<ResolvedStreamCandidate[]> {
  const cleanTitle = cleanQueryPart(title) || title;
  const cleanArtist = cleanQueryPart(artist) || artist;
  const queries = providerSearchQueries(cleanTitle, cleanArtist);
  if (queries.length === 0) return [];
  const endpoints = [
    'https://jiosavan-api-with-playlist.vercel.app/api/search/songs',
    'https://saavn.sumit.co/api/search/songs',
  ];

  const fetchSaavnMirror = async (url: string, timeoutMs: number, nonFatal = false): Promise<SaavnSongItem[]> => {
    const host = new URL(url).hostname;
    if (isHostCoolingDown(host)) {
      console.log(`[resolve-stream][jiosaavn] SKIP ${host} (cooldown active)`);
      return [];
    }
    try {
      const res = await fetchWithTimeout(
        url,
        { headers: { Accept: 'application/json', 'User-Agent': 'MusickaStreamResolver/1.0' } },
        timeoutMs
      );
      if (!res.ok) {
        markHostFailure(host, MIRROR_COOLDOWN_MS);
        console.log(
          `[resolve-stream][jiosaavn] ${nonFatal ? 'FALLBACK FAIL (non-fatal)' : 'FAIL'} ${host} -> HTTP ${res.status} (cooldown 5m)`
        );
        return [];
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) {
        markHostFailure(host, MIRROR_COOLDOWN_MS);
        console.log(
          `[resolve-stream][jiosaavn] ${nonFatal ? 'FALLBACK FAIL (non-fatal)' : 'FAIL'} ${host} -> non-JSON (${ct || 'unknown'}) (cooldown 5m)`
        );
        return [];
      }
      markHostSuccess(host);
      const json = (await res.json()) as { data?: { results?: SaavnSongItem[] } };
      const results = Array.isArray(json.data?.results) ? json.data.results : [];
      console.log(`[resolve-stream][jiosaavn] OK ${host} -> HTTP ${res.status}, raw=${results.length}`);
      return results;
    } catch (err) {
      markHostFailure(host, MIRROR_COOLDOWN_MS);
      console.log(
        `[resolve-stream][jiosaavn] ${nonFatal ? 'FALLBACK ERR (non-fatal)' : 'ERR'} ${host} -> ${err instanceof Error ? err.message : String(err)} (cooldown 5m)`
      );
      return [];
    }
  };

  const collectRankedMatches = (lists: SaavnSongItem[][]) => {
    const strictOut: Array<{
      title: string;
      artist: string;
      duration: number;
      score: number;
      urls: string[];
    }> = [];
    const relaxedOut: typeof strictOut = [];

    const uniqueItems = new Map<string, SaavnSongItem>();
    for (const list of lists) {
      for (const item of list) {
        const key = item.id != null
          ? `id:${item.id}`
          : [
              normalizeKey(item.name || item.title || ''),
              normalizeKey(item.primaryArtists || item.artists?.primary?.map((a) => a.name || '').join(', ') || ''),
              item.duration || 0,
              (item.downloadUrl || []).map((download) => download.url || download.link || '').sort().join(','),
            ].join(':');
        if (!uniqueItems.has(key)) uniqueItems.set(key, item);
      }
    }

    for (const item of uniqueItems.values()) {
        const rawName = decodeHtmlEntities(item.name || item.title || '').trim();
        const rawArtist = decodeHtmlEntities(
          item.primaryArtists ||
            item.artists?.primary?.map((a) => a.name || '').filter(Boolean).join(', ') ||
            ''
        ).trim();
        const dur =
          typeof item.duration === 'number'
            ? item.duration
            : Number.parseInt(String(item.duration || '0'), 10);

        if (isCompilationCandidate(rawName, dur)) continue;
        if (!rawName || dur < MIN_FULL_STREAM_DURATION_SEC || !Array.isArray(item.downloadUrl) || item.downloadUrl.length === 0) {
          continue;
        }
        const strictEval = matchesSongIdentityForFullStream(
          rawName,
          rawArtist,
          dur,
          cleanTitle,
          cleanArtist,
          duration,
          STRICT_DURATION_TOLERANCE_SEC
        );
        const isRelaxedMatch =
          !strictEval.accepted &&
          strictEval.reason === 'duration_mismatch' &&
          strictEval.titleMatched &&
          strictEval.artistMatched &&
          matchesSongIdentityForFullStream(
            rawName,
            rawArtist,
            dur,
            cleanTitle,
            cleanArtist,
            duration,
            RELAXED_DURATION_TOLERANCE_SEC
          ).accepted;

        if (!strictEval.accepted && !isRelaxedMatch) {
          if (strictEval.titleMatched && !strictEval.artistMatched) {
            console.log(
              `[resolve-stream][jiosaavn] REJECT wrong-artist "${rawName}" by "${rawArtist}" (${dur}s) for "${cleanTitle} - ${cleanArtist}"`
            );
          } else if (strictEval.titleMatched && strictEval.artistMatched && !strictEval.durationOk) {
            console.log(
              `[resolve-stream][jiosaavn] REJECT duration mismatch "${rawName}" by "${rawArtist}" (${dur}s vs ${duration}s, diff=${strictEval.durationDiff}s)`
            );
          }
          continue;
        }

        const orderedDownloads = [...item.downloadUrl]
          .map((dl) => {
            const qualityVal = Number.parseInt(String(dl.quality || '0').replace(/\D/g, ''), 10) || 0;
            return { qualityVal, url: (dl.url || dl.link || '').trim() };
          })
          .filter((dl) => Boolean(dl.url) && isSafeExternalMediaUrl(dl.url).ok)
          .sort((a, b) =>
            quality === 'saver'
              ? Math.abs(a.qualityVal - 96) - Math.abs(b.qualityVal - 96)
              : b.qualityVal - a.qualityVal
          );

        if (orderedDownloads.length === 0) continue;

        const score = scoreMatchCandidate(
          { videoId: rawName, title: rawName, artist: rawArtist, duration: dur },
          cleanTitle,
          cleanArtist,
          duration
        );
        const entry = {
          title: rawName,
          artist: rawArtist,
          duration: dur,
          score,
          urls: orderedDownloads.map((d) => d.url),
        };
        if (strictEval.accepted) {
          strictOut.push(entry);
        } else {
          console.log(
            `[resolve-stream][jiosaavn] ACCEPT relaxed duration (${dur}s vs ${duration}s, diff=${strictEval.durationDiff}s) for verified "${rawName}" by "${rawArtist}"`
          );
          relaxedOut.push(entry);
        }
    }
    return strictOut.length > 0 ? strictOut : relaxedOut;
  };

  const allSearchResults = await Promise.all(
    endpoints.flatMap((endpoint) => queries.map(async (query) => {
      const url = new URL(endpoint);
      url.searchParams.set('query', query);
      url.searchParams.set('limit', '20');
      return fetchSaavnMirror(url.toString(), MIRROR_TIMEOUT_MS + 800, true);
    }))
  );
  const rankedMatches = collectRankedMatches(allSearchResults);

  rankedMatches.sort((a, b) => b.score - a.score);
  const topUrls: Array<{ url: string; title: string; artist: string; duration: number }> = [];
  const seenUrls = new Set<string>();
  for (const match of rankedMatches) {
    for (const url of match.urls.slice(0, 2)) {
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        topUrls.push({
          url,
          title: match.title,
          artist: match.artist,
          duration: match.duration,
        });
        if (topUrls.length >= 6) break;
      }
    }
    if (topUrls.length >= 6) break;
  }

  if (topUrls.length === 0) {
    console.log(`[resolve-stream][jiosaavn] MISS no exact/clean match for "${queries[0]}"`);
    return [];
  }

  // Race audio probes with Promise.any so the first verified HTTP 206 audio/mp4 stream returns right away
  const buildCandidate = (
    item: { url: string; title: string; artist: string; duration: number },
    ok: UpstreamAudioFormat
  ): ResolvedStreamCandidate | null => {
    const proxyUrl = registerProxyStream(ok.url, ok.mimeType);
    if (!proxyUrl) return null;
    return {
      url: proxyUrl,
      directUrl: ok.url,
      source: 'jiosaavn',
      mimeType: ok.mimeType,
      duration: item.duration,
      title: item.title,
      artist: item.artist,
      isPreview: false,
      verified206: Boolean(ok.verified206),
      streamKind: 'direct',
      matchConfidence: computeMatchConfidence(
        item.title,
        item.artist,
        item.duration,
        cleanTitle,
        cleanArtist,
        duration,
        true
      ),
    };
  };

  const probed = await Promise.all(
    topUrls.slice(0, 6).map(async (item) => {
      const ok = await probeStreamFormat({ url: item.url, mimeType: 'audio/mp4', bitrate: 320000 });
      if (!ok) return null;
      return buildCandidate(item, ok);
    })
  );
  return probed.filter((c): c is ResolvedStreamCandidate => Boolean(c)).slice(0, 2);
}

async function searchJamendoFullStreams(
  title: string,
  artist: string,
  duration: number
): Promise<ResolvedStreamCandidate[]> {
  const clientId = (process.env.JAMENDO_CLIENT_ID || '').trim();
  if (!clientId) return [];
  const url = new URL('https://api.jamendo.com/v3.0/tracks/');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '20');
  url.searchParams.set('namesearch', `${cleanQueryPart(title)} ${cleanQueryPart(artist)}`.trim());
  url.searchParams.set('audioformat', 'mp32');
  try {
    const response = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } }, 3500);
    if (!response.ok) return [];
    const payload = (await response.json()) as {
      results?: Array<{ name?: string; artist_name?: string; duration?: number; audio?: string; audiodownload?: string }>;
    };
    const candidates: ResolvedStreamCandidate[] = [];
    for (const track of payload.results || []) {
      const trackTitle = track.name || '';
      const trackArtist = track.artist_name || '';
      const trackDuration = Number(track.duration) || 0;
      if (isCompilationCandidate(trackTitle, trackDuration)) continue;
      const match = matchesSongIdentityForFullStream(
        trackTitle,
        trackArtist,
        trackDuration,
        title,
        artist,
        duration,
        RELAXED_DURATION_TOLERANCE_SEC
      );
      if (!match.accepted) continue;
      const mediaUrl = track.audio || track.audiodownload || '';
      if (!mediaUrl || !isSafeExternalMediaUrl(mediaUrl).ok) continue;
      const proxyUrl = registerProxyStream(mediaUrl, 'audio/mpeg');
      if (!proxyUrl) continue;
      candidates.push({
        url: proxyUrl,
        directUrl: mediaUrl,
        source: 'jamendo',
        mimeType: 'audio/mpeg',
        duration: trackDuration,
        title: trackTitle,
        artist: trackArtist,
        isPreview: false,
        streamKind: 'direct',
        matchConfidence: match.confidence,
      });
    }
    return candidates.slice(0, 3);
  } catch (error) {
    console.log(`[resolve-stream][jamendo] ERR -> ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

async function searchExternalResolver(
  title: string,
  artist: string,
  duration: number
): Promise<ResolvedStreamCandidate[]> {
  const configuredUrl = (process.env.STREAM_RESOLVER_URL || '').trim();
  if (!configuredUrl) return [];
  let url: URL;
  try {
    url = new URL(configuredUrl);
    if (url.protocol !== 'https:' || url.username || url.password) return [];
  } catch {
    return [];
  }
  url.searchParams.set('title', title);
  url.searchParams.set('artist', artist);
  url.searchParams.set('duration', String(duration));
  try {
    const response = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } }, 3500);
    if (!response.ok) return [];
    const payload = (await response.json()) as {
      title?: string;
      artist?: string;
      duration?: number | string;
      url?: string;
      streamUrl?: string;
      mimeType?: string;
      candidates?: Array<{
        title?: string;
        artist?: string;
        duration?: number | string;
        url?: string;
        streamUrl?: string;
        mimeType?: string;
      }>;
    };
    const entries = Array.isArray(payload.candidates) && payload.candidates.length > 0
      ? payload.candidates
      : payload.streamUrl || payload.url
        ? [payload]
        : [];
    const candidates: ResolvedStreamCandidate[] = [];
    for (const entry of entries) {
      const trackTitle = entry.title || '';
      const trackArtist = entry.artist || '';
      const trackDuration = Number(entry.duration) || 0;
      if (isCompilationCandidate(trackTitle, trackDuration)) continue;
      const match = matchesSongIdentityForFullStream(
        trackTitle,
        trackArtist,
        trackDuration,
        title,
        artist,
        duration,
        RELAXED_DURATION_TOLERANCE_SEC
      );
      if (!match.accepted) continue;
      const mediaUrl = entry.streamUrl || entry.url || '';
      if (!mediaUrl || !isSafeExternalMediaUrl(mediaUrl).ok) continue;
      const proxyUrl = registerProxyStream(mediaUrl, entry.mimeType || 'audio/mpeg');
      if (!proxyUrl || (IS_VERCEL && proxyUrl.startsWith('/api/stream-proxy?'))) continue;
      candidates.push({
        url: proxyUrl,
        directUrl: mediaUrl,
        source: 'external',
        mimeType: entry.mimeType || 'audio/mpeg',
        duration: trackDuration,
        title: trackTitle,
        artist: trackArtist,
        isPreview: false,
        streamKind: 'direct',
        matchConfidence: match.confidence,
      });
    }
    return candidates.slice(0, 3);
  } catch (error) {
    console.log(`[resolve-stream][external] ERR -> ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

function collectVideoRenderersFromJson(node: unknown, out: SearchMatchCandidate[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectVideoRenderersFromJson(item, out);
    return;
  }

  const record = node as Record<string, unknown>;
  if (record.videoRenderer && typeof record.videoRenderer === 'object') {
    const vr = record.videoRenderer as {
      videoId?: string;
      title?: { runs?: Array<{ text?: string }>; simpleText?: string };
      ownerText?: { runs?: Array<{ text?: string }> };
      shortBylineText?: { runs?: Array<{ text?: string }> };
      lengthText?: { simpleText?: string };
    };
    const videoId = extractYouTubeVideoId(vr.videoId);
    const title =
      vr.title?.runs?.map((r) => r.text || '').join('').trim() || vr.title?.simpleText || '';
    const artist =
      vr.ownerText?.runs?.[0]?.text || vr.shortBylineText?.runs?.[0]?.text || '';
    const durSec = parseDurationTextToSeconds(vr.lengthText?.simpleText);
    if (videoId && title && durSec >= MIN_FULL_STREAM_DURATION_SEC) {
      out.push({ videoId, title, artist, duration: durSec });
    }
  }

  for (const val of Object.values(record)) {
    if (val && typeof val === 'object') {
      collectVideoRenderersFromJson(val, out);
    }
  }
}

async function searchYouTubeInnertube(query: string): Promise<SearchMatchCandidate[]> {
  try {
    const res = await fetchWithTimeout(
      'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20240726.00.00',
              hl: 'en',
              gl: 'US',
            },
          },
          query,
        }),
      },
      4500
    );
    if (!res.ok) return [];
    const json = (await res.json()) as unknown;
    const found: SearchMatchCandidate[] = [];
    collectVideoRenderersFromJson(json, found);
    return found.filter((item) => isCleanFullLengthTrack(item.title, item.duration, query));
  } catch {
    return [];
  }
}

async function searchYouTubeCandidates(
  title: string,
  artist: string,
  duration: number
): Promise<SearchMatchCandidate[]> {
  const cleanTitle = cleanQueryPart(title) || title;
  const cleanArtist = cleanQueryPart(artist) || artist;
  const query = `${cleanTitle} ${cleanArtist}`.trim();
  if (!query) return [];

  const pipedMirrors = orderMirrors(PIPED_INSTANCES, lastHealthyPipedHost);
  const invidiousMirrors = orderMirrors(INVIDIOUS_INSTANCES, lastHealthyInvidiousHost);

  const [pipedRes, invidiousRes, innertubeMatches] = await Promise.all([
    fetchFirstHealthyFromMirrors<{
      items?: Array<{
        url?: string;
        type?: string;
        title?: string;
        uploaderName?: string;
        duration?: number;
      }>;
    }>(
      pipedMirrors,
      (host) => `${host}/search?q=${encodeURIComponent(query)}&filter=music_songs`,
      (json) => Array.isArray(json.items) && json.items.length > 0,
      (host) => {
        lastHealthyPipedHost = host;
      },
      MIRROR_TIMEOUT_MS,
      5,
      'piped-search'
    ),
    fetchFirstHealthyFromMirrors<
      Array<{
        type?: string;
        videoId?: string;
        title?: string;
        author?: string;
        lengthSeconds?: number;
        liveNow?: boolean;
      }>
    >(
      invidiousMirrors,
      (host) => `${host}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
      (json) => Array.isArray(json) && json.length > 0,
      (host) => {
        lastHealthyInvidiousHost = host;
      },
      MIRROR_TIMEOUT_MS,
      5,
      'invidious-search'
    ),
    searchYouTubeInnertube(query),
  ]);

  const strictCandidates: SearchMatchCandidate[] = [];
  const relaxedCandidates: SearchMatchCandidate[] = [];
  const seenIds = new Set<string>();

  const pushCandidate = (cand: SearchMatchCandidate) => {
    if (seenIds.has(cand.videoId)) return;
    const strictEval = evaluateTrackMatch(
      cand.title,
      cand.artist,
      cand.duration,
      cleanTitle,
      cleanArtist,
      duration,
      { structured: false, maxDurationDiff: STRICT_DURATION_TOLERANCE_SEC }
    );
    if (strictEval.accepted) {
      seenIds.add(cand.videoId);
      strictCandidates.push(cand);
      return;
    }
    if (strictEval.reason === 'duration_mismatch' && strictEval.artistMatched && strictEval.titleMatched) {
      const relaxedEval = evaluateTrackMatch(
        cand.title,
        cand.artist,
        cand.duration,
        cleanTitle,
        cleanArtist,
        duration,
        { structured: false, maxDurationDiff: RELAXED_DURATION_TOLERANCE_SEC }
      );
      if (relaxedEval.accepted) {
        seenIds.add(cand.videoId);
        relaxedCandidates.push(cand);
      }
    }
  };

  for (const item of pipedRes?.data.items || []) {
    if (item.type && item.type !== 'stream') continue;
    const videoId = extractYouTubeVideoId(item.url);
    if (!videoId || !item.title) continue;
    pushCandidate({
      videoId,
      title: item.title,
      artist: item.uploaderName || '',
      duration: typeof item.duration === 'number' ? item.duration : 0,
    });
  }

  for (const item of invidiousRes?.data || []) {
    if ((item.type && item.type !== 'video') || item.liveNow) continue;
    const videoId = extractYouTubeVideoId(item.videoId);
    if (!videoId || !item.title) continue;
    pushCandidate({
      videoId,
      title: item.title,
      artist: item.author || '',
      duration: typeof item.lengthSeconds === 'number' ? item.lengthSeconds : 0,
    });
  }

  for (const item of innertubeMatches) {
    pushCandidate(item);
  }

  const chosen = strictCandidates.length > 0 ? strictCandidates : relaxedCandidates;
  return chosen
    .sort(
      (a, b) =>
        scoreMatchCandidate(b, cleanTitle, cleanArtist, duration) -
        scoreMatchCandidate(a, cleanTitle, cleanArtist, duration)
    )
    .slice(0, 3);
}

const INNERTUBE_PLAYER_CLIENTS = [
  {
    clientName: 'ANDROID_VR',
    clientVersion: '1.60.19',
    androidSdkVersion: 32,
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
  },
  {
    clientName: 'IOS',
    clientVersion: '19.45.4',
    deviceMake: 'Apple',
    deviceModel: 'iPhone16,2',
    osName: 'iPhone',
    osVersion: '18.1.0.22B83',
    userAgent:
      'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X; en_US)',
  },
];

async function extractInnertubeAudioFormats(videoId: string): Promise<UpstreamAudioFormat[]> {
  for (const clientCfg of INNERTUBE_PLAYER_CLIENTS) {
    try {
      const res = await fetchWithTimeout(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': clientCfg.userAgent,
            'Accept-Language': 'en-US,en;q=0.9',
          },
          body: JSON.stringify({
            videoId,
            context: {
              client: {
                clientName: clientCfg.clientName,
                clientVersion: clientCfg.clientVersion,
                androidSdkVersion: clientCfg.androidSdkVersion,
                deviceMake: clientCfg.deviceMake,
                deviceModel: clientCfg.deviceModel,
                osName: clientCfg.osName,
                osVersion: clientCfg.osVersion,
                hl: 'en',
                gl: 'US',
              },
            },
            contentCheckOk: true,
            racyCheckOk: true,
          }),
        },
        4500
      );
      if (!res.ok) continue;

      const json = (await res.json()) as {
        playabilityStatus?: { status?: string };
        streamingData?: {
          adaptiveFormats?: Array<{
            url?: string;
            mimeType?: string;
            bitrate?: number;
          }>;
          formats?: Array<{
            url?: string;
            mimeType?: string;
            bitrate?: number;
          }>;
        };
      };

      const rawAdaptive = json.streamingData?.adaptiveFormats || [];
      const audioOnly = rawAdaptive
        .filter((f) => Boolean(f.url) && f.mimeType?.toLowerCase().startsWith('audio/'))
        .map((f) => ({
          url: f.url as string,
          mimeType: (f.mimeType || 'audio/mp4').split(';')[0].trim(),
          bitrate: Number(f.bitrate || 0),
          userAgent: clientCfg.userAgent,
        }))
        .sort((a, b) => scoreAudioFormat(b.mimeType, b.bitrate) - scoreAudioFormat(a.mimeType, a.bitrate));

      if (audioOnly.length > 0) {
        return audioOnly.slice(0, 3);
      }

      const combined = (json.streamingData?.formats || [])
        .filter((f) => Boolean(f.url))
        .map((f) => ({
          url: f.url as string,
          mimeType: (f.mimeType || 'video/mp4').split(';')[0].trim(),
          bitrate: Number(f.bitrate || 0),
          userAgent: clientCfg.userAgent,
        }));

      if (combined.length > 0) {
        return combined.slice(0, 2);
      }
    } catch {
      // Try next Innertube client
    }
  }
  return [];
}

async function extractMirrorAudioFormats(videoId: string): Promise<UpstreamAudioFormat[]> {
  const pipedMirrors = orderMirrors(PIPED_INSTANCES, lastHealthyPipedHost);
  const invidiousMirrors = orderMirrors(INVIDIOUS_INSTANCES, lastHealthyInvidiousHost);

  const [pipedRes, invidiousRes] = await Promise.all([
    fetchFirstHealthyFromMirrors<{
      audioStreams?: Array<{
        url?: string;
        mimeType?: string;
        bitrate?: number;
      }>;
    }>(
      pipedMirrors,
      (host) => `${host}/streams/${encodeURIComponent(videoId)}`,
      (json) =>
        Array.isArray(json.audioStreams) &&
        json.audioStreams.some((s) => Boolean(s.url)),
      (host) => {
        lastHealthyPipedHost = host;
      },
      3500,
      5,
      'piped-streams'
    ),
    fetchFirstHealthyFromMirrors<{
      adaptiveFormats?: Array<{ url?: string; type?: string; itag?: string; bitrate?: string }>;
      formatStreams?: Array<{ url?: string; type?: string; itag?: string }>;
    }>(
      invidiousMirrors,
      (host) => `${host}/api/v1/videos/${encodeURIComponent(videoId)}`,
      (json) =>
        (Array.isArray(json.adaptiveFormats) &&
          json.adaptiveFormats.some((f) => f.type?.toLowerCase().startsWith('audio/'))) ||
        (Array.isArray(json.formatStreams) && json.formatStreams.some((f) => Boolean(f.url))),
      (host) => {
        lastHealthyInvidiousHost = host;
      },
      3500,
      5,
      'invidious-video'
    ),
  ]);

  const collected: UpstreamAudioFormat[] = [];

  if (pipedRes?.data.audioStreams) {
    const sorted = [...pipedRes.data.audioStreams]
      .filter((s) => Boolean(s.url) && (!s.mimeType || s.mimeType.toLowerCase().startsWith('audio/')))
      .sort(
        (a, b) =>
          scoreAudioFormat(b.mimeType, b.bitrate) - scoreAudioFormat(a.mimeType, a.bitrate)
      );
    for (const s of sorted.slice(0, 3)) {
      if (s.url) {
        collected.push({
          url: s.url,
          mimeType: (s.mimeType || 'audio/mp4').split(';')[0].trim(),
          bitrate: Number(s.bitrate || 0),
        });
      }
    }
  }

  if (invidiousRes?.data) {
    const audioFmts = (invidiousRes.data.adaptiveFormats || [])
      .filter((f) => f.type?.toLowerCase().startsWith('audio/') && (f.url || f.itag))
      .sort(
        (a, b) =>
          scoreAudioFormat(b.type, Number(b.bitrate || 0)) -
          scoreAudioFormat(a.type, Number(a.bitrate || 0))
      );

    for (const f of audioFmts.slice(0, 2)) {
      if (f.itag) {
        collected.push({
          url: `${invidiousRes.host}/latest_version?id=${encodeURIComponent(videoId)}&itag=${encodeURIComponent(f.itag)}&local=true`,
          mimeType: (f.type || 'audio/mp4').split(';')[0].trim(),
          bitrate: Number(f.bitrate || 0),
        });
      }
      if (f.url) {
        collected.push({
          url: f.url,
          mimeType: (f.type || 'audio/mp4').split(';')[0].trim(),
          bitrate: Number(f.bitrate || 0),
        });
      }
    }

    for (const f of (invidiousRes.data.formatStreams || []).slice(0, 1)) {
      if (f.itag) {
        collected.push({
          url: `${invidiousRes.host}/latest_version?id=${encodeURIComponent(videoId)}&itag=${encodeURIComponent(f.itag)}&local=true`,
          mimeType: (f.type || 'video/mp4').split(';')[0].trim(),
          bitrate: 128000,
        });
      }
    }
  }

  return collected;
}

async function fetchSafeExternalMedia(
  startUrl: string,
  init: RequestInit,
  timeoutMs = 4500,
  maxRedirects = 3,
  options: { enforceAllowlist?: boolean; logTag?: string } = {}
): Promise<globalThis.Response> {
  const { enforceAllowlist = false, logTag = 'stream-fetch' } = options;
  let currentUrl = startUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const check = enforceAllowlist
      ? isSafeAllowlistedProxyUrl(currentUrl)
      : isSafeExternalMediaUrl(currentUrl);
    if (!check.ok || !check.host) {
      console.log(
        `[${logTag}] REJECTED hop=${hop} (${check.reason}): ${currentUrl.slice(0, 140)}`
      );
      throw new Error(`Blocked unsafe external media URL: ${check.reason}`);
    }
    const dnsCheck = await assertDnsHostIsPublic(check.host);
    if (!dnsCheck.ok) {
      console.log(`[${logTag}] REJECTED hop=${hop} DNS (${dnsCheck.reason})`);
      throw new Error(`Blocked unsafe external media host: ${dnsCheck.reason}`);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parentSignal = init.signal;
    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) {
        clearTimeout(timer);
        throw new Error('Aborted');
      }
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    let res: globalThis.Response;
    try {
      res = await fetch(currentUrl, {
        ...init,
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      try {
        await res.body?.cancel();
      } catch {
        // Ignore cancellation errors on redirect responses
      }
      if (!location) return res;
      const nextUrl = new URL(location, currentUrl).toString();
      const nextCheck = enforceAllowlist
        ? isSafeAllowlistedProxyUrl(nextUrl)
        : isSafeExternalMediaUrl(nextUrl);
      console.log(
        `[${logTag}] REDIRECT hop=${hop} HTTP ${res.status} ${check.host} -> ${nextCheck.host || 'invalid'} (${nextCheck.ok ? 'allowed' : `REJECTED: ${nextCheck.reason}`})`
      );
      if (!nextCheck.ok) {
        throw new Error(`Blocked redirect target: ${nextCheck.reason}`);
      }
      currentUrl = nextUrl;
      continue;
    }

    return res;
  }
  throw new Error('Too many upstream redirects');
}

async function probeStreamFormat(format: UpstreamAudioFormat): Promise<UpstreamAudioFormat | null> {
  const check = isSafeExternalMediaUrl(format.url);
  if (!check.ok) {
    console.log(`[resolve-stream][probe] REJECTED (${check.reason}): ${format.url.slice(0, 120)}`);
    return null;
  }
  try {
    const headers: Record<string, string> = {
      Range: 'bytes=0-1023',
      'User-Agent': format.userAgent || 'MusickaStreamProxy/1.0',
    };
    const res = await fetchSafeExternalMedia(
      format.url,
      { method: 'GET', headers },
      PROBE_TIMEOUT_MS,
      3,
      { logTag: 'resolve-probe' }
    );
    // Cancel body download immediately after validating status + headers
    try {
      await res.body?.cancel();
    } catch {
      // Ignore cancellation error
    }
    if (res.status !== 200 && res.status !== 206) {
      console.log(`[resolve-stream][probe] FAIL ${check.host} -> HTTP ${res.status}`);
      return null;
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType.includes('text/html') ||
      contentType.includes('application/json') ||
      contentType.includes('text/plain')
    ) {
      console.log(`[resolve-stream][probe] REJECTED ${check.host} -> HTTP ${res.status} content-type=${contentType}`);
      return null;
    }
    console.log(`[resolve-stream][probe] OK ${check.host} -> HTTP ${res.status} (${contentType || format.mimeType})`);
    return {
      ...format,
      mimeType: contentType ? contentType.split(';')[0].trim() : format.mimeType,
      verified206: res.status === 206,
    };
  } catch (err) {
    console.log(`[resolve-stream][probe] ERR ${check.host} -> ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function extractPlayableFormatsForVideoId(videoId: string): Promise<UpstreamAudioFormat[]> {
  // Run Innertube extraction, Piped/Invidious mirrors, and optional Cobalt in parallel
  const [innertubeFormats, mirrorFormats, cobaltFormats] = await Promise.all([
    extractInnertubeAudioFormats(videoId),
    extractMirrorAudioFormats(videoId),
    extractCobaltAudioFormats(videoId),
  ]);

  const combined = [...cobaltFormats, ...innertubeFormats, ...mirrorFormats];
  if (combined.length === 0) {
    console.log(`[resolve-stream][yt-extract] No playable formats returned for videoId=${videoId}`);
    return [];
  }

  const deduped: UpstreamAudioFormat[] = [];
  const seen = new Set<string>();
  for (const fmt of combined) {
    if (!seen.has(fmt.url)) {
      seen.add(fmt.url);
      deduped.push(fmt);
    }
  }

  // Probe top formats in parallel so broken/403 URLs are eliminated server-side
  const probed = await Promise.all(deduped.slice(0, 6).map((fmt) => probeStreamFormat(fmt)));
  const verified = probed.filter((fmt): fmt is UpstreamAudioFormat => fmt !== null);

  if (verified.length > 0) {
    return verified;
  }

  // If probe was inconclusive due to strict range rules, return top formats anyway
  return deduped.slice(0, 3);
}

function getMatchConfidenceTier(c: ResolvedStreamCandidate): number {
  const conf = typeof c.matchConfidence === 'number' ? c.matchConfidence : 75;
  if (conf >= 82) return 2; // Strong artist + title match
  if (conf >= 55) return 1; // Solid match
  return 0;
}

function getCandidatePriorityRank(c: ResolvedStreamCandidate): number {
  if (c.source === 'jiosaavn' && c.verified206) return 0;
  if (c.source === 'jiosaavn') return 1;
  if (c.source === 'soundcloud' && c.streamKind !== 'hls_mp4') return 2;
  if (c.source === 'soundcloud') return 3;
  if (c.source === 'audius') return 4;
  if (c.source === 'external') return 5;
  if (c.source === 'jamendo') return 6;
  return 7; // youtube fallback
}

function sortCandidatesByPriority(candidates: ResolvedStreamCandidate[]): ResolvedStreamCandidate[] {
  return [...candidates].sort((a, b) => {
    // 1. Match confidence tier first so a genuine artist+title match always beats a weak/wrong match
    const tierDiff = getMatchConfidenceTier(b) - getMatchConfidenceTier(a);
    if (tierDiff !== 0) return tierDiff;
    // 2. Source priority as tie-breaker among genuine matches
    const rankDiff = getCandidatePriorityRank(a) - getCandidatePriorityRank(b);
    if (rankDiff !== 0) return rankDiff;
    // 3. Exact confidence tie-breaker
    const confDiff = (b.matchConfidence || 0) - (a.matchConfidence || 0);
    if (confDiff !== 0) return confDiff;
    // 4. Universal audio/mp4 compatibility
    const aMp4 = a.mimeType.toLowerCase().includes('audio/mp4') ? 1 : 0;
    const bMp4 = b.mimeType.toLowerCase().includes('audio/mp4') ? 1 : 0;
    return bMp4 - aMp4;
  });
}

interface ResolveStreamsResult {
  candidates: ResolvedStreamCandidate[];
  reason?: string;
  diagnostics?: Record<string, string>;
}

async function resolveStreamsWithDiagnostics(params: {
  title: string;
  artist: string;
  duration: number;
  videoId?: string | null;
  quality?: 'high' | 'saver';
}): Promise<ResolveStreamsResult> {
  const { title, artist, duration, videoId, quality = 'high' } = params;
  const cacheKey = videoId
    ? `vid::${videoId}`
    : `${normalizeKey(title)}::${normalizeKey(artist)}::${Math.round(duration)}::${quality}`;

  pruneResolveCache();
  const cached = resolveResponseCache.get(cacheKey);
  if (cached) {
    const ttl = cached.negative ? NEGATIVE_CACHE_TTL_MS : RESOLVE_CACHE_TTL_MS;
    if (Date.now() - cached.fetchedAt < ttl) {
      if (cached.negative) {
        console.log(`[resolve-stream] CACHE HIT (negative) for "${title} - ${artist}"`);
        return {
          candidates: [],
          reason: 'No verified full-length stream match found (cached)',
        };
      }
      const activeCandidates = cached.candidates.filter((c) => {
        const match = c.url.match(/^\/api\/stream-proxy\?id=([a-f0-9]{32})$/);
        if (!match) return true;
        return proxyStreamRegistry.has(match[1]);
      });
      if (activeCandidates.length > 0) {
        return { candidates: sortCandidatesByPriority(activeCandidates) };
      }
    }
    resolveResponseCache.delete(cacheKey);
  }

  const results: ResolvedStreamCandidate[] = [];

  // Direct videoId mode (e.g. user picked a YouTube Music track)
  if (videoId) {
    const formats = await extractPlayableFormatsForVideoId(videoId);
    for (const fmt of formats) {
      const proxyUrl = registerProxyStream(fmt.url, fmt.mimeType, fmt.userAgent);
      if (proxyUrl) {
        results.push({
          url: proxyUrl,
          source: 'youtube',
          mimeType: fmt.mimeType,
          duration,
          title,
          artist,
          isPreview: false,
          verified206: Boolean(fmt.verified206),
          streamKind: 'direct',
          matchConfidence: 90,
        });
      }
    }
    if (results.length > 0) {
      const sorted = sortCandidatesByPriority(results);
      resolveResponseCache.set(cacheKey, { candidates: sorted, fetchedAt: Date.now() });
      return { candidates: sorted };
    }
    // If YouTube mirrors blocked anonymous playback for this videoId, fall through to title/artist full-stream sources
    if (!title || title === 'Track') {
      return {
        candidates: [],
        reason: 'YouTube mirror streams returned no playable formats for this videoId',
      };
    }
  }

  // 1. Fast race across JioSaavn, SoundCloud, and Audius:
  //    Return the FIRST verified working stream immediately (prioritizing verified JioSaavn 206 audio/mp4)
  //    without waiting for slower providers, while letting remaining providers enrich the cache quietly.
  const normalizeAudius = (list: ResolvedStreamCandidate[]): ResolvedStreamCandidate[] =>
    list.map((c) => ({
      ...c,
      matchConfidence:
        c.matchConfidence ??
        computeMatchConfidence(c.title, c.artist, c.duration, title, artist, duration, true),
    }));

  const isVerifiedCandidate = (c: ResolvedStreamCandidate): boolean => {
    const check = evaluateTrackMatch(
      c.title || '',
      c.artist || '',
      c.duration || 0,
      title,
      artist,
      duration,
      {
        structured: c.source === 'jiosaavn' || c.source === 'audius',
        maxDurationDiff: RELAXED_DURATION_TOLERANCE_SEC,
      }
    );
    return check.accepted && check.artistMatched && check.titleMatched;
  };

  const enrichCacheInBackground = (incoming: ResolvedStreamCandidate[]) => {
    const validIncoming = incoming.filter(isVerifiedCandidate);
    if (validIncoming.length === 0) return;
    const existing = resolveResponseCache.get(cacheKey);
    const mergedMap = new Map<string, ResolvedStreamCandidate>();
    for (const c of existing?.negative ? [] : existing?.candidates || []) {
      mergedMap.set(c.url, c);
    }
    for (const c of validIncoming) {
      mergedMap.set(c.url, c);
    }
    const merged = sortCandidatesByPriority(Array.from(mergedMap.values()));
    resolveResponseCache.set(cacheKey, { candidates: merged, fetchedAt: Date.now() });
  };

  const diagnostics: Record<string, string> = {};
  const saavnPromise = searchJioSaavnFullStreams(title, artist, duration, quality)
    .then((list) => {
      diagnostics.jiosaavn = list.length > 0 ? `matched:${list.length}` : 'no verified match';
      return list;
    })
    .catch((err) => {
      diagnostics.jiosaavn = `error:${err instanceof Error ? err.message : String(err)}`;
      return [] as ResolvedStreamCandidate[];
    });
  const scPromise = searchSoundCloudFullStreams(title, artist, duration)
    .then((list) => {
      diagnostics.soundcloud = list.length > 0 ? `matched:${list.length}` : 'no verified match';
      return list;
    })
    .catch((err) => {
      diagnostics.soundcloud = `error:${err instanceof Error ? err.message : String(err)}`;
      return [] as ResolvedStreamCandidate[];
    });
  const audiusPromise = searchAudiusExact(title, artist, duration)
    .then(normalizeAudius)
    .then((list) => {
      diagnostics.audius = list.length > 0 ? `matched:${list.length}` : 'no verified match';
      return list;
    })
    .catch((err) => {
      diagnostics.audius = `error:${err instanceof Error ? err.message : String(err)}`;
      return [] as ResolvedStreamCandidate[];
    });

  const fastWinner = await new Promise<ResolvedStreamCandidate[]>((resolve) => {
    let settled = false;
    let remaining = 3;

    const finishEarly = (verifiedList: ResolvedStreamCandidate[], sourceTag: string) => {
      enrichCacheInBackground(verifiedList);
      if (!settled && verifiedList.length > 0) {
        settled = true;
        console.log(
          `[resolve-stream] FAST-WIN (${sourceTag}) for "${title} - ${artist}" -> ${verifiedList.length} verified candidate(s), match="${verifiedList[0].title} - ${verifiedList[0].artist}" (${verifiedList[0].duration}s, conf=${verifiedList[0].matchConfidence ?? 0}, 206=${Boolean(verifiedList[0].verified206)})`
        );
        resolve(sortCandidatesByPriority(verifiedList));
      }
    };

    const onProviderDone = (candidates: ResolvedStreamCandidate[], sourceTag: string) => {
      remaining -= 1;
      const verifiedList = candidates.filter(isVerifiedCandidate);
      if (verifiedList.length > 0) {
        finishEarly(verifiedList, sourceTag);
        return;
      }
      if (!settled && remaining === 0) {
        settled = true;
        resolve([]);
      }
    };

    void saavnPromise.then((list) => onProviderDone(list, 'jiosaavn'));
    void scPromise.then((list) => onProviderDone(list, 'soundcloud'));
    void audiusPromise.then((list) => onProviderDone(list, 'audius'));
  });

  if (fastWinner.length > 0) {
    return { candidates: fastWinner, diagnostics };
  }

  // 2. Optional free sources are tried only after the faster primary providers miss.
  if (results.length === 0 && title) {
    const [jamendoCandidates, externalCandidates] = await Promise.all([
      searchJamendoFullStreams(title, artist, duration),
      searchExternalResolver(title, artist, duration),
    ]);
    diagnostics.jamendo = process.env.JAMENDO_CLIENT_ID?.trim()
      ? jamendoCandidates.length ? `matched:${jamendoCandidates.length}` : 'no verified match'
      : 'not_configured';
    diagnostics.external = process.env.STREAM_RESOLVER_URL?.trim()
      ? externalCandidates.length ? `matched:${externalCandidates.length}` : 'no verified match'
      : 'not_configured';
    results.push(...jamendoCandidates, ...externalCandidates);
  }

  // 3. Fallback to YouTube mirrors with a strict global budget so unresolvable songs fail fast
  if (results.length === 0 && !videoId) {
    const ytFallbackTask = (async () => {
      const ytMatches = await searchYouTubeCandidates(title, artist, duration);
      console.log(`[resolve-stream] YouTube candidate search found=${ytMatches.length} for "${title} - ${artist}"`);
      if (ytMatches.length === 0) return [] as ResolvedStreamCandidate[];
      const formatGroups = await Promise.all(
        ytMatches.slice(0, 2).map(async (match) => {
          const formats = await extractPlayableFormatsForVideoId(match.videoId);
          return { match, formats };
        })
      );
      const out: ResolvedStreamCandidate[] = [];
      for (const group of formatGroups) {
        for (const fmt of group.formats) {
          const proxyUrl = registerProxyStream(fmt.url, fmt.mimeType, fmt.userAgent);
          if (proxyUrl) {
            out.push({
              url: proxyUrl,
              source: 'youtube',
              mimeType: fmt.mimeType,
              duration: group.match.duration,
              title: group.match.title,
              artist: group.match.artist,
              isPreview: false,
              verified206: Boolean(fmt.verified206),
              streamKind: 'direct',
              matchConfidence: computeMatchConfidence(
                group.match.title,
                group.match.artist,
                group.match.duration,
                title,
                artist,
                duration
              ),
            });
          }
        }
      }
      return out;
    })();

    const ytTimed = await Promise.race([
      ytFallbackTask,
      new Promise<ResolvedStreamCandidate[]>((resolve) =>
        setTimeout(() => resolve([]), YOUTUBE_FALLBACK_BUDGET_MS)
      ),
    ]);
    results.push(...ytTimed);
  }

  const prioritized = sortCandidatesByPriority(results);

  if (prioritized.length === 0) {
    diagnostics.youtube = 'no playable formats (Piped mirrors returned 500)';
    await searchDeezerDiagnostic(title, artist);
    console.log(`[resolve-stream] NO FULL STREAM FOUND for "${title} - ${artist}" (${duration}s) -> negative cached 2m`);
    resolveResponseCache.set(cacheKey, { candidates: [], fetchedAt: Date.now(), negative: true });
    const summary = Object.entries(diagnostics)
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
    return {
      candidates: [],
      reason: `No verified full-length match (${summary || 'all providers missed'})`,
      diagnostics,
    };
  }

  console.log(
    `[resolve-stream] SUCCESS "${title} - ${artist}" -> ${prioritized.length} candidate(s), top=${prioritized[0].source} (conf=${prioritized[0].matchConfidence ?? 0}, ${prioritized[0].duration}s, ${prioritized[0].mimeType}, 206=${Boolean(prioritized[0].verified206)})`
  );
  resolveResponseCache.set(cacheKey, { candidates: prioritized, fetchedAt: Date.now() });
  return { candidates: prioritized, diagnostics };
}

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);

  const CAPACITOR_ALLOWED_ORIGINS = new Set([
    'capacitor://localhost',
    'http://localhost',
    'https://localhost',
  ]);

  const applyCapacitorCors = (
    req: Request,
    res: Response,
    options: { exposeRangeHeaders?: boolean } = {}
  ) => {
    const existingVary = String(res.getHeader('Vary') || '');
    if (!existingVary.split(',').map((v) => v.trim().toLowerCase()).includes('origin')) {
      res.setHeader('Vary', existingVary ? `${existingVary}, Origin` : 'Origin');
    }
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (origin && CAPACITOR_ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, If-Range');
    if (options.exposeRangeHeaders) {
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    }
  };

  const resolveLimiter = createRateLimiter(60, 60_000);
  const proxyLimiter = createRateLimiter(240, 60_000);

  // Health check
  app.options('/api/health', (req: Request, res: Response) => {
    applyCapacitorCors(req, res);
    res.status(204).end();
  });
  app.get('/api/health', (req: Request, res: Response) => {
    applyCapacitorCors(req, res);
    res.json({ ok: true, service: 'musicka-stream-router' });
  });

  app.use('/api/resolve-stream', resolveLimiter);
  app.use('/api/stream-proxy', proxyLimiter);
  app.use('/api/audio-proxy', proxyLimiter);

  // Server-side full-length audio stream resolver (bypasses browser CORS blocks)
  app.options('/api/resolve-stream', (req: Request, res: Response) => {
    applyCapacitorCors(req, res);
    res.status(204).end();
  });
  app.get('/api/resolve-stream', async (req: Request, res: Response) => {
    applyCapacitorCors(req, res);
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 200) : '';
    const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 200) : '';
    const rawVideoId =
      typeof req.query.videoId === 'string' ? extractYouTubeVideoId(req.query.videoId.trim()) : null;
    const parsedDuration =
      typeof req.query.duration === 'string' ? Number.parseFloat(req.query.duration) : 0;
    const duration =
      Number.isFinite(parsedDuration) && parsedDuration > 0 && parsedDuration < 3600
        ? parsedDuration
        : 0;

    if (!rawTitle && !rawVideoId) {
      res.status(400).json({ resolved: false, error: 'Missing title or videoId parameter', candidates: [] });
      return;
    }

    const rawQuality = req.query.quality === 'saver' ? 'saver' : 'high';
    console.log(
      `[resolve-stream] REQ title="${rawTitle}" artist="${rawArtist}" duration=${duration}s videoId=${rawVideoId || 'none'} quality=${rawQuality}`
    );

    try {
      const startedAt = Date.now();
      const { candidates, reason, diagnostics } = await resolveStreamsWithDiagnostics({
        title: rawTitle || 'Track',
        artist: rawArtist,
        duration,
        videoId: rawVideoId,
        quality: rawQuality,
      });

      if (candidates.length === 0) {
        const failureReason = reason || 'No verified full-length stream match found';
        console.log(`[resolve-stream] DONE (${Date.now() - startedAt}ms) resolved=false reason="${failureReason}"`);
        res.json({
          resolved: false,
          streamUrl: null,
          candidates: [],
          reason: failureReason,
          diagnostics: diagnostics || {},
        });
        return;
      }

      console.log(
        `[resolve-stream] DONE (${Date.now() - startedAt}ms) resolved=true candidates=${candidates.length} first=${candidates[0].source}`
      );
      res.json({
        resolved: true,
        streamUrl: candidates[0].url,
        candidates,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.log(`[resolve-stream] ERROR -> ${errMsg}`);
      res.status(502).json({
        resolved: false,
        streamUrl: null,
        candidates: [],
        reason: `Stream resolver error: ${errMsg}`,
        error: 'Failed to resolve full-length stream server-side',
      });
    }
  });

  // Audio stream proxy (serves only server-registered stream IDs with HTTP Range + Capacitor CORS support)
  app.all('/api/stream-proxy', async (req: Request, res: Response) => {
    applyCapacitorCors(req, res, { exposeRangeHeaders: true });
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!/^[a-f0-9]{32}$/.test(id)) {
      res.status(400).json({ error: 'Invalid stream id' });
      return;
    }

    const entry = proxyStreamRegistry.get(id);
    if (!entry || Date.now() - entry.createdAt > STREAM_CACHE_TTL_MS) {
      proxyStreamRegistry.delete(id);
      res.status(404).json({ error: 'Stream session expired or not found' });
      return;
    }

    const urlCheck = isSafeExternalMediaUrl(entry.upstreamUrl);
    if (!urlCheck.ok) {
      console.log(`[stream-proxy] REJECTED id=${id.slice(0, 8)} (${urlCheck.reason})`);
      res.status(403).json({ error: 'Upstream URL blocked' });
      return;
    }

    // Serve assembled HLS fragmented MP4 streams with full HTTP 206 byte-range seeking
    if (entry.kind === 'hls_mp4') {
      try {
        const { buffer, mimeType } = await assembleHlsMp4Buffer(entry);
        const total = buffer.length;
        const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';

        res.setHeader('Content-Type', mimeType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'private, max-age=600');

        if (rangeHeader) {
          const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/i);
          if (match) {
            const start = match[1] ? Number.parseInt(match[1], 10) : 0;
            const end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1;
            if (start >= 0 && start <= end && start < total) {
              const slice = buffer.subarray(start, end + 1);
              res.status(206);
              res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
              res.setHeader('Content-Length', String(slice.length));
              if (req.method === 'HEAD') {
                res.end();
              } else {
                res.end(slice);
              }
              return;
            }
          }
        }

        res.status(200);
        res.setHeader('Content-Length', String(total));
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.end(buffer);
        }
        return;
      } catch (err) {
        console.log(`[stream-proxy][hls_mp4] ERROR id=${id.slice(0, 8)} -> ${err instanceof Error ? err.message : String(err)}`);
        if (!res.headersSent) {
          res.status(502).json({ error: 'HLS audio stream unavailable' });
        }
        return;
      }
    }

    const controller = new AbortController();
    req.on('close', () => {
      controller.abort();
    });

    try {
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': entry.userAgent || 'MusickaStreamProxy/1.0',
        Accept: '*/*',
      };
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
        upstreamHeaders.Range = rangeHeader.trim();
      }

      const upstreamRes = await fetchSafeExternalMedia(
        entry.upstreamUrl,
        {
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: upstreamHeaders,
          signal: controller.signal,
        },
        20000,
        3,
        { logTag: 'stream-proxy' }
      );

      if (!upstreamRes.ok && upstreamRes.status !== 206) {
        console.log(`[stream-proxy] FAIL id=${id.slice(0, 8)} host=${urlCheck.host} -> HTTP ${upstreamRes.status}`);
        res.status(upstreamRes.status).end();
        return;
      }

      const contentType = (upstreamRes.headers.get('content-type') || entry.mimeType).toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/json')) {
        console.log(`[stream-proxy] REJECTED non-audio id=${id.slice(0, 8)} ct=${contentType}`);
        res.status(502).json({ error: 'Invalid upstream audio payload' });
        return;
      }

      res.status(upstreamRes.status);
      res.setHeader('Content-Type', contentType || entry.mimeType);
      res.setHeader('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('X-Accel-Buffering', 'no');

      const contentLength = upstreamRes.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);

      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (req.method === 'HEAD' || !upstreamRes.body) {
        res.end();
        return;
      }

      res.flushHeaders();
      const nodeStream = Readable.fromWeb(
        upstreamRes.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
      );
      req.on('close', () => {
        if (!nodeStream.destroyed) nodeStream.destroy();
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      console.log(`[stream-proxy] ERR id=${id.slice(0, 8)} -> ${err instanceof Error ? err.message : String(err)}`);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Audio stream mirror unreachable' });
      } else {
        res.end();
      }
    }
  });

  // SSRF-safe audio proxy by URL (restricted to allowlisted/resolver-verified HTTPS audio hosts with Range + CORS)
  app.all('/api/audio-proxy', async (req: Request, res: Response) => {
    applyCapacitorCors(req, res, { exposeRangeHeaders: true });
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const check = rawUrl && rawUrl.length <= 2048
      ? isSafeAllowlistedProxyUrl(rawUrl)
      : { ok: false as const, reason: rawUrl ? 'URL too long' : 'missing url query param' };

    if (!check.ok) {
      console.log(`[audio-proxy] REJECTED (${check.reason}): ${rawUrl.slice(0, 140)}`);
      res.status(403).json({ error: 'Blocked or invalid audio stream URL' });
      return;
    }

    console.log(`[audio-proxy] REQ host=${check.host} range=${req.headers.range || 'none'}`);

    const controller = new AbortController();
    req.on('close', () => {
      controller.abort();
    });

    try {
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'MusickaStreamProxy/1.0',
        Accept: '*/*',
      };
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
        upstreamHeaders.Range = rangeHeader.trim();
      }

      const upstreamRes = await fetchSafeExternalMedia(
        rawUrl,
        {
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: upstreamHeaders,
          signal: controller.signal,
        },
        20000,
        4,
        { enforceAllowlist: true, logTag: 'audio-proxy' }
      );

      if (!upstreamRes.ok && upstreamRes.status !== 206) {
        console.log(`[audio-proxy] FAIL host=${check.host} -> HTTP ${upstreamRes.status}`);
        res.status(upstreamRes.status).end();
        return;
      }

      const contentType = (upstreamRes.headers.get('content-type') || 'audio/mp4').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/json')) {
        console.log(`[audio-proxy] REJECTED non-audio host=${check.host} ct=${contentType}`);
        res.status(502).json({ error: 'Invalid upstream audio payload' });
        return;
      }

      console.log(`[audio-proxy] OK host=${check.host} -> HTTP ${upstreamRes.status} (${contentType})`);

      res.status(upstreamRes.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', upstreamRes.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('X-Accel-Buffering', 'no');

      const contentLength = upstreamRes.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);

      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (req.method === 'HEAD' || !upstreamRes.body) {
        res.end();
        return;
      }

      res.flushHeaders();
      const nodeStream = Readable.fromWeb(
        upstreamRes.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
      );
      req.on('close', () => {
        if (!nodeStream.destroyed) nodeStream.destroy();
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      console.log(`[audio-proxy] ERR host=${check.host} -> ${err instanceof Error ? err.message : String(err)}`);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Upstream audio proxy unreachable' });
      } else {
        res.end();
      }
    }
  });

  return app;
}

async function createServer() {
  const app = createApiApp();

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // Vite 8 still emits a WebSocket connect attempt to port 24678 inside /@vite/client
    // even when hmr: false and ws: false are set in middlewareMode. Serve a patched
    // copy that keeps all CSS/module exports intact without opening a failing WebSocket.
    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) {
          next();
          return;
        }
        const patched = transformed.code
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;'
          )
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* WebSocket HMR disabled in middlewareMode */'
          )
          .replace(
            'wsTransport.send(data);',
            '/* WebSocket HMR send disabled in middlewareMode */'
          )
          .replace(
            'await wsTransport.connect(handlers);',
            'return;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Musicka server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!IS_VERCEL) {
  void createServer();
}
