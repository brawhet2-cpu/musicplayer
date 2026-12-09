import { useEffect, useRef, useState } from 'react';
import {
  CircleDot,
  CloudRain,
  Flower2,
  Hexagon,
  Leaf,
  RotateCcw,
  Snowflake,
  Sparkles,
  Stars,
  Sun,
  SunMedium,
  Waves,
  Wind,
  XCircle,
} from 'lucide-react';
import {
  EFFECT_COLOR_PRESETS,
  isValidHexColor,
  resolveThemeTokens,
} from '../shared/screenThemes';
import {
  DEFAULT_SCREEN_EFFECTS,
  type ScreenEffectIntensity,
  type ScreenEffectsConfig,
  type ScreenEffectType,
  type ScreenThemeId,
} from '../shared/types';
import { ScreenEffectsCanvas } from './ScreenEffectsCanvas';

interface ScreenEffectsStudioProps {
  effects: ScreenEffectsConfig;
  globalThemeId: ScreenThemeId;
  onUpdateEffects: (patch: Partial<ScreenEffectsConfig>) => void;
}

export const SCREEN_EFFECT_OPTIONS: Array<{
  id: ScreenEffectType;
  label: string;
  description: string;
  accent: string;
  group: 'site' | 'ambient';
  icon: typeof Snowflake;
}> = [
  {
    id: 'none',
    label: 'Без эффекта',
    description: 'Чистый экран',
    accent: '#94A3B8',
    group: 'site',
    icon: XCircle,
  },
  {
    id: 'bokeh',
    label: 'Мягкое боке',
    description: 'Плавные световые круги',
    accent: '#2DD4BF',
    group: 'site',
    icon: CircleDot,
  },
  {
    id: 'dust',
    label: 'Лёгкие частицы',
    description: 'Невесомая пыльца в воздухе',
    accent: '#99F6E4',
    group: 'site',
    icon: SunMedium,
  },
  {
    id: 'ambient-glow',
    label: 'Дыхание света',
    description: 'Мягкие световые пятна',
    accent: '#38BDF8',
    group: 'site',
    icon: Sun,
  },
  {
    id: 'ribbons',
    label: 'Звуковые волны',
    description: 'Тонкие плавные линии эфира',
    accent: '#34D399',
    group: 'site',
    icon: Waves,
  },
  {
    id: 'geometric',
    label: 'Геометрия',
    description: 'Минималистичные контуры',
    accent: '#A78BFA',
    group: 'site',
    icon: Hexagon,
  },
  {
    id: 'snow',
    label: 'Падающий снег',
    description: 'Мягкие снежинки',
    accent: '#E2E8F0',
    group: 'ambient',
    icon: Snowflake,
  },
  {
    id: 'leaves',
    label: 'Осенние листья',
    description: 'Плавный листопад',
    accent: '#F59E0B',
    group: 'ambient',
    icon: Leaf,
  },
  {
    id: 'sakura',
    label: 'Лепестки сакуры',
    description: 'Нежный ветер',
    accent: '#F472B6',
    group: 'ambient',
    icon: Flower2,
  },
  {
    id: 'fireflies',
    label: 'Светлячки',
    description: 'Тёплые огоньки вверх',
    accent: '#FDE047',
    group: 'ambient',
    icon: Sparkles,
  },
  {
    id: 'rain',
    label: 'Дождь',
    description: 'Косые капли на стекле',
    accent: '#38BDF8',
    group: 'ambient',
    icon: CloudRain,
  },
  {
    id: 'stars',
    label: 'Звёздное небо',
    description: 'Мерцающие звёзды',
    accent: '#BAE6FD',
    group: 'ambient',
    icon: Stars,
  },
];

const INTENSITY_OPTIONS: Array<{ id: ScreenEffectIntensity; label: string }> = [
  { id: 'low', label: 'Лёгкая' },
  { id: 'medium', label: 'Средняя' },
  { id: 'high', label: 'Насыщенная' },
];

export function getScreenEffectLabel(type: ScreenEffectType): string {
  return SCREEN_EFFECT_OPTIONS.find((opt) => opt.id === type)?.label ?? 'Без эффекта';
}

export function ScreenEffectsStudio({
  effects,
  globalThemeId,
  onUpdateEffects,
}: ScreenEffectsStudioProps) {
  const [draft, setDraft] = useState<ScreenEffectsConfig>(effects);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onUpdateRef = useRef(onUpdateEffects);
  onUpdateRef.current = onUpdateEffects;

  useEffect(() => {
    setDraft(effects);
  }, [
    effects.type,
    effects.intensity,
    effects.speed,
    effects.wind,
    effects.opacity,
    effects.reactToPlayback,
    effects.applyToSite,
    effects.colorOverride,
  ]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const commitImmediate = (patch: Partial<ScreenEffectsConfig>) => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setDraft((prev) => ({ ...prev, ...patch }));
    onUpdateRef.current(patch);
  };

  const commitDebounced = (patch: Partial<ScreenEffectsConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      onUpdateRef.current(patch);
    }, 140);
  };

  const theme = resolveThemeTokens(globalThemeId, globalThemeId);
  const activeMeta =
    SCREEN_EFFECT_OPTIONS.find((o) => o.id === draft.type) ?? SCREEN_EFFECT_OPTIONS[0];
  const siteOptions = SCREEN_EFFECT_OPTIONS.filter((o) => o.group === 'site');
  const ambientOptions = SCREEN_EFFECT_OPTIONS.filter((o) => o.group === 'ambient');

  const handleReset = () => {
    commitImmediate({
      intensity: DEFAULT_SCREEN_EFFECTS.intensity,
      speed: DEFAULT_SCREEN_EFFECTS.speed,
      wind: DEFAULT_SCREEN_EFFECTS.wind,
      opacity: DEFAULT_SCREEN_EFFECTS.opacity,
      reactToPlayback: DEFAULT_SCREEN_EFFECTS.reactToPlayback,
      applyToSite: DEFAULT_SCREEN_EFFECTS.applyToSite,
      colorOverride: null,
    });
  };

  const renderOptionCard = (opt: (typeof SCREEN_EFFECT_OPTIONS)[number]) => {
    const Icon = opt.icon;
    const active = draft.type === opt.id;
    return (
      <button
        key={opt.id}
        type="button"
        onClick={() => commitImmediate({ type: opt.id })}
        className={`p-3 rounded-xl border text-left transition-colors flex items-start gap-3 ${
          active
            ? 'bg-teal-500/15 border-teal-400/50 text-slate-50'
            : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.08] text-slate-300'
        }`}
      >
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border border-white/[0.08]"
          style={{
            backgroundColor: active ? 'rgba(45, 212, 191, 0.14)' : 'rgba(255,255,255,0.04)',
          }}
        >
          <Icon className="w-4 h-4" style={{ color: opt.accent }} />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-100 truncate">{opt.label}</p>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">{opt.description}</p>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-400" />
            <h3 className="text-sm font-bold text-slate-100">
              Общие эффекты сайта и Экрана
            </h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
            Выберите спокойный фоновый эффект в стиле сайта (боке, частицы, волны, геометрия) или атмосферную погоду. Один оптимизированный Canvas-слой с ограничением частоты кадров не нагружает браузер.
          </p>
        </div>

        {draft.type !== 'none' ? (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Сбросить параметры
          </button>
        ) : null}
      </div>

      {/* Group 1: Subtle Site-Style Effects */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-300">Спокойные эффекты в стиле сайта</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {siteOptions.map(renderOptionCard)}
        </div>
      </div>

      {/* Group 2: Seasonal / Atmospheric Effects */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-300">Атмосферные и сезонные эффекты</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {ambientOptions.map(renderOptionCard)}
        </div>
      </div>

      {/* Live Preview + Fine-Tuning Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Lightweight Live Mini Canvas Preview */}
        <div
          className="xl:col-span-5 relative rounded-2xl border border-white/[0.1] overflow-hidden min-h-[220px] flex flex-col justify-between p-4"
          style={{ backgroundColor: theme.canvasBg }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle at 25% 20%, ${theme.auraPrimary}, transparent 65%), radial-gradient(circle at 80% 85%, ${theme.auraSecondary}, transparent 60%)`,
            }}
          />

          {draft.type !== 'none' ? (
            <div className="absolute inset-0 z-10 pointer-events-none">
              <ScreenEffectsCanvas
                config={draft}
                isPlaying={true}
                accentColor={theme.accent}
                compact
              />
            </div>
          ) : null}

          <div className="relative z-20 flex items-center justify-between text-[11px] text-slate-300">
            <span className="font-medium">Живой предпросмотр</span>
            <span style={{ color: theme.accentText }}>{activeMeta.label}</span>
          </div>

          <div className="relative z-[5] grid grid-cols-12 gap-2 my-3 h-28 opacity-85">
            <div
              className="col-span-7 rounded-xl border p-2.5 flex flex-col justify-end"
              style={{ backgroundColor: theme.tileBg, borderColor: theme.tileBorder }}
            >
              <div className="w-10 h-10 rounded-full border border-white/15 bg-black/40 mb-auto" />
              <div className="h-2 w-24 rounded bg-white/20 mb-1.5" />
              <div className="h-1.5 w-16 rounded bg-white/10" />
            </div>
            <div className="col-span-5 grid grid-rows-2 gap-2">
              <div
                className="rounded-xl border"
                style={{ backgroundColor: theme.tileBg, borderColor: theme.tileBorder }}
              />
              <div
                className="rounded-xl border"
                style={{ backgroundColor: theme.tileBg, borderColor: theme.tileBorder }}
              />
            </div>
          </div>

          <div className="relative z-20 text-[11px] text-slate-400">
            {draft.type === 'none'
              ? 'Выберите любой эффект выше, чтобы включить его на Экране и сайте.'
              : 'Изменения сразу применяются на Экране и на страницах сайта.'}
          </div>
        </div>

        {/* Fine-Tuning Parameters */}
        <div className="xl:col-span-7 rounded-2xl bg-[#090E14] border border-white/[0.08] p-4 sm:p-5 space-y-4">
          {/* Color Override for Site/Screen Effects */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-200">Цвет эффекта</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {EFFECT_COLOR_PRESETS.map((preset) => {
                const active = (draft.colorOverride ?? null) === preset.value;
                if (preset.value === null) {
                  return (
                    <button
                      key="theme"
                      type="button"
                      disabled={draft.type === 'none'}
                      onClick={() => commitImmediate({ colorOverride: null })}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                        active
                          ? 'bg-white/[0.14] border-white/40 text-slate-50'
                          : 'bg-[#111822] border-white/[0.08] text-slate-400 hover:text-slate-200'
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
                    disabled={draft.type === 'none'}
                    title={preset.label}
                    aria-label={`Цвет эффекта: ${preset.label}`}
                    onClick={() => commitImmediate({ colorOverride: preset.value })}
                    className={`w-6 h-6 rounded-full border transition-transform disabled:opacity-40 ${
                      active ? 'scale-115 border-white ring-1 ring-white/50' : 'border-white/25 hover:scale-110'
                    }`}
                    style={{ background: preset.preview }}
                  />
                );
              })}

              <label
                title="Любой свой цвет эффекта"
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                  draft.type === 'none' ? 'opacity-40 pointer-events-none' : ''
                } ${
                  isValidHexColor(draft.colorOverride)
                    ? 'border-white/50 bg-white/[0.12] text-slate-100'
                    : 'border-white/[0.1] bg-[#111822] text-slate-300 hover:border-white/30'
                }`}
              >
                <input
                  type="color"
                  disabled={draft.type === 'none'}
                  value={isValidHexColor(draft.colorOverride) ? draft.colorOverride : theme.accent}
                  onChange={(e) => commitDebounced({ colorOverride: e.target.value })}
                  className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer p-0"
                />
                <span>Свой</span>
              </label>
            </div>
          </div>

          {/* Intensity */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">Количество частиц</span>
              <span className="text-slate-400">Оптимизированный лимит</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {INTENSITY_OPTIONS.map((opt) => {
                const active = draft.intensity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={draft.type === 'none'}
                    onClick={() => commitImmediate({ intensity: opt.id })}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                      active
                        ? 'bg-teal-400 text-[#061314] border-teal-400 font-semibold'
                        : 'bg-[#111822] hover:bg-[#172130] border-white/[0.08] text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Speed */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="effect-speed" className="text-slate-300 font-medium">
                Скорость движения
              </label>
              <span className="font-mono tabular-nums text-teal-300">
                {draft.speed.toFixed(1)}×
              </span>
            </div>
            <input
              id="effect-speed"
              type="range"
              min={0.4}
              max={2.0}
              step={0.1}
              disabled={draft.type === 'none'}
              value={draft.speed}
              onChange={(e) => commitDebounced({ speed: Number(e.target.value) })}
              className="w-full accent-teal-400 disabled:opacity-40 cursor-pointer"
            />
          </div>

          {/* Wind */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="effect-wind"
                className="inline-flex items-center gap-1.5 text-slate-300 font-medium"
              >
                <Wind className="w-3.5 h-3.5 text-slate-400" />
                Ветер / наклон
              </label>
              <span className="font-mono tabular-nums text-slate-300">
                {Math.abs(draft.wind) < 0.05
                  ? 'Штиль'
                  : draft.wind > 0
                    ? `Вправо +${Math.round(draft.wind * 100)}%`
                    : `Влево ${Math.round(draft.wind * 100)}%`}
              </span>
            </div>
            <input
              id="effect-wind"
              type="range"
              min={-1}
              max={1}
              step={0.1}
              disabled={draft.type === 'none'}
              value={draft.wind}
              onChange={(e) => commitDebounced({ wind: Number(e.target.value) })}
              className="w-full accent-teal-400 disabled:opacity-40 cursor-pointer"
            />
          </div>

          {/* Opacity */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="effect-opacity" className="text-slate-300 font-medium">
                Яркость / прозрачность
              </label>
              <span className="font-mono tabular-nums text-slate-300">
                {Math.round(draft.opacity * 100)}%
              </span>
            </div>
            <input
              id="effect-opacity"
              type="range"
              min={0.25}
              max={1}
              step={0.05}
              disabled={draft.type === 'none'}
              value={draft.opacity}
              onChange={(e) => commitDebounced({ opacity: Number(e.target.value) })}
              className="w-full accent-teal-400 disabled:opacity-40 cursor-pointer"
            />
          </div>

          {/* React to Playback Toggle */}
          <label className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.07] cursor-pointer">
            <div>
              <span className="block text-xs font-medium text-slate-200">
                Замедлять на паузе
              </span>
              <span className="block text-[11px] text-slate-400">
                Когда музыка на паузе, эффект плавно замедляется
              </span>
            </div>
            <input
              type="checkbox"
              disabled={draft.type === 'none'}
              checked={draft.reactToPlayback}
              onChange={(e) => commitImmediate({ reactToPlayback: e.target.checked })}
              className="accent-teal-400 w-4 h-4 rounded shrink-0"
            />
          </label>

          {/* Apply atmospheric effect to overall site pages (Host + Guest) */}
          <label className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.07] cursor-pointer">
            <div>
              <span className="block text-xs font-medium text-slate-200">
                Показывать также в пульте и у гостей
              </span>
              <span className="block text-[11px] text-slate-400">
                Мягкий фон будет виден не только на Экране, но и на страницах сайта
              </span>
            </div>
            <input
              type="checkbox"
              disabled={draft.type === 'none'}
              checked={draft.applyToSite !== false}
              onChange={(e) => commitImmediate({ applyToSite: e.target.checked })}
              className="accent-teal-400 w-4 h-4 rounded shrink-0"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
