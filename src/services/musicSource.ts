import type {
  LyricLine,
  LyricsData,
  SearchSourceFilter,
  StreamCandidate,
  Track,
} from '../types/music';
import { resolveApiUrl } from '../config/api';
import { getSavedCustomLyrics } from './database';
import { readPlayerPreferences } from './playerPrefs';

export interface MusicSourceProvider {
  readonly id: string;
  readonly label: string;
  getTrendingTracks(genre?: string, limit?: number): Promise<Track[]>;
  searchTracks(query: string, limit?: number): Promise<Track[]>;
  resolveStreamUrl(track: Track): Promise<string>;
  getStreamCandidates?(track: Track): Promise<string[]>;
}

const AUDIUS_APP_NAME = 'MusickaWebPlayer';
const AUDIUS_FALLBACK_HOSTS = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];

const PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
];

const INVIDIOUS_INSTANCES: string[] = [];

// Note: Full-length audio stream resolution runs strictly server-side via /api/resolve-stream

let cachedAudiusHost: string | null = null;
let audiusHostCheckedAt = 0;
let lastHealthyPipedHost: string | null = null;
let lastHealthyInvidiousHost: string | null = null;

async function fetchWithTimeout(url: string, timeoutMs = 5500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFirstHealthyFromMirrors<T>(
  hosts: string[],
  buildUrl: (host: string) => string,
  validate: (data: T) => boolean,
  onHealthyHost?: (host: string) => void,
  timeoutMs = 4000,
  batchSize = 5
): Promise<{ host: string; data: T } | null> {
  for (let i = 0; i < hosts.length; i += batchSize) {
    const batch = hosts.slice(i, i + batchSize);
    try {
      const result = await Promise.any(
        batch.map(async (host) => {
          const res = await fetchWithTimeout(buildUrl(host), timeoutMs);
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const json = (await res.json()) as T;
          if (!validate(json)) {
            throw new Error('Invalid or empty mirror payload');
          }
          onHealthyHost?.(host);
          return { host, data: json };
        })
      );
      return result;
    } catch {
      // Try next mirror batch
    }
  }
  return null;
}

function orderMirrors(hosts: string[], preferred: string | null): string[] {
  if (!preferred || !hosts.includes(preferred)) return hosts;
  return [preferred, ...hosts.filter((h) => h !== preferred)];
}

async function getHealthyAudiusHost(): Promise<string> {
  const now = Date.now();
  if (cachedAudiusHost && now - audiusHostCheckedAt < 5 * 60 * 1000) {
    return cachedAudiusHost;
  }

  try {
    const res = await fetchWithTimeout('https://api.audius.co', 4000);
    if (res.ok) {
      const json = (await res.json()) as { data?: string[] };
      if (Array.isArray(json.data) && json.data.length > 0) {
        cachedAudiusHost = json.data[0].replace(/\/$/, '');
        audiusHostCheckedAt = now;
        return cachedAudiusHost;
      }
    }
  } catch {
    // Fall through to default discovery hosts
  }

  cachedAudiusHost = AUDIUS_FALLBACK_HOSTS[0];
  audiusHostCheckedAt = now;
  return cachedAudiusHost;
}

interface AudiusTrackPayload {
  id?: string;
  title?: string;
  genre?: string;
  duration?: number;
  play_count?: number;
  is_streamable?: boolean;
  artwork?: {
    '150x150'?: string;
    '480x480'?: string;
    '1000x1000'?: string;
  } | null;
  user?: {
    name?: string;
    handle?: string;
  } | null;
}

function mapAudiusTrack(raw: AudiusTrackPayload, host: string, query = ''): Track | null {
  if (!raw.id || !raw.title || raw.is_streamable === false) {
    return null;
  }
  const duration = typeof raw.duration === 'number' ? raw.duration : 0;
  const rawArtist = raw.user?.name?.trim() || raw.user?.handle || 'Independent Artist';
  if (!isCleanSingleTrack(raw.title, rawArtist, duration, query)) {
    return null;
  }

  const cleaned = cleanSpotifyTitleAndArtist(raw.title, rawArtist);
  const artwork =
    raw.artwork?.['480x480'] ||
    raw.artwork?.['1000x1000'] ||
    raw.artwork?.['150x150'] ||
    '';

  return {
    track_id: `audius_${raw.id}`,
    source: 'audius',
    title: cleaned.title,
    artist: cleaned.artist,
    artwork_url: artwork,
    stream_url: `${host}/v1/tracks/${encodeURIComponent(raw.id)}/stream?app_name=${AUDIUS_APP_NAME}`,
    duration,
    genre: raw.genre || 'Electronic',
    play_count: raw.play_count,
  };
}

export class AudiusMusicSource implements MusicSourceProvider {
  readonly id = 'audius';
  readonly label = 'Audius Discovery';

  async getTrendingTracks(genre?: string, limit = 20): Promise<Track[]> {
    const host = await getHealthyAudiusHost();
    const params = new URLSearchParams({
      app_name: AUDIUS_APP_NAME,
      limit: String(Math.min(50, limit * 2)),
    });
    if (genre && genre !== 'All') {
      params.set('genre', genre);
    }

    const endpoints = [host, ...AUDIUS_FALLBACK_HOSTS.filter((h) => h !== host)];
    for (const endpoint of endpoints) {
      try {
        const res = await fetchWithTimeout(
          `${endpoint}/v1/tracks/trending?${params.toString()}`,
          5500
        );
        if (!res.ok) continue;
        const json = (await res.json()) as { data?: AudiusTrackPayload[] };
        const tracks = (json.data || [])
          .map((item) => mapAudiusTrack(item, endpoint))
          .filter((item): item is Track => item !== null)
          .slice(0, limit);
        if (tracks.length > 0) {
          cachedAudiusHost = endpoint;
          return tracks;
        }
      } catch {
        // Try next discovery node
      }
    }
    throw new Error('Audius discovery endpoints unavailable');
  }

  async searchTracks(query: string, limit = 24): Promise<Track[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const host = await getHealthyAudiusHost();
    const params = new URLSearchParams({
      query: trimmed,
      app_name: AUDIUS_APP_NAME,
      limit: String(Math.min(50, limit * 2)),
    });

    const endpoints = [host, ...AUDIUS_FALLBACK_HOSTS.filter((h) => h !== host)];
    for (const endpoint of endpoints) {
      try {
        const res = await fetchWithTimeout(
          `${endpoint}/v1/tracks/search?${params.toString()}`,
          5500
        );
        if (!res.ok) continue;
        const json = (await res.json()) as { data?: AudiusTrackPayload[] };
        const tracks = (json.data || [])
          .map((item) => mapAudiusTrack(item, endpoint, trimmed))
          .filter((item): item is Track => item !== null)
          .slice(0, limit);
        cachedAudiusHost = endpoint;
        return tracks;
      } catch {
        // Try next discovery node
      }
    }
    throw new Error('Audius search endpoints unavailable');
  }

  async getStreamCandidates(track: Track): Promise<string[]> {
    const rawId = track.track_id.replace(/^audius_/, '');
    const host = await getHealthyAudiusHost();
    const candidates: string[] = [];
    if (track.stream_url) {
      candidates.push(track.stream_url);
    }
    for (const endpoint of [host, ...AUDIUS_FALLBACK_HOSTS]) {
      const url = `${endpoint}/v1/tracks/${encodeURIComponent(rawId)}/stream?app_name=${AUDIUS_APP_NAME}`;
      if (!candidates.includes(url)) {
        candidates.push(url);
      }
    }
    return candidates;
  }

  async resolveStreamUrl(track: Track): Promise<string> {
    const candidates = await this.getStreamCandidates(track);
    return candidates[0] || '';
  }
}

// ---------------------------------------------------------------------------
// YouTube Music Source via Piped & Invidious Public API Mirrors
// ---------------------------------------------------------------------------

interface PipedSearchItem {
  url?: string;
  type?: string;
  title?: string;
  thumbnail?: string;
  uploaderName?: string;
  duration?: number;
  views?: number;
}

interface PipedSearchResponse {
  items?: PipedSearchItem[];
}

interface PipedAudioStream {
  url?: string;
  mimeType?: string;
  codec?: string;
  bitrate?: number;
  quality?: string;
  videoOnly?: boolean;
}

interface PipedStreamsResponse {
  audioStreams?: PipedAudioStream[];
}

interface InvidiousSearchItem {
  type?: string;
  videoId?: string;
  title?: string;
  author?: string;
  lengthSeconds?: number;
  viewCount?: number;
  liveNow?: boolean;
  videoThumbnails?: Array<{ url?: string; quality?: string; width?: number }>;
}

interface InvidiousAdaptiveFormat {
  url?: string;
  type?: string;
  itag?: string;
  bitrate?: string;
}

interface InvidiousFormatStream {
  url?: string;
  type?: string;
  itag?: string;
}

interface InvidiousVideoResponse {
  adaptiveFormats?: InvidiousAdaptiveFormat[];
  formatStreams?: InvidiousFormatStream[];
}

function extractYouTubeVideoId(urlOrId?: string): string | null {
  if (!urlOrId) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(urlOrId)) return urlOrId;
  const queryMatch = urlOrId.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (queryMatch) return queryMatch[1];
  const pathMatch = urlOrId.match(/(?:youtu\.be\/|\/vi\/|\/watch\/)([a-zA-Z0-9_-]{11})/);
  return pathMatch ? pathMatch[1] : null;
}

const MIN_SINGLE_DURATION_SEC = 45;
const MIN_FULL_STREAM_DURATION_SEC = 61; // Strictly > 60s to skip 30s preview clips
const MAX_SINGLE_DURATION_SEC = 480; // 8 minutes max to block mixes, DJ sets, & podcasts

const FORBIDDEN_SINGLE_RULES: Array<{ pattern: RegExp; allowIfQueryMatches: RegExp }> = [
  { pattern: /\bnon[\s-]*stop\b/i, allowIfQueryMatches: /\bnon[\s-]*stop\b/i },
  { pattern: /\bcompilation\b/i, allowIfQueryMatches: /\bcompilation\b/i },
  { pattern: /\bmegamix\b/i, allowIfQueryMatches: /\bmegamix\b/i },
  { pattern: /\bplaylist\b/i, allowIfQueryMatches: /\bplaylist\b/i },
  { pattern: /\bmedley\b/i, allowIfQueryMatches: /\bmedley\b/i },
  { pattern: /\bfull\s+album\b/i, allowIfQueryMatches: /\bfull\s+album\b/i },
  { pattern: /\b(\d+\s*(hr|hrs|hour|hours)|1\s*h\b|hour\s*loop)\b/i, allowIfQueryMatches: /\b(\d+\s*(hr|hrs|hour|hours)|hour)\b/i },
  { pattern: /\bslowed\b/i, allowIfQueryMatches: /\bslowed\b/i },
  { pattern: /\breverb\b/i, allowIfQueryMatches: /\breverb\b/i },
  { pattern: /\bsped\s*up\b/i, allowIfQueryMatches: /\bsped\s*up\b/i },
  { pattern: /\b8d(\s+audio)?\b/i, allowIfQueryMatches: /\b8d\b/i },
  { pattern: /\bnightcore\b/i, allowIfQueryMatches: /\bnightcore\b/i },
  { pattern: /\bbass\s*boosted\b/i, allowIfQueryMatches: /\bbass\s*boosted\b/i },
  { pattern: /\bmashup\b/i, allowIfQueryMatches: /\bmashup\b/i },
  { pattern: /\bdj\s*(set|mix)\b/i, allowIfQueryMatches: /\b(dj|mix)\b/i },
  { pattern: /\bmix\b/i, allowIfQueryMatches: /\b(mix|remix|megamix)\b/i },
  { pattern: /\b(remix|bootleg|vip\s*mix|club\s*mix|lo-?fi\s*flip)\b/i, allowIfQueryMatches: /\b(remix|bootleg|mix)\b/i },
  { pattern: /\b(podcast|episode|ep\.?\s*\d+|interview|reaction|tutorial|unboxing|vlog|teaser|trailer|shorts|#shorts|fancam|karaoke|instrumental\s*version|making\s*of|behind\s*the\s*scenes)\b/i, allowIfQueryMatches: /\b(podcast|interview|reaction|tutorial|karaoke|instrumental)\b/i },
  { pattern: /\b(cover\s*by|guitar\s*cover|piano\s*cover|drum\s*cover|violin\s*cover|ukulele\s*cover)\b/i, allowIfQueryMatches: /\bcover\b/i },
];

const NON_MUSIC_CHANNEL_REGEX = /\b(reacts|gaming|clips|memes|podcast|news|tv)\b/i;
const PROMO_CHANNEL_REGEX = /\b(records|recordings|music|entertainment|viva|star\s*music|universal|warner|sony|wish\s*107|vevo|official|promo|radio|channel)\b/i;

function isCleanSingleTrack(
  title: string,
  artistOrUploader: string,
  duration: number,
  query = ''
): boolean {
  if (!title.trim()) return false;
  if (!Number.isFinite(duration) || duration < MIN_SINGLE_DURATION_SEC || duration > MAX_SINGLE_DURATION_SEC) {
    return false;
  }

  const lowerQuery = query.toLowerCase();
  for (const rule of FORBIDDEN_SINGLE_RULES) {
    if (rule.pattern.test(title) && !rule.allowIfQueryMatches.test(lowerQuery)) {
      return false;
    }
  }

  if (NON_MUSIC_CHANNEL_REGEX.test(artistOrUploader) && !/\b(podcast|tv)\b/i.test(lowerQuery)) {
    return false;
  }

  return true;
}

function cleanYouTubeArtist(name?: string): string {
  if (!name) return 'Musicka Artist';
  return name.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim() || 'Musicka Artist';
}

function cleanSpotifyTitleAndArtist(rawTitle: string, rawArtist: string): { title: string; artist: string } {
  let artist = cleanYouTubeArtist(rawArtist);
  let title = rawTitle
    .replace(/\s*\|\s*(official|lyric|audio|music\s*video|wish\s*107\.5|visualizer|4k|hd).*$/i, '')
    .replace(/\s*[\[(]\s*(official\s*(music\s*video|lyric\s*video|video|audio|visualizer)|lyric\s*video|lyrics?|audio|visualizer|4k|hd|hq|explicit|clean|auto-generated)\s*[\])]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip redundant "Artist - Title" prefix or promote clean Artist when uploader is a record label
  const dashIdx = title.indexOf(' - ');
  if (dashIdx > 1 && dashIdx < title.length - 3) {
    const left = title.slice(0, dashIdx).trim();
    const right = title.slice(dashIdx + 3).trim();
    const rightIsDescriptor = /^(remaster|acoustic|live|radio\s*edit|instrumental|part\s*\d|pt\.?\s*\d)/i.test(right);
    if (!rightIsDescriptor && left.length <= 42) {
      const lowerLeft = left.toLowerCase();
      const lowerArtist = artist.toLowerCase();
      if (lowerArtist.includes(lowerLeft) || lowerLeft.includes(lowerArtist)) {
        title = right;
      } else if (PROMO_CHANNEL_REGEX.test(rawArtist) || artist === 'Musicka Artist') {
        artist = left;
        title = right;
      }
    }
  }

  return {
    title: title || rawTitle.trim(),
    artist: artist || rawArtist.trim(),
  };
}

function scoreAudioMimeAndBitrate(mimeType = '', bitrate = 0): number {
  const lower = mimeType.toLowerCase();
  let score = 0;
  // Prefer AAC/MP4 for universal cross-browser <audio> support, followed by WebM/Opus
  if (lower.includes('audio/mp4') || lower.includes('mp4a')) score += 1000;
  else if (lower.includes('audio/webm') || lower.includes('opus')) score += 700;
  else if (lower.startsWith('audio/')) score += 400;

  // Prefer crisp 96k-192k bitrates over tiny 48k or huge streams
  if (bitrate >= 96000 && bitrate <= 256000) score += 300;
  else if (bitrate >= 48000) score += 150;
  score += Math.min(200, Math.round(bitrate / 1000));
  return score;
}

function isOfficialTopicOrArtist(uploaderName = ''): boolean {
  return / - Topic$/i.test(uploaderName) || /\b(vevo|official|records|recordings|music)\b/i.test(uploaderName);
}

function mapPipedSearchItems(
  items: PipedSearchItem[],
  limit: number,
  genreHint?: string,
  query = ''
): Track[] {
  const candidates: Array<{ track: Track; priority: number }> = [];

  for (const item of items) {
    if (item.type && item.type !== 'stream') continue;
    const videoId = extractYouTubeVideoId(item.url);
    if (!videoId || !item.title) continue;

    const duration = typeof item.duration === 'number' ? item.duration : 0;
    const uploader = item.uploaderName || '';
    if (!isCleanSingleTrack(item.title, uploader, duration, query)) continue;

    const cleaned = cleanSpotifyTitleAndArtist(item.title, uploader);
    const official = isOfficialTopicOrArtist(uploader);
    candidates.push({
      priority: official ? 2 : 1,
      track: {
        track_id: `yt_${videoId}`,
        source: 'youtube',
        title: cleaned.title,
        artist: cleaned.artist,
        artwork_url: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        stream_url: '', // Dynamically extracted per playback session so signed CDN URLs never expire
        duration,
        genre: genreHint && genreHint !== 'All' ? genreHint : undefined,
        play_count: item.views,
      },
    });
  }

  // Rank official Topic / artist releases first, then slice to requested limit
  return candidates
    .sort((a, b) => b.priority - a.priority)
    .slice(0, limit)
    .map((c) => c.track);
}

function mapInvidiousSearchItems(
  items: InvidiousSearchItem[],
  limit: number,
  genreHint?: string,
  query = '',
  allowLooserMatch = false
): Track[] {
  const candidates: Array<{ track: Track; priority: number }> = [];

  for (const item of items) {
    if ((item.type && item.type !== 'video') || item.liveNow) continue;
    const videoId = extractYouTubeVideoId(item.videoId);
    if (!videoId || !item.title) continue;

    const duration = typeof item.lengthSeconds === 'number' ? item.lengthSeconds : 0;
    const author = item.author || '';
    if (!isCleanSingleTrack(item.title, author, duration, query)) continue;
    if (allowLooserMatch && duration < MIN_FULL_STREAM_DURATION_SEC) continue;

    const official = isOfficialTopicOrArtist(author);
    const hasAudioSignal = /\b(official\s*(audio|music|lyric)|lyric|audio|topic|vevo|auto-generated)\b/i.test(
      `${item.title} ${author}`
    );
    if (!allowLooserMatch && !official && !hasAudioSignal) continue;

    const cleaned = cleanSpotifyTitleAndArtist(item.title, author);
    const thumb =
      item.videoThumbnails?.find((t) => t.quality === 'medium' || t.quality === 'high')?.url ||
      item.videoThumbnails?.[0]?.url ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    candidates.push({
      priority: official ? 3 : hasAudioSignal ? 2 : 1,
      track: {
        track_id: `yt_${videoId}`,
        source: 'youtube',
        title: cleaned.title,
        artist: cleaned.artist,
        artwork_url: thumb.startsWith('/') ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : thumb,
        stream_url: '',
        duration,
        genre: genreHint && genreHint !== 'All' ? genreHint : undefined,
        play_count: item.viewCount,
      },
    });
  }

  return candidates
    .sort((a, b) => b.priority - a.priority)
    .slice(0, limit)
    .map((c) => c.track);
}

function sortIndividualSongsFirst(tracks: Track[]): Track[] {
  return [...tracks].sort((a, b) => {
    const aIsSong = a.duration >= 90 && a.duration <= 360 ? 2 : a.duration >= MIN_SINGLE_DURATION_SEC && a.duration <= MAX_SINGLE_DURATION_SEC ? 1 : 0;
    const bIsSong = b.duration >= 90 && b.duration <= 360 ? 2 : b.duration >= MIN_SINGLE_DURATION_SEC && b.duration <= MAX_SINGLE_DURATION_SEC ? 1 : 0;
    return bIsSong - aIsSong;
  });
}

const GENRE_TRENDING_QUERIES: Record<string, string> = {
  All: 'top global pop OPM hits official audio',
  OPM: 'OPM hits Tagalog songs official audio',
  Pop: 'top pop hits official audio',
  'R&B': 'R&B soul hits official audio',
  Electronic: 'electronic melodic house official audio',
  'Lo-Fi': 'lofi chill beats study music',
  'Hip-Hop/Rap': 'hip hop rap hits official audio',
  Indie: 'indie alternative songs official audio',
  Rock: 'modern rock hits official audio',
  Jazz: 'modern jazz quartet instrumental',
  Ambient: 'ambient electronic soundscape',
};

const AUDIUS_GENRE_MAP: Record<string, { trendingGenre?: string; searchQuery?: string; matchKeywords: string[] }> = {
  All: { trendingGenre: 'All', matchKeywords: [] },
  OPM: { searchQuery: 'OPM', matchKeywords: ['opm', 'pinoy', 'tagalog', 'filipino', 'manila', 'harana'] },
  Pop: { trendingGenre: 'Pop', matchKeywords: ['pop'] },
  'R&B': { trendingGenre: 'R&B/Soul', matchKeywords: ['r&b', 'soul', 'rnb'] },
  Electronic: { trendingGenre: 'Electronic', matchKeywords: ['electronic', 'house', 'techno', 'edm', 'dance', 'synth'] },
  'Lo-Fi': { searchQuery: 'lo-fi chill beats', matchKeywords: ['lo-fi', 'lofi', 'chill', 'beats', 'hip-hop', 'instrumental'] },
  'Hip-Hop/Rap': { trendingGenre: 'Hip-Hop/Rap', matchKeywords: ['hip-hop', 'rap', 'trap'] },
  Indie: { searchQuery: 'indie pop alternative', matchKeywords: ['indie', 'alternative', 'pop', 'rock', 'folk'] },
  Rock: { trendingGenre: 'Rock', matchKeywords: ['rock', 'alt', 'punk', 'metal', 'indie'] },
  Jazz: { trendingGenre: 'Jazz', matchKeywords: ['jazz', 'blues', 'fusion'] },
  Ambient: { trendingGenre: 'Ambient', matchKeywords: ['ambient', 'chill', 'electronic', 'classical', 'soundtrack'] },
};


function matchesRequestedGenre(track: Track, genre: string): boolean {
  if (!genre || genre === 'All') return true;
  const spec = AUDIUS_GENRE_MAP[genre];
  if (!spec || spec.matchKeywords.length === 0) return true;
  const haystack = `${track.genre || ''} ${track.title} ${track.artist}`.toLowerCase();
  return spec.matchKeywords.some((kw) => haystack.includes(kw));
}

export class YouTubeMusicSource implements MusicSourceProvider {
  readonly id = 'youtube';
  readonly label = 'YouTube Music (Piped / Invidious)';

  private streamCandidateCache = new Map<string, { urls: string[]; fetchedAt: number }>();

  async getTrendingTracks(genre = 'All', limit = 14): Promise<Track[]> {
    const query = GENRE_TRENDING_QUERIES[genre] || `${genre} songs official audio`;
    const tracks = await this.searchTracks(query, limit + 4, genre);
    if (tracks.length === 0) {
      throw new Error('YouTube Music mirrors unavailable for genre');
    }
    return sortIndividualSongsFirst(tracks).slice(0, limit);
  }

  async searchTracks(query: string, limit = 16, genreHint?: string): Promise<Track[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const pipedMirrors = orderMirrors(PIPED_INSTANCES, lastHealthyPipedHost);
    const invidiousMirrors = orderMirrors(INVIDIOUS_INSTANCES, lastHealthyInvidiousHost);

    // Query Piped music_songs, Piped videos, and Invidious in parallel so YouTube Music Search always finds playable streams
    const [pipedMusicRes, pipedVideoRes, invidiousRes] = await Promise.all([
      fetchFirstHealthyFromMirrors<PipedSearchResponse>(
        pipedMirrors,
        (host) => `${host}/search?q=${encodeURIComponent(trimmed)}&filter=music_songs`,
        (json) =>
          Array.isArray(json.items) &&
          mapPipedSearchItems(json.items, limit, genreHint, trimmed).filter(
            (t) => t.duration >= MIN_FULL_STREAM_DURATION_SEC
          ).length > 0,
        (host) => {
          lastHealthyPipedHost = host;
        },
        4000,
        5
      ),
      fetchFirstHealthyFromMirrors<PipedSearchResponse>(
        pipedMirrors,
        (host) => `${host}/search?q=${encodeURIComponent(trimmed)}&filter=videos`,
        (json) =>
          Array.isArray(json.items) &&
          mapPipedSearchItems(json.items, limit, genreHint, trimmed).filter(
            (t) => t.duration >= MIN_FULL_STREAM_DURATION_SEC
          ).length > 0,
        (host) => {
          lastHealthyPipedHost = host;
        },
        4000,
        5
      ),
      fetchFirstHealthyFromMirrors<InvidiousSearchItem[]>(
        invidiousMirrors,
        (host) => `${host}/api/v1/search?q=${encodeURIComponent(trimmed)}&type=video`,
        (json) =>
          Array.isArray(json) &&
          mapInvidiousSearchItems(json, limit, genreHint, trimmed, true).length > 0,
        (host) => {
          lastHealthyInvidiousHost = host;
        },
        4000,
        5
      ),
    ]);

    const combined: Track[] = [];
    const seenIds = new Set<string>();
    const addTracks = (list: Track[]) => {
      for (const item of list) {
        if (item.duration < MIN_FULL_STREAM_DURATION_SEC) continue;
        if (!seenIds.has(item.track_id)) {
          seenIds.add(item.track_id);
          combined.push(item);
        }
      }
    };

    if (pipedMusicRes?.data.items) {
      addTracks(mapPipedSearchItems(pipedMusicRes.data.items, limit, genreHint, trimmed));
    }
    if (invidiousRes?.data) {
      addTracks(mapInvidiousSearchItems(invidiousRes.data, limit, genreHint, trimmed, true));
    }
    if (pipedVideoRes?.data.items) {
      addTracks(mapPipedSearchItems(pipedVideoRes.data.items, limit, genreHint, trimmed));
    }

    if (combined.length > 0) {
      return combined.slice(0, limit);
    }

    throw new Error('All YouTube Music (Piped/Invidious) mirrors unreachable');
  }

  /**
   * Looser search specifically for full-length stream resolution (>60s) across Piped & Invidious mirrors.
   */
  async searchForFullStreamMatch(query: string, limit = 14): Promise<Track[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const pipedMirrors = orderMirrors(PIPED_INSTANCES, lastHealthyPipedHost);
    const invidiousMirrors = orderMirrors(INVIDIOUS_INSTANCES, lastHealthyInvidiousHost);

    const [pipedMusicRes, invidiousRes, pipedVideosRes] = await Promise.all([
      fetchFirstHealthyFromMirrors<PipedSearchResponse>(
        pipedMirrors,
        (host) => `${host}/search?q=${encodeURIComponent(trimmed)}&filter=music_songs`,
        (json) =>
          Array.isArray(json.items) &&
          mapPipedSearchItems(json.items, limit, undefined, trimmed).some(
            (t) => t.duration >= MIN_FULL_STREAM_DURATION_SEC
          ),
        (host) => {
          lastHealthyPipedHost = host;
        },
        4000,
        5
      ),
      fetchFirstHealthyFromMirrors<InvidiousSearchItem[]>(
        invidiousMirrors,
        (host) => `${host}/api/v1/search?q=${encodeURIComponent(trimmed)}&type=video`,
        (json) =>
          Array.isArray(json) &&
          mapInvidiousSearchItems(json, limit, undefined, trimmed, true).length > 0,
        (host) => {
          lastHealthyInvidiousHost = host;
        },
        4000,
        5
      ),
      fetchFirstHealthyFromMirrors<PipedSearchResponse>(
        pipedMirrors,
        (host) => `${host}/search?q=${encodeURIComponent(trimmed)}&filter=videos`,
        (json) =>
          Array.isArray(json.items) &&
          mapPipedSearchItems(json.items, limit, undefined, trimmed).some(
            (t) => t.duration >= MIN_FULL_STREAM_DURATION_SEC
          ),
        (host) => {
          lastHealthyPipedHost = host;
        },
        4000,
        5
      ),
    ]);

    const merged: Track[] = [];
    const seen = new Set<string>();
    const pushList = (list: Track[]) => {
      for (const t of list) {
        if (t.duration < MIN_FULL_STREAM_DURATION_SEC) continue;
        if (!seen.has(t.track_id)) {
          seen.add(t.track_id);
          merged.push(t);
        }
      }
    };

    if (pipedMusicRes?.data.items) {
      pushList(mapPipedSearchItems(pipedMusicRes.data.items, limit, undefined, trimmed));
    }
    if (invidiousRes?.data) {
      pushList(mapInvidiousSearchItems(invidiousRes.data, limit, undefined, trimmed, true));
    }
    if (pipedVideosRes?.data.items) {
      pushList(mapPipedSearchItems(pipedVideosRes.data.items, limit, undefined, trimmed));
    }

    return merged;
  }

  async getStreamCandidates(track: Track): Promise<string[]> {
    const videoId = track.track_id.replace(/^yt_/, '');
    if (!videoId) return [];

    // Cached for 20 minutes so repeated replays are instant while avoiding expired URLs
    const cached = this.streamCandidateCache.get(videoId);
    if (cached && Date.now() - cached.fetchedAt < 20 * 60 * 1000 && cached.urls.length > 0) {
      return cached.urls;
    }

    const pipedMirrors = orderMirrors(PIPED_INSTANCES, lastHealthyPipedHost);
    const invidiousMirrors = orderMirrors(INVIDIOUS_INSTANCES, lastHealthyInvidiousHost);

    // Query updated Invidious & Piped instances in parallel with strict 4-second timeout per mirror
    const [pipedResult, invidiousResult] = await Promise.all([
      fetchFirstHealthyFromMirrors<PipedStreamsResponse>(
        pipedMirrors,
        (host) => `${host}/streams/${encodeURIComponent(videoId)}`,
        (json) =>
          Array.isArray(json.audioStreams) &&
          json.audioStreams.some(
            (s) =>
              Boolean(s.url) &&
              (!s.mimeType ||
                s.mimeType.toLowerCase().includes('audio/mp4') ||
                s.mimeType.toLowerCase().includes('audio/webm') ||
                s.mimeType.toLowerCase().startsWith('audio/'))
          ),
        (host) => {
          lastHealthyPipedHost = host;
        },
        4000,
        5
      ),
      fetchFirstHealthyFromMirrors<InvidiousVideoResponse>(
        invidiousMirrors,
        (host) => `${host}/api/v1/videos/${encodeURIComponent(videoId)}`,
        (json) =>
          (Array.isArray(json.adaptiveFormats) &&
            json.adaptiveFormats.some(
              (f) =>
                (Boolean(f.url) || Boolean(f.itag)) &&
                Boolean(
                  f.type?.toLowerCase().includes('audio/mp4') ||
                    f.type?.toLowerCase().includes('audio/webm') ||
                    f.type?.toLowerCase().startsWith('audio/')
                )
            )) ||
          (Array.isArray(json.formatStreams) && json.formatStreams.some((f) => Boolean(f.url))),
        (host) => {
          lastHealthyInvidiousHost = host;
        },
        4000,
        5
      ),
    ]);

    const candidateUrls: string[] = [];
    const pushUrl = (url?: string) => {
      if (url && /^https?:\/\//i.test(url) && !candidateUrls.includes(url)) {
        candidateUrls.push(url);
      }
    };

    // Rank Piped audio/mp4 & audio/webm streams first (proxied by Piped for browser playback)
    if (pipedResult?.data.audioStreams) {
      const sortedPiped = [...pipedResult.data.audioStreams]
        .filter((s) => Boolean(s.url) && (!s.mimeType || s.mimeType.toLowerCase().startsWith('audio/')))
        .sort(
          (a, b) =>
            scoreAudioMimeAndBitrate(b.mimeType, b.bitrate) -
            scoreAudioMimeAndBitrate(a.mimeType, a.bitrate)
        );
      for (const stream of sortedPiped.slice(0, 3)) {
        pushUrl(stream.url);
      }
    }

    // Add Invidious local-proxied streams & extracted audio/mp4 / audio/webm adaptive formats
    if (invidiousResult?.data) {
      const audioFormats = (invidiousResult.data.adaptiveFormats || [])
        .filter((f) => f.type?.toLowerCase().startsWith('audio/') && (f.url || f.itag))
        .sort(
          (a, b) =>
            scoreAudioMimeAndBitrate(b.type, Number(b.bitrate || 0)) -
            scoreAudioMimeAndBitrate(a.type, Number(a.bitrate || 0))
        );

      for (const fmt of audioFormats.slice(0, 2)) {
        if (fmt.itag) {
          pushUrl(
            `${invidiousResult.host}/latest_version?id=${encodeURIComponent(videoId)}&itag=${encodeURIComponent(fmt.itag)}&local=true`
          );
        }
        pushUrl(fmt.url);
      }

      for (const fmt of (invidiousResult.data.formatStreams || []).slice(0, 2)) {
        if (fmt.itag) {
          pushUrl(
            `${invidiousResult.host}/latest_version?id=${encodeURIComponent(videoId)}&itag=${encodeURIComponent(fmt.itag)}&local=true`
          );
        }
        pushUrl(fmt.url);
      }
    }

    if (candidateUrls.length > 0) {
      this.streamCandidateCache.set(videoId, { urls: candidateUrls, fetchedAt: Date.now() });
    }

    return candidateUrls;
  }

  async resolveStreamUrl(track: Track): Promise<string> {
    const candidates = await this.getStreamCandidates(track);
    if (candidates.length === 0) {
      throw new Error(`No audio streams resolved for "${track.title}"`);
    }
    return candidates[0];
  }
}


function parseLrcTimestamp(minStr: string, secStr: string, fracRaw?: string): number {
  const minutes = parseInt(minStr, 10);
  const seconds = parseInt(secStr, 10);
  const frac = fracRaw
    ? parseInt(fracRaw, 10) / (fracRaw.length === 3 ? 1000 : fracRaw.length === 2 ? 100 : 10)
    : 0;
  return minutes * 60 + seconds + frac;
}

function parseLrcTimestampWithHours(hourStr: string, minStr: string, secStr: string, fracRaw?: string): number {
  return parseInt(hourStr, 10) * 3600 + parseLrcTimestamp(minStr, secStr, fracRaw);
}

function parseEnhancedWords(rawContent: string): { text: string; words?: Array<{ time: number; text: string }> } {
  const wordTimeRegex = /<\s*(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\s*>/g;
  const wordMatches = [...rawContent.matchAll(wordTimeRegex)];
  if (wordMatches.length === 0) {
    return { text: rawContent.trim() };
  }

  const words: Array<{ time: number; text: string }> = [];
  for (let i = 0; i < wordMatches.length; i++) {
    const match = wordMatches[i];
    const startIdx = (match.index ?? 0) + match[0].length;
    const endIdx = i + 1 < wordMatches.length ? (wordMatches[i + 1].index ?? rawContent.length) : rawContent.length;
    const segment = rawContent.slice(startIdx, endIdx).replace(wordTimeRegex, '').trim();
    if (!segment) continue;
    words.push({
      time: parseLrcTimestamp(match[1], match[2], match[3]),
      text: segment,
    });
  }

  const cleanText = rawContent.replace(wordTimeRegex, '').replace(/\s+/g, ' ').trim();
  return {
    text: cleanText,
    words: words.length > 0 ? words : undefined,
  };
}

export function parseLrcText(lrc: string): LyricLine[] {
  const normalized = lrc.replace(/［/g, '[').replace(/］/g, ']');
  const lines = normalized.split(/\r?\n/);
  const parsed: LyricLine[] = [];
  // Matches [mm:ss], [mm:ss.xx], [mm:ss:xxx], [hh:mm:ss.xx], with optional whitespace inside brackets
  const timeRegex = /\[\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\s*\]/g;
  const offsetRegex = /^\[\s*offset\s*:\s*([+-]?\d+)\s*\]$/i;
  const metadataRegex = /^\[\s*(?:ar|ti|al|au|by|length|re|ve|id|#)\s*:[^\]]*\]$/i;

  // Support global LRC [offset:±ms] header (positive shifts lyrics earlier)
  let globalOffsetSec = 0;
  for (const raw of lines) {
    const offsetMatch = raw.trim().match(offsetRegex);
    if (offsetMatch) {
      globalOffsetSec = parseInt(offsetMatch[1], 10) / 1000;
      break;
    }
  }

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine || offsetRegex.test(trimmedLine) || metadataRegex.test(trimmedLine)) continue;

    const matches = [...trimmedLine.matchAll(timeRegex)];
    if (matches.length === 0) continue;
    const withoutLineTags = trimmedLine.replace(timeRegex, '').trim();
    if (!withoutLineTags) continue;

    const { text, words } = parseEnhancedWords(withoutLineTags);
    if (!text) continue;

    for (const match of matches) {
      const baseTime =
        match[1] !== undefined
          ? parseLrcTimestampWithHours(match[1], match[2], match[3], match[4])
          : parseLrcTimestamp(match[2], match[3], match[4]);
      const adjustedTime = Math.max(0, baseTime - globalOffsetSec);
      const adjustedWords = words?.map((w) => ({
        time: Math.max(0, w.time - globalOffsetSec),
        text: w.text,
      }));
      parsed.push(adjustedWords ? { time: adjustedTime, text, words: adjustedWords } : { time: adjustedTime, text });
    }
  }

  return parsed.sort((a, b) => a.time - b.time);
}

export function buildLyricsDataFromText(rawText: string, source: 'lrc' | 'manual'): LyricsData {
  const synced = parseLrcText(rawText);
  // Keep synced LRC lines strictly separated from plain lyrics.
  // When no [mm:ss.xx] timestamps are found, treat content as static plain lyrics.
  return {
    synced,
    plain: synced.length > 0 ? null : rawText.trim() || null,
    source,
    rawText,
  };
}

function cleanTrackQueryPart(input: string): string {
  return input
    .replace(/\((official|lyric|audio|video|visualizer|explicit|clean|remastered|feat\.?|ft\.?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const lyricsCache = new Map<string, { data: LyricsData; cachedAt: number }>();
const LYRICS_EMPTY_CACHE_TTL_MS = 60 * 1000;

export function clearTrackLyricsCache(trackId: string): void {
  lyricsCache.delete(trackId);
}

interface LrcLibItem {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

function pickBestLrcLibMatch(
  list: LrcLibItem[],
  cleanTitle: string,
  cleanArtist: string,
  targetDuration: number
): LrcLibItem | null {
  if (!Array.isArray(list) || list.length === 0) return null;
  const normTitle = normalizeTitleKey(cleanTitle);
  const normArtist = normalizeTitleKey(cleanArtist);

  const scored = list
    .map((item) => {
      const syncedCount = item.syncedLyrics ? parseLrcText(item.syncedLyrics).length : 0;
      const hasPlain = Boolean(item.plainLyrics?.trim());
      if (syncedCount === 0 && !hasPlain) return null;

      let score = syncedCount > 0 ? 1000 : 0;
      const itemTitle = normalizeTitleKey(item.trackName || '');
      const itemArtist = normalizeTitleKey(item.artistName || '');
      if (normTitle && itemTitle === normTitle) score += 200;
      else if (normTitle && (itemTitle.includes(normTitle) || normTitle.includes(itemTitle))) score += 100;
      if (normArtist && itemArtist === normArtist) score += 150;
      else if (normArtist && (itemArtist.includes(normArtist) || normArtist.includes(itemArtist))) score += 75;

      if (targetDuration > 0 && typeof item.duration === 'number' && item.duration > 0) {
        const diff = Math.abs(item.duration - targetDuration);
        if (diff <= 3) score += 120;
        else if (diff <= 10) score += 60;
        else if (diff <= 20) score += 20;
        else score -= Math.min(200, diff);
      }

      return { item, score, syncedCount };
    })
    .filter((entry): entry is { item: LrcLibItem; score: number; syncedCount: number } => entry !== null)
    .sort((a, b) => b.score - a.score);

  return scored[0]?.item || null;
}

export async function fetchTrackLyrics(track: Track): Promise<LyricsData> {
  const customRaw = await getSavedCustomLyrics(track.track_id);
  if (customRaw && customRaw.trim()) {
    const manualData = buildLyricsDataFromText(customRaw, 'manual');
    lyricsCache.set(track.track_id, { data: manualData, cachedAt: Date.now() });
    return manualData;
  }

  const cached = lyricsCache.get(track.track_id);
  if (cached) {
    const isEmpty = cached.data.synced.length === 0 && !cached.data.plain;
    if (!isEmpty || Date.now() - cached.cachedAt < LYRICS_EMPTY_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const cleanTitle = cleanTrackQueryPart(track.title) || track.title;
  const cleanArtist = cleanTrackQueryPart(track.artist) || track.artist;
  const targetDuration = track.duration || 0;
  let fallbackPlain: LyricsData | null = null;
  let anyNetworkSuccess = false;

  try {
    // 1. Try exact LRCLIB /api/get; return immediately only if it has synced lyrics
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist,
    });
    if (targetDuration > 0) {
      params.set('duration', String(Math.round(targetDuration)));
    }
    const res = await fetchWithTimeout(`https://lrclib.net/api/get?${params.toString()}`, 4500);
    if (res.ok) {
      anyNetworkSuccess = true;
      const json = (await res.json()) as LrcLibItem;
      const synced = json.syncedLyrics ? parseLrcText(json.syncedLyrics) : [];
      if (synced.length > 0) {
        const data: LyricsData = {
          synced,
          plain: null,
          source: 'lrc',
          rawText: json.syncedLyrics || undefined,
        };
        lyricsCache.set(track.track_id, { data, cachedAt: Date.now() });
        return data;
      }
      if (json.plainLyrics?.trim()) {
        fallbackPlain = {
          synced: [],
          plain: json.plainLyrics.trim(),
          source: 'lrc',
          rawText: json.plainLyrics.trim(),
        };
      }
    }

    // 2. Search LRCLIB to find synced lyrics (even if /api/get returned plain-only)
    const searchParams = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist,
    });
    const searchRes = await fetchWithTimeout(
      `https://lrclib.net/api/search?${searchParams.toString()}`,
      4500
    );
    if (searchRes.ok) {
      anyNetworkSuccess = true;
      const list = (await searchRes.json()) as LrcLibItem[];
      const best = pickBestLrcLibMatch(list, cleanTitle, cleanArtist, targetDuration);
      if (best) {
        const synced = best.syncedLyrics ? parseLrcText(best.syncedLyrics) : [];
        if (synced.length > 0) {
          const data: LyricsData = {
            synced,
            plain: null,
            source: 'lrc',
            rawText: best.syncedLyrics || undefined,
          };
          lyricsCache.set(track.track_id, { data, cachedAt: Date.now() });
          return data;
        }
        if (!fallbackPlain && best.plainLyrics?.trim()) {
          fallbackPlain = {
            synced: [],
            plain: best.plainLyrics.trim(),
            source: 'lrc',
            rawText: best.plainLyrics.trim(),
          };
        }
      }
    }

    // 3. Fallback fuzzy query via LRCLIB ?q=... when artist formatting differs (e.g. collaborations)
    const qParams = new URLSearchParams({ q: `${cleanTitle} ${cleanArtist}`.trim() });
    const qRes = await fetchWithTimeout(`https://lrclib.net/api/search?${qParams.toString()}`, 4500);
    if (qRes.ok) {
      anyNetworkSuccess = true;
      const list = (await qRes.json()) as LrcLibItem[];
      const best = pickBestLrcLibMatch(list, cleanTitle, cleanArtist, targetDuration);
      if (best) {
        const synced = best.syncedLyrics ? parseLrcText(best.syncedLyrics) : [];
        if (synced.length > 0) {
          const data: LyricsData = {
            synced,
            plain: null,
            source: 'lrc',
            rawText: best.syncedLyrics || undefined,
          };
          lyricsCache.set(track.track_id, { data, cachedAt: Date.now() });
          return data;
        }
        if (!fallbackPlain && best.plainLyrics?.trim()) {
          fallbackPlain = {
            synced: [],
            plain: best.plainLyrics.trim(),
            source: 'lrc',
            rawText: best.plainLyrics.trim(),
          };
        }
      }
    }
  } catch {
    // Graceful fallback if offline or request failed
  }

  if (fallbackPlain) {
    lyricsCache.set(track.track_id, { data: fallbackPlain, cachedAt: Date.now() });
    return fallbackPlain;
  }

  const empty: LyricsData = { synced: [], plain: null, source: 'none' };
  if (anyNetworkSuccess) {
    lyricsCache.set(track.track_id, { data: empty, cachedAt: Date.now() });
  }
  return empty;
}

function normalizeTitleKey(input: string): string {
  return cleanTrackQueryPart(input)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeSignature(title: string, artist: string): string {
  const t = normalizeTitleKey(title);
  const a = normalizeTitleKey(artist);
  return `${t}::${a}`;
}

interface OfficialSongMeta {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl: string;
  previewUrl?: string;
  genre?: string;
  durationSec: number;
}

interface ITunesSearchResult {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  primaryGenreName?: string;
}

const ITUNES_GENRE_QUERIES: Record<string, Array<{ term: string; country: string }>> = {
  All: [
    { term: 'top hits pop', country: 'US' },
    { term: 'OPM hits', country: 'PH' },
  ],
  OPM: [
    { term: 'OPM hits', country: 'PH' },
    { term: 'Tagalog hits', country: 'PH' },
  ],
  Pop: [{ term: 'pop hits', country: 'US' }],
  'R&B': [{ term: 'R&B soul', country: 'US' }],
  Electronic: [{ term: 'electronic dance', country: 'US' }],
  'Lo-Fi': [{ term: 'lofi chill beats', country: 'US' }],
  'Hip-Hop/Rap': [{ term: 'hip hop rap', country: 'US' }],
  Indie: [{ term: 'indie pop alternative', country: 'US' }],
  Rock: [{ term: 'modern rock', country: 'US' }],
  Jazz: [{ term: 'modern jazz', country: 'US' }],
  Ambient: [{ term: 'ambient instrumental', country: 'US' }],
};

const itunesCache = new Map<string, { items: OfficialSongMeta[]; fetchedAt: number }>();
const itunesPreviewUrlCache = new Map<string, string>();

async function fetchITunesOfficialSongs(
  term: string,
  country = 'US',
  limit = 25,
  queryContext = ''
): Promise<OfficialSongMeta[]> {
  const cleanTerm = term.trim();
  if (!cleanTerm) return [];

  const cacheKey = `${country}::${cleanTerm.toLowerCase()}::${limit}`;
  const cached = itunesCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return cached.items;
  }

  try {
    const params = new URLSearchParams({
      media: 'music',
      entity: 'song',
      limit: String(limit),
      country,
      term: cleanTerm,
    });
    const res = await fetchWithTimeout(`https://itunes.apple.com/search?${params.toString()}`, 4500);
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: ITunesSearchResult[] };
    const items: OfficialSongMeta[] = [];

    for (const row of json.results || []) {
      if (row.kind !== 'song' || !row.trackName || !row.artistName) continue;
      const durationSec = Math.round((row.trackTimeMillis || 0) / 1000);
      if (!isCleanSingleTrack(row.trackName, row.artistName, durationSec, queryContext)) {
        continue;
      }
      const artworkUrl = (row.artworkUrl100 || '').replace(/\/100x100bb\./i, '/600x600bb.');
      const fallbackSlug = `${normalizeTitleKey(row.trackName)}_${normalizeTitleKey(row.artistName)}`;
      const trackId = row.trackId ? String(row.trackId) : fallbackSlug;
      const previewUrl = row.previewUrl?.trim() || undefined;
      if (previewUrl) {
        itunesPreviewUrlCache.set(`itunes_${trackId}`, previewUrl);
      }
      items.push({
        trackId,
        title: row.trackName.trim(),
        artist: row.artistName.trim(),
        album: row.collectionName?.trim() || undefined,
        artworkUrl,
        previewUrl,
        genre: row.primaryGenreName?.trim() || undefined,
        durationSec,
      });
    }

    itunesCache.set(cacheKey, { items, fetchedAt: Date.now() });
    return items;
  } catch {
    return [];
  }
}

function mapITunesSongToTrack(song: OfficialSongMeta, genreHint?: string): Track {
  return {
    track_id: `itunes_${song.trackId}`,
    source: 'itunes',
    title: song.title,
    artist: song.artist,
    artwork_url: song.artworkUrl,
    stream_url: '', // Multi-stage resolver resolves full stream or official preview on play
    preview_url: song.previewUrl,
    duration: song.durationSec,
    album: song.album,
    genre: genreHint && genreHint !== 'All' ? genreHint : song.genre,
  };
}

async function resolveITunesPreviewUrl(track: Track): Promise<string | null> {
  if (track.preview_url && /^https?:\/\//i.test(track.preview_url)) {
    itunesPreviewUrlCache.set(track.track_id, track.preview_url);
    return track.preview_url;
  }

  const cached = itunesPreviewUrlCache.get(track.track_id);
  if (cached) return cached;

  // Lookup by numeric iTunes trackId when available (e.g. saved Liked/Playlist tracks after reload)
  if (track.track_id.startsWith('itunes_')) {
    const numericId = track.track_id.replace(/^itunes_/, '');
    if (/^\d+$/.test(numericId)) {
      try {
        const res = await fetchWithTimeout(
          `https://itunes.apple.com/lookup?id=${encodeURIComponent(numericId)}`,
          3500
        );
        if (res.ok) {
          const json = (await res.json()) as { results?: ITunesSearchResult[] };
          const preview = json.results?.[0]?.previewUrl?.trim();
          if (preview && /^https?:\/\//i.test(preview)) {
            itunesPreviewUrlCache.set(track.track_id, preview);
            return preview;
          }
        }
      } catch {
        // Fall through to title/artist search
      }
    }
  }

  const cleanTitle = cleanTrackQueryPart(track.title) || track.title;
  const cleanArtist = cleanTrackQueryPart(track.artist) || track.artist;
  const results = await fetchITunesOfficialSongs(`${cleanTitle} ${cleanArtist}`, 'US', 5, cleanTitle);
  const match =
    findBestOfficialMatch(track, results) ||
    results.find((item) => Boolean(item.previewUrl));
  if (match?.previewUrl) {
    itunesPreviewUrlCache.set(track.track_id, match.previewUrl);
    return match.previewUrl;
  }

  return null;
}

async function fetchOfficialGenrePool(genre: string): Promise<OfficialSongMeta[]> {
  const specs = ITUNES_GENRE_QUERIES[genre] || [{ term: genre, country: 'US' }];
  const settled = await Promise.all(
    specs.map((s) => fetchITunesOfficialSongs(s.term, s.country, 25))
  );
  const deduped: OfficialSongMeta[] = [];
  const seen = new Set<string>();
  const maxLen = Math.max(0, ...settled.map((list) => list.length));
  for (let i = 0; i < maxLen; i++) {
    for (const list of settled) {
      const item = list[i];
      if (!item) continue;
      const sig = normalizeSignature(item.title, item.artist);
      if (sig.length > 4 && !seen.has(sig)) {
        seen.add(sig);
        deduped.push(item);
      }
    }
  }
  return deduped;
}

function findBestOfficialMatch(track: Track, pool: OfficialSongMeta[]): OfficialSongMeta | null {
  if (pool.length === 0) return null;
  const trackTitleKey = normalizeTitleKey(track.title);
  const trackArtistKey = normalizeTitleKey(track.artist);
  if (!trackTitleKey) return null;

  for (const official of pool) {
    const offTitleKey = normalizeTitleKey(official.title);
    const offArtistKey = normalizeTitleKey(official.artist);
    if (!offTitleKey || !offArtistKey) continue;

    const titleMatch =
      trackTitleKey === offTitleKey ||
      (trackTitleKey.length >= 5 &&
        offTitleKey.length >= 5 &&
        (trackTitleKey.includes(offTitleKey) || offTitleKey.includes(trackTitleKey)));

    if (!titleMatch) continue;

    const artistMatch =
      trackArtistKey === offArtistKey ||
      trackArtistKey.includes(offArtistKey) ||
      offArtistKey.includes(trackArtistKey);

    if (artistMatch) {
      return official;
    }
  }

  return null;
}

function enrichTracksWithOfficialMetadata(
  tracks: Track[],
  pool: OfficialSongMeta[],
  genreHint?: string
): Array<{ track: Track; isOfficialVerified: boolean }> {
  return tracks.map((track) => {
    const match = findBestOfficialMatch(track, pool);
    if (!match) {
      return {
        track: {
          ...track,
          genre:
            track.genre ||
            (genreHint && genreHint !== 'All' ? genreHint : undefined),
        },
        isOfficialVerified: false,
      };
    }

    return {
      track: {
        ...track,
        title: match.title,
        artist: match.artist,
        album: match.album || track.album,
        artwork_url: match.artworkUrl || track.artwork_url,
        genre:
          genreHint && genreHint !== 'All'
            ? genreHint
            : match.genre || track.genre,
      },
      isOfficialVerified: true,
    };
  });
}

function mergeTrackLists(groups: Track[][], maxTotal: number): Track[] {
  const merged: Track[] = [];
  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();

  const maxLen = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < maxLen && merged.length < maxTotal; i++) {
    for (const group of groups) {
      const track = group[i];
      if (!track) continue;
      if (seenIds.has(track.track_id)) continue;

      const sig = normalizeSignature(track.title, track.artist);
      if (sig.length > 4 && seenSignatures.has(sig)) continue;

      seenIds.add(track.track_id);
      seenSignatures.add(sig);
      merged.push(track);
      if (merged.length >= maxTotal) break;
    }
  }
  return merged;
}

function scoreDurationAndTitleMatch(candidate: Track, target: Track): number {
  const targetTitleKey = normalizeTitleKey(target.title);
  const candTitleKey = normalizeTitleKey(candidate.title);
  const targetArtistKey = normalizeTitleKey(target.artist);
  const candArtistKey = normalizeTitleKey(candidate.artist);

  let score = 0;
  if (targetTitleKey && candTitleKey) {
    if (candTitleKey === targetTitleKey) score += 200;
    else if (candTitleKey.includes(targetTitleKey) || targetTitleKey.includes(candTitleKey)) score += 120;
  }
  if (targetArtistKey && candArtistKey) {
    if (candArtistKey === targetArtistKey) score += 120;
    else if (candArtistKey.includes(targetArtistKey) || targetArtistKey.includes(candArtistKey)) score += 70;
  }

  const diff = Math.abs((candidate.duration || 0) - (target.duration || 0));
  if (diff <= 5) score += 260;
  else if (diff <= 15) score += 180 - diff * 5;
  else if (diff <= 35) score += 40 - diff;
  else score -= 120;

  return score;
}

function splitArtistTokens(artist: string): string[] {
  return cleanTrackQueryPart(artist)
    .toLowerCase()
    .split(/\s*(?:,|&|feat\.?|ft\.?|x|\band\b)\s*/i)
    .map((s) => s.replace(/[^a-z0-9]/g, ''))
    .filter((s) => s.length >= 2);
}

function isExactTitleAndArtistMatch(
  candTitle: string,
  candArtist: string,
  targetTitle: string,
  targetArtist: string,
  candDuration: number,
  targetDuration: number
): boolean {
  if (!Number.isFinite(candDuration) || candDuration < MIN_FULL_STREAM_DURATION_SEC) {
    return false;
  }

  const normCandTitle = normalizeTitleKey(candTitle);
  const normTargetTitle = normalizeTitleKey(targetTitle);
  if (!normCandTitle || !normTargetTitle || normCandTitle !== normTargetTitle) {
    return false;
  }

  const normCandArtist = normalizeTitleKey(candArtist);
  const normTargetArtist = normalizeTitleKey(targetArtist);
  const candArtists = splitArtistTokens(candArtist);
  const targetArtists = splitArtistTokens(targetArtist);

  const artistMatch =
    (Boolean(normCandArtist) && Boolean(normTargetArtist) && normCandArtist === normTargetArtist) ||
    targetArtists.some((ta) => candArtists.some((ca) => ca === ta));

  if (!artistMatch) return false;

  if (targetDuration > 0 && Math.abs(candDuration - targetDuration) > 25) {
    return false;
  }

  return true;
}

function tokenizeWords(input: string): string[] {
  return cleanTrackQueryPart(input)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function matchesLooserTitleAndDuration(candidate: Track, target: Track): boolean {
  if (!Number.isFinite(candidate.duration) || candidate.duration < MIN_FULL_STREAM_DURATION_SEC) {
    return false;
  }

  const candTitleKey = normalizeTitleKey(candidate.title);
  const targetTitleKey = normalizeTitleKey(target.title);
  if (!candTitleKey || !targetTitleKey) return false;

  // Substring match handles "Title (Lyric Video)", "Artist - Title", etc.
  if (candTitleKey.includes(targetTitleKey) || targetTitleKey.includes(candTitleKey)) {
    return true;
  }

  const targetWords = tokenizeWords(target.title);
  if (targetWords.length === 0) return false;
  const candHaystack = `${candidate.title} ${candidate.artist}`.toLowerCase();
  const matchedWords = targetWords.filter((w) => candHaystack.includes(w));
  return matchedWords.length / targetWords.length >= 0.5;
}

function rankLooserFullStreamCandidate(candidate: Track, target: Track): number {
  let score = scoreDurationAndTitleMatch(candidate, target);
  const durDiff =
    target.duration > 0 ? Math.abs((candidate.duration || 0) - target.duration) : 0;
  // Reward closest duration match strongly when duration > 60s
  if (durDiff <= 3) score += 350;
  else if (durDiff <= 10) score += 280 - durDiff * 6;
  else if (durDiff <= 25) score += 160 - durDiff * 3;
  else if (durDiff <= 45) score += 60 - durDiff;

  const targetWords = tokenizeWords(target.title);
  const candHaystack = `${candidate.title} ${candidate.artist}`.toLowerCase();
  const ratio =
    targetWords.length > 0
      ? targetWords.filter((w) => candHaystack.includes(w)).length / targetWords.length
      : 0;
  score += Math.round(ratio * 140);
  return score;
}

/**
 * Multi-Stage Audio Stream Resolver
 * 1. Query Audius (discoveryprovider.audius.co) & Jamendo for an exact title/artist MP3 match.
 * 2. Query updated Invidious & Piped mirrors (4s timeout/mirror) for direct audio/mp4 or audio/webm.
 * 3. Fall back to the track's official iTunes previewUrl so playback never stalls at 0:00.
 */
class CompositeMusicSource {
  readonly id = 'composite';
  readonly label = 'Musicka Multi-Stage Music Router';
  private youtube = new YouTubeMusicSource();
  private audius = new AudiusMusicSource();
  private resolvedFullStreamCache = new Map<
    string,
    { candidates: StreamCandidate[]; fetchedAt: number }
  >();
  private inFlightStreamResolves = new Map<string, Promise<StreamCandidate[]>>();
  private lastResolveFailureReason: string | null = null;
  private readonly STREAM_SESSION_KEY = 'musicka_stream_cache_v1';
  private readonly STREAM_CACHE_TTL_MS = 10 * 60 * 1000;

  getLastResolveFailureReason(): string | null {
    return this.lastResolveFailureReason;
  }

  private readStreamSessionCache(): Record<
    string,
    { candidates: StreamCandidate[]; fetchedAt: number }
  > {
    if (typeof sessionStorage === 'undefined') return {};
    try {
      const raw = sessionStorage.getItem(this.STREAM_SESSION_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<
        string,
        { candidates: StreamCandidate[]; fetchedAt: number }
      >;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private getCachedResolvedCandidates(cacheKey: string): StreamCandidate[] | null {
    const now = Date.now();
    const mem = this.resolvedFullStreamCache.get(cacheKey);
    if (mem && now - mem.fetchedAt < this.STREAM_CACHE_TTL_MS && mem.candidates.length > 0) {
      return mem.candidates;
    }
    const persisted = this.readStreamSessionCache()[cacheKey];
    if (
      persisted &&
      now - persisted.fetchedAt < this.STREAM_CACHE_TTL_MS &&
      Array.isArray(persisted.candidates) &&
      persisted.candidates.length > 0
    ) {
      this.resolvedFullStreamCache.set(cacheKey, persisted);
      return persisted.candidates;
    }
    return null;
  }

  private setCachedResolvedCandidates(cacheKey: string, candidates: StreamCandidate[]): void {
    const entry = { candidates, fetchedAt: Date.now() };
    this.resolvedFullStreamCache.set(cacheKey, entry);
    if (typeof sessionStorage === 'undefined') return;
    try {
      const store = this.readStreamSessionCache();
      store[cacheKey] = entry;
      const keys = Object.keys(store);
      if (keys.length > 60) {
        keys
          .sort((a, b) => (store[a]?.fetchedAt || 0) - (store[b]?.fetchedAt || 0))
          .slice(0, keys.length - 60)
          .forEach((k) => delete store[k]);
      }
      sessionStorage.setItem(this.STREAM_SESSION_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota errors
    }
  }

  private clearCachedResolvedCandidates(cacheKey: string): void {
    this.resolvedFullStreamCache.delete(cacheKey);
    if (typeof sessionStorage === 'undefined') return;
    try {
      const store = this.readStreamSessionCache();
      if (cacheKey in store) {
        delete store[cacheKey];
        sessionStorage.setItem(this.STREAM_SESSION_KEY, JSON.stringify(store));
      }
    } catch {
      // Ignore
    }
  }

  private async getAudiusForGenre(genre: string, limit: number): Promise<Track[]> {
    const spec = AUDIUS_GENRE_MAP[genre] || { searchQuery: genre, matchKeywords: [genre.toLowerCase()] };
    const rawTracks = spec.searchQuery
      ? await this.audius.searchTracks(spec.searchQuery, limit + 8)
      : await this.audius.getTrendingTracks(spec.trendingGenre || 'All', limit + 8);

    const clean = rawTracks.filter((track) =>
      isCleanSingleTrack(track.title, track.artist, track.duration)
    );

    if (!genre || genre === 'All') {
      return clean.slice(0, limit);
    }

    return clean.filter((track) => matchesRequestedGenre(track, genre)).slice(0, limit);
  }

  async getTrendingTracks(genre = 'All', limit = 25): Promise<{ tracks: Track[]; isLive: boolean }> {
    // Primary official single catalog via iTunes Search API
    const officialPool = await fetchOfficialGenrePool(genre);
    if (officialPool.length > 0) {
      const itunesTracks = officialPool
        .map((song) => mapITunesSongToTrack(song, genre))
        .slice(0, limit);
      return { tracks: itunesTracks, isLive: true };
    }

    // Fallback to YouTube Music / Audius only if iTunes API is unreachable
    const [ytResult, audiusResult] = await Promise.allSettled([
      this.youtube.getTrendingTracks(genre, limit),
      this.getAudiusForGenre(genre, Math.min(10, limit)),
    ]);

    const ytTracks = (ytResult.status === 'fulfilled' ? ytResult.value : []).filter((t) =>
      isCleanSingleTrack(t.title, t.artist, t.duration)
    );
    const audiusTracks = (audiusResult.status === 'fulfilled' ? audiusResult.value : []).filter((t) =>
      isCleanSingleTrack(t.title, t.artist, t.duration)
    );

    const merged = mergeTrackLists([ytTracks, audiusTracks], limit);
    if (merged.length > 0) {
      return { tracks: merged, isLive: true };
    }

    return {
      tracks: [],
      isLive: false,
    };
  }

  async searchTracks(
    query: string,
    limit = 25,
    sourceFilter: SearchSourceFilter = 'all'
  ): Promise<{ tracks: Track[]; isLive: boolean }> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { tracks: [], isLive: true };
    }

    // Primary Search Catalog: iTunes Search API when "All" is selected
    if (sourceFilter === 'all') {
      const [usResults, phResults] = await Promise.allSettled([
        fetchITunesOfficialSongs(trimmed, 'US', 25, trimmed),
        fetchITunesOfficialSongs(trimmed, 'PH', 12, trimmed),
      ]);

      const usList = usResults.status === 'fulfilled' ? usResults.value : [];
      const phList = phResults.status === 'fulfilled' ? phResults.value : [];
      const mergedItunes = mergeTrackLists(
        [
          usList.map((s) => mapITunesSongToTrack(s)),
          phList.map((s) => mapITunesSongToTrack(s)),
        ],
        limit
      );

      if (mergedItunes.length > 0) {
        return { tracks: mergedItunes, isLive: true };
      }
    }

    const runYouTube = sourceFilter === 'all' || sourceFilter === 'youtube';
    const runAudius = sourceFilter === 'all' || sourceFilter === 'audius';

    const perLimit = sourceFilter === 'all' ? Math.max(12, Math.ceil(limit * 0.6)) : limit;

    const [ytRes, audiusRes, officialPoolRes] = await Promise.allSettled([
      runYouTube ? this.youtube.searchTracks(trimmed, perLimit) : Promise.resolve([]),
      runAudius ? this.audius.searchTracks(trimmed, perLimit) : Promise.resolve([]),
      fetchITunesOfficialSongs(trimmed, 'US', 15, trimmed),
    ]);

    const officialPool = officialPoolRes.status === 'fulfilled' ? officialPoolRes.value : [];

    const ytTracks = enrichTracksWithOfficialMetadata(
      (ytRes.status === 'fulfilled' ? ytRes.value : []).filter((t) =>
        isCleanSingleTrack(t.title, t.artist, t.duration, trimmed)
      ),
      officialPool
    )
      .sort((a, b) => Number(b.isOfficialVerified) - Number(a.isOfficialVerified))
      .map((e) => e.track);

    const audiusTracks = enrichTracksWithOfficialMetadata(
      (audiusRes.status === 'fulfilled' ? audiusRes.value : []).filter((t) =>
        isCleanSingleTrack(t.title, t.artist, t.duration, trimmed)
      ),
      officialPool
    )
      .sort((a, b) => Number(b.isOfficialVerified) - Number(a.isOfficialVerified))
      .map((e) => e.track);

    const anySucceeded =
      (runYouTube && ytRes.status === 'fulfilled') ||
      (runAudius && audiusRes.status === 'fulfilled');

    const groups = [ytTracks, audiusTracks];

    const merged = mergeTrackLists(groups, limit);
    if (merged.length > 0 || anySucceeded) {
      return {
        tracks: merged,
        isLive: anySucceeded,
      };
    }

    return {
      tracks: [],
      isLive: false,
    };
  }

  // All full-length stream resolution runs strictly server-side via /api/resolve-stream.

  /**
   * Stage 3: Official iTunes 30-second previewUrl fallback when full-length mirrors fail or are CORS-blocked.
   */
  private async stage3PreviewFallback(track: Track): Promise<StreamCandidate[]> {
    const previewUrl = await resolveITunesPreviewUrl(track);
    if (!previewUrl) return [];
    return [{ url: previewUrl, isPreview: true, source: 'itunes-preview' }];
  }

  private dedupeCandidates(lists: StreamCandidate[][]): StreamCandidate[] {
    const out: StreamCandidate[] = [];
    const seen = new Set<string>();
    for (const list of lists) {
      for (const item of list) {
        if (item.url && !seen.has(item.url)) {
          seen.add(item.url);
          out.push(item);
        }
      }
    }
    return out;
  }

  /**
   * Primary Server-Side Stream Resolver: calls /api/resolve-stream?title=...&artist=...&duration=...
   * on the Express backend to bypass browser CORS restrictions and return a verified full-length
   * audio stream (or same-origin /api/stream-proxy URL).
   */
  private async resolveViaBackendApi(track: Track, timeoutMs = 12000): Promise<StreamCandidate[]> {
    const cleanTitle = cleanTrackQueryPart(track.title) || track.title;
    const cleanArtist = cleanTrackQueryPart(track.artist) || track.artist;
    if (!cleanTitle) return [];

    const prefs = readPlayerPreferences();
    const params = new URLSearchParams({
      title: cleanTitle,
      artist: cleanArtist,
      duration: String(Math.round(track.duration || 0)),
      quality: prefs.audioQuality,
    });

    if (track.source === 'youtube' || track.track_id.startsWith('yt_')) {
      const videoId = extractYouTubeVideoId(track.track_id.replace(/^yt_/, ''));
      if (videoId) {
        params.set('videoId', videoId);
      }
    }

    try {
      const resolveEndpoint = resolveApiUrl(`/api/resolve-stream?${params.toString()}`);
      const res = await fetchWithTimeout(resolveEndpoint, timeoutMs);
      if (!res.ok) {
        let detail = '';
        try {
          const errJson = (await res.json()) as { reason?: string; error?: string };
          detail = (errJson.reason || errJson.error || '').trim();
        } catch {
          detail = res.status === 404 ? 'API endpoint not found (404)' : '';
        }
        const reason = detail
          ? `/api/resolve-stream HTTP ${res.status}: ${detail}`
          : `/api/resolve-stream failed (HTTP ${res.status})`;
        this.lastResolveFailureReason = reason;
        console.warn(`[musicSource] ${reason} for "${cleanTitle} - ${cleanArtist}"`);
        return [];
      }
      const json = (await res.json()) as {
        resolved?: boolean;
        streamUrl?: string | null;
        reason?: string;
        error?: string;
        diagnostics?: Record<string, string>;
        candidates?: Array<{
          url?: string;
          directUrl?: string;
          source?: 'jiosaavn' | 'soundcloud' | 'audius' | 'youtube' | 'piped' | 'invidious' | 'jamendo' | 'internetarchive' | 'external';
          title?: string;
          artist?: string;
          mimeType?: string;
          verified206?: boolean;
          streamKind?: 'direct' | 'hls_mp4';
          matchConfidence?: number;
          duration?: number;
          isPreview?: boolean;
        }>;
      };

      const sourceRank = (item: {
        source?: string;
        verified206?: boolean;
        streamKind?: string;
      }): number => {
        if (item.source === 'jiosaavn' && item.verified206) return 0;
        if (item.source === 'jiosaavn') return 1;
        if (item.source === 'soundcloud' && item.streamKind !== 'hls_mp4') return 2;
        if (item.source === 'soundcloud') return 3;
        if (item.source === 'audius') return 4;
        if (item.source === 'youtube') return 5;
        if (item.source === 'piped') return 5;
        if (item.source === 'invidious') return 6;
        if (item.source === 'jamendo') return 7;
        if (item.source === 'external') return 8;
        if (item.source === 'internetarchive') return 9;
        return 9;
      };

      const orderedRaw = [...(json.candidates || [])].sort((a, b) => {
        const confidenceA = typeof a.matchConfidence === 'number' ? a.matchConfidence : 75;
        const confidenceB = typeof b.matchConfidence === 'number' ? b.matchConfidence : 75;
        const td = confidenceB - confidenceA;
        if (td !== 0) return td;
        return sourceRank(a) - sourceRank(b);
      });

      const mapped: StreamCandidate[] = [];
      for (const item of orderedRaw) {
        if (!item.url) continue;
        if (typeof item.duration === 'number' && item.duration > 0 && item.duration <= 60) {
          continue;
        }
        mapped.push({
          url: resolveApiUrl(item.url),
          isPreview: false,
          source: item.source || 'youtube',
          title: item.title,
          artist: item.artist,
          duration: item.duration,
          mimeType: item.mimeType,
          verified206: item.verified206,
          streamKind: item.streamKind,
          matchConfidence: item.matchConfidence,
        });
      }

      if (mapped.length === 0 && json.streamUrl) {
        mapped.push({
          url: resolveApiUrl(json.streamUrl),
          isPreview: false,
          source: 'youtube',
        });
      }

      if (mapped.length > 0) {
        this.lastResolveFailureReason = null;
      } else {
        const baseReason =
          (json.reason || json.error || '').trim() ||
          'No verified full-length match returned by /api/resolve-stream';
        const youtubeDiagnostic = json.diagnostics?.youtube;
        const reason = youtubeDiagnostic
          ? `${baseReason} (YouTube: ${youtubeDiagnostic})`
          : baseReason;
        this.lastResolveFailureReason = reason;
        console.warn(`[musicSource] ${reason} for "${cleanTitle} - ${cleanArtist}"`);
      }

      return mapped;
    } catch (err) {
      const reason =
        err instanceof DOMException && err.name === 'AbortError'
          ? `Stream resolver timed out (${Math.round(timeoutMs / 1000)}s)`
          : `Stream resolver unreachable: ${err instanceof Error ? err.message : String(err)}`;
      this.lastResolveFailureReason = reason;
      console.warn(`[musicSource] ${reason} for "${cleanTitle} - ${cleanArtist}"`);
      return [];
    }
  }

  /**
   * Pre-resolve a track silently on hover/focus/queue-ahead so clicking Play starts immediately.
   */
  preResolveTrack(track: Track): void {
    void this.preResolveTrackWithCandidates(track);
  }

  /**
   * Pre-resolve a track and return its cached/resolved candidates so the player can warm up
   * a hidden <audio> element before Next/auto-advance.
   */
  preResolveTrackWithCandidates(track: Track): Promise<StreamCandidate[]> {
    if (!track?.track_id || !track.title) return Promise.resolve([]);
    const prefs = readPlayerPreferences();
    const cacheKey = `${track.track_id}::${prefs.audioQuality}`;
    const cached = this.getCachedResolvedCandidates(cacheKey);
    if (cached && cached.length > 0) return Promise.resolve(cached);
    return this.resolveAndCacheBackendCandidates(track, cacheKey).catch(() => []);
  }

  private async resolveAndCacheBackendCandidates(
    track: Track,
    cacheKey: string,
    timeoutMs = 12000
  ): Promise<StreamCandidate[]> {
    const existingInFlight = this.inFlightStreamResolves.get(cacheKey);
    if (existingInFlight) return existingInFlight;

    const task = this.resolveViaBackendApi(track, timeoutMs)
      .then((candidates) => {
        if (candidates.length > 0) {
          this.setCachedResolvedCandidates(cacheKey, candidates);
        }
        return candidates;
      })
      .finally(() => {
        this.inFlightStreamResolves.delete(cacheKey);
      });

    this.inFlightStreamResolves.set(cacheKey, task);
    return task;
  }

  async getTypedStreamCandidates(
    track: Track,
    options: { includePreview?: boolean } = {}
  ): Promise<StreamCandidate[]> {
    const { includePreview = true } = options;
    const prefs = readPlayerPreferences();
    const cacheKey = `${track.track_id}::${prefs.audioQuality}`;

    const cached = this.getCachedResolvedCandidates(cacheKey);
    if (cached && cached.length > 0) {
      // Return cached full-length stream immediately without blocking on iTunes preview lookup
      return cached;
    }

    // 1. Always call backend /api/resolve-stream first (deduplicated across hover + click)
    const backendCandidates = await this.resolveAndCacheBackendCandidates(track, cacheKey);
    if (backendCandidates.length > 0) {
      // Return full-length stream immediately without waiting on iTunes preview API
      return backendCandidates;
    }

    // 2. If the track came directly from Audius, keep its direct stream URLs as backup
    if (track.source === 'audius' || track.track_id.startsWith('audius_')) {
      const audiusUrls = await this.audius.getStreamCandidates(track);
      const audiusCandidates: StreamCandidate[] = audiusUrls.map((url) => ({
        url,
        isPreview: false,
        source: 'audius',
        title: track.title,
        artist: track.artist,
        duration: track.duration,
      }));
      if (audiusCandidates.length > 0) return audiusCandidates;
    }

    // 3. Only fall back to the 30s iTunes preview if the backend returns no full-length stream
    const stage3 = includePreview ? await this.stage3PreviewFallback(track) : [];
    return stage3;
  }

  /**
   * Escalated fallback chain invoked by the <audio> error recovery handler if initial candidates fail mid-load.
   */
  async getEscalatedFallbackCandidates(track: Track): Promise<StreamCandidate[]> {
    const prefs = readPlayerPreferences();
    const cacheKey = `${track.track_id}::${prefs.audioQuality}`;
    this.clearCachedResolvedCandidates(cacheKey);
    // Fast timeout on fallback retry so playback recovers quickly instead of stalling
    const backendRetry = await this.resolveAndCacheBackendCandidates(track, cacheKey, 4500);
    const stage3 = backendRetry.length > 0 ? [] : await this.stage3PreviewFallback(track);
    return this.dedupeCandidates([backendRetry, stage3]);
  }

  async getStreamCandidates(track: Track): Promise<string[]> {
    const typed = await this.getTypedStreamCandidates(track, { includePreview: false });
    return typed.map((c) => c.url);
  }

  /**
   * Cross-source fallback when all mirrors for a track's primary source fail to load.
   */
  async findCrossSourceFallbacks(track: Track): Promise<string[]> {
    const cleanTitle = cleanTrackQueryPart(track.title);
    const cleanArtist = cleanTrackQueryPart(track.artist);
    if (!cleanTitle) return [];

    const query =
      cleanArtist && !/youtube|audius|musicka|itunes/i.test(cleanArtist)
        ? `${cleanTitle} ${cleanArtist}`
        : cleanTitle;

    const targetNormTitle = cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
    const candidates: string[] = [];

    const tryProviders: Promise<Track[]>[] = [];
    if (track.source !== 'youtube') {
      tryProviders.push(this.youtube.searchTracks(`${query} official audio`, 6).catch(() => []));
    }
    if (track.source !== 'audius') {
      tryProviders.push(this.audius.searchTracks(query, 5).catch(() => []));
    }

    const settled = await Promise.all(tryProviders);
    for (const list of settled) {
      const matches = list
        .filter((item) => {
          const norm = cleanTrackQueryPart(item.title).toLowerCase().replace(/[^a-z0-9]/g, '');
          const titleOk =
            norm === targetNormTitle || norm.includes(targetNormTitle) || targetNormTitle.includes(norm);
          const durOk =
            !track.duration || Math.abs((item.duration || 0) - track.duration) <= 25;
          return titleOk && durOk;
        })
        .sort(
          (a, b) => scoreDurationAndTitleMatch(b, track) - scoreDurationAndTitleMatch(a, track)
        );

      const best = matches[0];
      if (best) {
        const urls = await this.getStreamCandidates(best).catch(() => []);
        for (const u of urls) {
          if (!candidates.includes(u)) candidates.push(u);
        }
      }
    }

    return candidates;
  }

  async resolveStreamUrl(track: Track): Promise<string> {
    const candidates = await this.getStreamCandidates(track);
    return candidates[0] || '';
  }
}

export const musicSource = new CompositeMusicSource();

export const DISCOVERY_GENRES = [
  'All',
  'OPM',
  'Pop',
  'R&B',
  'Electronic',
  'Lo-Fi',
  'Hip-Hop/Rap',
  'Indie',
  'Rock',
  'Jazz',
  'Ambient',
] as const;

export interface AlbumSummary {
  collectionId?: number;
  title: string;
  artist: string;
  artworkUrl: string;
  releaseYear?: string;
  trackCount?: number;
  genre?: string;
}

export interface ArtistProfile {
  artist: string;
  artworkUrl: string;
  genre?: string;
  topTracks: Track[];
  albums: AlbumSummary[];
}

export interface AlbumDetails {
  title: string;
  artist: string;
  artworkUrl: string;
  releaseYear?: string;
  genre?: string;
  tracks: Track[];
}

interface ITunesAlbumResult {
  wrapperType?: string;
  collectionType?: string;
  collectionId?: number;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackCount?: number;
  primaryGenreName?: string;
}

interface ITunesLookupResult {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  collectionId?: number;
  collectionName?: string;
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  trackNumber?: number;
  discNumber?: number;
  releaseDate?: string;
  primaryGenreName?: string;
}

const artistProfileCache = new Map<string, { data: ArtistProfile; fetchedAt: number }>();
const albumDetailsCache = new Map<string, { data: AlbumDetails; fetchedAt: number }>();

function artistMatches(candidate: string, target: string): boolean {
  const c = normalizeTitleKey(candidate);
  const t = normalizeTitleKey(target);
  if (!c || !t) return false;
  return c === t || c.includes(t) || t.includes(c);
}

export async function fetchArtistProfile(
  artistName: string,
  seedArtwork = ''
): Promise<ArtistProfile> {
  const cleanArtist = artistName.trim();
  const cacheKey = cleanArtist.toLowerCase();
  const cached = artistProfileCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return cached.data;
  }

  const songParams = new URLSearchParams({
    media: 'music',
    entity: 'song',
    attribute: 'artistTerm',
    limit: '25',
    term: cleanArtist,
  });
  const albumParams = new URLSearchParams({
    media: 'music',
    entity: 'album',
    attribute: 'artistTerm',
    limit: '18',
    term: cleanArtist,
  });

  const [songsRes, albumsRes] = await Promise.all([
    fetchWithTimeout(`https://itunes.apple.com/search?${songParams.toString()}`, 5000).catch(
      () => null
    ),
    fetchWithTimeout(`https://itunes.apple.com/search?${albumParams.toString()}`, 5000).catch(
      () => null
    ),
  ]);

  const topTracks: Track[] = [];
  const seenTrackKeys = new Set<string>();
  if (songsRes && songsRes.ok) {
    const json = (await songsRes.json().catch(() => ({}))) as { results?: ITunesSearchResult[] };
    for (const row of json.results || []) {
      if (row.kind !== 'song' || !row.trackName || !row.artistName) continue;
      if (!artistMatches(row.artistName, cleanArtist)) continue;
      const key = `${normalizeTitleKey(row.trackName)}::${normalizeTitleKey(row.artistName)}`;
      if (seenTrackKeys.has(key)) continue;
      seenTrackKeys.add(key);
      const durationSec = Math.round((row.trackTimeMillis || 0) / 1000);
      const artworkUrl = (row.artworkUrl100 || '').replace(/\/100x100bb\./i, '/600x600bb.');
      const trackId = row.trackId ? String(row.trackId) : key;
      if (row.previewUrl) {
        itunesPreviewUrlCache.set(`itunes_${trackId}`, row.previewUrl);
      }
      topTracks.push({
        track_id: `itunes_${trackId}`,
        source: 'itunes',
        title: row.trackName.trim(),
        artist: row.artistName.trim(),
        album: row.collectionName?.trim() || undefined,
        artwork_url: artworkUrl,
        stream_url: '',
        preview_url: row.previewUrl?.trim() || undefined,
        duration: durationSec,
        genre: row.primaryGenreName?.trim() || undefined,
      });
    }
  }

  const albums: AlbumSummary[] = [];
  const seenAlbumKeys = new Set<string>();
  if (albumsRes && albumsRes.ok) {
    const json = (await albumsRes.json().catch(() => ({}))) as { results?: ITunesAlbumResult[] };
    for (const row of json.results || []) {
      if (!row.collectionName || !row.artistName) continue;
      if (!artistMatches(row.artistName, cleanArtist)) continue;
      const key = normalizeTitleKey(row.collectionName);
      if (!key || seenAlbumKeys.has(key)) continue;
      seenAlbumKeys.add(key);
      const artworkUrl = (row.artworkUrl100 || '').replace(/\/100x100bb\./i, '/600x600bb.');
      albums.push({
        collectionId: row.collectionId,
        title: row.collectionName.trim(),
        artist: row.artistName.trim(),
        artworkUrl,
        releaseYear: row.releaseDate ? row.releaseDate.slice(0, 4) : undefined,
        trackCount: row.trackCount,
        genre: row.primaryGenreName?.trim() || undefined,
      });
    }
    albums.sort((a, b) => (b.releaseYear || '').localeCompare(a.releaseYear || ''));
  }

  // Derive fallback albums from topTracks if album endpoint returned none
  if (albums.length === 0) {
    for (const t of topTracks) {
      if (!t.album) continue;
      const key = normalizeTitleKey(t.album);
      if (seenAlbumKeys.has(key)) continue;
      seenAlbumKeys.add(key);
      albums.push({
        title: t.album,
        artist: t.artist,
        artworkUrl: t.artwork_url,
        genre: t.genre,
      });
    }
  }

  const profile: ArtistProfile = {
    artist: topTracks[0]?.artist || albums[0]?.artist || cleanArtist,
    artworkUrl: topTracks[0]?.artwork_url || albums[0]?.artworkUrl || seedArtwork || '',
    genre: topTracks[0]?.genre || albums[0]?.genre,
    topTracks: topTracks.slice(0, 20),
    albums: albums.slice(0, 16),
  };

  if (profile.topTracks.length > 0 || profile.albums.length > 0) {
    artistProfileCache.set(cacheKey, { data: profile, fetchedAt: Date.now() });
  }
  return profile;
}

export async function fetchAlbumDetails(
  albumName: string,
  artistName?: string,
  seedArtwork = ''
): Promise<AlbumDetails> {
  const cleanAlbum = albumName.trim();
  const cleanArtist = (artistName || '').trim();
  const cacheKey = `${cleanAlbum.toLowerCase()}::${cleanArtist.toLowerCase()}`;
  const cached = albumDetailsCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return cached.data;
  }

  const searchTerm = cleanArtist ? `${cleanAlbum} ${cleanArtist}` : cleanAlbum;
  const albumParams = new URLSearchParams({
    media: 'music',
    entity: 'album',
    limit: '10',
    term: searchTerm,
  });

  const searchRes = await fetchWithTimeout(
    `https://itunes.apple.com/search?${albumParams.toString()}`,
    5000
  ).catch(() => null);

  let matchedCollection: ITunesAlbumResult | null = null;
  if (searchRes && searchRes.ok) {
    const json = (await searchRes.json().catch(() => ({}))) as { results?: ITunesAlbumResult[] };
    const normAlbum = normalizeTitleKey(cleanAlbum);
    const list = json.results || [];
    matchedCollection =
      list.find(
        (item) =>
          item.collectionName &&
          normalizeTitleKey(item.collectionName) === normAlbum &&
          (!cleanArtist || (item.artistName && artistMatches(item.artistName, cleanArtist)))
      ) ||
      list.find(
        (item) =>
          item.collectionName &&
          (normalizeTitleKey(item.collectionName).includes(normAlbum) ||
            normAlbum.includes(normalizeTitleKey(item.collectionName))) &&
          (!cleanArtist || (item.artistName && artistMatches(item.artistName, cleanArtist)))
      ) ||
      list[0] ||
      null;
  }

  let tracks: Track[] = [];
  let releaseYear = matchedCollection?.releaseDate
    ? matchedCollection.releaseDate.slice(0, 4)
    : undefined;
  let genre = matchedCollection?.primaryGenreName?.trim() || undefined;
  let artworkUrl = matchedCollection?.artworkUrl100
    ? matchedCollection.artworkUrl100.replace(/\/100x100bb\./i, '/600x600bb.')
    : seedArtwork;
  let resolvedTitle = matchedCollection?.collectionName?.trim() || cleanAlbum;
  let resolvedArtist = matchedCollection?.artistName?.trim() || cleanArtist;

  if (matchedCollection?.collectionId) {
    const lookupRes = await fetchWithTimeout(
      `https://itunes.apple.com/lookup?id=${matchedCollection.collectionId}&entity=song&limit=60`,
      5000
    ).catch(() => null);

    if (lookupRes && lookupRes.ok) {
      const json = (await lookupRes.json().catch(() => ({}))) as { results?: ITunesLookupResult[] };
      const songs = (json.results || []).filter(
        (r) => r.wrapperType === 'track' && r.kind === 'song' && r.trackName
      );
      songs.sort((a, b) => {
        const discDiff = (a.discNumber || 1) - (b.discNumber || 1);
        if (discDiff !== 0) return discDiff;
        return (a.trackNumber || 0) - (b.trackNumber || 0);
      });
      tracks = songs.map((row) => {
        const art = (row.artworkUrl100 || '').replace(/\/100x100bb\./i, '/600x600bb.');
        const tid = row.trackId
          ? String(row.trackId)
          : `${normalizeTitleKey(row.trackName || '')}_${row.trackNumber || 0}`;
        if (row.previewUrl) {
          itunesPreviewUrlCache.set(`itunes_${tid}`, row.previewUrl);
        }
        return {
          track_id: `itunes_${tid}`,
          source: 'itunes',
          title: row.trackName!.trim(),
          artist: (row.artistName || resolvedArtist || cleanArtist).trim(),
          album: (row.collectionName || resolvedTitle).trim(),
          artwork_url: art || artworkUrl,
          stream_url: '',
          preview_url: row.previewUrl?.trim() || undefined,
          duration: Math.round((row.trackTimeMillis || 0) / 1000),
          genre: row.primaryGenreName?.trim() || genre,
        };
      });
      if (!releaseYear && songs[0]?.releaseDate) {
        releaseYear = songs[0].releaseDate.slice(0, 4);
      }
    }
  }

  // Fallback to direct song search filtered by album name
  if (tracks.length === 0) {
    const fallbackSongs = await fetchITunesOfficialSongs(searchTerm, 'US', 25, searchTerm);
    const normAlbum = normalizeTitleKey(cleanAlbum);
    const filtered = fallbackSongs.filter(
      (s) => s.album && normalizeTitleKey(s.album).includes(normAlbum)
    );
    const useSongs = filtered.length > 0 ? filtered : fallbackSongs.slice(0, 12);
    tracks = useSongs.map((s) => mapITunesSongToTrack(s));
    if (!artworkUrl && tracks[0]?.artwork_url) artworkUrl = tracks[0].artwork_url;
    if (!resolvedArtist && tracks[0]?.artist) resolvedArtist = tracks[0].artist;
    if (!genre && tracks[0]?.genre) genre = tracks[0].genre;
  }

  const details: AlbumDetails = {
    title: resolvedTitle,
    artist: resolvedArtist,
    artworkUrl,
    releaseYear,
    genre,
    tracks,
  };

  if (tracks.length > 0) {
    albumDetailsCache.set(cacheKey, { data: details, fetchedAt: Date.now() });
  }
  return details;
}
