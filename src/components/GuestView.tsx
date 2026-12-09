import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Disc3,
  Link2,
  Loader2,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getSavedGuestName,
  resolveTrackUrl,
  saveGuestName,
  searchTracks,
  submitTrack,
} from '../lib/api';
import type { PublicRoomState, ResolvedTrackMeta, TrackItem } from '../shared/types';
import { TrackCover } from './TrackCover';

interface GuestViewProps {
  room: PublicRoomState;
  guestClientId: string;
  connected: boolean;
  canReturnToHost: boolean;
  onReturnToHost: () => void;
  onLeaveRoom: () => void;
  onRoomChange: (room: PublicRoomState) => void;
}

const GUEST_QUICK_SAMPLES = [
  {
    label: 'YouTube (Lofi)',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
  },
  {
    label: 'YouTube (Daft Punk)',
    url: 'https://www.youtube.com/watch?v=K0HSD_i2DvA',
  },
];

export function GuestView({
  room,
  guestClientId,
  connected,
  canReturnToHost,
  onReturnToHost,
  onLeaveRoom,
  onRoomChange,
}: GuestViewProps) {
  const [inputMode, setInputMode] = useState<'link' | 'search'>('link');
  const [url, setUrl] = useState('');
  const [guestName, setGuestName] = useState(() => getSavedGuestName());
  const [customTitle, setCustomTitle] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<ResolvedTrackMeta | null>(null);
  const [resolving, setResolving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ResolvedTrackMeta[]>([]);
  const [searching, setSearching] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submittingTrackUrl, setSubmittingTrackUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const lastResolvedRef = useRef<string>('');

  // Auto-resolve pasted URL after short debounce
  useEffect(() => {
    if (inputMode !== 'link') return;
    const trimmed = url.trim();
    if (!trimmed || trimmed.length < 10 || !trimmed.includes('.')) {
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
  }, [url, inputMode]);

  // Debounced live search for guest
  useEffect(() => {
    if (inputMode !== 'search') return;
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
        const { tracks } = await searchTracks(q);
        if (!cancelled) setSearchResults(tracks);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, inputMode]);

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
      setError('Вставьте ссылку на трек из любого музыкального сервиса.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessNotice(null);

    const displayName = guestName.trim() || 'Гость';
    saveGuestName(guestName);

    try {
      const result = await submitTrack(room.code, {
        url: trimmedUrl,
        title: customTitle.trim() || undefined,
        submittedBy: displayName,
        guestClientId,
        note: note.trim(),
      });
      onRoomChange(result.room);
      setUrl('');
      setCustomTitle('');
      setNote('');
      setPreview(null);
      lastResolvedRef.current = '';
      setSuccessNotice(
        result.requiresModeration
          ? `Трек «${result.track.title}» отправлен хосту на модерацию.`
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

    const displayName = guestName.trim() || 'Гость';
    saveGuestName(guestName);

    try {
      const result = await submitTrack(room.code, {
        url: track.url,
        title: track.title,
        artist: track.artist,
        submittedBy: displayName,
        guestClientId,
        note: note.trim(),
      });
      onRoomChange(result.room);
      setNote('');
      setSuccessNotice(
        result.requiresModeration
          ? `Трек «${result.track.title}» отправлен хосту на модерацию.`
          : `Трек «${result.track.title}» добавлен в очередь плеера.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить трек.');
    } finally {
      setSubmittingTrackUrl(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F4F3EF] flex flex-col">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[#0C0D10]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-lg font-extrabold tracking-tight font-[var(--font-display)] whitespace-nowrap shrink-0">
              Эфир
            </span>
            <span aria-hidden="true" className="text-white/20">
              /
            </span>
            <span className="text-sm text-[#B4B7C0] truncate">{room.name}</span>
          </div>

          <div className="shrink-0">
            {canReturnToHost ? (
              <button
                type="button"
                onClick={onReturnToHost}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                К пульту хоста
              </button>
            ) : (
              <button
                type="button"
                onClick={onLeaveRoom}
                className="px-3 py-2 min-h-[40px] rounded-xl text-xs font-medium text-[#9B9EA8] hover:text-[#F4F3EF] transition-colors whitespace-nowrap"
              >
                Другая комната
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#8D909B] pb-5">
          <span>Комната</span>
          <span className="font-mono tabular-nums text-[#D6D8DF]">{room.code}</span>
          <span aria-hidden="true">·</span>
          <span>
            {room.settings.moderationEnabled ? 'Заявки проверяет хост' : 'Автодобавление в очередь'}
          </span>
          <span aria-hidden="true">·</span>
          <span className={connected ? 'text-emerald-400/90' : 'text-amber-400'}>
            {connected ? 'Онлайн' : 'Подключение...'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Column: Now Playing + Submit / Search */}
          <div className="lg:col-span-7 space-y-5">
            <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] p-4 sm:p-5">
              {room.nowPlaying ? (
                <div className="flex items-center gap-4">
                  <TrackCover
                    src={room.nowPlaying.thumbnailUrl}
                    alt={room.nowPlaying.title}
                    className="w-16 h-16 rounded-xl border border-white/10"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[#8D909B]">
                      <span className="text-amber-400 font-medium">Сейчас играет</span>
                      <span aria-hidden="true">·</span>
                      <span>{room.nowPlaying.providerLabel}</span>
                    </div>
                    <p className="text-base font-bold text-[#F4F3EF] truncate">
                      {room.nowPlaying.title}
                    </p>
                    <p className="text-xs text-[#9B9EA8] truncate">
                      {room.nowPlaying.artist} · от {room.nowPlaying.submittedBy}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3.5 text-sm text-[#9B9EA8]">
                  <div className="w-12 h-12 rounded-xl bg-white/[0.04] border border-white/[0.07] flex items-center justify-center shrink-0 text-amber-400/70">
                    <Disc3 className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#E4E5EA]">Эфир свободен</p>
                    <p className="text-xs text-[#8D909B]">
                      Отправьте первый трек — он начнёт играть в плеере хоста после одобрения.
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* Submission Card */}
            <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-[#F4F3EF]">
                    Предложить песню
                  </h1>
                  <p className="text-xs text-[#9B9EA8] mt-1">
                    Вставьте ссылку с музыкального сервиса или найдите трек по названию.
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0C0D10] border border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('link');
                      setError(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      inputMode === 'link'
                        ? 'bg-[#1F222A] text-[#F4F3EF]'
                        : 'text-[#8D909B] hover:text-[#F4F3EF]'
                    }`}
                  >
                    По ссылке
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('search');
                      setError(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      inputMode === 'search'
                        ? 'bg-[#1F222A] text-[#F4F3EF]'
                        : 'text-[#8D909B] hover:text-[#F4F3EF]'
                    }`}
                  >
                    Поиск трека
                  </button>
                </div>
              </div>

              {/* Guest Identity & Optional Note (shared across both modes) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label htmlFor="guest-name-input" className="block text-xs font-medium text-[#C8CAD3]">
                    Ваше имя
                  </label>
                  <input
                    id="guest-name-input"
                    type="text"
                    maxLength={40}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Например, Алексей"
                    className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                  />
                </div>

                {room.settings.allowGuestNotes ? (
                  <div className="space-y-1.5">
                    <label htmlFor="guest-note-input" className="block text-xs font-medium text-[#C8CAD3]">
                      Комментарий (необязательно)
                    </label>
                    <input
                      id="guest-note-input"
                      type="text"
                      maxLength={140}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Например, погромче!"
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                    />
                  </div>
                ) : null}
              </div>

              {error ? (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded-xl px-3.5 py-2.5">
                  {error}
                </p>
              ) : null}

              {successNotice ? (
                <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3.5 py-2.5">
                  {successNotice}
                </p>
              ) : null}

              {inputMode === 'link' ? (
                <form onSubmit={handleSubmitLink} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="guest-url-input" className="block text-xs font-medium text-[#C8CAD3]">
                      Ссылка на трек (YouTube, SoundCloud, Spotify, Яндекс Музыка, Apple Music, VK, MP3)
                    </label>
                    <div className="relative">
                      <Link2 className="w-4 h-4 text-[#737682] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="guest-url-input"
                        type="url"
                        required
                        value={url}
                        onChange={(e) => {
                          setUrl(e.target.value);
                          setSuccessNotice(null);
                        }}
                        placeholder="Вставьте ссылку с любого сервиса..."
                        className="w-full min-h-[48px] pl-10 pr-10 py-3 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                      />
                      {resolving ? (
                        <Loader2 className="w-4 h-4 text-amber-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                      ) : null}
                    </div>
                  </div>

                  {preview ? (
                    <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#0C0D10] border border-white/[0.08]">
                      <TrackCover
                        src={preview.thumbnailUrl}
                        alt={preview.title}
                        className="w-12 h-12 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#F4F3EF] truncate">
                          {customTitle || preview.title}
                        </p>
                        <p className="text-xs text-[#8D909B] truncate">
                          {preview.providerLabel} · {preview.artist}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-1.5">
                    <label htmlFor="guest-title-input" className="block text-xs font-medium text-[#C8CAD3]">
                      Название трека (если ссылка из VK или Яндекс Музыки — поможет плееру найти звук)
                    </label>
                    <input
                      id="guest-title-input"
                      type="text"
                      maxLength={160}
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="Необязательно"
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                    />
                  </div>

                  {canReturnToHost ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-[#7F828E]">Тестовые ссылки:</span>
                      {GUEST_QUICK_SAMPLES.map((s) => (
                        <button
                          key={s.url}
                          type="button"
                          onClick={() => {
                            setUrl(s.url);
                            setCustomTitle('');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs text-[#C8CAD3] transition-colors"
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={submitting || !url.trim()}
                    className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-[#0C0D10] font-semibold text-sm transition-colors"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    {room.settings.moderationEnabled
                      ? 'Отправить на модерацию'
                      : 'Добавить в очередь'}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="guest-search-input" className="block text-xs font-medium text-[#C8CAD3]">
                      Поиск по названию или исполнителю
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#737682] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="guest-search-input"
                        type="text"
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setSuccessNotice(null);
                        }}
                        placeholder="Введите название песни или артиста..."
                        className="w-full min-h-[48px] pl-10 pr-10 py-3 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                      />
                      {searching ? (
                        <Loader2 className="w-4 h-4 text-amber-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                      ) : null}
                    </div>
                  </div>

                  {searchQuery.trim().length >= 2 && searchResults.length === 0 && !searching ? (
                    <p className="text-xs text-[#8D909B] text-center py-4">
                      Ничего не найдено. Попробуйте уточнить название или вставьте прямую ссылку.
                    </p>
                  ) : null}

                  {searchResults.length > 0 ? (
                    <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] overflow-hidden bg-[#0C0D10]">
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
                              <p className="text-sm font-medium text-[#F4F3EF] truncate">
                                {track.title}
                              </p>
                              <p className="text-xs text-[#8D909B] truncate">{track.artist}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={submittingTrackUrl === track.url}
                            onClick={() => handleSubmitSearchedTrack(track)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0C0D10] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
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
                  ) : null}
                </div>
              )}
            </section>
          </div>

          {/* Secondary Column: Guest's Own Submissions Status + Upcoming Queue */}
          <div className="lg:col-span-5 space-y-5">
            {mySubmissions.length > 0 ? (
              <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] overflow-hidden">
                <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#F4F3EF]">Ваши заявки</h2>
                  <span className="text-xs font-mono tabular-nums text-[#8D909B]">
                    {mySubmissions.length}
                  </span>
                </div>
                <ul className="divide-y divide-white/[0.06]">
                  {mySubmissions.map(({ track, queuePos }) => (
                    <li key={track.id} className="px-5 py-3.5 flex items-center gap-3.5">
                      <TrackCover
                        src={track.thumbnailUrl}
                        alt={track.title}
                        className="w-10 h-10 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#F4F3EF] truncate">{track.title}</p>
                        <div className="flex items-center gap-1.5 text-xs mt-0.5">
                          <SubmissionStatusLabel status={track.status} queuePos={queuePos} />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] overflow-hidden">
              <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#F4F3EF]">Очередь эфира</h2>
                <span className="text-xs font-mono tabular-nums text-[#8D909B]">
                  {room.queue.length}
                </span>
              </div>

              {room.queue.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <p className="text-xs text-[#8D909B]">
                    Очередь пока пуста — ваш трек может стать следующим.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.06]">
                  {room.queue.map((item, idx) => (
                    <li key={item.id} className="px-5 py-3.5 flex items-center gap-3.5">
                      <span className="text-xs font-mono tabular-nums text-[#7F828E] w-5 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <TrackCover
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className="w-10 h-10 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#F4F3EF] truncate">{item.title}</p>
                        <p className="text-xs text-[#8D909B] truncate">
                          {item.providerLabel} · от {item.submittedBy}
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
      <span className="inline-flex items-center gap-1.5 text-amber-400">
        <Clock className="w-3.5 h-3.5" />
        На модерации у хоста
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
      <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
        <Disc3 className="w-3.5 h-3.5" />
        Сейчас играет
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-red-400">
        <XCircle className="w-3.5 h-3.5" />
        Отклонено хостом
      </span>
    );
  }
  return <span className="text-[#8D909B]">Уже прозвучало</span>;
}
