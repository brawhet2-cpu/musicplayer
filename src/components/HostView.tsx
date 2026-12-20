import {
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Layers,
  ListMusic,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  Monitor,
  Pencil,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Send,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAdaptiveTrackPalette } from '../hooks/useAdaptiveTrackPalette';
import {
  advanceNextTrack,
  approveTrack,
  clearRoomQueue,
  fetchTrackLyrics,
  formatRelativeTime,
  formatTimeoutShort,
  goPreviousTrack,
  isSafeHttpUrl,
  moveQueuedTrack,
  playTrackNow,
  pushCustomLyrics,
  rejectTrack,
  removeTrack,
  requeueTrack,
  resetGuestLimits,
  updateRejectReason,
  updateRoomSettings,
} from '../lib/api';
import { loadHostUiState, saveHostUiState } from '../lib/storage';
import { DEFAULT_SCREEN_LAYOUT, resolveThemeTokens } from '../shared/screenThemes';
import {
  DEFAULT_SCREEN_EFFECTS,
  type CrossfadeSettings,
  type CustomThemeColors,
  type PlaybackTelemetry,
  type PublicRoomState,
  type RemotePlaybackCommand,
  type ScreenDisplayConfig,
  type ScreenEffectsConfig,
  type ScreenSlotId,
  type ScreenSlotThemeId,
  type ScreenThemeId,
  type ScreenWidgetStyles,
  type ScreenWidgetType,
  type ScreenWindowEffectColors,
  type ScreenWindowEffects,
  type ScreenWindowFrames,
  type TrackItem,
} from '../shared/types';
import { AddTrackModal, type AddTrackModalMode } from './AddTrackModal';
import { HostPlayer } from './HostPlayer';
import { QrCodeCanvas } from './QrCodeCanvas';
import { QrModal } from './QrModal';
import { RejectTrackModal } from './RejectTrackModal';
import { ScreenEffectsCanvas } from './ScreenEffectsCanvas';
import { getScreenEffectLabel, ScreenEffectsStudio } from './ScreenEffectsStudio';
import { ScreenLayoutStudio } from './ScreenLayoutStudio';
import { TrackCover } from './TrackCover';

type ModeratorTab = 'moderation' | 'queue' | 'screen' | 'history';
type ScreenStudioSubTab = 'layout' | 'effects' | 'lyrics';

const TIMEOUT_PRESETS = [
  { label: '1 мин', sec: 60 },
  { label: '2 мин', sec: 120 },
  { label: '3 мин', sec: 180 },
  { label: '5 мин', sec: 300 },
  { label: '10 мин', sec: 600 },
];

interface HostViewProps {
  room: PublicRoomState;
  hostToken: string;
  connected: boolean;
  screenTelemetry: PlaybackTelemetry | null;
  recentSubmissionAlert: { trackTitle: string; submittedBy: string } | null;
  onDismissAlert: () => void;
  onSendRemoteCommand: (cmd: RemotePlaybackCommand) => void;
  onRoomChange: (room: PublicRoomState) => void;
  onSwitchToGuestPreview: () => void;
  onLeaveHost: () => void;
}

export function HostView({
  room,
  hostToken,
  connected,
  screenTelemetry,
  recentSubmissionAlert,
  onDismissAlert,
  onSendRemoteCommand,
  onRoomChange,
  onSwitchToGuestPreview,
  onLeaveHost,
}: HostViewProps) {
  const savedUi = loadHostUiState(room.code);
  const [activeTab, setActiveTab] = useState<ModeratorTab>(savedUi.activeTab ?? 'moderation');
  const [screenSubTab, setScreenSubTab] = useState<ScreenStudioSubTab>(
    savedUi.screenSubTab ?? 'layout'
  );
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalMode, setAddModalMode] = useState<AddTrackModalMode>('search');
  const openAddModal = (mode: AddTrackModalMode = 'search') => {
    setAddModalMode(mode);
    setAddModalOpen(true);
  };
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [copiedGuest, setCopiedGuest] = useState(false);
  const [copiedScreen, setCopiedScreen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(room.name);
  const [guestLimitInput, setGuestLimitInput] = useState<string>(() =>
    String(room.settings.maxTracksPerGuestSession ?? 0)
  );
  const [guestLimitNotice, setGuestLimitNotice] = useState<string | null>(null);
  const [rejectModalState, setRejectModalState] = useState<{
    track: TrackItem;
    mode: 'reject' | 'edit';
  } | null>(null);

  // Moderator's separate custom lyrics draft studio
  const [lyricsTitleDraft, setLyricsTitleDraft] = useState(savedUi.lyricsTitleDraft ?? '');
  const [lyricsTextDraft, setLyricsTextDraft] = useState(savedUi.lyricsTextDraft ?? '');
  const [bindLyricsToTrack, setBindLyricsToTrack] = useState(savedUi.bindLyricsToTrack ?? true);
  const [loadingTrackLyrics, setLoadingTrackLyrics] = useState(false);
  const [lyricsNotice, setLyricsNotice] = useState<string | null>(null);

  useEffect(() => {
    saveHostUiState(room.code, {
      activeTab,
      screenSubTab,
      lyricsTextDraft,
      lyricsTitleDraft,
      bindLyricsToTrack,
    });
  }, [room.code, activeTab, screenSubTab, lyricsTextDraft, lyricsTitleDraft, bindLyricsToTrack]);

  useEffect(() => {
    setGuestLimitInput(String(room.settings.maxTracksPerGuestSession ?? 0));
  }, [room.settings.maxTracksPerGuestSession]);

  const guestJoinUrl = `${window.location.origin}/?join=${encodeURIComponent(room.code)}`;
  const screenJoinUrl = room.screenCode
    ? `${window.location.origin}/?screen=${encodeURIComponent(room.screenCode)}`
    : '';

  const runHostAction = useCallback(
    async (id: string, fn: () => Promise<{ room: PublicRoomState }>) => {
      setBusyId(id);
      setActionError(null);
      try {
        const res = await fn();
        onRoomChange(res.room);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Не удалось выполнить действие');
      } finally {
        setBusyId(null);
      }
    },
    [onRoomChange]
  );

  const handleTrackEnded = useCallback(
    (trackId: string) => {
      advanceNextTrack(room.code, hostToken, trackId)
        .then((res) => onRoomChange(res.room))
        .catch(() => {
          // ignore transient end sync error
        });
    },
    [room.code, hostToken, onRoomChange]
  );

  const handleSkipNext = () => {
    runHostAction('next', () => advanceNextTrack(room.code, hostToken, room.nowPlaying?.id));
  };

  const handleSkipPrev = () => {
    runHostAction('prev', () => goPreviousTrack(room.code, hostToken));
  };

  const handleApprove = (trackId: string) => {
    runHostAction(trackId, () => approveTrack(room.code, trackId, hostToken));
  };

  const handleOpenRejectModal = (track: TrackItem, mode: 'reject' | 'edit' = 'reject') => {
    setRejectModalState({ track, mode });
  };

  const handleConfirmRejectModal = async (reason: string) => {
    if (!rejectModalState) return;
    const { track, mode } = rejectModalState;
    setBusyId(track.id);
    setActionError(null);
    try {
      const res =
        mode === 'edit'
          ? await updateRejectReason(room.code, track.id, hostToken, reason)
          : await rejectTrack(room.code, track.id, hostToken, reason || undefined);
      onRoomChange(res.room);
      setRejectModalState(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось отклонить трек');
    } finally {
      setBusyId(null);
    }
  };

  const handlePlayNow = (trackId: string) => {
    runHostAction(trackId, () => playTrackNow(room.code, trackId, hostToken));
  };

  const handleMove = (trackId: string, direction: 'up' | 'down') => {
    runHostAction(trackId, () => moveQueuedTrack(room.code, trackId, direction, hostToken));
  };

  const handleRemove = (trackId: string) => {
    runHostAction(trackId, () => removeTrack(room.code, trackId, hostToken));
  };

  const handleRequeue = (trackId: string) => {
    runHostAction(trackId, () => requeueTrack(room.code, trackId, hostToken));
  };

  const handleClearQueue = () => {
    runHostAction('clear', () => clearRoomQueue(room.code, hostToken));
  };

  const handleToggleModeration = () => {
    runHostAction('moderation-toggle', () =>
      updateRoomSettings(
        room.code,
        { moderationEnabled: !room.settings.moderationEnabled },
        hostToken
      )
    );
  };

  const handleChangeGuestTimeout = (sec: number) => {
    runHostAction(`timeout-${sec}`, () =>
      updateRoomSettings(room.code, { guestTimeoutSec: sec }, hostToken)
    );
  };

  const handleChangeGuestTrackLimit = (limit: number) => {
    const safeLimit = Math.max(0, Math.min(50, Math.round(limit)));
    setGuestLimitInput(String(safeLimit));
    setGuestLimitNotice(null);
    runHostAction(`guest-limit-${safeLimit}`, () =>
      updateRoomSettings(room.code, { maxTracksPerGuestSession: safeLimit }, hostToken)
    );
  };

  const handleResetGuestTrackCounters = async () => {
    setGuestLimitNotice(null);
    await runHostAction('reset-guest-limits', () => resetGuestLimits(room.code, hostToken));
    setGuestLimitNotice('Счётчики загруженных треков у активных гостей обнулены');
  };

  const handleUpdateScreenDisplay = (patch: Partial<ScreenDisplayConfig>) => {
    runHostAction('screen-display', () =>
      updateRoomSettings(room.code, { screenDisplay: patch }, hostToken)
    );
  };

  const handleUpdateScreenLayout = (patch: {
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
  }) => {
    runHostAction('screen-layout', () =>
      updateRoomSettings(room.code, { screenLayout: patch }, hostToken)
    );
  };

  const handleUpdateScreenEffects = (patch: Partial<ScreenEffectsConfig>) => {
    runHostAction('screen-effects', () =>
      updateRoomSettings(room.code, { screenEffects: patch }, hostToken)
    );
  };

  const handleUpdateCrossfade = (patch: Partial<CrossfadeSettings>) => {
    runHostAction('crossfade', () =>
      updateRoomSettings(room.code, { crossfade: patch }, hostToken)
    );
  };

  const handleLyricsOffsetChange = (offsetSec: number) => {
    updateRoomSettings(room.code, { lyricsOffsetSec: offsetSec }, hostToken)
      .then((res) => onRoomChange(res.room))
      .catch(() => {
        // ignore minor offset sync failure
      });
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === room.name) {
      setEditingName(false);
      setNameDraft(room.name);
      return;
    }
    await runHostAction('rename', () =>
      updateRoomSettings(room.code, { name: trimmed }, hostToken)
    );
    setEditingName(false);
  };

  const handleCopyGuestLink = async () => {
    try {
      await navigator.clipboard.writeText(guestJoinUrl);
      setCopiedGuest(true);
      setTimeout(() => setCopiedGuest(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyScreenLink = async () => {
    if (!screenJoinUrl) return;
    try {
      await navigator.clipboard.writeText(screenJoinUrl);
      setCopiedScreen(true);
      setTimeout(() => setCopiedScreen(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleLoadCurrentTrackLyricsToDraft = async () => {
    if (!room.nowPlaying) return;
    setLoadingTrackLyrics(true);
    setLyricsNotice(null);
    try {
      const res = await fetchTrackLyrics({
        title: room.nowPlaying.title,
        artist: room.nowPlaying.artist,
      });
      if (res.synced && res.lines.length > 0) {
        const formatted = res.lines
          .map((l) => {
            const m = Math.floor(l.time / 60)
              .toString()
              .padStart(2, '0');
            const s = (l.time % 60).toFixed(2).padStart(5, '0');
            return `[${m}:${s}] ${l.text}`;
          })
          .join('\n');
        setLyricsTextDraft(formatted);
        setLyricsTitleDraft(room.nowPlaying.title);
        setLyricsNotice(
          'Загружен синхронизированный текст текущего трека — можно отредактировать и вывести на экран'
        );
      } else if (res.plainLines.length > 0) {
        setLyricsTextDraft(res.plainLines.join('\n'));
        setLyricsTitleDraft(room.nowPlaying.title);
        setLyricsNotice('Загружен текст текущего трека');
      } else {
        setLyricsNotice('Автоматический текст не найден — введите или вставьте текст вручную');
      }
    } catch {
      setLyricsNotice('Не удалось загрузить текст');
    } finally {
      setLoadingTrackLyrics(false);
    }
  };

  const handlePushCustomLyricsToScreen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lyricsTextDraft.trim()) return;
    setLyricsNotice(null);
    await runHostAction('push-lyrics', () =>
      pushCustomLyrics(
        room.code,
        {
          rawText: lyricsTextDraft,
          title: lyricsTitleDraft.trim() || room.nowPlaying?.title || 'Текст от модератора',
          bindToCurrentTrack: bindLyricsToTrack,
        },
        hostToken
      )
    );
    setLyricsNotice('Текст выведен на экран и в караоке');
  };

  const handleClearCustomLyrics = async () => {
    setLyricsNotice(null);
    await runHostAction('clear-lyrics', () =>
      pushCustomLyrics(room.code, { rawText: null }, hostToken)
    );
    setLyricsNotice('Возвращён автоматический подбор текста');
  };

  const isPurePlayerMode =
    !room.screenDisplay.showLyrics && !room.screenDisplay.showQueue && !room.screenDisplay.showQr;
  const activeScreenEffects = room.screenEffects ?? DEFAULT_SCREEN_EFFECTS;
  const activeScreenLayout = room.screenLayout ?? DEFAULT_SCREEN_LAYOUT;
  const adaptivePalette = useAdaptiveTrackPalette(
    room.nowPlaying,
    Boolean(activeScreenLayout.adaptiveTheme)
  );
  const hostSiteAccent =
    adaptivePalette?.accent ??
    resolveThemeTokens(
      activeScreenLayout.globalTheme,
      activeScreenLayout.globalTheme,
      activeScreenLayout.customGlobalColors
    ).accent;
  const showSiteBackdrop =
    activeScreenEffects.type !== 'none' && activeScreenEffects.applyToSite !== false;

  return (
    <div className="min-h-screen bg-[#161513] text-[#EFE9DE] flex flex-col relative">
      {showSiteBackdrop ? (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <ScreenEffectsCanvas
            config={{
              ...activeScreenEffects,
              opacity: Math.max(0.25, Math.round(activeScreenEffects.opacity * 0.62 * 100) / 100),
            }}
            isPlaying={Boolean(room.nowPlaying)}
            accentColor={hostSiteAccent}
          />
        </div>
      ) : null}

      {/* Strict 3-Zone Top Bar Contract (64px) */}
      <header className="sticky top-0 z-30 bg-[#161513]/92 backdrop-blur-md border-b border-[#EFE9DE]/[0.08]">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={onLeaveHost}
            className="text-lg font-semibold leading-none text-[#EFE9DE] whitespace-nowrap shrink-0 hover:text-[#E5A94C] transition-colors duration-150"
          >
            Эфир
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-8 text-sm">
            <button
              type="button"
              onClick={() => setActiveTab('moderation')}
              className={`py-1 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'moderation'
                  ? 'border-[#E5A94C] text-[#EFE9DE] font-medium'
                  : 'border-transparent text-[#AAA398] hover:text-[#EFE9DE]'
              }`}
            >
              Модерация{room.pending.length > 0 ? ` (${room.pending.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`py-1 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'queue'
                  ? 'border-[#E5A94C] text-[#EFE9DE] font-medium'
                  : 'border-transparent text-[#AAA398] hover:text-[#EFE9DE]'
              }`}
            >
              Очередь{room.queue.length > 0 ? ` (${room.queue.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('screen')}
              className={`py-1 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 ${
                activeTab === 'screen'
                  ? 'border-[#E5A94C] text-[#EFE9DE] font-medium'
                  : 'border-transparent text-[#AAA398] hover:text-[#EFE9DE]'
              }`}
            >
              Экран и текст
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`py-1 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 ${
                activeTab === 'history'
                  ? 'border-[#E5A94C] text-[#EFE9DE] font-medium'
                  : 'border-transparent text-[#AAA398] hover:text-[#EFE9DE]'
              }`}
            >
              История
            </button>
            <button
              type="button"
              onClick={onSwitchToGuestPreview}
              className="py-1 border-b-2 border-transparent text-[#AAA398] hover:text-[#EFE9DE] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Экран гостя
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => openAddModal('search')}
              className="h-9 inline-flex items-center gap-2 px-4 rounded-lg bg-[#E5A94C] hover:bg-[#ECB96A] active:scale-[0.98] text-[#161513] font-medium text-sm transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              Добавить трек
            </button>
          </div>
        </div>
      </header>

      {/* Main Moderator Console */}
      <main className="relative z-10 flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Workspace Context Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 mb-6 border-b border-[#EFE9DE]/[0.08]">
          <div className="space-y-1">
            {editingName ? (
              <form onSubmit={handleSaveName} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={60}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  autoFocus
                  className="h-9 px-3 rounded-lg bg-[#1C1A18] border border-[#E5A94C]/60 text-base font-medium text-[#EFE9DE]"
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-lg bg-[#E5A94C] hover:bg-[#ECB96A] text-[#161513] text-xs font-medium whitespace-nowrap transition-colors"
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingName(false);
                    setNameDraft(room.name);
                  }}
                  className="h-9 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] text-xs text-[#AAA398] hover:text-[#EFE9DE] transition-colors"
                >
                  Отмена
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-medium text-[#EFE9DE]">{room.name}</h1>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(room.name);
                    setEditingName(true);
                  }}
                  aria-label="Переименовать комнату"
                  className="w-8 h-8 rounded-lg text-[#918B80] hover:text-[#EFE9DE] hover:bg-[#262421] flex items-center justify-center transition-colors"
                >
                  <Pencil className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs text-[#AAA398]">
              <span className="text-[#E5A94C] font-medium">Пульт модератора</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Гостей: {room.connectedGuests}</span>
              <span aria-hidden="true">·</span>
              <span className={room.screenOnline ? 'text-[#EFE9DE] font-medium' : 'text-[#918B80]'}>
                {room.screenOnline ? 'Второй экран подключён' : 'Экран не подключён (звук здесь)'}
              </span>
              <span aria-hidden="true">·</span>
              <span className={connected ? 'text-[#4CC38A]' : 'text-[#E5A94C]'}>
                {connected ? 'Онлайн' : 'Переподключение'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Quick Guest Auto-Kick Timer Selector */}
            <div className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-[#1C1A18] border border-[#EFE9DE]/[0.08] text-xs">
              <Clock className="w-4 h-4 text-[#918B80] shrink-0" strokeWidth={1.5} />
              <span className="text-[#AAA398] whitespace-nowrap">Выход гостя:</span>
              <select
                aria-label="Время автовыхода гостя"
                value={room.settings.guestTimeoutSec}
                onChange={(e) => handleChangeGuestTimeout(Number(e.target.value))}
                className="bg-transparent text-[#EFE9DE] font-mono tabular-nums font-medium cursor-pointer"
              >
                {TIMEOUT_PRESETS.map((p) => (
                  <option key={p.sec} value={p.sec} className="bg-[#1C1A18] text-[#EFE9DE]">
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Moderation Policy Toggle */}
            <button
              type="button"
              onClick={handleToggleModeration}
              disabled={busyId === 'moderation-toggle'}
              className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-[#1C1A18] hover:bg-[#262421] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#EFE9DE] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              {room.settings.moderationEnabled ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-[#E5A94C]" strokeWidth={1.5} />
                  <span>Модерация вкл</span>
                </>
              ) : (
                <>
                  <ShieldOff className="w-4 h-4 text-[#918B80]" strokeWidth={1.5} />
                  <span>Автодобавление</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Incoming Submission Banner */}
        {recentSubmissionAlert && activeTab !== 'moderation' ? (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#262421] border border-[#E5A94C]/35 text-sm">
            <p className="text-[#EFE9DE]">
              Новая заявка на модерацию:{' '}
              <span className="font-medium text-[#E5A94C]">{recentSubmissionAlert.trackTitle}</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('moderation');
                  onDismissAlert();
                }}
                className="h-8 px-3 rounded-lg bg-[#E5A94C] hover:bg-[#ECB96A] text-[#161513] font-medium text-xs whitespace-nowrap transition-colors"
              >
                Открыть модерацию
              </button>
              <button
                type="button"
                onClick={onDismissAlert}
                aria-label="Скрыть уведомление"
                className="w-8 h-8 rounded-lg text-[#918B80] hover:text-[#EFE9DE] flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>
        ) : null}

        {actionError ? (
          <div className="mb-6 flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#E5484D]/10 border border-[#E5484D]/35 text-sm text-[#F2B8B5]">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs underline whitespace-nowrap"
            >
              Скрыть
            </button>
          </div>
        ) : null}

        {/* 2-Column Main Console Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Column: Player / Remote Controller + Moderation / Queue / Screen Studio / History */}
          <div className="lg:col-span-8 space-y-6">
            <HostPlayer
              track={room.nowPlaying}
              nextTrack={room.queue[0] ?? null}
              queueLength={room.queue.length}
              hasPreviousTrack={room.history.some((t) => t.status === 'played')}
              remoteScreenActive={room.screenOnline}
              remoteTelemetry={screenTelemetry}
              crossfade={room.settings.crossfade}
              customLyrics={room.customLyrics}
              lyricsOffsetSec={room.lyricsOffsetSec}
              onLyricsOffsetChange={handleLyricsOffsetChange}
              onSendRemoteCommand={onSendRemoteCommand}
              onTrackEnded={handleTrackEnded}
              onSkipNext={handleSkipNext}
              onSkipPrev={handleSkipPrev}
              onOpenAddModal={() => openAddModal('search')}
              onOpenQrModal={() => setQrModalOpen(true)}
            />

            {/* Quick Screen Visibility Bar */}
            <section className="rounded-2xl bg-[#1C1A18] border border-[#EFE9DE]/[0.08] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#AAA398]">
                <Monitor className="w-4 h-4 text-[#918B80] shrink-0" strokeWidth={1.5} />
                <span className="font-medium text-[#EFE9DE]">На Экране</span>
                {activeTab !== 'screen' ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('screen')}
                    className="text-xs text-[#E5A94C] hover:underline underline-offset-2 whitespace-nowrap ml-1"
                  >
                    Сетка и темы
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateScreenDisplay({ showLyrics: !room.screenDisplay.showLyrics })
                  }
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-lg border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.screenDisplay.showLyrics
                      ? 'bg-[#262421] border-[#E5A94C]/45 text-[#EFE9DE]'
                      : 'bg-[#12110F] border-[#EFE9DE]/[0.08] text-[#918B80] hover:text-[#EFE9DE]'
                  }`}
                >
                  <Mic className="w-4 h-4 text-[#918B80]" strokeWidth={1.5} />
                  Текст
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateScreenDisplay({ showQueue: !room.screenDisplay.showQueue })
                  }
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-lg border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.screenDisplay.showQueue
                      ? 'bg-[#262421] border-[#E5A94C]/45 text-[#EFE9DE]'
                      : 'bg-[#12110F] border-[#EFE9DE]/[0.08] text-[#918B80] hover:text-[#EFE9DE]'
                  }`}
                >
                  <ListMusic className="w-4 h-4 text-[#918B80]" strokeWidth={1.5} />
                  Очередь
                </button>

                <button
                  type="button"
                  onClick={() => handleUpdateScreenDisplay({ showQr: !room.screenDisplay.showQr })}
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-lg border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.screenDisplay.showQr
                      ? 'bg-[#262421] border-[#E5A94C]/45 text-[#EFE9DE]'
                      : 'bg-[#12110F] border-[#EFE9DE]/[0.08] text-[#918B80] hover:text-[#EFE9DE]'
                  }`}
                >
                  <QrCode className="w-4 h-4 text-[#918B80]" strokeWidth={1.5} />
                  QR-код
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateCrossfade({ enabled: !room.settings.crossfade.enabled })
                  }
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-lg border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.settings.crossfade.enabled
                      ? 'bg-[#262421] border-[#E5A94C]/45 text-[#EFE9DE]'
                      : 'bg-[#12110F] border-[#EFE9DE]/[0.08] text-[#918B80] hover:text-[#EFE9DE]'
                  }`}
                >
                  <Waves className="w-4 h-4 text-[#918B80]" strokeWidth={1.5} />
                  {room.settings.crossfade.enabled
                    ? `Сведение ${room.settings.crossfade.durationSec} с`
                    : 'Без сведения'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('screen');
                    setScreenSubTab('effects');
                  }}
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-lg border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    (room.screenEffects?.type ?? 'none') !== 'none'
                      ? 'bg-[#262421] border-[#E5A94C]/45 text-[#EFE9DE]'
                      : 'bg-[#12110F] border-[#EFE9DE]/[0.08] text-[#918B80] hover:text-[#EFE9DE]'
                  }`}
                >
                  <Layers className="w-4 h-4 text-[#918B80]" strokeWidth={1.5} />
                  {(room.screenEffects?.type ?? 'none') !== 'none'
                    ? getScreenEffectLabel(room.screenEffects.type)
                    : 'Эффекты'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateScreenDisplay(
                      isPurePlayerMode
                        ? { showLyrics: true, showQueue: true, showQr: true }
                        : { showLyrics: false, showQueue: false, showQr: false }
                    )
                  }
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-lg border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    isPurePlayerMode
                      ? 'bg-[#E5A94C] border-[#E5A94C] text-[#161513]'
                      : 'bg-[#262421] hover:bg-[#312E2A] border-[#EFE9DE]/[0.10] text-[#EFE9DE]'
                  }`}
                >
                  <Monitor className="w-4 h-4" strokeWidth={1.5} />
                  {isPurePlayerMode ? 'Показать всё' : 'Только плеер'}
                </button>
              </div>
            </section>

            {/* Tabbed Moderator Workspace */}
            <section className="rounded-2xl bg-[#1C1A18] border border-[#EFE9DE]/[0.08] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EFE9DE]/[0.08] flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#12110F] border border-[#EFE9DE]/[0.08] overflow-x-auto max-w-full">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('moderation');
                      onDismissAlert();
                    }}
                    className={`h-8 px-3 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === 'moderation'
                        ? 'bg-[#262421] text-[#EFE9DE]'
                        : 'text-[#918B80] hover:text-[#EFE9DE]'
                    }`}
                  >
                    Модерация ({room.pending.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('queue')}
                    className={`h-8 px-3 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === 'queue'
                        ? 'bg-[#262421] text-[#EFE9DE]'
                        : 'text-[#918B80] hover:text-[#EFE9DE]'
                    }`}
                  >
                    Очередь ({room.queue.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('screen')}
                    className={`h-8 px-3 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                      activeTab === 'screen'
                        ? 'bg-[#262421] text-[#EFE9DE]'
                        : 'text-[#918B80] hover:text-[#EFE9DE]'
                    }`}
                  >
                    Экран и текст
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className={`h-8 px-3 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === 'history'
                        ? 'bg-[#262421] text-[#EFE9DE]'
                        : 'text-[#918B80] hover:text-[#EFE9DE]'
                    }`}
                  >
                    История ({room.history.length})
                  </button>
                </div>

                {activeTab === 'queue' ? (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openAddModal('playlist')}
                      className="h-8 inline-flex items-center gap-2 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.10] text-xs font-medium text-[#EFE9DE] transition-colors whitespace-nowrap"
                    >
                      <ListMusic className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                      Плейлист
                    </button>
                    {room.queue.length > 0 ? (
                      <button
                        type="button"
                        onClick={handleClearQueue}
                        disabled={busyId === 'clear'}
                        className="text-xs text-[#918B80] hover:text-[#E5484D] transition-colors whitespace-nowrap"
                      >
                        Очистить очередь
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* TAB 1: MODERATION INBOX */}
              {activeTab === 'moderation' ? (
                room.pending.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-2">
                    <p className="text-sm font-medium text-[#EFE9DE]">
                      Новых заявок на проверку пока нет
                    </p>
                    <p className="text-xs text-[#918B80] max-w-md mx-auto leading-relaxed">
                      Когда гости отправят песни по QR-коду, заявки появятся здесь. Одобренные треки встанут в очередь и предзагрузятся без паузы
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-[#EFE9DE]/[0.06]">
                    {room.pending.map((item) => (
                      <ModerationRow
                        key={item.id}
                        item={item}
                        busy={busyId === item.id}
                        onApprove={() => handleApprove(item.id)}
                        onReject={() => handleOpenRejectModal(item, 'reject')}
                      />
                    ))}
                  </ul>
                )
              ) : null}

              {/* TAB 2: APPROVED FIFO QUEUE */}
              {activeTab === 'queue' ? (
                room.queue.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-3">
                    <p className="text-sm font-medium text-[#EFE9DE]">Очередь пуста</p>
                    <p className="text-xs text-[#918B80] max-w-md mx-auto">
                      Первый трек в очереди предзагружается заранее, чтобы переключение шло без пауз
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => openAddModal('search')}
                        className="h-9 inline-flex items-center gap-2 px-4 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.10] text-xs font-medium text-[#EFE9DE] transition-colors"
                      >
                        <Plus className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                        Добавить трек вручную
                      </button>
                      <button
                        type="button"
                        onClick={() => openAddModal('playlist')}
                        className="h-9 inline-flex items-center gap-2 px-4 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.10] text-xs font-medium text-[#EFE9DE] transition-colors"
                      >
                        <ListMusic className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                        Загрузить плейлист
                      </button>
                    </div>
                  </div>
                ) : (
                  <ul className="divide-y divide-[#EFE9DE]/[0.06]">
                    {room.queue.map((item, idx) => (
                      <QueueRow
                        key={item.id}
                        item={item}
                        index={idx}
                        total={room.queue.length}
                        busy={busyId === item.id}
                        onPlayNow={() => handlePlayNow(item.id)}
                        onMoveUp={() => handleMove(item.id, 'up')}
                        onMoveDown={() => handleMove(item.id, 'down')}
                        onReject={
                          item.guestClientId && item.guestClientId !== 'host'
                            ? () => handleOpenRejectModal(item, 'reject')
                            : undefined
                        }
                        onRemove={() => handleRemove(item.id)}
                      />
                    ))}
                  </ul>
                )
              ) : null}

              {/* TAB 3: SCREEN LAYOUT, COLORS, AMBIENT EFFECTS & CUSTOM LYRICS STUDIO */}
              {activeTab === 'screen' ? (
                <div className="p-5 sm:p-6 space-y-6">
                  {/* Sub-Section Switcher */}
                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#12110F] border border-[#EFE9DE]/[0.08] overflow-x-auto max-w-full">
                    <button
                      type="button"
                      onClick={() => setScreenSubTab('layout')}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                        screenSubTab === 'layout'
                          ? 'bg-[#262421] text-[#EFE9DE]'
                          : 'text-[#918B80] hover:text-[#EFE9DE]'
                      }`}
                    >
                      Сетка, цвета и сведение
                    </button>
                    <button
                      type="button"
                      onClick={() => setScreenSubTab('effects')}
                      className={`h-8 inline-flex items-center gap-2 px-3 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                        screenSubTab === 'effects'
                          ? 'bg-[#262421] text-[#EFE9DE]'
                          : 'text-[#918B80] hover:text-[#EFE9DE]'
                      }`}
                    >
                      <Layers className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                      Эффекты экрана
                      {(room.screenEffects?.type ?? 'none') !== 'none' ? (
                        <span className="text-[#E5A94C]">
                          · {getScreenEffectLabel(room.screenEffects.type)}
                        </span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScreenSubTab('lyrics')}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                        screenSubTab === 'lyrics'
                          ? 'bg-[#262421] text-[#EFE9DE]'
                          : 'text-[#918B80] hover:text-[#EFE9DE]'
                      }`}
                    >
                      Текст и лимиты гостей
                    </button>
                  </div>

                  {screenSubTab === 'layout' ? (
                    <ScreenLayoutStudio
                      layout={room.screenLayout ?? DEFAULT_SCREEN_LAYOUT}
                      crossfade={room.settings.crossfade}
                      onUpdateLayout={handleUpdateScreenLayout}
                      onUpdateCrossfade={handleUpdateCrossfade}
                    />
                  ) : null}

                  {screenSubTab === 'effects' ? (
                    <ScreenEffectsStudio
                      effects={room.screenEffects ?? DEFAULT_SCREEN_EFFECTS}
                      globalThemeId={(room.screenLayout ?? DEFAULT_SCREEN_LAYOUT).globalTheme}
                      onUpdateEffects={handleUpdateScreenEffects}
                    />
                  ) : null}

                  {screenSubTab === 'lyrics' ? (
                    <div className="space-y-6">
                      {/* Custom Lyrics Composer -> Push to Screen */}
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <h3 className="text-sm font-medium text-[#EFE9DE]">
                              Редактор текста и вывод на Экран
                            </h3>
                            <p className="text-xs text-[#918B80] max-w-lg leading-relaxed">
                              Подготовьте текст песни или караоке в формате LRC с таймкодами, затем нажмите «Вывести на экран»
                            </p>
                          </div>

                          {room.nowPlaying ? (
                            <button
                              type="button"
                              onClick={handleLoadCurrentTrackLyricsToDraft}
                              disabled={loadingTrackLyrics}
                              className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#EFE9DE] transition-colors whitespace-nowrap shrink-0"
                            >
                              {loadingTrackLyrics ? (
                                <Loader2 className="w-4 h-4 animate-spin text-[#E5A94C]" strokeWidth={1.5} />
                              ) : (
                                <Download className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                              )}
                              Загрузить текст текущего трека
                            </button>
                          ) : null}
                        </div>

                        <form onSubmit={handlePushCustomLyricsToScreen} className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                              type="text"
                              maxLength={140}
                              value={lyricsTitleDraft}
                              onChange={(e) => setLyricsTitleDraft(e.target.value)}
                              placeholder="Заголовок текста (необязательно)"
                              className="h-10 px-3 rounded-lg bg-[#12110F] border border-[#EFE9DE]/[0.10] focus:border-[#E5A94C]/70 text-xs text-[#EFE9DE] placeholder:text-[#918B80]"
                            />

                            <label className="h-10 flex items-center gap-3 px-3 rounded-lg bg-[#12110F] border border-[#EFE9DE]/[0.08] text-xs text-[#AAA398] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={bindLyricsToTrack}
                                onChange={(e) => setBindLyricsToTrack(e.target.checked)}
                                className="accent-[#E5A94C] w-4 h-4 rounded"
                              />
                              <span>Сбросить при смене трека</span>
                            </label>
                          </div>

                          <textarea
                            rows={7}
                            value={lyricsTextDraft}
                            onChange={(e) => setLyricsTextDraft(e.target.value)}
                            placeholder={
                              'Текст песни или строки LRC:\n[00:12.50] Первая строка\n[00:17.10] Вторая строка'
                            }
                            className="w-full px-4 py-3 rounded-lg bg-[#12110F] border border-[#EFE9DE]/[0.10] focus:border-[#E5A94C]/70 text-xs font-mono text-[#EFE9DE] placeholder:text-[#918B80] leading-relaxed resize-y"
                          />

                          {lyricsNotice ? (
                            <p className="text-xs text-[#E5A94C]">{lyricsNotice}</p>
                          ) : null}

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <div className="text-xs text-[#918B80]">
                              {room.customLyrics ? (
                                <span className="text-[#E5A94C]">
                                  Сейчас на экране: «{room.customLyrics.title}»
                                </span>
                              ) : (
                                <span>Сейчас работает автоподбор текста</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {room.customLyrics ? (
                                <button
                                  type="button"
                                  onClick={handleClearCustomLyrics}
                                  disabled={busyId === 'clear-lyrics'}
                                  className="h-9 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#AAA398] hover:text-[#EFE9DE] transition-colors whitespace-nowrap"
                                >
                                  Вернуть авто-текст
                                </button>
                              ) : null}

                              <button
                                type="submit"
                                disabled={!lyricsTextDraft.trim() || busyId === 'push-lyrics'}
                                className="h-9 inline-flex items-center gap-2 px-4 rounded-lg bg-[#E5A94C] hover:bg-[#ECB96A] disabled:opacity-45 text-[#161513] font-medium text-xs transition-colors whitespace-nowrap"
                              >
                                <Send className="w-4 h-4" strokeWidth={1.5} />
                                Вывести на экран
                              </button>
                            </div>
                          </div>
                        </form>
                      </div>

                      {/* Guest Auto-Disconnect Timeout Configuration */}
                      <div className="pt-6 border-t border-[#EFE9DE]/[0.08] space-y-3">
                        <div>
                          <h3 className="text-sm font-medium text-[#EFE9DE]">
                            Автоотключение гостей по времени
                          </h3>
                          <p className="text-xs text-[#918B80] mt-1">
                            Неактивные гости отключаются по таймеру, чтобы не нагружать комнату, а их треки остаются в очереди
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {TIMEOUT_PRESETS.map((preset) => {
                            const active = room.settings.guestTimeoutSec === preset.sec;
                            return (
                              <button
                                key={preset.sec}
                                type="button"
                                onClick={() => handleChangeGuestTimeout(preset.sec)}
                                className={`h-9 px-3 rounded-lg border text-xs font-mono tabular-nums transition-colors duration-150 whitespace-nowrap ${
                                  active
                                    ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C] font-medium'
                                    : 'bg-[#12110F] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Per-Session Guest Track Limit Configuration */}
                      <div className="pt-6 border-t border-[#EFE9DE]/[0.08] space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-medium text-[#EFE9DE]">
                              Лимит треков на гостя за одну сессию
                            </h3>
                            <p className="text-xs text-[#918B80] mt-1 max-w-xl">
                              Ограничение хранится на сервере и привязано к сессии гостя — обновление страницы не сбрасывает счётчик
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busyId === 'reset-guest-limits'}
                            onClick={handleResetGuestTrackCounters}
                            className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#EFE9DE] transition-colors whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                            Сбросить счётчики
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {(
                            [
                              { value: 0, label: 'Без лимита' },
                              { value: 1, label: '1' },
                              { value: 2, label: '2' },
                              { value: 3, label: '3' },
                              { value: 5, label: '5' },
                              { value: 10, label: '10' },
                              { value: 15, label: '15' },
                              { value: 20, label: '20' },
                            ] as const
                          ).map((preset) => {
                            const active =
                              (room.settings.maxTracksPerGuestSession ?? 0) === preset.value;
                            return (
                              <button
                                key={preset.value}
                                type="button"
                                onClick={() => handleChangeGuestTrackLimit(preset.value)}
                                className={`h-9 px-3 rounded-lg border text-xs font-mono tabular-nums transition-colors duration-150 whitespace-nowrap ${
                                  active
                                    ? 'bg-[#E5A94C] text-[#161513] border-[#E5A94C] font-medium'
                                    : 'bg-[#12110F] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}

                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const num = Number(guestLimitInput);
                              if (Number.isFinite(num)) {
                                handleChangeGuestTrackLimit(num);
                              }
                            }}
                            className="inline-flex items-center gap-2 ml-auto"
                          >
                            <label
                              htmlFor="guest-track-limit-custom"
                              className="text-xs text-[#918B80]"
                            >
                              Своё
                            </label>
                            <input
                              id="guest-track-limit-custom"
                              type="number"
                              min={0}
                              max={50}
                              value={guestLimitInput}
                              onChange={(e) => setGuestLimitInput(e.target.value)}
                              className="w-16 h-9 px-3 rounded-lg bg-[#12110F] border border-[#EFE9DE]/[0.10] focus:border-[#E5A94C]/70 text-xs font-mono text-[#EFE9DE]"
                            />
                            <button
                              type="submit"
                              className="h-9 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#EFE9DE] transition-colors"
                            >
                              ОК
                            </button>
                          </form>
                        </div>

                        {guestLimitNotice ? (
                          <p className="text-xs text-[#4CC38A]">{guestLimitNotice}</p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* TAB 4: HISTORY */}
              {activeTab === 'history' ? (
                room.history.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-2">
                    <p className="text-sm font-medium text-[#EFE9DE]">История пока пуста</p>
                    <p className="text-xs text-[#918B80]">
                      Здесь отображаются прозвучавшие и отклонённые композиции этой комнаты
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-[#EFE9DE]/[0.06]">
                    {room.history.map((item) => (
                      <li
                        key={`${item.id}-${item.playedAt ?? item.rejectedAt ?? item.createdAt}`}
                        className="px-5 py-4 flex items-start sm:items-center gap-4 hover:bg-[#262421]/40 transition-colors"
                      >
                        <TrackCover
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-11 h-11 rounded-lg opacity-85 shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-medium text-[#EFE9DE] truncate">
                            {item.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#918B80]">
                            <span
                              className={
                                item.status === 'rejected' ? 'text-[#E5484D]' : 'text-[#4CC38A]'
                              }
                            >
                              {item.status === 'rejected' ? 'Отклонено' : 'Сыграно'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.providerLabel}</span>
                          </div>
                          {item.status === 'rejected' && item.rejectReason ? (
                            <p className="text-xs text-[#EFE9DE] bg-[#12110F] border border-[#E5484D]/30 rounded-lg px-3 py-2 break-words leading-relaxed">
                              <span className="text-[#F2B8B5] font-medium">Причина: </span>
                              {item.rejectReason}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.status === 'rejected' ? (
                            <button
                              type="button"
                              onClick={() => handleOpenRejectModal(item, 'edit')}
                              disabled={busyId === item.id}
                              title={
                                item.rejectReason
                                  ? 'Изменить комментарий к отклонению'
                                  : 'Написать причину отклонения гостю'
                              }
                              className="h-8 inline-flex items-center gap-2 px-3 rounded-lg bg-[#E5484D]/12 hover:bg-[#E5484D]/22 border border-[#E5484D]/30 text-xs font-medium text-[#F2B8B5] transition-colors whitespace-nowrap"
                            >
                              <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
                              <span className="hidden sm:inline">
                                {item.rejectReason ? 'Причина' : 'Написать причину'}
                              </span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => handleRequeue(item.id)}
                            disabled={busyId === item.id}
                            className="h-8 inline-flex items-center gap-2 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] text-xs font-medium text-[#EFE9DE] transition-colors whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                            В очередь
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </section>
          </div>

          {/* Side Rail: Screen Pairing Code + Guest QR Access */}
          <aside className="lg:col-span-4 rounded-2xl bg-[#1C1A18] border border-[#EFE9DE]/[0.08] overflow-hidden">
            {/* Block 1: Dedicated Second-Screen Pairing Code */}
            <div className="p-6 space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                  <h2 className="text-base font-medium text-[#EFE9DE]">
                    Второй экран (ТВ и колонки)
                  </h2>
                </div>
                <p className="text-xs text-[#918B80] leading-relaxed">
                  Откройте Эфир на втором устройстве и введите этот код — оно станет Экраном, а это устройство пультом
                </p>
              </div>

              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.08]">
                <div className="space-y-1">
                  <span className="block text-xs text-[#918B80]">Код Экрана</span>
                  <span className="font-mono text-lg font-medium tracking-[0.16em] text-[#E5A94C] tabular-nums">
                    {room.screenCode || '—'}
                  </span>
                </div>
                <span
                  className={`text-xs font-medium ${
                    room.screenOnline ? 'text-[#4CC38A]' : 'text-[#918B80]'
                  }`}
                >
                  {room.screenOnline ? 'Подключён' : 'Ожидание'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopyScreenLink}
                disabled={!screenJoinUrl}
                className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.10] shadow-[inset_0_1px_0_rgba(239,233,222,0.10)] text-xs font-medium text-[#EFE9DE] transition-colors whitespace-nowrap"
              >
                {copiedScreen ? (
                  <Check className="w-4 h-4 text-[#4CC38A]" strokeWidth={1.5} />
                ) : (
                  <Copy className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                )}
                {copiedScreen ? 'Ссылка для Экрана скопирована' : 'Скопировать ссылку для Экрана'}
              </button>
            </div>

            {/* Block 2: Guest QR Code */}
            <div className="p-6 border-t border-[#EFE9DE]/[0.08] space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-medium text-[#EFE9DE]">QR-код для гостей</h2>
                  <p className="text-xs text-[#918B80] mt-1 leading-relaxed">
                    Сессия: {formatTimeoutShort(room.settings.guestTimeoutSec)} ·{' '}
                    {(room.settings.maxTracksPerGuestSession ?? 0) > 0
                      ? `Лимит: ${room.settings.maxTracksPerGuestSession} трек.`
                      : 'Без лимита треков'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQrModalOpen(true)}
                  aria-label="Открыть QR на весь экран"
                  title="Крупный QR на экран"
                  className="w-9 h-9 rounded-lg bg-[#262421] hover:bg-[#312E2A] text-[#AAA398] hover:text-[#EFE9DE] flex items-center justify-center transition-colors shrink-0"
                >
                  <Maximize2 className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              <div className="flex justify-center py-1">
                <div className="p-3 rounded-xl bg-[#FAF7F2]">
                  <QrCodeCanvas value={guestJoinUrl} size={184} />
                </div>
              </div>

              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.08]">
                <span className="text-xs text-[#918B80]">Код для гостей</span>
                <span className="font-mono text-base font-medium tracking-[0.16em] text-[#EFE9DE] tabular-nums">
                  {room.code}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleCopyGuestLink}
                  className="h-10 inline-flex items-center justify-center gap-2 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#EFE9DE] transition-colors whitespace-nowrap"
                >
                  {copiedGuest ? (
                    <Check className="w-4 h-4 text-[#4CC38A]" strokeWidth={1.5} />
                  ) : (
                    <Copy className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                  )}
                  {copiedGuest ? 'Скопировано' : 'Ссылка'}
                </button>
                <button
                  type="button"
                  onClick={() => setQrModalOpen(true)}
                  className="h-10 inline-flex items-center justify-center gap-2 px-3 rounded-lg bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#EFE9DE] transition-colors whitespace-nowrap"
                >
                  <Maximize2 className="w-4 h-4 text-[#AAA398]" strokeWidth={1.5} />
                  На экран
                </button>
              </div>

              <button
                type="button"
                onClick={onSwitchToGuestPreview}
                className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-transparent hover:bg-[#262421] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#AAA398] hover:text-[#EFE9DE] transition-colors whitespace-nowrap"
              >
                <Smartphone className="w-4 h-4 text-[#918B80]" strokeWidth={1.5} />
                Проверить экран гостя здесь
              </button>
            </div>
          </aside>
        </div>
      </main>

      <AddTrackModal
        open={addModalOpen}
        initialMode={addModalMode}
        roomCode={room.code}
        hostToken={hostToken}
        onClose={() => setAddModalOpen(false)}
        onAdded={onRoomChange}
      />

      <QrModal
        open={qrModalOpen}
        roomName={room.name}
        roomCode={room.code}
        guestJoinUrl={guestJoinUrl}
        onClose={() => setQrModalOpen(false)}
      />

      <RejectTrackModal
        track={rejectModalState?.track ?? null}
        mode={rejectModalState?.mode ?? 'reject'}
        busy={Boolean(rejectModalState && busyId === rejectModalState.track.id)}
        onClose={() => setRejectModalState(null)}
        onConfirm={handleConfirmRejectModal}
      />
    </div>
  );
}

function ModerationRow({
  item,
  busy,
  onApprove,
  onReject,
}: {
  item: TrackItem;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <li className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-4 hover:bg-[#262421]/40 transition-colors">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <TrackCover
          src={item.thumbnailUrl}
          alt={item.title}
          className="w-12 h-12 rounded-lg mt-0.5"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium text-[#EFE9DE] truncate">{item.title}</p>
            {isSafeHttpUrl(item.url) ? (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Проверить ссылку"
                title="Открыть ссылку"
                className="text-[#918B80] hover:text-[#E5A94C] transition-colors shrink-0"
              >
                <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
              </a>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#918B80]">
            <span>{item.artist}</span>
            <span aria-hidden="true">·</span>
            <span>{item.providerLabel}</span>
            {item.durationText ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{item.durationText}</span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>{formatRelativeTime(item.createdAt)}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 sm:pl-2">
        <button
          type="button"
          onClick={onApprove}
          disabled={busy}
          className="h-9 flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#4CC38A]/14 hover:bg-[#4CC38A]/22 disabled:opacity-50 border border-[#4CC38A]/35 text-[#A7E6C6] text-xs font-medium transition-colors whitespace-nowrap"
        >
          <Check className="w-4 h-4" strokeWidth={1.5} />
          В очередь
        </button>
        <button
          type="button"
          onClick={onReject}
          disabled={busy}
          className="h-9 flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#E5484D]/12 hover:bg-[#E5484D]/22 disabled:opacity-50 border border-[#E5484D]/30 text-[#F2B8B5] text-xs font-medium transition-colors whitespace-nowrap"
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
          Отклонить
        </button>
      </div>
    </li>
  );
}

function QueueRow({
  item,
  index,
  total,
  busy,
  onPlayNow,
  onMoveUp,
  onMoveDown,
  onReject,
  onRemove,
}: {
  item: TrackItem;
  index: number;
  total: number;
  busy: boolean;
  onPlayNow: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onReject?: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="px-5 py-3 flex items-center gap-3 hover:bg-[#262421]/40 transition-colors">
      <span className="text-xs font-mono tabular-nums text-[#918B80] w-5 shrink-0">
        {index + 1}
      </span>

      <TrackCover src={item.thumbnailUrl} alt={item.title} className="w-11 h-11 rounded-lg" />

      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-[#EFE9DE] truncate">{item.title}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#918B80] mt-0.5">
          <span className="truncate max-w-[180px]">{item.artist}</span>
          <span aria-hidden="true">·</span>
          <span>{item.providerLabel}</span>
          {index === 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#E5A94C]">Следующий</span>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onPlayNow}
          disabled={busy}
          aria-label="Включить сейчас"
          title="Включить сейчас"
          className="w-8 h-8 rounded-lg bg-[#262421] hover:bg-[#E5A94C] hover:text-[#161513] text-[#EFE9DE] flex items-center justify-center transition-colors"
        >
          <Play className="w-4 h-4 fill-current" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={onMoveUp}
          disabled={busy || index === 0}
          aria-label="Поднять выше"
          title="Выше в очереди"
          className="w-8 h-8 rounded-lg bg-[#12110F] hover:bg-[#262421] disabled:opacity-30 text-[#AAA398] hover:text-[#EFE9DE] flex items-center justify-center transition-colors"
        >
          <ArrowUp className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={onMoveDown}
          disabled={busy || index === total - 1}
          aria-label="Опустить ниже"
          title="Ниже в очереди"
          className="w-8 h-8 rounded-lg bg-[#12110F] hover:bg-[#262421] disabled:opacity-30 text-[#AAA398] hover:text-[#EFE9DE] flex items-center justify-center transition-colors"
        >
          <ArrowDown className="w-4 h-4" strokeWidth={1.5} />
        </button>
        {onReject ? (
          <button
            type="button"
            onClick={onReject}
            disabled={busy}
            aria-label="Отклонить трек с комментарием"
            title="Отклонить с комментарием гостю"
            className="w-8 h-8 rounded-lg bg-[#E5484D]/12 hover:bg-[#E5484D]/25 text-[#F2B8B5] flex items-center justify-center transition-colors"
          >
            <Ban className="w-4 h-4" strokeWidth={1.5} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          aria-label="Удалить из очереди"
          title="Удалить без уведомления"
          className="w-8 h-8 rounded-lg bg-[#12110F] hover:bg-[#E5484D]/20 text-[#918B80] hover:text-[#F2B8B5] flex items-center justify-center transition-colors"
        >
          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
    </li>
  );
}
