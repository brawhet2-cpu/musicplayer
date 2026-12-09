import { useEffect, useRef, useState } from 'react';
import { fetchRoom } from '../lib/api';
import type { ClientWsMessage, PublicRoomState, ServerWsMessage } from '../shared/types';

export interface RoomNotificationEvent {
  event: 'track_submitted' | 'track_approved' | 'track_rejected';
  trackTitle: string;
  submittedBy: string;
  receivedAt: number;
}

interface UseRoomSocketOptions {
  roomCode: string | null;
  role: 'host' | 'guest';
  hostToken?: string;
  guestClientId?: string;
  disabled?: boolean;
  onRoomUpdate: (room: PublicRoomState) => void;
  onNotification?: (notif: RoomNotificationEvent) => void;
  onNotFound?: (message: string) => void;
  onSessionInfo?: (expiresAt: number) => void;
  onSessionExpired?: (reason: string) => void;
}

export function useRoomSocket({
  roomCode,
  role,
  hostToken,
  guestClientId,
  disabled = false,
  onRoomUpdate,
  onNotification,
  onNotFound,
  onSessionInfo,
  onSessionExpired,
}: UseRoomSocketOptions): { connected: boolean } {
  const [connected, setConnected] = useState(false);

  const callbacksRef = useRef({
    onRoomUpdate,
    onNotification,
    onNotFound,
    onSessionInfo,
    onSessionExpired,
  });
  callbacksRef.current = {
    onRoomUpdate,
    onNotification,
    onNotFound,
    onSessionInfo,
    onSessionExpired,
  };

  useEffect(() => {
    if (!roomCode || disabled) {
      setConnected(false);
      return;
    }

    let disposed = false;
    let expired = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    const startFallbackPoll = () => {
      if (fallbackPollTimer || expired || disposed) return;
      fallbackPollTimer = setInterval(async () => {
        if (disposed || expired) return;
        try {
          const { room } = await fetchRoom(roomCode);
          callbacksRef.current.onRoomUpdate(room);
        } catch {
          // ignore transient poll failures
        }
      }, 5000);
    };

    const stopFallbackPoll = () => {
      if (fallbackPollTimer) {
        clearInterval(fallbackPollTimer);
        fallbackPollTimer = null;
      }
    };

    const connect = () => {
      if (disposed || expired) return;
      try {
        socket = new WebSocket(wsUrl);
      } catch {
        startFallbackPoll();
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (disposed || expired || !socket) return;
        attempt = 0;
        setConnected(true);
        stopFallbackPoll();

        const joinMsg: ClientWsMessage = {
          type: 'join',
          roomCode,
          role,
          hostToken: role === 'host' ? hostToken : undefined,
          guestClientId: role === 'guest' ? guestClientId : undefined,
        };
        socket.send(JSON.stringify(joinMsg));
      };

      socket.onmessage = (event) => {
        if (disposed) return;
        try {
          const data = JSON.parse(event.data) as ServerWsMessage;
          if (data.type === 'room:state') {
            callbacksRef.current.onRoomUpdate(data.room);
          } else if (data.type === 'room:notification') {
            callbacksRef.current.onNotification?.({
              event: data.event,
              trackTitle: data.trackTitle,
              submittedBy: data.submittedBy,
              receivedAt: Date.now(),
            });
          } else if (data.type === 'session:info') {
            callbacksRef.current.onSessionInfo?.(data.expiresAt);
          } else if (data.type === 'session:expired') {
            expired = true;
            setConnected(false);
            stopFallbackPoll();
            if (reconnectTimer) clearTimeout(reconnectTimer);
            callbacksRef.current.onSessionExpired?.(data.reason);
          } else if (data.type === 'error') {
            callbacksRef.current.onNotFound?.(data.message);
          }
        } catch {
          // ignore malformed frames
        }
      };

      socket.onclose = (ev) => {
        if (disposed) return;
        setConnected(false);
        if (ev.code === 4001 || expired) {
          expired = true;
          stopFallbackPoll();
          return;
        }
        startFallbackPoll();
        scheduleReconnect();
      };

      socket.onerror = () => {
        if (disposed) return;
        setConnected(false);
      };
    };

    const scheduleReconnect = () => {
      if (disposed || expired || reconnectTimer) return;
      const delay = Math.min(10_000, 1000 * Math.pow(1.6, attempt));
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    connect();

    return () => {
      disposed = true;
      stopFallbackPoll();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onclose = null;
        socket.onerror = null;
        socket.close();
      }
    };
  }, [roomCode, role, hostToken, guestClientId, disabled]);

  return { connected };
}
