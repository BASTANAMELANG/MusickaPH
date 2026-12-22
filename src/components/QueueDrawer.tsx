import { ArrowDown, ArrowUp, GripVertical, Play, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Track } from '../types/music';
import { formatTime } from '../utils/format';
import { ArtworkImage } from './ArtworkImage';

interface QueueDrawerProps {
  open: boolean;
  queue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  onClose: () => void;
  onPlayIndex: (index: number) => void;
  onRemoveIndex: (index: number) => void;
  onMoveItem: (fromIndex: number, toIndex: number) => void;
  onClearUpcoming: () => void;
}

export function QueueDrawer({
  open,
  queue,
  currentIndex,
  isPlaying,
  onClose,
  onPlayIndex,
  onRemoveIndex,
  onMoveItem,
  onClearUpcoming,
}: QueueDrawerProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const upcomingCount = currentIndex >= 0 ? queue.length - currentIndex - 1 : queue.length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Playback Queue"
        className="relative z-10 w-full max-w-md h-full bg-[#121212] border-l border-white/[0.08] flex flex-col shadow-2xl"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }}
      >
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-white">Queue</h2>
            <p className="text-xs text-zinc-400 font-mono-num">
              {queue.length} {queue.length === 1 ? 'track' : 'tracks'} · drag to reorder
            </p>
          </div>

          <div className="flex items-center gap-2">
            {upcomingCount > 0 && (
              <button
                type="button"
                onClick={onClearUpcoming}
                className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-zinc-300 transition-colors"
              >
                Clear Up Next
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close queue"
              className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.06]"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {queue.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <p className="text-sm font-medium text-zinc-300">Your queue is empty</p>
              <p className="text-xs text-zinc-500">
                Play any track or click the queue button on a song to line it up next.
              </p>
            </div>
          ) : (
            <>
              {currentTrack && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-zinc-400 px-1">Now Playing</div>
                  <div className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.07] border border-white/[0.08]">
                    <ArtworkImage
                      src={currentTrack.artwork_url}
                      alt={currentTrack.title}
                      className="w-11 h-11 rounded-lg"
                      iconSize={16}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-amber-300 truncate">
                        {currentTrack.title}
                      </div>
                      <div className="text-xs text-zinc-400 truncate">
                        {currentTrack.artist} ·{' '}
                        <span className="font-mono-num">{formatTime(currentTrack.duration)}</span>
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-zinc-300 px-2">
                      {isPlaying ? 'Playing' : 'Paused'}
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-400 px-1">
                  {currentTrack ? 'Up Next' : 'Queued Tracks'}
                </div>

                <div className="space-y-1">
                  {queue.map((track, idx) => {
                    if (idx === currentIndex) return null;
                    const isDropTarget = dropTargetIndex === idx && dragIndex !== idx;
                    return (
                      <div
                        key={`${track.track_id}_${idx}`}
                        draggable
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
                            onMoveItem(dragIndex, idx);
                          }
                          setDragIndex(null);
                          setDropTargetIndex(null);
                        }}
                        onDragEnd={() => {
                          setDragIndex(null);
                          setDropTargetIndex(null);
                        }}
                        className={`group flex items-center gap-2 p-2 rounded-xl transition-colors ${
                          isDropTarget
                            ? 'bg-amber-400/15 border border-amber-300/40'
                            : 'hover:bg-white/[0.05] border border-transparent'
                        } ${dragIndex === idx ? 'opacity-50' : ''}`}
                      >
                        <span
                          aria-hidden="true"
                          className="text-zinc-600 hover:text-zinc-300 cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical size={14} />
                        </span>

                        <button
                          type="button"
                          onClick={() => onPlayIndex(idx)}
                          className="relative shrink-0 rounded-lg overflow-hidden"
                          aria-label={`Play ${track.title}`}
                        >
                          <ArtworkImage
                            src={track.artwork_url}
                            alt={track.title}
                            className="w-10 h-10 rounded-lg"
                            iconSize={15}
                          />
                          <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <Play size={14} fill="currentColor" className="text-white ml-0.5" />
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onPlayIndex(idx)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="text-sm font-medium text-zinc-100 truncate">
                            {track.title}
                          </div>
                          <div className="text-xs text-zinc-400 truncate">
                            {track.artist} ·{' '}
                            <span className="font-mono-num">{formatTime(track.duration)}</span>
                          </div>
                        </button>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onMoveItem(idx, idx - 1)}
                            aria-label="Move up"
                            className="p-1.5 rounded-md text-zinc-400 hover:text-white disabled:opacity-25"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === queue.length - 1}
                            onClick={() => onMoveItem(idx, idx + 1)}
                            aria-label="Move down"
                            className="p-1.5 rounded-md text-zinc-400 hover:text-white disabled:opacity-25"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveIndex(idx)}
                            aria-label={`Remove ${track.title} from queue`}
                            className="p-1.5 rounded-md text-zinc-400 hover:text-rose-400"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {upcomingCount === 0 && currentTrack && (
                    <p className="text-xs text-zinc-500 px-1 py-4">
                      No upcoming tracks queued after this song.
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
