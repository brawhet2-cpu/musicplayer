import {
  Eye,
  EyeOff,
  Loader2,
  Mic,
  Monitor,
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
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useGaplessPlayer } from '../hooks/useGaplessPlayer';
import { formatTime, isSafeHttpUrl, searchTracks } from '../lib/api';
import type {
  CrossfadeSettings,
  CustomLyricsPayload,
  PlaybackTelemetry,
  RemotePlaybackCommand,
  ResolvedTrackMeta,
  TrackItem,
} from '../shared/types';
import { KaraokeInsert } from './KaraokeInsert';
import { FALLBACK_DECK_ART, TrackCover } from './TrackCover';

interface HostPlayerProps {
  track: TrackItem | null;
  nextTrack: TrackItem | null;
  queueLength: number;
  hasPreviousTrack: boolean;
  /** When true, an external Screen device owns audio playback and HostPlayer acts as a live remote controller */
  remoteScreenActive: boolean;
  remoteTelemetry: PlaybackTelemetry | null;
  crossfade: CrossfadeSettings;
  customLyrics: CustomLyricsPayload | null;
  lyricsOffsetSec: number;
  onLyricsOffsetChange: (offsetSec: number) => void;
  onSendRemoteCommand: (cmd: RemotePlaybackCommand) => void;
  onTrackEnded: (trackId: string) => void;
  onSkipNext: () => void;
  onSkipPrev: () => void;
  onOpenAddModal: () => void;
  onOpenQrModal: () => void;
}

export function HostPlayer({
  track,
  nextTrack,
  queueLength,
  hasPreviousTrack,
  remoteScreenActive,
  remoteTelemetry,
  crossfade,
  customLyrics,
  lyricsOffsetSec,
  onLyricsOffsetChange,
  onSendRemoteCommand,
  onTrackEnded,
  onSkipNext,
  onSkipPrev,
  onOpenAddModal,
  onOpenQrModal,
}: HostPlayerProps) {
  const [showVideo, setShowVideo] = useState(false);
  const [karaokeOpen, setKaraokeOpen] = useState(true);
  const [remoteRepeatOne, setRemoteRepeatOne] = useState(false);

  // Optimistic local slider state when controlling external Screen remotely
  const [remoteVolumeDraft, setRemoteVolumeDraft] = useState<number | null>(null);

  const [inlineQuery, setInlineQuery] = useState('');
  const [inlineResults, setInlineResults] = useState<ResolvedTrackMeta[]>([]);
  const [inlineSearching, setInlineSearching] = useState(false);

  const localPlayer = useGaplessPlayer({
    track,
    nextTrack,
    enabled: !remoteScreenActive,
    crossfade,
    onTrackEnded,
  });

  useEffect(() => {
    setInlineResults([]);
    setInlineQuery(track?.title && !track.title.startsWith('Трек') ? track.title : '');
  }, [track?.id, track?.title]);

  useEffect(() => {
    if (remoteTelemetry && remoteVolumeDraft !== null && remoteTelemetry.volume === remoteVolumeDraft) {
      setRemoteVolumeDraft(null);
    }
  }, [remoteTelemetry, remoteVolumeDraft]);

  // Unified display state (Remote Screen Telemetry OR Local Gapless Player)
  const isPlaying = remoteScreenActive
    ? Boolean(remoteTelemetry?.isPlaying)
    : localPlayer.isPlaying;
  const isBuffering = remoteScreenActive
    ? Boolean(remoteTelemetry?.isBuffering)
    : localPlayer.isBuffering;
  const currentTime = remoteScreenActive
    ? remoteTelemetry?.trackId === track?.id
      ? remoteTelemetry?.currentTime ?? 0
      : 0
    : localPlayer.currentTime;
  const duration = remoteScreenActive
    ? remoteTelemetry?.trackId === track?.id
      ? remoteTelemetry?.duration ?? 0
      : 0
    : localPlayer.duration;
  const volume = remoteScreenActive
    ? remoteVolumeDraft ?? remoteTelemetry?.volume ?? 85
    : localPlayer.volume;
  const muted = remoteScreenActive ? Boolean(remoteTelemetry?.muted) : localPlayer.muted;
  const repeatOne = remoteScreenActive ? remoteRepeatOne : localPlayer.repeatOne;
  const preloadedTrackId = remoteScreenActive
    ? remoteTelemetry?.preloadedTrackId ?? null
    : localPlayer.preloadedTrackId;
  const isCrossfading = remoteScreenActive
    ? Boolean(remoteTelemetry?.isCrossfading)
    : localPlayer.isCrossfading;

  const hasNativeControls = remoteScreenActive ? Boolean(track) : localPlayer.hasNativeControls;
  const isNextPreloaded = Boolean(nextTrack && preloadedTrackId === nextTrack.id);

  const handleTogglePlay = () => {
    if (!track) return;
    if (remoteScreenActive) {
      onSendRemoteCommand({ action: 'togglePlay' });
    } else {
      localPlayer.togglePlay();
    }
  };

  const handleSeek = (nextSec: number) => {
    if (remoteScreenActive) {
      onSendRemoteCommand({ action: 'seek', seconds: nextSec });
    } else {
      localPlayer.seek(nextSec);
    }
  };

  const handleVolumeChange = (nextVol: number) => {
    if (remoteScreenActive) {
      setRemoteVolumeDraft(nextVol);
      onSendRemoteCommand({ action: 'setVolume', volume: nextVol });
    } else {
      localPlayer.setVolume(nextVol);
      if (nextVol > 0 && localPlayer.muted) localPlayer.setMuted(false);
    }
  };

  const handleToggleMute = () => {
    if (remoteScreenActive) {
      onSendRemoteCommand({ action: 'setMuted', muted: !muted });
    } else {
      localPlayer.setMuted((m) => !m);
    }
  };

  const handleToggleRepeat = () => {
    if (remoteScreenActive) {
      const next = !remoteRepeatOne;
      setRemoteRepeatOne(next);
      onSendRemoteCommand({ action: 'setRepeatOne', repeatOne: next });
    } else {
      localPlayer.setRepeatOne((r) => !r);
    }
  };

  const handlePrevOrRestart = () => {
    if (!track) return;
    if (currentTime > 3 && hasNativeControls) {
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
      if (hasNativeControls) {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, hasNativeControls, remoteScreenActive, isPlaying]);

  const handleInlineSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = inlineQuery.trim();
    if (q.length < 2) return;
    setInlineSearching(true);
    try {
      const { tracks } = await searchTracks(q, 'youtube');
      setInlineResults(tracks.slice(0, 4));
    } catch {
      setInlineResults([]);
    } finally {
      setInlineSearching(false);
    }
  };

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeCurrentTime =
    safeDuration > 0
      ? Math.min(Math.max(0, Number.isFinite(currentTime) ? currentTime : 0), safeDuration)
      : Math.max(0, Number.isFinite(currentTime) ? currentTime : 0);
  const progressPct = safeDuration > 0 ? Math.min(100, (safeCurrentTime / safeDuration) * 100) : 0;
  const effectiveVolume = muted ? 0 : volume;

  const hasWidgetSwitch = Boolean(
    !remoteScreenActive &&
      track &&
      localPlayer.activeVideoId &&
      track.embedUrl &&
      track.provider !== 'youtube' &&
      track.provider !== 'search'
  );

  // Persistent A/B YouTube decks mounted at a single stable tree position
  // so track transitions (null <-> Track) never detach live YouTube iframes.
  const renderLocalEngineMounts = () => {
    if (remoteScreenActive) return null;
    const isDeckAVisible =
      Boolean(track) && showVideo && localPlayer.engineMode === 'youtube' && localPlayer.activeDeck === 'A';
    const isDeckBVisible =
      Boolean(track) && showVideo && localPlayer.engineMode === 'youtube' && localPlayer.activeDeck === 'B';

    return (
      <>
        <div
          className={
            isDeckAVisible
              ? 'mx-5 sm:mx-6 md:mx-7 mt-5 aspect-video rounded-xl overflow-hidden bg-black border border-white/10'
              : 'fixed -left-[9999px] top-0 w-[320px] h-[180px] pointer-events-none'
          }
        >
          <div ref={localPlayer.deckAMountRef} className="w-full h-full" />
        </div>
        <div
          className={
            isDeckBVisible
              ? 'mx-5 sm:mx-6 md:mx-7 mt-5 aspect-video rounded-xl overflow-hidden bg-black border border-white/10'
              : 'fixed -left-[9999px] top-0 w-[320px] h-[180px] pointer-events-none'
          }
        >
          <div ref={localPlayer.deckBMountRef} className="w-full h-full" />
        </div>

        {/* Direct HTML5 Audio + Next Track Preloader */}
        {localPlayer.engineMode === 'audio' &&
        localPlayer.activeAudioUrl &&
        isSafeHttpUrl(localPlayer.activeAudioUrl) ? (
          <audio
            ref={localPlayer.audioRef}
            key={localPlayer.activeAudioUrl}
            src={localPlayer.activeAudioUrl}
            onPlay={() => {
              localPlayer.setIsPlaying(true);
              localPlayer.setIsBuffering(false);
              localPlayer.setAutoplayBlocked(false);
            }}
            onPause={() => localPlayer.setIsPlaying(false)}
            onWaiting={() => localPlayer.setIsBuffering(true)}
            onPlaying={() => localPlayer.setIsBuffering(false)}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              if (Number.isFinite(t) && t >= 0) {
                localPlayer.setCurrentTime(t);
              }
            }}
            onLoadedMetadata={localPlayer.handleAudioMetadata}
            onDurationChange={localPlayer.handleAudioMetadata}
            onEnded={() => track && localPlayer.handleEngineFinished(track.id)}
            className="hidden"
          />
        ) : null}

        {nextTrack?.audioUrl && isSafeHttpUrl(nextTrack.audioUrl) ? (
          <audio
            ref={localPlayer.audioPreloadRef}
            key={`preload-${nextTrack.id}`}
            src={nextTrack.audioUrl}
            preload="auto"
            muted
            onCanPlayThrough={() => localPlayer.setPreloadedTrackId(nextTrack.id)}
            className="hidden"
          />
        ) : null}

        {localPlayer.engineMode === 'soundcloud' && track?.embedUrl && isSafeHttpUrl(track.embedUrl) ? (
          <iframe
            ref={localPlayer.scIframeRef}
            title={track.title}
            src={track.embedUrl}
            width="320"
            height="166"
            allow="autoplay"
            className="fixed -left-[9999px] top-0 w-[320px] h-[166px] pointer-events-none border-0"
          />
        ) : null}
      </>
    );
  };

  return (
    <section className="rounded-2xl bg-[#111822] border border-white/[0.08] overflow-hidden relative">
      {renderLocalEngineMounts()}
      {!track ? (
        <div className="p-5 sm:p-6 md:p-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden border border-white/10 shrink-0 bg-[#090E14]">
              <img
                src={FALLBACK_DECK_ART}
                alt="Плеер модератора"
                className="w-full h-full object-cover opacity-85"
              />
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-medium text-teal-400">
                {remoteScreenActive
                  ? 'Экран подключён · звук пойдёт на второй экран'
                  : 'Плеер готов · предзагрузка следующего трека включена'}
              </p>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-50">
                Включите первый трек или покажите QR гостям
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed max-w-lg">
                Следующая песня из очереди загружается заранее в фоне — переключение происходит мгновенно без паузы.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/[0.07]">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled
                aria-label="Предыдущий трек"
                className="w-10 h-10 rounded-xl bg-white/[0.04] text-slate-600 flex items-center justify-center opacity-50"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenAddModal}
                aria-label="Выбрать и включить трек"
                className="w-12 h-12 rounded-full bg-teal-400 hover:bg-teal-300 text-[#061314] flex items-center justify-center transition-colors shrink-0"
              >
                <Play className="w-5 h-5 fill-current ml-0.5" />
              </button>
              <button
                type="button"
                disabled
                aria-label="Следующий трек"
                className="w-10 h-10 rounded-xl bg-white/[0.04] text-slate-600 flex items-center justify-center opacity-50"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-[#061314] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Найти или добавить трек
              </button>
              <button
                type="button"
                onClick={onOpenQrModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-slate-100 font-medium text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <QrCode className="w-4 h-4" />
                QR на экран
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-5 sm:p-6 md:p-7 space-y-5">
        {/* Track Identity Header */}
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
                className="absolute bottom-2 right-2 px-2 py-1.5 rounded-lg bg-[#090E14]/85 backdrop-blur-sm flex items-end gap-[3px] h-7"
              >
                <span className="eq-bar w-[3px] h-3.5 rounded-full bg-teal-400" style={{ animationDelay: '0ms' }} />
                <span className="eq-bar w-[3px] h-4 rounded-full bg-teal-400" style={{ animationDelay: '180ms' }} />
                <span className="eq-bar w-[3px] h-3 rounded-full bg-teal-400" style={{ animationDelay: '340ms' }} />
                <span className="eq-bar w-[3px] h-4 rounded-full bg-teal-400" style={{ animationDelay: '120ms' }} />
              </div>
            ) : null}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              {remoteScreenActive ? (
                <span className="inline-flex items-center gap-1.5 text-sky-300 font-medium">
                  <Monitor className="w-3.5 h-3.5" />
                  Играет на Экране
                </span>
              ) : (
                <span className="text-teal-400 font-medium">
                  {isPlaying ? 'Играет полностью' : isBuffering ? 'Загрузка трека...' : 'На паузе'}
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span>{track.providerLabel}</span>
              {isCrossfading ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-teal-300 font-medium">
                    <Zap className="w-3 h-3" />
                    Плавное сведение...
                  </span>
                </>
              ) : isNextPreloaded ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-400/95">
                    <Zap className="w-3 h-3" />
                    {crossfade.enabled
                      ? `Готов · сведение ${crossfade.durationSec}с`
                      : 'Готов без паузы'}
                  </span>
                </>
              ) : null}
            </div>

            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-50 leading-snug line-clamp-2">
              {track.title}
            </h2>

            <p className="text-sm text-slate-300 truncate">{track.artist}</p>

            {track.note ? (
              <p className="text-xs text-teal-200/80 pt-0.5 line-clamp-2">
                Комментарий: «{track.note}»
              </p>
            ) : null}
          </div>

          {/* Contextual View Toggles */}
          <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setKaraokeOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                karaokeOpen
                  ? 'bg-teal-500/15 border-teal-400/40 text-teal-300'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-slate-200'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              {karaokeOpen ? 'Караоке вкл.' : 'Караоке'}
            </button>

            {!remoteScreenActive && localPlayer.engineMode === 'youtube' ? (
              <button
                type="button"
                onClick={() => setShowVideo((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                {showVideo ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showVideo ? 'Скрыть клип' : 'Клип'}
              </button>
            ) : null}

            {hasWidgetSwitch ? (
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#090E14] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => localPlayer.setPreferWidget(false)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    !localPlayer.preferWidget
                      ? 'bg-[#172130] text-slate-100'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Плеер
                </button>
                <button
                  type="button"
                  onClick={() => localPlayer.setPreferWidget(true)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    localPlayer.preferWidget
                      ? 'bg-[#172130] text-slate-100'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Виджет
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {/* Autoplay notice */}
        {!remoteScreenActive && localPlayer.autoplayBlocked && hasNativeControls ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-teal-500/10 border border-teal-400/30 text-sm">
            <span className="text-teal-100">
              Нажмите «Включить звук» один раз — дальше все треки из очереди будут запускаться сами без паузы.
            </span>
            <button
              type="button"
              onClick={handleTogglePlay}
              className="px-3.5 py-1.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#061314] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
            >
              Включить звук
            </button>
          </div>
        ) : null}

        {remoteScreenActive && remoteTelemetry?.autoplayBlocked ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-sky-500/10 border border-sky-400/30 text-xs text-sky-100">
            <span>
              Браузер на втором Экране ждёт одного клика по кнопке «Включить звук на экране».
            </span>
          </div>
        ) : null}

        {!remoteScreenActive && localPlayer.searchingBackup ? (
          <div className="flex items-center gap-2 text-xs text-teal-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Подбираем доступную полную версию трека...
          </div>
        ) : null}

        {!remoteScreenActive &&
        localPlayer.engineMode === 'embed' &&
        track.embedUrl &&
        isSafeHttpUrl(track.embedUrl) ? (
          <div className="rounded-xl overflow-hidden border border-white/[0.08] bg-[#090E14]">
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

        {!remoteScreenActive && localPlayer.engineMode === 'unresolved' ? (
          <div className="p-4 rounded-xl bg-[#090E14] border border-white/[0.08] space-y-3">
            <p className="text-xs text-slate-300">
              Сервис {track.providerLabel} скрывает название по этой ссылке. Введите песню — и она сразу включится целиком:
            </p>
            <form onSubmit={handleInlineSearch} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={inlineQuery}
                  onChange={(e) => setInlineQuery(e.target.value)}
                  placeholder="Исполнитель и название песни..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#111822] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-xs text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={inlineSearching || inlineQuery.trim().length < 2}
                className="px-3.5 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 disabled:opacity-40 text-[#061314] font-semibold text-xs whitespace-nowrap"
              >
                {inlineSearching ? 'Поиск...' : 'Найти полную'}
              </button>
            </form>
            {inlineResults.length > 0 ? (
              <ul className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] overflow-hidden">
                {inlineResults.map((res) => (
                  <li
                    key={res.url}
                    className="px-3 py-2 flex items-center justify-between gap-3 bg-[#111822] hover:bg-[#172130]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TrackCover src={res.thumbnailUrl} alt={res.title} className="w-8 h-8 rounded" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-100 truncate">{res.title}</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {res.artist}
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              res.providerLabel === 'YouTube Music'
                                ? 'text-teal-300/90'
                                : 'text-slate-300'
                            }
                          >
                            {res.providerLabel}
                          </span>
                          {res.durationText ? ` · ${res.durationText}` : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        localPlayer.selectManualTrackStream(
                          res.videoId,
                          res.fallbackVideoIds,
                          res.audioUrl
                        );
                        setInlineResults([]);
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-teal-400 hover:bg-teal-300 text-[#061314] font-semibold text-[11px] whitespace-nowrap shrink-0"
                    >
                      Включить
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {/* Progress Timeline */}
        {hasNativeControls ? (
          <div className="space-y-1.5">
            <div className="relative h-5 flex items-center">
              <div className="w-full h-1.5 rounded-full bg-white/[0.12] overflow-hidden pointer-events-none">
                <div
                  className="h-full bg-teal-400 rounded-full transition-[width] duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={safeDuration > 0 ? safeDuration : 100}
                step={0.5}
                value={safeDuration > 0 ? safeCurrentTime : 0}
                onChange={(e) => handleSeek(Number(e.target.value))}
                aria-label="Перемотка трека"
                className="console-range console-range-overlay absolute inset-0 w-full"
              />
            </div>
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-400">
              <span>{formatTime(safeCurrentTime)}</span>
              <span>
                {safeDuration > 0 ? formatTime(safeDuration) : track.durationText || '—:—'}
              </span>
            </div>
          </div>
        ) : null}

        {/* Active Transport & Volume Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handlePrevOrRestart}
              aria-label="Предыдущий трек или сначала"
              title="Сначала / предыдущий трек"
              className="w-10 h-10 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-slate-200 flex items-center justify-center transition-colors shrink-0"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            {hasNativeControls ? (
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                className="w-12 h-12 rounded-full bg-teal-400 hover:bg-teal-300 text-[#061314] flex items-center justify-center transition-colors shrink-0 shadow-lg shadow-teal-500/15"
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
              className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <SkipForward className="w-4 h-4" />
              {queueLength > 0 ? `Следующий (${queueLength})` : 'Завершить'}
            </button>

            {hasNativeControls ? (
              <button
                type="button"
                onClick={handleToggleRepeat}
                aria-label={repeatOne ? 'Выключить повтор трека' : 'Повторять текущий трек'}
                title={repeatOne ? 'Повтор включён' : 'Повторять трек'}
                className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                  repeatOne
                    ? 'bg-teal-500/15 border-teal-400/40 text-teal-300'
                    : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.07] text-slate-400 hover:text-slate-100'
                }`}
              >
                <Repeat1 className="w-4 h-4" />
              </button>
            ) : null}
          </div>

          {hasNativeControls ? (
            <div className="flex items-center gap-2.5 w-48">
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors"
              >
                {muted || effectiveVolume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <div className="relative flex-1 h-5 flex items-center">
                <div className="w-full h-1.5 rounded-full bg-white/[0.12] overflow-hidden pointer-events-none">
                  <div
                    className="h-full bg-teal-400 rounded-full"
                    style={{ width: `${effectiveVolume}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={effectiveVolume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  aria-label="Громкость колонок"
                  className="console-range console-range-overlay absolute inset-0 w-full"
                />
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-400 w-8 text-right">
                {effectiveVolume}
              </span>
            </div>
          ) : null}
        </div>

        {/* Synced Karaoke Lyrics Insert */}
        {karaokeOpen ? (
          <KaraokeInsert
            track={track}
            currentTime={safeCurrentTime}
            duration={safeDuration}
            isPlaying={isPlaying}
            canSeek={hasNativeControls}
            queueLength={queueLength}
            customLyrics={customLyrics}
            syncedOffsetSec={lyricsOffsetSec}
            onOffsetChange={onLyricsOffsetChange}
            onSeek={handleSeek}
            onTogglePlay={handleTogglePlay}
            onSkipNext={onSkipNext}
            onSkipPrev={handlePrevOrRestart}
          />
        ) : null}
        </div>
      )}
    </section>
  );
}
