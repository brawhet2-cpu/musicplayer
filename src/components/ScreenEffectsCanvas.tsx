import { useEffect, useRef } from 'react';
import type { ScreenEffectsConfig, ScreenEffectType } from '../shared/types';

interface ScreenEffectsCanvasProps {
  config: ScreenEffectsConfig;
  isPlaying: boolean;
  accentColor?: string;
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
}

const AUTUMN_COLORS = ['#EA7B3C', '#D95B38', '#F2AE44', '#C94B3A', '#E6B85C'];
const SAKURA_COLORS = ['#FCE7F3', '#FBCFE8', '#F9A8D4', '#FDE2E4'];
const FIREFLY_COLORS = ['#FDE68A', '#FCD34D', '#67E8F9', '#5EEAD4'];
const STAR_COLORS = ['#F8FAFC', '#E2E8F0', '#BAE6FD', '#FEF3C7'];

function targetCount(type: ScreenEffectType, intensity: ScreenEffectsConfig['intensity'], compact: boolean): number {
  if (type === 'none') return 0;
  let base = 36;
  if (type === 'rain') {
    base = intensity === 'low' ? 28 : intensity === 'medium' ? 48 : 72;
  } else if (type === 'stars') {
    base = intensity === 'low' ? 24 : intensity === 'medium' ? 44 : 68;
  } else if (type === 'leaves' || type === 'sakura') {
    base = intensity === 'low' ? 14 : intensity === 'medium' ? 26 : 42;
  } else {
    base = intensity === 'low' ? 20 : intensity === 'medium' ? 38 : 60;
  }
  return compact ? Math.max(8, Math.round(base * 0.42)) : base;
}

function createParticle(
  type: ScreenEffectType,
  w: number,
  h: number,
  randomY: boolean,
  accentColor: string
): Particle {
  const depth = 0.45 + Math.random() * 0.85;
  const x = Math.random() * w;
  const y = randomY ? Math.random() * h : type === 'fireflies' ? h + 16 : -18 - Math.random() * 40;

  if (type === 'snow') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 14,
      vy: 24 + depth * 42,
      size: 1.6 + depth * 3.1,
      alpha: 0.35 + depth * 0.55,
      rotation: 0,
      rotSpeed: 0,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 0.8 + Math.random() * 1.1,
      depth,
      color: '#F1F5F9',
    };
  }

  if (type === 'leaves') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 22,
      vy: 28 + depth * 38,
      size: 6.5 + depth * 7,
      alpha: 0.55 + depth * 0.4,
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 2.1,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 1.2 + Math.random() * 1.4,
      depth,
      color: AUTUMN_COLORS[Math.floor(Math.random() * AUTUMN_COLORS.length)],
    };
  }

  if (type === 'sakura') {
    return {
      x,
      y,
      vx: (Math.random() - 0.5) * 18,
      vy: 22 + depth * 32,
      size: 4.5 + depth * 5.2,
      alpha: 0.5 + depth * 0.45,
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 2.4,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 1.4 + Math.random() * 1.4,
      depth,
      color: SAKURA_COLORS[Math.floor(Math.random() * SAKURA_COLORS.length)],
    };
  }

  if (type === 'fireflies') {
    const palette = [...FIREFLY_COLORS, accentColor];
    return {
      x,
      y: randomY ? Math.random() * h : h + 12 + Math.random() * 30,
      vx: (Math.random() - 0.5) * 18,
      vy: -(14 + depth * 26),
      size: 2.2 + depth * 2.8,
      alpha: 0.45 + Math.random() * 0.55,
      rotation: 0,
      rotSpeed: 0,
      phase: Math.random() * Math.PI * 2,
      phaseSpeed: 1.5 + Math.random() * 2.2,
      depth,
      color: palette[Math.floor(Math.random() * palette.length)],
    };
  }

  if (type === 'rain') {
    return {
      x,
      y,
      vx: 0,
      vy: 320 + depth * 320,
      size: 10 + depth * 13,
      alpha: 0.22 + depth * 0.36,
      rotation: 0,
      rotSpeed: 0,
      phase: 0,
      phaseSpeed: 0,
      depth,
      color: '#BAE6FD',
    };
  }

  // stars
  return {
    x,
    y: Math.random() * h,
    vx: (Math.random() - 0.5) * 4,
    vy: (Math.random() - 0.5) * 3,
    size: 1.0 + depth * 2.0,
    alpha: 0.3 + Math.random() * 0.65,
    rotation: 0,
    rotSpeed: 0,
    phase: Math.random() * Math.PI * 2,
    phaseSpeed: 0.7 + Math.random() * 1.8,
    depth,
    color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)],
  };
}

export function ScreenEffectsCanvas({
  config,
  isPlaying,
  accentColor = '#2DD4BF',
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
      // Strictly cap DPR at 1.5 to keep fill-rate ultra-light on 4K TVs & Retina displays
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const syncPool = (forceReset: boolean) => {
      const cfg = configRef.current;
      const desired = targetCount(cfg.type, cfg.intensity, compact);
      if (forceReset) {
        particles = Array.from({ length: desired }, () =>
          createParticle(cfg.type, width, height, true, accentRef.current)
        );
        return;
      }
      if (particles.length > desired) {
        particles.length = desired;
      } else {
        while (particles.length < desired) {
          particles.push(createParticle(cfg.type, width, height, true, accentRef.current));
        }
      }
    };

    resize();
    syncPool(true);

    const resizeObserver = new ResizeObserver(() => {
      resize();
    });
    resizeObserver.observe(canvas);

    let rafId: number | null = null;
    let lastTs = performance.now();
    let playFactor = 1;
    let activeType: ScreenEffectType = configRef.current.type;
    let activeIntensity = configRef.current.intensity;

    const drawFrame = (dt: number) => {
      const cfg = configRef.current;
      if (cfg.type !== activeType) {
        activeType = cfg.type;
        activeIntensity = cfg.intensity;
        syncPool(true);
      } else if (cfg.intensity !== activeIntensity) {
        activeIntensity = cfg.intensity;
        syncPool(false);
      }

      ctx.clearRect(0, 0, width, height);
      if (cfg.type === 'none') return;

      // Smoothly ease motion when playback pauses (if enabled)
      const targetPlayFactor = cfg.reactToPlayback && !isPlayingRef.current ? 0.22 : 1;
      playFactor += (targetPlayFactor - playFactor) * Math.min(1, dt * 4);

      const speedMult = cfg.speed * playFactor;
      const windForce = cfg.wind * 75;
      const masterOpacity = cfg.opacity;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += p.phaseSpeed * dt * (0.6 + speedMult * 0.4);

        if (cfg.type === 'snow') {
          p.x += (p.vx + windForce * p.depth + Math.sin(p.phase) * 18) * dt * speedMult;
          p.y += p.vy * dt * speedMult;
          if (p.y > height + 12) {
            p.y = -10;
            p.x = Math.random() * width;
          }
          if (p.x > width + 14) p.x = -12;
          if (p.x < -14) p.x = width + 12;

          const a = p.alpha * masterOpacity;
          // Soft outer halo on larger flakes (zero shadowBlur!)
          if (p.size > 3.2) {
            ctx.globalAlpha = a * 0.24;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 1.9, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = a;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (cfg.type === 'leaves' || cfg.type === 'sakura') {
          const flutter = Math.sin(p.phase);
          p.x += (p.vx + windForce * (0.7 + p.depth * 0.5) + flutter * 28) * dt * speedMult;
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
            // Elegant curved autumn leaf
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
            // Soft sakura petal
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

          const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(p.phase * 1.4));
          const a = p.alpha * pulse * masterOpacity;

          ctx.fillStyle = p.color;
          ctx.globalAlpha = a * 0.22;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 3.1, 0, Math.PI * 2);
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

          const twinkle = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(p.phase));
          const a = p.alpha * twinkle * masterOpacity;

          ctx.globalAlpha = a;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();

          // Crisp 4-point gleam on foreground bright stars
          if (p.size > 2.2 && twinkle > 0.72) {
            const arm = p.size * 2.8;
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
        resizeObserver.disconnect();
      };
    }

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      drawFrame(dt);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId !== null || document.hidden) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    startLoop();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibility);
      resizeObserver.disconnect();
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
