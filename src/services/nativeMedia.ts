import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';

export interface NativeMediaPlaybackPayload {
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string;
  duration: number;
  position: number;
  isPlaying: boolean;
}

export interface NativeWidgetStatePayload {
  trackId: string;
  title: string;
  artist: string;
  artworkUrl?: string;
  duration: number;
  position: number;
  isPlaying: boolean;
  lyricsPrev: string;
  lyricsCurrent: string;
  lyricsNext: string;
  lyricsMode: 'synced' | 'plain' | 'none';
}

export interface NativeQueueItem {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string;
  streamUrl: string;
  durationMs: number;
}

export interface NativeMediaActionEvent {
  action: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'seekto';
  seekTime?: number;
}

export interface NativeMediaStateEvent {
  trackId: string;
  index: number;
  isPlaying: boolean;
  isBuffering: boolean;
  position: number;
  duration: number;
  speed: number;
}

export interface NativeMediaErrorEvent {
  message: string;
}

interface MusickaMediaPlugin {
  updatePlayback(options: NativeMediaPlaybackPayload): Promise<void>;
  updateWidgetState(options: NativeWidgetStatePayload): Promise<void>;
  setQueue(options: {
    tracks: NativeQueueItem[];
    startIndex: number;
    position?: number;
    autoPlay?: boolean;
  }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(options: { position: number }): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  setSpeed(options: { speed: number }): Promise<void>;
  setSleepTimer(options: { minutes?: number; endOfTrack?: boolean }): Promise<void>;
  stopPlayback(): Promise<void>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  downloadAndInstallApk(options: { url: string }): Promise<{ started: boolean }>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (event: NativeMediaActionEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'stateChange',
    listenerFunc: (event: NativeMediaStateEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'error',
    listenerFunc: (event: NativeMediaErrorEvent) => void
  ): Promise<PluginListenerHandle>;
}

const MusickaMedia = registerPlugin<MusickaMediaPlugin>('MusickaMedia');

function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function updateNativeMediaState(
  payload: NativeMediaPlaybackPayload
): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MusickaMedia.updatePlayback(payload);
  } catch {
    // Ignore when native plugin is unavailable
  }
}

export async function updateNativeWidgetState(
  payload: NativeWidgetStatePayload
): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MusickaMedia.updateWidgetState(payload);
  } catch {
    // Ignore when native plugin is unavailable
  }
}

export async function setNativeQueue(
  tracks: NativeQueueItem[],
  startIndex: number,
  position = 0,
  autoPlay = true
): Promise<void> {
  if (!isNativeAndroid() || tracks.length === 0) return;
  try {
    await MusickaMedia.setQueue({ tracks, startIndex, position, autoPlay });
  } catch {
    // Ignore when native plugin is unavailable
  }
}

export async function nativePlay(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MusickaMedia.play();
  } catch {}
}

export async function nativePause(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MusickaMedia.pause();
  } catch {}
}

export async function nativeSeek(position: number): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MusickaMedia.seek({ position });
  } catch {}
}

export async function setNativeSpeed(speed: number): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MusickaMedia.setSpeed({ speed });
  } catch {}
}

export async function setNativeSleepTimer(
  minutes: number | null,
  endOfTrack = false
): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MusickaMedia.setSleepTimer({
      minutes: minutes === null ? -1 : minutes,
      endOfTrack,
    });
  } catch {}
}

export async function stopNativeMediaService(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await MusickaMedia.stopPlayback();
  } catch {
    // Ignore when native plugin is unavailable
  }
}

export async function requestNativeNotificationPermission(): Promise<boolean> {
  if (!isNativeAndroid()) return true;
  try {
    const res = await MusickaMedia.requestNotificationPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function downloadAndInstallNativeApk(url: string): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  const res = await MusickaMedia.downloadAndInstallApk({ url });
  return Boolean(res?.started);
}

export async function addNativeMediaActionListener(
  handler: (event: NativeMediaActionEvent) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await MusickaMedia.addListener('mediaAction', handler);
  } catch {
    return null;
  }
}

export async function addNativeStateChangeListener(
  handler: (event: NativeMediaStateEvent) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await MusickaMedia.addListener('stateChange', handler);
  } catch {
    return null;
  }
}

export async function addNativeErrorListener(
  handler: (event: NativeMediaErrorEvent) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await MusickaMedia.addListener('error', handler);
  } catch {
    return null;
  }
}
