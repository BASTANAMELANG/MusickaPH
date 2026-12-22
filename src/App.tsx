import { X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlbumView } from './components/AlbumView';
import { ArtistView } from './components/ArtistView';
import { ConfirmDialog } from './components/ConfirmDialog';
import {
  CreatePlaylistModal,
  MobilePlaylistsSheet,
} from './components/CreatePlaylistModal';
import { DownloadsView } from './components/DownloadsView';
import { DownloadPage } from './components/DownloadPage';
import { EqualizerModal } from './components/EqualizerModal';
import { HomeView } from './components/HomeView';
import { ImportPlaylistModal } from './components/ImportPlaylistModal';
import { LibraryView } from './components/LibraryView';
import { MobileNav } from './components/MobileNav';
import { SocialAuthModal } from './components/SocialAuthModal';
import { NowPlayingView } from './components/NowPlayingView';
import { PlayerBar } from './components/PlayerBar';
import { PlaylistView } from './components/PlaylistView';
import { OfflineBanner } from './components/PWAInstallButton';
import { QueueDrawer } from './components/QueueDrawer';
import { ReplayView } from './components/ReplayView';
import { SearchView } from './components/SearchView';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Sidebar } from './components/Sidebar';
import { UpdateModal } from './components/UpdateModal';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useDownloads } from './hooks/useDownloads';
import { useLibrary } from './hooks/useLibrary';
import {
  type AppUpdateManifest,
  checkForAppUpdate,
  getInstalledAppVersion,
  getWebFallbackVersion,
  type InstalledAppVersion,
} from './services/appUpdate';
import {
  type AuthSession,
  clearAuthSession,
  getStoredAuthSession,
  handleGoogleOAuthCallback,
  hasOAuthCallbackParams,
} from './services/auth';
import {
  getListeningStats,
  recordListeningSeconds,
  recordTrackPlay,
} from './services/listeningHistory';
import { fetchTrackLyrics, musicSource } from './services/musicSource';
import { updateNativeWidgetState } from './services/nativeMedia';
import {
  type PlayerPreferences,
  readPlayerPreferences,
  writePlayerPreferences,
} from './services/playerPrefs';
import type {
  ListeningStats,
  LyricsData,
  NavSection,
  Playlist,
  SearchSourceFilter,
  Track,
} from './types/music';
// Capacitor native back-button, browser & platform checks
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

interface ToastState {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}

function isDownloadPageRoute(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  return path === '/download' || hash === 'download';
}

function parseHashRoute(): { nav: NavSection; replay: boolean } {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw || raw === 'home') return { nav: { type: 'home' }, replay: false };
  if (raw === 'replay') return { nav: { type: 'home' }, replay: true };
  if (raw === 'library') return { nav: { type: 'library' }, replay: false };
  if (raw === 'search') return { nav: { type: 'search' }, replay: false };
  if (raw === 'local' || raw === 'downloads') return { nav: { type: 'downloads' }, replay: false };
  if (raw === 'liked') return { nav: { type: 'liked' }, replay: false };
  if (raw.startsWith('playlist/')) {
    const id = decodeURIComponent(raw.slice('playlist/'.length));
    if (id) return { nav: { type: 'playlist', playlistId: id }, replay: false };
  }
  if (raw.startsWith('artist/')) {
    const artistName = decodeURIComponent(raw.slice('artist/'.length));
    if (artistName) return { nav: { type: 'artist', artistName }, replay: false };
  }
  if (raw.startsWith('album/')) {
    const rest = raw.slice('album/'.length);
    const [encAlbum, encArtist] = rest.split('/');
    const albumName = encAlbum ? decodeURIComponent(encAlbum) : '';
    const artistName = encArtist ? decodeURIComponent(encArtist) : undefined;
    if (albumName) return { nav: { type: 'album', albumName, artistName }, replay: false };
  }
  return { nav: { type: 'home' }, replay: false };
}

function toHashRoute(nav: NavSection, replay: boolean): string {
  if (replay) return '#/replay';
  if (nav.type === 'home') return '#/home';
  if (nav.type === 'library') return '#/library';
  if (nav.type === 'search') return '#/search';
  if (nav.type === 'downloads') return '#/local';
  if (nav.type === 'liked') return '#/liked';
  if (nav.type === 'artist') return `#/artist/${encodeURIComponent(nav.artistName)}`;
  if (nav.type === 'album') {
    const base = `#/album/${encodeURIComponent(nav.albumName)}`;
    return nav.artistName ? `${base}/${encodeURIComponent(nav.artistName)}` : base;
  }
  return `#/playlist/${encodeURIComponent(nav.playlistId)}`;
}

export default function App() {
  const initialRoute = useRef(parseHashRoute());
  const [downloadPageOpen, setDownloadPageOpen] = useState<boolean>(() => isDownloadPageRoute());
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => getStoredAuthSession());
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(() => !getStoredAuthSession());
  const [authCallbackError, setAuthCallbackError] = useState<string | null>(null);
  const [authCallbackStatus, setAuthCallbackStatus] = useState<string | null>(null);
  const [isAppActive, setIsAppActive] = useState<boolean>(true);
  const [activeNav, setActiveNav] = useState<NavSection>(initialRoute.current.nav);
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [discoveryTracks, setDiscoveryTracks] = useState<Track[]>([]);
  const [isLoadingDiscovery, setIsLoadingDiscovery] = useState(true);
  const [isLiveSource, setIsLiveSource] = useState(true);

  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [equalizerOpen, setEqualizerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('playback');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [replayOpen, setReplayOpen] = useState(initialRoute.current.replay);
  const [importPlaylistOpen, setImportPlaylistOpen] = useState(false);
  const [mobilePlaylistsOpen, setMobilePlaylistsOpen] = useState(false);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState<Playlist | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [searchPrefill, setSearchPrefill] = useState<{
    query: string;
    sourceFilter: SearchSourceFilter;
    nonce: number;
  } | null>(null);
  const [listeningStats, setListeningStats] = useState<ListeningStats>(() => getListeningStats());
  const [playerPrefs, setPlayerPrefs] = useState<PlayerPreferences>(() => readPlayerPreferences());
  const [installedVersion, setInstalledVersion] = useState<InstalledAppVersion>(() =>
    getWebFallbackVersion()
  );
  const [updateManifest, setUpdateManifest] = useState<AppUpdateManifest | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateStatusMessage, setUpdateStatusMessage] = useState<string | null>(null);
  const [updateStatusTone, setUpdateStatusTone] = useState<'neutral' | 'success' | 'error' | null>(
    null
  );
  const mainScrollRef = useRef<HTMLElement>(null);
  const homeScrollTopRef = useRef(0);

  const handleUpdatePrefs = useCallback((next: PlayerPreferences) => {
    setPlayerPrefs(writePlayerPreferences(next));
  }, []);

  const handleOpenSettings = useCallback((tab: SettingsTab = 'playback') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);

  const handleOpenWidgets = useCallback(() => {
    setSettingsInitialTab('widgets');
    setSettingsOpen(true);
  }, []);

  const handleCheckForUpdates = useCallback(async () => {
    setIsCheckingUpdate(true);
    setUpdateStatusMessage(null);
    setUpdateStatusTone(null);
    try {
      const result = await checkForAppUpdate();
      setInstalledVersion(result.current);

      if (result.status === 'update-available') {
        setUpdateManifest(result.manifest);
        setUpdateModalOpen(true);
        setUpdateStatusMessage(`Update v${result.manifest.versionName} is available.`);
        setUpdateStatusTone('neutral');
      } else if (result.status === 'up-to-date') {
        setUpdateStatusMessage(`You're up to date (v${result.current.versionName}).`);
        setUpdateStatusTone('success');
      } else {
        setUpdateStatusMessage(result.message);
        setUpdateStatusTone('error');
      }
    } finally {
      setIsCheckingUpdate(false);
    }
  }, []);

  const oauthCallbackStartedRef = useRef(false);

  // Handle Google OAuth redirect callbacks on web launch and native Capacitor deep links
  useEffect(() => {
    const processCallback = async (rawUrl?: string) => {
      if (!hasOAuthCallbackParams(rawUrl)) return;
      setAuthCallbackError(null);
      setAuthCallbackStatus('Verifying Google sign-in...');
      setAuthModalOpen(true);

      const result = await handleGoogleOAuthCallback(rawUrl);
      if (!result) return;

      if (Capacitor.isNativePlatform() && rawUrl) {
        void Browser.close().catch(() => {});
      }

      if (result.ok && result.session) {
        setAuthSession(result.session);
        setAuthCallbackError(null);
        setAuthCallbackStatus(null);
        setAuthModalOpen(false);
        setToast({
          message:
            result.message ||
            `Signed in as ${result.session.displayName || result.session.email || 'Google user'}.`,
        });
      } else {
        setAuthCallbackStatus(null);
        setAuthCallbackError(result.error || 'Google sign-in could not be completed.');
        setAuthModalOpen(true);
      }
    };

    if (!oauthCallbackStartedRef.current) {
      oauthCallbackStartedRef.current = true;
      void processCallback();
    }

    if (!Capacitor.isNativePlatform()) {
      return;
    }

    const listenerPromise = CapApp.addListener('appUrlOpen', ({ url }) => {
      if (url && hasOAuthCallbackParams(url)) {
        void processCallback(url);
      }
    });

    return () => {
      void listenerPromise.then((handle) => handle.remove());
    };
  }, []);

  // Non-blocking launch check for APK updates via remote version.json manifest (native Capacitor only)
  useEffect(() => {
    let cancelled = false;
    if (!Capacitor.isNativePlatform()) return;

    void getInstalledAppVersion().then((ver) => {
      if (!cancelled) setInstalledVersion(ver);
    });

    const timer = setTimeout(() => {
      void checkForAppUpdate().then((result) => {
        if (cancelled) return;
        setInstalledVersion(result.current);
        if (result.status === 'update-available') {
          setUpdateManifest(result.manifest);
          setUpdateModalOpen(true);
          setUpdateStatusMessage(`Update v${result.manifest.versionName} is available.`);
          setUpdateStatusTone('neutral');
        }
      });
    }, 900);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  const navHistoryRef = useRef<string[]>([
    toHashRoute(initialRoute.current.nav, initialRoute.current.replay),
  ]);

  const syncHash = useCallback((nav: NavSection, replay: boolean) => {
    const target = toHashRoute(nav, replay);
    if (window.location.hash !== target) {
      window.history.pushState(null, '', target);
      const stack = navHistoryRef.current;
      if (stack[stack.length - 1] !== target) {
        stack.push(target);
      }
    }
  }, []);

  const handleNavigate = useCallback(
    (next: NavSection) => {
      if (activeNav.type === 'home' && !replayOpen && mainScrollRef.current) {
        homeScrollTopRef.current = mainScrollRef.current.scrollTop;
      }
      setReplayOpen(false);
      setActiveNav(next);
      syncHash(next, false);
      requestAnimationFrame(() => {
        if (!mainScrollRef.current) return;
        mainScrollRef.current.scrollTop = next.type === 'home' ? homeScrollTopRef.current : 0;
      });
    },
    [activeNav.type, replayOpen, syncHash]
  );

  const handleOpenReplay = useCallback(() => {
    if (activeNav.type === 'home' && !replayOpen && mainScrollRef.current) {
      homeScrollTopRef.current = mainScrollRef.current.scrollTop;
    }
    setReplayOpen(true);
    syncHash(activeNav, true);
    requestAnimationFrame(() => {
      if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
    });
  }, [activeNav, replayOpen, syncHash]);

  const handleOpenArtist = useCallback(
    (artistName: string, seedArtwork?: string) => {
      const cleaned = artistName.trim();
      if (!cleaned) return;
      handleNavigate({ type: 'artist', artistName: cleaned, seedArtwork });
    },
    [handleNavigate]
  );

  const handleOpenAlbum = useCallback(
    (albumName: string, artistName?: string, seedArtwork?: string) => {
      const cleaned = albumName.trim();
      if (!cleaned) return;
      handleNavigate({ type: 'album', albumName: cleaned, artistName, seedArtwork });
    },
    [handleNavigate]
  );

  const handleGoBack = useCallback(() => {
    if (navHistoryRef.current.length > 1) {
      window.history.back();
    } else {
      handleNavigate({ type: 'home' });
    }
  }, [handleNavigate]);

  const handleOpenDownloadPage = useCallback(() => {
    setSettingsOpen(false);
    setDownloadPageOpen(true);
    if (window.location.pathname !== '/download') {
      window.history.pushState(null, '', '/download');
    }
  }, []);

  const handleCloseDownloadPage = useCallback(() => {
    setDownloadPageOpen(false);
    if (window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/download') {
      window.history.pushState(null, '', '/#/home');
    } else if (window.location.hash.replace(/^#\/?/, '').toLowerCase() === 'download') {
      window.history.pushState(null, '', '#/home');
    }
  }, []);

  // Listen to browser Back/Forward hash navigation (also triggered by swipe-back edge gestures)
  useEffect(() => {
    const onHashChange = () => {
      if (isDownloadPageRoute()) {
        setDownloadPageOpen(true);
        return;
      }
      setDownloadPageOpen(false);
      const parsed = parseHashRoute();
      const currentRoute = toHashRoute(parsed.nav, parsed.replay);
      const stack = navHistoryRef.current;
      const existingIdx = stack.lastIndexOf(currentRoute);
      if (existingIdx >= 0) {
        stack.splice(existingIdx + 1);
      } else {
        stack.push(currentRoute);
      }
      setActiveNav(parsed.nav);
      setReplayOpen(parsed.replay);
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('popstate', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('popstate', onHashChange);
    };
  }, []);

  // Keep latest back-button handler in a ref so the native listener is registered once
  const backButtonHandlerRef = useRef<() => void>(() => {});
  // Force-update: block Android back button completely when a required update modal is open
  backButtonHandlerRef.current = () => {
    if (updateModalOpen && (updateManifest?.forceUpdate || updateManifest?.mandatory)) {
      return;
    }
    if (downloadPageOpen) {
      handleCloseDownloadPage();
      return;
    }
    if (confirmState) {
      setConfirmState(null);
      return;
    }
    if (updateModalOpen) {
      return;
    }
    if (shortcutsOpen) {
      setShortcutsOpen(false);
      return;
    }
    if (equalizerOpen) {
      setEqualizerOpen(false);
      return;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    if (importPlaylistOpen) {
      setImportPlaylistOpen(false);
      return;
    }
    if (playlistModalOpen) {
      setPlaylistModalOpen(false);
      return;
    }
    if (mobilePlaylistsOpen) {
      setMobilePlaylistsOpen(false);
      return;
    }
    if (queueOpen) {
      setQueueOpen(false);
      return;
    }
    if (nowPlayingOpen) {
      setNowPlayingOpen(false);
      return;
    }

    if (navHistoryRef.current.length > 1) {
      window.history.back();
      return;
    }

    if (activeNav.type !== 'home' || replayOpen) {
      handleNavigate({ type: 'home' });
      return;
    }

    // Move app to background instead of exiting so audio stays alive
    void CapApp.minimizeApp();
  };

  // Capacitor native: hardware/Android back button & appStateChange background lag guard
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    let backHandle: { remove: () => Promise<void> } | null = null;
    let stateHandle: { remove: () => Promise<void> } | null = null;

    void CapApp.addListener('backButton', () => {
      backButtonHandlerRef.current();
    }).then((handle) => {
      if (cancelled) {
        void handle.remove();
      } else {
        backHandle = handle;
      }
    });

    void CapApp.addListener('appStateChange', ({ isActive }) => {
      setIsAppActive(isActive);
      document.documentElement.classList.toggle('app-backgrounded', !isActive);
    }).then((handle) => {
      if (cancelled) {
        void handle.remove();
      } else {
        stateHandle = handle;
      }
    });

    return () => {
      cancelled = true;
      document.documentElement.classList.remove('app-backgrounded');
      if (backHandle) void backHandle.remove();
      if (stateHandle) void stateHandle.remove();
    };
  }, []);

  const discoveryRequestIdRef = useRef(0);
  const lastTrackedTrackIdRef = useRef<string | null>(null);

  const showToast = useCallback((message: string, actionLabel?: string, onAction?: () => void) => {
    setToast({ message, actionLabel, onAction });
  }, []);

  const handlePickStreamInYouTubeMusic = useCallback((track: Track) => {
    setNowPlayingOpen(false);
    setQueueOpen(false);
    setToast(null);
    setSearchPrefill({
      query: `${track.title} ${track.artist}`.trim(),
      sourceFilter: 'youtube',
      nonce: Date.now(),
    });
    setActiveNav({ type: 'search' });
  }, []);

  const library = useLibrary();
  const downloads = useDownloads(playerPrefs.storageCapMb);

  const handleQueueEnded = useCallback(async (lastTrack: Track): Promise<Track[]> => {
    const query = `${lastTrack.genre || lastTrack.artist || 'Pop'} hits`.trim();
    try {
      const { tracks } = await musicSource.searchTracks(query, 12);
      if (tracks.length > 0) {
        showToast(`Radio: continuing with tracks like "${lastTrack.title}"`);
      }
      return tracks;
    } catch {
      return [];
    }
  }, [showToast]);

  const player = useAudioPlayer({
    isTrackDownloaded: downloads.isTrackDownloaded,
    offlineMode: playerPrefs.offlineMode,
    crossfadeSeconds: playerPrefs.crossfadeSeconds,
    equalizerEnabled: playerPrefs.equalizerEnabled,
    equalizerBands: playerPrefs.equalizerBands,
    onPreviewFallback: (track, reason) =>
      showToast(
        `30s preview for "${track.title}" — ${reason || 'no full-length stream available'}.`,
        'Pick Stream',
        () => handlePickStreamInYouTubeMusic(track)
      ),
    onQueueEnded: handleQueueEnded,
    onSleepTimerEnded: () => showToast('Sleep timer ended — playback paused.'),
  });

  // Global keyboard shortcuts (Space play/pause, ArrowLeft/Right seek ±10s, M mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space') {
        if (!player.currentTrack) return;
        e.preventDefault();
        player.togglePlay();
      } else if (e.code === 'ArrowRight') {
        if (!player.currentTrack) return;
        e.preventDefault();
        player.seekTo(player.currentTime + 10);
      } else if (e.code === 'ArrowLeft') {
        if (!player.currentTrack) return;
        e.preventDefault();
        player.seekTo(Math.max(0, player.currentTime - 10));
      } else if (e.key.toLowerCase() === 'm') {
        if (!player.currentTrack) return;
        e.preventDefault();
        player.toggleMute();
      } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [player]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.actionLabel ? 6000 : 3400);
    return () => clearTimeout(timer);
  }, [toast]);

  // Track play counts whenever the active track changes
  useEffect(() => {
    const track = player.currentTrack;
    if (!track || track.track_id === lastTrackedTrackIdRef.current) return;
    lastTrackedTrackIdRef.current = track.track_id;
    setListeningStats(recordTrackPlay(track));
  }, [player.currentTrack]);

  // Accumulate active listening seconds in 10-second batches (paused when backgrounded)
  useEffect(() => {
    const activeTrack = player.currentTrack;
    if (!isAppActive || !player.isPlaying || player.isBuffering || !activeTrack) return;
    const interval = setInterval(() => {
      const updated = recordListeningSeconds(activeTrack, 10);
      if (updated) {
        setListeningStats(updated);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [isAppActive, player.isPlaying, player.isBuffering, player.currentTrack]);

  // Native Android home screen widget state & lyrics sync (SharedPreferences bridge)
  const widgetLyricsRef = useRef<{ trackId: string; data: LyricsData } | null>(null);
  const lastWidgetSyncKeyRef = useRef<string>('');
  const activeWidgetTrack = player.currentTrack;

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    if (!activeWidgetTrack) {
      widgetLyricsRef.current = null;
      return;
    }
    const trackId = activeWidgetTrack.track_id;
    if (widgetLyricsRef.current?.trackId === trackId) return;

    let cancelled = false;
    widgetLyricsRef.current = { trackId, data: { synced: [], plain: null, source: 'none' } };

    void fetchTrackLyrics(activeWidgetTrack)
      .then((data) => {
        if (cancelled) return;
        widgetLyricsRef.current = { trackId, data };
        // Force immediate push with newly loaded lyrics
        lastWidgetSyncKeyRef.current = '';
        const synced = data.synced;
        let lyricsPrev = '';
        let lyricsCurrent = '';
        let lyricsNext = '';
        let lyricsMode: 'synced' | 'plain' | 'none' = 'none';

        if (synced.length > 0) {
          lyricsMode = 'synced';
          let activeIdx = 0;
          for (let i = 0; i < synced.length; i++) {
            if (synced[i].time <= player.currentTime + 0.15) activeIdx = i;
            else break;
          }
          lyricsPrev = activeIdx > 0 ? synced[activeIdx - 1].text : '';
          lyricsCurrent = synced[activeIdx]?.text || '';
          lyricsNext = synced[activeIdx + 1]?.text || '';
        } else if (data.plain) {
          const lines = data.plain
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length > 0) {
            lyricsMode = 'plain';
            lyricsPrev = '';
            lyricsCurrent = lines[0];
            lyricsNext = lines[1] || '';
          }
        }

        void updateNativeWidgetState({
          trackId,
          title: activeWidgetTrack.title,
          artist: activeWidgetTrack.artist,
          artworkUrl: activeWidgetTrack.artwork_url || '',
          duration: player.duration || activeWidgetTrack.duration || 0,
          position: player.currentTime,
          isPlaying: player.isPlaying,
          lyricsPrev,
          lyricsCurrent,
          lyricsNext,
          lyricsMode,
        });
      })
      .catch(() => {
        // Keep widget functional with playback metadata even if lyrics lookup fails
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWidgetTrack?.track_id]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    if (!activeWidgetTrack) return;

    const trackId = activeWidgetTrack.track_id;
    const lyricsEntry =
      widgetLyricsRef.current?.trackId === trackId ? widgetLyricsRef.current.data : null;

    let lyricsPrev = '';
    let lyricsCurrent = '';
    let lyricsNext = '';
    let lyricsMode: 'synced' | 'plain' | 'none' = 'none';
    let lineBucket = -1;

    if (lyricsEntry && lyricsEntry.synced.length > 0) {
      lyricsMode = 'synced';
      let activeIdx = 0;
      for (let i = 0; i < lyricsEntry.synced.length; i++) {
        if (lyricsEntry.synced[i].time <= player.currentTime + 0.15) activeIdx = i;
        else break;
      }
      lineBucket = activeIdx;
      lyricsPrev = activeIdx > 0 ? lyricsEntry.synced[activeIdx - 1].text : '';
      lyricsCurrent = lyricsEntry.synced[activeIdx]?.text || '';
      lyricsNext = lyricsEntry.synced[activeIdx + 1]?.text || '';
    } else if (lyricsEntry?.plain) {
      const lines = lyricsEntry.plain
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length > 0) {
        lyricsMode = 'plain';
        lyricsCurrent = lines[0];
        lyricsNext = lines[1] || '';
        lineBucket = 0;
      }
    }

    // Throttle bridge calls: push on track/play-state/lyric-line change or every 2s of progress
    const secBucket = Math.floor(player.currentTime / 2);
    const syncKey = `${trackId}|${player.isPlaying ? 1 : 0}|${lyricsMode}|${lineBucket}|${secBucket}`;
    if (syncKey === lastWidgetSyncKeyRef.current) return;
    lastWidgetSyncKeyRef.current = syncKey;

    void updateNativeWidgetState({
      trackId,
      title: activeWidgetTrack.title,
      artist: activeWidgetTrack.artist,
      artworkUrl: activeWidgetTrack.artwork_url || '',
      duration: player.duration || activeWidgetTrack.duration || 0,
      position: player.currentTime,
      isPlaying: player.isPlaying,
      lyricsPrev,
      lyricsCurrent,
      lyricsNext,
      lyricsMode,
    });
  }, [activeWidgetTrack, player.currentTime, player.duration, player.isPlaying]);

  const loadDiscovery = useCallback(async (genre: string) => {
    const requestId = ++discoveryRequestIdRef.current;
    setDiscoveryTracks([]);
    setIsLoadingDiscovery(true);
    try {
      const { tracks, isLive } = await musicSource.getTrendingTracks(genre, 24);
      if (requestId !== discoveryRequestIdRef.current) return;
      setDiscoveryTracks(tracks);
      setIsLiveSource(isLive);
    } finally {
      if (requestId === discoveryRequestIdRef.current) {
        setIsLoadingDiscovery(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDiscovery(selectedGenre);
  }, [selectedGenre, loadDiscovery]);

  const handleDownloadTrack = useCallback(
    async (track: Track) => {
      const result = await downloads.downloadTrack(track, false);
      if (result.ok) {
        showToast(`Saved "${track.title}" for offline playback`);
      } else if (result.error) {
        showToast(result.error);
      }
    },
    [downloads, showToast]
  );

  const handleDeleteDownload = useCallback(
    async (trackId: string, trackTitle?: string) => {
      await downloads.deleteDownload(trackId);
      showToast(
        trackTitle ? `Removed "${trackTitle}" from offline downloads` : 'Removed offline download'
      );
    },
    [downloads, showToast]
  );

  const handleDownloadPlaylist = useCallback(
    async (tracks: Track[]) => {
      const { downloadedCount, failedCount, firstError } =
        await downloads.downloadPlaylistTracks(tracks);
      if (failedCount > 0 && downloadedCount === 0) {
        showToast(firstError || 'Could not download playlist tracks.');
      } else if (failedCount > 0) {
        showToast(`Saved ${downloadedCount} tracks offline (${failedCount} skipped due to CORS).`);
      } else if (downloadedCount > 0) {
        showToast(`Saved ${downloadedCount} ${downloadedCount === 1 ? 'track' : 'tracks'} offline.`);
      }
    },
    [downloads, showToast]
  );

  const handleRemovePlaylistDownloads = useCallback(
    async (tracks: Track[]) => {
      for (const t of tracks) {
        if (downloads.isTrackDownloaded(t.track_id)) {
          await downloads.deleteDownload(t.track_id);
        }
      }
      showToast('Removed offline downloads for this list.');
    },
    [downloads, showToast]
  );

  const handleClearAllDownloads = useCallback(() => {
    if (downloads.downloads.length === 0) return;
    setConfirmState({
      title: 'Clear all Local Music?',
      description: `This removes all ${downloads.downloads.length} saved offline tracks from this device. Your playlists and liked songs stay intact.`,
      confirmLabel: 'Clear All',
      onConfirm: () => {
        setConfirmState(null);
        void downloads.clearAllDownloads().then(() => {
          showToast('Cleared all Local Music tracks.');
        });
      },
    });
  }, [downloads, showToast]);

  const handleAddToQueue = (track: Track) => {
    player.addToQueue(track);
    showToast(`Added "${track.title}" to queue`);
  };

  const handlePlayNext = (track: Track) => {
    player.playNext(track);
    showToast(`Playing "${track.title}" next`);
  };

  const handleAddToPlaylist = async (playlistId: string, track: Track) => {
    const targetPl = library.playlists.find((p) => p.id === playlistId);
    const existing = library.getTracksForPlaylist(playlistId);
    if (existing.some((t) => t.track_id === track.track_id)) {
      showToast(`"${track.title}" is already in ${targetPl?.name || 'playlist'}`);
      return;
    }
    await library.addTrackToPlaylist(playlistId, track);
    showToast(`Added "${track.title}" to ${targetPl?.name || 'playlist'}`);
  };

  const handleDeletePlaylist = (playlist: Playlist) => {
    setConfirmState({
      title: `Delete "${playlist.name}"?`,
      description: 'This permanently removes this playlist from your library. Offline tracks stay in Local Music.',
      confirmLabel: 'Delete Playlist',
      onConfirm: () => {
        setConfirmState(null);
        void library.deletePlaylist(playlist.id).then(() => {
          if (activeNav.type === 'playlist' && activeNav.playlistId === playlist.id) {
            handleNavigate({ type: 'library' });
          }
          showToast(`Deleted playlist "${playlist.name}"`);
        });
      },
    });
  };

  const activePlaylist =
    activeNav.type === 'playlist'
      ? library.playlists.find((pl) => pl.id === activeNav.playlistId)
      : undefined;

  const activePlaylistTracks: Track[] =
    activeNav.type === 'playlist' ? library.getTracksForPlaylist(activeNav.playlistId) : [];

  if (downloadPageOpen) {
    return <DownloadPage onBackToApp={handleCloseDownloadPage} />;
  }

  return (
    <div
      className="h-screen w-full flex flex-col bg-[#14110F] text-[#F5EFE6] overflow-hidden"
      style={{
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      {/* Main Workspace Area: Left Sidebar + Scrollable Content Viewport */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <Sidebar
          activeNav={activeNav}
          onNavigate={handleNavigate}
          playlists={library.playlists}
          likedCount={library.likedSongs.length}
          downloadsCount={downloads.downloads.length}
          supabaseEnabled={library.supabaseConfig.enabled}
          onOpenCreatePlaylist={() => {
            setEditingPlaylist(null);
            setPlaylistModalOpen(true);
          }}
          onOpenRenamePlaylist={(pl) => {
            setEditingPlaylist(pl);
            setPlaylistModalOpen(true);
          }}
          onDeletePlaylist={handleDeletePlaylist}
          onOpenSettings={() => handleOpenSettings('playback')}
        />

        <main
          ref={mainScrollRef}
          className="flex-1 min-w-0 overflow-y-auto bg-[#14110F]"
          style={{
            paddingTop: 'env(safe-area-inset-top, 0px)',
            paddingBottom: player.currentTrack
              ? 'calc(136px + env(safe-area-inset-bottom, 0px))'
              : 'calc(92px + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {/* Keep HomeView mounted so mood selection, shelves, and scroll position survive tab switches */}
          <div className={activeNav.type === 'home' && !replayOpen ? 'block' : 'hidden'}>
            <HomeView
              tracks={discoveryTracks}
              selectedGenre={selectedGenre}
              onSelectGenre={setSelectedGenre}
              isLoading={isLoadingDiscovery}
              isLiveSource={isLiveSource}
              currentTrack={player.currentTrack}
              currentTrackId={player.currentTrack?.track_id}
              isPlaying={player.isPlaying}
              listeningStats={listeningStats}
              isTrackLiked={library.isTrackLiked}
              isTrackDownloaded={downloads.isTrackDownloaded}
              isTrackDownloading={downloads.isTrackDownloading}
              playlists={library.playlists}
              onPlayTrack={(track, list) => player.playTrack(track, list)}
              onTogglePlay={player.togglePlay}
              onToggleLike={(track) => void library.toggleLike(track)}
              onDownloadTrack={(track) => void handleDownloadTrack(track)}
              onDeleteDownload={(trackId) => void handleDeleteDownload(trackId)}
              onAddToQueue={handleAddToQueue}
              onAddToPlaylist={(plId, track) => void handleAddToPlaylist(plId, track)}
              onRefresh={() => void loadDiscovery(selectedGenre)}
              onOpenSettings={() => handleOpenSettings('playback')}
              onOpenWidgets={handleOpenWidgets}
              onOpenLibrary={() => handleNavigate({ type: 'library' })}
              onOpenReplay={handleOpenReplay}
            />
          </div>

          {replayOpen ? (
            <ReplayView
              stats={listeningStats}
              onBack={() => handleNavigate({ type: 'home' })}
              onPlayTrack={(track, list) => player.playTrack(track, list || [track])}
            />
          ) : (
            <>
              {activeNav.type === 'library' && (
                <LibraryView
                  listeningStats={listeningStats}
                  likedSongs={library.likedSongs}
                  downloadsCount={downloads.downloads.length}
                  downloadsBytes={downloads.totalBytes}
                  playlists={library.playlists}
                  getTracksForPlaylist={library.getTracksForPlaylist}
                  onNavigate={handleNavigate}
                  onPlayTrack={(track, list) => player.playTrack(track, list)}
                  onOpenCreatePlaylist={() => {
                    setEditingPlaylist(null);
                    setPlaylistModalOpen(true);
                  }}
                  onOpenImportPlaylist={() => setImportPlaylistOpen(true)}
                  onOpenSettings={() => handleOpenSettings('playback')}
                />
              )}

              {activeNav.type === 'search' && (
                <SearchView
                  currentTrackId={player.currentTrack?.track_id}
                  isPlaying={player.isPlaying}
                  likedSongs={library.likedSongs}
                  downloads={downloads.downloads}
                  getTracksForPlaylist={library.getTracksForPlaylist}
                  isTrackLiked={library.isTrackLiked}
                  isTrackDownloaded={downloads.isTrackDownloaded}
                  isTrackDownloading={downloads.isTrackDownloading}
                  playlists={library.playlists}
                  prefillSearch={searchPrefill}
                  onPlayTrack={(track, list) => player.playTrack(track, list)}
                  onToggleLike={(track) => void library.toggleLike(track)}
                  onDownloadTrack={(track) => void handleDownloadTrack(track)}
                  onDeleteDownload={(trackId) => void handleDeleteDownload(trackId)}
                  onAddToQueue={handleAddToQueue}
                  onPlayNext={handlePlayNext}
                  onAddToPlaylist={(plId, track) => void handleAddToPlaylist(plId, track)}
                  onOpenArtist={handleOpenArtist}
                  onOpenAlbum={handleOpenAlbum}
                  onShowToast={showToast}
                />
              )}

              {activeNav.type === 'liked' && (
                <PlaylistView
                  mode="liked"
                  tracks={library.likedSongs}
                  currentTrackId={player.currentTrack?.track_id}
                  isPlaying={player.isPlaying}
                  isTrackLiked={library.isTrackLiked}
                  isTrackDownloaded={downloads.isTrackDownloaded}
                  isTrackDownloading={downloads.isTrackDownloading}
                  playlists={library.playlists}
                  onBack={() => handleNavigate({ type: 'library' })}
                  onPlayAll={(shuffle) => player.playQueue(library.likedSongs, 0, shuffle)}
                  onPlayTrack={(track, list) => player.playTrack(track, list)}
                  onToggleLike={(track) => void library.toggleLike(track)}
                  onDownloadTrack={(track) => void handleDownloadTrack(track)}
                  onDeleteDownload={(trackId) => void handleDeleteDownload(trackId)}
                  onDownloadPlaylist={(tracks) => void handleDownloadPlaylist(tracks)}
                  onRemovePlaylistDownloads={(tracks) => void handleRemovePlaylistDownloads(tracks)}
                  onAddToQueue={handleAddToQueue}
                  onPlayNext={handlePlayNext}
                  onAddToPlaylist={(plId, track) => void handleAddToPlaylist(plId, track)}
                  onOpenArtist={handleOpenArtist}
                  onOpenAlbum={handleOpenAlbum}
                />
              )}

              {activeNav.type === 'downloads' && (
                <DownloadsView
                  downloads={downloads.downloads}
                  totalBytes={downloads.totalBytes}
                  currentTrackId={player.currentTrack?.track_id}
                  isPlaying={player.isPlaying}
                  onBack={() => handleNavigate({ type: 'library' })}
                  onPlayAll={(shuffle) => player.playQueue(downloads.downloads, 0, shuffle)}
                  onPlayTrack={(track, list) => player.playTrack(track, list)}
                  onDeleteDownload={(trackId) => void handleDeleteDownload(trackId)}
                  onPlayNext={handlePlayNext}
                  onClearAll={handleClearAllDownloads}
                />
              )}

              {activeNav.type === 'playlist' && activePlaylist && (
                <PlaylistView
                  mode="playlist"
                  playlist={activePlaylist}
                  tracks={activePlaylistTracks}
                  currentTrackId={player.currentTrack?.track_id}
                  isPlaying={player.isPlaying}
                  isTrackLiked={library.isTrackLiked}
                  isTrackDownloaded={downloads.isTrackDownloaded}
                  isTrackDownloading={downloads.isTrackDownloading}
                  playlists={library.playlists}
                  onBack={() => handleNavigate({ type: 'library' })}
                  onPlayAll={(shuffle) => player.playQueue(activePlaylistTracks, 0, shuffle)}
                  onPlayTrack={(track, list) => player.playTrack(track, list)}
                  onToggleLike={(track) => void library.toggleLike(track)}
                  onDownloadTrack={(track) => void handleDownloadTrack(track)}
                  onDeleteDownload={(trackId) => void handleDeleteDownload(trackId)}
                  onDownloadPlaylist={(tracks) => void handleDownloadPlaylist(tracks)}
                  onRemovePlaylistDownloads={(tracks) => void handleRemovePlaylistDownloads(tracks)}
                  onAddToQueue={handleAddToQueue}
                  onPlayNext={handlePlayNext}
                  onAddToPlaylist={(plId, track) => void handleAddToPlaylist(plId, track)}
                  onRemoveFromPlaylist={(trackId) =>
                    void library.removeTrackFromPlaylist(activePlaylist.id, trackId)
                  }
                  onReorderTracks={(fromIdx, toIdx) =>
                    void library.reorderPlaylistTracks(activePlaylist.id, fromIdx, toIdx)
                  }
                  onOpenArtist={handleOpenArtist}
                  onOpenAlbum={handleOpenAlbum}
                  onRenamePlaylist={() => {
                    setEditingPlaylist(activePlaylist);
                    setPlaylistModalOpen(true);
                  }}
                  onDeletePlaylist={() => handleDeletePlaylist(activePlaylist)}
                />
              )}

              {activeNav.type === 'artist' && (
                <ArtistView
                  artistName={activeNav.artistName}
                  seedArtwork={activeNav.seedArtwork}
                  currentTrackId={player.currentTrack?.track_id}
                  isPlaying={player.isPlaying}
                  isTrackLiked={library.isTrackLiked}
                  isTrackDownloaded={downloads.isTrackDownloaded}
                  isTrackDownloading={downloads.isTrackDownloading}
                  playlists={library.playlists}
                  onBack={handleGoBack}
                  onPlayAll={(tracks, shuffle) => player.playQueue(tracks, 0, shuffle)}
                  onPlayTrack={(track, list) => player.playTrack(track, list)}
                  onToggleLike={(track) => void library.toggleLike(track)}
                  onDownloadTrack={(track) => void handleDownloadTrack(track)}
                  onDeleteDownload={(trackId) => void handleDeleteDownload(trackId)}
                  onAddToQueue={handleAddToQueue}
                  onPlayNext={handlePlayNext}
                  onAddToPlaylist={(plId, track) => void handleAddToPlaylist(plId, track)}
                  onOpenAlbum={handleOpenAlbum}
                />
              )}

              {activeNav.type === 'album' && (
                <AlbumView
                  albumName={activeNav.albumName}
                  artistName={activeNav.artistName}
                  seedArtwork={activeNav.seedArtwork}
                  currentTrackId={player.currentTrack?.track_id}
                  isPlaying={player.isPlaying}
                  isTrackLiked={library.isTrackLiked}
                  isTrackDownloaded={downloads.isTrackDownloaded}
                  isTrackDownloading={downloads.isTrackDownloading}
                  playlists={library.playlists}
                  onBack={handleGoBack}
                  onPlayAll={(tracks, shuffle) => player.playQueue(tracks, 0, shuffle)}
                  onPlayTrack={(track, list) => player.playTrack(track, list)}
                  onToggleLike={(track) => void library.toggleLike(track)}
                  onDownloadTrack={(track) => void handleDownloadTrack(track)}
                  onDeleteDownload={(trackId) => void handleDeleteDownload(trackId)}
                  onDownloadAlbum={(tracks) => void handleDownloadPlaylist(tracks)}
                  onRemoveAlbumDownloads={(tracks) => void handleRemovePlaylistDownloads(tracks)}
                  onAddToQueue={handleAddToQueue}
                  onPlayNext={handlePlayNext}
                  onAddToPlaylist={(plId, track) => void handleAddToPlaylist(plId, track)}
                  onOpenArtist={handleOpenArtist}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Persistent Player Bar (Desktop Footer + Mobile Mini-Player) */}
      <PlayerBar
        currentTrack={player.currentTrack}
        isPlaying={player.isPlaying}
        isBuffering={player.isBuffering}
        isPreviewMode={player.isPreviewMode}
        currentTime={player.currentTime}
        duration={player.duration}
        volume={player.volume}
        isMuted={player.isMuted}
        shuffle={player.shuffle}
        repeatMode={player.repeatMode}
        isLiked={player.currentTrack ? library.isTrackLiked(player.currentTrack.track_id) : false}
        isDownloaded={
          player.currentTrack ? downloads.isTrackDownloaded(player.currentTrack.track_id) : false
        }
        isDownloading={
          player.currentTrack ? downloads.isTrackDownloading(player.currentTrack.track_id) : false
        }
        queueCount={player.queue.length}
        nowPlayingOpen={nowPlayingOpen}
        queueOpen={queueOpen}
        onTogglePlay={player.togglePlay}
        onPrev={player.prevTrack}
        onNext={player.nextTrack}
        onSeek={player.seekTo}
        onVolumeChange={player.setVolume}
        onToggleMute={player.toggleMute}
        onToggleShuffle={player.toggleShuffle}
        onCycleRepeat={player.cycleRepeat}
        onToggleLike={() => player.currentTrack && void library.toggleLike(player.currentTrack)}
        onDownloadTrack={() => player.currentTrack && void handleDownloadTrack(player.currentTrack)}
        onDeleteDownload={() =>
          player.currentTrack &&
          void handleDeleteDownload(player.currentTrack.track_id, player.currentTrack.title)
        }
        onToggleNowPlaying={() => {
          if (player.currentTrack) {
            setNowPlayingOpen((prev) => !prev);
          }
        }}
        onToggleQueue={() => setQueueOpen((prev) => !prev)}
        equalizerEnabled={playerPrefs.equalizerEnabled}
        onOpenEqualizer={() => setEqualizerOpen(true)}
        onOpenWidgets={handleOpenWidgets}
        onOpenArtist={handleOpenArtist}
        onPickFullStream={() =>
          player.currentTrack && handlePickStreamInYouTubeMusic(player.currentTrack)
        }
      />

      {/* Mobile Bottom Tab Navigation */}
      <MobileNav
        activeNav={activeNav}
        onNavigate={handleNavigate}
        onOpenPlaylistsSheet={() => setMobilePlaylistsOpen(true)}
      />

      {/* Now Playing & Synchronized Lyrics Overlay */}
      {nowPlayingOpen && player.currentTrack && (
        <NowPlayingView
          track={player.currentTrack}
          queue={player.queue}
          currentIndex={player.currentIndex}
          isPlaying={player.isPlaying}
          isBuffering={player.isBuffering}
          isPreviewMode={player.isPreviewMode}
          currentTime={player.currentTime}
          duration={player.duration}
          volume={player.volume}
          isMuted={player.isMuted}
          shuffle={player.shuffle}
          repeatMode={player.repeatMode}
          isLiked={library.isTrackLiked(player.currentTrack.track_id)}
          isDownloaded={downloads.isTrackDownloaded(player.currentTrack.track_id)}
          isDownloading={downloads.isTrackDownloading(player.currentTrack.track_id)}
          availableCandidates={player.availableCandidates}
          activeCandidateIndex={player.activeCandidateIndex}
          activeCandidate={player.activeCandidate}
          onSwitchCandidate={(idx) => void player.switchToCandidate(idx)}
          onClose={() => setNowPlayingOpen(false)}
          onTogglePlay={player.togglePlay}
          onPrev={player.prevTrack}
          onNext={player.nextTrack}
          onSeek={player.seekTo}
          onVolumeChange={player.setVolume}
          onToggleMute={player.toggleMute}
          onToggleShuffle={player.toggleShuffle}
          onCycleRepeat={player.cycleRepeat}
          onToggleLike={() =>
            player.currentTrack && void library.toggleLike(player.currentTrack)
          }
          onDownloadTrack={() =>
            player.currentTrack && void handleDownloadTrack(player.currentTrack)
          }
          onDeleteDownload={() =>
            player.currentTrack &&
            void handleDeleteDownload(player.currentTrack.track_id, player.currentTrack.title)
          }
          onPlayQueueIndex={(idx) => player.playIndex(idx)}
          onRemoveQueueIndex={player.removeFromQueue}
          onMoveQueueItem={player.moveQueueItem}
          onClearUpcomingQueue={player.clearUpcomingQueue}
          onShowToast={showToast}
          onPickFullStream={() =>
            player.currentTrack && handlePickStreamInYouTubeMusic(player.currentTrack)
          }
          sleepAfterTrack={player.sleepAfterTrack}
          sleepRemainingSeconds={player.sleepRemainingSeconds}
          onSetSleepTimer={player.setSleepTimerMinutes}
          equalizerEnabled={playerPrefs.equalizerEnabled}
          onOpenEqualizer={() => setEqualizerOpen(true)}
          onOpenArtist={handleOpenArtist}
          onOpenAlbum={handleOpenAlbum}
          onEnsureAudioGraph={player.ensureAudioGraphAttached}
          getFrequencyData={player.getFrequencyData}
        />
      )}

      {/* Queue Slide-Over Drawer */}
      <QueueDrawer
        open={queueOpen}
        queue={player.queue}
        currentIndex={player.currentIndex}
        isPlaying={player.isPlaying}
        onClose={() => setQueueOpen(false)}
        onPlayIndex={(idx) => player.playIndex(idx)}
        onRemoveIndex={player.removeFromQueue}
        onMoveItem={player.moveQueueItem}
        onClearUpcoming={player.clearUpcomingQueue}
      />

      {/* Create / Rename Playlist Modal */}
      <CreatePlaylistModal
        open={playlistModalOpen}
        editingPlaylist={editingPlaylist}
        onClose={() => setPlaylistModalOpen(false)}
        onSubmit={async (name, description) => {
          if (editingPlaylist) {
            await library.renamePlaylist(editingPlaylist.id, name);
            showToast(`Renamed playlist to "${name}"`);
          } else {
            const created = await library.createPlaylist(name, description);
            setActiveNav({ type: 'playlist', playlistId: created.id });
            showToast(`Created playlist "${created.name}"`);
          }
        }}
      />

      {/* Mobile Playlists Action Sheet */}
      <MobilePlaylistsSheet
        open={mobilePlaylistsOpen}
        playlists={library.playlists}
        activePlaylistId={activeNav.type === 'playlist' ? activeNav.playlistId : undefined}
        onClose={() => setMobilePlaylistsOpen(false)}
        onSelectPlaylist={(playlistId) => setActiveNav({ type: 'playlist', playlistId })}
        onCreatePlaylist={() => {
          setEditingPlaylist(null);
          setPlaylistModalOpen(true);
        }}
        onRenamePlaylist={(pl) => {
          setEditingPlaylist(pl);
          setPlaylistModalOpen(true);
        }}
        onDeletePlaylist={(pl) => void handleDeletePlaylist(pl)}
      />

      {/* Import Playlist Modal (.m3u / .csv / plain text) */}
      <ImportPlaylistModal
        open={importPlaylistOpen}
        onClose={() => setImportPlaylistOpen(false)}
        onOpenBackupSettings={() => handleOpenSettings('storage')}
        onImportTracks={async (playlistName, matchedTracks) => {
          const created = await library.createPlaylist(
            playlistName,
            `Imported ${matchedTracks.length} tracks`
          );
          for (const t of matchedTracks) {
            await library.addTrackToPlaylist(created.id, t);
          }
          handleNavigate({ type: 'playlist', playlistId: created.id });
          showToast(`Imported ${matchedTracks.length} tracks into "${created.name}"`);
        }}
      />

      {/* Settings & Supabase Sync / JSON Backup Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsInitialTab}
        supabaseConfig={library.supabaseConfig}
        syncMessage={library.syncMessage}
        syncError={library.syncError}
        likedCount={library.likedSongs.length}
        playlistCount={library.playlists.length}
        prefs={playerPrefs}
        onUpdatePrefs={handleUpdatePrefs}
        onClose={() => setSettingsOpen(false)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenEqualizer={() => setEqualizerOpen(true)}
        onConnectSupabase={library.connectSupabase}
        onDisconnectSupabase={library.disconnectSupabase}
        onSyncNow={library.syncNow}
        onExportJson={library.exportBackupJson}
        onImportJson={library.importBackupJson}
        appVersion={installedVersion}
        isCheckingUpdate={isCheckingUpdate}
        updateStatusMessage={updateStatusMessage}
        updateStatusTone={updateStatusTone}
        onCheckForUpdates={handleCheckForUpdates}
        onOpenDownloadPage={handleOpenDownloadPage}
        authSession={authSession}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={() => {
          clearAuthSession();
          setAuthSession(null);
          setAuthModalOpen(true);
        }}
        currentTrack={player.currentTrack}
        isPlaying={player.isPlaying}
        currentTime={player.currentTime}
        duration={player.duration}
        onTogglePlay={player.togglePlay}
        onPrev={player.prevTrack}
        onNext={player.nextTrack}
        onSeek={player.seekTo}
        onOpenFullLyrics={() => {
          if (player.currentTrack) {
            setNowPlayingOpen(true);
          }
        }}
      />

      {/* Social Login / Sign-In Modal (replaces beta invite gate) */}
      <SocialAuthModal
        open={authModalOpen}
        dismissible={Boolean(authSession)}
        initialError={authCallbackError}
        initialStatus={authCallbackStatus}
        onClose={() => {
          setAuthCallbackError(null);
          setAuthCallbackStatus(null);
          setAuthModalOpen(false);
        }}
        onAuthenticated={(session) => {
          setAuthCallbackError(null);
          setAuthCallbackStatus(null);
          setAuthSession(session);
          setAuthModalOpen(false);
        }}
      />

      {/* In-App APK Update Modal */}
      <UpdateModal
        open={updateModalOpen}
        currentVersion={installedVersion}
        manifest={updateManifest}
        onDismiss={() => setUpdateModalOpen(false)}
      />

      {/* Built-in 5-Band Web Audio Equalizer */}
      <EqualizerModal
        open={equalizerOpen}
        enabled={playerPrefs.equalizerEnabled}
        preset={playerPrefs.equalizerPreset}
        bands={playerPrefs.equalizerBands}
        onChange={(nextEq) =>
          handleUpdatePrefs({
            ...playerPrefs,
            ...nextEq,
          })
        }
        onClose={() => setEqualizerOpen(false)}
      />

      {/* Keyboard Shortcuts Overlay (? key) */}
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {/* Confirmation Dialog for Destructive Actions */}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        destructive
        onCancel={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm()}
      />

      {/* Offline Status Pill */}
      <OfflineBanner
        forcedOffline={playerPrefs.offlineMode}
        hasMiniPlayer={Boolean(player.currentTrack)}
      />

      {/* Playback Error or Action Toast */}
      {(player.playbackError || toast) && (
        <div
          role="status"
          className="fixed z-[60] max-w-sm rounded-[6px] bg-[#1F1A17] border border-[#332A24] px-4 py-3 shadow-2xl flex items-center gap-3 text-xs text-[#F5EFE6]"
          style={{
            top: 'calc(16px + env(safe-area-inset-top, 0px))',
            right: 'calc(16px + env(safe-area-inset-right, 0px))',
          }}
        >
          <span className="flex-1">{player.playbackError || toast?.message}</span>
          {!player.playbackError && toast?.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onAction;
                setToast(null);
                fn?.();
              }}
              className="px-3 py-1 rounded-[4px] bg-[#E05A47] hover:bg-[#EA6B58] text-[#14110F] font-bold shrink-0 transition-colors"
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              player.dismissError();
              setToast(null);
            }}
            aria-label="Dismiss notification"
            className="text-[#B5A89B] hover:text-[#F5EFE6] shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
