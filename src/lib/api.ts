import type {
  CreateRoomResponse,
  CrossfadeSettings,
  CustomThemeColors,
  GuestSessionInfo,
  JoinCodeLookupResponse,
  PlaylistTrackCandidate,
  PublicRoomState,
  ResolvedPlaylistResponse,
  ResolvedTrackMeta,
  ScreenDisplayConfig,
  ScreenEffectsConfig,
  ScreenSlotId,
  ScreenSlotThemeId,
  ScreenThemeId,
  ScreenWidgetStyles,
  ScreenWidgetType,
  ScreenWindowEffectColors,
  ScreenWindowEffects,
  ScreenWindowFrames,
  SearchSourceFilter,
  SkipVoteState,
  TrackItem,
  TrackLyricsResponse,
} from '../shared/types';

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  hostToken?: string
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Guest-Client-Id': getOrCreateGuestClientId(),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (hostToken) {
    headers.Authorization = `Bearer ${hostToken}`;
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

export function getOrCreateGuestClientId(): string {
  const key = 'efir_guest_client_id';
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{8,48}$/.test(existing)) {
      return existing;
    }
    const generated = `gst_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    window.localStorage.setItem(key, generated);
    return generated;
  } catch {
    return `gst_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export async function createRoom(name?: string): Promise<CreateRoomResponse> {
  return requestJson<CreateRoomResponse>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function resolveJoinCode(code: string): Promise<JoinCodeLookupResponse> {
  return requestJson<JoinCodeLookupResponse>(`/api/join-code/${encodeURIComponent(code)}`);
}

export async function fetchRoom(
  code: string,
  hostToken?: string
): Promise<{ room: PublicRoomState; guestSession?: GuestSessionInfo }> {
  return requestJson<{ room: PublicRoomState; guestSession?: GuestSessionInfo }>(
    `/api/rooms/${encodeURIComponent(code)}`,
    {},
    hostToken
  );
}

export async function renewGuestSession(
  code: string,
  guestClientId: string
): Promise<{ room: PublicRoomState; guestSession: GuestSessionInfo }> {
  return requestJson<{ room: PublicRoomState; guestSession: GuestSessionInfo }>(
    `/api/rooms/${encodeURIComponent(code)}/guest-session/renew`,
    {
      method: 'POST',
      body: JSON.stringify({ guestClientId }),
    }
  );
}

export async function resetGuestLimits(
  code: string,
  hostToken: string
): Promise<{ room: PublicRoomState }> {
  return requestJson<{ room: PublicRoomState }>(
    `/api/rooms/${encodeURIComponent(code)}/reset-guest-limits`,
    { method: 'POST' },
    hostToken
  );
}

export async function resolveTrackUrl(url: string): Promise<{ meta: ResolvedTrackMeta }> {
  return requestJson<{ meta: ResolvedTrackMeta }>('/api/resolve-track', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export async function resolvePlaylistUrl(
  url: string
): Promise<{ playlist: ResolvedPlaylistResponse }> {
  return requestJson<{ playlist: ResolvedPlaylistResponse }>('/api/resolve-playlist', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export async function submitTracksBulk(
  code: string,
  payload: {
    items: Array<Partial<PlaylistTrackCandidate> & { rawLine?: string }>;
    submittedBy?: string;
    guestClientId: string;
  },
  hostToken?: string
): Promise<{
  addedCount: number;
  skippedCount: number;
  requiresModeration: boolean;
  tracks: TrackItem[];
  guestSession?: GuestSessionInfo;
  room: PublicRoomState;
}> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks/bulk`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    hostToken
  );
}

export async function searchTracks(
  query: string,
  source: SearchSourceFilter = 'all'
): Promise<{ tracks: ResolvedTrackMeta[] }> {
  const sp = new URLSearchParams({ q: query });
  if (source !== 'all') sp.set('source', source);
  return requestJson<{ tracks: ResolvedTrackMeta[] }>(`/api/search-tracks?${sp.toString()}`);
}

const CLIENT_BPM_CACHE = new Map<string, number | null>();

export async function fetchTrackBpm(title: string, artist: string): Promise<number | null> {
  const key = `${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
  if (!title.trim()) return null;
  if (CLIENT_BPM_CACHE.has(key)) {
    return CLIENT_BPM_CACHE.get(key) ?? null;
  }
  try {
    const sp = new URLSearchParams({ title });
    if (artist.trim()) sp.set('artist', artist);
    const res = await requestJson<{ bpm?: number | null }>(`/api/track-bpm?${sp.toString()}`);
    const bpm =
      typeof res.bpm === 'number' && Number.isFinite(res.bpm) && res.bpm >= 60 && res.bpm <= 195
        ? Math.round(res.bpm)
        : null;
    if (CLIENT_BPM_CACHE.size > 120) {
      const first = CLIENT_BPM_CACHE.keys().next().value;
      if (first) CLIENT_BPM_CACHE.delete(first);
    }
    CLIENT_BPM_CACHE.set(key, bpm);
    return bpm;
  } catch {
    return null;
  }
}

// Client-side lyrics cache so preloaded next tracks show lyrics instantly with zero spinner
const CLIENT_LYRICS_CACHE = new Map<string, TrackLyricsResponse>();

function makeLyricsCacheKey(params: {
  title?: string;
  artist?: string;
  duration?: number;
  q?: string;
}): string {
  return `${(params.q ?? '').trim().toLowerCase()}|${(params.title ?? '').trim().toLowerCase()}|${(params.artist ?? '').trim().toLowerCase()}`;
}

export async function fetchTrackLyrics(params: {
  title?: string;
  artist?: string;
  duration?: number;
  q?: string;
  skipCache?: boolean;
}): Promise<TrackLyricsResponse> {
  const key = makeLyricsCacheKey(params);
  if (!params.skipCache && CLIENT_LYRICS_CACHE.has(key)) {
    return CLIENT_LYRICS_CACHE.get(key)!;
  }

  const sp = new URLSearchParams();
  if (params.title) sp.set('title', params.title);
  if (params.artist) sp.set('artist', params.artist);
  if (params.duration && Number.isFinite(params.duration) && params.duration > 0) {
    sp.set('duration', String(Math.round(params.duration)));
  }
  if (params.q) sp.set('q', params.q);
  const res = await requestJson<TrackLyricsResponse>(`/api/lyrics?${sp.toString()}`);

  if (CLIENT_LYRICS_CACHE.size > 80) {
    const firstKey = CLIENT_LYRICS_CACHE.keys().next().value;
    if (firstKey) CLIENT_LYRICS_CACHE.delete(firstKey);
  }
  CLIENT_LYRICS_CACHE.set(key, res);
  return res;
}

export function prefetchTrackLyrics(track: TrackItem | null | undefined): void {
  if (!track) return;
  const key = makeLyricsCacheKey({ title: track.title, artist: track.artist });
  if (CLIENT_LYRICS_CACHE.has(key)) return;
  fetchTrackLyrics({
    title: track.title,
    artist: track.artist,
  }).catch(() => {
    // non-fatal prefetch
  });
}

export async function submitTrack(
  code: string,
  payload: {
    url: string;
    title?: string;
    artist?: string;
    submittedBy?: string;
    guestClientId: string;
    note?: string;
    fallbackVideoIds?: string[];
    durationText?: string | null;
    providerLabel?: string;
  },
  hostToken?: string
): Promise<{
  track: TrackItem;
  requiresModeration: boolean;
  guestSession?: GuestSessionInfo;
  room: PublicRoomState;
}> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    hostToken
  );
}

export async function approveTrack(
  code: string,
  trackId: string,
  hostToken: string
): Promise<{ track: TrackItem; room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks/${encodeURIComponent(trackId)}/approve`,
    { method: 'POST' },
    hostToken
  );
}

export async function rejectTrack(
  code: string,
  trackId: string,
  hostToken: string,
  reason?: string
): Promise<{ track: TrackItem; room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks/${encodeURIComponent(trackId)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    hostToken
  );
}

export async function updateRejectReason(
  code: string,
  trackId: string,
  hostToken: string,
  reason: string
): Promise<{ track: TrackItem; room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks/${encodeURIComponent(trackId)}/reject-reason`,
    {
      method: 'PATCH',
      body: JSON.stringify({ reason }),
    },
    hostToken
  );
}

export async function playTrackNow(
  code: string,
  trackId: string,
  hostToken: string
): Promise<{ track: TrackItem; room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks/${encodeURIComponent(trackId)}/play`,
    { method: 'POST' },
    hostToken
  );
}

export async function moveQueuedTrack(
  code: string,
  trackId: string,
  direction: 'up' | 'down',
  hostToken: string
): Promise<{ room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks/${encodeURIComponent(trackId)}/move`,
    {
      method: 'POST',
      body: JSON.stringify({ direction }),
    },
    hostToken
  );
}

export async function requeueTrack(
  code: string,
  trackId: string,
  hostToken: string
): Promise<{ track: TrackItem; room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks/${encodeURIComponent(trackId)}/requeue`,
    { method: 'POST' },
    hostToken
  );
}

export async function removeTrack(
  code: string,
  trackId: string,
  hostToken: string
): Promise<{ room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/tracks/${encodeURIComponent(trackId)}`,
    { method: 'DELETE' },
    hostToken
  );
}

export async function advanceNextTrack(
  code: string,
  hostToken: string,
  expectedCurrentId?: string
): Promise<{ room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/next`,
    {
      method: 'POST',
      body: JSON.stringify({ expectedCurrentId }),
    },
    hostToken
  );
}

export async function goPreviousTrack(
  code: string,
  hostToken: string
): Promise<{ room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/prev`,
    { method: 'POST' },
    hostToken
  );
}

export async function clearRoomQueue(
  code: string,
  hostToken: string
): Promise<{ room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/clear-queue`,
    { method: 'POST' },
    hostToken
  );
}

export async function voteSkipTrack(
  code: string,
  guestClientId: string
): Promise<{
  skipVote: SkipVoteState;
  voted: boolean;
  triggeredNow: boolean;
  room: PublicRoomState;
}> {
  return requestJson(`/api/rooms/${encodeURIComponent(code)}/skip-vote`, {
    method: 'POST',
    body: JSON.stringify({ guestClientId }),
  });
}

export async function resetSkipVotes(
  code: string,
  hostToken: string
): Promise<{ room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/skip-vote/reset`,
    { method: 'POST' },
    hostToken
  );
}

export async function sendPartyReaction(
  code: string,
  emoji: string,
  guestClientId: string,
  senderName?: string
): Promise<{ ok: boolean }> {
  return requestJson(`/api/rooms/${encodeURIComponent(code)}/reactions`, {
    method: 'POST',
    body: JSON.stringify({ emoji, guestClientId, senderName }),
  });
}

export async function updateRoomSettings(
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
  },
  hostToken: string
): Promise<{ room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/settings`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
    hostToken
  );
}

export async function pushCustomLyrics(
  code: string,
  payload: {
    rawText: string | null;
    title?: string;
    bindToCurrentTrack?: boolean;
  },
  hostToken: string
): Promise<{ room: PublicRoomState }> {
  return requestJson(
    `/api/rooms/${encodeURIComponent(code)}/custom-lyrics`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    hostToken
  );
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatTimeoutShort(seconds: number): string {
  if (seconds < 60) return `${seconds} с`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem === 0 ? `${mins} мин` : `${mins}м ${rem}с`;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'только что';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} мин назад`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr} ч назад`;
}
