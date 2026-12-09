import {
  Disc3,
  ListMusic,
  Loader2,
  LogOut,
  Maximize,
  Minimize,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useGaplessPlayer } from '../hooks/useGaplessPlayer';
import { formatTime, isSafeHttpUrl } from '../lib/api';
import type {
  PlaybackTelemetry,
  PublicRoomState,
  RemotePlaybackCommand,
} from '../shared/types';
import { KaraokeInsert } from './KaraokeInsert';
import { QrCodeCanvas } from './QrCodeCanvas';
import { FALLBACK_DECK_ART, TrackCover } from './TrackCover';

interface ScreenViewProps {
  room: PublicRoomState;
  connected: boolean;
  incomingCommand: { seq: number; command: RemotePlaybackCommand } | null;
  onTelemetry: (telemetry: PlaybackTelemetry) => void;
  onTrackEnded: (trackId: string) => void;
  onLeaveScreen: () => void;
}

export function ScreenView({
  room,
  connected,
  incomingCommand,
  onTelemetry,
  onTrackEnded,
  onLeaveScreen,
}: ScreenViewProps) {
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);

  const track = room.nowPlaying;
  const nextTrack = room.queue[0] ?? null;
  const { showLyrics, showQueue, showQr } = room.screenDisplay;
  const purePlayerOnly = !showLyrics && !showQueue && !showQr;

  const player = useGaplessPlayer({
    track,
    nextTrack,
    enabled: true,
    onTrackEnded,
    onTelemetryChange: onTelemetry,
  });

  // Execute Moderator remote commands immediately
  useEffect(() => {
    if (!incomingCommand) return;
    player.applyRemoteCommand(incomingCommand.command);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingCommand?.seq]);

  useEffect(() => {
    const onFsChange = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore fullscreen permission refusal
    }
  };

  const guestJoinUrl = `${window.location.origin}/?join=${encodeURIComponent(room.code)}`;
  const progressPct =
    player.duration > 0 ? Math.min(100, (player.currentTime / player.duration) * 100) : 0;
  const effectiveVolume = player.muted ? 0 : player.volume;

  return (
    <div className="min-h-screen bg-[#070B10] text-slate-100 flex flex-col relative overflow-hidden select-none">
      {/* Lightweight GPU-composited Ambient Backdrop (transform & opacity only — zero lag) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className={`screen-aura absolute -top-28 left-1/4 w-[480px] h-[480px] rounded-full ${
            !player.isPlaying ? 'anim-paused' : ''
          }`}
          style={{
            background:
              'radial-gradient(circle, rgba(20,184,166,0.22) 0%, rgba(14,165,233,0.08) 45%, transparent 72%)',
          }}
        />
        <div
          className={`screen-aura absolute -bottom-32 right-1/5 w-[520px] h-[520px] rounded-full ${
            !player.isPlaying ? 'anim-paused' : ''
          }`}
          style={{
            animationDelay: '-3.5s',
            background:
              'radial-gradient(circle, rgba(16,185,129,0.16) 0%, rgba(20,184,166,0.06) 45%, transparent 72%)',
          }}
        />
      </div>

      {/* Persistent Offscreen A/B YouTube Preload Decks (320x180 — never 1x1px) */}
      <div className="fixed -left-[9999px] top-0 w-[320px] h-[180px] pointer-events-none">
        <div ref={player.deckAMountRef} className="w-full h-full" />
      </div>
      <div className="fixed -left-[9999px] top-0 w-[320px] h-[180px] pointer-events-none">
        <div ref={player.deckBMountRef} className="w-full h-full" />
      </div>

      {/* Direct HTML5 Audio Engine + Next-Track Preloader */}
      {player.engineMode === 'audio' && player.activeAudioUrl && isSafeHttpUrl(player.activeAudioUrl) ? (
        <audio
          ref={player.audioRef}
          key={player.activeAudioUrl}
          src={player.activeAudioUrl}
          onPlay={() => {
            player.setIsPlaying(true);
            player.setIsBuffering(false);
            player.setAutoplayBlocked(false);
          }}
          onPause={() => player.setIsPlaying(false)}
          onWaiting={() => player.setIsBuffering(true)}
          onPlaying={() => player.setIsBuffering(false)}
          onTimeUpdate={(e) => player.setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={player.handleAudioMetadata}
          onEnded={() => track && player.handleEngineFinished(track.id)}
          className="hidden"
        />
      ) : null}

      {nextTrack?.audioUrl && isSafeHttpUrl(nextTrack.audioUrl) ? (
        <audio
          key={`preload-${nextTrack.id}`}
          src={nextTrack.audioUrl}
          preload="auto"
          muted
          onCanPlayThrough={() => player.setPreloadedTrackId(nextTrack.id)}
          className="hidden"
        />
      ) : null}

      {player.engineMode === 'soundcloud' && track?.embedUrl && isSafeHttpUrl(track.embedUrl) ? (
        <iframe
          ref={player.scIframeRef}
          title={track.title}
          src={track.embedUrl}
          width="320"
          height="166"
          allow="autoplay"
          className="fixed -left-[9999px] top-0 w-[320px] h-[166px] pointer-events-none border-0"
        />
      ) : null}

      {/* Minimal Top Screen Header */}
      <header className="relative z-10 h-14 px-5 sm:px-8 border-b border-white/[0.06] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-lg font-extrabold tracking-tight font-[var(--font-display)] text-slate-100 whitespace-nowrap shrink-0">
            Эфир
          </span>
          <span aria-hidden="true" className="text-slate-600">
            /
          </span>
          <span className="text-sm font-medium text-slate-300 truncate">{room.name}</span>
          <span aria-hidden="true" className="hidden sm:inline text-slate-600">
            ·
          </span>
          <span className="hidden sm:inline text-xs text-teal-300 whitespace-nowrap">
            Экран {connected ? 'подключён' : 'переподключается...'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-400 mr-2">
            {player.muted || effectiveVolume === 0 ? (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-teal-400" />
            )}
            <span>{effectiveVolume}%</span>
          </div>

          <button
            type="button"
            onClick={toggleBrowserFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
          >
            {isBrowserFullscreen ? (
              <Minimize className="w-3.5 h-3.5" />
            ) : (
              <Maximize className="w-3.5 h-3.5" />
            )}
            {isBrowserFullscreen ? 'Обычный вид' : 'На весь экран'}
          </button>

          <button
            type="button"
            onClick={onLeaveScreen}
            aria-label="Выйти из режима экрана"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Выйти
          </button>
        </div>
      </header>

      {/* One-time Autoplay Unlock Banner if browser blocks initial sound */}
      {player.autoplayBlocked && track ? (
        <div className="relative z-20 mx-5 sm:mx-8 mt-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-teal-500/15 border border-teal-400/35 text-sm">
          <span className="text-teal-100">
            Нажмите один раз «Включить звук на экране» — дальше все треки и команды модератора пойдут автоматически.
          </span>
          <button
            type="button"
            onClick={player.play}
            className="px-4 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#061314] font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
          >
            Включить звук на экране
          </button>
        </div>
      ) : null}

      {/* Main Adaptive Screen Stage */}
      <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 flex flex-col justify-center min-h-0">
        {purePlayerOnly ? (
          /* PURE ANIMATED PLAYER SHOWCASE MODE (when Moderator turns off Lyrics, Queue, and QR) */
          <section className="flex-1 flex flex-col items-center justify-center text-center max-w-2xl mx-auto w-full space-y-8 py-4">
            <AnimatedCoverStage
              thumbnailUrl={track?.thumbnailUrl ?? null}
              title={track?.title ?? 'Ожидание трека'}
              isPlaying={player.isPlaying}
              size="showcase"
            />

            <div className="space-y-3 w-full">
              <div className="flex items-center justify-center gap-3 text-xs text-slate-400">
                <EqualizerBars playing={player.isPlaying} />
                <span className="text-teal-300 font-medium">
                  {!track
                    ? 'Эфир готов'
                    : player.isPlaying
                      ? 'Сейчас в эфире'
                      : player.isBuffering
                        ? 'Загрузка...'
                        : 'На паузе'}
                </span>
                {track ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{track.providerLabel}</span>
                  </>
                ) : null}
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-50 leading-tight px-2">
                {track ? track.title : 'Ждём первый трек от модератора'}
              </h1>

              <p className="text-base sm:text-xl text-slate-400 font-medium">
                {track ? track.artist : 'Подключите музыку на пульте модератора'}
              </p>
            </div>

            {track ? (
              <div className="w-full max-w-xl space-y-2 pt-2">
                <div className="w-full h-2 rounded-full bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-teal-400 to-emerald-300 rounded-full transition-[width] duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-400">
                  <span>{formatTime(player.currentTime)}</span>
                  <span>
                    {player.duration > 0 ? formatTime(player.duration) : track.durationText || '—:—'}
                  </span>
                </div>
              </div>
            ) : null}
          </section>
        ) : (
          /* MODULAR CINEMA GRID (Player + optional Lyrics + optional Queue + optional QR) */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch flex-1 min-h-0">
            {/* Left / Main Animated Player Column */}
            <section
              className={`${
                showLyrics ? 'lg:col-span-5' : showQueue || showQr ? 'lg:col-span-8' : 'lg:col-span-12'
              } rounded-2xl bg-[#111822]/85 border border-white/[0.08] p-6 sm:p-8 flex flex-col justify-between gap-6`}
            >
              <div className="flex flex-col items-center text-center space-y-6 my-auto">
                <AnimatedCoverStage
                  thumbnailUrl={track?.thumbnailUrl ?? null}
                  title={track?.title ?? 'Эфир'}
                  isPlaying={player.isPlaying}
                  size={showLyrics ? 'compact' : 'showcase'}
                />

                <div className="space-y-2 w-full">
                  <div className="flex items-center justify-center gap-2.5 text-xs text-slate-400">
                    <EqualizerBars playing={player.isPlaying} />
                    <span className="text-teal-300 font-medium">
                      {!track
                        ? 'Ожидание трека'
                        : player.isPlaying
                          ? 'Играет'
                          : player.isBuffering
                            ? 'Загрузка...'
                            : 'Пауза'}
                    </span>
                    {track ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{track.providerLabel}</span>
                      </>
                    ) : null}
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-50 leading-snug line-clamp-2">
                    {track ? track.title : 'Эфир свободен'}
                  </h1>
                  <p className="text-sm sm:text-base text-slate-400 truncate">
                    {track ? track.artist : 'Отсканируйте QR или выберите песню у модератора'}
                  </p>
                </div>

                {track ? (
                  <div className="w-full space-y-2 pt-2">
                    <div className="w-full h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-teal-400 to-emerald-300 rounded-full transition-[width] duration-200"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-400">
                      <span>{formatTime(player.currentTime)}</span>
                      <span>
                        {player.duration > 0
                          ? formatTime(player.duration)
                          : track.durationText || '—:—'}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Optional Compact QR Dock inside Player Column when Lyrics is also visible */}
              {showQr && showLyrics ? (
                <div className="pt-5 border-t border-white/[0.07] flex items-center gap-4">
                  <div className="p-2 rounded-xl bg-[#F8FAFC] shrink-0">
                    <QrCodeCanvas value={guestJoinUrl} size={86} />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-semibold text-teal-300">Заказать песню</p>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Отсканируйте QR или введите код комнаты:
                    </p>
                    <p className="font-mono text-sm font-bold tracking-[0.2em] text-slate-100 tabular-nums">
                      {room.code}
                    </p>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Right Column: Karaoke Lyrics and/or Queue + QR */}
            {showLyrics || showQueue || (showQr && !showLyrics) ? (
              <div
                className={`${
                  showLyrics ? 'lg:col-span-7' : 'lg:col-span-4'
                } flex flex-col gap-6 min-h-0`}
              >
                {showLyrics ? (
                  <section className="flex-1 min-h-[340px] max-h-[62vh] lg:max-h-[calc(100vh-220px)] rounded-2xl bg-[#111822]/85 border border-white/[0.08] p-5 sm:p-6 flex flex-col">
                    {track ? (
                      <KaraokeInsert
                        track={track}
                        currentTime={player.currentTime}
                        duration={player.duration}
                        isPlaying={player.isPlaying}
                        canSeek={false}
                        queueLength={room.queue.length}
                        customLyrics={room.customLyrics}
                        syncedOffsetSec={room.lyricsOffsetSec}
                        variant="screen"
                        onSeek={player.seek}
                        onTogglePlay={player.togglePlay}
                        onSkipNext={() => {}}
                        onSkipPrev={() => {}}
                      />
                    ) : room.customLyrics ? (
                      <div className="h-full flex flex-col">
                        <p className="text-xs font-semibold text-teal-300 pb-3 border-b border-white/[0.07]">
                          {room.customLyrics.title}
                        </p>
                        <div className="flex-1 overflow-y-auto py-4 space-y-2.5">
                          {(room.customLyrics.synced
                            ? room.customLyrics.lines.map((l) => l.text)
                            : room.customLyrics.plainLines
                          ).map((line, i) => (
                            <p
                              key={i}
                              className="text-lg sm:text-xl font-medium text-slate-100/90 font-[var(--font-display)]"
                            >
                              {line}
                            </p>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-slate-400">
                        <Disc3 className="w-7 h-7 text-teal-400/60" />
                        <p className="text-sm font-medium text-slate-200">Место для текста караоке</p>
                        <p className="text-xs text-slate-400 max-w-sm">
                          Как только начнётся песня, здесь автоматически появятся синхронизированные строчки.
                        </p>
                      </div>
                    )}
                  </section>
                ) : null}

                {showQueue ? (
                  <section className="rounded-2xl bg-[#111822]/85 border border-white/[0.08] p-5 space-y-3 shrink-0">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                        <ListMusic className="w-4 h-4 text-teal-400" />
                        <span>Далее в очереди</span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-400">
                        {room.queue.length}
                      </span>
                    </div>

                    {room.queue.length === 0 ? (
                      <p className="text-xs text-slate-400 py-2">
                        После текущего трека очередь пока пуста.
                      </p>
                    ) : (
                      <ul className="divide-y divide-white/[0.06]">
                        {room.queue.slice(0, showLyrics ? 3 : 6).map((item, idx) => (
                          <li key={item.id} className="py-2.5 flex items-center gap-3">
                            <span className="text-xs font-mono tabular-nums text-slate-500 w-5 shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <TrackCover
                              src={item.thumbnailUrl}
                              alt={item.title}
                              className="w-9 h-9 rounded-lg"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-slate-100 truncate">
                                {item.title}
                              </p>
                              <p className="text-xs text-slate-400 truncate">
                                {item.artist}
                                {idx === 0 && player.preloadedTrackId === item.id ? (
                                  <span className="text-teal-300"> · Готов без паузы</span>
                                ) : null}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ) : null}

                {showQr && !showLyrics ? (
                  <section className="rounded-2xl bg-[#111822]/85 border border-white/[0.08] p-5 flex flex-col items-center text-center space-y-3 shrink-0">
                    <div className="p-2.5 rounded-2xl bg-[#F8FAFC]">
                      <QrCodeCanvas value={guestJoinUrl} size={144} />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs text-slate-400">Сканируйте, чтобы заказать трек</p>
                      <p className="font-mono text-base font-bold tracking-[0.22em] text-slate-100 tabular-nums">
                        {room.code}
                      </p>
                    </div>
                  </section>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}

function AnimatedCoverStage({
  thumbnailUrl,
  title,
  isPlaying,
  size,
}: {
  thumbnailUrl: string | null;
  title: string;
  isPlaying: boolean;
  size: 'compact' | 'showcase';
}) {
  const dim = size === 'showcase' ? 'w-56 h-56 sm:w-68 sm:h-68' : 'w-40 h-40 sm:w-48 sm:h-48';

  return (
    <div className="relative flex items-center justify-center">
      {/* Lightweight GPU-only pulsing halo rings */}
      <div
        aria-hidden="true"
        className={`screen-ring absolute -inset-4 rounded-full border border-teal-400/20 ${
          !isPlaying ? 'anim-paused opacity-20' : ''
        }`}
      />
      <div
        aria-hidden="true"
        className={`screen-ring absolute -inset-8 rounded-full border border-teal-400/10 ${
          !isPlaying ? 'anim-paused opacity-10' : ''
        }`}
        style={{ animationDelay: '-2.1s' }}
      />

      {/* Vinyl-framed rotating cover */}
      <div
        className={`relative ${dim} rounded-full p-2 bg-[#0C131C] border border-white/[0.12] shadow-2xl shadow-black/60`}
      >
        <div
          className={`w-full h-full rounded-full overflow-hidden vinyl-orbit ${
            !isPlaying ? 'anim-paused' : ''
          }`}
        >
          <img
            src={thumbnailUrl && isSafeHttpUrl(thumbnailUrl) ? thumbnailUrl : FALLBACK_DECK_ART}
            alt={title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        {/* Clean subtle center spindle dot */}
        <div
          aria-hidden="true"
          className="absolute inset-0 m-auto w-7 h-7 rounded-full bg-[#090E14] border-2 border-teal-400/50"
        />
      </div>
    </div>
  );
}

function EqualizerBars({ playing }: { playing: boolean }) {
  const delays = ['0ms', '170ms', '310ms', '110ms', '240ms'];
  return (
    <span aria-hidden="true" className="inline-flex items-end gap-[3px] h-4">
      {delays.map((delay, i) => (
        <span
          key={i}
          className={`w-[3px] h-3.5 rounded-full bg-teal-400 ${playing ? 'eq-bar' : 'eq-bar-paused'}`}
          style={playing ? { animationDelay: delay } : undefined}
        />
      ))}
    </span>
  );
}
