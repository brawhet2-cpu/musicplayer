import { useEffect, useState } from 'react';
import {
  deriveFallbackTrackPalette,
  deriveSecondaryAccent,
  type AdaptiveTrackPalette,
} from '../shared/screenThemes';
import type { TrackItem } from '../shared/types';

const PALETTE_CACHE = new Map<string, AdaptiveTrackPalette>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const light = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function extractPaletteFromImage(img: HTMLImageElement): AdaptiveTrackPalette | null {
  const size = 24;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, size, size);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }

  // 12 hue buckets (30 deg each), weighted by chromatic vibrancy
  const buckets = Array.from({ length: 12 }, () => ({
    weight: 0,
    sinH: 0,
    cosH: 0,
    sSum: 0,
    lSum: 0,
  }));

  let totalWeight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 180) continue;
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    // Skip near-black, near-white, and dull grey pixels
    if (l < 0.08 || l > 0.92 || s < 0.14) continue;

    // Emphasize vivid mid-tones that make iconic album-art accents
    const midWeight = 1 - Math.abs(l - 0.52) * 1.35;
    const weight = Math.max(0.05, s * s * Math.max(0.15, midWeight));
    const idx = Math.floor(((h % 360) + 360) % 360 / 30) % 12;
    const rad = (h * Math.PI) / 180;
    buckets[idx].weight += weight;
    buckets[idx].sinH += Math.sin(rad) * weight;
    buckets[idx].cosH += Math.cos(rad) * weight;
    buckets[idx].sSum += s * weight;
    buckets[idx].lSum += l * weight;
    totalWeight += weight;
  }

  if (totalWeight < 0.5) {
    return null;
  }

  const ranked = buckets
    .map((b, idx) => ({ ...b, idx }))
    .filter((b) => b.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  const primary = ranked[0];
  const primaryHue = ((Math.atan2(primary.sinH, primary.cosH) * 180) / Math.PI + 360) % 360;
  const primarySat = Math.max(0.62, Math.min(0.88, primary.sSum / primary.weight + 0.14));
  const primaryLight = Math.max(0.58, Math.min(0.68, primary.lSum / primary.weight * 0.45 + 0.4));

  // Pick a distinct secondary hue at least ~45 deg away if present in the cover
  const distinctSecondary = ranked.slice(1).find((b) => {
    if (b.weight < primary.weight * 0.18) return false;
    const h = ((Math.atan2(b.sinH, b.cosH) * 180) / Math.PI + 360) % 360;
    const diff = Math.min(Math.abs(h - primaryHue), 360 - Math.abs(h - primaryHue));
    return diff >= 38;
  });

  const accent = hslToHex(primaryHue, primarySat, primaryLight);
  let accentSecondary: string;
  if (distinctSecondary) {
    const secHue =
      ((Math.atan2(distinctSecondary.sinH, distinctSecondary.cosH) * 180) / Math.PI + 360) % 360;
    const secSat = Math.max(
      0.58,
      Math.min(0.86, distinctSecondary.sSum / distinctSecondary.weight + 0.12)
    );
    accentSecondary = hslToHex(secHue, secSat, 0.64);
  } else {
    accentSecondary = deriveSecondaryAccent(accent);
  }

  // Deep atmospheric dark canvas & tile surfaces gently tinted to the artwork's primary hue
  const canvasBg = hslToHex(primaryHue, Math.min(0.46, primarySat * 0.52), 0.052);
  const tileBg = hslToHex(primaryHue, Math.min(0.42, primarySat * 0.46), 0.105);

  return { accent, accentSecondary, canvasBg, tileBg };
}

/**
 * Extracts a harmonious dark-stage color palette from the currently playing track's artwork
 * via the safe allowlisted `/api/cover-proxy` endpoint (zero per-frame overhead, cached per URL).
 */
export function useAdaptiveTrackPalette(
  track: TrackItem | null,
  enabled: boolean
): AdaptiveTrackPalette | null {
  const [palette, setPalette] = useState<AdaptiveTrackPalette | null>(null);

  useEffect(() => {
    if (!enabled || !track) {
      setPalette(null);
      return;
    }

    const fallback = deriveFallbackTrackPalette(track);
    const thumb = track.thumbnailUrl?.trim() ?? '';
    if (!thumb || !thumb.startsWith('https://')) {
      setPalette(fallback);
      return;
    }

    const cached = PALETTE_CACHE.get(thumb);
    if (cached) {
      setPalette(cached);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    img.onload = () => {
      if (cancelled) return;
      const extracted = extractPaletteFromImage(img) ?? fallback;
      if (PALETTE_CACHE.size > 120) {
        const oldest = PALETTE_CACHE.keys().next().value;
        if (oldest) PALETTE_CACHE.delete(oldest);
      }
      PALETTE_CACHE.set(thumb, extracted);
      setPalette(extracted);
    };

    img.onerror = () => {
      if (cancelled) return;
      setPalette(fallback);
    };

    img.src = `/api/cover-proxy?url=${encodeURIComponent(thumb)}`;

    return () => {
      cancelled = true;
    };
  }, [enabled, track?.id, track?.thumbnailUrl, track?.title, track?.artist]);

  return enabled ? palette : null;
}
