export type TrackProvider =
  | 'youtube'
  | 'soundcloud'
  | 'spotify'
  | 'yandex'
  | 'apple'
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
  createdAt: number;
  approvedAt?: number;
  playedAt?: number;
}

export interface ScreenDisplayConfig {
  showLyrics: boolean;
  showQueue: boolean;
  showQr: boolean;
}

export interface CustomLyricsPayload {
  trackId: string | null;
  title: string;
  synced: boolean;
  lines: LyricLine[];
  plainLines: string[];
  updatedAt: number;
}

export interface RoomSettings {
  moderationEnabled: boolean;
  allowGuestNotes: boolean;
  maxPendingPerGuest: number;
  guestTimeoutSec: number;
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
  customLyrics: CustomLyricsPayload | null;
  lyricsOffsetSec: number;
  nowPlaying: TrackItem | null;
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
}

export const DEFAULT_GUEST_TIMEOUT_SEC = 120;
export const MIN_GUEST_TIMEOUT_SEC = 30;
export const MAX_GUEST_TIMEOUT_SEC = 1800;

export type ServerWsMessage =
  | { type: 'room:state'; room: PublicRoomState }
  | {
      type: 'room:notification';
      event: 'track_submitted' | 'track_approved' | 'track_rejected';
      trackTitle: string;
      submittedBy: string;
    }
  | { type: 'playback:command'; command: RemotePlaybackCommand }
  | { type: 'playback:telemetry'; telemetry: PlaybackTelemetry }
  | { type: 'session:info'; expiresAt: number; timeoutSec: number }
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
