import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { GuestView } from './components/GuestView';
import { HostView } from './components/HostView';
import { LandingView } from './components/LandingView';
import { type RoomNotificationEvent, useRoomSocket } from './hooks/useRoomSocket';
import { createRoom, fetchRoom, getOrCreateGuestClientId } from './lib/api';
import { GUEST_SESSION_TTL_MS, type PublicRoomState } from './shared/types';

type ViewMode = 'landing' | 'host' | 'guest';

function getJoinCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('join') || params.get('room');
    if (!raw) return null;
    const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    return cleaned || null;
  } catch {
    return null;
  }
}

export default function App() {
  const guestClientId = useMemo(() => getOrCreateGuestClientId(), []);

  const [mode, setMode] = useState<ViewMode>('landing');
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  // Host token stays strictly in React memory (never written to localStorage/sessionStorage)
  const [hostToken, setHostToken] = useState<string | null>(null);
  const [hostRoomCode, setHostRoomCode] = useState<string | null>(null);

  // Guest 5-minute auto-disconnect session state
  const [guestSessionExpiresAt, setGuestSessionExpiresAt] = useState<number>(
    () => Date.now() + GUEST_SESSION_TTL_MS
  );
  const [guestExpiredReason, setGuestExpiredReason] = useState<string | null>(null);

  const [bootingJoin, setBootingJoin] = useState<boolean>(() => Boolean(getJoinCodeFromUrl()));
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentSubmissionAlert, setRecentSubmissionAlert] = useState<{
    trackTitle: string;
    submittedBy: string;
  } | null>(null);

  const startFreshGuestSession = useCallback(() => {
    setGuestExpiredReason(null);
    setGuestSessionExpiresAt(Date.now() + GUEST_SESSION_TTL_MS);
  }, []);

  // If opened via QR code URL (/?join=CODE), join immediately as Guest
  useEffect(() => {
    const initialCode = getJoinCodeFromUrl();
    if (!initialCode) return;

    let cancelled = false;
    setBootingJoin(true);
    fetchRoom(initialCode)
      .then(({ room: fetched }) => {
        if (cancelled) return;
        setRoom(fetched);
        startFreshGuestSession();
        setMode('guest');
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Комната не найдена.');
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
    setGuestExpiredReason(
      'Прошло 5 минут — гостевая сессия автоматически завершена, чтобы не нагружать сайт.'
    );
  }, []);

  const { connected } = useRoomSocket({
    roomCode: room?.code ?? null,
    role: mode === 'host' ? 'host' : 'guest',
    hostToken: mode === 'host' ? hostToken ?? undefined : undefined,
    guestClientId: mode === 'guest' ? guestClientId : undefined,
    disabled: mode === 'guest' && Boolean(guestExpiredReason),
    onRoomUpdate: setRoom,
    onNotification: handleNotification,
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

  const handleJoinGuestRoom = async (code: string) => {
    setJoining(true);
    setError(null);
    try {
      const { room: fetched } = await fetchRoom(code);
      setRoom(fetched);
      startFreshGuestSession();
      setMode('guest');
      window.history.replaceState({}, '', `/?join=${encodeURIComponent(fetched.code)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Комната с таким кодом не найдена.');
    } finally {
      setJoining(false);
    }
  };

  const handleSwitchToGuestPreview = () => {
    if (!room) return;
    startFreshGuestSession();
    setMode('guest');
  };

  const handleReturnToHost = () => {
    if (!room || !hostToken || hostRoomCode !== room.code) return;
    setGuestExpiredReason(null);
    setMode('host');
  };

  const handleReconnectGuest = () => {
    if (!room) return;
    startFreshGuestSession();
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
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  if (bootingJoin) {
    return (
      <div className="min-h-screen bg-[#0C0D10] text-[#F4F3EF] flex flex-col items-center justify-center gap-3 p-6">
        <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
        <p className="text-sm text-[#9B9EA8]">Подключаемся к комнате эфира...</p>
      </div>
    );
  }

  if (mode === 'host' && room && hostToken) {
    return (
      <HostView
        room={room}
        hostToken={hostToken}
        connected={connected}
        recentSubmissionAlert={recentSubmissionAlert}
        onDismissAlert={() => setRecentSubmissionAlert(null)}
        onRoomChange={setRoom}
        onSwitchToGuestPreview={handleSwitchToGuestPreview}
        onLeaveHost={handleLeave}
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
      onJoinGuestRoom={handleJoinGuestRoom}
    />
  );
}
