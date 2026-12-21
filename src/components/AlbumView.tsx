import { ArrowLeft, Check, Download, Loader2, Play, Shuffle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type AlbumDetails, fetchAlbumDetails } from '../services/musicSource';
import type { Playlist, Track } from '../types/music';
import { formatTotalDuration } from '../utils/format';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface AlbumViewProps {
  albumName: string;
  artistName?: string;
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
  onDownloadAlbum: (tracks: Track[]) => void;
  onRemoveAlbumDownloads: (tracks: Track[]) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenArtist: (artistName: string, seedArtwork?: string) => void;
}

export function AlbumView({
  albumName,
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
  onDownloadAlbum,
  onRemoveAlbumDownloads,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onOpenArtist,
}: AlbumViewProps) {
  const [details, setDetails] = useState<AlbumDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    void fetchAlbumDetails(albumName, artistName, seedArtwork)
      .then((data) => {
        if (active) setDetails(data);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [albumName, artistName, seedArtwork]);

  const tracks = details?.tracks || [];
  const totalSeconds = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
  const allDownloaded = tracks.length > 0 && tracks.every((t) => isTrackDownloaded(t.track_id));
  const anyDownloading = tracks.some((t) => isTrackDownloading(t.track_id));
  const displayTitle = details?.title || albumName;
  const displayArtist = details?.artist || artistName || '';
  const heroArt = details?.artworkUrl || seedArtwork || '';

  return (
    <div className="px-4 sm:px-8 pt-5 pb-12 max-w-6xl mx-auto space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors"
      >
        <ArrowLeft size={14} />
        <span>Back</span>
      </button>

      {/* Album Hero Header */}
      <header className="flex flex-col sm:flex-row sm:items-end gap-6 pb-6 border-b border-white/[0.06]">
        <ArtworkImage
          src={heroArt}
          alt={displayTitle}
          className="w-32 h-32 sm:w-44 sm:h-44 rounded-2xl shadow-2xl border border-white/[0.08] shrink-0"
          iconSize={44}
        />

        <div className="min-w-0 flex-1 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            Album{details?.genre ? ` · ${details.genre}` : ''}
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white text-balance">
            {displayTitle}
          </h1>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-[#9CA3AF]">
            {displayArtist && (
              <button
                type="button"
                onClick={() => onOpenArtist(displayArtist, heroArt)}
                className="font-semibold text-white hover:text-amber-300 hover:underline transition-colors"
              >
                {displayArtist}
              </button>
            )}
            {details?.releaseYear && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{details.releaseYear}</span>
              </>
            )}
            {!isLoading && tracks.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">
                  {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{formatTotalDuration(totalSeconds)}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onPlayAll(tracks, false)}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-40 disabled:pointer-events-none text-black text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Play size={15} fill="currentColor" />
              <span>Play Album</span>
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

            {tracks.length > 0 && (
              allDownloaded ? (
                <button
                  type="button"
                  onClick={() => onRemoveAlbumDownloads(tracks)}
                  className="px-4 py-2.5 rounded-full bg-emerald-500/15 hover:bg-white/[0.12] border border-emerald-400/20 text-emerald-300 hover:text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <Check size={14} />
                  <span>Saved Offline</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={anyDownloading}
                  onClick={() => onDownloadAlbum(tracks)}
                  className="px-4 py-2.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] disabled:opacity-60 text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  {anyDownloading ? (
                    <Loader2 size={14} className="animate-spin text-amber-300" />
                  ) : (
                    <Download size={14} />
                  )}
                  <span>{anyDownloading ? 'Downloading...' : 'Download All'}</span>
                </button>
              )
            )}
          </div>
        </div>
      </header>

      {/* Tracklist */}
      {isLoading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-sm text-[#9CA3AF]">
          <Loader2 size={22} className="animate-spin text-amber-300" />
          <span>Loading tracklist for {albumName}...</span>
        </div>
      ) : tracks.length === 0 ? (
        <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-12 text-center space-y-2">
          <p className="text-base font-medium text-white">Tracklist unavailable</p>
          <p className="text-xs sm:text-sm text-[#9CA3AF]">
            We couldn&apos;t load tracks for &quot;{albumName}&quot; right now.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-2">
            {tracks.map((track, idx) => (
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
                onOpenArtist={onOpenArtist}
              />
            ))}
          </div>

          {displayArtist && (
            <div className="flex justify-start">
              <button
                type="button"
                onClick={() => onOpenArtist(displayArtist, heroArt)}
                className="px-4 py-2 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-xs font-semibold text-zinc-200 hover:text-white transition-colors"
              >
                More by {displayArtist}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
