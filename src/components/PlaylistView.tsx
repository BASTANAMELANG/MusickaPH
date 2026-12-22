import { ArrowLeft, ArrowUpDown, Check, Download, Loader2, Pencil, Play, Search, Shuffle, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Playlist, Track } from '../types/music';
import { formatTotalDuration } from '../utils/format';
import { PlaylistCover } from './PlaylistCover';
import { TrackRow } from './TrackRow';

interface PlaylistViewProps {
  mode: 'liked' | 'playlist';
  playlist?: Playlist;
  tracks: Track[];
  currentTrackId?: string;
  isPlaying: boolean;
  isTrackLiked: (trackId: string) => boolean;
  isTrackDownloaded: (trackId: string) => boolean;
  isTrackDownloading: (trackId: string) => boolean;
  playlists: Playlist[];
  onBack?: () => void;
  onPlayAll: (shuffle: boolean) => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (track: Track) => void;
  onDownloadTrack: (track: Track) => void;
  onDeleteDownload: (trackId: string) => void;
  onDownloadPlaylist: (tracks: Track[]) => void;
  onRemovePlaylistDownloads: (tracks: Track[]) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onRemoveFromPlaylist?: (trackId: string) => void;
  onReorderTracks?: (fromIndex: number, toIndex: number) => void;
  onRenamePlaylist?: () => void;
  onDeletePlaylist?: () => void;
  onOpenArtist?: (artistName: string, seedArtwork?: string) => void;
  onOpenAlbum?: (albumName: string, artistName?: string, seedArtwork?: string) => void;
}

export function PlaylistView({
  mode,
  playlist,
  tracks,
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
  onDownloadPlaylist,
  onRemovePlaylistDownloads,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onReorderTracks,
  onRenamePlaylist,
  onDeletePlaylist,
  onOpenArtist,
  onOpenAlbum,
}: PlaylistViewProps) {
  const [filterText, setFilterText] = useState('');
  const [reorderMode, setReorderMode] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const totalSeconds = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
  const title = mode === 'liked' ? 'Liked Songs' : playlist?.name || 'Playlist';
  const allDownloaded = tracks.length > 0 && tracks.every((t) => isTrackDownloaded(t.track_id));
  const anyDownloading = tracks.some((t) => isTrackDownloading(t.track_id));
  const canReorder = mode === 'playlist' && Boolean(onReorderTracks) && tracks.length > 1 && !filterText.trim();

  const visibleTracks = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
    );
  }, [tracks, filterText]);

  return (
    <div className="px-4 sm:px-8 pt-5 pb-12 max-w-6xl mx-auto space-y-6">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors"
        >
          <ArrowLeft size={14} />
          <span>Library</span>
        </button>
      )}

      {/* Header Banner */}
      <header className="flex flex-col sm:flex-row sm:items-end gap-6 pb-6 border-b border-white/[0.06]">
        <PlaylistCover
          tracks={tracks}
          alt={title}
          mode={mode}
          className="w-32 h-32 sm:w-40 sm:h-40 rounded-2xl shadow-2xl shrink-0"
          iconSize={44}
        />

        <div className="min-w-0 flex-1 space-y-3">
          <div className="text-xs font-medium uppercase tracking-wider text-[#9CA3AF]">
            {mode === 'liked' ? 'Personal Collection' : 'Custom Playlist'}
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white text-balance">
            {title}
          </h1>
          {playlist?.description && (
            <p className="text-sm text-[#9CA3AF] max-w-2xl">{playlist.description}</p>
          )}
          <div className="flex items-center gap-2 text-xs sm:text-sm text-[#9CA3AF] font-mono-num">
            <span>
              {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatTotalDuration(totalSeconds)}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onPlayAll(false)}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-40 disabled:pointer-events-none text-black text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Play size={15} fill="currentColor" />
              <span>Play All</span>
            </button>

            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onPlayAll(true)}
              className="px-4 py-2.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] disabled:opacity-40 disabled:pointer-events-none text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Shuffle size={14} />
              <span>Shuffle</span>
            </button>

            {tracks.length > 0 && (
              allDownloaded ? (
                <button
                  type="button"
                  onClick={() => onRemovePlaylistDownloads(tracks)}
                  title="Remove downloaded tracks in this list"
                  className="px-4 py-2.5 rounded-full bg-emerald-500/15 hover:bg-white/[0.12] border border-emerald-400/20 text-emerald-300 hover:text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <Check size={14} />
                  <span>Saved Offline</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={anyDownloading}
                  onClick={() => onDownloadPlaylist(tracks)}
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

            {mode === 'playlist' && onReorderTracks && tracks.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setFilterText('');
                  setReorderMode((prev) => !prev);
                }}
                className={`px-4 py-2.5 rounded-full text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 border ${
                  reorderMode
                    ? 'bg-amber-400 text-black border-amber-300'
                    : 'bg-[#1A1A1A] hover:bg-[#242424] border-white/[0.08] text-white'
                }`}
              >
                <ArrowUpDown size={14} />
                <span>{reorderMode ? 'Done' : 'Reorder'}</span>
              </button>
            )}

            {mode === 'playlist' && onRenamePlaylist && (
              <button
                type="button"
                onClick={onRenamePlaylist}
                aria-label="Rename playlist"
                className="p-2.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-[#9CA3AF] hover:text-white transition-colors"
              >
                <Pencil size={15} />
              </button>
            )}

            {mode === 'playlist' && onDeletePlaylist && (
              <button
                type="button"
                onClick={onDeletePlaylist}
                aria-label="Delete playlist"
                className="p-2.5 rounded-full bg-[#1A1A1A] hover:bg-white/[0.12] border border-white/[0.08] text-[#9CA3AF] hover:text-white transition-colors"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Tracks List */}
      {tracks.length === 0 ? (
        <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-12 text-center space-y-2">
          <p className="text-base font-medium text-white">
            {mode === 'liked' ? 'No liked songs yet' : 'This playlist is empty'}
          </p>
          <p className="text-xs sm:text-sm text-[#9CA3AF] max-w-md mx-auto">
            {mode === 'liked'
              ? 'Tap the heart icon on any track in Home or Search to save it to your Liked Songs.'
              : 'Use the + button on any track in Home or Search to add songs to this playlist.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tracks.length >= 6 && (
            <div className="relative max-w-sm">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
              />
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder={`Filter ${title}...`}
                aria-label={`Filter tracks in ${title}`}
                className="w-full pl-9 pr-9 py-2 rounded-full bg-[#141414] border border-white/[0.08] text-xs text-white placeholder:text-[#9CA3AF] focus:outline-none focus:border-white/25"
              />
              {filterText && (
                <button
                  type="button"
                  onClick={() => setFilterText('')}
                  aria-label="Clear filter"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9CA3AF] hover:text-white"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}

          {visibleTracks.length === 0 ? (
            <div className="rounded-2xl bg-[#121212] border border-white/[0.06] py-10 text-center text-xs text-[#9CA3AF]">
              No tracks match &quot;{filterText.trim()}&quot;.
            </div>
          ) : (
            <div className="space-y-2">
              {canReorder && (
                <div className="px-1 text-[11px] text-[#9CA3AF]">
                  {reorderMode
                    ? 'Use the arrows or drag tracks to rearrange this playlist.'
                    : 'Tip: drag tracks by the handle to reorder this playlist.'}
                </div>
              )}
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
                    onPlay={() => onPlayTrack(track, visibleTracks)}
                    onToggleLike={() => onToggleLike(track)}
                    onDownload={() => onDownloadTrack(track)}
                    onDeleteDownload={() => onDeleteDownload(track.track_id)}
                    onAddToQueue={() => onAddToQueue(track)}
                    onPlayNext={onPlayNext ? () => onPlayNext(track) : undefined}
                    onAddToPlaylist={(plId) => onAddToPlaylist(plId, track)}
                    onRemoveFromPlaylist={
                      onRemoveFromPlaylist ? () => onRemoveFromPlaylist(track.track_id) : undefined
                    }
                    onOpenArtist={onOpenArtist}
                    onOpenAlbum={onOpenAlbum}
                    reorderable={canReorder}
                    showReorderControls={canReorder && reorderMode}
                    isDragging={dragIndex === idx}
                    isDropTarget={dropTargetIndex === idx && dragIndex !== idx}
                    canMoveUp={idx > 0}
                    canMoveDown={idx < visibleTracks.length - 1}
                    onMoveUp={() => onReorderTracks?.(idx, idx - 1)}
                    onMoveDown={() => onReorderTracks?.(idx, idx + 1)}
                    onDragStart={(e) => {
                      setDragIndex(idx);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dropTargetIndex !== idx) setDropTargetIndex(idx);
                    }}
                    onDragLeave={() => {
                      if (dropTargetIndex === idx) setDropTargetIndex(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null && dragIndex !== idx) {
                        onReorderTracks?.(dragIndex, idx);
                      }
                      setDragIndex(null);
                      setDropTargetIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDropTargetIndex(null);
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
