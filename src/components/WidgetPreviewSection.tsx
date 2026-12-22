import { Disc3, Pause, Play, SkipBack, SkipForward, Smartphone } from 'lucide-react';
import type { Track } from '../types/music';
import { formatTime } from '../utils/format';

interface WidgetPreviewSectionProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onTogglePlay?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}

const SAMPLE_TITLE = 'Ikaw Lang';
const SAMPLE_ARTIST = 'Nobita';
const SAMPLE_DURATION = 264;
const SAMPLE_CURRENT_TIME = 98;

export function WidgetPreviewSection({
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  onTogglePlay,
  onPrev,
  onNext,
}: WidgetPreviewSectionProps) {
  const title = currentTrack?.title || SAMPLE_TITLE;
  const artist = currentTrack?.artist || SAMPLE_ARTIST;
  const artwork = currentTrack?.artwork_url || '';
  const totalSec = currentTrack ? Math.max(duration || currentTrack.duration || 0, 1) : SAMPLE_DURATION;
  const elapsedSec = currentTrack ? Math.min(Math.max(currentTime, 0), totalSec) : SAMPLE_CURRENT_TIME;
  const progressPct = Math.min(100, Math.max(0, (elapsedSec / totalSec) * 100));
  const controlsEnabled = Boolean(currentTrack);

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
            <Smartphone size={15} className="text-[#FACC15]" />
            <span>Android Home Screen Widgets</span>
          </h3>
          <p className="text-[11px] text-[#9CA3AF] mt-1 leading-relaxed">
            Preview how MusickaPH widgets appear on your Android launcher.
            {currentTrack ? ' Showing your active track.' : ' Showing a sample preview track.'}
          </p>
        </div>
      </div>

      {/* Launcher Canvas Frame */}
      <div className="rounded-3xl border border-white/[0.08] bg-gradient-to-b from-[#16130D] via-[#0B0B0B] to-[#050505] p-4 sm:p-5 space-y-5">
        {/* 4x1 Mini Player Widget */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold tracking-wide text-zinc-300">
              4×1 Mini Player
            </span>
            <span className="text-[10px] font-mono-num text-[#9CA3AF]">Compact Bar</span>
          </div>

          <div className="rounded-2xl bg-[#141414]/80 backdrop-blur-xl border border-[#FACC15]/30 px-3 py-2.5 shadow-lg flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#201D17] border border-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
              {artwork ? (
                <img src={artwork} alt={title} className="w-full h-full object-cover" />
              ) : (
                <Disc3 size={20} className="text-[#FACC15]/80" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">{title}</div>
              <div className="text-[11px] text-[#9CA3AF] truncate">{artist}</div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={!controlsEnabled}
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause track' : 'Play track'}
                className="w-8 h-8 rounded-full bg-[#FACC15] hover:bg-amber-300 disabled:opacity-90 text-black flex items-center justify-center transition-colors"
              >
                {controlsEnabled && isPlaying ? (
                  <Pause size={14} className="fill-black" />
                ) : (
                  <Play size={14} className="fill-black ml-0.5" />
                )}
              </button>
              <button
                type="button"
                disabled={!controlsEnabled}
                onClick={onNext}
                aria-label="Next track"
                className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-75 text-white flex items-center justify-center transition-colors"
              >
                <SkipForward size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* 4x2 Now Playing Card Widget */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold tracking-wide text-zinc-300">
              4×2 Now Playing Card
            </span>
            <span className="text-[10px] font-mono-num text-[#9CA3AF]">Expanded Card</span>
          </div>

          <div className="rounded-3xl bg-[#141414]/80 backdrop-blur-xl border border-[#FACC15]/25 p-4 shadow-xl space-y-3.5">
            <div className="flex items-center gap-3.5">
              <div className="w-16 h-16 rounded-2xl bg-[#201D17] border border-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
                {artwork ? (
                  <img src={artwork} alt={title} className="w-full h-full object-cover" />
                ) : (
                  <Disc3 size={28} className="text-[#FACC15]/80" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#FACC15]">
                  MusickaPH
                </div>
                <div className="font-display text-sm font-bold text-white truncate">{title}</div>
                <div className="text-xs text-[#9CA3AF] truncate">{artist}</div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#FACC15] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono-num text-[#9CA3AF]">
                <span>{formatTime(elapsedSec)}</span>
                <span>{formatTime(totalSec)}</span>
              </div>
            </div>

            {/* Controls */}
            <div className="flex items-center justify-center gap-5 pt-0.5">
              <button
                type="button"
                disabled={!controlsEnabled}
                onClick={onPrev}
                aria-label="Previous track"
                className="w-9 h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-75 text-white flex items-center justify-center transition-colors"
              >
                <SkipBack size={16} />
              </button>

              <button
                type="button"
                disabled={!controlsEnabled}
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause track' : 'Play track'}
                className="w-11 h-11 rounded-full bg-[#FACC15] hover:bg-amber-300 disabled:opacity-90 text-black flex items-center justify-center transition-colors"
              >
                {controlsEnabled && isPlaying ? (
                  <Pause size={18} className="fill-black" />
                ) : (
                  <Play size={18} className="fill-black ml-0.5" />
                )}
              </button>

              <button
                type="button"
                disabled={!controlsEnabled}
                onClick={onNext}
                aria-label="Next track"
                className="w-9 h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-75 text-white flex items-center justify-center transition-colors"
              >
                <SkipForward size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
