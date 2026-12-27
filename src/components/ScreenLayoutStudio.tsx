import {
  Activity,
  Check,
  ChevronDown,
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
import { AnimatePresence, motion } from 'motion/react';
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
  mode?: 'all' | 'design' | 'layout-windows' | 'global-theme' | 'music';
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
      return <EyeOff className={cls} strokeWidth={1.5} style={{ color: '#7C7C85' }} />;
  }
}

export function ScreenLayoutStudio({
  layout,
  crossfade,
  mode = 'all',
  onUpdateLayout,
  onUpdateCrossfade,
}: ScreenLayoutStudioProps) {
  const [selectedSlot, setSelectedSlot] = useState<ScreenSlotId>('main');
  const [expandedWidgets, setExpandedWidgets] = useState<Record<ActiveWidgetKey, boolean>>({
    player: false,
    qr: false,
    lyrics: false,
    queue: false,
  });
  const [openPickers, setOpenPickers] = useState<Record<string, boolean>>({});
  const [bpmDraft, setBpmDraft] = useState<number>(layout.beatBpm ?? 0);

  const toggleWidgetCard = (key: ActiveWidgetKey) => {
    setExpandedWidgets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const togglePicker = (pickerId: string) => {
    setOpenPickers((prev) => ({ ...prev, [pickerId]: !prev[pickerId] }));
  };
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
          isHidden ? 'rounded-2xl border border-dashed' : frameShell.className
        } ${compact ? 'p-3' : 'p-4'} ${extraClass}`}
        style={
          isHidden
            ? {
                backgroundColor: 'rgba(18, 17, 15, 0.58)',
                borderColor: isSelected ? theme.accent : 'rgba(238, 240, 245, 0.1)',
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
          <span className="text-xs font-medium text-[#A6A6AE] truncate">
            {SCREEN_SLOT_LABELS[slotId].title}
          </span>
          {(slotThemeId !== 'inherit' || Boolean(slotHex)) && !isHidden ? (
            <span
              aria-hidden="true"
              title="Свой цвет окна"
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#F5F5F7]/30"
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
            } ${isHidden ? 'text-[#7C7C85]' : 'text-[#F5F5F7]'}`}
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

        <div className="relative z-[2] h-1 w-full rounded-full bg-[#F5F5F7]/[0.08] overflow-hidden">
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

  const showMusic = mode === 'all' || mode === 'music';
  const showLayoutWindows =
    mode === 'all' || mode === 'design' || mode === 'layout-windows';
  const showGlobalTheme =
    mode === 'all' || mode === 'design' || mode === 'global-theme';
  const showDesign = showLayoutWindows || showGlobalTheme;

  return (
    <div className="space-y-6">
      {/* SECTION 0: SEAMLESS TRANSITION & DJ CROSSFADE CONTROLS */}
      {showMusic ? (
      <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Waves className="w-4 h-4 text-[#F5F5F7] shrink-0" strokeWidth={1.5} />
            <h3 className="text-sm font-semibold text-[#F5F5F7]">
              Кроссфейд треков
            </h3>
            <span className="text-xs text-[#7C7C85] hidden sm:inline truncate">
              · плавное сведение без пауз
            </span>
          </div>

          <button
            type="button"
            onClick={() => onUpdateCrossfade({ enabled: !crossfade.enabled })}
            className={`h-8 px-3.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              crossfade.enabled
                ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7]'
                : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.1] text-[#A6A6AE] hover:text-[#F5F5F7]'
            }`}
          >
            {crossfade.enabled ? 'Вкл.' : 'Выкл.'}
          </button>
        </div>

        <AnimatePresence initial={false}>
          {crossfade.enabled ? (
            <motion.div
              key="top-crossfade-durations"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-wrap items-center gap-1.5"
            >
              <span className="text-xs text-[#A6A6AE] mr-1">Длительность:</span>
              {CROSSFADE_DURATIONS.map((sec) => {
                const active = crossfade.durationSec === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onUpdateCrossfade({ durationSec: sec })}
                    className={`h-7 px-2.5 rounded-lg border text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#F5F5F7]/18 border-[#F5F5F7]/45 text-[#FFFFFF] font-semibold'
                        : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {sec} сек
                  </button>
                );
              })}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
      ) : null}

      {/* SECTION 1: INTERACTIVE VISUAL SCREEN GRID BLUEPRINT */}
      {showLayoutWindows ? (
      <div className="space-y-3">
        {/* Quick Presets Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LayoutGrid className="w-4 h-4 text-[#F5F5F7]" strokeWidth={1.5} />
            <h3 className="text-xs font-semibold text-[#F5F5F7]">
              Схема окон (нажмите на блок)
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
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
                  className={`h-7 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#F5F5F7]/15 border-[#F5F5F7]/45 text-[#FFFFFF]'
                      : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual Live Miniature + Inspector Split */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Interactive Miniature of the 16:9 Screen */}
          <div
            className="xl:col-span-7 rounded-2xl border border-[#F5F5F7]/[0.1] p-3.5 flex flex-col gap-2.5 transition-colors duration-300"
            style={previewStyle}
          >
            <div className="flex items-center justify-between text-xs text-[#A6A6AE] px-0.5">
              <span>Предпросмотр Экрана (16:9)</span>
              <span style={{ color: globalThemeTokens.accentText }}>
                {beatSync ? `Ритм ${bpmDraft >= 60 ? `${bpmDraft} BPM` : 'Авто'}` : 'Без ритма'} ·{' '}
                {adaptiveTheme ? 'Авто по треку' : globalThemeTokens.label}
              </span>
            </div>

            <div className="grid grid-cols-12 gap-2.5 h-[220px]">
              {renderBlueprintTile('main', 'col-span-6 h-full')}
              <div className="col-span-6 grid grid-rows-2 gap-2.5 h-full">
                {renderBlueprintTile('topRight', 'h-full', true)}
                <div className="grid grid-cols-2 gap-2.5 h-full">
                  {renderBlueprintTile('bottomLeft', 'h-full', true)}
                  {renderBlueprintTile('bottomRight', 'h-full', true)}
                </div>
              </div>
            </div>
          </div>

          {/* Selected Slot Controls (compact collapsible dropdowns) */}
          <div className="xl:col-span-5 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] p-3.5 space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#F5F5F7]">{selectedSlotMeta.title}</p>
                <p className="text-[11px] text-[#7C7C85] truncate">{selectedSlotMeta.subtitle}</p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {WIDGET_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = selectedWidget === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleAssignWidget(opt.id)}
                      className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7] font-semibold'
                          : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#F5F5F7]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Frame + Effects Dropdowns for Selected Slot */}
            {selectedWidget !== 'none' ? (
              <div className="pt-2.5 border-t border-[#F5F5F7]/[0.07] space-y-2">
                {/* Slot Frame Dropdown */}
                <div className="rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.07] overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => togglePicker('slot-frame')}
                      className="flex-1 flex items-center justify-between gap-2 text-left min-w-0"
                    >
                      <span className="flex items-center gap-1.5 text-xs text-[#A6A6AE] min-w-0">
                        <Frame className="w-3.5 h-3.5 text-[#F5F5F7] shrink-0" strokeWidth={1.5} />
                        <span>Рамка:</span>
                        <span className="text-[#F5F5F7] font-medium truncate">
                          {getWindowFrameLabel(selectedWidget, windowFrames)}
                        </span>
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-[#7C7C85] shrink-0 transition-transform duration-200 ${
                          openPickers['slot-frame'] ? 'rotate-180 text-[#F5F5F7]' : ''
                        }`}
                        strokeWidth={1.5}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyFrameToAllWindows(windowFrames[selectedWidget] ?? 'clean')
                      }
                      className="text-[11px] text-[#7C7C85] hover:text-[#F5F5F7] whitespace-nowrap pl-1 border-l border-[#F5F5F7]/[0.08]"
                    >
                      Всем
                    </button>
                  </div>
                  <AnimatePresence initial={false}>
                    {openPickers['slot-frame'] ? (
                      <motion.div
                        key="slot-frame-list"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.14 }}
                        className="px-2 pb-2 pt-1 border-t border-[#F5F5F7]/[0.06] max-h-36 overflow-y-auto grid grid-cols-2 gap-1"
                      >
                        {WINDOW_FRAME_OPTIONS.map((frameOpt) => {
                          const activeFrame = (windowFrames[selectedWidget] ?? 'clean') === frameOpt.id;
                          return (
                            <button
                              key={frameOpt.id}
                              type="button"
                              title={frameOpt.hint}
                              onClick={() => handleSetWindowFrame(selectedWidget, frameOpt.id)}
                              className={`h-7 px-2 rounded-lg text-xs truncate text-left transition-colors ${
                                activeFrame
                                  ? 'bg-[#F5F5F7] text-[#0B0B0D] font-semibold'
                                  : 'hover:bg-[#1C1C20] text-[#A6A6AE] hover:text-[#F5F5F7]'
                              }`}
                            >
                              {frameOpt.label}
                            </button>
                          );
                        })}
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>

                {/* Slot Effects Dropdown */}
                <div className="rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.07] overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => togglePicker('slot-fx')}
                      className="flex-1 flex items-center justify-between gap-2 text-left min-w-0"
                    >
                      <span className="flex items-center gap-1.5 text-xs text-[#A6A6AE] min-w-0">
                        <Layers className="w-3.5 h-3.5 text-[#F5F5F7] shrink-0" strokeWidth={1.5} />
                        <span>
                          Эффекты ({windowEffects[selectedWidget]?.length ?? 0}/
                          {MAX_COMBINED_WINDOW_EFFECTS}):
                        </span>
                        <span className="text-[#F5F5F7] font-medium truncate">
                          {(windowEffects[selectedWidget]?.length ?? 0) > 0
                            ? getWindowEffectSummary(selectedWidget, windowEffects)
                            : 'Нет'}
                        </span>
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-[#7C7C85] shrink-0 transition-transform duration-200 ${
                          openPickers['slot-fx'] ? 'rotate-180 text-[#F5F5F7]' : ''
                        }`}
                        strokeWidth={1.5}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyFxToAllWindows(selectedWidget)}
                      className="text-[11px] text-[#7C7C85] hover:text-[#F5F5F7] whitespace-nowrap pl-1 border-l border-[#F5F5F7]/[0.08]"
                    >
                      Всем
                    </button>
                  </div>
                  <AnimatePresence initial={false}>
                    {openPickers['slot-fx'] ? (
                      <motion.div
                        key="slot-fx-list"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.14 }}
                        className="px-2 pb-2 pt-1 border-t border-[#F5F5F7]/[0.06] space-y-2"
                      >
                        <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1">
                          {WINDOW_EFFECT_OPTIONS.map((fxOpt) => {
                            const activeFx = (windowEffects[selectedWidget] ?? []).includes(fxOpt.id);
                            return (
                              <button
                                key={fxOpt.id}
                                type="button"
                                title={fxOpt.hint}
                                onClick={() => handleToggleWindowEffect(selectedWidget, fxOpt.id)}
                                className={`h-7 px-2 rounded-lg text-xs truncate text-left transition-colors ${
                                  activeFx
                                    ? 'bg-[#F5F5F7] text-[#0B0B0D] font-semibold'
                                    : 'hover:bg-[#1C1C20] text-[#A6A6AE] hover:text-[#F5F5F7]'
                                }`}
                              >
                                {fxOpt.label}
                              </button>
                            );
                          })}
                        </div>
                        <EffectColorBar
                          label="Цвет эффектов:"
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
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              </div>
            ) : null}

            {/* Individual Window Color Theme Override + Free Hex Color Picker */}
            <div className="pt-3 border-t border-[#F5F5F7]/[0.08] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[#A6A6AE]">Цвет только этого окна:</span>
                {selectedSlotThemeId !== 'inherit' || selectedSlotCustomHex ? (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLayout({
                        slotThemes: { [selectedSlot]: 'inherit' },
                        slotCustomColors: { [selectedSlot]: null },
                      })
                    }
                    className="text-xs text-[#F5F5F7] hover:underline whitespace-nowrap"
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
                      ...(selectedWidget !== 'none'
                        ? {
                            windowEffectColors: {
                              [selectedWidget]: null,
                            } as Partial<ScreenWindowEffectColors>,
                          }
                        : {}),
                    })
                  }
                  className={`h-8 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                    selectedSlotThemeId === 'inherit' && !selectedSlotCustomHex
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/35 text-[#F5F5F7]'
                      : 'bg-[#131316] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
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
                          ...(selectedWidget !== 'none'
                            ? {
                                windowEffectColors: {
                                  [selectedWidget]: null,
                                } as Partial<ScreenWindowEffectColors>,
                              }
                            : {}),
                        })
                      }
                      className={`w-7 h-7 rounded-xl border flex items-center justify-center transition-colors ${
                        active
                          ? 'border-[#F5F5F7] ring-2 ring-[#F5F5F7] ring-offset-1 ring-offset-[#060607]'
                          : 'border-[#F5F5F7]/[0.14] hover:border-[#F5F5F7]/45'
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
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                    selectedSlotCustomHex
                      ? 'border-[#F5F5F7]/45 bg-[#1C1C20] text-[#F5F5F7]'
                      : 'border-[#F5F5F7]/[0.12] bg-[#131316] text-[#A6A6AE] hover:border-[#F5F5F7]/35'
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
                        ...(selectedWidget !== 'none'
                          ? {
                              windowEffectColors: {
                                [selectedWidget]: null,
                              } as Partial<ScreenWindowEffectColors>,
                            }
                          : {}),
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
      ) : null}

      {/* SECTION 1B: MUSIC RHYTHM (BPM) SYNCHRONIZATION */}
      {showMusic ? (
      <div className={`${showDesign ? 'pt-5 border-t border-[#F5F5F7]/[0.08]' : ''} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#F5F5F7]" strokeWidth={1.5} />
              <h3 className="text-sm font-semibold text-[#F5F5F7]">
                Синхронизация эффектов с ритмом музыки (BPM)
              </h3>
            </div>
            <p className="text-xs text-[#A6A6AE] leading-relaxed max-w-xl">
              В режиме «Авто» определяется реальный BPM песни, а на самом Экране можно одним нажатием включить «Живой бит» по микрофону.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onUpdateLayout({ beatSync: !beatSync })}
            className={`h-9 px-4 rounded-2xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              beatSync
                ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7]'
                : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.1] text-[#A6A6AE] hover:text-[#F5F5F7]'
            }`}
          >
            {beatSync ? 'Ритм-синхронизация вкл.' : 'Ритм-синхронизация выкл.'}
          </button>
        </div>

        {beatSync ? (
          <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] p-4 space-y-3">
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
                    className={`h-8 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#F5F5F7]/18 border-[#F5F5F7]/45 text-[#FFFFFF] font-semibold'
                        : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleTapBpm}
                className="h-8 px-3 rounded-xl border border-[#F5F5F7]/45 bg-[#F5F5F7]/15 hover:bg-[#F5F5F7]/25 active:scale-95 text-xs font-semibold text-[#FFFFFF] transition-[background-color,border-color,transform] whitespace-nowrap"
              >
                {tapCount >= 2 && bpmDraft >= 60
                  ? `Настучать бит · ${bpmDraft}`
                  : 'Настучать бит (Tap)'}
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="beat-bpm-slider" className="text-[#A6A6AE]">
                  Точный темп вручную:
                </label>
                <span className="font-mono tabular-nums text-[#F5F5F7]">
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
                className="w-full accent-[#F5F5F7] cursor-pointer"
              />
            </div>
          </div>
        ) : null}
      </div>
      ) : null}

      {/* SECTION 2: PER-WINDOW VISUAL STYLES, COMBINABLE EFFECTS & COLORS */}
      {showLayoutWindows ? (
      <div className="pt-3 border-t border-[#F5F5F7]/[0.08] space-y-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#F5F5F7]" strokeWidth={1.5} />
          <h3 className="text-xs font-semibold text-[#F5F5F7]">
            Стили, эффекты и цвета каждого окна
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5 items-start">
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
            const isCardOpen = expandedWidgets[key];
            const framePickerKey = `${key}-frame`;
            const stylePickerKey = `${key}-style`;
            const fxPickerKey = `${key}-fx`;
            const isFrameOpen = Boolean(openPickers[framePickerKey]);
            const isStyleOpen = Boolean(openPickers[stylePickerKey]);
            const isFxOpen = Boolean(openPickers[fxPickerKey]);

            return (
              <div
                key={key}
                className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] overflow-hidden transition-colors hover:border-[#F5F5F7]/[0.16]"
              >
                {/* Compact Header Row (always visible) */}
                <button
                  type="button"
                  onClick={() => toggleWidgetCard(key)}
                  aria-expanded={isCardOpen}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#131316]/60 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-[#131316] border border-[#F5F5F7]/[0.08] flex items-center justify-center shrink-0">
                      <Icon className="w-3.5 h-3.5 text-[#F5F5F7]" strokeWidth={1.5} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#F5F5F7] leading-tight">{label}</p>
                      <p className="text-[11px] text-[#7C7C85] truncate leading-tight mt-0.5">
                        {getWidgetStyleLabel(key, widgetStyles)}
                        {activeFrame !== 'clean' ? ` · ${getWindowFrameLabel(key, windowFrames)}` : ''}
                        {activeFxList.length > 0 ? ` · ${activeFxList.length} эфф.` : ''}
                      </p>
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-[#7C7C85] shrink-0 transition-transform duration-200 ${
                      isCardOpen ? 'rotate-180 text-[#F5F5F7]' : ''
                    }`}
                    strokeWidth={1.5}
                  />
                </button>

                {/* Collapsible Compact Dropdown Pickers */}
                <AnimatePresence initial={false}>
                  {isCardOpen ? (
                    <motion.div
                      key={`${key}-body`}
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      className="px-3.5 pb-3.5 pt-2 border-t border-[#F5F5F7]/[0.06] space-y-2"
                    >
                      {/* Frame Dropdown */}
                      <div className="rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.07] overflow-hidden">
                        <div className="flex items-center justify-between gap-2 px-3 py-2">
                          <button
                            type="button"
                            onClick={() => togglePicker(framePickerKey)}
                            aria-expanded={isFrameOpen}
                            className="flex-1 flex items-center justify-between gap-2 text-left min-w-0"
                          >
                            <span className="flex items-center gap-1.5 text-xs text-[#A6A6AE] min-w-0">
                              <Frame className="w-3.5 h-3.5 text-[#F5F5F7] shrink-0" strokeWidth={1.5} />
                              <span className="truncate">Рамка:</span>
                              <span className="text-[#F5F5F7] font-medium truncate">
                                {getWindowFrameLabel(key, windowFrames)}
                              </span>
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-[#7C7C85] shrink-0 transition-transform duration-200 ${
                                isFrameOpen ? 'rotate-180 text-[#F5F5F7]' : ''
                              }`}
                              strokeWidth={1.5}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyFrameToAllWindows(activeFrame)}
                            className="text-[11px] text-[#7C7C85] hover:text-[#F5F5F7] whitespace-nowrap shrink-0 pl-1 border-l border-[#F5F5F7]/[0.08]"
                          >
                            Всем
                          </button>
                        </div>
                        <AnimatePresence initial={false}>
                          {isFrameOpen ? (
                            <motion.div
                              key={`${framePickerKey}-list`}
                              initial={{ opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -4 }}
                              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                              className="px-2 pb-2 pt-1 border-t border-[#F5F5F7]/[0.06] max-h-48 overflow-y-auto space-y-1"
                            >
                              {WINDOW_FRAME_OPTIONS.map((frameOpt) => {
                                const active = activeFrame === frameOpt.id;
                                return (
                                  <button
                                    key={frameOpt.id}
                                    type="button"
                                    title={frameOpt.hint}
                                    onClick={() => handleSetWindowFrame(key, frameOpt.id)}
                                    className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left text-xs transition-colors ${
                                      active
                                        ? 'bg-[#F5F5F7] text-[#0B0B0D] font-semibold'
                                        : 'hover:bg-[#1C1C20] text-[#A6A6AE] hover:text-[#F5F5F7]'
                                    }`}
                                  >
                                    <span className="truncate">{frameOpt.label}</span>
                                    {active ? <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} /> : null}
                                  </button>
                                );
                              })}
                            </motion.div>
                          ) : null}
                        </AnimatePresence>
                      </div>

                      {/* Section Style Dropdown */}
                      <div className="rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.07] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => togglePicker(stylePickerKey)}
                          aria-expanded={isStyleOpen}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left"
                        >
                          <span className="flex items-center gap-1.5 text-xs text-[#A6A6AE] min-w-0">
                            <span className="truncate">Вид ({options.length}):</span>
                            <span className="text-[#F5F5F7] font-medium truncate">
                              {getWidgetStyleLabel(key, widgetStyles)}
                            </span>
                          </span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-[#7C7C85] shrink-0 transition-transform duration-200 ${
                              isStyleOpen ? 'rotate-180 text-[#F5F5F7]' : ''
                            }`}
                            strokeWidth={1.5}
                          />
                        </button>
                        <AnimatePresence initial={false}>
                          {isStyleOpen ? (
                            <motion.div
                              key={`${stylePickerKey}-list`}
                              initial={{ opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -4 }}
                              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                              className="px-2 pb-2 pt-1 border-t border-[#F5F5F7]/[0.06] max-h-56 overflow-y-auto space-y-1"
                            >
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
                                    className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                                      active
                                        ? 'bg-[#F5F5F7] text-[#0B0B0D]'
                                        : 'hover:bg-[#1C1C20] text-[#F5F5F7]'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold truncate">{opt.label}</p>
                                      <p
                                        className={`text-[11px] truncate ${
                                          active ? 'text-[#0B0B0D]/75' : 'text-[#7C7C85]'
                                        }`}
                                      >
                                        {opt.hint}
                                      </p>
                                    </div>
                                    {active ? <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} /> : null}
                                  </button>
                                );
                              })}
                            </motion.div>
                          ) : null}
                        </AnimatePresence>
                      </div>

                      {/* Multi-select Effects Dropdown */}
                      <div className="rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.07] overflow-hidden">
                        <div className="flex items-center justify-between gap-2 px-3 py-2">
                          <button
                            type="button"
                            onClick={() => togglePicker(fxPickerKey)}
                            aria-expanded={isFxOpen}
                            className="flex-1 flex items-center justify-between gap-2 text-left min-w-0"
                          >
                            <span className="flex items-center gap-1.5 text-xs text-[#A6A6AE] min-w-0">
                              <Layers className="w-3.5 h-3.5 text-[#F5F5F7] shrink-0" strokeWidth={1.5} />
                              <span className="truncate">
                                Эффекты ({activeFxList.length}/{MAX_COMBINED_WINDOW_EFFECTS}):
                              </span>
                              <span className="text-[#F5F5F7] font-medium truncate">
                                {activeFxList.length > 0
                                  ? getWindowEffectSummary(key, windowEffects)
                                  : 'Нет'}
                              </span>
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-[#7C7C85] shrink-0 transition-transform duration-200 ${
                                isFxOpen ? 'rotate-180 text-[#F5F5F7]' : ''
                              }`}
                              strokeWidth={1.5}
                            />
                          </button>
                          {activeFxList.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => handleClearWindowEffects(key)}
                              className="text-[11px] text-[#7C7C85] hover:text-[#F5F5F7] whitespace-nowrap shrink-0 pl-1 border-l border-[#F5F5F7]/[0.08]"
                            >
                              Сброс
                            </button>
                          ) : null}
                        </div>
                        <AnimatePresence initial={false}>
                          {isFxOpen ? (
                            <motion.div
                              key={`${fxPickerKey}-list`}
                              initial={{ opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -4 }}
                              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                              className="px-2 pb-2.5 pt-1 border-t border-[#F5F5F7]/[0.06] space-y-2"
                            >
                              <div className="max-h-48 overflow-y-auto space-y-1">
                                {WINDOW_EFFECT_OPTIONS.map((opt) => {
                                  const active = activeFxList.includes(opt.id);
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      title={opt.hint}
                                      onClick={() => handleToggleWindowEffect(key, opt.id)}
                                      className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left text-xs transition-colors ${
                                        active
                                          ? 'bg-[#F5F5F7]/18 text-[#FFFFFF] font-semibold'
                                          : 'hover:bg-[#1C1C20] text-[#A6A6AE] hover:text-[#F5F5F7]'
                                      }`}
                                    >
                                      <span className="truncate">{opt.label}</span>
                                      <span
                                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                          active
                                            ? 'bg-[#F5F5F7] border-[#F5F5F7] text-[#0B0B0D]'
                                            : 'border-[#F5F5F7]/20'
                                        }`}
                                      >
                                        {active ? <Check className="w-3 h-3" strokeWidth={2.5} /> : null}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="px-1 pt-1.5 border-t border-[#F5F5F7]/[0.06]">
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
                            </motion.div>
                          ) : null}
                        </AnimatePresence>
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
      ) : null}

      {/* SECTION 3: GLOBAL SCREEN THEME + FULL COLOR FREEDOM */}
      {showGlobalTheme ? (
      <div className={`${showLayoutWindows ? 'pt-5 border-t border-[#F5F5F7]/[0.08]' : ''} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#F5F5F7]" strokeWidth={1.5} />
            <h3 className="text-sm font-semibold text-[#F5F5F7]">
              Общая цветовая тема и свободная палитра Экрана
            </h3>
          </div>
          <div className="flex items-center gap-3">
            {hasAnyGlobalCustomColor ? (
              <button
                type="button"
                onClick={handleResetGlobalCustomColors}
                className="inline-flex items-center gap-1.5 text-xs text-[#F5F5F7] hover:underline whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                Сбросить свои цвета
              </button>
            ) : null}
            {hasAnyCustomSlotTheme ? (
              <button
                type="button"
                onClick={handleResetSlotThemes}
                className="text-xs text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors whitespace-nowrap"
              >
                Сбросить цвета окон
              </button>
            ) : null}
          </div>
        </div>

        {/* Adaptive Theme by Currently Playing Track */}
        <div
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 transition-colors ${
            adaptiveTheme
              ? 'bg-[#F5F5F7]/[0.1] border-[#F5F5F7]/40'
              : 'bg-[#060607] border-[#F5F5F7]/[0.08]'
          }`}
        >
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#F5F5F7] shrink-0" strokeWidth={1.5} />
              <p className="text-xs font-semibold text-[#F5F5F7]">
                Адаптация темы по треку
              </p>
            </div>
            <p className="text-xs text-[#A6A6AE] leading-relaxed">
              Экран автоматически подбирает цвета фона, акцентов и свечения под обложку текущей песни и плавно перестраивается при смене трека. Свои цвета отдельных окон сохраняются.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateLayout({
                adaptiveTheme: !adaptiveTheme,
                ...(!adaptiveTheme
                  ? {
                      windowEffectColors: {
                        player: null,
                        lyrics: null,
                        queue: null,
                        qr: null,
                      },
                    }
                  : {}),
              })
            }
            className={`h-9 px-4 rounded-2xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              adaptiveTheme
                ? 'bg-[#F5F5F7] border-[#F5F5F7] text-[#0B0B0D]'
                : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.1] text-[#F5F5F7]'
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
                onClick={() =>
                  onUpdateLayout({
                    globalTheme: theme.id,
                    adaptiveTheme: false,
                    customGlobalColors: {
                      canvasBg: null,
                      tileBg: null,
                      accent: null,
                      accentSecondary: null,
                    },
                    windowEffectColors: {
                      player: null,
                      lyrics: null,
                      queue: null,
                      qr: null,
                    },
                  })
                }
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border text-left transition-colors ${
                  active
                    ? 'border-[#F5F5F7]/45 text-[#F5F5F7]'
                    : 'border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:border-[#F5F5F7]/[0.24]'
                }`}
                style={{
                  backgroundColor: active ? theme.tileBg : '#060607',
                }}
              >
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full shrink-0 border border-[#F5F5F7]/25"
                  style={{ backgroundColor: theme.swatch }}
                />
                <span className="text-xs font-medium truncate">{theme.label}</span>
              </button>
            );
          })}
        </div>

        {/* Free Custom Color Pickers for Global Theme */}
        <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] p-4 space-y-3">
          <p className="text-xs font-medium text-[#F5F5F7]">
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
                  fallback: '#131316',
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
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.08]"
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
                    <span className="text-xs text-[#F5F5F7] truncate">{label}</span>
                  </label>
                  {currentHex ? (
                    <button
                      type="button"
                      title="Сбросить цвет"
                      onClick={() =>
                        onUpdateLayout({ customGlobalColors: { [key]: null } })
                      }
                      className="text-xs text-[#A6A6AE] hover:text-[#F5F5F7] px-1"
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
      ) : null}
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
      <p className="text-xs text-[#A6A6AE]">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        {EFFECT_COLOR_PRESETS.map((preset) => {
          const active = value === preset.value;
          if (preset.value === null) {
            return (
              <button
                key="theme"
                type="button"
                onClick={() => onChange(null)}
                className={`h-7 px-2.5 rounded-full border text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1C1C20] border-[#F5F5F7]/40 text-[#F5F5F7]'
                    : 'bg-[#131316] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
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
                  ? 'border-[#F5F5F7] ring-2 ring-[#F5F5F7] ring-offset-1 ring-offset-[#060607]'
                  : 'border-[#F5F5F7]/25 hover:border-[#F5F5F7]/65'
              }`}
              style={{ background: preset.preview }}
            />
          );
        })}

        <label
          title="Выбрать любой цвет эффекта"
          className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-full border text-xs cursor-pointer transition-colors ${
            isCustomHex
              ? 'border-[#F5F5F7]/45 bg-[#1C1C20] text-[#F5F5F7]'
              : 'border-[#F5F5F7]/[0.1] bg-[#131316] text-[#A6A6AE] hover:border-[#F5F5F7]/35'
          }`}
        >
          <input
            type="color"
            value={isValidHexColor(value) ? value : '#F5F5F7'}
            onChange={(e) => onDebouncedHex(e.target.value)}
            className="w-3.5 h-3.5 rounded border-0 bg-transparent cursor-pointer p-0"
          />
          <span>Свой</span>
        </label>
      </div>
    </div>
  );
}
