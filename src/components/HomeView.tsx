import {
  Car,
  ChevronRight,
  CloudRain,
  Coffee,
  Compass,
  Disc3,
  Download,
  Dumbbell,
  Heart,
  Instagram,
  LayoutGrid,
  ListPlus,
  Moon,
  MoreVertical,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Sun,
  Trash2,
  User,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import appIcon from '../../assets/icon.png';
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
  onOpenWidgets?: () => void;
  onOpenLibrary: () => void;
  onOpenReplay?: () => void;
}

interface MoodOption {
  id: string;
  label: string;
  tag: string;
  subtitle: string;
  query: string;
  icon: typeof Zap;
  surface: string;
}

const MOOD_OPTIONS: MoodOption[] = [
  {
    id: 'opm',
    label: 'OPM Vibes',
    tag: 'OPM',
    subtitle: 'Pinoy favorites',
    query: 'OPM Tagalog hits',
    icon: Music,
    surface: 'linear-gradient(145deg, #2C1C17 0%, #1F1A17 100%)',
  },
  {
    id: 'relax',
    label: 'Relax',
    tag: 'Acoustic',
    subtitle: 'Easy acoustic',
    query: 'chill acoustic indie',
    icon: Coffee,
    surface: 'linear-gradient(145deg, #25211A 0%, #1F1A17 100%)',
  },
  {
    id: 'energy',
    label: 'Energy',
    tag: 'Upbeat',
    subtitle: 'Upbeat & bold',
    query: 'upbeat pop dance hits',
    icon: Zap,
    surface: 'linear-gradient(145deg, #2B1E16 0%, #1F1A17 100%)',
  },
  {
    id: 'blue',
    label: 'Feeling Blue',
    tag: 'Ballad',
    subtitle: 'Soft ballads',
    query: 'sad emotional ballad',
    icon: CloudRain,
    surface: 'linear-gradient(145deg, #1E1C1D 0%, #1F1A17 100%)',
  },
  {
    id: 'latenight',
    label: 'Late Night',
    tag: 'R&B',
    subtitle: 'After hours R&B',
    query: 'late night rnb chill',
    icon: Moon,
    surface: 'linear-gradient(145deg, #221A1B 0%, #1F1A17 100%)',
  },
  {
    id: 'workout',
    label: 'Workout',
    tag: 'Hip-Hop',
    subtitle: 'High tempo',
    query: 'workout hip hop hype',
    icon: Dumbbell,
    surface: 'linear-gradient(145deg, #291B16 0%, #1F1A17 100%)',
  },
  {
    id: 'morning',
    label: 'Morning Glow',
    tag: 'Pop',
    subtitle: 'Fresh start',
    query: 'feel good morning pop',
    icon: Sun,
    surface: 'linear-gradient(145deg, #2A2218 0%, #1F1A17 100%)',
  },
  {
    id: 'roadtrip',
    label: 'Roadtrip',
    tag: 'Indie',
    subtitle: 'Open road anthems',
    query: 'indie rock singalong',
    icon: Car,
    surface: 'linear-gradient(145deg, #21201A 0%, #1F1A17 100%)',
  },
];

function getCompactOriginTag(track: Track, defaultTag?: string): string {
  const raw = (track.genre || '').trim();
  if (raw) {
    if (/opm|tagalog|pinoy|filipino|ppop|p-pop/i.test(raw)) return 'OPM';
    if (/indie|alt/i.test(raw)) return 'Indie';
    if (/acoustic|folk|singer/i.test(raw)) return 'Acoustic';
    if (/r&b|rnb|soul/i.test(raw)) return 'R&B';
    if (/hip[\s-]?hop|rap/i.test(raw)) return 'Hip-Hop';
    if (/holiday|christmas|xmas/i.test(raw)) return 'Holiday';
    if (/rock/i.test(raw)) return 'Rock';
    if (/pop/i.test(raw)) return 'Pop';
    return raw.split(/[\/,&]/)[0].trim().slice(0, 10);
  }
  const combined = `${track.title} ${track.artist}`.toLowerCase();
  if (defaultTag && defaultTag !== 'All') return defaultTag;
  if (/opm|tagalog|pinoy|harana|kundiman|bini|ben&ben|cup of joe|sb19|zack tabudlo|arthur nery/.test(combined)) {
    return 'OPM';
  }
  if (/acoustic|unplugged/.test(combined)) return 'Acoustic';
  if (/indie/.test(combined)) return 'Indie';
  return 'OPM';
}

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
        className="w-8 h-8 rounded-[6px] flex items-center justify-center text-[#B5A89B] hover:text-[#F5EFE6] hover:bg-[#332A24]/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
      >
        <MoreVertical size={15} />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-9 z-50 w-52 rounded-[6px] bg-[#1F1A17] border border-[#332A24] shadow-[0_18px_40px_rgba(0,0,0,0.75)] py-1.5 text-xs text-[#F5EFE6]"
        >
          {showPlaylists ? (
            <>
              <button
                type="button"
                onClick={() => setShowPlaylists(false)}
                className="w-full px-3.5 py-2 text-left text-[#B5A89B] hover:text-[#F5EFE6] border-b border-[#332A24] font-medium"
              >
                ← Back
              </button>
              {playlists.length === 0 ? (
                <div className="px-3.5 py-2.5 text-[#B5A89B]">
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
                      className="w-full px-3.5 py-2 text-left hover:bg-[#332A24]/60 truncate transition-colors"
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
                className="w-full px-3.5 py-2 text-left hover:bg-[#332A24]/60 flex items-center gap-2.5 transition-colors"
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
                className="w-full px-3.5 py-2 text-left hover:bg-[#332A24]/60 flex items-center gap-2.5 transition-colors"
              >
                <Heart
                  size={13}
                  className={isLiked ? 'text-[#E05A47]' : ''}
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
                className="w-full px-3.5 py-2 text-left hover:bg-[#332A24]/60 flex items-center gap-2.5 transition-colors"
              >
                <ListPlus size={13} />
                <span>Add to queue</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPlaylists(true)}
                className="w-full px-3.5 py-2 text-left hover:bg-[#332A24]/60 flex items-center gap-2.5 transition-colors"
              >
                <Plus size={13} />
                <span>Add to playlist</span>
              </button>

              <div className="my-1 border-t border-[#332A24]" />

              {isDownloaded ? (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteDownload();
                    setOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-[#332A24]/60 text-[#E05A47] flex items-center gap-2.5 transition-colors"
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
                  className="w-full px-3.5 py-2 text-left hover:bg-[#332A24]/60 disabled:opacity-50 flex items-center gap-2.5 transition-colors"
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
  originTag: string;
  tracks: Track[];
  isLoading: boolean;
  currentTrackId?: string;
  isPlaying: boolean;
  onPlayTrack: (track: Track, list: Track[]) => void;
}

function CuratedShelf({
  title,
  subtitle,
  originTag,
  tracks,
  isLoading,
  currentTrackId,
  isPlaying,
  onPlayTrack,
}: CuratedShelfProps) {
  if (!isLoading && tracks.length === 0) return null;

  return (
    <section aria-label={title} className="space-y-4">
      <div className="flex items-end justify-between gap-3 border-b border-[#332A24] pb-2.5">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-[#F5EFE6]">
            {title}
          </h2>
          <p className="text-xs text-[#B5A89B] mt-0.5">{subtitle}</p>
        </div>
        <span className="font-mono-num text-[10px] font-medium uppercase tracking-widest text-[#B5A89B] border border-[#332A24] bg-[#1F1A17] px-2 py-0.5 rounded-[4px] shrink-0">
          {originTag}
        </span>
      </div>

      <div className="flex items-stretch gap-3.5 overflow-x-auto pb-2 no-scrollbar">
        {isLoading
          ? Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="w-36 sm:w-44 shrink-0 space-y-2.5 animate-pulse">
                <div className="aspect-square w-full rounded-[6px] bg-[#1F1A17] border border-[#332A24]" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-4/5 rounded-[4px] bg-[#1F1A17]" />
                  <div className="h-3 w-1/2 rounded-[4px] bg-[#1F1A17]/70" />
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
                  className="group w-36 sm:w-44 shrink-0 text-left space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/70 rounded-[6px]"
                >
                  <div
                    className={`relative aspect-square w-full rounded-[6px] overflow-hidden bg-[#1F1A17] border transition-colors ${
                      active ? 'border-[#E05A47]' : 'border-[#332A24] group-hover:border-[#E05A47]/60'
                    }`}
                  >
                    <ArtworkImage
                      src={track.artwork_url}
                      alt={`${track.title} cover`}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      iconSize={28}
                    />
                    <span
                      className={`absolute bottom-2 right-2 w-8 h-8 rounded-[4px] bg-[#E05A47] text-[#14110F] shadow-lg flex items-center justify-center transition-all duration-200 ${
                        active
                          ? 'opacity-100 translate-y-0'
                          : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
                      }`}
                    >
                      {active && isPlaying ? (
                        <Pause size={14} fill="currentColor" />
                      ) : (
                        <Play size={14} fill="currentColor" className="ml-0.5" />
                      )}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div
                      className={`text-[13px] font-semibold truncate ${
                        active ? 'text-[#E05A47]' : 'text-[#F5EFE6]'
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className="text-xs text-[#B5A89B] truncate mt-0.5">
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
  onOpenWidgets,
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

  const activeQueueLabel = activeMood
    ? `${activeMood.label} Queue`
    : selectedGenre === 'All'
      ? 'OPM Queue'
      : `${selectedGenre} Queue`;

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
    <div className="px-4 sm:px-8 pt-6 pb-14 max-w-6xl mx-auto space-y-8">
      {/* Editorial Pinoy Header */}
      <header className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[6px] bg-[#1F1A17] border border-[#332A24] flex items-center justify-center overflow-hidden shrink-0">
              <img
                src={appIcon}
                alt="MusickaPH logo"
                className="w-full h-full object-contain scale-[1.28]"
              />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F5EFE6] leading-none truncate">
                MusickaPH
              </h1>
              <p className="text-[11px] uppercase tracking-[0.14em] text-[#B5A89B] mt-1">
                Pinoy Sound Archive
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-2">
              <PWAInstallButton compact />
              <AndroidApkDownloadButton compact />
            </div>
            {onOpenWidgets && (
              <button
                type="button"
                onClick={onOpenWidgets}
                title="Home Screen Widgets"
                aria-label="Open Home Screen Widgets"
                className="h-9 px-2.5 sm:px-3 rounded-[6px] bg-[#1F1A17] hover:bg-[#2A231F] border border-[#332A24] hover:border-[#E05A47]/50 text-[#F5EFE6] text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
              >
                <LayoutGrid size={14} className="text-[#E05A47]" />
                <span className="hidden sm:inline">Widgets</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              title="Refresh feed"
              aria-label="Refresh discovery feed"
              className="w-9 h-9 rounded-[6px] bg-[#1F1A17] hover:bg-[#2A231F] border border-[#332A24] text-[#B5A89B] hover:text-[#F5EFE6] flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Profile and settings"
              title="Profile & Settings"
              className="w-9 h-9 rounded-[6px] bg-[#1F1A17] hover:bg-[#2A231F] border border-[#332A24] text-[#F5EFE6] flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
            >
              <User size={15} />
            </button>
          </div>
        </div>

        {/* Mobile quick install row (web/non-APK sessions) */}
        <div className="flex sm:hidden flex-wrap items-center gap-2 empty:hidden">
          <PWAInstallButton compact />
          <AndroidApkDownloadButton compact />
        </div>

        {/* Compact Live Status Strip */}
        <div className="flex items-center justify-between gap-3 border-y border-[#332A24] py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Disc3
              size={14}
              className={`shrink-0 ${currentTrack && isPlaying ? 'text-[#E05A47]' : 'text-[#B5A89B]'}`}
            />
            {currentTrack ? (
              <span className="truncate text-[#F5EFE6] font-medium">
                <span className="text-[#E05A47] uppercase tracking-wider font-mono-num text-[10px] mr-2">
                  {isPlaying ? 'Playing' : 'Paused'}
                </span>
                {currentTrack.title}
                <span className="text-[#B5A89B] font-normal"> — {currentTrack.artist}</span>
              </span>
            ) : (
              <span className="truncate text-[#F5EFE6] font-medium">
                Naka-ready
                <span className="text-[#B5A89B] mx-1.5" aria-hidden="true">·</span>
                <span className="text-[#B5A89B] font-normal">{activeQueueLabel}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0 font-mono-num text-[11px] text-[#B5A89B]">
            {!isLiveSource && <span className="text-[#E05A47]">Offline</span>}
            {mixTracks.length > 0 && (
              <span>{mixTracks.length} tracks</span>
            )}
          </div>
        </div>
      </header>

      {/* Featured Editorial Hero Card */}
      {isLoading && !featuredTrack ? (
        <div
          aria-label="Loading Featured Track"
          className="rounded-[6px] bg-[#1F1A17] border border-[#332A24] p-5 sm:p-6 flex items-center gap-5 animate-pulse"
        >
          <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-[6px] bg-[#2A231F] shrink-0" />
          <div className="flex-1 space-y-3">
            <div className="h-3 w-28 rounded-[4px] bg-[#2A231F]" />
            <div className="h-8 w-2/3 rounded-[4px] bg-[#2A231F]" />
            <div className="h-4 w-44 rounded-[4px] bg-[#2A231F]" />
            <div className="h-9 w-28 rounded-[6px] bg-[#2A231F] mt-2" />
          </div>
        </div>
      ) : featuredTrack ? (
        <section
          aria-label={isResumeMode ? 'Continue Listening' : 'Featured Release'}
          className="relative overflow-hidden rounded-[6px] border border-[#332A24] p-5 sm:p-7"
          style={{
            backgroundImage: 'linear-gradient(125deg, #271E1A 0%, #1F1A17 58%, #1A1513 100%)',
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-7">
            <ArtworkImage
              src={featuredTrack.artwork_url}
              alt={`${featuredTrack.title} cover`}
              className="w-28 h-28 sm:w-40 sm:h-40 rounded-[6px] shadow-[0_14px_34px_rgba(0,0,0,0.55)] border border-[#332A24] shrink-0"
              iconSize={36}
            />

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex items-center flex-wrap gap-2 text-[11px]">
                <span className="font-mono-num uppercase tracking-widest font-semibold text-[#E05A47]">
                  {isResumeMode ? 'Continue Listening' : 'Featured Cut'}
                </span>
                <span aria-hidden="true" className="text-[#332A24]">|</span>
                <span className="font-mono-num uppercase tracking-wider text-[10px] text-[#F5EFE6] border border-[#332A24] bg-[#14110F] px-1.5 py-0.5 rounded-[4px]">
                  {getCompactOriginTag(featuredTrack, selectedGenre)}
                </span>
                {resumeRecord &&
                  resumeRecord.track.track_id === featuredTrack.track_id &&
                  resumeRecord.playCount > 0 && (
                    <span className="text-[#B5A89B] font-mono-num">
                      {resumeRecord.playCount} {resumeRecord.playCount === 1 ? 'play' : 'plays'}
                    </span>
                  )}
              </div>

              <h2 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-[#F5EFE6] leading-[1.08] text-balance line-clamp-2">
                {featuredTrack.title}
              </h2>

              <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-sm text-[#B5A89B]">
                <span className="text-[#F5EFE6] font-medium">{featuredTrack.artist}</span>
                {featuredTrack.duration > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{formatTime(featuredTrack.duration)}</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2.5 pt-1.5">
                <button
                  type="button"
                  onClick={handleFeaturedPrimaryAction}
                  className="px-5 py-2.5 rounded-[6px] bg-[#E05A47] hover:bg-[#EA6B58] text-[#14110F] text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5EFE6]/70"
                >
                  {featuredIsActive && isPlaying ? (
                    <>
                      <Pause size={15} fill="currentColor" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play size={15} fill="currentColor" />
                      <span>{isResumeMode ? 'Resume' : 'Play now'}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleLike(featuredTrack)}
                  aria-label={isTrackLiked(featuredTrack.track_id) ? 'Unlike track' : 'Like track'}
                  className={`w-10 h-10 rounded-[6px] bg-[#14110F] hover:bg-[#2A231F] border border-[#332A24] flex items-center justify-center transition-colors shrink-0 ${
                    isTrackLiked(featuredTrack.track_id)
                      ? 'text-[#E05A47] border-[#E05A47]/50'
                      : 'text-[#B5A89B] hover:text-[#F5EFE6]'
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
        <div className="rounded-[6px] bg-[#1F1A17] border border-[#332A24] p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-[#F5EFE6]">
            Could not fetch live {selectedGenre} tracks right now
          </p>
          <p className="text-xs text-[#B5A89B]">
            External discovery mirrors may be busy. Retry or switch to All genres.
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onRefresh}
              className="px-4 py-2 rounded-[6px] bg-[#E05A47] text-[#14110F] text-xs font-bold transition-colors hover:bg-[#EA6B58]"
            >
              Retry
            </button>
            {selectedGenre !== 'All' && (
              <button
                type="button"
                onClick={() => onSelectGenre('All')}
                className="px-4 py-2 rounded-[6px] bg-[#14110F] hover:bg-[#2A231F] border border-[#332A24] text-[#F5EFE6] text-xs font-medium transition-colors"
              >
                All Genres
              </button>
            )}
          </div>
        </div>
      )}

      {/* Quick Actions: Explore & Radio */}
      <section aria-label="Quick Actions" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            setSelectedMoodId(null);
            exploreSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="group flex items-center gap-3.5 px-4 py-3.5 rounded-[6px] bg-[#1F1A17] hover:bg-[#28211D] border border-[#332A24] hover:border-[#E05A47]/40 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
        >
          <div className="w-10 h-10 rounded-[6px] bg-[#14110F] border border-[#332A24] flex items-center justify-center text-[#F5EFE6] shrink-0">
            <Compass size={18} strokeWidth={2.1} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-display text-sm font-bold text-[#F5EFE6]">Explore</div>
            <div className="text-xs text-[#B5A89B] truncate">
              Genres, moods &amp; OPM singles
            </div>
          </div>
          <ChevronRight size={17} className="text-[#B5A89B] group-hover:text-[#F5EFE6] shrink-0" />
        </button>

        <button
          type="button"
          onClick={handleRadioQuickAction}
          disabled={tracks.length === 0 && moodTracks.length === 0}
          className="group flex items-center gap-3.5 px-4 py-3.5 rounded-[6px] bg-[#1F1A17] hover:bg-[#28211D] disabled:opacity-45 border border-[#332A24] hover:border-[#E05A47]/40 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
        >
          <div className="w-10 h-10 rounded-[6px] bg-[#14110F] border border-[#332A24] flex items-center justify-center text-[#E05A47] shrink-0">
            <Radio size={18} strokeWidth={2.1} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-display text-sm font-bold text-[#F5EFE6]">Radio</div>
            <div className="text-xs text-[#B5A89B] truncate">
              Instant shuffle from {activeMood ? activeMood.label : selectedGenre}
            </div>
          </div>
          <ChevronRight size={17} className="text-[#B5A89B] group-hover:text-[#F5EFE6] shrink-0" />
        </button>
      </section>

      {/* Find Your Mood Editorial Cards */}
      <section aria-label="Find Your Mood" className="space-y-3.5">
        <div className="flex items-end justify-between gap-3 border-b border-[#332A24] pb-2.5">
          <h2 className="font-display text-xl font-bold tracking-tight text-[#F5EFE6]">
            Find Your Mood
          </h2>
          <button
            type="button"
            onClick={() => setShowAllMoods((prev) => !prev)}
            className="text-xs font-medium text-[#B5A89B] hover:text-[#F5EFE6] transition-colors whitespace-nowrap shrink-0"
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
                style={{ backgroundImage: mood.surface }}
                className={`group rounded-[6px] border p-4 text-left flex flex-col justify-between gap-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/70 ${
                  showAllMoods ? 'min-h-[108px]' : 'w-[148px] sm:w-[168px] shrink-0 min-h-[110px]'
                } ${
                  active
                    ? 'border-[#E05A47]'
                    : 'border-[#332A24] hover:border-[#B5A89B]/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <div
                    className={`w-8 h-8 rounded-[4px] flex items-center justify-center border ${
                      active
                        ? 'bg-[#E05A47] text-[#14110F] border-[#E05A47]'
                        : 'bg-[#14110F] text-[#F5EFE6] border-[#332A24]'
                    }`}
                  >
                    <Icon size={16} strokeWidth={2.2} />
                  </div>
                  <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#B5A89B]">
                    {mood.tag}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-[#F5EFE6] truncate">
                    {mood.label}
                  </div>
                  <div className="text-[11px] text-[#B5A89B] truncate mt-0.5">
                    {mood.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Genre Tabs + Song Mixes Shelf */}
      <section ref={exploreSectionRef} aria-label="Song mixes" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 border-b border-[#332A24] pb-2.5">
          <div>
            <h2 className="font-display text-xl font-bold tracking-tight text-[#F5EFE6]">
              {activeMood ? `${activeMood.label} mixes` : 'Song mixes'}
            </h2>
            <p className="text-xs text-[#B5A89B] mt-0.5">
              {activeMood
                ? `Curated singles for ${activeMood.label.toLowerCase()}`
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
              className="self-start sm:self-auto px-3 py-1 rounded-[6px] bg-[#1F1A17] hover:bg-[#2A231F] border border-[#332A24] text-xs font-medium text-[#B5A89B] hover:text-[#F5EFE6] transition-colors"
            >
              Reset mood
            </button>
          )}
        </div>

        {/* Sharp Editorial Genre Filter Tabs */}
        {!activeMood && (
          <div
            role="tablist"
            aria-label="Filter mixes by genre"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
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
                  className={`px-3.5 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/70 ${
                    active
                      ? 'bg-[#F5EFE6] text-[#14110F] border-[#F5EFE6]'
                      : 'bg-[#1F1A17] text-[#B5A89B] hover:bg-[#2A231F] hover:text-[#F5EFE6] border-[#332A24]'
                  }`}
                >
                  {genre}
                </button>
              );
            })}
          </div>
        )}

        {/* Compact 2-Column Editorial Mix Rows */}
        {mixLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-[6px] bg-[#1F1A17] border border-[#332A24] p-2.5 animate-pulse"
              >
                <div className="w-14 h-14 rounded-[4px] bg-[#2A231F] shrink-0" />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="h-3.5 w-3/4 rounded-[4px] bg-[#2A231F]" />
                  <div className="h-3 w-1/2 rounded-[4px] bg-[#2A231F]/70" />
                </div>
              </div>
            ))}
          </div>
        ) : mixTracks.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {mixTracks.map((track) => {
              const active = currentTrackId === track.track_id;
              const playList = activeMood ? moodTracks : tracks;
              const tag = getCompactOriginTag(track, activeMood?.tag || selectedGenre);
              return (
                <div
                  key={track.track_id}
                  className={`group flex items-center gap-3 rounded-[6px] border p-2.5 transition-colors ${
                    active
                      ? 'bg-[#261E1A] border-[#E05A47]'
                      : 'bg-[#1F1A17] hover:bg-[#26201C] border-[#332A24]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, playList)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 rounded-[4px]"
                  >
                    <div className="relative shrink-0">
                      <ArtworkImage
                        src={track.artwork_url}
                        alt={`${track.title} cover`}
                        className="w-14 h-14 rounded-[4px] border border-[#332A24]"
                        iconSize={20}
                      />
                      <span
                        className={`absolute inset-0 rounded-[4px] bg-[#14110F]/65 flex items-center justify-center text-[#F5EFE6] transition-opacity ${
                          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {active && isPlaying ? (
                          <Pause size={17} fill="currentColor" className="text-[#E05A47]" />
                        ) : (
                          <Play size={17} fill="currentColor" className="ml-0.5 text-[#E05A47]" />
                        )}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-sm font-semibold truncate ${
                          active ? 'text-[#E05A47]' : 'text-[#F5EFE6]'
                        }`}
                      >
                        {track.title}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-[#B5A89B] mt-0.5 min-w-0">
                        <span className="truncate">{track.artist}</span>
                        <span aria-hidden="true" className="text-[#332A24]">·</span>
                        <span className="shrink-0 font-mono-num text-[10px] uppercase tracking-wider text-[#F5EFE6]/80">
                          {tag}
                        </span>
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
          <div className="rounded-[6px] bg-[#1F1A17] border border-[#332A24] py-10 text-center text-xs text-[#B5A89B]">
            No tracks loaded for this selection yet.
          </div>
        )}
      </section>

      {/* Curated Horizontal Editorial Shelves */}
      <CuratedShelf
        title="OPM Essentials"
        subtitle="Essential Original Pilipino Music singles"
        originTag="OPM"
        tracks={opmShelfTracks}
        isLoading={isLoadingShelves}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        onPlayTrack={onPlayTrack}
      />

      <CuratedShelf
        title="Christmas Hits"
        subtitle="Classic & modern holiday favorites"
        originTag="Holiday"
        tracks={christmasTracks}
        isLoading={isLoadingShelves}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        onPlayTrack={onPlayTrack}
      />

      {/* Made For You — Daily Mixes from Listening History */}
      {(listeningStats.topGenres?.length || listeningStats.topArtists?.length) ? (
        <section aria-label="Made For You" className="space-y-3.5">
          <div className="border-b border-[#332A24] pb-2.5">
            <h2 className="font-display text-xl font-bold tracking-tight text-[#F5EFE6]">
              Made For You
            </h2>
            <p className="text-xs text-[#B5A89B] mt-0.5">
              Daily mixes shaped by your listening history
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ...(listeningStats.topGenres?.slice(0, 2).map((g, i) => ({
                id: `mix_genre_${g.genre}`,
                title: `${g.genre} Mix`,
                subtitle: `${g.playCount} plays`,
                tag: g.genre,
                query: `${g.genre} hits`,
                surface:
                  i === 0
                    ? 'linear-gradient(145deg, #2C1D17 0%, #1F1A17 100%)'
                    : 'linear-gradient(145deg, #25211A 0%, #1F1A17 100%)',
              })) || []),
              ...(listeningStats.topArtists?.slice(0, 2).map((a, i) => ({
                id: `mix_artist_${a.artist}`,
                title: `${a.artist} Radio`,
                subtitle: `${a.playCount} plays`,
                tag: 'Artist',
                query: a.artist,
                surface:
                  i === 0
                    ? 'linear-gradient(145deg, #241C1B 0%, #1F1A17 100%)'
                    : 'linear-gradient(145deg, #211F19 0%, #1F1A17 100%)',
              })) || []),
            ]
              .slice(0, 4)
              .map((mix) => (
                <button
                  key={mix.id}
                  type="button"
                  style={{ backgroundImage: mix.surface }}
                  onClick={() => {
                    void musicSource
                      .searchTracks(mix.query, 12)
                      .then(({ tracks: results }) => {
                        if (results.length > 0) onPlayTrack(results[0], results);
                      })
                      .catch(() => {});
                  }}
                  className="group rounded-[6px] border border-[#332A24] hover:border-[#E05A47]/70 p-4 text-left flex flex-col justify-between gap-5 transition-colors"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="w-8 h-8 rounded-[4px] bg-[#E05A47] text-[#14110F] flex items-center justify-center">
                      <Play size={14} fill="currentColor" className="ml-0.5" />
                    </div>
                    <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#B5A89B]">
                      {mix.tag}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-[#F5EFE6] truncate">
                      {mix.title}
                    </div>
                    <div className="text-[11px] font-mono-num text-[#B5A89B] mt-0.5">
                      {mix.subtitle}
                    </div>
                  </div>
                </button>
              ))}
          </div>
        </section>
      ) : null}

      {/* Editorial Footer */}
      <footer className="pt-5 border-t border-[#332A24] flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] uppercase tracking-[0.12em] text-[#B5A89B]">
          MusickaPH · Crafted for Pinoy listeners
        </span>
        <a
          href="https://www.instagram.com/musickaph/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Follow @musickaph on Instagram"
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[6px] bg-[#1F1A17] hover:bg-[#2A231F] border border-[#332A24] text-xs font-medium text-[#B5A89B] hover:text-[#F5EFE6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
        >
          <Instagram size={13} className="text-[#E05A47]" />
          <span>@musickaph</span>
        </a>
      </footer>
    </div>
  );
}
