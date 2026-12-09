export type TrackProvider =
  | 'youtube'
  | 'soundcloud'
  | 'spotify'
  | 'yandex'
  | 'apple'
  | 'vk'
  | 'vimeo'
  | 'audio'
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
  thumbnailUrl: string | null;
  embedUrl: string | null;
  videoId: string | null;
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

export type ServerWsMessage =
  | { type: 'room:state'; room: PublicRoomState }
  | { type: 'room:notification'; event: 'track_submitted' | 'track_approved' | 'track_rejected'; trackTitle: string; submittedBy: string }
  | { type: 'error'; message: string };

export type ClientWsMessage =
  | { type: 'join'; roomCode: string; role: 'host' | 'guest'; hostToken?: string; guestClientId?: string };
