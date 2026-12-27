export type SavedViewMode = 'host' | 'screen' | 'guest';

export interface SavedWorkspaceSession {
  mode: SavedViewMode;
  roomCode: string;
  hostToken: string | null;
  hostRoomCode: string | null;
  activeScreenCode: string | null;
  savedAt: number;
}

export interface SavedHostUiState {
  activeTab: 'player' | 'moderation' | 'design' | 'history' | 'guest' | 'queue' | 'screen';
  screenSubTab: 'design' | 'music' | 'guests' | 'layout' | 'effects' | 'lyrics';
  lyricsTextDraft: string;
  lyricsTitleDraft: string;
  bindLyricsToTrack: boolean;
}

export interface SavedPlayerPrefs {
  volume: number;
  muted: boolean;
  repeatOne: boolean;
}

export interface SavedGuestUiState {
  inputMode: 'search' | 'link' | 'playlist';
  searchSource: 'all' | 'youtube' | 'deezer' | 'apple' | 'audius';
}

const WORKSPACE_KEY = 'efir_workspace_session_v1';
const HOST_UI_KEY_PREFIX = 'efir_host_ui_v1:';
const PLAYER_PREFS_KEY = 'efir_player_prefs_v1';
const GUEST_UI_KEY = 'efir_guest_ui_v1';
const REJECT_REASONS_KEY = 'efir_recent_reject_reasons_v1';

function safeReadJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or private-mode errors
  }
}

export function loadWorkspaceSession(): SavedWorkspaceSession | null {
  const data = safeReadJson<Partial<SavedWorkspaceSession>>(WORKSPACE_KEY);
  if (!data || typeof data.roomCode !== 'string' || !data.roomCode.trim()) return null;
  if (data.mode !== 'host' && data.mode !== 'screen' && data.mode !== 'guest') return null;
  return {
    mode: data.mode,
    roomCode: data.roomCode.trim().toUpperCase(),
    hostToken: typeof data.hostToken === 'string' && data.hostToken ? data.hostToken : null,
    hostRoomCode:
      typeof data.hostRoomCode === 'string' && data.hostRoomCode
        ? data.hostRoomCode.trim().toUpperCase()
        : null,
    activeScreenCode:
      typeof data.activeScreenCode === 'string' && data.activeScreenCode
        ? data.activeScreenCode.trim().toUpperCase()
        : null,
    savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(),
  };
}

export function saveWorkspaceSession(session: SavedWorkspaceSession): void {
  safeWriteJson(WORKSPACE_KEY, {
    ...session,
    savedAt: Date.now(),
  });
}

export function clearWorkspaceSession(): void {
  try {
    window.localStorage.removeItem(WORKSPACE_KEY);
  } catch {
    // ignore
  }
}

export function loadHostUiState(roomCode: string): Partial<SavedHostUiState> {
  return safeReadJson<Partial<SavedHostUiState>>(`${HOST_UI_KEY_PREFIX}${roomCode}`) ?? {};
}

export function saveHostUiState(roomCode: string, state: SavedHostUiState): void {
  safeWriteJson(`${HOST_UI_KEY_PREFIX}${roomCode}`, state);
}

export function loadPlayerPrefs(): SavedPlayerPrefs {
  const raw = safeReadJson<Partial<SavedPlayerPrefs>>(PLAYER_PREFS_KEY);
  return {
    volume:
      typeof raw?.volume === 'number' && Number.isFinite(raw.volume)
        ? Math.max(0, Math.min(100, Math.round(raw.volume)))
        : 85,
    muted: Boolean(raw?.muted),
    repeatOne: Boolean(raw?.repeatOne),
  };
}

export function savePlayerPrefs(patch: Partial<SavedPlayerPrefs>): void {
  const current = loadPlayerPrefs();
  safeWriteJson(PLAYER_PREFS_KEY, { ...current, ...patch });
}

export function loadGuestUiState(): SavedGuestUiState {
  const raw = safeReadJson<Partial<SavedGuestUiState>>(GUEST_UI_KEY);
  const inputMode =
    raw?.inputMode === 'search' || raw?.inputMode === 'link' || raw?.inputMode === 'playlist'
      ? raw.inputMode
      : 'search';
  const searchSource =
    raw?.searchSource === 'all' ||
    raw?.searchSource === 'youtube' ||
    raw?.searchSource === 'deezer' ||
    raw?.searchSource === 'apple' ||
    raw?.searchSource === 'audius'
      ? raw.searchSource
      : 'all';
  return { inputMode, searchSource };
}

export function saveGuestUiState(patch: Partial<SavedGuestUiState>): void {
  const current = loadGuestUiState();
  safeWriteJson(GUEST_UI_KEY, { ...current, ...patch });
}

export function loadRecentRejectReasons(): string[] {
  try {
    const raw = window.localStorage.getItem(REJECT_REASONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 4);
  } catch {
    return [];
  }
}

export function saveRecentRejectReason(reason: string): string[] {
  const trimmed = reason.trim();
  if (!trimmed) return loadRecentRejectReasons();
  const prev = loadRecentRejectReasons().filter(
    (item) => item.toLowerCase() !== trimmed.toLowerCase()
  );
  const next = [trimmed, ...prev].slice(0, 4);
  safeWriteJson(REJECT_REASONS_KEY, next);
  return next;
}
