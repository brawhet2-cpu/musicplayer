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
import type {
  CustomLyricsPayload,
  LyricLine,
  LyricsWidgetStyle,
  TrackItem,
  TrackLyricsResponse,
} from '../shared/types';
import { TrackCover } from './TrackCover';

interface KaraokeInsertProps {
  track: TrackItem;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  canSeek: boolean;
  queueLength: number;
  customLyrics?: CustomLyricsPayload | null;
  syncedOffsetSec?: number;
  onOffsetChange?: (nextOffset: number) => void;
  /** 'inline' = card insert inside player, 'screen' = embedded cinema column on ScreenView */
  variant?: 'inline' | 'screen';
  /** Compact density when placed inside a small square tile on ScreenView */
  compact?: boolean;
  /** Visual presentation style on the Screen window */
  lyricsStyle?: LyricsWidgetStyle;
  accentColor?: string;
  accentSoftColor?: string;
  onSeek: (seconds: number) => void;
  onTogglePlay: () => void;
  onSkipNext: () => void;
  onSkipPrev: () => void;
}

function parseManualLrcOrPlain(raw: string): {
  synced: boolean;
  lines: LyricLine[];
  plainLines: string[];
} {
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
  customLyrics = null,
  syncedOffsetSec,
  onOffsetChange,
  variant = 'inline',
  compact = false,
  lyricsStyle = 'focus',
  accentColor,
  accentSoftColor,
  onSeek,
  onTogglePlay,
  onSkipNext,
  onSkipPrev,
}: KaraokeInsertProps) {
  const [fetchedLyrics, setFetchedLyrics] = useState<TrackLyricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [localOffsetSec, setLocalOffsetSec] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  const [showSearchBar, setShowSearchBar] = useState(false);
  const [customQuery, setCustomQuery] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');

  const [userScrolling, setUserScrolling] = useState(false);
  const userScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const inlineScrollRef = useRef<HTMLDivElement | null>(null);
  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const inlineLineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const stageLineRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const durationHintRef = useRef<number>(duration);
  durationHintRef.current = duration;

  const offsetSec = typeof syncedOffsetSec === 'number' ? syncedOffsetSec : localOffsetSec;
  const updateOffset = (next: number) => {
    const rounded = Math.max(-30, Math.min(30, Math.round(next * 10) / 10));
    setLocalOffsetSec(rounded);
    onOffsetChange?.(rounded);
  };

  // Determine whether Moderator's custom lyrics override applies to the current track
  const activeCustomLyrics = useMemo(() => {
    if (!customLyrics) return null;
    if (customLyrics.trackId && customLyrics.trackId !== track.id) return null;
    return customLyrics;
  }, [customLyrics, track.id]);

  // Fetch synced lyrics whenever track.id changes (instant if preloaded in client cache!)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFetchedLyrics(null);
    setLocalOffsetSec(0);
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

    const hint =
      durationHintRef.current > 0 ? durationHintRef.current : parseDurationText(track.durationText);

    fetchTrackLyrics({
      title: track.title,
      artist: track.artist,
      duration: hint,
    })
      .then((res) => {
        if (!cancelled) setFetchedLyrics(res);
      })
      .catch(() => {
        if (!cancelled) {
          setFetchedLyrics({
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

  // Resolved lyrics source: Moderator's pushed custom lyrics always take priority!
  const lyrics: TrackLyricsResponse | null = useMemo(() => {
    if (activeCustomLyrics) {
      return {
        found: activeCustomLyrics.lines.length > 0 || activeCustomLyrics.plainLines.length > 0,
        synced: activeCustomLyrics.synced,
        instrumental: false,
        matchedTitle: activeCustomLyrics.title,
        lines: activeCustomLyrics.lines,
        plainLines: activeCustomLyrics.plainLines,
      };
    }
    return fetchedLyrics;
  }, [activeCustomLyrics, fetchedLyrics]);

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
        skipCache: true,
      });
      setFetchedLyrics(res);
      updateOffset(0);
      setShowSearchBar(false);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  const handleApplyPastedLyrics = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pasteDraft.trim();
    if (!trimmed) return;
    const parsed = parseManualLrcOrPlain(trimmed);
    setFetchedLyrics({
      found: parsed.lines.length > 0 || parsed.plainLines.length > 0,
      synced: parsed.synced,
      instrumental: false,
      matchedTitle: track.title,
      matchedArtist: track.artist,
      lines: parsed.lines,
      plainLines: parsed.plainLines,
    });
    updateOffset(0);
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

  const renderLyricsBody = (mode: 'inline' | 'screen' | 'stage') => {
    const isLarge = mode === 'stage' || mode === 'screen';
    const showLoading = loading && !activeCustomLyrics;

    if (showLoading) {
      return (
        <div
          className={`flex flex-col items-center justify-center gap-3 text-slate-400 ${
            mode === 'inline' ? 'h-56' : 'h-full min-h-[280px]'
          }`}
        >
          <Loader2 className="w-5 h-5 animate-spin text-teal-400" />
          <p className="text-xs sm:text-sm">Загружаем синхронизированный текст...</p>
        </div>
      );
    }

    if (lyrics?.instrumental) {
      return (
        <div
          className={`flex flex-col items-center justify-center gap-2 text-center px-4 ${
            mode === 'inline' ? 'h-48' : 'h-full min-h-[260px]'
          }`}
        >
          <p className="text-sm sm:text-base font-semibold text-slate-100">
            Инструментальная композиция
          </p>
          <p className="text-xs text-slate-400">В этом треке нет вокальной партии.</p>
        </div>
      );
    }

    if (!lyrics?.found || (lyrics.lines.length === 0 && lyrics.plainLines.length === 0)) {
      return (
        <div
          className={`flex flex-col items-center justify-center gap-3 text-center px-4 ${
            mode === 'inline' ? 'py-10' : 'h-full min-h-[260px]'
          }`}
        >
          <p className="text-sm sm:text-base font-medium text-slate-200">
            Текст для этого трека пока не найден
          </p>
          <p className="text-xs text-slate-400 max-w-md leading-relaxed">
            {mode === 'screen'
              ? 'Модератор может добавить свой текст и вывести его прямо на этот экран.'
              : 'Уточните название песни вручную или вставьте готовый текст (поддерживается формат LRC).'}
          </p>
          {mode === 'inline' ? (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowSearchBar(true);
                  setShowPasteBox(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#061314] text-xs font-semibold transition-colors whitespace-nowrap"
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                Вставить текст
              </button>
            </div>
          ) : null}
        </div>
      );
    }

    if (lyrics.synced && lyrics.lines.length > 0) {
      // CINEMA STYLE on Screen: bold centered subtitle spotlight with dark translucent bar + dimmed next cue
      if (mode === 'screen' && lyricsStyle === 'cinema') {
        const activeLine = activeLineIndex >= 0 ? lyrics.lines[activeLineIndex] : null;
        const prevLine = activeLineIndex > 0 ? lyrics.lines[activeLineIndex - 1] : null;
        const nextLine =
          activeLineIndex >= 0 ? lyrics.lines[activeLineIndex + 1] ?? null : lyrics.lines[0] ?? null;
        const activeSweepStyle = {
          '--karaoke-pct': `${activeLineProgressPct}%`,
          ...(accentColor ? { '--karaoke-accent': accentColor } : {}),
          ...(accentSoftColor ? { '--karaoke-accent-soft': accentSoftColor } : {}),
        } as CSSProperties;

        return (
          <div className="h-full flex flex-col items-center justify-center text-center gap-4 px-2 sm:px-4">
            {introCountdownSec !== null ? (
              <div className="px-3.5 py-1.5 rounded-lg bg-black/40 border border-white/[0.1] text-xs text-slate-300">
                Вступление ·{' '}
                <span
                  className="font-mono tabular-nums font-semibold"
                  style={{ color: accentColor || '#2DD4BF' }}
                >
                  {formatTime(introCountdownSec)}
                </span>
              </div>
            ) : null}

            {prevLine && !compact ? (
              <p className="text-xs sm:text-sm text-slate-500/70 line-clamp-1 max-w-xl">
                {prevLine.text}
              </p>
            ) : null}

            <div
              className={`w-full max-w-2xl rounded-2xl bg-black/50 border px-4 ${
                compact ? 'py-3' : 'py-5 sm:px-6'
              }`}
              style={{ borderColor: accentColor ? `${accentColor}44` : 'rgba(45,212,191,0.28)' }}
            >
              {activeLine ? (
                <p
                  style={activeSweepStyle}
                  className={`font-[var(--font-display)] font-extrabold tracking-tight leading-snug karaoke-active-sweep ${
                    compact ? 'text-lg sm:text-xl' : 'text-2xl sm:text-3xl xl:text-4xl'
                  }`}
                >
                  {activeLine.text}
                </p>
              ) : (
                <p
                  className={`font-[var(--font-display)] font-semibold text-slate-400 ${
                    compact ? 'text-sm' : 'text-lg sm:text-xl'
                  }`}
                >
                  ···
                </p>
              )}
            </div>

            {nextLine ? (
              <p
                className={`font-[var(--font-display)] font-medium text-slate-300/80 max-w-xl line-clamp-2 ${
                  compact ? 'text-xs' : 'text-base sm:text-lg'
                }`}
              >
                {nextLine.text}
              </p>
            ) : null}
          </div>
        );
      }

      const scrollRef = mode === 'stage' ? stageScrollRef : inlineScrollRef;
      const lineRefs = mode === 'stage' ? stageLineRefs : inlineLineRefs;
      const isBookStyle = mode === 'screen' && lyricsStyle === 'book';
      const isNeonStageStyle = mode === 'screen' && lyricsStyle === 'neon-stage';
      const isTypewriterStyle = mode === 'screen' && lyricsStyle === 'typewriter';
      const isCenteredFocus =
        mode === 'stage' || (mode === 'screen' && (lyricsStyle === 'focus' || isNeonStageStyle));

      return (
        <div className="relative h-full flex flex-col">
          {introCountdownSec !== null ? (
            <div className="mb-3 flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-teal-500/10 border border-teal-400/20 text-xs shrink-0">
              <span className="text-teal-200">
                Вступление · первая строка через{' '}
                <span className="font-mono tabular-nums font-semibold text-teal-300">
                  {formatTime(introCountdownSec)}
                </span>
              </span>
              <span className="text-slate-400 truncate max-w-[50%]">
                «{lyrics.lines[0].text}»
              </span>
            </div>
          ) : null}

          <div
            ref={scrollRef}
            onWheel={handleManualScrollIntent}
            onTouchMove={handleManualScrollIntent}
            className={`karaoke-scroll-mask overflow-y-auto scroll-smooth relative ${
              mode === 'stage'
                ? 'h-[calc(100vh-230px)] px-4 sm:px-10 py-24 space-y-5 text-center'
                : mode === 'screen'
                  ? compact
                    ? `flex-1 min-h-0 px-2 py-10 space-y-2 ${isCenteredFocus ? 'text-center' : 'text-left'}`
                    : `flex-1 min-h-0 px-3 sm:px-6 py-16 ${
                        isBookStyle || isTypewriterStyle
                          ? 'space-y-2.5 text-left'
                          : isNeonStageStyle
                            ? 'space-y-4 text-center'
                            : 'space-y-4 text-center'
                      }`
                  : 'h-60 sm:h-64 px-2 sm:px-4 py-20 space-y-3'
            }`}
          >
            {lyrics.lines.map((line, idx) => {
              const isActive = idx === activeLineIndex;
              const isPast = activeLineIndex >= 0 && idx < activeLineIndex;
              const isNext = idx === activeLineIndex + 1;

              const sweepStyle = isActive
                ? ({
                    '--karaoke-pct': `${activeLineProgressPct}%`,
                    ...(accentColor ? { '--karaoke-accent': accentColor } : {}),
                    ...(accentSoftColor ? { '--karaoke-accent-soft': accentSoftColor } : {}),
                  } as CSSProperties)
                : undefined;

              const activeNeonBorder = accentColor || '#2DD4BF';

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
                  style={
                    isBookStyle
                      ? {
                          borderLeftColor: isActive
                            ? activeNeonBorder
                            : 'rgba(255,255,255,0.08)',
                        }
                      : isNeonStageStyle && isActive
                        ? {
                            borderColor: `${activeNeonBorder}66`,
                            backgroundColor: `${activeNeonBorder}14`,
                            boxShadow: `0 0 24px ${activeNeonBorder}22`,
                          }
                        : isTypewriterStyle && isActive
                          ? {
                              backgroundColor: 'rgba(255,255,255,0.05)',
                              borderColor: `${activeNeonBorder}55`,
                            }
                          : undefined
                  }
                  className={`block w-full transition-opacity duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-400/70 ${
                    isBookStyle
                      ? `border-l-2 pl-3.5 pr-2 py-1.5 rounded-r-lg text-left ${
                          isActive ? 'bg-white/[0.04]' : ''
                        }`
                      : isNeonStageStyle
                        ? `rounded-2xl border px-3.5 py-2 text-center ${
                            isActive
                              ? isPlaying
                                ? 'beat-pump'
                                : ''
                              : 'border-transparent'
                          }`
                        : isTypewriterStyle
                          ? `rounded-lg border px-2.5 py-1.5 text-left ${
                              isActive ? '' : 'border-transparent'
                            }`
                          : `rounded-lg px-2 py-1 ${isCenteredFocus ? 'text-center' : 'text-left'}`
                  } ${canSeek ? 'hover:bg-white/[0.04]' : 'cursor-default'}`}
                >
                  {isTypewriterStyle ? (
                    <span className="flex items-baseline gap-2.5 min-w-0 font-mono">
                      <span
                        className="text-[11px] tabular-nums shrink-0 opacity-75"
                        style={{ color: isActive ? activeNeonBorder : '#64748B' }}
                      >
                        {formatTime(line.time)}
                      </span>
                      <span
                        style={sweepStyle}
                        className={`block leading-snug ${
                          isActive
                            ? compact
                              ? 'text-sm sm:text-base font-bold karaoke-active-sweep'
                              : 'text-base sm:text-xl font-bold karaoke-active-sweep'
                            : isNext
                              ? 'text-xs sm:text-sm text-slate-200/85'
                              : isPast
                                ? 'text-xs text-slate-500/55'
                                : 'text-xs sm:text-sm text-slate-400/70'
                        }`}
                      >
                        {isActive ? '▸ ' : ''}
                        {line.text}
                      </span>
                    </span>
                  ) : (
                    <>
                      <span
                        style={sweepStyle}
                        className={`block font-[var(--font-display)] leading-snug transition-transform duration-200 ${
                          isLarge && !compact
                            ? isActive
                              ? mode === 'stage'
                                ? 'text-2xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight karaoke-active-sweep scale-[1.02]'
                                : isBookStyle
                                  ? 'text-lg sm:text-2xl font-bold tracking-tight karaoke-active-sweep'
                                  : isNeonStageStyle
                                    ? 'text-2xl sm:text-3xl xl:text-4xl font-black tracking-tight karaoke-active-sweep'
                                    : 'text-xl sm:text-2xl xl:text-3xl font-extrabold tracking-tight karaoke-active-sweep scale-[1.02]'
                              : isNext
                                ? mode === 'stage'
                                  ? 'text-xl sm:text-2xl lg:text-3xl font-semibold text-slate-200/80'
                                  : isBookStyle
                                    ? 'text-base sm:text-lg font-medium text-slate-200/85'
                                    : 'text-lg sm:text-xl font-semibold text-slate-200/80'
                                : isPast
                                  ? 'text-base sm:text-lg font-medium text-slate-500/55'
                                  : 'text-base sm:text-lg font-medium text-slate-400/70'
                            : isActive
                              ? compact
                                ? 'text-base sm:text-lg font-bold tracking-tight karaoke-active-sweep'
                                : 'text-lg sm:text-xl font-bold tracking-tight karaoke-active-sweep'
                              : isNext
                                ? 'text-sm font-medium text-slate-200/85'
                                : isPast
                                  ? 'text-xs sm:text-sm font-normal text-slate-500/55'
                                  : 'text-xs sm:text-sm font-normal text-slate-400/75'
                        }`}
                      >
                        {line.text}
                      </span>
                      {isNeonStageStyle && isActive ? (
                        <span
                          aria-hidden="true"
                          className="block mx-auto mt-1.5 h-[2px] w-16 rounded-full"
                          style={{
                            background: `linear-gradient(90deg, transparent, ${activeNeonBorder}, transparent)`,
                          }}
                        />
                      ) : null}
                    </>
                  )}
                </button>
              );
            })}
          </div>

          {userScrolling && activeLineIndex >= 0 ? (
            <div className="absolute bottom-2 right-3">
              <button
                type="button"
                onClick={handleRecenter}
                className="px-3 py-1.5 rounded-lg bg-[#172130] hover:bg-[#1F2D40] border border-white/[0.1] text-xs font-medium text-teal-300 shadow-lg transition-colors whitespace-nowrap"
              >
                К текущей строке
              </button>
            </div>
          ) : null}
        </div>
      );
    }

    // Plain Lyrics View (adapts to focus / cinema / neon-stage / typewriter / book on Screen)
    const plainAlignClass =
      mode === 'stage' ||
      (mode === 'screen' && lyricsStyle !== 'book' && lyricsStyle !== 'typewriter')
        ? 'text-center'
        : 'text-left';

    return (
      <div
        className={`karaoke-scroll-mask overflow-y-auto ${
          mode === 'stage'
            ? 'h-[calc(100vh-230px)] px-4 sm:px-10 py-14 space-y-3 text-center'
            : mode === 'screen'
              ? `h-full px-3 sm:px-6 py-8 space-y-3 ${plainAlignClass}`
              : 'h-60 sm:h-64 px-2 sm:px-4 py-6 space-y-2'
        }`}
      >
        {lyrics.plainLines.map((line, idx) =>
          line === '' ? (
            <div key={`gap-${idx}`} className="h-3" />
          ) : mode === 'screen' && lyricsStyle === 'typewriter' ? (
            <p
              key={`plain-${idx}`}
              className="font-mono text-sm sm:text-base text-slate-200/90 leading-relaxed flex items-baseline gap-2.5"
            >
              <span className="text-[11px] tabular-nums text-slate-500 shrink-0">
                {String(idx + 1).padStart(2, '0')}
              </span>
              <span>{line}</span>
            </p>
          ) : (
            <p
              key={`plain-${idx}`}
              style={
                mode === 'screen' && lyricsStyle === 'book'
                  ? { borderLeftColor: accentColor ? `${accentColor}44` : 'rgba(45,212,191,0.28)' }
                  : undefined
              }
              className={
                isLarge
                  ? `${
                      mode === 'screen' && (lyricsStyle === 'cinema' || lyricsStyle === 'neon-stage')
                        ? 'text-xl sm:text-2xl font-bold text-slate-50'
                        : mode === 'screen' && lyricsStyle === 'book'
                          ? 'text-base sm:text-xl font-medium text-slate-100/90 border-l-2 pl-3'
                          : 'text-lg sm:text-2xl font-medium text-slate-100/90'
                    } leading-relaxed font-[var(--font-display)]`
                  : 'text-sm sm:text-[15px] text-slate-200/90 leading-relaxed'
              }
            >
              {line}
            </p>
          )
        )}
      </div>
    );
  };

  // Dedicated ScreenView embedded column variant (clean, zero chrome clutter, respects window theme)
  if (variant === 'screen') {
    return (
      <div className="h-full flex flex-col min-h-0">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07] shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
            <Mic className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor || '#2DD4BF' }} />
            <span className="font-semibold text-slate-100 whitespace-nowrap">Караоке-текст</span>
            {!compact ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">
                  {activeCustomLyrics
                    ? 'Выведен модератором'
                    : lyrics?.synced
                      ? 'Синхронизирован'
                      : lyrics?.found
                        ? 'Текст песни'
                        : 'Ожидание'}
                </span>
              </>
            ) : null}
          </div>
          {offsetSec !== 0 && lyrics?.synced ? (
            <span
              className="text-xs font-mono tabular-nums whitespace-nowrap shrink-0"
              style={{ color: accentSoftColor || '#5EEAD4' }}
            >
              {offsetSec > 0 ? '+' : ''}
              {offsetSec.toFixed(1)}с
            </span>
          ) : null}
        </div>
        <div className="flex-1 min-h-0 pt-1.5">{renderLyricsBody('screen')}</div>
      </div>
    );
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      <div className="pt-4 border-t border-white/[0.07] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 min-w-0">
            <Mic className="w-3.5 h-3.5 text-teal-400 shrink-0" />
            <span className="font-semibold text-slate-100">Караоке-текст</span>
            <span aria-hidden="true">·</span>
            <span>
              {activeCustomLyrics
                ? 'Свой текст на экране'
                : loading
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
            {lyrics?.synced ? (
              <div
                className="inline-flex items-center rounded-lg bg-[#090E14] border border-white/[0.08] overflow-hidden"
                title="Сдвинуть текст раньше или позже"
              >
                <button
                  type="button"
                  onClick={() => updateOffset(offsetSec - 0.5)}
                  aria-label="Сдвинуть текст позже"
                  className="px-2 py-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => updateOffset(0)}
                  title="Сбросить сдвиг"
                  className="px-2 py-1 text-[11px] font-mono tabular-nums text-slate-200 hover:text-teal-300 transition-colors min-w-[52px] text-center"
                >
                  {offsetSec === 0 ? '0.0с' : `${offsetSec > 0 ? '+' : ''}${offsetSec.toFixed(1)}с`}
                </button>
                <button
                  type="button"
                  onClick={() => updateOffset(offsetSec + 0.5)}
                  aria-label="Сдвинуть текст раньше"
                  className="px-2 py-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors"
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
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                showSearchBar
                  ? 'bg-teal-500/15 border-teal-400/40 text-teal-300'
                  : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-slate-300 hover:text-slate-100'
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
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                showPasteBox
                  ? 'bg-teal-500/15 border-teal-400/40 text-teal-300'
                  : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-slate-300 hover:text-slate-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Свой текст
            </button>

            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5 text-teal-400" />
              На экран
            </button>
          </div>
        </div>

        {showSearchBar ? (
          <form onSubmit={handleCustomLyricsSearch} className="flex gap-2">
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder="Исполнитель — название песни..."
              className="flex-1 px-3 py-2 rounded-lg bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={loading || customQuery.trim().length < 2}
              className="px-3.5 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 disabled:opacity-40 text-[#061314] font-semibold text-xs whitespace-nowrap"
            >
              Найти текст
            </button>
          </form>
        ) : null}

        {showPasteBox ? (
          <form onSubmit={handleApplyPastedLyrics} className="space-y-2">
            <textarea
              rows={4}
              value={pasteDraft}
              onChange={(e) => setPasteDraft(e.target.value)}
              placeholder="Вставьте обычный текст песни или строки LRC с таймкодами, например: [00:15.20] Первая строка..."
              className="w-full px-3 py-2 rounded-lg bg-[#090E14] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-xs text-slate-100 resize-y"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="px-3 py-1.5 rounded-lg bg-white/[0.05] text-xs text-slate-300"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={!pasteDraft.trim()}
                className="px-3.5 py-1.5 rounded-lg bg-teal-400 hover:bg-teal-300 disabled:opacity-40 text-[#061314] font-semibold text-xs whitespace-nowrap"
              >
                Показать в караоке
              </button>
            </div>
          </form>
        ) : null}

        <div className="rounded-xl bg-[#090E14] border border-white/[0.06] px-3 py-2">
          {renderLyricsBody('inline')}
        </div>
      </div>

      {/* Fullscreen Karaoke Stage Modal */}
      {fullscreen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Полноэкранный режим караоке"
          className="fixed inset-0 z-50 bg-[#070B10] text-slate-100 flex flex-col overflow-hidden"
        >
          {track.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl) ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden opacity-15"
            >
              <img
                src={track.thumbnailUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover blur-2xl scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-[#070B10]/80 via-[#070B10]/65 to-[#070B10]" />
            </div>
          ) : null}

          <header className="relative z-10 px-5 sm:px-8 h-16 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3.5 min-w-0">
              <TrackCover src={track.thumbnailUrl} alt={track.title} className="w-10 h-10 rounded-lg" />
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-bold text-slate-100 truncate">{track.title}</p>
                <p className="text-xs text-slate-400 truncate">
                  {track.artist} · Режим караоке
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {lyrics?.synced ? (
                <div className="hidden sm:inline-flex items-center rounded-lg bg-[#111822]/90 border border-white/[0.1] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => updateOffset(offsetSec - 0.5)}
                    aria-label="Сдвинуть текст позже"
                    className="px-2.5 py-2 text-slate-300 hover:text-slate-100 hover:bg-white/[0.06]"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateOffset(0)}
                    className="px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-200 hover:text-teal-300 min-w-[58px] text-center"
                  >
                    {offsetSec === 0 ? '0.0с' : `${offsetSec > 0 ? '+' : ''}${offsetSec.toFixed(1)}с`}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateOffset(offsetSec + 0.5)}
                    aria-label="Сдвинуть текст раньше"
                    className="px-2.5 py-2 text-slate-300 hover:text-slate-100 hover:bg-white/[0.06]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : null}

              {offsetSec !== 0 ? (
                <button
                  type="button"
                  onClick={() => updateOffset(0)}
                  aria-label="Сбросить сдвиг"
                  className="sm:hidden p-2 rounded-lg bg-white/[0.06] text-teal-300"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => setFullscreen(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
              >
                <X className="w-4 h-4" />
                Закрыть
              </button>
            </div>
          </header>

          <div className="relative z-10 flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 overflow-hidden">
            {renderLyricsBody('stage')}
          </div>

          <footer className="relative z-10 px-5 sm:px-8 py-4 border-t border-white/[0.08] bg-[#090E14]/90 backdrop-blur-md shrink-0">
            <div className="max-w-4xl mx-auto space-y-2.5">
              {canSeek ? (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono tabular-nums text-slate-400 w-10">
                    {formatTime(currentTime)}
                  </span>
                  <div className="relative flex-1 h-5 flex items-center">
                    <div className="w-full h-1.5 rounded-full bg-white/[0.14] overflow-hidden pointer-events-none">
                      <div
                        className="h-full bg-teal-400 rounded-full"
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
                  <span className="text-xs font-mono tabular-nums text-slate-400 w-10 text-right">
                    {duration > 0 ? formatTime(duration) : track.durationText || '—:—'}
                  </span>
                </div>
              ) : null}

              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onSkipPrev}
                  aria-label="Предыдущий трек или сначала"
                  className="w-10 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center justify-center transition-colors"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                {canSeek ? (
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                    className="w-12 h-12 rounded-full bg-teal-400 hover:bg-teal-300 text-[#061314] flex items-center justify-center transition-colors"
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
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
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
