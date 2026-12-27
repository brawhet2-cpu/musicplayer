import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Disc3,
  Link2,
  ListMusic,
  Loader2,
  MessageSquare,
  QrCode,
  RefreshCw,
  Search,
  Send,
  SkipForward,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAdaptiveTrackPalette } from '../hooks/useAdaptiveTrackPalette';
import {
  formatTime,
  formatTimeoutShort,
  resolveTrackUrl,
  searchTracks,
  sendPartyReaction,
  submitTrack,
  voteSkipTrack,
} from '../lib/api';
import { loadGuestUiState, saveGuestUiState } from '../lib/storage';
import { DEFAULT_SCREEN_LAYOUT, resolveThemeTokens } from '../shared/screenThemes';
import {
  DEFAULT_SCREEN_EFFECTS,
  type GuestSessionInfo,
  type PublicRoomState,
  type ResolvedTrackMeta,
  type SearchSourceFilter,
  type TrackItem,
} from '../shared/types';
import {
  isLikelyPlaylistLinkClient,
  PlaylistBulkImporter,
} from './PlaylistBulkImporter';
import { ScreenEffectsCanvas } from './ScreenEffectsCanvas';
import { TrackCover } from './TrackCover';

export interface GuestRejectionAlert {
  trackId: string;
  trackTitle: string;
  trackArtist?: string;
  rejectReason?: string;
  receivedAt: number;
}

interface GuestViewProps {
  room: PublicRoomState;
  guestClientId: string;
  guestSession: GuestSessionInfo | null;
  connected: boolean;
  sessionExpiresAt: number;
  sessionExpiredReason: string | null;
  rejectionAlerts: GuestRejectionAlert[];
  onDismissRejectionAlert: (trackId: string) => void;
  canReturnToHost: boolean;
  onReturnToHost: () => void;
  onLeaveRoom: () => void;
  onReconnectGuest: () => void;
  onLocalExpire: () => void;
  onRoomChange: (room: PublicRoomState) => void;
  onGuestSessionChange: (session: GuestSessionInfo | undefined) => void;
}

const POPULAR_SEARCHES = ['Кино', 'Баста', 'Макс Корж', 'Земфира', 'Daft Punk'];

const SEARCH_SOURCES: Array<{ id: SearchSourceFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'deezer', label: 'Deezer' },
  { id: 'apple', label: 'Apple Music' },
  { id: 'audius', label: 'Audius' },
];

export function GuestView({
  room,
  guestClientId,
  guestSession,
  connected,
  sessionExpiresAt,
  sessionExpiredReason,
  rejectionAlerts,
  onDismissRejectionAlert,
  canReturnToHost,
  onReturnToHost,
  onLeaveRoom,
  onReconnectGuest,
  onLocalExpire,
  onRoomChange,
  onGuestSessionChange,
}: GuestViewProps) {
  const initialGuestUi = useMemo(() => loadGuestUiState(), []);
  const [inputMode, setInputMode] = useState<'search' | 'link' | 'playlist'>(
    initialGuestUi.inputMode
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSource, setSearchSource] = useState<SearchSourceFilter>(
    initialGuestUi.searchSource
  );
  const [searchResults, setSearchResults] = useState<ResolvedTrackMeta[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    saveGuestUiState({ inputMode, searchSource });
  }, [inputMode, searchSource]);

  const [url, setUrl] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [preview, setPreview] = useState<ResolvedTrackMeta | null>(null);
  const [resolving, setResolving] = useState(false);
  const [handoffPlaylistUrl, setHandoffPlaylistUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submittingTrackUrl, setSubmittingTrackUrl] = useState<string | null>(null);
  const [votingSkip, setVotingSkip] = useState(false);
  const [reactionCooldownUntil, setReactionCooldownUntil] = useState(0);
  const [lastSentReaction, setLastSentReaction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const guestLayoutForHook = room.screenLayout ?? DEFAULT_SCREEN_LAYOUT;
  const adaptivePalette = useAdaptiveTrackPalette(
    room.nowPlaying,
    Boolean(guestLayoutForHook.adaptiveTheme)
  );

  const sessionMaxTracks =
    guestSession?.maxTracks ?? room.settings.maxTracksPerGuestSession ?? 0;
  const sessionTracksSubmitted = guestSession?.tracksSubmitted ?? 0;
  const sessionRemainingTracks =
    sessionMaxTracks > 0
      ? Math.max(0, guestSession?.remainingTracks ?? sessionMaxTracks - sessionTracksSubmitted)
      : null;
  const quotaExhausted = sessionRemainingTracks !== null && sessionRemainingTracks <= 0;

  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(0, Math.ceil((sessionExpiresAt - Date.now()) / 1000))
  );

  const lastResolvedRef = useRef<string>('');
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement>(null);
  const onLocalExpireRef = useRef(onLocalExpire);
  onLocalExpireRef.current = onLocalExpire;

  const skipVote = room.skipVote;
  const skipVoteEnabled =
    Boolean(room.nowPlaying) &&
    (room.settings.skipVotesRequired ?? 0) > 0 &&
    Boolean(skipVote && skipVote.required > 0);
  const hasVotedSkip = Boolean(skipVote?.voterIds.includes(guestClientId));
  const skipVoteTriggered = Boolean(
    skipVote?.triggeredAt && skipVote.trackId === room.nowPlaying?.id
  );

  const handleToggleSkipVote = async () => {
    if (!room.nowPlaying || votingSkip || skipVoteTriggered) return;
    setVotingSkip(true);
    setError(null);
    try {
      const res = await voteSkipTrack(room.code, guestClientId);
      onRoomChange(res.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось проголосовать за пропуск');
    } finally {
      setVotingSkip(false);
    }
  };

  const handleSendReaction = async (emoji: string) => {
    const now = Date.now();
    if (now < reactionCooldownUntil) return;
    setReactionCooldownUntil(now + 2200);
    setLastSentReaction(emoji);
    window.setTimeout(() => setLastSentReaction((cur) => (cur === emoji ? null : cur)), 900);
    try {
      await sendPartyReaction(room.code, emoji, guestClientId);
    } catch {
      // ignore transient cooldown/network errors
    }
  };

  const openSearchForAnotherTrack = () => {
    setInputMode('search');
    setError(null);
    setSuccessNotice(null);
    if (window.matchMedia('(min-width: 1024px)').matches) {
      desktopSearchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => desktopSearchInputRef.current?.focus(), 120);
    } else {
      setMobileDrawerOpen(true);
      window.setTimeout(() => mobileSearchInputRef.current?.focus(), 120);
    }
  };

  const timeoutLabel = formatTimeoutShort(room.settings.guestTimeoutSec);

  const timerStarted =
    guestSession?.timerStarted ?? (sessionExpiresAt > 0 && room.settings.guestTimeoutFromFirstTrack === false);

  // Configurable guest auto-kick countdown timer
  useEffect(() => {
    if (sessionExpiredReason) return;
    if (!timerStarted || sessionExpiresAt <= 0) {
      setSecondsLeft(room.settings.guestTimeoutSec);
      return;
    }

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((sessionExpiresAt - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        onLocalExpireRef.current();
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [sessionExpiresAt, sessionExpiredReason, timerStarted, room.settings.guestTimeoutSec]);

  useEffect(() => {
    if (inputMode !== 'link' || sessionExpiredReason) return;
    const trimmed = url.trim();
    if (
      !trimmed ||
      trimmed.length < 10 ||
      !trimmed.includes('.') ||
      isLikelyPlaylistLinkClient(trimmed)
    ) {
      setPreview(null);
      return;
    }
    if (trimmed === lastResolvedRef.current) return;

    const timer = setTimeout(async () => {
      setResolving(true);
      setError(null);
      try {
        const { meta } = await resolveTrackUrl(trimmed);
        lastResolvedRef.current = trimmed;
        setPreview(meta);
        setCustomTitle((prev) => (prev.trim() ? prev : meta.title));
      } catch {
        setPreview(null);
      } finally {
        setResolving(false);
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [url, inputMode, sessionExpiredReason]);

  useEffect(() => {
    if (inputMode !== 'search' || sessionExpiredReason) return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setError(null);
      try {
        const { tracks } = await searchTracks(q, searchSource);
        if (!cancelled) setSearchResults(tracks);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 340);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, searchSource, inputMode, sessionExpiredReason]);

  const mySubmissions = useMemo(() => {
    const list: Array<{ track: TrackItem; queuePos?: number }> = [];
    if (room.nowPlaying && room.nowPlaying.guestClientId === guestClientId) {
      list.push({ track: room.nowPlaying });
    }
    room.pending.forEach((t) => {
      if (t.guestClientId === guestClientId) list.push({ track: t });
    });
    room.queue.forEach((t, idx) => {
      if (t.guestClientId === guestClientId) list.push({ track: t, queuePos: idx + 1 });
    });
    room.history.forEach((t) => {
      if (t.guestClientId === guestClientId) list.push({ track: t });
    });
    return list.sort((a, b) => b.track.createdAt - a.track.createdAt).slice(0, 12);
  }, [room, guestClientId]);

  const mySubmissionStats = useMemo(() => {
    let playing = 0;
    let pending = 0;
    let queued = 0;
    let rejected = 0;
    for (const { track } of mySubmissions) {
      if (track.status === 'playing') playing += 1;
      else if (track.status === 'pending') pending += 1;
      else if (track.status === 'queued') queued += 1;
      else if (track.status === 'rejected') rejected += 1;
    }
    return { playing, pending, queued, rejected };
  }, [mySubmissions]);

  const handleSubmitLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError('Вставьте ссылку на трек из музыкального сервиса');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessNotice(null);

    try {
      const result = await submitTrack(room.code, {
        url: trimmedUrl,
        title: customTitle.trim() || undefined,
        guestClientId,
      });
      onRoomChange(result.room);
      onGuestSessionChange(result.guestSession);
      setUrl('');
      setCustomTitle('');
      setPreview(null);
      lastResolvedRef.current = '';
      setMobileDrawerOpen(false);
      setSuccessNotice(
        result.requiresModeration
          ? `Трек «${result.track.title}» отправлен модератору на проверку`
          : `Трек «${result.track.title}» добавлен в очередь плеера`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить трек');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSearchedTrack = async (track: ResolvedTrackMeta) => {
    setSubmittingTrackUrl(track.url);
    setError(null);
    setSuccessNotice(null);

    try {
      const result = await submitTrack(room.code, {
        url: track.url,
        title: track.title,
        artist: track.artist,
        guestClientId,
        fallbackVideoIds: track.fallbackVideoIds,
        durationText: track.durationText,
        providerLabel: track.providerLabel,
      });
      onRoomChange(result.room);
      onGuestSessionChange(result.guestSession);
      setMobileDrawerOpen(false);
      setSuccessNotice(
        result.requiresModeration
          ? `Трек «${result.track.title}» отправлен модератору на проверку`
          : `Трек «${result.track.title}» добавлен в очередь плеера`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить трек');
    } finally {
      setSubmittingTrackUrl(null);
    }
  };

  // Auto-kicked state after configured guestTimeoutSec
  if (sessionExpiredReason) {
    const myRejectedWithReason = mySubmissions.filter(
      ({ track }) => track.status === 'rejected' && Boolean(track.rejectReason)
    );
    return (
      <div className="min-h-screen text-[#F5F5F7] flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] p-6 sm:p-8 text-center space-y-6">
          <div className="w-12 h-12 rounded-2xl bg-[#1C1C20] border border-[#F5F5F7]/[0.10] text-[#F5F5F7] flex items-center justify-center mx-auto">
            <QrCode className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-medium text-[#F5F5F7]">Сессия завершена</h1>
            <p className="text-sm text-[#A6A6AE] leading-relaxed">{sessionExpiredReason}</p>
            <p className="text-xs text-[#7C7C85]">
              Уже отправленные треки остались у модератора и прозвучат в порядке очереди
            </p>
          </div>
          {myRejectedWithReason.length > 0 ? (
            <div className="text-left space-y-2 rounded-2xl bg-[#E5535B]/10 border border-[#E5535B]/30 p-4">
              <p className="text-xs font-medium text-[#F4B8BC] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                Комментарии модератора по отклонённым трекам
              </p>
              <ul className="space-y-2">
                {myRejectedWithReason.slice(0, 3).map(({ track }) => (
                  <li key={track.id} className="text-xs text-[#F5F5F7] leading-relaxed break-words">
                    <span className="font-medium">{track.title}:</span>{' '}
                    <span className="text-[#F4B8BC]">{track.rejectReason}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={onReconnectGuest}
              className="w-full h-12 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] active:scale-[0.98] text-[#0B0B0D] font-medium text-sm transition-[background-color,transform] duration-150"
            >
              <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
              Подключиться ещё на {timeoutLabel}
            </button>
            {canReturnToHost ? (
              <button
                type="button"
                onClick={onReturnToHost}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.10] text-[#F5F5F7] text-sm font-medium transition-colors duration-150"
              >
                <ArrowLeft className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                Вернуться к пульту модератора
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const guestSiteEffects = room.screenEffects ?? DEFAULT_SCREEN_EFFECTS;
  const guestLayout = room.screenLayout ?? DEFAULT_SCREEN_LAYOUT;
  const guestResolvedTheme = resolveThemeTokens(
    guestLayout.globalTheme,
    guestLayout.globalTheme,
    guestLayout.customGlobalColors
  );
  const guestSiteAccent = adaptivePalette?.accent ?? guestResolvedTheme.accent;
  const guestSiteSecondary =
    adaptivePalette?.accentSecondary ?? guestResolvedTheme.accentSecondary;
  const showGuestBackdrop =
    guestSiteEffects.type !== 'none' && guestSiteEffects.applyToSite !== false;

  return (
    <div className="min-h-screen text-[#F5F5F7] flex flex-col relative">
      {showGuestBackdrop ? (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <ScreenEffectsCanvas
            config={{
              ...guestSiteEffects,
              opacity: Math.max(0.25, Math.round(guestSiteEffects.opacity * 0.58 * 100) / 100),
            }}
            isPlaying={Boolean(room.nowPlaying)}
            accentColor={guestSiteAccent}
            accentSecondary={guestSiteSecondary}
          />
        </div>
      ) : null}

      {/* Compact 56px Mobile / 64px Desktop Sticky Top Bar */}
      <header className="sticky top-0 z-30 h-14 lg:h-16 bg-[#0B0B0D]/86 backdrop-blur-md border-b border-[#F5F5F7]/[0.08]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-[var(--font-display)] text-base sm:text-lg font-semibold tracking-tight leading-none text-[#F5F5F7] whitespace-nowrap shrink-0">
              Эфир
            </span>
            <span aria-hidden="true" className="text-[#7C7C85]">
              /
            </span>
            <span className="text-sm text-[#A6A6AE] truncate">{room.name}</span>
          </div>

          <div className="shrink-0">
            {canReturnToHost ? (
              <button
                type="button"
                onClick={onReturnToHost}
                className="h-9 inline-flex items-center gap-2 px-3.5 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/40 text-[#F5F5F7] text-xs font-medium transition-colors duration-150 whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4 text-[#F5F5F7]" strokeWidth={1.5} />
                <span className="hidden sm:inline">К пульту модератора</span>
                <span className="sm:hidden">Пульт</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onLeaveRoom}
                className="h-9 px-3 rounded-xl text-xs font-medium text-[#A6A6AE] hover:text-[#F5F5F7] hover:bg-[#1C1C20] transition-colors duration-150 whitespace-nowrap"
              >
                Выйти
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-4 pb-28 lg:py-8">
        {/* Clean Unboxed Status Metadata + Dynamic Session Timer */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-[#A6A6AE] pb-5 lg:pb-6">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>Комната</span>
            <span className="font-mono tabular-nums text-[#F5F5F7]">{room.code}</span>
            <span aria-hidden="true">·</span>
            <span>
              {room.settings.moderationEnabled ? 'С модерацией' : 'Автодобавление'}
            </span>
            <span aria-hidden="true">·</span>
            <span className={connected ? 'text-[#4CC38A]' : 'text-[#F5F5F7]'}>
              {connected ? 'Онлайн' : 'Подключение'}
            </span>
            {sessionMaxTracks > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono tabular-nums ${
                    quotaExhausted ? 'text-[#F4B8BC]' : 'text-[#A6A6AE]'
                  }`}
                >
                  Лимит: {sessionTracksSubmitted}/{sessionMaxTracks}
                </span>
              </>
            ) : null}
          </div>
          <span
            className={`font-mono tabular-nums ${
              timerStarted && secondsLeft <= 30 ? 'text-[#F5F5F7] font-medium' : 'text-[#7C7C85]'
            }`}
          >
            {timerStarted ? `Сессия: ${formatTime(secondsLeft)}` : `Сессия: ${timeoutLabel} (с 1-го трека)`}
          </span>
        </div>

        {/* Live Moderator Rejection Notifications for This Guest */}
        <AnimatePresence initial={false}>
          {rejectionAlerts.length > 0 ? (
            <div className="space-y-3 pb-5 lg:pb-6">
              {rejectionAlerts.map((alert) => (
                <motion.div
                  key={alert.trackId}
                  layout
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  role="status"
                  className="rounded-3xl bg-[#131316] border border-[#E5535B]/40 px-4 py-4 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-2xl bg-[#E5535B]/15 text-[#E5535B] flex items-center justify-center shrink-0 mt-0.5">
                      <XCircle className="w-4 h-4" strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-xs font-medium text-[#F4B8BC]">
                        Модератор отклонил ваш трек
                      </p>
                      <p className="text-sm font-medium text-[#F5F5F7] truncate">
                        {alert.trackTitle}
                        {alert.trackArtist ? (
                          <span className="font-normal text-[#A6A6AE]"> · {alert.trackArtist}</span>
                        ) : null}
                      </p>
                      {alert.rejectReason ? (
                        <div className="mt-1.5 rounded-2xl bg-[#060607] border border-[#E5535B]/25 px-3.5 py-2.5 text-xs text-[#F5F5F7] leading-relaxed break-words flex items-start gap-2">
                          <MessageSquare
                            className="w-4 h-4 text-[#E5535B] shrink-0 mt-0.5"
                            strokeWidth={1.5}
                          />
                          <span>
                            <span className="text-[#F4B8BC] font-medium">Комментарий: </span>
                            {alert.rejectReason}
                          </span>
                        </div>
                      ) : (
                        <p className="text-xs text-[#A6A6AE]">
                          Причина не указана, можно выбрать другую песню
                        </p>
                      )}
                      {!quotaExhausted ? (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDismissRejectionAlert(alert.trackId);
                              openSearchForAnotherTrack();
                            }}
                            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-full bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.10] text-xs font-medium text-[#F5F5F7] transition-colors duration-150"
                          >
                            <Search className="w-3.5 h-3.5 text-[#A6A6AE]" strokeWidth={1.75} />
                            Выбрать другой трек
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismissRejectionAlert(alert.trackId)}
                    aria-label="Скрыть уведомление"
                    className="w-10 h-10 rounded-full text-[#7C7C85] hover:text-[#F5F5F7] hover:bg-[#1C1C20] flex items-center justify-center transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </motion.div>
              ))}
            </div>
          ) : null}
        </AnimatePresence>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Primary Column: Now Playing + Desktop Inline Request Card */}
          <div className="lg:col-span-7 space-y-5 lg:space-y-6">
            <section className="rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] p-4 sm:p-5">
              {room.nowPlaying ? (
                <div key={room.nowPlaying.id} className="screen-track-enter">
                <div className="flex items-center gap-4">
                  <TrackCover
                    src={room.nowPlaying.thumbnailUrl}
                    alt={room.nowPlaying.title}
                    className="w-16 h-16 rounded-2xl border border-[#F5F5F7]/[0.08] shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[#A6A6AE]">
                      <MiniLiveEqualizer />
                      <span className="text-[#F5F5F7] font-medium">Сейчас играет</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{room.nowPlaying.providerLabel}</span>
                    </div>
                    <p className="text-base font-medium text-[#F5F5F7] truncate">
                      {room.nowPlaying.title}
                    </p>
                    <p className="text-xs text-[#A6A6AE] truncate">{room.nowPlaying.artist}</p>
                  </div>

                  {skipVoteEnabled && skipVote ? (
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      disabled={votingSkip || skipVoteTriggered}
                      onClick={handleToggleSkipVote}
                      className={`h-10 px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-2 shrink-0 transition-colors whitespace-nowrap ${
                        skipVoteTriggered
                          ? 'bg-[#F5F5F7]/15 border-[#F5F5F7]/40 text-[#F5F5F7]'
                          : hasVotedSkip
                            ? 'bg-[#F5F5F7] border-[#F5F5F7] text-[#0B0B0D] font-semibold'
                            : 'bg-[#1C1C20] hover:bg-[#26262C] border-[#F5F5F7]/[0.10] text-[#F5F5F7]'
                      }`}
                    >
                      <SkipForward className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                      <span>
                        {skipVoteTriggered
                          ? 'Сведение...'
                          : hasVotedSkip
                            ? 'Пропуск'
                            : 'Пропустить'}
                      </span>
                      <span
                        className={`font-mono tabular-nums ${
                          hasVotedSkip && !skipVoteTriggered ? 'text-[#0B0B0D]/75' : 'text-[#A6A6AE]'
                        }`}
                      >
                        {skipVote.votes}/{skipVote.required}
                      </span>
                    </motion.button>
                  ) : null}
                </div>

                {room.screenDisplay.showReactions !== false ? (
                  <div className="mt-3 pt-3 border-t border-[#F5F5F7]/[0.06] flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#7C7C85] whitespace-nowrap">
                      Реакция на экран
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(['🔥', '❤️', '🎤', '⚡', '👏'] as const).map((emoji) => {
                        const justSent = lastSentReaction === emoji;
                        return (
                          <motion.button
                            key={emoji}
                            whileTap={{ scale: 0.85 }}
                            type="button"
                            onClick={() => handleSendReaction(emoji)}
                            aria-label={`Отправить реакцию ${emoji}`}
                            className={`w-8 h-8 rounded-xl border flex items-center justify-center text-sm transition-colors ${
                              justSent
                                ? 'bg-[#F5F5F7]/20 border-[#F5F5F7]/50'
                                : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08]'
                            }`}
                          >
                            {emoji}
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
              ) : (
                <div className="flex items-center gap-4 text-sm text-[#A6A6AE]">
                  <div className="w-12 h-12 rounded-2xl bg-[#1C1C20] border border-[#F5F5F7]/[0.08] flex items-center justify-center shrink-0 text-[#7C7C85]">
                    <Disc3 className="w-5 h-5" strokeWidth={1.5} />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#F5F5F7]">Эфир свободен</p>
                    <p className="text-xs text-[#7C7C85]">
                      Найдите песню по названию или вставьте ссылку, трек заиграет полностью
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* Desktop Track Request Card (hidden on mobile where bottom thumb-zone search dock takes over) */}
            <section className="hidden lg:block rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-medium text-[#F5F5F7]">Заказать песню</h1>
                  <p className="text-xs text-[#7C7C85] mt-1">
                    Найдите трек по названию или вставьте ссылку с музыкального сервиса
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#060607] border border-[#F5F5F7]/[0.09]">
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('search');
                      setError(null);
                    }}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                      inputMode === 'search'
                        ? 'bg-[#F5F5F7] text-[#0B0B0D]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Поиск
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('link');
                      setError(null);
                    }}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                      inputMode === 'link'
                        ? 'bg-[#F5F5F7] text-[#0B0B0D]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    По ссылке
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('playlist');
                      setError(null);
                    }}
                    className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                      inputMode === 'playlist'
                        ? 'bg-[#F5F5F7] text-[#0B0B0D]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Плейлист
                  </button>
                </div>
              </div>

              {sessionMaxTracks > 0 ? (
                <div
                  className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    quotaExhausted
                      ? 'bg-[#E5535B]/10 border-[#E5535B]/35 text-[#F4B8BC]'
                      : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#A6A6AE]'
                  }`}
                >
                  <span>
                    {quotaExhausted
                      ? `Лимит треков за сессию исчерпан (${sessionTracksSubmitted} из ${sessionMaxTracks})`
                      : `Лимит за сессию: осталось ${sessionRemainingTracks} из ${sessionMaxTracks} треков`}
                  </span>
                  <span className="font-mono tabular-nums text-[#F5F5F7]">
                    {sessionTracksSubmitted} / {sessionMaxTracks}
                  </span>
                </div>
              ) : null}

              {error ? (
                <p className="text-xs text-[#F4B8BC] bg-[#E5535B]/10 border border-[#E5535B]/30 rounded-2xl px-4 py-3">
                  {error}
                </p>
              ) : null}

              {successNotice ? (
                <p className="text-xs text-[#B6EBD1] bg-[#4CC38A]/10 border border-[#4CC38A]/30 rounded-2xl px-4 py-3">
                  {successNotice}
                </p>
              ) : null}

              {inputMode === 'search' ? (
                <div className="space-y-4">
                  <div className="relative">
                    <Search
                      className="w-4 h-4 text-[#7C7C85] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      strokeWidth={1.5}
                    />
                    <input
                      ref={desktopSearchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSuccessNotice(null);
                      }}
                      placeholder="Название песни или исполнитель"
                      className="w-full h-12 pl-10 pr-10 rounded-xl bg-[#060607] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                    />
                    {searching ? (
                      <Loader2
                        className="w-4 h-4 text-[#F5F5F7] animate-spin absolute right-3 top-1/2 -translate-y-1/2"
                        strokeWidth={1.5}
                      />
                    ) : searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Очистить поиск"
                        className="w-8 h-8 rounded-xl text-[#7C7C85] hover:text-[#F5F5F7] flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 transition-colors"
                      >
                        <X className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    ) : null}
                  </div>

                  {/* Platform Filter Bar */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {SEARCH_SOURCES.map((src) => {
                      const active = searchSource === src.id;
                      return (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => setSearchSource(src.id)}
                          className={`h-8 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#1C1C20] border-[#F5F5F7]/50 text-[#F5F5F7]'
                              : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                          }`}
                        >
                          {src.label}
                        </button>
                      );
                    })}
                  </div>

                  {searchQuery.trim().length < 2 ? (
                    <div className="space-y-2">
                      <span className="block text-xs text-[#7C7C85]">Быстрый поиск</span>
                      <div className="flex flex-wrap gap-2">
                        {POPULAR_SEARCHES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => setSearchQuery(q)}
                            className="h-10 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs text-[#F5F5F7] transition-colors duration-150"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : searchResults.length === 0 && !searching ? (
                    <p className="text-xs text-[#7C7C85] text-center py-6">
                      Ничего не найдено, выберите другую площадку или вкладку «По ссылке»
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F5F5F7]/[0.06] rounded-2xl border border-[#F5F5F7]/[0.08] overflow-hidden bg-[#060607]">
                      {searchResults.map((track) => (
                        <li
                          key={track.url}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <TrackCover
                              src={track.thumbnailUrl}
                              alt={track.title}
                              className="w-11 h-11 rounded-xl shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#F5F5F7] truncate">
                                {track.title}
                              </p>
                              <p className="text-xs text-[#7C7C85] truncate">
                                {track.artist} · {track.providerLabel}
                                {track.durationText ? (
                                  <span className="font-mono tabular-nums">
                                    {' '}
                                    · {track.durationText}
                                  </span>
                                ) : null}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={submittingTrackUrl === track.url || quotaExhausted}
                            onClick={() => handleSubmitSearchedTrack(track)}
                            className="h-11 inline-flex items-center gap-2 px-4 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] active:scale-[0.98] disabled:opacity-45 text-[#0B0B0D] font-medium text-xs transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
                          >
                            {submittingTrackUrl === track.url ? (
                              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                            ) : (
                              <Send className="w-4 h-4" strokeWidth={1.5} />
                            )}
                            Отправить
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : inputMode === 'link' ? (
                <form onSubmit={handleSubmitLink} className="space-y-4">
                  <div className="space-y-2">
                    <label
                      htmlFor="guest-url-input"
                      className="block text-xs font-medium text-[#A6A6AE]"
                    >
                      Яндекс Музыка, VK Музыка, Звук, МТС Музыка, ОК, RuTube, YouTube, SoundCloud, Spotify
                    </label>
                    <div className="relative">
                      <Link2
                        className="w-4 h-4 text-[#7C7C85] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        strokeWidth={1.5}
                      />
                      <input
                        id="guest-url-input"
                        type="text"
                        inputMode="url"
                        required
                        value={url}
                        onChange={(e) => {
                          setUrl(e.target.value);
                          setSuccessNotice(null);
                        }}
                        placeholder="Ссылка на трек или текст «Поделиться»"
                        className="w-full h-12 pl-10 pr-10 rounded-xl bg-[#060607] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                      />
                      {resolving ? (
                        <Loader2
                          className="w-4 h-4 text-[#F5F5F7] animate-spin absolute right-3 top-1/2 -translate-y-1/2"
                          strokeWidth={1.5}
                        />
                      ) : null}
                    </div>
                  </div>

                  {isLikelyPlaylistLinkClient(url) ? (
                    <div className="rounded-2xl bg-[#1C1C20] border border-[#F5F5F7]/35 p-4 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-[#F5F5F7]">
                        Это ссылка на плейлист, можно выбрать сразу несколько песен
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setHandoffPlaylistUrl(url.trim());
                          setInputMode('playlist');
                          setError(null);
                        }}
                        className="h-9 inline-flex items-center gap-2 px-3 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] text-[#0B0B0D] font-medium text-xs transition-colors whitespace-nowrap"
                      >
                        <ListMusic className="w-4 h-4" strokeWidth={1.5} />
                        Открыть плейлист
                      </button>
                    </div>
                  ) : null}

                  {preview ? (
                    <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
                      <TrackCover
                        src={preview.thumbnailUrl}
                        alt={preview.title}
                        className="w-12 h-12 rounded-xl shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#F5F5F7] truncate">
                          {customTitle || preview.title}
                        </p>
                        <p className="text-xs text-[#7C7C85] truncate">
                          {preview.providerLabel} · {preview.artist}
                          {preview.durationText ? ` · ${preview.durationText}` : ''}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <label
                      htmlFor="guest-title-input"
                      className="block text-xs font-medium text-[#A6A6AE]"
                    >
                      Название песни (если сервис скрыл его по ссылке)
                    </label>
                    <input
                      id="guest-title-input"
                      type="text"
                      maxLength={160}
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="Необязательно"
                      className="w-full h-11 px-4 rounded-xl bg-[#060607] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !url.trim() || quotaExhausted}
                    className="w-full h-12 inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] active:scale-[0.98] disabled:opacity-45 text-[#0B0B0D] font-medium text-sm transition-[background-color,transform] duration-150"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Send className="w-4 h-4" strokeWidth={1.5} />
                    )}
                    {quotaExhausted
                      ? 'Лимит треков за сессию исчерпан'
                      : room.settings.moderationEnabled
                        ? 'Отправить на модерацию'
                        : 'Добавить в очередь'}
                  </button>
                </form>
              ) : (
                <PlaylistBulkImporter
                  roomCode={room.code}
                  guestClientId={guestClientId}
                  submittedBy="Гость"
                  maxSelectable={
                    sessionRemainingTracks !== null ? sessionRemainingTracks : 300
                  }
                  isHost={false}
                  moderationEnabled={room.settings.moderationEnabled}
                  initialPlaylistUrl={handoffPlaylistUrl}
                  onAdded={(nextRoom, summary, nextSession) => {
                    onRoomChange(nextRoom);
                    onGuestSessionChange(nextSession);
                    setSuccessNotice(summary);
                    setError(null);
                  }}
                />
              )}
            </section>
          </div>

          {/* Secondary Column: Live Submitted Tracks Statuses + Upcoming Queue */}
          <div className="lg:col-span-5 space-y-5 lg:space-y-6">
            <section className="rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#F5F5F7]/[0.08] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-medium text-[#F5F5F7]">Ваши заявки</h2>
                  <span className="text-xs font-mono tabular-nums text-[#7C7C85]">
                    {mySubmissions.length}
                  </span>
                </div>

                {mySubmissions.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    {mySubmissionStats.playing > 0 ? (
                      <span className="text-[#F5F5F7] font-medium">В эфире</span>
                    ) : null}
                    {mySubmissionStats.pending > 0 ? (
                      <>
                        {mySubmissionStats.playing > 0 ? (
                          <span className="text-[#7C7C85]" aria-hidden="true">
                            ·
                          </span>
                        ) : null}
                        <span className="text-[#F5F5F7] tabular-nums">
                          На проверке: {mySubmissionStats.pending}
                        </span>
                      </>
                    ) : null}
                    {mySubmissionStats.queued > 0 ? (
                      <>
                        {mySubmissionStats.playing > 0 || mySubmissionStats.pending > 0 ? (
                          <span className="text-[#7C7C85]" aria-hidden="true">
                            ·
                          </span>
                        ) : null}
                        <span className="text-[#4CC38A] tabular-nums">
                          В очереди: {mySubmissionStats.queued}
                        </span>
                      </>
                    ) : null}
                    {mySubmissionStats.rejected > 0 ? (
                      <>
                        {mySubmissionStats.playing > 0 ||
                        mySubmissionStats.pending > 0 ||
                        mySubmissionStats.queued > 0 ? (
                          <span className="text-[#7C7C85]" aria-hidden="true">
                            ·
                          </span>
                        ) : null}
                        <span className="text-[#F4B8BC] tabular-nums">
                          Отклонено: {mySubmissionStats.rejected}
                        </span>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {mySubmissions.length === 0 ? (
                <div className="px-5 py-7 text-center space-y-3">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#F5F5F7]">
                      Вы ещё не предлагали песни
                    </p>
                    <p className="text-xs text-[#7C7C85] leading-relaxed">
                      <span className="lg:hidden">
                        Найдите трек в нижней строке поиска: здесь сразу появится живой статус проверки и место в очереди
                      </span>
                      <span className="hidden lg:inline">
                        Найдите трек слева: здесь сразу появится живой статус проверки и позиция в очереди
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openSearchForAnotherTrack}
                    className="lg:hidden h-11 inline-flex items-center justify-center gap-2 px-5 rounded-full bg-[#F5F5F7] active:scale-[0.98] text-[#060607] font-semibold text-xs transition-[background-color,transform] duration-150"
                  >
                    <Search className="w-4 h-4" strokeWidth={1.75} />
                    Предложить первый трек
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-[#F5F5F7]/[0.06]">
                  <AnimatePresence initial={false}>
                    {mySubmissions.map(({ track, queuePos }) => (
                      <motion.li
                        key={track.id}
                        layout
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                        className="px-5 py-4 space-y-2.5"
                      >
                        <div className="flex items-start gap-3">
                          <TrackCover
                            src={track.thumbnailUrl}
                            alt={track.title}
                            className="w-11 h-11 rounded-2xl shrink-0 mt-0.5"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#F5F5F7] truncate">
                                  {track.title}
                                </p>
                                <p className="text-xs text-[#7C7C85] truncate">{track.artist}</p>
                              </div>
                              {track.status === 'queued' && queuePos ? (
                                <span className="font-mono tabular-nums text-sm font-semibold text-[#4CC38A] shrink-0">
                                  #{queuePos}
                                </span>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-2 text-xs pt-0.5">
                              <SubmissionStatusLabel status={track.status} queuePos={queuePos} />
                            </div>
                          </div>
                        </div>

                        {/* Live 3-step lifecycle progress bar for active tracks */}
                        {track.status === 'pending' ||
                        track.status === 'queued' ||
                        track.status === 'playing' ? (
                          <div
                            aria-hidden="true"
                            className="grid grid-cols-3 gap-1.5 pl-14"
                          >
                            <span
                              className={`h-1 rounded-full transition-colors duration-200 ${
                                track.status === 'pending'
                                  ? 'bg-[#F5F5F7]'
                                  : track.status === 'queued'
                                    ? 'bg-[#4CC38A]'
                                    : 'bg-[#F5F5F7]'
                              }`}
                            />
                            <span
                              className={`h-1 rounded-full transition-colors duration-200 ${
                                track.status === 'queued'
                                  ? 'bg-[#4CC38A]'
                                  : track.status === 'playing'
                                    ? 'bg-[#F5F5F7]'
                                    : 'bg-[#F5F5F7]/[0.12]'
                              }`}
                            />
                            <span
                              className={`h-1 rounded-full transition-colors duration-200 ${
                                track.status === 'playing'
                                  ? 'bg-[#F5F5F7]'
                                  : 'bg-[#F5F5F7]/[0.12]'
                              }`}
                            />
                          </div>
                        ) : null}

                        {track.status === 'rejected' ? (
                          <div className="pl-14 space-y-2">
                            {track.rejectReason ? (
                              <div className="rounded-2xl bg-[#060607] border border-[#E5535B]/30 px-3.5 py-2.5 text-xs text-[#F5F5F7] leading-relaxed break-words flex items-start gap-2">
                                <MessageSquare
                                  className="w-4 h-4 text-[#E5535B] shrink-0 mt-0.5"
                                  strokeWidth={1.5}
                                />
                                <span>
                                  <span className="text-[#F4B8BC] font-medium">Комментарий: </span>
                                  {track.rejectReason}
                                </span>
                              </div>
                            ) : null}
                            {!quotaExhausted ? (
                              <button
                                type="button"
                                onClick={openSearchForAnotherTrack}
                                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-full bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.09] text-xs font-medium text-[#F5F5F7] transition-colors duration-150"
                              >
                                <Search className="w-3.5 h-3.5 text-[#A6A6AE]" strokeWidth={1.75} />
                                Предложить другой трек
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              )}
            </section>

            <section className="rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#F5F5F7]/[0.08] flex items-center justify-between">
                <h2 className="text-sm font-medium text-[#F5F5F7]">Очередь эфира</h2>
                <span className="text-xs font-mono tabular-nums text-[#7C7C85]">
                  {room.queue.length}
                </span>
              </div>

              {room.queue.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <p className="text-xs text-[#7C7C85]">
                    Очередь пока пуста, ваша песня может стать следующей
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#F5F5F7]/[0.06]">
                  {room.queue.map((item, idx) => {
                    const isMine = item.guestClientId === guestClientId;
                    return (
                      <li
                        key={item.id}
                        className="screen-queue-item px-5 py-3 flex items-center gap-3"
                        style={{ animationDelay: `${Math.min(idx * 35, 180)}ms` }}
                      >
                        <span className="text-xs font-mono tabular-nums text-[#7C7C85] w-5 shrink-0">
                          {idx + 1}
                        </span>
                        <TrackCover
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-10 h-10 rounded-xl shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#F5F5F7] truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-[#7C7C85] truncate">
                            {item.artist} · {item.providerLabel}
                            {isMine ? (
                              <>
                                {' '}
                                · <span className="text-[#F5F5F7] font-medium">Ваш трек</span>
                              </>
                            ) : null}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      </main>

      {/* Mobile Backdrop for Expandable Bottom Request Sheet */}
      <AnimatePresence>
        {mobileDrawerOpen ? (
          <motion.div
            key="mobile-drawer-backdrop"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setMobileDrawerOpen(false)}
            className="fixed inset-0 z-30 bg-[#060607]/68 backdrop-blur-[2px] lg:hidden"
          />
        ) : null}
      </AnimatePresence>

      {/* Mobile Bottom Thumb-Zone Search & Request Dock */}
      <div className="fixed inset-x-0 bottom-0 z-40 lg:hidden">
        {/* Floating Confirmation / Error Banner when Sheet is Closed */}
        <AnimatePresence>
          {!mobileDrawerOpen && (successNotice || error) ? (
            <motion.div
              key="mobile-dock-notice"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="px-3 pb-2 max-w-2xl mx-auto"
            >
              <div
                role="status"
                className={`rounded-2xl px-4 py-2.5 border backdrop-blur-md flex items-center justify-between gap-2 text-xs ${
                  error
                    ? 'bg-[#131316]/95 border-[#E5535B]/45 text-[#F4B8BC]'
                    : 'bg-[#131316]/95 border-[#4CC38A]/45 text-[#B6EBD1]'
                }`}
              >
                <span className="min-w-0 leading-snug inline-flex items-center gap-2">
                  {!error ? <Check className="w-4 h-4 text-[#4CC38A] shrink-0" strokeWidth={2} /> : null}
                  <span>{error ?? successNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccessNotice(null);
                  }}
                  aria-label="Скрыть сообщение"
                  className="w-8 h-8 rounded-full text-[#7C7C85] hover:text-[#F5F5F7] flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Expandable Request Sheet Anchored Directly Above Thumb Search Bar */}
        <AnimatePresence>
          {mobileDrawerOpen ? (
            <motion.div
              key="mobile-request-sheet"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl mx-auto rounded-t-3xl bg-[#131316] border-t border-x border-[#F5F5F7]/[0.12] max-h-[66dvh] flex flex-col overflow-hidden"
            >
              {/* Drag Handle Affordance */}
              <div className="pt-2.5 pb-1 flex justify-center shrink-0">
                <span className="w-10 h-1 rounded-full bg-[#F5F5F7]/20" aria-hidden="true" />
              </div>

              {/* Sheet Header with Connected Mode Switcher */}
              <div className="px-4 py-2.5 border-b border-[#F5F5F7]/[0.08] flex items-center justify-between gap-2 shrink-0">
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#060607] border border-[#F5F5F7]/[0.09] min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('search');
                      setError(null);
                      window.setTimeout(() => mobileSearchInputRef.current?.focus(), 40);
                    }}
                    className={`h-8 px-3 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                      inputMode === 'search'
                        ? 'bg-[#F5F5F7] text-[#060607]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Поиск
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('link');
                      setError(null);
                    }}
                    className={`h-8 px-3 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                      inputMode === 'link'
                        ? 'bg-[#F5F5F7] text-[#060607]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Ссылка
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('playlist');
                      setError(null);
                    }}
                    className={`h-8 px-3 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                      inputMode === 'playlist'
                        ? 'bg-[#F5F5F7] text-[#060607]'
                        : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Плейлист
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {sessionMaxTracks > 0 ? (
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        quotaExhausted ? 'text-[#F4B8BC]' : 'text-[#7C7C85]'
                      }`}
                    >
                      {sessionTracksSubmitted}/{sessionMaxTracks}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(false)}
                    aria-label="Закрыть панель заказа"
                    className="w-10 h-10 rounded-full text-[#A6A6AE] hover:text-[#F5F5F7] hover:bg-[#1C1C20] flex items-center justify-center transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
                {quotaExhausted ? (
                  <p className="text-xs text-[#F4B8BC] bg-[#E5535B]/10 border border-[#E5535B]/35 rounded-2xl px-3.5 py-2.5 tabular-nums">
                    Лимит треков за сессию исчерпан ({sessionTracksSubmitted} из {sessionMaxTracks})
                  </p>
                ) : null}

                {error ? (
                  <p className="text-xs text-[#F4B8BC] bg-[#E5535B]/10 border border-[#E5535B]/30 rounded-2xl px-3.5 py-2.5">
                    {error}
                  </p>
                ) : null}

                {inputMode === 'search' ? (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                      {SEARCH_SOURCES.map((src) => {
                        const active = searchSource === src.id;
                        return (
                          <button
                            key={src.id}
                            type="button"
                            onClick={() => setSearchSource(src.id)}
                            className={`h-9 px-3.5 rounded-full border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                              active
                                ? 'bg-[#1C1C20] border-[#F5F5F7]/55 text-[#F5F5F7]'
                                : 'bg-[#060607] border-[#F5F5F7]/[0.08] text-[#7C7C85]'
                            }`}
                          >
                            {src.label}
                          </button>
                        );
                      })}
                    </div>

                    {searchQuery.trim().length < 2 ? (
                      <div className="space-y-2.5">
                        <span className="block text-xs text-[#7C7C85]">Быстрый поиск</span>
                        <div className="flex flex-wrap gap-2">
                          {POPULAR_SEARCHES.map((q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => setSearchQuery(q)}
                              className="h-11 px-4 rounded-full bg-[#1C1C20] active:scale-[0.98] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-[background-color,transform] duration-150"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : searchResults.length === 0 && !searching ? (
                      <div className="py-6 text-center space-y-3">
                        <p className="text-xs text-[#7C7C85]">
                          Ничего не найдено, попробуйте другую площадку или отправьте ссылку
                        </p>
                        <button
                          type="button"
                          onClick={() => setInputMode('link')}
                          className="h-11 inline-flex items-center gap-2 px-4 rounded-full bg-[#1C1C20] border border-[#F5F5F7]/[0.12] text-xs font-medium text-[#F5F5F7]"
                        >
                          <Link2 className="w-4 h-4 text-[#F5F5F7]" strokeWidth={1.5} />
                          Вставить ссылку
                        </button>
                      </div>
                    ) : (
                      <ul className="divide-y divide-[#F5F5F7]/[0.06] rounded-2xl border border-[#F5F5F7]/[0.08] overflow-hidden bg-[#060607]">
                        {searchResults.map((track) => (
                          <li
                            key={track.url}
                            className="px-3.5 py-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <TrackCover
                                src={track.thumbnailUrl}
                                alt={track.title}
                                className="w-11 h-11 rounded-xl shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#F5F5F7] truncate">
                                  {track.title}
                                </p>
                                <p className="text-xs text-[#7C7C85] truncate">
                                  {track.artist} · {track.providerLabel}
                                  {track.durationText ? (
                                    <span className="font-mono tabular-nums">
                                      {' '}
                                      · {track.durationText}
                                    </span>
                                  ) : null}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={submittingTrackUrl === track.url || quotaExhausted}
                              onClick={() => handleSubmitSearchedTrack(track)}
                              className="h-11 inline-flex items-center justify-center gap-1.5 px-4 rounded-full bg-[#F5F5F7] active:scale-[0.98] disabled:opacity-45 text-[#060607] font-semibold text-xs transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
                            >
                              {submittingTrackUrl === track.url ? (
                                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                              ) : (
                                <Send className="w-4 h-4" strokeWidth={1.5} />
                              )}
                              Предложить
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : inputMode === 'link' ? (
                  <form onSubmit={handleSubmitLink} className="space-y-4">
                    <div className="space-y-2">
                      <label
                        htmlFor="guest-url-input-mobile"
                        className="block text-xs font-medium text-[#A6A6AE]"
                      >
                        Ссылка с Яндекс Музыки, VK, YouTube, SoundCloud, Spotify
                      </label>
                      <div className="relative">
                        <Link2
                          className="w-4 h-4 text-[#7C7C85] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                          strokeWidth={1.5}
                        />
                        <input
                          id="guest-url-input-mobile"
                          type="text"
                          inputMode="url"
                          required
                          value={url}
                          onChange={(e) => {
                            setUrl(e.target.value);
                            setSuccessNotice(null);
                          }}
                          placeholder="Вставьте ссылку или «Поделиться»"
                          className="w-full h-12 pl-10 pr-10 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                        />
                        {resolving ? (
                          <Loader2
                            className="w-4 h-4 text-[#F5F5F7] animate-spin absolute right-3.5 top-1/2 -translate-y-1/2"
                            strokeWidth={1.5}
                          />
                        ) : null}
                      </div>
                    </div>

                    {isLikelyPlaylistLinkClient(url) ? (
                      <div className="rounded-2xl bg-[#1C1C20] border border-[#F5F5F7]/35 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                        <p className="text-xs text-[#F5F5F7]">
                          Похоже на плейлист, выберите сразу несколько треков
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setHandoffPlaylistUrl(url.trim());
                            setInputMode('playlist');
                            setError(null);
                          }}
                          className="h-10 inline-flex items-center gap-2 px-4 rounded-full bg-[#F5F5F7] text-[#060607] font-medium text-xs whitespace-nowrap"
                        >
                          <ListMusic className="w-4 h-4" strokeWidth={1.5} />
                          Открыть плейлист
                        </button>
                      </div>
                    ) : null}

                    {preview ? (
                      <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
                        <TrackCover
                          src={preview.thumbnailUrl}
                          alt={preview.title}
                          className="w-12 h-12 rounded-xl shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#F5F5F7] truncate">
                            {customTitle || preview.title}
                          </p>
                          <p className="text-xs text-[#7C7C85] truncate">
                            {preview.providerLabel} · {preview.artist}
                          </p>
                        </div>
                      </div>
                    ) : null}

                    <input
                      type="text"
                      maxLength={160}
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="Название песни (необязательно)"
                      className="w-full h-11 px-4 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                    />

                    <button
                      type="submit"
                      disabled={submitting || !url.trim() || quotaExhausted}
                      className="w-full h-12 inline-flex items-center justify-center gap-2 px-5 rounded-full bg-[#F5F5F7] active:scale-[0.98] disabled:opacity-45 text-[#060607] font-semibold text-sm transition-[background-color,transform] duration-150"
                    >
                      {submitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Send className="w-4 h-4" strokeWidth={1.5} />
                      )}
                      {quotaExhausted
                        ? 'Лимит треков исчерпан'
                        : room.settings.moderationEnabled
                          ? 'Предложить трек'
                          : 'Добавить в очередь'}
                    </button>
                  </form>
                ) : (
                  <PlaylistBulkImporter
                    roomCode={room.code}
                    guestClientId={guestClientId}
                    submittedBy="Гость"
                    maxSelectable={
                      sessionRemainingTracks !== null ? sessionRemainingTracks : 300
                    }
                    isHost={false}
                    moderationEnabled={room.settings.moderationEnabled}
                    initialPlaylistUrl={handoffPlaylistUrl}
                    onAdded={(nextRoom, summary, nextSession) => {
                      onRoomChange(nextRoom);
                      onGuestSessionChange(nextSession);
                      setSuccessNotice(summary);
                      setError(null);
                      setMobileDrawerOpen(false);
                    }}
                  />
                )}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Pinned Bottom Thumb-Zone Search Bar (<= 15% mobile sticky cap) */}
        <div className="bg-[#0B0B0D]/94 backdrop-blur-md border-t border-[#F5F5F7]/[0.10] px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="max-w-2xl mx-auto flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-[#A6A6AE] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                ref={mobileSearchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => {
                  setInputMode('search');
                  setMobileDrawerOpen(true);
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setInputMode('search');
                  setMobileDrawerOpen(true);
                  setSuccessNotice(null);
                }}
                placeholder={quotaExhausted ? 'Лимит треков исчерпан' : 'Найти и предложить трек'}
                className={`w-full h-11 pl-11 pr-10 rounded-full bg-[#1C1C20] border text-sm text-[#F5F5F7] placeholder:text-[#7C7C85] transition-colors ${
                  mobileDrawerOpen && inputMode === 'search'
                    ? 'border-[#F5F5F7]/60'
                    : 'border-[#F5F5F7]/[0.12]'
                }`}
              />
              {searching ? (
                <Loader2
                  className="w-4 h-4 text-[#F5F5F7] animate-spin absolute right-3.5 top-1/2 -translate-y-1/2"
                  strokeWidth={1.5}
                />
              ) : searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    mobileSearchInputRef.current?.focus();
                  }}
                  aria-label="Очистить поиск"
                  className="w-9 h-9 rounded-full text-[#7C7C85] hover:text-[#F5F5F7] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => {
                if (mobileDrawerOpen && inputMode === 'link') {
                  setMobileDrawerOpen(false);
                } else {
                  setInputMode('link');
                  setMobileDrawerOpen(true);
                  setError(null);
                }
              }}
              aria-label="Предложить трек по ссылке"
              title="По ссылке"
              className={`w-11 h-11 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                mobileDrawerOpen && inputMode === 'link'
                  ? 'bg-[#F5F5F7] border-[#F5F5F7] text-[#060607]'
                  : 'bg-[#1C1C20] border-[#F5F5F7]/[0.12] text-[#F5F5F7]'
              }`}
            >
              <Link2 className="w-4 h-4" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => {
                if (mobileDrawerOpen && inputMode === 'playlist') {
                  setMobileDrawerOpen(false);
                } else {
                  setInputMode('playlist');
                  setMobileDrawerOpen(true);
                  setError(null);
                }
              }}
              aria-label="Импорт плейлиста"
              title="Плейлист"
              className={`w-11 h-11 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                mobileDrawerOpen && inputMode === 'playlist'
                  ? 'bg-[#F5F5F7] border-[#F5F5F7] text-[#060607]'
                  : 'bg-[#1C1C20] border-[#F5F5F7]/[0.12] text-[#F5F5F7]'
              }`}
            >
              <ListMusic className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniLiveEqualizer() {
  return (
    <span aria-hidden="true" className="inline-flex items-end gap-[2px] h-3.5 w-3.5 shrink-0">
      <span
        className="eq-bar w-[3px] h-full rounded-[1px] bg-[#F5F5F7]"
        style={{ animationDelay: '0ms' }}
      />
      <span
        className="eq-bar w-[3px] h-full rounded-[1px] bg-[#F5F5F7]"
        style={{ animationDelay: '180ms' }}
      />
      <span
        className="eq-bar w-[3px] h-full rounded-[1px] bg-[#F5F5F7]"
        style={{ animationDelay: '340ms' }}
      />
    </span>
  );
}

function SubmissionStatusLabel({
  status,
  queuePos,
}: {
  status: TrackItem['status'];
  queuePos?: number;
}) {
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[#F5F5F7]">
        <Clock className="w-4 h-4 shrink-0" strokeWidth={1.5} />
        На проверке у хоста
      </span>
    );
  }
  if (status === 'queued') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[#4CC38A]">
        <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
        <span>
          {queuePos === 1 ? 'В очереди · Следующий' : 'В очереди'}
        </span>
        <span className="font-mono tabular-nums font-semibold">
          {queuePos ? `#${queuePos}` : ''}
        </span>
      </span>
    );
  }
  if (status === 'playing') {
    return (
      <span className="inline-flex items-center gap-2 text-[#F5F5F7] font-medium">
        <MiniLiveEqualizer />
        Играет сейчас
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[#F4B8BC]">
        <XCircle className="w-4 h-4 text-[#E5535B] shrink-0" strokeWidth={1.5} />
        Отклонено модератором
      </span>
    );
  }
  return <span className="text-[#7C7C85]">Уже прозвучало</span>;
}
