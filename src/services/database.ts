import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  LibraryBackup,
  LikedSongRecord,
  Playlist,
  PlaylistTrackRecord,
  SupabaseConfig,
  Track,
  TrackReference,
} from '../types/music';

const STORAGE_KEYS = {
  LIKED_SONGS: 'sonora_liked_songs_v1',
  PLAYLISTS: 'sonora_playlists_v1',
  PLAYLIST_TRACKS: 'sonora_playlist_tracks_v1',
  SUPABASE_CONFIG: 'sonora_supabase_config_v1',
  CUSTOM_LYRICS: 'musicka_custom_lyrics_v1',
} as const;

const ENV_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const ENV_SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

/**
 * Direct Supabase client initialized from VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
 * when environment variables are provided.
 */
export const supabase: SupabaseClient | null =
  ENV_SUPABASE_URL && ENV_SUPABASE_ANON_KEY
    ? createClient(ENV_SUPABASE_URL, ENV_SUPABASE_ANON_KEY)
    : null;

export const SUPABASE_SCHEMA_SQL = `-- Run this in your Supabase SQL Editor to enable Musicka cloud sync
create table if not exists liked_songs (
  track_id text primary key,
  source text not null,
  title text not null,
  artist text not null,
  artwork_url text default '',
  stream_url text default '',
  duration integer default 0,
  album text,
  genre text,
  liked_at timestamptz default now(),
  created_at timestamptz default now()
);

create table if not exists playlists (
  id text primary key,
  name text not null,
  description text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists playlist_tracks (
  id text primary key,
  playlist_id text references playlists(id) on delete cascade,
  track_id text not null,
  source text not null,
  title text not null,
  artist text not null,
  artwork_url text default '',
  stream_url text default '',
  duration integer default 0,
  album text,
  genre text,
  position integer default 0,
  added_at timestamptz default now()
);

-- Allow anon read/write access when user-level auth is not enabled
alter table liked_songs enable row level security;
alter table playlists enable row level security;
alter table playlist_tracks enable row level security;

drop policy if exists "Allow public access on liked_songs" on liked_songs;
create policy "Allow public access on liked_songs" on liked_songs for all using (true) with check (true);

drop policy if exists "Allow public access on playlists" on playlists;
create policy "Allow public access on playlists" on playlists for all using (true) with check (true);

drop policy if exists "Allow public access on playlist_tracks" on playlist_tracks;
create policy "Allow public access on playlist_tracks" on playlist_tracks for all using (true) with check (true);

create table if not exists track_lyrics (
  track_id text primary key,
  lyrics_text text not null,
  updated_at timestamptz default now()
);

alter table track_lyrics enable row level security;
drop policy if exists "Allow public access on track_lyrics" on track_lyrics;
create policy "Allow public access on track_lyrics" on track_lyrics for all using (true) with check (true);`;

/**
 * Strips raw blobs or transient playback state, keeping only lightweight track references.
 */
export function toTrackReference(track: Track | TrackReference): TrackReference {
  const isTransientUrl =
    track.stream_url.startsWith('blob:') ||
    track.source === 'youtube' ||
    track.source === 'itunes';
  return {
    track_id: track.track_id,
    source: track.source,
    title: track.title,
    artist: track.artist,
    artwork_url: track.artwork_url || '',
    stream_url: isTransientUrl ? '' : track.stream_url,
    duration: Math.round(track.duration || 0),
    album: track.album,
    genre: track.genre,
  };
}

export interface LibraryRepository {
  getLikedSongs(): Promise<LikedSongRecord[]>;
  likeTrack(track: TrackReference): Promise<LikedSongRecord>;
  unlikeTrack(trackId: string): Promise<void>;

  getPlaylists(): Promise<Playlist[]>;
  createPlaylist(name: string, description?: string): Promise<Playlist>;
  renamePlaylist(playlistId: string, name: string): Promise<void>;
  deletePlaylist(playlistId: string): Promise<void>;

  getPlaylistTracks(playlistId?: string): Promise<PlaylistTrackRecord[]>;
  addTrackToPlaylist(playlistId: string, track: TrackReference): Promise<PlaylistTrackRecord>;
  removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void>;
  reorderPlaylistTracks(playlistId: string, orderedTrackIds: string[]): Promise<void>;

  exportLibrary(): Promise<LibraryBackup>;
  importLibrary(backup: LibraryBackup): Promise<void>;
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, data: T): void {
  localStorage.setItem(key, JSON.stringify(data));
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function getSupabaseErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

function isMissingColumnError(error: unknown, columnName?: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code: unknown }).code) : '';
  const msg = getSupabaseErrorMessage(error).toLowerCase();
  const isColCode = code === '42703' || code === 'PGRST204' || msg.includes('column') || msg.includes('schema cache');
  if (!isColCode) return false;
  return columnName ? msg.includes(columnName.toLowerCase()) : true;
}

function logSupabaseError(operation: string, table: string, error: unknown): Error {
  const message = getSupabaseErrorMessage(error);
  console.error(`[Supabase Error] ${operation} on "${table}" failed: ${message}`, error);
  return new Error(`Supabase ${operation} on "${table}" failed: ${message}`);
}

function isMockSeedTrack(track: { track_id?: string; stream_url?: string }): boolean {
  return (
    Boolean(track.track_id?.startsWith('fallback_')) ||
    Boolean(track.stream_url?.startsWith('synth://'))
  );
}

export class LocalStorageRepository implements LibraryRepository {
  constructor() {
    this.purgeLegacySeedData();
  }

  private purgeLegacySeedData() {
    if (localStorage.getItem('musicka_seed_purged_v1')) return;

    const liked = safeReadJson<LikedSongRecord[]>(STORAGE_KEYS.LIKED_SONGS, []).filter(
      (item) => !isMockSeedTrack(item)
    );
    safeWriteJson(STORAGE_KEYS.LIKED_SONGS, liked);

    const playlistTracks = safeReadJson<PlaylistTrackRecord[]>(STORAGE_KEYS.PLAYLIST_TRACKS, []).filter(
      (item) => !isMockSeedTrack(item)
    );
    safeWriteJson(STORAGE_KEYS.PLAYLIST_TRACKS, playlistTracks);

    const playlists = safeReadJson<Playlist[]>(STORAGE_KEYS.PLAYLISTS, []).filter((pl) => {
      if (pl.id !== 'pl_late_night_frequencies') return true;
      return playlistTracks.some((pt) => pt.playlist_id === pl.id);
    });
    safeWriteJson(STORAGE_KEYS.PLAYLISTS, playlists);

    localStorage.setItem('musicka_seed_purged_v1', '1');
  }

  async getLikedSongs(): Promise<LikedSongRecord[]> {
    const items = safeReadJson<LikedSongRecord[]>(STORAGE_KEYS.LIKED_SONGS, []).filter(
      (item) => !isMockSeedTrack(item)
    );
    return [...items].sort((a, b) =>
      (b.liked_at || b.created_at || '').localeCompare(a.liked_at || a.created_at || '')
    );
  }

  async likeTrack(track: TrackReference): Promise<LikedSongRecord> {
    const ref = toTrackReference(track);
    const items = safeReadJson<LikedSongRecord[]>(STORAGE_KEYS.LIKED_SONGS, []);
    const existing = items.find((i) => i.track_id === ref.track_id);
    if (existing) return existing;

    const record: LikedSongRecord = {
      ...ref,
      liked_at: new Date().toISOString(),
    };
    safeWriteJson(STORAGE_KEYS.LIKED_SONGS, [record, ...items]);
    return record;
  }

  async unlikeTrack(trackId: string): Promise<void> {
    const items = safeReadJson<LikedSongRecord[]>(STORAGE_KEYS.LIKED_SONGS, []);
    safeWriteJson(
      STORAGE_KEYS.LIKED_SONGS,
      items.filter((i) => i.track_id !== trackId)
    );
  }

  async getPlaylists(): Promise<Playlist[]> {
    return safeReadJson<Playlist[]>(STORAGE_KEYS.PLAYLISTS, []);
  }

  async createPlaylist(name: string, description?: string): Promise<Playlist> {
    const now = new Date().toISOString();
    const playlist: Playlist = {
      id: generateId('pl'),
      name: name.trim(),
      description: description?.trim() || undefined,
      created_at: now,
      updated_at: now,
    };
    const list = safeReadJson<Playlist[]>(STORAGE_KEYS.PLAYLISTS, []);
    safeWriteJson(STORAGE_KEYS.PLAYLISTS, [...list, playlist]);
    return playlist;
  }

  async renamePlaylist(playlistId: string, name: string): Promise<void> {
    const list = safeReadJson<Playlist[]>(STORAGE_KEYS.PLAYLISTS, []);
    const now = new Date().toISOString();
    safeWriteJson(
      STORAGE_KEYS.PLAYLISTS,
      list.map((pl) => (pl.id === playlistId ? { ...pl, name: name.trim(), updated_at: now } : pl))
    );
  }

  async deletePlaylist(playlistId: string): Promise<void> {
    const list = safeReadJson<Playlist[]>(STORAGE_KEYS.PLAYLISTS, []);
    safeWriteJson(
      STORAGE_KEYS.PLAYLISTS,
      list.filter((pl) => pl.id !== playlistId)
    );
    const tracks = safeReadJson<PlaylistTrackRecord[]>(STORAGE_KEYS.PLAYLIST_TRACKS, []);
    safeWriteJson(
      STORAGE_KEYS.PLAYLIST_TRACKS,
      tracks.filter((pt) => pt.playlist_id !== playlistId)
    );
  }

  async getPlaylistTracks(playlistId?: string): Promise<PlaylistTrackRecord[]> {
    const all = safeReadJson<PlaylistTrackRecord[]>(STORAGE_KEYS.PLAYLIST_TRACKS, []).filter(
      (item) => !isMockSeedTrack(item)
    );
    const filtered = playlistId ? all.filter((pt) => pt.playlist_id === playlistId) : all;
    return [...filtered].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }

  async addTrackToPlaylist(playlistId: string, track: TrackReference): Promise<PlaylistTrackRecord> {
    const ref = toTrackReference(track);
    const all = safeReadJson<PlaylistTrackRecord[]>(STORAGE_KEYS.PLAYLIST_TRACKS, []);
    const existing = all.find(
      (pt) => pt.playlist_id === playlistId && pt.track_id === ref.track_id
    );
    if (existing) return existing;

    const playlistItems = all.filter((pt) => pt.playlist_id === playlistId);
    const record: PlaylistTrackRecord = {
      ...ref,
      id: generateId('pt'),
      playlist_id: playlistId,
      position: playlistItems.length,
      added_at: new Date().toISOString(),
    };

    safeWriteJson(STORAGE_KEYS.PLAYLIST_TRACKS, [...all, record]);
    return record;
  }

  async removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
    const all = safeReadJson<PlaylistTrackRecord[]>(STORAGE_KEYS.PLAYLIST_TRACKS, []);
    safeWriteJson(
      STORAGE_KEYS.PLAYLIST_TRACKS,
      all.filter((pt) => !(pt.playlist_id === playlistId && pt.track_id === trackId))
    );
  }

  async reorderPlaylistTracks(playlistId: string, orderedTrackIds: string[]): Promise<void> {
    const posMap = new Map<string, number>();
    orderedTrackIds.forEach((id, idx) => posMap.set(id, idx));
    const all = safeReadJson<PlaylistTrackRecord[]>(STORAGE_KEYS.PLAYLIST_TRACKS, []);
    const updated = all.map((pt) => {
      if (pt.playlist_id !== playlistId) return pt;
      const nextPos = posMap.get(pt.track_id);
      return nextPos !== undefined ? { ...pt, position: nextPos } : pt;
    });
    safeWriteJson(STORAGE_KEYS.PLAYLIST_TRACKS, updated);
  }

  async exportLibrary(): Promise<LibraryBackup> {
    return {
      version: 1,
      exported_at: new Date().toISOString(),
      liked_songs: await this.getLikedSongs(),
      playlists: await this.getPlaylists(),
      playlist_tracks: await this.getPlaylistTracks(),
    };
  }

  async importLibrary(backup: LibraryBackup): Promise<void> {
    if (!backup || backup.version !== 1) {
      throw new Error('Unsupported library backup format');
    }

    const currentLikes = await this.getLikedSongs();
    const mergedLikesMap = new Map<string, LikedSongRecord>();
    for (const item of [...currentLikes, ...(backup.liked_songs || [])]) {
      mergedLikesMap.set(item.track_id, {
        ...toTrackReference(item),
        liked_at: item.liked_at || item.created_at || new Date().toISOString(),
      });
    }

    const currentPlaylists = await this.getPlaylists();
    const mergedPlaylistsMap = new Map<string, Playlist>();
    for (const pl of [...currentPlaylists, ...(backup.playlists || [])]) {
      mergedPlaylistsMap.set(pl.id, pl);
    }

    const currentPlaylistTracks = await this.getPlaylistTracks();
    const mergedTracksMap = new Map<string, PlaylistTrackRecord>();
    for (const pt of [...currentPlaylistTracks, ...(backup.playlist_tracks || [])]) {
      const compositeKey = `${pt.playlist_id}::${pt.track_id}`;
      mergedTracksMap.set(compositeKey, {
        ...toTrackReference(pt),
        id: pt.id || generateId('pt'),
        playlist_id: pt.playlist_id,
        position: pt.position ?? 0,
        added_at: pt.added_at || new Date().toISOString(),
      });
    }

    safeWriteJson(STORAGE_KEYS.LIKED_SONGS, Array.from(mergedLikesMap.values()));
    safeWriteJson(STORAGE_KEYS.PLAYLISTS, Array.from(mergedPlaylistsMap.values()));
    safeWriteJson(STORAGE_KEYS.PLAYLIST_TRACKS, Array.from(mergedTracksMap.values()));
  }
}

export class SupabaseRepository implements LibraryRepository {
  private client: SupabaseClient;

  constructor(url: string, anonKey: string) {
    if (supabase && url === ENV_SUPABASE_URL && anonKey === ENV_SUPABASE_ANON_KEY) {
      this.client = supabase;
    } else {
      this.client = createClient(url, anonKey);
    }
  }

  async testConnection(): Promise<void> {
    const { error } = await this.client.from('playlists').select('id').limit(1);
    if (error) {
      throw logSupabaseError('SELECT', 'playlists', error);
    }
  }

  private normalizeLikedRow(row: Partial<LikedSongRecord> & TrackReference): LikedSongRecord {
    return {
      ...toTrackReference(row),
      liked_at: row.liked_at || row.created_at || new Date().toISOString(),
      created_at: row.created_at,
    };
  }

  async getLikedSongs(): Promise<LikedSongRecord[]> {
    // Primary query ordered by liked_at
    const primary = await this.client
      .from('liked_songs')
      .select('*')
      .order('liked_at', { ascending: false });

    if (!primary.error) {
      return ((primary.data || []) as LikedSongRecord[]).map((row) => this.normalizeLikedRow(row));
    }

    // Fallback to ordering by created_at if liked_at column does not exist
    if (isMissingColumnError(primary.error, 'liked_at')) {
      const byCreated = await this.client
        .from('liked_songs')
        .select('*')
        .order('created_at', { ascending: false });

      if (!byCreated.error) {
        return ((byCreated.data || []) as LikedSongRecord[]).map((row) =>
          this.normalizeLikedRow(row)
        );
      }

      if (isMissingColumnError(byCreated.error, 'created_at')) {
        const unordered = await this.client.from('liked_songs').select('*');
        if (!unordered.error) {
          return ((unordered.data || []) as LikedSongRecord[]).map((row) =>
            this.normalizeLikedRow(row)
          );
        }
        throw logSupabaseError('SELECT', 'liked_songs', unordered.error);
      }

      throw logSupabaseError('SELECT', 'liked_songs', byCreated.error);
    }

    throw logSupabaseError('SELECT', 'liked_songs', primary.error);
  }

  async likeTrack(track: TrackReference): Promise<LikedSongRecord> {
    const ref = toTrackReference(track);
    const now = new Date().toISOString();

    const stripUndefined = (obj: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

    // Attempt 1: upsert with liked_at
    const payloadWithLikedAt = stripUndefined({ ...ref, liked_at: now });
    const attempt1 = await this.client
      .from('liked_songs')
      .upsert(payloadWithLikedAt, { onConflict: 'track_id' })
      .select()
      .single();

    if (!attempt1.error && attempt1.data) {
      return this.normalizeLikedRow(attempt1.data as LikedSongRecord);
    }

    // Attempt 2: fallback to created_at or base columns if liked_at/optional columns differ
    if (attempt1.error && isMissingColumnError(attempt1.error)) {
      const fallbackPayload = isMissingColumnError(attempt1.error, 'liked_at')
        ? stripUndefined({
            track_id: ref.track_id,
            source: ref.source,
            title: ref.title,
            artist: ref.artist,
            artwork_url: ref.artwork_url,
            stream_url: ref.stream_url,
            duration: ref.duration,
            created_at: now,
          })
        : stripUndefined({
            track_id: ref.track_id,
            source: ref.source,
            title: ref.title,
            artist: ref.artist,
            artwork_url: ref.artwork_url,
            stream_url: ref.stream_url,
            duration: ref.duration,
            liked_at: now,
          });

      const attempt2 = await this.client
        .from('liked_songs')
        .upsert(fallbackPayload, { onConflict: 'track_id' })
        .select()
        .single();

      if (!attempt2.error && attempt2.data) {
        return this.normalizeLikedRow(attempt2.data as LikedSongRecord);
      }

      // Final minimal payload without timestamp columns (relies on DB default)
      const minimalPayload = {
        track_id: ref.track_id,
        source: ref.source,
        title: ref.title,
        artist: ref.artist,
        artwork_url: ref.artwork_url,
        stream_url: ref.stream_url,
        duration: ref.duration,
      };
      const attempt3 = await this.client
        .from('liked_songs')
        .upsert(minimalPayload, { onConflict: 'track_id' })
        .select()
        .single();

      if (!attempt3.error && attempt3.data) {
        return this.normalizeLikedRow(attempt3.data as LikedSongRecord);
      }

      throw logSupabaseError('INSERT', 'liked_songs', attempt3.error || attempt2.error);
    }

    throw logSupabaseError('INSERT', 'liked_songs', attempt1.error);
  }

  async unlikeTrack(trackId: string): Promise<void> {
    const { error } = await this.client.from('liked_songs').delete().eq('track_id', trackId);
    if (error) {
      throw logSupabaseError('DELETE', 'liked_songs', error);
    }
  }

  async getPlaylists(): Promise<Playlist[]> {
    const primary = await this.client
      .from('playlists')
      .select('*')
      .order('created_at', { ascending: true });

    if (!primary.error) {
      return (primary.data || []) as Playlist[];
    }

    if (isMissingColumnError(primary.error, 'created_at')) {
      const fallback = await this.client.from('playlists').select('*');
      if (!fallback.error) {
        return (fallback.data || []) as Playlist[];
      }
      throw logSupabaseError('SELECT', 'playlists', fallback.error);
    }

    throw logSupabaseError('SELECT', 'playlists', primary.error);
  }

  async createPlaylist(name: string, description?: string): Promise<Playlist> {
    const now = new Date().toISOString();
    const id = generateId('pl');
    const cleanName = name.trim();
    const cleanDesc = description?.trim() || undefined;

    const fullPayload: Record<string, unknown> = {
      id,
      name: cleanName,
      created_at: now,
      updated_at: now,
    };
    if (cleanDesc) {
      fullPayload.description = cleanDesc;
    }

    const attempt1 = await this.client.from('playlists').insert(fullPayload).select().single();
    if (!attempt1.error && attempt1.data) {
      return attempt1.data as Playlist;
    }

    if (attempt1.error && isMissingColumnError(attempt1.error)) {
      const minimal = { id, name: cleanName, created_at: now };
      const attempt2 = await this.client.from('playlists').insert(minimal).select().single();
      if (!attempt2.error && attempt2.data) {
        return attempt2.data as Playlist;
      }
      throw logSupabaseError('INSERT', 'playlists', attempt2.error || attempt1.error);
    }

    throw logSupabaseError('INSERT', 'playlists', attempt1.error);
  }

  async renamePlaylist(playlistId: string, name: string): Promise<void> {
    const cleanName = name.trim();
    const attempt1 = await this.client
      .from('playlists')
      .update({ name: cleanName, updated_at: new Date().toISOString() })
      .eq('id', playlistId);

    if (!attempt1.error) return;

    if (isMissingColumnError(attempt1.error, 'updated_at')) {
      const attempt2 = await this.client
        .from('playlists')
        .update({ name: cleanName })
        .eq('id', playlistId);
      if (!attempt2.error) return;
      throw logSupabaseError('UPDATE', 'playlists', attempt2.error);
    }

    throw logSupabaseError('UPDATE', 'playlists', attempt1.error);
  }

  async deletePlaylist(playlistId: string): Promise<void> {
    const { error } = await this.client.from('playlists').delete().eq('id', playlistId);
    if (error) {
      throw logSupabaseError('DELETE', 'playlists', error);
    }
  }

  async getPlaylistTracks(playlistId?: string): Promise<PlaylistTrackRecord[]> {
    let query = this.client.from('playlist_tracks').select('*').order('position', { ascending: true });
    if (playlistId) {
      query = query.eq('playlist_id', playlistId);
    }
    const primary = await query;
    if (!primary.error) {
      return (primary.data || []) as PlaylistTrackRecord[];
    }

    if (isMissingColumnError(primary.error, 'position')) {
      let fallbackQuery = this.client.from('playlist_tracks').select('*');
      if (playlistId) {
        fallbackQuery = fallbackQuery.eq('playlist_id', playlistId);
      }
      const fallback = await fallbackQuery;
      if (!fallback.error) {
        return (fallback.data || []) as PlaylistTrackRecord[];
      }
      throw logSupabaseError('SELECT', 'playlist_tracks', fallback.error);
    }

    throw logSupabaseError('SELECT', 'playlist_tracks', primary.error);
  }

  async addTrackToPlaylist(playlistId: string, track: TrackReference): Promise<PlaylistTrackRecord> {
    const ref = toTrackReference(track);
    const existing = await this.getPlaylistTracks(playlistId);
    const match = existing.find((pt) => pt.track_id === ref.track_id);
    if (match) return match;

    const recordId = generateId('pt');
    const now = new Date().toISOString();
    const fullRecord: Record<string, unknown> = {
      id: recordId,
      playlist_id: playlistId,
      track_id: ref.track_id,
      source: ref.source,
      title: ref.title,
      artist: ref.artist,
      artwork_url: ref.artwork_url,
      stream_url: ref.stream_url,
      duration: ref.duration,
      position: existing.length,
      added_at: now,
    };
    if (ref.album) fullRecord.album = ref.album;
    if (ref.genre) fullRecord.genre = ref.genre;

    const attempt1 = await this.client
      .from('playlist_tracks')
      .insert(fullRecord)
      .select()
      .single();

    if (!attempt1.error && attempt1.data) {
      return attempt1.data as PlaylistTrackRecord;
    }

    if (attempt1.error && isMissingColumnError(attempt1.error)) {
      const minimalRecord = {
        id: recordId,
        playlist_id: playlistId,
        track_id: ref.track_id,
        source: ref.source,
        title: ref.title,
        artist: ref.artist,
        artwork_url: ref.artwork_url,
        stream_url: ref.stream_url,
        duration: ref.duration,
      };
      const attempt2 = await this.client
        .from('playlist_tracks')
        .insert(minimalRecord)
        .select()
        .single();
      if (!attempt2.error && attempt2.data) {
        return {
          ...(attempt2.data as PlaylistTrackRecord),
          position: existing.length,
          added_at: now,
        };
      }
      throw logSupabaseError('INSERT', 'playlist_tracks', attempt2.error || attempt1.error);
    }

    throw logSupabaseError('INSERT', 'playlist_tracks', attempt1.error);
  }

  async removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
    const { error } = await this.client
      .from('playlist_tracks')
      .delete()
      .eq('playlist_id', playlistId)
      .eq('track_id', trackId);
    if (error) {
      throw logSupabaseError('DELETE', 'playlist_tracks', error);
    }
  }

  async reorderPlaylistTracks(playlistId: string, orderedTrackIds: string[]): Promise<void> {
    const updates = orderedTrackIds.map((trackId, index) =>
      this.client
        .from('playlist_tracks')
        .update({ position: index })
        .eq('playlist_id', playlistId)
        .eq('track_id', trackId)
    );
    const results = await Promise.all(updates);
    const firstError = results.find((r) => r.error)?.error;
    if (firstError && !isMissingColumnError(firstError, 'position')) {
      throw logSupabaseError('UPDATE', 'playlist_tracks', firstError);
    }
  }

  async exportLibrary(): Promise<LibraryBackup> {
    return {
      version: 1,
      exported_at: new Date().toISOString(),
      liked_songs: await this.getLikedSongs(),
      playlists: await this.getPlaylists(),
      playlist_tracks: await this.getPlaylistTracks(),
    };
  }

  async importLibrary(backup: LibraryBackup): Promise<void> {
    for (const song of backup.liked_songs || []) {
      await this.likeTrack(song);
    }
    for (const pl of backup.playlists || []) {
      const { error } = await this.client
        .from('playlists')
        .upsert(
          {
            id: pl.id,
            name: pl.name,
            description: pl.description,
            created_at: pl.created_at,
          },
          { onConflict: 'id' }
        );
      if (error) {
        throw logSupabaseError('UPSERT', 'playlists', error);
      }
    }
    for (const pt of backup.playlist_tracks || []) {
      await this.addTrackToPlaylist(pt.playlist_id, pt);
    }
  }
}

/**
 * Wraps SupabaseRepository as the primary store and falls back to LocalStorageRepository
 * only if a Supabase read/insert/update/delete operation fails.
 */
export class SupabaseWithFallbackRepository implements LibraryRepository {
  private primary: SupabaseRepository;
  private fallback: LocalStorageRepository;
  private onError?: (err: Error) => void;

  constructor(
    primary: SupabaseRepository,
    fallback: LocalStorageRepository,
    onError?: (err: Error) => void
  ) {
    this.primary = primary;
    this.fallback = fallback;
    this.onError = onError;
  }

  private async runWithFallback<T>(
    label: string,
    remoteOp: () => Promise<T>,
    localOp: () => Promise<T>
  ): Promise<T> {
    try {
      return await remoteOp();
    } catch (err) {
      const normalized = err instanceof Error ? err : new Error(String(err));
      console.warn(`[Database Fallback] ${label} falling back to localStorage:`, normalized.message);
      this.onError?.(normalized);
      return localOp();
    }
  }

  getLikedSongs() {
    return this.runWithFallback(
      'getLikedSongs',
      () => this.primary.getLikedSongs(),
      () => this.fallback.getLikedSongs()
    );
  }

  likeTrack(track: TrackReference) {
    return this.runWithFallback(
      'likeTrack',
      () => this.primary.likeTrack(track),
      () => this.fallback.likeTrack(track)
    );
  }

  unlikeTrack(trackId: string) {
    return this.runWithFallback(
      'unlikeTrack',
      () => this.primary.unlikeTrack(trackId),
      () => this.fallback.unlikeTrack(trackId)
    );
  }

  getPlaylists() {
    return this.runWithFallback(
      'getPlaylists',
      () => this.primary.getPlaylists(),
      () => this.fallback.getPlaylists()
    );
  }

  createPlaylist(name: string, description?: string) {
    return this.runWithFallback(
      'createPlaylist',
      () => this.primary.createPlaylist(name, description),
      () => this.fallback.createPlaylist(name, description)
    );
  }

  renamePlaylist(playlistId: string, name: string) {
    return this.runWithFallback(
      'renamePlaylist',
      () => this.primary.renamePlaylist(playlistId, name),
      () => this.fallback.renamePlaylist(playlistId, name)
    );
  }

  deletePlaylist(playlistId: string) {
    return this.runWithFallback(
      'deletePlaylist',
      () => this.primary.deletePlaylist(playlistId),
      () => this.fallback.deletePlaylist(playlistId)
    );
  }

  getPlaylistTracks(playlistId?: string) {
    return this.runWithFallback(
      'getPlaylistTracks',
      () => this.primary.getPlaylistTracks(playlistId),
      () => this.fallback.getPlaylistTracks(playlistId)
    );
  }

  addTrackToPlaylist(playlistId: string, track: TrackReference) {
    return this.runWithFallback(
      'addTrackToPlaylist',
      () => this.primary.addTrackToPlaylist(playlistId, track),
      () => this.fallback.addTrackToPlaylist(playlistId, track)
    );
  }

  removeTrackFromPlaylist(playlistId: string, trackId: string) {
    return this.runWithFallback(
      'removeTrackFromPlaylist',
      () => this.primary.removeTrackFromPlaylist(playlistId, trackId),
      () => this.fallback.removeTrackFromPlaylist(playlistId, trackId)
    );
  }

  reorderPlaylistTracks(playlistId: string, orderedTrackIds: string[]) {
    return this.runWithFallback(
      'reorderPlaylistTracks',
      () => this.primary.reorderPlaylistTracks(playlistId, orderedTrackIds),
      () => this.fallback.reorderPlaylistTracks(playlistId, orderedTrackIds)
    );
  }

  exportLibrary() {
    return this.runWithFallback(
      'exportLibrary',
      () => this.primary.exportLibrary(),
      () => this.fallback.exportLibrary()
    );
  }

  importLibrary(backup: LibraryBackup) {
    return this.runWithFallback(
      'importLibrary',
      () => this.primary.importLibrary(backup),
      () => this.fallback.importLibrary(backup)
    );
  }
}

export function getStoredSupabaseConfig(): SupabaseConfig {
  const stored = safeReadJson<Partial<SupabaseConfig>>(STORAGE_KEYS.SUPABASE_CONFIG, {});

  const url = (stored.url || ENV_SUPABASE_URL).trim();
  const anonKey = (stored.anonKey || ENV_SUPABASE_ANON_KEY).trim();
  const hasEnvKeys = Boolean(ENV_SUPABASE_URL && ENV_SUPABASE_ANON_KEY);
  const enabled =
    stored.enabled !== undefined ? Boolean(stored.enabled) : Boolean(hasEnvKeys || (url && anonKey));

  return { url, anonKey, enabled };
}

export function saveSupabaseConfig(config: SupabaseConfig): void {
  safeWriteJson(STORAGE_KEYS.SUPABASE_CONFIG, config);
}

export const localRepository = new LocalStorageRepository();

export function createActiveRepository(
  config: SupabaseConfig,
  onSupabaseError?: (err: Error) => void
): LibraryRepository {
  const url = config.url.trim() || ENV_SUPABASE_URL;
  const anonKey = config.anonKey.trim() || ENV_SUPABASE_ANON_KEY;

  if (config.enabled && url && anonKey) {
    const remote = new SupabaseRepository(url, anonKey);
    return new SupabaseWithFallbackRepository(remote, localRepository, onSupabaseError);
  }

  if (!url || !anonKey) {
    console.info(
      '[Database] VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY not configured; using localStorage fallback.'
    );
  }

  return localRepository;
}

function getActiveSupabaseClient(): SupabaseClient | null {
  const cfg = getStoredSupabaseConfig();
  const url = cfg.url.trim() || ENV_SUPABASE_URL;
  const anonKey = cfg.anonKey.trim() || ENV_SUPABASE_ANON_KEY;
  if (!cfg.enabled || !url || !anonKey) return null;
  if (supabase && url === ENV_SUPABASE_URL && anonKey === ENV_SUPABASE_ANON_KEY) {
    return supabase;
  }
  return createClient(url, anonKey);
}

export async function getSavedCustomLyrics(trackId: string): Promise<string | null> {
  const localMap = safeReadJson<Record<string, string>>(STORAGE_KEYS.CUSTOM_LYRICS, {});
  const localValue = localMap[trackId] || null;

  const client = getActiveSupabaseClient();
  if (!client) return localValue;

  try {
    const { data, error } = await client
      .from('track_lyrics')
      .select('lyrics_text')
      .eq('track_id', trackId)
      .maybeSingle();

    if (!error && data && typeof data.lyrics_text === 'string' && data.lyrics_text.trim()) {
      return data.lyrics_text;
    }
    if (error) {
      console.warn('[Supabase] Custom lyrics lookup fell back to localStorage:', error.message);
    }
  } catch {
    // Graceful localStorage fallback
  }

  return localValue;
}

export async function saveCustomLyrics(trackId: string, lyricsText: string): Promise<void> {
  const cleaned = lyricsText.trim();
  const localMap = safeReadJson<Record<string, string>>(STORAGE_KEYS.CUSTOM_LYRICS, {});
  if (cleaned) {
    localMap[trackId] = cleaned;
  } else {
    delete localMap[trackId];
  }
  safeWriteJson(STORAGE_KEYS.CUSTOM_LYRICS, localMap);

  const client = getActiveSupabaseClient();
  if (!client) return;

  try {
    if (!cleaned) {
      await client.from('track_lyrics').delete().eq('track_id', trackId);
      return;
    }
    const { error } = await client.from('track_lyrics').upsert(
      {
        track_id: trackId,
        lyrics_text: cleaned,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'track_id' }
    );
    if (error) {
      console.warn('[Supabase] Saved lyrics locally; track_lyrics sync warning:', error.message);
    }
  } catch (err) {
    console.warn('[Supabase] Saved lyrics locally; cloud sync unavailable:', err);
  }
}

export async function deleteCustomLyrics(trackId: string): Promise<void> {
  await saveCustomLyrics(trackId, '');
}
