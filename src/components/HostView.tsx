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
  Music2,
  Palette,
  Pencil,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Send,
  ShieldCheck,
  ShieldOff,
  SkipForward,
  Smartphone,
  Trash2,
  Users,
  Waves,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  resetSkipVotes,
  updateRejectReason,
  updateRoomSettings,
} from '../lib/api';
import {
  loadHostUiState,
  loadRecentRejectReasons,
  saveHostUiState,
  saveRecentRejectReason,
} from '../lib/storage';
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
import {
  MAX_REJECT_REASON_LEN,
  QUICK_REJECTION_REASONS,
  RejectTrackModal,
} from './RejectTrackModal';
import { ScreenEffectsCanvas } from './ScreenEffectsCanvas';
import { getScreenEffectLabel, ScreenEffectsStudio } from './ScreenEffectsStudio';
import { ScreenLayoutStudio } from './ScreenLayoutStudio';
import { TrackCover } from './TrackCover';

type ModeratorTab = 'moderation' | 'queue' | 'screen' | 'history';
type ScreenStudioSubTab = 'design' | 'music' | 'guests';
type DesignSectionSubTab = 'layout' | 'effects' | 'lyrics';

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
  const savedSubTab = savedUi.screenSubTab;
  const initialSettingsGroup: ScreenStudioSubTab =
    savedSubTab === 'music' || savedSubTab === 'guests' ? savedSubTab : 'design';
  const [screenSubTab, setScreenSubTab] = useState<ScreenStudioSubTab>(initialSettingsGroup);
  const [designSubTab, setDesignSubTab] = useState<DesignSectionSubTab>(
    savedSubTab === 'effects' || savedSubTab === 'lyrics' ? savedSubTab : 'layout'
  );
  const [skipVotesInput, setSkipVotesInput] = useState<string>(() =>
    String(room.settings.skipVotesRequired ?? 3)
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
  const [expandedCommentId, setExpandedCommentId] = useState<string | null>(null);
  const [recentRejectReasons, setRecentRejectReasons] = useState<string[]>(() =>
    loadRecentRejectReasons()
  );
  const [lastQuickRejected, setLastQuickRejected] = useState<TrackItem | null>(null);
  const quickRejectTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    setSkipVotesInput(String(room.settings.skipVotesRequired ?? 3));
  }, [room.settings.skipVotesRequired]);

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

  useEffect(() => {
    return () => {
      if (quickRejectTimerRef.current !== null) {
        window.clearTimeout(quickRejectTimerRef.current);
      }
    };
  }, []);

  const handleQuickReject = async (item: TrackItem) => {
    setBusyId(item.id);
    setActionError(null);
    try {
      const res = await rejectTrack(room.code, item.id, hostToken);
      onRoomChange(res.room);
      if (expandedCommentId === item.id) {
        setExpandedCommentId(null);
      }
      setLastQuickRejected({ ...item, status: 'rejected' });
      if (quickRejectTimerRef.current !== null) {
        window.clearTimeout(quickRejectTimerRef.current);
      }
      quickRejectTimerRef.current = window.setTimeout(() => {
        setLastQuickRejected(null);
      }, 14000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось отклонить трек');
    } finally {
      setBusyId(null);
    }
  };

  const handleInlineRejectWithComment = async (item: TrackItem, reason: string) => {
    const clean = reason.trim();
    setBusyId(item.id);
    setActionError(null);
    try {
      const res = await rejectTrack(room.code, item.id, hostToken, clean || undefined);
      onRoomChange(res.room);
      if (clean) {
        setRecentRejectReasons(saveRecentRejectReason(clean));
      }
      setExpandedCommentId(null);
      setLastQuickRejected(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось отклонить трек');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenRejectModal = (track: TrackItem, mode: 'reject' | 'edit' = 'reject') => {
    setRejectModalState({ track, mode });
  };

  const handleConfirmRejectModal = async (reason: string) => {
    if (!rejectModalState) return;
    const { track, mode } = rejectModalState;
    const clean = reason.trim();
    setBusyId(track.id);
    setActionError(null);
    try {
      const res =
        mode === 'edit'
          ? await updateRejectReason(room.code, track.id, hostToken, clean)
          : await rejectTrack(room.code, track.id, hostToken, clean || undefined);
      onRoomChange(res.room);
      if (clean) {
        setRecentRejectReasons(saveRecentRejectReason(clean));
      }
      if (lastQuickRejected?.id === track.id) {
        setLastQuickRejected(null);
      }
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

  const handleSetModerationEnabled = (enabled: boolean) => {
    if (room.settings.moderationEnabled === enabled) return;
    runHostAction('moderation-toggle', () =>
      updateRoomSettings(room.code, { moderationEnabled: enabled }, hostToken)
    );
  };

  const handleToggleModeration = () => {
    handleSetModerationEnabled(!room.settings.moderationEnabled);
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

  const handleChangeSkipVotesRequired = (count: number) => {
    const safeCount = Math.max(0, Math.min(50, Math.round(count)));
    setSkipVotesInput(String(safeCount));
    runHostAction(`skip-votes-${safeCount}`, () =>
      updateRoomSettings(room.code, { skipVotesRequired: safeCount }, hostToken)
    );
  };

  const handleResetSkipVotes = () => {
    runHostAction('reset-skip-votes', () => resetSkipVotes(room.code, hostToken));
  };

  const handleTogglePreventDuplicates = () => {
    const next = !(room.settings.preventDuplicates ?? true);
    runHostAction('prevent-duplicates', () =>
      updateRoomSettings(room.code, { preventDuplicates: next }, hostToken)
    );
  };

  const handleApplyPartyPreset = (preset: 'karaoke' | 'dance' | 'chill') => {
    if (preset === 'karaoke') {
      runHostAction('preset-karaoke', () =>
        updateRoomSettings(
          room.code,
          {
            crossfade: { enabled: true, durationSec: 4 },
            screenDisplay: { showLyrics: true, showQueue: true, showQr: true, showSkipVotes: true, showReactions: true },
            screenLayout: {
              slots: { main: 'lyrics', topRight: 'player', bottomLeft: 'queue', bottomRight: 'qr' },
              beatSync: true,
            },
            screenEffects: { type: 'bokeh', intensity: 'low' },
          },
          hostToken
        )
      );
    } else if (preset === 'dance') {
      runHostAction('preset-dance', () =>
        updateRoomSettings(
          room.code,
          {
            crossfade: { enabled: true, durationSec: 6 },
            screenDisplay: { showLyrics: false, showQueue: true, showQr: true, showSkipVotes: true, showReactions: true },
            screenLayout: {
              slots: { main: 'player', topRight: 'queue', bottomLeft: 'qr', bottomRight: 'none' },
              beatSync: true,
              adaptiveTheme: true,
            },
            screenEffects: { type: 'ambient-glow', intensity: 'high' },
          },
          hostToken
        )
      );
    } else {
      runHostAction('preset-chill', () =>
        updateRoomSettings(
          room.code,
          {
            crossfade: { enabled: true, durationSec: 8 },
            screenDisplay: { showLyrics: false, showQueue: true, showQr: true, showSkipVotes: false, showReactions: false },
            screenLayout: {
              slots: { main: 'player', topRight: 'queue', bottomLeft: 'qr', bottomRight: 'none' },
              beatSync: false,
            },
            screenEffects: { type: 'dust', intensity: 'low' },
          },
          hostToken
        )
      );
    }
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
  const hostResolvedTheme = resolveThemeTokens(
    activeScreenLayout.globalTheme,
    activeScreenLayout.globalTheme,
    activeScreenLayout.customGlobalColors
  );
  const hostSiteAccent = adaptivePalette?.accent ?? hostResolvedTheme.accent;
  const hostSiteSecondary = adaptivePalette?.accentSecondary ?? hostResolvedTheme.accentSecondary;
  const rejectedHistoryCount = room.history.filter((item) => item.status === 'rejected').length;
  const showSiteBackdrop =
    activeScreenEffects.type !== 'none' && activeScreenEffects.applyToSite !== false;

  return (
    <div className="min-h-screen text-[#F5F5F7] flex flex-col relative">
      {showSiteBackdrop ? (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <ScreenEffectsCanvas
            config={{
              ...activeScreenEffects,
              opacity: Math.max(0.25, Math.round(activeScreenEffects.opacity * 0.62 * 100) / 100),
            }}
            isPlaying={Boolean(room.nowPlaying)}
            accentColor={hostSiteAccent}
            accentSecondary={hostSiteSecondary}
          />
        </div>
      ) : null}

      {/* Strict 3-Zone Top Bar Contract (64px) */}
      <header className="sticky top-0 z-30 bg-[#0B0B0D]/84 backdrop-blur-md border-b border-[#F5F5F7]/[0.08]">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={onLeaveHost}
            className="font-[var(--font-display)] text-base sm:text-lg font-semibold tracking-tight leading-none text-[#F5F5F7] whitespace-nowrap shrink-0 hover:text-[#F5F5F7] transition-colors duration-150"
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
                  ? 'border-[#F5F5F7] text-[#F5F5F7] font-medium'
                  : 'border-transparent text-[#A6A6AE] hover:text-[#F5F5F7]'
              }`}
            >
              Модерация{room.pending.length > 0 ? ` (${room.pending.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`py-1 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'queue'
                  ? 'border-[#F5F5F7] text-[#F5F5F7] font-medium'
                  : 'border-transparent text-[#A6A6AE] hover:text-[#F5F5F7]'
              }`}
            >
              Очередь{room.queue.length > 0 ? ` (${room.queue.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('screen')}
              className={`py-1 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 ${
                activeTab === 'screen'
                  ? 'border-[#F5F5F7] text-[#F5F5F7] font-medium'
                  : 'border-transparent text-[#A6A6AE] hover:text-[#F5F5F7]'
              }`}
            >
              Экран и текст
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`py-1 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 ${
                activeTab === 'history'
                  ? 'border-[#F5F5F7] text-[#F5F5F7] font-medium'
                  : 'border-transparent text-[#A6A6AE] hover:text-[#F5F5F7]'
              }`}
            >
              История
            </button>
            <button
              type="button"
              onClick={onSwitchToGuestPreview}
              className="py-1 border-b-2 border-transparent text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Экран гостя
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => openAddModal('search')}
              className="h-9 inline-flex items-center gap-2 px-4 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] active:scale-[0.98] text-[#0B0B0D] font-medium text-sm transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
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
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 mb-6 border-b border-[#F5F5F7]/[0.08]">
          <div className="space-y-1">
            {editingName ? (
              <form onSubmit={handleSaveName} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={60}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  autoFocus
                  className="h-9 px-3 rounded-xl bg-[#131316] border border-[#F5F5F7]/60 text-base font-medium text-[#F5F5F7]"
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] text-[#0B0B0D] text-xs font-medium whitespace-nowrap transition-colors"
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingName(false);
                    setNameDraft(room.name);
                  }}
                  className="h-9 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] text-xs text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors"
                >
                  Отмена
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-medium text-[#F5F5F7]">{room.name}</h1>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(room.name);
                    setEditingName(true);
                  }}
                  aria-label="Переименовать комнату"
                  className="w-8 h-8 rounded-xl text-[#7C7C85] hover:text-[#F5F5F7] hover:bg-[#1C1C20] flex items-center justify-center transition-colors"
                >
                  <Pencil className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs text-[#A6A6AE]">
              <span className="text-[#F5F5F7] font-medium">Пульт модератора</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Гостей: {room.connectedGuests}</span>
              <span aria-hidden="true">·</span>
              <span className={room.screenOnline ? 'text-[#F5F5F7] font-medium' : 'text-[#7C7C85]'}>
                {room.screenOnline ? 'Второй экран подключён' : 'Экран не подключён (звук здесь)'}
              </span>
              <span aria-hidden="true">·</span>
              <span className={connected ? 'text-[#4CC38A]' : 'text-[#F5F5F7]'}>
                {connected ? 'Онлайн' : 'Переподключение'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Quick Guest Auto-Kick Timer Selector */}
            <div className="h-9 inline-flex items-center gap-2 px-3 rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.08] text-xs">
              <Clock className="w-4 h-4 text-[#7C7C85] shrink-0" strokeWidth={1.5} />
              <span className="text-[#A6A6AE] whitespace-nowrap">Выход гостя:</span>
              <select
                aria-label="Время автовыхода гостя"
                value={room.settings.guestTimeoutSec}
                onChange={(e) => handleChangeGuestTimeout(Number(e.target.value))}
                className="bg-transparent text-[#F5F5F7] font-mono tabular-nums font-medium cursor-pointer"
              >
                {TIMEOUT_PRESETS.map((p) => (
                  <option key={p.sec} value={p.sec} className="bg-[#131316] text-[#F5F5F7]">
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
              className="h-9 inline-flex items-center gap-2 px-3 rounded-xl bg-[#131316] hover:bg-[#1C1C20] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              {room.settings.moderationEnabled ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-[#F5F5F7]" strokeWidth={1.5} />
                  <span>Модерация вкл</span>
                </>
              ) : (
                <>
                  <ShieldOff className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
                  <span>Автодобавление</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* High-Contrast Incoming Moderation Banner when viewing another tab */}
        {(recentSubmissionAlert || room.pending.length > 0) && activeTab !== 'moderation' ? (
          <div className="motion-scale-in mb-6 flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 rounded-3xl bg-[#1C1C20] border border-[#F5F5F7]/28 text-sm">
            <div className="flex items-center gap-3 min-w-0">
              <span className="min-w-[32px] h-8 px-2.5 rounded-full bg-[#F5F5F7] text-[#0B0B0D] font-mono tabular-nums text-xs font-bold inline-flex items-center justify-center shrink-0">
                {room.pending.length}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F5F5F7] truncate">
                  {recentSubmissionAlert
                    ? `Новая заявка: ${recentSubmissionAlert.trackTitle}`
                    : `${room.pending.length} ${formatPendingRequestLabel(room.pending.length)}`}
                </p>
                {recentSubmissionAlert && room.pending.length > 1 ? (
                  <p className="text-xs text-[#A6A6AE] tabular-nums">
                    Всего на проверке: {room.pending.length}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('moderation');
                  onDismissAlert();
                }}
                className="h-10 px-4 rounded-full bg-[#F5F5F7] hover:bg-[#FFFFFF] active:scale-[0.98] text-[#0B0B0D] font-semibold text-xs whitespace-nowrap transition-[background-color,transform] duration-150"
              >
                Открыть модерацию
              </button>
              {recentSubmissionAlert ? (
                <button
                  type="button"
                  onClick={onDismissAlert}
                  aria-label="Скрыть уведомление"
                  className="w-10 h-10 rounded-full text-[#A6A6AE] hover:text-[#F5F5F7] hover:bg-[#26262C] flex items-center justify-center transition-colors duration-150"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {actionError ? (
          <div className="mb-6 flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#E5535B]/10 border border-[#E5535B]/35 text-sm text-[#F4B8BC]">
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
              onUpdateCrossfade={handleUpdateCrossfade}
              skipVote={room.skipVote}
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
            <section className="rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#A6A6AE]">
                <Monitor className="w-4 h-4 text-[#7C7C85] shrink-0" strokeWidth={1.5} />
                <span className="font-medium text-[#F5F5F7]">На Экране</span>
                {activeTab !== 'screen' ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('screen')}
                    className="text-xs text-[#F5F5F7] hover:underline underline-offset-2 whitespace-nowrap ml-1"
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
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.screenDisplay.showLyrics
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#F5F5F7]'
                      : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Mic className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
                  Текст
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateScreenDisplay({ showQueue: !room.screenDisplay.showQueue })
                  }
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.screenDisplay.showQueue
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#F5F5F7]'
                      : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                  }`}
                >
                  <ListMusic className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
                  Очередь
                </button>

                <button
                  type="button"
                  onClick={() => handleUpdateScreenDisplay({ showQr: !room.screenDisplay.showQr })}
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.screenDisplay.showQr
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#F5F5F7]'
                      : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                  }`}
                >
                  <QrCode className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
                  QR-код
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateScreenDisplay({
                      showSkipVotes: !(room.screenDisplay.showSkipVotes ?? true),
                    })
                  }
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.screenDisplay.showSkipVotes !== false
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#F5F5F7]'
                      : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                  }`}
                >
                  <SkipForward className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
                  Голоса
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateScreenDisplay({
                      showReactions: !(room.screenDisplay.showReactions ?? true),
                    })
                  }
                  className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.screenDisplay.showReactions !== false
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#F5F5F7]'
                      : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                  }`}
                >
                  <span aria-hidden="true">🔥</span>
                  Реакции
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateCrossfade({ enabled: !room.settings.crossfade.enabled })
                  }
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    room.settings.crossfade.enabled
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#F5F5F7]'
                      : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Waves className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
                  {room.settings.crossfade.enabled
                    ? `Сведение ${room.settings.crossfade.durationSec} с`
                    : 'Без сведения'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('screen');
                    setScreenSubTab('design');
                    setDesignSubTab('effects');
                  }}
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    (room.screenEffects?.type ?? 'none') !== 'none'
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#F5F5F7]'
                      : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Layers className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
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
                  className={`h-8 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                    isPurePlayerMode
                      ? 'bg-[#F5F5F7] border-[#F5F5F7] text-[#0B0B0D]'
                      : 'bg-[#1C1C20] hover:bg-[#26262C] border-[#F5F5F7]/[0.10] text-[#F5F5F7]'
                  }`}
                >
                  <Monitor className="w-4 h-4" strokeWidth={1.5} />
                  {isPurePlayerMode ? 'Показать всё' : 'Только плеер'}
                </button>
              </div>
            </section>

            {/* Tabbed Moderator Workspace */}
            <section className="rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#F5F5F7]/[0.08] flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#060607] border border-[#F5F5F7]/[0.09] overflow-x-auto max-w-full">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('moderation');
                      onDismissAlert();
                    }}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      activeTab === 'moderation'
                        ? 'bg-[#F5F5F7] text-[#0B0B0D]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    <span>Модерация</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        activeTab === 'moderation'
                          ? 'text-[#0B0B0D]'
                          : room.pending.length > 0
                            ? 'text-[#F5F5F7]'
                            : 'text-[#7C7C85]'
                      }`}
                    >
                      {room.pending.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('queue')}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      activeTab === 'queue'
                        ? 'bg-[#F5F5F7] text-[#0B0B0D]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    <span>Очередь</span>
                    <span
                      className={`font-mono tabular-nums ${
                        activeTab === 'queue' ? 'text-[#0B0B0D]/75' : 'text-[#7C7C85]'
                      }`}
                    >
                      {room.queue.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('screen')}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                      activeTab === 'screen'
                        ? 'bg-[#F5F5F7] text-[#0B0B0D]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Настройки
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      activeTab === 'history'
                        ? 'bg-[#F5F5F7] text-[#0B0B0D]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    <span>История</span>
                    <span
                      className={`font-mono tabular-nums ${
                        activeTab === 'history' ? 'text-[#0B0B0D]/75' : 'text-[#7C7C85]'
                      }`}
                    >
                      {room.history.length}
                    </span>
                  </button>
                </div>

                {activeTab === 'queue' ? (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openAddModal('playlist')}
                      className="h-8 inline-flex items-center gap-2 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.10] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
                    >
                      <ListMusic className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                      Плейлист
                    </button>
                    {room.queue.length > 0 ? (
                      <button
                        type="button"
                        onClick={handleClearQueue}
                        disabled={busyId === 'clear'}
                        className="text-xs text-[#7C7C85] hover:text-[#E5535B] transition-colors whitespace-nowrap"
                      >
                        Очистить очередь
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* TAB 1: MODERATION INBOX */}
              {activeTab === 'moderation' ? (
                <div>
                  {/* High-Contrast Pending Counter + Mode Switch */}
                  <div
                    className={`px-5 py-4 border-b border-[#F5F5F7]/[0.08] flex flex-wrap items-center justify-between gap-4 transition-colors duration-200 ${
                      room.pending.length > 0 ? 'bg-[#1C1C20]/75' : 'bg-[#0B0B0D]/60'
                    }`}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div
                        className={`min-w-[48px] h-12 px-3 rounded-2xl flex items-center justify-center font-mono tabular-nums text-xl font-bold shrink-0 transition-colors duration-200 ${
                          room.pending.length > 0
                            ? 'bg-[#F5F5F7] text-[#060607]'
                            : 'bg-[#060607] border border-[#F5F5F7]/[0.08] text-[#7C7C85]'
                        }`}
                      >
                        {room.pending.length}
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-[#F5F5F7] truncate">
                          {room.pending.length > 0
                            ? `${room.pending.length} ${formatPendingRequestLabel(room.pending.length)}`
                            : 'Заявок на проверке нет'}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#A6A6AE]">
                          <span className="tabular-nums">В очереди: {room.queue.length}</span>
                          {rejectedHistoryCount > 0 ? (
                            <>
                              <span className="text-[#7C7C85]" aria-hidden="true">
                                ·
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTab('history')}
                                className="text-[#F4B8BC] hover:text-[#F5F5F7] transition-colors tabular-nums"
                              >
                                Отклонено: {rejectedHistoryCount}
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Connected Segmented Switch: Manual Moderation vs Auto-Approve */}
                    <div
                      role="group"
                      aria-label="Режим приёма заявок"
                      className="inline-flex items-center gap-1 p-1 rounded-full bg-[#060607] border border-[#F5F5F7]/[0.10] shrink-0"
                    >
                      <button
                        type="button"
                        disabled={busyId === 'moderation-toggle'}
                        onClick={() => handleSetModerationEnabled(true)}
                        className={`h-9 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap inline-flex items-center gap-1.5 ${
                          room.settings.moderationEnabled
                            ? 'bg-[#F5F5F7] text-[#060607]'
                            : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Ручная проверка
                      </button>
                      <button
                        type="button"
                        disabled={busyId === 'moderation-toggle'}
                        onClick={() => handleSetModerationEnabled(false)}
                        className={`h-9 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap inline-flex items-center gap-1.5 ${
                          !room.settings.moderationEnabled
                            ? 'bg-[#F5F5F7] text-[#060607]'
                            : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                        }`}
                      >
                        <ShieldOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Автодобавление
                      </button>
                    </div>
                  </div>

                  {/* Quick Post-Reject Comment Strip (if rejected in 1 tap without a note) */}
                  <AnimatePresence initial={false}>
                    {lastQuickRejected ? (
                      <motion.div
                        key={lastQuickRejected.id}
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="px-5 py-3 bg-[#E5535B]/10 border-b border-[#E5535B]/25 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 text-xs">
                          <span className="text-[#F4B8BC] font-medium">Трек отклонён: </span>
                          <span className="text-[#F5F5F7] font-medium">
                            «{lastQuickRejected.title}»
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenRejectModal(lastQuickRejected, 'edit')}
                            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-full bg-[#1C1C20] hover:bg-[#26262C] border border-[#E5535B]/40 text-xs font-medium text-[#F5F5F7] transition-colors duration-150 whitespace-nowrap"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-[#F4B8BC]" strokeWidth={1.5} />
                            Дописать комментарий гостю
                          </button>
                          <button
                            type="button"
                            onClick={() => setLastQuickRejected(null)}
                            aria-label="Скрыть"
                            className="w-9 h-9 rounded-full text-[#A6A6AE] hover:text-[#F5F5F7] hover:bg-[#1C1C20] flex items-center justify-center transition-colors duration-150"
                          >
                            <X className="w-4 h-4" strokeWidth={1.5} />
                          </button>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>

                  {room.pending.length === 0 ? (
                    <div className="px-6 py-12 text-center space-y-2">
                      <p className="text-sm font-medium text-[#F5F5F7]">
                        {room.settings.moderationEnabled
                          ? 'Новых заявок на проверку пока нет'
                          : 'Включено автодобавление: треки гостей идут сразу в очередь'}
                      </p>
                      <p className="text-xs text-[#7C7C85] max-w-md mx-auto leading-relaxed">
                        {room.settings.moderationEnabled
                          ? 'Когда гости отправят песни по QR-коду, карточки появятся здесь для одобрения в 1 тап или отклонения с комментарием'
                          : 'Переключите на «Ручная проверка», чтобы проверять каждый трек перед попаданием в эфир'}
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#F5F5F7]/[0.06]">
                      <AnimatePresence initial={false}>
                        {room.pending.map((item, index) => (
                          <ModerationRow
                            key={item.id}
                            item={item}
                            index={index}
                            busy={busyId === item.id}
                            commentOpen={expandedCommentId === item.id}
                            recentReasons={recentRejectReasons}
                            onToggleComment={() =>
                              setExpandedCommentId((prev) => (prev === item.id ? null : item.id))
                            }
                            onApprove={() => handleApprove(item.id)}
                            onQuickReject={() => handleQuickReject(item)}
                            onSubmitRejectComment={(reason) =>
                              handleInlineRejectWithComment(item, reason)
                            }
                          />
                        ))}
                      </AnimatePresence>
                    </ul>
                  )}
                </div>
              ) : null}

              {/* TAB 2: APPROVED FIFO QUEUE */}
              {activeTab === 'queue' ? (
                room.queue.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-3">
                    <p className="text-sm font-medium text-[#F5F5F7]">Очередь пуста</p>
                    <p className="text-xs text-[#7C7C85] max-w-md mx-auto">
                      Первый трек в очереди предзагружается заранее, чтобы переключение шло без пауз
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => openAddModal('search')}
                        className="h-9 inline-flex items-center gap-2 px-4 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.10] text-xs font-medium text-[#F5F5F7] transition-colors"
                      >
                        <Plus className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                        Добавить трек вручную
                      </button>
                      <button
                        type="button"
                        onClick={() => openAddModal('playlist')}
                        className="h-9 inline-flex items-center gap-2 px-4 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.10] text-xs font-medium text-[#F5F5F7] transition-colors"
                      >
                        <ListMusic className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                        Загрузить плейлист
                      </button>
                    </div>
                  </div>
                ) : (
                  <ul className="divide-y divide-[#F5F5F7]/[0.06]">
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

              {/* TAB 3: GROUPED MODERATOR SETTINGS (DESIGN / MUSIC / GUESTS) */}
              {activeTab === 'screen' ? (
                <div className="p-5 sm:p-6 space-y-5">
                  {/* Primary 3-Group Settings Switcher */}
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
                    {(
                      [
                        { id: 'design', label: 'Дизайн', icon: Palette },
                        { id: 'music', label: 'Музыка', icon: Music2 },
                        { id: 'guests', label: 'Гости', icon: Users },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => {
                      const active = screenSubTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setScreenSubTab(id)}
                          className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors duration-150 whitespace-nowrap ${
                            active
                              ? 'bg-[#F5F5F7] text-[#0B0B0D] font-semibold'
                              : 'text-[#A6A6AE] hover:text-[#F5F5F7] hover:bg-[#131316]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* GROUP 1: DESIGN (Layout, Themes, Section Styles, Ambient Effects, Custom Lyrics) */}
                  {screenSubTab === 'design' ? (
                    <div className="space-y-5">
                      {/* 1-Click Party Mode Presets */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] px-3.5 py-2.5">
                        <span className="text-xs text-[#A6A6AE] whitespace-nowrap">
                          Режимы вечеринки:
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === 'preset-karaoke'}
                            onClick={() => handleApplyPartyPreset('karaoke')}
                            className="h-7 px-3 rounded-lg bg-[#131316] hover:bg-[#1C1C20] border border-[#F5F5F7]/[0.09] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
                          >
                            🎤 Караоке
                          </button>
                          <button
                            type="button"
                            disabled={busyId === 'preset-dance'}
                            onClick={() => handleApplyPartyPreset('dance')}
                            className="h-7 px-3 rounded-lg bg-[#131316] hover:bg-[#1C1C20] border border-[#F5F5F7]/[0.09] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
                          >
                            ⚡ Танцпол
                          </button>
                          <button
                            type="button"
                            disabled={busyId === 'preset-chill'}
                            onClick={() => handleApplyPartyPreset('chill')}
                            className="h-7 px-3 rounded-lg bg-[#131316] hover:bg-[#1C1C20] border border-[#F5F5F7]/[0.09] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
                          >
                            🌙 Чилл / Фон
                          </button>
                        </div>
                      </div>

                      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#060607] border border-[#F5F5F7]/[0.08] overflow-x-auto max-w-full">
                        <button
                          type="button"
                          onClick={() => setDesignSubTab('layout')}
                          className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                            designSubTab === 'layout'
                              ? 'bg-[#1C1C20] text-[#F5F5F7]'
                              : 'text-[#7C7C85] hover:text-[#F5F5F7]'
                          }`}
                        >
                          Сетка и стили
                        </button>
                        <button
                          type="button"
                          onClick={() => setDesignSubTab('effects')}
                          className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                            designSubTab === 'effects'
                              ? 'bg-[#1C1C20] text-[#F5F5F7]'
                              : 'text-[#7C7C85] hover:text-[#F5F5F7]'
                          }`}
                        >
                          <Layers className="w-3.5 h-3.5 text-[#A6A6AE]" strokeWidth={1.5} />
                          Эффекты экрана
                          {(room.screenEffects?.type ?? 'none') !== 'none' ? (
                            <span className="text-[#F5F5F7]">
                              · {getScreenEffectLabel(room.screenEffects.type)}
                            </span>
                          ) : null}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDesignSubTab('lyrics')}
                          className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                            designSubTab === 'lyrics'
                              ? 'bg-[#1C1C20] text-[#F5F5F7]'
                              : 'text-[#7C7C85] hover:text-[#F5F5F7]'
                          }`}
                        >
                          Текст на экран
                        </button>
                      </div>

                      {designSubTab === 'layout' ? (
                        <ScreenLayoutStudio
                          mode="design"
                          layout={room.screenLayout ?? DEFAULT_SCREEN_LAYOUT}
                          crossfade={room.settings.crossfade}
                          onUpdateLayout={handleUpdateScreenLayout}
                          onUpdateCrossfade={handleUpdateCrossfade}
                        />
                      ) : null}

                      {designSubTab === 'effects' ? (
                        <ScreenEffectsStudio
                          effects={room.screenEffects ?? DEFAULT_SCREEN_EFFECTS}
                          globalThemeId={(room.screenLayout ?? DEFAULT_SCREEN_LAYOUT).globalTheme}
                          onUpdateEffects={handleUpdateScreenEffects}
                        />
                      ) : null}

                      {designSubTab === 'lyrics' ? (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <h3 className="text-sm font-medium text-[#F5F5F7]">
                                Редактор текста и вывод на Экран
                              </h3>
                              <p className="text-xs text-[#7C7C85] max-w-lg leading-relaxed">
                                Подготовьте текст песни или караоке в формате LRC с таймкодами, затем нажмите «Вывести на экран»
                              </p>
                            </div>

                            {room.nowPlaying ? (
                              <button
                                type="button"
                                onClick={handleLoadCurrentTrackLyricsToDraft}
                                disabled={loadingTrackLyrics}
                                className="h-9 inline-flex items-center gap-2 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0"
                              >
                                {loadingTrackLyrics ? (
                                  <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F7]" strokeWidth={1.5} />
                                ) : (
                                  <Download className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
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
                                className="h-10 px-3 rounded-xl bg-[#060607] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-xs text-[#F5F5F7] placeholder:text-[#7C7C85]"
                              />

                              <label className="h-10 flex items-center gap-3 px-3 rounded-xl bg-[#060607] border border-[#F5F5F7]/[0.08] text-xs text-[#A6A6AE] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={bindLyricsToTrack}
                                  onChange={(e) => setBindLyricsToTrack(e.target.checked)}
                                  className="accent-[#F5F5F7] w-4 h-4 rounded"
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
                              className="w-full px-4 py-3 rounded-xl bg-[#060607] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-xs font-mono text-[#F5F5F7] placeholder:text-[#7C7C85] leading-relaxed resize-y"
                            />

                            {lyricsNotice ? (
                              <p className="text-xs text-[#F5F5F7]">{lyricsNotice}</p>
                            ) : null}

                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                              <div className="text-xs text-[#7C7C85]">
                                {room.customLyrics ? (
                                  <span className="text-[#F5F5F7]">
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
                                    className="h-9 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors whitespace-nowrap"
                                  >
                                    Вернуть авто-текст
                                  </button>
                                ) : null}

                                <button
                                  type="submit"
                                  disabled={!lyricsTextDraft.trim() || busyId === 'push-lyrics'}
                                  className="h-9 inline-flex items-center gap-2 px-4 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] disabled:opacity-45 text-[#0B0B0D] font-medium text-xs transition-colors whitespace-nowrap"
                                >
                                  <Send className="w-4 h-4" strokeWidth={1.5} />
                                  Вывести на экран
                                </button>
                              </div>
                            </div>
                          </form>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* GROUP 2: MUSIC (Crossfade + BPM / Beat Sync) */}
                  {screenSubTab === 'music' ? (
                    <ScreenLayoutStudio
                      mode="music"
                      layout={room.screenLayout ?? DEFAULT_SCREEN_LAYOUT}
                      crossfade={room.settings.crossfade}
                      onUpdateLayout={handleUpdateScreenLayout}
                      onUpdateCrossfade={handleUpdateCrossfade}
                    />
                  ) : null}

                  {/* GROUP 3: GUESTS (Vote-to-Skip, Track Limits, Session Timeout) */}
                  {screenSubTab === 'guests' ? (
                    <div className="space-y-5">
                      {/* Vote-to-Skip Configuration */}
                      <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <SkipForward className="w-4 h-4 text-[#F5F5F7]" strokeWidth={1.5} />
                              <h3 className="text-sm font-semibold text-[#F5F5F7]">
                                Голосование за пропуск трека
                              </h3>
                            </div>
                            <p className="text-xs text-[#7C7C85] max-w-xl leading-relaxed">
                              Когда набирается нужное число голосов, трек переходит к концу до кроссфейда и плавно уходит в следующую песню
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScreenDisplay({
                                showSkipVotes: !(room.screenDisplay.showSkipVotes ?? true),
                              })
                            }
                            className={`h-8 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                              room.screenDisplay.showSkipVotes !== false
                                ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7] font-semibold'
                                : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.1] text-[#A6A6AE] hover:text-[#F5F5F7]'
                            }`}
                          >
                            {room.screenDisplay.showSkipVotes !== false
                              ? 'Вывод на Экран: вкл.'
                              : 'Вывод на Экран: выкл.'}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {(
                            [
                              { value: 0, label: 'Выкл.' },
                              { value: 2, label: '2' },
                              { value: 3, label: '3' },
                              { value: 5, label: '5' },
                              { value: 7, label: '7' },
                              { value: 10, label: '10' },
                            ] as const
                          ).map((preset) => {
                            const active = (room.settings.skipVotesRequired ?? 3) === preset.value;
                            return (
                              <button
                                key={preset.value}
                                type="button"
                                onClick={() => handleChangeSkipVotesRequired(preset.value)}
                                className={`h-8 px-3 rounded-xl border text-xs font-mono tabular-nums transition-colors duration-150 whitespace-nowrap ${
                                  active
                                    ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7] font-semibold'
                                    : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}

                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const num = Number(skipVotesInput);
                              if (Number.isFinite(num)) {
                                handleChangeSkipVotesRequired(num);
                              }
                            }}
                            className="inline-flex items-center gap-2 ml-auto"
                          >
                            <label htmlFor="skip-votes-custom" className="text-xs text-[#7C7C85]">
                              Своё
                            </label>
                            <input
                              id="skip-votes-custom"
                              type="number"
                              min={0}
                              max={50}
                              value={skipVotesInput}
                              onChange={(e) => setSkipVotesInput(e.target.value)}
                              className="w-16 h-8 px-2.5 rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-xs font-mono text-[#F5F5F7]"
                            />
                            <button
                              type="submit"
                              className="h-8 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-colors"
                            >
                              ОК
                            </button>
                          </form>
                        </div>

                        {room.nowPlaying && room.skipVote && room.skipVote.required > 0 ? (
                          <div className="pt-2 border-t border-[#F5F5F7]/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-[#A6A6AE]">
                            <span className="truncate">Текущий трек: {room.nowPlaying.title}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono tabular-nums text-[#F5F5F7]">
                                {room.skipVote.triggeredAt
                                  ? `Пропуск запущен (${room.skipVote.votes}/${room.skipVote.required})`
                                  : `Голосов: ${room.skipVote.votes} / ${room.skipVote.required}`}
                              </span>
                              {room.skipVote.votes > 0 ? (
                                <button
                                  type="button"
                                  disabled={busyId === 'reset-skip-votes'}
                                  onClick={handleResetSkipVotes}
                                  className="h-7 px-2.5 rounded-lg bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.1] text-[11px] font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
                                >
                                  Сбросить
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                      </div>

                      {/* Duplicate Track Protection */}
                      <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0 flex-1">
                          <h3 className="text-sm font-semibold text-[#F5F5F7]">
                            Защита от дубликатов треков
                          </h3>
                          <p className="text-xs text-[#7C7C85] leading-relaxed">
                            Не даёт гостям заказывать песню, которая уже играет, стоит в очереди или ждёт модерации
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === 'prevent-duplicates'}
                          onClick={handleTogglePreventDuplicates}
                          className={`h-8 px-3.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            room.settings.preventDuplicates !== false
                              ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7]'
                              : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.1] text-[#A6A6AE] hover:text-[#F5F5F7]'
                          }`}
                        >
                          {room.settings.preventDuplicates !== false ? 'Вкл.' : 'Выкл.'}
                        </button>
                      </div>

                      {/* Per-Session Guest Track Limit Configuration */}
                      <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-semibold text-[#F5F5F7]">
                              Лимит треков на гостя за сессию
                            </h3>
                            <p className="text-xs text-[#7C7C85] mt-1 max-w-xl">
                              Ограничение хранится на сервере — обновление страницы не сбрасывает счётчик
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busyId === 'reset-guest-limits'}
                            onClick={handleResetGuestTrackCounters}
                            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-[#A6A6AE]" strokeWidth={1.5} />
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
                                className={`h-8 px-3 rounded-xl border text-xs font-mono tabular-nums transition-colors duration-150 whitespace-nowrap ${
                                  active
                                    ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7] font-semibold'
                                    : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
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
                              className="text-xs text-[#7C7C85]"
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
                              className="w-16 h-8 px-2.5 rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-xs font-mono text-[#F5F5F7]"
                            />
                            <button
                              type="submit"
                              className="h-8 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-colors"
                            >
                              ОК
                            </button>
                          </form>
                        </div>

                        {guestLimitNotice ? (
                          <p className="text-xs text-[#4CC38A]">{guestLimitNotice}</p>
                        ) : null}
                      </div>

                      {/* Guest Auto-Disconnect Timeout Configuration */}
                      <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] p-4 space-y-3">
                        <div>
                          <h3 className="text-sm font-semibold text-[#F5F5F7]">
                            Время сессии гостя
                          </h3>
                          <p className="text-xs text-[#7C7C85] mt-1">
                            Неактивные гости отключаются по таймеру, их треки остаются в очереди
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
                                className={`h-8 px-3 rounded-xl border text-xs font-mono tabular-nums transition-colors duration-150 whitespace-nowrap ${
                                  active
                                    ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7] font-semibold'
                                    : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* TAB 4: HISTORY */}
              {activeTab === 'history' ? (
                room.history.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-2">
                    <p className="text-sm font-medium text-[#F5F5F7]">История пока пуста</p>
                    <p className="text-xs text-[#7C7C85]">
                      Здесь отображаются прозвучавшие и отклонённые композиции этой комнаты
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-[#F5F5F7]/[0.06]">
                    {room.history.map((item) => (
                      <li
                        key={`${item.id}-${item.playedAt ?? item.rejectedAt ?? item.createdAt}`}
                        className="px-5 py-4 flex items-start sm:items-center gap-4 hover:bg-[#1C1C20]/40 transition-colors"
                      >
                        <TrackCover
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-11 h-11 rounded-xl opacity-85 shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-medium text-[#F5F5F7] truncate">
                            {item.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#7C7C85]">
                            <span
                              className={
                                item.status === 'rejected' ? 'text-[#E5535B]' : 'text-[#4CC38A]'
                              }
                            >
                              {item.status === 'rejected' ? 'Отклонено' : 'Сыграно'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.providerLabel}</span>
                          </div>
                          {item.status === 'rejected' && item.rejectReason ? (
                            <p className="text-xs text-[#F5F5F7] bg-[#060607] border border-[#E5535B]/30 rounded-xl px-3 py-2 break-words leading-relaxed">
                              <span className="text-[#F4B8BC] font-medium">Причина: </span>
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
                              className="h-8 inline-flex items-center gap-2 px-3 rounded-xl bg-[#E5535B]/12 hover:bg-[#E5535B]/22 border border-[#E5535B]/30 text-xs font-medium text-[#F4B8BC] transition-colors whitespace-nowrap"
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
                            className="h-8 inline-flex items-center gap-2 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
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
          <aside className="lg:col-span-4 rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] overflow-hidden">
            {/* Block 1: Dedicated Second-Screen Pairing Code */}
            <div className="p-6 space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                  <h2 className="text-base font-medium text-[#F5F5F7]">
                    Второй экран (ТВ и колонки)
                  </h2>
                </div>
                <p className="text-xs text-[#7C7C85] leading-relaxed">
                  Откройте Эфир на втором устройстве и введите этот код — оно станет Экраном, а это устройство пультом
                </p>
              </div>

              <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
                <div className="space-y-1">
                  <span className="block text-xs text-[#7C7C85]">Код Экрана</span>
                  <span className="font-mono text-lg font-medium tracking-[0.16em] text-[#F5F5F7] tabular-nums">
                    {room.screenCode || '—'}
                  </span>
                </div>
                <span
                  className={`text-xs font-medium ${
                    room.screenOnline ? 'text-[#4CC38A]' : 'text-[#7C7C85]'
                  }`}
                >
                  {room.screenOnline ? 'Подключён' : 'Ожидание'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopyScreenLink}
                disabled={!screenJoinUrl}
                className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.10] shadow-[inset_0_1px_0_rgba(245,245,247,0.10)] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
              >
                {copiedScreen ? (
                  <Check className="w-4 h-4 text-[#4CC38A]" strokeWidth={1.5} />
                ) : (
                  <Copy className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                )}
                {copiedScreen ? 'Ссылка для Экрана скопирована' : 'Скопировать ссылку для Экрана'}
              </button>
            </div>

            {/* Block 2: Guest QR Code */}
            <div className="p-6 border-t border-[#F5F5F7]/[0.08] space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-medium text-[#F5F5F7]">QR-код для гостей</h2>
                  <p className="text-xs text-[#7C7C85] mt-1 leading-relaxed">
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
                  className="w-9 h-9 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] text-[#A6A6AE] hover:text-[#F5F5F7] flex items-center justify-center transition-colors shrink-0"
                >
                  <Maximize2 className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              <div className="flex justify-center py-1">
                <div className="p-3 rounded-2xl bg-[#F8FAFC]">
                  <QrCodeCanvas value={guestJoinUrl} size={184} />
                </div>
              </div>

              <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
                <span className="text-xs text-[#7C7C85]">Код для гостей</span>
                <span className="font-mono text-base font-medium tracking-[0.16em] text-[#F5F5F7] tabular-nums">
                  {room.code}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleCopyGuestLink}
                  className="h-10 inline-flex items-center justify-center gap-2 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
                >
                  {copiedGuest ? (
                    <Check className="w-4 h-4 text-[#4CC38A]" strokeWidth={1.5} />
                  ) : (
                    <Copy className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                  )}
                  {copiedGuest ? 'Скопировано' : 'Ссылка'}
                </button>
                <button
                  type="button"
                  onClick={() => setQrModalOpen(true)}
                  className="h-10 inline-flex items-center justify-center gap-2 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
                >
                  <Maximize2 className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                  На экран
                </button>
              </div>

              <button
                type="button"
                onClick={onSwitchToGuestPreview}
                className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-transparent hover:bg-[#1C1C20] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors whitespace-nowrap"
              >
                <Smartphone className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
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

function formatPendingRequestLabel(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return 'заявок на проверке';
  if (mod10 === 1) return 'заявка на проверке';
  if (mod10 >= 2 && mod10 <= 4) return 'заявки на проверке';
  return 'заявок на проверке';
}

function ModerationRow({
  item,
  index,
  busy,
  commentOpen,
  recentReasons,
  onToggleComment,
  onApprove,
  onQuickReject,
  onSubmitRejectComment,
}: {
  item: TrackItem;
  index: number;
  busy: boolean;
  commentOpen: boolean;
  recentReasons: string[];
  onToggleComment: () => void;
  onApprove: () => void;
  onQuickReject: () => void;
  onSubmitRejectComment: (reason: string) => void;
}) {
  const [commentDraft, setCommentDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!commentOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [commentOpen]);

  const allQuickReasons = useMemo(() => {
    const builtInLower = new Set(QUICK_REJECTION_REASONS.map((r) => r.toLowerCase()));
    const extra = recentReasons.filter((r) => !builtInLower.has(r.toLowerCase())).slice(0, 2);
    return [...extra, ...QUICK_REJECTION_REASONS];
  }, [recentReasons]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    onSubmitRejectComment(commentDraft.trim());
  };

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="px-5 py-4 hover:bg-[#1C1C20]/30 transition-colors duration-150"
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-4">
        {/* Track Info */}
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <span className="font-mono tabular-nums text-xs text-[#7C7C85] w-5 pt-3.5 shrink-0">
            {index + 1}
          </span>
          <TrackCover
            src={item.thumbnailUrl}
            alt={item.title}
            className="w-12 h-12 rounded-2xl mt-0.5 shrink-0"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium text-[#F5F5F7] truncate">{item.title}</p>
              {isSafeHttpUrl(item.url) ? (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Проверить ссылку"
                  title="Открыть ссылку"
                  className="text-[#7C7C85] hover:text-[#F5F5F7] transition-colors shrink-0"
                >
                  <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
                </a>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#7C7C85]">
              <span className="text-[#A6A6AE]">{item.artist}</span>
              <span aria-hidden="true">·</span>
              <span>{item.providerLabel}</span>
              {item.durationText ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{item.durationText}</span>
                </>
              ) : null}
              {item.submittedBy ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{item.submittedBy}</span>
                </>
              ) : null}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatRelativeTime(item.createdAt)}</span>
            </div>
            {item.note ? (
              <p className="text-xs text-[#A6A6AE] leading-snug pt-0.5">«{item.note}»</p>
            ) : null}
          </div>
        </div>

        {/* 1-Tap Moderation Actions: Spatially separated destructive left vs positive right (44px+ hitboxes) */}
        <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0 lg:pl-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onQuickReject}
              disabled={busy}
              aria-label="Отклонить сразу"
              title="Отклонить в 1 тап"
              className="h-11 min-w-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-full bg-[#E5535B]/14 hover:bg-[#E5535B]/24 active:scale-[0.98] disabled:opacity-50 border border-[#E5535B]/40 text-[#F4B8BC] text-xs font-medium transition-[background-color,transform] duration-150 whitespace-nowrap"
            >
              <X className="w-4 h-4" strokeWidth={1.75} />
              <span>Отклонить</span>
            </button>

            <button
              type="button"
              onClick={onToggleComment}
              disabled={busy}
              aria-expanded={commentOpen}
              aria-label="Отклонить с комментарием гостю"
              title="Написать причину отказа гостю"
              className={`h-11 min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-full border text-xs font-medium active:scale-[0.98] disabled:opacity-50 transition-[background-color,border-color,color,transform] duration-150 whitespace-nowrap shrink-0 ${
                commentOpen
                  ? 'bg-[#E5535B]/20 border-[#E5535B]/55 text-[#F4B8BC]'
                  : 'bg-[#1C1C20] hover:bg-[#26262C] border-[#F5F5F7]/[0.12] text-[#F5F5F7]'
              }`}
            >
              <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
              <span className="hidden sm:inline">Причина</span>
            </button>
          </div>

          <span
            aria-hidden="true"
            className="hidden lg:block w-px h-6 bg-[#F5F5F7]/[0.10] shrink-0"
          />

          <button
            type="button"
            onClick={onApprove}
            disabled={busy}
            className="h-11 min-w-[124px] inline-flex items-center justify-center gap-2 px-5 rounded-full bg-[#4CC38A] hover:bg-[#5FD19B] active:scale-[0.98] disabled:opacity-50 text-[#060607] text-xs font-semibold transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Check className="w-4 h-4" strokeWidth={2} />
            )}
            Одобрить
          </button>
        </div>
      </div>

      {/* Inline Rejection Comment Composer */}
      <AnimatePresence initial={false}>
        {commentOpen ? (
          <motion.form
            onSubmit={handleSubmit}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="mt-4 lg:ml-8 rounded-2xl bg-[#0B0B0D] border border-[#E5535B]/30 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F4B8BC]">
                Комментарий гостю при отклонении
              </span>
              <span className="text-xs font-mono tabular-nums text-[#7C7C85]">
                {commentDraft.length} / {MAX_REJECT_REASON_LEN}
              </span>
            </div>

            {/* 1-Tap Quick Reason Chips */}
            <div className="flex flex-wrap gap-1.5">
              {allQuickReasons.map((preset) => {
                const active = commentDraft.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={busy}
                    onClick={() => setCommentDraft(active ? '' : preset)}
                    className={`min-h-[34px] px-3 py-1 rounded-full border text-xs transition-colors duration-150 ${
                      active
                        ? 'bg-[#E5535B]/20 border-[#E5535B]/55 text-[#F4B8BC] font-medium'
                        : 'bg-[#131316] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.09] text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                maxLength={MAX_REJECT_REASON_LEN}
                disabled={busy}
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Напишите причину (например: трек уже звучал, выберите другой)"
                className="flex-1 h-11 px-4 rounded-full bg-[#131316] border border-[#F5F5F7]/[0.12] focus:border-[#E5535B]/65 text-xs text-[#F5F5F7] placeholder:text-[#7C7C85]"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={busy}
                  className="h-11 flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 rounded-full bg-[#E5535B] hover:bg-[#EE5B60] active:scale-[0.98] disabled:opacity-50 text-[#F5F5F7] font-semibold text-xs transition-[background-color,transform] duration-150 whitespace-nowrap"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Send className="w-4 h-4" strokeWidth={1.5} />
                  )}
                  {commentDraft.trim() ? 'Отклонить и отправить' : 'Отклонить без текста'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onToggleComment}
                  aria-label="Закрыть поле комментария"
                  className="w-11 h-11 rounded-full bg-[#1C1C20] hover:bg-[#26262C] text-[#A6A6AE] hover:text-[#F5F5F7] flex items-center justify-center transition-colors duration-150 shrink-0"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          </motion.form>
        ) : null}
      </AnimatePresence>
    </motion.li>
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
    <li className="px-5 py-3 flex items-center gap-3 hover:bg-[#1C1C20]/40 transition-colors">
      <span className="text-xs font-mono tabular-nums text-[#7C7C85] w-5 shrink-0">
        {index + 1}
      </span>

      <TrackCover src={item.thumbnailUrl} alt={item.title} className="w-11 h-11 rounded-xl" />

      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-[#F5F5F7] truncate">{item.title}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#7C7C85] mt-0.5">
          <span className="truncate max-w-[180px]">{item.artist}</span>
          <span aria-hidden="true">·</span>
          <span>{item.providerLabel}</span>
          {index === 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#F5F5F7]">Следующий</span>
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
          className="w-8 h-8 rounded-xl bg-[#1C1C20] hover:bg-[#F5F5F7] hover:text-[#0B0B0D] text-[#F5F5F7] flex items-center justify-center transition-colors"
        >
          <Play className="w-4 h-4 fill-current" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={onMoveUp}
          disabled={busy || index === 0}
          aria-label="Поднять выше"
          title="Выше в очереди"
          className="w-8 h-8 rounded-xl bg-[#060607] hover:bg-[#1C1C20] disabled:opacity-30 text-[#A6A6AE] hover:text-[#F5F5F7] flex items-center justify-center transition-colors"
        >
          <ArrowUp className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={onMoveDown}
          disabled={busy || index === total - 1}
          aria-label="Опустить ниже"
          title="Ниже в очереди"
          className="w-8 h-8 rounded-xl bg-[#060607] hover:bg-[#1C1C20] disabled:opacity-30 text-[#A6A6AE] hover:text-[#F5F5F7] flex items-center justify-center transition-colors"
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
            className="w-8 h-8 rounded-xl bg-[#E5535B]/12 hover:bg-[#E5535B]/25 text-[#F4B8BC] flex items-center justify-center transition-colors"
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
          className="w-8 h-8 rounded-xl bg-[#060607] hover:bg-[#E5535B]/20 text-[#7C7C85] hover:text-[#F4B8BC] flex items-center justify-center transition-colors"
        >
          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
    </li>
  );
}
