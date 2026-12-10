import { Check, Link2, ListMusic, Loader2, Plus, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resolveTrackUrl, searchTracks, submitTrack } from '../lib/api';
import type {
  PublicRoomState,
  ResolvedTrackMeta,
  SearchSourceFilter,
} from '../shared/types';
import {
  isLikelyPlaylistLinkClient,
  PlaylistBulkImporter,
} from './PlaylistBulkImporter';
import { TrackCover } from './TrackCover';

export type AddTrackModalMode = 'search' | 'link' | 'playlist';

interface AddTrackModalProps {
  open: boolean;
  initialMode?: AddTrackModalMode;
  roomCode: string;
  hostToken: string;
  onClose: () => void;
  onAdded: (room: PublicRoomState) => void;
}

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

const SAMPLE_LINKS = [
  {
    label: 'Lofi Beats (YouTube)',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
  },
  {
    label: 'Daft Punk — Around the World (YouTube)',
    url: 'https://www.youtube.com/watch?v=K0HSD_i2DvA',
  },
];

export function AddTrackModal({
  open,
  initialMode = 'search',
  roomCode,
  hostToken,
  onClose,
  onAdded,
}: AddTrackModalProps) {
  const [inputMode, setInputMode] = useState<AddTrackModalMode>(initialMode);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSource, setSearchSource] = useState<SearchSourceFilter>('all');
  const [searchResults, setSearchResults] = useState<ResolvedTrackMeta[]>([]);
  const [searching, setSearching] = useState(false);
  const [addedSearchUrls, setAddedSearchUrls] = useState<Set<string>>(new Set());

  const [url, setUrl] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [customArtist, setCustomArtist] = useState('');
  const [preview, setPreview] = useState<ResolvedTrackMeta | null>(null);
  const [resolving, setResolving] = useState(false);

  const [handoffPlaylistUrl, setHandoffPlaylistUrl] = useState('');
  const [bulkSuccessNotice, setBulkSuccessNotice] = useState<string | null>(null);

  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setInputMode(initialMode);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setUrl('');
      setCustomTitle('');
      setCustomArtist('');
      setPreview(null);
      setError(null);
      setResolving(false);
      setSubmittingId(null);
      setSearchQuery('');
      setSearchSource('all');
      setSearchResults([]);
      setSearching(false);
      setAddedSearchUrls(new Set());
      setHandoffPlaylistUrl('');
      setBulkSuccessNotice(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || inputMode !== 'search') return;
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
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, inputMode, searchQuery, searchSource]);

  if (!open) return null;

  const looksLikePlaylist = isLikelyPlaylistLinkClient(url);

  const handleResolve = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setPreview(null);
      return;
    }
    if (isLikelyPlaylistLinkClient(trimmed)) {
      setPreview(null);
      setError(null);
      return;
    }
    setResolving(true);
    setError(null);
    try {
      const { meta } = await resolveTrackUrl(trimmed);
      setPreview(meta);
      setCustomTitle(meta.title);
      setCustomArtist(meta.artist);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : 'Не удалось распознать ссылку.');
    } finally {
      setResolving(false);
    }
  };

  const handleQuickAddSearchTrack = async (track: ResolvedTrackMeta) => {
    setSubmittingId(track.url);
    setError(null);
    try {
      const result = await submitTrack(
        roomCode,
        {
          url: track.url,
          title: track.title,
          artist: track.artist,
          submittedBy: 'Модератор',
          guestClientId: 'host',
          fallbackVideoIds: track.fallbackVideoIds,
          durationText: track.durationText,
          providerLabel: track.providerLabel,
        },
        hostToken
      );
      onAdded(result.room);
      setAddedSearchUrls((prev) => {
        const next = new Set(prev);
        next.add(track.url);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить трек.');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleSubmitLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      setError('Вставьте ссылку на трек.');
      return;
    }
    if (looksLikePlaylist) {
      setHandoffPlaylistUrl(url.trim());
      setInputMode('playlist');
      setError(null);
      return;
    }
    setSubmittingId('link');
    setError(null);
    try {
      const result = await submitTrack(
        roomCode,
        {
          url: url.trim(),
          title: customTitle.trim() || undefined,
          artist: customArtist.trim() || undefined,
          submittedBy: 'Модератор',
          guestClientId: 'host',
        },
        hostToken
      );
      onAdded(result.room);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить трек.');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#05080D]/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-track-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-[#111822] border border-white/[0.1] p-6 space-y-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="add-track-title" className="text-lg font-bold text-slate-50">
              Добавить музыку в эфир
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Ищите песни по названию, вставляйте ссылку или загружайте сразу целый публичный плейлист.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="w-9 h-9 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-slate-400 hover:text-slate-100 flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#090E14] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              setInputMode('search');
              setError(null);
            }}
            className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              inputMode === 'search'
                ? 'bg-[#172130] text-slate-50'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Поиск треков
          </button>
          <button
            type="button"
            onClick={() => {
              setInputMode('link');
              setError(null);
            }}
            className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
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
            className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              inputMode === 'playlist'
                ? 'bg-[#172130] text-slate-50'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Плейлист / Списком
          </button>
        </div>

        {inputMode === 'search' ? (
          <div className="space-y-3.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Кино, Баста, Daft Punk (YouTube, Deezer, Apple, Audius)..."
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
              />
              {searching ? (
                <Loader2 className="w-4 h-4 text-teal-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {SEARCH_SOURCES.map((src) => {
                const active = searchSource === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setSearchSource(src.id)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                <p className="text-xs text-slate-400">Популярные запросы:</p>
                <div className="flex flex-wrap gap-2">
                  {['Кино', 'Баста', 'Daft Punk', 'Земфира', 'The Weeknd'].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setSearchQuery(q)}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-xs text-slate-200 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : searchResults.length === 0 && !searching ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Ничего не найдено. Выберите другую площадку или вкладку «По ссылке».
              </p>
            ) : (
              <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] overflow-hidden bg-[#090E14]">
                {searchResults.map((track) => {
                  const alreadyAdded = addedSearchUrls.has(track.url);
                  return (
                    <li
                      key={track.url}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <TrackCover
                          src={track.thumbnailUrl}
                          alt={track.title}
                          className="w-10 h-10 rounded-lg"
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
                        disabled={submittingId === track.url}
                        onClick={() => handleQuickAddSearchTrack(track)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                          alreadyAdded
                            ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30'
                            : 'bg-teal-400 hover:bg-teal-300 text-[#061314]'
                        }`}
                      >
                        {submittingId === track.url ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : alreadyAdded ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        {alreadyAdded ? 'Ещё раз' : 'Добавить'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {addedSearchUrls.size > 0 ? (
              <div className="flex items-center justify-between gap-3 pt-1">
                <p className="text-xs text-emerald-300">
                  Добавлено в эфир: {addedSearchUrls.size}. Можно продолжать выбирать ещё треки.
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap"
                >
                  Готово
                </button>
              </div>
            ) : null}

            {error ? <p className="text-xs text-rose-400">{error}</p> : null}
          </div>
        ) : inputMode === 'link' ? (
          <form onSubmit={handleSubmitLink} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="host-track-url" className="block text-xs font-medium text-slate-300">
                Яндекс Музыка, VK Музыка, Звук, YouTube, SoundCloud, Deezer, Apple Music, Audius, Spotify, MP3
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Link2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="host-track-url"
                    type="text"
                    inputMode="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onBlur={() => {
                      if (url.trim() && (!preview || preview.url !== url.trim())) {
                        handleResolve(url);
                      }
                    }}
                    placeholder="Вставьте ссылку или текст «Поделиться»..."
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleResolve(url)}
                  disabled={resolving || !url.trim() || looksLikePlaylist}
                  className="px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] disabled:opacity-40 border border-white/[0.08] text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0"
                >
                  {resolving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Проверить'}
                </button>
              </div>
            </div>

            {looksLikePlaylist ? (
              <div className="rounded-xl bg-teal-500/10 border border-teal-400/35 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-semibold text-teal-200">
                    Похоже, это ссылка на плейлист или альбом
                  </p>
                  <p className="text-[11px] text-slate-300">
                    Откройте массовую загрузку, чтобы выбрать и добавить сразу все треки.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setHandoffPlaylistUrl(url.trim());
                    setInputMode('playlist');
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#061314] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <ListMusic className="w-3.5 h-3.5" />
                  Загрузить плейлист
                </button>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <span className="block text-xs text-slate-400">Примеры полных треков (YouTube):</span>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_LINKS.map((sample) => (
                  <button
                    key={sample.url}
                    type="button"
                    onClick={() => {
                      setUrl(sample.url);
                      handleResolve(sample.url);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-xs text-slate-300 hover:text-slate-100 transition-colors text-left"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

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
                    {preview.providerLabel} · {customArtist || preview.artist}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="host-track-title" className="block text-xs text-slate-400">
                  Название (необязательно)
                </label>
                <input
                  id="host-track-title"
                  type="text"
                  maxLength={160}
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Подтянется автоматически"
                  className="w-full px-3 py-2 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="host-track-artist" className="block text-xs text-slate-400">
                  Исполнитель
                </label>
                <input
                  id="host-track-artist"
                  type="text"
                  maxLength={100}
                  value={customArtist}
                  onChange={(e) => setCustomArtist(e.target.value)}
                  placeholder="Подтянется автоматически"
                  className="w-full px-3 py-2 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                />
              </div>
            </div>

            {error ? <p className="text-xs text-rose-400">{error}</p> : null}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-sm font-medium text-slate-300 transition-colors whitespace-nowrap"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={submittingId === 'link'}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-50 text-[#061314] font-semibold text-sm transition-colors whitespace-nowrap"
              >
                {submittingId === 'link' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                Добавить в плеер
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3.5">
            {bulkSuccessNotice ? (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30 px-3.5 py-2.5">
                <p className="text-xs text-emerald-200">{bulkSuccessNotice}</p>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-xs font-semibold text-emerald-100 whitespace-nowrap"
                >
                  Готово
                </button>
              </div>
            ) : null}

            <PlaylistBulkImporter
              roomCode={roomCode}
              hostToken={hostToken}
              guestClientId="host"
              submittedBy="Модератор"
              maxSelectable={40}
              isHost={true}
              initialPlaylistUrl={handoffPlaylistUrl}
              onAdded={(nextRoom, summary) => {
                onAdded(nextRoom);
                setBulkSuccessNotice(summary);
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
