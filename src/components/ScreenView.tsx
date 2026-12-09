import {
  Disc3,
  ListMusic,
  LogOut,
  Maximize,
  Minimize,
  QrCode,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useGaplessPlayer } from '../hooks/useGaplessPlayer';
import { formatTime, isSafeHttpUrl } from '../lib/api';
import {
  DEFAULT_SCREEN_LAYOUT,
  resolveThemeTokens,
  type ScreenThemeTokens,
} from '../shared/screenThemes';
import {
  DEFAULT_SCREEN_EFFECTS,
  type PlaybackTelemetry,
  type PublicRoomState,
  type RemotePlaybackCommand,
  type ScreenSlotId,
  type ScreenWidgetType,
} from '../shared/types';
import { KaraokeInsert } from './KaraokeInsert';
import { QrCodeCanvas } from './QrCodeCanvas';
import { ScreenEffectsCanvas } from './ScreenEffectsCanvas';
import { FALLBACK_DECK_ART, TrackCover } from './TrackCover';

interface ScreenViewProps {
  room: PublicRoomState;
  connected: boolean;
  incomingCommand: { seq: number; command: RemotePlaybackCommand } | null;
  onTelemetry: (telemetry: PlaybackTelemetry) => void;
  onTrackEnded: (trackId: string) => void;
  onLeaveScreen: () => void;
}

type TileDensity = 'showcase' | 'large' | 'medium' | 'compact';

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
  const layout = room.screenLayout ?? DEFAULT_SCREEN_LAYOUT;
  const effects = room.screenEffects ?? DEFAULT_SCREEN_EFFECTS;
  const globalTheme = resolveThemeTokens(layout.globalTheme, layout.globalTheme);

  const player = useGaplessPlayer({
    track,
    nextTrack,
    enabled: true,
    crossfade: room.settings.crossfade,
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

  const mainWidget = layout.slots.main;
  const topRightWidget = layout.slots.topRight;
  const bottomLeftWidget = layout.slots.bottomLeft;
  const bottomRightWidget = layout.slots.bottomRight;

  const hasTopRight = topRightWidget !== 'none';
  const hasBottomLeft = bottomLeftWidget !== 'none';
  const hasBottomRight = bottomRightWidget !== 'none';
  const hasBottomRow = hasBottomLeft || hasBottomRight;
  const hasAnyRight = hasTopRight || hasBottomRow;
  const hasMain = mainWidget !== 'none';

  const getSlotTheme = (slotId: ScreenSlotId): ScreenThemeTokens =>
    resolveThemeTokens(layout.slotThemes[slotId], layout.globalTheme);

  const renderWidget = (
    widget: ScreenWidgetType,
    density: TileDensity,
    theme: ScreenThemeTokens
  ) => {
    if (widget === 'player') {
      return (
        <PlayerTileContent
          track={track}
          isPlaying={player.isPlaying}
          isBuffering={player.isBuffering}
          isCrossfading={player.isCrossfading}
          currentTime={player.currentTime}
          duration={player.duration}
          progressPct={progressPct}
          density={density}
          theme={theme}
        />
      );
    }

    if (widget === 'lyrics') {
      const compact = density === 'compact';
      return (
        <div className="h-full flex flex-col min-h-0">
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
              compact={compact}
              accentColor={theme.accent}
              accentSoftColor={theme.accentText}
              onSeek={player.seek}
              onTogglePlay={player.togglePlay}
              onSkipNext={() => {}}
              onSkipPrev={() => {}}
            />
          ) : room.customLyrics ? (
            <div className="h-full flex flex-col min-h-0">
              <p
                className="text-xs font-semibold pb-2.5 border-b border-white/[0.08] shrink-0"
                style={{ color: theme.accentText }}
              >
                {room.customLyrics.title}
              </p>
              <div className="flex-1 overflow-y-auto py-3 space-y-2">
                {(room.customLyrics.synced
                  ? room.customLyrics.lines.map((l) => l.text)
                  : room.customLyrics.plainLines
                ).map((line, i) => (
                  <p
                    key={i}
                    className={`${
                      compact ? 'text-sm' : 'text-lg sm:text-xl'
                    } font-medium text-slate-100/90 font-[var(--font-display)]`}
                  >
                    {line}
                  </p>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-slate-400 px-2">
              <Disc3 className="w-6 h-6 opacity-75" style={{ color: theme.accent }} />
              <p className="text-sm font-medium text-slate-200">Караоке-текст</p>
              {!compact ? (
                <p className="text-xs text-slate-400 max-w-xs">
                  Когда включится песня, здесь появятся синхронизированные строчки.
                </p>
              ) : null}
            </div>
          )}
        </div>
      );
    }

    if (widget === 'queue') {
      const maxItems =
        density === 'large' || density === 'showcase'
          ? 8
          : density === 'medium'
            ? 4
            : 3;

      return (
        <div className="h-full flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08] shrink-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100 min-w-0">
              <ListMusic className="w-4 h-4 shrink-0" style={{ color: theme.accent }} />
              <span className="truncate">Далее в очереди</span>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
              {room.queue.length}
            </span>
          </div>

          {room.queue.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center px-2">
              <p className="text-xs text-slate-400">Очередь после текущего трека пока пуста.</p>
            </div>
          ) : (
            <ul className="flex-1 overflow-y-auto divide-y divide-white/[0.06] pt-1">
              {room.queue.slice(0, maxItems).map((item, idx) => (
                <li key={item.id} className="py-2 flex items-center gap-2.5">
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 w-4 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <TrackCover
                    src={item.thumbnailUrl}
                    alt={item.title}
                    className={`${density === 'compact' ? 'w-8 h-8' : 'w-9 h-9'} rounded-lg`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-medium text-slate-100 truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {item.artist}
                      {idx === 0 && player.preloadedTrackId === item.id ? (
                        <span style={{ color: theme.accentText }}> · Без паузы</span>
                      ) : null}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    if (widget === 'qr') {
      const qrSize =
        density === 'showcase'
          ? 260
          : density === 'large'
            ? 236
            : density === 'medium'
              ? 144
              : 118;

      if (density === 'medium') {
        return (
          <div className="h-full flex items-center justify-center gap-6 px-2">
            <div className="p-2.5 rounded-2xl bg-[#F8FAFC] shrink-0 shadow-lg shadow-black/30">
              <QrCodeCanvas value={guestJoinUrl} size={qrSize} />
            </div>
            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: theme.accentText }}>
                <QrCode className="w-4 h-4 shrink-0" />
                <span>Заказать песню</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-[220px]">
                Наведите камеру телефона на QR-код или введите код комнаты:
              </p>
              <p className="font-mono text-2xl font-extrabold tracking-[0.22em] text-slate-50 tabular-nums">
                {room.code}
              </p>
            </div>
          </div>
        );
      }

      return (
        <div className="h-full flex flex-col items-center justify-center text-center gap-3 px-2">
          <div
            className={`${
              density === 'compact' ? 'p-2 rounded-xl' : 'p-3.5 rounded-2xl'
            } bg-[#F8FAFC] shadow-xl shadow-black/40`}
          >
            <QrCodeCanvas value={guestJoinUrl} size={qrSize} />
          </div>
          <div className="space-y-1">
            {density !== 'compact' ? (
              <p className="text-sm font-semibold" style={{ color: theme.accentText }}>
                Закажите следующую песню
              </p>
            ) : null}
            <p className="text-[11px] sm:text-xs text-slate-400">
              {density === 'compact' ? 'Код комнаты' : 'Отсканируйте QR или введите код:'}
            </p>
            <p
              className={`font-mono font-extrabold tracking-[0.22em] text-slate-50 tabular-nums ${
                density === 'compact' ? 'text-sm' : 'text-2xl sm:text-3xl pt-0.5'
              }`}
            >
              {room.code}
            </p>
          </div>
        </div>
      );
    }

    return null;
  };

  const renderTileShell = (
    slotId: ScreenSlotId,
    widget: ScreenWidgetType,
    density: TileDensity,
    extraClassName = ''
  ) => {
    const theme = getSlotTheme(slotId);
    return (
      <section
        className={`rounded-2xl border overflow-hidden flex flex-col min-h-0 transition-colors duration-300 ${
          density === 'compact' ? 'p-4' : 'p-5 sm:p-6'
        } ${extraClassName}`}
        style={{
          backgroundColor: theme.tileBg,
          borderColor: theme.tileBorder,
        }}
      >
        {renderWidget(widget, density, theme)}
      </section>
    );
  };

  return (
    <div
      className="min-h-screen lg:h-screen text-slate-100 flex flex-col relative overflow-x-hidden lg:overflow-hidden select-none transition-colors duration-300"
      style={{ backgroundColor: globalTheme.canvasBg }}
    >
      {/* Lightweight GPU-composited Ambient Backdrop (transform & opacity only — zero lag) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className={`screen-aura absolute -top-28 left-1/4 w-[480px] h-[480px] rounded-full ${
            !player.isPlaying ? 'anim-paused' : ''
          }`}
          style={{
            background: `radial-gradient(circle, ${globalTheme.auraPrimary} 0%, ${globalTheme.auraSecondary} 48%, transparent 72%)`,
          }}
        />
        <div
          className={`screen-aura absolute -bottom-32 right-1/5 w-[520px] h-[520px] rounded-full ${
            !player.isPlaying ? 'anim-paused' : ''
          }`}
          style={{
            animationDelay: '-3.5s',
            background: `radial-gradient(circle, ${globalTheme.auraSecondary} 0%, ${globalTheme.auraPrimary} 45%, transparent 72%)`,
          }}
        />
      </div>

      {/* Optimized Single-Canvas Ambient Particle Effects (snow, leaves, sakura, fireflies, rain, stars) */}
      {effects.type !== 'none' ? (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[15] overflow-hidden">
          <ScreenEffectsCanvas
            config={effects}
            isPlaying={player.isPlaying}
            accentColor={globalTheme.accent}
          />
        </div>
      ) : null}

      {/* Persistent Offscreen A/B YouTube Preload & Crossfade Decks (320x180) */}
      <div className="fixed -left-[9999px] top-0 w-[320px] h-[180px] pointer-events-none">
        <div ref={player.deckAMountRef} className="w-full h-full" />
      </div>
      <div className="fixed -left-[9999px] top-0 w-[320px] h-[180px] pointer-events-none">
        <div ref={player.deckBMountRef} className="w-full h-full" />
      </div>

      {/* Direct HTML5 Audio Engine + Crossfade Preloader */}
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
          ref={player.audioPreloadRef}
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
      <header className="relative z-10 h-14 px-5 sm:px-7 border-b border-white/[0.06] flex items-center justify-between gap-4 shrink-0">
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
          <span
            className="hidden sm:inline text-xs whitespace-nowrap font-medium"
            style={{ color: globalTheme.accentText }}
          >
            {connected ? 'Экран в эфире' : 'Переподключение...'}
          </span>
          {player.isCrossfading ? (
            <>
              <span aria-hidden="true" className="hidden md:inline text-slate-600">
                ·
              </span>
              <span
                className="hidden md:inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap"
                style={{ color: globalTheme.accent }}
              >
                <Waves className="w-3.5 h-3.5" />
                Плавное сведение
              </span>
            </>
          ) : null}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-400 mr-2">
            {player.muted || effectiveVolume === 0 ? (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" style={{ color: globalTheme.accent }} />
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
        <div
          className="relative z-20 mx-5 sm:mx-7 mt-3 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm shrink-0"
          style={{
            backgroundColor: globalTheme.tileBgSubtle,
            borderColor: globalTheme.tileBorder,
          }}
        >
          <span className="text-slate-100 text-xs sm:text-sm">
            Нажмите один раз «Включить звук на экране» — дальше все треки и плавные переходы пойдут автоматически.
          </span>
          <button
            type="button"
            onClick={player.play}
            className="px-4 py-2 rounded-lg font-semibold text-xs text-[#061314] transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            style={{ backgroundColor: globalTheme.accent }}
          >
            Включить звук на экране
          </button>
        </div>
      ) : null}

      {/* Main Fixed Bento Stage (Left Half Main + Subdivided Right Half) */}
      <main className="relative z-10 flex-1 max-w-[1560px] w-full mx-auto p-4 sm:p-6 min-h-0 flex flex-col">
        {!hasMain && !hasAnyRight ? (
          /* Fallback: if moderator hid every single slot, show pure minimal player */
          renderTileShell('main', 'player', 'showcase', 'flex-1')
        ) : hasMain && !hasAnyRight ? (
          /* Showcase Mode: only Main slot is active -> full viewport presence */
          renderTileShell('main', mainWidget, 'showcase', 'flex-1')
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* LEFT FIXED HALF: MAIN BIG WINDOW */}
            {hasMain
              ? renderTileShell(
                  'main',
                  mainWidget,
                  'large',
                  hasAnyRight ? 'lg:col-span-6 min-h-[360px] lg:min-h-0' : 'lg:col-span-12'
                )
              : null}

            {/* RIGHT FIXED HALF: SUBDIVIDED INTO TOP-RIGHT + TWO BOTTOM SQUARES */}
            {hasAnyRight ? (
              <div
                className={`${
                  hasMain ? 'lg:col-span-6' : 'lg:col-span-12'
                } min-h-0 grid gap-4 sm:gap-5 ${
                  hasTopRight && hasBottomRow ? 'lg:grid-rows-2' : 'lg:grid-rows-1'
                }`}
              >
                {hasTopRight
                  ? renderTileShell(
                      'topRight',
                      topRightWidget,
                      hasBottomRow ? 'medium' : 'large',
                      'min-h-[260px] lg:min-h-0'
                    )
                  : null}

                {hasBottomRow ? (
                  <div
                    className={`min-h-0 grid gap-4 sm:gap-5 ${
                      hasBottomLeft && hasBottomRight
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    {hasBottomLeft
                      ? renderTileShell(
                          'bottomLeft',
                          bottomLeftWidget,
                          hasBottomRight ? 'compact' : hasTopRight ? 'medium' : 'large',
                          'min-h-[220px] lg:min-h-0'
                        )
                      : null}
                    {hasBottomRight
                      ? renderTileShell(
                          'bottomRight',
                          bottomRightWidget,
                          hasBottomLeft ? 'compact' : hasTopRight ? 'medium' : 'large',
                          'min-h-[220px] lg:min-h-0'
                        )
                      : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}

function PlayerTileContent({
  track,
  isPlaying,
  isBuffering,
  isCrossfading,
  currentTime,
  duration,
  progressPct,
  density,
  theme,
}: {
  track: PublicRoomState['nowPlaying'];
  isPlaying: boolean;
  isBuffering: boolean;
  isCrossfading: boolean;
  currentTime: number;
  duration: number;
  progressPct: number;
  density: TileDensity;
  theme: ScreenThemeTokens;
}) {
  if (density === 'compact') {
    return (
      <div className="h-full flex flex-col justify-between gap-3">
        <div className="flex items-center gap-3.5 my-auto min-w-0">
          <AnimatedCoverStage
            thumbnailUrl={track?.thumbnailUrl ?? null}
            title={track?.title ?? 'Эфир'}
            isPlaying={isPlaying}
            size="mini"
            theme={theme}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
              <span style={{ color: theme.accentText }} className="font-medium truncate">
                {!track
                  ? 'Ожидание'
                  : isCrossfading
                    ? 'Сведение...'
                    : isPlaying
                      ? 'В эфире'
                      : isBuffering
                        ? 'Загрузка'
                        : 'Пауза'}
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-50 leading-snug line-clamp-2">
              {track ? track.title : 'Эфир свободен'}
            </h2>
            <p className="text-xs text-slate-400 truncate">
              {track ? track.artist : 'Выберите песню'}
            </p>
          </div>
        </div>

        {track ? (
          <div className="space-y-1 shrink-0">
            <div className="w-full h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${progressPct}%`,
                  background: `linear-gradient(90deg, ${theme.accent}, ${theme.accentSecondary})`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
              <span>{formatTime(currentTime)}</span>
              <span>{duration > 0 ? formatTime(duration) : track.durationText || '—:—'}</span>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (density === 'medium') {
    return (
      <div className="h-full flex flex-col justify-between gap-4">
        <div className="flex items-center gap-5 sm:gap-6 my-auto min-w-0">
          <AnimatedCoverStage
            thumbnailUrl={track?.thumbnailUrl ?? null}
            title={track?.title ?? 'Эфир'}
            isPlaying={isPlaying}
            size="medium"
            theme={theme}
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-2.5 text-xs text-slate-400">
              <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
              <span style={{ color: theme.accentText }} className="font-medium">
                {!track
                  ? 'Ожидание трека'
                  : isCrossfading
                    ? 'Плавное сведение'
                    : isPlaying
                      ? 'Сейчас играет'
                      : isBuffering
                        ? 'Загрузка...'
                        : 'На паузе'}
              </span>
              {track ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{track.providerLabel}</span>
                </>
              ) : null}
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-50 leading-snug line-clamp-2">
              {track ? track.title : 'Эфир свободен'}
            </h2>
            <p className="text-sm text-slate-400 truncate">
              {track ? track.artist : 'Выберите песню на пульте модератора'}
            </p>
          </div>
        </div>

        {track ? (
          <div className="space-y-1.5 shrink-0">
            <div className="w-full h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${progressPct}%`,
                  background: `linear-gradient(90deg, ${theme.accent}, ${theme.accentSecondary})`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-400">
              <span>{formatTime(currentTime)}</span>
              <span>{duration > 0 ? formatTime(duration) : track.durationText || '—:—'}</span>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const isShowcase = density === 'showcase';
  return (
    <div className="h-full flex flex-col items-center justify-center text-center gap-6 sm:gap-7 max-w-2xl mx-auto w-full py-2">
      <AnimatedCoverStage
        thumbnailUrl={track?.thumbnailUrl ?? null}
        title={track?.title ?? 'Ожидание трека'}
        isPlaying={isPlaying}
        size={isShowcase ? 'showcase' : 'large'}
        theme={theme}
      />

      <div className="space-y-2.5 w-full px-2">
        <div className="flex items-center justify-center gap-2.5 text-xs text-slate-400">
          <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
          <span style={{ color: theme.accentText }} className="font-medium">
            {!track
              ? 'Эфир готов'
              : isCrossfading
                ? 'Плавный переход'
                : isPlaying
                  ? 'Сейчас в эфире'
                  : isBuffering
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

        <h1
          className={`${
            isShowcase ? 'text-3xl sm:text-5xl' : 'text-2xl sm:text-4xl'
          } font-extrabold tracking-tight text-slate-50 leading-tight line-clamp-2`}
        >
          {track ? track.title : 'Ждём первый трек'}
        </h1>

        <p
          className={`${
            isShowcase ? 'text-base sm:text-xl' : 'text-sm sm:text-lg'
          } text-slate-400 font-medium truncate`}
        >
          {track ? track.artist : 'Подключите музыку на пульте модератора'}
        </p>
      </div>

      {track ? (
        <div className="w-full max-w-lg space-y-2 pt-1">
          <div className="w-full h-2 rounded-full bg-white/[0.1] overflow-hidden">
            <div
              className="h-full rounded-full transition-[width] duration-150"
              style={{
                width: `${progressPct}%`,
                background: `linear-gradient(90deg, ${theme.accent}, ${theme.accentSecondary})`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-400">
            <span>{formatTime(currentTime)}</span>
            <span>{duration > 0 ? formatTime(duration) : track.durationText || '—:—'}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AnimatedCoverStage({
  thumbnailUrl,
  title,
  isPlaying,
  size,
  theme,
}: {
  thumbnailUrl: string | null;
  title: string;
  isPlaying: boolean;
  size: 'mini' | 'medium' | 'large' | 'showcase';
  theme: ScreenThemeTokens;
}) {
  const dim =
    size === 'showcase'
      ? 'w-56 h-56 sm:w-68 sm:h-68'
      : size === 'large'
        ? 'w-44 h-44 sm:w-56 sm:h-56'
        : size === 'medium'
          ? 'w-28 h-28 sm:w-36 sm:h-36'
          : 'w-20 h-20 sm:w-24 sm:h-24';

  const spindle =
    size === 'mini' ? 'w-4 h-4' : size === 'medium' ? 'w-5 h-5' : 'w-7 h-7';

  return (
    <div className="relative flex items-center justify-center shrink-0">
      {size !== 'mini' ? (
        <>
          <div
            aria-hidden="true"
            className={`screen-ring absolute -inset-3.5 rounded-full border ${
              !isPlaying ? 'anim-paused opacity-20' : ''
            }`}
            style={{ borderColor: theme.ringBorder }}
          />
          {size === 'showcase' || size === 'large' ? (
            <div
              aria-hidden="true"
              className={`screen-ring absolute -inset-7 rounded-full border ${
                !isPlaying ? 'anim-paused opacity-10' : ''
              }`}
              style={{ animationDelay: '-2.1s', borderColor: theme.tileBorder }}
            />
          ) : null}
        </>
      ) : null}

      <div
        className={`relative ${dim} rounded-full p-1.5 sm:p-2 bg-black/50 border border-white/[0.12] shadow-2xl shadow-black/60`}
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
        <div
          aria-hidden="true"
          className={`absolute inset-0 m-auto ${spindle} rounded-full bg-[#090E14] border-2`}
          style={{ borderColor: theme.accent }}
        />
      </div>
    </div>
  );
}

function EqualizerBars({ playing, accentColor }: { playing: boolean; accentColor: string }) {
  const delays = ['0ms', '170ms', '310ms', '110ms', '240ms'];
  return (
    <span aria-hidden="true" className="inline-flex items-end gap-[3px] h-3.5 shrink-0">
      {delays.map((delay, i) => (
        <span
          key={i}
          className={`w-[3px] h-3 rounded-full ${playing ? 'eq-bar' : 'eq-bar-paused'}`}
          style={{
            backgroundColor: accentColor,
            ...(playing ? { animationDelay: delay } : {}),
          }}
        />
      ))}
    </span>
  );
}
