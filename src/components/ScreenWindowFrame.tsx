import type { CSSProperties } from 'react';
import { rgbaFromHex, type ScreenThemeTokens } from '../shared/screenThemes';
import type { WindowFrameStyle } from '../shared/types';

export interface WindowFrameShellProps {
  className: string;
  style: CSSProperties;
  contentClassName: string;
}

/**
 * Computes shell classes & inline styles for the outer window container (<section> or preview tile)
 * so each frame style transforms the actual shape, border, silhouette, and surface finish.
 */
export function getWindowFrameShellProps(
  frame: WindowFrameStyle,
  theme: ScreenThemeTokens,
  compact = false
): WindowFrameShellProps {
  const accent = theme.accent;
  const secondary = theme.accentSecondary;

  if (frame === 'beveled') {
    const cut = compact ? '12px' : '22px';
    return {
      className: 'border-0',
      style: {
        backgroundColor: theme.tileBg,
        clipPath: `polygon(${cut} 0%, calc(100% - ${cut}) 0%, 100% ${cut}, 100% calc(100% - ${cut}), calc(100% - ${cut}) 100%, ${cut} 100%, 0% calc(100% - ${cut}), 0% ${cut})`,
        boxShadow: `inset 0 0 0 1px ${rgbaFromHex(accent, 0.35)}`,
      },
      contentClassName: '',
    };
  }

  if (frame === 'hud-brackets') {
    return {
      className: 'rounded-lg border',
      style: {
        backgroundColor: theme.tileBg,
        borderColor: rgbaFromHex(accent, 0.16),
      },
      contentClassName: '',
    };
  }

  if (frame === 'double-frame') {
    return {
      className: 'rounded-3xl border',
      style: {
        backgroundColor: theme.tileBg,
        borderColor: rgbaFromHex(accent, 0.42),
      },
      contentClassName: compact ? 'p-0.5' : 'p-1',
    };
  }

  if (frame === 'neon-tube') {
    return {
      className: 'rounded-3xl border-2',
      style: {
        backgroundColor: theme.tileBg,
        borderColor: rgbaFromHex(accent, 0.85),
        boxShadow: compact
          ? `inset 0 0 12px ${rgbaFromHex(accent, 0.25)}, 0 0 10px ${rgbaFromHex(accent, 0.22)}`
          : `inset 0 0 26px ${rgbaFromHex(accent, 0.24)}, inset 0 0 6px ${rgbaFromHex(secondary, 0.3)}, 0 0 18px ${rgbaFromHex(accent, 0.24)}`,
      },
      contentClassName: '',
    };
  }

  if (frame === 'glass-frost') {
    return {
      className: 'rounded-3xl border',
      style: {
        backgroundColor: theme.tileBg,
        borderColor: rgbaFromHex(accent, 0.28),
        backgroundImage: `linear-gradient(140deg, ${rgbaFromHex(accent, 0.14)} 0%, rgba(255,255,255,0.03) 34%, transparent 62%, ${rgbaFromHex(secondary, 0.1)} 100%)`,
        boxShadow: `inset 0 1px 0 ${rgbaFromHex(accent, 0.32)}, inset 1px 0 0 ${rgbaFromHex(secondary, 0.14)}`,
      },
      contentClassName: '',
    };
  }

  if (frame === 'retro-os') {
    return {
      className: 'rounded-2xl border',
      style: {
        backgroundColor: theme.tileBg,
        borderColor: rgbaFromHex(accent, 0.34),
      },
      contentClassName: compact ? 'pt-4' : 'pt-7',
    };
  }

  if (frame === 'stage-rig') {
    return {
      className: 'rounded-2xl border',
      style: {
        backgroundColor: theme.tileBg,
        borderColor: rgbaFromHex(accent, 0.28),
        boxShadow: `inset 0 0 0 1px rgba(0, 0, 0, 0.45)`,
      },
      contentClassName: compact ? 'py-1' : 'py-1.5',
    };
  }

  if (frame === 'vinyl-sleeve') {
    return {
      className: 'rounded-xl border',
      style: {
        backgroundColor: theme.tileBg,
        borderColor: rgbaFromHex(accent, 0.28),
      },
      contentClassName: compact ? 'pl-2' : 'pl-3',
    };
  }

  if (frame === 'dashed-blueprint') {
    return {
      className: 'rounded-2xl border border-dashed',
      style: {
        backgroundColor: theme.tileBg,
        borderColor: rgbaFromHex(accent, 0.48),
      },
      contentClassName: '',
    };
  }

  // clean (default)
  return {
    className: 'rounded-3xl border',
    style: {
      backgroundColor: theme.tileBg,
      borderColor: theme.tileBorder,
    },
    contentClassName: '',
  };
}

interface ScreenWindowFrameOverlayProps {
  frame: WindowFrameStyle;
  theme: ScreenThemeTokens;
  label?: string;
  compact?: boolean;
}

/**
 * Pure GPU-lightweight decorative frame chrome overlay (pointer-events-none, z-[3]).
 * Combines seamlessly with all 10 ScreenWindowFxLayer effects.
 */
export function ScreenWindowFrameOverlay({
  frame,
  theme,
  label,
  compact = false,
}: ScreenWindowFrameOverlayProps) {
  if (frame === 'clean') return null;

  const accent = theme.accent;
  const secondary = theme.accentSecondary;

  if (frame === 'hud-brackets') {
    const arm = compact ? 'w-3.5 h-3.5' : 'w-6 h-6';
    const thick = compact ? 'border-[2px]' : 'border-[2.5px]';
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3]">
        <span
          className={`absolute top-0 left-0 ${arm} ${thick} border-r-0 border-b-0 rounded-tl-lg`}
          style={{ borderColor: accent }}
        />
        <span
          className={`absolute top-0 right-0 ${arm} ${thick} border-l-0 border-b-0 rounded-tr-lg`}
          style={{ borderColor: accent }}
        />
        <span
          className={`absolute bottom-0 left-0 ${arm} ${thick} border-r-0 border-t-0 rounded-bl-lg`}
          style={{ borderColor: secondary }}
        />
        <span
          className={`absolute bottom-0 right-0 ${arm} ${thick} border-l-0 border-t-0 rounded-br-lg`}
          style={{ borderColor: secondary }}
        />
        {!compact ? (
          <>
            <span
              className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-[2px] opacity-70"
              style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }}
            />
            <span
              className="absolute bottom-0 left-1/2 -translate-x-1/2 w-10 h-[2px] opacity-70"
              style={{ background: `linear-gradient(90deg, transparent, ${secondary}, transparent)` }}
            />
          </>
        ) : null}
      </div>
    );
  }

  if (frame === 'beveled') {
    const cutLen = compact ? 18 : 32;
    const offset = compact ? 4 : 8;
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3]">
        {/* Glowing outer frame inset rim */}
        <div
          className="absolute inset-0"
          style={{
            boxShadow: `inset 0 0 0 ${compact ? '1.5px' : '2px'} ${rgbaFromHex(accent, 0.55)}`,
          }}
        />
        {/* Four 45-degree chamfer accent bars */}
        <span
          className="absolute origin-center"
          style={{
            top: offset,
            left: -offset,
            width: cutLen,
            height: 2,
            backgroundColor: accent,
            transform: 'rotate(-45deg)',
          }}
        />
        <span
          className="absolute origin-center"
          style={{
            top: offset,
            right: -offset,
            width: cutLen,
            height: 2,
            backgroundColor: accent,
            transform: 'rotate(45deg)',
          }}
        />
        <span
          className="absolute origin-center"
          style={{
            bottom: offset,
            left: -offset,
            width: cutLen,
            height: 2,
            backgroundColor: secondary,
            transform: 'rotate(45deg)',
          }}
        />
        <span
          className="absolute origin-center"
          style={{
            bottom: offset,
            right: -offset,
            width: cutLen,
            height: 2,
            backgroundColor: secondary,
            transform: 'rotate(-45deg)',
          }}
        />
      </div>
    );
  }

  if (frame === 'double-frame') {
    const inset = compact ? 'inset-[5px]' : 'inset-[7px]';
    const dotPos = compact ? 'w-1 h-1' : 'w-1.5 h-1.5';
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3]">
        <div
          className={`absolute ${inset} rounded-[18px] border`}
          style={{ borderColor: rgbaFromHex(secondary, 0.38) }}
        />
        <span
          className={`absolute top-2 left-2 ${dotPos} rounded-full`}
          style={{ backgroundColor: accent }}
        />
        <span
          className={`absolute top-2 right-2 ${dotPos} rounded-full`}
          style={{ backgroundColor: accent }}
        />
        <span
          className={`absolute bottom-2 left-2 ${dotPos} rounded-full`}
          style={{ backgroundColor: secondary }}
        />
        <span
          className={`absolute bottom-2 right-2 ${dotPos} rounded-full`}
          style={{ backgroundColor: secondary }}
        />
      </div>
    );
  }

  if (frame === 'neon-tube') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3] rounded-[inherit]">
        <div
          className="absolute inset-[4px] rounded-[20px] border opacity-45"
          style={{ borderColor: secondary }}
        />
        <span
          className="absolute top-0 left-1/4 right-1/4 h-[2px] rounded-full"
          style={{
            background: `linear-gradient(90deg, transparent, #FFFFFF, ${accent}, transparent)`,
            opacity: 0.85,
          }}
        />
      </div>
    );
  }

  if (frame === 'glass-frost') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3] rounded-[inherit] overflow-hidden">
        <div
          className="absolute inset-x-5 top-0 h-[1px]"
          style={{
            background: `linear-gradient(90deg, transparent, ${rgbaFromHex(accent, 0.72)}, ${rgbaFromHex(secondary, 0.5)}, transparent)`,
          }}
        />
        <div
          className="absolute -top-1/2 -left-1/4 w-[80%] h-[90%] rotate-12 opacity-22"
          style={{
            background: `linear-gradient(180deg, ${rgbaFromHex(accent, 0.32)} 0%, transparent 100%)`,
          }}
        />
      </div>
    );
  }

  if (frame === 'retro-os') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-[3]">
        <div
          className={`flex items-center justify-between gap-2 border-b ${
            compact ? 'h-5 px-2.5' : 'h-7 px-3.5'
          }`}
          style={{
            backgroundColor: rgbaFromHex(accent, 0.1),
            borderColor: rgbaFromHex(accent, 0.24),
          }}
        >
          <div className="flex items-center gap-1.5">
            <span
              className={`${compact ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full`}
              style={{ backgroundColor: accent }}
            />
            <span
              className={`${compact ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full`}
              style={{ backgroundColor: secondary }}
            />
            <span
              className={`${compact ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full bg-white/30`}
            />
          </div>
          {label ? (
            <span
              className={`font-mono font-medium truncate ${
                compact ? 'text-[10px]' : 'text-xs'
              }`}
              style={{ color: theme.accentText }}
            >
              {label}
            </span>
          ) : null}
        </div>
      </div>
    );
  }

  if (frame === 'stage-rig') {
    const screwCls = compact ? 'w-1.5 h-1.5' : 'w-2 h-2';
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3]">
        {/* Top & bottom stage LED bars */}
        <span
          className="absolute top-0 left-5 right-5 h-[3px] rounded-b-full"
          style={{
            background: `linear-gradient(90deg, transparent, ${accent}, ${secondary}, transparent)`,
            opacity: 0.9,
          }}
        />
        <span
          className="absolute bottom-0 left-5 right-5 h-[2px] rounded-t-full"
          style={{
            background: `linear-gradient(90deg, transparent, ${secondary}, ${accent}, transparent)`,
            opacity: 0.65,
          }}
        />
        {/* Four corner rack bolts */}
        <span
          className={`absolute top-2.5 left-2.5 ${screwCls} rounded-full border bg-black/50`}
          style={{ borderColor: rgbaFromHex(accent, 0.5) }}
        />
        <span
          className={`absolute top-2.5 right-2.5 ${screwCls} rounded-full border bg-black/50`}
          style={{ borderColor: rgbaFromHex(accent, 0.5) }}
        />
        <span
          className={`absolute bottom-2.5 left-2.5 ${screwCls} rounded-full border bg-black/50`}
          style={{ borderColor: rgbaFromHex(secondary, 0.5) }}
        />
        <span
          className={`absolute bottom-2.5 right-2.5 ${screwCls} rounded-full border bg-black/50`}
          style={{ borderColor: rgbaFromHex(secondary, 0.5) }}
        />
      </div>
    );
  }

  if (frame === 'vinyl-sleeve') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3]">
        {/* Colored record-jacket left spine */}
        <span
          className={`absolute inset-y-0 left-0 ${compact ? 'w-1.5' : 'w-2.5'}`}
          style={{
            background: `linear-gradient(180deg, ${accent}, ${secondary})`,
          }}
        />
        <span
          className={`absolute inset-y-0 ${compact ? 'left-2' : 'left-3.5'} w-[1px] bg-white/[0.12]`}
        />
      </div>
    );
  }

  // dashed-blueprint
  const markCls = compact ? 'text-[10px]' : 'text-xs';
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3]">
      <span
        className={`absolute top-0.5 left-1.5 font-mono leading-none ${markCls}`}
        style={{ color: accent }}
      >
        +
      </span>
      <span
        className={`absolute top-0.5 right-1.5 font-mono leading-none ${markCls}`}
        style={{ color: accent }}
      >
        +
      </span>
      <span
        className={`absolute bottom-0.5 left-1.5 font-mono leading-none ${markCls}`}
        style={{ color: secondary }}
      >
        +
      </span>
      <span
        className={`absolute bottom-0.5 right-1.5 font-mono leading-none ${markCls}`}
        style={{ color: secondary }}
      >
        +
      </span>
    </div>
  );
}
