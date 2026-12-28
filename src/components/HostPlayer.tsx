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
  Waves,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useGaplessPlayer } from '../hooks/useGaplessPlayer';
import { formatTime, isSafeHttpUrl, searchTracks } from '../lib/api';
import type {
  CrossfadeSettings,
  CustomLyricsPayload,
  PlaybackTelemetry,
  RemotePlaybackCommand,
  ResolvedTrackMeta,
  SkipVoteState,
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
  onUpdateCrossfade?: (patch: Partial<CrossfadeSettings>) => void;
  skipVote?: SkipVoteState;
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
  onUpdateCrossfade,
  skipVote,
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

  // Trigger smooth crossfade-skip when guest vote threshold is reached
  const lastSmoothSkipKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (remoteScreenActive) return;
    if (!track || !skipVote?.triggeredAt || skipVote.trackId !== track.id) return;
    const key = `${track.id}:${skipVote.triggeredAt}`;
    if (lastSmoothSkipKeyRef.current === key) return;
    lastSmoothSkipKeyRef.current = key;
    localPlayer.triggerSmoothSkip();
  }, [remoteScreenActive, track, skipVote?.triggeredAt, skipVote?.trackId, localPlayer]);

  useEffect(() => {
    setInlineResults([]);
    setInlineQuery(track?.title && !track.title.startsWith('Трек') ? track.title : '');
  }, [track?.id, track?.title]);

  useEffect(() => {
    if (
      remoteTelemetry &&
      remoteVolumeDraft !== null &&
      remoteTelemetry.volume === remoteVolumeDraft
    ) {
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
  const progressRatio = safeDuration > 0 ? Math.min(1, safeCurrentTime / safeDuration) : 0;
  const effectiveVolume = muted ? 0 : volume;
  const volumeRatio = Math.max(0, Math.min(1, effectiveVolume / 100));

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
      Boolean(track) &&
      showVideo &&
      localPlayer.engineMode === 'youtube' &&
      localPlayer.activeDeck === 'A';
    const isDeckBVisible =
      Boolean(track) &&
      showVideo &&
      localPlayer.engineMode === 'youtube' &&
      localPlayer.activeDeck === 'B';

    return (
      <>
        <div
          className={
            isDeckAVisible
              ? 'mx-6 mt-6 aspect-video rounded-2xl overflow-hidden bg-black border border-[#F5F5F7]/[0.10]'
              : 'fixed -left-[9999px] top-0 w-[320px] h-[180px] pointer-events-none'
          }
        >
          <div ref={localPlayer.deckAMountRef} className="w-full h-full" />
        </div>
        <div
          className={
            isDeckBVisible
              ? 'mx-6 mt-6 aspect-video rounded-2xl overflow-hidden bg-black border border-[#F5F5F7]/[0.10]'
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

        {localPlayer.engineMode === 'soundcloud' &&
        localPlayer.scDecks.A.src &&
        isSafeHttpUrl(localPlayer.scDecks.A.src) ? (
          <iframe
            key={`sc-a-${localPlayer.scDecks.A.trackId}-${localPlayer.scDecks.A.src}`}
            ref={localPlayer.scDeckAIframeRef}
            title="SoundCloud Deck A"
            src={localPlayer.scDecks.A.src}
            width="320"
            height="166"
            allow="autoplay"
            className="fixed -left-[9999px] top-0 w-[320px] h-[166px] pointer-events-none border-0"
          />
        ) : null}
        {localPlayer.engineMode === 'soundcloud' &&
        localPlayer.scDecks.B.src &&
        isSafeHttpUrl(localPlayer.scDecks.B.src) ? (
          <iframe
            key={`sc-b-${localPlayer.scDecks.B.trackId}-${localPlayer.scDecks.B.src}`}
            ref={localPlayer.scDeckBIframeRef}
            title="SoundCloud Deck B"
            src={localPlayer.scDecks.B.src}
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
    <section className="shrink-0 rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.08] overflow-hidden relative">
      {renderLocalEngineMounts()}
      {!track ? (
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden border border-[#F5F5F7]/[0.08] shrink-0 bg-[#060607]">
              <img
                src={FALLBACK_DECK_ART}
                alt="Плеер"
                width={64}
                height={64}
                className="w-full h-full object-cover opacity-80"
              />
            </div>

            <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled
                  aria-label="Предыдущий трек"
                  className="w-9 h-9 rounded-xl bg-[#1C1C20] text-[#7C7C85] flex items-center justify-center opacity-40"
                >
                  <SkipBack className="w-4 h-4" strokeWidth={1.5} />
                </button>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  onClick={onOpenAddModal}
                  aria-label="Выбрать и включить трек"
                  className="w-11 h-11 rounded-full bg-[#F5F5F7] hover:bg-[#FFFFFF] text-[#0B0B0D] flex items-center justify-center transition-colors duration-150 shrink-0"
                >
                  <Play className="w-4 h-4 fill-current ml-0.5" strokeWidth={1.5} />
                </motion.button>
                <button
                  type="button"
                  disabled
                  aria-label="Следующий трек"
                  className="w-9 h-9 rounded-xl bg-[#1C1C20] text-[#7C7C85] flex items-center justify-center opacity-40"
                >
                  <SkipForward className="w-4 h-4" strokeWidth={1.5} />
                </button>
                <span className="text-xs text-[#7C7C85] pl-1 whitespace-nowrap">
                  {remoteScreenActive ? 'На Экране' : 'Нет трека'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenAddModal}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] active:scale-[0.98] text-[#0B0B0D] font-medium text-xs transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Найти или добавить трек
                </button>
                <button
                  type="button"
                  onClick={onOpenQrModal}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.10] shadow-[inset_0_1px_0_rgba(245,245,247,0.08)] text-[#F5F5F7] font-medium text-xs transition-colors duration-150 whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-3.5 h-3.5 text-[#A6A6AE]" strokeWidth={1.5} />
                  QR на экран
                </button>
              </div>
            </div>
          </div>

          {onUpdateCrossfade ? (
            <div className="pt-3 border-t border-[#F5F5F7]/[0.07] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateCrossfade({ enabled: !crossfade.enabled })}
                  className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    crossfade.enabled
                      ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7] font-semibold'
                      : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.09] text-[#A6A6AE] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Waves className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Кроссфейд {crossfade.enabled ? 'вкл.' : 'выкл.'}
                </button>

                <AnimatePresence initial={false}>
                  {crossfade.enabled ? (
                    <motion.div
                      key="cf-durations-empty"
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -6 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      className="flex flex-wrap items-center gap-1"
                    >
                      {[3, 5, 6, 8, 10].map((sec) => {
                        const active = crossfade.durationSec === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => onUpdateCrossfade({ durationSec: sec })}
                            className={`h-7 px-2.5 rounded-lg border text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#FFFFFF] font-semibold'
                                : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.07] text-[#7C7C85] hover:text-[#F5F5F7]'
                            }`}
                          >
                            {sec}с
                          </button>
                        );
                      })}
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Track Identity Header */}
          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={track.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col sm:flex-row sm:items-center gap-5"
          >
            <div className="relative shrink-0">
              <TrackCover
                src={track.thumbnailUrl}
                alt={track.title}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl border border-[#F5F5F7]/[0.08]"
              />
              {isPlaying ? (
                <div
                  aria-hidden="true"
                  className="absolute bottom-2 right-2 px-2 py-1 rounded-full bg-[#060607]/90 flex items-end gap-1 h-7"
                >
                  <span
                    className="eq-bar w-[3px] h-3.5 rounded-full bg-[#F5F5F7]"
                    style={{ animationDelay: '0ms' }}
                  />
                  <span
                    className="eq-bar w-[3px] h-4 rounded-full bg-[#F5F5F7]"
                    style={{ animationDelay: '180ms' }}
                  />
                  <span
                    className="eq-bar w-[3px] h-3 rounded-full bg-[#F5F5F7]"
                    style={{ animationDelay: '340ms' }}
                  />
                  <span
                    className="eq-bar w-[3px] h-4 rounded-full bg-[#F5F5F7]"
                    style={{ animationDelay: '120ms' }}
                  />
                </div>
              ) : null}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#A6A6AE]">
                {remoteScreenActive ? (
                  <span className="inline-flex items-center gap-1.5 text-[#F5F5F7] font-medium">
                    <Monitor className="w-4 h-4" strokeWidth={1.5} />
                    Играет на Экране
                  </span>
                ) : (
                  <span className="text-[#F5F5F7] font-medium">
                    {isPlaying ? 'Играет полностью' : isBuffering ? 'Загрузка трека' : 'На паузе'}
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span>{track.providerLabel}</span>
                {isCrossfading ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#F5F5F7] font-medium">
                      <Zap className="w-4 h-4" strokeWidth={1.5} />
                      Плавное сведение
                    </span>
                  </>
                ) : isNextPreloaded ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#4CC38A]">
                      <Zap className="w-4 h-4" strokeWidth={1.5} />
                      {crossfade.enabled
                        ? `Готов · сведение ${crossfade.durationSec} с`
                        : 'Готов без паузы'}
                    </span>
                  </>
                ) : null}
                {skipVote && skipVote.required > 0 && skipVote.votes > 0 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#F4B8BC] font-mono tabular-nums">
                      {skipVote.triggeredAt
                        ? 'Пропуск (сведение)'
                        : `Скип ${skipVote.votes}/${skipVote.required}`}
                    </span>
                  </>
                ) : null}
              </div>

              <h2 className="text-xl sm:text-2xl font-medium text-[#F5F5F7] leading-snug line-clamp-2">
                {track.title}
              </h2>

              <p className="text-sm text-[#A6A6AE] truncate">{track.artist}</p>

              {track.note ? (
                <p className="text-xs text-[#F5F5F7] pt-1 line-clamp-2">
                  Комментарий: «{track.note}»
                </p>
              ) : null}
            </div>

            {/* Contextual View Toggles */}
            <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setKaraokeOpen((v) => !v)}
                className={`h-9 inline-flex items-center gap-2 px-3 rounded-xl border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                  karaokeOpen
                    ? 'bg-[#1C1C20] border-[#F5F5F7]/50 text-[#F5F5F7]'
                    : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
                }`}
              >
                <Mic
                  className={`w-4 h-4 ${karaokeOpen ? 'text-[#F5F5F7]' : 'text-[#7C7C85]'}`}
                  strokeWidth={1.5}
                />
                {karaokeOpen ? 'Караоке вкл' : 'Караоке'}
              </button>

              {!remoteScreenActive && localPlayer.engineMode === 'youtube' ? (
                <button
                  type="button"
                  onClick={() => setShowVideo((v) => !v)}
                  className="h-9 inline-flex items-center gap-2 px-3 rounded-xl bg-[#060607] hover:bg-[#1C1C20] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors duration-150 whitespace-nowrap shrink-0"
                >
                  {showVideo ? (
                    <EyeOff className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
                  ) : (
                    <Eye className="w-4 h-4 text-[#7C7C85]" strokeWidth={1.5} />
                  )}
                  {showVideo ? 'Скрыть клип' : 'Клип'}
                </button>
              ) : null}

              {hasWidgetSwitch ? (
                <div className="inline-flex items-center p-1 rounded-xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
                  <button
                    type="button"
                    onClick={() => localPlayer.setPreferWidget(false)}
                    className={`h-7 px-3 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                      !localPlayer.preferWidget
                        ? 'bg-[#1C1C20] text-[#F5F5F7]'
                        : 'text-[#7C7C85] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Плеер
                  </button>
                  <button
                    type="button"
                    onClick={() => localPlayer.setPreferWidget(true)}
                    className={`h-7 px-3 rounded-full text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                      localPlayer.preferWidget
                        ? 'bg-[#1C1C20] text-[#F5F5F7]'
                        : 'text-[#7C7C85] hover:text-[#F5F5F7]'
                    }`}
                  >
                    Виджет
                  </button>
                </div>
              ) : null}
            </div>
          </motion.div>
          </AnimatePresence>

          {/* Autoplay notice */}
          {!remoteScreenActive && localPlayer.autoplayBlocked && hasNativeControls ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#1C1C20] border border-[#F5F5F7]/35 text-sm">
              <span className="text-[#F5F5F7]">
                Нажмите «Включить звук» один раз — дальше треки из очереди будут запускаться сами без паузы
              </span>
              <button
                type="button"
                onClick={handleTogglePlay}
                className="h-9 px-4 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] text-[#0B0B0D] font-medium text-xs transition-colors duration-150 whitespace-nowrap shrink-0"
              >
                Включить звук
              </button>
            </div>
          ) : null}

          {remoteScreenActive && remoteTelemetry?.autoplayBlocked ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#1C1C20] border border-[#F5F5F7]/35 text-xs text-[#F5F5F7]">
              <span>
                Браузер на втором Экране ждёт одного клика по кнопке «Включить звук на экране»
              </span>
            </div>
          ) : null}

          {!remoteScreenActive && localPlayer.searchingBackup ? (
            <div className="flex items-center gap-2 text-xs text-[#F5F5F7]">
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              Подбираем доступную полную версию трека
            </div>
          ) : null}

          {!remoteScreenActive &&
          localPlayer.engineMode === 'embed' &&
          track.embedUrl &&
          isSafeHttpUrl(track.embedUrl) ? (
            <div className="rounded-2xl overflow-hidden border border-[#F5F5F7]/[0.08] bg-[#060607]">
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
            <div className="p-4 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08] space-y-3">
              <p className="text-xs text-[#A6A6AE]">
                Сервис {track.providerLabel} скрывает название по этой ссылке. Введите песню — и она сразу включится целиком
              </p>
              <form onSubmit={handleInlineSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search
                    className="w-4 h-4 text-[#7C7C85] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.5}
                  />
                  <input
                    type="text"
                    value={inlineQuery}
                    onChange={(e) => setInlineQuery(e.target.value)}
                    placeholder="Исполнитель и название"
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#131316] border border-[#F5F5F7]/[0.10] focus:border-[#F5F5F7]/70 text-xs text-[#F5F5F7] placeholder:text-[#7C7C85]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={inlineSearching || inlineQuery.trim().length < 2}
                  className="h-9 px-4 rounded-xl bg-[#F5F5F7] hover:bg-[#FFFFFF] disabled:opacity-40 text-[#0B0B0D] font-medium text-xs whitespace-nowrap transition-colors duration-150"
                >
                  {inlineSearching ? 'Поиск' : 'Найти полную'}
                </button>
              </form>
              {inlineResults.length > 0 ? (
                <ul className="divide-y divide-[#F5F5F7]/[0.06] rounded-xl border border-[#F5F5F7]/[0.08] overflow-hidden">
                  {inlineResults.map((res) => (
                    <li
                      key={res.url}
                      className="px-3 py-2 flex items-center justify-between gap-3 bg-[#131316] hover:bg-[#1C1C20] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <TrackCover
                          src={res.thumbnailUrl}
                          alt={res.title}
                          className="w-8 h-8 rounded-full"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#F5F5F7] truncate">{res.title}</p>
                          <p className="text-xs text-[#7C7C85] truncate">
                            {res.artist} · {res.providerLabel}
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
                        className="h-8 px-3 rounded-full bg-[#F5F5F7] hover:bg-[#FFFFFF] text-[#0B0B0D] font-medium text-xs whitespace-nowrap shrink-0 transition-colors"
                      >
                        Включить
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {/* Progress Timeline (compositor-only transform: scaleX) */}
          {hasNativeControls ? (
            <div className="space-y-2">
              <div className="relative h-5 flex items-center">
                <div className="w-full h-1 rounded-full bg-[#F5F5F7]/[0.12] overflow-hidden pointer-events-none">
                  <div
                    className="h-full w-full bg-[#F5F5F7] rounded-full origin-left transition-transform duration-150"
                    style={{ transform: `scaleX(${progressRatio})` }}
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
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#7C7C85]">
                <span>{formatTime(safeCurrentTime)}</span>
                <span>
                  {safeDuration > 0 ? formatTime(safeDuration) : track.durationText || '—:—'}
                </span>
              </div>
            </div>
          ) : null}

          {/* Active Transport & Volume Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#F5F5F7]/[0.08]">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handlePrevOrRestart}
                aria-label="Предыдущий трек или сначала"
                title="Сначала / предыдущий трек"
                className="w-10 h-10 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] active:scale-[0.97] border border-[#F5F5F7]/[0.08] shadow-[inset_0_1px_0_rgba(245,245,247,0.10)] text-[#F5F5F7] flex items-center justify-center transition-[background-color,transform] duration-150 shrink-0"
              >
                <SkipBack className="w-4 h-4" strokeWidth={1.5} />
              </button>

              {hasNativeControls ? (
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                  className="w-12 h-12 rounded-full bg-[#F5F5F7] hover:bg-[#FFFFFF] active:scale-[0.97] text-[#0B0B0D] flex items-center justify-center transition-[background-color,transform] duration-150 shrink-0"
                >
                  {isBuffering && !isPlaying ? (
                    <Loader2 className="w-5 h-5 animate-spin" strokeWidth={1.5} />
                  ) : isPlaying ? (
                    <Pause className="w-5 h-5 fill-current" strokeWidth={1.5} />
                  ) : (
                    <Play className="w-5 h-5 fill-current ml-0.5" strokeWidth={1.5} />
                  )}
                </button>
              ) : null}

              <button
                type="button"
                onClick={onSkipNext}
                className="h-10 inline-flex items-center gap-2 px-4 rounded-xl bg-[#1C1C20] hover:bg-[#26262C] active:scale-[0.98] border border-[#F5F5F7]/[0.08] shadow-[inset_0_1px_0_rgba(245,245,247,0.10)] text-xs font-medium text-[#F5F5F7] transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 tabular-nums"
              >
                <SkipForward className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
                {queueLength > 0 ? `Следующий (${queueLength})` : 'Завершить'}
              </button>

              {hasNativeControls ? (
                <button
                  type="button"
                  onClick={handleToggleRepeat}
                  aria-label={repeatOne ? 'Выключить повтор трека' : 'Повторять текущий трек'}
                  title={repeatOne ? 'Повтор включён' : 'Повторять трек'}
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors duration-150 shrink-0 ${
                    repeatOne
                      ? 'bg-[#1C1C20] border-[#F5F5F7]/55 text-[#F5F5F7]'
                      : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#7C7C85] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Repeat1 className="w-4 h-4" strokeWidth={1.5} />
                </button>
              ) : null}
            </div>

            {hasNativeControls ? (
              <div className="flex items-center gap-3 w-48">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                  className="w-9 h-9 rounded-xl text-[#7C7C85] hover:text-[#F5F5F7] hover:bg-[#1C1C20] flex items-center justify-center transition-colors duration-150 shrink-0"
                >
                  {muted || effectiveVolume === 0 ? (
                    <VolumeX className="w-4 h-4" strokeWidth={1.5} />
                  ) : (
                    <Volume2 className="w-4 h-4" strokeWidth={1.5} />
                  )}
                </button>
                <div className="relative flex-1 h-5 flex items-center">
                  <div className="w-full h-1 rounded-full bg-[#F5F5F7]/[0.12] overflow-hidden pointer-events-none">
                    <div
                      className="h-full w-full bg-[#F5F5F7] rounded-full origin-left"
                      style={{ transform: `scaleX(${volumeRatio})` }}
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
                <span className="text-xs font-mono tabular-nums text-[#7C7C85] w-8 text-right">
                  {effectiveVolume}
                </span>
              </div>
            ) : null}
          </div>

          {/* Inline Crossfade Control */}
          {onUpdateCrossfade ? (
            <div className="pt-3 border-t border-[#F5F5F7]/[0.06] flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onUpdateCrossfade({ enabled: !crossfade.enabled })}
                className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  crossfade.enabled
                    ? 'bg-[#F5F5F7] text-[#0B0B0D] border-[#F5F5F7] font-semibold'
                    : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.09] text-[#A6A6AE] hover:text-[#F5F5F7]'
                }`}
              >
                <Waves className="w-3.5 h-3.5" strokeWidth={1.5} />
                Кроссфейд {crossfade.enabled ? 'вкл.' : 'выкл.'}
              </button>

              {crossfade.enabled
                ? [3, 5, 6, 8, 10].map((sec) => {
                    const active = crossfade.durationSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onUpdateCrossfade({ durationSec: sec })}
                        className={`h-7 px-2.5 rounded-lg border text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#1C1C20] border-[#F5F5F7]/45 text-[#FFFFFF] font-semibold'
                            : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.07] text-[#7C7C85] hover:text-[#F5F5F7]'
                        }`}
                      >
                        {sec}с
                      </button>
                    );
                  })
                : null}
            </div>
          ) : null}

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
