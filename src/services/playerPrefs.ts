import {
  type EqualizerBands,
  type EqualizerPresetId,
  EQ_PRESETS,
  normalizeEqBands,
} from './equalizer';

export type AudioQuality = 'high' | 'saver';
export type CrossfadeSeconds = 0 | 3 | 6;
export type StorageCapMb = 0 | 250 | 500 | 1000;

export interface PlayerPreferences {
  audioQuality: AudioQuality;
  crossfadeSeconds: CrossfadeSeconds;
  offlineMode: boolean;
  storageCapMb: StorageCapMb;
  equalizerEnabled: boolean;
  equalizerPreset: EqualizerPresetId;
  equalizerBands: EqualizerBands;
}

const PREFS_KEY = 'musicka_player_prefs_v1';

const DEFAULT_PREFS: PlayerPreferences = {
  audioQuality: 'high',
  crossfadeSeconds: 0,
  offlineMode: false,
  storageCapMb: 500,
  equalizerEnabled: false,
  equalizerPreset: 'flat',
  equalizerBands: [0, 0, 0, 0, 0],
};

function isValidPresetId(value: unknown): value is EqualizerPresetId {
  return value === 'custom' || EQ_PRESETS.some((p) => p.id === value);
}

export function readPlayerPreferences(): PlayerPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS, equalizerBands: [...DEFAULT_PREFS.equalizerBands] };
    const parsed = JSON.parse(raw) as Partial<PlayerPreferences>;
    return {
      audioQuality: parsed.audioQuality === 'saver' ? 'saver' : 'high',
      crossfadeSeconds:
        parsed.crossfadeSeconds === 3 || parsed.crossfadeSeconds === 6 ? parsed.crossfadeSeconds : 0,
      offlineMode: Boolean(parsed.offlineMode),
      storageCapMb:
        parsed.storageCapMb === 0 ||
        parsed.storageCapMb === 250 ||
        parsed.storageCapMb === 500 ||
        parsed.storageCapMb === 1000
          ? parsed.storageCapMb
          : 500,
      equalizerEnabled: Boolean(parsed.equalizerEnabled),
      equalizerPreset: isValidPresetId(parsed.equalizerPreset) ? parsed.equalizerPreset : 'flat',
      equalizerBands: normalizeEqBands(parsed.equalizerBands),
    };
  } catch {
    return { ...DEFAULT_PREFS, equalizerBands: [...DEFAULT_PREFS.equalizerBands] };
  }
}

export function writePlayerPreferences(next: PlayerPreferences): PlayerPreferences {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}
