import {
  Check,
  CheckSquare,
  Link2,
  ListMusic,
  Loader2,
  Plus,
  Shuffle,
  Square,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { resolvePlaylistUrl, submitTracksBulk } from '../lib/api';
import type {
  GuestSessionInfo,
  PlaylistTrackCandidate,
  PublicRoomState,
  ResolvedPlaylistResponse,
} from '../shared/types';
import { TrackCover } from './TrackCover';

interface PlaylistBulkImporterProps {
  roomCode: string;
  hostToken?: string;
  guestClientId: string;
  submittedBy: string;
  maxSelectable: number;
  isHost: boolean;
  moderationEnabled?: boolean;
  initialPlaylistUrl?: string;
  onAdded: (room: PublicRoomState, summary: string, guestSession?: GuestSessionInfo) => void;
}

export function isLikelyPlaylistLinkClient(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/[?&]list=([a-zA-Z0-9_-]{10,})/i.test(trimmed)) return true;
  if (/spotify\.com\/(?:intl-[a-z-]+\/)?(?:playlist|album)\//i.test(trimmed)) return true;
  if (/deezer\.com\/(?:[a-z]{2}\/)?(?:playlist|album)\/\d+/i.test(trimmed)) return true;
  if (/soundcloud\.com\/[^/\s]+\/sets\/[^/\s?]+/i.test(trimmed)) return true;
  if (/music\.yandex\.[a-z]+\/(?:users\/[^/\s]+\/playlists\/\d+|playlists\/|album\/\d+)/i.test(trimmed)) {
    return true;
  }
  if (/music\.apple\.com\/[^/\s]+\/(?:playlist|album)\//i.test(trimmed)) return true;
  if (/audius\.co\/[^/\s]+\/(?:playlist|album)\//i.test(trimmed)) return true;
  return false;
}

export function PlaylistBulkImporter({
  roomCode,
  hostToken,
  guestClientId,
  submittedBy,
  maxSelectable,
  isHost,
  moderationEnabled = false,
  initialPlaylistUrl = '',
  onAdded,
}: PlaylistBulkImporterProps) {
  const safeLimit = Math.max(0, Math.min(300, maxSelectable));
  const quotaExhausted = safeLimit <= 0;

  const [subMode, setSubMode] = useState<'url' | 'list'>('url');
  const [playlistUrl, setPlaylistUrl] = useState(initialPlaylistUrl);
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);
  const [playlist, setPlaylist] = useState<ResolvedPlaylistResponse | null>(null);
  const [tracks, setTracks] = useState<PlaylistTrackCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [bulkText, setBulkText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const loadPlaylist = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setError('Вставьте ссылку на публичный плейлист или альбом.');
      return;
    }
    setLoadingPlaylist(true);
    setError(null);
    try {
      const { playlist: resolved } = await resolvePlaylistUrl(trimmed);
      setPlaylist(resolved);
      setTracks(resolved.tracks);
      const initialSelected = new Set(
        resolved.tracks.slice(0, safeLimit).map((t) => t.id)
      );
      setSelectedIds(initialSelected);
    } catch (err) {
      setPlaylist(null);
      setTracks([]);
      setSelectedIds(new Set());
      setError(
        err instanceof Error ? err.message : 'Не удалось загрузить плейлист по этой ссылке.'
      );
    } finally {
      setLoadingPlaylist(false);
    }
  };

  useEffect(() => {
    const trimmed = initialPlaylistUrl.trim();
    if (trimmed) {
      setSubMode('url');
      setPlaylistUrl(trimmed);
      loadPlaylist(trimmed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPlaylistUrl]);

  const parsedLines = useMemo(() => {
    return bulkText
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:\d+[.)]|[-•*])\s+/, '').trim())
      .filter((line) => line.length >= 2)
      .slice(0, safeLimit);
  }, [bulkText, safeLimit]);

  const toggleTrack = (id: string) => {
    setError(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (safeLimit <= 0) {
          setError('Лимит треков за текущую сессию исчерпан.');
          return prev;
        }
        if (next.size >= safeLimit) {
          setError(`Можно добавить не более ${safeLimit} треков.`);
          return prev;
        }
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setError(null);
    setSelectedIds(new Set(tracks.slice(0, safeLimit).map((t) => t.id)));
  };

  const handleClearSelection = () => {
    setError(null);
    setSelectedIds(new Set());
  };

  const handleShuffleTracks = () => {
    setTracks((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    });
  };

  const handleSubmitPlaylist = async () => {
    const chosen = tracks.filter((t) => selectedIds.has(t.id)).slice(0, safeLimit);
    if (chosen.length === 0) {
      setError('Отметьте хотя бы один трек.');
      return;
    }

    setSubmitting(true);
    setImportProgress({ done: 0, total: chosen.length });
    setError(null);
    const CHUNK_SIZE = 25;
    let totalAdded = 0;
    let totalSkipped = 0;
    let lastRoom: PublicRoomState | null = null;
    let lastGuestSession: GuestSessionInfo | undefined;
    let requiresMod = !isHost && moderationEnabled;

    try {
      for (let i = 0; i < chosen.length; i += CHUNK_SIZE) {
        const chunk = chosen.slice(i, i + CHUNK_SIZE);
        const res = await submitTracksBulk(
          roomCode,
          {
            items: chunk,
            submittedBy,
            guestClientId,
          },
          hostToken
        );
        totalAdded += res.addedCount;
        totalSkipped += res.skippedCount;
        lastRoom = res.room;
        lastGuestSession = res.guestSession;
        requiresMod = res.requiresModeration;
        setImportProgress({ done: Math.min(chosen.length, i + chunk.length), total: chosen.length });
      }

      if (lastRoom) {
        const skippedPart = totalSkipped > 0 ? ` (пропущено: ${totalSkipped})` : '';
        const summary = requiresMod
          ? `Отправлено на модерацию: ${totalAdded}${skippedPart}.`
          : `Добавлено в очередь: ${totalAdded}${skippedPart}.`;
        onAdded(lastRoom, summary, lastGuestSession);
      }
    } catch (err) {
      if (lastRoom && totalAdded > 0) {
        onAdded(lastRoom, `Успели добавить: ${totalAdded}. Остальные не загрузились.`, lastGuestSession);
      }
      setError(err instanceof Error ? err.message : 'Не удалось добавить выбранные треки.');
    } finally {
      setSubmitting(false);
      setImportProgress(null);
    }
  };

  const handleSubmitLines = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quotaExhausted) {
      setError('Лимит треков за текущую сессию исчерпан.');
      return;
    }
    if (parsedLines.length === 0) {
      setError('Добавьте хотя бы одну строку с названием песни или ссылкой.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await submitTracksBulk(
        roomCode,
        {
          items: parsedLines.map((rawLine) => ({ rawLine })),
          submittedBy,
          guestClientId,
        },
        hostToken
      );

      const skippedPart =
        res.skippedCount > 0 ? ` (не распознано или сверх лимита: ${res.skippedCount})` : '';
      const summary = res.requiresModeration
        ? `Отправлено на модерацию: ${res.addedCount}${skippedPart}.`
        : `Добавлено треков в эфир: ${res.addedCount}${skippedPart}.`;

      setBulkText('');
      onAdded(res.room, summary, res.guestSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить список песен.');
    } finally {
      setSubmitting(false);
    }
  };

  const actionVerb = !isHost && moderationEnabled ? 'Отправить на модерацию' : 'Добавить в эфир';

  return (
    <div className="space-y-4">
      {/* Sub-mode switcher: Public Playlist URL vs Multi-line List */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setSubMode('url');
            setError(null);
          }}
          className={`h-8 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
            subMode === 'url'
              ? 'bg-[#F5F5F7]/15 border-[#F5F5F7]/45 text-[#FFFFFF]'
              : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
          }`}
        >
          Плейлист по ссылке
        </button>
        <button
          type="button"
          onClick={() => {
            setSubMode('list');
            setError(null);
          }}
          className={`h-8 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
            subMode === 'list'
              ? 'bg-[#F5F5F7]/15 border-[#F5F5F7]/45 text-[#FFFFFF]'
              : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
          }`}
        >
          Списком песен / ссылок
        </button>
      </div>

      {subMode === 'url' ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="playlist-url-input"
              className="block text-xs font-medium text-[#A6A6AE]"
            >
              Публичный плейлист или альбом (YouTube, Spotify, Deezer, SoundCloud, Яндекс Музыка, Apple Music, Audius)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2
                  className="w-4 h-4 text-[#7C7C85] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  id="playlist-url-input"
                  type="text"
                  inputMode="url"
                  value={playlistUrl}
                  onChange={(e) => setPlaylistUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      loadPlaylist(playlistUrl);
                    }
                  }}
                  placeholder="Ссылка на плейлист Spotify, YouTube или Deezer"
                  className="w-full h-11 pl-10 pr-4 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.1] focus:border-[#F5F5F7]/70 focus:outline-none text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                />
              </div>
              <button
                type="button"
                disabled={loadingPlaylist || !playlistUrl.trim()}
                onClick={() => loadPlaylist(playlistUrl)}
                className="h-11 px-4 rounded-2xl bg-[#1C1C20] hover:bg-[#26262C] disabled:opacity-40 border border-[#F5F5F7]/[0.1] text-xs font-semibold text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2"
              >
                {loadingPlaylist ? (
                  <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                ) : (
                  <ListMusic className="w-4 h-4 text-[#F5F5F7]" strokeWidth={1.5} />
                )}
                Загрузить
              </button>
            </div>
          </div>

          {loadingPlaylist ? (
            <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] px-4 py-6 flex items-center justify-center gap-3 text-xs text-[#A6A6AE]">
              <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F7]" strokeWidth={1.5} />
              Читаем список треков плейлиста
            </div>
          ) : null}

          {playlist && tracks.length > 0 && !loadingPlaylist ? (
            <div className="rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] overflow-hidden">
              {/* Playlist Header + Primary Action Always Visible at Top */}
              <div className="p-3.5 border-b border-[#F5F5F7]/[0.08] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <TrackCover
                    src={playlist.coverUrl}
                    alt={playlist.title}
                    className="w-10 h-10 rounded-xl shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#F5F5F7] truncate">
                      {playlist.title}
                    </p>
                    <p className="text-xs text-[#A6A6AE] truncate">
                      {playlist.providerLabel} · найдено {tracks.length} ·{' '}
                      {!isHost && moderationEnabled ? 'пойдут на модерацию' : 'пойдут сразу в очередь'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={submitting || selectedIds.size === 0 || quotaExhausted}
                  onClick={handleSubmitPlaylist}
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] disabled:opacity-45 text-[#0B0B0D] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <Plus className="w-4 h-4" strokeWidth={2} />
                  )}
                  {submitting && importProgress
                    ? `Добавляем ${importProgress.done}/${importProgress.total}...`
                    : quotaExhausted
                      ? 'Лимит исчерпан'
                      : `${actionVerb} (${selectedIds.size})`}
                </button>
              </div>

              {/* Quick Selection Controls */}
              <div className="px-4 py-2 border-b border-[#F5F5F7]/[0.06] flex flex-wrap items-center justify-between gap-2 bg-[#0B0B0D]">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F5F5F7] hover:text-[#FFFFFF] transition-colors"
                  >
                    <CheckSquare className="w-4 h-4" strokeWidth={1.5} />
                    Выбрать все ({Math.min(tracks.length, safeLimit)})
                  </button>
                  <span className="text-[#7C7C85]">·</span>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors"
                  >
                    <Square className="w-4 h-4" strokeWidth={1.5} />
                    Снять
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleShuffleTracks}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors"
                >
                  <Shuffle className="w-4 h-4" strokeWidth={1.5} />
                  Перемешать
                </button>
              </div>

              {/* Large Scrollable Track Checklist */}
              <ul className="h-[38vh] min-h-[260px] max-h-[420px] overflow-y-auto divide-y divide-[#F5F5F7]/[0.06]">
                {tracks.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => toggleTrack(item.id)}
                        className={`w-full px-4 py-2.5 flex items-center gap-3 text-left transition-colors ${
                          checked ? 'bg-[#F5F5F7]/[0.08]' : 'hover:bg-[#131316]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            checked
                              ? 'bg-[#F5F5F7] border-[#F5F5F7] text-[#0B0B0D]'
                              : 'border-[#F5F5F7]/25 bg-transparent'
                          }`}
                        >
                          {checked ? <Check className="w-3 h-3" strokeWidth={2.5} /> : null}
                        </span>
                        <TrackCover
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-8 h-8 rounded-full shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[#F5F5F7] truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-[#A6A6AE] truncate">
                            {item.artist}
                            {item.durationText ? (
                              <span className="font-mono tabular-nums text-[#7C7C85]">
                                {' '}
                                · {item.durationText}
                              </span>
                            ) : null}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {/* Sticky Submit Footer with Live Progress */}
              <div className="p-3 border-t border-[#F5F5F7]/[0.08] bg-[#0B0B0D] space-y-2">
                {submitting && importProgress ? (
                  <div className="h-1.5 w-full rounded-full bg-[#F5F5F7]/[0.10] overflow-hidden">
                    <div
                      className="h-full w-full bg-[#4CC38A] rounded-full origin-left transition-transform duration-200"
                      style={{
                        transform: `scaleX(${Math.max(0.05, importProgress.done / Math.max(1, importProgress.total))})`,
                      }}
                    />
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-[#A6A6AE]">
                    Выбрано:{' '}
                    <strong className="text-[#F5F5F7] font-mono font-medium">
                      {selectedIds.size}
                    </strong>{' '}
                    · {!isHost && moderationEnabled ? 'на модерацию' : 'в очередь'}
                  </span>
                  <button
                    type="button"
                    disabled={submitting || selectedIds.size === 0 || quotaExhausted}
                    onClick={handleSubmitPlaylist}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] disabled:opacity-45 text-[#0B0B0D] font-semibold text-xs transition-colors whitespace-nowrap"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Plus className="w-4 h-4" strokeWidth={1.75} />
                    )}
                    {submitting && importProgress
                      ? `Добавляем ${importProgress.done}/${importProgress.total}...`
                      : quotaExhausted
                        ? 'Лимит исчерпан'
                        : `${actionVerb} (${selectedIds.size})`}
                  </button>
                </div>
              </div>
            </div>
          ) : !loadingPlaylist ? (
            <p className="text-xs text-[#A6A6AE] leading-relaxed">
              Плейлист должен быть открытым (публичным). После загрузки можно отметить нужные песни, перемешать порядок и добавить их в очередь одной кнопкой.
            </p>
          ) : null}
        </div>
      ) : (
        <form onSubmit={handleSubmitLines} className="space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="bulk-lines-input" className="text-xs font-medium text-[#A6A6AE]">
                По одной песне в строке — названия или ссылки
              </label>
              <span className="text-xs text-[#7C7C85] font-mono tabular-nums">
                {parsedLines.length} / {safeLimit}
              </span>
            </div>
            <textarea
              id="bulk-lines-input"
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`Кино - Группа крови\nDaft Punk - Instant Crush\nЗемфира - Искала\nhttps://www.youtube.com/watch?v=K0HSD_i2DvA`}
              className="w-full p-4 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.1] focus:border-[#F5F5F7]/70 focus:outline-none text-sm text-[#F5F5F7] placeholder:text-[#7C7C85] resize-y leading-relaxed"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || parsedLines.length === 0 || quotaExhausted}
            className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 rounded-2xl bg-[#F5F5F7] hover:bg-[#FFFFFF] disabled:opacity-45 text-[#0B0B0D] font-semibold text-sm transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
            ) : (
              <Plus className="w-4 h-4" strokeWidth={1.5} />
            )}
            {submitting
              ? 'Подбираем и добавляем треки'
              : quotaExhausted
                ? 'Лимит треков за сессию исчерпан'
                : `${actionVerb} списком (${parsedLines.length})`}
          </button>
        </form>
      )}

      {error ? (
        <p className="text-xs text-[#F4B8BC] bg-[#E5535B]/12 border border-[#E5535B]/30 rounded-2xl px-4 py-3">
          {error}
        </p>
      ) : null}
    </div>
  );
}
