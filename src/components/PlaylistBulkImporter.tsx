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
  const safeLimit = Math.max(0, Math.min(40, maxSelectable));
  const quotaExhausted = safeLimit <= 0;

  const [subMode, setSubMode] = useState<'url' | 'list'>('url');
  const [playlistUrl, setPlaylistUrl] = useState(initialPlaylistUrl);
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);
  const [playlist, setPlaylist] = useState<ResolvedPlaylistResponse | null>(null);
  const [tracks, setTracks] = useState<PlaylistTrackCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [bulkText, setBulkText] = useState('');
  const [submitting, setSubmitting] = useState(false);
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
    setError(null);
    try {
      const res = await submitTracksBulk(
        roomCode,
        {
          items: chosen,
          submittedBy,
          guestClientId,
        },
        hostToken
      );

      const skippedPart =
        res.skippedCount > 0 ? ` (пропущено: ${res.skippedCount})` : '';
      const summary = res.requiresModeration
        ? `Отправлено на модерацию: ${res.addedCount}${skippedPart}.`
        : `Добавлено треков в эфир: ${res.addedCount}${skippedPart}.`;

      onAdded(res.room, summary, res.guestSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить выбранные треки.');
    } finally {
      setSubmitting(false);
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
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setSubMode('url');
            setError(null);
          }}
          className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
            subMode === 'url'
              ? 'bg-teal-500/15 border-teal-400/45 text-teal-200'
              : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.08] text-slate-400 hover:text-slate-200'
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
          className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
            subMode === 'list'
              ? 'bg-teal-500/15 border-teal-400/45 text-teal-200'
              : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.08] text-slate-400 hover:text-slate-200'
          }`}
        >
          Списком песен / ссылок
        </button>
      </div>

      {subMode === 'url' ? (
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <label
              htmlFor="playlist-url-input"
              className="block text-xs font-medium text-slate-300"
            >
              Публичный плейлист или альбом (YouTube, Spotify, Deezer, SoundCloud, Яндекс Музыка, Apple Music, Audius)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                  placeholder="https://open.spotify.com/playlist/... или YouTube / Deezer"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                />
              </div>
              <button
                type="button"
                disabled={loadingPlaylist || !playlistUrl.trim()}
                onClick={() => loadPlaylist(playlistUrl)}
                className="px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 border border-white/[0.1] text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                {loadingPlaylist ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ListMusic className="w-4 h-4 text-teal-300" />
                )}
                Загрузить
              </button>
            </div>
          </div>

          {loadingPlaylist ? (
            <div className="rounded-xl bg-[#090E14] border border-white/[0.08] px-4 py-6 flex items-center justify-center gap-2.5 text-xs text-slate-300">
              <Loader2 className="w-4 h-4 animate-spin text-teal-400" />
              Читаем список треков плейлиста…
            </div>
          ) : null}

          {playlist && tracks.length > 0 && !loadingPlaylist ? (
            <div className="rounded-xl bg-[#090E14] border border-white/[0.08] overflow-hidden">
              {/* Playlist Header */}
              <div className="p-3.5 border-b border-white/[0.07] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <TrackCover
                    src={playlist.coverUrl}
                    alt={playlist.title}
                    className="w-11 h-11 rounded-lg shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-100 truncate">
                      {playlist.title}
                    </p>
                    <p className="text-xs text-slate-400 truncate">
                      {playlist.providerLabel} · найдено {tracks.length}
                      {tracks.length > safeLimit ? ` · лимит за раз: ${safeLimit}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              {/* Quick Selection Controls */}
              <div className="px-3.5 py-2 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 bg-white/[0.015]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-300 hover:text-teal-200 transition-colors"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    Выбрать все ({Math.min(tracks.length, safeLimit)})
                  </button>
                  <span className="text-slate-600">·</span>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Снять
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleShuffleTracks}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-teal-300 transition-colors"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Перемешать
                </button>
              </div>

              {/* Scrollable Track Checklist */}
              <ul className="max-h-60 overflow-y-auto divide-y divide-white/[0.05]">
                {tracks.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => toggleTrack(item.id)}
                        className={`w-full px-3.5 py-2 flex items-center gap-3 text-left transition-colors ${
                          checked ? 'bg-teal-500/[0.07]' : 'hover:bg-white/[0.025]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            checked
                              ? 'bg-teal-400 border-teal-400 text-[#061314]'
                              : 'border-white/25 bg-transparent'
                          }`}
                        >
                          {checked ? <Check className="w-3 h-3 stroke-[3]" /> : null}
                        </span>
                        <TrackCover
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-8 h-8 rounded-md shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-100 truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {item.artist}
                            {item.durationText ? (
                              <span className="font-mono tabular-nums"> · {item.durationText}</span>
                            ) : null}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {/* Sticky Submit Footer */}
              <div className="p-3 border-t border-white/[0.07] bg-[#0C121A] flex items-center justify-between gap-3">
                <span className="text-xs text-slate-400">
                  Выбрано: <strong className="text-slate-100 font-mono">{selectedIds.size}</strong>
                </span>
                <button
                  type="button"
                  disabled={submitting || selectedIds.size === 0 || quotaExhausted}
                  onClick={handleSubmitPlaylist}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-45 text-[#061314] font-semibold text-xs transition-colors whitespace-nowrap"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  {submitting
                    ? 'Подбираем полные треки…'
                    : quotaExhausted
                      ? 'Лимит исчерпан'
                      : `${actionVerb} (${selectedIds.size})`}
                </button>
              </div>
            </div>
          ) : !loadingPlaylist ? (
            <p className="text-xs text-slate-400 leading-relaxed">
              Плейлист должен быть открытым (публичным). После загрузки можно отметить нужные песни, перемешать порядок и добавить их в очередь одной кнопкой.
            </p>
          ) : null}
        </div>
      ) : (
        <form onSubmit={handleSubmitLines} className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="bulk-lines-input" className="text-xs font-medium text-slate-300">
                По одной песне в строке — названия или ссылки
              </label>
              <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                {parsedLines.length} / {safeLimit}
              </span>
            </div>
            <textarea
              id="bulk-lines-input"
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`Кино - Группа крови\nDaft Punk - Instant Crush\nЗемфира - Искала\nhttps://www.youtube.com/watch?v=K0HSD_i2DvA`}
              className="w-full p-3.5 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500 resize-y leading-relaxed"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || parsedLines.length === 0 || quotaExhausted}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-45 text-[#061314] font-semibold text-sm transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            {submitting
              ? 'Подбираем и добавляем треки…'
              : quotaExhausted
                ? 'Лимит треков за сессию исчерпан'
                : `${actionVerb} списком (${parsedLines.length})`}
          </button>
        </form>
      )}

      {error ? (
        <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
          {error}
        </p>
      ) : null}
    </div>
  );
}
