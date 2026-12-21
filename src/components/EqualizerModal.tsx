import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import {
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  type EqualizerBands,
  type EqualizerPresetId,
  clampEqDb,
  getPresetBands,
  getPresetLabel,
  matchPresetFromBands,
} from '../services/equalizer';

interface EqualizerModalProps {
  open: boolean;
  enabled: boolean;
  preset: EqualizerPresetId;
  bands: EqualizerBands;
  onChange: (next: {
    equalizerEnabled: boolean;
    equalizerPreset: EqualizerPresetId;
    equalizerBands: EqualizerBands;
  }) => void;
  onClose: () => void;
}

function buildCurvePath(bands: EqualizerBands, width: number, height: number): {
  linePath: string;
  areaPath: string;
  points: Array<{ x: number; y: number }>;
} {
  const padX = 24;
  const padY = 16;
  const usableW = width - padX * 2;
  const usableH = height - padY * 2;

  const points = bands.map((db, i) => {
    const x = padX + (usableW * i) / (bands.length - 1);
    const norm = (EQ_MAX_DB - db) / (EQ_MAX_DB - EQ_MIN_DB);
    const y = padY + norm * usableH;
    return { x, y };
  });

  if (points.length === 0) return { linePath: '', areaPath: '', points: [] };

  let linePath = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    linePath += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const midY = (padY + usableH / 2).toFixed(1);
  const last = points[points.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${midY} L ${points[0].x.toFixed(1)} ${midY} Z`;

  return { linePath, areaPath, points };
}

interface VerticalBandSliderProps {
  label: string;
  shortDesc: string;
  value: number;
  enabled: boolean;
  onChange: (nextVal: number) => void;
}

function VerticalBandSlider({
  label,
  shortDesc,
  value,
  enabled,
  onChange,
}: VerticalBandSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const rawDb = EQ_MIN_DB + ratio * (EQ_MAX_DB - EQ_MIN_DB);
    onChange(clampEqDb(rawDb));
  };

  const pct = ((value - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB)) * 100;
  const zeroPct = 50;
  const fillBottom = Math.min(pct, zeroPct);
  const fillHeight = Math.abs(pct - zeroPct);
  const formatted = value > 0 ? `+${value.toFixed(value % 1 === 0 ? 0 : 1)}` : value.toFixed(value % 1 === 0 ? 0 : 1);

  return (
    <div className="flex flex-col items-center gap-2.5 flex-1 min-w-0 select-none">
      <span
        className={`font-mono-num text-[11px] font-semibold transition-colors ${
          enabled && value !== 0 ? 'text-amber-300' : 'text-[#9CA3AF]'
        }`}
      >
        {formatted} dB
      </span>

      <div
        ref={trackRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          updateFromClientY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientY(e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        className="relative w-11 h-44 sm:h-48 flex items-center justify-center cursor-pointer touch-none"
      >
        {/* Rail */}
        <div className="relative w-1.5 h-full rounded-full bg-white/[0.1]">
          {/* Center 0 dB tick */}
          <div
            aria-hidden="true"
            className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 w-4 h-[1px] bg-white/25"
          />

          {/* Active fill relative to 0 dB */}
          <div
            aria-hidden="true"
            className={`absolute left-0 right-0 rounded-full transition-colors ${
              enabled ? 'bg-amber-400' : 'bg-white/30'
            }`}
            style={{
              bottom: `${fillBottom}%`,
              height: `${fillHeight}%`,
            }}
          />

          {/* Thumb */}
          <div
            aria-hidden="true"
            className={`absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-5 h-5 rounded-full shadow-lg border-2 transition-colors ${
              enabled
                ? 'bg-white border-amber-300 shadow-amber-500/20'
                : 'bg-zinc-400 border-zinc-600'
            }`}
            style={{ bottom: `${pct}%` }}
          />
        </div>

        {/* Accessible range input synced for keyboard users */}
        <input
          type="range"
          min={EQ_MIN_DB}
          max={EQ_MAX_DB}
          step={0.5}
          value={value}
          onChange={(e) => onChange(clampEqDb(parseFloat(e.target.value)))}
          aria-label={`${label} (${shortDesc}) gain in decibels`}
          className="sr-only"
        />
      </div>

      <div className="text-center leading-tight">
        <div className="font-mono-num text-[11px] font-semibold text-white">{label}</div>
        <div className="text-[10px] text-[#9CA3AF] truncate">{shortDesc}</div>
      </div>
    </div>
  );
}

export function EqualizerModal({
  open,
  enabled,
  preset,
  bands,
  onChange,
  onClose,
}: EqualizerModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const effectiveBands: EqualizerBands = useMemo(
    () => (enabled ? bands : [0, 0, 0, 0, 0]),
    [enabled, bands]
  );

  const curve = useMemo(() => buildCurvePath(effectiveBands, 420, 88), [effectiveBands]);

  if (!open) return null;

  const handleToggleEnabled = () => {
    onChange({
      equalizerEnabled: !enabled,
      equalizerPreset: preset,
      equalizerBands: bands,
    });
  };

  const handleSelectPreset = (nextPresetId: Exclude<EqualizerPresetId, 'custom'>) => {
    onChange({
      equalizerEnabled: true,
      equalizerPreset: nextPresetId,
      equalizerBands: getPresetBands(nextPresetId),
    });
  };

  const handleBandChange = (index: number, nextDb: number) => {
    const nextBands = [...bands] as EqualizerBands;
    nextBands[index] = nextDb;
    onChange({
      equalizerEnabled: true,
      equalizerPreset: matchPresetFromBands(nextBands),
      equalizerBands: nextBands,
    });
  };

  const handleReset = () => {
    onChange({
      equalizerEnabled: enabled,
      equalizerPreset: 'flat',
      equalizerBands: [0, 0, 0, 0, 0],
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Audio Equalizer"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#141414] border border-white/[0.1] shadow-2xl"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-white/[0.06] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                enabled
                  ? 'bg-amber-400/15 border-amber-300/35 text-amber-300'
                  : 'bg-white/[0.06] border-white/[0.08] text-[#9CA3AF]'
              }`}
            >
              <SlidersHorizontal size={16} />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white leading-tight">
                Equalizer
              </h2>
              <p className="text-[11px] text-[#9CA3AF] truncate">
                {enabled ? `${getPresetLabel(preset)} preset · 5-band active` : 'Bypassed · Flat output'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Toggle equalizer"
              onClick={handleToggleEnabled}
              className={`relative w-11 h-6 rounded-full transition-colors ${
                enabled ? 'bg-amber-400' : 'bg-white/[0.14]'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-black transition-transform ${
                  enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close equalizer"
              className="p-2 rounded-full text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5">
          {/* Live SVG Frequency Curve */}
          <div className="rounded-2xl bg-[#0A0A0A] border border-white/[0.07] px-3 pt-3 pb-2 overflow-hidden">
            <div className="flex items-center justify-between text-[10px] font-mono-num text-[#6B7280] px-1 mb-1">
              <span>+12 dB</span>
              <span>0 dB</span>
              <span>-12 dB</span>
            </div>
            <svg
              viewBox="0 0 420 88"
              className="w-full h-20"
              aria-hidden="true"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="eqAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={enabled ? '#FBBF24' : '#71717A'} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={enabled ? '#FBBF24' : '#71717A'} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <line
                x1="12"
                y1="44"
                x2="408"
                y2="44"
                stroke="rgba(255,255,255,0.12)"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
              <path d={curve.areaPath} fill="url(#eqAreaGrad)" />
              <path
                d={curve.linePath}
                fill="none"
                stroke={enabled ? '#FBBF24' : 'rgba(255,255,255,0.35)'}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              {curve.points.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r="4"
                  fill={enabled ? '#FFFFFF' : '#71717A'}
                  stroke={enabled ? '#FBBF24' : '#27272A'}
                  strokeWidth="2"
                />
              ))}
            </svg>
          </div>

          {/* Preset Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Presets
              </span>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9CA3AF] hover:text-white transition-colors"
              >
                <RotateCcw size={12} />
                <span>Reset Flat</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EQ_PRESETS.map((item) => {
                const active = enabled && preset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectPreset(item.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors border ${
                      active
                        ? 'bg-white text-black border-white'
                        : 'bg-[#1D1D1D] text-zinc-200 hover:bg-[#282828] border-white/[0.08]'
                    }`}
                  >
                    {item.name}
                  </button>
                );
              })}
              {preset === 'custom' && (
                <span className="px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-400/15 text-amber-300 border border-amber-300/35">
                  Custom
                </span>
              )}
            </div>
          </div>

          {/* 5 Vertical Sliders */}
          <div className="rounded-2xl bg-[#0E0E0E] border border-white/[0.06] px-2 sm:px-4 py-5 flex items-start justify-between gap-1 sm:gap-2">
            {EQ_BANDS.map((meta) => (
              <VerticalBandSlider
                key={meta.index}
                label={meta.label}
                shortDesc={meta.shortDesc}
                value={bands[meta.index]}
                enabled={enabled}
                onChange={(val) => handleBandChange(meta.index, val)}
              />
            ))}
          </div>

          <p className="text-[11px] text-[#6B7280] text-center">
            Auto-headroom is enabled to keep boosted frequencies clean without distortion.
          </p>
        </div>
      </div>
    </div>
  );
}
