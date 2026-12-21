import { isConfiguredApiUrl, isDocumentSameOriginUrl } from '../config/api';

export type EqualizerPresetId =
  | 'flat'
  | 'bass-boost'
  | 'vocal'
  | 'electronic'
  | 'acoustic'
  | 'rock'
  | 'late-night'
  | 'custom';

export type EqualizerBands = [number, number, number, number, number];

export interface EqualizerBandMeta {
  index: number;
  freq: number;
  label: string;
  shortDesc: string;
  type: BiquadFilterType;
  q: number;
}

export const EQ_BANDS: EqualizerBandMeta[] = [
  { index: 0, freq: 60, label: '60 Hz', shortDesc: 'Sub Bass', type: 'lowshelf', q: 0.7 },
  { index: 1, freq: 230, label: '230 Hz', shortDesc: 'Warmth', type: 'peaking', q: 1.0 },
  { index: 2, freq: 910, label: '910 Hz', shortDesc: 'Vocals', type: 'peaking', q: 1.0 },
  { index: 3, freq: 3600, label: '3.6 kHz', shortDesc: 'Presence', type: 'peaking', q: 1.0 },
  { index: 4, freq: 14000, label: '14 kHz', shortDesc: 'Air', type: 'highshelf', q: 0.7 },
];

export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;

export interface EqualizerPreset {
  id: Exclude<EqualizerPresetId, 'custom'>;
  name: string;
  bands: EqualizerBands;
}

export const EQ_PRESETS: EqualizerPreset[] = [
  { id: 'flat', name: 'Flat', bands: [0, 0, 0, 0, 0] },
  { id: 'bass-boost', name: 'Bass Boost', bands: [6, 4, 0, 1, 2] },
  { id: 'vocal', name: 'Vocal', bands: [-2, -1, 4, 3, 1] },
  { id: 'electronic', name: 'Electronic', bands: [5, 2, -1, 3, 4] },
  { id: 'acoustic', name: 'Acoustic', bands: [3, 2, 1, 3, 2] },
  { id: 'rock', name: 'Rock', bands: [4, 2, -2, 3, 4] },
  { id: 'late-night', name: 'Late Night', bands: [-3, 2, 3, -1, -3] },
];

export function clampEqDb(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, Math.round(value * 2) / 2));
}

export function normalizeEqBands(bands?: number[]): EqualizerBands {
  if (!Array.isArray(bands) || bands.length !== 5) return [0, 0, 0, 0, 0];
  return [
    clampEqDb(bands[0]),
    clampEqDb(bands[1]),
    clampEqDb(bands[2]),
    clampEqDb(bands[3]),
    clampEqDb(bands[4]),
  ];
}

export function getPresetBands(presetId: EqualizerPresetId): EqualizerBands {
  const match = EQ_PRESETS.find((p) => p.id === presetId);
  return match ? ([...match.bands] as EqualizerBands) : [0, 0, 0, 0, 0];
}

export function getPresetLabel(presetId: EqualizerPresetId): string {
  if (presetId === 'custom') return 'Custom';
  return EQ_PRESETS.find((p) => p.id === presetId)?.name ?? 'Flat';
}

export function matchPresetFromBands(bands: EqualizerBands): EqualizerPresetId {
  for (const preset of EQ_PRESETS) {
    if (preset.bands.every((val, idx) => Math.abs(val - bands[idx]) < 0.01)) {
      return preset.id;
    }
  }
  return 'custom';
}

export function isSameOriginAudioUrl(url: string): boolean {
  return isDocumentSameOriginUrl(url);
}

/**
 * Returns true when an audio URL can safely be used with Web Audio / fetch CORS:
 * either same-origin (web or blob:) or hosted on the configured VITE_API_BASE_URL backend.
 */
export function isCorsEnabledAudioUrl(url: string): boolean {
  return isDocumentSameOriginUrl(url) || isConfiguredApiUrl(url);
}

/**
 * Lazily wraps a single persistent HTMLAudioElement in a Web Audio API
 * 5-band BiquadFilter chain with automatic preamp headroom and a real-time
 * AnalyserNode for subtle audio-reactive visuals.
 */
export class AudioEqualizerEngine {
  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private preampGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private attachedAudio: HTMLAudioElement | null = null;
  private enabled = false;
  private bands: EqualizerBands = [0, 0, 0, 0, 0];

  ensureAttached(audio: HTMLAudioElement): boolean {
    if (this.attachedAudio === audio && this.ctx && this.filters.length === EQ_BANDS.length) {
      return true;
    }
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);
      const preamp = ctx.createGain();
      preamp.gain.value = 1;

      const filters = EQ_BANDS.map((meta) => {
        const filter = ctx.createBiquadFilter();
        filter.type = meta.type;
        filter.frequency.value = meta.freq;
        filter.Q.value = meta.q;
        filter.gain.value = 0;
        return filter;
      });

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      analyser.minDecibels = -85;
      analyser.maxDecibels = -18;

      source.connect(preamp);
      let node: AudioNode = preamp;
      for (const filter of filters) {
        node.connect(filter);
        node = filter;
      }
      node.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.source = source;
      this.preampGain = preamp;
      this.filters = filters;
      this.analyser = analyser;
      this.attachedAudio = audio;
      this.applySettings(this.enabled, this.bands);
      return true;
    } catch {
      return false;
    }
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  getFrequencyBinCount(): number {
    return this.analyser?.frequencyBinCount ?? 64;
  }

  sampleFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.ctx || this.ctx.state !== 'running') {
      return false;
    }
    try {
      this.analyser.getByteFrequencyData(target);
      return true;
    } catch {
      return false;
    }
  }

  applySettings(enabled: boolean, bands: EqualizerBands): void {
    this.enabled = enabled;
    this.bands = [...bands] as EqualizerBands;

    const ctx = this.ctx;
    if (!ctx || this.filters.length !== EQ_BANDS.length || !this.preampGain) return;

    const now = ctx.currentTime;
    const maxBoost = enabled ? Math.max(0, ...bands) : 0;
    // Gentle headroom trim so positive EQ boosts do not digitally clip
    const preampDb = -Math.min(6, maxBoost * 0.65);
    const preampLinear = Math.pow(10, preampDb / 20);

    try {
      this.preampGain.gain.setTargetAtTime(preampLinear, now, 0.025);
      for (let i = 0; i < this.filters.length; i += 1) {
        const targetDb = enabled ? clampEqDb(bands[i]) : 0;
        this.filters[i].gain.setTargetAtTime(targetDb, now, 0.025);
      }
    } catch {
      this.preampGain.gain.value = preampLinear;
      for (let i = 0; i < this.filters.length; i += 1) {
        this.filters[i].gain.value = enabled ? clampEqDb(bands[i]) : 0;
      }
    }
  }

  dispose(): void {
    try {
      this.source?.disconnect();
      this.preampGain?.disconnect();
      for (const f of this.filters) f.disconnect();
      this.analyser?.disconnect();
      if (this.ctx && this.ctx.state !== 'closed') {
        void this.ctx.close().catch(() => {});
      }
    } catch {
      // Ignore Web Audio teardown errors
    }
    this.ctx = null;
    this.source = null;
    this.preampGain = null;
    this.analyser = null;
    this.filters = [];
    this.attachedAudio = null;
  }
}
