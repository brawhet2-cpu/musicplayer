import {
  Disc3,
  EyeOff,
  LayoutGrid,
  ListMusic,
  Mic,
  Palette,
  QrCode,
  SlidersHorizontal,
  Sparkles,
  Waves,
} from 'lucide-react';
import { useState } from 'react';
import {
  LYRICS_STYLE_OPTIONS,
  PLAYER_STYLE_OPTIONS,
  QR_STYLE_OPTIONS,
  QUEUE_STYLE_OPTIONS,
  SCREEN_LAYOUT_PRESETS,
  SCREEN_SLOT_LABELS,
  SCREEN_THEME_LIST,
  SCREEN_WIDGET_LABELS,
  WINDOW_EFFECT_OPTIONS,
  getWidgetStyleLabel,
  getWindowEffectLabel,
  resolveThemeTokens,
} from '../shared/screenThemes';
import {
  DEFAULT_SCREEN_WIDGET_STYLES,
  DEFAULT_SCREEN_WINDOW_EFFECTS,
  type CrossfadeSettings,
  type ScreenLayoutConfig,
  type ScreenSlotId,
  type ScreenSlotThemeId,
  type ScreenThemeId,
  type ScreenWidgetStyles,
  type ScreenWidgetType,
  type ScreenWindowEffects,
  type WindowEffectId,
} from '../shared/types';
import { ScreenWindowFxLayer } from './ScreenWindowFxLayer';

interface ScreenLayoutStudioProps {
  layout: ScreenLayoutConfig;
  crossfade: CrossfadeSettings;
  onUpdateLayout: (patch: {
    globalTheme?: ScreenThemeId;
    slots?: Partial<Record<ScreenSlotId, ScreenWidgetType>>;
    slotThemes?: Partial<Record<ScreenSlotId, ScreenSlotThemeId>>;
    widgetStyles?: Partial<ScreenWidgetStyles>;
    windowEffects?: Partial<ScreenWindowEffects>;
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

function WidgetIcon({ widget, color, size = 'md' }: { widget: ScreenWidgetType; color: string; size?: 'sm' | 'md' }) {
  const cls = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  switch (widget) {
    case 'player':
      return <Disc3 className={cls} style={{ color }} />;
    case 'lyrics':
      return <Mic className={cls} style={{ color }} />;
    case 'queue':
      return <ListMusic className={cls} style={{ color }} />;
    case 'qr':
      return <QrCode className={cls} style={{ color }} />;
    case 'none':
      return <EyeOff className={cls} style={{ color: '#64748B' }} />;
  }
}

export function ScreenLayoutStudio({
  layout,
  crossfade,
  onUpdateLayout,
  onUpdateCrossfade,
}: ScreenLayoutStudioProps) {
  const [selectedSlot, setSelectedSlot] = useState<ScreenSlotId>('main');
  const globalThemeTokens = resolveThemeTokens(layout.globalTheme, layout.globalTheme);
  const widgetStyles = layout.widgetStyles ?? DEFAULT_SCREEN_WIDGET_STYLES;
  const windowEffects = layout.windowEffects ?? DEFAULT_SCREEN_WINDOW_EFFECTS;

  const selectedWidget = layout.slots[selectedSlot];
  const selectedSlotThemeId = layout.slotThemes[selectedSlot] ?? 'inherit';
  const selectedSlotMeta = SCREEN_SLOT_LABELS[selectedSlot];

  const handleAssignWidget = (nextWidget: ScreenWidgetType) => {
    const currentWidget = layout.slots[selectedSlot];
    if (currentWidget === nextWidget) return;

    const nextSlots: Record<ScreenSlotId, ScreenWidgetType> = { ...layout.slots };

    if (nextWidget !== 'none') {
      // Smart swap: if this widget is already in another tile, swap them seamlessly so nothing disappears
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

  const handleApplyPreset = (slots: Record<ScreenSlotId, ScreenWidgetType>) => {
    onUpdateLayout({ slots });
  };

  const handleResetSlotThemes = () => {
    onUpdateLayout({
      slotThemes: {
        main: 'inherit',
        topRight: 'inherit',
        bottomLeft: 'inherit',
        bottomRight: 'inherit',
      },
    });
  };

  const hasAnyCustomSlotTheme = Object.values(layout.slotThemes).some((t) => t !== 'inherit');

  const renderBlueprintTile = (slotId: ScreenSlotId, extraClass: string, compact = false) => {
    const widget = layout.slots[slotId];
    const slotThemeId = layout.slotThemes[slotId] ?? 'inherit';
    const theme = resolveThemeTokens(slotThemeId, layout.globalTheme);
    const isSelected = selectedSlot === slotId;
    const isHidden = widget === 'none';
    const fx = widget === 'none' ? 'none' : windowEffects[widget] ?? 'none';

    return (
      <button
        type="button"
        onClick={() => setSelectedSlot(slotId)}
        className={`relative rounded-xl border text-left transition-all duration-150 flex flex-col justify-between overflow-hidden focus-visible:outline-none ${
          compact ? 'p-2.5' : 'p-3.5'
        } ${extraClass}`}
        style={{
          backgroundColor: isHidden ? 'rgba(9, 14, 20, 0.55)' : theme.tileBg,
          borderColor: isSelected ? theme.accent : isHidden ? 'rgba(255,255,255,0.08)' : theme.tileBorder,
          boxShadow: isSelected ? `0 0 0 1px ${theme.accent}` : undefined,
          borderStyle: isHidden ? 'dashed' : 'solid',
        }}
      >
        {!isHidden ? (
          <ScreenWindowFxLayer effect={fx} theme={theme} isPlaying={true} compact={true} />
        ) : null}

        <div className="relative z-[2] flex items-center justify-between gap-2 w-full min-w-0">
          <span className="text-[10px] font-medium text-slate-400 truncate">
            {SCREEN_SLOT_LABELS[slotId].title}
          </span>
          {slotThemeId !== 'inherit' && !isHidden ? (
            <span
              aria-hidden="true"
              title={`Своя тема: ${theme.label}`}
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
              style={{ backgroundColor: theme.swatch }}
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
            } ${isHidden ? 'text-slate-500' : 'text-slate-100'}`}
          >
            {SCREEN_WIDGET_LABELS[widget]}
          </span>
          {!isHidden ? (
            <span
              className="text-[10px] truncate max-w-full opacity-90"
              style={{ color: theme.accentText }}
            >
              {getWidgetStyleLabel(widget, widgetStyles)}
              {fx !== 'none' ? ` · ${getWindowEffectLabel(widget, windowEffects)}` : ''}
            </span>
          ) : null}
        </div>

        <div className="relative z-[2] h-1 w-full rounded-full bg-white/[0.06] overflow-hidden">
          {!isHidden ? (
            <div
              className="h-full rounded-full"
              style={{
                width: isSelected ? '100%' : '45%',
                backgroundColor: theme.accent,
                opacity: isSelected ? 0.95 : 0.45,
              }}
            />
          ) : null}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* SECTION 1: INTERACTIVE VISUAL SCREEN GRID BLUEPRINT */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-teal-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Схема окон на Экране (нажмите на любой блок)
              </h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
              Экран делится на большое окно слева и три фиксированных блока справа. Назначьте в любой блок Плеер, Караоке, Очередь или QR — перестановка происходит мгновенно.
            </p>
          </div>
        </div>

        {/* Quick Presets Row */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400 mr-1">Быстрые раскладки:</span>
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
                onClick={() => handleApplyPreset(preset.slots)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-teal-500/15 border-teal-400/45 text-teal-200'
                    : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.08] text-slate-300'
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
            className="xl:col-span-7 rounded-2xl border border-white/[0.1] p-3.5 flex flex-col gap-2.5 transition-colors duration-300"
            style={{ backgroundColor: globalThemeTokens.canvasBg }}
          >
            <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
              <span>Предпросмотр Экрана (16:9)</span>
              <span style={{ color: globalThemeTokens.accentText }}>
                Тема: {globalThemeTokens.label}
              </span>
            </div>

            <div className="grid grid-cols-12 gap-2.5 h-[220px] sm:h-[240px]">
              {/* Left Big Half */}
              {renderBlueprintTile('main', 'col-span-6 h-full')}

              {/* Right Subdivided Half */}
              <div className="col-span-6 grid grid-rows-2 gap-2.5 h-full">
                {renderBlueprintTile('topRight', 'h-full', true)}
                <div className="grid grid-cols-2 gap-2.5 h-full">
                  {renderBlueprintTile('bottomLeft', 'h-full', true)}
                  {renderBlueprintTile('bottomRight', 'h-full', true)}
                </div>
              </div>
            </div>
          </div>

          {/* Selected Slot Controls */}
          <div className="xl:col-span-5 rounded-2xl bg-[#090E14] border border-white/[0.08] p-4 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div>
                <p className="text-xs font-bold text-slate-100">{selectedSlotMeta.title}</p>
                <p className="text-[11px] text-slate-400">{selectedSlotMeta.subtitle}</p>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] text-slate-400">Что показать в этом окне:</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-2 gap-1.5">
                  {WIDGET_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = selectedWidget === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleAssignWidget(opt.id)}
                        className={`inline-flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-teal-400 text-[#061314] border-teal-400 font-semibold'
                            : 'bg-[#111822] hover:bg-[#172130] border-white/[0.08] text-slate-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Selected Window Visual Style + Animated Effect Pickers */}
            {selectedWidget !== 'none' ? (
              <div className="pt-3 border-t border-white/[0.07] space-y-3">
                <div className="space-y-1.5">
                  <p className="text-[11px] text-slate-400">
                    Стиль окна «{SCREEN_WIDGET_LABELS[selectedWidget]}»:
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-2 gap-1.5">
                    {(selectedWidget === 'player'
                      ? PLAYER_STYLE_OPTIONS
                      : selectedWidget === 'lyrics'
                        ? LYRICS_STYLE_OPTIONS
                        : selectedWidget === 'queue'
                          ? QUEUE_STYLE_OPTIONS
                          : QR_STYLE_OPTIONS
                    ).map((opt) => {
                      const currentVal = widgetStyles[selectedWidget];
                      const active = currentVal === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateLayout({
                              widgetStyles: { [selectedWidget]: opt.id } as Partial<ScreenWidgetStyles>,
                            })
                          }
                          className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                            active
                              ? 'bg-teal-500/15 border-teal-400/50 text-teal-100'
                              : 'bg-[#111822] hover:bg-[#172130] border-white/[0.08] text-slate-300'
                          }`}
                        >
                          <p className="text-xs font-semibold truncate">{opt.label}</p>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">{opt.hint}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-teal-400" />
                      Живой эффект окна:
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const curFx = windowEffects[selectedWidget] ?? 'none';
                        onUpdateLayout({
                          windowEffects: {
                            player: curFx,
                            lyrics: curFx,
                            queue: curFx,
                            qr: curFx,
                          },
                        });
                      }}
                      className="text-[10px] text-teal-300 hover:underline whitespace-nowrap"
                    >
                      Ко всем окнам
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {WINDOW_EFFECT_OPTIONS.map((fxOpt) => {
                      const activeFx = (windowEffects[selectedWidget] ?? 'none') === fxOpt.id;
                      return (
                        <button
                          key={fxOpt.id}
                          type="button"
                          title={fxOpt.hint}
                          onClick={() =>
                            onUpdateLayout({
                              windowEffects: {
                                [selectedWidget]: fxOpt.id,
                              } as Partial<ScreenWindowEffects>,
                            })
                          }
                          className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium truncate transition-colors ${
                            activeFx
                              ? 'bg-teal-400 text-[#061314] border-teal-400 font-semibold'
                              : 'bg-[#111822] hover:bg-[#172130] border-white/[0.08] text-slate-300'
                          }`}
                        >
                          {fxOpt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Individual Window Color Theme Override */}
            <div className="pt-3 border-t border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">Цвет только этого окна:</span>
                {selectedSlotThemeId !== 'inherit' ? (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLayout({ slotThemes: { [selectedSlot]: 'inherit' } })
                    }
                    className="text-[11px] text-teal-300 hover:underline whitespace-nowrap"
                  >
                    Как общий фон
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateLayout({ slotThemes: { [selectedSlot]: 'inherit' } })}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                    selectedSlotThemeId === 'inherit'
                      ? 'bg-white/[0.12] border-white/30 text-slate-50'
                      : 'bg-[#111822] border-white/[0.08] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Как экран
                </button>

                {SCREEN_THEME_LIST.map((t) => {
                  const active = selectedSlotThemeId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={t.label}
                      aria-label={`Цвет окна: ${t.label}`}
                      onClick={() => onUpdateLayout({ slotThemes: { [selectedSlot]: t.id } })}
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-transform ${
                        active ? 'scale-110 border-white' : 'border-white/[0.12] hover:scale-105'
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
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1B: PER-WINDOW VISUAL STYLES & ANIMATED EFFECTS */}
      <div className="pt-5 border-t border-white/[0.07] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-teal-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Красочные стили и анимации окон (Плеер · QR-код · Караоке · Очередь)
              </h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
              Выберите оформление и живую анимацию отдельно для каждого окна — вся информация, таймеры, текст и QR-код при этом остаются чёткими и рабочими.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {WINDOW_EFFECT_OPTIONS.map((fxOpt) => {
              const allMatch =
                windowEffects.player === fxOpt.id &&
                windowEffects.qr === fxOpt.id &&
                windowEffects.lyrics === fxOpt.id &&
                windowEffects.queue === fxOpt.id;
              return (
                <button
                  key={fxOpt.id}
                  type="button"
                  onClick={() =>
                    onUpdateLayout({
                      windowEffects: {
                        player: fxOpt.id,
                        qr: fxOpt.id,
                        lyrics: fxOpt.id,
                        queue: fxOpt.id,
                      },
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                    allMatch
                      ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
                      : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.08] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Всем: {fxOpt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Player Styles & Effects */}
          <div className="rounded-xl bg-[#090E14] border border-white/[0.08] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <Disc3 className="w-3.5 h-3.5 text-teal-400" />
                <span>Плеер</span>
              </div>
              <span className="text-[11px] text-teal-300">
                {getWidgetStyleLabel('player', widgetStyles)}
                {windowEffects.player !== 'none'
                  ? ` · ${getWindowEffectLabel('player', windowEffects)}`
                  : ''}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {PLAYER_STYLE_OPTIONS.map((opt) => {
                const active = widgetStyles.player === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayout({ widgetStyles: { player: opt.id } })}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-teal-400 text-[#061314] border-teal-400'
                        : 'bg-[#111822] hover:bg-[#172130] border-white/[0.08] text-slate-200'
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{opt.label}</p>
                    <p
                      className={`text-[10px] truncate mt-0.5 ${
                        active ? 'text-[#061314]/80' : 'text-slate-400'
                      }`}
                    >
                      {opt.hint}
                    </p>
                  </button>
                );
              })}
            </div>
            <WindowEffectPills
              value={windowEffects.player}
              onChange={(fx) => onUpdateLayout({ windowEffects: { player: fx } })}
            />
          </div>

          {/* QR Code Styles & Effects */}
          <div className="rounded-xl bg-[#090E14] border border-white/[0.08] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <QrCode className="w-3.5 h-3.5 text-teal-400" />
                <span>QR-код</span>
              </div>
              <span className="text-[11px] text-teal-300">
                {getWidgetStyleLabel('qr', widgetStyles)}
                {windowEffects.qr !== 'none' ? ` · ${getWindowEffectLabel('qr', windowEffects)}` : ''}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {QR_STYLE_OPTIONS.map((opt) => {
                const active = widgetStyles.qr === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayout({ widgetStyles: { qr: opt.id } })}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-teal-400 text-[#061314] border-teal-400'
                        : 'bg-[#111822] hover:bg-[#172130] border-white/[0.08] text-slate-200'
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{opt.label}</p>
                    <p
                      className={`text-[10px] truncate mt-0.5 ${
                        active ? 'text-[#061314]/80' : 'text-slate-400'
                      }`}
                    >
                      {opt.hint}
                    </p>
                  </button>
                );
              })}
            </div>
            <WindowEffectPills
              value={windowEffects.qr}
              onChange={(fx) => onUpdateLayout({ windowEffects: { qr: fx } })}
            />
          </div>

          {/* Karaoke Styles & Effects */}
          <div className="rounded-xl bg-[#090E14] border border-white/[0.08] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <Mic className="w-3.5 h-3.5 text-teal-400" />
                <span>Караоке-текст</span>
              </div>
              <span className="text-[11px] text-teal-300">
                {getWidgetStyleLabel('lyrics', widgetStyles)}
                {windowEffects.lyrics !== 'none'
                  ? ` · ${getWindowEffectLabel('lyrics', windowEffects)}`
                  : ''}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {LYRICS_STYLE_OPTIONS.map((opt) => {
                const active = widgetStyles.lyrics === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayout({ widgetStyles: { lyrics: opt.id } })}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-teal-400 text-[#061314] border-teal-400'
                        : 'bg-[#111822] hover:bg-[#172130] border-white/[0.08] text-slate-200'
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{opt.label}</p>
                    <p
                      className={`text-[10px] truncate mt-0.5 ${
                        active ? 'text-[#061314]/80' : 'text-slate-400'
                      }`}
                    >
                      {opt.hint}
                    </p>
                  </button>
                );
              })}
            </div>
            <WindowEffectPills
              value={windowEffects.lyrics}
              onChange={(fx) => onUpdateLayout({ windowEffects: { lyrics: fx } })}
            />
          </div>

          {/* Queue Styles & Effects */}
          <div className="rounded-xl bg-[#090E14] border border-white/[0.08] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <ListMusic className="w-3.5 h-3.5 text-teal-400" />
                <span>Очередь</span>
              </div>
              <span className="text-[11px] text-teal-300">
                {getWidgetStyleLabel('queue', widgetStyles)}
                {windowEffects.queue !== 'none'
                  ? ` · ${getWindowEffectLabel('queue', windowEffects)}`
                  : ''}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {QUEUE_STYLE_OPTIONS.map((opt) => {
                const active = widgetStyles.queue === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateLayout({ widgetStyles: { queue: opt.id } })}
                    className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-teal-400 text-[#061314] border-teal-400'
                        : 'bg-[#111822] hover:bg-[#172130] border-white/[0.08] text-slate-200'
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{opt.label}</p>
                    <p
                      className={`text-[10px] truncate mt-0.5 ${
                        active ? 'text-[#061314]/80' : 'text-slate-400'
                      }`}
                    >
                      {opt.hint}
                    </p>
                  </button>
                );
              })}
            </div>
            <WindowEffectPills
              value={windowEffects.queue}
              onChange={(fx) => onUpdateLayout({ windowEffects: { queue: fx } })}
            />
          </div>
        </div>
      </div>

      {/* SECTION 2: GLOBAL SCREEN COLOR THEME */}
      <div className="pt-5 border-t border-white/[0.07] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-teal-400" />
            <h3 className="text-sm font-bold text-slate-100">Общая цветовая тема Экрана</h3>
          </div>
          {hasAnyCustomSlotTheme ? (
            <button
              type="button"
              onClick={handleResetSlotThemes}
              className="text-xs text-slate-400 hover:text-teal-300 transition-colors whitespace-nowrap"
            >
              Сбросить цвета отдельных окон
            </button>
          ) : null}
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
                    ? 'border-white/40 text-slate-50'
                    : 'border-white/[0.08] text-slate-300 hover:border-white/[0.2]'
                }`}
                style={{
                  backgroundColor: active ? theme.tileBg : '#090E14',
                }}
              >
                <span
                  aria-hidden="true"
                  className="w-4 h-4 rounded-full shrink-0 border border-white/25"
                  style={{ backgroundColor: theme.swatch }}
                />
                <span className="text-xs font-medium truncate">{theme.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 3: SEAMLESS TRANSITION & DJ CROSSFADE CONTROLS */}
      <div className="pt-5 border-t border-white/[0.07] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Waves className="w-4 h-4 text-teal-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Плавное сведение треков (кроссфейд)
              </h3>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
              Следующий трек буферизуется заранее. Когда кроссфейд включён, в конце трека музыка плавно затухает и смешивается со следующим треком; если выключен — следующий трек стартует сразу без паузы.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onUpdateCrossfade({ enabled: !crossfade.enabled })}
            className={`px-4 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              crossfade.enabled
                ? 'bg-teal-400 text-[#061314] border-teal-400'
                : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.1] text-slate-300'
            }`}
          >
            {crossfade.enabled ? 'Кроссфейд вкл.' : 'Кроссфейд выкл.'}
          </button>
        </div>

        {crossfade.enabled ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400 mr-1">Длительность смешивания:</span>
            {CROSSFADE_DURATIONS.map((sec) => {
              const active = crossfade.durationSec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onUpdateCrossfade({ durationSec: sec })}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-teal-500/20 border-teal-400/50 text-teal-200 font-semibold'
                      : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.08] text-slate-300'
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

function WindowEffectPills({
  value,
  onChange,
}: {
  value: WindowEffectId;
  onChange: (next: WindowEffectId) => void;
}) {
  return (
    <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
      <p className="text-[10px] text-slate-400 flex items-center gap-1">
        <Sparkles className="w-3 h-3 text-teal-400" />
        Анимация окна:
      </p>
      <div className="flex flex-wrap gap-1">
        {WINDOW_EFFECT_OPTIONS.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              title={opt.hint}
              onClick={() => onChange(opt.id)}
              className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-teal-500/20 border-teal-400/50 text-teal-200 font-semibold'
                  : 'bg-[#111822] hover:bg-[#172130] border-white/[0.07] text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
