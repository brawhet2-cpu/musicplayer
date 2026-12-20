import type { CSSProperties } from 'react';
import {
  deriveSecondaryAccent,
  isValidHexColor,
  mixHex,
  normalizeWindowEffectList,
  rgbaFromHex,
  type ScreenThemeTokens,
} from '../shared/screenThemes';
import type { ActiveWindowEffectId, WindowEffectId } from '../shared/types';

interface ScreenWindowFxLayerProps {
  effects?: WindowEffectId[] | WindowEffectId;
  /** Legacy alias kept for compatibility */
  effect?: WindowEffectId;
  theme: ScreenThemeTokens;
  colorOverride?: string | null;
  isPlaying: boolean;
  beatSync?: boolean;
  compact?: boolean;
}

const BG_EQ_PATTERN = [
  0.42, 0.74, 0.56, 0.92, 0.68, 0.85, 0.48, 0.98,
  0.64, 0.82, 0.52, 0.9, 0.62, 0.78, 0.46, 0.7,
];

interface ResolvedFxPalette {
  primary: string;
  secondary: string;
  tertiary: string;
  isRainbow: boolean;
}

function resolveFxPalette(theme: ScreenThemeTokens, colorOverride?: string | null): ResolvedFxPalette {
  if (colorOverride === 'rainbow') {
    return {
      primary: '#2DD4BF',
      secondary: '#A78BFA',
      tertiary: '#F472B6',
      isRainbow: true,
    };
  }
  if (isValidHexColor(colorOverride)) {
    const primary = colorOverride.trim();
    const secondary = deriveSecondaryAccent(primary);
    const tertiary = mixHex(primary, '#FFFFFF', 0.32);
    return { primary, secondary, tertiary, isRainbow: false };
  }
  const primary = theme.accent;
  const secondary = theme.accentSecondary;
  const tertiary = mixHex(secondary, theme.accentText || '#F5F5F7', 0.36);
  return {
    primary,
    secondary,
    tertiary,
    isRainbow: false,
  };
}

function renderSingleEffect(
  effect: ActiveWindowEffectId,
  palette: ResolvedFxPalette,
  isPlaying: boolean,
  pausedClass: string,
  compact: boolean,
  stackDim: number
) {
  const { primary, secondary, tertiary, isRainbow } = palette;

  if (effect === 'aurora') {
    return (
      <div key={effect} className="absolute inset-0 overflow-hidden" style={{ opacity: stackDim }}>
        <div
          className={`fx-aurora-a ${pausedClass} absolute rounded-full`}
          style={{
            width: '105cqmax',
            height: '105cqmax',
            top: '-42cqmax',
            left: '-30cqmax',
            background: `radial-gradient(circle, ${rgbaFromHex(primary, 0.34)} 0%, ${rgbaFromHex(primary, 0.14)} 42%, transparent 70%)`,
          }}
        />
        <div
          className={`fx-aurora-b ${pausedClass} absolute rounded-full`}
          style={{
            width: '96cqmax',
            height: '96cqmax',
            bottom: '-42cqmax',
            right: '-28cqmax',
            background: `radial-gradient(circle, ${rgbaFromHex(secondary, 0.32)} 0%, ${rgbaFromHex(tertiary, 0.14)} 44%, transparent 72%)`,
          }}
        />
        <div
          className="absolute inset-x-0 top-0 h-[1px] opacity-75"
          style={{
            background: isRainbow
              ? 'linear-gradient(90deg, transparent 4%, #2DD4BF, #38BDF8, #A78BFA, #F472B6, #FBBF24, transparent 96%)'
              : `linear-gradient(90deg, transparent 5%, ${primary}, ${secondary}, transparent 95%)`,
          }}
        />
      </div>
    );
  }

  if (effect === 'pulse-ring') {
    const delays = ['0s', 'calc(var(--beat-dur, 0.52s) * -1.33)', 'calc(var(--beat-dur, 0.52s) * -2.66)'];
    return (
      <div
        key={effect}
        className="absolute inset-0 flex items-center justify-center overflow-hidden"
        style={{ opacity: stackDim }}
      >
        <div
          className={`absolute rounded-full ${isPlaying ? 'beat-pump beat-glow-op' : ''}`}
          style={{
            width: '72cqmin',
            height: '72cqmin',
            background: `radial-gradient(circle, ${rgbaFromHex(primary, 0.34)} 0%, transparent 68%)`,
            ...(!isPlaying ? { opacity: 0.25 } : {}),
          }}
        />
        {delays.map((delay, idx) => (
          <div
            key={idx}
            className={`fx-pulse-wave ${pausedClass} absolute rounded-full border-2`}
            style={{
              width: compact ? '80cqmin' : '74cqmin',
              height: compact ? '80cqmin' : '74cqmin',
              animationDelay: delay,
              borderColor:
                idx === 0
                  ? rgbaFromHex(primary, 0.52)
                  : idx === 1
                    ? rgbaFromHex(secondary, 0.45)
                    : rgbaFromHex(tertiary, 0.4),
            }}
          />
        ))}
      </div>
    );
  }

  if (effect === 'neon-flow') {
    const conicBg = isRainbow
      ? 'conic-gradient(from 0deg, #2DD4BF, #38BDF8, #A78BFA, #F472B6, #FBBF24, #34D399, #2DD4BF)'
      : `conic-gradient(from 0deg, ${primary}, ${secondary}, ${tertiary}, ${primary})`;
    return (
      <div
        key={effect}
        className="fx-neon-mask absolute inset-0 rounded-[inherit] overflow-hidden"
        style={{ opacity: isPlaying ? 0.92 : 0.48 }}
      >
        <div
          className={`fx-border-spin ${pausedClass} absolute left-1/2 top-1/2`}
          style={{
            width: '165cqmax',
            height: '165cqmax',
            background: conicBg,
          }}
        />
      </div>
    );
  }

  if (effect === 'equalizer-bg') {
    const count = compact ? 10 : 16;
    const bars = BG_EQ_PATTERN.slice(0, count);
    return (
      <div
        key={effect}
        className="absolute inset-0 flex flex-col justify-end overflow-hidden"
        style={{ opacity: stackDim }}
      >
        <div
          className="w-full px-3 flex items-end gap-1 opacity-48"
          style={{
            height: '44cqh',
            maskImage: 'linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.42) 58%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.42) 58%, transparent 100%)',
          }}
        >
          {bars.map((heightRatio, idx) => (
            <span
              key={idx}
              className={`flex-1 rounded-t-sm ${isPlaying ? 'eq-bar' : 'eq-bar-paused'}`}
              style={{
                height: `${Math.round(heightRatio * 100)}%`,
                background: isRainbow
                  ? `linear-gradient(to top, ${
                      ['#2DD4BF', '#38BDF8', '#A78BFA', '#F472B6', '#FBBF24'][idx % 5]
                    }, ${['#38BDF8', '#A78BFA', '#F472B6', '#FBBF24', '#2DD4BF'][idx % 5]})`
                  : idx % 3 === 0
                    ? `linear-gradient(to top, ${primary}, ${secondary})`
                    : idx % 3 === 1
                      ? `linear-gradient(to top, ${secondary}, ${tertiary})`
                      : `linear-gradient(to top, ${primary}, ${tertiary})`,
                ...(isPlaying
                  ? { animationDelay: `${(idx * 75) % 480}ms` }
                  : {}),
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (effect === 'spotlight') {
    const beamHighlight = mixHex(primary, '#FFFFFF', 0.42);
    return (
      <div key={effect} className="absolute inset-0 overflow-hidden" style={{ opacity: stackDim }}>
        <div
          className="absolute inset-0 opacity-75"
          style={{
            background: `radial-gradient(ellipse 90% 55% at 50% 0%, ${rgbaFromHex(primary, 0.24)} 0%, transparent 72%)`,
          }}
        />
        <div
          className={`fx-spotlight-sweep ${pausedClass} absolute -inset-y-8 left-0`}
          style={{
            width: '52cqmax',
            background: isRainbow
              ? 'linear-gradient(90deg, transparent 0%, rgba(45,212,191,0.18) 32%, rgba(255,255,255,0.18) 50%, rgba(244,114,182,0.18) 68%, transparent 100%)'
              : `linear-gradient(90deg, transparent 0%, ${rgbaFromHex(primary, 0.22)} 34%, ${rgbaFromHex(beamHighlight, 0.22)} 50%, ${rgbaFromHex(secondary, 0.2)} 66%, transparent 100%)`,
          }}
        />
      </div>
    );
  }

  if (effect === 'prism-rays') {
    const raysBg = isRainbow
      ? 'repeating-conic-gradient(from 0deg, rgba(45,212,191,0.16) 0deg 14deg, transparent 14deg 36deg, rgba(167,139,250,0.16) 36deg 50deg, transparent 50deg 72deg, rgba(244,114,182,0.15) 72deg 86deg, transparent 86deg 120deg)'
      : `repeating-conic-gradient(from 0deg, ${rgbaFromHex(primary, 0.16)} 0deg 16deg, transparent 16deg 45deg, ${rgbaFromHex(secondary, 0.14)} 45deg 61deg, transparent 61deg 90deg)`;
    return (
      <div key={effect} className="absolute inset-0 overflow-hidden" style={{ opacity: stackDim }}>
        <div
          className={`fx-prism-rays ${pausedClass} absolute left-1/2 top-1/2`}
          style={{
            width: '165cqmax',
            height: '165cqmax',
            background: raysBg,
            maskImage: 'radial-gradient(circle, transparent 12%, #000 45%, transparent 78%)',
            WebkitMaskImage: 'radial-gradient(circle, transparent 12%, #000 45%, transparent 78%)',
          }}
        />
      </div>
    );
  }

  if (effect === 'cyber-grid') {
    const cell = compact ? 18 : 26;
    return (
      <div key={effect} className="absolute inset-0 overflow-hidden" style={{ opacity: stackDim }}>
        <div
          className={`fx-cyber-grid ${pausedClass} absolute inset-0`}
          style={{
            backgroundImage: `linear-gradient(to right, ${rgbaFromHex(primary, 0.24)} 1px, transparent 1px), linear-gradient(to bottom, ${rgbaFromHex(secondary, 0.2)} 1px, transparent 1px)`,
            backgroundSize: `${cell}px ${cell}px`,
            maskImage: 'radial-gradient(ellipse 88% 82% at 50% 50%, #000 30%, transparent 98%)',
            WebkitMaskImage: 'radial-gradient(ellipse 88% 82% at 50% 50%, #000 30%, transparent 98%)',
          }}
        />
      </div>
    );
  }

  if (effect === 'wave-ribbon') {
    return (
      <div key={effect} className="absolute inset-0 overflow-hidden" style={{ opacity: stackDim }}>
        <div
          className={`fx-wave-ribbon-a ${pausedClass} absolute -left-[20%] right-[-20%]`}
          style={{
            top: '28%',
            height: '38cqh',
            borderRadius: '50%',
            background: isRainbow
              ? 'linear-gradient(90deg, transparent, rgba(45,212,191,0.22), rgba(56,189,248,0.22), rgba(244,114,182,0.2), transparent)'
              : `linear-gradient(90deg, transparent 4%, ${rgbaFromHex(primary, 0.24)} 35%, ${rgbaFromHex(secondary, 0.22)} 65%, transparent 96%)`,
          }}
        />
        <div
          className={`fx-wave-ribbon-b ${pausedClass} absolute -left-[20%] right-[-20%]`}
          style={{
            bottom: '16%',
            height: '34cqh',
            borderRadius: '50%',
            background: isRainbow
              ? 'linear-gradient(90deg, transparent, rgba(167,139,250,0.2), rgba(251,191,36,0.18), rgba(45,212,191,0.2), transparent)'
              : `linear-gradient(90deg, transparent 6%, ${rgbaFromHex(secondary, 0.22)} 40%, ${rgbaFromHex(tertiary, 0.2)} 70%, transparent 94%)`,
          }}
        />
      </div>
    );
  }

  if (effect === 'corner-glow') {
    return (
      <div key={effect} className="absolute inset-0 overflow-hidden" style={{ opacity: stackDim }}>
        <div
          className={`fx-corner-glow ${pausedClass} absolute rounded-full`}
          style={{
            width: '78cqmin',
            height: '78cqmin',
            top: '-34cqmin',
            left: '-34cqmin',
            background: `radial-gradient(circle, ${rgbaFromHex(primary, 0.42)} 0%, transparent 68%)`,
          }}
        />
        <div
          className={`fx-corner-glow ${pausedClass} absolute rounded-full`}
          style={{
            width: '78cqmin',
            height: '78cqmin',
            bottom: '-34cqmin',
            right: '-34cqmin',
            animationDelay: 'calc(var(--beat-dur, 0.52s) * -1)',
            background: `radial-gradient(circle, ${rgbaFromHex(secondary, 0.38)} 0%, transparent 68%)`,
          }}
        />
      </div>
    );
  }

  // beat-frame (directly driven by --beat-glow for tight beat-locked thump!)
  return (
    <div key={effect} className="absolute inset-0 rounded-[inherit] overflow-hidden">
      <div
        className={`${isPlaying ? 'beat-glow-op' : 'opacity-25'} absolute inset-0 rounded-[inherit]`}
        style={{
          border: `1.5px solid ${rgbaFromHex(primary, 0.82)}`,
          boxShadow: `inset 0 0 ${compact ? 16 : 30}px ${rgbaFromHex(primary, 0.34)}, inset 0 0 ${compact ? 8 : 14}px ${rgbaFromHex(secondary, 0.26)}`,
        }}
      />
    </div>
  );
}

export function ScreenWindowFxLayer({
  effects,
  effect,
  theme,
  colorOverride = null,
  isPlaying,
  beatSync = true,
  compact = false,
}: ScreenWindowFxLayerProps) {
  const activeList = normalizeWindowEffectList(effects ?? effect);
  if (activeList.length === 0) return null;

  const pausedClass = !isPlaying ? 'anim-paused' : '';
  // Gently soften per-layer opacity when 3-4 effects are combined so text stays crisp
  const stackDim = activeList.length >= 3 ? 0.82 : 1;
  const palette = resolveFxPalette(theme, colorOverride);

  const containerStyle: CSSProperties | undefined = !beatSync
    ? ({ '--beat-dur': '0.62s' } as CSSProperties)
    : undefined;

  return (
    <div
      aria-hidden="true"
      className="fx-container pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-[inherit]"
      style={containerStyle}
    >
      {activeList.map((fxId) =>
        renderSingleEffect(fxId, palette, isPlaying, pausedClass, compact, stackDim)
      )}
    </div>
  );
}
