import {
  Activity,
  Disc3,
  ListMusic,
  LogOut,
  Maximize,
  Mic,
  Minimize,
  QrCode,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAdaptiveTrackPalette } from '../hooks/useAdaptiveTrackPalette';
import { useBeatPulse } from '../hooks/useBeatPulse';
import { useGaplessPlayer } from '../hooks/useGaplessPlayer';
import { fetchTrackBpm, formatTime, isSafeHttpUrl } from '../lib/api';
import {
  DEFAULT_SCREEN_LAYOUT,
  SCREEN_WIDGET_LABELS,
  applyAdaptivePaletteToTheme,
  deriveAutoTrackBpm,
  normalizeWindowEffectsMap,
  normalizeWindowFramesMap,
  resolveThemeTokens,
  type ScreenThemeTokens,
} from '../shared/screenThemes';
import {
  DEFAULT_SCREEN_EFFECTS,
  DEFAULT_SCREEN_WIDGET_STYLES,
  DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
  type PlaybackTelemetry,
  type PlayerWidgetStyle,
  type PublicRoomState,
  type RemotePlaybackCommand,
  type ScreenSlotId,
  type ScreenWidgetType,
} from '../shared/types';
import { KaraokeInsert } from './KaraokeInsert';
import { QrCodeCanvas } from './QrCodeCanvas';
import { ScreenEffectsCanvas } from './ScreenEffectsCanvas';
import { getWindowFrameShellProps, ScreenWindowFrameOverlay } from './ScreenWindowFrame';
import { ScreenWindowFxLayer } from './ScreenWindowFxLayer';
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
  const [liveMicEnabled, setLiveMicEnabled] = useState(false);
  const [detectedTrackBpm, setDetectedTrackBpm] = useState<number | null>(null);
  const screenRootRef = useRef<HTMLDivElement | null>(null);

  const track = room.nowPlaying;
  const nextTrack = room.queue[0] ?? null;
  const layout = room.screenLayout ?? DEFAULT_SCREEN_LAYOUT;
  const widgetStyles = layout.widgetStyles ?? DEFAULT_SCREEN_WIDGET_STYLES;
  const windowFrames = normalizeWindowFramesMap(layout.windowFrames);
  const windowEffects = normalizeWindowEffectsMap(layout.windowEffects);
  const windowEffectColors = {
    ...DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
    ...(layout.windowEffectColors ?? {}),
  };
  const effects = room.screenEffects ?? DEFAULT_SCREEN_EFFECTS;
  const adaptiveThemeEnabled = Boolean(layout.adaptiveTheme);
  const adaptivePalette = useAdaptiveTrackPalette(track, adaptiveThemeEnabled);
  const baseGlobalTheme = resolveThemeTokens(
    layout.globalTheme,
    layout.globalTheme,
    layout.customGlobalColors
  );
  const globalTheme = adaptivePalette
    ? applyAdaptivePaletteToTheme(baseGlobalTheme, adaptivePalette)
    : baseGlobalTheme;
  const beatSyncEnabled = layout.beatSync !== false;

  // Lookup real song BPM on track change (cached server + client)
  useEffect(() => {
    let cancelled = false;
    setDetectedTrackBpm(null);
    if (!track?.title) return;
    fetchTrackBpm(track.title, track.artist)
      .then((bpm) => {
        if (!cancelled && bpm) {
          setDetectedTrackBpm(bpm);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [track?.id, track?.title, track?.artist]);

  const effectiveBpm =
    layout.beatBpm && layout.beatBpm >= 60
      ? layout.beatBpm
      : detectedTrackBpm ?? deriveAutoTrackBpm(track);
  const beatDurSec = beatSyncEnabled ? (60 / effectiveBpm).toFixed(3) : '0.620';

  const player = useGaplessPlayer({
    track,
    nextTrack,
    enabled: true,
    crossfade: room.settings.crossfade,
    onTrackEnded,
    onTelemetryChange: onTelemetry,
  });

  const beatPulse = useBeatPulse({
    rootRef: screenRootRef,
    isPlaying: player.isPlaying,
    currentTime: player.currentTime,
    bpm: effectiveBpm,
    enabled: beatSyncEnabled,
    liveMicEnabled,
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
  const safeDuration = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0;
  const safeCurrentTime =
    safeDuration > 0
      ? Math.min(Math.max(0, Number.isFinite(player.currentTime) ? player.currentTime : 0), safeDuration)
      : Math.max(0, Number.isFinite(player.currentTime) ? player.currentTime : 0);
  const progressPct = safeDuration > 0 ? Math.min(100, (safeCurrentTime / safeDuration) * 100) : 0;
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

  const getSlotTheme = (slotId: ScreenSlotId): ScreenThemeTokens => {
    const slotThemeId = layout.slotThemes[slotId];
    const slotCustomHex = layout.slotCustomColors?.[slotId];
    const resolved = resolveThemeTokens(
      slotThemeId,
      layout.globalTheme,
      layout.customGlobalColors,
      slotCustomHex
    );
    if (adaptivePalette && (!slotThemeId || slotThemeId === 'inherit') && !slotCustomHex) {
      return applyAdaptivePaletteToTheme(resolved, adaptivePalette);
    }
    return resolved;
  };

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
          currentTime={safeCurrentTime}
          duration={safeDuration}
          progressPct={progressPct}
          density={density}
          theme={theme}
          playerStyle={widgetStyles.player}
          effectiveBpm={effectiveBpm}
        />
      );
    }

    if (widget === 'lyrics') {
      const compact = density === 'compact';
      const lyricsStyle = widgetStyles.lyrics;
      return (
        <div className="h-full flex flex-col min-h-0">
          {track ? (
            <KaraokeInsert
              track={track}
              currentTime={safeCurrentTime}
              duration={safeDuration}
              isPlaying={player.isPlaying}
              canSeek={false}
              queueLength={room.queue.length}
              customLyrics={room.customLyrics}
              syncedOffsetSec={room.lyricsOffsetSec}
              variant="screen"
              compact={compact}
              lyricsStyle={lyricsStyle}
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
              <div
                className={`flex-1 overflow-y-auto py-3 space-y-2 ${
                  lyricsStyle === 'book' ? 'text-left' : 'text-center'
                }`}
              >
                {(room.customLyrics.synced
                  ? room.customLyrics.lines.map((l) => l.text)
                  : room.customLyrics.plainLines
                ).map((line, i) => (
                  <p
                    key={i}
                    style={
                      lyricsStyle === 'book'
                        ? { borderLeftColor: theme.tileBorder }
                        : undefined
                    }
                    className={`${
                      compact ? 'text-sm' : lyricsStyle === 'cinema' ? 'text-xl sm:text-2xl font-bold' : 'text-lg sm:text-xl font-medium'
                    } ${lyricsStyle === 'book' ? 'border-l-2 pl-3' : ''} text-slate-100/90 font-[var(--font-display)]`}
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
      const queueStyle = widgetStyles.queue;
      const maxItems =
        queueStyle === 'minimal'
          ? density === 'large' || density === 'showcase'
            ? 10
            : density === 'medium'
              ? 6
              : 4
          : density === 'large' || density === 'showcase'
            ? 8
            : density === 'medium'
              ? 4
              : 3;

      return (
        <div className="h-full flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08] shrink-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100 min-w-0">
              <ListMusic className="w-4 h-4 shrink-0" style={{ color: theme.accent }} />
              <span className="truncate">
                {queueStyle === 'minimal' ? 'Лайнап эфира' : 'Далее в очереди'}
              </span>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
              {room.queue.length}
            </span>
          </div>

          {room.queue.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center px-2">
              <p className="text-xs text-slate-400">Очередь после текущего трека пока пуста.</p>
            </div>
          ) : queueStyle === 'cards' ? (
            <ul className="flex-1 overflow-y-auto space-y-2 pt-2.5 pr-0.5">
              {room.queue.slice(0, maxItems).map((item, idx) => {
                const isUpNext = idx === 0;
                return (
                  <li
                    key={item.id}
                    className={`relative overflow-hidden rounded-xl border flex items-center gap-3 transition-colors ${
                      isUpNext ? 'p-2.5 sm:p-3' : 'px-2.5 py-2'
                    }`}
                    style={{
                      backgroundColor: isUpNext ? theme.tileBgSubtle : 'rgba(9, 14, 20, 0.45)',
                      borderColor: isUpNext ? theme.ringBorder : 'rgba(255, 255, 255, 0.07)',
                    }}
                  >
                    {isUpNext && player.isPlaying ? (
                      <div
                        aria-hidden="true"
                        className="fx-spotlight-sweep pointer-events-none absolute -inset-y-4 left-0 w-1/2 opacity-40"
                        style={{
                          background: `linear-gradient(90deg, transparent, ${theme.accent}24, transparent)`,
                        }}
                      />
                    ) : null}
                    <TrackCover
                      src={item.thumbnailUrl}
                      alt={item.title}
                      className={`${
                        isUpNext
                          ? density === 'compact'
                            ? 'w-10 h-10'
                            : 'w-12 h-12'
                          : 'w-8 h-8'
                      } rounded-lg shrink-0`}
                    />
                    <div className="min-w-0 flex-1">
                      {isUpNext ? (
                        <p
                          className="text-xs font-medium mb-0.5"
                          style={{ color: theme.accentText }}
                        >
                          Следующий трек
                          {player.preloadedTrackId === item.id ? ' · Готов' : ''}
                        </p>
                      ) : null}
                      <p
                        className={`${
                          isUpNext ? 'text-xs sm:text-sm font-bold' : 'text-xs font-medium'
                        } text-slate-100 truncate`}
                      >
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">{item.artist}</p>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                      #{idx + 1}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : queueStyle === 'minimal' ? (
            <ul className="flex-1 overflow-y-auto divide-y divide-white/[0.06] pt-1">
              {room.queue.slice(0, maxItems).map((item, idx) => (
                <li key={item.id} className="py-2 flex items-baseline justify-between gap-3">
                  <div className="flex items-baseline gap-2.5 min-w-0">
                    <span
                      className="text-xs font-mono tabular-nums font-semibold shrink-0"
                      style={{ color: idx === 0 ? theme.accent : '#64748B' }}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-xs sm:text-sm truncate ${
                          idx === 0 ? 'font-bold text-slate-50' : 'font-medium text-slate-200'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">{item.artist}</p>
                    </div>
                  </div>
                  {item.durationText ? (
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                      {item.durationText}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : queueStyle === 'timeline' ? (
            <ul className="relative flex-1 overflow-y-auto space-y-2.5 pt-3 pl-5 pr-0.5">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-2 top-4 bottom-3 w-[2px] rounded-full opacity-35"
                style={{
                  background: `linear-gradient(180deg, ${theme.accent}, ${theme.accentSecondary}, transparent)`,
                }}
              />
              {room.queue.slice(0, maxItems).map((item, idx) => {
                const isUpNext = idx === 0;
                return (
                  <li key={item.id} className="relative flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[18px] w-3 h-3 rounded-full border-2 ${
                        isUpNext && player.isPlaying ? 'beat-pump-strong' : ''
                      }`}
                      style={{
                        backgroundColor: isUpNext ? theme.accent : '#0C121B',
                        borderColor: isUpNext ? theme.accentText : theme.tileBorder,
                        boxShadow: isUpNext ? `0 0 10px ${theme.accent}` : undefined,
                      }}
                    />
                    <div
                      className="flex-1 min-w-0 rounded-xl border px-2.5 py-2 flex items-center gap-2.5"
                      style={{
                        backgroundColor: isUpNext ? theme.tileBgSubtle : 'rgba(9, 14, 20, 0.4)',
                        borderColor: isUpNext ? theme.ringBorder : 'rgba(255, 255, 255, 0.06)',
                      }}
                    >
                      <TrackCover
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className={`${density === 'compact' ? 'w-8 h-8' : 'w-9 h-9'} rounded-lg shrink-0`}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate ${
                            isUpNext ? 'text-xs sm:text-sm font-bold text-slate-50' : 'text-xs font-medium text-slate-200'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {item.artist}
                          {isUpNext ? (
                            <span style={{ color: theme.accentText }}> · Далее</span>
                          ) : null}
                        </p>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                        {item.durationText || `#${idx + 1}`}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : queueStyle === 'vinyl-stack' ? (
            <ul className="flex-1 overflow-y-auto space-y-2.5 pt-2.5 pr-0.5">
              {room.queue.slice(0, maxItems).map((item, idx) => {
                const isUpNext = idx === 0;
                return (
                  <li
                    key={item.id}
                    className="rounded-xl border px-2.5 py-2 flex items-center gap-3"
                    style={{
                      backgroundColor: isUpNext ? theme.tileBgSubtle : 'rgba(9, 14, 20, 0.45)',
                      borderColor: isUpNext ? theme.ringBorder : 'rgba(255, 255, 255, 0.07)',
                    }}
                  >
                    <div className="relative shrink-0 pr-3">
                      <span
                        aria-hidden="true"
                        className={`absolute right-0.5 top-1/2 -translate-y-1/2 ${
                          density === 'compact' ? 'w-7 h-7' : 'w-9 h-9'
                        } rounded-full border border-white/15 flex items-center justify-center ${
                          isUpNext && player.isPlaying ? 'vinyl-orbit' : ''
                        }`}
                        style={{
                          background:
                            'repeating-radial-gradient(circle at center, #0e131b 0px, #0e131b 2px, #1e293b 3px, #0b0f16 5px)',
                        }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: isUpNext ? theme.accent : '#475569' }}
                        />
                      </span>
                      <TrackCover
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className={`relative z-[1] ${
                          density === 'compact' ? 'w-8 h-8' : 'w-10 h-10'
                        } rounded-md border border-white/15 shadow-md shadow-black/50`}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate ${
                          isUpNext ? 'text-xs sm:text-sm font-bold text-slate-50' : 'text-xs font-medium text-slate-100'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.artist}
                        {isUpNext && player.preloadedTrackId === item.id ? (
                          <span style={{ color: theme.accentText }}> · Без паузы</span>
                        ) : null}
                      </p>
                    </div>
                    <span
                      className="text-[11px] font-mono tabular-nums font-semibold shrink-0"
                      style={{ color: isUpNext ? theme.accentText : '#64748B' }}
                    >
                      {idx + 1}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="flex-1 overflow-y-auto divide-y divide-white/[0.06] pt-1">
              {room.queue.slice(0, maxItems).map((item, idx) => (
                <li key={item.id} className="py-2 flex items-center gap-2.5">
                  <span className="text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                    {idx + 1}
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
      const qrStyle = widgetStyles.qr;
      const qrSize =
        qrStyle === 'minimal'
          ? density === 'showcase'
            ? 290
            : density === 'large'
              ? 264
              : density === 'medium'
                ? 162
                : 132
          : density === 'showcase'
            ? 256
            : density === 'large'
              ? 230
              : density === 'medium'
                ? 142
                : 114;

      if (qrStyle === 'minimal') {
        return (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2.5 px-1">
            <div className="p-2.5 rounded-2xl bg-[#F8FAFC] shadow-xl shadow-black/40">
              <QrCodeCanvas value={guestJoinUrl} size={qrSize} />
            </div>
            <p
              className={`font-mono font-semibold tracking-[0.26em] tabular-nums ${
                density === 'compact' ? 'text-sm' : 'text-xl sm:text-2xl'
              }`}
              style={{ color: theme.accentText }}
            >
              {room.code}
            </p>
          </div>
        );
      }

      if (qrStyle === 'neon-hex') {
        const isHorizontal = density === 'medium';
        const hexQrSize =
          density === 'showcase' ? 236 : density === 'large' ? 210 : density === 'medium' ? 132 : 108;
        return (
          <div
            className={`h-full flex ${
              isHorizontal ? 'flex-row gap-6 text-left' : 'flex-col gap-3 text-center'
            } items-center justify-center px-2`}
          >
            <div className={`relative shrink-0 ${player.isPlaying ? 'beat-pump' : ''}`}>
              <div
                aria-hidden="true"
                className="qr-oct-clip p-[2.5px] shadow-2xl shadow-black/50"
                style={{
                  background: `linear-gradient(135deg, ${theme.accent}, ${theme.accentSecondary}, ${theme.accent})`,
                }}
              >
                <div className="qr-oct-clip bg-[#0A1019] p-2.5 sm:p-3">
                  <div className="rounded-xl bg-[#F8FAFC] p-1.5 shadow-inner">
                    <QrCodeCanvas value={guestJoinUrl} size={hexQrSize} dotStyle="rounded" />
                  </div>
                </div>
              </div>
            </div>

            <div className={`space-y-1 ${isHorizontal ? 'min-w-0' : ''}`}>
              <p
                className="text-[10px] sm:text-xs font-bold uppercase tracking-[0.18em]"
                style={{ color: theme.accent }}
              >
                Заказать трек
              </p>
              <p
                className={`font-mono font-semibold tracking-[0.24em] text-slate-50 tabular-nums ${
                  density === 'compact' ? 'text-sm' : 'text-xl sm:text-2xl'
                }`}
              >
                {room.code}
              </p>
              {density !== 'compact' ? (
                <p className="text-[11px] text-slate-400 max-w-[200px]">
                  Отсканируйте код камерой телефона
                </p>
              ) : null}
            </div>
          </div>
        );
      }

      if (qrStyle === 'orbit-badge') {
        const isHorizontal = density === 'medium';
        const orbitQrSize =
          density === 'showcase' ? 204 : density === 'large' ? 180 : density === 'medium' ? 118 : 96;
        const pausedClass = !player.isPlaying ? 'anim-paused' : '';
        return (
          <div
            className={`h-full flex ${
              isHorizontal ? 'flex-row gap-6 text-left' : 'flex-col gap-3 text-center'
            } items-center justify-center px-2`}
          >
            <div className="relative p-3.5 sm:p-4 shrink-0 flex items-center justify-center">
              <div
                aria-hidden="true"
                className={`fx-orb-cw ${pausedClass} absolute inset-0 rounded-full border border-dashed`}
                style={{ borderColor: `${theme.accent}78` }}
              >
                <span
                  className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: theme.accent }}
                />
              </div>
              <div
                aria-hidden="true"
                className={`fx-orb-ccw ${pausedClass} absolute inset-1.5 rounded-full border`}
                style={{ borderColor: `${theme.accentSecondary}55` }}
              >
                <span
                  className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full"
                  style={{ backgroundColor: theme.accentSecondary }}
                />
              </div>
              <div
                className={`relative rounded-full p-2.5 sm:p-3 bg-[#F8FAFC] shadow-xl shadow-black/50 border-2 ${
                  player.isPlaying ? 'beat-pump' : ''
                }`}
                style={{ borderColor: theme.accent }}
              >
                <QrCodeCanvas
                  value={guestJoinUrl}
                  size={orbitQrSize}
                  dotStyle="dots"
                  className="rounded-lg"
                />
              </div>
            </div>

            <div className={`space-y-1 ${isHorizontal ? 'min-w-0' : ''}`}>
              <p
                className="text-[10px] sm:text-xs font-semibold uppercase tracking-[0.16em]"
                style={{ color: theme.accentText }}
              >
                В эфир по QR
              </p>
              <p
                className={`font-mono font-semibold tracking-[0.24em] text-slate-50 tabular-nums ${
                  density === 'compact' ? 'text-sm' : 'text-xl sm:text-2xl'
                }`}
              >
                {room.code}
              </p>
            </div>
          </div>
        );
      }

      if (qrStyle === 'ticket-pass') {
        const isHorizontal = density === 'medium';
        const ticketQrSize =
          density === 'showcase' ? 224 : density === 'large' ? 196 : density === 'medium' ? 124 : 102;
        return (
          <div className="h-full flex items-center justify-center px-1">
            <div
              className={`relative overflow-hidden rounded-2xl border bg-[#0B121C]/95 shadow-2xl shadow-black/55 ${
                isHorizontal ? 'flex items-center gap-4 px-4 py-3' : 'flex flex-col items-center px-4 py-3 gap-2.5'
              }`}
              style={{ borderColor: theme.ringBorder }}
            >
              {/* Side ticket punch cutouts */}
              <span
                aria-hidden="true"
                className="absolute -left-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border"
                style={{ backgroundColor: globalTheme.canvasBg, borderColor: theme.ringBorder }}
              />
              <span
                aria-hidden="true"
                className="absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border"
                style={{ backgroundColor: globalTheme.canvasBg, borderColor: theme.ringBorder }}
              />
              {/* Animated metallic ticket sheen */}
              <div
                aria-hidden="true"
                className={`fx-ticket-shimmer ${!player.isPlaying ? 'anim-paused' : ''} pointer-events-none absolute -inset-y-6 left-0 w-1/3`}
                style={{
                  background: `linear-gradient(90deg, transparent, ${theme.accent}24, rgba(255,255,255,0.16), transparent)`,
                }}
              />

              <div className="relative z-[1] rounded-xl bg-[#F8FAFC] p-2 shadow-lg shrink-0">
                <QrCodeCanvas value={guestJoinUrl} size={ticketQrSize} dotStyle="rounded" />
              </div>

              <div
                className={`relative z-[1] ${
                  isHorizontal
                    ? 'border-l border-dashed pl-4 text-left space-y-1'
                    : 'border-t border-dashed pt-2 w-full text-center space-y-0.5'
                }`}
                style={{ borderColor: theme.ringBorder }}
              >
                <p
                  className="text-[10px] font-mono font-bold uppercase tracking-[0.2em]"
                  style={{ color: theme.accent }}
                >
                  VIP PASS · ЭФИР
                </p>
                <p
                  className={`font-mono font-semibold tracking-[0.24em] text-slate-50 tabular-nums ${
                    density === 'compact' ? 'text-sm' : 'text-xl sm:text-2xl'
                  }`}
                >
                  {room.code}
                </p>
                {density !== 'compact' ? (
                  <p className="text-[11px] text-slate-400">Сканируй и ставь трек</p>
                ) : null}
              </div>
            </div>
          </div>
        );
      }

      if (qrStyle === 'cyber-card') {
        const isHorizontal = density === 'medium';
        const cyberQrSize =
          density === 'showcase' ? 232 : density === 'large' ? 204 : density === 'medium' ? 132 : 106;
        const pausedClass = !player.isPlaying ? 'anim-paused' : '';
        return (
          <div
            className={`h-full flex ${
              isHorizontal ? 'flex-row gap-6 text-left' : 'flex-col gap-3 text-center'
            } items-center justify-center px-2`}
          >
            <div className="relative p-[2px] qr-cyber-clip overflow-hidden shrink-0 shadow-2xl shadow-black/55">
              <div
                aria-hidden="true"
                className={`fx-border-spin ${pausedClass} absolute left-1/2 top-1/2 w-[260%] h-[260%]`}
                style={{
                  background: `conic-gradient(from 0deg, ${theme.accent}, ${theme.accentSecondary}, #F472B6, ${theme.accent})`,
                }}
              />
              <div className="relative qr-cyber-clip bg-[#080D14] p-2.5 sm:p-3">
                <div className="relative overflow-hidden rounded-lg bg-[#F8FAFC] p-1.5">
                  <QrCodeCanvas value={guestJoinUrl} size={cyberQrSize} dotStyle="dots" />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-1 top-0 bottom-0"
                  >
                    <div
                      className={`fx-qr-scan ${pausedClass} w-full h-[2px] rounded-full`}
                      style={{
                        background: `linear-gradient(90deg, transparent, ${theme.accent}, transparent)`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className={`space-y-1 ${isHorizontal ? 'min-w-0' : ''}`}>
              <p
                className="text-[10px] font-mono uppercase tracking-[0.22em]"
                style={{ color: theme.accent }}
              >
                ACCESS // QR
              </p>
              <p
                className={`font-mono font-semibold tracking-[0.26em] text-slate-50 tabular-nums ${
                  density === 'compact' ? 'text-sm' : 'text-xl sm:text-2xl'
                }`}
              >
                {room.code}
              </p>
              {density !== 'compact' ? (
                <p className="text-[11px] text-slate-400">Наведите камеру для заказа</p>
              ) : null}
            </div>
          </div>
        );
      }

      if (qrStyle === 'poster') {
        const isHorizontal = density === 'medium';
        return (
          <div
            className={`h-full flex ${
              isHorizontal ? 'flex-row gap-6 text-left' : 'flex-col gap-3 text-center'
            } items-center justify-center px-2`}
          >
            {/* Viewfinder Corner Brackets + animated scanline around crisp scannable QR */}
            <div className={`relative p-2.5 shrink-0 ${player.isPlaying ? 'beat-pump' : ''}`}>
              <span
                aria-hidden="true"
                className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 rounded-tl-md"
                style={{ borderColor: theme.accent }}
              />
              <span
                aria-hidden="true"
                className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 rounded-tr-md"
                style={{ borderColor: theme.accent }}
              />
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 rounded-bl-md"
                style={{ borderColor: theme.accent }}
              />
              <span
                aria-hidden="true"
                className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 rounded-br-md"
                style={{ borderColor: theme.accent }}
              />
              <div
                className={`relative overflow-hidden ${
                  density === 'compact' ? 'p-1.5 rounded-lg' : 'p-2.5 rounded-xl'
                } bg-[#F8FAFC] shadow-lg shadow-black/40`}
              >
                <QrCodeCanvas value={guestJoinUrl} size={qrSize} />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1 top-0 bottom-0"
                >
                  <div
                    className="fx-qr-scan w-full h-[2px] rounded-full"
                    style={{
                      background: `linear-gradient(90deg, transparent, ${theme.accent}, ${theme.accentSecondary}, transparent)`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className={`space-y-1.5 ${isHorizontal ? 'min-w-0' : ''}`}>
              <p
                className={`font-[var(--font-display)] font-semibold uppercase tracking-[0.14em] ${
                  density === 'compact' ? 'text-[10px]' : 'text-xs sm:text-sm'
                }`}
                style={{ color: theme.accent }}
              >
                Заказать трек
              </p>
              {density !== 'compact' ? (
                <p className="text-xs text-slate-300 max-w-[220px] leading-snug">
                  Наведите камеру телефона на код и выберите песню
                </p>
              ) : null}
              <div
                className="inline-flex items-center gap-2 px-3 py-1 rounded-lg border"
                style={{
                  backgroundColor: theme.tileBgSubtle,
                  borderColor: theme.ringBorder,
                }}
              >
                <span className="font-mono font-semibold tracking-[0.24em] text-slate-50 tabular-nums text-sm sm:text-xl">
                  {room.code}
                </span>
              </div>
            </div>
          </div>
        );
      }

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
              <p className="font-mono text-2xl font-semibold tracking-[0.22em] text-slate-50 tabular-nums">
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
              className={`font-mono font-semibold tracking-[0.22em] text-slate-50 tabular-nums ${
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
    const activeWindowEffects = widget === 'none' ? [] : windowEffects[widget] ?? [];
    const windowFxColor = widget === 'none' ? null : windowEffectColors[widget] ?? null;
    const windowFrame = widget === 'none' ? 'clean' : windowFrames[widget] ?? 'clean';
    const isCompact = density === 'compact';
    const frameShell = getWindowFrameShellProps(windowFrame, theme, isCompact);

    return (
      <section
        className={`relative overflow-hidden flex flex-col min-h-0 transition-colors duration-300 ${frameShell.className} ${
          isCompact ? 'p-3.5 sm:p-4' : 'p-5 sm:p-6'
        } ${extraClassName}`}
        style={{
          ...frameShell.style,
          contain: 'layout style',
        }}
      >
        <ScreenWindowFxLayer
          effects={activeWindowEffects}
          colorOverride={windowFxColor}
          theme={theme}
          isPlaying={player.isPlaying}
          beatSync={beatSyncEnabled}
          compact={isCompact}
        />
        {widget === 'player' ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1] overflow-hidden opacity-60"
            style={{
              background: `radial-gradient(ellipse 85% 65% at 50% 0%, ${theme.auraPrimary} 0%, transparent 70%)`,
            }}
          />
        ) : null}
        <ScreenWindowFrameOverlay
          frame={windowFrame}
          theme={theme}
          label={SCREEN_WIDGET_LABELS[widget]}
          compact={isCompact}
        />
        <div className={`relative z-[2] h-full min-h-0 flex flex-col ${frameShell.contentClassName}`}>
          {renderWidget(widget, density, theme)}
        </div>
      </section>
    );
  };

  const rootStyle: CSSProperties = {
    backgroundColor: globalTheme.canvasBg,
    ['--beat-dur' as string]: `${beatDurSec}s`,
  };

  return (
    <div
      ref={screenRootRef}
      className="min-h-screen lg:h-screen text-slate-100 flex flex-col relative overflow-x-hidden lg:overflow-hidden select-none transition-colors duration-700"
      style={rootStyle}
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

      {/* Optimized Single-Canvas Ambient Particle Effects */}
      {effects.type !== 'none' ? (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[15] overflow-hidden">
          <ScreenEffectsCanvas
            config={effects}
            isPlaying={player.isPlaying}
            accentColor={globalTheme.accent}
            beatBpm={beatSyncEnabled ? effectiveBpm : 0}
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
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            if (Number.isFinite(t) && t >= 0) {
              player.setCurrentTime(t);
            }
          }}
          onLoadedMetadata={player.handleAudioMetadata}
          onDurationChange={player.handleAudioMetadata}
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
      <header className="relative z-10 h-16 px-5 sm:px-7 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-lg font-semibold tracking-tight font-[var(--font-display)] text-[#EFE9DE] whitespace-nowrap shrink-0">
            Эфир
          </span>
          <span aria-hidden="true" className="text-[#918B80]">
            /
          </span>
          <span className="text-sm font-medium text-[#EFE9DE]/85 truncate">{room.name}</span>
          <span aria-hidden="true" className="hidden sm:inline text-[#918B80]">
            ·
          </span>
          <span
            className="hidden sm:inline text-xs whitespace-nowrap font-medium"
            style={{ color: globalTheme.accentText }}
          >
            {connected ? 'Экран в эфире' : 'Переподключение'}
          </span>
          {player.isCrossfading ? (
            <>
              <span aria-hidden="true" className="hidden md:inline text-[#918B80]">
                ·
              </span>
              <span
                className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
                style={{ color: globalTheme.accent }}
              >
                <Waves className="w-4 h-4" strokeWidth={1.5} />
                Плавное сведение
              </span>
            </>
          ) : null}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {beatSyncEnabled ? (
            <button
              type="button"
              onClick={() => setLiveMicEnabled((v) => !v)}
              title={
                beatPulse.liveMicError
                  ? beatPulse.liveMicError
                  : 'Слушать реальный бас колонок через микрофон для 100% попадания в бит'
              }
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                beatPulse.liveMicStatus === 'active'
                  ? 'border-[#E5A94C]/55 bg-[#E5A94C]/18 text-[#F4D19B]'
                  : beatPulse.liveMicStatus === 'error'
                    ? 'border-[#E5484D]/45 bg-[#E5484D]/12 text-[#F2B8B5]'
                    : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.09] text-[#EFE9DE]/90'
              }`}
            >
              {beatPulse.liveMicStatus === 'active' ? (
                <Mic className="w-4 h-4 beat-pump-strong" strokeWidth={1.5} />
              ) : (
                <Activity className="w-4 h-4" strokeWidth={1.5} style={{ color: globalTheme.accent }} />
              )}
              <span className="hidden md:inline">
                {beatPulse.liveMicStatus === 'active'
                  ? 'Живой бит'
                  : beatPulse.liveMicStatus === 'connecting'
                    ? 'Подключение'
                    : `Бит · ${effectiveBpm}`}
              </span>
            </button>
          ) : null}

          <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#AAA398] mr-1">
            {player.muted || effectiveVolume === 0 ? (
              <VolumeX className="w-4 h-4 text-[#918B80]" strokeWidth={1.5} />
            ) : (
              <Volume2 className="w-4 h-4" strokeWidth={1.5} style={{ color: globalTheme.accent }} />
            )}
            <span>{effectiveVolume}%</span>
          </div>

          <button
            type="button"
            onClick={toggleBrowserFullscreen}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-medium text-[#EFE9DE]/90 transition-colors whitespace-nowrap"
          >
            {isBrowserFullscreen ? (
              <Minimize className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <Maximize className="w-4 h-4" strokeWidth={1.5} />
            )}
            {isBrowserFullscreen ? 'Обычный вид' : 'На весь экран'}
          </button>

          <button
            type="button"
            onClick={onLeaveScreen}
            aria-label="Выйти из режима экрана"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium text-[#AAA398] hover:text-[#EFE9DE] hover:bg-white/[0.06] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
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
          <span className="text-[#EFE9DE] text-xs sm:text-sm">
            Нажмите один раз «Включить звук на экране» — дальше все треки и плавные переходы пойдут автоматически.
          </span>
          <button
            type="button"
            onClick={player.play}
            className="h-9 px-4 rounded-lg font-semibold text-xs text-[#161513] transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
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
  playerStyle,
  effectiveBpm,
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
  playerStyle: PlayerWidgetStyle;
  effectiveBpm: number;
}) {
  const statusLabel = !track
    ? density === 'compact'
      ? 'Ожидание'
      : 'Эфир готов'
    : isCrossfading
      ? 'Плавное сведение'
      : isPlaying
        ? 'Сейчас в эфире'
        : isBuffering
          ? 'Загрузка'
          : 'На паузе';

  const progressBar = track ? (
    <div className={`w-full ${density === 'large' || density === 'showcase' ? 'max-w-lg space-y-2' : 'space-y-1.5'} shrink-0`}>
      <div
        className={`w-full ${
          density === 'large' || density === 'showcase' ? 'h-2' : 'h-1.5'
        } rounded-full bg-white/[0.1] overflow-hidden`}
      >
        <div
          className="h-full w-full rounded-full origin-left will-change-transform transition-transform duration-150"
          style={{
            transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})`,
            background: `linear-gradient(90deg, ${theme.accent}, ${theme.accentSecondary})`,
          }}
        />
      </div>
      <div
        className={`flex items-center justify-between font-mono tabular-nums text-slate-400 ${
          density === 'compact' ? 'text-[11px]' : 'text-xs'
        }`}
      >
        <span>{formatTime(currentTime)}</span>
        <span>{duration > 0 ? formatTime(duration) : track.durationText || '—:—'}</span>
      </div>
    </div>
  ) : null;

  // STYLE 10: SUBWOOFER (Bass speaker cone pumping directly to --beat-scale-strong + live 5-band peak LEDs)
  if (playerStyle === 'subwoofer') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';
    const speakerDim = isShowcase
      ? 'w-56 h-56 sm:w-68 sm:h-68'
      : isLarge
        ? 'w-44 h-44 sm:w-56 sm:h-56'
        : density === 'medium'
          ? 'w-28 h-28 sm:w-32 sm:h-32'
          : 'w-20 h-20';
    const innerPad = isCompact ? 'inset-3' : density === 'medium' ? 'inset-4' : 'inset-7';
    const bandVars = ['--beat-bar-1', '--beat-bar-2', '--beat-bar-3', '--beat-bar-4', '--beat-bar-5'];

    return (
      <div
        className={`h-full flex flex-col justify-between gap-4 ${
          isLarge ? 'items-center text-center max-w-2xl mx-auto w-full py-2' : ''
        }`}
      >
        <div
          className={`my-auto w-full flex ${
            isLarge ? 'flex-col items-center gap-5' : 'items-center gap-4 sm:gap-5'
          }`}
        >
          <div className="relative flex items-center justify-center shrink-0">
            <div
              aria-hidden="true"
              className={`absolute -inset-3 rounded-full pointer-events-none ${
                isPlaying ? 'beat-pump-strong beat-glow-op' : 'opacity-20'
              }`}
              style={{
                background: `radial-gradient(circle, ${theme.accent}48 0%, ${theme.accentSecondary}22 52%, transparent 74%)`,
              }}
            />
            {/* Speaker chassis ring */}
            <div
              className={`relative ${speakerDim} rounded-full p-2.5 bg-[#080C12] border-2 shadow-2xl shadow-black/75 flex items-center justify-center`}
              style={{ borderColor: theme.ringBorder }}
            >
              {/* Concentric rubber surround ribs */}
              <div
                aria-hidden="true"
                className="absolute inset-2 rounded-full border border-white/[0.1]"
                style={{
                  background:
                    'repeating-radial-gradient(circle at center, #0d131d 0px, #0d131d 5px, #16202e 7px, #090d14 10px)',
                }}
              />
              {/* Pumping inner speaker cone with cover dome */}
              <div
                className={`absolute ${innerPad} rounded-full overflow-hidden border-2 shadow-xl shadow-black/70 ${
                  isPlaying ? 'beat-pump-strong' : ''
                }`}
                style={{ borderColor: theme.accent }}
              >
                <img
                  src={
                    track?.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl)
                      ? track.thumbnailUrl
                      : FALLBACK_DECK_ART
                  }
                  alt={track?.title ?? 'Сабвуфер'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-full ${isPlaying ? 'beat-glow-op' : 'opacity-0'}`}
                  style={{
                    boxShadow: `inset 0 0 18px ${theme.accent}`,
                  }}
                />
              </div>
            </div>
          </div>

          <div className={`min-w-0 flex-1 space-y-2 ${isLarge ? 'w-full px-2' : ''}`}>
            <div
              className={`flex items-center gap-2 text-xs text-slate-400 ${
                isLarge ? 'justify-center' : ''
              }`}
            >
              <span className="inline-flex items-end gap-1 h-4 shrink-0" aria-hidden="true">
                {bandVars.map((cssVar, idx) => (
                  <span
                    key={cssVar}
                    className="w-1 h-4 rounded-full origin-bottom"
                    style={{
                      backgroundColor: idx % 2 === 0 ? theme.accent : theme.accentSecondary,
                      transform: isPlaying ? `scaleY(var(${cssVar}, 0.35))` : 'scaleY(0.25)',
                    }}
                  />
                ))}
              </span>
              <span style={{ color: theme.accentText }} className="font-semibold truncate">
                {statusLabel}
              </span>
              {!isCompact ? (
                <span className="font-mono text-[11px] text-slate-400 shrink-0">
                  · {effectiveBpm} BPM
                </span>
              ) : null}
            </div>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-tight line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Ждём первый трек'}
            </h2>
            <p className="text-xs sm:text-base text-slate-300/90 font-medium truncate">
              {track ? track.artist : 'Выберите песню на пульте модератора'}
            </p>
          </div>
        </div>

        <div className={`w-full ${isLarge ? 'flex justify-center' : ''}`}>{progressBar}</div>
      </div>
    );
  }

  // STYLE 9: CD-JEWEL (Translucent jewel case with spinning holographic compact disc)
  if (playerStyle === 'cd-jewel') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';
    const caseDim = isShowcase
      ? 'w-60 h-56 sm:w-72 sm:h-64'
      : isLarge
        ? 'w-52 h-48 sm:w-64 sm:h-56'
        : density === 'medium'
          ? 'w-32 h-28 sm:w-36 sm:h-32'
          : 'w-22 h-20';
    const pausedClass = !isPlaying ? 'anim-paused' : '';

    return (
      <div
        className={`h-full flex flex-col justify-between gap-4 ${
          isLarge ? 'items-center text-center max-w-2xl mx-auto w-full py-2' : ''
        }`}
      >
        <div
          className={`my-auto w-full flex ${
            isLarge ? 'flex-col items-center gap-5' : 'items-center gap-4 sm:gap-5'
          }`}
        >
          <div className={`relative shrink-0 ${isPlaying ? 'beat-pump' : ''}`}>
            <div
              className={`relative ${caseDim} rounded-2xl border border-white/20 bg-white/[0.04] shadow-2xl shadow-black/60 flex overflow-hidden`}
            >
              {/* Left ribbed jewel spine */}
              <div
                aria-hidden="true"
                className="w-3.5 sm:w-4 h-full border-r border-white/15 flex flex-col justify-between py-2 px-0.5 shrink-0"
                style={{ backgroundColor: theme.tileBgSubtle }}
              >
                <span className="h-1 rounded-full bg-white/30" />
                <span className="h-1 rounded-full bg-white/30" />
                <span className="h-1 rounded-full bg-white/30" />
              </div>

              {/* Disc tray */}
              <div className="relative flex-1 flex items-center justify-center p-2.5 sm:p-3.5 overflow-hidden">
                <div
                  className={`relative w-full aspect-square max-h-full rounded-full vinyl-orbit ${pausedClass} border border-white/30 shadow-xl overflow-hidden`}
                  style={{ animationDuration: '9s' }}
                >
                  <img
                    src={
                      track?.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl)
                        ? track.thumbnailUrl
                        : FALLBACK_DECK_ART
                    }
                    alt={track?.title ?? 'CD'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-85"
                  />
                  {/* Iridescent CD specular reflection */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full opacity-45 mix-blend-screen"
                    style={{
                      background:
                        'conic-gradient(from 15deg, transparent 0deg, rgba(45,212,191,0.7) 40deg, rgba(244,114,182,0.65) 95deg, transparent 140deg, transparent 190deg, rgba(56,189,248,0.7) 240deg, rgba(251,191,36,0.55) 290deg, transparent 340deg)',
                    }}
                  />
                </div>
                {/* Translucent polycarbonate CD center ring */}
                <div
                  aria-hidden="true"
                  className="absolute w-[28%] aspect-square rounded-full bg-[#090E14]/90 border-4 border-white/35 flex items-center justify-center"
                >
                  <span
                    className="w-1/2 aspect-square rounded-full border"
                    style={{ borderColor: theme.accent }}
                  />
                </div>
                {/* Glass diagonal highlight */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(125deg, rgba(255,255,255,0.16) 0%, transparent 42%, transparent 100%)',
                  }}
                />
              </div>
            </div>
          </div>

          <div className={`min-w-0 flex-1 space-y-1.5 ${isLarge ? 'w-full px-2' : ''}`}>
            <div
              className={`flex items-center gap-2 text-xs text-slate-400 ${
                isLarge ? 'justify-center' : ''
              }`}
            >
              <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
              <span style={{ color: theme.accentText }} className="font-semibold truncate">
                {statusLabel}
              </span>
              {track && !isCompact ? (
                <span className="text-slate-400 truncate">· {track.providerLabel}</span>
              ) : null}
            </div>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-snug line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Компакт-диск готов'}
            </h2>
            <p className="text-xs sm:text-base text-slate-300/90 font-medium truncate">
              {track ? track.artist : 'Выберите трек на пульте модератора'}
            </p>
          </div>
        </div>

        <div className={`w-full ${isLarge ? 'flex justify-center' : ''}`}>{progressBar}</div>
      </div>
    );
  }

  // STYLE 8: CLUB-RADAR (Sweeping DJ radar oscilloscope + concentric rings + pulsing beat core)
  if (playerStyle === 'club-radar') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';
    const radarDim = isShowcase
      ? 'w-56 h-56 sm:w-68 sm:h-68'
      : isLarge
        ? 'w-44 h-44 sm:w-56 sm:h-56'
        : density === 'medium'
          ? 'w-28 h-28 sm:w-32 sm:h-32'
          : 'w-20 h-20';
    const pausedClass = !isPlaying ? 'anim-paused' : '';

    return (
      <div
        className={`h-full flex flex-col justify-between gap-4 ${
          isLarge ? 'items-center text-center max-w-2xl mx-auto w-full py-2' : ''
        }`}
      >
        <div
          className={`my-auto w-full flex ${
            isLarge ? 'flex-col items-center gap-5' : 'items-center gap-4 sm:gap-5'
          }`}
        >
          <div
            className={`relative ${radarDim} rounded-full border bg-[#060B12]/90 flex items-center justify-center shrink-0 overflow-hidden shadow-2xl shadow-black/70`}
            style={{ borderColor: theme.ringBorder }}
          >
            {/* Crosshair grid */}
            <span
              aria-hidden="true"
              className="absolute inset-x-0 top-1/2 h-[1px] opacity-20"
              style={{ backgroundColor: theme.accent }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-1/2 w-[1px] opacity-20"
              style={{ backgroundColor: theme.accent }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-[18%] rounded-full border opacity-25"
              style={{ borderColor: theme.accent }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-[34%] rounded-full border opacity-30"
              style={{ borderColor: theme.accentSecondary }}
            />
            {/* Rotating radar sweep cone */}
            <div
              aria-hidden="true"
              className={`fx-radar-sweep ${pausedClass} absolute inset-0 rounded-full`}
              style={{
                background: `conic-gradient(from 0deg, ${theme.accent}55 0deg, ${theme.accent}18 48deg, transparent 78deg, transparent 360deg)`,
              }}
            />
            {/* Beat-reactive radar blips */}
            <span
              aria-hidden="true"
              className={`absolute top-[22%] right-[26%] w-2 h-2 rounded-full ${
                isPlaying ? 'beat-glow-op' : 'opacity-25'
              }`}
              style={{ backgroundColor: theme.accent, boxShadow: `0 0 8px ${theme.accent}` }}
            />
            <span
              aria-hidden="true"
              className={`absolute bottom-[24%] left-[22%] w-1.5 h-1.5 rounded-full ${
                isPlaying ? 'beat-glow-op' : 'opacity-20'
              }`}
              style={{ backgroundColor: theme.accentSecondary }}
            />
            {/* Center circular cover */}
            <div
              className={`relative z-[1] w-[46%] h-[46%] rounded-full overflow-hidden border-2 shadow-lg ${
                isPlaying ? 'beat-pump' : ''
              }`}
              style={{ borderColor: theme.accent }}
            >
              <img
                src={
                  track?.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl)
                    ? track.thumbnailUrl
                    : FALLBACK_DECK_ART
                }
                alt={track?.title ?? 'Радар'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className={`min-w-0 flex-1 space-y-1.5 ${isLarge ? 'w-full px-2' : ''}`}>
            <div
              className={`flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-slate-400 ${
                isLarge ? 'justify-center' : ''
              }`}
            >
              <span style={{ color: theme.accent }}>{effectiveBpm} BPM</span>
              <span aria-hidden="true">//</span>
              <span className="truncate">{track?.providerLabel ?? 'STANDBY'}</span>
            </div>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-tight line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Радар эфира активен'}
            </h2>
            {!isCompact ? (
              <p className="text-xs sm:text-base text-slate-300/90 font-medium truncate">
                {track ? track.artist : 'Ожидание сигнала от модератора'}
              </p>
            ) : (
              <p className="text-xs text-slate-400 truncate">
                {track ? track.artist : 'Ожидание'}
              </p>
            )}
          </div>
        </div>

        <div className={`w-full ${isLarge ? 'flex justify-center' : ''}`}>{progressBar}</div>
      </div>
    );
  }

  // STYLE 7: EDITORIAL-COVER (Magazine poster split with bold cover card & live beat meter)
  if (playerStyle === 'editorial-cover') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';
    const bandVars = ['--beat-bar-1', '--beat-bar-2', '--beat-bar-3', '--beat-bar-4', '--beat-bar-5'];

    return (
      <div className="h-full flex flex-col justify-between gap-4 py-0.5">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${isPlaying ? 'beat-pump-strong' : 'opacity-40'}`}
              style={{ backgroundColor: theme.accent }}
            />
            <span
              className="text-[11px] font-mono uppercase tracking-[0.18em] font-semibold truncate"
              style={{ color: theme.accentText }}
            >
              {statusLabel}
            </span>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
            {effectiveBpm} BPM {track && !isCompact ? `· ${track.providerLabel}` : ''}
          </span>
        </div>

        <div
          className={`my-auto flex ${
            isCompact ? 'items-center gap-3' : isLarge ? 'flex-col sm:flex-row items-stretch gap-6' : 'items-center gap-4'
          } min-w-0`}
        >
          <div
            className={`relative rounded-2xl overflow-hidden border shadow-2xl shadow-black/60 shrink-0 ${
              isShowcase
                ? 'w-52 h-52 sm:w-64 sm:h-64'
                : isLarge
                  ? 'w-40 h-40 sm:w-52 sm:h-52'
                  : density === 'medium'
                    ? 'w-24 h-24 sm:w-28 sm:h-28'
                    : 'w-16 h-16'
            } ${isPlaying ? 'beat-pump' : ''}`}
            style={{ borderColor: theme.ringBorder }}
          >
            <img
              src={
                track?.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl)
                  ? track.thumbnailUrl
                  : FALLBACK_DECK_ART
              }
              alt={track?.title ?? 'Афиша'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-1/3"
              style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.65), transparent)' }}
            />
          </div>

          <div className="min-w-0 flex-1 flex flex-col justify-between gap-2.5 text-left">
            <div className="space-y-1.5">
              <h2
                className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-[1.06] line-clamp-3 ${
                  isShowcase
                    ? 'text-3xl sm:text-5xl'
                    : isLarge
                      ? 'text-2xl sm:text-4xl'
                      : density === 'medium'
                        ? 'text-xl sm:text-2xl'
                        : 'text-sm sm:text-base'
                }`}
              >
                {track ? track.title : 'Ждём первый трек'}
              </h2>
              <p
                className={`font-medium text-slate-300/85 truncate ${
                  isShowcase ? 'text-lg sm:text-xl' : isLarge ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
                }`}
              >
                {track ? track.artist : 'Выберите песню на пульте'}
              </p>
            </div>

            {!isCompact ? (
              <div className="flex items-end gap-1.5 h-6 pt-1" aria-hidden="true">
                {bandVars.map((cssVar, idx) => (
                  <span
                    key={cssVar}
                    className="flex-1 h-full rounded-sm origin-bottom"
                    style={{
                      background: `linear-gradient(to top, ${theme.accent}, ${theme.accentSecondary})`,
                      transform: isPlaying ? `scaleY(var(${cssVar}, 0.25))` : 'scaleY(0.2)',
                      opacity: idx % 2 === 0 ? 0.9 : 0.65,
                    }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="w-full">{progressBar}</div>
      </div>
    );
  }

  // STYLE 6: AURORA-ORB (Orbital glowing rings spinning around luminous artwork core)
  if (playerStyle === 'aurora-orb') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';
    const pausedClass = !isPlaying ? 'anim-paused' : '';

    return (
      <div
        className={`h-full flex flex-col justify-between gap-4 ${
          isLarge ? 'items-center text-center max-w-2xl mx-auto w-full py-2' : ''
        }`}
      >
        <div
          className={`my-auto w-full flex ${
            density === 'medium' || isCompact
              ? 'items-center gap-4 sm:gap-5'
              : 'flex-col items-center justify-center gap-5'
          }`}
        >
          <OrbitCoverStage
            thumbnailUrl={track?.thumbnailUrl ?? null}
            title={track?.title ?? 'Эфир'}
            isPlaying={isPlaying}
            size={isShowcase ? 'showcase' : isLarge ? 'large' : density === 'medium' ? 'medium' : 'mini'}
            theme={theme}
          />

          <div className={`min-w-0 flex-1 space-y-1.5 ${isLarge ? 'w-full px-2' : ''}`}>
            <div
              className={`flex items-center gap-2 text-xs text-slate-400 ${
                isLarge ? 'justify-center' : ''
              }`}
            >
              <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
              <span style={{ color: theme.accentText }} className="font-semibold truncate">
                {statusLabel}
              </span>
              {track && !isCompact ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{track.providerLabel}</span>
                </>
              ) : null}
            </div>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-snug line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Ждём первый трек'}
            </h2>
            <p
              className={`font-medium text-slate-300/90 truncate ${
                isShowcase ? 'text-lg sm:text-xl' : isLarge ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
              }`}
            >
              {track ? track.artist : 'Выберите песню на пульте модератора'}
            </p>
          </div>
        </div>

        <div className={`w-full ${isLarge ? 'flex justify-center' : ''}`}>
          <div className={`relative w-full ${isLarge ? 'max-w-lg' : ''}`}>
            {progressBar}
          </div>
        </div>
      </div>
    );
  }

  // STYLE 5: PRISM-STAGE (Concert spotlight artwork + tri-color wide spectrum + bright energy bars)
  if (playerStyle === 'prism-stage') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';
    const pausedClass = !isPlaying ? 'anim-paused' : '';

    return (
      <div className="h-full flex flex-col justify-between gap-3.5 py-0.5">
        <div className="flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-300 min-w-0">
            <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
            <span style={{ color: theme.accentText }} className="font-semibold truncate">
              {statusLabel}
            </span>
            {track && !isCompact ? (
              <>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="text-slate-400 truncate">{track.providerLabel}</span>
              </>
            ) : null}
          </div>
          <span
            aria-hidden="true"
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${isPlaying ? 'screen-ring' : 'opacity-30'}`}
            style={{ backgroundColor: theme.accent }}
          />
        </div>

        <div
          className={`my-auto flex ${
            isCompact ? 'items-center gap-3' : isLarge ? 'flex-col sm:flex-row items-center gap-6' : 'items-center gap-4 sm:gap-5'
          } min-w-0`}
        >
          <div className={`relative shrink-0 ${isPlaying && !isCompact ? 'fx-float-gentle' : ''} ${pausedClass}`}>
            <div
              aria-hidden="true"
              className="absolute -inset-2 rounded-2xl opacity-65 pointer-events-none"
              style={{
                background: `linear-gradient(135deg, ${theme.accent}55, ${theme.accentSecondary}44, #F472B633)`,
              }}
            />
            <div
              className={`relative rounded-2xl overflow-hidden border border-white/20 shadow-2xl shadow-black/60 ${
                isShowcase
                  ? 'w-44 h-44 sm:w-52 sm:h-52'
                  : isLarge
                    ? 'w-36 h-36 sm:w-44 sm:h-44'
                    : density === 'medium'
                      ? 'w-24 h-24 sm:w-28 sm:h-28'
                      : 'w-16 h-16'
              }`}
            >
              <img
                src={
                  track?.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl)
                    ? track.thumbnailUrl
                    : FALLBACK_DECK_ART
                }
                alt={track?.title ?? 'Сцена'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-2 w-full">
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-tight line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Эфир готов к музыке'}
            </h2>
            <p
              className={`text-slate-300/90 font-medium truncate ${
                isShowcase ? 'text-lg sm:text-xl' : isLarge ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
              }`}
            >
              {track ? track.artist : 'Выберите песню на пульте модератора'}
            </p>
            <div className="pt-1">
              <WideSpectrumBars
                playing={isPlaying}
                accent={theme.accent}
                accentSecondary={theme.accentSecondary}
                count={isCompact ? 10 : isLarge ? 20 : 14}
                tall={isLarge}
                multicolor
              />
            </div>
          </div>
        </div>

        <div className="w-full">{progressBar}</div>
      </div>
    );
  }

  // STYLE 4: MINIMAL-WAVE (Oversized architectural typography + 18-bar multicolor GPU spectrum)
  if (playerStyle === 'minimal-wave') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    return (
      <div className="h-full flex flex-col justify-between gap-4 py-1">
        <div className="flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <TrackCover
              src={track?.thumbnailUrl ?? null}
              alt={track?.title ?? 'Эфир'}
              className={`${isLarge ? 'w-12 h-12' : 'w-9 h-9'} rounded-xl border border-white/15 shrink-0`}
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate" style={{ color: theme.accentText }}>
                {statusLabel}
              </p>
              {track ? (
                <p className="text-[11px] text-slate-400 truncate">{track.providerLabel}</p>
              ) : null}
            </div>
          </div>
          <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
        </div>

        <div className="my-auto space-y-2.5 min-w-0">
          <h1
            className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-[1.08] line-clamp-2 ${
              isShowcase
                ? 'text-4xl sm:text-6xl'
                : isLarge
                  ? 'text-3xl sm:text-5xl'
                  : density === 'medium'
                    ? 'text-2xl sm:text-3xl'
                    : 'text-base sm:text-lg'
            }`}
          >
            {track ? track.title : 'Ждём первый трек'}
          </h1>
          <p
            className={`font-medium text-slate-400 truncate ${
              isShowcase ? 'text-xl sm:text-2xl' : isLarge ? 'text-base sm:text-xl' : 'text-xs sm:text-sm'
            }`}
          >
            {track ? track.artist : 'Подключите музыку на пульте модератора'}
          </p>

          {/* 18-bar GPU-composited multicolor wave spectrum */}
          <div className="pt-2">
            <WideSpectrumBars
              playing={isPlaying}
              accent={theme.accent}
              accentSecondary={theme.accentSecondary}
              count={density === 'compact' ? 10 : isLarge ? 18 : 14}
              tall={isLarge}
              multicolor
            />
          </div>
        </div>

        <div className="w-full">{progressBar}</div>
      </div>
    );
  }

  // STYLE 3: CASSETTE DECK (Dual spinning reels + tape window + studio label)
  if (playerStyle === 'cassette') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    return (
      <div
        className={`h-full flex flex-col justify-between gap-4 ${
          isLarge ? 'items-center justify-center max-w-2xl mx-auto w-full py-2' : ''
        }`}
      >
        <div className={`w-full flex ${density === 'medium' ? 'items-center gap-5 my-auto' : 'flex-col items-center gap-4 my-auto'}`}>
          <CassetteDeckVisual
            title={track ? track.title : 'ЭФИР · C-90'}
            artist={track ? track.artist : 'Ожидание трека'}
            providerLabel={track?.providerLabel ?? 'HI-FI'}
            isPlaying={isPlaying}
            density={density}
            theme={theme}
          />

          <div
            className={`min-w-0 space-y-1.5 ${
              density === 'medium' ? 'flex-1 text-left' : 'w-full text-center'
            }`}
          >
            <div
              className={`flex items-center gap-2 text-xs text-slate-400 ${
                density === 'medium' ? 'justify-start' : 'justify-center'
              }`}
            >
              <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
              <span style={{ color: theme.accentText }} className="font-medium truncate">
                {statusLabel}
              </span>
            </div>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-snug line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-4xl'
                  : isLarge
                    ? 'text-2xl sm:text-3xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Эфир свободен'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 truncate">
              {track ? track.artist : 'Выберите песню на пульте'}
            </p>
          </div>
        </div>

        <div className="w-full flex justify-center">{progressBar}</div>
      </div>
    );
  }

  // STYLE 2: COVER-CARD (Floating luminous album poster + glowing aura)
  if (playerStyle === 'cover-card') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const pausedClass = !isPlaying ? 'anim-paused' : '';
    const coverDim = isShowcase
      ? 'w-60 h-60 sm:w-72 sm:h-72'
      : isLarge
        ? 'w-48 h-48 sm:w-60 sm:h-60'
        : density === 'medium'
          ? 'w-28 h-28 sm:w-36 sm:h-36'
          : 'w-20 h-20 sm:w-24 sm:h-24';

    if (density === 'compact' || density === 'medium') {
      return (
        <div className="h-full flex flex-col justify-between gap-3.5">
          <div className="flex items-center gap-4 sm:gap-5 my-auto min-w-0">
            <div className={`relative shrink-0 ${isPlaying ? 'fx-float-gentle' : ''} ${pausedClass}`}>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-2 rounded-2xl opacity-70"
                style={{
                  background: `radial-gradient(circle, ${theme.accent}44, ${theme.accentSecondary}22, transparent 72%)`,
                }}
              />
              <div
                className={`relative ${coverDim} rounded-2xl p-1 border shrink-0 shadow-2xl shadow-black/50`}
                style={{
                  borderColor: theme.ringBorder,
                  backgroundColor: theme.tileBgSubtle,
                }}
              >
                <img
                  src={
                    track?.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl)
                      ? track.thumbnailUrl
                      : FALLBACK_DECK_ART
                  }
                  alt={track?.title ?? 'Обложка'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover rounded-xl"
                />
              </div>
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
                <span style={{ color: theme.accentText }} className="font-medium truncate">
                  {statusLabel}
                </span>
              </div>
              <h2
                className={`font-[var(--font-display)] font-semibold text-slate-50 leading-snug line-clamp-2 ${
                  density === 'medium' ? 'text-xl sm:text-2xl' : 'text-sm sm:text-base'
                }`}
              >
                {track ? track.title : 'Эфир свободен'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 truncate">
                {track ? `${track.artist} · ${track.providerLabel}` : 'Выберите песню'}
              </p>
            </div>
          </div>
          {progressBar}
        </div>
      );
    }

    return (
      <div className="h-full flex flex-col items-center justify-center text-center gap-6 max-w-2xl mx-auto w-full py-2">
        <div className={`relative ${isPlaying ? 'fx-float-gentle' : ''} ${pausedClass}`}>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-4 rounded-[34px] opacity-80"
            style={{
              background: `radial-gradient(circle, ${theme.accent}40, ${theme.accentSecondary}26, transparent 74%)`,
            }}
          />
          <div
            className={`relative ${coverDim} rounded-[26px] p-2 border shadow-2xl shadow-black/60 overflow-hidden`}
            style={{
              borderColor: theme.ringBorder,
              background: `linear-gradient(145deg, ${theme.tileBgSubtle}, rgba(0,0,0,0.5))`,
            }}
          >
            <img
              src={
                track?.thumbnailUrl && isSafeHttpUrl(track.thumbnailUrl)
                  ? track.thumbnailUrl
                  : FALLBACK_DECK_ART
              }
              alt={track?.title ?? 'Обложка'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover rounded-[18px]"
            />
          </div>
        </div>

        <div className="space-y-2 w-full px-2">
          <div className="flex items-center justify-center gap-2.5 text-xs text-slate-400">
            <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
            <span style={{ color: theme.accentText }} className="font-medium">
              {statusLabel}
            </span>
            {track ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{track.providerLabel}</span>
              </>
            ) : null}
          </div>

          <h1
            className={`font-[var(--font-display)] font-semibold tracking-tight text-slate-50 leading-tight line-clamp-2 ${
              isShowcase ? 'text-3xl sm:text-5xl' : 'text-2xl sm:text-4xl'
            }`}
          >
            {track ? track.title : 'Ждём первый трек'}
          </h1>

          <p
            className={`text-slate-400 font-medium truncate ${
              isShowcase ? 'text-base sm:text-xl' : 'text-sm sm:text-lg'
            }`}
          >
            {track ? track.artist : 'Подключите музыку на пульте модератора'}
          </p>
        </div>

        {progressBar}
      </div>
    );
  }

  // STYLE 1 (DEFAULT): VINYL DISC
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
                {statusLabel}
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
        {progressBar}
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
                {statusLabel}
              </span>
              {track ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{track.providerLabel}</span>
                </>
              ) : null}
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-50 leading-snug line-clamp-2">
              {track ? track.title : 'Эфир свободен'}
            </h2>
            <p className="text-sm text-slate-400 truncate">
              {track ? track.artist : 'Выберите песню на пульте модератора'}
            </p>
          </div>
        </div>
        {progressBar}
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
            {statusLabel}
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
          } font-semibold tracking-tight text-slate-50 leading-tight line-clamp-2`}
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

      {progressBar}
    </div>
  );
}

function CassetteDeckVisual({
  title,
  artist,
  providerLabel,
  isPlaying,
  density,
  theme,
}: {
  title: string;
  artist: string;
  providerLabel: string;
  isPlaying: boolean;
  density: TileDensity;
  theme: ScreenThemeTokens;
}) {
  const isCompact = density === 'compact';
  const isLarge = density === 'large' || density === 'showcase';
  const shellSize = isLarge
    ? 'w-full max-w-[330px] px-5 py-4'
    : density === 'medium'
      ? 'w-[196px] px-3 py-2.5 shrink-0'
      : 'w-full max-w-[180px] px-2.5 py-2';

  const reelDim = isLarge ? 'w-12 h-12' : isCompact ? 'w-7 h-7' : 'w-8 h-8';

  return (
    <div
      className={`relative rounded-2xl border bg-black/55 shadow-2xl shadow-black/50 ${shellSize}`}
      style={{ borderColor: theme.ringBorder }}
    >
      {/* Corner Screws */}
      <span aria-hidden="true" className="absolute top-2 left-2 w-1.5 h-1.5 rounded-full bg-white/25" />
      <span aria-hidden="true" className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-white/25" />
      <span aria-hidden="true" className="absolute bottom-2 left-2 w-1.5 h-1.5 rounded-full bg-white/25" />
      <span aria-hidden="true" className="absolute bottom-2 right-2 w-1.5 h-1.5 rounded-full bg-white/25" />

      {/* Printed Studio Label Strip */}
      <div
        className="rounded-xl px-3 py-1.5 mb-3 border text-left"
        style={{
          backgroundColor: theme.tileBgSubtle,
          borderColor: theme.tileBorder,
        }}
      >
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider">
          <span style={{ color: theme.accentText }}>SIDE A</span>
          <span className="text-slate-400 truncate">{providerLabel}</span>
        </div>
        {!isCompact ? (
          <p className="text-xs font-semibold text-slate-100 truncate mt-0.5">
            {artist} — {title}
          </p>
        ) : null}
      </div>

      {/* Translucent Tape Window with Dual Spinning Reels */}
      <div className="rounded-xl bg-[#06090E] border border-white/[0.1] px-4 py-2.5 flex items-center justify-between gap-3">
        {[0, 1].map((reelIdx) => (
          <div
            key={reelIdx}
            className={`${reelDim} rounded-full border-2 flex items-center justify-center vinyl-orbit ${
              !isPlaying ? 'anim-paused' : ''
            }`}
            style={{
              borderColor: theme.accent,
              animationDuration: reelIdx === 0 ? '4.2s' : '3.6s',
            }}
          >
            <div className="w-2.5 h-2.5 rounded-full bg-[#06090E] border border-white/40 relative">
              <span
                aria-hidden="true"
                className="absolute -top-2 left-1/2 -translate-x-1/2 w-[2px] h-1.5 bg-white/60"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-[2px] h-1.5 bg-white/60"
              />
            </div>
          </div>
        ))}

        {/* Animated Tape Bridge Shimmer Indicator */}
        <div className="relative flex-1 h-2.5 rounded-full bg-white/[0.06] overflow-hidden border border-white/[0.08]">
          <div
            className="h-full w-full rounded-full opacity-55"
            style={{ background: `linear-gradient(90deg, ${theme.accent}, ${theme.accentSecondary})` }}
          />
          <div
            className={`fx-tape-ribbon ${!isPlaying ? 'anim-paused' : ''} absolute inset-y-0 left-0 w-1/2 rounded-full opacity-75`}
            style={{
              background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.65), transparent)',
            }}
          />
        </div>
      </div>
    </div>
  );
}

function OrbitCoverStage({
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
  const pausedClass = !isPlaying ? 'anim-paused' : '';
  const dim =
    size === 'showcase'
      ? 'w-52 h-52 sm:w-64 sm:h-64'
      : size === 'large'
        ? 'w-44 h-44 sm:w-52 sm:h-52'
        : size === 'medium'
          ? 'w-24 h-24 sm:w-28 sm:h-28'
          : 'w-16 h-16';

  return (
    <div className={`relative flex items-center justify-center shrink-0 ${size === 'mini' ? 'p-2' : 'p-3'}`}>
      {/* Multi-color soft aura behind core */}
      <div
        aria-hidden="true"
        className={`fx-aurora-a ${pausedClass} absolute inset-0 rounded-full`}
        style={{
          background: `radial-gradient(circle, ${theme.accent}44 0%, ${theme.accentSecondary}24 45%, transparent 72%)`,
        }}
      />

      {/* Outer clockwise dashed orbital ring with glowing node */}
      <div
        aria-hidden="true"
        className={`fx-orb-cw ${pausedClass} absolute inset-0 rounded-full border border-dashed`}
        style={{ borderColor: `${theme.accent}70` }}
      >
        <span
          className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full"
          style={{ backgroundColor: theme.accent }}
        />
      </div>

      {/* Middle counter-clockwise dual-hue orbital ring */}
      {size !== 'mini' ? (
        <div
          aria-hidden="true"
          className={`fx-orb-ccw ${pausedClass} absolute inset-1.5 rounded-full border`}
          style={{ borderColor: `${theme.accentSecondary}55` }}
        >
          <span
            className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full"
            style={{ backgroundColor: '#F472B6' }}
          />
          <span
            className="absolute top-1/2 -right-1 -translate-y-1/2 w-2 h-2 rounded-full"
            style={{ backgroundColor: theme.accentSecondary }}
          />
        </div>
      ) : null}

      {/* Core framed artwork circle */}
      <div
        className={`relative ${dim} rounded-full p-1.5 bg-[#090E14] border shadow-2xl shadow-black/60 ${
          isPlaying ? 'beat-pump' : ''
        }`}
        style={{ borderColor: theme.ringBorder }}
      >
        <img
          src={thumbnailUrl && isSafeHttpUrl(thumbnailUrl) ? thumbnailUrl : FALLBACK_DECK_ART}
          alt={title}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover rounded-full"
        />
      </div>
    </div>
  );
}

function WideSpectrumBars({
  playing,
  accent,
  accentSecondary,
  count,
  tall,
  multicolor = false,
}: {
  playing: boolean;
  accent: string;
  accentSecondary: string;
  count: number;
  tall: boolean;
  multicolor?: boolean;
}) {
  const bars = Array.from({ length: count }, (_, i) => {
    const wave = Math.sin((i / Math.max(1, count - 1)) * Math.PI);
    const heightPct = Math.round(35 + wave * 65);
    const delayMs = ((i * 95) % 480) + 'ms';
    return { heightPct, delayMs, band: i % 3 };
  });

  return (
    <div
      aria-hidden="true"
      className={`w-full flex items-end gap-1.5 ${tall ? 'h-16 sm:h-20' : 'h-10'}`}
    >
      {bars.map((bar, idx) => (
        <span
          key={idx}
          className={`flex-1 rounded-full ${playing ? 'eq-bar' : 'eq-bar-paused'}`}
          style={{
            height: `${bar.heightPct}%`,
            background: multicolor
              ? bar.band === 0
                ? `linear-gradient(to top, ${accent}, ${accentSecondary})`
                : bar.band === 1
                  ? `linear-gradient(to top, ${accentSecondary}, #F472B6)`
                  : `linear-gradient(to top, ${accent}, #38BDF8)`
              : bar.band === 0
                ? accentSecondary
                : accent,
            opacity: playing ? 0.92 : 0.3,
            ...(playing ? { animationDelay: bar.delayMs } : {}),
          }}
        />
      ))}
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

  const labelScale = size === 'mini' ? 'inset-3.5' : size === 'medium' ? 'inset-5' : 'inset-7';
  const spindle =
    size === 'mini' ? 'w-3.5 h-3.5' : size === 'medium' ? 'w-5 h-5' : 'w-7 h-7';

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

      {/* Luminous colored aura behind vinyl record */}
      <div
        aria-hidden="true"
        className={`fx-aurora-a ${!isPlaying ? 'anim-paused opacity-20' : ''} absolute -inset-3 rounded-full pointer-events-none`}
        style={{
          background: `radial-gradient(circle, ${theme.accent}42, ${theme.accentSecondary}18 55%, transparent 75%)`,
        }}
      />

      <div
        className={`relative ${dim} rounded-full p-1 bg-[#070A0F] border border-white/[0.14] shadow-2xl shadow-black/70 overflow-hidden ${
          isPlaying ? 'beat-pump' : ''
        }`}
      >
        {/* Grooved LP Vinyl Texture + Glossy Sheen + Center Label Artwork */}
        <div
          className={`relative w-full h-full rounded-full vinyl-orbit ${
            !isPlaying ? 'anim-paused' : ''
          }`}
          style={{
            background:
              'repeating-radial-gradient(circle at center, #0d1219 0px, #0d1219 3px, #171f2b 4px, #0b0f15 6px)',
          }}
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full opacity-35"
            style={{
              background:
                'conic-gradient(from 35deg, transparent 0deg, rgba(255,255,255,0.22) 28deg, transparent 70deg, transparent 180deg, rgba(255,255,255,0.16) 215deg, transparent 255deg)',
            }}
          />
          <div
            className={`absolute ${labelScale} rounded-full overflow-hidden border-2 shadow-inner`}
            style={{ borderColor: theme.ringBorder }}
          >
            <img
              src={thumbnailUrl && isSafeHttpUrl(thumbnailUrl) ? thumbnailUrl : FALLBACK_DECK_ART}
              alt={title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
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
