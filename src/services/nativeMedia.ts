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

export interface NativeMediaActionEvent {
  action: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'seekto';
  seekTime?: number;
}

interface MusickaMediaPlugin {
  updatePlayback(options: NativeMediaPlaybackPayload): Promise<void>;
  stopPlayback(): Promise<void>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (event: NativeMediaActionEvent) => void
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
