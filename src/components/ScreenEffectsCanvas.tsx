import { useEffect, useRef } from 'react';
import { deriveSecondaryAccent, isValidHexColor, mixHex } from '../shared/screenThemes';
import type { ScreenEffectsConfig, ScreenEffectType } from '../shared/types';

interface ScreenEffectsCanvasProps {
  config: ScreenEffectsConfig;
  isPlaying: boolean;
  accentColor?: string;
  accentSecondary?: string;
  beatBpm?: number;
  compact?: boolean;
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  rotation: number;
  rotSpeed: number;
  phase: number;
  phaseSpeed: number;
  depth: number;
  color: string;
  shape: number;
}

const AUTUMN_COLORS = ['#EA7B3C', '#D95B38', '#F2AE44', '#C94B3A', '#E6B85C'];
const SAKURA_COLORS = ['#FCE7F3', '#FBCFE8', '#F9A8D4', '#FDE2E4'];
const RAINBOW_COLORS = ['#2DD4BF', '#38BDF8', '#A78BFA', '#F472B6', '#FBBF24', '#34D399'];

function buildPalette(
  type: ScreenEffectType,
  accentColor: string,
  accentSecondary?: string,
  colorOverride?: string | null
): string[] {
  if (colorOverride === 'rainbow') return RAINBOW_COLORS;
  if (isValidHexColor(colorOverride)) {
    const primary = colorOverride.trim();
    const secondary = deriveSecondaryAccent(primary);
    return [primary, secondary, mixHex(primary, '#FFFFFF', 0.32), mixHex(secondary, '#FFFFFF', 0.25)];
  }
  const primary = isValidHexColor(accentColor) ? accentColor.trim() : '#F5F5F7';
  const secondary = isValidHexColor(accentSecondary)
    ? accentSecondary.trim()
    : deriveSecondaryAccent(primary);
  const softPrimary = mixHex(primary, '#FFFFFF', 0.34);
  const softSecondary = mixHex(secondary, '#FFFFFF', 0.26);

  if (type === 'bokeh' || type === 'ambient-glow' || type === 'ribbons') {
    return [primary, secondary, softPrimary, softSecondary];
  }
  if (type === 'dust' || type === 'geometric') {
    return [primary, secondary, softPrimary, '#F5F5F7'];
  }
  if (type === 'leaves') return AUTUMN_COLORS;
  if (type === 'sakura') return SAKURA_COLORS;
  if (type === 'fireflies') return [primary, secondary, softPrimary, mixHex(primary, '#FEF3C7', 0.35)];
  if (type === 'stars') return ['#F5F5F7', softPrimary, primary, softSecondary];
  if (type === 'rain') return [softPrimary, primary, secondary];
  return ['#F5F5F7', mixHex('#F5F5F7', primary, 0.16)];
}

function targetCount(
  type: ScreenEffectType,
  intensity: ScreenEffectsConfig['intensity'],
  compact: boolean
): number {
  if (type === 'none') return 0;
  let base = 30;
  if (type === 'ambient-glow') {
    base = intensity === 'low' ? 4 : intensity === 'medium' ? 6 : 9;
  } else if (type === 'ribbons') {
    base = intensity === 'low' ? 3 : intensity === 'medium' ? 5 : 7;
  } else if (type === 'geometric') {
    base = intensity === 'low' ? 12 : intensity === 'medium' ? 20 : 30;
  } else if (type === 'bokeh') {
    base = intensity === 'low' ? 10 : intensity === 'medium' ? 17 : 26;
  } else if (type === 'dust') {
    base = intensity === 'low' ? 18 : intensity === 'medium' ? 34 : 52;
  } else if (type === 'rain') {
    base = intensity === 'low' ? 24 : intensity === 'medium' ? 42 : 64;
  } else if (type === 'stars') {
    base = intensity === 'low' ? 22 : intensity === 'medium' ? 38 : 58;
  } else if (type === 'leaves' || type === 'sakura') {
    base = intensity === 'low' ? 12 : intensity === 'medium' ? 22 : 34;
  } else {
    base = intensity === 'low' ? 18 : intensity === 'medium' ? 32 : 50;
  }
  return compact ? Math.max(4, Math.round(base * 0.45)) : base;
}

function createParticle(
  type: ScreenEffectType,
  w: number,
  h: number,
  randomY: boolean,
  palette: string[],
  index = 0
): Particle {
  const depth = 0.45 + Math.random() * 0.85;
  const x = Math.random() * w;
  const color = palette[Math.floor(Math.random() * palette.length)];
  const y = randomY
    ? Math.random() * h
    : type === 'fireflies' ||
        type === 'bokeh' ||
        type === 'dust' ||
        type === 'ambient-glow' ||
        type === 'ribbons' ||
        type === 'geometric'
      ? Math.random() * h
      : -18 - Math.random() * 40;

  if (type === 'ambient-glow') {
    const minDim = Math.max(120, Math.min(w, h));
    return {
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 14,
      vy: (Math.random() - 0.5) * 10,
      size: minDim * (0.24 + depth * 0.2),
      alpha: 0.08 + Math.random() * 0.07,
      rotation: 0,
      rotSpeed: 0,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 0.35 + Math.random() * 0.45,
      depth,
      color: palette[index % palette.length],
      shape: 0,
    };
  }

  if (type === 'ribbons') {
    return {
      x: 0,
      y: h * (0.18 + ((index + 0.5) / 7) * 0.64),
      vx: 0,
      vy: 0,
      size: 16 + depth * 28,
      alpha: 0.14 + Math.random() * 0.12,
      rotation: 0,
      rotSpeed: 0,
      phase: index * 1.15 + Math.random() * 1.2,
      phaseSpeed: 0.55 + Math.random() * 0.45,
      depth,
      color: palette[index % palette.length],
      shape: index % 2,
    };
  }

  if (type === 'geometric') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 14,
      vy: -(7 + depth * 14),
      size: 5 + depth * 11,
      alpha: 0.16 + Math.random() * 0.24,
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.7,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 0.7 + Math.random() * 0.9,
      depth,
      color,
      shape: Math.floor(Math.random() * 3), // 0: diamond, 1: triangle, 2: ring
    };
  }

  if (type === 'bokeh') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 12,
      vy: -(6 + depth * 11),
      size: 14 + depth * 28,
      alpha: 0.07 + Math.random() * 0.12,
      rotation: 0,
      rotSpeed: 0,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 0.5 + Math.random() * 0.7,
      depth,
      color,
      shape: 0,
    };
  }

  if (type === 'dust') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 14,
      vy: -(5 + depth * 13),
      size: 1.1 + depth * 2.0,
      alpha: 0.2 + Math.random() * 0.42,
      rotation: 0,
      rotSpeed: 0,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 0.9 + Math.random() * 1.3,
      depth,
      color,
      shape: 0,
    };
  }

  if (type === 'snow') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 14,
      vy: 24 + depth * 40,
      size: 1.6 + depth * 3.0,
      alpha: 0.35 + depth * 0.52,
      rotation: 0,
      rotSpeed: 0,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 0.8 + Math.random() * 1.1,
      depth,
      color,
      shape: 0,
    };
  }

  if (type === 'leaves') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 20,
      vy: 26 + depth * 36,
      size: 6.5 + depth * 6.5,
      alpha: 0.55 + depth * 0.4,
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 2.0,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 1.2 + Math.random() * 1.3,
      depth,
      color,
      shape: 0,
    };
  }

  if (type === 'sakura') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 18,
      vy: 22 + depth * 30,
      size: 4.5 + depth * 5.0,
      alpha: 0.5 + depth * 0.44,
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 2.2,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 1.3 + Math.random() * 1.3,
      depth,
      color,
      shape: 0,
    };
  }

  if (type === 'fireflies') {
    return {
      x,
      y: randomY ? Math.random() * h : h + 12 + Math.random() * 30,
      vx: (Math.random() - 0.5) * 16,
      vy: -(14 + depth * 24),
      size: 2.1 + depth * 2.6,
      alpha: 0.45 + Math.random() * 0.52,
      rotation: 0,
      rotSpeed: 0,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 1.4 + Math.random() * 2.0,
      depth,
      color,
      shape: 0,
    };
  }

  if (type === 'rain') {
    return {
      x,
      y,
      vx: 0,
      vy: 310 + depth * 300,
      size: 10 + depth * 12,
      alpha: 0.22 + depth * 0.34,
      rotation: 0,
      rotSpeed: 0,
      phase: 0,
      phaseSpeed: 0,
      depth,
      color,
      shape: 0,
    };
  }

  // stars
  return {
    x,
    y: Math.random() * h,
    vx: (Math.random() - 0.5) * 4,
    vy: (Math.random() - 0.5) * 3,
    size: 1.0 + depth * 1.9,
    alpha: 0.3 + Math.random() * 0.62,
    rotation: 0,
    rotSpeed: 0,
    phase: Math.random() * Math.PI * 2,
    phaseSpeed: 0.7 + Math.random() * 1.6,
    depth,
    color,
    shape: 0,
  };
}

export function ScreenEffectsCanvas({
  config,
  isPlaying,
  accentColor = '#F5F5F7',
  accentSecondary,
  beatBpm = 0,
  compact = false,
  className = '',
}: ScreenEffectsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const accentRef = useRef(accentColor);
  accentRef.current = accentColor;
  const accentSecondaryRef = useRef(accentSecondary);
  accentSecondaryRef.current = accentSecondary;
  const beatBpmRef = useRef(beatBpm);
  beatBpmRef.current = beatBpm;

  useEffect(() => {
    if (config.type === 'none') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let width = 1;
    let height = 1;
    let dpr = 1;
    let particles: Particle[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      // Strictly cap DPR at 1.0 for ambient particle canvas to slash GPU fill-rate on laptops & 4K TVs
      dpr = 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const syncPool = (forceReset: boolean) => {
      const cfg = configRef.current;
      const desired = targetCount(cfg.type, cfg.intensity, compact);
      const palette = buildPalette(
        cfg.type,
        accentRef.current,
        accentSecondaryRef.current,
        cfg.colorOverride
      );
      if (forceReset) {
        particles = Array.from({ length: desired }, (_, idx) =>
          createParticle(cfg.type, width, height, true, palette, idx)
        );
        return;
      }
      if (particles.length > desired) {
        particles.length = desired;
      } else {
        while (particles.length < desired) {
          particles.push(
            createParticle(cfg.type, width, height, true, palette, particles.length)
          );
        }
      }
    };

    resize();
    syncPool(true);

    const resizeObserver = new ResizeObserver(() => {
      resize();
      if (configRef.current.type === 'ribbons' || configRef.current.type === 'ambient-glow') {
        syncPool(true);
      }
    });
    resizeObserver.observe(canvas);

    let rafId: number | null = null;
    let lastDrawTs = performance.now();
    let elapsedSec = 0;
    let playFactor = 1;
    let isInViewport = true;
    let activeType: ScreenEffectType = configRef.current.type;
    let activeIntensity = configRef.current.intensity;
    let activeColorKey = `${accentRef.current}|${accentSecondaryRef.current ?? ''}|${configRef.current.colorOverride ?? ''}`;

    // Pre-rendered radial glow sprites keyed by color to avoid per-frame createRadialGradient allocations
    const glowSpriteCache = new Map<string, HTMLCanvasElement>();
    const getGlowSprite = (color: string): HTMLCanvasElement => {
      const cached = glowSpriteCache.get(color);
      if (cached) return cached;
      const sprite = document.createElement('canvas');
      const dim = 128;
      sprite.width = dim;
      sprite.height = dim;
      const sctx = sprite.getContext('2d');
      if (sctx) {
        const half = dim / 2;
        const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0, color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, dim, dim);
      }
      if (glowSpriteCache.size > 24) {
        glowSpriteCache.clear();
      }
      glowSpriteCache.set(color, sprite);
      return sprite;
    };

    // Smooth ~30fps ceiling keeps ambient particles fluid while slashing CPU/GPU usage
    const MIN_FRAME_MS = compact ? 42 : 33;

    const drawFrame = (dt: number) => {
      const cfg = configRef.current;
      const nextColorKey = `${accentRef.current}|${accentSecondaryRef.current ?? ''}|${cfg.colorOverride ?? ''}`;
      if (cfg.type !== activeType || nextColorKey !== activeColorKey) {
        activeType = cfg.type;
        activeIntensity = cfg.intensity;
        activeColorKey = nextColorKey;
        syncPool(true);
      } else if (cfg.intensity !== activeIntensity) {
        activeIntensity = cfg.intensity;
        syncPool(false);
      }

      ctx.clearRect(0, 0, width, height);
      if (cfg.type === 'none') return;

      const targetPlayFactor = cfg.reactToPlayback && !isPlayingRef.current ? 0.22 : 1;
      playFactor += (targetPlayFactor - playFactor) * Math.min(1, dt * 4);

      const speedMult = cfg.speed * playFactor;
      const windForce = cfg.wind * 75;
      const masterOpacity = cfg.opacity;

      elapsedSec += dt * speedMult;
      const bpm = beatBpmRef.current;
      const beatPulse =
        bpm > 0 && isPlayingRef.current
          ? 0.88 + 0.22 * (0.5 + 0.5 * Math.sin((elapsedSec * Math.PI * 2 * bpm) / 60))
          : 1;

      if (cfg.type === 'ribbons') {
        const steps = compact ? 14 : 26;
        const stepX = width / steps;
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.phase += p.phaseSpeed * dt * speedMult;
          const baseY = p.y;
          const amp = p.size * (0.85 + 0.3 * beatPulse);

          ctx.beginPath();
          for (let s = 0; s <= steps; s++) {
            const px = s * stepX;
            const norm = s / steps;
            const py =
              baseY +
              Math.sin(norm * Math.PI * 2.2 + p.phase + windForce * 0.015) * amp +
              Math.cos(norm * Math.PI * 4.1 - p.phase * 0.7) * (amp * 0.35);
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }

          ctx.strokeStyle = p.color;
          ctx.lineWidth = compact ? 1.5 : 2.2;
          ctx.globalAlpha = p.alpha * masterOpacity * beatPulse;
          ctx.stroke();

          ctx.lineWidth = compact ? 5 : 9;
          ctx.globalAlpha = p.alpha * 0.24 * masterOpacity * beatPulse;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        return;
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += p.phaseSpeed * dt * (0.6 + speedMult * 0.4);

        if (cfg.type === 'ambient-glow') {
          p.x += (p.vx + windForce * 0.16 + Math.sin(p.phase) * 8) * dt * speedMult;
          p.y += (p.vy + Math.cos(p.phase * 0.8) * 6) * dt * speedMult;
          const margin = p.size * 0.45;
          if (p.x > width + margin) p.x = -margin;
          if (p.x < -margin) p.x = width + margin;
          if (p.y > height + margin) p.y = -margin;
          if (p.y < -margin) p.y = height + margin;

          const radius = p.size * (0.94 + 0.12 * Math.sin(p.phase) * beatPulse);
          const sprite = getGlowSprite(p.color);
          ctx.globalAlpha = p.alpha * masterOpacity * beatPulse;
          ctx.drawImage(sprite, p.x - radius, p.y - radius, radius * 2, radius * 2);
        } else if (cfg.type === 'geometric') {
          p.x += (p.vx + windForce * 0.25 + Math.sin(p.phase) * 10) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          p.rotation += p.rotSpeed * dt * speedMult;
          if (p.y < -p.size - 16) {
            p.y = height + p.size + 12;
            p.x = Math.random() * width;
          }
          if (p.x > width + p.size + 16) p.x = -p.size - 12;
          if (p.x < -p.size - 16) p.x = width + p.size + 12;

          const shimmer = 0.55 + 0.45 * Math.sin(p.phase);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.15;
          ctx.globalAlpha = p.alpha * shimmer * masterOpacity * beatPulse;
          const r = p.size;
          ctx.beginPath();
          if (p.shape === 0) {
            // Diamond
            ctx.moveTo(0, -r);
            ctx.lineTo(r * 0.78, 0);
            ctx.lineTo(0, r);
            ctx.lineTo(-r * 0.78, 0);
            ctx.closePath();
          } else if (p.shape === 1) {
            // Triangle
            ctx.moveTo(0, -r);
            ctx.lineTo(r * 0.86, r * 0.62);
            ctx.lineTo(-r * 0.86, r * 0.62);
            ctx.closePath();
          } else {
            ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
          }
          ctx.stroke();
          ctx.restore();
        } else if (cfg.type === 'bokeh') {
          p.x += (p.vx + windForce * 0.24 + Math.sin(p.phase) * 8) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          if (p.y < -p.size - 16) {
            p.y = height + p.size + 12;
            p.x = Math.random() * width;
          }
          if (p.x > width + p.size + 16) p.x = -p.size - 12;
          if (p.x < -p.size - 16) p.x = width + p.size + 12;

          const breath = (0.65 + 0.35 * Math.sin(p.phase)) * beatPulse;
          const a = p.alpha * breath * masterOpacity;
          ctx.fillStyle = p.color;
          ctx.globalAlpha = a * 0.65;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = a * 0.9;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.94, 0, Math.PI * 2);
          ctx.stroke();
        } else if (cfg.type === 'dust') {
          p.x += (p.vx + windForce * 0.28 + Math.sin(p.phase) * 11) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          if (p.y < -12) {
            p.y = height + 10;
            p.x = Math.random() * width;
          }
          if (p.x > width + 12) p.x = -10;
          if (p.x < -12) p.x = width + 10;

          const shimmer = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(p.phase * 1.2));
          ctx.globalAlpha = p.alpha * shimmer * masterOpacity * beatPulse;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (cfg.type === 'snow') {
          p.x += (p.vx + windForce * p.depth + Math.sin(p.phase) * 18) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          if (p.y > height + 12) {
            p.y = -10;
            p.x = Math.random() * width;
          }
          if (p.x > width + 14) p.x = -12;
          if (p.x < -14) p.x = width + 12;

          const a = p.alpha * masterOpacity;
          if (p.size > 3.2) {
            ctx.globalAlpha = a * 0.24;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 1.85, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = a;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (cfg.type === 'leaves' || cfg.type === 'sakura') {
          const flutter = Math.sin(p.phase);
          p.x += (p.vx + windForce * (0.7 + p.depth * 0.5) + flutter * 26) * dt * speedMult;
          p.y += (p.vy + Math.abs(flutter) * 8) * dt * speedMult;
          p.rotation += p.rotSpeed * dt * speedMult;

          if (p.y > height + 24) {
            p.y = -20;
            p.x = Math.random() * width;
          }
          if (p.x > width + 24) p.x = -20;
          if (p.x < -24) p.x = width + 20;

          const tiltScale = 0.42 + 0.58 * Math.abs(Math.cos(p.phase * 0.9));
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.scale(1, tiltScale);
          ctx.globalAlpha = p.alpha * masterOpacity;
          ctx.fillStyle = p.color;

          const r = p.size;
          ctx.beginPath();
          if (cfg.type === 'leaves') {
            ctx.moveTo(0, -r);
            ctx.quadraticCurveTo(r * 0.85, -r * 0.2, 0, r);
            ctx.quadraticCurveTo(-r * 0.85, -r * 0.2, 0, -r);
            ctx.fill();
            ctx.strokeStyle = 'rgba(20, 12, 8, 0.28)';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(0, -r * 0.78);
            ctx.lineTo(0, r * 0.88);
            ctx.stroke();
          } else {
            ctx.moveTo(0, -r * 0.85);
            ctx.bezierCurveTo(r * 0.85, -r * 0.7, r * 0.75, r * 0.45, 0, r * 0.95);
            ctx.bezierCurveTo(-r * 0.75, r * 0.45, -r * 0.85, -r * 0.7, 0, -r * 0.85);
            ctx.fill();
          }
          ctx.restore();
        } else if (cfg.type === 'fireflies') {
          p.x += (p.vx + windForce * 0.45 + Math.sin(p.phase) * 20) * dt * speedMult;
          p.y += p.vy * dt * speedMult;

          if (p.y < -20) {
            p.y = height + 16;
            p.x = Math.random() * width;
          }
          if (p.x > width + 20) p.x = -16;
          if (p.x < -20) p.x = width + 16;

          const pulse = (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(p.phase * 1.4))) * beatPulse;
          const a = p.alpha * pulse * masterOpacity;

          ctx.fillStyle = p.color;
          ctx.globalAlpha = a * 0.22;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 3.0, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = a;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (cfg.type === 'rain') {
          const slantVx = windForce * 1.85;
          p.x += slantVx * dt * speedMult;
          p.y += p.vy * dt * speedMult;

          if (p.y > height + 30) {
            p.y = -24 - Math.random() * 40;
            p.x = Math.random() * (width + 120) - 60;
          }
          if (p.x > width + 40) p.x = -20;
          if (p.x < -40) p.x = width + 20;

          const dx = (slantVx / Math.max(120, p.vy)) * p.size;
          ctx.globalAlpha = p.alpha * masterOpacity;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.depth > 0.9 ? 1.4 : 1.0;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - dx, p.y - p.size);
          ctx.stroke();
        } else if (cfg.type === 'stars') {
          p.x += (p.vx + windForce * 0.08) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          if (p.x > width + 6) p.x = -4;
          if (p.x < -6) p.x = width + 4;
          if (p.y > height + 6) p.y = -4;
          if (p.y < -6) p.y = height + 4;

          const twinkle = (0.28 + 0.72 * (0.5 + 0.5 * Math.sin(p.phase))) * beatPulse;
          const a = p.alpha * twinkle * masterOpacity;

          ctx.globalAlpha = a;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();

          if (p.size > 2.2 && twinkle > 0.72) {
            const arm = p.size * 2.6;
            ctx.globalAlpha = a * 0.55;
            ctx.strokeStyle = p.color;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(p.x - arm, p.y);
            ctx.lineTo(p.x + arm, p.y);
            ctx.moveTo(p.x, p.y - arm);
            ctx.lineTo(p.x, p.y + arm);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    if (reducedMotion) {
      drawFrame(0.016);
      return () => {
        glowSpriteCache.clear();
        resizeObserver.disconnect();
      };
    }

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now: number) => {
      if (document.hidden || !isInViewport) {
        rafId = null;
        return;
      }
      const deltaMs = now - lastDrawTs;
      if (deltaMs >= MIN_FRAME_MS) {
        const dt = Math.min(0.06, Math.max(0.001, deltaMs / 1000));
        lastDrawTs = now;
        drawFrame(dt);
      }
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId !== null || document.hidden || !isInViewport) return;
      lastDrawTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (!entry) return;
              isInViewport = entry.isIntersecting;
              if (isInViewport) {
                startLoop();
              } else {
                stopLoop();
              }
            },
            { threshold: 0 }
          )
        : null;
    intersectionObserver?.observe(canvas);

    document.addEventListener('visibilitychange', handleVisibility);
    startLoop();

    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', handleVisibility);
      intersectionObserver?.disconnect();
      resizeObserver.disconnect();
      glowSpriteCache.clear();
    };
  }, [config.type, compact]);

  if (config.type === 'none') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none block w-full h-full ${className}`}
    />
  );
}
