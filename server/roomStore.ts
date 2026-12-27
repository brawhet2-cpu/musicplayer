import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_CROSSFADE_ENABLED,
  DEFAULT_CROSSFADE_SEC,
  DEFAULT_GUEST_TIMEOUT_SEC,
  DEFAULT_MAX_TRACKS_PER_GUEST_SESSION,
  DEFAULT_SKIP_VOTES_REQUIRED,
  DEFAULT_SCREEN_EFFECTS,
  DEFAULT_SCREEN_WIDGET_STYLES,
  DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
  DEFAULT_SCREEN_WINDOW_EFFECTS,
  DEFAULT_SCREEN_WINDOW_FRAMES,
  LYRICS_WIDGET_STYLES,
  MAX_CROSSFADE_SEC,
  MAX_GUEST_TIMEOUT_SEC,
  MAX_SKIP_VOTES_REQUIRED,
  MAX_TRACKS_PER_GUEST_SESSION_LIMIT,
  MIN_CROSSFADE_SEC,
  MIN_GUEST_TIMEOUT_SEC,
  PLAYER_WIDGET_STYLES,
  QR_WIDGET_STYLES,
  QUEUE_WIDGET_STYLES,
  SCREEN_EFFECT_INTENSITIES,
  SCREEN_EFFECT_TYPES,
  SCREEN_SLOT_IDS,
  SCREEN_THEME_IDS,
  SCREEN_WIDGET_TYPES,
  type CrossfadeSettings,
  type CustomLyricsPayload,
  type CustomThemeColors,
  type GuestSessionInfo,
  type LyricLine,
  type LyricsWidgetStyle,
  type PlayerWidgetStyle,
  type PublicRoomState,
  type QrWidgetStyle,
  type QueueWidgetStyle,
  type ResolvedTrackMeta,
  type RoomSettings,
  type ScreenDisplayConfig,
  type ScreenEffectIntensity,
  type ScreenEffectsConfig,
  type ScreenEffectType,
  type ScreenLayoutConfig,
  type ScreenSlotId,
  type ScreenSlotThemeId,
  type ScreenThemeId,
  type ScreenWidgetStyles,
  type ScreenWidgetType,
  type ScreenWindowEffectColors,
  type ScreenWindowEffects,
  type ScreenWindowFrames,
  type SkipVoteState,
  type TrackItem,
} from '../src/shared/types.ts';
import {
  isValidEffectColor,
  isValidHexColor,
  isValidWindowFrameStyle,
  normalizeWindowEffectList,
  normalizeWindowEffectsMap,
  normalizeWindowFramesMap,
} from '../src/shared/screenThemes.ts';

interface StoredGuestSession {
  startedAt: number;
  expiresAt: number;
  tracksSubmitted: number;
}

interface StoredSkipVotes {
  trackId: string | null;
  voterIds: string[];
  triggeredAt: number | null;
}

interface StoredRoom {
  code: string;
  screenCode: string;
  name: string;
  hostToken: string;
  settings: RoomSettings;
  screenDisplay: ScreenDisplayConfig;
  screenLayout: ScreenLayoutConfig;
  screenEffects: ScreenEffectsConfig;
  customLyrics: CustomLyricsPayload | null;
  lyricsOffsetSec: number;
  nowPlaying: TrackItem | null;
  skipVotes?: StoredSkipVotes;
  queue: TrackItem[];
  pending: TrackItem[];
  history: TrackItem[];
  guestSessions: Record<string, StoredGuestSession>;
  createdAt: number;
  updatedAt: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 80;
const MAX_HISTORY = 100;
const MAX_QUEUE_SIZE = 300;
const MAX_PENDING_SIZE = 300;
const DEFAULT_MAX_PENDING_PER_GUEST = 300;
const MAX_STORED_GUEST_SESSIONS_PER_ROOM = 300;
const GUEST_SESSION_GC_MS = 24 * 60 * 60 * 1000;

function clampMaxTracksPerGuestSession(
  raw: unknown,
  fallback = DEFAULT_MAX_TRACKS_PER_GUEST_SESSION
): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(0, Math.min(MAX_TRACKS_PER_GUEST_SESSION_LIMIT, Math.round(raw)));
}

function clampSkipVotesRequired(
  raw: unknown,
  fallback = DEFAULT_SKIP_VOTES_REQUIRED
): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(0, Math.min(MAX_SKIP_VOTES_REQUIRED, Math.round(raw)));
}

function sanitizeGuestSessions(raw: unknown): Record<string, StoredGuestSession> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const now = Date.now();
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(([key, val]) => {
      if (!key || key.length > 96 || !val || typeof val !== 'object') return false;
      const s = val as Record<string, unknown>;
      return (
        typeof s.startedAt === 'number' &&
        Number.isFinite(s.startedAt) &&
        typeof s.expiresAt === 'number' &&
        Number.isFinite(s.expiresAt) &&
        (s.expiresAt === 0 || now - s.expiresAt < GUEST_SESSION_GC_MS)
      );
    })
    .slice(-MAX_STORED_GUEST_SESSIONS_PER_ROOM);

  const out: Record<string, StoredGuestSession> = {};
  for (const [key, val] of entries) {
    const s = val as Record<string, unknown>;
    out[key] = {
      startedAt: Number(s.startedAt),
      expiresAt: Number(s.expiresAt),
      tracksSubmitted:
        typeof s.tracksSubmitted === 'number' && Number.isFinite(s.tracksSubmitted)
          ? Math.max(0, Math.round(s.tracksSubmitted))
          : 0,
    };
  }
  return out;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'rooms.json');

const DEFAULT_SCREEN_DISPLAY: ScreenDisplayConfig = {
  showLyrics: true,
  showQueue: true,
  showQr: true,
  showSkipVotes: true,
  showReactions: true,
};

function makeDefaultScreenLayout(): ScreenLayoutConfig {
  return {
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
    widgetStyles: { ...DEFAULT_SCREEN_WIDGET_STYLES },
    windowFrames: { ...DEFAULT_SCREEN_WINDOW_FRAMES },
    windowEffects: {
      player: [...DEFAULT_SCREEN_WINDOW_EFFECTS.player],
      lyrics: [...DEFAULT_SCREEN_WINDOW_EFFECTS.lyrics],
      queue: [...DEFAULT_SCREEN_WINDOW_EFFECTS.queue],
      qr: [...DEFAULT_SCREEN_WINDOW_EFFECTS.qr],
    },
    windowEffectColors: { ...DEFAULT_SCREEN_WINDOW_EFFECT_COLORS },
    beatSync: true,
    beatBpm: 0,
    adaptiveTheme: false,
  };
}

function isValidThemeId(v: unknown): v is ScreenThemeId {
  return typeof v === 'string' && (SCREEN_THEME_IDS as readonly string[]).includes(v);
}

function isValidSlotThemeId(v: unknown): v is ScreenSlotThemeId {
  return v === 'inherit' || isValidThemeId(v);
}

function isValidWidgetType(v: unknown): v is ScreenWidgetType {
  return typeof v === 'string' && (SCREEN_WIDGET_TYPES as readonly string[]).includes(v);
}

function isValidPlayerStyle(v: unknown): v is PlayerWidgetStyle {
  return typeof v === 'string' && (PLAYER_WIDGET_STYLES as readonly string[]).includes(v);
}

function isValidLyricsStyle(v: unknown): v is LyricsWidgetStyle {
  return typeof v === 'string' && (LYRICS_WIDGET_STYLES as readonly string[]).includes(v);
}

function isValidQueueStyle(v: unknown): v is QueueWidgetStyle {
  return typeof v === 'string' && (QUEUE_WIDGET_STYLES as readonly string[]).includes(v);
}

function isValidQrStyle(v: unknown): v is QrWidgetStyle {
  return typeof v === 'string' && (QR_WIDGET_STYLES as readonly string[]).includes(v);
}

function isValidEffectType(v: unknown): v is ScreenEffectType {
  return typeof v === 'string' && (SCREEN_EFFECT_TYPES as readonly string[]).includes(v);
}

function isValidEffectIntensity(v: unknown): v is ScreenEffectIntensity {
  return typeof v === 'string' && (SCREEN_EFFECT_INTENSITIES as readonly string[]).includes(v);
}

function clampEffectNumber(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v * 100) / 100));
}

function clampBeatBpm(v: unknown, fallback = 0): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const rounded = Math.round(v);
  if (rounded <= 0) return 0;
  return Math.max(60, Math.min(195, rounded));
}

function sanitizeScreenEffects(raw: unknown): ScreenEffectsConfig {
  const base: ScreenEffectsConfig = { ...DEFAULT_SCREEN_EFFECTS };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<ScreenEffectsConfig>;
  if (isValidEffectType(obj.type)) base.type = obj.type;
  if (isValidEffectIntensity(obj.intensity)) base.intensity = obj.intensity;
  base.speed = clampEffectNumber(obj.speed, 0.4, 2.0, base.speed);
  base.wind = clampEffectNumber(obj.wind, -1.0, 1.0, base.wind);
  base.opacity = clampEffectNumber(obj.opacity, 0.25, 1.0, base.opacity);
  if (typeof obj.reactToPlayback === 'boolean') base.reactToPlayback = obj.reactToPlayback;
  if (typeof obj.applyToSite === 'boolean') base.applyToSite = obj.applyToSite;
  if (obj.colorOverride === null) {
    base.colorOverride = null;
  } else if (isValidEffectColor(obj.colorOverride)) {
    base.colorOverride = obj.colorOverride.trim();
  }
  return base;
}

function clampGuestTimeout(sec: number): number {
  if (!Number.isFinite(sec)) return DEFAULT_GUEST_TIMEOUT_SEC;
  return Math.max(MIN_GUEST_TIMEOUT_SEC, Math.min(MAX_GUEST_TIMEOUT_SEC, Math.round(sec)));
}

function clampCrossfadeSec(sec: number): number {
  if (!Number.isFinite(sec)) return DEFAULT_CROSSFADE_SEC;
  return Math.max(MIN_CROSSFADE_SEC, Math.min(MAX_CROSSFADE_SEC, Math.round(sec)));
}

function sanitizeCustomGlobalColors(raw: unknown): CustomThemeColors {
  const result: CustomThemeColors = {};
  if (!raw || typeof raw !== 'object') return result;
  const obj = raw as Record<string, unknown>;
  for (const key of ['canvasBg', 'tileBg', 'accent', 'accentSecondary'] as const) {
    const val = obj[key];
    if (val === null) {
      result[key] = null;
    } else if (isValidHexColor(val)) {
      result[key] = val.trim();
    }
  }
  return result;
}

function sanitizeScreenLayout(raw: unknown): ScreenLayoutConfig {
  const base = makeDefaultScreenLayout();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<ScreenLayoutConfig>;
  if (isValidThemeId(obj.globalTheme)) {
    base.globalTheme = obj.globalTheme;
  }
  if (obj.slots && typeof obj.slots === 'object') {
    for (const slotId of SCREEN_SLOT_IDS) {
      const candidate = (obj.slots as Record<string, unknown>)[slotId];
      if (isValidWidgetType(candidate)) {
        base.slots[slotId] = candidate;
      }
    }
  }
  if (obj.slotThemes && typeof obj.slotThemes === 'object') {
    for (const slotId of SCREEN_SLOT_IDS) {
      const candidate = (obj.slotThemes as Record<string, unknown>)[slotId];
      if (isValidSlotThemeId(candidate)) {
        base.slotThemes[slotId] = candidate;
      }
    }
  }
  if (obj.slotCustomColors && typeof obj.slotCustomColors === 'object') {
    const nextSlotColors: Partial<Record<ScreenSlotId, string | null>> = {};
    for (const slotId of SCREEN_SLOT_IDS) {
      const candidate = (obj.slotCustomColors as Record<string, unknown>)[slotId];
      if (candidate === null) {
        nextSlotColors[slotId] = null;
      } else if (isValidHexColor(candidate)) {
        nextSlotColors[slotId] = candidate.trim();
      }
    }
    base.slotCustomColors = nextSlotColors;
  }
  if (obj.customGlobalColors && typeof obj.customGlobalColors === 'object') {
    base.customGlobalColors = sanitizeCustomGlobalColors(obj.customGlobalColors);
  }
  if (obj.widgetStyles && typeof obj.widgetStyles === 'object') {
    const ws = obj.widgetStyles as Partial<ScreenWidgetStyles>;
    if (isValidPlayerStyle(ws.player)) base.widgetStyles.player = ws.player;
    if (isValidLyricsStyle(ws.lyrics)) base.widgetStyles.lyrics = ws.lyrics;
    if (isValidQueueStyle(ws.queue)) base.widgetStyles.queue = ws.queue;
    if (isValidQrStyle(ws.qr)) base.widgetStyles.qr = ws.qr;
  }
  if (obj.windowFrames && typeof obj.windowFrames === 'object') {
    base.windowFrames = normalizeWindowFramesMap(obj.windowFrames);
  }
  if (obj.windowEffects && typeof obj.windowEffects === 'object') {
    base.windowEffects = normalizeWindowEffectsMap(obj.windowEffects);
  }
  if (obj.windowEffectColors && typeof obj.windowEffectColors === 'object') {
    const wec = obj.windowEffectColors as Partial<ScreenWindowEffectColors>;
    const colors: ScreenWindowEffectColors = { ...DEFAULT_SCREEN_WINDOW_EFFECT_COLORS };
    for (const key of ['player', 'lyrics', 'queue', 'qr'] as const) {
      const val = wec[key];
      if (val === null) {
        colors[key] = null;
      } else if (isValidEffectColor(val)) {
        colors[key] = val.trim();
      }
    }
    base.windowEffectColors = colors;
  }
  if (typeof obj.beatSync === 'boolean') {
    base.beatSync = obj.beatSync;
  }
  if (obj.beatBpm !== undefined) {
    base.beatBpm = clampBeatBpm(obj.beatBpm, 0);
  }
  if (typeof obj.adaptiveTheme === 'boolean') {
    base.adaptiveTheme = obj.adaptiveTheme;
  }
  return base;
}

function deriveDisplayFromLayout(
  layout: ScreenLayoutConfig,
  prevShowSkipVotes = true,
  prevShowReactions = true
): ScreenDisplayConfig {
  const vals = Object.values(layout.slots);
  return {
    showLyrics: vals.includes('lyrics'),
    showQueue: vals.includes('queue'),
    showQr: vals.includes('qr'),
    showSkipVotes: prevShowSkipVotes,
    showReactions: prevShowReactions,
  };
}

function syncWidgetPresenceInLayout(
  layout: ScreenLayoutConfig,
  widget: 'lyrics' | 'queue' | 'qr',
  visible: boolean
): void {
  const preferredOrder: Record<'lyrics' | 'queue' | 'qr', ScreenSlotId[]> = {
    lyrics: ['topRight', 'bottomLeft', 'bottomRight', 'main'],
    queue: ['bottomLeft', 'bottomRight', 'topRight', 'main'],
    qr: ['bottomRight', 'bottomLeft', 'topRight', 'main'],
  };

  if (!visible) {
    for (const slotId of SCREEN_SLOT_IDS) {
      if (layout.slots[slotId] === widget) {
        layout.slots[slotId] = 'none';
      }
    }
    return;
  }

  // Already present? Keep current slot placement.
  if (Object.values(layout.slots).includes(widget)) return;

  // Put into first empty preferred slot
  for (const slotId of preferredOrder[widget]) {
    if (layout.slots[slotId] === 'none') {
      layout.slots[slotId] = widget;
      return;
    }
  }
}

export class RoomStore {
  private rooms = new Map<string, StoredRoom>();
  private screenCodeIndex = new Map<string, string>(); // screenCode -> room.code
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(STORE_PATH)) return;
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as StoredRoom).code === 'string' &&
          typeof (item as StoredRoom).hostToken === 'string'
        ) {
          const rawRoom = item as Partial<StoredRoom> & { code: string; hostToken: string };
          const screenCode =
            typeof rawRoom.screenCode === 'string' && rawRoom.screenCode.length >= 4
              ? this.normalizeCode(rawRoom.screenCode)
              : this.generateUniqueCode('E');

          const loadedLayout = sanitizeScreenLayout(rawRoom.screenLayout);
          const loadedDisplay = rawRoom.screenLayout
            ? deriveDisplayFromLayout(loadedLayout)
            : {
                showLyrics: rawRoom.screenDisplay?.showLyrics ?? true,
                showQueue: rawRoom.screenDisplay?.showQueue ?? true,
                showQr: rawRoom.screenDisplay?.showQr ?? true,
              };
          if (!rawRoom.screenLayout) {
            syncWidgetPresenceInLayout(loadedLayout, 'lyrics', loadedDisplay.showLyrics);
            syncWidgetPresenceInLayout(loadedLayout, 'queue', loadedDisplay.showQueue);
            syncWidgetPresenceInLayout(loadedLayout, 'qr', loadedDisplay.showQr);
          }

          const room: StoredRoom = {
            code: this.normalizeCode(rawRoom.code),
            screenCode,
            name: typeof rawRoom.name === 'string' ? rawRoom.name : 'Главная колонка',
            hostToken: rawRoom.hostToken,
            settings: {
              moderationEnabled: rawRoom.settings?.moderationEnabled ?? true,
              allowGuestNotes: rawRoom.settings?.allowGuestNotes ?? true,
              maxPendingPerGuest:
                typeof rawRoom.settings?.maxPendingPerGuest === 'number' &&
                rawRoom.settings.maxPendingPerGuest >= 10
                  ? Math.min(60, Math.round(rawRoom.settings.maxPendingPerGuest))
                  : DEFAULT_MAX_PENDING_PER_GUEST,
              maxTracksPerGuestSession: clampMaxTracksPerGuestSession(
                rawRoom.settings?.maxTracksPerGuestSession,
                DEFAULT_MAX_TRACKS_PER_GUEST_SESSION
              ),
              guestTimeoutSec: clampGuestTimeout(
                rawRoom.settings?.guestTimeoutSec ?? DEFAULT_GUEST_TIMEOUT_SEC
              ),
              guestTimeoutFromFirstTrack: rawRoom.settings?.guestTimeoutFromFirstTrack ?? true,
              skipVotesRequired: clampSkipVotesRequired(
                rawRoom.settings?.skipVotesRequired,
                DEFAULT_SKIP_VOTES_REQUIRED
              ),
              preventDuplicates: rawRoom.settings?.preventDuplicates ?? true,
              crossfade: {
                enabled: rawRoom.settings?.crossfade?.enabled ?? DEFAULT_CROSSFADE_ENABLED,
                durationSec: clampCrossfadeSec(
                  rawRoom.settings?.crossfade?.durationSec ?? DEFAULT_CROSSFADE_SEC
                ),
              },
            },
            screenDisplay: loadedDisplay,
            screenLayout: loadedLayout,
            screenEffects: sanitizeScreenEffects(rawRoom.screenEffects),
            customLyrics: rawRoom.customLyrics ?? null,
            lyricsOffsetSec:
              typeof rawRoom.lyricsOffsetSec === 'number' && Number.isFinite(rawRoom.lyricsOffsetSec)
                ? rawRoom.lyricsOffsetSec
                : 0,
            nowPlaying: rawRoom.nowPlaying ?? null,
            queue: Array.isArray(rawRoom.queue) ? rawRoom.queue : [],
            pending: Array.isArray(rawRoom.pending) ? rawRoom.pending : [],
            history: Array.isArray(rawRoom.history) ? rawRoom.history : [],
            guestSessions: sanitizeGuestSessions(rawRoom.guestSessions),
            createdAt: typeof rawRoom.createdAt === 'number' ? rawRoom.createdAt : Date.now(),
            updatedAt: typeof rawRoom.updatedAt === 'number' ? rawRoom.updatedAt : Date.now(),
          };
          this.rooms.set(room.code, room);
          this.screenCodeIndex.set(room.screenCode, room.code);
        }
      }
    } catch {
      // Ignore corrupt or missing store file on startup
    }
  }

  private writeDiskSync(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const now = Date.now();
      for (const room of this.rooms.values()) {
        for (const [k, s] of Object.entries(room.guestSessions)) {
          if (now - s.expiresAt > GUEST_SESSION_GC_MS) {
            delete room.guestSessions[k];
          }
        }
      }
      const sorted = Array.from(this.rooms.values())
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_ROOMS);
      const tmpPath = `${STORE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(sorted, null, 2), 'utf8');
      fs.renameSync(tmpPath, STORE_PATH);
    } catch {
      // Non-fatal persistence error
    }
  }

  private schedulePersist(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.writeDiskSync();
    }, 300);
  }

  public flushPersistSync(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.writeDiskSync();
  }

  private generateUniqueCode(prefix = ''): string {
    const length = Math.max(4, 6 - prefix.length);
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = prefix;
      const bytes = crypto.randomBytes(length);
      for (let i = 0; i < length; i++) {
        code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code) && !this.screenCodeIndex.has(code)) return code;
    }
    return `${prefix}${crypto.randomBytes(4).toString('hex').toUpperCase()}`.slice(0, 8);
  }

  public normalizeCode(code: string): string {
    return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  }

  public verifyHost(code: string, candidateToken: string | undefined): boolean {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room || !candidateToken || typeof candidateToken !== 'string') return false;
    const expectedBuf = Buffer.from(room.hostToken, 'utf8');
    const actualBuf = Buffer.from(candidateToken, 'utf8');
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }

  public verifyScreenCode(code: string, candidateScreenCode: string | undefined): boolean {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room || !candidateScreenCode || typeof candidateScreenCode !== 'string') return false;
    const normalized = this.normalizeCode(candidateScreenCode);
    const expectedBuf = Buffer.from(room.screenCode, 'utf8');
    const actualBuf = Buffer.from(normalized, 'utf8');
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }

  public resolveJoinCode(rawCode: string): { role: 'guest' | 'screen'; roomCode: string; screenCode?: string } | null {
    const normalized = this.normalizeCode(rawCode);
    if (!normalized) return null;

    if (this.rooms.has(normalized)) {
      return { role: 'guest', roomCode: normalized };
    }

    const mappedRoomCode = this.screenCodeIndex.get(normalized);
    if (mappedRoomCode && this.rooms.has(mappedRoomCode)) {
      const room = this.rooms.get(mappedRoomCode)!;
      if (this.verifyScreenCode(mappedRoomCode, normalized)) {
        return { role: 'screen', roomCode: mappedRoomCode, screenCode: room.screenCode };
      }
    }

    return null;
  }

  public hasRoom(code: string): boolean {
    return this.rooms.has(this.normalizeCode(code));
  }

  public getGuestTimeoutMs(code: string): number {
    const room = this.rooms.get(this.normalizeCode(code));
    const sec = room?.settings.guestTimeoutSec ?? DEFAULT_GUEST_TIMEOUT_SEC;
    return clampGuestTimeout(sec) * 1000;
  }

  public toPublicState(
    code: string,
    presence: { connectedGuests: number; hostOnline: boolean; screenOnline: boolean },
    includeScreenCode = false
  ): PublicRoomState | null {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) return null;
    const base: PublicRoomState = {
      code: room.code,
      name: room.name,
      settings: {
        ...room.settings,
        crossfade: { ...room.settings.crossfade },
      },
      screenDisplay: { ...room.screenDisplay },
      screenLayout: {
        globalTheme: room.screenLayout.globalTheme,
        slots: { ...room.screenLayout.slots },
        slotThemes: { ...room.screenLayout.slotThemes },
        slotCustomColors: { ...(room.screenLayout.slotCustomColors ?? {}) },
        customGlobalColors: { ...(room.screenLayout.customGlobalColors ?? {}) },
        widgetStyles: { ...room.screenLayout.widgetStyles },
        windowFrames: normalizeWindowFramesMap(room.screenLayout.windowFrames),
        windowEffects: normalizeWindowEffectsMap(room.screenLayout.windowEffects),
        windowEffectColors: {
          ...DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
          ...(room.screenLayout.windowEffectColors ?? {}),
        },
        beatSync: room.screenLayout.beatSync ?? true,
        beatBpm: room.screenLayout.beatBpm ?? 0,
        adaptiveTheme: room.screenLayout.adaptiveTheme ?? false,
      },
      screenEffects: { ...room.screenEffects },
      customLyrics: room.customLyrics,
      lyricsOffsetSec: room.lyricsOffsetSec,
      nowPlaying: room.nowPlaying,
      skipVote: this.computeSkipVoteState(room),
      queue: room.queue,
      pending: room.pending,
      history: room.history,
      connectedGuests: presence.connectedGuests,
      hostOnline: presence.hostOnline,
      screenOnline: presence.screenOnline,
      createdAt: room.createdAt,
    };
    if (includeScreenCode) {
      base.screenCode = room.screenCode;
    }
    return base;
  }

  public createRoom(customName?: string): { code: string; screenCode: string; hostToken: string } {
    const code = this.generateUniqueCode();
    const screenCode = this.generateUniqueCode('TV');
    const hostToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const safeName =
      typeof customName === 'string' && customName.trim().length > 0
        ? customName.trim().slice(0, 60)
        : 'Главная колонка';

    const room: StoredRoom = {
      code,
      screenCode,
      name: safeName,
      hostToken,
      settings: {
        moderationEnabled: true,
        allowGuestNotes: true,
        maxPendingPerGuest: DEFAULT_MAX_PENDING_PER_GUEST,
        maxTracksPerGuestSession: DEFAULT_MAX_TRACKS_PER_GUEST_SESSION,
        guestTimeoutSec: DEFAULT_GUEST_TIMEOUT_SEC,
        guestTimeoutFromFirstTrack: true,
        skipVotesRequired: DEFAULT_SKIP_VOTES_REQUIRED,
        preventDuplicates: true,
        crossfade: {
          enabled: DEFAULT_CROSSFADE_ENABLED,
          durationSec: DEFAULT_CROSSFADE_SEC,
        },
      },
      screenDisplay: { ...DEFAULT_SCREEN_DISPLAY },
      screenLayout: makeDefaultScreenLayout(),
      screenEffects: { ...DEFAULT_SCREEN_EFFECTS },
      customLyrics: null,
      lyricsOffsetSec: 0,
      nowPlaying: null,
      queue: [],
      pending: [],
      history: [],
      guestSessions: {},
      createdAt: now,
      updatedAt: now,
    };

    this.rooms.set(code, room);
    this.screenCodeIndex.set(screenCode, code);
    this.schedulePersist();
    return { code, screenCode, hostToken };
  }

  private formatGuestSessionInfo(
    room: StoredRoom,
    session: StoredGuestSession,
    now = Date.now()
  ): GuestSessionInfo {
    const timerStarted = session.expiresAt > 0;
    const expired = timerStarted && session.expiresAt <= now;
    const maxTracks = room.settings.maxTracksPerGuestSession;
    const remainingTracks =
      maxTracks > 0 ? Math.max(0, maxTracks - session.tracksSubmitted) : null;
    return {
      startedAt: session.startedAt,
      expiresAt: session.expiresAt,
      timeoutSec: room.settings.guestTimeoutSec,
      tracksSubmitted: session.tracksSubmitted,
      maxTracks,
      remainingTracks: expired ? 0 : remainingTracks,
      expired,
      timerStarted,
    };
  }

  /**
   * Server-authoritative guest session lookup/creation.
   * Never resets expiresAt or tracksSubmitted while a session is still active (anti-refresh bypass).
   * Renews only when the previous session has genuinely expired and renewIfExpired is true.
   */
  public getOrCreateGuestSession(
    code: string,
    guestKey: string,
    options: { renewIfExpired?: boolean; allowCreate?: boolean } = {}
  ): GuestSessionInfo | null {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) return null;
    const safeKey = guestKey.trim().slice(0, 96);
    if (!safeKey) return null;

    const now = Date.now();
    const timeoutMs = room.settings.guestTimeoutSec * 1000;
    const deferUntilFirstTrack = room.settings.guestTimeoutFromFirstTrack !== false;
    const existing = room.guestSessions[safeKey];

    if (existing) {
      const stillActive = existing.expiresAt === 0 || existing.expiresAt > now;
      if (stillActive) {
        return this.formatGuestSessionInfo(room, existing, now);
      }
      if (options.renewIfExpired) {
        const fresh: StoredGuestSession = {
          startedAt: now,
          expiresAt: deferUntilFirstTrack ? 0 : now + timeoutMs,
          tracksSubmitted: 0,
        };
        room.guestSessions[safeKey] = fresh;
        room.updatedAt = now;
        this.schedulePersist();
        return this.formatGuestSessionInfo(room, fresh, now);
      }
      return this.formatGuestSessionInfo(room, existing, now);
    }

    if (options.allowCreate === false) return null;

    // Enforce bounded map size per room
    const keys = Object.keys(room.guestSessions);
    if (keys.length >= MAX_STORED_GUEST_SESSIONS_PER_ROOM) {
      keys
        .sort((a, b) => room.guestSessions[a].expiresAt - room.guestSessions[b].expiresAt)
        .slice(0, Math.max(1, keys.length - MAX_STORED_GUEST_SESSIONS_PER_ROOM + 20))
        .forEach((oldKey) => {
          delete room.guestSessions[oldKey];
        });
    }

    const created: StoredGuestSession = {
      startedAt: now,
      expiresAt: deferUntilFirstTrack ? 0 : now + timeoutMs,
      tracksSubmitted: 0,
    };
    room.guestSessions[safeKey] = created;
    this.schedulePersist();
    return this.formatGuestSessionInfo(room, created, now);
  }

  public resetGuestSessions(code: string): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');
    const now = Date.now();
    for (const [k, session] of Object.entries(room.guestSessions)) {
      if (session.expiresAt === 0 || session.expiresAt > now) {
        session.tracksSubmitted = 0;
      } else {
        delete room.guestSessions[k];
      }
    }
    room.updatedAt = now;
    this.schedulePersist();
  }

  public submitTrack(params: {
    code: string;
    meta: ResolvedTrackMeta;
    customTitle?: string;
    customArtist?: string;
    submittedBy: string;
    guestClientId: string;
    guestSessionKey?: string;
    note: string;
    isHostDirect: boolean;
  }): { track: TrackItem; requiresModeration: boolean; guestSession?: GuestSessionInfo } {
    const room = this.rooms.get(this.normalizeCode(params.code));
    if (!room) {
      throw new Error('Комната не найдена.');
    }

    const sessionKey = (params.guestSessionKey || params.guestClientId).trim().slice(0, 96);
    if (!params.isHostDirect) {
      const session = this.getOrCreateGuestSession(room.code, sessionKey, { allowCreate: true });
      if (session?.expired) {
        throw new Error(
          'Время вашей сессии истекло. Нажмите «Подключиться снова», чтобы начать новую сессию.'
        );
      }
      if (session && session.maxTracks > 0 && session.tracksSubmitted >= session.maxTracks) {
        throw new Error(
          `Лимит треков за сессию исчерпан (${session.tracksSubmitted} из ${session.maxTracks}). Дождитесь новой сессии или попросите модератора увеличить лимит.`
        );
      }
    }

    const requiresModeration = !params.isHostDirect && room.settings.moderationEnabled;

    if (requiresModeration) {
      if (room.pending.length >= MAX_PENDING_SIZE) {
        throw new Error('Список модерации переполнен. Подождите немного.');
      }
      const effectivePendingCap = Math.max(
        room.settings.maxPendingPerGuest,
        room.settings.maxTracksPerGuestSession || 0
      );
      const guestPendingCount = room.pending.filter(
        (t) => t.guestClientId === params.guestClientId
      ).length;
      if (guestPendingCount >= effectivePendingCap) {
        throw new Error(
          `У вас уже ${effectivePendingCap} заявок на проверке. Дождитесь решения модератора.`
        );
      }
    } else if (room.queue.length >= MAX_QUEUE_SIZE) {
      throw new Error('Очередь переполнена.');
    }

    const now = Date.now();
    const title =
      params.customTitle && params.customTitle.trim().length > 0
        ? params.customTitle.trim().slice(0, 160)
        : params.meta.title;
    const artist =
      params.customArtist && params.customArtist.trim().length > 0
        ? params.customArtist.trim().slice(0, 100)
        : params.meta.artist;

    // Duplicate track protection for guests (active playing, queue, and pending)
    if (!params.isHostDirect && room.settings.preventDuplicates !== false) {
      const norm = (s: string) => s.toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '').trim();
      const targetVideoId = params.meta.videoId?.trim() || null;
      const targetKey = `${norm(title)}|${norm(artist)}`;
      const targetUrl = params.meta.url.trim().toLowerCase();
      const existingPool: TrackItem[] = [
        ...(room.nowPlaying ? [room.nowPlaying] : []),
        ...room.queue,
        ...room.pending,
      ];
      const dup = existingPool.find((t) => {
        if (targetVideoId && t.videoId && t.videoId === targetVideoId) return true;
        if (targetUrl && t.url && t.url.trim().toLowerCase() === targetUrl) return true;
        const tKey = `${norm(t.title)}|${norm(t.artist)}`;
        return targetKey.length > 4 && tKey === targetKey;
      });
      if (dup) {
        throw new Error('Этот трек уже играет или уже стоит в очереди.');
      }
    }

    const track: TrackItem = {
      ...params.meta,
      id: `trk_${crypto.randomBytes(6).toString('hex')}`,
      roomCode: room.code,
      title,
      artist,
      submittedBy:
        params.submittedBy.trim().slice(0, 40) || (params.isHostDirect ? 'Модератор' : 'Гость'),
      guestClientId: params.guestClientId.slice(0, 64),
      note: room.settings.allowGuestNotes ? params.note.trim().slice(0, 140) : '',
      status: requiresModeration ? 'pending' : 'queued',
      createdAt: now,
    };

    if (requiresModeration) {
      room.pending.push(track);
    } else {
      track.approvedAt = now;
      if (!room.nowPlaying) {
        track.status = 'playing';
        track.playedAt = now;
        room.nowPlaying = track;
        room.lyricsOffsetSec = 0;
      } else {
        track.status = 'queued';
        room.queue.push(track);
      }
    }

    let guestSession: GuestSessionInfo | undefined;
    if (!params.isHostDirect) {
      const storedSession = room.guestSessions[sessionKey];
      if (storedSession) {
        storedSession.tracksSubmitted += 1;
        // Start the countdown on the guest's very first submitted track
        if (storedSession.expiresAt === 0) {
          storedSession.startedAt = now;
          storedSession.expiresAt = now + room.settings.guestTimeoutSec * 1000;
        }
        guestSession = this.formatGuestSessionInfo(room, storedSession, now);
      }
    }

    room.updatedAt = now;
    this.schedulePersist();
    return { track, requiresModeration, guestSession };
  }

  public approveTrack(code: string, trackId: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const idx = room.pending.findIndex((t) => t.id === trackId);
    if (idx === -1) throw new Error('Заявка уже обработана или не найдена.');

    const [track] = room.pending.splice(idx, 1);
    const now = Date.now();
    track.approvedAt = now;

    if (!room.nowPlaying) {
      track.status = 'playing';
      track.playedAt = now;
      room.nowPlaying = track;
      room.lyricsOffsetSec = 0;
    } else {
      track.status = 'queued';
      room.queue.push(track);
    }

    room.updatedAt = now;
    this.schedulePersist();
    return track;
  }

  public rejectTrack(code: string, trackId: string, reason?: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    let track: TrackItem | null = null;
    const pIdx = room.pending.findIndex((t) => t.id === trackId);
    if (pIdx !== -1) {
      [track] = room.pending.splice(pIdx, 1);
    } else {
      const qIdx = room.queue.findIndex((t) => t.id === trackId);
      if (qIdx !== -1) {
        [track] = room.queue.splice(qIdx, 1);
      } else if (room.nowPlaying?.id === trackId) {
        track = room.nowPlaying;
        room.nowPlaying = null;
        if (room.queue.length > 0) {
          const next = room.queue.shift()!;
          next.status = 'playing';
          next.playedAt = Date.now();
          room.nowPlaying = next;
        }
        if (
          room.customLyrics &&
          room.customLyrics.trackId &&
          room.customLyrics.trackId !== room.nowPlaying?.id
        ) {
          room.customLyrics = null;
        }
        room.lyricsOffsetSec = 0;
      }
    }

    if (!track) throw new Error('Заявка уже обработана или не найдена.');

    const now = Date.now();
    track.status = 'rejected';
    track.rejectedAt = now;
    const cleanedReason =
      typeof reason === 'string'
        ? reason.replace(/\s+/g, ' ').trim().slice(0, 240)
        : '';
    if (cleanedReason) {
      track.rejectReason = cleanedReason;
    } else {
      delete track.rejectReason;
    }

    this.pushHistory(room, track);
    room.updatedAt = now;
    this.schedulePersist();
    return track;
  }

  public updateRejectReason(code: string, trackId: string, reason: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const track = room.history.find((t) => t.id === trackId && t.status === 'rejected');
    if (!track) throw new Error('Отклонённый трек не найден в истории.');

    const cleanedReason = reason.replace(/\s+/g, ' ').trim().slice(0, 240);
    if (cleanedReason) {
      track.rejectReason = cleanedReason;
    } else {
      delete track.rejectReason;
    }
    track.rejectedAt = Date.now();
    room.updatedAt = Date.now();
    this.schedulePersist();
    return track;
  }

  public advanceTrack(code: string, expectedCurrentId?: string): TrackItem | null {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    if (expectedCurrentId && room.nowPlaying && room.nowPlaying.id !== expectedCurrentId) {
      return room.nowPlaying;
    }

    if (room.nowPlaying) {
      const finished: TrackItem = {
        ...room.nowPlaying,
        status: 'played',
      };
      this.pushHistory(room, finished);
      room.nowPlaying = null;
    }

    if (room.queue.length > 0) {
      const next = room.queue.shift()!;
      next.status = 'playing';
      next.playedAt = Date.now();
      room.nowPlaying = next;
    }

    // Clear track-bound custom lyrics and offset when advancing tracks
    if (room.customLyrics && room.customLyrics.trackId && room.customLyrics.trackId !== room.nowPlaying?.id) {
      room.customLyrics = null;
    }
    room.lyricsOffsetSec = 0;

    room.updatedAt = Date.now();
    this.schedulePersist();
    return room.nowPlaying;
  }

  public previousTrack(code: string): TrackItem | null {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const prevIdx = room.history.findIndex((t) => t.status === 'played');
    if (prevIdx === -1) return room.nowPlaying;

    const [prevTrack] = room.history.splice(prevIdx, 1);
    if (room.nowPlaying) {
      room.queue.unshift({
        ...room.nowPlaying,
        status: 'queued',
      });
    }

    prevTrack.status = 'playing';
    prevTrack.playedAt = Date.now();
    room.nowPlaying = prevTrack;
    room.lyricsOffsetSec = 0;
    room.updatedAt = Date.now();
    this.schedulePersist();
    return room.nowPlaying;
  }

  public playNow(code: string, trackId: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    let found: TrackItem | null = null;
    const qIdx = room.queue.findIndex((t) => t.id === trackId);
    if (qIdx !== -1) {
      found = room.queue.splice(qIdx, 1)[0];
    } else {
      const pIdx = room.pending.findIndex((t) => t.id === trackId);
      if (pIdx !== -1) {
        found = room.pending.splice(pIdx, 1)[0];
        found.approvedAt = Date.now();
      }
    }

    if (!found) {
      throw new Error('Трек не найден в очереди.');
    }

    if (room.nowPlaying) {
      this.pushHistory(room, { ...room.nowPlaying, status: 'played' });
    }

    found.status = 'playing';
    found.playedAt = Date.now();
    room.nowPlaying = found;
    room.lyricsOffsetSec = 0;
    room.updatedAt = Date.now();
    this.schedulePersist();
    return found;
  }

  public moveQueuedTrack(code: string, trackId: string, direction: 'up' | 'down'): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const idx = room.queue.findIndex((t) => t.id === trackId);
    if (idx === -1) return;

    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= room.queue.length) return;

    const [item] = room.queue.splice(idx, 1);
    room.queue.splice(targetIdx, 0, item);
    room.updatedAt = Date.now();
    this.schedulePersist();
  }

  public removeTrack(code: string, trackId: string): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    if (room.nowPlaying?.id === trackId) {
      this.advanceTrack(code, trackId);
      return;
    }

    const qIdx = room.queue.findIndex((t) => t.id === trackId);
    if (qIdx !== -1) {
      room.queue.splice(qIdx, 1);
      room.updatedAt = Date.now();
      this.schedulePersist();
      return;
    }

    const pIdx = room.pending.findIndex((t) => t.id === trackId);
    if (pIdx !== -1) {
      room.pending.splice(pIdx, 1);
      room.updatedAt = Date.now();
      this.schedulePersist();
    }
  }

  public requeueFromHistory(code: string, trackId: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const original = room.history.find((t) => t.id === trackId);
    if (!original) throw new Error('Трек не найден в истории.');

    const now = Date.now();
    const cloned: TrackItem = {
      ...original,
      id: `trk_${crypto.randomBytes(6).toString('hex')}`,
      status: room.nowPlaying ? 'queued' : 'playing',
      rejectReason: undefined,
      rejectedAt: undefined,
      approvedAt: now,
      createdAt: now,
      playedAt: room.nowPlaying ? undefined : now,
    };

    if (!room.nowPlaying) {
      room.nowPlaying = cloned;
      room.lyricsOffsetSec = 0;
    } else {
      room.queue.push(cloned);
    }

    room.updatedAt = now;
    this.schedulePersist();
    return cloned;
  }

  public clearQueue(code: string): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');
    room.queue = [];
    room.updatedAt = Date.now();
    this.schedulePersist();
  }

  public updateSettings(
    code: string,
    patch: {
      name?: string;
      moderationEnabled?: boolean;
      allowGuestNotes?: boolean;
      guestTimeoutSec?: number;
      guestTimeoutFromFirstTrack?: boolean;
      maxTracksPerGuestSession?: number;
      skipVotesRequired?: number;
      preventDuplicates?: boolean;
      crossfade?: Partial<CrossfadeSettings>;
      screenDisplay?: Partial<ScreenDisplayConfig>;
      screenLayout?: {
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
      };
      screenEffects?: Partial<ScreenEffectsConfig>;
      lyricsOffsetSec?: number;
    }
  ): { guestTimeoutChanged: boolean; guestLimitsChanged: boolean } {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    let guestTimeoutChanged = false;
    let guestLimitsChanged = false;

    if (typeof patch.name === 'string' && patch.name.trim().length > 0) {
      room.name = patch.name.trim().slice(0, 60);
    }
    if (typeof patch.moderationEnabled === 'boolean') {
      room.settings.moderationEnabled = patch.moderationEnabled;
    }
    if (typeof patch.allowGuestNotes === 'boolean') {
      room.settings.allowGuestNotes = patch.allowGuestNotes;
    }
    if (typeof patch.guestTimeoutSec === 'number' && Number.isFinite(patch.guestTimeoutSec)) {
      const nextTimeout = clampGuestTimeout(patch.guestTimeoutSec);
      if (nextTimeout !== room.settings.guestTimeoutSec) {
        room.settings.guestTimeoutSec = nextTimeout;
        const now = Date.now();
        for (const session of Object.values(room.guestSessions)) {
          if (session.expiresAt > now) {
            session.expiresAt = Math.max(now + 1500, session.startedAt + nextTimeout * 1000);
          }
        }
        guestTimeoutChanged = true;
      }
    }
    if (typeof patch.guestTimeoutFromFirstTrack === 'boolean') {
      const prev = room.settings.guestTimeoutFromFirstTrack !== false;
      if (patch.guestTimeoutFromFirstTrack !== prev) {
        room.settings.guestTimeoutFromFirstTrack = patch.guestTimeoutFromFirstTrack;
        const now = Date.now();
        const timeoutMs = room.settings.guestTimeoutSec * 1000;
        for (const session of Object.values(room.guestSessions)) {
          if (!patch.guestTimeoutFromFirstTrack && session.expiresAt === 0) {
            session.startedAt = now;
            session.expiresAt = now + timeoutMs;
          } else if (patch.guestTimeoutFromFirstTrack && session.tracksSubmitted === 0) {
            session.expiresAt = 0;
          }
        }
        guestTimeoutChanged = true;
      }
    }
    if (
      typeof patch.maxTracksPerGuestSession === 'number' &&
      Number.isFinite(patch.maxTracksPerGuestSession)
    ) {
      const nextLimit = clampMaxTracksPerGuestSession(
        patch.maxTracksPerGuestSession,
        room.settings.maxTracksPerGuestSession
      );
      if (nextLimit !== room.settings.maxTracksPerGuestSession) {
        room.settings.maxTracksPerGuestSession = nextLimit;
        guestLimitsChanged = true;
      }
    }
    if (
      typeof patch.skipVotesRequired === 'number' &&
      Number.isFinite(patch.skipVotesRequired)
    ) {
      room.settings.skipVotesRequired = clampSkipVotesRequired(
        patch.skipVotesRequired,
        room.settings.skipVotesRequired
      );
      const currentSkip = this.computeSkipVoteState(room);
      if (
        room.nowPlaying &&
        room.settings.skipVotesRequired > 0 &&
        !currentSkip.triggeredAt &&
        currentSkip.votes >= room.settings.skipVotesRequired
      ) {
        room.skipVotes = {
          trackId: room.nowPlaying.id,
          voterIds: [...currentSkip.voterIds],
          triggeredAt: Date.now(),
        };
      }
    }
    if (typeof patch.preventDuplicates === 'boolean') {
      room.settings.preventDuplicates = patch.preventDuplicates;
    }
    if (patch.crossfade && typeof patch.crossfade === 'object') {
      if (typeof patch.crossfade.enabled === 'boolean') {
        room.settings.crossfade.enabled = patch.crossfade.enabled;
      }
      if (
        typeof patch.crossfade.durationSec === 'number' &&
        Number.isFinite(patch.crossfade.durationSec)
      ) {
        room.settings.crossfade.durationSec = clampCrossfadeSec(patch.crossfade.durationSec);
      }
    }
    if (patch.screenDisplay && typeof patch.screenDisplay === 'object') {
      if (typeof patch.screenDisplay.showLyrics === 'boolean') {
        room.screenDisplay.showLyrics = patch.screenDisplay.showLyrics;
        syncWidgetPresenceInLayout(room.screenLayout, 'lyrics', patch.screenDisplay.showLyrics);
      }
      if (typeof patch.screenDisplay.showQueue === 'boolean') {
        room.screenDisplay.showQueue = patch.screenDisplay.showQueue;
        syncWidgetPresenceInLayout(room.screenLayout, 'queue', patch.screenDisplay.showQueue);
      }
      if (typeof patch.screenDisplay.showQr === 'boolean') {
        room.screenDisplay.showQr = patch.screenDisplay.showQr;
        syncWidgetPresenceInLayout(room.screenLayout, 'qr', patch.screenDisplay.showQr);
      }
      if (typeof patch.screenDisplay.showSkipVotes === 'boolean') {
        room.screenDisplay.showSkipVotes = patch.screenDisplay.showSkipVotes;
      }
      if (typeof patch.screenDisplay.showReactions === 'boolean') {
        room.screenDisplay.showReactions = patch.screenDisplay.showReactions;
      }
    }
    if (patch.screenLayout && typeof patch.screenLayout === 'object') {
      if (isValidThemeId(patch.screenLayout.globalTheme)) {
        room.screenLayout.globalTheme = patch.screenLayout.globalTheme;
      }
      if (patch.screenLayout.slots && typeof patch.screenLayout.slots === 'object') {
        for (const slotId of SCREEN_SLOT_IDS) {
          const widget = patch.screenLayout.slots[slotId];
          if (isValidWidgetType(widget)) {
            room.screenLayout.slots[slotId] = widget;
          }
        }
        room.screenDisplay = deriveDisplayFromLayout(
          room.screenLayout,
          room.screenDisplay.showSkipVotes ?? true,
          room.screenDisplay.showReactions ?? true
        );
      }
      if (patch.screenLayout.slotThemes && typeof patch.screenLayout.slotThemes === 'object') {
        for (const slotId of SCREEN_SLOT_IDS) {
          const themeId = patch.screenLayout.slotThemes[slotId];
          if (isValidSlotThemeId(themeId)) {
            room.screenLayout.slotThemes[slotId] = themeId;
          }
        }
      }
      if (patch.screenLayout.slotCustomColors && typeof patch.screenLayout.slotCustomColors === 'object') {
        if (!room.screenLayout.slotCustomColors) {
          room.screenLayout.slotCustomColors = {};
        }
        for (const slotId of SCREEN_SLOT_IDS) {
          const val = patch.screenLayout.slotCustomColors[slotId];
          if (val === null) {
            room.screenLayout.slotCustomColors[slotId] = null;
          } else if (isValidHexColor(val)) {
            room.screenLayout.slotCustomColors[slotId] = val.trim();
          }
        }
      }
      if (patch.screenLayout.customGlobalColors && typeof patch.screenLayout.customGlobalColors === 'object') {
        if (!room.screenLayout.customGlobalColors) {
          room.screenLayout.customGlobalColors = {};
        }
        for (const key of ['canvasBg', 'tileBg', 'accent', 'accentSecondary'] as const) {
          const val = patch.screenLayout.customGlobalColors[key];
          if (val === null) {
            room.screenLayout.customGlobalColors[key] = null;
          } else if (isValidHexColor(val)) {
            room.screenLayout.customGlobalColors[key] = val.trim();
          }
        }
      }
      if (patch.screenLayout.widgetStyles && typeof patch.screenLayout.widgetStyles === 'object') {
        const ws = patch.screenLayout.widgetStyles;
        if (isValidPlayerStyle(ws.player)) room.screenLayout.widgetStyles.player = ws.player;
        if (isValidLyricsStyle(ws.lyrics)) room.screenLayout.widgetStyles.lyrics = ws.lyrics;
        if (isValidQueueStyle(ws.queue)) room.screenLayout.widgetStyles.queue = ws.queue;
        if (isValidQrStyle(ws.qr)) room.screenLayout.widgetStyles.qr = ws.qr;
      }
      if (patch.screenLayout.windowFrames && typeof patch.screenLayout.windowFrames === 'object') {
        const wf = patch.screenLayout.windowFrames;
        room.screenLayout.windowFrames = normalizeWindowFramesMap(room.screenLayout.windowFrames);
        if (isValidWindowFrameStyle(wf.player)) room.screenLayout.windowFrames.player = wf.player;
        if (isValidWindowFrameStyle(wf.lyrics)) room.screenLayout.windowFrames.lyrics = wf.lyrics;
        if (isValidWindowFrameStyle(wf.queue)) room.screenLayout.windowFrames.queue = wf.queue;
        if (isValidWindowFrameStyle(wf.qr)) room.screenLayout.windowFrames.qr = wf.qr;
      }
      if (patch.screenLayout.windowEffects && typeof patch.screenLayout.windowEffects === 'object') {
        const we = patch.screenLayout.windowEffects as Record<string, unknown>;
        room.screenLayout.windowEffects = normalizeWindowEffectsMap(room.screenLayout.windowEffects);
        if ('player' in we) room.screenLayout.windowEffects.player = normalizeWindowEffectList(we.player);
        if ('lyrics' in we) room.screenLayout.windowEffects.lyrics = normalizeWindowEffectList(we.lyrics);
        if ('queue' in we) room.screenLayout.windowEffects.queue = normalizeWindowEffectList(we.queue);
        if ('qr' in we) room.screenLayout.windowEffects.qr = normalizeWindowEffectList(we.qr);
      }
      if (patch.screenLayout.windowEffectColors && typeof patch.screenLayout.windowEffectColors === 'object') {
        if (!room.screenLayout.windowEffectColors) {
          room.screenLayout.windowEffectColors = { ...DEFAULT_SCREEN_WINDOW_EFFECT_COLORS };
        }
        for (const key of ['player', 'lyrics', 'queue', 'qr'] as const) {
          const val = patch.screenLayout.windowEffectColors[key];
          if (val === null) {
            room.screenLayout.windowEffectColors[key] = null;
          } else if (isValidEffectColor(val)) {
            room.screenLayout.windowEffectColors[key] = val.trim();
          }
        }
      }
      if (typeof patch.screenLayout.beatSync === 'boolean') {
        room.screenLayout.beatSync = patch.screenLayout.beatSync;
      }
      if (patch.screenLayout.beatBpm !== undefined) {
        room.screenLayout.beatBpm = clampBeatBpm(
          patch.screenLayout.beatBpm,
          room.screenLayout.beatBpm ?? 0
        );
      }
      if (typeof patch.screenLayout.adaptiveTheme === 'boolean') {
        room.screenLayout.adaptiveTheme = patch.screenLayout.adaptiveTheme;
      }
    }
    if (patch.screenEffects && typeof patch.screenEffects === 'object') {
      if (isValidEffectType(patch.screenEffects.type)) {
        room.screenEffects.type = patch.screenEffects.type;
      }
      if (isValidEffectIntensity(patch.screenEffects.intensity)) {
        room.screenEffects.intensity = patch.screenEffects.intensity;
      }
      if (patch.screenEffects.speed !== undefined) {
        room.screenEffects.speed = clampEffectNumber(
          patch.screenEffects.speed,
          0.4,
          2.0,
          room.screenEffects.speed
        );
      }
      if (patch.screenEffects.wind !== undefined) {
        room.screenEffects.wind = clampEffectNumber(
          patch.screenEffects.wind,
          -1.0,
          1.0,
          room.screenEffects.wind
        );
      }
      if (patch.screenEffects.opacity !== undefined) {
        room.screenEffects.opacity = clampEffectNumber(
          patch.screenEffects.opacity,
          0.25,
          1.0,
          room.screenEffects.opacity
        );
      }
      if (typeof patch.screenEffects.reactToPlayback === 'boolean') {
        room.screenEffects.reactToPlayback = patch.screenEffects.reactToPlayback;
      }
      if (typeof patch.screenEffects.applyToSite === 'boolean') {
        room.screenEffects.applyToSite = patch.screenEffects.applyToSite;
      }
      if (patch.screenEffects.colorOverride === null) {
        room.screenEffects.colorOverride = null;
      } else if (isValidEffectColor(patch.screenEffects.colorOverride)) {
        room.screenEffects.colorOverride = patch.screenEffects.colorOverride.trim();
      }
    }
    if (typeof patch.lyricsOffsetSec === 'number' && Number.isFinite(patch.lyricsOffsetSec)) {
      room.lyricsOffsetSec = Math.max(-30, Math.min(30, Math.round(patch.lyricsOffsetSec * 10) / 10));
    }

    room.updatedAt = Date.now();
    this.schedulePersist();
    return { guestTimeoutChanged, guestLimitsChanged };
  }

  public setCustomLyrics(
    code: string,
    payload: {
      rawText: string | null;
      title?: string;
      bindToCurrentTrack?: boolean;
    }
  ): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    if (payload.rawText === null || payload.rawText.trim().length === 0) {
      room.customLyrics = null;
      room.updatedAt = Date.now();
      this.schedulePersist();
      return;
    }

    const safeRaw = payload.rawText.slice(0, 16_000);
    const timeRe = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    const syncedLines: LyricLine[] = [];
    const plainLines: string[] = [];

    for (const rawLine of safeRaw.split(/\r?\n/).slice(0, 400)) {
      const timestamps: number[] = [];
      let match: RegExpExecArray | null;
      timeRe.lastIndex = 0;
      while ((match = timeRe.exec(rawLine)) !== null) {
        const mins = Number(match[1]);
        const secs = Number(match[2]);
        const fracRaw = match[3] ?? '0';
        const frac =
          fracRaw.length === 1
            ? Number(fracRaw) / 10
            : fracRaw.length === 2
              ? Number(fracRaw) / 100
              : Number(fracRaw.slice(0, 3)) / 1000;
        if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(frac)) {
          timestamps.push(Math.round((mins * 60 + secs + frac) * 100) / 100);
        }
      }

      const text = rawLine.replace(timeRe, '').trim().slice(0, 220);
      if (timestamps.length > 0 && text) {
        for (const t of timestamps) {
          syncedLines.push({ time: t, text });
        }
      } else if (text) {
        plainLines.push(text);
      } else if (plainLines.length > 0 && plainLines[plainLines.length - 1] !== '') {
        plainLines.push('');
      }
    }

    syncedLines.sort((a, b) => a.time - b.time);
    const isSynced = syncedLines.length >= 2;

    room.customLyrics = {
      trackId: payload.bindToCurrentTrack === false ? null : (room.nowPlaying?.id ?? null),
      title:
        typeof payload.title === 'string' && payload.title.trim()
          ? payload.title.trim().slice(0, 140)
          : room.nowPlaying?.title || 'Текст от модератора',
      synced: isSynced,
      lines: isSynced ? syncedLines : [],
      plainLines: isSynced ? [] : plainLines,
      updatedAt: Date.now(),
    };
    room.screenDisplay.showLyrics = true;
    syncWidgetPresenceInLayout(room.screenLayout, 'lyrics', true);
    room.updatedAt = Date.now();
    this.schedulePersist();
  }

  private computeSkipVoteState(room: StoredRoom): SkipVoteState {
    const required = clampSkipVotesRequired(
      room.settings.skipVotesRequired,
      DEFAULT_SKIP_VOTES_REQUIRED
    );
    const activeTrackId = room.nowPlaying?.id ?? null;
    if (!activeTrackId || !room.skipVotes || room.skipVotes.trackId !== activeTrackId) {
      return {
        trackId: activeTrackId,
        votes: 0,
        required,
        voterIds: [],
        triggeredAt: null,
      };
    }
    return {
      trackId: activeTrackId,
      votes: room.skipVotes.voterIds.length,
      required,
      voterIds: [...room.skipVotes.voterIds],
      triggeredAt: room.skipVotes.triggeredAt,
    };
  }

  public voteToSkip(
    code: string,
    voterKey: string
  ): { skipVote: SkipVoteState; voted: boolean; triggeredNow: boolean } {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');
    if (!room.nowPlaying) throw new Error('Сейчас ничего не играет.');
    const required = clampSkipVotesRequired(
      room.settings.skipVotesRequired,
      DEFAULT_SKIP_VOTES_REQUIRED
    );
    if (required <= 0) {
      throw new Error('Голосование за пропуск отключено модератором.');
    }

    const trackId = room.nowPlaying.id;
    if (!room.skipVotes || room.skipVotes.trackId !== trackId) {
      room.skipVotes = { trackId, voterIds: [], triggeredAt: null };
    }

    // If skip already triggered for this track, keep it triggered
    if (room.skipVotes.triggeredAt) {
      return {
        skipVote: this.computeSkipVoteState(room),
        voted: room.skipVotes.voterIds.includes(voterKey),
        triggeredNow: false,
      };
    }

    const idx = room.skipVotes.voterIds.indexOf(voterKey);
    let voted: boolean;
    if (idx >= 0) {
      room.skipVotes.voterIds.splice(idx, 1);
      voted = false;
    } else {
      room.skipVotes.voterIds.push(voterKey);
      voted = true;
    }

    let triggeredNow = false;
    if (room.skipVotes.voterIds.length >= required) {
      room.skipVotes.triggeredAt = Date.now();
      triggeredNow = true;
    }

    room.updatedAt = Date.now();
    return {
      skipVote: this.computeSkipVoteState(room),
      voted,
      triggeredNow,
    };
  }

  public resetSkipVotes(code: string): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');
    room.skipVotes = {
      trackId: room.nowPlaying?.id ?? null,
      voterIds: [],
      triggeredAt: null,
    };
    room.updatedAt = Date.now();
  }

  private pushHistory(room: StoredRoom, track: TrackItem): void {
    room.history.unshift(track);
    if (room.history.length > MAX_HISTORY) {
      room.history.length = MAX_HISTORY;
    }
  }
}
