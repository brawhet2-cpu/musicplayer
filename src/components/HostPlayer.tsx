import {
  Eye,
  EyeOff,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  QrCode,
  Repeat1,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatTime, isSafeHttpUrl, searchTracks } from '../lib/api';
import type { ResolvedTrackMeta, TrackItem } from '../shared/types';
import { KaraokeInsert } from './KaraokeInsert';
import { FALLBACK_DECK_ART, TrackCover } from './TrackCover';

interface YtPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface ScWidgetInstance {
  bind: (event: string, listener: (...args: unknown[]) => void) => void;
  unbind: (event: string) => void;
  play: () => void;
  pause: () => void;
  seekTo: (milliseconds: number) => void;
  setVolume: (vol: number) => void;
  getDuration: (cb: (ms: number) => void) => void;
  getPosition: (cb: (ms: number) => void) => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement,
        config: {
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YtPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YtPlayerInstance }) => void;
            onError?: () => void;
          };
        }
      ) => YtPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
    SC?: {
      Widget: ((iframe: HTMLIFrameElement) => ScWidgetInstance) & {
        Events: {
          READY: string;
          PLAY: string;
          PAUSE: string;
          FINISH: string;
        };
      };
    };
  }
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

let scApiPromise: Promise<void> | null = null;
function loadSoundCloudApi(): Promise<void> {
  if (window.SC?.Widget) return Promise.resolve();
  if (scApiPromise) return scApiPromise;

  scApiPromise = new Promise<void>((resolve) => {
    const existing = document.querySelector('script[src="https://w.soundcloud.com/player/api.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://w.soundcloud.com/player/api.js';
    script.async = true;
    script.onload = () => resolve();
    document.head.appendChild(script);
  });
  return scApiPromise;
}

type EngineMode = 'youtube' | 'soundcloud' | 'audio' | 'embed' | 'unresolved';

interface HostPlayerProps {
  track: TrackItem | null;
  queueLength: number;
  hasPreviousTrack: boolean;
  onTrackEnded: (trackId: string) => void;
  onSkipNext: () => void;
  onSkipPrev: () => void;
  onOpenAddModal: () => void;
  onOpenQrModal: () => void;
}

export function HostPlayer({
  track,
  queueLength,
  hasPreviousTrack,
  onTrackEnded,
  onSkipNext,
  onSkipPrev,
  onOpenAddModal,
  onOpenQrModal,
}: HostPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(85);
  const [muted, setMuted] = useState(false);
  const [repeatOne, setRepeatOne] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const [karaokeOpen, setKaraokeOpen] = useState(true);
  const [preferWidget, setPreferWidget] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  // Full-length YouTube backup videoId rotation (if a video disables embedding)
  const [videoCandidateList, setVideoCandidateList] = useState<string[]>([]);
  const [videoCandidateIdx, setVideoCandidateIdx] = useState(0);
  const [searchingBackup, setSearchingBackup] = useState(false);
  const [overrideAudioUrl, setOverrideAudioUrl] = useState<string | null>(null);

  // Inline full-track search when a bare link (e.g. VK without title) needs a stream
  const [inlineQuery, setInlineQuery] = useState('');
  const [inlineResults, setInlineResults] = useState<ResolvedTrackMeta[]>([]);
  const [inlineSearching, setInlineSearching] = useState(false);

  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YtPlayerInstance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scIframeRef = useRef<HTMLIFrameElement | null>(null);
  const scWidgetRef = useRef<ScWidgetInstance | null>(null);

  const repeatOneRef = useRef(repeatOne);
  repeatOneRef.current = repeatOne;
  const onEndedRef = useRef(onTrackEnded);
  onEndedRef.current = onTrackEnded;
  const endedTriggeredForRef = useRef<string | null>(null);
  const searchedExtraBackupsRef = useRef<boolean>(false);
  const latestTrackRef = useRef<TrackItem | null>(track);
  latestTrackRef.current = track;

  // Initialize candidate list strictly when track.id changes (NEVER on WebSocket room:state refreshes!)
  useEffect(() => {
    const current = latestTrackRef.current;
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setIsBuffering(Boolean(current));
    setAutoplayBlocked(false);
    setPreferWidget(false);
    setOverrideAudioUrl(null);
    setSearchingBackup(false);
    setInlineResults([]);
    setInlineQuery(current?.title && !current.title.startsWith('Трек') ? current.title : '');
    endedTriggeredForRef.current = null;
    searchedExtraBackupsRef.current = false;

    if (current?.videoId) {
      const uniqueIds = [
        current.videoId,
        ...(current.fallbackVideoIds ?? []).filter((id) => id !== current.videoId),
      ];
      setVideoCandidateList(uniqueIds);
      setVideoCandidateIdx(0);
    } else {
      setVideoCandidateList([]);
      setVideoCandidateIdx(0);
    }
  }, [track?.id]);

  const activeVideoId = videoCandidateList[videoCandidateIdx] ?? null;
  const activeAudioUrl = overrideAudioUrl ?? track?.audioUrl ?? null;

  const engineMode: EngineMode = useMemo(() => {
    if (!track) return 'unresolved';
    if (preferWidget && track.embedUrl && isSafeHttpUrl(track.embedUrl) && track.provider !== 'youtube') {
      return 'embed';
    }
    if (activeVideoId) return 'youtube';
    if (track.provider === 'soundcloud' && track.embedUrl && isSafeHttpUrl(track.embedUrl)) {
      return 'soundcloud';
    }
    if (activeAudioUrl && isSafeHttpUrl(activeAudioUrl)) return 'audio';
    if (track.embedUrl && isSafeHttpUrl(track.embedUrl)) return 'embed';
    return 'unresolved';
  }, [track, preferWidget, activeVideoId, activeAudioUrl]);

  const hasWidgetSwitch = Boolean(
    track &&
      activeVideoId &&
      track.embedUrl &&
      track.provider !== 'youtube' &&
      track.provider !== 'search'
  );

  const handleEngineFinished = useCallback((trackId: string) => {
    if (repeatOneRef.current) {
      setCurrentTime(0);
      if (ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(0, true);
        ytPlayerRef.current.playVideo();
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => setAutoplayBlocked(true));
      } else if (scWidgetRef.current) {
        scWidgetRef.current.seekTo(0);
        scWidgetRef.current.play();
      }
      return;
    }

    if (endedTriggeredForRef.current === trackId) return;
    endedTriggeredForRef.current = trackId;
    onEndedRef.current(trackId);
  }, []);

  // 1. YouTube Full-Length Engine (plays YouTube, Search, Yandex, VK, Zvuk, MTS, Spotify, Apple in FULL!)
  useEffect(() => {
    if (!track || engineMode !== 'youtube' || !activeVideoId) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    let autoplayCheckTimer: ReturnType<typeof setTimeout> | null = null;
    const activeTrackId = track.id;
    const trackSearchQuery = `${track.artist && track.artist !== 'YouTube' ? track.artist : ''} ${track.title}`.trim();

    setIsBuffering(true);

    loadYouTubeApi().then(() => {
      if (cancelled || !ytMountRef.current || !window.YT?.Player) return;

      ytMountRef.current.replaceChildren();
      const targetDiv = document.createElement('div');
      targetDiv.className = 'w-full h-full';
      ytMountRef.current.appendChild(targetDiv);

      const player = new window.YT.Player(targetDiv, {
        videoId: activeVideoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            e.target.setVolume(volume);
            if (muted) e.target.mute();
            else e.target.unMute();
            e.target.playVideo();

            autoplayCheckTimer = setTimeout(() => {
              if (cancelled) return;
              try {
                const state = e.target.getPlayerState();
                if (state !== 1 && state !== 3) {
                  setIsBuffering(false);
                  setAutoplayBlocked(true);
                }
              } catch {
                // ignore
              }
            }, 1800);
          },
          onStateChange: (e) => {
            if (cancelled) return;
            if (e.data === 1) {
              setIsPlaying(true);
              setIsBuffering(false);
              setAutoplayBlocked(false);
              setDuration(e.target.getDuration() || 0);
            } else if (e.data === 2) {
              setIsPlaying(false);
              setIsBuffering(false);
            } else if (e.data === 3) {
              setIsBuffering(true);
            } else if (e.data === 0) {
              setIsPlaying(false);
              setIsBuffering(false);
              handleEngineFinished(activeTrackId);
            }
          },
          onError: () => {
            if (cancelled) return;
            setIsPlaying(false);
            // Try next full-length backup videoId automatically
            if (videoCandidateIdx + 1 < videoCandidateList.length) {
              setVideoCandidateIdx((idx) => idx + 1);
              return;
            }
            // Fetch additional full-length mirrors if we haven't yet
            if (!searchedExtraBackupsRef.current && trackSearchQuery.length >= 2) {
              searchedExtraBackupsRef.current = true;
              setSearchingBackup(true);
              searchTracks(`${trackSearchQuery} audio`)
                .then(({ tracks }) => {
                  if (cancelled) return;
                  const newIds = tracks
                    .map((t) => t.videoId)
                    .filter((id): id is string => Boolean(id && !videoCandidateList.includes(id)));
                  if (newIds.length > 0) {
                    setVideoCandidateList((prev) => [...prev, ...newIds]);
                    setVideoCandidateIdx(videoCandidateList.length);
                  } else {
                    setIsBuffering(false);
                  }
                })
                .catch(() => {
                  if (!cancelled) setIsBuffering(false);
                })
                .finally(() => {
                  if (!cancelled) setSearchingBackup(false);
                });
            } else {
              setIsBuffering(false);
            }
          },
        },
      });

      ytPlayerRef.current = player;

      pollInterval = setInterval(() => {
        if (cancelled || !ytPlayerRef.current) return;
        try {
          const ct = ytPlayerRef.current.getCurrentTime();
          const dur = ytPlayerRef.current.getDuration();
          if (Number.isFinite(ct)) setCurrentTime(ct);
          if (Number.isFinite(dur) && dur > 0) setDuration(dur);
        } catch {
          // ignore
        }
      }, 120);
    });

    return () => {
      cancelled = true;
      if (pollInterval) clearInterval(pollInterval);
      if (autoplayCheckTimer) clearTimeout(autoplayCheckTimer);
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, activeVideoId, engineMode, handleEngineFinished]);

  // 2. SoundCloud Full-Length Widget API Engine
  useEffect(() => {
    if (!track || engineMode !== 'soundcloud' || !track.embedUrl) {
      scWidgetRef.current = null;
      return;
    }

    let cancelled = false;
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    const activeTrackId = track.id;

    loadSoundCloudApi().then(() => {
      if (cancelled || !scIframeRef.current || !window.SC?.Widget) return;
      const widget = window.SC.Widget(scIframeRef.current);
      scWidgetRef.current = widget;

      widget.bind(window.SC.Widget.Events.READY, () => {
        if (cancelled) return;
        widget.setVolume(muted ? 0 : volume);
        widget.getDuration((ms) => {
          if (cancelled || !Number.isFinite(ms)) return;
          const sec = ms / 1000;
          // SoundCloud Go+ tracks are capped at 30s — automatically upgrade to full-length track!
          if (sec > 0 && sec <= 35 && !searchedExtraBackupsRef.current) {
            searchedExtraBackupsRef.current = true;
            widget.pause();
            setSearchingBackup(true);
            const q = `${track.artist && track.artist !== 'SoundCloud' ? track.artist : ''} ${track.title}`.trim();
            searchTracks(q)
              .then(({ tracks }) => {
                if (cancelled) return;
                const fullIds = tracks.map((t) => t.videoId).filter((id): id is string => Boolean(id));
                if (fullIds.length > 0) {
                  setVideoCandidateList(fullIds);
                  setVideoCandidateIdx(0);
                } else {
                  setDuration(sec);
                  widget.play();
                }
              })
              .catch(() => {
                if (!cancelled) {
                  setDuration(sec);
                  widget.play();
                }
              })
              .finally(() => {
                if (!cancelled) setSearchingBackup(false);
              });
            return;
          }
          setDuration(sec);
          widget.play();
        });
      });
      widget.bind(window.SC.Widget.Events.PLAY, () => {
        if (!cancelled) {
          setIsPlaying(true);
          setIsBuffering(false);
          setAutoplayBlocked(false);
        }
      });
      widget.bind(window.SC.Widget.Events.PAUSE, () => {
        if (!cancelled) {
          setIsPlaying(false);
          setIsBuffering(false);
        }
      });
      widget.bind(window.SC.Widget.Events.FINISH, () => {
        if (!cancelled) {
          setIsPlaying(false);
          handleEngineFinished(activeTrackId);
        }
      });

      pollInterval = setInterval(() => {
        if (cancelled || !scWidgetRef.current) return;
        scWidgetRef.current.getPosition((ms) => {
          if (!cancelled && Number.isFinite(ms)) setCurrentTime(ms / 1000);
        });
      }, 200);
    });

    return () => {
      cancelled = true;
      if (pollInterval) clearInterval(pollInterval);
      if (scWidgetRef.current && window.SC?.Widget) {
        try {
          scWidgetRef.current.unbind(window.SC.Widget.Events.READY);
          scWidgetRef.current.unbind(window.SC.Widget.Events.PLAY);
          scWidgetRef.current.unbind(window.SC.Widget.Events.PAUSE);
          scWidgetRef.current.unbind(window.SC.Widget.Events.FINISH);
        } catch {
          // ignore
        }
        scWidgetRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, track?.embedUrl, engineMode, handleEngineFinished]);

  // 3. Direct HTML5 Audio Full-Length Engine (MP3/WAV/OGG/FLAC)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !track || engineMode !== 'audio' || !activeAudioUrl) return;
    audio.volume = muted ? 0 : volume / 100;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setIsBuffering(false);
        setAutoplayBlocked(true);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, activeAudioUrl, engineMode]);

  // Sync volume & mute
  useEffect(() => {
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(volume);
        if (muted) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      } catch {
        // ignore
      }
    }
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume / 100;
    }
    if (scWidgetRef.current) {
      try {
        scWidgetRef.current.setVolume(muted ? 0 : volume);
      } catch {
        // ignore
      }
    }
  }, [volume, muted]);

  const handleTogglePlay = useCallback(() => {
    if (!track) return;
    if (engineMode === 'youtube' && ytPlayerRef.current) {
      if (isPlaying) {
        ytPlayerRef.current.pauseVideo();
      } else {
        ytPlayerRef.current.playVideo();
        setAutoplayBlocked(false);
      }
      return;
    }
    if (engineMode === 'audio' && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
      } else {
        audioRef.current.play().catch(() => setAutoplayBlocked(true));
        setAutoplayBlocked(false);
      }
      return;
    }
    if (engineMode === 'soundcloud' && scWidgetRef.current) {
      if (isPlaying) {
        scWidgetRef.current.pause();
      } else {
        scWidgetRef.current.play();
      }
    }
  }, [track, engineMode, isPlaying]);

  const handleSeek = (nextSec: number) => {
    setCurrentTime(nextSec);
    if (engineMode === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(nextSec, true);
    } else if (engineMode === 'audio' && audioRef.current) {
      audioRef.current.currentTime = nextSec;
    } else if (engineMode === 'soundcloud' && scWidgetRef.current) {
      scWidgetRef.current.seekTo(nextSec * 1000);
    }
  };

  const handlePrevOrRestart = () => {
    if (!track) return;
    if (currentTime > 3 && engineMode !== 'embed' && engineMode !== 'unresolved') {
      handleSeek(0);
      return;
    }
    if (hasPreviousTrack) {
      onSkipPrev();
    } else {
      handleSeek(0);
    }
  };

  // Spacebar play/pause shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !track) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'BUTTON' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (engineMode === 'youtube' || engineMode === 'audio' || engineMode === 'soundcloud') {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, engineMode, handleTogglePlay]);

  const handleInlineSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = inlineQuery.trim();
    if (q.length < 2) return;
    setInlineSearching(true);
    try {
      const { tracks } = await searchTracks(q);
      setInlineResults(tracks.slice(0, 4));
    } catch {
      setInlineResults([]);
    } finally {
      setInlineSearching(false);
    }
  };

  const hasNativeControls =
    engineMode === 'youtube' || engineMode === 'audio' || engineMode === 'soundcloud';

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const effectiveVolume = muted ? 0 : volume;

  // Always-visible active player deck even when idle
  if (!track) {
    return (
      <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] overflow-hidden">
        <div className="p-5 sm:p-6 md:p-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden border border-white/10 shrink-0 bg-[#0F1014]">
              <img
                src={FALLBACK_DECK_ART}
                alt="Активный музыкальный плеер хоста"
                className="w-full h-full object-cover opacity-85"
              />
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-medium text-amber-400">Плеер хоста · готов к запуску</p>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F4F3EF]">
                Выберите первый трек или покажите QR гостям
              </h2>
              <p className="text-sm text-[#9B9EA8] leading-relaxed max-w-lg">
                Песни играют целиком прямо в этом плеере с синхронизированным текстом караоке и автоматически сменяют друг друга по очереди.
              </p>
            </div>
          </div>

          <div className="space-y-1.5 opacity-45">
            <div className="w-full h-1.5 rounded-full bg-white/[0.12]" />
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#7F828E]">
              <span>0:00</span>
              <span>0:00</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.07]">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled
                aria-label="Предыдущий трек"
                className="w-10 h-10 rounded-xl bg-white/[0.04] text-[#6B6E7A] flex items-center justify-center opacity-50"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenAddModal}
                aria-label="Выбрать и включить трек"
                className="w-12 h-12 rounded-full bg-amber-500 hover:bg-amber-400 text-[#0C0D10] flex items-center justify-center transition-colors shrink-0"
              >
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </button>
              <button
                type="button"
                disabled
                aria-label="Следующий трек"
                className="w-10 h-10 rounded-xl bg-white/[0.04] text-[#6B6E7A] flex items-center justify-center opacity-50"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0C0D10] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Найти или добавить трек
              </button>
              <button
                type="button"
                onClick={onOpenQrModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-[#F4F3EF] font-medium text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <QrCode className="w-4 h-4" />
                QR на экран
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] overflow-hidden relative">
      <div className="p-5 sm:p-6 md:p-7 space-y-5">
        {/* Track Identity Header with Animated EQ */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="relative shrink-0">
            <TrackCover
              src={track.thumbnailUrl}
              alt={track.title}
              className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl border border-white/10 shadow-lg shadow-black/40"
            />
            {isPlaying ? (
              <div
                aria-hidden="true"
                className="absolute bottom-2 right-2 px-2 py-1.5 rounded-lg bg-[#0C0D10]/85 backdrop-blur-sm flex items-end gap-[3px] h-7"
              >
                <span className="eq-bar w-[3px] h-3.5 rounded-full bg-amber-400" style={{ animationDelay: '0ms' }} />
                <span className="eq-bar w-[3px] h-4 rounded-full bg-amber-400" style={{ animationDelay: '180ms' }} />
                <span className="eq-bar w-[3px] h-3 rounded-full bg-amber-400" style={{ animationDelay: '340ms' }} />
                <span className="eq-bar w-[3px] h-4 rounded-full bg-amber-400" style={{ animationDelay: '120ms' }} />
              </div>
            ) : null}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9B9EA8]">
              <span className="text-amber-400 font-medium">
                {isPlaying ? 'Играет полностью' : isBuffering ? 'Загрузка трека...' : 'На паузе'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{track.providerLabel}</span>
              {hasNativeControls ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400/90">Автопереход очереди</span>
                </>
              ) : null}
            </div>

            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F4F3EF] leading-snug line-clamp-2">
              {track.title}
            </h2>

            <p className="text-sm text-[#B4B7C0] truncate">{track.artist}</p>

            {track.note ? (
              <p className="text-xs text-amber-200/80 pt-0.5 line-clamp-2">
                Комментарий: «{track.note}»
              </p>
            ) : null}
          </div>

          {/* Contextual In-Player View Toggle */}
          <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setKaraokeOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                karaokeOpen
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#D6D8DF]'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              {karaokeOpen ? 'Караоке вкл.' : 'Караоке'}
            </button>

            {engineMode === 'youtube' ? (
              <button
                type="button"
                onClick={() => setShowVideo((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-[#D6D8DF] transition-colors whitespace-nowrap shrink-0"
              >
                {showVideo ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showVideo ? 'Скрыть клип' : 'Клип'}
              </button>
            ) : null}

            {hasWidgetSwitch ? (
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0C0D10] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setPreferWidget(false)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    !preferWidget ? 'bg-[#1F222A] text-[#F4F3EF]' : 'text-[#8D909B] hover:text-[#F4F3EF]'
                  }`}
                >
                  Плеер
                </button>
                <button
                  type="button"
                  onClick={() => setPreferWidget(true)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    preferWidget ? 'bg-[#1F222A] text-[#F4F3EF]' : 'text-[#8D909B] hover:text-[#F4F3EF]'
                  }`}
                >
                  Виджет
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {/* Autoplay unlock notice (only once before host interacts) */}
        {autoplayBlocked && hasNativeControls ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm">
            <span className="text-amber-100">
              Нажмите «Включить звук» один раз — дальше все треки из очереди будут запускаться сами.
            </span>
            <button
              type="button"
              onClick={handleTogglePlay}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0C0D10] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
            >
              Включить звук
            </button>
          </div>
        ) : null}

        {searchingBackup ? (
          <div className="flex items-center gap-2 text-xs text-amber-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Подбираем доступную полную версию трека...
          </div>
        ) : null}

        {/* Offscreen full-size (320x180) or visible YouTube full-track mount — never 1px x 1px */}
        {engineMode === 'youtube' && activeVideoId ? (
          <div
            className={
              showVideo
                ? 'w-full aspect-video rounded-xl overflow-hidden bg-black border border-white/10'
                : 'fixed -left-[9999px] top-0 w-[320px] h-[180px] pointer-events-none'
            }
          >
            <div ref={ytMountRef} className="w-full h-full" />
          </div>
        ) : null}

        {/* Native HTML5 Audio engine (with automatic upgrade if an old 30s preview URL is encountered) */}
        {engineMode === 'audio' && activeAudioUrl && isSafeHttpUrl(activeAudioUrl) ? (
          <audio
            ref={audioRef}
            key={activeAudioUrl}
            src={activeAudioUrl}
            onPlay={() => {
              setIsPlaying(true);
              setIsBuffering(false);
              setAutoplayBlocked(false);
            }}
            onPause={() => setIsPlaying(false)}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => setIsBuffering(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration || 0;
              if (dur > 0 && dur <= 32 && !searchedExtraBackupsRef.current) {
                searchedExtraBackupsRef.current = true;
                e.currentTarget.pause();
                setSearchingBackup(true);
                const q = `${track.artist || ''} ${track.title}`.trim();
                searchTracks(q)
                  .then(({ tracks }) => {
                    const fullIds = tracks.map((t) => t.videoId).filter((id): id is string => Boolean(id));
                    if (fullIds.length > 0) {
                      setVideoCandidateList(fullIds);
                      setVideoCandidateIdx(0);
                    } else {
                      setDuration(dur);
                    }
                  })
                  .catch(() => setDuration(dur))
                  .finally(() => setSearchingBackup(false));
                return;
              }
              setDuration(dur);
            }}
            onEnded={() => handleEngineFinished(track.id)}
            className="hidden"
          />
        ) : null}

        {/* Offscreen SoundCloud Widget controlled by unified deck */}
        {engineMode === 'soundcloud' && track.embedUrl && isSafeHttpUrl(track.embedUrl) ? (
          <iframe
            ref={scIframeRef}
            title={track.title}
            src={track.embedUrl}
            width="320"
            height="166"
            allow="autoplay"
            className="fixed -left-[9999px] top-0 w-[320px] h-[166px] pointer-events-none border-0"
          />
        ) : null}

        {/* Optional service embed player (e.g. RuTube / Yandex widget when toggled) */}
        {engineMode === 'embed' && track.embedUrl && isSafeHttpUrl(track.embedUrl) ? (
          <div className="rounded-xl overflow-hidden border border-white/[0.08] bg-[#0F1014]">
            <iframe
              key={`${track.id}-${track.embedUrl}`}
              title={track.title}
              src={track.embedUrl}
              width="100%"
              height={track.provider === 'vimeo' || track.provider === 'rutube' ? '260' : '152'}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
              className="block w-full border-0"
            />
          </div>
        ) : null}

        {/* In-Player Full-Track Matcher if a bare VK link had no title */}
        {engineMode === 'unresolved' ? (
          <div className="p-4 rounded-xl bg-[#0C0D10] border border-white/[0.08] space-y-3">
            <p className="text-xs text-[#B4B7C0]">
              Сервис {track.providerLabel} скрывает название по этой ссылке. Введите песню — и она сразу включится целиком в этом плеере:
            </p>
            <form onSubmit={handleInlineSearch} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#737682] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={inlineQuery}
                  onChange={(e) => setInlineQuery(e.target.value)}
                  placeholder="Исполнитель и название песни..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#14161B] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-xs text-[#F4F3EF]"
                />
              </div>
              <button
                type="submit"
                disabled={inlineSearching || inlineQuery.trim().length < 2}
                className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0C0D10] font-semibold text-xs whitespace-nowrap"
              >
                {inlineSearching ? 'Поиск...' : 'Найти полную'}
              </button>
            </form>
            {inlineResults.length > 0 ? (
              <ul className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] overflow-hidden">
                {inlineResults.map((res) => (
                  <li
                    key={res.url}
                    className="px-3 py-2 flex items-center justify-between gap-3 bg-[#14161B] hover:bg-[#1B1E26]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TrackCover src={res.thumbnailUrl} alt={res.title} className="w-8 h-8 rounded" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#F4F3EF] truncate">{res.title}</p>
                        <p className="text-[11px] text-[#8D909B] truncate">
                          {res.artist}
                          {res.durationText ? ` · ${res.durationText}` : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (res.videoId) {
                          setVideoCandidateList([
                            res.videoId,
                            ...(res.fallbackVideoIds ?? []),
                          ]);
                          setVideoCandidateIdx(0);
                          setInlineResults([]);
                        } else if (res.audioUrl) {
                          setOverrideAudioUrl(res.audioUrl);
                          setInlineResults([]);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0C0D10] font-semibold text-[11px] whitespace-nowrap shrink-0"
                    >
                      Включить
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {/* Filled Progress Timeline with always-interactive thumb */}
        {hasNativeControls ? (
          <div className="space-y-1.5">
            <div className="relative h-5 flex items-center">
              <div className="w-full h-1.5 rounded-full bg-white/[0.12] overflow-hidden pointer-events-none">
                <div
                  className="h-full bg-amber-500 rounded-full transition-[width] duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 100}
                step={0.5}
                value={Math.min(currentTime, duration || 100)}
                onChange={(e) => handleSeek(Number(e.target.value))}
                aria-label="Перемотка трека"
                className="console-range console-range-overlay absolute inset-0 w-full"
              />
            </div>
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#8D909B]">
              <span>{formatTime(currentTime)}</span>
              <span>
                {duration > 0 ? formatTime(duration) : track.durationText || '—:—'}
              </span>
            </div>
          </div>
        ) : null}

        {/* Active Transport Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handlePrevOrRestart}
              aria-label="Предыдущий трек или сначала"
              title="Сначала / предыдущий трек"
              className="w-10 h-10 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-[#D6D8DF] flex items-center justify-center transition-colors shrink-0"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            {hasNativeControls ? (
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                className="w-12 h-12 rounded-full bg-amber-500 hover:bg-amber-400 text-[#0C0D10] flex items-center justify-center transition-colors shrink-0 shadow-lg shadow-amber-500/15"
              >
                {isBuffering && !isPlaying ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>
            ) : null}

            <button
              type="button"
              onClick={onSkipNext}
              className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
            >
              <SkipForward className="w-4 h-4" />
              {queueLength > 0 ? `Следующий (${queueLength})` : 'Завершить'}
            </button>

            {hasNativeControls ? (
              <button
                type="button"
                onClick={() => setRepeatOne((r) => !r)}
                aria-label={repeatOne ? 'Выключить повтор трека' : 'Повторять текущий трек'}
                title={repeatOne ? 'Повтор включён' : 'Повторять трек'}
                className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                  repeatOne
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.07] text-[#8D909B] hover:text-[#F4F3EF]'
                }`}
              >
                <Repeat1 className="w-4 h-4" />
              </button>
            ) : null}
          </div>

          {hasNativeControls ? (
            <div className="flex items-center gap-2.5 w-44">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                className="p-2 rounded-lg text-[#9B9EA8] hover:text-[#F4F3EF] hover:bg-white/[0.06] transition-colors"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <div className="relative flex-1 h-5 flex items-center">
                <div className="w-full h-1.5 rounded-full bg-white/[0.12] overflow-hidden pointer-events-none">
                  <div
                    className="h-full bg-amber-500 rounded-full"
                    style={{ width: `${effectiveVolume}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={effectiveVolume}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setVolume(next);
                    if (next > 0 && muted) setMuted(false);
                  }}
                  aria-label="Громкость колонок"
                  className="console-range console-range-overlay absolute inset-0 w-full"
                />
              </div>
              <span className="text-xs font-mono tabular-nums text-[#8D909B] w-8 text-right">
                {effectiveVolume}
              </span>
            </div>
          ) : null}
        </div>

        {/* Synced Karaoke Lyrics Insert */}
        {karaokeOpen ? (
          <KaraokeInsert
            track={track}
            currentTime={currentTime}
            duration={duration}
            isPlaying={isPlaying}
            canSeek={hasNativeControls}
            queueLength={queueLength}
            onSeek={handleSeek}
            onTogglePlay={handleTogglePlay}
            onSkipNext={onSkipNext}
            onSkipPrev={handlePrevOrRestart}
          />
        ) : null}
      </div>
    </section>
  );
}
