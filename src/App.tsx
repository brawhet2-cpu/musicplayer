import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GuestView } from './components/GuestView';
import { HostView } from './components/HostView';
import { LandingView } from './components/LandingView';
import { ScreenView } from './components/ScreenView';
import { type RoomNotificationEvent, useRoomSocket } from './hooks/useRoomSocket';
import {
  createRoom,
  fetchRoom,
  formatTimeoutShort,
  getOrCreateGuestClientId,
  resolveJoinCode,
} from './lib/api';
import {
  DEFAULT_GUEST_TIMEOUT_SEC,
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

  const [mode, setMode] = useState<ViewMode>('landing');
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  // Host token & screen pairing code stay strictly in React memory (never localStorage)
  const [hostToken, setHostToken] = useState<string | null>(null);
  const [hostRoomCode, setHostRoomCode] = useState<string | null>(null);
  const [activeScreenCode, setActiveScreenCode] = useState<string | null>(null);

  // Real-time Moderator <-> Screen sync state
  const [screenTelemetry, setScreenTelemetry] = useState<PlaybackTelemetry | null>(null);
  const commandSeqRef = useRef(0);
  const [incomingScreenCommand, setIncomingScreenCommand] = useState<{
    seq: number;
    command: RemotePlaybackCommand;
  } | null>(null);

  // Guest configurable auto-disconnect session state
  const [guestSessionExpiresAt, setGuestSessionExpiresAt] = useState<number>(
    () => Date.now() + DEFAULT_GUEST_TIMEOUT_SEC * 1000
  );
  const [guestExpiredReason, setGuestExpiredReason] = useState<string | null>(null);

  const [bootingJoin, setBootingJoin] = useState<boolean>(() => Boolean(getInitialUrlCode()));
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentSubmissionAlert, setRecentSubmissionAlert] = useState<{
    trackTitle: string;
    submittedBy: string;
  } | null>(null);

  const startFreshGuestSession = useCallback((timeoutSec?: number) => {
    const sec = timeoutSec ?? DEFAULT_GUEST_TIMEOUT_SEC;
    setGuestExpiredReason(null);
    setGuestSessionExpiresAt(Date.now() + sec * 1000);
  }, []);

  // Auto-join from QR URL (/?join=CODE) or Screen pairing link (/?screen=CODE)
  useEffect(() => {
    const initial = getInitialUrlCode();
    if (!initial) return;

    let cancelled = false;
    setBootingJoin(true);
    resolveJoinCode(initial.code)
      .then((res) => {
        if (cancelled) return;
        setRoom(res.room);
        setError(null);
        if (res.role === 'screen' && res.screenCode) {
          setActiveScreenCode(res.screenCode);
          setMode('screen');
        } else {
          startFreshGuestSession(res.room.settings.guestTimeoutSec);
          setMode('guest');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Комната или экран не найдены.');
        setMode('landing');
      })
      .finally(() => {
        if (!cancelled) setBootingJoin(false);
      });

    return () => {
      cancelled = true;
    };
  }, [startFreshGuestSession]);

  const handleNotification = useCallback(
    (notif: RoomNotificationEvent) => {
      if (mode === 'host' && notif.event === 'track_submitted') {
        setRecentSubmissionAlert({
          trackTitle: notif.trackTitle,
          submittedBy: notif.submittedBy,
        });
      }
    },
    [mode]
  );

  const handleRemoteCommand = useCallback((command: RemotePlaybackCommand) => {
    commandSeqRef.current += 1;
    setIncomingScreenCommand({ seq: commandSeqRef.current, command });
  }, []);

  const handleTelemetry = useCallback((telemetry: PlaybackTelemetry) => {
    setScreenTelemetry(telemetry);
  }, []);

  const handleRoomNotFound = useCallback((message: string) => {
    setError(message);
    setRoom(null);
    setMode('landing');
  }, []);

  const handleSessionInfo = useCallback((expiresAt: number) => {
    setGuestSessionExpiresAt(expiresAt);
  }, []);

  const handleSessionExpired = useCallback((reason: string) => {
    setGuestExpiredReason(reason);
  }, []);

  const handleLocalGuestExpire = useCallback(() => {
    const sec = room?.settings.guestTimeoutSec ?? DEFAULT_GUEST_TIMEOUT_SEC;
    setGuestExpiredReason(
      `Прошло время сессии (${formatTimeoutShort(sec)}) — гость автоматически отключён для разгрузки комнаты.`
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
        startFreshGuestSession(resolved.room.settings.guestTimeoutSec);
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
    startFreshGuestSession(room.settings.guestTimeoutSec);
    setMode('guest');
  };

  const handleReturnToHost = () => {
    if (!room || !hostToken || hostRoomCode !== room.code) return;
    setGuestExpiredReason(null);
    setMode('host');
  };

  const handleReconnectGuest = () => {
    if (!room) return;
    startFreshGuestSession(room.settings.guestTimeoutSec);
    fetchRoom(room.code)
      .then(({ room: refreshed }) => setRoom(refreshed))
      .catch(() => {
        // socket will sync state on reconnect
      });
  };

  const handleLeave = () => {
    setRoom(null);
    setMode('landing');
    setRecentSubmissionAlert(null);
    setGuestExpiredReason(null);
    setScreenTelemetry(null);
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  if (bootingJoin) {
    return (
      <div className="min-h-screen bg-[#090E14] text-slate-100 flex flex-col items-center justify-center gap-3 p-6">
        <Loader2 className="w-7 h-7 text-teal-400 animate-spin" />
        <p className="text-sm text-slate-400">Подключаемся к комнате эфира...</p>
      </div>
    );
  }

  if (mode === 'host' && room && hostToken) {
    return (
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
    );
  }

  if (mode === 'screen' && room) {
    return (
      <ScreenView
        room={room}
        connected={connected}
        incomingCommand={incomingScreenCommand}
        onTelemetry={sendScreenTelemetry}
        onTrackEnded={notifyScreenTrackEnded}
        onLeaveScreen={handleLeave}
      />
    );
  }

  if (mode === 'guest' && room) {
    return (
      <GuestView
        room={room}
        guestClientId={guestClientId}
        connected={connected}
        sessionExpiresAt={guestSessionExpiresAt}
        sessionExpiredReason={guestExpiredReason}
        canReturnToHost={Boolean(hostToken && hostRoomCode === room.code)}
        onReturnToHost={handleReturnToHost}
        onLeaveRoom={handleLeave}
        onReconnectGuest={handleReconnectGuest}
        onLocalExpire={handleLocalGuestExpire}
        onRoomChange={setRoom}
      />
    );
  }

  return (
    <LandingView
      creating={creating}
      joining={joining}
      error={error}
      onCreateHostRoom={handleCreateHostRoom}
      onJoinByCode={handleJoinByCode}
    />
  );
}
