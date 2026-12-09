import type { ScreenThemeTokens } from '../shared/screenThemes';
import type { WindowEffectId } from '../shared/types';

interface ScreenWindowFxLayerProps {
  effect: WindowEffectId;
  theme: ScreenThemeTokens;
  isPlaying: boolean;
  compact?: boolean;
}

const BG_EQ_PATTERN = [
  0.42, 0.74, 0.56, 0.92, 0.68, 0.85, 0.48, 0.98,
  0.64, 0.82, 0.52, 0.9, 0.62, 0.78, 0.46, 0.7,
];

export function ScreenWindowFxLayer({
  effect,
  theme,
  isPlaying,
  compact = false,
}: ScreenWindowFxLayerProps) {
  if (effect === 'none') return null;

  const pausedClass = !isPlaying ? 'anim-paused' : '';

  if (effect === 'neon-flow') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-2xl"
      >
        <div
          className={`absolute left-1/2 top-1/2 w-[230%] aspect-square fx-border-spin ${pausedClass}`}
          style={{
            background: `conic-gradient(from 0deg, ${theme.accent}, ${theme.accentSecondary}, #F472B6, #FBBF24, ${theme.accent})`,
            opacity: isPlaying ? 0.9 : 0.45,
          }}
        />
        <div
          className="absolute inset-[2px] rounded-[14px]"
          style={{
            backgroundColor: theme.canvasBg,
            backgroundImage: `radial-gradient(circle at 20% 0%, ${theme.auraPrimary}, transparent 58%), radial-gradient(circle at 85% 100%, ${theme.auraSecondary}, transparent 55%)`,
          }}
        />
      </div>
    );
  }

  if (effect === 'aurora') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-2xl"
      >
        <div
          className={`fx-aurora-a ${pausedClass} absolute -top-1/3 -left-1/4 w-[92%] h-[92%] rounded-full`}
          style={{
            background: `radial-gradient(circle, ${theme.accent}48 0%, ${theme.auraPrimary} 42%, transparent 72%)`,
          }}
        />
        <div
          className={`fx-aurora-b ${pausedClass} absolute -bottom-1/3 -right-1/4 w-[88%] h-[88%] rounded-full`}
          style={{
            background: `radial-gradient(circle, ${theme.accentSecondary}44 0%, rgba(244, 114, 182, 0.16) 45%, transparent 74%)`,
          }}
        />
        <div
          className="absolute inset-x-0 top-0 h-[1px] opacity-70"
          style={{
            background: `linear-gradient(90deg, transparent 5%, ${theme.accent}, ${theme.accentSecondary}, transparent 95%)`,
          }}
        />
      </div>
    );
  }

  if (effect === 'pulse-ring') {
    const delays = ['0s', '-1.2s', '-2.4s'];
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-2xl flex items-center justify-center"
      >
        <div
          className="absolute w-[65%] aspect-square rounded-full"
          style={{
            background: `radial-gradient(circle, ${theme.auraPrimary} 0%, transparent 68%)`,
            opacity: isPlaying ? 0.6 : 0.25,
          }}
        />
        {delays.map((delay, idx) => (
          <div
            key={idx}
            className={`fx-pulse-wave ${pausedClass} absolute ${
              compact ? 'w-[78%]' : 'w-[62%]'
            } aspect-square rounded-full border-2`}
            style={{
              animationDelay: delay,
              borderColor: idx % 2 === 0 ? `${theme.accent}66` : `${theme.accentSecondary}55`,
            }}
          />
        ))}
      </div>
    );
  }

  if (effect === 'equalizer-bg') {
    const count = compact ? 10 : 16;
    const bars = BG_EQ_PATTERN.slice(0, count);
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-2xl flex flex-col justify-end"
      >
        <div
          className="w-full h-[46%] px-3 flex items-end gap-1.5 opacity-45"
          style={{
            maskImage: 'linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.4) 55%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.4) 55%, transparent 100%)',
          }}
        >
          {bars.map((heightRatio, idx) => (
            <span
              key={idx}
              className={`flex-1 rounded-t-md ${isPlaying ? 'eq-bar' : 'eq-bar-paused'}`}
              style={{
                height: `${Math.round(heightRatio * 100)}%`,
                background:
                  idx % 3 === 0
                    ? `linear-gradient(to top, ${theme.accent}, ${theme.accentSecondary})`
                    : idx % 3 === 1
                      ? `linear-gradient(to top, ${theme.accentSecondary}, #F472B6)`
                      : `linear-gradient(to top, ${theme.accent}, #38BDF8)`,
                ...(isPlaying
                  ? { animationDelay: `${(idx * 85) % 520}ms`, animationDuration: '0.9s' }
                  : {}),
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  // spotlight
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-2xl"
    >
      <div
        className="absolute inset-0 opacity-75"
        style={{
          background: `radial-gradient(ellipse 90% 55% at 50% 0%, ${theme.accent}2e 0%, transparent 70%)`,
        }}
      />
      <div
        className={`fx-spotlight-sweep ${pausedClass} absolute -inset-y-8 w-[38%] left-0`}
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${theme.accent}26 42%, rgba(255,255,255,0.16) 50%, ${theme.accentSecondary}24 58%, transparent 100%)`,
        }}
      />
    </div>
  );
}
