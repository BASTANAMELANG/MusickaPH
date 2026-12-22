import {
  Car,
  ChevronRight,
  CloudRain,
  Compass,
  Download,
  Dumbbell,
  Heart,
  Instagram,
  ListPlus,
  Moon,
  MoreVertical,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  User,
  Zap,
  Coffee,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DISCOVERY_GENRES, musicSource } from '../services/musicSource';
import type { ListeningStats, Playlist, Track } from '../types/music';
import { formatTime } from '../utils/format';
import { ArtworkImage } from './ArtworkImage';
import { DownloadButton } from './DownloadButton';
import { AndroidApkDownloadButton, PWAInstallButton } from './PWAInstallButton';

interface HomeViewProps {
  tracks: Track[];
  selectedGenre: string;
  onSelectGenre: (genre: string) => void;
  isLoading: boolean;
  isLiveSource: boolean;
  currentTrack: Track | null;
  currentTrackId?: string;
  isPlaying: boolean;
  listeningStats: ListeningStats;
  isTrackLiked: (trackId: string) => boolean;
  isTrackDownloaded: (trackId: string) => boolean;
  isTrackDownloading: (trackId: string) => boolean;
  playlists: Playlist[];
  onPlayTrack: (track: Track, list: Track[]) => void;
  onTogglePlay: () => void;
  onToggleLike: (track: Track) => void;
  onDownloadTrack: (track: Track) => void;
  onDeleteDownload: (trackId: string) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onOpenReplay?: () => void;
}

interface MoodOption {
  id: string;
  label: string;
  subtitle: string;
  query: string;
  icon: typeof Zap;
  gradient: string;
}

const MOOD_OPTIONS: MoodOption[] = [
  {
    id: 'energy',
    label: 'Energy',
    subtitle: 'Upbeat & bold',
    query: 'upbeat pop dance hits',
    icon: Zap,
    gradient: 'linear-gradient(135deg, #271C10 0%, #161412 100%)',
  },
  {
    id: 'relax',
    label: 'Relax',
    subtitle: 'Easy acoustic',
    query: 'chill acoustic indie',
    icon: Coffee,
    gradient: 'linear-gradient(135deg, #16211E 0%, #121414 100%)',
  },
  {
    id: 'blue',
    label: 'Feeling Blue',
    subtitle: 'Soft ballads',
    query: 'sad emotional ballad',
    icon: CloudRain,
    gradient: 'linear-gradient(135deg, #141B24 0%, #121214 100%)',
  },
  {
    id: 'opm',
    label: 'OPM Vibes',
    subtitle: 'Pinoy favorites',
    query: 'OPM Tagalog hits',
    icon: Music,
    gradient: 'linear-gradient(135deg, #251B14 0%, #141212 100%)',
  },
  {
    id: 'latenight',
    label: 'Late Night',
    subtitle: 'After hours R&B',
    query: 'late night rnb chill',
    icon: Moon,
    gradient: 'linear-gradient(135deg, #181722 0%, #121214 100%)',
  },
  {
    id: 'workout',
    label: 'Workout',
    subtitle: 'High tempo',
    query: 'workout hip hop hype',
    icon: Dumbbell,
    gradient: 'linear-gradient(135deg, #241914 0%, #131313 100%)',
  },
  {
    id: 'morning',
    label: 'Morning Glow',
    subtitle: 'Fresh start',
    query: 'feel good morning pop',
    icon: Sun,
    gradient: 'linear-gradient(135deg, #262112 0%, #141312 100%)',
  },
  {
    id: 'roadtrip',
    label: 'Roadtrip',
    subtitle: 'Open road anthems',
    query: 'indie rock singalong',
    icon: Car,
    gradient: 'linear-gradient(135deg, #181F1A 0%, #121312 100%)',
  },
];

interface SongMixCardMenuProps {
  track: Track;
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
  onAddToPlaylist: (playlistId: string) => void;
}

function SongMixCardMenu({
  track,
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
  onAddToPlaylist,
}: SongMixCardMenuProps) {
  const [open, setOpen] = useState(false);
  const [showPlaylists, setShowPlaylists] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setShowPlaylists(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        setShowPlaylists(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
          setShowPlaylists(false);
        }}
        aria-label={`More options for ${track.title}`}
        className="w-8 h-8 rounded-full flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
      >
        <MoreVertical size={15} />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-9 z-50 w-52 rounded-2xl bg-[#181818] border border-white/[0.1] shadow-[0_18px_40px_rgba(0,0,0,0.8)] py-1.5 text-xs text-white"
        >
          {showPlaylists ? (
            <>
              <button
                type="button"
                onClick={() => setShowPlaylists(false)}
                className="w-full px-3.5 py-2 text-left text-[#9CA3AF] hover:text-white border-b border-white/[0.06] font-medium"
              >
                ← Back
              </button>
              {playlists.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[#9CA3AF]">
                  No playlists yet. Create one in Library.
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto py-1">
                  {playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        onAddToPlaylist(pl.id);
                        setOpen(false);
                        setShowPlaylists(false);
                      }}
                      className="w-full px-3.5 py-2 text-left hover:bg-white/[0.08] truncate transition-colors"
                    >
                      {pl.name}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  onPlay();
                  setOpen(false);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-white/[0.08] flex items-center gap-2.5 transition-colors"
              >
                {isCurrent && isPlaying ? <Pause size={13} /> : <Play size={13} />}
                <span>{isCurrent && isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleLike();
                  setOpen(false);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-white/[0.08] flex items-center gap-2.5 transition-colors"
              >
                <Heart
                  size={13}
                  className={isLiked ? 'text-amber-300' : ''}
                  fill={isLiked ? 'currentColor' : 'none'}
                />
                <span>{isLiked ? 'Remove from Liked' : 'Like song'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onAddToQueue();
                  setOpen(false);
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-white/[0.08] flex items-center gap-2.5 transition-colors"
              >
                <ListPlus size={13} />
                <span>Add to queue</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPlaylists(true)}
                className="w-full px-3.5 py-2 text-left hover:bg-white/[0.08] flex items-center gap-2.5 transition-colors"
              >
                <Plus size={13} />
                <span>Add to playlist</span>
              </button>

              <div className="my-1 border-t border-white/[0.06]" />

              {isDownloaded ? (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteDownload();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-white/[0.08] text-amber-300 flex items-center gap-2.5 transition-colors"
                >
                  <Trash2 size={13} />
                  <span>Remove offline copy</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isDownloading}
                  onClick={() => {
                    onDownload();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-white/[0.08] disabled:opacity-50 flex items-center gap-2.5 transition-colors"
                >
                  <Download size={13} />
                  <span>{isDownloading ? 'Saving offline...' : 'Download offline'}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface CuratedShelfProps {
  title: string;
  subtitle: string;
  tracks: Track[];
  isLoading: boolean;
  currentTrackId?: string;
  isPlaying: boolean;
  onPlayTrack: (track: Track, list: Track[]) => void;
}

function CuratedShelf({
  title,
  subtitle,
  tracks,
  isLoading,
  currentTrackId,
  isPlaying,
  onPlayTrack,
}: CuratedShelfProps) {
  if (!isLoading && tracks.length === 0) return null;

  return (
    <section aria-label={title} className="space-y-3.5">
      <div>
        <h2 className="font-display text-lg font-bold tracking-tight text-white">
          {title}
        </h2>
        <p className="text-xs text-[#9CA3AF] mt-0.5">{subtitle}</p>
      </div>

      <div className="flex items-stretch gap-3.5 overflow-x-auto pb-2 no-scrollbar">
        {isLoading
          ? Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="w-36 sm:w-44 shrink-0 space-y-2.5 animate-pulse">
                <div className="aspect-square w-full rounded-2xl bg-[#141414] border border-white/[0.05]" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-4/5 rounded bg-[#181818]" />
                  <div className="h-3 w-1/2 rounded bg-[#141414]" />
                </div>
              </div>
            ))
          : tracks.map((track) => {
              const active = currentTrackId === track.track_id;
              return (
                <button
                  key={track.track_id}
                  type="button"
                  onClick={() => onPlayTrack(track, tracks)}
                  className="group w-36 sm:w-44 shrink-0 text-left space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-2xl"
                >
                  <div className="relative aspect-square w-full rounded-2xl overflow-hidden bg-[#141414] border border-white/[0.06]">
                    <ArtworkImage
                      src={track.artwork_url}
                      alt={`${track.title} cover`}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      iconSize={28}
                    />
                    <span
                      className={`absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-white text-black shadow-lg flex items-center justify-center transition-all duration-200 ${
                        active
                          ? 'opacity-100 translate-y-0'
                          : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
                      }`}
                    >
                      {active && isPlaying ? (
                        <Pause size={15} fill="currentColor" />
                      ) : (
                        <Play size={15} fill="currentColor" className="ml-0.5" />
                      )}
                    </span>
                  </div>
                  <div className="min-w-0 px-0.5">
                    <div
                      className={`text-[13px] font-semibold truncate ${
                        active ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className="text-xs text-[#9CA3AF] truncate mt-0.5">
                      {track.artist}
                    </div>
                  </div>
                </button>
              );
            })}
      </div>
    </section>
  );
}

export function HomeView({
  tracks,
  selectedGenre,
  onSelectGenre,
  isLoading,
  isLiveSource,
  currentTrack,
  currentTrackId,
  isPlaying,
  listeningStats,
  isTrackLiked,
  isTrackDownloaded,
  isTrackDownloading,
  playlists,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
  onDownloadTrack,
  onDeleteDownload,
  onAddToQueue,
  onAddToPlaylist,
  onRefresh,
  onOpenSettings,
  onOpenLibrary,
  onOpenReplay,
}: HomeViewProps) {
  const [showAllMoods, setShowAllMoods] = useState(false);
  const [selectedMoodId, setSelectedMoodId] = useState<string | null>(null);
  const [moodTracks, setMoodTracks] = useState<Track[]>([]);
  const [isLoadingMood, setIsLoadingMood] = useState(false);

  const [christmasTracks, setChristmasTracks] = useState<Track[]>([]);
  const [opmShelfTracks, setOpmShelfTracks] = useState<Track[]>([]);
  const [isLoadingShelves, setIsLoadingShelves] = useState(true);

  const exploreSectionRef = useRef<HTMLElement>(null);
  const moodRequestIdRef = useRef(0);

  // Fetch curated seasonal & OPM essentials shelves with stale-while-revalidate cache (15 min TTL)
  useEffect(() => {
    const CACHE_KEY = 'musicka_home_shelves_v1';
    const CACHE_TTL_MS = 15 * 60 * 1000;
    let active = true;
    let hasFreshCache = false;

    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          christmas?: Track[];
          opm?: Track[];
          fetchedAt?: number;
        };
        if (Array.isArray(parsed.christmas) && Array.isArray(parsed.opm)) {
          setChristmasTracks(parsed.christmas);
          setOpmShelfTracks(parsed.opm);
          setIsLoadingShelves(false);
          if (parsed.fetchedAt && Date.now() - parsed.fetchedAt < CACHE_TTL_MS) {
            hasFreshCache = true;
          }
        }
      }
    } catch {
      // Ignore corrupt cache and fetch fresh
    }

    if (hasFreshCache) {
      return () => {
        active = false;
      };
    }

    void Promise.all([
      musicSource.searchTracks('Christmas Hits', 12).then((r) => r.tracks).catch(() => [] as Track[]),
      musicSource.searchTracks('OPM Tagalog Essentials', 12).then((r) => r.tracks).catch(() => [] as Track[]),
    ]).then(([holiday, opm]) => {
      if (!active) return;
      if (holiday.length > 0) setChristmasTracks(holiday);
      if (opm.length > 0) setOpmShelfTracks(opm);
      setIsLoadingShelves(false);
      if (holiday.length > 0 || opm.length > 0) {
        try {
          localStorage.setItem(
            CACHE_KEY,
            JSON.stringify({ christmas: holiday, opm, fetchedAt: Date.now() })
          );
        } catch {
          // Ignore quota errors
        }
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const handleSelectMood = async (mood: MoodOption) => {
    if (selectedMoodId === mood.id) {
      setSelectedMoodId(null);
      setMoodTracks([]);
      return;
    }

    const reqId = ++moodRequestIdRef.current;
    setSelectedMoodId(mood.id);
    setMoodTracks([]);
    setIsLoadingMood(true);
    try {
      const { tracks: results } = await musicSource.searchTracks(mood.query, 12);
      if (reqId !== moodRequestIdRef.current) return;
      setMoodTracks(results);
    } catch {
      if (reqId !== moodRequestIdRef.current) return;
      setMoodTracks([]);
    } finally {
      if (reqId === moodRequestIdRef.current) {
        setIsLoadingMood(false);
      }
    }
  };

  const handleRadioQuickAction = () => {
    const pool = selectedMoodId && moodTracks.length > 0 ? moodTracks : tracks;
    if (pool.length === 0) return;
    const randomIdx = Math.floor(Math.random() * pool.length);
    onPlayTrack(pool[randomIdx], pool);
  };

  const resumeRecord = listeningStats.lastPlayed || listeningStats.topSong;
  const featuredTrack: Track | null =
    currentTrack ||
    (resumeRecord
      ? {
          ...resumeRecord.track,
        }
      : tracks[0] ?? null);

  const isResumeMode = Boolean(currentTrack || resumeRecord);
  const featuredIsActive = Boolean(featuredTrack && currentTrackId === featuredTrack.track_id);

  const visibleMoods = showAllMoods ? MOOD_OPTIONS : MOOD_OPTIONS.slice(0, 5);
  const activeMood = MOOD_OPTIONS.find((m) => m.id === selectedMoodId) || null;
  const mixTracks = activeMood ? moodTracks.slice(0, 10) : tracks.slice(0, 10);
  const mixLoading = activeMood ? isLoadingMood : isLoading;

  const handleFeaturedPrimaryAction = () => {
    if (!featuredTrack) return;
    if (featuredIsActive) {
      onTogglePlay();
      return;
    }
    const list = tracks.some((t) => t.track_id === featuredTrack.track_id)
      ? tracks
      : [featuredTrack, ...tracks];
    onPlayTrack(featuredTrack, list);
  };

  return (
    <div className="px-4 sm:px-8 pt-5 pb-12 max-w-6xl mx-auto space-y-7">
      {/* ReChord Aesthetic Dark Header: Monogram + Profile Icon */}
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#1A1A1A] border border-white/[0.1] flex items-center justify-center shrink-0">
            <span className="font-display text-sm font-bold tracking-tight text-white">M</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white truncate">
            Home
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-2">
            <PWAInstallButton compact />
            <AndroidApkDownloadButton compact />
          </div>
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh feed"
            aria-label="Refresh discovery feed"
            className="w-10 h-10 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Profile and settings"
            title="Profile & Settings"
            className="w-10 h-10 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-white flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <User size={16} />
          </button>
        </div>
      </header>

      {/* Mobile quick install row (web/non-APK sessions) */}
      <div className="flex sm:hidden flex-wrap items-center gap-2 empty:hidden">
        <PWAInstallButton compact />
        <AndroidApkDownloadButton compact />
      </div>

      {/* REPLAY '26 Pill Badge Row */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => (onOpenReplay ? onOpenReplay() : onOpenLibrary())}
          className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-gradient-to-r from-[#2A1F10] via-[#1C1C1C] to-[#1A1A1A] hover:from-[#362814] hover:to-[#242424] border border-amber-500/25 text-xs font-semibold tracking-wider text-amber-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/50"
        >
          <Sparkles size={13} className="text-amber-400" />
          <span>REPLAY &apos;26</span>
          {listeningStats.totalSecondsListened > 0 && (
            <>
              <span aria-hidden="true" className="text-amber-500/50">·</span>
              <span className="font-mono-num text-white/90 tracking-normal">
                {Math.max(1, Math.round(listeningStats.totalSecondsListened / 60))} min
              </span>
            </>
          )}
        </button>

        {!isLiveSource && (
          <span className="text-xs text-[#9CA3AF]">Offline mode</span>
        )}
      </div>

      {/* Large Horizontal Featured Card (Continue Listening / Top Pick) */}
      {isLoading && !featuredTrack ? (
        <div
          aria-label="Loading Featured Track"
          className="rounded-3xl bg-[#121212] border border-white/[0.07] p-5 sm:p-6 flex items-center gap-5 animate-pulse"
        >
          <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-2xl bg-[#1A1A1A] shrink-0" />
          <div className="flex-1 space-y-3">
            <div className="h-3 w-32 rounded bg-[#1A1A1A]" />
            <div className="h-7 w-2/3 rounded bg-[#1A1A1A]" />
            <div className="h-4 w-40 rounded bg-[#1A1A1A]" />
            <div className="h-9 w-28 rounded-full bg-[#1A1A1A] mt-2" />
          </div>
        </div>
      ) : featuredTrack ? (
        <section
          aria-label={isResumeMode ? 'Continue Listening' : 'Featured Release'}
          className="relative overflow-hidden rounded-3xl border border-white/[0.08] p-5 sm:p-6"
          style={{
            backgroundImage:
              'linear-gradient(135deg, #1E170F 0%, #141414 48%, #0F1216 100%)',
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-7">
            <ArtworkImage
              src={featuredTrack.artwork_url}
              alt={`${featuredTrack.title} cover`}
              className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl shadow-[0_16px_40px_rgba(0,0,0,0.65)] border border-white/[0.08]"
              iconSize={36}
            />

            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="text-xs font-medium text-amber-300/90">
                {isResumeMode ? 'Continue Listening' : 'Top Pick'}
                {resumeRecord &&
                  resumeRecord.track.track_id === featuredTrack.track_id &&
                  resumeRecord.playCount > 0 && (
                    <span className="text-[#9CA3AF] font-normal">
                      {' '}· <span className="font-mono-num">{resumeRecord.playCount}</span>{' '}
                      {resumeRecord.playCount === 1 ? 'play' : 'plays'}
                    </span>
                  )}
              </div>

              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance line-clamp-2">
                {featuredTrack.title}
              </h2>

              <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-sm text-[#9CA3AF]">
                <span className="text-white/90 font-medium">{featuredTrack.artist}</span>
                {featuredTrack.duration > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{formatTime(featuredTrack.duration)}</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleFeaturedPrimaryAction}
                  className="px-5 py-2 rounded-full bg-white hover:bg-zinc-200 text-[#000000] text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                >
                  {featuredIsActive && isPlaying ? (
                    <>
                      <Pause size={15} fill="currentColor" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play size={15} fill="currentColor" />
                      <span>{isResumeMode ? 'Resume' : 'Play'}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleLike(featuredTrack)}
                  aria-label={isTrackLiked(featuredTrack.track_id) ? 'Unlike track' : 'Like track'}
                  className={`w-10 h-10 rounded-full bg-[#1A1A1A] hover:bg-[#252525] border border-white/[0.08] flex items-center justify-center transition-colors shrink-0 ${
                    isTrackLiked(featuredTrack.track_id)
                      ? 'text-amber-400'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <Heart
                    size={16}
                    fill={isTrackLiked(featuredTrack.track_id) ? 'currentColor' : 'none'}
                  />
                </button>

                <DownloadButton
                  trackTitle={featuredTrack.title}
                  isDownloaded={isTrackDownloaded(featuredTrack.track_id)}
                  isDownloading={isTrackDownloading(featuredTrack.track_id)}
                  onDownload={() => onDownloadTrack(featuredTrack)}
                  onDelete={() => onDeleteDownload(featuredTrack.track_id)}
                  size="md"
                  alwaysVisible
                />
              </div>
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-3xl bg-[#121212] border border-white/[0.07] p-8 text-center space-y-3">
          <p className="text-sm font-medium text-white">
            Could not fetch live {selectedGenre} tracks right now
          </p>
          <p className="text-xs text-[#9CA3AF]">
            External discovery mirrors may be busy. Retry or switch to All genres.
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onRefresh}
              className="px-4 py-2 rounded-full bg-white text-black text-xs font-semibold transition-colors hover:bg-zinc-200"
            >
              Retry
            </button>
            {selectedGenre !== 'All' && (
              <button
                type="button"
                onClick={() => onSelectGenre('All')}
                className="px-4 py-2 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-white text-xs font-medium transition-colors"
              >
                All Genres
              </button>
            )}
          </div>
        </div>
      )}

      {/* Quick Actions: Explore & Radio Rows */}
      <section aria-label="Quick Actions" className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setSelectedMoodId(null);
            exploreSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="group flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#121212] hover:bg-[#181818] border border-white/[0.07] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <div className="w-10 h-10 rounded-full bg-[#1A1A1A] border border-white/[0.08] flex items-center justify-center text-white shrink-0">
            <Compass size={19} strokeWidth={2.2} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">Explore</div>
            <div className="text-xs text-[#9CA3AF] truncate">
              Genres, moods &amp; official singles
            </div>
          </div>
          <ChevronRight size={17} className="text-[#9CA3AF] group-hover:text-white shrink-0" />
        </button>

        <button
          type="button"
          onClick={handleRadioQuickAction}
          disabled={tracks.length === 0 && moodTracks.length === 0}
          className="group flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-[#121212] hover:bg-[#181818] disabled:opacity-45 border border-white/[0.07] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <div className="w-10 h-10 rounded-full bg-[#1A1A1A] border border-white/[0.08] flex items-center justify-center text-amber-300 shrink-0">
            <Radio size={19} strokeWidth={2.2} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">Radio</div>
            <div className="text-xs text-[#9CA3AF] truncate">
              Instant shuffle from {activeMood ? activeMood.label : selectedGenre}
            </div>
          </div>
          <ChevronRight size={17} className="text-[#9CA3AF] group-hover:text-white shrink-0" />
        </button>
      </section>

      {/* Find Your Mood Horizontal Card Strip with Show All Toggle */}
      <section aria-label="Find Your Mood" className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold tracking-tight text-white">
            Find Your Mood
          </h2>
          <button
            type="button"
            onClick={() => setShowAllMoods((prev) => !prev)}
            className="text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {showAllMoods ? 'Show less' : 'Show all'}
          </button>
        </div>

        <div
          className={
            showAllMoods
              ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5'
              : 'flex items-stretch gap-2.5 overflow-x-auto pb-1 no-scrollbar'
          }
        >
          {visibleMoods.map((mood) => {
            const Icon = mood.icon;
            const active = selectedMoodId === mood.id;
            return (
              <button
                key={mood.id}
                type="button"
                onClick={() => void handleSelectMood(mood)}
                style={{ backgroundImage: mood.gradient }}
                className={`group rounded-2xl border p-4 text-left flex flex-col justify-between gap-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                  showAllMoods ? 'min-h-[104px]' : 'w-[144px] sm:w-[162px] shrink-0 min-h-[106px]'
                } ${
                  active
                    ? 'border-amber-300/60 ring-1 ring-amber-300/30'
                    : 'border-white/[0.08] hover:border-white/[0.2]'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                    active
                      ? 'bg-white text-black border-white'
                      : 'bg-white/[0.08] text-white border-white/[0.08]'
                  }`}
                >
                  <Icon size={18} strokeWidth={2.4} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    {mood.label}
                  </div>
                  <div className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                    {mood.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Genre Pills + Compact 2-Column / Multi-Row Song Mixes Grid */}
      <section ref={exploreSectionRef} aria-label="Song mixes" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-white">
              {activeMood ? `${activeMood.label} mixes` : 'Song mixes'}
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              {activeMood
                ? `Official singles curated for ${activeMood.label.toLowerCase()}`
                : 'Handpicked official singles ready to play'}
            </p>
          </div>
          {activeMood && (
            <button
              type="button"
              onClick={() => {
                setSelectedMoodId(null);
                setMoodTracks([]);
              }}
              className="self-start sm:self-auto px-3 py-1 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors"
            >
              Reset mood
            </button>
          )}
        </div>

        {/* Genre Filter Pills */}
        {!activeMood && (
          <div
            role="tablist"
            aria-label="Filter mixes by genre"
            className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
          >
            {DISCOVERY_GENRES.map((genre) => {
              const active = selectedGenre === genre;
              return (
                <button
                  key={genre}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => onSelectGenre(genre)}
                  className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                    active
                      ? 'bg-white text-[#000000]'
                      : 'bg-[#1A1A1A] text-[#9CA3AF] hover:bg-[#242424] hover:text-white border border-white/[0.06]'
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        )}

        {/* Compact 2-Column / Multi-Row Mix Cards with 3-Dot Menu */}
        {mixLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-2xl bg-[#121212] border border-white/[0.06] p-2.5 animate-pulse"
              >
                <div className="w-14 h-14 rounded-xl bg-[#1A1A1A] shrink-0" />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="h-3.5 w-3/4 rounded bg-[#1A1A1A]" />
                  <div className="h-3 w-1/2 rounded bg-[#1A1A1A]" />
                </div>
              </div>
            ))}
          </div>
        ) : mixTracks.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {mixTracks.map((track) => {
              const active = currentTrackId === track.track_id;
              const playList = activeMood ? moodTracks : tracks;
              return (
                <div
                  key={track.track_id}
                  className={`group flex items-center gap-3 rounded-2xl border p-2.5 transition-colors ${
                    active
                      ? 'bg-[#1A1A1A] border-white/[0.14]'
                      : 'bg-[#121212] hover:bg-[#181818] border-white/[0.05]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, playList)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-xl"
                  >
                    <div className="relative shrink-0">
                      <ArtworkImage
                        src={track.artwork_url}
                        alt={`${track.title} cover`}
                        className="w-14 h-14 rounded-xl"
                        iconSize={20}
                      />
                      <span
                        className={`absolute inset-0 rounded-xl bg-black/55 flex items-center justify-center text-white transition-opacity ${
                          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {active && isPlaying ? (
                          <Pause size={17} fill="currentColor" />
                        ) : (
                          <Play size={17} fill="currentColor" className="ml-0.5" />
                        )}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-sm font-semibold truncate ${
                          active ? 'text-amber-300' : 'text-white'
                        }`}
                      >
                        {track.title}
                      </div>
                      <div className="text-xs text-[#9CA3AF] truncate mt-0.5">
                        {track.artist}
                      </div>
                    </div>
                  </button>

                  <SongMixCardMenu
                    track={track}
                    isCurrent={active}
                    isPlaying={isPlaying}
                    isLiked={isTrackLiked(track.track_id)}
                    isDownloaded={isTrackDownloaded(track.track_id)}
                    isDownloading={isTrackDownloading(track.track_id)}
                    playlists={playlists}
                    onPlay={() => onPlayTrack(track, playList)}
                    onToggleLike={() => onToggleLike(track)}
                    onDownload={() => onDownloadTrack(track)}
                    onDeleteDownload={() => onDeleteDownload(track.track_id)}
                    onAddToQueue={() => onAddToQueue(track)}
                    onAddToPlaylist={(plId) => onAddToPlaylist(plId, track)}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#121212] border border-white/[0.06] py-10 text-center text-xs text-[#9CA3AF]">
            No tracks loaded for this selection yet.
          </div>
        )}
      </section>

      {/* Seasonal & Curated Horizontal Shelves */}
      <CuratedShelf
        title="Christmas Hits"
        subtitle="Classic & modern holiday favorites"
        tracks={christmasTracks}
        isLoading={isLoadingShelves}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        onPlayTrack={onPlayTrack}
      />

      <CuratedShelf
        title="OPM Essentials"
        subtitle="Essential Original Pilipino Music singles"
        tracks={opmShelfTracks}
        isLoading={isLoadingShelves}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        onPlayTrack={onPlayTrack}
      />

      {/* Made For You — Daily Mixes from Listening History */}
      {(listeningStats.topGenres?.length || listeningStats.topArtists?.length) ? (
        <section aria-label="Made For You" className="space-y-3.5">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-white">
              Made For You
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Daily mixes shaped by your listening history
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ...(listeningStats.topGenres?.slice(0, 2).map((g, i) => ({
                id: `mix_genre_${g.genre}`,
                title: `${g.genre} Mix`,
                subtitle: `${g.playCount} plays`,
                query: `${g.genre} hits`,
                gradient:
                  i === 0
                    ? 'linear-gradient(135deg, #2B1F11 0%, #141414 100%)'
                    : 'linear-gradient(135deg, #162126 0%, #121212 100%)',
              })) || []),
              ...(listeningStats.topArtists?.slice(0, 2).map((a, i) => ({
                id: `mix_artist_${a.artist}`,
                title: `${a.artist} Radio`,
                subtitle: `${a.playCount} plays`,
                query: a.artist,
                gradient:
                  i === 0
                    ? 'linear-gradient(135deg, #1D1824 0%, #121212 100%)'
                    : 'linear-gradient(135deg, #182119 0%, #121212 100%)',
              })) || []),
            ]
              .slice(0, 4)
              .map((mix) => (
                <button
                  key={mix.id}
                  type="button"
                  style={{ backgroundImage: mix.gradient }}
                  onClick={() => {
                    void musicSource
                      .searchTracks(mix.query, 12)
                      .then(({ tracks: results }) => {
                        if (results.length > 0) onPlayTrack(results[0], results);
                      })
                      .catch(() => {});
                  }}
                  className="group rounded-2xl border border-white/[0.08] hover:border-amber-300/40 p-4 text-left flex flex-col justify-between gap-5 transition-colors"
                >
                  <div className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Play size={15} fill="currentColor" className="ml-0.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{mix.title}</div>
                    <div className="text-[11px] text-[#9CA3AF] mt-0.5">{mix.subtitle}</div>
                  </div>
                </button>
              ))}
          </div>
        </section>
      ) : null}

      {/* Subtle Social Footer */}
      <footer className="pt-4 border-t border-white/[0.06] flex items-center justify-center">
        <a
          href="https://www.instagram.com/musickaph/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Follow @musikaph on Instagram"
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#121212] hover:bg-[#1A1A1A] border border-white/[0.07] text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50"
        >
          <Instagram size={14} className="text-amber-300" />
          <span>@musikaph</span>
        </a>
      </footer>
    </div>
  );
}
