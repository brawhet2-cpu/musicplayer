import {
  Activity,
  Disc3,
  EyeOff,
  Frame,
  Layers,
  LayoutGrid,
  ListMusic,
  Mic,
  Palette,
  QrCode,
  RotateCcw,
  SlidersHorizontal,
  Waves,
} from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  BEAT_TEMPO_PRESETS,
  EFFECT_COLOR_PRESETS,
  LYRICS_STYLE_OPTIONS,
  PLAYER_STYLE_OPTIONS,
  QR_STYLE_OPTIONS,
  QUEUE_STYLE_OPTIONS,
  SCREEN_LAYOUT_PRESETS,
  SCREEN_SLOT_LABELS,
  SCREEN_THEME_LIST,
  SCREEN_WIDGET_LABELS,
  WINDOW_EFFECT_OPTIONS,
  WINDOW_FRAME_OPTIONS,
  getWidgetStyleLabel,
  getWindowEffectSummary,
  getWindowFrameLabel,
  isValidHexColor,
  normalizeWindowEffectsMap,
  normalizeWindowFramesMap,
  resolveThemeTokens,
} from '../shared/screenThemes';
import {
  DEFAULT_SCREEN_WIDGET_STYLES,
  DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
  MAX_COMBINED_WINDOW_EFFECTS,
  type ActiveWindowEffectId,
  type CrossfadeSettings,
  type CustomThemeColors,
  type ScreenLayoutConfig,
  type ScreenSlotId,
  type ScreenSlotThemeId,
  type ScreenThemeId,
  type ScreenWidgetStyles,
  type ScreenWidgetType,
  type ScreenWindowEffectColors,
  type ScreenWindowEffects,
  type ScreenWindowFrames,
  type WindowFrameStyle,
} from '../shared/types';
import { getWindowFrameShellProps, ScreenWindowFrameOverlay } from './ScreenWindowFrame';
import { ScreenWindowFxLayer } from './ScreenWindowFxLayer';

type ActiveWidgetKey = 'player' | 'lyrics' | 'queue' | 'qr';

interface ScreenLayoutStudioProps {
  layout: ScreenLayoutConfig;
  crossfade: CrossfadeSettings;
  onUpdateLayout: (patch: {
    globalTheme?: ScreenThemeId;
    slots?: Partial<Record<ScreenSlotId, ScreenWidgetType>>;
    slotThemes?: Partial<Record<ScreenSlotId, ScreenSlotThemeId>>;
    slotCustomColors?: Partial<Record<ScreenSlotId, string | null>>;
    customGlobalColors?: CustomThemeColors;
    widgetStyles?: Partial<ScreenWidgetStyles>;
    windowFrames?: Partial<ScreenWindowFrames>;
    windowEffects?: Partial<ScreenWindowEffects>;
    windowEffectColors?: Partial<ScreenWindowEffectColors>;
    beatSync?: boolean;
    beatBpm?: number;
    adaptiveTheme?: boolean;
  }) => void;
  onUpdateCrossfade: (patch: Partial<CrossfadeSettings>) => void;
}

const WIDGET_OPTIONS: Array<{
  id: ScreenWidgetType;
  label: string;
  icon: typeof Disc3;
}> = [
  { id: 'player', label: 'Плеер', icon: Disc3 },
  { id: 'lyrics', label: 'Караоке', icon: Mic },
  { id: 'queue', label: 'Очередь', icon: ListMusic },
  { id: 'qr', label: 'QR-код', icon: QrCode },
  { id: 'none', label: 'Скрыть', icon: EyeOff },
];

const CROSSFADE_DURATIONS = [3, 5, 6, 8, 10];

function WidgetIcon({
  widget,
  color,
  size = 'md',
}: {
  widget: ScreenWidgetType;
  color: string;
  size?: 'sm' | 'md';
}) {
  const cls = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  switch (widget) {
    case 'player':
      return <Disc3 className={cls} strokeWidth={1.5} style={{ color }} />;
    case 'lyrics':
      return <Mic className={cls} strokeWidth={1.5} style={{ color }} />;
    case 'queue':
      return <ListMusic className={cls} strokeWidth={1.5} style={{ color }} />;
    case 'qr':
      return <QrCode className={cls} strokeWidth={1.5} style={{ color }} />;
    case 'none':
      return <EyeOff className={cls} strokeWidth={1.5} style={{ color: '#918B80' }} />;
  }
}

export function ScreenLayoutStudio({
  layout,
  crossfade,
  onUpdateLayout,
  onUpdateCrossfade,
}: ScreenLayoutStudioProps) {
  const [selectedSlot, setSelectedSlot] = useState<ScreenSlotId>('main');
  const [bpmDraft, setBpmDraft] = useState<number>(layout.beatBpm ?? 0);
  const [tapCount, setTapCount] = useState(0);
  const tapTimesRef = useRef<number[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onUpdateRef = useRef(onUpdateLayout);
  onUpdateRef.current = onUpdateLayout;

  useEffect(() => {
    setBpmDraft(layout.beatBpm ?? 0);
  }, [layout.beatBpm]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const commitDebounced = (patch: Parameters<ScreenLayoutStudioProps['onUpdateLayout']>[0]) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      onUpdateRef.current(patch);
    }, 140);
  };

  const handleTapBpm = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2400);
    recent.push(now);
    const trimmed = recent.slice(-8);
    tapTimesRef.current = trimmed;
    setTapCount(trimmed.length);

    if (trimmed.length >= 2) {
      const intervals: number[] = [];
      for (let i = 1; i < trimmed.length; i++) {
        intervals.push(trimmed[i] - trimmed[i - 1]);
      }
      const avgMs = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      if (avgMs > 250 && avgMs < 1300) {
        const computedBpm = Math.max(60, Math.min(195, Math.round(60000 / avgMs)));
        setBpmDraft(computedBpm);
        onUpdateLayout({ beatBpm: computedBpm });
      }
    }
  };

  const customGlobalColors = layout.customGlobalColors ?? {};
  const slotCustomColors = layout.slotCustomColors ?? {};
  const globalThemeTokens = resolveThemeTokens(
    layout.globalTheme,
    layout.globalTheme,
    customGlobalColors
  );
  const widgetStyles = layout.widgetStyles ?? DEFAULT_SCREEN_WIDGET_STYLES;
  const windowFrames = normalizeWindowFramesMap(layout.windowFrames);
  const windowEffects = normalizeWindowEffectsMap(layout.windowEffects);
  const windowEffectColors: ScreenWindowEffectColors = {
    ...DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
    ...(layout.windowEffectColors ?? {}),
  };
  const beatSync = layout.beatSync !== false;
  const adaptiveTheme = Boolean(layout.adaptiveTheme);
  const previewBpm = bpmDraft >= 60 ? bpmDraft : 118;
  const previewBeatDur = beatSync ? `${(60 / previewBpm).toFixed(3)}s` : '0.620s';

  const selectedWidget = layout.slots[selectedSlot];
  const selectedSlotThemeId = layout.slotThemes[selectedSlot] ?? 'inherit';
  const selectedSlotCustomHex = slotCustomColors[selectedSlot] ?? null;
  const selectedSlotMeta = SCREEN_SLOT_LABELS[selectedSlot];

  const handleAssignWidget = (nextWidget: ScreenWidgetType) => {
    const currentWidget = layout.slots[selectedSlot];
    if (currentWidget === nextWidget) return;

    const nextSlots: Record<ScreenSlotId, ScreenWidgetType> = { ...layout.slots };

    if (nextWidget !== 'none') {
      const existingSlot = (Object.keys(nextSlots) as ScreenSlotId[]).find(
        (slot) => slot !== selectedSlot && nextSlots[slot] === nextWidget
      );
      if (existingSlot) {
        nextSlots[existingSlot] = currentWidget;
      }
    }

    nextSlots[selectedSlot] = nextWidget;
    onUpdateLayout({ slots: nextSlots });
  };

  const handleToggleWindowEffect = (widget: ActiveWidgetKey, fxId: ActiveWindowEffectId) => {
    const current = (windowEffects[widget] ?? []).filter(
      (id): id is ActiveWindowEffectId => id !== 'none'
    );
    let next: ActiveWindowEffectId[];
    if (current.includes(fxId)) {
      next = current.filter((id) => id !== fxId);
    } else if (current.length >= MAX_COMBINED_WINDOW_EFFECTS) {
      // Keep the newest stack within the 4-layer performance cap
      next = [...current.slice(1), fxId];
    } else {
      next = [...current, fxId];
    }
    onUpdateLayout({
      windowEffects: { [widget]: next } as Partial<ScreenWindowEffects>,
    });
  };

  const handleClearWindowEffects = (widget: ActiveWidgetKey) => {
    onUpdateLayout({
      windowEffects: { [widget]: [] } as Partial<ScreenWindowEffects>,
    });
  };

  const handleSetWindowEffectColor = (widget: ActiveWidgetKey, color: string | null) => {
    onUpdateLayout({
      windowEffectColors: { [widget]: color } as Partial<ScreenWindowEffectColors>,
    });
  };

  const handleSetWindowFrame = (widget: ActiveWidgetKey, frame: WindowFrameStyle) => {
    onUpdateLayout({
      windowFrames: { [widget]: frame } as Partial<ScreenWindowFrames>,
    });
  };

  const handleCopyFrameToAllWindows = (frame: WindowFrameStyle) => {
    onUpdateLayout({
      windowFrames: {
        player: frame,
        lyrics: frame,
        queue: frame,
        qr: frame,
      },
    });
  };

  const handleCopyFxToAllWindows = (sourceWidget: ActiveWidgetKey) => {
    const stack = [...(windowEffects[sourceWidget] ?? [])];
    const color = windowEffectColors[sourceWidget] ?? null;
    onUpdateLayout({
      windowEffects: {
        player: stack,
        lyrics: stack,
        queue: stack,
        qr: stack,
      },
      windowEffectColors: {
        player: color,
        lyrics: color,
        queue: color,
        qr: color,
      },
    });
  };

  const handleResetSlotThemes = () => {
    onUpdateLayout({
      slotThemes: {
        main: 'inherit',
        topRight: 'inherit',
        bottomLeft: 'inherit',
        bottomRight: 'inherit',
      },
      slotCustomColors: {
        main: null,
        topRight: null,
        bottomLeft: null,
        bottomRight: null,
      },
    });
  };

  const handleResetGlobalCustomColors = () => {
    onUpdateLayout({
      customGlobalColors: {
        canvasBg: null,
        tileBg: null,
        accent: null,
        accentSecondary: null,
      },
    });
  };

  const hasAnyCustomSlotTheme =
    Object.values(layout.slotThemes).some((t) => t !== 'inherit') ||
    Object.values(slotCustomColors).some((c) => Boolean(c));

  const hasAnyGlobalCustomColor = Boolean(
    customGlobalColors.canvasBg ||
      customGlobalColors.tileBg ||
      customGlobalColors.accent ||
      customGlobalColors.accentSecondary
  );

  const renderBlueprintTile = (slotId: ScreenSlotId, extraClass: string, compact = false) => {
    const widget = layout.slots[slotId];
    const slotThemeId = layout.slotThemes[slotId] ?? 'inherit';
    const slotHex = slotCustomColors[slotId] ?? null;
    const theme = resolveThemeTokens(slotThemeId, layout.globalTheme, customGlobalColors, slotHex);
    const isSelected = selectedSlot === slotId;
    const isHidden = widget === 'none';
    const fxList = widget === 'none' ? [] : windowEffects[widget] ?? [];
    const fxColor = widget === 'none' ? null : windowEffectColors[widget] ?? null;
    const frameStyle = widget === 'none' ? 'clean' : windowFrames[widget] ?? 'clean';
    const frameShell = getWindowFrameShellProps(frameStyle, theme, true);
    const fxSummary = getWindowEffectSummary(widget, windowEffects);

    return (
      <button
        type="button"
        onClick={() => setSelectedSlot(slotId)}
        className={`relative text-left transition-[border-color,background-color] duration-150 flex flex-col justify-between overflow-hidden ${
          isHidden ? 'rounded-xl border border-dashed' : frameShell.className
        } ${compact ? 'p-3' : 'p-4'} ${extraClass}`}
        style={
          isHidden
            ? {
                backgroundColor: 'rgba(18, 17, 15, 0.58)',
                borderColor: isSelected ? theme.accent : 'rgba(239, 233, 222, 0.1)',
                boxShadow: isSelected ? `0 0 0 1px ${theme.accent}` : undefined,
              }
            : {
                ...frameShell.style,
                ...(isSelected
                  ? {
                      borderColor: theme.accent,
                      boxShadow: frameShell.style.boxShadow
                        ? `${frameShell.style.boxShadow}, 0 0 0 1px ${theme.accent}`
                        : `0 0 0 1px ${theme.accent}`,
                    }
                  : {}),
              }
        }
      >
        {!isHidden ? (
          <>
            <ScreenWindowFxLayer
              effects={fxList}
              colorOverride={fxColor}
              theme={theme}
              isPlaying={true}
              beatSync={beatSync}
              compact={true}
            />
            <ScreenWindowFrameOverlay
              frame={frameStyle}
              theme={theme}
              label={SCREEN_WIDGET_LABELS[widget]}
              compact={true}
            />
          </>
        ) : null}

        <div
          className={`relative z-[2] flex items-center justify-between gap-2 w-full min-w-0 ${
            !isHidden && frameStyle === 'retro-os' ? 'pt-3.5' : ''
          }`}
        >
          <span className="text-xs font-medium text-[#AAA398] truncate">
            {SCREEN_SLOT_LABELS[slotId].title}
          </span>
          {(slotThemeId !== 'inherit' || Boolean(slotHex)) && !isHidden ? (
            <span
              aria-hidden="true"
              title="Свой цвет окна"
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#EFE9DE]/30"
              style={{ backgroundColor: slotHex ?? theme.swatch }}
            />
          ) : null}
        </div>

        <div
          className={`relative z-[2] flex flex-col items-center justify-center text-center my-auto ${
            compact ? 'gap-0.5' : 'gap-1.5'
          }`}
        >
          <WidgetIcon widget={widget} color={theme.accent} size={compact ? 'sm' : 'md'} />
          <span
            className={`font-semibold truncate max-w-full ${
              compact ? 'text-xs' : 'text-sm'
            } ${isHidden ? 'text-[#918B80]' : 'text-[#EFE9DE]'}`}
          >
            {SCREEN_WIDGET_LABELS[widget]}
          </span>
          {!isHidden ? (
            <span
              className="text-xs truncate max-w-full opacity-90"
              style={{ color: theme.accentText }}
            >
              {frameStyle !== 'clean' ? `${getWindowFrameLabel(widget, windowFrames)} · ` : ''}
              {getWidgetStyleLabel(widget, widgetStyles)}
              {fxList.length > 0 ? ` · ${fxSummary}` : ''}
            </span>
          ) : null}
        </div>

        <div className="relative z-[2] h-1 w-full rounded-full bg-[#EFE9DE]/[0.08] overflow-hidden">
          {!isHidden ? (
            <div
              className="h-full w-full rounded-full origin-left"
              style={{
                transform: `scaleX(${isSelected ? 1 : 0.45})`,
                backgroundColor: theme.accent,
                opacity: isSelected ? 0.95 : 0.45,
              }}
            />
          ) : null}
        </div>
      </button>
    );
  };

  const previewStyle: CSSProperties = {
    backgroundColor: globalThemeTokens.canvasBg,
    ['--beat-dur' as string]: previewBeatDur,
  };

  return (
    <div className="space-y-6">
      {/* SECTION 1: INTERACTIVE VISUAL SCREEN GRID BLUEPRINT */}
      <div className="space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <LayoutGrid className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
            <h3 className="text-sm font-semibold text-[#EFE9DE]">
              Схема окон на Экране (нажмите на любой блок)
            </h3>
          </div>
          <p className="text-xs text-[#AAA398] leading-relaxed max-w-2xl">
            Назначьте в любой блок Плеер, Караоке, Очередь или QR, объединяйте до {MAX_COMBINED_WINDOW_EFFECTS} эффектов в одном окне, меняйте их цвет и синхронизируйте с ритмом музыки.
          </p>
        </div>

        {/* Quick Presets Row */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#AAA398] mr-1">Быстрые раскладки:</span>
          {SCREEN_LAYOUT_PRESETS.map((preset) => {
            const isActive =
              layout.slots.main === preset.slots.main &&
              layout.slots.topRight === preset.slots.topRight &&
              layout.slots.bottomLeft === preset.slots.bottomLeft &&
              layout.slots.bottomRight === preset.slots.bottomRight;

            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateLayout({ slots: preset.slots })}
                className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#E5A94C]/15 border-[#E5A94C]/45 text-[#F4D19B]'
                    : 'bg-[#12110F] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Visual Live Miniature + Inspector Split */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
          {/* Interactive Miniature of the 16:9 Screen */}
          <div
            className="xl:col-span-7 rounded-2xl border border-[#EFE9DE]/[0.1] p-4 flex flex-col gap-3 transition-colors duration-300"
            style={previewStyle}
          >
            <div className="flex items-center justify-between text-xs text-[#AAA398] px-0.5">
              <span>Предпросмотр Экрана (16:9)</span>
              <span style={{ color: globalThemeTokens.accentText }}>
                {beatSync ? `Ритм ${bpmDraft >= 60 ? `${bpmDraft} BPM` : 'Авто'}` : 'Без ритма'} ·{' '}
                {adaptiveTheme ? 'Авто по треку' : globalThemeTokens.label}
              </span>
            </div>

            <div className="grid grid-cols-12 gap-3 h-[228px] sm:h-[252px]">
              {renderBlueprintTile('main', 'col-span-6 h-full')}
              <div className="col-span-6 grid grid-rows-2 gap-3 h-full">
                {renderBlueprintTile('topRight', 'h-full', true)}
                <div className="grid grid-cols-2 gap-3 h-full">
                  {renderBlueprintTile('bottomLeft', 'h-full', true)}
                  {renderBlueprintTile('bottomRight', 'h-full', true)}
                </div>
              </div>
            </div>
          </div>

          {/* Selected Slot Controls */}
          <div className="xl:col-span-5 rounded-2xl bg-[#12110F] border border-[#EFE9DE]/[0.08] p-4 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div>
                <p className="text-sm font-semibold text-[#EFE9DE]">{selectedSlotMeta.title}</p>
                <p className="text-xs text-[#AAA398]">{selectedSlotMeta.subtitle}</p>
              </div>

              <div className="space-y-2">
                <p className="text-xs text-[#AAA398]">Что показать в этом окне:</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-2 gap-2">
                  {WIDGET_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = selectedWidget === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleAssignWidget(opt.id)}
                        className={`inline-flex items-center gap-2 h-9 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C] font-semibold'
                            : 'bg-[#1C1A18] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#EFE9DE]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Selected Window Frame + Combinable Effects + Color Override */}
            {selectedWidget !== 'none' ? (
              <div className="pt-3 border-t border-[#EFE9DE]/[0.08] space-y-3">
                {/* Window Frame / Border Architecture Picker */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#AAA398] inline-flex items-center gap-1.5">
                      <Frame className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
                      Рамка и форма окна:
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyFrameToAllWindows(windowFrames[selectedWidget] ?? 'clean')
                      }
                      className="text-xs text-[#E5A94C] hover:underline whitespace-nowrap"
                    >
                      Ко всем окнам
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-2 gap-1.5">
                    {WINDOW_FRAME_OPTIONS.map((frameOpt) => {
                      const activeFrame = (windowFrames[selectedWidget] ?? 'clean') === frameOpt.id;
                      return (
                        <button
                          key={frameOpt.id}
                          type="button"
                          title={frameOpt.hint}
                          onClick={() => handleSetWindowFrame(selectedWidget, frameOpt.id)}
                          className={`h-8 px-2.5 rounded-lg border text-xs font-medium truncate text-left transition-colors ${
                            activeFrame
                              ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C] font-semibold'
                              : 'bg-[#1C1A18] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                          }`}
                        >
                          {frameOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-[#EFE9DE]/[0.06]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#AAA398] inline-flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
                      Эффекты окна (до {MAX_COMBINED_WINDOW_EFFECTS} вместе):
                    </p>
                    <div className="flex items-center gap-2">
                      {(windowEffects[selectedWidget]?.length ?? 0) > 0 ? (
                        <button
                          type="button"
                          onClick={() => handleClearWindowEffects(selectedWidget)}
                          className="text-xs text-[#AAA398] hover:text-[#EFE9DE] whitespace-nowrap"
                        >
                          Очистить
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleCopyFxToAllWindows(selectedWidget)}
                        className="text-xs text-[#E5A94C] hover:underline whitespace-nowrap"
                      >
                        Ко всем окнам
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-2 gap-1.5">
                    {WINDOW_EFFECT_OPTIONS.map((fxOpt) => {
                      const activeFx = (windowEffects[selectedWidget] ?? []).includes(fxOpt.id);
                      return (
                        <button
                          key={fxOpt.id}
                          type="button"
                          title={fxOpt.hint}
                          onClick={() => handleToggleWindowEffect(selectedWidget, fxOpt.id)}
                          className={`h-8 px-2.5 rounded-lg border text-xs font-medium truncate text-left transition-colors ${
                            activeFx
                              ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C] font-semibold'
                              : 'bg-[#1C1A18] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                          }`}
                        >
                          {fxOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Per-Window Effect Color Picker */}
                <EffectColorBar
                  label="Цвет эффектов этого окна:"
                  value={windowEffectColors[selectedWidget] ?? null}
                  onChange={(c) => handleSetWindowEffectColor(selectedWidget, c)}
                  onDebouncedHex={(hex) =>
                    commitDebounced({
                      windowEffectColors: {
                        [selectedWidget]: hex,
                      } as Partial<ScreenWindowEffectColors>,
                    })
                  }
                />
              </div>
            ) : null}

            {/* Individual Window Color Theme Override + Free Hex Color Picker */}
            <div className="pt-3 border-t border-[#EFE9DE]/[0.08] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[#AAA398]">Цвет только этого окна:</span>
                {selectedSlotThemeId !== 'inherit' || selectedSlotCustomHex ? (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLayout({
                        slotThemes: { [selectedSlot]: 'inherit' },
                        slotCustomColors: { [selectedSlot]: null },
                      })
                    }
                    className="text-xs text-[#E5A94C] hover:underline whitespace-nowrap"
                  >
                    Как общий фон
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateLayout({
                      slotThemes: { [selectedSlot]: 'inherit' },
                      slotCustomColors: { [selectedSlot]: null },
                    })
                  }
                  className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                    selectedSlotThemeId === 'inherit' && !selectedSlotCustomHex
                      ? 'bg-[#262421] border-[#EFE9DE]/35 text-[#EFE9DE]'
                      : 'bg-[#1C1A18] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                  }`}
                >
                  Как экран
                </button>

                {SCREEN_THEME_LIST.map((t) => {
                  const active = selectedSlotThemeId === t.id && !selectedSlotCustomHex;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={t.label}
                      aria-label={`Цвет окна: ${t.label}`}
                      onClick={() =>
                        onUpdateLayout({
                          slotThemes: { [selectedSlot]: t.id },
                          slotCustomColors: { [selectedSlot]: null },
                        })
                      }
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
                        active
                          ? 'border-[#EFE9DE] ring-2 ring-[#EFE9DE] ring-offset-1 ring-offset-[#12110F]'
                          : 'border-[#EFE9DE]/[0.14] hover:border-[#EFE9DE]/45'
                      }`}
                      style={{ backgroundColor: t.canvasBg }}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full"
                        style={{ backgroundColor: t.swatch }}
                      />
                    </button>
                  );
                })}

                <label
                  title="Любой свой цвет для этого окна"
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    selectedSlotCustomHex
                      ? 'border-[#EFE9DE]/45 bg-[#262421] text-[#EFE9DE]'
                      : 'border-[#EFE9DE]/[0.12] bg-[#1C1A18] text-[#AAA398] hover:border-[#EFE9DE]/35'
                  }`}
                >
                  <input
                    type="color"
                    value={
                      isValidHexColor(selectedSlotCustomHex)
                        ? selectedSlotCustomHex
                        : globalThemeTokens.accent
                    }
                    onChange={(e) =>
                      commitDebounced({
                        slotCustomColors: { [selectedSlot]: e.target.value },
                      })
                    }
                    className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer p-0"
                  />
                  <span>Свой</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1B: MUSIC RHYTHM (BPM) SYNCHRONIZATION */}
      <div className="pt-5 border-t border-[#EFE9DE]/[0.08] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
              <h3 className="text-sm font-semibold text-[#EFE9DE]">
                Синхронизация эффектов с ритмом музыки (BPM)
              </h3>
            </div>
            <p className="text-xs text-[#AAA398] leading-relaxed max-w-xl">
              В режиме «Авто» определяется реальный BPM песни, а на самом Экране можно одним нажатием включить «Живой бит» по микрофону.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onUpdateLayout({ beatSync: !beatSync })}
            className={`h-9 px-4 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              beatSync
                ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C]'
                : 'bg-[#12110F] hover:bg-[#262421] border-[#EFE9DE]/[0.1] text-[#AAA398] hover:text-[#EFE9DE]'
            }`}
          >
            {beatSync ? 'Ритм-синхронизация вкл.' : 'Ритм-синхронизация выкл.'}
          </button>
        </div>

        {beatSync ? (
          <div className="rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {BEAT_TEMPO_PRESETS.map((preset) => {
                const active = (preset.bpm === 0 && bpmDraft === 0) || bpmDraft === preset.bpm;
                return (
                  <button
                    key={preset.bpm}
                    type="button"
                    onClick={() => {
                      tapTimesRef.current = [];
                      setTapCount(0);
                      setBpmDraft(preset.bpm);
                      onUpdateLayout({ beatBpm: preset.bpm });
                    }}
                    className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#E5A94C]/18 border-[#E5A94C]/45 text-[#F4D19B] font-semibold'
                        : 'bg-[#1C1A18] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleTapBpm}
                className="h-8 px-3 rounded-lg border border-[#E5A94C]/45 bg-[#E5A94C]/15 hover:bg-[#E5A94C]/25 active:scale-95 text-xs font-semibold text-[#F4D19B] transition-[background-color,border-color,transform] whitespace-nowrap"
              >
                {tapCount >= 2 && bpmDraft >= 60
                  ? `Настучать бит · ${bpmDraft}`
                  : 'Настучать бит (Tap)'}
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="beat-bpm-slider" className="text-[#AAA398]">
                  Точный темп вручную:
                </label>
                <span className="font-mono tabular-nums text-[#E5A94C]">
                  {bpmDraft >= 60 ? `${bpmDraft} BPM` : 'Авто по треку'}
                </span>
              </div>
              <input
                id="beat-bpm-slider"
                type="range"
                min={60}
                max={195}
                step={1}
                value={bpmDraft >= 60 ? bpmDraft : 118}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setBpmDraft(val);
                  commitDebounced({ beatBpm: val });
                }}
                className="w-full accent-[#E5A94C] cursor-pointer"
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* SECTION 2: PER-WINDOW VISUAL STYLES, COMBINABLE EFFECTS & COLORS */}
      <div className="pt-5 border-t border-[#EFE9DE]/[0.08] space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
            <h3 className="text-sm font-semibold text-[#EFE9DE]">
              Стили, комбинации эффектов и цвета для каждого окна
            </h3>
          </div>
          <p className="text-xs text-[#AAA398] leading-relaxed max-w-2xl">
            Включайте сразу несколько эффектов на одном окне (например «Неон-рамка + Спектр + Лучи сцены») и задавайте им собственный цвет или радужный режим.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(
            [
              { key: 'player', label: 'Плеер', icon: Disc3, options: PLAYER_STYLE_OPTIONS },
              { key: 'qr', label: 'QR-код', icon: QrCode, options: QR_STYLE_OPTIONS },
              { key: 'lyrics', label: 'Караоке-текст', icon: Mic, options: LYRICS_STYLE_OPTIONS },
              { key: 'queue', label: 'Очередь', icon: ListMusic, options: QUEUE_STYLE_OPTIONS },
            ] as const
          ).map(({ key, label, icon: Icon, options }) => {
            const activeFxList = windowEffects[key] ?? [];
            const fxColor = windowEffectColors[key] ?? null;
            const activeFrame = windowFrames[key] ?? 'clean';
            return (
              <div
                key={key}
                className="rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.08] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#EFE9DE]">
                    <Icon className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
                    <span>{label}</span>
                  </div>
                  <span className="text-xs text-[#E5A94C] truncate">
                    {activeFrame !== 'clean' ? `${getWindowFrameLabel(key, windowFrames)} · ` : ''}
                    {getWidgetStyleLabel(key, widgetStyles)}
                    {activeFxList.length > 0 ? ` · ${getWindowEffectSummary(key, windowEffects)}` : ''}
                  </span>
                </div>

                {/* Window Frame / Section Border Style Picker */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#AAA398] flex items-center gap-1.5">
                      <Frame className="w-3.5 h-3.5 text-[#E5A94C]" strokeWidth={1.5} />
                      Рамка и форма секции:
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopyFrameToAllWindows(activeFrame)}
                      className="text-xs text-[#AAA398] hover:text-[#E5A94C] whitespace-nowrap"
                    >
                      Всем окнам
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {WINDOW_FRAME_OPTIONS.map((frameOpt) => {
                      const active = activeFrame === frameOpt.id;
                      return (
                        <button
                          key={frameOpt.id}
                          type="button"
                          title={frameOpt.hint}
                          onClick={() => handleSetWindowFrame(key, frameOpt.id)}
                          className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C] font-semibold'
                              : 'bg-[#1C1A18] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                          }`}
                        >
                          {frameOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#EFE9DE]/[0.06] space-y-2">
                  <p className="text-xs text-[#AAA398]">
                    Вид секции ({options.length} вариантов):
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {options.map((opt) => {
                      const active = widgetStyles[key] === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateLayout({
                              widgetStyles: { [key]: opt.id } as Partial<ScreenWidgetStyles>,
                            })
                          }
                          className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                            active
                              ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C]'
                              : 'bg-[#1C1A18] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#EFE9DE]'
                          }`}
                        >
                          <p className="text-xs font-semibold truncate">{opt.label}</p>
                          <p
                            className={`text-xs truncate mt-0.5 ${
                              active ? 'text-[#161513]/75' : 'text-[#AAA398]'
                            }`}
                          >
                            {opt.hint}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Multi-select Combinable Window Effects */}
                <div className="pt-3 border-t border-[#EFE9DE]/[0.06] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#AAA398] flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[#E5A94C]" strokeWidth={1.5} />
                      Эффекты ({activeFxList.length}/{MAX_COMBINED_WINDOW_EFFECTS}):
                    </p>
                    {activeFxList.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => handleClearWindowEffects(key)}
                        className="text-xs text-[#AAA398] hover:text-[#EFE9DE]"
                      >
                        Сбросить
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {WINDOW_EFFECT_OPTIONS.map((opt) => {
                      const active = activeFxList.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.hint}
                          onClick={() => handleToggleWindowEffect(key, opt.id)}
                          className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#E5A94C]/18 border-[#E5A94C]/50 text-[#F4D19B] font-semibold'
                              : 'bg-[#1C1A18] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <EffectColorBar
                    label="Цвет эффектов:"
                    value={fxColor}
                    onChange={(c) => handleSetWindowEffectColor(key, c)}
                    onDebouncedHex={(hex) =>
                      commitDebounced({
                        windowEffectColors: { [key]: hex } as Partial<ScreenWindowEffectColors>,
                      })
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 3: GLOBAL SCREEN THEME + FULL COLOR FREEDOM */}
      <div className="pt-5 border-t border-[#EFE9DE]/[0.08] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
            <h3 className="text-sm font-semibold text-[#EFE9DE]">
              Общая цветовая тема и свободная палитра Экрана
            </h3>
          </div>
          <div className="flex items-center gap-3">
            {hasAnyGlobalCustomColor ? (
              <button
                type="button"
                onClick={handleResetGlobalCustomColors}
                className="inline-flex items-center gap-1.5 text-xs text-[#E5A94C] hover:underline whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                Сбросить свои цвета
              </button>
            ) : null}
            {hasAnyCustomSlotTheme ? (
              <button
                type="button"
                onClick={handleResetSlotThemes}
                className="text-xs text-[#AAA398] hover:text-[#E5A94C] transition-colors whitespace-nowrap"
              >
                Сбросить цвета окон
              </button>
            ) : null}
          </div>
        </div>

        {/* Adaptive Theme by Currently Playing Track */}
        <div
          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 transition-colors ${
            adaptiveTheme
              ? 'bg-[#E5A94C]/[0.1] border-[#E5A94C]/40'
              : 'bg-[#12110F] border-[#EFE9DE]/[0.08]'
          }`}
        >
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#E5A94C] shrink-0" strokeWidth={1.5} />
              <p className="text-xs font-semibold text-[#EFE9DE]">
                Адаптация темы по треку
              </p>
            </div>
            <p className="text-xs text-[#AAA398] leading-relaxed">
              Экран автоматически подбирает цвета фона, акцентов и свечения под обложку текущей песни и плавно перестраивается при смене трека. Свои цвета отдельных окон сохраняются.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateLayout({ adaptiveTheme: !adaptiveTheme })}
            className={`h-9 px-4 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              adaptiveTheme
                ? 'bg-[#E5A94C] border-[#E5A94C] text-[#161513]'
                : 'bg-[#1C1A18] hover:bg-[#262421] border-[#EFE9DE]/[0.1] text-[#EFE9DE]'
            }`}
          >
            {adaptiveTheme ? 'Включена' : 'Выключена'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {SCREEN_THEME_LIST.map((theme) => {
            const active = layout.globalTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => onUpdateLayout({ globalTheme: theme.id })}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors ${
                  active
                    ? 'border-[#EFE9DE]/45 text-[#EFE9DE]'
                    : 'border-[#EFE9DE]/[0.08] text-[#AAA398] hover:border-[#EFE9DE]/[0.24]'
                }`}
                style={{
                  backgroundColor: active ? theme.tileBg : '#12110F',
                }}
              >
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full shrink-0 border border-[#EFE9DE]/25"
                  style={{ backgroundColor: theme.swatch }}
                />
                <span className="text-xs font-medium truncate">{theme.label}</span>
              </button>
            );
          })}
        </div>

        {/* Free Custom Color Pickers for Global Theme */}
        <div className="rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.08] p-4 space-y-3">
          <p className="text-xs font-medium text-[#EFE9DE]">
            Своя палитра (переопределяет любой цвет выбранной темы):
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(
              [
                {
                  key: 'canvasBg',
                  label: 'Фон экрана',
                  fallback: globalThemeTokens.canvasBg,
                },
                {
                  key: 'tileBg',
                  label: 'Фон окон',
                  fallback: '#1C1A18',
                },
                {
                  key: 'accent',
                  label: 'Главный акцент',
                  fallback: globalThemeTokens.accent,
                },
                {
                  key: 'accentSecondary',
                  label: 'Второй акцент',
                  fallback: globalThemeTokens.accentSecondary,
                },
              ] as const
            ).map(({ key, label, fallback }) => {
              const currentHex = customGlobalColors[key] ?? null;
              const pickerValue = isValidHexColor(currentHex) ? currentHex : fallback;
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#1C1A18] border border-[#EFE9DE]/[0.08]"
                >
                  <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                    <input
                      type="color"
                      value={pickerValue}
                      onChange={(e) =>
                        commitDebounced({
                          customGlobalColors: { [key]: e.target.value },
                        })
                      }
                      className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer shrink-0 p-0"
                    />
                    <span className="text-xs text-[#EFE9DE] truncate">{label}</span>
                  </label>
                  {currentHex ? (
                    <button
                      type="button"
                      title="Сбросить цвет"
                      onClick={() =>
                        onUpdateLayout({ customGlobalColors: { [key]: null } })
                      }
                      className="text-xs text-[#AAA398] hover:text-[#EFE9DE] px-1"
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* SECTION 4: SEAMLESS TRANSITION & DJ CROSSFADE CONTROLS */}
      <div className="pt-5 border-t border-[#EFE9DE]/[0.08] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Waves className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
              <h3 className="text-sm font-semibold text-[#EFE9DE]">
                Плавное сведение треков (кроссфейд)
              </h3>
            </div>
            <p className="text-xs text-[#AAA398] leading-relaxed max-w-xl">
              Следующий трек буферизуется заранее. Когда кроссфейд включён, в конце трека музыка плавно затухает и смешивается со следующим треком; если выключен — следующий трек стартует сразу без паузы.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onUpdateCrossfade({ enabled: !crossfade.enabled })}
            className={`h-9 px-4 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              crossfade.enabled
                ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C]'
                : 'bg-[#12110F] hover:bg-[#262421] border-[#EFE9DE]/[0.1] text-[#AAA398] hover:text-[#EFE9DE]'
            }`}
          >
            {crossfade.enabled ? 'Кроссфейд вкл.' : 'Кроссфейд выкл.'}
          </button>
        </div>

        {crossfade.enabled ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#AAA398] mr-1">Длительность смешивания:</span>
            {CROSSFADE_DURATIONS.map((sec) => {
              const active = crossfade.durationSec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onUpdateCrossfade({ durationSec: sec })}
                  className={`h-8 px-3 rounded-lg border text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#E5A94C]/18 border-[#E5A94C]/45 text-[#F4D19B] font-semibold'
                      : 'bg-[#12110F] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                  }`}
                >
                  {sec} сек
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function EffectColorBar({
  label,
  value,
  onChange,
  onDebouncedHex,
}: {
  label: string;
  value: string | null;
  onChange: (next: string | null) => void;
  onDebouncedHex: (hex: string) => void;
}) {
  const isCustomHex =
    isValidHexColor(value) && !EFFECT_COLOR_PRESETS.some((p) => p.value === value);

  return (
    <div className="space-y-2 pt-1">
      <p className="text-xs text-[#AAA398]">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        {EFFECT_COLOR_PRESETS.map((preset) => {
          const active = value === preset.value;
          if (preset.value === null) {
            return (
              <button
                key="theme"
                type="button"
                onClick={() => onChange(null)}
                className={`h-7 px-2.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#262421] border-[#EFE9DE]/40 text-[#EFE9DE]'
                    : 'bg-[#1C1A18] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                }`}
              >
                {preset.label}
              </button>
            );
          }
          return (
            <button
              key={preset.value}
              type="button"
              title={preset.label}
              aria-label={`Цвет эффекта: ${preset.label}`}
              onClick={() => onChange(preset.value)}
              className={`w-5 h-5 rounded-full border transition-colors ${
                active
                  ? 'border-[#EFE9DE] ring-2 ring-[#EFE9DE] ring-offset-1 ring-offset-[#12110F]'
                  : 'border-[#EFE9DE]/25 hover:border-[#EFE9DE]/65'
              }`}
              style={{ background: preset.preview }}
            />
          );
        })}

        <label
          title="Выбрать любой цвет эффекта"
          className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-md border text-xs cursor-pointer transition-colors ${
            isCustomHex
              ? 'border-[#EFE9DE]/45 bg-[#262421] text-[#EFE9DE]'
              : 'border-[#EFE9DE]/[0.1] bg-[#1C1A18] text-[#AAA398] hover:border-[#EFE9DE]/35'
          }`}
        >
          <input
            type="color"
            value={isValidHexColor(value) ? value : '#E5A94C'}
            onChange={(e) => onDebouncedHex(e.target.value)}
            className="w-3.5 h-3.5 rounded border-0 bg-transparent cursor-pointer p-0"
          />
          <span>Свой</span>
        </label>
      </div>
    </div>
  );
}
