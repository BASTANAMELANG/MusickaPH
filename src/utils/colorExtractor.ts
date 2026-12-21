export interface AdaptivePalette {
  dominantRgb: string; // e.g. "212, 86, 114"
  darkBg: string; // Deep darkened background stop
  midBg: string; // Tinted mid-tone background stop
  topTint: string; // Subtle top atmospheric tint
  accent: string; // Bright accent for scrubber/active states
  glow: string; // Soft glow rgba
}

const DEFAULT_PALETTE: AdaptivePalette = {
  dominantRgb: '245, 158, 11',
  darkBg: '#000000',
  midBg: '#17120B',
  topTint: '#261C0F',
  accent: '#FBBF24',
  glow: 'rgba(245, 158, 11, 0.28)',
};

const paletteCache = new Map<string, AdaptivePalette>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return [h * 360, s * 100, l * 100];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (h < 60) {
    r1 = c;
    g1 = x;
  } else if (h < 120) {
    r1 = x;
    g1 = c;
  } else if (h < 180) {
    g1 = c;
    b1 = x;
  } else if (h < 240) {
    g1 = x;
    b1 = c;
  } else if (h < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

function buildPaletteFromHsl(hue: number, sat: number): AdaptivePalette {
  const clampedSat = Math.max(24, Math.min(68, sat));
  const [dr, dg, db] = hslToRgb(hue, Math.min(48, clampedSat * 0.72), 7);
  const [mr, mg, mb] = hslToRgb(hue, Math.min(54, clampedSat * 0.85), 14);
  const [tr, tg, tb] = hslToRgb(hue, Math.min(58, clampedSat * 0.92), 21);
  const [ar, ag, ab] = hslToRgb(hue, Math.max(58, Math.min(84, clampedSat + 16)), 66);

  return {
    dominantRgb: `${ar}, ${ag}, ${ab}`,
    darkBg: `rgb(${dr}, ${dg}, ${db})`,
    midBg: `rgb(${mr}, ${mg}, ${mb})`,
    topTint: `rgb(${tr}, ${tg}, ${tb})`,
    accent: `rgb(${ar}, ${ag}, ${ab})`,
    glow: `rgba(${ar}, ${ag}, ${ab}, 0.34)`,
  };
}

function fallbackPaletteFromSeed(seedStr: string): AdaptivePalette {
  if (!seedStr) return DEFAULT_PALETTE;
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) | 0;
  }
  const hue = Math.abs(hash) % 360;
  const sat = 42 + (Math.abs(hash >> 4) % 24);
  return buildPaletteFromHsl(hue, sat);
}

export async function extractArtworkPalette(
  artworkUrl: string,
  fallbackSeed = ''
): Promise<AdaptivePalette> {
  if (!artworkUrl) {
    return fallbackPaletteFromSeed(fallbackSeed);
  }

  const cached = paletteCache.get(artworkUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    let settled = false;
    const finish = (palette: AdaptivePalette) => {
      if (settled) return;
      settled = true;
      paletteCache.set(artworkUrl, palette);
      resolve(palette);
    };

    const timer = setTimeout(() => {
      finish(fallbackPaletteFromSeed(fallbackSeed || artworkUrl));
    }, 3200);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(fallbackPaletteFromSeed(fallbackSeed || artworkUrl));
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Bucket hues in 15-degree sectors weighted by saturation & mid-range luminance
        const buckets = new Array(24).fill(0) as number[];
        const satSum = new Array(24).fill(0) as number[];
        const countSum = new Array(24).fill(0) as number[];
        let totalWeight = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const [h, s, l] = rgbToHsl(r, g, b);

          if (l < 10 || l > 88) continue;
          const satWeight = s < 14 ? 0.15 : Math.pow(s / 100, 1.35) * 3;
          const lumWeight = 1 - Math.abs(l - 50) / 60;
          const weight = Math.max(0.05, satWeight * Math.max(0.2, lumWeight));

          const bucket = Math.min(23, Math.floor(h / 15));
          buckets[bucket] += weight;
          satSum[bucket] += s * weight;
          countSum[bucket] += weight;
          totalWeight += weight;
        }

        if (totalWeight <= 0) {
          finish(fallbackPaletteFromSeed(fallbackSeed || artworkUrl));
          return;
        }

        let bestIdx = 0;
        for (let i = 1; i < buckets.length; i++) {
          if (buckets[i] > buckets[bestIdx]) {
            bestIdx = i;
          }
        }

        const dominantHue = bestIdx * 15 + 7.5;
        const avgSat = countSum[bestIdx] > 0 ? satSum[bestIdx] / countSum[bestIdx] : 46;
        finish(buildPaletteFromHsl(dominantHue, avgSat));
      } catch {
        // Canvas tainted by CORS on external artwork host -> deterministic jewel tone
        finish(fallbackPaletteFromSeed(fallbackSeed || artworkUrl));
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      finish(fallbackPaletteFromSeed(fallbackSeed || artworkUrl));
    };

    img.src = artworkUrl;
  });
}
