import {
  DEFAULT_SCREEN_WIDGET_STYLES,
  DEFAULT_SCREEN_WINDOW_EFFECTS,
  type LyricsWidgetStyle,
  type PlayerWidgetStyle,
  type QrWidgetStyle,
  type QueueWidgetStyle,
  type ScreenLayoutConfig,
  type ScreenSlotId,
  type ScreenSlotThemeId,
  type ScreenThemeId,
  type ScreenWidgetStyles,
  type ScreenWidgetType,
  type ScreenWindowEffects,
  type WindowEffectId,
} from './types';

export interface ScreenThemeTokens {
  id: ScreenThemeId;
  label: string;
  canvasBg: string;
  tileBg: string;
  tileBgSubtle: string;
  tileBorder: string;
  accent: string;
  accentSecondary: string;
  accentText: string;
  auraPrimary: string;
  auraSecondary: string;
  ringBorder: string;
  swatch: string;
}

export const SCREEN_THEMES: Record<ScreenThemeId, ScreenThemeTokens> = {
  'midnight-teal': {
    id: 'midnight-teal',
    label: 'Полуночный изумруд',
    canvasBg: '#070B10',
    tileBg: 'rgba(17, 24, 34, 0.88)',
    tileBgSubtle: 'rgba(20, 184, 166, 0.12)',
    tileBorder: 'rgba(45, 212, 191, 0.18)',
    accent: '#2DD4BF',
    accentSecondary: '#34D399',
    accentText: '#99F6E4',
    auraPrimary: 'rgba(20, 184, 166, 0.22)',
    auraSecondary: 'rgba(14, 165, 233, 0.12)',
    ringBorder: 'rgba(45, 212, 191, 0.26)',
    swatch: '#14B8A6',
  },
  'amber-vinyl': {
    id: 'amber-vinyl',
    label: 'Тёплый винил',
    canvasBg: '#0D0A08',
    tileBg: 'rgba(26, 20, 16, 0.9)',
    tileBgSubtle: 'rgba(245, 158, 11, 0.13)',
    tileBorder: 'rgba(251, 191, 36, 0.2)',
    accent: '#FBBF24',
    accentSecondary: '#F59E0B',
    accentText: '#FDE68A',
    auraPrimary: 'rgba(245, 158, 11, 0.22)',
    auraSecondary: 'rgba(234, 88, 12, 0.12)',
    ringBorder: 'rgba(251, 191, 36, 0.26)',
    swatch: '#F59E0B',
  },
  'crimson-velvet': {
    id: 'crimson-velvet',
    label: 'Бордовый бархат',
    canvasBg: '#10080C',
    tileBg: 'rgba(30, 16, 23, 0.9)',
    tileBgSubtle: 'rgba(244, 63, 94, 0.13)',
    tileBorder: 'rgba(251, 113, 133, 0.2)',
    accent: '#FB7185',
    accentSecondary: '#F43F5E',
    accentText: '#FECDD3',
    auraPrimary: 'rgba(244, 63, 94, 0.22)',
    auraSecondary: 'rgba(190, 24, 93, 0.12)',
    ringBorder: 'rgba(251, 113, 133, 0.28)',
    swatch: '#F43F5E',
  },
  'cobalt-stage': {
    id: 'cobalt-stage',
    label: 'Кобальт',
    canvasBg: '#070C18',
    tileBg: 'rgba(15, 24, 44, 0.9)',
    tileBgSubtle: 'rgba(59, 130, 246, 0.14)',
    tileBorder: 'rgba(96, 165, 250, 0.22)',
    accent: '#60A5FA',
    accentSecondary: '#38BDF8',
    accentText: '#BFDBFE',
    auraPrimary: 'rgba(59, 130, 246, 0.24)',
    auraSecondary: 'rgba(56, 189, 248, 0.13)',
    ringBorder: 'rgba(96, 165, 250, 0.28)',
    swatch: '#3B82F6',
  },
  'emerald-forest': {
    id: 'emerald-forest',
    label: 'Изумрудный лес',
    canvasBg: '#06100B',
    tileBg: 'rgba(13, 28, 21, 0.9)',
    tileBgSubtle: 'rgba(16, 185, 129, 0.13)',
    tileBorder: 'rgba(52, 211, 153, 0.2)',
    accent: '#34D399',
    accentSecondary: '#4ADE80',
    accentText: '#A7F3D0',
    auraPrimary: 'rgba(16, 185, 129, 0.22)',
    auraSecondary: 'rgba(74, 222, 128, 0.11)',
    ringBorder: 'rgba(52, 211, 153, 0.28)',
    swatch: '#10B981',
  },
  'violet-dusk': {
    id: 'violet-dusk',
    label: 'Сумеречный аметист',
    canvasBg: '#0C0916',
    tileBg: 'rgba(24, 18, 40, 0.9)',
    tileBgSubtle: 'rgba(139, 92, 246, 0.14)',
    tileBorder: 'rgba(167, 139, 250, 0.22)',
    accent: '#A78BFA',
    accentSecondary: '#C084FC',
    accentText: '#DDD6FE',
    auraPrimary: 'rgba(139, 92, 246, 0.23)',
    auraSecondary: 'rgba(192, 132, 252, 0.12)',
    ringBorder: 'rgba(167, 139, 250, 0.28)',
    swatch: '#8B5CF6',
  },
  'sunset-coral': {
    id: 'sunset-coral',
    label: 'Закатный коралл',
    canvasBg: '#120B09',
    tileBg: 'rgba(32, 21, 18, 0.9)',
    tileBgSubtle: 'rgba(249, 115, 22, 0.13)',
    tileBorder: 'rgba(251, 146, 60, 0.22)',
    accent: '#FB923C',
    accentSecondary: '#F472B6',
    accentText: '#FED7AA',
    auraPrimary: 'rgba(249, 115, 22, 0.22)',
    auraSecondary: 'rgba(244, 114, 182, 0.12)',
    ringBorder: 'rgba(251, 146, 60, 0.28)',
    swatch: '#F97316',
  },
  'monochrome-studio': {
    id: 'monochrome-studio',
    label: 'Студийный графит',
    canvasBg: '#0A0B0D',
    tileBg: 'rgba(21, 23, 27, 0.92)',
    tileBgSubtle: 'rgba(226, 232, 240, 0.08)',
    tileBorder: 'rgba(226, 232, 240, 0.16)',
    accent: '#E2E8F0',
    accentSecondary: '#94A3B8',
    accentText: '#F8FAFC',
    auraPrimary: 'rgba(148, 163, 184, 0.16)',
    auraSecondary: 'rgba(100, 116, 139, 0.09)',
    ringBorder: 'rgba(226, 232, 240, 0.22)',
    swatch: '#CBD5E1',
  },
};

export const SCREEN_THEME_LIST: ScreenThemeTokens[] = Object.values(SCREEN_THEMES);

export function resolveThemeTokens(
  themeId: ScreenSlotThemeId | undefined,
  globalTheme: ScreenThemeId = 'midnight-teal'
): ScreenThemeTokens {
  if (!themeId || themeId === 'inherit') {
    return SCREEN_THEMES[globalTheme] ?? SCREEN_THEMES['midnight-teal'];
  }
  return SCREEN_THEMES[themeId] ?? SCREEN_THEMES[globalTheme] ?? SCREEN_THEMES['midnight-teal'];
}

export const DEFAULT_SCREEN_LAYOUT: ScreenLayoutConfig = {
  globalTheme: 'midnight-teal',
  slots: {
    main: 'player',
    topRight: 'lyrics',
    bottomLeft: 'queue',
    bottomRight: 'qr',
  },
  slotThemes: {
    main: 'inherit',
    topRight: 'inherit',
    bottomLeft: 'inherit',
    bottomRight: 'inherit',
  },
  widgetStyles: {
    ...DEFAULT_SCREEN_WIDGET_STYLES,
  },
  windowEffects: {
    ...DEFAULT_SCREEN_WINDOW_EFFECTS,
  },
};

export interface WidgetStyleOption<T extends string> {
  id: T;
  label: string;
  hint: string;
}

export const PLAYER_STYLE_OPTIONS: Array<WidgetStyleOption<PlayerWidgetStyle>> = [
  { id: 'vinyl', label: 'Винил', hint: 'Крутящаяся пластинка и кольца' },
  { id: 'aurora-orb', label: 'Орбита', hint: 'Сфера с тремя живыми кольцами' },
  { id: 'prism-stage', label: 'Сцена', hint: 'Зеркальный спектр и градиент' },
  { id: 'cover-card', label: 'Обложка', hint: 'Парящий постер в светящейся рамке' },
  { id: 'cassette', label: 'Кассета', hint: 'Ретро-дека с лентой и катушками' },
  { id: 'minimal-wave', label: 'Волна', hint: 'Крупный шрифт и спектр' },
];

export const LYRICS_STYLE_OPTIONS: Array<WidgetStyleOption<LyricsWidgetStyle>> = [
  { id: 'focus', label: 'Фокус', hint: 'Классическая лента караоке' },
  { id: 'cinema', label: 'Кинотитр', hint: 'Светящаяся сцена по центру' },
  { id: 'book', label: 'Лист', hint: 'Книжная колонка с маркером' },
];

export const QUEUE_STYLE_OPTIONS: Array<WidgetStyleOption<QueueWidgetStyle>> = [
  { id: 'list', label: 'Список', hint: 'Компактный список с обложками' },
  { id: 'cards', label: 'Карточки', hint: 'Сияющий акцент на следующем треке' },
  { id: 'minimal', label: 'Лайнап', hint: 'Чистый текстовый треклист' },
];

export const QR_STYLE_OPTIONS: Array<WidgetStyleOption<QrWidgetStyle>> = [
  { id: 'classic', label: 'Классика', hint: 'Белая карточка и код комнаты' },
  { id: 'poster', label: 'Афиша', hint: 'Живая рамка-сканер и заголовок' },
  { id: 'minimal', label: 'Минимал', hint: 'Максимальный QR без лишнего' },
];

export const WINDOW_EFFECT_OPTIONS: Array<WidgetStyleOption<WindowEffectId>> = [
  { id: 'none', label: 'Чистый', hint: 'Без доп. анимации' },
  { id: 'aurora', label: 'Сияние', hint: 'Перелив красок внутри' },
  { id: 'pulse-ring', label: 'Ритм-пульс', hint: 'Световые кольца от центра' },
  { id: 'neon-flow', label: 'Перелив рамки', hint: 'Бегущий цветной контур' },
  { id: 'equalizer-bg', label: 'Спектр', hint: 'Живые полосы по низу' },
  { id: 'spotlight', label: 'Прожектор', hint: 'Скользящий луч света' },
];

export function getWindowEffectLabel(
  widget: ScreenWidgetType,
  windowEffects: ScreenWindowEffects | undefined
): string | null {
  if (widget === 'none') return null;
  const fx = windowEffects ?? DEFAULT_SCREEN_WINDOW_EFFECTS;
  const id = fx[widget];
  return WINDOW_EFFECT_OPTIONS.find((o) => o.id === id)?.label ?? 'Чистый';
}

export function getWidgetStyleLabel(
  widget: ScreenWidgetType,
  widgetStyles: ScreenWidgetStyles | undefined
): string | null {
  const styles = widgetStyles ?? DEFAULT_SCREEN_WIDGET_STYLES;
  if (widget === 'player') {
    return PLAYER_STYLE_OPTIONS.find((o) => o.id === styles.player)?.label ?? 'Винил';
  }
  if (widget === 'lyrics') {
    return LYRICS_STYLE_OPTIONS.find((o) => o.id === styles.lyrics)?.label ?? 'Фокус';
  }
  if (widget === 'queue') {
    return QUEUE_STYLE_OPTIONS.find((o) => o.id === styles.queue)?.label ?? 'Список';
  }
  if (widget === 'qr') {
    return QR_STYLE_OPTIONS.find((o) => o.id === styles.qr)?.label ?? 'Классика';
  }
  return null;
}

export const SCREEN_SLOT_LABELS: Record<ScreenSlotId, { title: string; subtitle: string }> = {
  main: { title: 'Большое окно', subtitle: 'Левая половина экрана' },
  topRight: { title: 'Правое верхнее', subtitle: 'Верх правой половины' },
  bottomLeft: { title: 'Малый квадрат 1', subtitle: 'Правый низ · слева' },
  bottomRight: { title: 'Малый квадрат 2', subtitle: 'Правый низ · справа' },
};

export const SCREEN_WIDGET_LABELS: Record<ScreenWidgetType, string> = {
  player: 'Плеер',
  lyrics: 'Караоке-текст',
  queue: 'Очередь',
  qr: 'QR-код',
  none: 'Скрыто',
};

export interface ScreenLayoutPreset {
  id: string;
  label: string;
  slots: Record<ScreenSlotId, ScreenWidgetType>;
}

export const SCREEN_LAYOUT_PRESETS: ScreenLayoutPreset[] = [
  {
    id: 'classic',
    label: 'Классика',
    slots: { main: 'player', topRight: 'lyrics', bottomLeft: 'queue', bottomRight: 'qr' },
  },
  {
    id: 'karaoke-focus',
    label: 'Караоке на главном',
    slots: { main: 'lyrics', topRight: 'player', bottomLeft: 'queue', bottomRight: 'qr' },
  },
  {
    id: 'qr-focus',
    label: 'Крупный QR',
    slots: { main: 'qr', topRight: 'player', bottomLeft: 'lyrics', bottomRight: 'queue' },
  },
  {
    id: 'player-only',
    label: 'Только плеер',
    slots: { main: 'player', topRight: 'none', bottomLeft: 'none', bottomRight: 'none' },
  },
];
