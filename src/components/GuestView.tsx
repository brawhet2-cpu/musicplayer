import {
  ArrowLeft,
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
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatTime,
  formatTimeoutShort,
  resolveTrackUrl,
  searchTracks,
  submitTrack,
} from '../lib/api';
import { useAdaptiveTrackPalette } from '../hooks/useAdaptiveTrackPalette';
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

function getProviderLabelClass(providerLabel: string): string {
  switch (providerLabel) {
    case 'YouTube Music':
      return 'text-teal-300/90';
    case 'Deezer':
      return 'text-violet-300/90';
    case 'Apple Music':
      return 'text-rose-300/90';
    case 'Audius':
      return 'text-sky-300/90';
    default:
      return 'text-slate-300';
  }
}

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
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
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
  const onLocalExpireRef = useRef(onLocalExpire);
  onLocalExpireRef.current = onLocalExpire;

  const timeoutLabel = formatTimeoutShort(room.settings.guestTimeoutSec);

  // Configurable guest auto-kick countdown timer
  useEffect(() => {
    if (sessionExpiredReason) return;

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
  }, [sessionExpiresAt, sessionExpiredReason]);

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

  const handleSubmitLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError('Вставьте ссылку на трек из музыкального сервиса.');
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
      setSuccessNotice(
        result.requiresModeration
          ? `Трек «${result.track.title}» отправлен модератору на проверку.`
          : `Трек «${result.track.title}» добавлен в очередь плеера.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить трек.');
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
      setSuccessNotice(
        result.requiresModeration
          ? `Трек «${result.track.title}» отправлен модератору на проверку.`
          : `Трек «${result.track.title}» добавлен в очередь плеера.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить трек.');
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
      <div className="min-h-screen bg-[#090E14] text-slate-100 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#111822] border border-white/[0.08] p-7 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-teal-500/15 border border-teal-400/30 text-teal-300 flex items-center justify-center mx-auto">
            <QrCode className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-50">Сессия завершена</h1>
            <p className="text-sm text-slate-300 leading-relaxed">{sessionExpiredReason}</p>
            <p className="text-xs text-slate-400">
              Ваши уже отправленные треки остались у модератора и прозвучат в порядке очереди.
            </p>
          </div>
          {myRejectedWithReason.length > 0 ? (
            <div className="text-left space-y-2 rounded-xl bg-rose-500/10 border border-rose-500/25 p-3.5">
              <p className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                Комментарии модератора по отклонённым трекам:
              </p>
              <ul className="space-y-1.5">
                {myRejectedWithReason.slice(0, 3).map(({ track }) => (
                  <li key={track.id} className="text-xs text-slate-200 leading-relaxed break-words">
                    <span className="font-medium text-slate-50">{track.title}:</span>{' '}
                    <span className="text-rose-200">{track.rejectReason}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={onReconnectGuest}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-[#061314] font-semibold text-sm transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Подключиться ещё на {timeoutLabel}
            </button>
            {canReturnToHost ? (
              <button
                type="button"
                onClick={onReturnToHost}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-slate-100 text-sm font-medium transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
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
  const guestSiteAccent =
    adaptivePalette?.accent ??
    resolveThemeTokens(
      guestLayout.globalTheme,
      guestLayout.globalTheme,
      guestLayout.customGlobalColors
    ).accent;
  const showGuestBackdrop =
    guestSiteEffects.type !== 'none' && guestSiteEffects.applyToSite !== false;

  return (
    <div className="min-h-screen bg-[#090E14] text-slate-100 flex flex-col relative">
      {showGuestBackdrop ? (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <ScreenEffectsCanvas
            config={{
              ...guestSiteEffects,
              opacity: Math.max(0.25, Math.round(guestSiteEffects.opacity * 0.58 * 100) / 100),
            }}
            isPlaying={Boolean(room.nowPlaying)}
            accentColor={guestSiteAccent}
          />
        </div>
      ) : null}

      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[#090E14]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-lg font-extrabold tracking-tight font-[var(--font-display)] text-slate-50 whitespace-nowrap shrink-0">
              Эфир
            </span>
            <span aria-hidden="true" className="text-slate-600">
              /
            </span>
            <span className="text-sm text-slate-300 truncate">{room.name}</span>
          </div>

          <div className="shrink-0">
            {canReturnToHost ? (
              <button
                type="button"
                onClick={onReturnToHost}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-400/30 text-teal-200 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                К пульту модератора
              </button>
            ) : (
              <button
                type="button"
                onClick={onLeaveRoom}
                className="px-3 py-2 min-h-[40px] rounded-xl text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors whitespace-nowrap"
              >
                Выйти
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8">
        {/* Clean Unboxed Status Metadata + Dynamic Session Timer */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 pb-5">
          <div className="flex flex-wrap items-center gap-2">
            <span>Комната</span>
            <span className="font-mono tabular-nums text-slate-200">{room.code}</span>
            <span aria-hidden="true">·</span>
            <span>
              {room.settings.moderationEnabled ? 'Заявки проверяет модератор' : 'Автодобавление'}
            </span>
            <span aria-hidden="true">·</span>
            <span className={connected ? 'text-emerald-400/90' : 'text-amber-400'}>
              {connected ? 'Онлайн' : 'Подключение...'}
            </span>
          </div>
          <span
            className={`font-mono tabular-nums ${
              secondsLeft <= 30 ? 'text-teal-300 font-medium' : 'text-slate-400'
            }`}
          >
            Сессия: {formatTime(secondsLeft)}
          </span>
        </div>

        {/* Live Moderator Rejection Notifications for This Guest */}
        {rejectionAlerts.length > 0 ? (
          <div className="space-y-2.5 pb-5">
            {rejectionAlerts.map((alert) => (
              <div
                key={alert.trackId}
                role="status"
                className="rounded-2xl bg-rose-500/10 border border-rose-500/35 px-4 py-3.5 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-300 flex items-center justify-center shrink-0 mt-0.5">
                    <XCircle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-xs font-semibold text-rose-200">
                      Модератор отклонил ваш трек
                    </p>
                    <p className="text-sm font-semibold text-slate-50 truncate">
                      {alert.trackTitle}
                      {alert.trackArtist ? (
                        <span className="font-normal text-slate-300"> — {alert.trackArtist}</span>
                      ) : null}
                    </p>
                    {alert.rejectReason ? (
                      <div className="mt-1.5 rounded-xl bg-[#090E14]/70 border border-rose-400/25 px-3 py-2 text-xs text-rose-100 leading-relaxed break-words flex items-start gap-2">
                        <MessageSquare className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                        <span>
                          <span className="text-rose-300 font-medium">Комментарий модератора: </span>
                          {alert.rejectReason}
                        </span>
                      </div>
                    ) : (
                      <p className="text-xs text-rose-200/75">
                        Причина не указана — вы можете предложить другую песню.
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDismissRejectionAlert(alert.trackId)}
                  aria-label="Скрыть уведомление"
                  className="p-1.5 rounded-lg text-rose-200/70 hover:text-rose-100 hover:bg-rose-500/15 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Column: Now Playing + Song Search / Link Paste */}
          <div className="lg:col-span-7 space-y-5">
            <section className="rounded-2xl bg-[#111822] border border-white/[0.08] p-4 sm:p-5">
              {room.nowPlaying ? (
                <div className="flex items-center gap-4">
                  <TrackCover
                    src={room.nowPlaying.thumbnailUrl}
                    alt={room.nowPlaying.title}
                    className="w-16 h-16 rounded-xl border border-white/10"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="text-teal-400 font-medium">Сейчас играет</span>
                      <span aria-hidden="true">·</span>
                      <span>{room.nowPlaying.providerLabel}</span>
                    </div>
                    <p className="text-base font-bold text-slate-50 truncate">
                      {room.nowPlaying.title}
                    </p>
                    <p className="text-xs text-slate-400 truncate">{room.nowPlaying.artist}</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3.5 text-sm text-slate-400">
                  <div className="w-12 h-12 rounded-xl bg-white/[0.04] border border-white/[0.07] flex items-center justify-center shrink-0 text-teal-400/80">
                    <Disc3 className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-100">Эфир свободен</p>
                    <p className="text-xs text-slate-400">
                      Найдите песню по названию или отправьте ссылку — трек заиграет полностью.
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* Track Request Card */}
            <section className="rounded-2xl bg-[#111822] border border-white/[0.08] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-slate-50">
                    Заказать песню
                  </h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Найдите трек по названию или вставьте ссылку с любого сервиса.
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#090E14] border border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('search');
                      setError(null);
                    }}
                    className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      inputMode === 'search'
                        ? 'bg-[#172130] text-slate-50'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    Поиск песни
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('link');
                      setError(null);
                    }}
                    className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      inputMode === 'link'
                        ? 'bg-[#172130] text-slate-50'
                        : 'text-slate-400 hover:text-slate-100'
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
                    className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      inputMode === 'playlist'
                        ? 'bg-[#172130] text-slate-50'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    Плейлист
                  </button>
                </div>
              </div>

              {sessionMaxTracks > 0 ? (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    quotaExhausted
                      ? 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                      : 'bg-[#090E14] border-white/[0.08] text-slate-300'
                  }`}
                >
                  <span>
                    {quotaExhausted
                      ? `Лимит треков за эту сессию исчерпан (${sessionTracksSubmitted} из ${sessionMaxTracks}).`
                      : `Лимит за сессию: осталось ${sessionRemainingTracks} из ${sessionMaxTracks} треков`}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] opacity-80">
                    {sessionTracksSubmitted} / {sessionMaxTracks}
                  </span>
                </div>
              ) : null}

              {error ? (
                <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
                  {error}
                </p>
              ) : null}

              {successNotice ? (
                <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3.5 py-2.5">
                  {successNotice}
                </p>
              ) : null}

              {inputMode === 'search' ? (
                <div className="space-y-4">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSuccessNotice(null);
                      }}
                      placeholder="Название песни или исполнитель (YouTube, Deezer, Apple, Audius)..."
                      className="w-full min-h-[48px] pl-10 pr-10 py-3 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                    />
                    {searching ? (
                      <Loader2 className="w-4 h-4 text-teal-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                    ) : null}
                  </div>

                  {/* Platform Filter Bar */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {SEARCH_SOURCES.map((src) => {
                      const active = searchSource === src.id;
                      return (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => setSearchSource(src.id)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-teal-500/15 border-teal-400/45 text-teal-200'
                              : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.08] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {src.label}
                        </button>
                      );
                    })}
                  </div>

                  {searchQuery.trim().length < 2 ? (
                    <div className="space-y-2">
                      <span className="block text-xs text-slate-400">Быстрый поиск:</span>
                      <div className="flex flex-wrap gap-2">
                        {POPULAR_SEARCHES.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => setSearchQuery(q)}
                            className="px-3 py-2 min-h-[40px] rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-xs text-slate-200 transition-colors"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : searchResults.length === 0 && !searching ? (
                    <p className="text-xs text-slate-400 text-center py-5">
                      Ничего не найдено. Выберите другую площадку или отправьте ссылку во вкладке «По ссылке».
                    </p>
                  ) : (
                    <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] overflow-hidden bg-[#090E14]">
                      {searchResults.map((track) => (
                        <li
                          key={track.url}
                          className="px-3.5 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <TrackCover
                              src={track.thumbnailUrl}
                              alt={track.title}
                              className="w-11 h-11 rounded-lg"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-100 truncate">
                                {track.title}
                              </p>
                              <p className="text-xs text-slate-400 truncate">
                                {track.artist}
                                <span aria-hidden="true"> · </span>
                                <span className={getProviderLabelClass(track.providerLabel)}>
                                  {track.providerLabel}
                                </span>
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
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-45 text-[#061314] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                          >
                            {submittingTrackUrl === track.url ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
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
                  <div className="space-y-1.5">
                    <label htmlFor="guest-url-input" className="block text-xs font-medium text-slate-300">
                      Яндекс Музыка, VK Музыка, Звук, МТС Музыка, ОК, RuTube, YouTube, SoundCloud, Spotify
                    </label>
                    <div className="relative">
                      <Link2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                        placeholder="Вставьте ссылку или текст «Поделиться»..."
                        className="w-full min-h-[48px] pl-10 pr-10 py-3 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                      />
                      {resolving ? (
                        <Loader2 className="w-4 h-4 text-teal-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                      ) : null}
                    </div>
                  </div>

                  {isLikelyPlaylistLinkClient(url) ? (
                    <div className="rounded-xl bg-teal-500/10 border border-teal-400/35 p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-teal-200">
                        Это ссылка на плейлист — можно выбрать и добавить сразу несколько песен.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setHandoffPlaylistUrl(url.trim());
                          setInputMode('playlist');
                          setError(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#061314] font-semibold text-xs transition-colors whitespace-nowrap"
                      >
                        <ListMusic className="w-3.5 h-3.5" />
                        Открыть плейлист
                      </button>
                    </div>
                  ) : null}

                  {preview ? (
                    <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#090E14] border border-white/[0.08]">
                      <TrackCover
                        src={preview.thumbnailUrl}
                        alt={preview.title}
                        className="w-12 h-12 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-100 truncate">
                          {customTitle || preview.title}
                        </p>
                        <p className="text-xs text-slate-400 truncate">
                          {preview.providerLabel} · {preview.artist}
                          {preview.durationText ? ` · ${preview.durationText}` : ''}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-1.5">
                    <label htmlFor="guest-title-input" className="block text-xs font-medium text-slate-300">
                      Название песни (если сервис скрыл его по ссылке — поможет включить полную версию)
                    </label>
                    <input
                      id="guest-title-input"
                      type="text"
                      maxLength={160}
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="Необязательно"
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !url.trim() || quotaExhausted}
                    className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-45 text-[#061314] font-semibold text-sm transition-colors"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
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
                    sessionRemainingTracks !== null ? sessionRemainingTracks : 40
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

          {/* Secondary Column: Guest's Own Submissions + Upcoming Queue */}
          <div className="lg:col-span-5 space-y-5">
            {mySubmissions.length > 0 ? (
              <section className="rounded-2xl bg-[#111822] border border-white/[0.08] overflow-hidden">
                <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-50">Ваши заявки</h2>
                  <span className="text-xs font-mono tabular-nums text-slate-400">
                    {mySubmissions.length}
                  </span>
                </div>
                <ul className="divide-y divide-white/[0.06]">
                  {mySubmissions.map(({ track, queuePos }) => (
                    <li key={track.id} className="px-5 py-3.5 flex items-start gap-3.5">
                      <TrackCover
                        src={track.thumbnailUrl}
                        alt={track.title}
                        className="w-10 h-10 rounded-lg shrink-0 mt-0.5"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-sm font-medium text-slate-100 truncate">{track.title}</p>
                        <div className="flex items-center gap-1.5 text-xs">
                          <SubmissionStatusLabel status={track.status} queuePos={queuePos} />
                        </div>
                        {track.status === 'rejected' && track.rejectReason ? (
                          <div className="mt-1.5 rounded-lg bg-rose-500/10 border border-rose-500/25 px-2.5 py-2 text-xs text-rose-100 leading-relaxed break-words flex items-start gap-1.5">
                            <MessageSquare className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                            <span>
                              <span className="text-rose-300 font-medium">Причина: </span>
                              {track.rejectReason}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="rounded-2xl bg-[#111822] border border-white/[0.08] overflow-hidden">
              <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-50">Очередь эфира</h2>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {room.queue.length}
                </span>
              </div>

              {room.queue.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <p className="text-xs text-slate-400">
                    Очередь пока пуста — ваша песня может стать следующей.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.06]">
                  {room.queue.map((item, idx) => (
                    <li key={item.id} className="px-5 py-3.5 flex items-center gap-3.5">
                      <span className="text-xs font-mono tabular-nums text-slate-500 w-5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <TrackCover
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className="w-10 h-10 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-100 truncate">{item.title}</p>
                        <p className="text-xs text-slate-400 truncate">
                          {item.artist} · {item.providerLabel}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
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
      <span className="inline-flex items-center gap-1.5 text-amber-300">
        <Clock className="w-3.5 h-3.5" />
        На модерации
      </span>
    );
  }
  if (status === 'queued') {
    return (
      <span className="inline-flex items-center gap-1.5 text-emerald-400">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Одобрено · позиция #{queuePos ?? '—'}
      </span>
    );
  }
  if (status === 'playing') {
    return (
      <span className="inline-flex items-center gap-1.5 text-teal-300 font-medium">
        <Disc3 className="w-3.5 h-3.5" />
        Сейчас играет
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-rose-400">
        <XCircle className="w-3.5 h-3.5" />
        Отклонено модератором
      </span>
    );
  }
  return <span className="text-slate-400">Уже прозвучало</span>;
}
