import {
  ChevronUp,
  Heart,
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
  onOpenArtist,
  onPickFullStream,
}: PlayerBarProps) {
  const effectiveDuration = duration || currentTrack?.duration || 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const volumePct = isMuted ? 0 : Math.round(volume * 100);

  return (
    <>
      {/* Mobile Floating Rounded Pill Mini-Player (docked right above floating MobileNav) */}
      {currentTrack && (
        <div
          className="md:hidden fixed z-30 h-[58px] rounded-full bg-[#161616]/80 border border-white/[0.11] pl-2 pr-2 flex items-center gap-2 shadow-[0_12px_36px_rgba(0,0,0,0.75)] overflow-hidden"
          style={{
            left: 'calc(12px + env(safe-area-inset-left, 0px))',
            right: 'calc(12px + env(safe-area-inset-right, 0px))',
            bottom: 'calc(78px + env(safe-area-inset-bottom, 0px))',
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
          }}
        >
          {/* Subtle bottom progress track clipped cleanly inside the pill */}
          <div className="pointer-events-none absolute bottom-0 left-5 right-5 h-[2px] bg-white/[0.08] rounded-full overflow-hidden">
            {isBuffering ? (
              <div className="stream-shimmer h-full w-2/5 bg-amber-300/85 rounded-full" />
            ) : (
              <div
                className="h-full bg-white transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            )}
          </div>

          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onToggleNowPlaying}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60 rounded-full"
            >
              <ArtworkImage
                src={currentTrack.artwork_url}
                alt={currentTrack.title}
                className="w-10 h-10 rounded-full shrink-0"
                iconSize={15}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-white truncate">
                  {currentTrack.title}
                </div>
                <div className="text-[11px] text-[#9CA3AF] truncate">
                  {currentTrack.artist}
                </div>
              </div>
            </button>

            {isPreviewMode && onPickFullStream && (
              <button
                type="button"
                onClick={onPickFullStream}
                title="Pick a full-length stream in Search"
                className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/25 rounded-full px-2 py-1 leading-none transition-colors"
              >
                30s
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleLike}
            aria-label={isLiked ? 'Unlike track' : 'Like track'}
            className={`w-9 h-9 flex items-center justify-center rounded-full shrink-0 transition-colors ${
              isLiked ? 'text-amber-300' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-10 h-10 flex items-center justify-center rounded-full bg-white text-black shrink-0 active:scale-95 transition-transform"
          >
            {isBuffering ? (
              <span className="w-4 h-4 border-2 border-black/25 border-t-black rounded-full animate-spin" />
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
            className="w-9 h-9 flex items-center justify-center rounded-full text-zinc-200 hover:text-white shrink-0"
          >
            <SkipForward size={17} />
          </button>
        </div>
      )}

      {/* Desktop Sleek Floating Rounded Pill Player Bar (floats over scroll content for real frosted glass blur) */}
      <div
        className="hidden md:block fixed left-[264px] right-4 pointer-events-none z-30"
        style={{ bottom: 'calc(14px + env(safe-area-inset-bottom, 0px))' }}
      >
        <footer
          aria-label="Audio Player"
          className="pointer-events-auto max-w-[1180px] mx-auto relative overflow-hidden flex items-center justify-between gap-5 h-[72px] pl-3.5 pr-4 rounded-full bg-[#121212]/72 border border-white/[0.11] shadow-[0_18px_48px_rgba(0,0,0,0.8)] select-none"
          style={{ backdropFilter: 'blur(26px)', WebkitBackdropFilter: 'blur(26px)' }}
        >
          {isBuffering && (
            <div className="pointer-events-none absolute top-0 inset-x-8 h-[2px] overflow-hidden rounded-full">
              <div className="stream-shimmer h-full w-1/3 bg-amber-300/80 rounded-full" />
            </div>
          )}
          {/* Left: Track Info */}
          <div className="w-[260px] lg:w-[300px] min-w-0 flex items-center gap-3 shrink-0">
            {currentTrack ? (
              <>
                <button
                  type="button"
                  onClick={onToggleNowPlaying}
                  title="Open Now Playing & Lyrics"
                  className="group relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  <ArtworkImage
                    src={currentTrack.artwork_url}
                    alt={currentTrack.title}
                    className="w-11 h-11 rounded-full"
                    iconSize={18}
                  />
                  <span className="absolute inset-0 rounded-full bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <ChevronUp size={16} className="text-white" />
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={onToggleNowPlaying}
                    className="block w-full text-left text-[13px] font-semibold text-white hover:underline truncate"
                  >
                    {currentTrack.title}
                  </button>
                  <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                    {onOpenArtist ? (
                      <button
                        type="button"
                        onClick={() => onOpenArtist(currentTrack.artist, currentTrack.artwork_url)}
                        className="text-xs text-[#9CA3AF] hover:text-amber-300 hover:underline truncate transition-colors"
                      >
                        {currentTrack.artist}
                      </button>
                    ) : (
                      <span className="text-xs text-[#9CA3AF] truncate">
                        {currentTrack.artist}
                      </span>
                    )}
                    {isPreviewMode && (
                      <button
                        type="button"
                        onClick={onPickFullStream}
                        title="Full stream sources unavailable — click to pick a YouTube Music stream"
                        className="shrink-0 text-[10px] font-medium text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/25 rounded-full px-1.5 py-0.5 leading-none transition-colors"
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
                  className={`p-1.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                    isLiked ? 'text-amber-300' : 'text-[#9CA3AF] hover:text-white'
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
              <div className="pl-2 text-xs text-[#9CA3AF]">
                Pick a track to start streaming
              </div>
            )}
          </div>

          {/* Center: Controls & Seekable Progress */}
          <div className="flex-1 max-w-lg flex flex-col items-center gap-0.5">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label="Toggle shuffle"
                aria-pressed={shuffle}
                className={`p-1.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                  shuffle ? 'text-amber-300' : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Shuffle size={15} />
              </button>

              <button
                type="button"
                onClick={onPrev}
                disabled={!currentTrack}
                aria-label="Previous track"
                className="p-1.5 rounded-full text-zinc-300 hover:text-white disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <SkipBack size={16} fill="currentColor" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                disabled={!currentTrack}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-9 h-9 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-35 text-black flex items-center justify-center transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                {isBuffering ? (
                  <span className="w-3.5 h-3.5 border-2 border-black/25 border-t-black rounded-full animate-spin" />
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
                className="p-1.5 rounded-full text-zinc-300 hover:text-white disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <SkipForward size={16} fill="currentColor" />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`p-1.5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                  repeatMode !== 'off' ? 'text-amber-300' : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
              </button>
            </div>

            <div className="w-full flex items-center gap-2">
              <span className="font-mono-num text-[10px] text-[#9CA3AF] w-9 text-right">
                {formatTime(currentTime)}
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
                  backgroundImage: `linear-gradient(to right, #FFFFFF ${progressPct}%, rgba(255,255,255,0.16) ${progressPct}%)`,
                  backgroundSize: '100% 3px',
                  backgroundRepeat: 'no-repeat',
                  backgroundPosition: 'center',
                }}
              />

              <span className="font-mono-num text-[10px] text-[#9CA3AF] w-9">
                {formatTime(effectiveDuration)}
              </span>
            </div>
          </div>

          {/* Right: Lyrics, Queue, Volume */}
          <div className="w-[240px] lg:w-[270px] flex items-center justify-end gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleNowPlaying}
              disabled={!currentTrack}
              title="Now Playing & Lyrics"
              aria-label="Toggle Now Playing and Lyrics view"
              className={`px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-35 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                nowPlayingOpen
                  ? 'bg-white text-black'
                  : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <Mic2 size={14} />
              <span>Lyrics</span>
            </button>

            {onOpenEqualizer && (
              <button
                type="button"
                onClick={onOpenEqualizer}
                title={equalizerEnabled ? 'Equalizer (Active)' : 'Open Equalizer'}
                aria-label="Open Equalizer"
                className={`p-2 rounded-full transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                  equalizerEnabled
                    ? 'text-amber-300 bg-amber-400/15 hover:bg-amber-400/25'
                    : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <SlidersHorizontal size={15} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleQueue}
              title="Queue"
              aria-label="Toggle Queue drawer"
              className={`px-2.5 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                queueOpen
                  ? 'bg-white text-black'
                  : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]'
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
                className="p-1.5 rounded-full text-[#9CA3AF] hover:text-white transition-colors"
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
                  backgroundImage: `linear-gradient(to right, #FFFFFF ${volumePct}%, rgba(255,255,255,0.18) ${volumePct}%)`,
                  backgroundSize: '100% 3px',
                  backgroundRepeat: 'no-repeat',
                  backgroundPosition: 'center',
                }}
              />
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
