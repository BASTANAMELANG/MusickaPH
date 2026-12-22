import { ArrowLeft, CheckCircle2, Download, HardDrive, ListStart, Play, Shuffle, Trash2 } from 'lucide-react';
import type { OfflineTrackRecord, Track } from '../types/music';
import { formatBytes, formatTime, formatTotalDuration } from '../utils/format';
import { ArtworkImage } from './ArtworkImage';

interface DownloadsViewProps {
  downloads: OfflineTrackRecord[];
  totalBytes: number;
  currentTrackId?: string;
  isPlaying: boolean;
  onBack?: () => void;
  onPlayAll: (shuffle: boolean) => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onDeleteDownload: (trackId: string) => void;
  onPlayNext?: (track: Track) => void;
  onClearAll: () => void;
}

export function DownloadsView({
  downloads,
  totalBytes,
  currentTrackId,
  isPlaying,
  onBack,
  onPlayAll,
  onPlayTrack,
  onDeleteDownload,
  onPlayNext,
  onClearAll,
}: DownloadsViewProps) {
  const totalDuration = downloads.reduce((sum, d) => sum + (d.duration || 0), 0);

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
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end gap-6 pb-6 border-b border-white/[0.06]">
        <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl bg-gradient-to-br from-[#232018] via-[#141414] to-[#121212] border border-white/[0.08] flex items-center justify-center shrink-0">
          <HardDrive size={40} className="text-amber-300" />
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          <div className="text-xs font-medium uppercase tracking-wider text-[#9CA3AF]">
            Offline Library
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white">
            Local Music
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-[#9CA3AF] font-mono-num">
            <span>
              {downloads.length} {downloads.length === 1 ? 'track' : 'tracks'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(totalBytes)} used</span>
            <span aria-hidden="true">·</span>
            <span>{formatTotalDuration(totalDuration)}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={downloads.length === 0}
              onClick={() => onPlayAll(false)}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-40 disabled:pointer-events-none text-black text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Play size={15} fill="currentColor" />
              <span>Play All</span>
            </button>

            <button
              type="button"
              disabled={downloads.length === 0}
              onClick={() => onPlayAll(true)}
              className="px-4 py-2.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] disabled:opacity-40 disabled:pointer-events-none text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Shuffle size={14} />
              <span>Shuffle</span>
            </button>

            {downloads.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="px-4 py-2.5 rounded-full bg-[#1A1A1A] hover:bg-white/[0.12] border border-white/[0.08] text-[#9CA3AF] hover:text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 size={14} />
                <span>Clear All</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Saved Tracks List */}
      {downloads.length === 0 ? (
        <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-12 text-center space-y-2">
          <Download size={28} className="mx-auto text-zinc-500 mb-2" />
          <p className="text-base font-medium text-white">No offline downloads yet</p>
          <p className="text-xs sm:text-sm text-[#9CA3AF] max-w-md mx-auto">
            Tap the download icon on any song, playlist, or player bar to save it locally for offline playback.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#121212] border border-white/[0.06] p-2 divide-y divide-white/[0.04]">
          {downloads.map((item) => {
            const isCurrent = currentTrackId === item.track_id;
            return (
              <div
                key={item.track_id}
                className={`group flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${
                  isCurrent ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPlayTrack(item, downloads)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left focus-visible:outline-none"
                >
                  <ArtworkImage
                    src={item.artwork_url}
                    alt={`${item.title} artwork`}
                    className="w-11 h-11 rounded-lg"
                    iconSize={18}
                  />

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm font-medium truncate ${
                        isCurrent ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {item.title}
                    </div>
                    <div className="flex items-center flex-wrap gap-x-1.5 text-xs text-[#9CA3AF] truncate mt-0.5">
                      <span className="truncate">{item.artist}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num shrink-0">{formatBytes(item.sizeBytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">Saved offline</span>
                      {isCurrent && isPlaying && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-300 font-medium">Playing</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    title="Available offline"
                    className="text-emerald-400 hidden sm:flex items-center"
                  >
                    <CheckCircle2 size={15} />
                  </span>

                  <span className="font-mono-num text-xs text-zinc-500 w-11 text-right hidden sm:inline-block">
                    {formatTime(item.duration)}
                  </span>

                  {onPlayNext && (
                    <button
                      type="button"
                      onClick={() => onPlayNext(item)}
                      title="Play Next"
                      aria-label={`Play ${item.title} next`}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-amber-300 hover:bg-white/[0.08] transition-colors"
                    >
                      <ListStart size={15} />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onDeleteDownload(item.track_id)}
                    title="Delete offline download"
                    aria-label={`Delete ${item.title} from offline downloads`}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] transition-colors"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
