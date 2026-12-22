import {
  Disc3,
  Loader2,
  Mic2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Smartphone,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchTrackLyrics } from '../services/musicSource';
import type { LyricsData, Track } from '../types/music';
import { formatTime } from '../utils/format';

type LowerWidgetMode = 'lyrics' | 'now-playing';

interface WidgetPreviewSectionProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onTogglePlay?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onSeek?: (time: number) => void;
  onOpenFullLyrics?: () => void;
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
  onSeek,
  onOpenFullLyrics,
}: WidgetPreviewSectionProps) {
  const [lowerMode, setLowerMode] = useState<LowerWidgetMode>('lyrics');
  const [lyricsData, setLyricsData] = useState<LyricsData | null>(null);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);

  const lyricsScrollRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const lastTrackIdRef = useRef<string | null>(null);

  const title = currentTrack?.title || SAMPLE_TITLE;
  const artist = currentTrack?.artist || SAMPLE_ARTIST;
  const artwork = currentTrack?.artwork_url || '';
  const totalSec = currentTrack
    ? Math.max(duration || currentTrack.duration || 0, 1)
    : SAMPLE_DURATION;
  const elapsedSec = currentTrack
    ? Math.min(Math.max(currentTime, 0), totalSec)
    : SAMPLE_CURRENT_TIME;
  const progressPct = Math.min(100, Math.max(0, (elapsedSec / totalSec) * 100));
  const controlsEnabled = Boolean(currentTrack);

  // Fetch real lyrics whenever the active track changes
  useEffect(() => {
    const trackId = currentTrack?.track_id || null;
    if (!currentTrack || !trackId) {
      lastTrackIdRef.current = null;
      setLyricsData(null);
      setIsLoadingLyrics(false);
      return;
    }

    if (lastTrackIdRef.current === trackId && lyricsData !== null) {
      return;
    }

    let cancelled = false;
    lastTrackIdRef.current = trackId;
    setIsLoadingLyrics(true);

    void fetchTrackLyrics(currentTrack)
      .then((data) => {
        if (!cancelled) {
          setLyricsData(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyricsData({ synced: [], plain: null, source: 'none' });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingLyrics(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  const syncedLines = lyricsData?.synced ?? [];
  const plainLines = useMemo(() => {
    if (!lyricsData?.plain) return [];
    return lyricsData.plain
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }, [lyricsData?.plain]);

  const activeLineIndex = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let idx = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if (syncedLines[i].time <= currentTime + 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [syncedLines, currentTime]);

  // Keep active synced line centered inside the compact widget viewport
  useEffect(() => {
    if (lowerMode !== 'lyrics' || activeLineIndex < 0) return;
    const container = lyricsScrollRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) return;

    const targetTop =
      activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [activeLineIndex, lowerMode]);

  const hasSynced = syncedLines.length > 0;
  const hasPlain = !hasSynced && plainLines.length > 0;

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-bold text-[#F5EFE6] flex items-center gap-2">
            <Smartphone size={15} className="text-[#E05A47]" />
            <span>Home Screen Widgets</span>
          </h3>
          <p className="text-[11px] text-[#B5A89B] mt-1 leading-relaxed">
            Live preview of MusickaPH Android launcher widgets.
            {currentTrack ? ' Synced with your active track.' : ' Play a track for live synced lyrics.'}
          </p>
        </div>
      </div>

      {/* Launcher Canvas Frame */}
      <div className="rounded-[6px] border border-[#332A24] bg-[#14110F] p-4 sm:p-5 space-y-5">
        {/* 4x1 Mini Player Widget */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[11px] font-semibold tracking-wide text-[#F5EFE6]">
              4×1 Mini Player
            </span>
            <span className="text-[10px] font-mono-num text-[#B5A89B]">Compact Bar</span>
          </div>

          <div className="rounded-[6px] bg-[#1F1A17] border border-[#332A24] px-3 py-2.5 flex items-center gap-3">
            <div className="w-11 h-11 rounded-[4px] bg-[#14110F] border border-[#332A24] overflow-hidden shrink-0 flex items-center justify-center">
              {artwork ? (
                <img src={artwork} alt={title} className="w-full h-full object-cover" />
              ) : (
                <Disc3 size={20} className="text-[#E05A47]" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#F5EFE6] truncate">{title}</div>
              <div className="text-[11px] text-[#B5A89B] truncate">{artist}</div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={!controlsEnabled}
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause track' : 'Play track'}
                className="w-8 h-8 rounded-[6px] bg-[#E05A47] hover:bg-[#EA6B58] disabled:opacity-70 text-[#14110F] flex items-center justify-center transition-colors"
              >
                {controlsEnabled && isPlaying ? (
                  <Pause size={14} className="fill-[#14110F]" />
                ) : (
                  <Play size={14} className="fill-[#14110F] ml-0.5" />
                )}
              </button>
              <button
                type="button"
                disabled={!controlsEnabled}
                onClick={onNext}
                aria-label="Next track"
                className="w-8 h-8 rounded-[6px] bg-[#14110F] hover:bg-[#2A231F] border border-[#332A24] disabled:opacity-60 text-[#F5EFE6] flex items-center justify-center transition-colors"
              >
                <SkipForward size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Lower 4x2 Card: Toggle between Lyrics Widget & Now Playing Card */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[11px] font-semibold tracking-wide text-[#F5EFE6]">
              {lowerMode === 'lyrics' ? '4×2 Lyrics Widget' : '4×2 Now Playing Card'}
            </span>

            <div
              role="tablist"
              aria-label="Switch 4x2 widget layout"
              className="flex items-center p-0.5 rounded-[6px] bg-[#1F1A17] border border-[#332A24]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={lowerMode === 'lyrics'}
                onClick={() => setLowerMode('lyrics')}
                className={`px-2.5 py-1 rounded-[4px] text-[10px] font-semibold transition-colors flex items-center gap-1 ${
                  lowerMode === 'lyrics'
                    ? 'bg-[#E05A47] text-[#14110F]'
                    : 'text-[#B5A89B] hover:text-[#F5EFE6]'
                }`}
              >
                <Mic2 size={11} />
                <span>Lyrics</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={lowerMode === 'now-playing'}
                onClick={() => setLowerMode('now-playing')}
                className={`px-2.5 py-1 rounded-[4px] text-[10px] font-semibold transition-colors ${
                  lowerMode === 'now-playing'
                    ? 'bg-[#F5EFE6] text-[#14110F]'
                    : 'text-[#B5A89B] hover:text-[#F5EFE6]'
                }`}
              >
                Now Playing
              </button>
            </div>
          </div>

          {lowerMode === 'lyrics' ? (
            <div className="rounded-[6px] bg-[#1F1A17] border border-[#332A24] overflow-hidden flex flex-col">
              {/* Compact Track Header */}
              <div className="px-4 py-3 border-b border-[#332A24] flex items-center gap-3">
                <div className="w-10 h-10 rounded-[4px] bg-[#14110F] border border-[#332A24] overflow-hidden shrink-0 flex items-center justify-center">
                  {artwork ? (
                    <img src={artwork} alt={title} className="w-full h-full object-cover" />
                  ) : (
                    <Disc3 size={18} className="text-[#E05A47]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#F5EFE6] truncate">{title}</div>
                  <div className="text-[11px] text-[#B5A89B] truncate">{artist}</div>
                </div>

                <span className="font-mono-num text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-[4px] border border-[#332A24] bg-[#14110F] text-[#B5A89B] shrink-0">
                  {hasSynced ? 'Synced' : hasPlain ? 'Scroll' : 'Lyrics'}
                </span>
              </div>

              {/* Scrollable / Synced Lyrics Body */}
              <div
                ref={lyricsScrollRef}
                className="relative h-[168px] overflow-y-auto px-4 py-4 space-y-2 no-scrollbar"
              >
                {!currentTrack ? (
                  <div className="h-full flex flex-col items-center justify-center text-center gap-2 px-4">
                    <Mic2 size={20} className="text-[#E05A47]/80" />
                    <p className="text-xs font-semibold text-[#F5EFE6]">No active track yet</p>
                    <p className="text-[11px] text-[#B5A89B] leading-relaxed">
                      Play any song to display live synced or scrollable lyrics right inside this widget.
                    </p>
                  </div>
                ) : isLoadingLyrics ? (
                  <div className="h-full flex flex-col items-center justify-center gap-2 text-[#B5A89B]">
                    <Loader2 size={18} className="animate-spin text-[#E05A47]" />
                    <span className="text-xs">Loading lyrics...</span>
                  </div>
                ) : hasSynced ? (
                  syncedLines.map((line, idx) => {
                    const isActive = idx === activeLineIndex;
                    const isPast = idx < activeLineIndex;
                    return (
                      <button
                        key={`${line.time}-${idx}`}
                        ref={isActive ? activeLineRef : null}
                        type="button"
                        disabled={!onSeek}
                        onClick={() => onSeek?.(line.time)}
                        className={`w-full text-left font-display text-sm leading-snug rounded-[4px] px-2 py-1 transition-colors ${
                          isActive
                            ? 'text-[#F5EFE6] font-bold bg-[#14110F] border border-[#E05A47]/50'
                            : isPast
                              ? 'text-[#B5A89B]/65 hover:text-[#F5EFE6] font-medium border border-transparent'
                              : 'text-[#B5A89B] hover:text-[#F5EFE6] font-medium border border-transparent'
                        }`}
                      >
                        {isActive && (
                          <span className="inline-block w-1.5 h-1.5 rounded-[2px] bg-[#E05A47] mr-2 align-middle" />
                        )}
                        {line.text || '♪'}
                      </button>
                    );
                  })
                ) : hasPlain ? (
                  plainLines.map((line, idx) => (
                    <p
                      key={idx}
                      className="font-display text-sm leading-snug text-[#F5EFE6]/90 font-medium px-1"
                    >
                      {line}
                    </p>
                  ))
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center gap-2 px-4">
                    <Mic2 size={20} className="text-[#B5A89B]" />
                    <p className="text-xs font-semibold text-[#F5EFE6]">
                      No lyrics available yet
                    </p>
                    <p className="text-[11px] text-[#B5A89B] leading-relaxed">
                      Switch to the Now Playing card or open the full player to add custom lyrics.
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setLowerMode('now-playing')}
                        className="px-2.5 py-1 rounded-[4px] bg-[#14110F] hover:bg-[#2A231F] border border-[#332A24] text-[11px] font-semibold text-[#F5EFE6] transition-colors"
                      >
                        Show Now Playing
                      </button>
                      {onOpenFullLyrics && (
                        <button
                          type="button"
                          onClick={onOpenFullLyrics}
                          className="px-2.5 py-1 rounded-[4px] bg-[#E05A47] hover:bg-[#EA6B58] text-[11px] font-bold text-[#14110F] transition-colors"
                        >
                          Open Full Lyrics
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Compact Bottom Progress + Controls */}
              <div className="border-t border-[#332A24] bg-[#14110F]/60 px-4 py-2.5 flex items-center gap-3">
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!controlsEnabled}
                    onClick={onPrev}
                    aria-label="Previous track"
                    className="w-7 h-7 rounded-[4px] hover:bg-[#1F1A17] disabled:opacity-50 text-[#F5EFE6] flex items-center justify-center transition-colors"
                  >
                    <SkipBack size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={!controlsEnabled}
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause track' : 'Play track'}
                    className="w-7 h-7 rounded-[4px] bg-[#E05A47] hover:bg-[#EA6B58] disabled:opacity-60 text-[#14110F] flex items-center justify-center transition-colors"
                  >
                    {controlsEnabled && isPlaying ? (
                      <Pause size={13} className="fill-[#14110F]" />
                    ) : (
                      <Play size={13} className="fill-[#14110F] ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!controlsEnabled}
                    onClick={onNext}
                    aria-label="Next track"
                    className="w-7 h-7 rounded-[4px] hover:bg-[#1F1A17] disabled:opacity-50 text-[#F5EFE6] flex items-center justify-center transition-colors"
                  >
                    <SkipForward size={13} />
                  </button>
                </div>

                <div className="flex-1 h-1 rounded-[2px] bg-[#332A24] overflow-hidden">
                  <div
                    className="h-full bg-[#E05A47] transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>

                <span className="font-mono-num text-[10px] text-[#B5A89B] shrink-0">
                  {formatTime(elapsedSec)} / {formatTime(totalSec)}
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-[6px] bg-[#1F1A17] border border-[#332A24] p-4 space-y-3.5">
              <div className="flex items-center gap-3.5">
                <div className="w-16 h-16 rounded-[4px] bg-[#14110F] border border-[#332A24] overflow-hidden shrink-0 flex items-center justify-center">
                  {artwork ? (
                    <img src={artwork} alt={title} className="w-full h-full object-cover" />
                  ) : (
                    <Disc3 size={28} className="text-[#E05A47]" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-mono-num text-[10px] font-semibold uppercase tracking-widest text-[#E05A47]">
                    MusickaPH
                  </div>
                  <div className="font-display text-sm font-bold text-[#F5EFE6] truncate">
                    {title}
                  </div>
                  <div className="text-xs text-[#B5A89B] truncate">{artist}</div>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="h-1 w-full rounded-[2px] bg-[#332A24] overflow-hidden">
                  <div
                    className="h-full bg-[#E05A47] transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono-num text-[#B5A89B]">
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
                  className="w-9 h-9 rounded-[6px] bg-[#14110F] hover:bg-[#2A231F] border border-[#332A24] disabled:opacity-60 text-[#F5EFE6] flex items-center justify-center transition-colors"
                >
                  <SkipBack size={16} />
                </button>

                <button
                  type="button"
                  disabled={!controlsEnabled}
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause track' : 'Play track'}
                  className="w-11 h-11 rounded-[6px] bg-[#E05A47] hover:bg-[#EA6B58] disabled:opacity-70 text-[#14110F] flex items-center justify-center transition-colors"
                >
                  {controlsEnabled && isPlaying ? (
                    <Pause size={18} className="fill-[#14110F]" />
                  ) : (
                    <Play size={18} className="fill-[#14110F] ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={!controlsEnabled}
                  onClick={onNext}
                  aria-label="Next track"
                  className="w-9 h-9 rounded-[6px] bg-[#14110F] hover:bg-[#2A231F] border border-[#332A24] disabled:opacity-60 text-[#F5EFE6] flex items-center justify-center transition-colors"
                >
                  <SkipForward size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
