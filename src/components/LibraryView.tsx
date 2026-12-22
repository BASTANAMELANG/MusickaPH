import {
  ChevronRight,
  Download,
  Heart,
  ListMusic,
  Play,
  Plus,
  Upload,
  User,
} from 'lucide-react';
import type { ListeningStats, NavSection, Playlist, Track } from '../types/music';
import { formatBytes } from '../utils/format';
import { ArtworkImage } from './ArtworkImage';
import { PlaylistCover } from './PlaylistCover';

interface LibraryViewProps {
  listeningStats: ListeningStats;
  likedSongs: Track[];
  downloadsCount: number;
  downloadsBytes: number;
  playlists: Playlist[];
  getTracksForPlaylist: (playlistId: string) => Track[];
  onNavigate: (nav: NavSection) => void;
  onPlayTrack: (track: Track, list?: Track[]) => void;
  onOpenCreatePlaylist: () => void;
  onOpenImportPlaylist: () => void;
  onOpenSettings: () => void;
}

export function LibraryView({
  listeningStats,
  likedSongs,
  downloadsCount,
  downloadsBytes,
  playlists,
  getTracksForPlaylist,
  onNavigate,
  onPlayTrack,
  onOpenCreatePlaylist,
  onOpenImportPlaylist,
  onOpenSettings,
}: LibraryViewProps) {
  const minutesListened = Math.floor(listeningStats.totalSecondsListened / 60);
  const topSong = listeningStats.topSong;

  return (
    <div className="px-4 sm:px-8 pt-5 pb-12 max-w-6xl mx-auto space-y-8">
      {/* Header */}
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Library
          </h1>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Profile and settings"
          className="w-10 h-10 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-white flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <User size={16} />
        </button>
      </header>

      {/* Horizontal Your Listening Experience Stat Cards */}
      <section aria-label="Your Listening Experience" className="space-y-3">
        <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
          Your Listening Experience
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Minutes Listened Card */}
          <div className="rounded-3xl bg-[#121212] border border-white/[0.07] p-5 sm:p-6 flex flex-col justify-between min-h-[148px]">
            <div className="text-[11px] font-semibold tracking-wider text-[#9CA3AF]">
              MINUTES LISTENED
            </div>
            <div className="mt-4">
              <div className="font-display font-mono-num text-4xl sm:text-5xl font-bold tracking-tight text-white">
                {minutesListened.toLocaleString()}
              </div>
              <div className="text-xs text-[#9CA3AF] mt-1.5 font-mono-num">
                {listeningStats.totalPlays} {listeningStats.totalPlays === 1 ? 'play' : 'plays'} tracked locally
              </div>
            </div>
          </div>

          {/* Top Song Highlight Card (Warm Amber / Slate Accent) */}
          <div
            className="rounded-3xl border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between min-h-[148px]"
            style={{
              backgroundImage:
                'linear-gradient(135deg, #21190F 0%, #151515 62%, #121519 100%)',
            }}
          >
            <div className="text-[11px] font-semibold tracking-wider text-amber-300/90">
              TOP SONG
            </div>

            {topSong ? (
              <button
                type="button"
                onClick={() => onPlayTrack({ ...topSong.track })}
                className="group flex items-center gap-3.5 mt-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-2xl"
              >
                <div className="relative shrink-0">
                  <ArtworkImage
                    src={topSong.track.artwork_url}
                    alt={`${topSong.track.title} artwork`}
                    className="w-14 h-14 rounded-xl border border-white/[0.08]"
                    iconSize={20}
                  />
                  <span className="absolute inset-0 rounded-xl bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                    <Play size={18} fill="currentColor" className="ml-0.5" />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display text-base sm:text-lg font-bold text-white truncate">
                    {topSong.track.title}
                  </div>
                  <div className="text-xs text-[#9CA3AF] truncate mt-0.5">
                    {topSong.track.artist} ·{' '}
                    <span className="font-mono-num text-amber-200/90">
                      {topSong.playCount} {topSong.playCount === 1 ? 'play' : 'plays'}
                    </span>
                  </div>
                </div>
              </button>
            ) : (
              <div className="mt-4">
                <div className="text-sm font-medium text-white/80">No top song yet</div>
                <div className="text-xs text-[#9CA3AF] mt-1">
                  Start listening to track your favorite song.
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Clean Downloads & Liked Songs Row Links */}
      <section aria-label="Collections" className="rounded-3xl bg-[#121212] border border-white/[0.07] divide-y divide-white/[0.06] overflow-hidden">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'downloads' })}
          className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#181818] transition-colors text-left focus-visible:outline-none focus-visible:bg-[#181818]"
        >
          <div className="w-10 h-10 rounded-xl bg-[#1A1A1A] border border-white/[0.08] flex items-center justify-center text-white shrink-0">
            <Download size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">Local Music</div>
            <div className="text-xs text-[#9CA3AF] font-mono-num mt-0.5">
              {downloadsCount} {downloadsCount === 1 ? 'track' : 'tracks'} · {formatBytes(downloadsBytes)}
            </div>
          </div>
          <ChevronRight size={18} className="text-[#9CA3AF] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'liked' })}
          className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#181818] transition-colors text-left focus-visible:outline-none focus-visible:bg-[#181818]"
        >
          <div className="w-10 h-10 rounded-xl bg-[#1A1A1A] border border-white/[0.08] flex items-center justify-center text-amber-400 shrink-0">
            <Heart size={18} fill="currentColor" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">Liked Songs</div>
            <div className="text-xs text-[#9CA3AF] font-mono-num mt-0.5">
              {likedSongs.length} {likedSongs.length === 1 ? 'track' : 'tracks'}
            </div>
          </div>
          <ChevronRight size={18} className="text-[#9CA3AF] shrink-0" />
        </button>
      </section>

      {/* Playlists Square Dark Grid */}
      <section aria-label="Playlists" className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-lg font-bold tracking-tight text-white">
            Playlists
          </h2>
          <span className="text-xs text-[#9CA3AF] font-mono-num">
            {playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
          {/* + New Playlist Card */}
          <button
            type="button"
            onClick={onOpenCreatePlaylist}
            className="group aspect-square rounded-3xl bg-[#121212] hover:bg-[#181818] border border-dashed border-white/[0.14] hover:border-white/[0.26] p-5 flex flex-col items-center justify-center gap-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <div className="w-12 h-12 rounded-full bg-[#1A1A1A] group-hover:bg-[#242424] border border-white/[0.08] flex items-center justify-center text-white transition-colors">
              <Plus size={22} />
            </div>
            <span className="text-sm font-semibold text-white">New Playlist</span>
          </button>

          {/* Import Playlist Card */}
          <button
            type="button"
            onClick={onOpenImportPlaylist}
            className="group aspect-square rounded-3xl bg-[#121212] hover:bg-[#181818] border border-white/[0.07] hover:border-white/[0.16] p-5 flex flex-col items-center justify-center gap-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <div className="w-12 h-12 rounded-full bg-[#1A1A1A] group-hover:bg-[#242424] border border-white/[0.08] flex items-center justify-center text-[#9CA3AF] group-hover:text-white transition-colors">
              <Upload size={20} />
            </div>
            <span className="text-sm font-semibold text-white">Import Playlist</span>
          </button>

          {/* Existing Custom Playlists */}
          {playlists.map((playlist) => {
            const plTracks = getTracksForPlaylist(playlist.id);
            return (
              <button
                key={playlist.id}
                type="button"
                onClick={() => onNavigate({ type: 'playlist', playlistId: playlist.id })}
                className="group aspect-square rounded-3xl bg-[#121212] hover:bg-[#181818] border border-white/[0.07] hover:border-white/[0.16] p-3.5 flex flex-col text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 overflow-hidden"
              >
                <div className="flex-1 min-h-0 w-full rounded-2xl overflow-hidden bg-[#181818] flex items-center justify-center">
                  {plTracks.length > 0 ? (
                    <PlaylistCover
                      tracks={plTracks}
                      alt={playlist.name}
                      className="w-full h-full rounded-2xl"
                      iconSize={28}
                    />
                  ) : (
                    <ListMusic size={28} className="text-[#9CA3AF]" />
                  )}
                </div>
                <div className="pt-3 px-1 min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    {playlist.name}
                  </div>
                  <div className="text-xs text-[#9CA3AF] font-mono-num truncate mt-0.5">
                    {plTracks.length} {plTracks.length === 1 ? 'track' : 'tracks'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
