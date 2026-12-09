import {
  ExternalLink,
  Eye,
  EyeOff,
  Pause,
  Play,
  Plus,
  QrCode,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime, isSafeHttpUrl } from '../lib/api';
import type { TrackItem } from '../shared/types';
import { FALLBACK_DECK_ART, TrackCover } from './TrackCover';

// Minimal typings for YouTube IFrame API and SoundCloud Widget API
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
  loadVideoById: (videoId: string) => void;
  destroy: () => void;
}

interface ScWidgetInstance {
  bind: (event: string, listener: (...args: unknown[]) => void) => void;
  unbind: (event: string) => void;
  play: () => void;
  pause: () => void;
  setVolume: (vol: number) => void;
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
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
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

interface HostPlayerProps {
  track: TrackItem | null;
  queueLength: number;
  onTrackEnded: (trackId: string) => void;
  onSkipNext: () => void;
  onOpenAddModal: () => void;
  onOpenQrModal: () => void;
}

export function HostPlayer({
  track,
  queueLength,
  onTrackEnded,
  onSkipNext,
  onOpenAddModal,
  onOpenQrModal,
}: HostPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(85);
  const [muted, setMuted] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [ytError, setYtError] = useState(false);

  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YtPlayerInstance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scIframeRef = useRef<HTMLIFrameElement | null>(null);
  const scWidgetRef = useRef<ScWidgetInstance | null>(null);

  const onEndedRef = useRef(onTrackEnded);
  onEndedRef.current = onTrackEnded;
  const endedTriggeredForRef = useRef<string | null>(null);

  const triggerEndedOnce = useCallback((trackId: string) => {
    if (endedTriggeredForRef.current === trackId) return;
    endedTriggeredForRef.current = trackId;
    onEndedRef.current(trackId);
  }, []);

  // Reset UI playback state whenever active track changes
  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setAutoplayBlocked(false);
    setYtError(false);
    endedTriggeredForRef.current = null;
  }, [track?.id]);

  // 1. YouTube IFrame Player API integration
  useEffect(() => {
    if (!track || track.provider !== 'youtube' || !track.videoId) {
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
    const videoId = track.videoId;

    loadYouTubeApi().then(() => {
      if (cancelled || !ytMountRef.current || !window.YT?.Player) return;

      // Clear previous mount cleanly
      ytMountRef.current.replaceChildren();
      const targetDiv = document.createElement('div');
      targetDiv.className = 'w-full h-full';
      ytMountRef.current.appendChild(targetDiv);

      const player = new window.YT.Player(targetDiv, {
        videoId,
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
              setAutoplayBlocked(false);
              setDuration(e.target.getDuration() || 0);
            } else if (e.data === 2) {
              setIsPlaying(false);
            } else if (e.data === 0) {
              setIsPlaying(false);
              triggerEndedOnce(activeTrackId);
            }
          },
          onError: () => {
            if (!cancelled) {
              setYtError(true);
              setIsPlaying(false);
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
      }, 500);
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
  }, [track?.id, track?.provider, track?.videoId, triggerEndedOnce]);

  // 2. SoundCloud Widget API integration
  useEffect(() => {
    if (!track || track.provider !== 'soundcloud' || !track.embedUrl) {
      scWidgetRef.current = null;
      return;
    }

    let cancelled = false;
    const activeTrackId = track.id;

    loadSoundCloudApi().then(() => {
      if (cancelled || !scIframeRef.current || !window.SC?.Widget) return;
      const widget = window.SC.Widget(scIframeRef.current);
      scWidgetRef.current = widget;

      widget.bind(window.SC.Widget.Events.READY, () => {
        if (cancelled) return;
        widget.setVolume(muted ? 0 : volume);
        widget.play();
      });
      widget.bind(window.SC.Widget.Events.PLAY, () => {
        if (!cancelled) {
          setIsPlaying(true);
          setAutoplayBlocked(false);
        }
      });
      widget.bind(window.SC.Widget.Events.PAUSE, () => {
        if (!cancelled) setIsPlaying(false);
      });
      widget.bind(window.SC.Widget.Events.FINISH, () => {
        if (!cancelled) {
          setIsPlaying(false);
          triggerEndedOnce(activeTrackId);
        }
      });
    });

    return () => {
      cancelled = true;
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
  }, [track?.id, track?.provider, track?.embedUrl, triggerEndedOnce]);

  // 3. Direct HTML5 Audio element autoplay
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !track || track.provider !== 'audio') return;
    audio.volume = muted ? 0 : volume / 100;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setAutoplayBlocked(true);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, track?.provider]);

  // Sync volume & mute across active engines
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

  const handleTogglePlay = () => {
    if (!track) return;
    if (track.provider === 'youtube' && ytPlayerRef.current) {
      if (isPlaying) {
        ytPlayerRef.current.pauseVideo();
      } else {
        ytPlayerRef.current.playVideo();
        setAutoplayBlocked(false);
      }
      return;
    }
    if (track.provider === 'audio' && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
      } else {
        audioRef.current.play().catch(() => setAutoplayBlocked(true));
        setAutoplayBlocked(false);
      }
      return;
    }
    if (track.provider === 'soundcloud' && scWidgetRef.current) {
      if (isPlaying) {
        scWidgetRef.current.pause();
      } else {
        scWidgetRef.current.play();
      }
    }
  };

  const handleSeek = (nextSec: number) => {
    setCurrentTime(nextSec);
    if (track?.provider === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(nextSec, true);
    } else if (track?.provider === 'audio' && audioRef.current) {
      audioRef.current.currentTime = nextSec;
    }
  };

  const supportsTransport =
    track?.provider === 'youtube' || track?.provider === 'audio' || track?.provider === 'soundcloud';
  const supportsSeek = track?.provider === 'youtube' || track?.provider === 'audio';

  // Idle deck state
  if (!track) {
    return (
      <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] overflow-hidden">
        <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
          <div className="md:col-span-5 relative min-h-[220px] bg-[#0F1014]">
            <img
              src={FALLBACK_DECK_ART}
              alt="Проигрыватель ожидает трек"
              className="w-full h-full object-cover opacity-85"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#14161B] via-[#14161B]/25 to-transparent md:bg-gradient-to-r md:from-transparent md:to-[#14161B]" />
          </div>
          <div className="md:col-span-7 p-6 md:p-8 flex flex-col justify-center gap-5">
            <div className="space-y-2">
              <p className="text-xs font-medium text-amber-400/90">Эфир свободен</p>
              <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-[#F4F3EF]">
                Пока ничего не играет
              </h2>
              <p className="text-sm text-[#9B9EA8] leading-relaxed max-w-md">
                Покажите гостям QR-код, чтобы они присылали ссылки с любых музыкальных сервисов, или добавьте первый трек сами.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0C0D10] font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Добавить трек
              </button>
              <button
                type="button"
                onClick={onOpenQrModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-[#F4F3EF] border border-white/[0.08] font-medium text-sm transition-colors whitespace-nowrap shrink-0"
              >
                <QrCode className="w-4 h-4" />
                Крупный QR на экран
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] overflow-hidden">
      <div className="p-5 sm:p-6 md:p-7 space-y-6">
        {/* Track Identity Header */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <TrackCover
            src={track.thumbnailUrl}
            alt={track.title}
            className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl border border-white/10 shadow-lg shadow-black/40"
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9B9EA8]">
              <span className="text-amber-400 font-medium">Сейчас играет</span>
              <span aria-hidden="true">·</span>
              <span>{track.providerLabel}</span>
              <span aria-hidden="true">·</span>
              <span>от {track.submittedBy}</span>
              {track.autoAdvanceSupported ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400/90">Автопереход</span>
                </>
              ) : null}
            </div>

            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F4F3EF] leading-snug line-clamp-2">
              {track.title}
            </h2>

            <p className="text-sm text-[#B4B7C0] truncate">{track.artist}</p>

            {track.note ? (
              <p className="text-xs text-amber-200/80 pt-0.5 line-clamp-2">
                Комментарий гостя: «{track.note}»
              </p>
            ) : null}
          </div>

          {/* Right Utility Actions */}
          <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
            {track.provider === 'youtube' ? (
              <button
                type="button"
                onClick={() => setShowVideo((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-[#D6D8DF] transition-colors whitespace-nowrap shrink-0"
              >
                {showVideo ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showVideo ? 'Скрыть видео' : 'Показать видео'}
              </button>
            ) : null}

            {isSafeHttpUrl(track.url) ? (
              <a
                href={track.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-[#D6D8DF] transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Источник
              </a>
            ) : null}
          </div>
        </div>

        {/* Autoplay blocked banner */}
        {autoplayBlocked ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm">
            <span className="text-amber-100">
              Браузер приостановил автозапуск звука — нажмите Play, чтобы включить колонки.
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

        {/* YouTube error notice */}
        {ytError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm">
            <span className="text-red-200">
              Владелец видео запретил встроенное воспроизведение. Откройте трек в источнике или переключите дальше.
            </span>
            <button
              type="button"
              onClick={onSkipNext}
              className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[#F4F3EF] font-medium text-xs transition-colors whitespace-nowrap shrink-0"
            >
              Следующий трек
            </button>
          </div>
        ) : null}

        {/* Hidden or visible YouTube player container */}
        {track.provider === 'youtube' && track.videoId ? (
          <div
            className={
              showVideo
                ? 'w-full aspect-video rounded-xl overflow-hidden bg-black border border-white/10'
                : 'w-px h-px overflow-hidden opacity-0 pointer-events-none absolute'
            }
          >
            <div ref={ytMountRef} className="w-full h-full" />
          </div>
        ) : null}

        {/* Native Direct Audio element */}
        {track.provider === 'audio' && track.audioUrl && isSafeHttpUrl(track.audioUrl) ? (
          <audio
            ref={audioRef}
            src={track.audioUrl}
            onPlay={() => {
              setIsPlaying(true);
              setAutoplayBlocked(false);
            }}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
            onEnded={() => triggerEndedOnce(track.id)}
            className="hidden"
          />
        ) : null}

        {/* SoundCloud Widget iframe */}
        {track.provider === 'soundcloud' && track.embedUrl && isSafeHttpUrl(track.embedUrl) ? (
          <div className="rounded-xl overflow-hidden border border-white/[0.08] bg-[#0F1014]">
            <iframe
              ref={scIframeRef}
              title={track.title}
              src={track.embedUrl}
              width="100%"
              height="166"
              allow="autoplay"
              className="block w-full border-0"
            />
          </div>
        ) : null}

        {/* Spotify / Yandex / Apple / Vimeo Embeds */}
        {(track.provider === 'spotify' ||
          track.provider === 'yandex' ||
          track.provider === 'apple' ||
          track.provider === 'vimeo') &&
        track.embedUrl &&
        isSafeHttpUrl(track.embedUrl) ? (
          <div className="space-y-2.5">
            <div className="rounded-xl overflow-hidden border border-white/[0.08] bg-[#0F1014]">
              <iframe
                key={track.id}
                title={track.title}
                src={track.embedUrl}
                width="100%"
                height={track.provider === 'vimeo' ? '260' : track.provider === 'apple' ? '175' : '152'}
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                loading="lazy"
                className="block w-full border-0"
              />
            </div>
            <p className="text-xs text-[#8D909B]">
              Плеер {track.providerLabel} не передаёт сигнал окончания трека в браузер — когда композиция закончится, нажмите «Следующий трек».
            </p>
          </div>
        ) : null}

        {/* External non-embeddable link guidance (VK, generic URL) */}
        {(track.provider === 'vk' || track.provider === 'link' || (track.provider === 'yandex' && !track.embedUrl)) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
            <p className="text-xs text-[#B4B7C0]">
              Сервис {track.providerLabel} не разрешает встроенный плеер. Запустите трек по ссылке на этом компьютере, затем переходите к следующему.
            </p>
            {isSafeHttpUrl(track.url) ? (
              <a
                href={track.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0C0D10] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Открыть трек
              </a>
            ) : null}
          </div>
        ) : null}

        {/* Seek Bar (YouTube & Direct Audio) */}
        {supportsSeek ? (
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 100}
              step={1}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => handleSeek(Number(e.target.value))}
              aria-label="Позиция воспроизведения"
              className="console-range w-full"
            />
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#8D909B]">
              <span>{formatTime(currentTime)}</span>
              <span>{duration > 0 ? formatTime(duration) : '—:—'}</span>
            </div>
          </div>
        ) : null}

        {/* Transport Deck Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center gap-3">
            {supportsTransport ? (
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                className="w-11 h-11 rounded-full bg-amber-500 hover:bg-amber-400 text-[#0C0D10] flex items-center justify-center transition-colors shrink-0"
              >
                {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
              </button>
            ) : null}

            <button
              type="button"
              onClick={onSkipNext}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-sm font-medium text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
            >
              <SkipForward className="w-4 h-4" />
              {queueLength > 0 ? `Следующий трек (${queueLength})` : 'Завершить трек'}
            </button>
          </div>

          {supportsTransport ? (
            <div className="flex items-center gap-2.5 w-44">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                className="p-2 rounded-lg text-[#9B9EA8] hover:text-[#F4F3EF] hover:bg-white/[0.06] transition-colors"
              >
                {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setVolume(next);
                  if (next > 0 && muted) setMuted(false);
                }}
                aria-label="Громкость"
                className="console-range flex-1"
              />
              <span className="text-xs font-mono tabular-nums text-[#8D909B] w-8 text-right">
                {muted ? 0 : volume}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
