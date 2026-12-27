export type TrackProvider =
  | 'youtube'
  | 'soundcloud'
  | 'spotify'
  | 'yandex'
  | 'apple'
  | 'deezer'
  | 'audius'
  | 'vk'
  | 'zvuk'
  | 'mts'
  | 'ok'
  | 'rutube'
  | 'zaycev'
  | 'vimeo'
  | 'audio'
  | 'search'
  | 'link';

export type SearchSourceFilter = 'all' | 'youtube' | 'deezer' | 'apple' | 'audius';

export type TrackStatus =
  | 'pending'
  | 'queued'
  | 'playing'
  | 'played'
  | 'rejected';

export interface ResolvedTrackMeta {
  url: string;
  provider: TrackProvider;
  providerLabel: string;
  title: string;
  artist: string;
  durationText?: string | null;
  thumbnailUrl: string | null;
  embedUrl: string | null;
  videoId: string | null;
  fallbackVideoIds?: string[];
  audioUrl: string | null;
  autoAdvanceSupported: boolean;
}

export interface TrackItem extends ResolvedTrackMeta {
  id: string;
  roomCode: string;
  submittedBy: string;
  guestClientId: string;
  note: string;
  status: TrackStatus;
  rejectReason?: string;
  rejectedAt?: number;
  createdAt: number;
  approvedAt?: number;
  playedAt?: number;
}

export interface ScreenDisplayConfig {
  showLyrics: boolean;
  showQueue: boolean;
  showQr: boolean;
  showSkipVotes?: boolean;
  showReactions?: boolean;
}

export type ScreenSlotId = 'main' | 'topRight' | 'bottomLeft' | 'bottomRight';

export type ScreenWidgetType = 'player' | 'lyrics' | 'queue' | 'qr' | 'none';

export type ScreenThemeId =
  | 'midnight-teal'
  | 'amber-vinyl'
  | 'crimson-velvet'
  | 'cobalt-stage'
  | 'emerald-forest'
  | 'violet-dusk'
  | 'sunset-coral'
  | 'monochrome-studio';

export type ScreenSlotThemeId = 'inherit' | ScreenThemeId;

export type PlayerWidgetStyle =
  | 'vinyl'
  | 'cover-card'
  | 'cassette'
  | 'minimal-wave'
  | 'aurora-orb'
  | 'prism-stage'
  | 'subwoofer'
  | 'cd-jewel'
  | 'club-radar'
  | 'editorial-cover';
export type LyricsWidgetStyle = 'focus' | 'cinema' | 'book' | 'neon-stage' | 'typewriter';
export type QueueWidgetStyle = 'list' | 'cards' | 'minimal' | 'timeline' | 'vinyl-stack';
export type QrWidgetStyle =
  | 'classic'
  | 'poster'
  | 'minimal'
  | 'neon-hex'
  | 'orbit-badge'
  | 'ticket-pass'
  | 'cyber-card';

export type WindowEffectId =
  | 'none'
  | 'aurora'
  | 'pulse-ring'
  | 'neon-flow'
  | 'equalizer-bg'
  | 'spotlight'
  | 'prism-rays'
  | 'cyber-grid'
  | 'wave-ribbon'
  | 'corner-glow'
  | 'beat-frame';

export type ActiveWindowEffectId = Exclude<WindowEffectId, 'none'>;

export interface ScreenWidgetStyles {
  player: PlayerWidgetStyle;
  lyrics: LyricsWidgetStyle;
  queue: QueueWidgetStyle;
  qr: QrWidgetStyle;
}

/** Combinable list of active window effects per widget (legacy single string also normalized automatically) */
export interface ScreenWindowEffects {
  player: WindowEffectId[];
  lyrics: WindowEffectId[];
  queue: WindowEffectId[];
  qr: WindowEffectId[];
}

/** Optional custom hex color ('#RRGGBB') or 'rainbow' per widget's window effects (null = inherit theme accent) */
export interface ScreenWindowEffectColors {
  player: string | null;
  lyrics: string | null;
  queue: string | null;
  qr: string | null;
}

/** Free-form custom color overrides for the global theme */
export interface CustomThemeColors {
  canvasBg?: string | null;
  tileBg?: string | null;
  accent?: string | null;
  accentSecondary?: string | null;
}

export type WindowFrameStyle =
  | 'clean'
  | 'hud-brackets'
  | 'beveled'
  | 'double-frame'
  | 'neon-tube'
  | 'glass-frost'
  | 'retro-os'
  | 'stage-rig'
  | 'vinyl-sleeve'
  | 'dashed-blueprint';

export interface ScreenWindowFrames {
  player: WindowFrameStyle;
  lyrics: WindowFrameStyle;
  queue: WindowFrameStyle;
  qr: WindowFrameStyle;
}

export interface ScreenLayoutConfig {
  globalTheme: ScreenThemeId;
  slots: Record<ScreenSlotId, ScreenWidgetType>;
  slotThemes: Record<ScreenSlotId, ScreenSlotThemeId>;
  slotCustomColors?: Partial<Record<ScreenSlotId, string | null>>;
  customGlobalColors?: CustomThemeColors;
  widgetStyles: ScreenWidgetStyles;
  windowFrames?: ScreenWindowFrames;
  windowEffects?: ScreenWindowEffects;
  windowEffectColors?: ScreenWindowEffectColors;
  beatSync?: boolean;
  /** 0 = automatic BPM derived per track; 60..195 = manual tempo */
  beatBpm?: number;
  /** Automatically adapt the Screen theme palette to the currently playing track cover art */
  adaptiveTheme?: boolean;
}

export type ScreenEffectType =
  | 'none'
  | 'bokeh'
  | 'dust'
  | 'ambient-glow'
  | 'ribbons'
  | 'geometric'
  | 'snow'
  | 'leaves'
  | 'sakura'
  | 'fireflies'
  | 'rain'
  | 'stars';

export type ScreenEffectIntensity = 'low' | 'medium' | 'high';

export interface ScreenEffectsConfig {
  type: ScreenEffectType;
  intensity: ScreenEffectIntensity;
  speed: number;
  wind: number;
  opacity: number;
  reactToPlayback: boolean;
  applyToSite?: boolean;
  colorOverride?: string | null;
}

export interface CrossfadeSettings {
  enabled: boolean;
  durationSec: number;
}

export interface CustomLyricsPayload {
  trackId: string | null;
  title: string;
  synced: boolean;
  lines: LyricLine[];
  plainLines: string[];
  updatedAt: number;
}

export interface SkipVoteState {
  trackId: string | null;
  votes: number;
  required: number;
  voterIds: string[];
  triggeredAt: number | null;
}

export interface RoomSettings {
  moderationEnabled: boolean;
  allowGuestNotes: boolean;
  maxPendingPerGuest: number;
  /** 0 = unlimited; 1..50 = max tracks a guest can submit in one session */
  maxTracksPerGuestSession: number;
  guestTimeoutSec: number;
  /** When true, guest session countdown starts only after they submit their first track */
  guestTimeoutFromFirstTrack?: boolean;
  /** 0 = vote-to-skip disabled; 1..50 = votes required to smoothly crossfade-skip current track */
  skipVotesRequired: number;
  /** Prevent guests from submitting tracks already playing, queued, or pending */
  preventDuplicates?: boolean;
  crossfade: CrossfadeSettings;
}

export interface GuestSessionInfo {
  startedAt: number;
  expiresAt: number;
  timeoutSec: number;
  tracksSubmitted: number;
  maxTracks: number;
  remainingTracks: number | null;
  expired: boolean;
  /** False while waiting for the guest's first track when guestTimeoutFromFirstTrack is enabled */
  timerStarted?: boolean;
}

export interface PlaybackTelemetry {
  trackId: string | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  preloadedTrackId: string | null;
  isCrossfading?: boolean;
  autoplayBlocked: boolean;
  updatedAt: number;
}

export type RemotePlaybackCommand =
  | { action: 'play' }
  | { action: 'pause' }
  | { action: 'togglePlay' }
  | { action: 'seek'; seconds: number }
  | { action: 'setVolume'; volume: number }
  | { action: 'setMuted'; muted: boolean }
  | { action: 'setRepeatOne'; repeatOne: boolean };

export interface PublicRoomState {
  code: string;
  /** Only populated for authenticated Host/Moderator and paired Screen — never exposed to guests */
  screenCode?: string;
  name: string;
  settings: RoomSettings;
  screenDisplay: ScreenDisplayConfig;
  screenLayout: ScreenLayoutConfig;
  screenEffects: ScreenEffectsConfig;
  customLyrics: CustomLyricsPayload | null;
  lyricsOffsetSec: number;
  nowPlaying: TrackItem | null;
  skipVote?: SkipVoteState;
  queue: TrackItem[];
  pending: TrackItem[];
  history: TrackItem[];
  connectedGuests: number;
  hostOnline: boolean;
  screenOnline: boolean;
  createdAt: number;
}

export interface CreateRoomResponse {
  room: PublicRoomState;
  hostToken: string;
  screenCode: string;
}

export interface JoinCodeLookupResponse {
  role: 'guest' | 'screen';
  room: PublicRoomState;
  screenCode?: string;
  guestSession?: GuestSessionInfo;
}

export const DEFAULT_GUEST_TIMEOUT_SEC = 120;
export const MIN_GUEST_TIMEOUT_SEC = 30;
export const MAX_GUEST_TIMEOUT_SEC = 1800;

export const DEFAULT_MAX_TRACKS_PER_GUEST_SESSION = 0;
export const MAX_TRACKS_PER_GUEST_SESSION_LIMIT = 50;

export const DEFAULT_SKIP_VOTES_REQUIRED = 3;
export const MAX_SKIP_VOTES_REQUIRED = 50;

export const DEFAULT_CROSSFADE_ENABLED = true;
export const DEFAULT_CROSSFADE_SEC = 6;
export const MIN_CROSSFADE_SEC = 2;
export const MAX_CROSSFADE_SEC = 12;

export const SCREEN_SLOT_IDS: readonly ScreenSlotId[] = [
  'main',
  'topRight',
  'bottomLeft',
  'bottomRight',
];

export const SCREEN_WIDGET_TYPES: readonly ScreenWidgetType[] = [
  'player',
  'lyrics',
  'queue',
  'qr',
  'none',
];

export const SCREEN_THEME_IDS: readonly ScreenThemeId[] = [
  'midnight-teal',
  'amber-vinyl',
  'crimson-velvet',
  'cobalt-stage',
  'emerald-forest',
  'violet-dusk',
  'sunset-coral',
  'monochrome-studio',
];

export const PLAYER_WIDGET_STYLES: readonly PlayerWidgetStyle[] = [
  'vinyl',
  'cover-card',
  'cassette',
  'minimal-wave',
  'aurora-orb',
  'prism-stage',
  'subwoofer',
  'cd-jewel',
  'club-radar',
  'editorial-cover',
];

export const LYRICS_WIDGET_STYLES: readonly LyricsWidgetStyle[] = [
  'focus',
  'cinema',
  'book',
  'neon-stage',
  'typewriter',
];

export const QUEUE_WIDGET_STYLES: readonly QueueWidgetStyle[] = [
  'list',
  'cards',
  'minimal',
  'timeline',
  'vinyl-stack',
];

export const QR_WIDGET_STYLES: readonly QrWidgetStyle[] = [
  'classic',
  'poster',
  'minimal',
  'neon-hex',
  'orbit-badge',
  'ticket-pass',
  'cyber-card',
];

export const WINDOW_EFFECT_IDS: readonly WindowEffectId[] = [
  'none',
  'aurora',
  'pulse-ring',
  'neon-flow',
  'equalizer-bg',
  'spotlight',
  'prism-rays',
  'cyber-grid',
  'wave-ribbon',
  'corner-glow',
  'beat-frame',
];

export const MAX_COMBINED_WINDOW_EFFECTS = 4;

export const DEFAULT_SCREEN_WIDGET_STYLES: ScreenWidgetStyles = {
  player: 'vinyl',
  lyrics: 'focus',
  queue: 'list',
  qr: 'classic',
};

export const DEFAULT_SCREEN_WINDOW_EFFECTS: ScreenWindowEffects = {
  player: ['aurora'],
  lyrics: [],
  queue: [],
  qr: [],
};

export const WINDOW_FRAME_STYLES: readonly WindowFrameStyle[] = [
  'clean',
  'hud-brackets',
  'beveled',
  'double-frame',
  'neon-tube',
  'glass-frost',
  'retro-os',
  'stage-rig',
  'vinyl-sleeve',
  'dashed-blueprint',
];

export const DEFAULT_SCREEN_WINDOW_FRAMES: ScreenWindowFrames = {
  player: 'clean',
  lyrics: 'clean',
  queue: 'clean',
  qr: 'clean',
};

export const DEFAULT_SCREEN_WINDOW_EFFECT_COLORS: ScreenWindowEffectColors = {
  player: null,
  lyrics: null,
  queue: null,
  qr: null,
};

export const SCREEN_EFFECT_TYPES: readonly ScreenEffectType[] = [
  'none',
  'bokeh',
  'dust',
  'ambient-glow',
  'ribbons',
  'geometric',
  'snow',
  'leaves',
  'sakura',
  'fireflies',
  'rain',
  'stars',
];

export const SCREEN_EFFECT_INTENSITIES: readonly ScreenEffectIntensity[] = [
  'low',
  'medium',
  'high',
];

export const DEFAULT_SCREEN_EFFECTS: ScreenEffectsConfig = {
  type: 'none',
  intensity: 'medium',
  speed: 1,
  wind: 0.15,
  opacity: 0.78,
  reactToPlayback: true,
  applyToSite: true,
  colorOverride: null,
};

export interface PartyReactionEvent {
  id: string;
  emoji: string;
  senderName?: string;
  ts: number;
}

export type ServerWsMessage =
  | { type: 'room:state'; room: PublicRoomState }
  | { type: 'room:reaction'; reaction: PartyReactionEvent }
  | {
      type: 'room:notification';
      event: 'track_submitted' | 'track_approved' | 'track_rejected';
      trackId?: string;
      trackTitle: string;
      trackArtist?: string;
      submittedBy: string;
      rejectReason?: string;
      targetGuestClientId?: string;
    }
  | { type: 'playback:command'; command: RemotePlaybackCommand }
  | { type: 'playback:telemetry'; telemetry: PlaybackTelemetry }
  | {
      type: 'session:info';
      expiresAt: number;
      timeoutSec: number;
      tracksSubmitted?: number;
      maxTracks?: number;
      remainingTracks?: number | null;
      timerStarted?: boolean;
    }
  | { type: 'session:expired'; reason: string }
  | { type: 'error'; message: string };

export type ClientWsMessage =
  | {
      type: 'join';
      roomCode: string;
      role: 'host' | 'screen' | 'guest';
      hostToken?: string;
      screenCode?: string;
      guestClientId?: string;
    }
  | { type: 'host:command'; command: RemotePlaybackCommand }
  | { type: 'screen:telemetry'; telemetry: PlaybackTelemetry }
  | { type: 'screen:trackEnded'; trackId: string };

export interface LyricLine {
  time: number;
  text: string;
}

export interface TrackLyricsResponse {
  found: boolean;
  synced: boolean;
  instrumental: boolean;
  matchedTitle?: string;
  matchedArtist?: string;
  matchedDuration?: number | null;
  lines: LyricLine[];
  plainLines: string[];
}

export interface PlaylistTrackCandidate {
  id: string;
  url: string;
  provider: TrackProvider;
  providerLabel: string;
  title: string;
  artist: string;
  durationText?: string | null;
  thumbnailUrl: string | null;
  videoId?: string | null;
  audioUrl?: string | null;
  embedUrl?: string | null;
}

export interface ResolvedPlaylistResponse {
  title: string;
  provider: TrackProvider;
  providerLabel: string;
  coverUrl: string | null;
  sourceUrl: string;
  totalFound: number;
  tracks: PlaylistTrackCandidate[];
}
