import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clock,
  Disc3,
  Download,
  CheckCircle2,
  Heart,
  Layers,
  ListMusic,
  Mic2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Repeat,
  Repeat1,
  Save,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Speaker,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { deleteCustomLyrics, saveCustomLyrics } from '../services/database';
import {
  buildLyricsDataFromText,
  clearTrackLyricsCache,
  fetchTrackLyrics,
} from '../services/musicSource';
import type { LyricsData, LyricLine, LyricWord, RepeatMode, StreamCandidate, Track } from '../types/music';
import { type AdaptivePalette, extractArtworkPalette } from '../utils/colorExtractor';
import { formatTime } from '../utils/format';
import { ArtworkImage } from './ArtworkImage';
import { AudioVisualizer } from './AudioVisualizer';
import { DownloadButton } from './DownloadButton';

function formatCandidateSourceLabel(candidate?: StreamCandidate | null, isDownloaded?: boolean, isPreviewMode?: boolean): string {
  if (isPreviewMode || candidate?.isPreview) return '30s Preview';
  if (candidate?.source === 'offline' || (isDownloaded && !candidate)) return 'Offline';
  if (candidate?.source === 'jiosaavn') return 'JioSaavn · AAC';
  if (candidate?.source === 'soundcloud') {
    return candidate.streamKind === 'hls_mp4' ? 'SoundCloud · HLS' : 'SoundCloud';
  }
  if (candidate?.source === 'audius') return 'Audius';
  if (candidate?.source === 'youtube') return 'YouTube';
  if (candidate?.source === 'piped') return 'YouTube · Piped';
  if (candidate?.source === 'invidious') return 'YouTube · Invidious';
  if (candidate?.source === 'jamendo') return 'Jamendo';
  if (candidate?.source === 'internetarchive') return 'Internet Archive';
  if (candidate?.source === 'external') return 'External resolver';
  return isDownloaded ? 'Offline' : 'Stream · AAC';
}

/**
 * Binary search for the active lyric line index given sorted timestamps.
 * Returns -1 when playback is before the first timestamp.
 */
function findActiveLyricIndex(lines: LyricLine[], targetTime: number): number {
  let low = 0;
  let high = lines.length - 1;
  let result = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].time <= targetTime) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

/**
 * Renders per-word karaoke highlighting ONLY when real word timings
 * (<mm:ss.xx> enhanced LRC tags) exist on the active line.
 */
function renderTimedKaraokeWords(
  words: LyricWord[],
  adjustedTime: number,
  lineEndTime: number,
  glow: string,
  dimColor = 'rgba(255,255,255,0.45)'
) {
  return words.map((word, idx) => {
    const nextStart = idx + 1 < words.length ? words[idx + 1].time : lineEndTime;
    const duration = Math.max(0.18, nextStart - word.time);
    const isPast = adjustedTime >= nextStart;
    const isUpcoming = adjustedTime < word.time;
    const pct = isPast
      ? 100
      : isUpcoming
        ? 0
        : Math.max(0, Math.min(100, Math.round(((adjustedTime - word.time) / duration) * 100)));

    const spacing = idx + 1 < words.length ? ' ' : '';

    if (isPast) {
      return (
        <span key={`${word.time}_${idx}`}>
          <span
            className="inline-block transition-[color,text-shadow] duration-150 ease-out"
            style={{ color: '#FFFFFF', textShadow: `0 0 18px ${glow}` }}
          >
            {word.text}
          </span>
          {spacing}
        </span>
      );
    }

    if (isUpcoming) {
      return (
        <span key={`${word.time}_${idx}`}>
          <span
            className="inline-block transition-[color] duration-150 ease-out"
            style={{ color: dimColor }}
          >
            {word.text}
          </span>
          {spacing}
        </span>
      );
    }

    const featherEnd = Math.min(100, pct + 20);
    return (
      <span key={`${word.time}_${idx}`}>
        <span
          className="inline-block"
          style={{
            backgroundImage: `linear-gradient(90deg, #FFFFFF 0%, #FFFFFF ${pct}%, ${dimColor} ${featherEnd}%)`,
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
            textShadow: `0 0 22px ${glow}`,
            transform: 'translateY(-0.5px)',
          }}
        >
          {word.text}
        </span>
        {spacing}
      </span>
    );
  });
}

interface NowPlayingViewProps {
  track: Track;
  queue: Track[];
  currentIndex: number;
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
  availableCandidates?: StreamCandidate[];
  activeCandidateIndex?: number;
  activeCandidate?: StreamCandidate | null;
  onSwitchCandidate?: (index: number) => void;
  onClose: () => void;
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
  onPlayQueueIndex: (index: number) => void;
  onRemoveQueueIndex: (index: number) => void;
  onMoveQueueItem: (fromIndex: number, toIndex: number) => void;
  onClearUpcomingQueue: () => void;
  onShowToast?: (message: string) => void;
  onPickFullStream?: () => void;
  sleepAfterTrack?: boolean;
  sleepRemainingSeconds?: number | null;
  onSetSleepTimer?: (minutes: number | 'track' | null) => void;
  equalizerEnabled?: boolean;
  onOpenEqualizer?: () => void;
  onOpenArtist?: (artistName: string, seedArtwork?: string) => void;
  onOpenAlbum?: (albumName: string, artistName?: string, seedArtwork?: string) => void;
  onEnsureAudioGraph?: () => boolean;
  getFrequencyData?: (target: Uint8Array<ArrayBuffer>) => boolean;
}

type PlayerSkin = 'default' | 'vinyl' | 'poster';
type ActiveOverlaySheet = 'none' | 'lyrics' | 'queue' | 'more' | 'device' | 'match';

const SKIN_OPTIONS: Array<{ id: PlayerSkin; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'vinyl', label: 'Vinyl' },
  { id: 'poster', label: 'Poster' },
];

const INITIAL_PALETTE: AdaptivePalette = {
  dominantRgb: '245, 158, 11',
  darkBg: '#000000',
  midBg: '#17120B',
  topTint: '#261C0F',
  accent: '#FBBF24',
  glow: 'rgba(245, 158, 11, 0.28)',
};

export function NowPlayingView({
  track,
  queue,
  currentIndex,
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
  availableCandidates = [],
  activeCandidateIndex = 0,
  activeCandidate = null,
  onSwitchCandidate,
  onClose,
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
  onPlayQueueIndex,
  onRemoveQueueIndex,
  onMoveQueueItem,
  onClearUpcomingQueue,
  onShowToast,
  onPickFullStream,
  sleepAfterTrack = false,
  sleepRemainingSeconds = null,
  onSetSleepTimer,
  equalizerEnabled = false,
  onOpenEqualizer,
  onOpenArtist,
  onOpenAlbum,
  onEnsureAudioGraph,
  getFrequencyData,
}: NowPlayingViewProps) {
  const [skin, setSkin] = useState<PlayerSkin>('default');
  const [activeSheet, setActiveSheet] = useState<ActiveOverlaySheet>('none');
  const [palette, setPalette] = useState<AdaptivePalette>(INITIAL_PALETTE);

  const [lyrics, setLyrics] = useState<LyricsData>({ synced: [], plain: null, source: 'none' });
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [isEditingLyrics, setIsEditingLyrics] = useState(false);
  const [draftLyrics, setDraftLyrics] = useState('');
  const [savingLyrics, setSavingLyrics] = useState(false);
  const [lyricOffset, setLyricOffset] = useState(0);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const lyricLineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const scrollAnimFrameRef = useRef<number | null>(null);
  const userScrollTimerRef = useRef<number | null>(null);
  const hasInitialLyricsScrollRef = useRef(false);
  const isUserScrollingRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const [isUserScrollingLyrics, setIsUserScrollingLyrics] = useState(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  // Close active overlay sheet or minimize Now Playing on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (activeSheet !== 'none') {
        setActiveSheet('none');
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSheet, onClose]);

  // Extract adaptive dominant color palette from current artwork
  useEffect(() => {
    let cancelled = false;
    void extractArtworkPalette(track.artwork_url, `${track.title}_${track.artist}`).then(
      (extracted) => {
        if (!cancelled) {
          setPalette(extracted);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [track.track_id, track.artwork_url, track.title, track.artist]);

  // Fetch LRCLIB or custom saved lyrics (keyed by track_id so parent re-renders don't reset lyrics)
  useEffect(() => {
    let cancelled = false;
    lyricLineRefs.current = [];
    setLyrics({ synced: [], plain: null, source: 'none' });
    setLoadingLyrics(true);
    setIsEditingLyrics(false);
    fetchTrackLyrics(track)
      .then((data) => {
        if (!cancelled) {
          setLyrics(data);
          setLoadingLyrics(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyrics({ synced: [], plain: null, source: 'none' });
          setLoadingLyrics(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.track_id]);

  // Reset lyric offset when changing tracks
  useEffect(() => {
    setLyricOffset(0);
  }, [track.track_id]);

  const hasSyncedLyrics = lyrics.synced.length > 0;
  const adjustedLyricTime = currentTime + lyricOffset;

  // Binary search with small lookahead tolerance (+0.15s) so active line highlights right on cue
  const activeLineIndex = useMemo(() => {
    if (!hasSyncedLyrics) return -1;
    return findActiveLyricIndex(lyrics.synced, adjustedLyricTime + 0.15);
  }, [hasSyncedLyrics, lyrics.synced, adjustedLyricTime]);

  // Cancel any running custom scroll animation
  const cancelLyricsScrollAnim = () => {
    if (scrollAnimFrameRef.current !== null) {
      cancelAnimationFrame(scrollAnimFrameRef.current);
      scrollAnimFrameRef.current = null;
    }
    isProgrammaticScrollRef.current = false;
  };

  // Smooth cubic ease-out scroll placing the active line at ~40% down the viewport
  const scrollLyricLineToFocus = (index: number, instant = false) => {
    if (!instant && isUserScrollingRef.current) return;
    const container = lyricsContainerRef.current;
    if (!container) return;
    const clampedIdx = Math.max(0, Math.min(index, lyrics.synced.length - 1));
    const targetEl = lyricLineRefs.current[clampedIdx];
    if (!targetEl) return;

    const containerRect = container.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    const targetOffsetTop = targetRect.top - containerRect.top + container.scrollTop;
    const desiredCenter = container.clientHeight * 0.4;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const targetScrollTop = Math.max(
      0,
      Math.min(maxScroll, targetOffsetTop - desiredCenter + targetEl.clientHeight / 2)
    );

    cancelLyricsScrollAnim();

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (instant || prefersReducedMotion || Math.abs(targetScrollTop - container.scrollTop) < 2) {
      isProgrammaticScrollRef.current = true;
      container.scrollTop = targetScrollTop;
      requestAnimationFrame(() => {
        isProgrammaticScrollRef.current = false;
      });
      return;
    }

    const startScrollTop = container.scrollTop;
    const distance = targetScrollTop - startScrollTop;
    const durationMs = Math.min(620, Math.max(320, Math.abs(distance) * 1.1));
    const startTime = performance.now();
    isProgrammaticScrollRef.current = true;

    const step = (now: number) => {
      if (isUserScrollingRef.current) {
        scrollAnimFrameRef.current = null;
        isProgrammaticScrollRef.current = false;
        return;
      }
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      container.scrollTop = startScrollTop + distance * eased;
      if (progress < 1) {
        scrollAnimFrameRef.current = requestAnimationFrame(step);
      } else {
        scrollAnimFrameRef.current = null;
        requestAnimationFrame(() => {
          isProgrammaticScrollRef.current = false;
        });
      }
    };

    scrollAnimFrameRef.current = requestAnimationFrame(step);
  };

  // Pause auto-scroll briefly when the user manually scrolls (active highlight ALWAYS keeps advancing)
  const handleLyricsUserScrollIntent = () => {
    if (!hasSyncedLyrics) return;
    cancelLyricsScrollAnim();
    isUserScrollingRef.current = true;
    setIsUserScrollingLyrics(true);
    if (userScrollTimerRef.current !== null) {
      window.clearTimeout(userScrollTimerRef.current);
    }
    userScrollTimerRef.current = window.setTimeout(() => {
      isUserScrollingRef.current = false;
      setIsUserScrollingLyrics(false);
    }, 4200);
  };

  const handleResyncLyrics = () => {
    if (userScrollTimerRef.current !== null) {
      window.clearTimeout(userScrollTimerRef.current);
      userScrollTimerRef.current = null;
    }
    isUserScrollingRef.current = false;
    setIsUserScrollingLyrics(false);
    scrollLyricLineToFocus(Math.max(0, activeLineIndex), false);
  };

  // Reset initial scroll flag when closing lyrics or changing tracks
  useEffect(() => {
    if (activeSheet !== 'lyrics' || isEditingLyrics) {
      hasInitialLyricsScrollRef.current = false;
      isUserScrollingRef.current = false;
      setIsUserScrollingLyrics(false);
      cancelLyricsScrollAnim();
    }
  }, [activeSheet, isEditingLyrics, track.track_id]);

  // Auto-center active lyric line smoothly when it advances (never freezes active line updates)
  useEffect(() => {
    if (activeSheet !== 'lyrics' || isEditingLyrics || !hasSyncedLyrics) return;
    if (isUserScrollingRef.current) return;

    const isFirstOpen = !hasInitialLyricsScrollRef.current;
    hasInitialLyricsScrollRef.current = true;
    const rafId = requestAnimationFrame(() => {
      if (!isFirstOpen && isUserScrollingRef.current) return;
      scrollLyricLineToFocus(Math.max(0, activeLineIndex), isFirstOpen);
    });
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLineIndex, activeSheet, isEditingLyrics, hasSyncedLyrics, isUserScrollingLyrics]);

  // Cleanup timers and animation frames on unmount
  useEffect(() => {
    return () => {
      cancelLyricsScrollAnim();
      if (userScrollTimerRef.current !== null) {
        window.clearTimeout(userScrollTimerRef.current);
      }
    };
  }, []);

  const effectiveDuration = duration || track.duration || 0;
  const displayTime =
    effectiveDuration > 0 ? Math.max(0, Math.min(currentTime, effectiveDuration)) : Math.max(0, currentTime);
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (displayTime / effectiveDuration) * 100) : 0;

  const activeSyncedLine =
    activeLineIndex >= 0
      ? lyrics.synced[activeLineIndex]
      : lyrics.synced[0] || null;
  const prevSyncedLine = activeLineIndex > 0 ? lyrics.synced[activeLineIndex - 1] : null;
  const nextSyncedLine =
    activeLineIndex >= 0 && activeLineIndex + 1 < lyrics.synced.length
      ? lyrics.synced[activeLineIndex + 1]
      : lyrics.synced.length > 1 && activeLineIndex === -1
        ? lyrics.synced[1]
        : null;

  const firstPlainLines = useMemo(() => {
    if (!lyrics.plain) return [];
    return lyrics.plain
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }, [lyrics.plain]);

  const liveLyricPreview =
    activeSyncedLine?.text ||
    firstPlainLines[0] ||
    (loadingLyrics ? 'Loading lyrics...' : 'Tap Lyrics to view or add lyrics');

  const upcomingCount = currentIndex >= 0 ? queue.length - currentIndex - 1 : queue.length;

  const cycleSkin = () => {
    setSkin((prev) => (prev === 'default' ? 'vinyl' : prev === 'vinyl' ? 'poster' : 'default'));
  };

  const openLyricsEditor = () => {
    const initial =
      lyrics.rawText ||
      (lyrics.synced.length > 0
        ? lyrics.synced.map((line) => `[${formatTime(line.time)}] ${line.text}`).join('\n')
        : lyrics.plain || '');
    setDraftLyrics(initial);
    setActiveSheet('lyrics');
    setIsEditingLyrics(true);
  };

  const handleSaveManualLyrics = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftLyrics.trim();
    if (!cleaned) return;
    setSavingLyrics(true);
    try {
      await saveCustomLyrics(track.track_id, cleaned);
      clearTrackLyricsCache(track.track_id);
      setLyrics(buildLyricsDataFromText(cleaned, 'manual'));
      setIsEditingLyrics(false);
      onShowToast?.('Saved lyrics for this track.');
    } finally {
      setSavingLyrics(false);
    }
  };

  const handleDeleteManualLyrics = async () => {
    setSavingLyrics(true);
    try {
      await deleteCustomLyrics(track.track_id);
      clearTrackLyricsCache(track.track_id);
      setIsEditingLyrics(false);
      setLoadingLyrics(true);
      const fresh = await fetchTrackLyrics(track);
      setLyrics(fresh);
      setLoadingLyrics(false);
      onShowToast?.('Removed custom lyrics.');
    } finally {
      setSavingLyrics(false);
    }
  };

  const effectiveVolumePct = isMuted ? 0 : Math.round(volume * 100);

  // Quadratic Bezier point along Poster curved arc ruler: M 16 28 Q 160 6 304 28
  const t = Math.max(0, Math.min(1, progressPct / 100));
  const arcX = (1 - t) * (1 - t) * 16 + 2 * (1 - t) * t * 160 + t * t * 304;
  const arcY = (1 - t) * (1 - t) * 28 + 2 * (1 - t) * t * 6 + t * t * 28;

  const arcTickIndices = useMemo(() => Array.from({ length: 33 }, (_, i) => i), []);

  const renderRightVerticalGlassControls = () => (
    <div className="flex flex-col items-center justify-center gap-2.5 shrink-0 z-10">
      <button
        type="button"
        onClick={cycleSkin}
        title="Switch player skin"
        aria-label="Switch player skin"
        className="w-11 h-11 rounded-full bg-white/[0.11] hover:bg-white/[0.2] border border-white/[0.18] text-white flex items-center justify-center backdrop-blur-xl transition-transform active:scale-95"
      >
        <Layers size={17} />
      </button>

      <button
        type="button"
        onClick={() => setActiveSheet('more')}
        title="More actions"
        aria-label="More track options"
        className="w-11 h-11 rounded-full bg-white/[0.11] hover:bg-white/[0.2] border border-white/[0.18] text-white flex items-center justify-center backdrop-blur-xl transition-transform active:scale-95"
      >
        <MoreHorizontal size={18} />
      </button>

      <button
        type="button"
        onClick={onToggleLike}
        aria-label={isLiked ? 'Unlike track' : 'Like track'}
        className={`w-11 h-11 rounded-full border flex items-center justify-center backdrop-blur-xl transition-transform active:scale-95 ${
          isLiked
            ? 'bg-amber-400/20 border-amber-300/45 text-amber-200'
            : 'bg-white/[0.11] hover:bg-white/[0.2] border-white/[0.18] text-white'
        }`}
      >
        <Heart size={17} fill={isLiked ? 'currentColor' : 'none'} />
      </button>

      <button
        type="button"
        onClick={onPrev}
        aria-label="Previous track"
        className="w-11 h-11 rounded-full bg-white/[0.11] hover:bg-white/[0.2] border border-white/[0.18] text-white flex items-center justify-center backdrop-blur-xl transition-transform active:scale-95"
      >
        <SkipBack size={17} fill="currentColor" />
      </button>

      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? 'Pause' : 'Play'}
        className="w-12 h-12 rounded-full bg-white hover:bg-zinc-100 text-[#000000] flex items-center justify-center shadow-xl transition-transform active:scale-95"
        style={{ boxShadow: `0 10px 26px ${palette.glow}` }}
      >
        {isBuffering ? (
          <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
        ) : isPlaying ? (
          <Pause size={20} fill="currentColor" />
        ) : (
          <Play size={20} fill="currentColor" className="ml-0.5" />
        )}
      </button>

      <button
        type="button"
        onClick={onNext}
        aria-label="Next track"
        className="w-11 h-11 rounded-full bg-white/[0.11] hover:bg-white/[0.2] border border-white/[0.18] text-white flex items-center justify-center backdrop-blur-xl transition-transform active:scale-95"
      >
        <SkipForward size={17} fill="currentColor" />
      </button>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden"
      style={{
        backgroundColor: palette.darkBg,
        backgroundImage: `radial-gradient(circle at 30% 18%, ${palette.glow}, transparent 55%), linear-gradient(165deg, ${palette.topTint} 0%, ${palette.midBg} 48%, ${palette.darkBg} 100%)`,
      }}
    >
      {/* Subtle Ambient Blurred Artwork Backdrop behind desktop centered card */}
      {track.artwork_url && (
        <div
          aria-hidden="true"
          className="hidden sm:block absolute inset-0 pointer-events-none opacity-35 blur-[96px] saturate-150 scale-125 transition-all duration-700"
          style={{
            backgroundImage: `url(${track.artwork_url})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}

      {/* Sleek Mobile Card on Desktop / Edge-to-Edge Fullscreen on Mobile */}
      <div
        className="relative z-10 w-full h-full sm:w-[430px] sm:h-[min(860px,94vh)] sm:rounded-[36px] sm:border sm:border-white/[0.16] sm:shadow-[0_32px_100px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden transition-transform duration-200"
        style={{
          backgroundColor: palette.darkBg,
          backgroundImage: `linear-gradient(180deg, ${palette.topTint} 0%, ${palette.midBg} 52%, ${palette.darkBg} 100%)`,
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
        }}
        onTouchStart={(e) => {
          if (activeSheet !== 'none') return;
          const t0 = e.touches[0];
          if (!t0) return;
          // Leave screen edges free for Android swipe-back system gestures
          if (t0.clientX < 32 || t0.clientX > window.innerWidth - 32) {
            touchStartRef.current = null;
            return;
          }
          touchStartRef.current = { x: t0.clientX, y: t0.clientY };
        }}
        onTouchMove={(e) => {
          if (activeSheet !== 'none' || !touchStartRef.current) return;
          const t0 = e.touches[0];
          if (!t0) return;
          const dy = t0.clientY - touchStartRef.current.y;
          const dx = Math.abs(t0.clientX - touchStartRef.current.x);
          if (dy > 16 && dy > dx * 1.4 && touchStartRef.current.y < 180) {
            setDragOffsetY(Math.min(180, dy));
          }
        }}
        onTouchEnd={(e) => {
          if (activeSheet !== 'none' || !touchStartRef.current) return;
          const t0 = e.changedTouches[0];
          const start = touchStartRef.current;
          touchStartRef.current = null;
          if (!t0) {
            setDragOffsetY(0);
            return;
          }
          const dy = t0.clientY - start.y;
          const dx = t0.clientX - start.x;
          if (dragOffsetY > 90) {
            setDragOffsetY(0);
            onClose();
            return;
          }
          setDragOffsetY(0);
          // Swipe horizontally on artwork stage to skip tracks
          if (Math.abs(dx) > 72 && Math.abs(dx) > Math.abs(dy) * 1.8 && start.y < 420) {
            if (dx < 0) onNext();
            else onPrev();
          }
        }}
      >
        {/* Top Floating Glass Header with 3-Mode Skin Switcher */}
        <header
          className={`${
            skin === 'default' ? 'absolute top-0 left-0 right-0' : 'relative shrink-0'
          } z-30 flex items-center justify-between gap-2 px-4 pb-2`}
          style={{ paddingTop: 'calc(16px + env(safe-area-inset-top, 0px))' }}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Minimize Now Playing"
            className="w-10 h-10 rounded-full bg-black/35 hover:bg-black/55 border border-white/[0.16] text-white flex items-center justify-center backdrop-blur-xl transition-colors shrink-0"
          >
            <ChevronDown size={19} />
          </button>

          {/* Player Skin Switcher Pill (Default | Vinyl | Poster) */}
          <div
            role="tablist"
            aria-label="Player skin mode"
            className="flex items-center gap-0.5 p-1 rounded-full bg-black/35 border border-white/[0.16] backdrop-blur-xl"
          >
            {SKIN_OPTIONS.map((opt) => {
              const active = skin === opt.id;
              return (
                <button
                  key={opt.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setSkin(opt.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'bg-white text-[#000000] shadow-sm' : 'text-white/75 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setActiveSheet('more')}
            aria-label="Track options"
            className="w-10 h-10 rounded-full bg-black/35 hover:bg-black/55 border border-white/[0.16] text-white flex items-center justify-center backdrop-blur-xl transition-colors shrink-0"
          >
            <MoreHorizontal size={18} />
          </button>
        </header>

        {/* SKIN 1: DEFAULT — Edge-to-Edge Artwork + Adaptive Gradient + Full Controls */}
        {skin === 'default' && (
          <div className="flex-1 min-h-0 flex flex-col">
            {/* Edge-to-edge Top Album Artwork fading smoothly into adaptive background */}
            <div className="relative w-full h-[44%] min-h-[240px] shrink-0 overflow-hidden bg-black/30">
              {track.artwork_url ? (
                <img
                  src={track.artwork_url}
                  alt={`${track.title} album artwork`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <ArtworkImage
                    src=""
                    alt={track.title}
                    className="w-36 h-36 rounded-2xl"
                    iconSize={52}
                  />
                </div>
              )}
              {/* Top contrast scrim behind floating header */}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-24 pointer-events-none"
                style={{
                  backgroundImage:
                    'linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, transparent 100%)',
                }}
              />
              {/* Bottom seamless fade into adaptive gradient */}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-32 pointer-events-none"
                style={{
                  backgroundImage: `linear-gradient(to bottom, transparent 0%, ${palette.midBg} 96%)`,
                }}
              />
            </div>

            {/* Middle & Bottom Player Controls */}
            <div className="flex-1 min-h-0 flex flex-col justify-between px-6 pb-5 pt-1">
              {/* Track Title, Artist, Quality Indicator & Actions */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                    {track.title}
                  </h2>
                  <div className="flex items-center gap-1.5 min-w-0">
                    {onOpenArtist ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenArtist(track.artist, track.artwork_url);
                        }}
                        className="text-sm text-white/75 hover:text-amber-300 hover:underline truncate transition-colors"
                      >
                        {track.artist}
                      </button>
                    ) : (
                      <p className="text-sm text-white/75 truncate">{track.artist}</p>
                    )}
                    {track.album && onOpenAlbum && (
                      <>
                        <span aria-hidden="true" className="text-sm text-white/40 shrink-0">·</span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenAlbum(track.album!, track.artist, track.artwork_url);
                          }}
                          className="text-sm text-white/55 hover:text-white hover:underline truncate transition-colors"
                        >
                          {track.album}
                        </button>
                      </>
                    )}
                  </div>
                  <div className="text-[11px] font-medium text-white/60 flex items-center flex-wrap gap-1.5 pt-0.5">
                    {isPreviewMode ? (
                      <button
                        type="button"
                        onClick={() =>
                          availableCandidates.length > 1
                            ? setActiveSheet('match')
                            : onPickFullStream?.()
                        }
                        title="Full stream sources unavailable — click to pick a stream"
                        className="text-amber-300/95 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/25 rounded px-1.5 py-0.5 leading-none transition-colors"
                      >
                        30s Preview · Switch Match
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (availableCandidates.length > 0) setActiveSheet('match');
                        }}
                        className="px-1.5 py-0.5 rounded bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.12] text-white/85 leading-none transition-colors"
                        title="Inspect or switch audio stream match"
                      >
                        {formatCandidateSourceLabel(activeCandidate, isDownloaded, isPreviewMode)}
                      </button>
                    )}
                    {track.genre && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{track.genre}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0 pt-1">
                  <DownloadButton
                    trackTitle={track.title}
                    isDownloaded={isDownloaded}
                    isDownloading={isDownloading}
                    onDownload={onDownloadTrack}
                    onDelete={onDeleteDownload}
                    size="md"
                    alwaysVisible
                  />
                  <button
                    type="button"
                    onClick={onToggleLike}
                    aria-label={isLiked ? 'Unlike track' : 'Like track'}
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                      isLiked
                        ? 'text-amber-300 bg-amber-400/15'
                        : 'text-white/75 hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    <Heart size={20} fill={isLiked ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </div>

              {/* Single-Line Live Synced Lyric Preview */}
              <button
                type="button"
                onClick={() => setActiveSheet('lyrics')}
                className="w-full text-left rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] px-3.5 py-2.5 flex items-center gap-2.5 transition-colors backdrop-blur-md overflow-hidden"
              >
                <Mic2 size={14} className="shrink-0" style={{ color: palette.accent }} />
                <span
                  key={`${track.track_id}_${activeLineIndex}_${liveLyricPreview.slice(0, 12)}`}
                  className="lyric-preview-enter text-xs sm:text-sm font-medium text-white/95 truncate flex-1"
                >
                  {liveLyricPreview}
                </span>
              </button>

              {/* Subtle Live Audio Visualizer */}
              <AudioVisualizer
                isPlaying={isPlaying}
                accentColor={palette.accent}
                barCount={28}
                className="h-6 w-full"
                onEnsureReady={onEnsureAudioGraph}
                getFrequencyData={getFrequencyData}
              />

              {/* Progress Scrubber + Timestamps */}
              <div className="space-y-1">
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration || 100}
                  step={0.5}
                  value={Math.min(currentTime, effectiveDuration || 100)}
                  onChange={(e) => onSeek(parseFloat(e.target.value))}
                  aria-label="Seek track position"
                  className="sonora-range w-full h-5"
                  style={{
                    backgroundImage: `linear-gradient(to right, ${palette.accent} ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                    backgroundSize: '100% 4px',
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'center',
                  }}
                />
                <div className="flex justify-between font-mono-num text-[11px] text-white/65">
                  <span>{formatTime(displayTime)}</span>
                  <span>{formatTime(effectiveDuration)}</span>
                </div>
              </div>

              {/* Large Transport Controls */}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-label="Toggle shuffle"
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    shuffle ? 'bg-white/[0.14]' : 'text-white/70 hover:text-white'
                  }`}
                  style={shuffle ? { color: palette.accent } : undefined}
                >
                  <Shuffle size={18} />
                </button>

                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Previous track"
                  className="w-12 h-12 rounded-full text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
                >
                  <SkipBack size={24} fill="currentColor" />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-16 h-16 rounded-full bg-white hover:bg-zinc-100 text-[#000000] flex items-center justify-center transition-transform active:scale-95"
                  style={{ boxShadow: `0 12px 32px ${palette.glow}` }}
                >
                  {isBuffering ? (
                    <span className="w-5 h-5 border-2 border-[#000000]/30 border-t-[#000000] rounded-full animate-spin" />
                  ) : isPlaying ? (
                    <Pause size={26} fill="currentColor" />
                  ) : (
                    <Play size={26} fill="currentColor" className="ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next track"
                  className="w-12 h-12 rounded-full text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
                >
                  <SkipForward size={24} fill="currentColor" />
                </button>

                <button
                  type="button"
                  onClick={onCycleRepeat}
                  aria-label={`Repeat: ${repeatMode}`}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    repeatMode !== 'off' ? 'bg-white/[0.14]' : 'text-white/70 hover:text-white'
                  }`}
                  style={repeatMode !== 'off' ? { color: palette.accent } : undefined}
                >
                  {repeatMode === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
                </button>
              </div>

              {/* Volume Slider + Bottom Action Icons */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={isMuted ? 'Unmute' : 'Mute'}
                    className="p-1.5 text-white/70 hover:text-white transition-colors"
                  >
                    {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                    aria-label="Volume"
                    className="sonora-range flex-1 h-4"
                    style={{
                      backgroundImage: `linear-gradient(to right, rgba(255,255,255,0.9) ${effectiveVolumePct}%, rgba(255,255,255,0.2) ${effectiveVolumePct}%)`,
                      backgroundSize: '100% 3px',
                      backgroundRepeat: 'no-repeat',
                      backgroundPosition: 'center',
                    }}
                  />
                </div>

                <div className="flex items-center justify-between pt-0.5 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setActiveSheet('lyrics')}
                    className="px-3 py-2 rounded-full text-xs font-medium text-white/80 hover:text-white hover:bg-white/[0.08] flex items-center gap-1.5 transition-colors"
                  >
                    <Mic2 size={15} />
                    <span>Lyrics</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSheet('device')}
                    className="px-3 py-2 rounded-full text-xs font-medium text-white/80 hover:text-white hover:bg-white/[0.08] flex items-center gap-1.5 transition-colors"
                  >
                    <Speaker size={15} />
                    <span>Device</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSheet('queue')}
                    className="px-3 py-2 rounded-full text-xs font-medium text-white/80 hover:text-white hover:bg-white/[0.08] flex items-center gap-1.5 transition-colors"
                  >
                    <ListMusic size={15} />
                    <span>Queue</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SKIN 2: VINYL — Spinning Translucent Vinyl + Tonearm + Vertical Glass Stack */}
        {skin === 'vinyl' && (
          <div className="flex-1 min-h-0 flex flex-col justify-between px-5 pb-6 pt-2">
            {/* Turntable Stage + Right Edge Glass Stack */}
            <div className="flex-1 min-h-0 flex items-center justify-between gap-2 relative">
              <div className="flex-1 flex items-center justify-center relative">
                {/* Realistic Metallic Tonearm Needle */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-2 right-1 sm:right-2 z-20 origin-[42px_20px] transition-transform duration-500 ease-out"
                  style={{
                    transform: isPlaying ? 'rotate(2deg)' : 'rotate(-24deg)',
                  }}
                >
                  <svg width="84" height="170" viewBox="0 0 84 170" fill="none">
                    <circle
                      cx="42"
                      cy="20"
                      r="14"
                      fill="rgba(255,255,255,0.14)"
                      stroke="rgba(255,255,255,0.35)"
                      strokeWidth="1.5"
                    />
                    <circle cx="42" cy="20" r="6" fill="#E4E4E7" />
                    <path
                      d="M42 20 L48 86 L24 138"
                      stroke="rgba(244,244,246,0.85)"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <rect
                      x="14"
                      y="132"
                      width="16"
                      height="24"
                      rx="3"
                      transform="rotate(24 22 144)"
                      fill="#18181B"
                      stroke="rgba(255,255,255,0.45)"
                      strokeWidth="1.2"
                    />
                    <circle cx="17" cy="153" r="2.2" fill={palette.accent} />
                  </svg>
                </div>

                {/* Large Spinning Translucent Vinyl Record */}
                <div
                  className="relative w-60 h-60 sm:w-[274px] sm:h-[274px] rounded-full border border-white/[0.16] shadow-[0_24px_64px_rgba(0,0,0,0.65)] flex items-center justify-center animate-[spin_14s_linear_infinite]"
                  style={{
                    animationPlayState: isPlaying ? 'running' : 'paused',
                    backgroundColor: 'rgba(12, 12, 16, 0.72)',
                    backgroundImage:
                      'repeating-radial-gradient(circle, rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 1px, transparent 2px, transparent 6px)',
                  }}
                >
                  {/* Translucent glossy reflection */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full pointer-events-none"
                    style={{
                      backgroundImage:
                        'conic-gradient(from 40deg, rgba(255,255,255,0.14) 0deg, transparent 55deg, transparent 180deg, rgba(255,255,255,0.1) 225deg, transparent 290deg)',
                    }}
                  />

                  {/* Center Album Artwork Label */}
                  <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden border-[3px] border-black/70 shadow-xl">
                    <ArtworkImage
                      src={track.artwork_url}
                      alt={track.title}
                      className="w-full h-full"
                      iconSize={30}
                    />
                    {/* Spindle hole */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-4 h-4 rounded-full bg-[#09090D] border border-white/35 shadow-inner" />
                    </div>
                  </div>
                </div>
              </div>

              {renderRightVerticalGlassControls()}
            </div>

            {/* Bottom Track Info, Scrubber & Live Synced Lyric Line */}
            <div className="space-y-3 pt-3">
              <div className="space-y-0.5">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                  {track.title}
                </h2>
                <div className="flex items-center gap-2 min-w-0">
                  <p className="text-sm text-white/75 truncate">
                    {onOpenArtist ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenArtist(track.artist, track.artwork_url);
                        }}
                        className="hover:text-amber-300 hover:underline transition-colors"
                      >
                        {track.artist}
                      </button>
                    ) : (
                      track.artist
                    )}
                    {track.album && (
                      <>
                        {' · '}
                        {onOpenAlbum ? (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenAlbum(track.album!, track.artist, track.artwork_url);
                            }}
                            className="text-white/60 hover:text-white hover:underline transition-colors"
                          >
                            {track.album}
                          </button>
                        ) : (
                          track.album
                        )}
                      </>
                    )}
                  </p>
                  {isPreviewMode ? (
                    <button
                      type="button"
                      onClick={() =>
                        availableCandidates.length > 1
                          ? setActiveSheet('match')
                          : onPickFullStream?.()
                      }
                      title="Full stream sources unavailable — click to pick a stream"
                      className="shrink-0 text-[10px] font-medium text-amber-300/95 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/25 rounded px-1.5 py-0.5 leading-none transition-colors"
                    >
                      30s Preview · Pick
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (availableCandidates.length > 0) setActiveSheet('match');
                      }}
                      title="Inspect or switch audio stream match"
                      className="shrink-0 text-[10px] font-medium text-white/80 bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.12] rounded px-1.5 py-0.5 leading-none transition-colors"
                    >
                      {formatCandidateSourceLabel(activeCandidate, isDownloaded, isPreviewMode)}
                    </button>
                  )}
                </div>
              </div>

              <AudioVisualizer
                isPlaying={isPlaying}
                accentColor={palette.accent}
                barCount={24}
                className="h-5 w-full"
                onEnsureReady={onEnsureAudioGraph}
                getFrequencyData={getFrequencyData}
              />

              <div className="space-y-1">
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration || 100}
                  step={0.5}
                  value={Math.min(currentTime, effectiveDuration || 100)}
                  onChange={(e) => onSeek(parseFloat(e.target.value))}
                  aria-label="Seek track position"
                  className="sonora-range w-full h-4"
                  style={{
                    backgroundImage: `linear-gradient(to right, ${palette.accent} ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                    backgroundSize: '100% 4px',
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'center',
                  }}
                />
                <div className="flex justify-between font-mono-num text-[11px] text-white/65">
                  <span>{formatTime(displayTime)}</span>
                  <span>{formatTime(effectiveDuration)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveSheet('lyrics')}
                className="w-full text-left rounded-2xl bg-white/[0.08] hover:bg-white/[0.13] border border-white/[0.12] px-4 py-3 flex items-center gap-2.5 backdrop-blur-md transition-colors overflow-hidden"
              >
                <Mic2 size={15} className="shrink-0" style={{ color: palette.accent }} />
                <span
                  key={`${track.track_id}_vinyl_${activeLineIndex}_${liveLyricPreview.slice(0, 12)}`}
                  className="lyric-preview-enter text-xs sm:text-sm font-medium text-white truncate flex-1"
                >
                  {liveLyricPreview}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* SKIN 3: POSTER — Editorial Artwork + Curved Arc Ruler Scrubber + Bold Canvas Lyrics */}
        {skin === 'poster' && (
          <div className="flex-1 min-h-0 flex flex-col justify-between px-5 pb-6 pt-1">
            {/* Top Album Artwork + Curved Arc Ruler Scrubber */}
            <div className="flex flex-col items-center shrink-0">
              <ArtworkImage
                src={track.artwork_url}
                alt={`${track.title} poster cover`}
                className="w-40 h-40 sm:w-44 sm:h-44 rounded-2xl shadow-[0_22px_54px_rgba(0,0,0,0.6)] border border-white/[0.15]"
                iconSize={46}
              />

              {/* Curved Arc / Ruler Scrubber Timeline */}
              <div className="relative w-full max-w-[320px] mt-3 select-none">
                <svg viewBox="0 0 320 38" className="w-full h-10 overflow-visible">
                  {/* Base curved ruler ticks */}
                  {arcTickIndices.map((idx) => {
                    const ratio = idx / (arcTickIndices.length - 1);
                    const x = (1 - ratio) * (1 - ratio) * 16 + 2 * (1 - ratio) * ratio * 160 + ratio * ratio * 304;
                    const y = (1 - ratio) * (1 - ratio) * 28 + 2 * (1 - ratio) * ratio * 6 + ratio * ratio * 28;
                    const filled = ratio * 100 <= progressPct;
                    const isMajor = idx % 8 === 0;
                    return (
                      <line
                        key={idx}
                        x1={x}
                        y1={y - (isMajor ? 6 : 3.5)}
                        x2={x}
                        y2={y + (isMajor ? 6 : 3.5)}
                        stroke={filled ? palette.accent : 'rgba(255,255,255,0.28)'}
                        strokeWidth={isMajor ? 2 : 1.3}
                        strokeLinecap="round"
                      />
                    );
                  })}
                  {/* Glowing playhead thumb on the curve */}
                  <circle
                    cx={arcX}
                    cy={arcY}
                    r="5.5"
                    fill="#ffffff"
                    stroke={palette.accent}
                    strokeWidth="2.5"
                  />
                </svg>

                {/* Accessible interactive range overlay synced with curved arc */}
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration || 100}
                  step={0.5}
                  value={Math.min(currentTime, effectiveDuration || 100)}
                  onChange={(e) => onSeek(parseFloat(e.target.value))}
                  aria-label="Seek along curved timeline"
                  className="absolute inset-0 w-full h-10 opacity-0 cursor-pointer"
                />

                <div className="flex justify-between font-mono-num text-[10px] text-white/65 -mt-1 px-1">
                  <span>{formatTime(displayTime)}</span>
                  <span>{formatTime(effectiveDuration)}</span>
                </div>
                <AudioVisualizer
                  isPlaying={isPlaying}
                  accentColor={palette.accent}
                  barCount={18}
                  className="h-4 w-full mt-1"
                  onEnsureReady={onEnsureAudioGraph}
                  getFrequencyData={getFrequencyData}
                />
              </div>
            </div>

            {/* Middle Canvas: Large Bold Synced Lyrics + Right Vertical Circular Glass Controls */}
            <div className="flex-1 min-h-0 flex items-center justify-between gap-3 py-2">
              <div className="flex-1 min-w-0 flex flex-col justify-center space-y-2.5 pr-1">
                {loadingLyrics ? (
                  <div className="space-y-2.5">
                    <div className="h-5 w-3/4 rounded bg-white/[0.1] animate-pulse" />
                    <div className="h-8 w-full rounded bg-white/[0.14] animate-pulse" />
                    <div className="h-5 w-2/3 rounded bg-white/[0.08] animate-pulse" />
                  </div>
                ) : lyrics.synced.length > 0 ? (
                  <div className="space-y-2 overflow-hidden">
                    {prevSyncedLine && (
                      <button
                        key={`poster_prev_${activeLineIndex}`}
                        type="button"
                        onClick={() => onSeek(prevSyncedLine.time)}
                        className="lyric-preview-enter block w-full text-left text-sm font-medium text-white/40 hover:text-white/75 line-clamp-1 transition-colors"
                      >
                        {prevSyncedLine.text}
                      </button>
                    )}

                    <button
                      key={`poster_curr_${activeLineIndex}`}
                      type="button"
                      onClick={() => setActiveSheet('lyrics')}
                      className="lyric-preview-enter block w-full text-left font-display text-2xl sm:text-[26px] font-bold leading-tight line-clamp-3 transition-colors"
                      style={{
                        color: activeLineIndex >= 0 ? '#FFFFFF' : 'rgba(255,255,255,0.68)',
                        textShadow: activeLineIndex >= 0 ? `0 0 22px ${palette.glow}` : undefined,
                      }}
                    >
                      {activeSyncedLine
                        ? activeLineIndex >= 0 && activeSyncedLine.words && activeSyncedLine.words.length > 0
                          ? renderTimedKaraokeWords(
                              activeSyncedLine.words,
                              adjustedLyricTime,
                              activeLineIndex + 1 < lyrics.synced.length
                                ? lyrics.synced[activeLineIndex + 1].time
                                : activeSyncedLine.time + 4.5,
                              palette.glow,
                              'rgba(255,255,255,0.48)'
                            )
                          : activeSyncedLine.text
                        : null}
                    </button>

                    {nextSyncedLine && (
                      <button
                        key={`poster_next_${activeLineIndex}`}
                        type="button"
                        onClick={() => onSeek(nextSyncedLine.time)}
                        className="lyric-preview-enter block w-full text-left text-sm font-medium text-white/55 hover:text-white/85 line-clamp-2 transition-colors"
                      >
                        {nextSyncedLine.text}
                      </button>
                    )}
                  </div>
                ) : firstPlainLines.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setActiveSheet('lyrics')}
                    className="text-left space-y-1.5 group"
                  >
                    <p className="font-display text-xl sm:text-2xl font-bold leading-snug text-white line-clamp-3 group-hover:opacity-90">
                      {firstPlainLines.slice(0, 3).join('\n')}
                    </p>
                    <span className="inline-block text-xs text-white/60">Tap for full lyrics · Not synced</span>
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    <p className="font-display text-xl font-bold text-white/70 leading-snug">
                      No lyrics found for this track yet
                    </p>
                    <button
                      type="button"
                      onClick={openLyricsEditor}
                      className="px-3.5 py-2 rounded-full bg-white/[0.12] hover:bg-white/[0.2] border border-white/[0.16] text-xs font-semibold text-white inline-flex items-center gap-1.5 backdrop-blur-md transition-colors"
                    >
                      <Pencil size={12} />
                      <span>Add / Paste Lyrics</span>
                    </button>
                  </div>
                )}
              </div>

              {renderRightVerticalGlassControls()}
            </div>

            {/* Bottom-Left Editorial Title & Artist */}
            <div className="flex items-end justify-between gap-3 pt-1">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                  {track.title}
                </h2>
                <div className="flex items-center gap-2 min-w-0">
                  <p className="text-xs sm:text-sm text-white/75 truncate">
                    {onOpenArtist ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenArtist(track.artist, track.artwork_url);
                        }}
                        className="hover:text-amber-300 hover:underline transition-colors"
                      >
                        {track.artist}
                      </button>
                    ) : (
                      track.artist
                    )}
                    {track.album && (
                      <>
                        {' · '}
                        {onOpenAlbum ? (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenAlbum(track.album!, track.artist, track.artwork_url);
                            }}
                            className="text-white/60 hover:text-white hover:underline transition-colors"
                          >
                            {track.album}
                          </button>
                        ) : (
                          track.album
                        )}
                      </>
                    )}
                  </p>
                  {isPreviewMode ? (
                    <button
                      type="button"
                      onClick={() =>
                        availableCandidates.length > 1
                          ? setActiveSheet('match')
                          : onPickFullStream?.()
                      }
                      title="Full stream sources unavailable — click to pick a stream"
                      className="shrink-0 text-[10px] font-medium text-amber-300/95 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/25 rounded px-1.5 py-0.5 leading-none transition-colors"
                    >
                      30s Preview · Pick
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (availableCandidates.length > 0) setActiveSheet('match');
                      }}
                      title="Inspect or switch audio stream match"
                      className="shrink-0 text-[10px] font-medium text-white/80 bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.12] rounded px-1.5 py-0.5 leading-none transition-colors"
                    >
                      {formatCandidateSourceLabel(activeCandidate, isDownloaded, isPreviewMode)}
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveSheet('lyrics')}
                aria-label="Open full lyrics"
                className="px-3 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.14] text-[11px] font-medium text-white flex items-center gap-1.5 shrink-0 backdrop-blur-md"
              >
                <Mic2 size={12} />
                <span>Full Lyrics</span>
              </button>
            </div>
          </div>
        )}

        {/* SLIDE-UP SHEET: FULL SPOTIFY-STYLE LYRICS */}
        {activeSheet === 'lyrics' && (
          <div
            className="absolute inset-0 z-40 flex flex-col backdrop-blur-2xl"
            style={{
              backgroundColor: 'rgba(8, 8, 12, 0.86)',
              backgroundImage: `linear-gradient(180deg, ${palette.topTint} 0%, ${palette.darkBg} 100%)`,
              paddingTop: 'env(safe-area-inset-top, 0px)',
              paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.1]">
              <div className="flex items-center gap-2.5 min-w-0">
                <ArtworkImage
                  src={track.artwork_url}
                  alt={track.title}
                  className="w-10 h-10 rounded-lg shrink-0"
                  iconSize={16}
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{track.title}</div>
                  <div className="text-xs text-white/65 truncate">{track.artist}</div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!isEditingLyrics && (lyrics.synced.length > 0 || lyrics.plain) && (
                  <button
                    type="button"
                    onClick={openLyricsEditor}
                    className="px-3 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-xs font-medium text-white flex items-center gap-1.5"
                  >
                    <Pencil size={12} />
                    <span>Edit</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveSheet('none')}
                  aria-label="Close lyrics"
                  className="w-9 h-9 rounded-full bg-white/[0.1] hover:bg-white/[0.2] text-white flex items-center justify-center"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="relative flex-1 min-h-0 flex flex-col">
              <div
                ref={lyricsContainerRef}
                onWheel={handleLyricsUserScrollIntent}
                onTouchMove={handleLyricsUserScrollIntent}
                onScroll={() => {
                  if (!isProgrammaticScrollRef.current && hasSyncedLyrics && !isEditingLyrics) {
                    handleLyricsUserScrollIntent();
                  }
                }}
                className={`flex-1 overflow-y-auto no-scrollbar px-6 ${
                  !isEditingLyrics && lyrics.synced.length > 0 ? 'lyrics-scroll-mask py-0' : 'py-6'
                }`}
              >
                {isEditingLyrics ? (
                  <form onSubmit={handleSaveManualLyrics} className="h-full flex flex-col gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">Add or Edit Lyrics</h3>
                      <p className="text-xs text-white/65">
                        Paste plain lyrics or LRC timestamps (e.g. [00:12.50] Line text)
                      </p>
                    </div>
                    <textarea
                      value={draftLyrics}
                      onChange={(e) => setDraftLyrics(e.target.value)}
                      placeholder={'[00:05.00] First line of lyrics...\n[00:12.30] Second line...'}
                      rows={10}
                      className="flex-1 min-h-[220px] w-full rounded-2xl bg-black/40 border border-white/[0.14] p-4 text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-white/50 resize-none leading-relaxed"
                    />
                    <div className="flex items-center justify-between gap-2 pt-1">
                      {lyrics.source === 'manual' ? (
                        <button
                          type="button"
                          disabled={savingLyrics}
                          onClick={() => void handleDeleteManualLyrics()}
                          className="px-3.5 py-2 rounded-full bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-medium flex items-center gap-1.5"
                        >
                          <Trash2 size={13} />
                          <span>Remove Custom</span>
                        </button>
                      ) : (
                        <span />
                      )}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsEditingLyrics(false)}
                          className="px-4 py-2 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-xs font-medium text-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingLyrics || !draftLyrics.trim()}
                          className="px-4 py-2 rounded-full bg-white text-[#000000] disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Save size={13} />
                          <span>{savingLyrics ? 'Saving...' : 'Save'}</span>
                        </button>
                      </div>
                    </div>
                  </form>
                ) : loadingLyrics ? (
                  <div className="space-y-5 py-4">
                    {Array.from({ length: 7 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-7 rounded-lg bg-white/[0.1] animate-pulse"
                        style={{ width: `${55 + (i % 3) * 15}%` }}
                      />
                    ))}
                  </div>
                ) : lyrics.synced.length > 0 ? (
                  <div className="lyrics-list pt-[34vh] pb-[44vh] space-y-4">
                    {/* Intro lead-in indicator before first sung line */}
                    {activeLineIndex === -1 && (
                      <div
                        aria-hidden="true"
                        className="flex items-center gap-1.5 px-3 pb-1"
                      >
                        <span
                          className="lyric-dot w-2 h-2 rounded-full"
                          style={{ backgroundColor: palette.accent }}
                        />
                        <span
                          className="lyric-dot lyric-dot-2 w-2 h-2 rounded-full"
                          style={{ backgroundColor: palette.accent }}
                        />
                        <span
                          className="lyric-dot lyric-dot-3 w-2 h-2 rounded-full"
                          style={{ backgroundColor: palette.accent }}
                        />
                      </div>
                    )}

                    {lyrics.synced.map((line, idx) => {
                      const isActive = idx === activeLineIndex;
                      const isPast = activeLineIndex > -1 && idx < activeLineIndex;
                      const distance = activeLineIndex > -1 ? Math.abs(idx - activeLineIndex) : idx + 1;

                      const dimOpacity =
                        distance === 1
                          ? isPast
                            ? 0.44
                            : 0.64
                          : distance === 2
                            ? isPast
                              ? 0.3
                              : 0.44
                            : 0.24;
                      const dimBlur =
                        isUserScrollingLyrics
                          ? 0
                          : distance <= 1
                            ? 0.3
                            : distance === 2
                              ? 0.85
                              : 1.4;
                      const dimScale = distance === 1 ? 0.985 : distance === 2 ? 0.97 : 0.95;

                      const nextLineTime =
                        idx + 1 < lyrics.synced.length ? lyrics.synced[idx + 1].time : line.time + 4.5;
                      const hasRealWordTimings = Boolean(line.words && line.words.length > 0);

                      return (
                        <button
                          key={`${line.time}_${idx}`}
                          ref={(el) => {
                            lyricLineRefs.current[idx] = el;
                            if (isActive) activeLineRef.current = el;
                          }}
                          type="button"
                          onClick={() => {
                            onSeek(line.time);
                            if (userScrollTimerRef.current !== null) {
                              window.clearTimeout(userScrollTimerRef.current);
                              userScrollTimerRef.current = null;
                            }
                            isUserScrollingRef.current = false;
                            setIsUserScrollingLyrics(false);
                            requestAnimationFrame(() => scrollLyricLineToFocus(idx, false));
                          }}
                          aria-current={isActive ? 'true' : undefined}
                          className={`lyric-line relative block w-full text-left font-display text-[22px] sm:text-[26px] font-bold leading-snug tracking-tight rounded-2xl px-3.5 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60 ${
                            isActive
                              ? 'lyric-line-active bg-white/[0.07]'
                              : 'lyric-line-dim hover:bg-white/[0.04]'
                          }`}
                          style={
                            isActive
                              ? {
                                  color: '#FFFFFF',
                                  opacity: 1,
                                  filter: 'blur(0px)',
                                  boxShadow: `0 8px 30px -14px ${palette.glow}`,
                                  textShadow: `0 0 24px ${palette.glow}`,
                                }
                              : {
                                  opacity: isUserScrollingLyrics ? Math.max(0.55, dimOpacity + 0.2) : dimOpacity,
                                  filter: `blur(${dimBlur}px)`,
                                  transform: `scale(${isUserScrollingLyrics ? 1 : dimScale})`,
                                  color: isPast ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.88)',
                                }
                          }
                        >
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="lyric-accent-bar absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-full"
                              style={{
                                background: `linear-gradient(to bottom, ${palette.accent}, #FFFFFF)`,
                                boxShadow: `0 0 12px ${palette.glow}`,
                              }}
                            />
                          )}
                          <span className="block">
                            {isActive && hasRealWordTimings && line.words
                              ? renderTimedKaraokeWords(
                                  line.words,
                                  adjustedLyricTime,
                                  nextLineTime,
                                  palette.glow,
                                  'rgba(255,255,255,0.45)'
                                )
                              : line.text}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : lyrics.plain ? (
                  <div className="space-y-4">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-white/45">
                      Plain lyrics · Not synced
                    </p>
                    <div className="whitespace-pre-line font-display text-lg sm:text-xl font-semibold tracking-tight text-white/88 leading-relaxed select-text">
                      {lyrics.plain}
                    </div>
                  </div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-white/[0.1] border border-white/[0.14] flex items-center justify-center text-white/80">
                      <Mic2 size={24} />
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-base font-semibold text-white">No lyrics found</p>
                      <p className="text-xs text-white/65 max-w-xs">
                        Paste plain or timestamped LRC lyrics to enable synced playback.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openLyricsEditor}
                      className="px-4 py-2.5 rounded-full bg-white text-[#000000] text-xs font-semibold flex items-center gap-2"
                    >
                      <Pencil size={13} />
                      <span>Add / Paste Lyrics</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Floating Resync Pill when user manually scrolls away */}
              {!isEditingLyrics && lyrics.synced.length > 0 && isUserScrollingLyrics && (
                <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center z-10">
                  <button
                    type="button"
                    onClick={handleResyncLyrics}
                    className="pointer-events-auto px-4 py-1.5 rounded-full bg-[#121212]/85 hover:bg-[#1E1E1E] border border-white/[0.18] backdrop-blur-xl text-xs font-semibold text-amber-200 shadow-[0_8px_24px_rgba(0,0,0,0.55)] flex items-center gap-1.5 transition-all active:scale-95"
                  >
                    <Mic2 size={12} />
                    <span>Resync Lyrics</span>
                  </button>
                </div>
              )}
            </div>

            {/* Mini playback dock & lyrics timing nudge inside Lyrics Sheet */}
            <div className="px-6 py-3.5 border-t border-white/[0.1] bg-black/35 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono-num text-[11px] text-white/70 shrink-0">
                  {formatTime(displayTime)} / {formatTime(effectiveDuration)}
                </span>
                {lyrics.synced.length > 0 && !isEditingLyrics && (
                  <div className="flex items-center gap-1 rounded-full bg-white/[0.08] border border-white/[0.12] px-1.5 py-0.5 text-[10px] text-white/85 shrink-0">
                    <button
                      type="button"
                      onClick={() => setLyricOffset((prev) => Number((prev - 0.5).toFixed(1)))}
                      aria-label="Delay lyrics by 0.5 seconds"
                      className="px-1.5 py-0.5 rounded-full hover:bg-white/[0.16] font-mono-num"
                    >
                      −0.5s
                    </button>
                    <button
                      type="button"
                      onClick={() => setLyricOffset(0)}
                      title="Reset lyric sync offset"
                      className={`px-1 font-mono-num ${lyricOffset !== 0 ? 'text-amber-300 font-semibold' : 'text-white/60'}`}
                    >
                      {lyricOffset > 0 ? `+${lyricOffset.toFixed(1)}s` : `${lyricOffset.toFixed(1)}s`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLyricOffset((prev) => Number((prev + 0.5).toFixed(1)))}
                      aria-label="Advance lyrics by 0.5 seconds"
                      className="px-1.5 py-0.5 rounded-full hover:bg-white/[0.16] font-mono-num"
                    >
                      +0.5s
                    </button>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Previous"
                  className="p-2 text-white/80 hover:text-white"
                >
                  <SkipBack size={18} fill="currentColor" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-10 h-10 rounded-full bg-white text-[#000000] flex items-center justify-center"
                >
                  {isPlaying ? (
                    <Pause size={17} fill="currentColor" />
                  ) : (
                    <Play size={17} fill="currentColor" className="ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next"
                  className="p-2 text-white/80 hover:text-white"
                >
                  <SkipForward size={18} fill="currentColor" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SLIDE-UP SHEET: UP NEXT QUEUE */}
        {activeSheet === 'queue' && (
          <div
            className="absolute inset-0 z-40 flex flex-col backdrop-blur-2xl"
            style={{
              backgroundColor: 'rgba(8, 8, 12, 0.9)',
              backgroundImage: `linear-gradient(180deg, ${palette.topTint} 0%, ${palette.darkBg} 100%)`,
            }}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.1]">
              <div>
                <h3 className="font-display text-base font-bold text-white">Up Next</h3>
                <p className="text-xs text-white/65 font-mono-num">{queue.length} in queue</p>
              </div>
              <div className="flex items-center gap-2">
                {upcomingCount > 0 && (
                  <button
                    type="button"
                    onClick={onClearUpcomingQueue}
                    className="px-3 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-xs font-medium text-white"
                  >
                    Clear Up Next
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveSheet('none')}
                  aria-label="Close queue"
                  className="w-9 h-9 rounded-full bg-white/[0.1] hover:bg-white/[0.2] text-white flex items-center justify-center"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-1.5">
              {queue.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-2">
                  <ListMusic size={26} className="text-white/50" />
                  <p className="text-sm font-medium text-white/80">Queue is empty</p>
                </div>
              ) : (
                queue.map((item, idx) => {
                  const isCurrent = idx === currentIndex;
                  return (
                    <div
                      key={`${item.track_id}_${idx}`}
                      className={`flex items-center gap-3 p-2.5 rounded-2xl transition-colors ${
                        isCurrent
                          ? 'bg-white/[0.14] border border-white/[0.18]'
                          : 'hover:bg-white/[0.08]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayQueueIndex(idx)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <ArtworkImage
                          src={item.artwork_url}
                          alt={item.title}
                          className="w-11 h-11 rounded-lg"
                          iconSize={16}
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-sm font-medium truncate"
                            style={{ color: isCurrent ? palette.accent : '#ffffff' }}
                          >
                            {item.title}
                          </div>
                          <div className="text-xs text-white/65 truncate">
                            {item.artist} ·{' '}
                            <span className="font-mono-num">{formatTime(item.duration)}</span>
                          </div>
                        </div>
                      </button>

                      {!isCurrent && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onMoveQueueItem(idx, idx - 1)}
                            aria-label="Move up"
                            className="p-1.5 rounded-md text-white/70 hover:text-white disabled:opacity-25"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === queue.length - 1}
                            onClick={() => onMoveQueueItem(idx, idx + 1)}
                            aria-label="Move down"
                            className="p-1.5 rounded-md text-white/70 hover:text-white disabled:opacity-25"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveQueueIndex(idx)}
                            aria-label={`Remove ${item.title}`}
                            className="p-1.5 rounded-md text-white/70 hover:text-rose-400"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* SLIDE-UP COMPACT SHEET: MORE OPTIONS OR DEVICE INFO */}
        {(activeSheet === 'more' || activeSheet === 'device') && (
          <div
            className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end"
            onClick={() => setActiveSheet('none')}
          >
            <div
              className="w-full rounded-t-3xl border-t border-white/[0.16] p-5 pb-7 space-y-3 shadow-2xl"
              style={{
                backgroundColor: palette.darkBg,
                backgroundImage: `linear-gradient(180deg, ${palette.midBg} 0%, ${palette.darkBg} 100%)`,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-white/[0.1]">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    {activeSheet === 'device' ? 'Playback & Audio Output' : track.title}
                  </div>
                  <div className="text-xs text-white/65 truncate">
                    {activeSheet === 'device'
                      ? isDownloaded
                        ? 'Playing offline cached audio from IndexedDB'
                        : 'Streaming full-length adaptive AAC audio'
                      : track.artist}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSheet('none')}
                  aria-label="Close options"
                  className="w-8 h-8 rounded-full bg-white/[0.1] text-white flex items-center justify-center"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveSheet('lyrics')}
                  className="p-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] text-left flex items-center gap-2.5 text-xs font-semibold text-white transition-colors"
                >
                  <Mic2 size={16} style={{ color: palette.accent }} />
                  <span>Full Lyrics</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSheet('queue')}
                  className="p-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] text-left flex items-center gap-2.5 text-xs font-semibold text-white transition-colors"
                >
                  <ListMusic size={16} style={{ color: palette.accent }} />
                  <span>Up Next ({queue.length})</span>
                </button>

                {onOpenEqualizer && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSheet('none');
                      onOpenEqualizer();
                    }}
                    className="p-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] text-left flex items-center gap-2.5 text-xs font-semibold text-white transition-colors"
                  >
                    <SlidersHorizontal
                      size={16}
                      style={{ color: equalizerEnabled ? palette.accent : '#ffffff' }}
                    />
                    <span>Equalizer{equalizerEnabled ? ' (On)' : ''}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (isDownloaded) {
                      onDeleteDownload();
                    } else if (!isDownloading) {
                      onDownloadTrack();
                    }
                    setActiveSheet('none');
                  }}
                  className="p-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] text-left flex items-center gap-2.5 text-xs font-semibold text-white transition-colors"
                >
                  {isDownloaded ? (
                    <CheckCircle2 size={16} className="text-emerald-400" />
                  ) : (
                    <Download size={16} style={{ color: palette.accent }} />
                  )}
                  <span>
                    {isDownloading
                      ? 'Saving Offline...'
                      : isDownloaded
                        ? 'Remove Offline Copy'
                        : 'Download Offline'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onToggleShuffle();
                  }}
                  className="p-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] text-left flex items-center gap-2.5 text-xs font-semibold text-white transition-colors"
                >
                  <Shuffle size={16} style={{ color: shuffle ? palette.accent : '#ffffff' }} />
                  <span>Shuffle: {shuffle ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={onCycleRepeat}
                  className="p-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] text-left flex items-center gap-2.5 text-xs font-semibold text-white transition-colors"
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 size={16} style={{ color: palette.accent }} />
                  ) : (
                    <Repeat
                      size={16}
                      style={{ color: repeatMode !== 'off' ? palette.accent : '#ffffff' }}
                    />
                  )}
                  <span>
                    Repeat:{' '}
                    {repeatMode === 'off' ? 'Off' : repeatMode === 'all' ? 'All' : 'One'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    cycleSkin();
                    setActiveSheet('none');
                  }}
                  className="p-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] text-left flex items-center gap-2.5 text-xs font-semibold text-white transition-colors"
                >
                  <Disc3 size={16} style={{ color: palette.accent }} />
                  <span>Switch Skin</span>
                </button>

                {availableCandidates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveSheet('match')}
                    className="col-span-2 p-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] text-left flex items-center justify-between gap-2.5 text-xs font-semibold text-white transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Speaker size={16} style={{ color: palette.accent }} />
                      <span>Switch Match ({availableCandidates.length})</span>
                    </span>
                    <span className="text-[11px] font-normal text-white/65">
                      {formatCandidateSourceLabel(activeCandidate, isDownloaded, isPreviewMode)}
                    </span>
                  </button>
                )}
              </div>

              {onSetSleepTimer && (
                <div className="pt-2 border-t border-white/[0.1] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-white/90">
                      <Clock size={14} style={{ color: palette.accent }} />
                      <span>Sleep Timer</span>
                    </span>
                    <span className="font-mono-num text-[11px] text-white/65">
                      {sleepAfterTrack
                        ? 'Stops after track'
                        : sleepRemainingSeconds && sleepRemainingSeconds > 0
                          ? `${Math.floor(sleepRemainingSeconds / 60)}:${String(sleepRemainingSeconds % 60).padStart(2, '0')} left`
                          : 'Off'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {([15, 30, 60] as const).map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          onSetSleepTimer(mins);
                          onShowToast?.(`Sleep timer set for ${mins} minutes.`);
                        }}
                        className="px-3 py-1.5 rounded-full bg-white/[0.09] hover:bg-white/[0.18] text-[11px] font-medium text-white transition-colors"
                      >
                        {mins}m
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        onSetSleepTimer('track');
                        onShowToast?.('Playback will stop after this track.');
                      }}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${
                        sleepAfterTrack
                          ? 'bg-amber-400/25 border border-amber-300/40 text-amber-200'
                          : 'bg-white/[0.09] hover:bg-white/[0.18] text-white'
                      }`}
                    >
                      End of track
                    </button>
                    {(sleepAfterTrack || (sleepRemainingSeconds && sleepRemainingSeconds > 0)) && (
                      <button
                        type="button"
                        onClick={() => {
                          onSetSleepTimer(null);
                          onShowToast?.('Sleep timer turned off.');
                        }}
                        className="px-3 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 text-[11px] font-medium text-rose-200 transition-colors"
                      >
                        Off
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SLIDE-UP SHEET: SWITCH STREAM MATCH */}
        {activeSheet === 'match' && (
          <div
            className="absolute inset-0 z-40 bg-black/65 backdrop-blur-sm flex items-end"
            onClick={() => setActiveSheet('none')}
          >
            <div
              className="w-full max-h-[75%] flex flex-col rounded-t-3xl border-t border-white/[0.16] p-5 pb-7 space-y-3 shadow-2xl"
              style={{
                backgroundColor: palette.darkBg,
                backgroundImage: `linear-gradient(180deg, ${palette.midBg} 0%, ${palette.darkBg} 100%)`,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-white/[0.1]">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white">Switch Stream Match</div>
                  <div className="text-xs text-white/65 truncate">
                    Pick another resolved source if this audio sounds wrong
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSheet('none')}
                  aria-label="Close match picker"
                  className="w-8 h-8 rounded-full bg-white/[0.1] text-white flex items-center justify-center shrink-0"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="overflow-y-auto space-y-2 pr-1">
                {availableCandidates.length === 0 ? (
                  <p className="text-xs text-white/65 py-4 text-center">
                    No alternate stream matches cached for this track.
                  </p>
                ) : (
                  availableCandidates.map((cand, idx) => {
                    const isSelected = idx === activeCandidateIndex;
                    const label = formatCandidateSourceLabel(cand, false, cand.isPreview);
                    return (
                      <button
                        key={`${cand.source}_${idx}_${cand.url.slice(-16)}`}
                        type="button"
                        onClick={() => {
                          onSwitchCandidate?.(idx);
                          setActiveSheet('none');
                          onShowToast?.(`Switched to ${label}`);
                        }}
                        className={`w-full text-left rounded-2xl p-3.5 border transition-colors space-y-1 ${
                          isSelected
                            ? 'bg-white/[0.14] border-amber-300/50'
                            : 'bg-white/[0.06] hover:bg-white/[0.11] border-white/[0.08]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {cand.title || track.title}
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-black/40 text-amber-200 border border-white/[0.1]">
                            {label}
                          </span>
                        </div>
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-white/65">
                          <span className="truncate">{cand.artist || track.artist}</span>
                          {cand.duration ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">{formatTime(cand.duration)}</span>
                            </>
                          ) : null}
                          {typeof cand.matchConfidence === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">{cand.matchConfidence}% match</span>
                            </>
                          )}
                          {cand.verified206 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-300">206 OK</span>
                            </>
                          )}
                          {cand.streamKind === 'hls_mp4' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>HLS</span>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {onPickFullStream && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSheet('none');
                    onPickFullStream();
                  }}
                  className="w-full py-2.5 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-xs font-semibold text-white transition-colors"
                >
                  Search YouTube Music Manually
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
