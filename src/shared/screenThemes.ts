import {
  DEFAULT_SCREEN_WIDGET_STYLES,
  DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
  DEFAULT_SCREEN_WINDOW_EFFECTS,
  DEFAULT_SCREEN_WINDOW_FRAMES,
  MAX_COMBINED_WINDOW_EFFECTS,
  WINDOW_EFFECT_IDS,
  WINDOW_FRAME_STYLES,
  type ActiveWindowEffectId,
  type CustomThemeColors,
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
  type ScreenWindowFrames,
  type TrackItem,
  type WindowEffectId,
  type WindowFrameStyle,
} from './types.ts';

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

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim());
}

export function isValidEffectColor(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim().toLowerCase();
  return trimmed === 'rainbow' || HEX_COLOR_RE.test(trimmed);
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  if (!isValidHexColor(hex)) return null;
  const clean = hex.trim().slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbaFromHex(hex: string, alpha: number, fallback = 'rgba(245, 245, 247, 0.22)'): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return fallback;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return hexA;
  const t = Math.max(0, Math.min(1, ratioB));
  const r = Math.round(a.r * (1 - t) + b.r * t);
  const g = Math.round(a.g * (1 - t) + b.g * t);
  const bl = Math.round(a.b * (1 - t) + b.b * t);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl
    .toString(16)
    .padStart(2, '0')}`;
}

/** Rotate hue approximately by shifting RGB channels gently to produce a harmonious secondary color */
export function deriveSecondaryAccent(accentHex: string): string {
  const rgb = hexToRgb(accentHex);
  if (!rgb) return '#A6A6AE';
  // Keep grayscale / monochrome accents strictly monochrome instead of tinting them
  const maxC = Math.max(rgb.r, rgb.g, rgb.b);
  const minC = Math.min(rgb.r, rgb.g, rgb.b);
  if (maxC - minC <= 18) {
    return maxC > 140 ? mixHex(accentHex, '#7C7C85', 0.42) : mixHex(accentHex, '#F5F5F7', 0.35);
  }
  // Softly blend toward a shifted channel order so secondary is vibrant and distinct
  const shifted = `#${Math.round(rgb.g * 0.65 + rgb.r * 0.35)
    .toString(16)
    .padStart(2, '0')}${Math.round(rgb.b * 0.65 + rgb.g * 0.35)
    .toString(16)
    .padStart(2, '0')}${Math.round(rgb.r * 0.65 + rgb.b * 0.35)
    .toString(16)
    .padStart(2, '0')}`;
  return mixHex(shifted, '#FFFFFF', 0.14);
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

function applyAccentOverride(
  base: ScreenThemeTokens,
  accentHex: string,
  secondaryHex?: string | null
): ScreenThemeTokens {
  const secondary = isValidHexColor(secondaryHex) ? secondaryHex : deriveSecondaryAccent(accentHex);
  return {
    ...base,
    accent: accentHex,
    accentSecondary: secondary,
    accentText: mixHex(accentHex, '#FFFFFF', 0.42),
    tileBgSubtle: rgbaFromHex(accentHex, 0.14, base.tileBgSubtle),
    tileBorder: rgbaFromHex(accentHex, 0.26, base.tileBorder),
    auraPrimary: rgbaFromHex(accentHex, 0.24, base.auraPrimary),
    auraSecondary: rgbaFromHex(secondary, 0.14, base.auraSecondary),
    ringBorder: rgbaFromHex(accentHex, 0.34, base.ringBorder),
    swatch: accentHex,
  };
}

export function resolveThemeTokens(
  themeId: ScreenSlotThemeId | undefined,
  globalTheme: ScreenThemeId = 'midnight-teal',
  customGlobalColors?: CustomThemeColors | null,
  slotCustomAccent?: string | null
): ScreenThemeTokens {
  const isInherit = !themeId || themeId === 'inherit';
  let tokens: ScreenThemeTokens = isInherit
    ? SCREEN_THEMES[globalTheme] ?? SCREEN_THEMES['midnight-teal']
    : SCREEN_THEMES[themeId] ?? SCREEN_THEMES[globalTheme] ?? SCREEN_THEMES['midnight-teal'];

  // Apply global custom theme color freedom when inheriting global theme (or for canvas/tile base)
  if (customGlobalColors) {
    if (isValidHexColor(customGlobalColors.canvasBg)) {
      tokens = { ...tokens, canvasBg: customGlobalColors.canvasBg };
    }
    if (isValidHexColor(customGlobalColors.tileBg)) {
      tokens = {
        ...tokens,
        tileBg: rgbaFromHex(customGlobalColors.tileBg, 0.9, tokens.tileBg),
      };
    }
    if (isInherit && isValidHexColor(customGlobalColors.accent)) {
      tokens = applyAccentOverride(
        tokens,
        customGlobalColors.accent,
        customGlobalColors.accentSecondary
      );
    } else if (isInherit && isValidHexColor(customGlobalColors.accentSecondary)) {
      tokens = {
        ...tokens,
        accentSecondary: customGlobalColors.accentSecondary,
        auraSecondary: rgbaFromHex(customGlobalColors.accentSecondary, 0.15, tokens.auraSecondary),
      };
    }
  }

  // Individual slot custom hex accent always wins for that window!
  if (isValidHexColor(slotCustomAccent)) {
    tokens = applyAccentOverride(tokens, slotCustomAccent);
    // Tint the slot's surface very softly toward its own custom color
    tokens = {
      ...tokens,
      tileBg: rgbaFromHex(mixHex(tokens.canvasBg, slotCustomAccent, 0.12), 0.9, tokens.tileBg),
    };
  }

  return tokens;
}

export interface AdaptiveTrackPalette {
  accent: string;
  accentSecondary: string;
  canvasBg: string;
  tileBg: string;
}

export function applyAdaptivePaletteToTheme(
  base: ScreenThemeTokens,
  palette: AdaptiveTrackPalette | null | undefined
): ScreenThemeTokens {
  if (!palette || !isValidHexColor(palette.accent)) return base;
  const secondary = isValidHexColor(palette.accentSecondary)
    ? palette.accentSecondary
    : deriveSecondaryAccent(palette.accent);
  const canvasBg = isValidHexColor(palette.canvasBg)
    ? palette.canvasBg
    : mixHex('#070A10', palette.accent, 0.11);
  const tileBaseHex = isValidHexColor(palette.tileBg)
    ? palette.tileBg
    : mixHex('#101622', palette.accent, 0.14);

  return {
    ...base,
    label: 'По обложке трека',
    canvasBg,
    tileBg: rgbaFromHex(tileBaseHex, 0.88, base.tileBg),
    tileBgSubtle: rgbaFromHex(palette.accent, 0.15, base.tileBgSubtle),
    tileBorder: rgbaFromHex(palette.accent, 0.28, base.tileBorder),
    accent: palette.accent,
    accentSecondary: secondary,
    accentText: mixHex(palette.accent, '#FFFFFF', 0.44),
    auraPrimary: rgbaFromHex(palette.accent, 0.27, base.auraPrimary),
    auraSecondary: rgbaFromHex(secondary, 0.16, base.auraSecondary),
    ringBorder: rgbaFromHex(palette.accent, 0.36, base.ringBorder),
    swatch: palette.accent,
  };
}

const FALLBACK_TRACK_PALETTES: AdaptiveTrackPalette[] = [
  { accent: '#2DD4BF', accentSecondary: '#38BDF8', canvasBg: '#070D11', tileBg: '#101B22' },
  { accent: '#F59E0B', accentSecondary: '#FB7185', canvasBg: '#100B07', tileBg: '#1C140E' },
  { accent: '#A78BFA', accentSecondary: '#F472B6', canvasBg: '#0C0814', tileBg: '#181126' },
  { accent: '#FB7185', accentSecondary: '#FBBF24', canvasBg: '#12080C', tileBg: '#201017' },
  { accent: '#38BDF8', accentSecondary: '#818CF8', canvasBg: '#070C16', tileBg: '#10192A' },
  { accent: '#34D399', accentSecondary: '#2DD4BF', canvasBg: '#06100C', tileBg: '#0F1E18' },
  { accent: '#FB923C', accentSecondary: '#F43F5E', canvasBg: '#120A07', tileBg: '#21140F' },
];

export function deriveFallbackTrackPalette(track: TrackItem | null): AdaptiveTrackPalette {
  if (!track) return FALLBACK_TRACK_PALETTES[0];
  const seed = `${track.title}|${track.artist}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_TRACK_PALETTES[hash % FALLBACK_TRACK_PALETTES.length];
}

export function normalizeWindowEffectList(raw: unknown): ActiveWindowEffectId[] {
  const validSet = new Set<string>(WINDOW_EFFECT_IDS.filter((id) => id !== 'none'));
  const result: ActiveWindowEffectId[] = [];
  const pushValid = (item: unknown) => {
    if (
      typeof item === 'string' &&
      validSet.has(item) &&
      !result.includes(item as ActiveWindowEffectId) &&
      result.length < MAX_COMBINED_WINDOW_EFFECTS
    ) {
      result.push(item as ActiveWindowEffectId);
    }
  };
  if (Array.isArray(raw)) {
    for (const item of raw) pushValid(item);
  } else if (typeof raw === 'string') {
    pushValid(raw);
  }
  return result;
}

export function normalizeWindowEffectsMap(raw: unknown): ScreenWindowEffects {
  const base: ScreenWindowEffects = {
    player: [...DEFAULT_SCREEN_WINDOW_EFFECTS.player],
    lyrics: [...DEFAULT_SCREEN_WINDOW_EFFECTS.lyrics],
    queue: [...DEFAULT_SCREEN_WINDOW_EFFECTS.queue],
    qr: [...DEFAULT_SCREEN_WINDOW_EFFECTS.qr],
  };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  if ('player' in obj) base.player = normalizeWindowEffectList(obj.player);
  if ('lyrics' in obj) base.lyrics = normalizeWindowEffectList(obj.lyrics);
  if ('queue' in obj) base.queue = normalizeWindowEffectList(obj.queue);
  if ('qr' in obj) base.qr = normalizeWindowEffectList(obj.qr);
  return base;
}

export function deriveAutoTrackBpm(track: TrackItem | null): number {
  if (!track) return 108;
  const text = `${track.title} ${track.artist}`.toLowerCase();
  if (/(phonk|dnb|drum|hardstyle|techno|rave|club|remix|house|edm|bass|electro)/.test(text)) {
    return 134;
  }
  if (/(lofi|lo-fi|chill|acoustic|piano|ballad|slow|ambient|jazz|лирика|медляк)/.test(text)) {
    return 86;
  }
  if (/(rock|punk|metal|hip-hop|rap|рэп|рок|поп|dance|disco)/.test(text)) {
    return 118;
  }
  let hash = 0;
  for (let i = 0; i < track.id.length; i++) {
    hash = (hash * 31 + track.id.charCodeAt(i)) % 1000;
  }
  return 96 + (hash % 36); // deterministic 96..131 BPM per track
}

export function isValidWindowFrameStyle(value: unknown): value is WindowFrameStyle {
  return typeof value === 'string' && (WINDOW_FRAME_STYLES as readonly string[]).includes(value);
}

export function normalizeWindowFramesMap(raw: unknown): ScreenWindowFrames {
  const base: ScreenWindowFrames = { ...DEFAULT_SCREEN_WINDOW_FRAMES };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  if (isValidWindowFrameStyle(obj.player)) base.player = obj.player;
  if (isValidWindowFrameStyle(obj.lyrics)) base.lyrics = obj.lyrics;
  if (isValidWindowFrameStyle(obj.queue)) base.queue = obj.queue;
  if (isValidWindowFrameStyle(obj.qr)) base.qr = obj.qr;
  return base;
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
  slotCustomColors: {},
  customGlobalColors: {},
  widgetStyles: {
    ...DEFAULT_SCREEN_WIDGET_STYLES,
  },
  windowFrames: {
    ...DEFAULT_SCREEN_WINDOW_FRAMES,
  },
  windowEffects: {
    player: [...DEFAULT_SCREEN_WINDOW_EFFECTS.player],
    lyrics: [...DEFAULT_SCREEN_WINDOW_EFFECTS.lyrics],
    queue: [...DEFAULT_SCREEN_WINDOW_EFFECTS.queue],
    qr: [...DEFAULT_SCREEN_WINDOW_EFFECTS.qr],
  },
  windowEffectColors: {
    ...DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
  },
  beatSync: true,
  beatBpm: 0,
  adaptiveTheme: false,
};

export interface WidgetStyleOption<T extends string> {
  id: T;
  label: string;
  hint: string;
}

export const PLAYER_STYLE_OPTIONS: Array<WidgetStyleOption<PlayerWidgetStyle>> = [
  { id: 'vinyl', label: 'Винил', hint: 'Крутящаяся пластинка и кольца' },
  { id: 'subwoofer', label: 'Сабвуфер', hint: 'Качающий динамик прямо под бит' },
  { id: 'cd-jewel', label: 'Компакт-диск', hint: 'Переливающийся CD в футляре' },
  { id: 'club-radar', label: 'Радар DJ', hint: 'Луч радара и битовые дуги' },
  { id: 'editorial-cover', label: 'Афиша', hint: 'Крупный журнал и лента BPM' },
  { id: 'aurora-orb', label: 'Орбита', hint: 'Сфера с тремя живыми кольцами' },
  { id: 'prism-stage', label: 'Сцена', hint: 'Концертный постер и спектр' },
  { id: 'cover-card', label: 'Обложка', hint: 'Парящий постер в светящейся рамке' },
  { id: 'cassette', label: 'Кассета', hint: 'Ретро-дека с лентой и катушками' },
  { id: 'minimal-wave', label: 'Волна', hint: 'Крупный шрифт и спектр' },
];

export const LYRICS_STYLE_OPTIONS: Array<WidgetStyleOption<LyricsWidgetStyle>> = [
  { id: 'focus', label: 'Фокус', hint: 'Классическая лента караоке' },
  { id: 'cinema', label: 'Кинотитр', hint: 'Светящаяся сцена по центру' },
  { id: 'neon-stage', label: 'Неон-сцена', hint: 'Яркий акцент строки в такт биту' },
  { id: 'typewriter', label: 'Суфлёр', hint: 'Студийный моноширинный таймкод' },
  { id: 'book', label: 'Лист', hint: 'Книжная колонка с маркером' },
];

export const QUEUE_STYLE_OPTIONS: Array<WidgetStyleOption<QueueWidgetStyle>> = [
  { id: 'list', label: 'Список', hint: 'Компактный список с обложками' },
  { id: 'cards', label: 'Карточки', hint: 'Сияющий акцент на следующем треке' },
  { id: 'timeline', label: 'Таймлайн', hint: 'Линия эфира с пульсирующим узлом' },
  { id: 'vinyl-stack', label: 'Конверты', hint: 'Пластинки с выглядывающим диском' },
  { id: 'minimal', label: 'Лайнап', hint: 'Чистый текстовый треклист' },
];

export const QR_STYLE_OPTIONS: Array<WidgetStyleOption<QrWidgetStyle>> = [
  { id: 'classic', label: 'Классика', hint: 'Белая карточка и код комнаты' },
  { id: 'poster', label: 'Афиша', hint: 'Живая рамка-сканер и заголовок' },
  { id: 'neon-hex', label: 'Неон-шестигранник', hint: 'Восьмиугольный бейдж и мягкие точки' },
  { id: 'orbit-badge', label: 'Орбита-медальон', hint: 'Круглый знак с живыми кольцами' },
  { id: 'ticket-pass', label: 'VIP-билет', hint: 'Клубный пропуск с перфорацией' },
  { id: 'cyber-card', label: 'Кибер-карта', hint: 'Скошенная карта с бегущим неоном' },
  { id: 'minimal', label: 'Минимал', hint: 'Максимальный QR без лишнего' },
];

export const WINDOW_FRAME_OPTIONS: Array<WidgetStyleOption<WindowFrameStyle>> = [
  { id: 'clean', label: 'Классика', hint: 'Аккуратная мягкая рамка' },
  { id: 'hud-brackets', label: 'Кибер-прицел', hint: 'Светящиеся уголки видоискателя' },
  { id: 'beveled', label: 'Срез углов', hint: 'Футуристичная форма со скосами' },
  { id: 'double-frame', label: 'Двойная рама', hint: 'Внутренний контур и точки' },
  { id: 'neon-tube', label: 'Неон-трубка', hint: 'Светящаяся неоновая вывеска' },
  { id: 'glass-frost', label: 'Стекло', hint: 'Блик и грань матового стекла' },
  { id: 'retro-os', label: 'Окно студии', hint: 'Верхняя панель с кнопками' },
  { id: 'stage-rig', label: 'Сцена / Рэк', hint: 'Крепления и световые полосы' },
  { id: 'vinyl-sleeve', label: 'Корешок', hint: 'Острый формат и цветная полоса' },
  { id: 'dashed-blueprint', label: 'Чертёж', hint: 'Пунктирная рама и метки углов' },
];

export function getWindowFrameLabel(
  widget: ScreenWidgetType,
  windowFrames: ScreenWindowFrames | undefined
): string {
  if (widget === 'none') return '';
  const frame = normalizeWindowFramesMap(windowFrames)[widget];
  return WINDOW_FRAME_OPTIONS.find((o) => o.id === frame)?.label ?? 'Классика';
}

export const WINDOW_EFFECT_OPTIONS: Array<WidgetStyleOption<ActiveWindowEffectId>> = [
  { id: 'aurora', label: 'Сияние', hint: 'Мягкий перелив ауры внутри' },
  { id: 'pulse-ring', label: 'Ритм-пульс', hint: 'Кольца от центра в такт' },
  { id: 'neon-flow', label: 'Неон-рамка', hint: 'Бегущий цветной контур' },
  { id: 'equalizer-bg', label: 'Спектр', hint: 'Живые полосы по низу' },
  { id: 'spotlight', label: 'Прожектор', hint: 'Скользящий луч света' },
  { id: 'prism-rays', label: 'Лучи сцены', hint: 'Вращающиеся конусы света' },
  { id: 'cyber-grid', label: 'Сетка ритма', hint: 'Геометрическая сетка в такт' },
  { id: 'wave-ribbon', label: 'Волна', hint: 'Двойной световой перелив' },
  { id: 'corner-glow', label: 'Огни углов', hint: 'Сценические софиты в углах' },
  { id: 'beat-frame', label: 'Пульс-контур', hint: 'Дышащее свечение краёв' },
];

export const EFFECT_COLOR_PRESETS: Array<{ value: string | null; label: string; preview: string }> = [
  { value: null, label: 'Как тема', preview: 'transparent' },
  { value: 'rainbow', label: 'Радуга', preview: 'conic-gradient(#2DD4BF, #38BDF8, #A78BFA, #F472B6, #FBBF24, #2DD4BF)' },
  { value: '#2DD4BF', label: 'Бирюза', preview: '#2DD4BF' },
  { value: '#38BDF8', label: 'Небо', preview: '#38BDF8' },
  { value: '#A78BFA', label: 'Аметист', preview: '#A78BFA' },
  { value: '#F472B6', label: 'Розовый', preview: '#F472B6' },
  { value: '#FB7185', label: 'Коралл', preview: '#FB7185' },
  { value: '#FBBF24', label: 'Золото', preview: '#FBBF24' },
  { value: '#34D399', label: 'Изумруд', preview: '#34D399' },
  { value: '#F8FAFC', label: 'Белый', preview: '#F8FAFC' },
];

export const BEAT_TEMPO_PRESETS: Array<{ bpm: number; label: string }> = [
  { bpm: 0, label: 'Авто' },
  { bpm: 88, label: 'Спокойно · 88' },
  { bpm: 118, label: 'Ритм · 118' },
  { bpm: 136, label: 'Драйв · 136' },
  { bpm: 152, label: 'Клуб · 152' },
];

export function getWindowEffectSummary(
  widget: ScreenWidgetType,
  windowEffects: ScreenWindowEffects | undefined
): string {
  if (widget === 'none') return '';
  const fx = normalizeWindowEffectsMap(windowEffects)[widget];
  if (fx.length === 0) return 'Чистый';
  const labels = fx.map(
    (id) => WINDOW_EFFECT_OPTIONS.find((o) => o.id === id)?.label ?? id
  );
  if (labels.length <= 2) return labels.join(' + ');
  return `${labels[0]} + ${labels.length - 1}`;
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
