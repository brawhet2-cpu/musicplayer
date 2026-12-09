import { Link2, Loader2, Play, Plus, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resolveTrackUrl, searchTracks, submitTrack } from '../lib/api';
import type { PublicRoomState, ResolvedTrackMeta } from '../shared/types';
import { TrackCover } from './TrackCover';

interface AddTrackModalProps {
  open: boolean;
  roomCode: string;
  hostToken: string;
  onClose: () => void;
  onAdded: (room: PublicRoomState) => void;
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
  roomCode,
  hostToken,
  onClose,
  onAdded,
}: AddTrackModalProps) {
  const [inputMode, setInputMode] = useState<'search' | 'link'>('search');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ResolvedTrackMeta[]>([]);
  const [searching, setSearching] = useState(false);

  const [url, setUrl] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [customArtist, setCustomArtist] = useState('');
  const [preview, setPreview] = useState<ResolvedTrackMeta | null>(null);
  const [resolving, setResolving] = useState(false);

  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      setSearchResults([]);
      setSearching(false);
    }
  }, [open]);

  // Debounced live track search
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
  }, [open, inputMode, searchQuery]);

  if (!open) return null;

  const handleResolve = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setPreview(null);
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
          submittedBy: 'Хост',
          guestClientId: 'host',
          fallbackVideoIds: track.fallbackVideoIds,
          durationText: track.durationText,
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

  const handleSubmitLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      setError('Вставьте ссылку на трек.');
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
          submittedBy: 'Хост',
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
      className="fixed inset-0 z-50 bg-[#07080A]/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-track-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#14161B] border border-white/[0.1] p-6 space-y-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="add-track-title" className="text-lg font-bold text-[#F4F3EF]">
              Включить трек в плеере
            </h2>
            <p className="text-xs text-[#9B9EA8] mt-1">
              Найдите песню по названию или вставьте ссылку — трек сразу попадёт в эфир или очередь.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="w-9 h-9 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#9B9EA8] hover:text-[#F4F3EF] flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0C0D10] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              setInputMode('search');
              setError(null);
            }}
            className={`py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              inputMode === 'search'
                ? 'bg-[#1F222A] text-[#F4F3EF]'
                : 'text-[#8D909B] hover:text-[#F4F3EF]'
            }`}
          >
            Поиск трека
          </button>
          <button
            type="button"
            onClick={() => {
              setInputMode('link');
              setError(null);
            }}
            className={`py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              inputMode === 'link'
                ? 'bg-[#1F222A] text-[#F4F3EF]'
                : 'text-[#8D909B] hover:text-[#F4F3EF]'
            }`}
          >
            По ссылке с сервиса
          </button>
        </div>

        {inputMode === 'search' ? (
          <div className="space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-[#737682] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Например: Кино Группа крови, Daft Punk, The Weeknd..."
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
              />
              {searching ? (
                <Loader2 className="w-4 h-4 text-amber-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
              ) : null}
            </div>

            {searchQuery.trim().length < 2 ? (
              <div className="space-y-2">
                <p className="text-xs text-[#7F828E]">Популярные запросы:</p>
                <div className="flex flex-wrap gap-2">
                  {['Daft Punk', 'Кино', 'The Weeknd', 'Arctic Monkeys', 'Земфира'].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setSearchQuery(q)}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-xs text-[#C8CAD3] transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : searchResults.length === 0 && !searching ? (
              <p className="text-xs text-[#8D909B] py-4 text-center">
                Ничего не найдено. Попробуйте другой запрос или вкладку «По ссылке с сервиса».
              </p>
            ) : (
              <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] overflow-hidden bg-[#0C0D10]">
                {searchResults.map((track) => (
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
                        <p className="text-sm font-medium text-[#F4F3EF] truncate">{track.title}</p>
                        <p className="text-xs text-[#8D909B] truncate">
                          {track.artist}
                          {track.durationText ? (
                            <span className="font-mono tabular-nums"> · {track.durationText}</span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={submittingId === track.url}
                      onClick={() => handleQuickAddSearchTrack(track)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0C0D10] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
                    >
                      {submittingId === track.url ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      В плеер
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {error ? <p className="text-xs text-red-400">{error}</p> : null}
          </div>
        ) : (
          <form onSubmit={handleSubmitLink} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="host-track-url" className="block text-xs font-medium text-[#B4B7C0]">
                Яндекс Музыка, VK Музыка, Звук, МТС Музыка, ОК, RuTube, YouTube, SoundCloud, Spotify, MP3
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Link2 className="w-4 h-4 text-[#737682] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="host-track-url"
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onBlur={() => {
                      if (url.trim() && (!preview || preview.url !== url.trim())) {
                        handleResolve(url);
                      }
                    }}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleResolve(url)}
                  disabled={resolving || !url.trim()}
                  className="px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] disabled:opacity-40 border border-white/[0.08] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                >
                  {resolving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Проверить'}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs text-[#7F828E]">Примеры полных треков (YouTube):</span>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_LINKS.map((sample) => (
                  <button
                    key={sample.url}
                    type="button"
                    onClick={() => {
                      setUrl(sample.url);
                      handleResolve(sample.url);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-xs text-[#B4B7C0] hover:text-[#F4F3EF] transition-colors text-left"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            {preview ? (
              <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#0C0D10] border border-white/[0.08]">
                <TrackCover src={preview.thumbnailUrl} alt={preview.title} className="w-12 h-12 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[#F4F3EF] truncate">{customTitle || preview.title}</p>
                  <p className="text-xs text-[#8D909B] truncate">
                    {preview.providerLabel} · {customArtist || preview.artist}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="host-track-title" className="block text-xs text-[#9B9EA8]">
                  Название (необязательно)
                </label>
                <input
                  id="host-track-title"
                  type="text"
                  maxLength={160}
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Подтянется автоматически"
                  className="w-full px-3 py-2 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="host-track-artist" className="block text-xs text-[#9B9EA8]">
                  Исполнитель
                </label>
                <input
                  id="host-track-artist"
                  type="text"
                  maxLength={100}
                  value={customArtist}
                  onChange={(e) => setCustomArtist(e.target.value)}
                  placeholder="Подтянется автоматически"
                  className="w-full px-3 py-2 rounded-xl bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                />
              </div>
            </div>

            {error ? <p className="text-xs text-red-400">{error}</p> : null}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-sm font-medium text-[#B4B7C0] transition-colors whitespace-nowrap"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={submittingId === 'link'}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0C0D10] font-semibold text-sm transition-colors whitespace-nowrap"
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
        )}
      </div>
    </div>
  );
}
