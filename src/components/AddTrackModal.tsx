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
      className="fixed inset-0 z-50 bg-[#060607]/82 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-track-title"
      onClick={onClose}
    >
      <div
        className={`w-full ${inputMode === 'playlist' ? 'max-w-2xl' : 'max-w-xl'} rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.12] p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="add-track-title" className="text-lg font-semibold text-[#F5F5F7]">
              Добавить музыку в эфир
            </h2>
            <p className="text-xs text-[#A6A6AE] mt-1">
              Ищите песни по названию, вставляйте ссылку или загружайте публичный плейлист.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="w-9 h-9 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] text-[#A6A6AE] hover:text-[#F5F5F7] flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
          <button
            type="button"
            onClick={() => {
              setInputMode('search');
              setError(null);
            }}
            className={`h-9 px-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              inputMode === 'search'
                ? 'bg-[#1C1C20] text-[#F5F5F7]'
                : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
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
            className={`h-9 px-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              inputMode === 'link'
                ? 'bg-[#1C1C20] text-[#F5F5F7]'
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
            className={`h-9 px-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              inputMode === 'playlist'
                ? 'bg-[#1C1C20] text-[#F5F5F7]'
                : 'text-[#A6A6AE] hover:text-[#F5F5F7]'
            }`}
          >
            Плейлист / Списком
          </button>
        </div>

        {inputMode === 'search' ? (
          <div className="space-y-4">
            <div className="relative">
              <Search
                className="w-4 h-4 text-[#7C7C85] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Кино, Баста, Daft Punk"
                className="w-full h-11 pl-10 pr-10 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.1] focus:border-[#F5F5F7]/70 focus:outline-none text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
              />
              {searching ? (
                <Loader2
                  className="w-4 h-4 text-[#F5F5F7] animate-spin absolute right-3.5 top-1/2 -translate-y-1/2"
                  strokeWidth={1.5}
                />
              ) : null}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {SEARCH_SOURCES.map((src) => {
                const active = searchSource === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setSearchSource(src.id)}
                    className={`h-8 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#F5F5F7]/15 border-[#F5F5F7]/45 text-[#FFFFFF]'
                        : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {src.label}
                  </button>
                );
              })}
            </div>

            {searchQuery.trim().length < 2 ? (
              <div className="space-y-2">
                <p className="text-xs text-[#A6A6AE]">Популярные запросы:</p>
                <div className="flex flex-wrap gap-2">
                  {['Кино', 'Баста', 'Daft Punk', 'Земфира', 'The Weeknd'].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setSearchQuery(q)}
                      className="h-8 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs text-[#F5F5F7] transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : searchResults.length === 0 && !searching ? (
              <p className="text-xs text-[#A6A6AE] py-4 text-center">
                Ничего не найдено. Выберите другую площадку или вкладку «По ссылке».
              </p>
            ) : (
              <ul className="divide-y divide-[#F5F5F7]/[0.06] rounded-2xl border border-[#F5F5F7]/[0.08] overflow-hidden bg-[#060607]">
                {searchResults.map((track) => {
                  const alreadyAdded = addedSearchUrls.has(track.url);
                  return (
                    <li
                      key={track.url}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#131316] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <TrackCover
                          src={track.thumbnailUrl}
                          alt={track.title}
                          className="w-10 h-10 rounded-xl"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F5F5F7] truncate">
                            {track.title}
                          </p>
                          <p className="text-xs text-[#A6A6AE] truncate">
                            {track.artist}
                            <span aria-hidden="true"> · </span>
                            <span className="text-[#7C7C85]">{track.providerLabel}</span>
                            {track.durationText ? (
                              <span className="font-mono tabular-nums text-[#7C7C85]">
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
                        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl font-semibold text-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                          alreadyAdded
                            ? 'bg-[#4CC38A]/18 border border-[#4CC38A]/40 text-[#B6EBD1] hover:bg-[#4CC38A]/28'
                            : 'bg-[#F5F5F7] hover:bg-[#FFFFFF] text-[#0B0B0D]'
                        }`}
                      >
                        {submittingId === track.url ? (
                          <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                        ) : alreadyAdded ? (
                          <Check className="w-4 h-4" strokeWidth={1.5} />
                        ) : (
                          <Plus className="w-4 h-4" strokeWidth={1.5} />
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
                <p className="text-xs text-[#B6EBD1]">
                  Добавлено в эфир: {addedSearchUrls.size}. Можно продолжать выбирать ещё треки.
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
                >
                  Готово
                </button>
              </div>
            ) : null}

            {error ? <p className="text-xs text-[#F4B8BC]">{error}</p> : null}
          </div>
        ) : inputMode === 'link' ? (
          <form onSubmit={handleSubmitLink} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="host-track-url" className="block text-xs font-medium text-[#A6A6AE]">
                Яндекс Музыка, VK Музыка, Звук, YouTube, SoundCloud, Deezer, Apple Music, Audius, Spotify, MP3
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Link2
                    className="w-4 h-4 text-[#7C7C85] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.5}
                  />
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
                    placeholder="Вставьте ссылку или текст из кнопки «Поделиться»"
                    className="w-full h-11 pl-10 pr-4 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.1] focus:border-[#F5F5F7]/70 focus:outline-none text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleResolve(url)}
                  disabled={resolving || !url.trim() || looksLikePlaylist}
                  className="h-11 px-4 rounded-2xl bg-[#1C1C20] hover:bg-[#26262C] disabled:opacity-40 border border-[#F5F5F7]/[0.1] text-xs font-medium text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0"
                >
                  {resolving ? (
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                  ) : (
                    'Проверить'
                  )}
                </button>
              </div>
            </div>

            {looksLikePlaylist ? (
              <div className="rounded-2xl bg-[#F5F5F7]/12 border border-[#F5F5F7]/35 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-semibold text-[#FFFFFF]">
                    Похоже, это ссылка на плейлист или альбом
                  </p>
                  <p className="text-xs text-[#A6A6AE]">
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
                  className="inline-flex items-center gap-2 h-9 px-3 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] text-[#0B0B0D] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <ListMusic className="w-4 h-4" strokeWidth={1.5} />
                  Загрузить плейлист
                </button>
              </div>
            ) : null}

            <div className="space-y-2">
              <span className="block text-xs text-[#A6A6AE]">Примеры полных треков (YouTube):</span>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_LINKS.map((sample) => (
                  <button
                    key={sample.url}
                    type="button"
                    onClick={() => {
                      setUrl(sample.url);
                      handleResolve(sample.url);
                    }}
                    className="h-8 px-3 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors text-left"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            {preview ? (
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
                <TrackCover
                  src={preview.thumbnailUrl}
                  alt={preview.title}
                  className="w-12 h-12 rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[#F5F5F7] truncate">
                    {customTitle || preview.title}
                  </p>
                  <p className="text-xs text-[#A6A6AE] truncate">
                    {preview.providerLabel} · {customArtist || preview.artist}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="host-track-title" className="block text-xs text-[#A6A6AE]">
                  Название (необязательно)
                </label>
                <input
                  id="host-track-title"
                  type="text"
                  maxLength={160}
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Подтянется автоматически"
                  className="w-full h-10 px-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.1] focus:border-[#F5F5F7]/70 focus:outline-none text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="host-track-artist" className="block text-xs text-[#A6A6AE]">
                  Исполнитель
                </label>
                <input
                  id="host-track-artist"
                  type="text"
                  maxLength={100}
                  value={customArtist}
                  onChange={(e) => setCustomArtist(e.target.value)}
                  placeholder="Подтянется автоматически"
                  className="w-full h-10 px-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.1] focus:border-[#F5F5F7]/70 focus:outline-none text-sm text-[#F5F5F7] placeholder:text-[#7C7C85]"
                />
              </div>
            </div>

            {error ? <p className="text-xs text-[#F4B8BC]">{error}</p> : null}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-2xl bg-[#1C1C20] hover:bg-[#26262C] text-sm font-medium text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors whitespace-nowrap"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={submittingId === 'link'}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-2xl bg-[#F5F5F7] hover:bg-[#FFFFFF] disabled:opacity-50 text-[#0B0B0D] font-semibold text-sm transition-colors whitespace-nowrap"
              >
                {submittingId === 'link' ? (
                  <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Plus className="w-4 h-4" strokeWidth={1.5} />
                )}
                Добавить в плеер
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {bulkSuccessNotice ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#4CC38A]/12 border border-[#4CC38A]/35 px-4 py-3">
                <p className="text-xs text-[#B6EBD1]">{bulkSuccessNotice}</p>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3 rounded-xl bg-[#4CC38A]/20 hover:bg-[#4CC38A]/30 text-xs font-semibold text-[#B6EBD1] whitespace-nowrap"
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
              maxSelectable={300}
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
