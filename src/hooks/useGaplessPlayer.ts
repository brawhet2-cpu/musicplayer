import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isSafeHttpUrl, prefetchTrackLyrics, searchTracks } from '../lib/api';
import type { PlaybackTelemetry, RemotePlaybackCommand, TrackItem } from '../shared/types';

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
}

interface UseGaplessPlayerOptions {
  track: TrackItem | null;
  nextTrack: TrackItem | null;
  enabled: boolean;
  onTrackEnded: (trackId: string) => void;
  onTelemetryChange?: (telemetry: PlaybackTelemetry) => void;
}

export function useGaplessPlayer({
  track,
  nextTrack,
  enabled,
  onTrackEnded,
  onTelemetryChange,
}: UseGaplessPlayerOptions) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(85);
  const [muted, setMuted] = useState(false);
  const [repeatOne, setRepeatOne] = useState(false);
  const [preferWidget, setPreferWidget] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [activeDeck, setActiveDeck] = useState<DeckKey>('A');
  const [preloadedTrackId, setPreloadedTrackId] = useState<string | null>(null);

  const [videoCandidateList, setVideoCandidateList] = useState<string[]>([]);
  const [videoCandidateIdx, setVideoCandidateIdx] = useState(0);
  const [searchingBackup, setSearchingBackup] = useState(false);
  const [overrideAudioUrl, setOverrideAudioUrl] = useState<string | null>(null);

  const deckAMountRef = useRef<HTMLDivElement | null>(null);
  const deckBMountRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scIframeRef = useRef<HTMLIFrameElement | null>(null);
  const scWidgetRef = useRef<ScWidgetInstance | null>(null);

  const decksRef = useRef<Record<DeckKey, DeckSlot>>({
    A: { player: null, ready: false, videoId: null, trackId: null },
    B: { player: null, ready: false, videoId: null, trackId: null },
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
  const onEndedRef = useRef(onTrackEnded);
  onEndedRef.current = onTrackEnded;
  const onTelemetryRef = useRef(onTelemetryChange);
  onTelemetryRef.current = onTelemetryChange;
  const latestTrackRef = useRef<TrackItem | null>(track);
  latestTrackRef.current = track;
  const endedTriggeredForRef = useRef<string | null>(null);
  const searchedExtraBackupsRef = useRef(false);
  const candidateListRef = useRef<string[]>([]);
  candidateListRef.current = videoCandidateList;
  const candidateIdxRef = useRef<number>(0);
  candidateIdxRef.current = videoCandidateIdx;

  // Reset per-track metadata strictly when track.id changes
  useEffect(() => {
    const current = latestTrackRef.current;
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setIsBuffering(Boolean(current && enabledRef.current));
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
      setVideoCandidateList(uniqueIds);
      setVideoCandidateIdx(0);
    } else {
      setVideoCandidateList([]);
      setVideoCandidateIdx(0);
    }
  }, [track?.id]);

  // Prefetch next track's lyrics as soon as queue[0] appears
  useEffect(() => {
    if (nextTrack) {
      prefetchTrackLyrics(nextTrack);
    }
  }, [nextTrack?.id, nextTrack]);

  const activeVideoId = videoCandidateList[videoCandidateIdx] ?? null;
  const activeAudioUrl = overrideAudioUrl ?? track?.audioUrl ?? null;

  const engineMode: EngineMode = useMemo(() => {
    if (!track || !enabled) return 'unresolved';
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
  }, [track, enabled, preferWidget, activeVideoId, activeAudioUrl]);

  const hasNativeControls =
    enabled && (engineMode === 'youtube' || engineMode === 'audio' || engineMode === 'soundcloud');

  const getActiveYtPlayer = useCallback((): YtPlayerInstance | null => {
    return decksRef.current[activeDeckRef.current].player;
  }, []);

  const handleEngineFinished = useCallback(
    (trackId: string) => {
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
      onEndedRef.current(trackId);
    },
    [getActiveYtPlayer]
  );

  // Helper to create a persistent YT deck slot (A or B)
  const ensureYtDeck = useCallback(
    async (deckKey: DeckKey, initialVideoId: string, autoplay: boolean, trackId: string) => {
      await loadYouTubeApi();
      const mountEl = deckKey === 'A' ? deckAMountRef.current : deckBMountRef.current;
      if (!mountEl || !window.YT?.Player) return;

      const slot = decksRef.current[deckKey];
      if (slot.player && slot.ready) {
        slot.videoId = initialVideoId;
        slot.trackId = trackId;
        if (autoplay) {
          if (mutedRef.current) slot.player.mute();
          else slot.player.unMute();
          slot.player.setVolume(volumeRef.current);
          slot.player.loadVideoById(initialVideoId, 0);
        } else {
          slot.player.mute();
          slot.player.cueVideoById(initialVideoId, 0);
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
      }

      mountEl.replaceChildren();
      const targetDiv = document.createElement('div');
      targetDiv.className = 'w-full h-full';
      mountEl.appendChild(targetDiv);

      slot.videoId = initialVideoId;
      slot.trackId = trackId;

      const player = new window.YT.Player(targetDiv, {
        videoId: initialVideoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: autoplay ? 1 : 0,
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
              e.target.setVolume(volumeRef.current);
              if (mutedRef.current) e.target.mute();
              else e.target.unMute();
              if (autoplay) {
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
                }, 1800);
              }
            } else {
              // Standby preloaded deck: keep silent & cued at 0:00
              e.target.mute();
              e.target.cueVideoById(slot.videoId || initialVideoId, 0);
              if (slot.trackId) {
                setPreloadedTrackId(slot.trackId);
              }
            }
          },
          onStateChange: (e) => {
            if (!enabledRef.current) return;
            // Standby deck finished cueing -> ready for instant swap!
            if (activeDeckRef.current !== deckKey) {
              if (e.data === 5 && slot.trackId) {
                setPreloadedTrackId(slot.trackId);
              }
              return;
            }
            const curTrack = latestTrackRef.current;
            if (!curTrack) return;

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
              handleEngineFinished(curTrack.id);
            }
          },
          onError: () => {
            if (!enabledRef.current || activeDeckRef.current !== deckKey) return;
            setIsPlaying(false);
            const curTrack = latestTrackRef.current;
            const list = candidateListRef.current;
            const idx = candidateIdxRef.current;
            if (idx + 1 < list.length) {
              setVideoCandidateIdx(idx + 1);
              return;
            }
            if (!searchedExtraBackupsRef.current && curTrack) {
              const q = `${curTrack.artist && curTrack.artist !== 'YouTube' ? curTrack.artist : ''} ${curTrack.title}`.trim();
              if (q.length >= 2) {
                searchedExtraBackupsRef.current = true;
                setSearchingBackup(true);
                searchTracks(`${q} audio`)
                  .then(({ tracks }) => {
                    const newIds = tracks
                      .map((t) => t.videoId)
                      .filter((id): id is string => Boolean(id && !list.includes(id)));
                    if (newIds.length > 0) {
                      setVideoCandidateList((prev) => [...prev, ...newIds]);
                      setVideoCandidateIdx(list.length);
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

  // 1. Activate current track on A/B YouTube decks (instant swap if already preloaded on standby!)
  useEffect(() => {
    if (!enabled || !track || engineMode !== 'youtube' || !activeVideoId) {
      // Pause both decks if disabled or non-YouTube mode
      (['A', 'B'] as DeckKey[]).forEach((k) => {
        try {
          decksRef.current[k].player?.pauseVideo();
        } catch {
          // ignore
        }
      });
      return;
    }

    const curKey = activeDeckRef.current;
    const otherKey: DeckKey = curKey === 'A' ? 'B' : 'A';
    const otherSlot = decksRef.current[otherKey];

    // GAPLESS INSTANT SWAP: standby deck already preloaded this exact videoId!
    if (otherSlot.player && otherSlot.ready && otherSlot.videoId === activeVideoId) {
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
        if (mutedRef.current) otherSlot.player.mute();
        else otherSlot.player.unMute();
        otherSlot.player.setVolume(volumeRef.current);
        otherSlot.player.seekTo(0, true);
        otherSlot.player.playVideo();
      } catch {
        // fallback to loadVideoById
        otherSlot.player.loadVideoById(activeVideoId, 0);
      }
      return;
    }

    // Standard load into active deck (reuses existing iframe!)
    try {
      decksRef.current[otherKey].player?.pauseVideo();
      decksRef.current[otherKey].player?.mute();
    } catch {
      // ignore
    }
    setIsBuffering(true);
    ensureYtDeck(curKey, activeVideoId, true, track.id);
  }, [enabled, track?.id, activeVideoId, engineMode, ensureYtDeck]);

  // 2. Background Preload of nextTrack (queue[0]) on the standby YouTube deck!
  useEffect(() => {
    if (!enabled || !nextTrack?.videoId || engineMode !== 'youtube') {
      if (!nextTrack?.audioUrl) setPreloadedTrackId(null);
      return;
    }

    const standbyKey: DeckKey = activeDeck === 'A' ? 'B' : 'A';
    const standbySlot = decksRef.current[standbyKey];
    if (standbySlot.ready && standbySlot.videoId === nextTrack.videoId) {
      setPreloadedTrackId(nextTrack.id);
      return;
    }

    // Small 900ms delay after track switch so active playback claims full bandwidth first
    const timer = setTimeout(() => {
      if (!enabledRef.current) return;
      ensureYtDeck(standbyKey, nextTrack.videoId!, false, nextTrack.id);
    }, 900);

    return () => clearTimeout(timer);
  }, [enabled, activeDeck, nextTrack?.id, nextTrack?.videoId, nextTrack?.audioUrl, engineMode, ensureYtDeck]);

  // Poll active YouTube deck playback clock at 120ms for smooth karaoke sync
  useEffect(() => {
    if (!enabled || engineMode !== 'youtube') return;
    const interval = setInterval(() => {
      const yt = getActiveYtPlayer();
      if (!yt) return;
      try {
        const ct = yt.getCurrentTime();
        const dur = yt.getDuration();
        if (Number.isFinite(ct)) setCurrentTime(ct);
        if (Number.isFinite(dur) && dur > 0) setDuration(dur);
      } catch {
        // ignore
      }
    }, 120);
    return () => clearInterval(interval);
  }, [enabled, engineMode, getActiveYtPlayer]);

  // Destroy both persistent decks on unmount
  useEffect(() => {
    return () => {
      (['A', 'B'] as DeckKey[]).forEach((k) => {
        try {
          decksRef.current[k].player?.destroy();
        } catch {
          // ignore
        }
        decksRef.current[k] = { player: null, ready: false, videoId: null, trackId: null };
      });
    };
  }, []);

  // 3. SoundCloud Widget Engine
  useEffect(() => {
    if (!enabled || !track || engineMode !== 'soundcloud' || !track.embedUrl) {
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
        widget.setVolume(mutedRef.current ? 0 : volumeRef.current);
        widget.getDuration((ms) => {
          if (cancelled || !Number.isFinite(ms)) return;
          const sec = ms / 1000;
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
  }, [enabled, track?.id, track?.embedUrl, engineMode, handleEngineFinished]);

  // 4. Direct HTML5 Audio Engine
  useEffect(() => {
    const audio = audioRef.current;
    if (!enabled || !audio || !track || engineMode !== 'audio' || !activeAudioUrl) return;
    audio.volume = mutedRef.current ? 0 : volumeRef.current / 100;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setIsBuffering(false);
        setAutoplayBlocked(true);
      });
    }
  }, [enabled, track?.id, activeAudioUrl, engineMode]);

  // Sync volume & mute to active engine
  useEffect(() => {
    if (!enabled) return;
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
    autoplayBlocked,
    updatedAt: Date.now(),
  };

  useEffect(() => {
    if (!enabled || !onTelemetryRef.current) return;
    // Emit immediately on key discrete state changes
    if (telemetrySnapshotRef.current) {
      onTelemetryRef.current(telemetrySnapshotRef.current);
    }
  }, [enabled, track?.id, isPlaying, isBuffering, volume, muted, preloadedTrackId, autoplayBlocked]);

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      if (telemetrySnapshotRef.current && onTelemetryRef.current) {
        onTelemetryRef.current(telemetrySnapshotRef.current);
      }
    }, 500);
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
      setCurrentTime(nextSec);
      if (engineMode === 'youtube') {
        getActiveYtPlayer()?.seekTo(nextSec, true);
      } else if (engineMode === 'audio' && audioRef.current) {
        audioRef.current.currentTime = nextSec;
      } else if (engineMode === 'soundcloud' && scWidgetRef.current) {
        scWidgetRef.current.seekTo(nextSec * 1000);
      }
    },
    [engineMode, getActiveYtPlayer]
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
      if (videoId) {
        setVideoCandidateList([videoId, ...(fallbackIds ?? [])]);
        setVideoCandidateIdx(0);
      } else if (audioUrl) {
        setOverrideAudioUrl(audioUrl);
      }
    },
    []
  );

  const handleAudioMetadata = useCallback(
    (e: React.SyntheticEvent<HTMLAudioElement>) => {
      const dur = e.currentTarget.duration || 0;
      const cur = latestTrackRef.current;
      if (cur && dur > 0 && dur <= 32 && !searchedExtraBackupsRef.current) {
        searchedExtraBackupsRef.current = true;
        e.currentTarget.pause();
        setSearchingBackup(true);
        const q = `${cur.artist || ''} ${cur.title}`.trim();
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
    },
    []
  );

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
    engineMode,
    hasNativeControls,
    activeVideoId,
    activeAudioUrl,
    searchingBackup,

    // Refs for JSX mounts
    deckAMountRef,
    deckBMountRef,
    audioRef,
    scIframeRef,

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
    applyRemoteCommand,
    selectManualTrackStream,
    handleAudioMetadata,
    handleEngineFinished,
  };
}
