import { Loader2 } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LandingView } from './components/LandingView';
import { useAdaptiveTrackPalette } from './hooks/useAdaptiveTrackPalette';

const GuestView = lazy(() =>
  import('./components/GuestView').then((m) => ({ default: m.GuestView }))
);
const HostView = lazy(() =>
  import('./components/HostView').then((m) => ({ default: m.HostView }))
);
const ScreenView = lazy(() =>
  import('./components/ScreenView').then((m) => ({ default: m.ScreenView }))
);
import { type RoomNotificationEvent, useRoomSocket } from './hooks/useRoomSocket';
import { rgbaFromHex } from './shared/screenThemes';
import {
  createRoom,
  fetchRoom,
  formatTimeoutShort,
  getOrCreateGuestClientId,
  renewGuestSession,
  resolveJoinCode,
} from './lib/api';
import {
  clearWorkspaceSession,
  loadWorkspaceSession,
  saveWorkspaceSession,
} from './lib/storage';
import {
  DEFAULT_GUEST_TIMEOUT_SEC,
  type GuestSessionInfo,
  type PartyReactionEvent,
  type PlaybackTelemetry,
  type PublicRoomState,
  type RemotePlaybackCommand,
} from './shared/types';

type ViewMode = 'landing' | 'host' | 'screen' | 'guest';

function getInitialUrlCode(): { code: string; hintRole: 'screen' | 'auto' } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const screenRaw = params.get('screen');
    if (screenRaw) {
      const cleaned = screenRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      if (cleaned) return { code: cleaned, hintRole: 'screen' };
    }
    const raw = params.get('join') || params.get('room');
    if (!raw) return null;
    const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    return cleaned ? { code: cleaned, hintRole: 'auto' } : null;
  } catch {
    return null;
  }
}

export default function App() {
  const guestClientId = useMemo(() => getOrCreateGuestClientId(), []);
  const isEmbeddedPreview = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get('preview') === '1';
    } catch {
      return false;
    }
  }, []);
  const savedBootSession = useMemo(
    () => (isEmbeddedPreview ? null : loadWorkspaceSession()),
    [isEmbeddedPreview]
  );

  const [mode, setMode] = useState<ViewMode>('landing');
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [hostToken, setHostToken] = useState<string | null>(
    () => savedBootSession?.hostToken ?? null
  );
  const [hostRoomCode, setHostRoomCode] = useState<string | null>(
    () => savedBootSession?.hostRoomCode ?? null
  );
  const [activeScreenCode, setActiveScreenCode] = useState<string | null>(
    () => savedBootSession?.activeScreenCode ?? null
  );

  // Real-time Moderator <-> Screen sync state
  const [screenTelemetry, setScreenTelemetry] = useState<PlaybackTelemetry | null>(null);
  const [screenReactions, setScreenReactions] = useState<PartyReactionEvent[]>([]);
  const commandSeqRef = useRef(0);
  const [incomingScreenCommand, setIncomingScreenCommand] = useState<{
    seq: number;
    command: RemotePlaybackCommand;
  } | null>(null);

  // Server-authoritative guest session timer & track quota state (survives F5 refresh!)
  const [guestSession, setGuestSession] = useState<GuestSessionInfo | null>(null);
  const [guestSessionExpiresAt, setGuestSessionExpiresAt] = useState<number>(
    () => Date.now() + DEFAULT_GUEST_TIMEOUT_SEC * 1000
  );
  const [guestExpiredReason, setGuestExpiredReason] = useState<string | null>(null);

  const [bootingJoin, setBootingJoin] = useState<boolean>(() =>
    Boolean(getInitialUrlCode() || savedBootSession)
  );
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentSubmissionAlert, setRecentSubmissionAlert] = useState<{
    trackTitle: string;
    submittedBy: string;
  } | null>(null);
  const [guestRejectionAlerts, setGuestRejectionAlerts] = useState<
    Array<{
      trackId: string;
      trackTitle: string;
      trackArtist?: string;
      rejectReason?: string;
      receivedAt: number;
    }>
  >([]);

  const applyServerGuestSession = useCallback(
    (session: GuestSessionInfo | null | undefined, fallbackTimeoutSec?: number) => {
      if (session) {
        setGuestSession(session);
        setGuestSessionExpiresAt(session.expiresAt);
        if (session.expired) {
          setGuestExpiredReason(
            `Прошло время сессии (${formatTimeoutShort(session.timeoutSec)}) — гость автоматически отключён для разгрузки комнаты.`
          );
        } else {
          setGuestExpiredReason(null);
        }
      } else {
        const sec = fallbackTimeoutSec ?? DEFAULT_GUEST_TIMEOUT_SEC;
        setGuestSession(null);
        setGuestExpiredReason(null);
        setGuestSessionExpiresAt(Date.now() + sec * 1000);
      }
    },
    []
  );

  // Persist active workspace session whenever mode/room changes so page reload never drops the user
  useEffect(() => {
    if (isEmbeddedPreview || mode === 'landing' || !room) return;
    saveWorkspaceSession({
      mode,
      roomCode: room.code,
      hostToken,
      hostRoomCode,
      activeScreenCode: activeScreenCode ?? room.screenCode ?? null,
      savedAt: Date.now(),
    });
  }, [isEmbeddedPreview, mode, room, hostToken, hostRoomCode, activeScreenCode]);

  // Boot: restore from URL (?join= / ?screen=) OR saved localStorage session on refresh
  useEffect(() => {
    const initialUrl = getInitialUrlCode();
    let cancelled = false;

    const boot = async () => {
      if (initialUrl) {
        setBootingJoin(true);
        try {
          const res = await resolveJoinCode(initialUrl.code);
          if (cancelled) return;
          setRoom(res.room);
          setError(null);
          if (res.role === 'screen' && res.screenCode) {
            setActiveScreenCode(res.screenCode);
            setMode('screen');
          } else {
            applyServerGuestSession(res.guestSession, res.room.settings.guestTimeoutSec);
            setMode('guest');
          }
        } catch (err) {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : 'Комната или экран не найдены.');
          setMode('landing');
        } finally {
          if (!cancelled) setBootingJoin(false);
        }
        return;
      }

      if (!savedBootSession) {
        setBootingJoin(false);
        return;
      }

      setBootingJoin(true);
      try {
        if (savedBootSession.mode === 'host' && savedBootSession.hostToken) {
          const res = await fetchRoom(savedBootSession.roomCode, savedBootSession.hostToken);
          if (cancelled) return;
          if (res.room.screenCode) {
            setRoom(res.room);
            setHostToken(savedBootSession.hostToken);
            setHostRoomCode(res.room.code);
            setActiveScreenCode(res.room.screenCode);
            setMode('host');
          } else {
            // Host token no longer valid for this room
            clearWorkspaceSession();
            setMode('landing');
          }
        } else if (savedBootSession.mode === 'screen' && savedBootSession.activeScreenCode) {
          const res = await resolveJoinCode(savedBootSession.activeScreenCode);
          if (cancelled) return;
          if (res.role === 'screen' && res.screenCode) {
            setRoom(res.room);
            setActiveScreenCode(res.screenCode);
            setMode('screen');
          } else {
            clearWorkspaceSession();
            setMode('landing');
          }
        } else if (savedBootSession.mode === 'guest') {
          const res = await fetchRoom(savedBootSession.roomCode);
          if (cancelled) return;
          setRoom(res.room);
          applyServerGuestSession(res.guestSession, res.room.settings.guestTimeoutSec);
          setMode('guest');
        } else {
          setMode('landing');
        }
      } catch {
        if (cancelled) return;
        clearWorkspaceSession();
        setMode('landing');
      } finally {
        if (!cancelled) setBootingJoin(false);
      }
    };

    boot();

    return () => {
      cancelled = true;
    };
  }, [applyServerGuestSession, savedBootSession]);

  const handleNotification = useCallback(
    (notif: RoomNotificationEvent) => {
      if (mode === 'host' && notif.event === 'track_submitted') {
        setRecentSubmissionAlert({
          trackTitle: notif.trackTitle,
          submittedBy: notif.submittedBy,
        });
      } else if (
        mode === 'guest' &&
        notif.event === 'track_rejected' &&
        (!notif.targetGuestClientId || notif.targetGuestClientId === guestClientId)
      ) {
        const key = notif.trackId || `${notif.trackTitle}-${notif.receivedAt}`;
        setGuestRejectionAlerts((prev) => {
          const filtered = prev.filter((a) => a.trackId !== key);
          return [
            {
              trackId: key,
              trackTitle: notif.trackTitle,
              trackArtist: notif.trackArtist,
              rejectReason: notif.rejectReason,
              receivedAt: notif.receivedAt,
            },
            ...filtered,
          ].slice(0, 5);
        });
      }
    },
    [mode, guestClientId]
  );

  const handleRemoteCommand = useCallback((command: RemotePlaybackCommand) => {
    commandSeqRef.current += 1;
    setIncomingScreenCommand({ seq: commandSeqRef.current, command });
  }, []);

  const handleTelemetry = useCallback((telemetry: PlaybackTelemetry) => {
    setScreenTelemetry(telemetry);
  }, []);

  const handlePartyReaction = useCallback((reaction: PartyReactionEvent) => {
    setScreenReactions((prev) => [...prev.slice(-11), reaction]);
    window.setTimeout(() => {
      setScreenReactions((prev) => prev.filter((item) => item.id !== reaction.id));
    }, 3200);
  }, []);

  const handleRoomNotFound = useCallback((message: string) => {
    clearWorkspaceSession();
    setError(message);
    setRoom(null);
    setMode('landing');
  }, []);

  const handleSessionInfo = useCallback(
    (info: {
      expiresAt: number;
      timeoutSec: number;
      tracksSubmitted?: number;
      maxTracks?: number;
      remainingTracks?: number | null;
      timerStarted?: boolean;
    }) => {
      setGuestSessionExpiresAt(info.expiresAt);
      const timerStarted = info.timerStarted ?? info.expiresAt > 0;
      setGuestSession((prev) => ({
        startedAt: prev?.startedAt ?? Date.now(),
        expiresAt: info.expiresAt,
        timeoutSec: info.timeoutSec,
        tracksSubmitted: info.tracksSubmitted ?? prev?.tracksSubmitted ?? 0,
        maxTracks: info.maxTracks ?? prev?.maxTracks ?? 0,
        remainingTracks:
          info.remainingTracks !== undefined ? info.remainingTracks : prev?.remainingTracks ?? null,
        expired: timerStarted && info.expiresAt <= Date.now(),
        timerStarted,
      }));
    },
    []
  );

  const handleSessionExpired = useCallback((reason: string) => {
    setGuestExpiredReason(reason);
    setGuestSession((prev) =>
      prev ? { ...prev, expired: true, remainingTracks: 0 } : null
    );
  }, []);

  const handleLocalGuestExpire = useCallback(() => {
    const sec = room?.settings.guestTimeoutSec ?? DEFAULT_GUEST_TIMEOUT_SEC;
    setGuestExpiredReason(
      `Прошло время сессии (${formatTimeoutShort(sec)}) — гость автоматически отключён для разгрузки комнаты.`
    );
    setGuestSession((prev) =>
      prev ? { ...prev, expired: true, remainingTracks: 0 } : null
    );
  }, [room?.settings.guestTimeoutSec]);

  const socketRole = mode === 'host' ? 'host' : mode === 'screen' ? 'screen' : 'guest';

  const { connected, sendHostCommand, sendScreenTelemetry, notifyScreenTrackEnded } =
    useRoomSocket({
      roomCode: room?.code ?? null,
      role: socketRole,
      hostToken: mode === 'host' ? hostToken ?? undefined : undefined,
      screenCode: mode === 'screen' ? activeScreenCode ?? undefined : undefined,
      guestClientId: mode === 'guest' ? guestClientId : undefined,
      disabled: mode === 'landing' || (mode === 'guest' && Boolean(guestExpiredReason)),
      onRoomUpdate: (nextRoom) => {
        setRoom(nextRoom);
        if (!nextRoom.screenOnline) {
          setScreenTelemetry(null);
        }
      },
      onReaction: handlePartyReaction,
      onNotification: handleNotification,
      onRemoteCommand: handleRemoteCommand,
      onTelemetry: handleTelemetry,
      onNotFound: handleRoomNotFound,
      onSessionInfo: handleSessionInfo,
      onSessionExpired: handleSessionExpired,
    });

  const handleCreateHostRoom = async (roomName: string) => {
    setCreating(true);
    setError(null);
    try {
      const created = await createRoom(roomName);
      setRoom(created.room);
      setHostToken(created.hostToken);
      setHostRoomCode(created.room.code);
      setActiveScreenCode(created.screenCode);
      setGuestExpiredReason(null);
      setMode('host');
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать комнату.');
    } finally {
      setCreating(false);
    }
  };

  // Smart single-field join: Guest code -> Guest mode, Screen code -> Screen mode!
  const handleJoinByCode = async (code: string) => {
    setJoining(true);
    setError(null);
    try {
      const resolved = await resolveJoinCode(code);
      setRoom(resolved.room);
      if (resolved.role === 'screen' && resolved.screenCode) {
        setActiveScreenCode(resolved.screenCode);
        setMode('screen');
        window.history.replaceState({}, '', `/?screen=${encodeURIComponent(resolved.screenCode)}`);
      } else {
        applyServerGuestSession(resolved.guestSession, resolved.room.settings.guestTimeoutSec);
        setMode('guest');
        window.history.replaceState({}, '', `/?join=${encodeURIComponent(resolved.room.code)}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Комната или экран с таким кодом не найдены.');
    } finally {
      setJoining(false);
    }
  };

  const handleSwitchToGuestPreview = () => {
    if (!room) return;
    fetchRoom(room.code)
      .then((res) => {
        setRoom(res.room);
        applyServerGuestSession(res.guestSession, res.room.settings.guestTimeoutSec);
      })
      .catch(() => {
        applyServerGuestSession(null, room.settings.guestTimeoutSec);
      });
    setMode('guest');
  };

  const handleReturnToHost = () => {
    if (!room || !hostToken || hostRoomCode !== room.code) return;
    setGuestExpiredReason(null);
    setMode('host');
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleReconnectGuest = () => {
    if (!room) return;
    renewGuestSession(room.code, guestClientId)
      .then(({ room: refreshed, guestSession: renewed }) => {
        setRoom(refreshed);
        applyServerGuestSession(renewed, refreshed.settings.guestTimeoutSec);
      })
      .catch(() => {
        // fallback fetch
        fetchRoom(room.code)
          .then(({ room: refreshed, guestSession: sess }) => {
            setRoom(refreshed);
            applyServerGuestSession(sess, refreshed.settings.guestTimeoutSec);
          })
          .catch(() => {
            // socket will sync state on reconnect
          });
      });
  };

  const handleLeave = () => {
    clearWorkspaceSession();
    setRoom(null);
    setHostToken(null);
    setHostRoomCode(null);
    setActiveScreenCode(null);
    setGuestSession(null);
    setMode('landing');
    setRecentSubmissionAlert(null);
    setGuestRejectionAlerts([]);
    setGuestExpiredReason(null);
    setScreenTelemetry(null);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const ambientTrackPalette = useAdaptiveTrackPalette(
    room?.nowPlaying ?? null,
    mode !== 'landing' && mode !== 'screen' && Boolean(room?.nowPlaying)
  );

  useEffect(() => {
    const root = document.documentElement;
    if (ambientTrackPalette) {
      root.style.setProperty(
        '--ambient-primary',
        rgbaFromHex(ambientTrackPalette.accent, 0.56, 'rgba(245, 245, 247, 0.24)')
      );
      root.style.setProperty(
        '--ambient-secondary',
        rgbaFromHex(ambientTrackPalette.accentSecondary, 0.42, 'rgba(166, 166, 174, 0.16)')
      );
    } else {
      root.style.setProperty('--ambient-primary', 'rgba(245, 245, 247, 0.24)');
      root.style.setProperty('--ambient-secondary', 'rgba(166, 166, 174, 0.16)');
    }
  }, [ambientTrackPalette]);

  const ambientBackdrop =
    mode !== 'screen' ? (
      <div aria-hidden="true" className="club-ambient-stage">
        <div className="club-ambient-orb-primary" />
        <div className="club-ambient-orb-secondary" />
      </div>
    ) : null;

  if (bootingJoin) {
    return (
      <>
        {ambientBackdrop}
        <div className="relative z-10 min-h-screen text-[#F5F5F7] flex flex-col items-center justify-center gap-3 p-6">
          <Loader2 className="w-6 h-6 text-[#F5F5F7] animate-spin" strokeWidth={1.5} />
          <p className="text-sm text-[#A6A6AE]">Восстанавливаем сессию комнаты</p>
        </div>
      </>
    );
  }

  const viewFallback = (
    <div className="relative z-10 min-h-screen text-[#F5F5F7] flex flex-col items-center justify-center gap-3 p-6">
      <Loader2 className="w-6 h-6 text-[#F5F5F7] animate-spin" strokeWidth={1.5} />
      <p className="text-sm text-[#A6A6AE]">Загружаем интерфейс</p>
    </div>
  );

  if (mode === 'host' && room && hostToken) {
    return (
      <>
        {ambientBackdrop}
        <div className="relative z-10">
          <Suspense fallback={viewFallback}>
            <HostView
              room={room}
              hostToken={hostToken}
              connected={connected}
              screenTelemetry={screenTelemetry}
              recentSubmissionAlert={recentSubmissionAlert}
              onDismissAlert={() => setRecentSubmissionAlert(null)}
              onSendRemoteCommand={sendHostCommand}
              onRoomChange={setRoom}
              onSwitchToGuestPreview={handleSwitchToGuestPreview}
              onLeaveHost={handleLeave}
            />
          </Suspense>
        </div>
      </>
    );
  }

  if (mode === 'screen' && room) {
    return (
      <Suspense fallback={viewFallback}>
        <ScreenView
          room={room}
          connected={connected}
          incomingCommand={incomingScreenCommand}
          reactions={screenReactions}
          onTelemetry={sendScreenTelemetry}
          onTrackEnded={notifyScreenTrackEnded}
          onLeaveScreen={handleLeave}
        />
      </Suspense>
    );
  }

  if (mode === 'guest' && room) {
    return (
      <>
        {ambientBackdrop}
        <div className="relative z-10">
          <Suspense fallback={viewFallback}>
            <GuestView
              room={room}
              guestClientId={guestClientId}
              guestSession={guestSession}
              connected={connected}
              sessionExpiresAt={guestSessionExpiresAt}
              sessionExpiredReason={guestExpiredReason}
              rejectionAlerts={guestRejectionAlerts}
              onDismissRejectionAlert={(trackId) =>
                setGuestRejectionAlerts((prev) => prev.filter((a) => a.trackId !== trackId))
              }
              canReturnToHost={Boolean(hostToken && hostRoomCode === room.code)}
              onReturnToHost={handleReturnToHost}
              onLeaveRoom={handleLeave}
              onReconnectGuest={handleReconnectGuest}
              onLocalExpire={handleLocalGuestExpire}
              onRoomChange={setRoom}
              onGuestSessionChange={(nextSession) => {
                if (nextSession) {
                  applyServerGuestSession(nextSession, room.settings.guestTimeoutSec);
                }
              }}
            />
          </Suspense>
        </div>
      </>
    );
  }

  return (
    <>
      {ambientBackdrop}
      <div className="relative z-10">
        <LandingView
          creating={creating}
          joining={joining}
          error={error}
          onCreateHostRoom={handleCreateHostRoom}
          onJoinByCode={handleJoinByCode}
        />
      </div>
    </>
  );
}
