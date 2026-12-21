import { ArrowDown, ArrowUp, GripVertical, Heart, ListPlus, ListStart, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { type DragEvent, useEffect, useRef, useState } from 'react';
import { musicSource } from '../services/musicSource';
import type { Playlist, Track } from '../types/music';
import { formatTime } from '../utils/format';
import { ArtworkImage } from './ArtworkImage';
import { DownloadButton } from './DownloadButton';

interface TrackRowProps {
  track: Track;
  index?: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  isDownloaded: boolean;
  isDownloading: boolean;
  playlists: Playlist[];
  onPlay: () => void;
  onToggleLike: () => void;
  onDownload: () => void;
  onDeleteDownload: () => void;
  onAddToQueue: () => void;
  onPlayNext?: () => void;
  onAddToPlaylist: (playlistId: string) => void;
  onRemoveFromPlaylist?: () => void;
  onOpenArtist?: (artistName: string, seedArtwork?: string) => void;
  onOpenAlbum?: (albumName: string, artistName?: string, seedArtwork?: string) => void;
  reorderable?: boolean;
  showReorderControls?: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onDragStart?: (e: DragEvent<HTMLDivElement>) => void;
  onDragOver?: (e: DragEvent<HTMLDivElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
}

export function TrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  isLiked,
  isDownloaded,
  isDownloading,
  playlists,
  onPlay,
  onToggleLike,
  onDownload,
  onDeleteDownload,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onOpenArtist,
  onOpenAlbum,
  reorderable = false,
  showReorderControls = false,
  isDragging = false,
  isDropTarget = false,
  canMoveUp = false,
  canMoveDown = false,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: TrackRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const preResolveTimerRef = useRef<number | null>(null);

  const schedulePreResolve = () => {
    if (isDownloaded || isCurrent) return;
    if (preResolveTimerRef.current !== null) return;
    preResolveTimerRef.current = window.setTimeout(() => {
      preResolveTimerRef.current = null;
      musicSource.preResolveTrack(track);
    }, 120);
  };

  const cancelPreResolve = () => {
    if (preResolveTimerRef.current !== null) {
      window.clearTimeout(preResolveTimerRef.current);
      preResolveTimerRef.current = null;
    }
  };

  useEffect(() => cancelPreResolve, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div
      draggable={reorderable}
      onDragStart={reorderable ? onDragStart : undefined}
      onDragOver={reorderable ? onDragOver : undefined}
      onDragLeave={reorderable ? onDragLeave : undefined}
      onDrop={reorderable ? onDrop : undefined}
      onDragEnd={reorderable ? onDragEnd : undefined}
      onPointerEnter={schedulePreResolve}
      onPointerLeave={cancelPreResolve}
      onFocusCapture={schedulePreResolve}
      onBlurCapture={cancelPreResolve}
      className={`group relative flex items-center gap-2 sm:gap-3 px-2.5 sm:px-3 py-2 rounded-xl transition-colors duration-150 ${
        isDropTarget
          ? 'bg-amber-400/15 border border-amber-300/45'
          : isCurrent
            ? 'bg-white/[0.08] border border-transparent text-white'
            : 'hover:bg-white/[0.05] border border-transparent text-zinc-200'
      } ${isDragging ? 'opacity-45' : ''}`}
    >
      {/* Optional Drag Handle */}
      {reorderable && (
        <span
          aria-hidden="true"
          title="Drag to reorder"
          className={`shrink-0 cursor-grab active:cursor-grabbing text-zinc-600 hover:text-zinc-300 transition-opacity ${
            showReorderControls
              ? 'inline-flex opacity-100 text-amber-300/80'
              : 'hidden sm:inline-flex sm:opacity-40 sm:group-hover:opacity-100'
          }`}
        >
          <GripVertical size={15} />
        </span>
      )}

      {/* Index / Live Equalizer / Play trigger */}
      <button
        type="button"
        onClick={onPlay}
        aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
        className="relative flex items-center justify-center w-8 h-8 shrink-0 rounded-full text-[#9CA3AF] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
      >
        {isCurrent && isPlaying ? (
          <>
            <span
              aria-hidden="true"
              className="flex items-end gap-[2px] h-3.5 group-hover:opacity-0 transition-opacity"
            >
              <span className="eq-bar w-[2.5px] h-full rounded-full bg-amber-300" />
              <span className="eq-bar eq-bar-delay-1 w-[2.5px] h-full rounded-full bg-amber-300" />
              <span className="eq-bar eq-bar-delay-2 w-[2.5px] h-full rounded-full bg-amber-300" />
            </span>
            <span className="absolute inset-0 flex items-center justify-center text-amber-300 opacity-0 group-hover:opacity-100 transition-opacity">
              <Pause size={15} fill="currentColor" />
            </span>
          </>
        ) : (
          <>
            {typeof index === 'number' && !isCurrent && (
              <span className="font-mono-num text-xs group-hover:opacity-0 transition-opacity">
                {index + 1}
              </span>
            )}
            <span
              className={`flex items-center justify-center ${
                isCurrent ? 'opacity-100 text-amber-300' : 'opacity-0 group-hover:opacity-100'
              } transition-opacity ${typeof index === 'number' ? 'absolute inset-0' : ''}`}
            >
              <Play size={15} fill="currentColor" className="ml-0.5" />
            </span>
          </>
        )}
      </button>

      {/* Cover & metadata */}
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play ${track.title}`}
          className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <ArtworkImage
            src={track.artwork_url}
            alt={`${track.title} cover art`}
            className="w-11 h-11 rounded-lg"
            iconSize={18}
          />
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onPlay}
            className={`block max-w-full text-left text-sm font-medium truncate focus-visible:outline-none hover:underline ${
              isCurrent ? 'text-amber-300' : 'text-white'
            }`}
          >
            {track.title}
          </button>
          <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate mt-0.5">
            {onOpenArtist ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenArtist(track.artist, track.artwork_url);
                }}
                className="truncate hover:text-amber-300 hover:underline transition-colors focus-visible:outline-none focus-visible:underline"
              >
                {track.artist}
              </button>
            ) : (
              <span className="truncate">{track.artist}</span>
            )}
            {track.album ? (
              <>
                <span aria-hidden="true" className="hidden sm:inline">
                  ·
                </span>
                {onOpenAlbum ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenAlbum(track.album!, track.artist, track.artwork_url);
                    }}
                    className="hidden sm:inline truncate text-zinc-500 hover:text-zinc-200 hover:underline transition-colors focus-visible:outline-none focus-visible:underline"
                  >
                    {track.album}
                  </button>
                ) : (
                  <span className="hidden sm:inline truncate text-zinc-500">{track.album}</span>
                )}
              </>
            ) : (
              track.genre && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 text-zinc-500">{track.genre}</span>
                </>
              )
            )}
          </div>
        </div>
      </div>

      {/* Actions */}
      {showReorderControls ? (
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!canMoveUp}
            onClick={onMoveUp}
            aria-label={`Move ${track.title} up`}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-25 text-zinc-200 transition-colors"
          >
            <ArrowUp size={15} />
          </button>
          <button
            type="button"
            disabled={!canMoveDown}
            onClick={onMoveDown}
            aria-label={`Move ${track.title} down`}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-25 text-zinc-200 transition-colors"
          >
            <ArrowDown size={15} />
          </button>
          {onRemoveFromPlaylist && (
            <button
              type="button"
              onClick={onRemoveFromPlaylist}
              aria-label={`Remove ${track.title} from playlist`}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-rose-400 transition-colors"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-1 shrink-0">
          <DownloadButton
            trackTitle={track.title}
            isDownloaded={isDownloaded}
            isDownloading={isDownloading}
            onDownload={onDownload}
            onDelete={onDeleteDownload}
          />

          <button
            type="button"
            onClick={onToggleLike}
            aria-label={isLiked ? `Remove ${track.title} from Liked Songs` : `Like ${track.title}`}
            className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
              isLiked
                ? 'text-amber-300'
                : 'text-[#9CA3AF] hover:text-white md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100'
            }`}
          >
            <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            onClick={onAddToQueue}
            title="Add to queue"
            aria-label={`Add ${track.title} to queue`}
            className="min-w-[36px] min-h-[36px] hidden sm:flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-white md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <ListPlus size={16} />
          </button>

          {/* Add to playlist dropdown */}
          <div className="relative" ref={menuRef}>
              <button
              type="button"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((prev) => !prev)}
              title="Play Next or add to playlist"
              aria-label={`More options for ${track.title}`}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-white md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <Plus size={16} />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-10 z-50 w-52 rounded-2xl bg-[#181818] border border-white/[0.1] shadow-2xl py-1.5 text-sm"
              >
                {onPlayNext && (
                  <div className="border-b border-white/[0.06] pb-1 mb-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onPlayNext();
                        setMenuOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left text-amber-300 hover:bg-white/[0.07] hover:text-amber-200 flex items-center gap-2 font-medium transition-colors"
                    >
                      <ListStart size={14} />
                      <span>Play Next</span>
                    </button>
                  </div>
                )}
                <div className="px-3 py-1.5 text-xs font-medium text-zinc-400 border-b border-white/[0.06]">
                  Add to playlist
                </div>
                {playlists.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-zinc-500">
                    Create a playlist in the sidebar first.
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto py-1">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          onAddToPlaylist(pl.id);
                          setMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-white/[0.07] hover:text-white truncate transition-colors"
                      >
                        {pl.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="border-t border-white/[0.06] mt-1 pt-1 sm:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      onAddToQueue();
                      setMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left text-zinc-200 hover:bg-white/[0.07] flex items-center gap-2"
                  >
                    <ListPlus size={14} />
                    <span>Add to queue</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {onRemoveFromPlaylist && (
            <button
              type="button"
              onClick={onRemoveFromPlaylist}
              title="Remove from playlist"
              aria-label={`Remove ${track.title} from playlist`}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-white md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <Trash2 size={15} />
            </button>
          )}

          <span className="font-mono-num text-xs text-zinc-500 w-11 text-right hidden sm:inline-block">
            {formatTime(track.duration)}
          </span>
        </div>
      )}
    </div>
  );
}
