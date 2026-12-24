import { Clock, Search as SearchIcon, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  removeRecentSearch,
} from '../services/listeningHistory';
import { musicSource } from '../services/musicSource';
import type {
  Playlist,
  RecentSearchItem,
  SearchSourceFilter,
  Track,
} from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

type SearchSegment = 'youtube' | 'library' | 'addons';

interface SearchViewProps {
  currentTrackId?: string;
  isPlaying: boolean;
  likedSongs: Track[];
  downloads: Track[];
  getTracksForPlaylist: (playlistId: string) => Track[];
  isTrackLiked: (trackId: string) => boolean;
  isTrackDownloaded: (trackId: string) => boolean;
  isTrackDownloading: (trackId: string) => boolean;
  playlists: Playlist[];
  prefillSearch?: {
    query: string;
    sourceFilter: SearchSourceFilter;
    nonce: number;
  } | null;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (track: Track) => void;
  onDownloadTrack: (track: Track) => void;
  onDeleteDownload: (trackId: string) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenArtist?: (artistName: string, seedArtwork?: string) => void;
  onOpenAlbum?: (albumName: string, artistName?: string, seedArtwork?: string) => void;
  onShowToast?: (message: string, actionLabel?: string, onAction?: () => void) => void;
}

const SEGMENTS: Array<{ id: SearchSegment; label: string }> = [
  { id: 'youtube', label: 'Catalog' },
  { id: 'library', label: 'Library' },
  { id: 'addons', label: 'Addons' },
];

const SUGGESTED_QUERIES = [
  'OPM Hits',
  'Ben&Ben',
  'The Weeknd',
  'SZA',
  'Taylor Swift',
  'SB19',
  'Lola Amour',
  'Lo-Fi Beats',
];

function segmentToSource(segment: SearchSegment): SearchSourceFilter {
  if (segment === 'youtube') return 'all';
  if (segment === 'addons') return 'audius';
  return 'all';
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function SearchView({
  currentTrackId,
  isPlaying,
  likedSongs,
  downloads,
  getTracksForPlaylist,
  isTrackLiked,
  isTrackDownloaded,
  isTrackDownloading,
  playlists,
  prefillSearch,
  onPlayTrack,
  onToggleLike,
  onDownloadTrack,
  onDeleteDownload,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onOpenArtist,
  onOpenAlbum,
  onShowToast,
}: SearchViewProps) {
  const [query, setQuery] = useState(prefillSearch?.query || '');
  const [segment, setSegment] = useState<SearchSegment>(
    prefillSearch?.sourceFilter === 'audius' ? 'addons' : 'youtube'
  );
  const [useDirectYouTubeTab, setUseDirectYouTubeTab] = useState(
    prefillSearch?.sourceFilter === 'youtube'
  );
  const [results, setResults] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [isLive, setIsLive] = useState(true);
  const [recentSearches, setRecentSearches] = useState<RecentSearchItem[]>(() =>
    getRecentSearches()
  );

  useEffect(() => {
    if (!prefillSearch) return;
    setQuery(prefillSearch.query);
    if (prefillSearch.sourceFilter === 'audius') {
      setSegment('addons');
      setUseDirectYouTubeTab(false);
    } else {
      setSegment('youtube');
      setUseDirectYouTubeTab(prefillSearch.sourceFilter === 'youtube');
    }
  }, [prefillSearch]);

  const libraryPool = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of likedSongs) map.set(t.track_id, t);
    for (const t of downloads) {
      if (!map.has(t.track_id)) map.set(t.track_id, t);
    }
    for (const pl of playlists) {
      for (const t of getTracksForPlaylist(pl.id)) {
        if (!map.has(t.track_id)) map.set(t.track_id, t);
      }
    }
    return Array.from(map.values());
  }, [likedSongs, downloads, playlists, getTracksForPlaylist]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setIsSearching(false);
      return;
    }

    if (segment === 'library') {
      const normQuery = normalizeSearchText(trimmed);
      const matched = libraryPool.filter(
        (t) =>
          normalizeSearchText(t.title).includes(normQuery) ||
          normalizeSearchText(t.artist).includes(normQuery) ||
          normalizeSearchText(t.album || '').includes(normQuery) ||
          normalizeSearchText(t.genre || '').includes(normQuery)
      );
      setResults(matched);
      setIsLive(true);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    setSearchError(false);

    const timer = setTimeout(async () => {
      try {
        if (segment === 'addons') {
          const audiusRes = await musicSource.searchTracks(trimmed, 24, 'audius');
          if (cancelled) return;
          setResults(audiusRes.tracks);
          setIsLive(audiusRes.isLive);
          setSearchError(!audiusRes.isLive && audiusRes.tracks.length === 0);
          setIsSearching(false);
          return;
        }

        const activeSource: SearchSourceFilter = useDirectYouTubeTab
          ? 'youtube'
          : segmentToSource(segment);
        const { tracks, isLive: live } = await musicSource.searchTracks(trimmed, 30, activeSource);
        if (!cancelled) {
          setResults(tracks);
          setIsLive(live);
          setSearchError(!live && tracks.length === 0);
          setIsSearching(false);
        }
      } catch {
        if (!cancelled) {
          setResults([]);
          setIsLive(false);
          setSearchError(true);
          setIsSearching(false);
        }
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, segment, useDirectYouTubeTab, libraryPool, retryNonce]);

  const handlePlayResult = (track: Track, list: Track[]) => {
    setRecentSearches(
      addRecentSearch({
        query: query.trim() || track.title,
        title: track.title,
        subtitle: `${track.artist}`,
        artwork_url: track.artwork_url,
        track,
      })
    );
    onPlayTrack(track, list);
  };

  const handleSubmitQuery = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setRecentSearches(
      addRecentSearch({
        query: trimmed,
        title: trimmed,
        subtitle: 'Search query',
      })
    );
  };

  const handlePickRecent = (item: RecentSearchItem) => {
    if (item.track) {
      onPlayTrack({ ...item.track }, [item.track, ...results]);
      return;
    }
    setQuery(item.query);
  };

  return (
    <div className="px-4 sm:px-8 pt-5 pb-12 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Search
        </h1>
      </div>

      {/* Rounded Top Search Bar + Segmented Pill Tabs */}
      <div className="space-y-3.5">
        <form onSubmit={handleSubmitQuery} className="relative">
          <SearchIcon
            size={18}
            className="absolute left-4 top-1/2 -translate-y-1/2 text-[#9CA3AF] pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (useDirectYouTubeTab) setUseDirectYouTubeTab(false);
            }}
            placeholder="Artists, Songs, Lyrics and More"
            aria-label="Artists, Songs, Lyrics and More"
            className="w-full pl-11 pr-11 py-3.5 rounded-full bg-[#1A1A1A] border border-white/[0.08] text-sm sm:text-base text-white placeholder:text-[#9CA3AF] focus:outline-none focus:border-white/25 transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setUseDirectYouTubeTab(false);
              }}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[#9CA3AF] hover:text-white"
            >
              <X size={16} />
            </button>
          )}
        </form>

        {/* Segmented Pill Tabs: Catalog | Library | Addons + optional YouTube Direct chip */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Search source"
            className="inline-flex items-center p-1 rounded-full bg-[#121212] border border-white/[0.08]"
          >
            {SEGMENTS.map((item) => {
              const active = segment === item.id;
              return (
                <button
                  key={item.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => {
                    setSegment(item.id);
                    if (item.id !== 'youtube') setUseDirectYouTubeTab(false);
                  }}
                  className={`px-5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                    active
                      ? 'bg-white text-[#000000]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {segment === 'youtube' && useDirectYouTubeTab && (
            <button
              type="button"
              onClick={() => setUseDirectYouTubeTab(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400/15 border border-amber-300/35 text-amber-200 text-xs font-medium hover:bg-amber-400/25 transition-colors"
            >
              <span>YouTube Direct</span>
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Empty Query: Recent Searches + Quick Suggestions */}
      {!query.trim() ? (
        <div className="space-y-8 pt-1">
          {recentSearches.length > 0 && (
            <section aria-label="Recent Searches" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-white">
                  Recent Searches
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    const backup = [...recentSearches];
                    setRecentSearches(clearRecentSearches());
                    if (backup.length > 0 && onShowToast) {
                      onShowToast('Cleared recent searches.', 'Undo', () => {
                        const restored = [...backup].reverse();
                        let nextList: RecentSearchItem[] = [];
                        for (const item of restored) {
                          nextList = addRecentSearch({
                            query: item.query,
                            title: item.title,
                            subtitle: item.subtitle,
                            artwork_url: item.artwork_url,
                            track: item.track,
                          });
                        }
                        setRecentSearches(nextList);
                      });
                    }
                  }}
                  className="text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors"
                >
                  Clear
                </button>
              </div>

              <div className="rounded-3xl bg-[#121212] border border-white/[0.06] divide-y divide-white/[0.05] overflow-hidden">
                {recentSearches.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#181818] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handlePickRecent(item)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left focus-visible:outline-none"
                    >
                      {item.artwork_url ? (
                        <ArtworkImage
                          src={item.artwork_url}
                          alt={item.title}
                          className="w-11 h-11 rounded-xl"
                          iconSize={16}
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-[#1A1A1A] border border-white/[0.07] flex items-center justify-center text-[#9CA3AF] shrink-0">
                          <Clock size={16} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-white truncate">
                          {item.title}
                        </div>
                        <div className="text-xs text-[#9CA3AF] truncate mt-0.5">
                          {item.subtitle}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRecentSearches(removeRecentSearch(item.id))}
                      aria-label={`Remove ${item.title} from recent searches`}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-white">
              Browse Suggestions
            </h2>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_QUERIES.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    setQuery(tag);
                    setRecentSearches(
                      addRecentSearch({
                        query: tag,
                        title: tag,
                        subtitle: 'Search query',
                      })
                    );
                  }}
                  className="px-4 py-2 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.07] text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {tag}
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <section aria-label="Search Results" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-white">
              {isSearching
                ? 'Searching...'
                : `${results.length} ${results.length === 1 ? 'result' : 'results'} for "${query.trim()}"`}
            </h2>
            {!isLive && (
              <span className="text-xs text-[#9CA3AF]">Limited connectivity</span>
            )}
          </div>

          {isSearching ? (
            <div className="rounded-3xl bg-[#121212] border border-white/[0.06] p-3 space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-14 rounded-2xl bg-[#181818] animate-pulse" />
              ))}
            </div>
          ) : searchError ? (
            <div className="rounded-3xl bg-[#121212] border border-white/[0.06] p-10 text-center space-y-3">
              <p className="text-sm font-medium text-white">
                Could not reach search sources right now
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Check your connection or retry. You can also search saved songs in Library.
              </p>
              <div className="flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setRetryNonce((n) => n + 1)}
                  className="px-4 py-2 rounded-full bg-white text-black text-xs font-semibold hover:bg-zinc-200 transition-colors"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => setSegment('library')}
                  className="px-4 py-2 rounded-full bg-[#1A1A1A] border border-white/[0.08] text-white text-xs font-medium hover:bg-[#242424] transition-colors"
                >
                  Search Library
                </button>
              </div>
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-3xl bg-[#121212] border border-white/[0.06] p-10 text-center space-y-3">
              <p className="text-sm font-medium text-white">
                No matching tracks found for &quot;{query.trim()}&quot;
              </p>
              <p className="text-xs text-[#9CA3AF]">
                {segment === 'library'
                  ? 'Try switching to Catalog to search online.'
                  : 'Try another title or switch between Catalog and Addons.'}
              </p>
              {segment !== 'youtube' && (
                <button
                  type="button"
                  onClick={() => setSegment('youtube')}
                  className="px-4 py-2 rounded-full bg-white text-black text-xs font-semibold hover:bg-zinc-200 transition-colors"
                >
                  Search Catalog
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-3xl bg-[#121212] border border-white/[0.06] p-2">
              {results.map((track, idx) => (
                <TrackRow
                  key={track.track_id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrackId === track.track_id}
                  isPlaying={isPlaying}
                  isLiked={isTrackLiked(track.track_id)}
                  isDownloaded={isTrackDownloaded(track.track_id)}
                  isDownloading={isTrackDownloading(track.track_id)}
                  playlists={playlists}
                  onPlay={() => handlePlayResult(track, results)}
                  onToggleLike={() => onToggleLike(track)}
                  onDownload={() => onDownloadTrack(track)}
                  onDeleteDownload={() => onDeleteDownload(track.track_id)}
                  onAddToQueue={() => onAddToQueue(track)}
                  onPlayNext={onPlayNext ? () => onPlayNext(track) : undefined}
                  onAddToPlaylist={(plId) => onAddToPlaylist(plId, track)}
                  onOpenArtist={onOpenArtist}
                  onOpenAlbum={onOpenAlbum}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
