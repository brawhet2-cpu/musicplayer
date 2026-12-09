import type {
  CreateRoomResponse,
  PublicRoomState,
  ResolvedTrackMeta,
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
    ...(options.headers as Record<string, string> | undefined),
  };
  if (hostToken) {
    headers.Authorization = `Bearer ${hostToken}`;
  }

  const res = await fetch(url, {
    ...options,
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

export function getSavedGuestName(): string {
  try {
    return window.localStorage.getItem('efir_guest_name') || '';
  } catch {
    return '';
  }
}

export function saveGuestName(name: string): void {
  try {
    window.localStorage.setItem('efir_guest_name', name.trim().slice(0, 40));
  } catch {
    // ignore storage errors
  }
}

export async function createRoom(name?: string): Promise<CreateRoomResponse> {
  return requestJson<CreateRoomResponse>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function fetchRoom(code: string): Promise<{ room: PublicRoomState }> {
  return requestJson<{ room: PublicRoomState }>(`/api/rooms/${encodeURIComponent(code)}`);
}

export async function resolveTrackUrl(url: string): Promise<{ meta: ResolvedTrackMeta }> {
  return requestJson<{ meta: ResolvedTrackMeta }>('/api/resolve-track', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export async function searchTracks(query: string): Promise<{ tracks: ResolvedTrackMeta[] }> {
  return requestJson<{ tracks: ResolvedTrackMeta[] }>(
    `/api/search-tracks?q=${encodeURIComponent(query)}`
  );
}

export async function fetchTrackLyrics(params: {
  title?: string;
  artist?: string;
  duration?: number;
  q?: string;
}): Promise<TrackLyricsResponse> {
  const sp = new URLSearchParams();
  if (params.title) sp.set('title', params.title);
  if (params.artist) sp.set('artist', params.artist);
  if (params.duration && Number.isFinite(params.duration) && params.duration > 0) {
    sp.set('duration', String(Math.round(params.duration)));
  }
  if (params.q) sp.set('q', params.q);
  return requestJson<TrackLyricsResponse>(`/api/lyrics?${sp.toString()}`);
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
  },
  hostToken?: string
): Promise<{ track: TrackItem; requiresModeration: boolean; room: PublicRoomState }> {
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

export async function updateRoomSettings(
  code: string,
  patch: { name?: string; moderationEnabled?: boolean; allowGuestNotes?: boolean },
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

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'только что';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} мин назад`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr} ч назад`;
}
