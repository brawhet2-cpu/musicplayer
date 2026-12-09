import {
  FileText,
  Loader2,
  Maximize2,
  Mic,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { fetchTrackLyrics, formatTime, isSafeHttpUrl } from '../lib/api';
import type { LyricLine, TrackItem, TrackLyricsResponse } from '../shared/types';
import { TrackCover } from './TrackCover';

interface KaraokeInsertProps {
  track: TrackItem;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  canSeek: boolean;
  queueLength: number;
  onSeek: (seconds: number) => void;
  onTogglePlay: () => void;
  onSkipNext: () => void;
  onSkipPrev: () => void;
}

function parseManualLrcOrPlain(raw: string): { synced: boolean; lines: LyricLine[]; plainLines: string[] } {
  const timeRe = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const syncedLines: LyricLine[] = [];
  const plainLines: string[] = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    timeRe.lastIndex = 0;
    while ((match = timeRe.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac =
        fracRaw.length === 1
          ? Number(fracRaw) / 10
          : fracRaw.length === 2
            ? Number(fracRaw) / 100
            : Number(fracRaw.slice(0, 3)) / 1000;
      timestamps.push(mins * 60 + secs + frac);
    }

    const text = rawLine.replace(timeRe, '').trim();
    if (timestamps.length > 0 && text) {
      for (const t of timestamps) {
        syncedLines.push({ time: t, text });
      }
    } else if (text) {
      plainLines.push(text);
    }
  }

  if (syncedLines.length >= 2) {
    syncedLines.sort((a, b) => a.time - b.time);
    return { synced: true, lines: syncedLines, plainLines: [] };
  }

  return { synced: false, lines: [], plainLines };
}

export function KaraokeInsert({
  track,
  currentTime,
  duration,
  isPlaying,
  canSeek,
  queueLength,
  onSeek,
  onTogglePlay,
  onSkipNext,
  onSkipPrev,
}: KaraokeInsertProps) {
  const [lyrics, setLyrics] = useState<TrackLyricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [offsetSec, setOffsetSec] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  // Manual search / paste helpers for rare songs
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [customQuery, setCustomQuery] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');

  // Auto-scroll lock when user scrolls manually
  const [userScrolling, setUserScrolling] = useState(false);
  const userScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const inlineScrollRef = useRef<HTMLDivElement | null>(null);
  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const inlineLineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const stageLineRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Keep latest duration hint without re-fetching on every tick
  const durationHintRef = useRef<number>(duration);
  durationHintRef.current = duration;

  // Fetch synced lyrics whenever track.id changes
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLyrics(null);
    setOffsetSec(0);
    setShowSearchBar(false);
    setShowPasteBox(false);
    setPasteDraft('');
    setCustomQuery(
      `${track.artist && track.artist !== 'YouTube' ? `${track.artist} ` : ''}${track.title}`.trim()
    );

    const parseDurationText = (dt?: string | null): number | undefined => {
      if (!dt) return undefined;
      const parts = dt.split(':').map(Number);
      if (parts.some((n) => !Number.isFinite(n))) return undefined;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      return undefined;
    };

    const hint = durationHintRef.current > 0 ? durationHintRef.current : parseDurationText(track.durationText);

    fetchTrackLyrics({
      title: track.title,
      artist: track.artist,
      duration: hint,
    })
      .then((res) => {
        if (!cancelled) setLyrics(res);
      })
      .catch(() => {
        if (!cancelled) {
          setLyrics({
            found: false,
            synced: false,
            instrumental: false,
            lines: [],
            plainLines: [],
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track.id, track.title, track.artist, track.durationText]);

  // Close fullscreen stage on Escape
  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  const adjustedTime = Math.max(0, currentTime + offsetSec);

  const activeLineIndex = useMemo(() => {
    if (!lyrics?.synced || lyrics.lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (adjustedTime >= lyrics.lines[i].time) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, adjustedTime]);

  const activeLineProgressPct = useMemo(() => {
    if (!lyrics?.synced || activeLineIndex < 0) return 0;
    const cur = lyrics.lines[activeLineIndex];
    const next = lyrics.lines[activeLineIndex + 1];
    const lineStart = cur.time;
    const lineEnd = next
      ? Math.max(next.time, lineStart + 0.6)
      : Math.max(duration || lineStart + 5, lineStart + 3.5);
    const span = Math.max(0.5, lineEnd - lineStart);
    const raw = ((adjustedTime - lineStart) / span) * 100;
    return Math.max(4, Math.min(100, raw));
  }, [lyrics, activeLineIndex, adjustedTime, duration]);

  // Seconds remaining before the first synced line starts (intro countdown)
  const introCountdownSec = useMemo(() => {
    if (!lyrics?.synced || lyrics.lines.length === 0 || activeLineIndex >= 0) return null;
    const firstTime = lyrics.lines[0].time;
    const rem = Math.ceil(firstTime - adjustedTime);
    return rem > 1 ? rem : null;
  }, [lyrics, activeLineIndex, adjustedTime]);

  const scrollActiveIntoCenter = (container: HTMLDivElement | null, el: HTMLElement | null) => {
    if (!container || !el) return;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  };

  // Auto-center active lyric line without disturbing page scroll
  useEffect(() => {
    if (userScrolling || activeLineIndex < 0) return;
    if (fullscreen) {
      scrollActiveIntoCenter(stageScrollRef.current, stageLineRefs.current[activeLineIndex] ?? null);
    } else {
      scrollActiveIntoCenter(inlineScrollRef.current, inlineLineRefs.current[activeLineIndex] ?? null);
    }
  }, [activeLineIndex, fullscreen, userScrolling]);

  const handleManualScrollIntent = () => {
    setUserScrolling(true);
    if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    userScrollTimerRef.current = setTimeout(() => {
      setUserScrolling(false);
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    };
  }, []);

  const handleCustomLyricsSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = customQuery.trim();
    if (q.length < 2) return;
    setLoading(true);
    try {
      const res = await fetchTrackLyrics({
        q,
        duration: duration > 0 ? duration : undefined,
      });
      setLyrics(res);
      setOffsetSec(0);
      setShowSearchBar(false);
    } catch {
      // keep existing state
    } finally {
      setLoading(false);
    }
  };

  const handleApplyPastedLyrics = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pasteDraft.trim();
    if (!trimmed) return;
    const parsed = parseManualLrcOrPlain(trimmed);
    setLyrics({
      found: parsed.lines.length > 0 || parsed.plainLines.length > 0,
      synced: parsed.synced,
      instrumental: false,
      matchedTitle: track.title,
      matchedArtist: track.artist,
      lines: parsed.lines,
      plainLines: parsed.plainLines,
    });
    setOffsetSec(0);
    setShowPasteBox(false);
  };

  const handleRecenter = () => {
    setUserScrolling(false);
    if (activeLineIndex < 0) return;
    if (fullscreen) {
      scrollActiveIntoCenter(stageScrollRef.current, stageLineRefs.current[activeLineIndex] ?? null);
    } else {
      scrollActiveIntoCenter(inlineScrollRef.current, inlineLineRefs.current[activeLineIndex] ?? null);
    }
  };

  const renderLyricsBody = (isStage: boolean) => {
    if (loading) {
      return (
        <div className={`flex flex-col items-center justify-center gap-3 text-[#8D909B] ${isStage ? 'h-full' : 'h-56'}`}>
          <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
          <p className="text-xs sm:text-sm">Ищем синхронизированный текст для караоке...</p>
        </div>
      );
    }

    if (lyrics?.instrumental) {
      return (
        <div className={`flex flex-col items-center justify-center gap-2 text-center px-4 ${isStage ? 'h-full' : 'h-48'}`}>
          <p className="text-sm sm:text-base font-semibold text-[#E4E5EA]">Инструментальная композиция</p>
          <p className="text-xs text-[#8D909B]">В этом треке нет вокальной партии.</p>
        </div>
      );
    }

    if (!lyrics?.found || (lyrics.lines.length === 0 && lyrics.plainLines.length === 0)) {
      return (
        <div className={`flex flex-col items-center justify-center gap-3 text-center px-4 ${isStage ? 'h-full' : 'py-10'}`}>
          <p className="text-sm font-medium text-[#D6D8DF]">
            Текст для этого трека автоматически не найден
          </p>
          <p className="text-xs text-[#8D909B] max-w-md leading-relaxed">
            Уточните название песни вручную или вставьте готовый текст (поддерживается формат с таймкодами LRC).
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowSearchBar(true);
                setShowPasteBox(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0C0D10] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              Уточнить песню
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPasteBox(true);
                setShowSearchBar(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-[#E4E5EA] transition-colors whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              Вставить текст
            </button>
          </div>
        </div>
      );
    }

    // Synced Karaoke View
    if (lyrics.synced && lyrics.lines.length > 0) {
      const scrollRef = isStage ? stageScrollRef : inlineScrollRef;
      const lineRefs = isStage ? stageLineRefs : inlineLineRefs;

      return (
        <div className="relative h-full">
          {introCountdownSec !== null ? (
            <div className="mb-3 flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs">
              <span className="text-amber-200">
                Вступление · первая строка через{' '}
                <span className="font-mono tabular-nums font-semibold text-amber-300">
                  {formatTime(introCountdownSec)}
                </span>
              </span>
              <span className="text-[#9B9EA8] truncate max-w-[50%]">
                «{lyrics.lines[0].text}»
              </span>
            </div>
          ) : null}

          <div
            ref={scrollRef}
            onWheel={handleManualScrollIntent}
            onTouchMove={handleManualScrollIntent}
            className={`karaoke-scroll-mask overflow-y-auto scroll-smooth relative ${
              isStage
                ? 'h-[calc(100vh-230px)] px-4 sm:px-10 py-24 space-y-5 text-center'
                : 'h-60 sm:h-64 px-2 sm:px-4 py-20 space-y-3'
            }`}
          >
            {lyrics.lines.map((line, idx) => {
              const isActive = idx === activeLineIndex;
              const isPast = activeLineIndex >= 0 && idx < activeLineIndex;
              const isNext = idx === activeLineIndex + 1;

              const sweepStyle = isActive
                ? ({ '--karaoke-pct': `${activeLineProgressPct}%` } as CSSProperties)
                : undefined;

              return (
                <button
                  key={`${line.time}-${idx}`}
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  type="button"
                  disabled={!canSeek}
                  onClick={() => {
                    if (!canSeek) return;
                    setUserScrolling(false);
                    onSeek(Math.max(0, line.time - offsetSec));
                  }}
                  className={`block w-full transition-all duration-200 rounded-lg px-2 py-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400/70 ${
                    isStage ? 'text-center' : 'text-left'
                  } ${canSeek ? 'hover:bg-white/[0.04]' : 'cursor-default'}`}
                >
                  <span
                    style={sweepStyle}
                    className={`block font-[var(--font-display)] leading-snug transition-all duration-200 ${
                      isStage
                        ? isActive
                          ? 'text-2xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight karaoke-active-sweep scale-[1.02]'
                          : isNext
                            ? 'text-xl sm:text-2xl lg:text-3xl font-semibold text-[#D6D8DF]/80'
                            : isPast
                              ? 'text-lg sm:text-xl lg:text-2xl font-medium text-[#7F828E]/55'
                              : 'text-lg sm:text-xl lg:text-2xl font-medium text-[#9B9EA8]/65'
                        : isActive
                          ? 'text-lg sm:text-xl font-bold tracking-tight karaoke-active-sweep'
                          : isNext
                            ? 'text-sm sm:text-base font-medium text-[#D6D8DF]/85'
                            : isPast
                              ? 'text-sm font-normal text-[#7F828E]/55'
                              : 'text-sm sm:text-[15px] font-normal text-[#9B9EA8]/75'
                    }`}
                  >
                    {line.text}
                  </span>
                </button>
              );
            })}
          </div>

          {userScrolling && activeLineIndex >= 0 ? (
            <div className="absolute bottom-2 right-3">
              <button
                type="button"
                onClick={handleRecenter}
                className="px-3 py-1.5 rounded-lg bg-[#1C1F27] hover:bg-[#252935] border border-white/[0.1] text-xs font-medium text-amber-300 shadow-lg transition-colors whitespace-nowrap"
              >
                К текущей строке
              </button>
            </div>
          ) : null}
        </div>
      );
    }

    // Plain (unsynced) Lyrics View
    return (
      <div
        className={`karaoke-scroll-mask overflow-y-auto ${
          isStage
            ? 'h-[calc(100vh-230px)] px-4 sm:px-10 py-14 space-y-3 text-center'
            : 'h-60 sm:h-64 px-2 sm:px-4 py-6 space-y-2'
        }`}
      >
        {lyrics.plainLines.map((line, idx) =>
          line === '' ? (
            <div key={`gap-${idx}`} className="h-3" />
          ) : (
            <p
              key={`plain-${idx}`}
              className={
                isStage
                  ? 'text-xl sm:text-2xl font-medium text-[#E4E5EA]/90 leading-relaxed font-[var(--font-display)]'
                  : 'text-sm sm:text-[15px] text-[#D6D8DF]/90 leading-relaxed'
              }
            >
              {line}
            </p>
          )
        )}
      </div>
    );
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      {/* Inline Karaoke Insert inside Host Player */}
      <div className="pt-4 border-t border-white/[0.07] space-y-3">
        {/* Karaoke Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9B9EA8] min-w-0">
            <Mic className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-semibold text-[#F4F3EF]">Караоке-текст</span>
            <span aria-hidden="true">·</span>
            <span>
              {loading
                ? 'Загрузка...'
                : lyrics?.synced
                  ? 'Синхронизирован с треком'
                  : lyrics?.found && !lyrics.instrumental
                    ? 'Полный текст песни'
                    : lyrics?.instrumental
                      ? 'Без вокала'
                      : 'Не найден'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Timing Sync Nudge when synced lyrics are active */}
            {lyrics?.synced ? (
              <div
                className="inline-flex items-center rounded-lg bg-[#0C0D10] border border-white/[0.08] overflow-hidden"
                title="Сдвинуть текст раньше или позже, если в клипе есть вступление"
              >
                <button
                  type="button"
                  onClick={() => setOffsetSec((v) => Math.round((v - 0.5) * 10) / 10)}
                  aria-label="Сдвинуть текст на 0.5 секунды позже"
                  className="px-2 py-1.5 text-[#9B9EA8] hover:text-[#F4F3EF] hover:bg-white/[0.06] transition-colors"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setOffsetSec(0)}
                  title="Сбросить сдвиг синхронизации"
                  className="px-2 py-1 text-[11px] font-mono tabular-nums text-[#D6D8DF] hover:text-amber-300 transition-colors min-w-[52px] text-center"
                >
                  {offsetSec === 0 ? '0.0с' : `${offsetSec > 0 ? '+' : ''}${offsetSec.toFixed(1)}с`}
                </button>
                <button
                  type="button"
                  onClick={() => setOffsetSec((v) => Math.round((v + 0.5) * 10) / 10)}
                  aria-label="Сдвинуть текст на 0.5 секунды раньше"
                  className="px-2 py-1.5 text-[#9B9EA8] hover:text-[#F4F3EF] hover:bg-white/[0.06] transition-colors"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => {
                setShowSearchBar((s) => !s);
                setShowPasteBox(false);
              }}
              title="Найти другой вариант текста"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                showSearchBar
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-[#B4B7C0] hover:text-[#F4F3EF]'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Уточнить
            </button>

            <button
              type="button"
              onClick={() => {
                setShowPasteBox((s) => !s);
                setShowSearchBar(false);
              }}
              title="Вставить текст песни вручную"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                showPasteBox
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-[#B4B7C0] hover:text-[#F4F3EF]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Свой текст
            </button>

            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
              На экран
            </button>
          </div>
        </div>

        {/* Optional Refine Search Form */}
        {showSearchBar ? (
          <form onSubmit={handleCustomLyricsSearch} className="flex gap-2">
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder="Исполнитель — название песни..."
              className="flex-1 px-3 py-2 rounded-lg bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-xs text-[#F4F3EF]"
            />
            <button
              type="submit"
              disabled={loading || customQuery.trim().length < 2}
              className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0C0D10] font-semibold text-xs whitespace-nowrap"
            >
              Найти текст
            </button>
          </form>
        ) : null}

        {/* Optional Manual Lyrics / LRC Paste Form */}
        {showPasteBox ? (
          <form onSubmit={handleApplyPastedLyrics} className="space-y-2">
            <textarea
              rows={4}
              value={pasteDraft}
              onChange={(e) => setPasteDraft(e.target.value)}
              placeholder="Вставьте обычный текст песни или строки LRC с таймкодами, например: [00:15.20] Первая строка..."
              className="w-full px-3 py-2 rounded-lg bg-[#0C0D10] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-xs text-[#F4F3EF] resize-y"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="px-3 py-1.5 rounded-lg bg-white/[0.05] text-xs text-[#B4B7C0]"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={!pasteDraft.trim()}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0C0D10] font-semibold text-xs whitespace-nowrap"
              >
                Показать в караоке
              </button>
            </div>
          </form>
        ) : null}

        {/* Inline Karaoke Lyrics Stage Surface */}
        <div className="rounded-xl bg-[#0C0D10] border border-white/[0.06] px-3 py-2">
          {renderLyricsBody(false)}
        </div>
      </div>

      {/* Fullscreen Karaoke Stage Modal for TV / Big Screen */}
      {fullscreen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Полноэкранный режим караоке"
          className="fixed inset-0 z-50 bg-[#090A0D] text-[#F4F3EF] flex flex-col overflow-hidden"
        >
          {/* Subtle Ambient Cover Backdrop */}
          {track.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl) ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden opacity-20"
            >
              <img
                src={track.thumbnailUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover blur-3xl scale-110"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-[#090A0D]/80 via-[#090A0D]/65 to-[#090A0D]" />
            </div>
          ) : null}

          {/* Top Stage Bar */}
          <header className="relative z-10 px-5 sm:px-8 h-16 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3.5 min-w-0">
              <TrackCover src={track.thumbnailUrl} alt={track.title} className="w-10 h-10 rounded-lg" />
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-bold text-[#F4F3EF] truncate">{track.title}</p>
                <p className="text-xs text-[#9B9EA8] truncate">
                  {track.artist} · Режим караоке
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {lyrics?.synced ? (
                <div className="hidden sm:inline-flex items-center rounded-lg bg-[#14161B]/90 border border-white/[0.1] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOffsetSec((v) => Math.round((v - 0.5) * 10) / 10)}
                    aria-label="Сдвинуть текст позже"
                    className="px-2.5 py-2 text-[#B4B7C0] hover:text-[#F4F3EF] hover:bg-white/[0.06]"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOffsetSec(0)}
                    className="px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#E4E5EA] hover:text-amber-300 min-w-[58px] text-center"
                  >
                    {offsetSec === 0 ? '0.0с' : `${offsetSec > 0 ? '+' : ''}${offsetSec.toFixed(1)}с`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOffsetSec((v) => Math.round((v + 0.5) * 10) / 10)}
                    aria-label="Сдвинуть текст раньше"
                    className="px-2.5 py-2 text-[#B4B7C0] hover:text-[#F4F3EF] hover:bg-white/[0.06]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : null}

              {offsetSec !== 0 ? (
                <button
                  type="button"
                  onClick={() => setOffsetSec(0)}
                  aria-label="Сбросить сдвиг"
                  className="sm:hidden p-2 rounded-lg bg-white/[0.06] text-amber-300"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => setFullscreen(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap"
              >
                <X className="w-4 h-4" />
                Закрыть
              </button>
            </div>
          </header>

          {/* Center Giant Karaoke Lyrics */}
          <div className="relative z-10 flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 overflow-hidden">
            {renderLyricsBody(true)}
          </div>

          {/* Bottom Stage Transport Bar */}
          <footer className="relative z-10 px-5 sm:px-8 py-4 border-t border-white/[0.08] bg-[#0C0D10]/90 backdrop-blur-md shrink-0">
            <div className="max-w-4xl mx-auto space-y-2.5">
              {canSeek ? (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono tabular-nums text-[#9B9EA8] w-10">
                    {formatTime(currentTime)}
                  </span>
                  <div className="relative flex-1 h-5 flex items-center">
                    <div className="w-full h-1.5 rounded-full bg-white/[0.14] overflow-hidden pointer-events-none">
                      <div
                        className="h-full bg-amber-500 rounded-full"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={duration > 0 ? duration : 100}
                      step={0.5}
                      value={Math.min(currentTime, duration || 100)}
                      onChange={(e) => onSeek(Number(e.target.value))}
                      aria-label="Перемотка трека в караоке"
                      className="console-range console-range-overlay absolute inset-0 w-full"
                    />
                  </div>
                  <span className="text-xs font-mono tabular-nums text-[#9B9EA8] w-10 text-right">
                    {duration > 0 ? formatTime(duration) : track.durationText || '—:—'}
                  </span>
                </div>
              ) : null}

              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onSkipPrev}
                  aria-label="Предыдущий трек или сначала"
                  className="w-10 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[#E4E5EA] flex items-center justify-center transition-colors"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                {canSeek ? (
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                    className="w-12 h-12 rounded-full bg-amber-500 hover:bg-amber-400 text-[#0C0D10] flex items-center justify-center transition-colors"
                  >
                    {isPlaying ? (
                      <Pause className="w-5 h-5 fill-current" />
                    ) : (
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    )}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onSkipNext}
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap"
                >
                  <SkipForward className="w-4 h-4" />
                  {queueLength > 0 ? `Далее (${queueLength})` : 'Следующий'}
                </button>
              </div>
            </div>
          </footer>
        </div>
      ) : null}
    </>
  );
}
