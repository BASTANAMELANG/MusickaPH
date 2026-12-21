import { ArrowLeft, Disc3, Loader2, Play, Shuffle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type ArtistProfile, fetchArtistProfile } from '../services/musicSource';
import type { Playlist, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface ArtistViewProps {
  artistName: string;
  seedArtwork?: string;
  currentTrackId?: string;
  isPlaying: boolean;
  isTrackLiked: (trackId: string) => boolean;
  isTrackDownloaded: (trackId: string) => boolean;
  isTrackDownloading: (trackId: string) => boolean;
  playlists: Playlist[];
  onBack: () => void;
  onPlayAll: (tracks: Track[], shuffle: boolean) => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (track: Track) => void;
  onDownloadTrack: (track: Track) => void;
  onDeleteDownload: (trackId: string) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenAlbum: (albumName: string, artistName?: string, seedArtwork?: string) => void;
}

export function ArtistView({
  artistName,
  seedArtwork,
  currentTrackId,
  isPlaying,
  isTrackLiked,
  isTrackDownloaded,
  isTrackDownloading,
  playlists,
  onBack,
  onPlayAll,
  onPlayTrack,
  onToggleLike,
  onDownloadTrack,
  onDeleteDownload,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onOpenAlbum,
}: ArtistViewProps) {
  const [profile, setProfile] = useState<ArtistProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showAllTracks, setShowAllTracks] = useState(false);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setShowAllTracks(false);
    void fetchArtistProfile(artistName, seedArtwork)
      .then((data) => {
        if (active) setProfile(data);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [artistName, seedArtwork]);

  const tracks = profile?.topTracks || [];
  const visibleTracks = showAllTracks ? tracks : tracks.slice(0, 8);
  const albums = profile?.albums || [];
  const displayArtist = profile?.artist || artistName;
  const heroArt = profile?.artworkUrl || seedArtwork || '';

  return (
    <div className="px-4 sm:px-8 pt-5 pb-12 max-w-6xl mx-auto space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors"
      >
        <ArrowLeft size={14} />
        <span>Back</span>
      </button>

      {/* Hero Header */}
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-amber-500/[0.12] via-[#121212] to-[#0A0A0A] border border-white/[0.07] p-5 sm:p-8 flex flex-col sm:flex-row sm:items-end gap-5 sm:gap-7">
        <ArtworkImage
          src={heroArt}
          alt={displayArtist}
          className="w-28 h-28 sm:w-40 sm:h-40 rounded-full shadow-2xl border border-white/[0.12] shrink-0"
          iconSize={40}
        />

        <div className="min-w-0 flex-1 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            Artist{profile?.genre ? ` · ${profile.genre}` : ''}
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white text-balance">
            {displayArtist}
          </h1>
          <div className="flex items-center gap-2 text-xs sm:text-sm text-[#9CA3AF] font-mono-num">
            {isLoading ? (
              <span>Loading catalog...</span>
            ) : (
              <>
                <span>
                  {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {albums.length} {albums.length === 1 ? 'release' : 'releases'}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onPlayAll(tracks, false)}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-40 disabled:pointer-events-none text-black text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Play size={15} fill="currentColor" />
              <span>Play Top Tracks</span>
            </button>

            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onPlayAll(tracks, true)}
              className="px-4 py-2.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] disabled:opacity-40 disabled:pointer-events-none text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Shuffle size={14} />
              <span>Shuffle</span>
            </button>
          </div>
        </div>
      </header>

      {isLoading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-sm text-[#9CA3AF]">
          <Loader2 size={22} className="animate-spin text-amber-300" />
          <span>Loading songs and albums by {artistName}...</span>
        </div>
      ) : tracks.length === 0 && albums.length === 0 ? (
        <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-12 text-center space-y-2">
          <p className="text-base font-medium text-white">No catalog results found</p>
          <p className="text-xs sm:text-sm text-[#9CA3AF]">
            We couldn&apos;t load releases for &quot;{artistName}&quot; right now. Try searching instead.
          </p>
        </div>
      ) : (
        <>
          {/* Top Tracks */}
          {tracks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-white">Popular Tracks</h2>
                {tracks.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTracks((prev) => !prev)}
                    className="text-xs font-semibold text-amber-300 hover:text-amber-200 transition-colors"
                  >
                    {showAllTracks ? 'Show less' : `Show all (${tracks.length})`}
                  </button>
                )}
              </div>

              <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-2">
                {visibleTracks.map((track, idx) => (
                  <TrackRow
                    key={track.track_id}
                    track={track}
                    index={idx}
                    isCurrent={currentTrackId === track.track_id}
                    isPlaying={isPlaying}
                    isLiked={isTrackLiked(track.track_id)}
                    isDownloaded={isTrackDownloaded(track.track_id)}
                    isDownloading={isTrackDownloading(track.track_id)}
                    playlists={playlists}
                    onPlay={() => onPlayTrack(track, tracks)}
                    onToggleLike={() => onToggleLike(track)}
                    onDownload={() => onDownloadTrack(track)}
                    onDeleteDownload={() => onDeleteDownload(track.track_id)}
                    onAddToQueue={() => onAddToQueue(track)}
                    onPlayNext={onPlayNext ? () => onPlayNext(track) : undefined}
                    onAddToPlaylist={(plId) => onAddToPlaylist(plId, track)}
                    onOpenAlbum={onOpenAlbum}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Albums & Singles Grid */}
          {albums.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                <Disc3 size={18} className="text-amber-300" />
                <span>Albums &amp; Singles</span>
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-5">
                {albums.map((album) => (
                  <button
                    key={`${album.collectionId || album.title}`}
                    type="button"
                    onClick={() => onOpenAlbum(album.title, album.artist, album.artworkUrl)}
                    className="group text-left rounded-2xl bg-[#121212] hover:bg-[#1B1B1B] border border-white/[0.06] p-3 space-y-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60"
                  >
                    <ArtworkImage
                      src={album.artworkUrl}
                      alt={album.title}
                      className="w-full aspect-square rounded-xl shadow-lg group-hover:scale-[1.02] transition-transform"
                      iconSize={28}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-semibold text-white truncate group-hover:text-amber-200 transition-colors">
                        {album.title}
                      </div>
                      <div className="text-xs text-[#9CA3AF] truncate font-mono-num">
                        {[album.releaseYear, album.trackCount ? `${album.trackCount} tracks` : null]
                          .filter(Boolean)
                          .join(' · ') || album.genre || 'Release'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
