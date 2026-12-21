import { toTrackReference } from './database';
import type { ListeningStats, RecentSearchItem, Track, TrackPlayRecord } from '../types/music';

const HISTORY_KEY = 'musicka_listening_history_v1';
const RECENT_SEARCHES_KEY = 'musicka_recent_searches_v1';
const MAX_TRACK_RECORDS = 150;
const MAX_RECENT_SEARCHES = 16;

interface StoredHistory {
  totalSecondsListened: number;
  totalPlays: number;
  lastTrackId: string | null;
  tracks: Record<string, TrackPlayRecord>;
  activeDays: string[];
  hourBuckets: Record<string, number>;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDayPeriod(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Morning';
  if (hour >= 12 && hour < 17) return 'Afternoon';
  if (hour >= 17 && hour < 22) return 'Evening';
  return 'Late Night';
}

function computeDailyStreak(activeDays: string[]): number {
  if (activeDays.length === 0) return 0;
  const set = new Set(activeDays);
  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);

  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // Allow streak to continue if user listened today or yesterday
  if (!set.has(fmt(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!set.has(fmt(cursor))) return 0;
  }

  while (set.has(fmt(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function readStoredHistory(): StoredHistory {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) {
      return {
        totalSecondsListened: 0,
        totalPlays: 0,
        lastTrackId: null,
        tracks: {},
        activeDays: [],
        hourBuckets: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredHistory>;
    return {
      totalSecondsListened:
        typeof parsed.totalSecondsListened === 'number' && Number.isFinite(parsed.totalSecondsListened)
          ? Math.max(0, parsed.totalSecondsListened)
          : 0,
      totalPlays:
        typeof parsed.totalPlays === 'number' && Number.isFinite(parsed.totalPlays)
          ? Math.max(0, parsed.totalPlays)
          : 0,
      lastTrackId: typeof parsed.lastTrackId === 'string' ? parsed.lastTrackId : null,
      tracks: parsed.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : {},
      activeDays: Array.isArray(parsed.activeDays)
        ? parsed.activeDays.filter((d): d is string => typeof d === 'string').slice(-400)
        : [],
      hourBuckets:
        parsed.hourBuckets && typeof parsed.hourBuckets === 'object' ? parsed.hourBuckets : {},
    };
  } catch {
    return {
      totalSecondsListened: 0,
      totalPlays: 0,
      lastTrackId: null,
      tracks: {},
      activeDays: [],
      hourBuckets: {},
    };
  }
}

function writeStoredHistory(data: StoredHistory): void {
  try {
    const entries = Object.entries(data.tracks);
    if (entries.length > MAX_TRACK_RECORDS) {
      entries.sort((a, b) => b[1].lastPlayedAt.localeCompare(a[1].lastPlayedAt));
      data.tracks = Object.fromEntries(entries.slice(0, MAX_TRACK_RECORDS));
    }
    if (data.activeDays.length > 400) {
      data.activeDays = data.activeDays.slice(-400);
    }
    localStorage.setItem(HISTORY_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota errors
  }
}

function recordActiveDay(data: StoredHistory): void {
  const today = getTodayIso();
  if (!data.activeDays.includes(today)) {
    data.activeDays.push(today);
  }
}

function toStats(data: StoredHistory): ListeningStats {
  const allRecords = Object.values(data.tracks);
  const sortedByPlays = [...allRecords].sort(
    (a, b) => b.playCount - a.playCount || b.totalSeconds - a.totalSeconds
  );
  const sortedByRecent = [...allRecords].sort((a, b) =>
    b.lastPlayedAt.localeCompare(a.lastPlayedAt)
  );

  const artistMap = new Map<
    string,
    { artist: string; playCount: number; totalSeconds: number; artwork_url: string }
  >();
  const genreMap = new Map<string, { genre: string; playCount: number; totalSeconds: number }>();

  for (const rec of allRecords) {
    const artistName = rec.track.artist?.trim();
    if (artistName) {
      const key = artistName.toLowerCase();
      const prev = artistMap.get(key);
      if (prev) {
        prev.playCount += rec.playCount;
        prev.totalSeconds += rec.totalSeconds;
        if (!prev.artwork_url && rec.track.artwork_url) {
          prev.artwork_url = rec.track.artwork_url;
        }
      } else {
        artistMap.set(key, {
          artist: artistName,
          playCount: rec.playCount,
          totalSeconds: rec.totalSeconds,
          artwork_url: rec.track.artwork_url || '',
        });
      }
    }

    const genreName = rec.track.genre?.trim();
    if (genreName && genreName.toLowerCase() !== 'music') {
      const key = genreName.toLowerCase();
      const prev = genreMap.get(key);
      if (prev) {
        prev.playCount += rec.playCount;
        prev.totalSeconds += rec.totalSeconds;
      } else {
        genreMap.set(key, {
          genre: genreName,
          playCount: rec.playCount,
          totalSeconds: rec.totalSeconds,
        });
      }
    }
  }

  const topArtists = Array.from(artistMap.values())
    .sort((a, b) => b.playCount - a.playCount || b.totalSeconds - a.totalSeconds)
    .slice(0, 10);
  const topGenres = Array.from(genreMap.values())
    .sort((a, b) => b.playCount - a.playCount || b.totalSeconds - a.totalSeconds)
    .slice(0, 10);

  let peakPeriod = 'Evening';
  let peakCount = 0;
  for (const [period, count] of Object.entries(data.hourBuckets)) {
    if (typeof count === 'number' && count > peakCount) {
      peakCount = count;
      peakPeriod = period;
    }
  }

  return {
    totalSecondsListened: Math.round(data.totalSecondsListened),
    totalPlays: data.totalPlays,
    topSong: sortedByPlays[0] ?? null,
    lastPlayed:
      (data.lastTrackId ? data.tracks[data.lastTrackId] : undefined) ?? sortedByRecent[0] ?? null,
    recentTracks: sortedByRecent.slice(0, 12),
    topArtists,
    topGenres,
    dailyStreak: computeDailyStreak(data.activeDays),
    peakPeriod,
  };
}

export function getListeningStats(): ListeningStats {
  return toStats(readStoredHistory());
}

export function recordTrackPlay(track: Track): ListeningStats {
  const data = readStoredHistory();
  const ref = toTrackReference(track);
  const existing = data.tracks[track.track_id];
  const now = new Date().toISOString();

  data.tracks[track.track_id] = {
    track: ref,
    playCount: (existing?.playCount || 0) + 1,
    totalSeconds: existing?.totalSeconds || 0,
    lastPlayedAt: now,
  };
  data.totalPlays += 1;
  data.lastTrackId = track.track_id;
  recordActiveDay(data);

  const period = getDayPeriod(new Date().getHours());
  data.hourBuckets[period] = (data.hourBuckets[period] || 0) + 1;

  writeStoredHistory(data);
  return toStats(data);
}

export function recordListeningSeconds(track: Track, deltaSeconds: number): ListeningStats | null {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0 || deltaSeconds > 30) {
    return null;
  }
  const data = readStoredHistory();
  const existing = data.tracks[track.track_id];
  if (existing) {
    existing.totalSeconds += deltaSeconds;
    existing.lastPlayedAt = new Date().toISOString();
  } else {
    data.tracks[track.track_id] = {
      track: toTrackReference(track),
      playCount: 1,
      totalSeconds: deltaSeconds,
      lastPlayedAt: new Date().toISOString(),
    };
  }
  data.totalSecondsListened += deltaSeconds;
  data.lastTrackId = track.track_id;
  recordActiveDay(data);
  writeStoredHistory(data);
  return toStats(data);
}

export function getRecentSearches(): RecentSearchItem[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RecentSearchItem[]).slice(0, MAX_RECENT_SEARCHES) : [];
  } catch {
    return [];
  }
}

function writeRecentSearches(items: RecentSearchItem[]): void {
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Ignore quota errors
  }
}

export function addRecentSearch(entry: {
  query: string;
  title?: string;
  subtitle?: string;
  artwork_url?: string;
  track?: Track;
}): RecentSearchItem[] {
  const cleanQuery = entry.query.trim();
  if (!cleanQuery) return getRecentSearches();

  const existing = getRecentSearches();
  const id = entry.track
    ? `track_${entry.track.track_id}`
    : `query_${cleanQuery.toLowerCase()}`;

  const nextItem: RecentSearchItem = {
    id,
    query: cleanQuery,
    title: entry.title || entry.track?.title || cleanQuery,
    subtitle: entry.subtitle || (entry.track ? `Song · ${entry.track.artist}` : 'Search'),
    artwork_url: entry.artwork_url || entry.track?.artwork_url || '',
    searchedAt: new Date().toISOString(),
    track: entry.track ? toTrackReference(entry.track) : undefined,
  };

  const nextList = [nextItem, ...existing.filter((item) => item.id !== id)].slice(
    0,
    MAX_RECENT_SEARCHES
  );
  writeRecentSearches(nextList);
  return nextList;
}

export function removeRecentSearch(id: string): RecentSearchItem[] {
  const nextList = getRecentSearches().filter((item) => item.id !== id);
  writeRecentSearches(nextList);
  return nextList;
}

export function clearRecentSearches(): RecentSearchItem[] {
  writeRecentSearches([]);
  return [];
}
