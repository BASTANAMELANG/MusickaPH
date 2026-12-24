import { useCallback, useEffect, useRef, useState } from 'react';
import { isConfiguredApiUrl } from '../config/api';
import {
  AudioEqualizerEngine,
  type EqualizerBands,
  isSameOriginAudioUrl,
} from '../services/equalizer';
import { musicSource } from '../services/musicSource';
import {
  addNativeMediaActionListener,
  requestNativeNotificationPermission,
  stopNativeMediaService,
  updateNativeMediaState,
} from '../services/nativeMedia';
import { getOfflineAudioUrl } from '../services/offlineStorage';
import type { RepeatMode, StreamCandidate, Track } from '../types/music';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

interface UseAudioPlayerOptions {
  isTrackDownloaded?: (trackId: string) => boolean;
  onPreviewFallback?: (track: Track, reason?: string) => void;
  onQueueEnded?: (lastTrack: Track) => Promise<Track[]>;
  onSleepTimerEnded?: () => void;
  offlineMode?: boolean;
  crossfadeSeconds?: number;
  equalizerEnabled?: boolean;
  equalizerBands?: EqualizerBands;
}

const CANDIDATE_LOAD_TIMEOUT_MS = 9000;
const BUFFERING_INDICATOR_DELAY_MS = 300;
const PLAYBACK_POS_STORAGE_KEY = 'musicka_playback_pos_v1';

interface SavedPlaybackPosition {
  track: Track;
  position: number;
  savedAt: number;
}

function readSavedPlaybackPosition(): SavedPlaybackPosition | null {
  try {
    const raw = localStorage.getItem(PLAYBACK_POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPlaybackPosition>;
    if (!parsed?.track?.track_id || typeof parsed.position !== 'number') return null;
    if (Date.now() - (parsed.savedAt || 0) > 7 * 24 * 60 * 60 * 1000) return null;
    return {
      track: parsed.track,
      position: Math.max(0, parsed.position),
      savedAt: parsed.savedAt || Date.now(),
    };
  } catch {
    return null;
  }
}

function writeSavedPlaybackPosition(track: Track, position: number): void {
  try {
    const payload: SavedPlaybackPosition = {
      track,
      position: Math.max(0, Math.floor(position)),
      savedAt: Date.now(),
    };
    localStorage.setItem(PLAYBACK_POS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function useAudioPlayer(options: UseAudioPlayerOptions = {}) {
  const {
    isTrackDownloaded,
    onPreviewFallback,
    onQueueEnded,
    onSleepTimerEnded,
    offlineMode = false,
    crossfadeSeconds = 0,
    equalizerEnabled = false,
    equalizerBands = [0, 0, 0, 0, 0],
  } = options;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  const fadeOutAudioRef = useRef<HTMLAudioElement | null>(null);
  const bufferingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eqEngineRef = useRef<AudioEqualizerEngine | null>(null);
  const eqAttachedRef = useRef(false);
  const crossfadeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepAfterTrack, setSleepAfterTrack] = useState(false);
  const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState<number | null>(null);
  const [availableCandidates, setAvailableCandidates] = useState<StreamCandidate[]>([]);
  const [activeCandidateIndex, setActiveCandidateIndex] = useState(0);

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  const repeatModeRef = useRef(repeatMode);
  repeatModeRef.current = repeatMode;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const isTrackDownloadedRef = useRef(isTrackDownloaded);
  isTrackDownloadedRef.current = isTrackDownloaded;
  const onPreviewFallbackRef = useRef(onPreviewFallback);
  onPreviewFallbackRef.current = onPreviewFallback;
  const onQueueEndedRef = useRef(onQueueEnded);
  onQueueEndedRef.current = onQueueEnded;
  const onSleepTimerEndedRef = useRef(onSleepTimerEnded);
  onSleepTimerEndedRef.current = onSleepTimerEnded;
  const sleepAfterTrackRef = useRef(sleepAfterTrack);
  sleepAfterTrackRef.current = sleepAfterTrack;
  const offlineModeRef = useRef(offlineMode);
  offlineModeRef.current = offlineMode;
  const crossfadeSecondsRef = useRef(crossfadeSeconds);
  crossfadeSecondsRef.current = crossfadeSeconds;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const eqEnabledRef = useRef(equalizerEnabled);
  eqEnabledRef.current = equalizerEnabled;
  const eqBandsRef = useRef<EqualizerBands>(equalizerBands);
  eqBandsRef.current = equalizerBands;

  const playedFromOfflineRef = useRef(false);
  const isPreviewModeRef = useRef(false);
  const previewNotifiedSessionRef = useRef<number>(-1);
  const loadSessionIdRef = useRef(0);
  const streamCandidatesRef = useRef<StreamCandidate[]>([]);
  const candidateIndexRef = useRef(0);
  const escalatedFallbackTriedRef = useRef(false);
  const advancingInternallyRef = useRef(false);
  const preloadedNextTrackIdRef = useRef<string | null>(null);
  const lastSavedPosAtRef = useRef(0);
  const pendingResumeTimeRef = useRef<{ trackId: string; position: number } | null>(null);
  const radioAutoQueueingRef = useRef(false);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const wantsPlaybackRef = useRef(false);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const durationRef = useRef(duration);
  durationRef.current = duration;
  const currentTrackRef = useRef<Track | null>(currentTrack);
  currentTrackRef.current = currentTrack;
  const notifPermissionRequestedRef = useRef(false);
  const lastNativeSyncAtRef = useRef(0);
  const loadStartedAtRef = useRef<number>(0);
  const ttfbLoggedSessionRef = useRef<number>(-1);
  const preloadedArtworkUrlRef = useRef<string | null>(null);
  const silentRecoveryAtRef = useRef(0);
  const silentRecoveryCountRef = useRef(0);
  const silentRecoveryTrackRef = useRef<string | null>(null);

  const clearBufferingIndicator = useCallback(() => {
    if (bufferingTimerRef.current) {
      clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    setIsBuffering(false);
  }, []);

  const scheduleBufferingIndicator = useCallback(() => {
    if (bufferingTimerRef.current) return;
    bufferingTimerRef.current = setTimeout(() => {
      bufferingTimerRef.current = null;
      setIsBuffering(true);
    }, BUFFERING_INDICATOR_DELAY_MS);
  }, []);

  // Initialize single persistent HTMLAudioElement
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.volume = volume;
    audioRef.current = audio;

    const onTimeUpdate = () => {
      const rawTime = Math.max(0, audio.currentTime || 0);
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : currentTrackRef.current?.duration || 0;
      setCurrentTime(maxDur > 0 ? Math.min(rawTime, maxDur) : rawTime);
    };
    const onDurationChange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onPlaying = () => {
      wantsPlaybackRef.current = true;
      setIsPlaying(true);
      clearBufferingIndicator();
      setPlaybackError(null);
    };
    const onPause = () => {
      setIsPlaying(false);
      clearBufferingIndicator();
    };
    const onWaiting = () => {
      scheduleBufferingIndicator();
    };
    const onCanPlay = () => {
      clearBufferingIndicator();
      if (loadStartedAtRef.current > 0 && ttfbLoggedSessionRef.current !== loadSessionIdRef.current) {
        ttfbLoggedSessionRef.current = loadSessionIdRef.current;
        const ttfbMs = Math.round(performance.now() - loadStartedAtRef.current);
        console.debug(`[audio] ready ttfb=${ttfbMs}ms`);
      }
    };
    const onStalled = () => {
      console.debug('[audio] stalled', audio.currentSrc || audio.src);
      if (wantsPlaybackRef.current && !audio.paused && audio.src) {
        const trackId = currentTrackRef.current?.track_id || null;
        if (trackId !== silentRecoveryTrackRef.current) {
          silentRecoveryTrackRef.current = trackId;
          silentRecoveryCountRef.current = 0;
        }
        const now = Date.now();
        if (silentRecoveryCountRef.current < 2 && now - silentRecoveryAtRef.current > 4000) {
          silentRecoveryAtRef.current = now;
          silentRecoveryCountRef.current += 1;
          console.debug(`[audio] silent recovery re-kick #${silentRecoveryCountRef.current}`);
          if (eqAttachedRef.current) {
            eqEngineRef.current?.resume();
          }
          audio.pause();
          void audio.play().catch(() => {});
        }
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('stalled', onStalled);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('stalled', onStalled);
      clearBufferingIndicator();
      audio.pause();
      audio.src = '';
      if (preloadAudioRef.current) {
        preloadAudioRef.current.pause();
        preloadAudioRef.current.removeAttribute('src');
        preloadAudioRef.current.load();
        preloadAudioRef.current = null;
      }
      eqEngineRef.current?.dispose();
      eqEngineRef.current = null;
      eqAttachedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lazily attach and sync the Web Audio 5-band equalizer whenever enabled or bands change
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!eqEngineRef.current) {
      eqEngineRef.current = new AudioEqualizerEngine();
    }
    const engine = eqEngineRef.current;
    engine.applySettings(equalizerEnabled, equalizerBands);

    if (equalizerEnabled) {
      // If a cross-origin stream is already loaded without anonymous CORS, avoid silencing it
      const currentSrc = audio.currentSrc || audio.src;
      const canAttach = !currentSrc || isSameOriginAudioUrl(currentSrc) || audio.crossOrigin === 'anonymous';
      if (canAttach && !eqAttachedRef.current) {
        eqAttachedRef.current = engine.ensureAttached(audio);
      }
      if (eqAttachedRef.current) {
        engine.resume();
        engine.applySettings(equalizerEnabled, equalizerBands);
      }
    }
  }, [equalizerEnabled, equalizerBands]);

  const ensureAudioGraphAttached = useCallback((): boolean => {
    const audio = audioRef.current;
    if (!audio) return false;
    const currentSrc = audio.currentSrc || audio.src;
    const canAttach =
      !currentSrc || isSameOriginAudioUrl(currentSrc) || audio.crossOrigin === 'anonymous';
    if (!canAttach) return false;

    if (!eqEngineRef.current) {
      eqEngineRef.current = new AudioEqualizerEngine();
    }
    const engine = eqEngineRef.current;
    if (!eqAttachedRef.current) {
      eqAttachedRef.current = engine.ensureAttached(audio);
      if (eqAttachedRef.current) {
        engine.applySettings(eqEnabledRef.current, eqBandsRef.current);
      }
    }
    if (eqAttachedRef.current) {
      engine.resume();
    }
    return eqAttachedRef.current;
  }, []);

  const getFrequencyData = useCallback((target: Uint8Array<ArrayBuffer>): boolean => {
    const engine = eqEngineRef.current;
    if (!engine || !eqAttachedRef.current) return false;
    return engine.sampleFrequencyData(target);
  }, []);

  const attemptPlayCandidate = useCallback(
    async (
      candidate: StreamCandidate,
      track: Track,
      sessionId: number
    ): Promise<boolean> => {
      const audio = audioRef.current;
      if (!audio || sessionId !== loadSessionIdRef.current) return false;

      advancingInternallyRef.current = true;
      let settled = false;

      return await new Promise<boolean>((resolve) => {
        let timer: ReturnType<typeof setTimeout> | null = null;

        const cleanup = () => {
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          audio.removeEventListener('error', onAudioError);
          audio.removeEventListener('canplay', onReadyToPlay);
        };

        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          cleanup();
          advancingInternallyRef.current = false;
          resolve(ok);
        };

        const onAudioError = () => {
          finish(false);
        };

        const onReadyToPlay = () => {
          if (sessionId !== loadSessionIdRef.current) {
            finish(false);
          }
        };

        timer = setTimeout(() => {
          if (!settled) {
            try {
              audio.pause();
              audio.removeAttribute('src');
              audio.load();
            } catch {
              // Ignore reset errors on timed out stream
            }
            finish(false);
          }
        }, CANDIDATE_LOAD_TIMEOUT_MS);

        audio.addEventListener('error', onAudioError, { once: true });
        audio.addEventListener('canplay', onReadyToPlay, { once: true });

        audio.preload = 'auto';
        const sameOrigin = isSameOriginAudioUrl(candidate.url);
        const isConfiguredRemoteApi = !sameOrigin && isConfiguredApiUrl(candidate.url);
        if (eqEnabledRef.current || eqAttachedRef.current) {
          if (sameOrigin) {
            audio.removeAttribute('crossorigin');
          } else {
            audio.crossOrigin = 'anonymous';
          }
          if (!eqEngineRef.current) {
            eqEngineRef.current = new AudioEqualizerEngine();
          }
          if (!eqAttachedRef.current) {
            eqAttachedRef.current = eqEngineRef.current.ensureAttached(audio);
          }
          eqEngineRef.current.applySettings(eqEnabledRef.current, eqBandsRef.current);
          eqEngineRef.current.resume();
        } else if (isConfiguredRemoteApi) {
          audio.crossOrigin = 'anonymous';
        } else if (sameOrigin) {
          audio.removeAttribute('crossorigin');
        }
        audio.src = candidate.url;

        audio
          .play()
          .then(() => {
            if (sessionId !== loadSessionIdRef.current) {
              finish(false);
              return;
            }
            if (audio.error) {
              finish(false);
              return;
            }
            isPreviewModeRef.current = candidate.isPreview;
            setIsPreviewMode(candidate.isPreview);
            setIsPlaying(true);
            clearBufferingIndicator();
            setPlaybackError(null);
            setActiveCandidateIndex(candidateIndexRef.current);
            setAvailableCandidates([...streamCandidatesRef.current]);
            const resumeTarget = pendingResumeTimeRef.current;
            if (resumeTarget && resumeTarget.trackId === track.track_id && resumeTarget.position > 3) {
              const targetDur = Number.isFinite(audio.duration) ? audio.duration : track.duration || 0;
              if (!targetDur || resumeTarget.position < targetDur - 5) {
                try {
                  audio.currentTime = resumeTarget.position;
                  setCurrentTime(resumeTarget.position);
                } catch {
                  // Ignore if browser rejects seek before metadata
                }
              }
              pendingResumeTimeRef.current = null;
            }
            if (candidate.isPreview && previewNotifiedSessionRef.current !== sessionId) {
              previewNotifiedSessionRef.current = sessionId;
              console.warn('[audio] 30s preview fallback', {
                track_id: track.track_id,
                source: candidate.source,
                url: candidate.url,
              });
              const reason =
                musicSource.getLastResolveFailureReason() ||
                'All full-length stream mirrors failed to load';
              onPreviewFallbackRef.current?.(track, reason);
            }
            finish(true);
          })
          .catch((err) => {
            if (err instanceof Error && err.name === 'AbortError' && sessionId !== loadSessionIdRef.current) {
              finish(true);
              return;
            }
            finish(false);
          });
      });
    },
    []
  );

  const tryNextStreamMirror = useCallback(
    async (track: Track, sessionId: number): Promise<boolean> => {
      if (sessionId !== loadSessionIdRef.current) return false;
      if (playedFromOfflineRef.current) return false;

      while (candidateIndexRef.current + 1 < streamCandidatesRef.current.length) {
        candidateIndexRef.current += 1;
        const nextCandidate = streamCandidatesRef.current[candidateIndexRef.current];
        if (!nextCandidate?.url) continue;
        const ok = await attemptPlayCandidate(nextCandidate, track, sessionId);
        if (ok) return true;
        if (sessionId !== loadSessionIdRef.current) return false;
      }

      const alreadyIncludedPreview =
        track.source === 'itunes' && streamCandidatesRef.current.some((c) => c.isPreview);
      if (!escalatedFallbackTriedRef.current && !alreadyIncludedPreview) {
        escalatedFallbackTriedRef.current = true;
        try {
          const extraCandidates = await musicSource.getEscalatedFallbackCandidates(track);
          if (sessionId !== loadSessionIdRef.current) return false;
          const seenUrls = new Set(streamCandidatesRef.current.map((c) => c.url));
          const fresh = extraCandidates.filter((c) => c.url && !seenUrls.has(c.url));
          if (fresh.length > 0) {
            streamCandidatesRef.current = [...streamCandidatesRef.current, ...fresh];
            while (candidateIndexRef.current + 1 < streamCandidatesRef.current.length) {
              candidateIndexRef.current += 1;
              const fallbackCandidate = streamCandidatesRef.current[candidateIndexRef.current];
              const ok = await attemptPlayCandidate(fallbackCandidate, track, sessionId);
              if (ok) return true;
              if (sessionId !== loadSessionIdRef.current) return false;
            }
          }
        } catch {
          // Escalated mirrors unavailable
        }
      }

      return false;
    },
    [attemptPlayCandidate]
  );

  const loadAndPlayTrack = useCallback(
    async (track: Track) => {
      const audio = audioRef.current;
      if (!audio) return;

      const sessionId = ++loadSessionIdRef.current;
      // Optional smooth fade-out of the currently playing deck before swapping sources
      const fadeSec = crossfadeSecondsRef.current;
      if (crossfadeTimerRef.current) {
        clearInterval(crossfadeTimerRef.current);
        crossfadeTimerRef.current = null;
      }
      if (fadeSec > 0 && !audio.paused && audio.src) {
        try {
          const prevDeck = fadeOutAudioRef.current || new Audio();
          fadeOutAudioRef.current = prevDeck;
          prevDeck.src = audio.currentSrc || audio.src;
          prevDeck.currentTime = audio.currentTime;
          prevDeck.volume = isMutedRef.current ? 0 : volumeRef.current;
          void prevDeck.play().catch(() => {});

          const steps = 16;
          const stepMs = Math.max(40, Math.round((fadeSec * 1000) / steps));
          let step = 0;
          audio.volume = 0;
          crossfadeTimerRef.current = setInterval(() => {
            step += 1;
            const t = Math.min(1, step / steps);
            const targetVol = isMutedRef.current ? 0 : volumeRef.current;
            prevDeck.volume = Math.max(0, targetVol * (1 - t));
            if (audioRef.current) {
              audioRef.current.volume = Math.max(0, targetVol * t);
            }
            if (step >= steps) {
              prevDeck.pause();
              prevDeck.removeAttribute('src');
              if (crossfadeTimerRef.current) {
                clearInterval(crossfadeTimerRef.current);
                crossfadeTimerRef.current = null;
              }
            }
          }, stepMs);
        } catch {
          audio.volume = isMutedRef.current ? 0 : volumeRef.current;
        }
      } else {
        audio.volume = isMutedRef.current ? 0 : volumeRef.current;
      }

      setPlaybackError(null);
      loadStartedAtRef.current = performance.now();
      scheduleBufferingIndicator();
      setIsPlaying(false);
      isPreviewModeRef.current = false;
      setIsPreviewMode(false);
      setCurrentTime(0);
      setDuration(track.duration || 0);
      playedFromOfflineRef.current = false;
      streamCandidatesRef.current = [];
      candidateIndexRef.current = 0;
      setAvailableCandidates([]);
      setActiveCandidateIndex(0);
      escalatedFallbackTriedRef.current = false;

      // 1. Offline Mode Priority: only read from IndexedDB if already saved in Local Music, browser is offline, or Offline Mode toggle is ON
      const isOffline =
        offlineModeRef.current || (typeof navigator !== 'undefined' && navigator.onLine === false);
      const isSavedDownload = isTrackDownloadedRef.current?.(track.track_id) === true;

      if (isSavedDownload || isOffline) {
        const offlineUrl = await getOfflineAudioUrl(track.track_id);
        if (sessionId !== loadSessionIdRef.current) return;

        if (offlineUrl) {
          playedFromOfflineRef.current = true;
          const offlineCandidate: StreamCandidate = {
            url: offlineUrl,
            isPreview: false,
            source: 'offline',
            title: track.title,
            artist: track.artist,
            duration: track.duration,
          };
          streamCandidatesRef.current = [offlineCandidate];
          setAvailableCandidates([offlineCandidate]);
          setActiveCandidateIndex(0);
          const ok = await attemptPlayCandidate(offlineCandidate, track, sessionId);
          if (!ok && sessionId === loadSessionIdRef.current) {
            setIsPlaying(false);
            clearBufferingIndicator();
            setPlaybackError('Could not play saved offline track.');
          }
          return;
        }

        if (isOffline) {
          setIsPlaying(false);
          clearBufferingIndicator();
          setPlaybackError(
            offlineModeRef.current
              ? 'Offline Mode is on — this track is not saved in Local Music.'
              : 'You are offline and this track has not been downloaded.'
          );
          return;
        }
      }

      // 2. Instant Live Streaming: stream directly from resolved audio URL without touching IndexedDB or Downloads
      let candidates: StreamCandidate[] = [];
      try {
        candidates = await musicSource.getTypedStreamCandidates(track, { includePreview: true });
      } catch {
        candidates = [];
      }
      if (sessionId !== loadSessionIdRef.current) return;

      streamCandidatesRef.current = candidates;
      candidateIndexRef.current = 0;

      if (candidates.length > 0) {
        const firstOk = await attemptPlayCandidate(candidates[0], track, sessionId);
        if (firstOk || sessionId !== loadSessionIdRef.current) return;
      }

      // 3. Automatically advance through remaining mirrors / escalated fallback / 30s preview
      const recovered = await tryNextStreamMirror(track, sessionId);
      if (!recovered && sessionId === loadSessionIdRef.current) {
        setIsPlaying(false);
        clearBufferingIndicator();
        setPlaybackError(
          'All stream mirrors are currently unreachable for this track. Try another result or switch source.'
        );
      }
    },
    [attemptPlayCandidate, clearBufferingIndicator, scheduleBufferingIndicator, tryNextStreamMirror]
  );

  const playIndex = useCallback(
    (index: number, targetQueue?: Track[]) => {
      const list = targetQueue ?? queueRef.current;
      if (index < 0 || index >= list.length) return;
      setCurrentIndex(index);
      void loadAndPlayTrack(list[index]);
    },
    [loadAndPlayTrack]
  );

  const nextTrack = useCallback(() => {
    const list = queueRef.current;
    const idx = currentIndexRef.current;
    if (list.length === 0) return;

    if (repeatModeRef.current === 'one') {
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        void audio.play();
      }
      return;
    }

    if (shuffleRef.current && list.length > 1) {
      let nextIdx = idx;
      while (nextIdx === idx) {
        nextIdx = Math.floor(Math.random() * list.length);
      }
      playIndex(nextIdx, list);
      return;
    }

    if (idx + 1 < list.length) {
      playIndex(idx + 1, list);
    } else if (repeatModeRef.current === 'all') {
      playIndex(0, list);
    } else {
      const last = list[idx];
      if (last && onQueueEndedRef.current && !radioAutoQueueingRef.current) {
        radioAutoQueueingRef.current = true;
        setIsBuffering(true);
        void onQueueEndedRef.current(last)
          .then((freshTracks) => {
            if (freshTracks.length === 0) {
              setIsPlaying(false);
              setIsBuffering(false);
              return;
            }
            const existingIds = new Set(queueRef.current.map((t) => t.track_id));
            const uniqueFresh = freshTracks.filter(
              (t) =>
                !existingIds.has(t.track_id) &&
                (!t.duration || t.duration > 35) &&
                !/preview/i.test(t.stream_url || '')
            );
            if (uniqueFresh.length === 0) {
              setIsPlaying(false);
              setIsBuffering(false);
              return;
            }
            const nextQueue = [...queueRef.current, ...uniqueFresh];
            const nextIdx = queueRef.current.length;
            setQueue(nextQueue);
            queueRef.current = nextQueue;
            playIndex(nextIdx, nextQueue);
          })
          .catch(() => {
            setIsPlaying(false);
            setIsBuffering(false);
          })
          .finally(() => {
            radioAutoQueueingRef.current = false;
          });
      } else {
        setIsPlaying(false);
      }
    }
  }, [playIndex]);

  const prevTrack = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    const list = queueRef.current;
    const idx = currentIndexRef.current;
    if (list.length === 0) return;

    if (idx - 1 >= 0) {
      playIndex(idx - 1, list);
    } else if (repeatModeRef.current === 'all') {
      playIndex(list.length - 1, list);
    } else if (audio) {
      audio.currentTime = 0;
      setCurrentTime(0);
    }
  }, [playIndex]);

  // Wire ended and mid-stream <audio> error recovery (no automatic background downloading)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleEnded = () => {
      if (sleepAfterTrackRef.current) {
        sleepAfterTrackRef.current = false;
        wantsPlaybackRef.current = false;
        setSleepAfterTrack(false);
        setSleepTimerEndsAt(null);
        setSleepRemainingSeconds(null);
        setIsPlaying(false);
        onSleepTimerEndedRef.current?.();
        return;
      }
      nextTrack();
    };
    const handleError = () => {
      // Skip duplicate handling while attemptPlayCandidate is already advancing
      if (advancingInternallyRef.current) return;

      const active = queueRef.current[currentIndexRef.current];
      if (!active || !audio.src) return;

      if (playedFromOfflineRef.current) {
        setIsBuffering(false);
        setIsPlaying(false);
        setPlaybackError('Unable to play cached offline audio.');
        return;
      }

      const sessionId = loadSessionIdRef.current;
      setIsBuffering(true);
      void tryNextStreamMirror(active, sessionId).then((recovered) => {
        if (!recovered && sessionId === loadSessionIdRef.current) {
          setIsBuffering(false);
          setIsPlaying(false);
          setPlaybackError('Unable to load audio stream from available mirrors.');
        }
      });
    };

    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);
    return () => {
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
  }, [nextTrack, tryNextStreamMirror]);

  // Media Session integration (metadata, transport handlers, seekto, position state)
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album || 'Musicka',
      artwork: currentTrack.artwork_url
        ? [{ src: currentTrack.artwork_url, sizes: '480x480', type: 'image/jpeg' }]
        : [],
    });
    navigator.mediaSession.setActionHandler('play', () => {
      wantsPlaybackRef.current = true;
      void audioRef.current?.play();
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      wantsPlaybackRef.current = false;
      audioRef.current?.pause();
    });
    navigator.mediaSession.setActionHandler('previoustrack', prevTrack);
    navigator.mediaSession.setActionHandler('nexttrack', nextTrack);
    try {
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        const audio = audioRef.current;
        if (!audio || typeof details.seekTime !== 'number') return;
        const clamped = Math.max(0, Math.min(details.seekTime, audio.duration || details.seekTime));
        audio.currentTime = clamped;
        setCurrentTime(clamped);
      });
    } catch {
      // Browser does not support seekto handler
    }
  }, [currentTrack, nextTrack, prevTrack]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      if (duration > 0 && Number.isFinite(duration)) {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: 1,
          position: Math.max(0, Math.min(currentTime, duration)),
        });
      }
    } catch {
      // Ignore unsupported position state updates
    }
  }, [isPlaying, currentTime, duration]);

  // Native Android foreground media notification & lockscreen controls
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    let actionHandle: { remove: () => Promise<void> } | null = null;

    void addNativeMediaActionListener((event) => {
      const audio = audioRef.current;
      switch (event.action) {
        case 'play':
          wantsPlaybackRef.current = true;
          if (audio) {
            if (!audio.src && currentTrackRef.current) {
              void loadAndPlayTrack(currentTrackRef.current);
            } else {
              void audio.play().catch(() => {});
            }
          }
          break;
        case 'pause':
          wantsPlaybackRef.current = false;
          audio?.pause();
          break;
        case 'toggle':
          if (audio && !audio.paused) {
            wantsPlaybackRef.current = false;
            audio.pause();
          } else {
            wantsPlaybackRef.current = true;
            if (audio) {
              if (!audio.src && currentTrackRef.current) {
                void loadAndPlayTrack(currentTrackRef.current);
              } else {
                void audio.play().catch(() => {});
              }
            }
          }
          break;
        case 'next':
          wantsPlaybackRef.current = true;
          nextTrack();
          break;
        case 'previous':
          wantsPlaybackRef.current = true;
          prevTrack();
          break;
        case 'seekto':
          if (audio && typeof event.seekTime === 'number' && Number.isFinite(event.seekTime)) {
            const clamped = Math.max(0, Math.min(event.seekTime, audio.duration || event.seekTime));
            audio.currentTime = clamped;
            setCurrentTime(clamped);
            const track = currentTrackRef.current;
            if (track) {
              void updateNativeMediaState({
                title: track.title,
                artist: track.artist,
                album: track.album || 'MusickaPH',
                artworkUrl: track.artwork_url,
                duration: durationRef.current || track.duration || 0,
                position: clamped,
                isPlaying: isPlayingRef.current,
              });
            }
          }
          break;
      }
    }).then((handle) => {
      if (cancelled) {
        void handle?.remove();
      } else {
        actionHandle = handle;
      }
    });

    return () => {
      cancelled = true;
      if (actionHandle) {
        void actionHandle.remove();
      }
    };
  }, [loadAndPlayTrack, nextTrack, prevTrack]);

  // Keep native notification & lockscreen metadata/state in sync
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (!currentTrack) {
      void stopNativeMediaService();
      return;
    }

    if (isPlaying && !notifPermissionRequestedRef.current) {
      notifPermissionRequestedRef.current = true;
      void requestNativeNotificationPermission();
    }

    lastNativeSyncAtRef.current = Date.now();
    void updateNativeMediaState({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album || 'MusickaPH',
      artworkUrl: currentTrack.artwork_url,
      duration: duration || currentTrack.duration || 0,
      position: currentTimeRef.current,
      isPlaying,
    });
  }, [currentTrack, isPlaying, duration]);

  // Throttled position sync to native lockscreen seekbar while playing
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !currentTrack || !isPlaying) return;
    const now = Date.now();
    if (now - lastNativeSyncAtRef.current < 2000) return;
    lastNativeSyncAtRef.current = now;
    void updateNativeMediaState({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album || 'MusickaPH',
      artworkUrl: currentTrack.artwork_url,
      duration: duration || currentTrack.duration || 0,
      position: currentTime,
      isPlaying: true,
    });
  }, [currentTrack, isPlaying, currentTime, duration]);

  // Capacitor native: keep audio alive when app goes to Home/background.
  // Never pause playback on visibilitychange in native builds.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    let pauseHandle: { remove: () => Promise<void> } | null = null;
    let resumeHandle: { remove: () => Promise<void> } | null = null;

    const resumeIfNeeded = () => {
      const audio = audioRef.current;
      if (audio && wantsPlaybackRef.current && audio.paused && audio.src) {
        void audio.play().catch(() => {});
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // Intentionally do NOT pause audio when backgrounded in native builds.
        return;
      }
      resumeIfNeeded();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    void App.addListener('pause', () => {
      // Intentionally keep playback active in the background.
    }).then((handle) => {
      if (cancelled) {
        void handle.remove();
      } else {
        pauseHandle = handle;
      }
    });

    void App.addListener('resume', resumeIfNeeded).then((handle) => {
      if (cancelled) {
        void handle.remove();
      } else {
        resumeHandle = handle;
      }
    });

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (pauseHandle) void pauseHandle.remove();
      if (resumeHandle) void resumeHandle.remove();
    };
  }, []);

  // Pre-resolve and warm up the next queued track silently so Next/auto-advance starts instantly
  useEffect(() => {
    if (!currentTrack || offlineModeRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData || conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') {
      return;
    }
    const nextIdx = currentIndex + 1;
    const upcoming = nextIdx >= 0 && nextIdx < queue.length ? queue[nextIdx] : null;
    if (!upcoming || preloadedNextTrackIdRef.current === upcoming.track_id) return;
    if (isTrackDownloadedRef.current?.(upcoming.track_id)) return;
    preloadedNextTrackIdRef.current = upcoming.track_id;
    if (upcoming.artwork_url && preloadedArtworkUrlRef.current !== upcoming.artwork_url) {
      preloadedArtworkUrlRef.current = upcoming.artwork_url;
      const img = new Image();
      img.decoding = 'async';
      img.src = upcoming.artwork_url;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void musicSource.preResolveTrackWithCandidates(upcoming).then((candidates) => {
        if (cancelled) return;
        const firstUrl = candidates[0]?.url;
        if (!firstUrl) return;
        if (!preloadAudioRef.current) {
          const el = new Audio();
          el.muted = true;
          el.preload = 'metadata';
          preloadAudioRef.current = el;
        }
        const preloader = preloadAudioRef.current;
        if (preloader.src !== firstUrl) {
          preloader.src = firstUrl;
          preloader.load();
        }
      });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentTrack, currentIndex, queue]);

  // Throttled playback timestamp persistence for resume support
  useEffect(() => {
    if (!currentTrack || !isPlaying || currentTime <= 2) return;
    const now = Date.now();
    if (now - lastSavedPosAtRef.current < 5000) return;
    lastSavedPosAtRef.current = now;
    writeSavedPlaybackPosition(currentTrack, currentTime);
  }, [currentTrack, isPlaying, currentTime]);

  // Sleep timer countdown
  useEffect(() => {
    if (!sleepTimerEndsAt) {
      setSleepRemainingSeconds(null);
      return;
    }
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((sleepTimerEndsAt - Date.now()) / 1000));
      setSleepRemainingSeconds(remaining);
      if (remaining <= 0) {
        wantsPlaybackRef.current = false;
        audioRef.current?.pause();
        setSleepTimerEndsAt(null);
        setSleepAfterTrack(false);
        setSleepRemainingSeconds(null);
        onSleepTimerEndedRef.current?.();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [sleepTimerEndsAt]);

  const setSleepTimerMinutes = useCallback((minutes: number | 'track' | null) => {
    if (minutes === null) {
      setSleepTimerEndsAt(null);
      setSleepAfterTrack(false);
      setSleepRemainingSeconds(null);
      return;
    }
    if (minutes === 'track') {
      setSleepTimerEndsAt(null);
      setSleepAfterTrack(true);
      setSleepRemainingSeconds(null);
      return;
    }
    setSleepAfterTrack(false);
    setSleepTimerEndsAt(Date.now() + minutes * 60 * 1000);
  }, []);

  // Restore last track metadata + saved timestamp on initial load (without auto-playing)
  useEffect(() => {
    const saved = readSavedPlaybackPosition();
    if (!saved || queueRef.current.length > 0) return;
    pendingResumeTimeRef.current = {
      trackId: saved.track.track_id,
      position: saved.position,
    };
    setQueue([saved.track]);
    queueRef.current = [saved.track];
    setCurrentIndex(0);
    setCurrentTime(saved.position);
    setDuration(saved.track.duration || 0);
  }, []);

  const playTrack = useCallback(
    (track: Track, contextList?: Track[]) => {
      if (contextList && contextList.length > 0) {
        const idx = contextList.findIndex((t) => t.track_id === track.track_id);
        if (idx !== -1) {
          setQueue(contextList);
          queueRef.current = contextList;
          playIndex(idx, contextList);
          return;
        }
      }

      const existingIdx = queueRef.current.findIndex((t) => t.track_id === track.track_id);
      if (existingIdx !== -1) {
        playIndex(existingIdx);
        return;
      }

      const nextQueue = [track, ...queueRef.current];
      setQueue(nextQueue);
      queueRef.current = nextQueue;
      playIndex(0, nextQueue);
    },
    [playIndex]
  );

  const playQueue = useCallback(
    (tracks: Track[], startIndex = 0, enableShuffle = false) => {
      if (tracks.length === 0) return;
      const fullTracks = tracks.filter(
        (t) => (!t.duration || t.duration > 35) && !/preview/i.test(t.stream_url || '')
      );
      const effectiveList = fullTracks.length > 0 ? fullTracks : tracks;
      setShuffle(enableShuffle);
      const chosenIdx = enableShuffle
        ? Math.floor(Math.random() * effectiveList.length)
        : Math.max(0, Math.min(startIndex, effectiveList.length - 1));
      setQueue(effectiveList);
      queueRef.current = effectiveList;
      playIndex(chosenIdx, effectiveList);
    },
    [playIndex]
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      wantsPlaybackRef.current = true;
      if (!audio.src) {
        void loadAndPlayTrack(currentTrack);
      } else {
        if (eqAttachedRef.current) {
          eqEngineRef.current?.resume();
        }
        void audio.play().catch(() => {});
      }
    } else {
      wantsPlaybackRef.current = false;
      audio.pause();
      if (currentTime > 1) {
        writeSavedPlaybackPosition(currentTrack, currentTime);
      }
    }
  }, [currentTrack, currentTime, loadAndPlayTrack]);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(seconds, audio.duration || seconds));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
    if (Capacitor.isNativePlatform() && currentTrackRef.current) {
      lastNativeSyncAtRef.current = Date.now();
      void updateNativeMediaState({
        title: currentTrackRef.current.title,
        artist: currentTrackRef.current.artist,
        album: currentTrackRef.current.album || 'MusickaPH',
        artworkUrl: currentTrackRef.current.artwork_url,
        duration: durationRef.current || currentTrackRef.current.duration || 0,
        position: clamped,
        isPlaying: isPlayingRef.current,
      });
    }
  }, []);

  const setVolume = useCallback((nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolumeState(clamped);
    setIsMuted(clamped === 0);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
      audioRef.current.muted = clamped === 0;
    }
  }, []);

  const toggleMute = useCallback(() => {
    const audio = audioRef.current;
    setIsMuted((prev) => {
      const next = !prev;
      if (audio) {
        audio.muted = next;
      }
      return next;
    });
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => !prev);
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  const addToQueue = useCallback((track: Track) => {
    setQueue((prev) => {
      if (prev.some((t) => t.track_id === track.track_id)) return prev;
      return [...prev, track];
    });
  }, []);

  const playNext = useCallback((track: Track) => {
    setQueue((prev) => {
      const cur = currentIndexRef.current;
      const existingIdx = prev.findIndex((t) => t.track_id === track.track_id);
      if (existingIdx !== -1 && existingIdx === cur) return prev;

      const filtered = prev.filter((t) => t.track_id !== track.track_id);
      const adjustedCur = existingIdx !== -1 && existingIdx < cur ? cur - 1 : cur;
      if (adjustedCur !== cur) {
        currentIndexRef.current = adjustedCur;
        setCurrentIndex(adjustedCur);
      }
      const insertAt = Math.max(0, Math.min(filtered.length, adjustedCur + 1));
      const next = [...filtered];
      next.splice(insertAt, 0, track);
      return next;
    });
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const next = prev.filter((_, i) => i !== index);
      if (index < currentIndexRef.current) {
        setCurrentIndex((ci) => Math.max(0, ci - 1));
      } else if (index === currentIndexRef.current) {
        if (next.length === 0) {
          audioRef.current?.pause();
          setCurrentIndex(-1);
          setIsPlaying(false);
        } else {
          const nextIdx = Math.min(index, next.length - 1);
          setCurrentIndex(nextIdx);
          void loadAndPlayTrack(next[nextIdx]);
        }
      }
      return next;
    });
  }, [loadAndPlayTrack]);

  const moveQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [item] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, item);

      const cur = currentIndexRef.current;
      if (cur === fromIndex) {
        setCurrentIndex(toIndex);
      } else if (fromIndex < cur && toIndex >= cur) {
        setCurrentIndex(cur - 1);
      } else if (fromIndex > cur && toIndex <= cur) {
        setCurrentIndex(cur + 1);
      }
      return next;
    });
  }, []);

  const clearUpcomingQueue = useCallback(() => {
    setQueue((prev) => {
      const cur = currentIndexRef.current;
      if (cur < 0 || cur >= prev.length) return [];
      setCurrentIndex(0);
      return [prev[cur]];
    });
  }, []);

  const switchToCandidate = useCallback(
    async (index: number) => {
      const track = queueRef.current[currentIndexRef.current];
      const list = streamCandidatesRef.current;
      if (!track || index < 0 || index >= list.length) return;
      const audio = audioRef.current;
      const resumeAt = audio ? audio.currentTime : 0;
      const sessionId = ++loadSessionIdRef.current;
      candidateIndexRef.current = index;
      setActiveCandidateIndex(index);
      setIsBuffering(true);
      if (resumeAt > 2 && !list[index].isPreview) {
        pendingResumeTimeRef.current = {
          trackId: track.track_id,
          position: resumeAt,
        };
      }
      const ok = await attemptPlayCandidate(list[index], track, sessionId);
      if (!ok && sessionId === loadSessionIdRef.current) {
        setIsBuffering(false);
        setPlaybackError('Selected stream mirror failed to load.');
      }
    },
    [attemptPlayCandidate]
  );

  const activeCandidate =
    activeCandidateIndex >= 0 && activeCandidateIndex < availableCandidates.length
      ? availableCandidates[activeCandidateIndex]
      : null;

  return {
    currentTrack,
    queue,
    currentIndex,
    isPlaying,
    isBuffering,
    isPreviewMode,
    currentTime,
    duration,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    playbackError,
    availableCandidates,
    activeCandidateIndex,
    activeCandidate,
    switchToCandidate,
    sleepTimerEndsAt,
    sleepAfterTrack,
    sleepRemainingSeconds,
    setSleepTimerMinutes,
    playTrack,
    playQueue,
    playIndex,
    togglePlay,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    addToQueue,
    playNext,
    removeFromQueue,
    moveQueueItem,
    clearUpcomingQueue,
    ensureAudioGraphAttached,
    getFrequencyData,
    dismissError: () => setPlaybackError(null),
  };
}
