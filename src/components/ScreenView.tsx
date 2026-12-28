import {
  Activity,
  Disc3,
  ListMusic,
  LogOut,
  Maximize,
  Mic,
  Minimize,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAdaptiveTrackPalette } from '../hooks/useAdaptiveTrackPalette';
import { useBeatPulse } from '../hooks/useBeatPulse';
import { useGaplessPlayer } from '../hooks/useGaplessPlayer';
import { fetchTrackBpm, formatTime, isSafeHttpUrl } from '../lib/api';
import {
  isTauriDesktop,
  toggleNativeScreenFullscreen,
  useServerRuntimeConfig,
} from '../lib/desktop';
import {
  DEFAULT_SCREEN_LAYOUT,
  applyAdaptivePaletteToTheme,
  deriveAutoTrackBpm,
  mixHex,
  normalizeWindowEffectsMap,
  normalizeWindowFramesMap,
  resolveThemeTokens,
  rgbaFromHex,
  type ScreenThemeTokens,
} from '../shared/screenThemes';
import {
  DEFAULT_SCREEN_EFFECTS,
  DEFAULT_SCREEN_WIDGET_STYLES,
  DEFAULT_SCREEN_WINDOW_EFFECT_COLORS,
  type PartyReactionEvent,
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
  reactions?: PartyReactionEvent[];
  onTelemetry: (telemetry: PlaybackTelemetry) => void;
  onTrackEnded: (trackId: string) => void;
  onLeaveScreen: () => void;
}

type TileDensity = 'showcase' | 'large' | 'medium' | 'compact';

export function ScreenView({
  room,
  connected: _connected,
  incomingCommand,
  reactions = [],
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

  // Smoothly crossfade-skip when guest skip-vote threshold is reached
  const lastSmoothSkipKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const sv = room.skipVote;
    if (!track || !sv?.triggeredAt || sv.trackId !== track.id) return;
    const key = `${track.id}:${sv.triggeredAt}`;
    if (lastSmoothSkipKeyRef.current === key) return;
    lastSmoothSkipKeyRef.current = key;
    player.triggerSmoothSkip();
  }, [track, room.skipVote?.triggeredAt, room.skipVote?.trackId, player]);

  useEffect(() => {
    const onFsChange = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const serverConfig = useServerRuntimeConfig();

  const toggleBrowserFullscreen = async () => {
    try {
      if (isTauriDesktop()) {
        const nextFs = await toggleNativeScreenFullscreen();
        setIsBrowserFullscreen(nextFs);
        return;
      }
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore fullscreen permission refusal
    }
  };

  const guestJoinUrl = `${serverConfig.publicOrigin}/?join=${encodeURIComponent(room.code)}`;
  const safeDuration = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0;
  const safeCurrentTime =
    safeDuration > 0
      ? Math.min(Math.max(0, Number.isFinite(player.currentTime) ? player.currentTime : 0), safeDuration)
      : Math.max(0, Number.isFinite(player.currentTime) ? player.currentTime : 0);
  const progressPct = safeDuration > 0 ? Math.min(100, (safeCurrentTime / safeDuration) * 100) : 0;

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
                    } ${lyricsStyle === 'book' ? 'border-l-2 pl-3' : ''} text-[#F5F5F7]/90 font-[var(--font-display)]`}
                  >
                    {line}
                  </p>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-full flex items-center justify-center">
              <Disc3 className="w-7 h-7 opacity-30" strokeWidth={1.5} style={{ color: theme.accent }} />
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
            ? 8
            : density === 'medium'
              ? 5
              : 4
          : density === 'large' || density === 'showcase'
            ? 6
            : density === 'medium'
              ? 4
              : 3;

      return (
        <div className="h-full flex flex-col min-h-0">
          {room.queue.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <ListMusic className="w-6 h-6 opacity-30" strokeWidth={1.5} style={{ color: theme.accent }} />
            </div>
          ) : queueStyle === 'cards' ? (
            <ul className="flex-1 overflow-y-auto space-y-2.5 pr-0.5 flex flex-col justify-center">
              {room.queue.slice(0, maxItems).map((item, idx) => {
                const isUpNext = idx === 0;
                return (
                  <li
                    key={`${item.id}-${isUpNext ? 'lead' : 'item'}`}
                    className={`screen-queue-item relative overflow-hidden rounded-2xl border flex items-center gap-3 transition-colors duration-200 ${
                      isUpNext ? 'p-3' : 'px-3 py-2'
                    }`}
                    style={{
                      ['--q-delay' as string]: `${Math.min(idx, 5) * 45}ms`,
                      backgroundColor: isUpNext ? theme.tileBgSubtle : 'rgba(6, 6, 7, 0.45)',
                      borderColor: isUpNext ? theme.ringBorder : 'rgba(245, 245, 247, 0.08)',
                      boxShadow: isUpNext ? 'inset 0 1px 0 rgba(245, 245, 247, 0.08)' : undefined,
                    }}
                  >
                    {isUpNext && player.isPlaying ? (
                      <div
                        aria-hidden="true"
                        className="fx-spotlight-sweep pointer-events-none absolute -inset-y-4 left-0 w-1/2 opacity-35"
                        style={{
                          background: `linear-gradient(90deg, transparent, ${rgbaFromHex(theme.accent, 0.16)}, transparent)`,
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
                          : 'w-9 h-9'
                      } rounded-xl shrink-0`}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`${
                          isUpNext ? 'text-sm font-semibold' : 'text-xs sm:text-sm font-medium'
                        } text-[#F5F5F7] truncate`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs text-[#A6A6AE] truncate">{item.artist}</p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#7C7C85] shrink-0">
                      {item.durationText || `${idx + 1}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : queueStyle === 'minimal' ? (
            <ul className="flex-1 overflow-y-auto divide-y divide-[#F5F5F7]/[0.07] flex flex-col justify-center">
              {room.queue.slice(0, maxItems).map((item, idx) => (
                <li
                  key={`${item.id}-${idx === 0 ? 'lead' : 'item'}`}
                  className="screen-queue-item py-2.5 flex items-baseline justify-between gap-3"
                  style={{ ['--q-delay' as string]: `${Math.min(idx, 5) * 40}ms` }}
                >
                  <div className="flex items-baseline gap-3 min-w-0">
                    <span
                      className="text-xs font-mono tabular-nums font-medium w-4 shrink-0"
                      style={{ color: idx === 0 ? theme.accent : '#7C7C85' }}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-xs sm:text-sm truncate ${
                          idx === 0 ? 'font-semibold text-[#F5F5F7]' : 'font-medium text-[#F5F5F7]/85'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs text-[#A6A6AE] truncate">{item.artist}</p>
                    </div>
                  </div>
                  {item.durationText ? (
                    <span className="text-xs font-mono tabular-nums text-[#7C7C85] shrink-0">
                      {item.durationText}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : queueStyle === 'timeline' ? (
            <ul className="relative flex-1 overflow-y-auto space-y-2.5 pl-5 pr-0.5 flex flex-col justify-center">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-2 top-3 bottom-3 w-[2px] rounded-full opacity-35"
                style={{
                  background: `linear-gradient(180deg, ${theme.accent}, ${theme.accentSecondary}, transparent)`,
                }}
              />
              {room.queue.slice(0, maxItems).map((item, idx) => {
                const isUpNext = idx === 0;
                return (
                  <li
                    key={`${item.id}-${isUpNext ? 'lead' : 'item'}`}
                    className="screen-queue-item relative flex items-center gap-2.5"
                    style={{ ['--q-delay' as string]: `${Math.min(idx, 5) * 45}ms` }}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[18px] w-3 h-3 rounded-full border-2 ${
                        isUpNext && player.isPlaying ? 'beat-pump-strong' : ''
                      }`}
                      style={{
                        backgroundColor: isUpNext ? theme.accent : '#060607',
                        borderColor: isUpNext ? theme.accentText : theme.tileBorder,
                      }}
                    />
                    <div
                      className="flex-1 min-w-0 rounded-2xl border px-3 py-2 flex items-center gap-2.5 transition-colors duration-200"
                      style={{
                        backgroundColor: isUpNext ? theme.tileBgSubtle : 'rgba(6, 6, 7, 0.45)',
                        borderColor: isUpNext ? theme.ringBorder : 'rgba(245, 245, 247, 0.08)',
                      }}
                    >
                      <TrackCover
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className={`${density === 'compact' ? 'w-8 h-8' : 'w-9 h-9'} rounded-xl shrink-0`}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate ${
                            isUpNext ? 'text-sm font-semibold text-[#F5F5F7]' : 'text-xs font-medium text-[#F5F5F7]/85'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-xs text-[#A6A6AE] truncate">{item.artist}</p>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#7C7C85] shrink-0">
                        {item.durationText || `${idx + 1}`}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : queueStyle === 'vinyl-stack' ? (
            <ul className="flex-1 overflow-y-auto space-y-2.5 pr-0.5 flex flex-col justify-center">
              {room.queue.slice(0, maxItems).map((item, idx) => {
                const isUpNext = idx === 0;
                return (
                  <li
                    key={`${item.id}-${isUpNext ? 'lead' : 'item'}`}
                    className="screen-queue-item rounded-2xl border px-3 py-2 flex items-center gap-3 transition-colors duration-200"
                    style={{
                      ['--q-delay' as string]: `${Math.min(idx, 5) * 45}ms`,
                      backgroundColor: isUpNext ? theme.tileBgSubtle : 'rgba(6, 6, 7, 0.45)',
                      borderColor: isUpNext ? theme.ringBorder : 'rgba(245, 245, 247, 0.08)',
                    }}
                  >
                    <div className="relative shrink-0 pr-3">
                      <span
                        aria-hidden="true"
                        className={`absolute right-0.5 top-1/2 -translate-y-1/2 ${
                          density === 'compact' ? 'w-7 h-7' : 'w-9 h-9'
                        } rounded-full border border-[#F5F5F7]/15 flex items-center justify-center ${
                          isUpNext && player.isPlaying ? 'vinyl-orbit' : ''
                        }`}
                        style={{
                          background:
                            'repeating-radial-gradient(circle at center, #0b0b0d 0px, #0b0b0d 2px, #1c1c20 3px, #060607 5px)',
                        }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: isUpNext ? theme.accent : '#7C7C85' }}
                        />
                      </span>
                      <TrackCover
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className={`relative z-[1] ${
                          density === 'compact' ? 'w-8 h-8' : 'w-10 h-10'
                        } rounded-xl border border-[#F5F5F7]/15 shadow-md shadow-black/50`}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate ${
                          isUpNext ? 'text-xs sm:text-sm font-semibold text-[#F5F5F7]' : 'text-xs font-medium text-[#F5F5F7]/90'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs text-[#A6A6AE] truncate">{item.artist}</p>
                    </div>
                    <span
                      className="text-xs font-mono tabular-nums font-semibold shrink-0"
                      style={{ color: isUpNext ? theme.accentText : '#7C7C85' }}
                    >
                      {idx + 1}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="flex-1 overflow-y-auto space-y-2 pr-0.5 flex flex-col justify-center">
              {room.queue.slice(0, maxItems).map((item, idx) => {
                const isUpNext = idx === 0;
                return (
                  <li
                    key={`${item.id}-${isUpNext ? 'lead' : 'item'}`}
                    className={`screen-queue-item rounded-2xl border flex items-center gap-3 transition-colors duration-200 ${
                      isUpNext ? 'px-3 py-2.5' : 'px-3 py-2'
                    }`}
                    style={{
                      ['--q-delay' as string]: `${Math.min(idx, 5) * 45}ms`,
                      backgroundColor: isUpNext ? theme.tileBgSubtle : 'rgba(6, 6, 7, 0.42)',
                      borderColor: isUpNext ? theme.ringBorder : 'rgba(245, 245, 247, 0.08)',
                      boxShadow: isUpNext ? 'inset 0 1px 0 rgba(245, 245, 247, 0.08)' : undefined,
                    }}
                  >
                    <span
                      className="text-xs font-mono tabular-nums font-medium w-4 text-right shrink-0"
                      style={{ color: isUpNext ? theme.accentText : '#7C7C85' }}
                    >
                      {idx + 1}
                    </span>
                    <TrackCover
                      src={item.thumbnailUrl}
                      alt={item.title}
                      className={`${
                        isUpNext
                          ? density === 'compact'
                            ? 'w-9 h-9'
                            : 'w-11 h-11'
                          : density === 'compact'
                            ? 'w-8 h-8'
                            : 'w-9 h-9'
                      } rounded-xl shrink-0`}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate ${
                          isUpNext
                            ? 'text-sm font-semibold text-[#F5F5F7]'
                            : 'text-xs sm:text-sm font-medium text-[#F5F5F7]/90'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs text-[#A6A6AE] truncate">{item.artist}</p>
                    </div>
                    {item.durationText ? (
                      <span className="text-xs font-mono tabular-nums text-[#7C7C85] shrink-0">
                        {item.durationText}
                      </span>
                    ) : null}
                  </li>
                );
              })}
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
            ? 308
            : density === 'large'
              ? 276
              : density === 'medium'
                ? 176
                : 142
          : density === 'showcase'
            ? 276
            : density === 'large'
              ? 248
              : density === 'medium'
                ? 160
                : 128;

      if (qrStyle === 'minimal') {
        return (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3.5 px-1">
            <div className="p-3 rounded-3xl bg-[#FFFFFF] ring-1 ring-[#060607]/10 shadow-xl shadow-black/45">
              <QrCodeCanvas value={guestJoinUrl} size={qrSize} />
            </div>
            <div
              className="inline-flex items-center justify-center rounded-2xl bg-[#060607] border px-4 py-1.5 shadow-[inset_0_1px_0_rgba(245,245,247,0.08)]"
              style={{ borderColor: theme.ringBorder }}
            >
              <span
                className={`font-mono font-semibold tracking-[0.26em] tabular-nums text-[#F5F5F7] ${
                  density === 'compact' ? 'text-base' : 'text-xl sm:text-2xl'
                }`}
              >
                {room.code}
              </span>
            </div>
          </div>
        );
      }

      if (qrStyle === 'neon-hex') {
        const isHorizontal = density === 'medium';
        const hexQrSize =
          density === 'showcase' ? 240 : density === 'large' ? 214 : density === 'medium' ? 138 : 112;
        return (
          <div
            className={`h-full flex ${
              isHorizontal ? 'flex-row gap-6 text-left' : 'flex-col gap-3.5 text-center'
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
                <div className="qr-oct-clip bg-[#0B0B0D] p-2.5 sm:p-3">
                  <div className="rounded-xl bg-[#FFFFFF] p-1.5 shadow-inner">
                    <QrCodeCanvas value={guestJoinUrl} size={hexQrSize} dotStyle="rounded" />
                  </div>
                </div>
              </div>
            </div>

            <p
              className={`font-mono font-semibold tracking-[0.26em] text-[#F5F5F7] tabular-nums ${
                density === 'compact' ? 'text-base' : 'text-2xl sm:text-3xl'
              }`}
            >
              {room.code}
            </p>
          </div>
        );
      }

      if (qrStyle === 'orbit-badge') {
        const isHorizontal = density === 'medium';
        const orbitQrSize =
          density === 'showcase' ? 210 : density === 'large' ? 186 : density === 'medium' ? 124 : 100;
        const pausedClass = !player.isPlaying ? 'anim-paused' : '';
        return (
          <div
            className={`h-full flex ${
              isHorizontal ? 'flex-row gap-6 text-left' : 'flex-col gap-3.5 text-center'
            } items-center justify-center px-2`}
          >
            <div className="relative p-3.5 sm:p-4 shrink-0 flex items-center justify-center">
              <div
                aria-hidden="true"
                className={`fx-orb-cw ${pausedClass} absolute inset-0 rounded-full border border-dashed`}
                style={{ borderColor: rgbaFromHex(theme.accent, 0.48) }}
              >
                <span
                  className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: theme.accent }}
                />
              </div>
              <div
                aria-hidden="true"
                className={`fx-orb-ccw ${pausedClass} absolute inset-1.5 rounded-full border`}
                style={{ borderColor: rgbaFromHex(theme.accentSecondary, 0.36) }}
              >
                <span
                  className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full"
                  style={{ backgroundColor: theme.accentSecondary }}
                />
              </div>
              <div
                className={`relative rounded-full p-2.5 sm:p-3 bg-[#FFFFFF] shadow-xl shadow-black/50 border-2 ${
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

            <p
              className={`font-mono font-semibold tracking-[0.26em] text-[#F5F5F7] tabular-nums ${
                density === 'compact' ? 'text-base' : 'text-2xl sm:text-3xl'
              }`}
            >
              {room.code}
            </p>
          </div>
        );
      }

      if (qrStyle === 'ticket-pass') {
        const isHorizontal = density === 'medium';
        const ticketQrSize =
          density === 'showcase' ? 232 : density === 'large' ? 204 : density === 'medium' ? 132 : 108;
        return (
          <div className="h-full flex items-center justify-center px-1">
            <div
              className={`relative overflow-hidden rounded-3xl border bg-[#0B0B0D]/95 shadow-2xl shadow-black/55 ${
                isHorizontal ? 'flex items-center gap-5 px-5 py-3.5' : 'flex flex-col items-center px-4 py-3.5 gap-3'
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
                  background: `linear-gradient(90deg, transparent, ${rgbaFromHex(theme.accent, 0.16)}, rgba(245,245,247,0.14), transparent)`,
                }}
              />

              <div className="relative z-[1] rounded-2xl bg-[#FFFFFF] p-2 shadow-lg shrink-0">
                <QrCodeCanvas value={guestJoinUrl} size={ticketQrSize} dotStyle="rounded" />
              </div>

              <div
                className={`relative z-[1] ${
                  isHorizontal
                    ? 'border-l border-dashed pl-5 text-left'
                    : 'border-t border-dashed pt-2.5 w-full text-center'
                }`}
                style={{ borderColor: theme.ringBorder }}
              >
                <p
                  className={`font-mono font-semibold tracking-[0.26em] text-[#F5F5F7] tabular-nums ${
                    density === 'compact' ? 'text-base' : 'text-2xl sm:text-3xl'
                  }`}
                >
                  {room.code}
                </p>
              </div>
            </div>
          </div>
        );
      }

      if (qrStyle === 'cyber-card') {
        const isHorizontal = density === 'medium';
        const cyberQrSize =
          density === 'showcase' ? 236 : density === 'large' ? 210 : density === 'medium' ? 138 : 112;
        const pausedClass = !player.isPlaying ? 'anim-paused' : '';
        return (
          <div
            className={`h-full flex ${
              isHorizontal ? 'flex-row gap-6 text-left' : 'flex-col gap-3.5 text-center'
            } items-center justify-center px-2`}
          >
            <div className="relative p-[2px] qr-cyber-clip overflow-hidden shrink-0 shadow-2xl shadow-black/55">
              <div
                aria-hidden="true"
                className={`fx-border-spin ${pausedClass} absolute left-1/2 top-1/2 w-[260%] h-[260%]`}
                style={{
                  background: `conic-gradient(from 0deg, ${theme.accent}, ${theme.accentSecondary}, ${theme.accentText}, ${theme.accent})`,
                }}
              />
              <div className="relative qr-cyber-clip bg-[#0B0B0D] p-2.5 sm:p-3">
                <div className="relative overflow-hidden rounded-xl bg-[#FFFFFF] p-1.5">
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

            <p
              className={`font-mono font-semibold tracking-[0.26em] text-[#F5F5F7] tabular-nums ${
                density === 'compact' ? 'text-base' : 'text-2xl sm:text-3xl'
              }`}
            >
              {room.code}
            </p>
          </div>
        );
      }

      if (qrStyle === 'poster') {
        const isHorizontal = density === 'medium';
        return (
          <div
            className={`h-full flex ${
              isHorizontal ? 'flex-row gap-6 text-left' : 'flex-col gap-3.5 text-center'
            } items-center justify-center px-2`}
          >
            {/* Viewfinder Corner Brackets + animated scanline around crisp scannable QR */}
            <div className={`relative p-2.5 shrink-0 ${player.isPlaying ? 'beat-pump' : ''}`}>
              <span
                aria-hidden="true"
                className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 rounded-tl-lg"
                style={{ borderColor: theme.accent }}
              />
              <span
                aria-hidden="true"
                className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 rounded-tr-lg"
                style={{ borderColor: theme.accent }}
              />
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 rounded-bl-lg"
                style={{ borderColor: theme.accent }}
              />
              <span
                aria-hidden="true"
                className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 rounded-br-lg"
                style={{ borderColor: theme.accent }}
              />
              <div
                className={`relative overflow-hidden ${
                  density === 'compact' ? 'p-2 rounded-xl' : 'p-3 rounded-2xl'
                } bg-[#FFFFFF] shadow-lg shadow-black/40`}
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

            <div
              className="inline-flex items-center px-4 py-1.5 rounded-2xl border"
              style={{
                backgroundColor: theme.tileBgSubtle,
                borderColor: theme.ringBorder,
              }}
            >
              <span
                className={`font-mono font-semibold tracking-[0.26em] text-[#F5F5F7] tabular-nums ${
                  density === 'compact' ? 'text-base' : 'text-xl sm:text-2xl'
                }`}
              >
                {room.code}
              </span>
            </div>
          </div>
        );
      }

      if (density === 'medium') {
        return (
          <div className="h-full flex items-center justify-center gap-6 px-2">
            <div className="p-3 rounded-3xl bg-[#FFFFFF] ring-1 ring-[#060607]/10 shrink-0 shadow-xl shadow-black/45">
              <QrCodeCanvas value={guestJoinUrl} size={qrSize} />
            </div>
            <div
              className="inline-flex items-center justify-center rounded-2xl bg-[#060607] border px-5 py-3 shadow-[inset_0_1px_0_rgba(245,245,247,0.08)]"
              style={{ borderColor: theme.ringBorder }}
            >
              <span className="font-mono text-2xl sm:text-3xl font-semibold tracking-[0.26em] text-[#F5F5F7] tabular-nums leading-none">
                {room.code}
              </span>
            </div>
          </div>
        );
      }

      return (
        <div className="h-full flex flex-col items-center justify-center text-center gap-4 px-2">
          <div
            className={`${
              density === 'compact' ? 'p-2.5 rounded-2xl' : 'p-4 rounded-3xl'
            } bg-[#FFFFFF] ring-1 ring-[#060607]/10 shadow-xl shadow-black/45`}
          >
            <QrCodeCanvas value={guestJoinUrl} size={qrSize} />
          </div>
          <div
            className={`inline-flex items-center justify-center rounded-2xl bg-[#060607] border shadow-[inset_0_1px_0_rgba(245,245,247,0.08)] ${
              density === 'compact' ? 'px-4 py-1.5' : 'px-5 py-2.5'
            }`}
            style={{ borderColor: theme.ringBorder }}
          >
            <span
              className={`font-mono font-semibold tracking-[0.26em] text-[#F5F5F7] tabular-nums leading-none ${
                density === 'compact' ? 'text-base sm:text-lg' : 'text-2xl sm:text-3xl xl:text-[34px]'
              }`}
            >
              {room.code}
            </span>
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
      className="min-h-screen lg:h-screen text-[#F5F5F7] flex flex-col relative overflow-x-hidden lg:overflow-hidden select-none transition-colors duration-700"
      style={rootStyle}
    >
      {/* Dynamic soft blur-3xl Ambient Glow reacting to theme & cover art */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className={`screen-aura blur-3xl opacity-30 absolute -top-36 left-[12%] w-[560px] h-[560px] rounded-full ${
            !player.isPlaying ? 'anim-paused' : ''
          }`}
          style={{
            background: `radial-gradient(circle, ${globalTheme.auraPrimary} 0%, ${globalTheme.auraSecondary} 48%, transparent 72%)`,
          }}
        />
        <div
          className={`screen-aura blur-3xl opacity-25 absolute -bottom-40 right-[10%] w-[600px] h-[600px] rounded-full ${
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
            accentSecondary={globalTheme.accentSecondary}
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

      {player.engineMode === 'soundcloud' &&
      player.scDecks.A.src &&
      isSafeHttpUrl(player.scDecks.A.src) ? (
        <iframe
          key={`sc-a-${player.scDecks.A.trackId}-${player.scDecks.A.src}`}
          ref={player.scDeckAIframeRef}
          title="SoundCloud Deck A"
          src={player.scDecks.A.src}
          width="320"
          height="166"
          allow="autoplay"
          className="fixed -left-[9999px] top-0 w-[320px] h-[166px] pointer-events-none border-0"
        />
      ) : null}
      {player.engineMode === 'soundcloud' &&
      player.scDecks.B.src &&
      isSafeHttpUrl(player.scDecks.B.src) ? (
        <iframe
          key={`sc-b-${player.scDecks.B.trackId}-${player.scDecks.B.src}`}
          ref={player.scDeckBIframeRef}
          title="SoundCloud Deck B"
          src={player.scDecks.B.src}
          width="320"
          height="166"
          allow="autoplay"
          className="fixed -left-[9999px] top-0 w-[320px] h-[166px] pointer-events-none border-0"
        />
      ) : null}

      {/* Optional Live Skip-Vote Indicator on Screen (toggled by moderator) */}
      {room.screenDisplay.showSkipVotes !== false &&
      track &&
      room.skipVote &&
      room.skipVote.required > 0 &&
      (room.skipVote.votes > 0 || room.skipVote.triggeredAt) ? (
        <div
          className="fixed top-4 left-4 z-30 flex items-center gap-2.5 px-3.5 py-2 rounded-full border backdrop-blur-md shadow-lg"
          style={{
            backgroundColor: 'rgba(11, 11, 13, 0.78)',
            borderColor: room.skipVote.triggeredAt ? globalTheme.accent : 'rgba(245, 245, 247, 0.16)',
          }}
        >
          <span className="text-xs font-medium text-[#F5F5F7] whitespace-nowrap">
            {room.skipVote.triggeredAt ? 'Плавный пропуск...' : 'Голоса за пропуск'}
          </span>
          <span
            className="text-xs font-mono tabular-nums font-semibold px-2 py-0.5 rounded-full"
            style={{
              backgroundColor: 'rgba(245, 245, 247, 0.14)',
              color: globalTheme.accentText,
            }}
          >
            {room.skipVote.votes}/{room.skipVote.required}
          </span>
        </div>
      ) : null}

      {/* Live Floating Guest Reactions Overlay (GPU transform + opacity only) */}
      {room.screenDisplay.showReactions !== false && reactions.length > 0 ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 bottom-0 top-20 z-30 overflow-hidden"
        >
          <AnimatePresence>
            {reactions.map((rx) => {
              const hash = rx.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
              const leftPct = 10 + (hash % 80);
              const driftX = (hash % 2 === 0 ? 1 : -1) * (12 + (hash % 24));
              return (
                <motion.div
                  key={rx.id}
                  initial={{ opacity: 0, y: 20, x: 0, scale: 0.7 }}
                  animate={{ opacity: [0, 1, 1, 0], y: -260, x: driftX, scale: [0.7, 1.15, 1, 0.95] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 2.9, ease: [0.22, 1, 0.36, 1] }}
                  style={{ left: `${leftPct}%` }}
                  className="absolute bottom-6 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0B0B0D]/75 border border-[#F5F5F7]/[0.14] backdrop-blur-md shadow-lg"
                >
                  <span className="text-xl leading-none">{rx.emoji}</span>
                  {rx.senderName ? (
                    <span className="text-xs font-medium text-[#F5F5F7]/90 whitespace-nowrap">
                      {rx.senderName}
                    </span>
                  ) : null}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      ) : null}

      {/* Sleek "Up Next" Toast Banner during final 14s or active crossfade */}
      <AnimatePresence>
        {nextTrack &&
        track &&
        (player.isCrossfading ||
          (safeDuration > 20 &&
            safeDuration - safeCurrentTime <= 14 &&
            safeDuration - safeCurrentTime > 0.4)) ? (
          <motion.div
            key={`upnext-${nextTrack.id}`}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 14 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[92vw]"
          >
            <div
              className="flex items-center gap-3 px-4 py-2.5 rounded-full border backdrop-blur-md shadow-2xl"
              style={{
                backgroundColor: 'rgba(11, 11, 13, 0.86)',
                borderColor: globalTheme.accent,
              }}
            >
              <TrackCover
                src={nextTrack.thumbnailUrl}
                alt={nextTrack.title}
                className="w-8 h-8 rounded-full border border-[#F5F5F7]/20 shrink-0"
              />
              <div className="min-w-0 flex items-center gap-2 text-xs">
                <span
                  className="font-semibold uppercase tracking-wider text-[10px] shrink-0"
                  style={{ color: globalTheme.accentText }}
                >
                  Далее
                </span>
                <span className="font-semibold text-[#F5F5F7] truncate max-w-[38vw]">
                  {nextTrack.title}
                </span>
                <span className="text-[#A6A6AE] truncate hidden sm:inline max-w-[24vw]">
                  · {nextTrack.artist}
                </span>
                {nextTrack.submittedBy && nextTrack.submittedBy !== 'Модератор' ? (
                  <span className="text-[#7C7C85] whitespace-nowrap hidden md:inline">
                    · от {nextTrack.submittedBy}
                  </span>
                ) : null}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Whisper-quiet floating icon controls (zero text chrome on TV viewport) */}
      <div className="fixed top-4 right-4 z-30 flex items-center gap-1.5 opacity-25 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
        {beatSyncEnabled ? (
          <button
            type="button"
            onClick={() => setLiveMicEnabled((v) => !v)}
            aria-label="Живой бит через микрофон"
            title={
              beatPulse.liveMicError
                ? beatPulse.liveMicError
                : 'Живой бит через микрофон'
            }
            className={`inline-flex items-center justify-center w-9 h-9 rounded-full border backdrop-blur-md transition-colors ${
              beatPulse.liveMicStatus === 'active'
                ? 'border-[#F5F5F7]/55 bg-[#F5F5F7]/20 text-[#FFFFFF]'
                : beatPulse.liveMicStatus === 'error'
                  ? 'border-[#E5535B]/50 bg-[#E5535B]/15 text-[#F4B8BC]'
                  : 'bg-[#0B0B0D]/70 hover:bg-[#1C1C20]/90 border-[#F5F5F7]/[0.12] text-[#F5F5F7]/85'
            }`}
          >
            {beatPulse.liveMicStatus === 'active' ? (
              <Mic className="w-4 h-4 beat-pump-strong" strokeWidth={1.5} />
            ) : (
              <Activity className="w-4 h-4" strokeWidth={1.5} style={{ color: globalTheme.accent }} />
            )}
          </button>
        ) : null}

        <button
          type="button"
          onClick={toggleBrowserFullscreen}
          aria-label={isBrowserFullscreen ? 'Обычный вид' : 'На весь экран'}
          title={isBrowserFullscreen ? 'Обычный вид' : 'На весь экран'}
          className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#0B0B0D]/70 hover:bg-[#1C1C20]/90 border border-[#F5F5F7]/[0.12] text-[#F5F5F7]/85 backdrop-blur-md transition-colors"
        >
          {isBrowserFullscreen ? (
            <Minimize className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <Maximize className="w-4 h-4" strokeWidth={1.5} />
          )}
        </button>

        <button
          type="button"
          onClick={onLeaveScreen}
          aria-label="Выйти из режима экрана"
          title="Выйти"
          className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#0B0B0D]/70 hover:bg-[#1C1C20]/90 border border-[#F5F5F7]/[0.12] text-[#A6A6AE] hover:text-[#F5F5F7] backdrop-blur-md transition-colors"
        >
          <LogOut className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {/* Floating one-tap Autoplay Unlock Pill only when browser blocks initial sound */}
      {player.autoplayBlocked && track ? (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-30">
          <button
            type="button"
            onClick={player.play}
            className="h-10 px-5 rounded-full font-semibold text-xs text-[#0B0B0D] shadow-xl shadow-black/50 transition-opacity hover:opacity-90 whitespace-nowrap"
            style={{ backgroundColor: globalTheme.accent }}
          >
            Включить звук
          </button>
        </div>
      ) : null}

      {/* Pure Full-Viewport Sculpted Bento Stage */}
      <main className="relative z-10 flex-1 max-w-[1680px] w-full mx-auto p-4 sm:p-5 lg:p-6 min-h-0 flex flex-col">
        {!hasMain && !hasAnyRight ? (
          /* Fallback: if moderator hid every single slot, show pure minimal player */
          renderTileShell('main', 'player', 'showcase', 'flex-1')
        ) : hasMain && !hasAnyRight ? (
          /* Showcase Mode: only Main slot is active -> full viewport presence */
          renderTileShell('main', mainWidget, 'showcase', 'flex-1')
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* LEFT DOMINANT STAGE: MAIN NOW PLAYING WINDOW (7/12) */}
            {hasMain
              ? renderTileShell(
                  'main',
                  mainWidget,
                  'large',
                  hasAnyRight ? 'lg:col-span-7 min-h-[380px] lg:min-h-0' : 'lg:col-span-12'
                )
              : null}

            {/* RIGHT STACK: SUBDIVIDED INTO TOP-RIGHT + TWO BOTTOM SQUARES (5/12) */}
            {hasAnyRight ? (
              <div
                className={`${
                  hasMain ? 'lg:col-span-5' : 'lg:col-span-12'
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
  isBuffering: _isBuffering,
  isCrossfading: _isCrossfading,
  currentTime,
  duration,
  progressPct,
  density,
  theme,
  playerStyle,
  effectiveBpm: _effectiveBpm,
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
  const progressBar = track ? (
    <div className={`w-full ${density === 'large' || density === 'showcase' ? 'max-w-lg space-y-2' : 'space-y-1.5'} shrink-0`}>
      <div
        className={`w-full ${
          density === 'large' || density === 'showcase' ? 'h-2' : 'h-1.5'
        } rounded-full bg-[#F5F5F7]/[0.1] overflow-hidden`}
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
        className={`flex items-center justify-between font-mono tabular-nums text-[#7C7C85] ${
          density === 'compact' ? 'text-[11px]' : 'text-xs'
        }`}
      >
        <span>{formatTime(currentTime)}</span>
        <span>{duration > 0 ? formatTime(duration) : track.durationText || '—:—'}</span>
      </div>
    </div>
  ) : null;

  // STYLE 10: SUBWOOFER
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
                background: `radial-gradient(circle, ${rgbaFromHex(theme.accent, 0.3)} 0%, ${rgbaFromHex(theme.accentSecondary, 0.14)} 52%, transparent 74%)`,
              }}
            />
            <div
              className={`relative ${speakerDim} rounded-full p-2.5 bg-[#060607] border-2 shadow-2xl shadow-black/75 flex items-center justify-center`}
              style={{ borderColor: theme.ringBorder }}
            >
              <div
                aria-hidden="true"
                className="absolute inset-2 rounded-full border border-[#F5F5F7]/[0.1]"
                style={{
                  background:
                    'repeating-radial-gradient(circle at center, #0b0b0d 0px, #0b0b0d 5px, #1c1c20 7px, #060607 10px)',
                }}
              />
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
            <div className={`flex items-center ${isLarge ? 'justify-center' : ''}`}>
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
            </div>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-tight line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Эфир'}
            </h2>
            {track ? (
              <p className="text-xs sm:text-base text-[#A6A6AE] font-medium truncate">
                {track.artist}
              </p>
            ) : null}
          </div>
        </div>

        <div className={`w-full ${isLarge ? 'flex justify-center' : ''}`}>{progressBar}</div>
      </div>
    );
  }

  // STYLE 9: CD-JEWEL
  if (playerStyle === 'cd-jewel') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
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
              className={`relative ${caseDim} rounded-2xl border border-[#F5F5F7]/20 bg-[#F5F5F7]/[0.04] shadow-2xl shadow-black/60 flex overflow-hidden`}
            >
              <div
                aria-hidden="true"
                className="w-3.5 sm:w-4 h-full border-r border-[#F5F5F7]/15 flex flex-col justify-between py-2 px-0.5 shrink-0"
                style={{ backgroundColor: theme.tileBgSubtle }}
              >
                <span className="h-1 rounded-full bg-[#F5F5F7]/30" />
                <span className="h-1 rounded-full bg-[#F5F5F7]/30" />
                <span className="h-1 rounded-full bg-[#F5F5F7]/30" />
              </div>

              <div className="relative flex-1 flex items-center justify-center p-2.5 sm:p-3.5 overflow-hidden">
                <div
                  className={`relative w-full aspect-square max-h-full rounded-full vinyl-orbit ${pausedClass} border border-[#F5F5F7]/30 shadow-xl overflow-hidden`}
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
                  {/* Theme-reactive CD specular reflection */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full opacity-45 mix-blend-screen"
                    style={{
                      background: `conic-gradient(from 15deg, transparent 0deg, ${rgbaFromHex(theme.accent, 0.65)} 45deg, rgba(245,245,247,0.5) 95deg, transparent 145deg, transparent 190deg, ${rgbaFromHex(theme.accentSecondary, 0.6)} 240deg, ${rgbaFromHex(theme.accentText, 0.45)} 290deg, transparent 340deg)`,
                    }}
                  />
                </div>
                <div
                  aria-hidden="true"
                  className="absolute w-[28%] aspect-square rounded-full bg-[#060607]/90 border-4 border-[#F5F5F7]/35 flex items-center justify-center"
                >
                  <span
                    className="w-1/2 aspect-square rounded-full border"
                    style={{ borderColor: theme.accent }}
                  />
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(125deg, rgba(245,245,247,0.16) 0%, transparent 42%, transparent 100%)',
                  }}
                />
              </div>
            </div>
          </div>

          <div className={`min-w-0 flex-1 space-y-2 ${isLarge ? 'w-full px-2' : ''}`}>
            <div className={`flex items-center ${isLarge ? 'justify-center' : ''}`}>
              <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
            </div>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-snug line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Эфир'}
            </h2>
            {track ? (
              <p className="text-xs sm:text-base text-[#A6A6AE] font-medium truncate">
                {track.artist}
              </p>
            ) : null}
          </div>
        </div>

        <div className={`w-full ${isLarge ? 'flex justify-center' : ''}`}>{progressBar}</div>
      </div>
    );
  }

  // STYLE 8: CLUB-RADAR
  if (playerStyle === 'club-radar') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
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
            className={`relative ${radarDim} rounded-full border bg-[#060607]/90 flex items-center justify-center shrink-0 overflow-hidden shadow-2xl shadow-black/70`}
            style={{ borderColor: theme.ringBorder }}
          >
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
            <div
              aria-hidden="true"
              className={`fx-radar-sweep ${pausedClass} absolute inset-0 rounded-full`}
              style={{
                background: `conic-gradient(from 0deg, ${rgbaFromHex(theme.accent, 0.35)} 0deg, ${rgbaFromHex(theme.accent, 0.12)} 48deg, transparent 78deg, transparent 360deg)`,
              }}
            />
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

          <div className={`min-w-0 flex-1 space-y-2 ${isLarge ? 'w-full px-2' : ''}`}>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-tight line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Эфир'}
            </h2>
            {track ? (
              <p className="text-xs sm:text-base text-[#A6A6AE] font-medium truncate">
                {track.artist}
              </p>
            ) : null}
          </div>
        </div>

        <div className={`w-full ${isLarge ? 'flex justify-center' : ''}`}>{progressBar}</div>
      </div>
    );
  }

  // STYLE 7: EDITORIAL-COVER
  if (playerStyle === 'editorial-cover') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';
    const bandVars = ['--beat-bar-1', '--beat-bar-2', '--beat-bar-3', '--beat-bar-4', '--beat-bar-5'];

    return (
      <div className="h-full flex flex-col justify-between gap-4 py-1">
        <div
          className={`my-auto flex ${
            isCompact ? 'items-center gap-3' : isLarge ? 'flex-col sm:flex-row items-stretch gap-6' : 'items-center gap-4'
          } min-w-0`}
        >
          <div
            className={`relative rounded-3xl overflow-hidden border shadow-2xl shadow-black/60 shrink-0 ${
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

          <div className="min-w-0 flex-1 flex flex-col justify-between gap-3 text-left">
            <div className="space-y-1.5">
              <h2
                className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-[1.08] line-clamp-3 ${
                  isShowcase
                    ? 'text-3xl sm:text-5xl'
                    : isLarge
                      ? 'text-2xl sm:text-4xl'
                      : density === 'medium'
                        ? 'text-xl sm:text-2xl'
                        : 'text-sm sm:text-base'
                }`}
              >
                {track ? track.title : 'Эфир'}
              </h2>
              {track ? (
                <p
                  className={`font-medium text-[#A6A6AE] truncate ${
                    isShowcase ? 'text-lg sm:text-xl' : isLarge ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
                  }`}
                >
                  {track.artist}
                </p>
              ) : null}
            </div>

            {!isCompact ? (
              <div className="flex items-end gap-1.5 h-7 pt-1" aria-hidden="true">
                {bandVars.map((cssVar, idx) => (
                  <span
                    key={cssVar}
                    className="flex-1 h-full rounded-full origin-bottom"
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

  // STYLE 6: AURORA-ORB
  if (playerStyle === 'aurora-orb') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';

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

          <div className={`min-w-0 flex-1 space-y-2 ${isLarge ? 'w-full px-2' : ''}`}>
            <div className={`flex items-center ${isLarge ? 'justify-center' : ''}`}>
              <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
            </div>
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-snug line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Эфир'}
            </h2>
            {track ? (
              <p
                className={`font-medium text-[#A6A6AE] truncate ${
                  isShowcase ? 'text-lg sm:text-xl' : isLarge ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
                }`}
              >
                {track.artist}
              </p>
            ) : null}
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

  // STYLE 5: PRISM-STAGE
  if (playerStyle === 'prism-stage') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    const isCompact = density === 'compact';
    const pausedClass = !isPlaying ? 'anim-paused' : '';

    return (
      <div className="h-full flex flex-col justify-between gap-4 py-1">
        <div
          className={`my-auto flex ${
            isCompact ? 'items-center gap-3' : isLarge ? 'flex-col sm:flex-row items-center gap-6' : 'items-center gap-4 sm:gap-5'
          } min-w-0`}
        >
          <div className={`relative shrink-0 ${isPlaying && !isCompact ? 'fx-float-gentle' : ''} ${pausedClass}`}>
            <div
              aria-hidden="true"
              className="absolute -inset-2 rounded-3xl opacity-65 pointer-events-none"
              style={{
                background: `linear-gradient(135deg, ${rgbaFromHex(theme.accent, 0.35)}, ${rgbaFromHex(theme.accentSecondary, 0.28)}, ${rgbaFromHex(theme.accentText, 0.2)})`,
              }}
            />
            <div
              className={`relative rounded-3xl overflow-hidden border border-[#F5F5F7]/20 shadow-2xl shadow-black/60 ${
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

          <div className="min-w-0 flex-1 space-y-2.5 w-full">
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-tight line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-5xl'
                  : isLarge
                    ? 'text-2xl sm:text-4xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Эфир'}
            </h2>
            {track ? (
              <p
                className={`text-[#A6A6AE] font-medium truncate ${
                  isShowcase ? 'text-lg sm:text-xl' : isLarge ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
                }`}
              >
                {track.artist}
              </p>
            ) : null}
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

  // STYLE 4: MINIMAL-WAVE
  if (playerStyle === 'minimal-wave') {
    const isLarge = density === 'large' || density === 'showcase';
    const isShowcase = density === 'showcase';
    return (
      <div className="h-full flex flex-col justify-between gap-4 py-1">
        <div className="my-auto space-y-3 min-w-0">
          <div className="flex items-center gap-3">
            <TrackCover
              src={track?.thumbnailUrl ?? null}
              alt={track?.title ?? 'Эфир'}
              className={`${isLarge ? 'w-14 h-14' : 'w-10 h-10'} rounded-2xl border border-[#F5F5F7]/15 shrink-0`}
            />
            <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
          </div>

          <h1
            className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-[1.08] line-clamp-2 ${
              isShowcase
                ? 'text-4xl sm:text-6xl'
                : isLarge
                  ? 'text-3xl sm:text-5xl'
                  : density === 'medium'
                    ? 'text-2xl sm:text-3xl'
                    : 'text-base sm:text-lg'
            }`}
          >
            {track ? track.title : 'Эфир'}
          </h1>
          {track ? (
            <p
              className={`font-medium text-[#A6A6AE] truncate ${
                isShowcase ? 'text-xl sm:text-2xl' : isLarge ? 'text-base sm:text-xl' : 'text-xs sm:text-sm'
              }`}
            >
              {track.artist}
            </p>
          ) : null}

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

  // STYLE 3: CASSETTE DECK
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
            isPlaying={isPlaying}
            density={density}
            theme={theme}
          />

          <div
            className={`min-w-0 space-y-1.5 ${
              density === 'medium' ? 'flex-1 text-left' : 'w-full text-center'
            }`}
          >
            <h2
              className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-snug line-clamp-2 ${
                isShowcase
                  ? 'text-3xl sm:text-4xl'
                  : isLarge
                    ? 'text-2xl sm:text-3xl'
                    : density === 'medium'
                      ? 'text-xl sm:text-2xl'
                      : 'text-sm sm:text-base'
              }`}
            >
              {track ? track.title : 'Эфир'}
            </h2>
            {track ? (
              <p className="text-xs sm:text-sm text-[#A6A6AE] truncate">{track.artist}</p>
            ) : null}
          </div>
        </div>

        <div className="w-full flex justify-center">{progressBar}</div>
      </div>
    );
  }

  // STYLE 2: COVER-CARD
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
                className="pointer-events-none absolute -inset-2 rounded-3xl opacity-70"
                style={{
                  background: `radial-gradient(circle, ${rgbaFromHex(theme.accent, 0.28)}, ${rgbaFromHex(theme.accentSecondary, 0.14)}, transparent 72%)`,
                }}
              />
              <div
                className={`relative ${coverDim} rounded-3xl p-1 border shrink-0 shadow-2xl shadow-black/50`}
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
                  className="w-full h-full object-cover rounded-2xl"
                />
              </div>
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
              <h2
                className={`font-[var(--font-display)] font-semibold text-[#F5F5F7] leading-snug line-clamp-2 ${
                  density === 'medium' ? 'text-xl sm:text-2xl' : 'text-sm sm:text-base'
                }`}
              >
                {track ? track.title : 'Эфир'}
              </h2>
              {track ? (
                <p className="text-xs sm:text-sm text-[#A6A6AE] truncate">{track.artist}</p>
              ) : null}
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
            className="pointer-events-none absolute -inset-4 rounded-[36px] opacity-80"
            style={{
              background: `radial-gradient(circle, ${rgbaFromHex(theme.accent, 0.26)}, ${rgbaFromHex(theme.accentSecondary, 0.16)}, transparent 74%)`,
            }}
          />
          <div
            className={`relative ${coverDim} rounded-[28px] p-2 border shadow-2xl shadow-black/60 overflow-hidden`}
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
              className="w-full h-full object-cover rounded-[20px]"
            />
          </div>
        </div>

        <div className="space-y-2 w-full px-2">
          <div className="flex items-center justify-center">
            <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
          </div>

          <h1
            className={`font-[var(--font-display)] font-semibold tracking-tight text-[#F5F5F7] leading-tight line-clamp-2 ${
              isShowcase ? 'text-3xl sm:text-5xl' : 'text-2xl sm:text-4xl'
            }`}
          >
            {track ? track.title : 'Эфир'}
          </h1>

          {track ? (
            <p
              className={`text-[#A6A6AE] font-medium truncate ${
                isShowcase ? 'text-base sm:text-xl' : 'text-sm sm:text-lg'
              }`}
            >
              {track.artist}
            </p>
          ) : null}
        </div>

        {progressBar}
      </div>
    );
  }

  // STYLE 1 (DEFAULT): CLUB VINYL STAGE + ANIMATED MULTI-BAND EQUALIZER
  if (density === 'compact') {
    return (
      <div className="h-full flex flex-col justify-between gap-3">
        <div
          key={track?.id ?? 'idle'}
          className="screen-track-enter flex items-center gap-3.5 my-auto min-w-0"
        >
          <AnimatedCoverStage
            thumbnailUrl={track?.thumbnailUrl ?? null}
            title={track?.title ?? 'Эфир'}
            isPlaying={isPlaying}
            size="mini"
            theme={theme}
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
            <h2 className="text-sm sm:text-base font-semibold text-[#F5F5F7] leading-snug line-clamp-2">
              {track ? track.title : 'Эфир'}
            </h2>
            {track ? (
              <p className="text-xs text-[#A6A6AE] truncate">{track.artist}</p>
            ) : null}
          </div>
        </div>
        {progressBar}
      </div>
    );
  }

  if (density === 'medium') {
    return (
      <div className="h-full flex flex-col justify-between gap-4">
        <div
          key={track?.id ?? 'idle'}
          className="screen-track-enter flex items-center gap-5 sm:gap-6 my-auto min-w-0"
        >
          <AnimatedCoverStage
            thumbnailUrl={track?.thumbnailUrl ?? null}
            title={track?.title ?? 'Эфир'}
            isPlaying={isPlaying}
            size="medium"
            theme={theme}
          />
          <div className="min-w-0 flex-1 space-y-2">
            <EqualizerBars playing={isPlaying} accentColor={theme.accent} />
            <h2 className="font-[var(--font-display)] text-lg sm:text-2xl font-medium tracking-[-0.02em] text-[#F5F5F7] leading-snug line-clamp-2">
              {track ? track.title : 'Эфир'}
            </h2>
            {track ? (
              <p className="text-sm text-[#A6A6AE] truncate">{track.artist}</p>
            ) : null}
          </div>
        </div>
        <div className="space-y-2.5">
          <ClubStageEqualizer
            playing={isPlaying}
            accent={theme.accent}
            accentSecondary={theme.accentSecondary}
            barCount={14}
            compact
          />
          {progressBar}
        </div>
      </div>
    );
  }

  const isShowcase = density === 'showcase';
  return (
    <div className="h-full flex flex-col items-center justify-between gap-5 sm:gap-6 max-w-2xl mx-auto w-full py-2 sm:py-3">
      <div
        key={track?.id ?? 'idle'}
        className="screen-track-enter flex-1 flex flex-col items-center justify-center text-center gap-6 sm:gap-7 w-full min-h-0"
      >
        <AnimatedCoverStage
          thumbnailUrl={track?.thumbnailUrl ?? null}
          title={track?.title ?? 'Эфир'}
          isPlaying={isPlaying}
          size={isShowcase ? 'showcase' : 'large'}
          theme={theme}
        />

        <div className="space-y-2 w-full px-2">
          <h1
            className={`font-[var(--font-display)] font-medium tracking-[-0.02em] text-[#F5F5F7] leading-[1.12] line-clamp-2 ${
              isShowcase ? 'text-3xl sm:text-5xl xl:text-[52px]' : 'text-2xl sm:text-4xl xl:text-[42px]'
            }`}
          >
            {track ? track.title : 'Эфир'}
          </h1>

          {track ? (
            <p
              className={`${
                isShowcase ? 'text-base sm:text-xl' : 'text-sm sm:text-lg'
              } text-[#A6A6AE] font-normal truncate`}
            >
              {track.artist}
            </p>
          ) : null}
        </div>
      </div>

      <div className="w-full max-w-xl flex flex-col items-center gap-3.5 shrink-0">
        <ClubStageEqualizer
          playing={isPlaying}
          accent={theme.accent}
          accentSecondary={theme.accentSecondary}
          barCount={22}
        />
        {progressBar}
      </div>
    </div>
  );
}

function CassetteDeckVisual({
  isPlaying,
  density,
  theme,
}: {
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
      className={`relative rounded-3xl border bg-[#060607]/75 shadow-2xl shadow-black/50 ${shellSize}`}
      style={{ borderColor: theme.ringBorder }}
    >
      <span aria-hidden="true" className="absolute top-2.5 left-2.5 w-1.5 h-1.5 rounded-full bg-[#F5F5F7]/25" />
      <span aria-hidden="true" className="absolute top-2.5 right-2.5 w-1.5 h-1.5 rounded-full bg-[#F5F5F7]/25" />
      <span aria-hidden="true" className="absolute bottom-2.5 left-2.5 w-1.5 h-1.5 rounded-full bg-[#F5F5F7]/25" />
      <span aria-hidden="true" className="absolute bottom-2.5 right-2.5 w-1.5 h-1.5 rounded-full bg-[#F5F5F7]/25" />

      <div
        className="h-3 rounded-full mb-3 border"
        style={{
          background: `linear-gradient(90deg, ${rgbaFromHex(theme.accent, 0.35)}, ${rgbaFromHex(theme.accentSecondary, 0.28)})`,
          borderColor: theme.tileBorder,
        }}
      />

      <div className="rounded-2xl bg-[#0B0B0D] border border-[#F5F5F7]/[0.1] px-4 py-3 flex items-center justify-between gap-3">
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
            <div className="w-2.5 h-2.5 rounded-full bg-[#060607] border border-[#F5F5F7]/40 relative">
              <span
                aria-hidden="true"
                className="absolute -top-2 left-1/2 -translate-x-1/2 w-[2px] h-1.5 bg-[#F5F5F7]/60"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-[2px] h-1.5 bg-[#F5F5F7]/60"
              />
            </div>
          </div>
        ))}

        <div className="relative flex-1 h-2.5 rounded-full bg-[#F5F5F7]/[0.06] overflow-hidden border border-[#F5F5F7]/[0.08]">
          <div
            className="h-full w-full rounded-full opacity-55"
            style={{ background: `linear-gradient(90deg, ${theme.accent}, ${theme.accentSecondary})` }}
          />
          <div
            className={`fx-tape-ribbon ${!isPlaying ? 'anim-paused' : ''} absolute inset-y-0 left-0 w-1/2 rounded-full opacity-75`}
            style={{
              background: 'linear-gradient(90deg, transparent, rgba(245,245,247,0.65), transparent)',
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
      <div
        aria-hidden="true"
        className={`fx-aurora-a ${pausedClass} absolute inset-0 rounded-full`}
        style={{
          background: `radial-gradient(circle, ${rgbaFromHex(theme.accent, 0.28)} 0%, ${rgbaFromHex(theme.accentSecondary, 0.16)} 45%, transparent 72%)`,
        }}
      />

      <div
        aria-hidden="true"
        className={`fx-orb-cw ${pausedClass} absolute inset-0 rounded-full border border-dashed`}
        style={{ borderColor: rgbaFromHex(theme.accent, 0.45) }}
      >
        <span
          className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full"
          style={{ backgroundColor: theme.accent }}
        />
      </div>

      {size !== 'mini' ? (
        <div
          aria-hidden="true"
          className={`fx-orb-ccw ${pausedClass} absolute inset-1.5 rounded-full border`}
          style={{ borderColor: rgbaFromHex(theme.accentSecondary, 0.36) }}
        >
          <span
            className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full"
            style={{ backgroundColor: theme.accentText }}
          />
          <span
            className="absolute top-1/2 -right-1 -translate-y-1/2 w-2 h-2 rounded-full"
            style={{ backgroundColor: theme.accentSecondary }}
          />
        </div>
      ) : null}

      <div
        className={`relative ${dim} rounded-full p-1.5 bg-[#060607] border shadow-2xl shadow-black/60 ${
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
  const tertiary = mixHex(accentSecondary, '#F5F5F7', 0.38);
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
                  ? `linear-gradient(to top, ${accentSecondary}, ${tertiary})`
                  : `linear-gradient(to top, ${accent}, ${tertiary})`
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
      ? 'w-60 h-60 sm:w-72 sm:h-72 xl:w-80 xl:h-80'
      : size === 'large'
        ? 'w-48 h-48 sm:w-60 sm:h-60 xl:w-68 xl:h-68'
        : size === 'medium'
          ? 'w-28 h-28 sm:w-36 sm:h-36'
          : 'w-20 h-20 sm:w-24 sm:h-24';

  const labelScale = size === 'mini' ? 'inset-3.5' : size === 'medium' ? 'inset-5' : 'inset-7 sm:inset-8';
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

      <div
        aria-hidden="true"
        className={`fx-aurora-a ${!isPlaying ? 'anim-paused opacity-20' : ''} absolute -inset-3 rounded-full pointer-events-none`}
        style={{
          background: `radial-gradient(circle, ${rgbaFromHex(theme.accent, 0.28)}, ${rgbaFromHex(theme.accentSecondary, 0.14)} 55%, transparent 75%)`,
        }}
      />

      <div
        className={`relative ${dim} rounded-full p-1 bg-[#060607] border border-[#F5F5F7]/[0.14] shadow-2xl shadow-black/70 overflow-hidden ${
          isPlaying ? 'beat-pump' : ''
        }`}
      >
        <div
          className={`relative w-full h-full rounded-full vinyl-orbit ${
            !isPlaying ? 'anim-paused' : ''
          }`}
          style={{
            background:
              'repeating-radial-gradient(circle at center, #0b0b0d 0px, #0b0b0d 3px, #1c1c20 4px, #060607 6px)',
          }}
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full opacity-35"
            style={{
              background:
                'conic-gradient(from 35deg, transparent 0deg, rgba(245,245,247,0.22) 28deg, transparent 70deg, transparent 180deg, rgba(245,245,247,0.16) 215deg, transparent 255deg)',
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
          className={`absolute inset-0 m-auto ${spindle} rounded-full bg-[#060607] border-2`}
          style={{ borderColor: theme.accent }}
        />
      </div>
    </div>
  );
}

function ClubStageEqualizer({
  playing,
  accent,
  accentSecondary,
  barCount = 20,
  compact = false,
}: {
  playing: boolean;
  accent: string;
  accentSecondary: string;
  barCount?: number;
  compact?: boolean;
}) {
  const bandVars = [
    '--beat-bar-1',
    '--beat-bar-2',
    '--beat-bar-3',
    '--beat-bar-4',
    '--beat-bar-5',
  ];

  return (
    <div
      aria-hidden="true"
      className={`w-full flex items-end justify-center gap-1 sm:gap-1.5 ${
        compact ? 'h-7' : 'h-11 sm:h-14'
      }`}
    >
      {Array.from({ length: barCount }, (_, idx) => {
        const norm = idx / Math.max(1, barCount - 1);
        const arch = Math.sin(norm * Math.PI);
        const baseHeightPct = Math.round(34 + arch * 66);
        const mult = (1.15 + ((idx * 7) % 5) * 0.16).toFixed(2);
        const delayMs = `${(idx * 58) % 440}ms`;
        const bandVar = bandVars[idx % bandVars.length];
        return (
          <span
            key={idx}
            className="flex-1 max-w-[14px] h-full flex items-end"
            style={
              playing
                ? {
                    transform: `scaleY(calc(0.55 + var(${bandVar}, 0.5) * 0.45))`,
                    transformOrigin: 'bottom',
                    willChange: 'transform',
                  }
                : undefined
            }
          >
            <span
              className={`w-full rounded-full ${playing ? 'club-eq-bar' : 'club-eq-bar-paused'}`}
              style={{
                height: `${baseHeightPct}%`,
                background: `linear-gradient(to top, ${accent}, ${accentSecondary})`,
                opacity: playing ? 0.88 : 0.24,
                ['--eq-mult' as string]: mult,
                ['--eq-delay' as string]: delayMs,
              }}
            />
          </span>
        );
      })}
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
