import { useEffect, useMemo, useRef } from 'react';

interface AudioVisualizerProps {
  isPlaying: boolean;
  accentColor?: string;
  barCount?: number;
  className?: string;
  onEnsureReady?: () => boolean;
  getFrequencyData?: (target: Uint8Array<ArrayBuffer>) => boolean;
}

const FFT_BINS = 64;
const IDLE_LEVEL = 0.14;

/**
 * Subtle real-time frequency bars driven directly by a Web Audio AnalyserNode.
 * Mutates bar transforms in requestAnimationFrame to avoid per-frame React renders.
 * Settles smoothly to a calm baseline when paused or when audio data is unavailable.
 */
export function AudioVisualizer({
  isPlaying,
  accentColor = '#FBBF24',
  barCount = 24,
  className = 'h-6',
  onEnsureReady,
  getFrequencyData,
}: AudioVisualizerProps) {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const levelsRef = useRef<number[]>([]);
  const binsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  const barIndices = useMemo(() => Array.from({ length: barCount }, (_, i) => i), [barCount]);

  // Precompute symmetric logarithmic bin ranges so vocals and bass move cleanly across bars
  const binMap = useMemo(() => {
    const half = Math.ceil(barCount / 2);
    const maxUsefulBin = Math.floor(FFT_BINS * 0.72);
    return barIndices.map((idx) => {
      const distFromCenter = Math.abs(idx - (barCount - 1) / 2);
      const norm = half > 1 ? distFromCenter / (half - 0.5) : 0;
      const startFloat = Math.pow(norm, 1.45) * (maxUsefulBin - 3);
      const start = Math.max(0, Math.min(maxUsefulBin - 2, Math.floor(startFloat)));
      const end = Math.max(start + 1, Math.min(maxUsefulBin, start + Math.max(1, Math.round(1 + norm * 3))));
      // Gentle center weighting for a calm, balanced silhouette
      const weight = 0.72 + (1 - norm) * 0.34;
      return { start, end, weight };
    });
  }, [barCount, barIndices]);

  useEffect(() => {
    if (levelsRef.current.length !== barCount) {
      levelsRef.current = Array.from({ length: barCount }, () => IDLE_LEVEL);
    }
  }, [barCount]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const applyBarStyle = (idx: number, level: number, active: boolean) => {
      const el = barRefs.current[idx];
      if (!el) return;
      el.style.transform = `scaleY(${level.toFixed(3)})`;
      el.style.opacity = active ? (0.34 + level * 0.62).toFixed(3) : '0.26';
    };

    if (!getFrequencyData || prefersReducedMotion || !isPlaying) {
      // Smoothly return bars to calm flat baseline when paused or reduced motion is preferred
      for (let i = 0; i < barCount; i += 1) {
        levelsRef.current[i] = IDLE_LEVEL;
        applyBarStyle(i, IDLE_LEVEL, false);
      }
      return;
    }

    onEnsureReady?.();

    if (!binsRef.current || binsRef.current.length !== FFT_BINS) {
      binsRef.current = new Uint8Array(new ArrayBuffer(FFT_BINS));
    }

    let rafId = 0;
    let cancelled = false;
    let lastEnsureAttempt = 0;

    const tick = (now: number) => {
      if (cancelled) return;
      const bins = binsRef.current!;
      let hasData = getFrequencyData(bins);

      if (!hasData && now - lastEnsureAttempt > 1200) {
        lastEnsureAttempt = now;
        onEnsureReady?.();
        hasData = getFrequencyData(bins);
      }

      if (hasData) {
        for (let i = 0; i < barCount; i += 1) {
          const { start, end, weight } = binMap[i];
          let sum = 0;
          let count = 0;
          for (let b = start; b < end; b += 1) {
            sum += bins[b];
            count += 1;
          }
          const avg = count > 0 ? sum / (count * 255) : 0;
          // Mild power curve keeps quiet passages delicate and beats expressive
          const shaped = Math.pow(Math.min(1, avg * 1.28), 1.15) * weight;
          const target = Math.max(IDLE_LEVEL, Math.min(1, IDLE_LEVEL + shaped * (1 - IDLE_LEVEL)));
          const prev = levelsRef.current[i] ?? IDLE_LEVEL;
          // Fast attack, smooth release
          const smoothing = target > prev ? 0.36 : 0.14;
          const next = prev + (target - prev) * smoothing;
          levelsRef.current[i] = next;
          applyBarStyle(i, next, next > IDLE_LEVEL + 0.03);
        }
      } else {
        // Real audio data unavailable (e.g. non-CORS stream): settle cleanly without faking motion
        for (let i = 0; i < barCount; i += 1) {
          const prev = levelsRef.current[i] ?? IDLE_LEVEL;
          const next = prev + (IDLE_LEVEL - prev) * 0.18;
          levelsRef.current[i] = next;
          applyBarStyle(i, next, false);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [isPlaying, barCount, binMap, getFrequencyData, onEnsureReady]);

  return (
    <div
      aria-hidden="true"
      className={`flex items-center justify-center gap-[3px] select-none pointer-events-none ${className}`}
    >
      {barIndices.map((idx) => (
        <span
          key={idx}
          ref={(el) => {
            barRefs.current[idx] = el;
          }}
          className="w-[2.5px] sm:w-[3px] h-full rounded-full origin-center will-change-transform transition-opacity duration-200"
          style={{
            backgroundColor: accentColor,
            transform: `scaleY(${IDLE_LEVEL})`,
            opacity: 0.26,
          }}
        />
      ))}
    </div>
  );
}
