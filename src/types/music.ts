export type TrackSource = 'itunes' | 'youtube' | 'audius' | 'custom';

export type SearchSourceFilter = 'all' | 'youtube' | 'audius';

export interface StreamCandidate {
  url: string;
  isPreview: boolean;
  source:
    | 'jiosaavn'
    | 'soundcloud'
    | 'audius'
    | 'youtube'
    | 'piped'
    | 'invidious'
    | 'jamendo'
    | 'internetarchive'
    | 'external'
    | 'itunes-preview'
    | 'offline';
  title?: string;
  artist?: string;
  duration?: number;
  mimeType?: string;
  verified206?: boolean;
  streamKind?: 'direct' | 'hls_mp4';
  matchConfidence?: number;
}

export interface TrackReference {
  track_id: string;
  source: TrackSource;
  title: string;
  artist: string;
  artwork_url: string;
  stream_url: string;
  duration: number; // seconds
  album?: string;
  genre?: string;
}

export interface Track extends TrackReference {
  play_count?: number;
  is_playable_offline?: boolean;
  preview_url?: string;
}

export interface LikedSongRecord extends TrackReference {
  liked_at: string;
  created_at?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  created_at: string;
  updated_at?: string;
}

export interface PlaylistTrackRecord extends TrackReference {
  id: string;
  playlist_id: string;
  position: number;
  added_at: string;
}

export interface OfflineTrackRecord extends TrackReference {
  id: string; // matches track_id
  audioBlob: Blob;
  sizeBytes: number;
  downloadedAt: string;
  isAutoCached: boolean;
}

export interface LyricWord {
  time: number; // seconds
  text: string;
}

export interface LyricLine {
  time: number; // seconds
  text: string;
  words?: LyricWord[]; // present only when source LRC contains real <mm:ss.xx> word timings
}

export interface LyricsData {
  synced: LyricLine[];
  plain: string | null;
  source: 'lrc' | 'curated' | 'manual' | 'none';
  rawText?: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type NavSection =
  | { type: 'home' }
  | { type: 'library' }
  | { type: 'search' }
  | { type: 'liked' }
  | { type: 'downloads' }
  | { type: 'playlist'; playlistId: string }
  | { type: 'artist'; artistName: string; seedArtwork?: string }
  | { type: 'album'; albumName: string; artistName?: string; seedArtwork?: string };

export interface TrackPlayRecord {
  track: TrackReference;
  playCount: number;
  totalSeconds: number;
  lastPlayedAt: string;
}

export interface ArtistStat {
  artist: string;
  playCount: number;
  totalSeconds: number;
  artwork_url: string;
}

export interface GenreStat {
  genre: string;
  playCount: number;
  totalSeconds: number;
}

export interface ListeningStats {
  totalSecondsListened: number;
  totalPlays: number;
  topSong: TrackPlayRecord | null;
  lastPlayed: TrackPlayRecord | null;
  recentTracks: TrackPlayRecord[];
  topArtists?: ArtistStat[];
  topGenres?: GenreStat[];
  dailyStreak?: number;
  peakPeriod?: string;
}

export interface RecentSearchItem {
  id: string;
  query: string;
  title: string;
  subtitle: string;
  artwork_url: string;
  searchedAt: string;
  track?: TrackReference;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  enabled: boolean;
}

export interface LibraryBackup {
  version: 1;
  exported_at: string;
  liked_songs: LikedSongRecord[];
  playlists: Playlist[];
  playlist_tracks: PlaylistTrackRecord[];
}
