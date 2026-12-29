import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isSafeHttpUrl, prefetchTrackLyrics, searchTracks } from '../lib/api';
import { fetchServerConfig, getCachedServerConfig } from '../lib/desktop';
import { loadPlayerPrefs, savePlayerPrefs } from '../lib/storage';
import {
  DEFAULT_CROSSFADE_ENABLED,
  DEFAULT_CROSSFADE_SEC,
  type CrossfadeSettings,
  type PlaybackTelemetry,
  type RemotePlaybackCommand,
  type TrackItem,
} from '../shared/types';

export interface YtPlayerInstance {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getVideoData?: () => { video_id?: string; title?: string };
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

export interface ScWidgetInstance {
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
          videoId?: string;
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

function setScAutoPlay(embedUrl: string, autoPlay: boolean): string {
  try {
    const u = new URL(embedUrl);
    u.searchParams.set('auto_play', autoPlay ? 'true' : 'false');
    return u.toString();
  } catch {
    return embedUrl;
  }
}

interface ScDeckSlotState {
  trackId: string | null;
  src: string | null;
}

interface ScDeckRuntime {
  widget: ScWidgetInstance | null;
  ready: boolean;
  trackId: string | null;
  durationSec: number;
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

export type EngineMode = 'youtube' | 'soundcloud' | 'audio' | 'embed' | 'unresolved';
type DeckKey = 'A' | 'B';

interface DeckSlot {
  player: YtPlayerInstance | null;
  ready: boolean;
  videoId: string | null;
  trackId: string | null;
  warming: boolean;
  warmed: boolean;
  warmTimer: ReturnType<typeof setTimeout> | null;
}

interface ActiveCrossfade {
  kind: 'youtube' | 'audio' | 'yt-to-audio' | 'audio-to-yt';
  fromDeck: DeckKey;
  toDeck: DeckKey;
  fromTrackId: string;
  toTrackId: string;
  toVideoId: string | null;
  startedAt: number;
  durationMs: number;
  handoffDone: boolean;
  timer: ReturnType<typeof setInterval>;
}

function isValidDuration(sec: number): boolean {
  return Number.isFinite(sec) && sec > 0 && sec < 86400;
}

function parseDurationTextSec(dt?: string | null): number {
  if (!dt) return 0;
  const parts = dt.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function doesYtPlayerMatchVideo(
  player: YtPlayerInstance | null,
  expectedVideoId: string | null
): boolean {
  if (!player || !expectedVideoId) return false;
  try {
    const loadedId = player.getVideoData?.()?.video_id;
    if (loadedId && loadedId !== expectedVideoId) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

function isYtSlotAlive(slot: DeckSlot, mountEl: HTMLDivElement | null): boolean {
  if (!slot.player || !slot.ready) return false;
  try {
    const iframe = slot.player.getIframe?.();
    if (iframe) {
      if (!iframe.isConnected) return false;
      if (mountEl && !mountEl.contains(iframe)) return false;
      if (!iframe.src || !iframe.src.includes('youtube.com/embed')) return false;
    }
    return true;
  } catch {
    return false;
  }
}

interface UseGaplessPlayerOptions {
  track: TrackItem | null;
  nextTrack: TrackItem | null;
  enabled: boolean;
  crossfade?: CrossfadeSettings;
  onTrackEnded: (trackId: string) => void;
  onTelemetryChange?: (telemetry: PlaybackTelemetry) => void;
}

const DEFAULT_CROSSFADE: CrossfadeSettings = {
  enabled: DEFAULT_CROSSFADE_ENABLED,
  durationSec: DEFAULT_CROSSFADE_SEC,
};

export function useGaplessPlayer({
  track,
  nextTrack,
  enabled,
  crossfade = DEFAULT_CROSSFADE,
  onTrackEnded,
  onTelemetryChange,
}: UseGaplessPlayerOptions) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const initialPrefs = useMemo(() => loadPlayerPrefs(), []);
  const [volume, setVolume] = useState<number>(initialPrefs.volume);
  const [muted, setMuted] = useState<boolean>(initialPrefs.muted);
  const [repeatOne, setRepeatOne] = useState<boolean>(initialPrefs.repeatOne);

  useEffect(() => {
    savePlayerPrefs({ volume, muted, repeatOne });
  }, [volume, muted, repeatOne]);
  const [preferWidget, setPreferWidget] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [activeDeck, setActiveDeck] = useState<DeckKey>('A');
  const [preloadedTrackId, setPreloadedTrackId] = useState<string | null>(null);
  const [isCrossfading, setIsCrossfading] = useState(false);

  const [videoCandidateState, setVideoCandidateState] = useState<{
    trackId: string | null;
    list: string[];
    idx: number;
  }>({ trackId: null, list: [], idx: 0 });
  const [searchingBackup, setSearchingBackup] = useState(false);
  const [overrideAudioUrl, setOverrideAudioUrl] = useState<string | null>(null);
  const [audioProxyEnabled, setAudioProxyEnabled] = useState<boolean>(() =>
    Boolean(getCachedServerConfig()?.audioProxyEnabled)
  );
  const [proxyFailedTrackIds, setProxyFailedTrackIds] = useState<Record<string, true>>({});

  useEffect(() => {
    let cancelled = false;
    void fetchServerConfig().then((cfg) => {
      if (!cancelled) {
        setAudioProxyEnabled(Boolean(cfg.audioProxyEnabled));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const deckAMountRef = useRef<HTMLDivElement | null>(null);
  const deckBMountRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioPreloadRef = useRef<HTMLAudioElement | null>(null);
  const scIframeRef = useRef<HTMLIFrameElement | null>(null);
  const scWidgetRef = useRef<ScWidgetInstance | null>(null);
  const scDeckAIframeRef = useRef<HTMLIFrameElement | null>(null);
  const scDeckBIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [scDecks, setScDecks] = useState<Record<DeckKey, ScDeckSlotState>>({
    A: { trackId: null, src: null },
    B: { trackId: null, src: null },
  });
  const [activeScDeck, setActiveScDeck] = useState<DeckKey>('A');
  const activeScDeckRef = useRef<DeckKey>('A');
  const scDeckRuntimeRef = useRef<Record<DeckKey, ScDeckRuntime>>({
    A: { widget: null, ready: false, trackId: null, durationSec: 0 },
    B: { widget: null, ready: false, trackId: null, durationSec: 0 },
  });
  const scCrossfadeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const decksRef = useRef<Record<DeckKey, DeckSlot>>({
    A: { player: null, ready: false, videoId: null, trackId: null, warming: false, warmed: false, warmTimer: null },
    B: { player: null, ready: false, videoId: null, trackId: null, warming: false, warmed: false, warmTimer: null },
  });

  const activeDeckRef = useRef<DeckKey>('A');
  activeDeckRef.current = activeDeck;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const repeatOneRef = useRef(repeatOne);
  repeatOneRef.current = repeatOne;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const crossfadeRef = useRef<CrossfadeSettings>(crossfade);
  crossfadeRef.current = crossfade;
  const onEndedRef = useRef(onTrackEnded);
  onEndedRef.current = onTrackEnded;
  const onTelemetryRef = useRef(onTelemetryChange);
  onTelemetryRef.current = onTelemetryChange;
  const latestTrackRef = useRef<TrackItem | null>(track);
  latestTrackRef.current = track;
  const nextTrackRef = useRef<TrackItem | null>(nextTrack);
  nextTrackRef.current = nextTrack;

  const endedTriggeredForRef = useRef<string | null>(null);
  const searchedExtraBackupsRef = useRef(false);
  const candidateStateRef = useRef(videoCandidateState);
  candidateStateRef.current = videoCandidateState;

  // Tracks seamless handoff: when a pre-started deck is ALREADY playing track.id!
  const seamlesslyPlayingTrackIdRef = useRef<string | null>(null);
  const audioHandoffRef = useRef<{ trackId: string; resumeAtSec: number } | null>(null);
  const crossfadeJobRef = useRef<ActiveCrossfade | null>(null);

  const cancelCrossfade = useCallback((stopOutgoing = true) => {
    const job = crossfadeJobRef.current;
    if (!job) return;
    clearInterval(job.timer);
    crossfadeJobRef.current = null;
    setIsCrossfading(false);

    if (stopOutgoing && (job.kind === 'youtube' || job.kind === 'yt-to-audio')) {
      const fromSlot = decksRef.current[job.fromDeck];
      try {
        fromSlot.player?.mute();
        fromSlot.player?.pauseVideo();
      } catch {
        // ignore
      }
      if (job.kind === 'yt-to-audio') {
        try {
          if (audioPreloadRef.current) {
            audioPreloadRef.current.pause();
            audioPreloadRef.current.muted = true;
          }
        } catch {
          // ignore
        }
      }
    } else if (stopOutgoing && (job.kind === 'audio' || job.kind === 'audio-to-yt')) {
      try {
        if (audioPreloadRef.current) {
          audioPreloadRef.current.pause();
          audioPreloadRef.current.muted = true;
        }
        if (job.kind === 'audio-to-yt') {
          const toSlot = decksRef.current[job.toDeck];
          if (!job.handoffDone) {
            toSlot.player?.mute();
            toSlot.player?.pauseVideo();
          }
        }
      } catch {
        // ignore
      }
    }
  }, []);

  // Reset per-track metadata strictly when track.id changes
  useEffect(() => {
    const current = latestTrackRef.current;
    const isSeamless = Boolean(
      current &&
        (seamlesslyPlayingTrackIdRef.current === current.id ||
          crossfadeJobRef.current?.toTrackId === current.id)
    );
    const hintedDuration = parseDurationTextSec(current?.durationText);

    if (!isSeamless) {
      // Manual skip or fresh start -> abort any running crossfade cleanly
      cancelCrossfade(true);
      setCurrentTime(0);
      setDuration(hintedDuration);
      setIsPlaying(false);
      setIsBuffering(Boolean(current && enabledRef.current));
    } else {
      // Incoming deck is ALREADY playing smoothly! Keep playing with zero spinner and preserve outgoing fade.
      setIsPlaying(true);
      setIsBuffering(false);
      let readFresh = false;
      try {
        const curSlot = decksRef.current[activeDeckRef.current];
        if (
          curSlot.player &&
          curSlot.trackId === current?.id &&
          doesYtPlayerMatchVideo(curSlot.player, curSlot.videoId)
        ) {
          const ct = curSlot.player.getCurrentTime();
          const dur = curSlot.player.getDuration();
          if (isValidDuration(dur)) {
            setDuration(dur);
            if (Number.isFinite(ct) && ct >= 0) setCurrentTime(Math.min(ct, dur));
            readFresh = true;
          }
        }
      } catch {
        // ignore
      }
      if (!readFresh) {
        setCurrentTime(0);
        setDuration(hintedDuration);
      }
    }

    setAutoplayBlocked(false);
    setPreferWidget(false);
    setOverrideAudioUrl(null);
    setSearchingBackup(false);
    endedTriggeredForRef.current = null;
    searchedExtraBackupsRef.current = false;

    if (current?.videoId) {
      const uniqueIds = [
        current.videoId,
        ...(current.fallbackVideoIds ?? []).filter((id) => id !== current.videoId),
      ];
      setVideoCandidateState({ trackId: current.id, list: uniqueIds, idx: 0 });
    } else {
      setVideoCandidateState({ trackId: current?.id ?? null, list: [], idx: 0 });
    }
  }, [track?.id, cancelCrossfade]);

  // Prefetch next track's lyrics & local desktop audio cache as soon as queue[0] appears
  useEffect(() => {
    if (nextTrack) {
      prefetchTrackLyrics(nextTrack);
    }
  }, [nextTrack?.id, nextTrack]);

  // Synchronous videoId derivation: on the VERY FIRST render of a new track, never return the previous track's stale videoId!
  const activeVideoId = useMemo(() => {
    if (!track) return null;
    if (videoCandidateState.trackId === track.id) {
      return videoCandidateState.list[videoCandidateState.idx] ?? null;
    }
    return track.videoId ?? null;
  }, [track, videoCandidateState]);

  const desktopProxySourceUrl = useMemo(() => {
    if (!audioProxyEnabled || !enabled || !track || proxyFailedTrackIds[track.id]) return null;
    if (activeVideoId) return `https://www.youtube.com/watch?v=${activeVideoId}`;
    if (track.provider === 'soundcloud' && track.url && isSafeHttpUrl(track.url)) return track.url;
    return null;
  }, [audioProxyEnabled, enabled, track, activeVideoId, proxyFailedTrackIds]);

  const desktopProxyStreamUrl = useMemo(() => {
    if (!desktopProxySourceUrl || typeof window === 'undefined') return null;
    return `${window.location.origin}/api/audio-stream?url=${encodeURIComponent(desktopProxySourceUrl)}`;
  }, [desktopProxySourceUrl]);

  const nextDesktopProxySourceUrl = useMemo(() => {
    if (!audioProxyEnabled || !enabled || !nextTrack || proxyFailedTrackIds[nextTrack.id]) return null;
    if (nextTrack.videoId) return `https://www.youtube.com/watch?v=${nextTrack.videoId}`;
    if (nextTrack.provider === 'soundcloud' && nextTrack.url && isSafeHttpUrl(nextTrack.url)) {
      return nextTrack.url;
    }
    return null;
  }, [audioProxyEnabled, enabled, nextTrack, proxyFailedTrackIds]);

  const nextDesktopProxyStreamUrl = useMemo(() => {
    if (!nextDesktopProxySourceUrl || typeof window === 'undefined') return null;
    return `${window.location.origin}/api/audio-stream?url=${encodeURIComponent(nextDesktopProxySourceUrl)}`;
  }, [nextDesktopProxySourceUrl]);

  const nextDesktopProxyStreamUrlRef = useRef<string | null>(nextDesktopProxyStreamUrl);
  nextDesktopProxyStreamUrlRef.current = nextDesktopProxyStreamUrl;

  useEffect(() => {
    if (!nextDesktopProxySourceUrl) return;
    void fetch('/api/audio-prefetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: nextDesktopProxySourceUrl }),
    }).catch(() => {
      // ignore prefetch errors
    });
  }, [nextDesktopProxySourceUrl]);

  useEffect(() => {
    const preload = audioPreloadRef.current;
    if (!preload || !nextDesktopProxyStreamUrl) return;
    if (preload.src !== nextDesktopProxyStreamUrl) {
      preload.src = nextDesktopProxyStreamUrl;
      preload.preload = 'metadata';
    }
  }, [nextDesktopProxyStreamUrl]);

  const activeAudioUrl = overrideAudioUrl ?? desktopProxyStreamUrl ?? track?.audioUrl ?? null;

  const engineMode: EngineMode = useMemo(() => {
    if (!track || !enabled) return 'unresolved';
    if (preferWidget && track.embedUrl && isSafeHttpUrl(track.embedUrl) && track.provider !== 'youtube') {
      return 'embed';
    }
    if (desktopProxyStreamUrl && !preferWidget) return 'audio';
    if (activeVideoId) return 'youtube';
    if (track.provider === 'soundcloud' && track.embedUrl && isSafeHttpUrl(track.embedUrl)) {
      return 'soundcloud';
    }
    if (activeAudioUrl && isSafeHttpUrl(activeAudioUrl)) return 'audio';
    if (track.embedUrl && isSafeHttpUrl(track.embedUrl)) return 'embed';
    return 'unresolved';
  }, [track, enabled, preferWidget, desktopProxyStreamUrl, activeVideoId, activeAudioUrl]);

  const hasNativeControls =
    enabled && (engineMode === 'youtube' || engineMode === 'audio' || engineMode === 'soundcloud');

  const getActiveYtPlayer = useCallback((): YtPlayerInstance | null => {
    return decksRef.current[activeDeckRef.current].player;
  }, []);

  const handleEngineFinished = useCallback(
    (trackId: string) => {
      // If a crossfade is already carrying us into the next track, do not double-trigger
      if (crossfadeJobRef.current && crossfadeJobRef.current.fromTrackId === trackId) {
        if (!crossfadeJobRef.current.handoffDone) {
          crossfadeJobRef.current.handoffDone = true;
          const toDeck = crossfadeJobRef.current.toDeck;
          const toTrackId = crossfadeJobRef.current.toTrackId;
          activeDeckRef.current = toDeck;
          setActiveDeck(toDeck);
          seamlesslyPlayingTrackIdRef.current = toTrackId;
          endedTriggeredForRef.current = trackId;
          onEndedRef.current(trackId);
        }
        return;
      }

      if (repeatOneRef.current) {
        setCurrentTime(0);
        const yt = getActiveYtPlayer();
        if (yt) {
          yt.seekTo(0, true);
          yt.playVideo();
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

      // ZERO-PAUSE INSTANT CUT: if nextTrack is already warm on standby YouTube deck, start it RIGHT NOW before server round-trip!
      const next = nextTrackRef.current;
      if (next?.videoId) {
        const curKey = activeDeckRef.current;
        const otherKey: DeckKey = curKey === 'A' ? 'B' : 'A';
        const otherSlot = decksRef.current[otherKey];
        if (otherSlot.player && otherSlot.ready && otherSlot.videoId === next.videoId) {
          try {
            if (otherSlot.warmTimer) {
              clearTimeout(otherSlot.warmTimer);
              otherSlot.warmTimer = null;
            }
            otherSlot.warming = false;
            decksRef.current[curKey].player?.pauseVideo();
            decksRef.current[curKey].player?.mute();
            if (mutedRef.current) otherSlot.player.mute();
            else otherSlot.player.unMute();
            otherSlot.player.setVolume(volumeRef.current);
            otherSlot.player.seekTo(0, true);
            otherSlot.player.playVideo();
            activeDeckRef.current = otherKey;
            setActiveDeck(otherKey);
            otherSlot.trackId = next.id;
            seamlesslyPlayingTrackIdRef.current = next.id;
            setPreloadedTrackId(null);
          } catch {
            // fallback to normal track change
          }
        }
      }

      onEndedRef.current(trackId);
    },
    [getActiveYtPlayer]
  );

  // Start a real equal-power dual-deck YouTube crossfade (or ultra-tight zero-gap overlap when fade is short)
  const triggerYoutubeTransition = useCallback(
    (
      fromDeck: DeckKey,
      toDeck: DeckKey,
      fromTrackId: string,
      toTrack: TrackItem,
      durationMs: number
    ) => {
      if (crossfadeJobRef.current) return;
      const fromSlot = decksRef.current[fromDeck];
      const toSlot = decksRef.current[toDeck];
      if (!fromSlot.player || !toSlot.player || !toSlot.ready || !toTrack.videoId) return;

      if (toSlot.warmTimer) {
        clearTimeout(toSlot.warmTimer);
        toSlot.warmTimer = null;
      }
      toSlot.warming = false;
      toSlot.trackId = toTrack.id;

      // Start incoming deck smoothly from 0:00 (skip redundant seekTo if warm buffer is already parked at 0:00)
      try {
        if (toSlot.videoId !== toTrack.videoId) {
          toSlot.videoId = toTrack.videoId;
          toSlot.player.mute();
          toSlot.player.setVolume(0);
          toSlot.player.loadVideoById(toTrack.videoId, 0);
        } else {
          let currentPos = 0;
          try {
            currentPos = toSlot.player.getCurrentTime() || 0;
          } catch {
            currentPos = 0;
          }
          if (!toSlot.warmed || currentPos > 0.6) {
            toSlot.player.seekTo(0, true);
          }
          toSlot.player.playVideo();
        }

        if (durationMs <= 650) {
          // Zero-gap hard cut mode (crossfade OFF): start incoming at full volume immediately
          if (mutedRef.current) toSlot.player.mute();
          else toSlot.player.unMute();
          toSlot.player.setVolume(volumeRef.current);
        } else {
          // Crossfade ON: start incoming at 1% so audio decoder wakes instantly, then ramp up
          if (mutedRef.current) toSlot.player.mute();
          else toSlot.player.unMute();
          toSlot.player.setVolume(1);
        }
      } catch {
        return;
      }

      const startedAt = Date.now();
      setIsCrossfading(durationMs > 650);

      const finishHandoff = () => {
        const job = crossfadeJobRef.current;
        if (!job || job.handoffDone) return;
        job.handoffDone = true;
        activeDeckRef.current = toDeck;
        setActiveDeck(toDeck);
        seamlesslyPlayingTrackIdRef.current = toTrack.id;
        endedTriggeredForRef.current = fromTrackId;
        setPreloadedTrackId(null);
        onEndedRef.current(fromTrackId);
      };

      const timer = setInterval(() => {
        const job = crossfadeJobRef.current;
        if (!job) {
          clearInterval(timer);
          return;
        }

        const elapsed = Date.now() - startedAt;
        const p = Math.min(1, elapsed / Math.max(180, durationMs));
        const targetVol = mutedRef.current ? 0 : volumeRef.current;

        if (durationMs <= 650) {
          // Zero-gap instant swap once incoming deck has begun outputting frames (~160ms)
          if (p >= 0.45 && !job.handoffDone) {
            try {
              fromSlot.player?.setVolume(0);
              fromSlot.player?.mute();
              fromSlot.player?.pauseVideo();
              if (!mutedRef.current) toSlot.player?.unMute();
              toSlot.player?.setVolume(targetVol);
            } catch {
              // ignore
            }
            finishHandoff();
            clearInterval(timer);
            crossfadeJobRef.current = null;
            setIsCrossfading(false);
          }
          return;
        }

        // Equal-power DJ crossfade curve: outgoing smoothly drops toward ~1% -> 0%, incoming rises smoothly 0% -> targetVol
        const outGain = Math.cos(p * Math.PI * 0.5);
        const inGain = Math.sin(p * Math.PI * 0.5);
        const outVol = Math.max(0, Math.round(targetVol * outGain));
        const inVol = Math.max(0, Math.round(targetVol * inGain));

        try {
          if (mutedRef.current) {
            fromSlot.player?.mute();
            toSlot.player?.mute();
          } else {
            toSlot.player?.unMute();
            fromSlot.player?.setVolume(outVol);
            toSlot.player?.setVolume(inVol);
          }
        } catch {
          // ignore
        }

        // Switch UI & room state smoothly right at the midpoint (incoming is dominant & already playing!)
        if (p >= 0.5 && !job.handoffDone) {
          finishHandoff();
        }

        if (p >= 1) {
          try {
            fromSlot.player?.setVolume(0);
            fromSlot.player?.mute();
            fromSlot.player?.pauseVideo();
            if (!mutedRef.current) {
              toSlot.player?.unMute();
              toSlot.player?.setVolume(targetVol);
            }
          } catch {
            // ignore
          }
          finishHandoff();
          clearInterval(timer);
          crossfadeJobRef.current = null;
          setIsCrossfading(false);
        }
      }, 50);

      crossfadeJobRef.current = {
        kind: 'youtube',
        fromDeck,
        toDeck,
        fromTrackId,
        toTrackId: toTrack.id,
        toVideoId: toTrack.videoId,
        startedAt,
        durationMs,
        handoffDone: false,
        timer,
      };
    },
    []
  );

  // Helper to create or reuse a persistent YT deck slot (A or B)
  // For standby preloading (`autoplay === false`), performs TRUE WARM PRE-BUFFERING:
  // loads muted at vol 0 until PLAYING fires, then pauses at 0:00 so media chunks stay hot in RAM!
  const ensureYtDeck = useCallback(
    async (deckKey: DeckKey, initialVideoId: string, autoplay: boolean, trackId: string) => {
      await loadYouTubeApi();
      const mountEl = deckKey === 'A' ? deckAMountRef.current : deckBMountRef.current;
      if (!mountEl || !window.YT?.Player) return;

      const slot = decksRef.current[deckKey];
      if (slot.warmTimer) {
        clearTimeout(slot.warmTimer);
        slot.warmTimer = null;
      }

      if (isYtSlotAlive(slot, mountEl)) {
        slot.videoId = initialVideoId;
        slot.trackId = trackId;
        if (autoplay) {
          slot.warming = false;
          slot.warmed = true;
          if (mutedRef.current) slot.player!.mute();
          else slot.player!.unMute();
          slot.player!.setVolume(volumeRef.current);
          slot.player!.loadVideoById(initialVideoId, 0);
        } else {
          // TRUE WARM PRELOAD: load muted at volume 0 so YouTube actually downloads & decodes audio segments!
          slot.warming = true;
          slot.warmed = false;
          slot.player!.mute();
          slot.player!.setVolume(0);
          slot.player!.loadVideoById(initialVideoId, 0);
        }
        return;
      }

      if (slot.player) {
        try {
          slot.player.destroy();
        } catch {
          // ignore
        }
        slot.player = null;
        slot.ready = false;
        slot.warmed = false;
        slot.warming = false;
      }

      mountEl.replaceChildren();
      const targetDiv = document.createElement('div');
      targetDiv.className = 'w-full h-full';
      mountEl.appendChild(targetDiv);

      slot.videoId = initialVideoId;
      slot.trackId = trackId;
      slot.warming = !autoplay;
      slot.warmed = false;

      const player = new window.YT.Player(targetDiv, {
        videoId: initialVideoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1, // Always autoplay (muted when standby) so media buffer warms immediately!
          mute: autoplay ? (mutedRef.current ? 1 : 0) : 1,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            slot.ready = true;
            if (activeDeckRef.current === deckKey && enabledRef.current) {
              slot.warming = false;
              e.target.setVolume(volumeRef.current);
              if (mutedRef.current) e.target.mute();
              else e.target.unMute();
              // Always play if this deck is currently active (even if it started loading as standby!)
              e.target.playVideo();
              setTimeout(() => {
                if (activeDeckRef.current !== deckKey || !enabledRef.current) return;
                try {
                  const st = e.target.getPlayerState();
                  if (st !== 1 && st !== 3) {
                    setIsBuffering(false);
                    setAutoplayBlocked(true);
                  }
                } catch {
                  // ignore
                }
              }, 2200);
            } else {
              // Standby deck: warm buffer silently at volume 0
              slot.warming = true;
              e.target.mute();
              e.target.setVolume(0);
              e.target.playVideo();
            }
          },
          onStateChange: (e) => {
            if (!enabledRef.current) return;

            // Standby deck handling (warm-buffering OR crossfade incoming/outgoing!)
            if (activeDeckRef.current !== deckKey) {
              const job = crossfadeJobRef.current;
              const isIncomingCrossfadeDeck = job && job.toDeck === deckKey;
              const isOutgoingCrossfadeDeck = job && job.fromDeck === deckKey;

              if (isIncomingCrossfadeDeck || isOutgoingCrossfadeDeck) {
                return;
              }

              // Warm buffer locked in! Wait 220ms so first seconds of DASH audio are buffered, then pause cleanly at 0:00
              if (e.data === 1 && slot.warming) {
                if (slot.warmTimer) clearTimeout(slot.warmTimer);
                slot.warmTimer = setTimeout(() => {
                  slot.warmTimer = null;
                  if (activeDeckRef.current === deckKey) return;
                  if (crossfadeJobRef.current?.toDeck === deckKey) return;
                  try {
                    e.target.pauseVideo();
                    e.target.seekTo(0, true);
                    e.target.mute();
                    e.target.setVolume(0);
                  } catch {
                    // ignore
                  }
                  slot.warming = false;
                  slot.warmed = true;
                  if (slot.trackId) {
                    setPreloadedTrackId(slot.trackId);
                  }
                }, 220);
              } else if (e.data === 5 && slot.trackId) {
                // Fallback if muted autoplay was paused -> still mark cued
                setPreloadedTrackId(slot.trackId);
              }
              return;
            }

            const curTrack = latestTrackRef.current;
            if (!curTrack) return;

            if (e.data === 1) {
              if (!doesYtPlayerMatchVideo(e.target, slot.videoId)) return;
              setIsPlaying(true);
              setIsBuffering(false);
              setAutoplayBlocked(false);
              const d = e.target.getDuration();
              if (isValidDuration(d)) {
                setDuration(d);
              }
            } else if (e.data === 2) {
              setIsPlaying(false);
              setIsBuffering(false);
            } else if (e.data === 3) {
              setIsBuffering(true);
            } else if (e.data === 0) {
              if (!doesYtPlayerMatchVideo(e.target, slot.videoId)) return;
              setIsPlaying(false);
              setIsBuffering(false);
              handleEngineFinished(curTrack.id);
            }
          },
          onError: () => {
            if (!enabledRef.current || activeDeckRef.current !== deckKey) return;
            setIsPlaying(false);
            // Force fresh YT.Player on next candidate (loadVideoById on an Error-150 iframe can stay stuck)
            slot.ready = false;
            const curTrack = latestTrackRef.current;
            const st = candidateStateRef.current;
            const list = st.trackId === curTrack?.id ? st.list : curTrack?.videoId ? [curTrack.videoId] : [];
            const idx = st.trackId === curTrack?.id ? st.idx : 0;
            if (idx + 1 < list.length && curTrack) {
              setVideoCandidateState({ trackId: curTrack.id, list, idx: idx + 1 });
              return;
            }
            if (!searchedExtraBackupsRef.current && curTrack) {
              const q = `${curTrack.artist && curTrack.artist !== 'YouTube' ? curTrack.artist : ''} ${curTrack.title}`.trim();
              if (q.length >= 2) {
                searchedExtraBackupsRef.current = true;
                setSearchingBackup(true);
                searchTracks(`${q} audio`, 'youtube')
                  .then(({ tracks }) => {
                    const newIds = tracks
                      .map((t) => t.videoId)
                      .filter((id): id is string => Boolean(id && !list.includes(id)));
                    if (newIds.length > 0) {
                      setVideoCandidateState({
                        trackId: curTrack.id,
                        list: [...list, ...newIds],
                        idx: list.length,
                      });
                    } else {
                      setIsBuffering(false);
                    }
                  })
                  .catch(() => setIsBuffering(false))
                  .finally(() => setSearchingBackup(false));
                return;
              }
            }
            setIsBuffering(false);
          },
        },
      });

      slot.player = player;
    },
    [handleEngineFinished]
  );

  // 1. Activate current track on A/B YouTube decks (seamless no-op if crossfade ALREADY started it!)
  useEffect(() => {
    if (!enabled || !track || engineMode !== 'youtube' || !activeVideoId) {
      // Do not kill an active audio-to-yt crossfade whose handoff is in flight!
      const job = crossfadeJobRef.current;
      const keepAudioToYt = Boolean(job && job.kind === 'audio-to-yt' && track && job.fromTrackId === track.id);
      if (!keepAudioToYt) {
        cancelCrossfade(true);
        (['A', 'B'] as DeckKey[]).forEach((k) => {
          try {
            decksRef.current[k].player?.pauseVideo();
          } catch {
            // ignore
          }
        });
      }
      return;
    }

    const curKey = activeDeckRef.current;
    const curSlot = decksRef.current[curKey];
    const curMount = curKey === 'A' ? deckAMountRef.current : deckBMountRef.current;

    // SEAMLESS HANDOFF GUARD: Crossfade or zero-gap cut ALREADY started this exact track & videoId on activeDeck!
    // Never call loadVideoById, seekTo, or pauseVideo — let it keep playing seamlessly without restarting!
    const isAlreadyPlayingThisTrack =
      Boolean(isYtSlotAlive(curSlot, curMount) && curSlot.videoId === activeVideoId && !curSlot.warming) &&
      (curSlot.trackId === track.id ||
        seamlesslyPlayingTrackIdRef.current === track.id ||
        crossfadeJobRef.current?.toTrackId === track.id);

    if (isAlreadyPlayingThisTrack) {
      if (seamlesslyPlayingTrackIdRef.current === track.id) {
        seamlesslyPlayingTrackIdRef.current = null;
      }
      curSlot.trackId = track.id;
      setIsPlaying(true);
      setIsBuffering(false);
      try {
        if (doesYtPlayerMatchVideo(curSlot.player, activeVideoId)) {
          const d = curSlot.player?.getDuration();
          if (d !== undefined && isValidDuration(d)) setDuration(d);
          const ct = curSlot.player?.getCurrentTime();
          if (ct !== undefined && Number.isFinite(ct) && ct >= 0) {
            setCurrentTime(d && isValidDuration(d) ? Math.min(ct, d) : ct);
          }
        }
      } catch {
        // ignore
      }
      return;
    }

    const otherKey: DeckKey = curKey === 'A' ? 'B' : 'A';
    const otherSlot = decksRef.current[otherKey];
    const otherMount = otherKey === 'A' ? deckAMountRef.current : deckBMountRef.current;

    // GAPLESS INSTANT SWAP: standby deck already warm-preloaded this exact videoId (e.g. Moderator clicked Next)!
    if (isYtSlotAlive(otherSlot, otherMount) && otherSlot.videoId === activeVideoId && otherSlot.warmed) {
      if (otherSlot.warmTimer) {
        clearTimeout(otherSlot.warmTimer);
        otherSlot.warmTimer = null;
      }
      otherSlot.warming = false;

      try {
        decksRef.current[curKey].player?.pauseVideo();
        decksRef.current[curKey].player?.mute();
      } catch {
        // ignore
      }

      activeDeckRef.current = otherKey;
      setActiveDeck(otherKey);
      otherSlot.trackId = track.id;
      setPreloadedTrackId((prev) => (prev === track.id ? null : prev));

      try {
        if (mutedRef.current) otherSlot.player!.mute();
        else otherSlot.player!.unMute();
        otherSlot.player!.setVolume(volumeRef.current);
        let pos = 0;
        try {
          pos = otherSlot.player!.getCurrentTime() || 0;
        } catch {
          pos = 0;
        }
        if (pos > 0.6) {
          otherSlot.player!.seekTo(0, true);
        }
        otherSlot.player!.playVideo();
        // Watchdog: if swapped deck didn't start playing within 2.5s, force loadVideoById
        const swappedTrackId = track.id;
        const swappedVideoId = activeVideoId;
        setTimeout(() => {
          if (activeDeckRef.current !== otherKey || latestTrackRef.current?.id !== swappedTrackId) return;
          try {
            const st = otherSlot.player?.getPlayerState();
            if (st !== 1 && st !== 3) {
              otherSlot.player?.loadVideoById(swappedVideoId, 0);
            }
          } catch {
            // ignore
          }
        }, 2500);
      } catch {
        otherSlot.player!.loadVideoById(activeVideoId, 0);
      }
      return;
    }

    // Standard load into active deck (reuses persistent iframe!)
    try {
      decksRef.current[otherKey].player?.pauseVideo();
      decksRef.current[otherKey].player?.mute();
    } catch {
      // ignore
    }
    setIsBuffering(true);
    ensureYtDeck(curKey, activeVideoId, true, track.id);
  }, [enabled, track?.id, activeVideoId, engineMode, ensureYtDeck, cancelCrossfade]);

  // 2. TRUE WARM PRE-BUFFERING of nextTrack (queue[0]) on the standby YouTube deck
  // Works both when current track is YouTube AND when current track is HTML5 Audio (enabling Audio -> YouTube crossfade!)
  useEffect(() => {
    if (!enabled || !nextTrack?.videoId || (engineMode !== 'youtube' && engineMode !== 'audio')) {
      if (!nextTrack?.audioUrl) setPreloadedTrackId(null);
      return;
    }

    // Do not disturb standby deck while it is fading out the previous track!
    if (isCrossfading) return;

    const standbyKey: DeckKey = activeDeck === 'A' ? 'B' : 'A';
    const standbySlot = decksRef.current[standbyKey];
    const standbyMount = standbyKey === 'A' ? deckAMountRef.current : deckBMountRef.current;
    if (
      isYtSlotAlive(standbySlot, standbyMount) &&
      standbySlot.videoId === nextTrack.videoId &&
      standbySlot.warmed
    ) {
      setPreloadedTrackId(nextTrack.id);
      return;
    }

    // Brief 450ms grace window after track switch, then warm-buffer nextTrack into RAM
    const timer = setTimeout(() => {
      if (!enabledRef.current || crossfadeJobRef.current) return;
      ensureYtDeck(standbyKey, nextTrack.videoId!, false, nextTrack.id);
    }, 450);

    return () => clearTimeout(timer);
  }, [
    enabled,
    activeDeck,
    isCrossfading,
    nextTrack?.id,
    nextTrack?.videoId,
    nextTrack?.audioUrl,
    engineMode,
    ensureYtDeck,
  ]);

  // Precision 80ms clock + Smart Early-Trigger Crossfade / Zero-Gap Engine (supports YT->YT AND YT->Audio!)
  useEffect(() => {
    if (!enabled || engineMode !== 'youtube') return;
    const interval = setInterval(() => {
      const curKey = activeDeckRef.current;
      const curSlot = decksRef.current[curKey];
      const yt = curSlot.player;
      if (!yt || !curSlot.ready || curSlot.warming) return;
      try {
        // Strict guard: never read stale time/duration from previous video while loadVideoById is switching!
        if (!doesYtPlayerMatchVideo(yt, curSlot.videoId)) return;

        const st = yt.getPlayerState();
        const ct = yt.getCurrentTime();
        const dur = yt.getDuration();

        // Only update displayed time/duration once the active video has actually loaded (playing/paused/buffering/ended)
        if (st === 1 || st === 2 || st === 3 || st === 0) {
          if (isValidDuration(dur)) {
            setDuration((prev) => (Math.abs(prev - dur) >= 0.5 ? dur : prev));
            if (Number.isFinite(ct) && ct >= 0) {
              const clamped = Math.min(ct, dur);
              setCurrentTime((prev) => (Math.abs(prev - clamped) >= 0.25 ? clamped : prev));
            }
          } else if (Number.isFinite(ct) && ct >= 0 && st === 1) {
            setCurrentTime((prev) => (Math.abs(prev - ct) >= 0.25 ? ct : prev));
          }
        }

        const curTrack = latestTrackRef.current;
        const next = nextTrackRef.current;
        if (
          st === 1 &&
          curTrack &&
          next &&
          (next.videoId || (next.audioUrl && isSafeHttpUrl(next.audioUrl))) &&
          !repeatOneRef.current &&
          !crossfadeJobRef.current &&
          endedTriggeredForRef.current !== curTrack.id &&
          isValidDuration(dur) &&
          dur > 14 &&
          Number.isFinite(ct) &&
          ct > 3
        ) {
          const remaining = dur - ct;
          const cf = crossfadeRef.current;

          // Case A: YouTube -> YouTube transition
          if (next.videoId) {
            const otherKey: DeckKey = curKey === 'A' ? 'B' : 'A';
            const otherSlot = decksRef.current[otherKey];
            const otherMount = otherKey === 'A' ? deckAMountRef.current : deckBMountRef.current;

            if (!isYtSlotAlive(otherSlot, otherMount) && !otherSlot.warming && remaining <= 18) {
              // Eagerly initialize standby deck if user pasted a link right near the end of current track!
              ensureYtDeck(otherKey, next.videoId, false, next.id);
              return;
            }

            if (isYtSlotAlive(otherSlot, otherMount)) {
              if (cf.enabled) {
                const effectiveFadeSec = Math.max(2, Math.min(cf.durationSec, dur * 0.25));
                if (remaining <= effectiveFadeSec && remaining > 0.15) {
                  triggerYoutubeTransition(
                    curKey,
                    otherKey,
                    curTrack.id,
                    next,
                    Math.round(Math.min(effectiveFadeSec, remaining) * 1000)
                  );
                }
              } else if (remaining <= 0.45 && remaining > 0.05) {
                triggerYoutubeTransition(curKey, otherKey, curTrack.id, next, 380);
              }
            }
          } else if (next.audioUrl && audioPreloadRef.current) {
            // Case B: YouTube -> HTML5 Audio (Audius / direct MP3 link) crossfade!
            const preload = audioPreloadRef.current;
            const triggerSec = cf.enabled ? Math.max(2, Math.min(cf.durationSec, dur * 0.25)) : 0.4;
            if (remaining <= triggerSec && remaining > 0.1) {
              const durationMs = cf.enabled
                ? Math.round(Math.min(triggerSec, remaining) * 1000)
                : 300;
              const startedAt = Date.now();
              try {
                preload.currentTime = 0;
                preload.muted = mutedRef.current;
                preload.volume = cf.enabled ? 0.01 : mutedRef.current ? 0 : volumeRef.current / 100;
                preload.play().catch(() => {
                  // ignore autoplay error
                });
              } catch {
                return;
              }
              setIsCrossfading(cf.enabled);

              const timer = setInterval(() => {
                const p = Math.min(1, (Date.now() - startedAt) / Math.max(180, durationMs));
                const targetVol = mutedRef.current ? 0 : volumeRef.current;
                const outGain = Math.cos(p * Math.PI * 0.5);
                const inGain = Math.sin(p * Math.PI * 0.5);
                try {
                  if (mutedRef.current) {
                    yt.mute();
                    preload.muted = true;
                  } else {
                    preload.muted = false;
                    yt.setVolume(Math.max(0, Math.round(targetVol * outGain)));
                    preload.volume = Math.min(1, (targetVol / 100) * inGain);
                  }
                } catch {
                  // ignore
                }
                if (p >= 1) {
                  clearInterval(timer);
                  crossfadeJobRef.current = null;
                  setIsCrossfading(false);
                  const resumeAtSec = Number.isFinite(preload.currentTime) ? preload.currentTime : 0;
                  audioHandoffRef.current = { trackId: next.id, resumeAtSec };
                  try {
                    yt.setVolume(0);
                    yt.mute();
                    yt.pauseVideo();
                  } catch {
                    // ignore
                  }
                  preload.pause();
                  endedTriggeredForRef.current = curTrack.id;
                  onEndedRef.current(curTrack.id);
                }
              }, 50);

              crossfadeJobRef.current = {
                kind: 'yt-to-audio',
                fromDeck: curKey,
                toDeck: curKey === 'A' ? 'B' : 'A',
                fromTrackId: curTrack.id,
                toTrackId: next.id,
                toVideoId: null,
                startedAt,
                durationMs,
                handoffDone: false,
                timer,
              };
            }
          }
        }
      } catch {
        // ignore
      }
    }, 80);
    return () => clearInterval(interval);
  }, [enabled, engineMode, ensureYtDeck, triggerYoutubeTransition]);

  // Destroy both persistent decks and timers on unmount
  useEffect(() => {
    return () => {
      cancelCrossfade(false);
      (['A', 'B'] as DeckKey[]).forEach((k) => {
        const slot = decksRef.current[k];
        if (slot.warmTimer) clearTimeout(slot.warmTimer);
        try {
          slot.player?.destroy();
        } catch {
          // ignore
        }
        decksRef.current[k] = {
          player: null,
          ready: false,
          videoId: null,
          trackId: null,
          warming: false,
          warmed: false,
          warmTimer: null,
        };
      });
    };
  }, [cancelCrossfade]);

  // 3. Dual-Deck SoundCloud Widget Engine (Deck A + Deck B preloading & crossfade)
  // 3a. Assign current & next SoundCloud tracks to Deck A / Deck B
  useEffect(() => {
    if (!enabled || !track || engineMode !== 'soundcloud' || !track.embedUrl) {
      if (scCrossfadeTimerRef.current) {
        clearInterval(scCrossfadeTimerRef.current);
        scCrossfadeTimerRef.current = null;
      }
      scWidgetRef.current = null;
      setScDecks((prev) =>
        prev.A.src || prev.B.src
          ? { A: { trackId: null, src: null }, B: { trackId: null, src: null } }
          : prev
      );
      return;
    }

    const curTrackId = track.id;
    const curEmbed = track.embedUrl;
    const nextScEmbed =
      nextTrack &&
      nextTrack.id !== curTrackId &&
      nextTrack.provider === 'soundcloud' &&
      !nextTrack.videoId &&
      nextTrack.embedUrl &&
      isSafeHttpUrl(nextTrack.embedUrl)
        ? nextTrack.embedUrl
        : null;
    const nextScTrackId = nextScEmbed && nextTrack ? nextTrack.id : null;

    setScDecks((prev) => {
      // Check if curTrackId is already preloaded in A or B
      let activeKey: DeckKey = activeScDeckRef.current;
      if (prev.A.trackId === curTrackId) {
        activeKey = 'A';
      } else if (prev.B.trackId === curTrackId) {
        activeKey = 'B';
      }
      activeScDeckRef.current = activeKey;
      setActiveScDeck(activeKey);
      const standbyKey: DeckKey = activeKey === 'A' ? 'B' : 'A';

      const nextA = { ...prev.A };
      const nextB = { ...prev.B };
      const activeSlot = activeKey === 'A' ? nextA : nextB;
      const standbySlot = standbyKey === 'A' ? nextA : nextB;

      if (activeSlot.trackId !== curTrackId) {
        activeSlot.trackId = curTrackId;
        activeSlot.src = setScAutoPlay(curEmbed, true);
      }

      // Only mount standby preload iframe AFTER main track is already playing (so 100% bandwidth goes to main track first!)
      if (nextScTrackId && nextScEmbed && isPlaying) {
        if (standbySlot.trackId !== nextScTrackId) {
          standbySlot.trackId = nextScTrackId;
          standbySlot.src = setScAutoPlay(nextScEmbed, false);
        }
      } else if (!nextScTrackId && standbySlot.trackId !== null && standbySlot.trackId !== curTrackId) {
        standbySlot.trackId = null;
        standbySlot.src = null;
      }

      if (
        nextA.trackId === prev.A.trackId &&
        nextA.src === prev.A.src &&
        nextB.trackId === prev.B.trackId &&
        nextB.src === prev.B.src
      ) {
        return prev;
      }
      return { A: nextA, B: nextB };
    });
  }, [enabled, track?.id, track?.embedUrl, nextTrack?.id, nextTrack?.embedUrl, nextTrack?.provider, nextTrack?.videoId, engineMode, isPlaying]);

  // 3b. Bind Standby SoundCloud Deck for REAL silent audio warm-buffering
  const standbyScKey: DeckKey = activeScDeck === 'A' ? 'B' : 'A';
  const standbyScSlot = scDecks[standbyScKey];
  useEffect(() => {
    if (!enabled || engineMode !== 'soundcloud' || !standbyScSlot.trackId || !standbyScSlot.src) {
      return;
    }
    const deckKey = standbyScKey;
    const preTrackId = standbyScSlot.trackId;
    let cancelled = false;
    let warmDone = false;
    let warmTimer: ReturnType<typeof setTimeout> | null = null;
    let boundWidget: ScWidgetInstance | null = null;

    scDeckRuntimeRef.current[deckKey] = {
      widget: null,
      ready: false,
      trackId: preTrackId,
      durationSec: 0,
    };

    const iframeEl = deckKey === 'A' ? scDeckAIframeRef.current : scDeckBIframeRef.current;
    if (!iframeEl) return;

    loadSoundCloudApi().then(() => {
      const currentIframe = deckKey === 'A' ? scDeckAIframeRef.current : scDeckBIframeRef.current;
      if (cancelled || !currentIframe || !window.SC?.Widget) return;
      const widget = window.SC.Widget(currentIframe);
      boundWidget = widget;
      scDeckRuntimeRef.current[deckKey].widget = widget;

      const finishWarmup = () => {
        if (cancelled || warmDone) return;
        // If this deck was already promoted to active before warmup finished, do NOT pause it!
        if (activeScDeckRef.current === deckKey) return;
        warmDone = true;
        try {
          widget.setVolume(0);
          widget.pause();
          widget.seekTo(0);
          widget.unbind(window.SC!.Widget.Events.PLAY);
        } catch {
          // ignore
        }
        scDeckRuntimeRef.current[deckKey].ready = true;
        setPreloadedTrackId(preTrackId);
      };

      widget.bind(window.SC.Widget.Events.PLAY, () => {
        if (cancelled || warmDone || activeScDeckRef.current === deckKey) return;
        try {
          widget.setVolume(0);
        } catch {
          // ignore
        }
        // Let 320ms of real audio buffer into RAM, then park cleanly at 0:00
        if (warmTimer) clearTimeout(warmTimer);
        warmTimer = setTimeout(finishWarmup, 320);
      });

      widget.bind(window.SC.Widget.Events.READY, () => {
        if (cancelled || activeScDeckRef.current === deckKey) return;
        widget.getDuration((ms) => {
          if (cancelled) return;
          const sec = Number.isFinite(ms) ? ms / 1000 : 0;
          scDeckRuntimeRef.current[deckKey].durationSec = sec;
        });
        // Trigger real silent HLS/MP3 buffering at volume 0 (SoundCloud does NOT fetch audio on READY alone!)
        try {
          widget.setVolume(0);
          widget.play();
        } catch {
          // ignore
        }
      });
    });

    return () => {
      cancelled = true;
      if (warmTimer) clearTimeout(warmTimer);
      if (boundWidget && window.SC?.Widget) {
        try {
          boundWidget.unbind(window.SC.Widget.Events.READY);
          boundWidget.unbind(window.SC.Widget.Events.PLAY);
        } catch {
          // ignore
        }
      }
    };
  }, [enabled, engineMode, standbyScKey, standbyScSlot.trackId, standbyScSlot.src]);

  // 3c. Bind Active SoundCloud Deck + Seamless Crossfade into Standby Deck
  const activeScKey: DeckKey = activeScDeck;
  const activeScSlot = scDecks[activeScKey];
  useEffect(() => {
    if (
      !enabled ||
      !track ||
      engineMode !== 'soundcloud' ||
      !activeScSlot.trackId ||
      activeScSlot.trackId !== track.id ||
      !activeScSlot.src
    ) {
      return;
    }

    const deckKey = activeScKey;
    const otherKey: DeckKey = deckKey === 'A' ? 'B' : 'A';
    const activeTrackId = track.id;
    let cancelled = false;
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    let playRetryTimer: ReturnType<typeof setTimeout> | null = null;
    let isPlayingNow = false;
    let scCrossfadeStarted = false;

    const activateReadyWidget = (widget: ScWidgetInstance) => {
      if (cancelled) return;
      if (playRetryTimer) {
        clearTimeout(playRetryTimer);
        playRetryTimer = null;
      }
      scWidgetRef.current = widget;
      scDeckRuntimeRef.current[deckKey].widget = widget;
      scDeckRuntimeRef.current[deckKey].ready = true;
      scDeckRuntimeRef.current[deckKey].trackId = activeTrackId;

      // Start playback immediately without waiting for getDuration callback
      widget.setVolume(mutedRef.current ? 0 : volumeRef.current);
      widget.play();

      widget.getDuration((ms) => {
        if (cancelled || activeTrackId !== latestTrackRef.current?.id || !Number.isFinite(ms)) return;
        const sec = ms / 1000;
        scDeckRuntimeRef.current[deckKey].durationSec = sec;
        if (sec > 0 && sec <= 35 && !searchedExtraBackupsRef.current) {
          searchedExtraBackupsRef.current = true;
          widget.pause();
          setSearchingBackup(true);
          const q = `${track.artist && track.artist !== 'SoundCloud' ? track.artist : ''} ${track.title}`.trim();
          searchTracks(q, 'youtube')
            .then(({ tracks }) => {
              if (cancelled) return;
              const fullIds = tracks.map((t) => t.videoId).filter((id): id is string => Boolean(id));
              if (fullIds.length > 0) {
                setVideoCandidateState({ trackId: activeTrackId, list: fullIds, idx: 0 });
              } else {
                if (isValidDuration(sec)) setDuration(sec);
                widget.play();
              }
            })
            .catch(() => {
              if (!cancelled) {
                if (isValidDuration(sec)) setDuration(sec);
                widget.play();
              }
            })
            .finally(() => {
              if (!cancelled) setSearchingBackup(false);
            });
          return;
        }
        if (isValidDuration(sec)) setDuration(sec);
      });
    };

    loadSoundCloudApi().then(() => {
      const iframeEl = deckKey === 'A' ? scDeckAIframeRef.current : scDeckBIframeRef.current;
      if (cancelled || !iframeEl || !window.SC?.Widget) return;

      const existingRt = scDeckRuntimeRef.current[deckKey];
      const alreadyReady = Boolean(existingRt.ready && existingRt.trackId === activeTrackId && existingRt.widget);
      const widget = alreadyReady && existingRt.widget ? existingRt.widget : window.SC.Widget(iframeEl);
      scWidgetRef.current = widget;
      scDeckRuntimeRef.current[deckKey].widget = widget;

      // Ensure standby deck isn't audibly playing if we switched manually
      const otherRt = scDeckRuntimeRef.current[otherKey];
      if (otherRt.widget && otherRt.trackId !== activeTrackId) {
        try {
          otherRt.widget.setVolume(0);
          otherRt.widget.pause();
        } catch {
          // ignore
        }
      }

      if (alreadyReady) {
        activateReadyWidget(widget);
      } else {
        widget.bind(window.SC.Widget.Events.READY, () => {
          activateReadyWidget(widget);
        });
        // Gentle retry if READY fired before bind() — NEVER blocks real READY event!
        playRetryTimer = setTimeout(() => {
          if (!cancelled && !isPlayingNow) {
            try {
              widget.setVolume(mutedRef.current ? 0 : volumeRef.current);
              widget.play();
            } catch {
              // ignore
            }
          }
        }, 4500);
      }

      widget.bind(window.SC.Widget.Events.PLAY, () => {
        if (!cancelled) {
          isPlayingNow = true;
          setIsPlaying(true);
          setIsBuffering(false);
          setAutoplayBlocked(false);
        }
      });
      widget.bind(window.SC.Widget.Events.PAUSE, () => {
        if (!cancelled && !scCrossfadeStarted) {
          setIsPlaying(false);
          setIsBuffering(false);
        }
      });
      widget.bind(window.SC.Widget.Events.FINISH, () => {
        if (!cancelled && !scCrossfadeStarted) {
          setIsPlaying(false);
          handleEngineFinished(activeTrackId);
        }
      });

      pollInterval = setInterval(() => {
        if (cancelled || !scWidgetRef.current || activeTrackId !== latestTrackRef.current?.id) return;
        scWidgetRef.current.getPosition((ms) => {
          if (
            cancelled ||
            activeTrackId !== latestTrackRef.current?.id ||
            !Number.isFinite(ms) ||
            ms < 0
          ) {
            return;
          }
          const posSec = ms / 1000;
          setCurrentTime(posSec);

          // Check seamless SC -> SC crossfade into preloaded standby deck
          const next = nextTrackRef.current;
          const standbyRt = scDeckRuntimeRef.current[otherKey];
          const dur =
            scDeckRuntimeRef.current[deckKey].durationSec ||
            parseDurationTextSec(latestTrackRef.current?.durationText);
          if (
            !scCrossfadeStarted &&
            !repeatOneRef.current &&
            next &&
            standbyRt.ready &&
            standbyRt.widget &&
            standbyRt.trackId === next.id &&
            isValidDuration(dur) &&
            dur > 12 &&
            posSec > 2
          ) {
            const remaining = dur - posSec;
            const cf = crossfadeRef.current;
            const triggerSec = cf.enabled ? Math.max(2, Math.min(cf.durationSec, dur * 0.25)) : 0.45;
            if (remaining <= triggerSec && remaining > 0.05) {
              scCrossfadeStarted = true;
              const durationMs = cf.enabled ? Math.round(Math.min(triggerSec, remaining) * 1000) : 250;
              const startedAt = Date.now();
              const incoming = standbyRt.widget;
              const outgoing = widget;

              try {
                incoming.setVolume(cf.enabled ? 1 : mutedRef.current ? 0 : volumeRef.current);
                incoming.seekTo(0);
                incoming.play();
              } catch {
                // ignore
              }
              setIsCrossfading(cf.enabled);

              if (scCrossfadeTimerRef.current) clearInterval(scCrossfadeTimerRef.current);
              scCrossfadeTimerRef.current = setInterval(() => {
                const p = Math.min(1, (Date.now() - startedAt) / Math.max(150, durationMs));
                const maxVol = mutedRef.current ? 0 : volumeRef.current;
                try {
                  outgoing.setVolume(Math.max(0, Math.round(maxVol * Math.cos(p * Math.PI * 0.5))));
                  incoming.setVolume(Math.min(100, Math.round(maxVol * Math.sin(p * Math.PI * 0.5))));
                } catch {
                  // ignore
                }
                if (p >= 1) {
                  if (scCrossfadeTimerRef.current) {
                    clearInterval(scCrossfadeTimerRef.current);
                    scCrossfadeTimerRef.current = null;
                  }
                  setIsCrossfading(false);
                  try {
                    outgoing.setVolume(0);
                    outgoing.pause();
                  } catch {
                    // ignore
                  }
                  activeScDeckRef.current = otherKey;
                  setActiveScDeck(otherKey);
                  scWidgetRef.current = incoming;
                  seamlesslyPlayingTrackIdRef.current = next.id;
                  endedTriggeredForRef.current = activeTrackId;
                  onEndedRef.current(activeTrackId);
                }
              }, 60);
            }
          }
        });
      }, 200);
    });

    return () => {
      cancelled = true;
      if (pollInterval) clearInterval(pollInterval);
      if (playRetryTimer) clearTimeout(playRetryTimer);
      if (scCrossfadeTimerRef.current) {
        clearInterval(scCrossfadeTimerRef.current);
        scCrossfadeTimerRef.current = null;
      }
      const rt = scDeckRuntimeRef.current[deckKey];
      if (rt.widget && window.SC?.Widget) {
        try {
          rt.widget.unbind(window.SC.Widget.Events.READY);
          rt.widget.unbind(window.SC.Widget.Events.PLAY);
          rt.widget.unbind(window.SC.Widget.Events.PAUSE);
          rt.widget.unbind(window.SC.Widget.Events.FINISH);
        } catch {
          // ignore
        }
      }
    };
  }, [enabled, track?.id, activeScKey, activeScSlot.trackId, activeScSlot.src, engineMode, handleEngineFinished]);

  // 4. Direct HTML5 Audio Engine + Crossfade Ramp Support
  useEffect(() => {
    const audio = audioRef.current;
    if (!enabled || !audio || !track || engineMode !== 'audio' || !activeAudioUrl) return;
    audio.volume = mutedRef.current ? 0 : volumeRef.current / 100;

    const handoff = audioHandoffRef.current;
    if (handoff && handoff.trackId === track.id && handoff.resumeAtSec > 0.1) {
      audioHandoffRef.current = null;
      const resumeSec = handoff.resumeAtSec;
      const applyResume = () => {
        try {
          if (Number.isFinite(audio.duration) && resumeSec < audio.duration - 1) {
            audio.currentTime = resumeSec;
          }
        } catch {
          // ignore
        }
      };
      if (audio.readyState >= 1) {
        applyResume();
      } else {
        audio.addEventListener('loadedmetadata', applyResume, { once: true });
      }
    }

    const onAudioError = () => {
      if (desktopProxyStreamUrl && activeAudioUrl === desktopProxyStreamUrl) {
        setProxyFailedTrackIds((prev) => (prev[track.id] ? prev : { ...prev, [track.id]: true }));
      }
    };
    audio.addEventListener('error', onAudioError);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setIsBuffering(false);
        setAutoplayBlocked(true);
      });
    }

    return () => {
      audio.removeEventListener('error', onAudioError);
    };
  }, [enabled, track?.id, activeAudioUrl, desktopProxyStreamUrl, engineMode]);

  // HTML5 Audio crossfade/gapless lookahead (supports Audio -> Audio AND Audio -> YouTube!)
  useEffect(() => {
    if (!enabled || engineMode !== 'audio') return;
    const interval = setInterval(() => {
      const audio = audioRef.current;
      const curTrack = latestTrackRef.current;
      const next = nextTrackRef.current;
      if (
        !audio ||
        !curTrack ||
        !next ||
        audio.paused ||
        repeatOneRef.current ||
        crossfadeJobRef.current ||
        endedTriggeredForRef.current === curTrack.id
      ) {
        return;
      }

      const dur = isValidDuration(audio.duration)
        ? audio.duration
        : parseDurationTextSec(curTrack.durationText);
      const ct = audio.currentTime;
      if (!isValidDuration(dur) || dur <= 12 || !Number.isFinite(ct) || ct < 2) return;
      const remaining = dur - ct;
      const cf = crossfadeRef.current;
      const triggerSec = cf.enabled ? Math.max(2, Math.min(cf.durationSec, dur * 0.25)) : 0.4;

      // Case A: Audio -> Audio crossfade
      if ((next.audioUrl || nextDesktopProxyStreamUrlRef.current) && audioPreloadRef.current) {
        const preload = audioPreloadRef.current;
        const nextStream = nextDesktopProxyStreamUrlRef.current || next.audioUrl;
        if (nextStream && preload.src !== nextStream) {
          preload.src = nextStream;
        }
        if (remaining <= triggerSec && remaining > 0.05) {
          const durationMs = cf.enabled ? Math.round(Math.min(triggerSec, remaining) * 1000) : 250;
          const startedAt = Date.now();
          preload.currentTime = 0;
          preload.muted = mutedRef.current;
          preload.volume = cf.enabled ? 0.01 : mutedRef.current ? 0 : volumeRef.current / 100;
          preload.play().catch(() => {
            // ignore autoplay error
          });
          setIsCrossfading(cf.enabled);

          const timer = setInterval(() => {
            const p = Math.min(1, (Date.now() - startedAt) / Math.max(150, durationMs));
            const maxVol = mutedRef.current ? 0 : volumeRef.current / 100;
            audio.volume = Math.max(0, maxVol * Math.cos(p * Math.PI * 0.5));
            preload.volume = Math.min(1, maxVol * Math.sin(p * Math.PI * 0.5));

            if (p >= 1) {
              clearInterval(timer);
              crossfadeJobRef.current = null;
              setIsCrossfading(false);
              const resumeAtSec = Number.isFinite(preload.currentTime) ? preload.currentTime : 0;
              audioHandoffRef.current = { trackId: next.id, resumeAtSec };
              audio.pause();
              preload.pause();
              endedTriggeredForRef.current = curTrack.id;
              onEndedRef.current(curTrack.id);
            }
          }, 50);

          crossfadeJobRef.current = {
            kind: 'audio',
            fromDeck: 'A',
            toDeck: 'B',
            fromTrackId: curTrack.id,
            toTrackId: next.id,
            toVideoId: null,
            startedAt,
            durationMs,
            handoffDone: false,
            timer,
          };
        }
        return;
      }

      // Case B: Audio (Audius / MP3) -> YouTube seamless crossfade!
      if (next.videoId) {
        const standbyKey: DeckKey = activeDeckRef.current === 'A' ? 'B' : 'A';
        const standbySlot = decksRef.current[standbyKey];
        const standbyMount = standbyKey === 'A' ? deckAMountRef.current : deckBMountRef.current;

        if (!isYtSlotAlive(standbySlot, standbyMount) && !standbySlot.warming && remaining <= 18) {
          ensureYtDeck(standbyKey, next.videoId, false, next.id);
          return;
        }

        if (isYtSlotAlive(standbySlot, standbyMount) && remaining <= triggerSec && remaining > 0.1) {
          const durationMs = cf.enabled ? Math.round(Math.min(triggerSec, remaining) * 1000) : 320;
          const startedAt = Date.now();
          if (standbySlot.warmTimer) {
            clearTimeout(standbySlot.warmTimer);
            standbySlot.warmTimer = null;
          }
          standbySlot.warming = false;
          standbySlot.trackId = next.id;
          try {
            if (standbySlot.videoId !== next.videoId) {
              standbySlot.videoId = next.videoId;
              standbySlot.player!.mute();
              standbySlot.player!.setVolume(0);
              standbySlot.player!.loadVideoById(next.videoId, 0);
            } else {
              if (!standbySlot.warmed) standbySlot.player!.seekTo(0, true);
              standbySlot.player!.playVideo();
            }
            if (mutedRef.current) standbySlot.player!.mute();
            else standbySlot.player!.unMute();
            standbySlot.player!.setVolume(cf.enabled ? 1 : volumeRef.current);
          } catch {
            return;
          }

          setIsCrossfading(cf.enabled);
          const finishAudioToYtHandoff = () => {
            const job = crossfadeJobRef.current;
            if (!job || job.handoffDone) return;
            job.handoffDone = true;
            activeDeckRef.current = standbyKey;
            setActiveDeck(standbyKey);
            seamlesslyPlayingTrackIdRef.current = next.id;
            endedTriggeredForRef.current = curTrack.id;
            setPreloadedTrackId(null);
            onEndedRef.current(curTrack.id);
          };

          const timer = setInterval(() => {
            const job = crossfadeJobRef.current;
            if (!job) {
              clearInterval(timer);
              return;
            }
            const p = Math.min(1, (Date.now() - startedAt) / Math.max(180, durationMs));
            const targetVol = mutedRef.current ? 0 : volumeRef.current;
            const outGain = Math.cos(p * Math.PI * 0.5);
            const inGain = Math.sin(p * Math.PI * 0.5);
            try {
              audio.volume = Math.max(0, (targetVol / 100) * outGain);
              if (mutedRef.current) {
                standbySlot.player?.mute();
              } else {
                standbySlot.player?.unMute();
                standbySlot.player?.setVolume(Math.max(0, Math.round(targetVol * inGain)));
              }
            } catch {
              // ignore
            }
            if (p >= 0.5 && !job.handoffDone) {
              finishAudioToYtHandoff();
            }
            if (p >= 1) {
              try {
                audio.pause();
                audio.volume = 0;
                if (!mutedRef.current) {
                  standbySlot.player?.unMute();
                  standbySlot.player?.setVolume(targetVol);
                }
              } catch {
                // ignore
              }
              finishAudioToYtHandoff();
              clearInterval(timer);
              crossfadeJobRef.current = null;
              setIsCrossfading(false);
            }
          }, 50);

          crossfadeJobRef.current = {
            kind: 'audio-to-yt',
            fromDeck: activeDeckRef.current,
            toDeck: standbyKey,
            fromTrackId: curTrack.id,
            toTrackId: next.id,
            toVideoId: next.videoId,
            startedAt,
            durationMs,
            handoffDone: false,
            timer,
          };
        }
      }
    }, 100);
    return () => clearInterval(interval);
  }, [enabled, engineMode, ensureYtDeck]);

  // Sync volume & mute to active engine (skipped when crossfade timer owns per-frame volume)
  useEffect(() => {
    if (!enabled || crossfadeJobRef.current) return;
    const yt = getActiveYtPlayer();
    if (yt) {
      try {
        yt.setVolume(volume);
        if (muted) yt.mute();
        else yt.unMute();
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
  }, [enabled, volume, muted, activeDeck, getActiveYtPlayer]);

  // Broadcast live telemetry snapshot (throttled ~450ms) for Moderator remote sync
  const telemetrySnapshotRef = useRef<PlaybackTelemetry | null>(null);
  telemetrySnapshotRef.current = {
    trackId: track?.id ?? null,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    muted,
    preloadedTrackId,
    isCrossfading,
    autoplayBlocked,
    updatedAt: Date.now(),
  };

  useEffect(() => {
    if (!enabled || !onTelemetryRef.current) return;
    if (telemetrySnapshotRef.current) {
      onTelemetryRef.current(telemetrySnapshotRef.current);
    }
  }, [enabled, track?.id, isPlaying, isBuffering, volume, muted, preloadedTrackId, isCrossfading, autoplayBlocked]);

  const lastSentTelemetryKeyRef = useRef<string>('');
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      const snap = telemetrySnapshotRef.current;
      if (!snap || !onTelemetryRef.current) return;
      const key = `${snap.trackId}|${snap.isPlaying}|${snap.isBuffering}|${Math.round(snap.currentTime * 2)}|${Math.round(snap.duration)}|${snap.volume}|${snap.muted}|${snap.isCrossfading}`;
      if (key === lastSentTelemetryKeyRef.current) return;
      lastSentTelemetryKeyRef.current = key;
      onTelemetryRef.current(snap);
    }, 800);
    return () => clearInterval(timer);
  }, [enabled]);

  const play = useCallback(() => {
    if (!enabled || !track) return;
    if (engineMode === 'youtube') {
      getActiveYtPlayer()?.playVideo();
      setAutoplayBlocked(false);
    } else if (engineMode === 'audio' && audioRef.current) {
      audioRef.current.play().catch(() => setAutoplayBlocked(true));
      setAutoplayBlocked(false);
    } else if (engineMode === 'soundcloud' && scWidgetRef.current) {
      scWidgetRef.current.play();
    }
  }, [enabled, track, engineMode, getActiveYtPlayer]);

  const pause = useCallback(() => {
    if (!enabled || !track) return;
    if (engineMode === 'youtube') {
      getActiveYtPlayer()?.pauseVideo();
    } else if (engineMode === 'audio' && audioRef.current) {
      audioRef.current.pause();
    } else if (engineMode === 'soundcloud' && scWidgetRef.current) {
      scWidgetRef.current.pause();
    }
  }, [enabled, track, engineMode, getActiveYtPlayer]);

  const togglePlay = useCallback(() => {
    if (isPlaying) pause();
    else play();
  }, [isPlaying, pause, play]);

  const seek = useCallback(
    (nextSec: number) => {
      cancelCrossfade(true);
      setCurrentTime(nextSec);
      if (engineMode === 'youtube') {
        getActiveYtPlayer()?.seekTo(nextSec, true);
      } else if (engineMode === 'audio' && audioRef.current) {
        audioRef.current.currentTime = nextSec;
      } else if (engineMode === 'soundcloud' && scWidgetRef.current) {
        scWidgetRef.current.seekTo(nextSec * 1000);
      }
    },
    [engineMode, getActiveYtPlayer, cancelCrossfade]
  );

  const applyRemoteCommand = useCallback(
    (cmd: RemotePlaybackCommand) => {
      if (!enabled) return;
      switch (cmd.action) {
        case 'play':
          play();
          break;
        case 'pause':
          pause();
          break;
        case 'togglePlay':
          togglePlay();
          break;
        case 'seek':
          seek(cmd.seconds);
          break;
        case 'setVolume':
          setVolume(cmd.volume);
          if (cmd.volume > 0 && mutedRef.current) setMuted(false);
          break;
        case 'setMuted':
          setMuted(cmd.muted);
          break;
        case 'setRepeatOne':
          setRepeatOne(cmd.repeatOne);
          break;
      }
    },
    [enabled, play, pause, togglePlay, seek]
  );

  const selectManualTrackStream = useCallback(
    (videoId?: string | null, fallbackIds?: string[], audioUrl?: string | null) => {
      const curId = latestTrackRef.current?.id ?? null;
      if (videoId) {
        setVideoCandidateState({
          trackId: curId,
          list: [videoId, ...(fallbackIds ?? [])],
          idx: 0,
        });
      } else if (audioUrl) {
        setOverrideAudioUrl(audioUrl);
      }
    },
    []
  );

  const handleAudioMetadata = useCallback(
    (e: React.SyntheticEvent<HTMLAudioElement>) => {
      const rawDur = e.currentTarget.duration;
      const cur = latestTrackRef.current;
      const dur = isValidDuration(rawDur) ? rawDur : parseDurationTextSec(cur?.durationText);
      if (cur && dur > 0 && dur <= 32 && !searchedExtraBackupsRef.current) {
        searchedExtraBackupsRef.current = true;
        e.currentTarget.pause();
        setSearchingBackup(true);
        const q = `${cur.artist || ''} ${cur.title}`.trim();
        searchTracks(q, 'youtube')
          .then(({ tracks }) => {
            const fullIds = tracks.map((t) => t.videoId).filter((id): id is string => Boolean(id));
            if (fullIds.length > 0) {
              setVideoCandidateState({ trackId: cur.id, list: fullIds, idx: 0 });
            } else if (isValidDuration(dur)) {
              setDuration(dur);
            }
          })
          .catch(() => {
            if (isValidDuration(dur)) setDuration(dur);
          })
          .finally(() => setSearchingBackup(false));
        return;
      }
      if (isValidDuration(dur)) {
        setDuration(dur);
      }
    },
    []
  );

  const triggerSmoothSkip = useCallback(() => {
    const cur = latestTrackRef.current;
    if (!cur) return;

    // Seek to right before the crossfade window so the gapless engine smoothly
    // fades out the current track and blends in the next track instead of cutting abruptly.
    if (hasNativeControls && isValidDuration(duration)) {
      const fadeSec = crossfadeRef.current.enabled
        ? Math.max(2, crossfadeRef.current.durationSec)
        : 2;
      const tailOffset = nextTrack ? fadeSec + 0.65 : 1.5;
      const targetSec = Math.max(0, duration - tailOffset);
      if (currentTime < targetSec - 0.5) {
        seek(targetSec);
      }
      if (!isPlaying) {
        play();
      }
      return;
    }

    // Fallback for non-seekable embeds or unresolved tracks
    handleEngineFinished(cur.id);
  }, [currentTime, duration, handleEngineFinished, hasNativeControls, isPlaying, nextTrack, play, seek]);

  return {
    // State
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    muted,
    repeatOne,
    preferWidget,
    autoplayBlocked,
    activeDeck,
    preloadedTrackId,
    isCrossfading,
    engineMode,
    hasNativeControls,
    activeVideoId,
    activeAudioUrl,
    searchingBackup,

    // Refs for JSX mounts
    deckAMountRef,
    deckBMountRef,
    audioRef,
    audioPreloadRef,
    scIframeRef,
    scDeckAIframeRef,
    scDeckBIframeRef,
    scDecks,

    // Setters & controls
    setVolume,
    setMuted,
    setRepeatOne,
    setPreferWidget,
    setIsPlaying,
    setIsBuffering,
    setAutoplayBlocked,
    setCurrentTime,
    setPreloadedTrackId,
    play,
    pause,
    togglePlay,
    seek,
    triggerSmoothSkip,
    applyRemoteCommand,
    selectManualTrackStream,
    handleAudioMetadata,
    handleEngineFinished,
  };
}
