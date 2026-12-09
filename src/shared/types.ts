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

export interface RoomSettings {
  moderationEnabled: boolean;
  allowGuestNotes: boolean;
  maxPendingPerGuest: number;
}

export interface PublicRoomState {
  code: string;
  name: string;
  settings: RoomSettings;
  nowPlaying: TrackItem | null;
  queue: TrackItem[];
  pending: TrackItem[];
  history: TrackItem[];
  connectedGuests: number;
  hostOnline: boolean;
  createdAt: number;
}

export interface CreateRoomResponse {
  room: PublicRoomState;
  hostToken: string;
}

export const GUEST_SESSION_TTL_MS = 5 * 60 * 1000;

export type ServerWsMessage =
  | { type: 'room:state'; room: PublicRoomState }
  | { type: 'room:notification'; event: 'track_submitted' | 'track_approved' | 'track_rejected'; trackTitle: string; submittedBy: string }
  | { type: 'session:info'; expiresAt: number }
  | { type: 'session:expired'; reason: string }
  | { type: 'error'; message: string };

export type ClientWsMessage =
  | { type: 'join'; roomCode: string; role: 'host' | 'guest'; hostToken?: string; guestClientId?: string };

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
