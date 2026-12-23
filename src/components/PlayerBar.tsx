import {
  ChevronUp,
  Heart,
  LayoutGrid,
  ListMusic,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RepeatMode, Track } from '../types/music';
import { formatTime } from '../utils/format';
import { ArtworkImage } from './ArtworkImage';
import { DownloadButton } from './DownloadButton';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  isPreviewMode?: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isLiked: boolean;
  isDownloaded: boolean;
  isDownloading: boolean;
  queueCount: number;
  nowPlayingOpen: boolean;
  queueOpen: boolean;
  equalizerEnabled?: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onDownloadTrack: () => void;
  onDeleteDownload: () => void;
  onToggleNowPlaying: () => void;
  onToggleQueue: () => void;
  onOpenEqualizer?: () => void;
  onOpenWidgets?: () => void;
  onOpenArtist?: (artistName: string, seedArtwork?: string) => void;
  onPickFullStream?: () => void;
}

export function PlayerBar({
  currentTrack,
  isPlaying,
  isBuffering,
  isPreviewMode = false,
  currentTime,
  duration,
  volume,
  isMuted,
  shuffle,
  repeatMode,
  isLiked,
  isDownloaded,
  isDownloading,
  queueCount,
  nowPlayingOpen,
  queueOpen,
  equalizerEnabled = false,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onDownloadTrack,
  onDeleteDownload,
  onToggleNowPlaying,
  onToggleQueue,
  onOpenEqualizer,
  onOpenWidgets,
  onOpenArtist,
  onPickFullStream,
}: PlayerBarProps) {
  const effectiveDuration = duration || currentTrack?.duration || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const volumePct = isMuted ? 0 : Math.round(volume * 100);

  return (
    <>
      {/* Mobile Full-Width Docked Deck Bar (sits flush above MobileNav) */}
      {currentTrack && (
        <div
          className="md:hidden fixed left-0 right-0 z-30 h-[60px] bg-[#1F1A17] border-t border-[#332A24] px-3 flex items-center gap-2.5 overflow-hidden"
          style={{
            bottom: 'calc(58px + env(safe-area-inset-bottom, 0px))',
            paddingLeft: 'calc(12px + env(safe-area-inset-left, 0px))',
            paddingRight: 'calc(12px + env(safe-area-inset-right, 0px))',
          }}
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (!t || t.clientX < 32 || t.clientX > window.innerWidth - 32) {
              (e.currentTarget as HTMLDivElement).dataset.swipeX = '';
              return;
            }
            (e.currentTarget as HTMLDivElement).dataset.swipeX = String(t.clientX);
          }}
          onTouchEnd={(e) => {
            const raw = (e.currentTarget as HTMLDivElement).dataset.swipeX;
            (e.currentTarget as HTMLDivElement).dataset.swipeX = '';
            const startX = raw ? Number(raw) : NaN;
            const endX = e.changedTouches[0]?.clientX;
            if (!Number.isFinite(startX) || typeof endX !== 'number') return;
            const dx = endX - startX;
            if (Math.abs(dx) > 56) {
              try {
                navigator.vibrate?.(12);
              } catch {
                // Ignore unsupported vibration API
              }
              if (dx < 0) onNext();
              else onPrev();
            }
          }}
        >
          {/* Full-width top hairline progress indicator */}
          <div className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-[#332A24]">
            {isBuffering ? (
              <div className="stream-shimmer h-full w-2/5 bg-[#E05A47]" />
            ) : (
              <div
                className="h-full bg-[#E05A47] transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            )}
          </div>

          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onToggleNowPlaying}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 rounded-[4px]"
            >
              <ArtworkImage
                src={currentTrack.artwork_url}
                alt={currentTrack.title}
                className="w-10 h-10 rounded-[4px] border border-[#332A24] shrink-0"
                iconSize={15}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#F5EFE6] truncate">
                  {currentTrack.title}
                </div>
                <div className="text-[11px] text-[#B5A89B] truncate">
                  {currentTrack.artist}
                </div>
              </div>
            </button>

            {isPreviewMode && onPickFullStream && (
              <button
                type="button"
                onClick={onPickFullStream}
                title="Pick a full-length stream in Search"
                className="shrink-0 font-mono-num text-[9px] font-semibold uppercase tracking-wide text-[#E05A47] bg-[#E05A47]/10 hover:bg-[#E05A47]/20 border border-[#E05A47]/35 rounded-[4px] px-1.5 py-1 leading-none transition-colors"
              >
                30s
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleLike}
            aria-label={isLiked ? 'Unlike track' : 'Like track'}
            className={`w-8 h-8 flex items-center justify-center rounded-[6px] shrink-0 transition-colors ${
              isLiked ? 'text-[#E05A47]' : 'text-[#B5A89B] hover:text-[#F5EFE6]'
            }`}
          >
            <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-9 h-9 flex items-center justify-center rounded-[6px] bg-[#E05A47] text-[#14110F] shrink-0 active:scale-95 transition-transform"
          >
            {isBuffering ? (
              <span className="w-4 h-4 border-2 border-[#14110F]/30 border-t-[#14110F] rounded-full animate-spin" />
            ) : isPlaying ? (
              <Pause size={16} fill="currentColor" />
            ) : (
              <Play size={16} fill="currentColor" className="ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="w-8 h-8 flex items-center justify-center rounded-[6px] text-[#F5EFE6] hover:bg-[#332A24]/60 shrink-0 transition-colors"
          >
            <SkipForward size={17} />
          </button>
        </div>
      )}

      {/* Desktop Full-Width Docked Deck Bar */}
      <footer
        aria-label="Audio Player"
        className="hidden md:flex fixed bottom-0 left-0 right-0 z-30 h-[76px] bg-[#1F1A17] border-t border-[#332A24] items-center justify-between gap-6 px-5 select-none"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {isBuffering && (
          <div className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] overflow-hidden bg-[#332A24]">
            <div className="stream-shimmer h-full w-1/3 bg-[#E05A47]" />
          </div>
        )}

        {/* Left: Track Info */}
        <div className="w-[270px] lg:w-[320px] min-w-0 flex items-center gap-3 shrink-0">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={onToggleNowPlaying}
                title="Open Now Playing & Lyrics"
                className="group relative shrink-0 rounded-[4px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
              >
                <ArtworkImage
                  src={currentTrack.artwork_url}
                  alt={currentTrack.title}
                  className="w-12 h-12 rounded-[4px] border border-[#332A24]"
                  iconSize={18}
                />
                <span className="absolute inset-0 rounded-[4px] bg-[#14110F]/65 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                  <ChevronUp size={16} className="text-[#F5EFE6]" />
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={onToggleNowPlaying}
                  className="block w-full text-left text-[13px] font-semibold text-[#F5EFE6] hover:text-[#E05A47] truncate transition-colors"
                >
                  {currentTrack.title}
                </button>
                <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                  {onOpenArtist ? (
                    <button
                      type="button"
                      onClick={() => onOpenArtist(currentTrack.artist, currentTrack.artwork_url)}
                      className="text-xs text-[#B5A89B] hover:text-[#F5EFE6] hover:underline truncate transition-colors"
                    >
                      {currentTrack.artist}
                    </button>
                  ) : (
                    <span className="text-xs text-[#B5A89B] truncate">
                      {currentTrack.artist}
                    </span>
                  )}
                  {isPreviewMode && (
                    <button
                      type="button"
                      onClick={onPickFullStream}
                      title="Full stream sources unavailable — click to pick a YouTube Music stream"
                      className="shrink-0 font-mono-num text-[10px] font-semibold text-[#E05A47] bg-[#E05A47]/10 hover:bg-[#E05A47]/20 border border-[#E05A47]/35 rounded-[4px] px-1.5 py-0.5 leading-none transition-colors"
                    >
                      30s · Pick
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onToggleLike}
                aria-label={isLiked ? 'Unlike track' : 'Like track'}
                className={`p-1.5 rounded-[6px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 ${
                  isLiked
                    ? 'text-[#E05A47]'
                    : 'text-[#B5A89B] hover:text-[#F5EFE6] hover:bg-[#332A24]/60'
                }`}
              >
                <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
              </button>

              <DownloadButton
                trackTitle={currentTrack.title}
                isDownloaded={isDownloaded}
                isDownloading={isDownloading}
                onDownload={onDownloadTrack}
                onDelete={onDeleteDownload}
                size="sm"
                alwaysVisible
              />
            </>
          ) : (
            <div className="text-xs text-[#B5A89B] font-medium">
              Naka-ready · Select a track to play
            </div>
          )}
        </div>

        {/* Center: Controls & Seekable Progress */}
        <div className="flex-1 max-w-xl flex flex-col items-center gap-1">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="Toggle shuffle"
              aria-pressed={shuffle}
              className={`p-1.5 rounded-[6px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 ${
                shuffle
                  ? 'text-[#E05A47] bg-[#E05A47]/10'
                  : 'text-[#B5A89B] hover:text-[#F5EFE6] hover:bg-[#332A24]/60'
              }`}
            >
              <Shuffle size={15} />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="p-1.5 rounded-[6px] text-[#F5EFE6] hover:bg-[#332A24]/60 disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
            >
              <SkipBack size={16} fill="currentColor" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 rounded-[6px] bg-[#E05A47] hover:bg-[#EA6B58] disabled:opacity-35 text-[#14110F] flex items-center justify-center transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5EFE6]/70"
            >
              {isBuffering ? (
                <span className="w-3.5 h-3.5 border-2 border-[#14110F]/30 border-t-[#14110F] rounded-full animate-spin" />
              ) : isPlaying ? (
                <Pause size={16} fill="currentColor" />
              ) : (
                <Play size={16} fill="currentColor" className="ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="Next track"
              className="p-1.5 rounded-[6px] text-[#F5EFE6] hover:bg-[#332A24]/60 disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
            >
              <SkipForward size={16} fill="currentColor" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`p-1.5 rounded-[6px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 ${
                repeatMode !== 'off'
                  ? 'text-[#E05A47] bg-[#E05A47]/10'
                  : 'text-[#B5A89B] hover:text-[#F5EFE6] hover:bg-[#332A24]/60'
              }`}
            >
              {repeatMode === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
            </button>
          </div>

          <div className="w-full flex items-center gap-2.5">
            <span className="font-mono-num text-[10px] text-[#B5A89B] w-9 text-right">
              {formatTime(effectiveDuration > 0 ? Math.min(currentTime, effectiveDuration) : currentTime)}
            </span>

            <input
              type="range"
              min={0}
              max={effectiveDuration || 100}
              step={0.5}
              value={Math.min(currentTime, effectiveDuration || 100)}
              disabled={!currentTrack}
              onChange={(e) => onSeek(parseFloat(e.target.value))}
              aria-label="Seek track position"
              className="sonora-range flex-1 h-3.5"
              style={{
                backgroundImage: `linear-gradient(to right, #E05A47 ${progressPct}%, #332A24 ${progressPct}%)`,
                backgroundSize: '100% 3px',
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'center',
              }}
            />

            <span className="font-mono-num text-[10px] text-[#B5A89B] w-9">
              {formatTime(effectiveDuration)}
            </span>
          </div>
        </div>

        {/* Right: Lyrics, EQ, Queue, Volume */}
        <div className="w-[260px] lg:w-[290px] flex items-center justify-end gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleNowPlaying}
            disabled={!currentTrack}
            title="Now Playing & Lyrics"
            aria-label="Toggle Now Playing and Lyrics view"
            className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-35 whitespace-nowrap shrink-0 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 ${
              nowPlayingOpen
                ? 'bg-[#F5EFE6] text-[#14110F] border-[#F5EFE6]'
                : 'text-[#B5A89B] hover:text-[#F5EFE6] bg-[#14110F] hover:bg-[#2A231F] border-[#332A24]'
            }`}
          >
            <Mic2 size={13} />
            <span>Lyrics</span>
          </button>

          {onOpenWidgets && (
            <button
              type="button"
              onClick={onOpenWidgets}
              title="Widgets"
              aria-label="Open Home Screen Widgets"
              className="p-2 rounded-[6px] border text-[#B5A89B] hover:text-[#F5EFE6] bg-[#14110F] hover:bg-[#2A231F] border-[#332A24] hover:border-[#E05A47]/50 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
            >
              <LayoutGrid size={14} />
            </button>
          )}

          {onOpenEqualizer && (
            <button
              type="button"
              onClick={onOpenEqualizer}
              title={equalizerEnabled ? 'Equalizer (Active)' : 'Open Equalizer'}
              aria-label="Open Equalizer"
              className={`p-2 rounded-[6px] border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 ${
                equalizerEnabled
                  ? 'text-[#E05A47] bg-[#E05A47]/15 border-[#E05A47]/40'
                  : 'text-[#B5A89B] hover:text-[#F5EFE6] bg-[#14110F] hover:bg-[#2A231F] border-[#332A24]'
              }`}
            >
              <SlidersHorizontal size={14} />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleQueue}
            title="Queue"
            aria-label="Toggle Queue drawer"
            className={`px-2.5 py-1.5 rounded-[6px] border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 ${
              queueOpen
                ? 'bg-[#F5EFE6] text-[#14110F] border-[#F5EFE6]'
                : 'text-[#B5A89B] hover:text-[#F5EFE6] bg-[#14110F] hover:bg-[#2A231F] border-[#332A24]'
            }`}
          >
            <ListMusic size={14} />
            <span className="font-mono-num">{queueCount}</span>
          </button>

          <div className="flex items-center gap-1 ml-1">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="p-1.5 rounded-[6px] text-[#B5A89B] hover:text-[#F5EFE6] transition-colors"
            >
              {isMuted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              aria-label="Volume"
              className="sonora-range w-16 h-3.5"
              style={{
                backgroundImage: `linear-gradient(to right, #F5EFE6 ${volumePct}%, #332A24 ${volumePct}%)`,
                backgroundSize: '100% 3px',
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'center',
              }}
            />
          </div>
        </div>
      </footer>
    </>
  );
}
