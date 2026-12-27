import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRoom } from '../lib/api';
import type {
  ClientWsMessage,
  PartyReactionEvent,
  PlaybackTelemetry,
  PublicRoomState,
  RemotePlaybackCommand,
  ServerWsMessage,
} from '../shared/types';

export interface RoomNotificationEvent {
  event: 'track_submitted' | 'track_approved' | 'track_rejected';
  trackId?: string;
  trackTitle: string;
  trackArtist?: string;
  submittedBy: string;
  rejectReason?: string;
  targetGuestClientId?: string;
  receivedAt: number;
}

interface UseRoomSocketOptions {
  roomCode: string | null;
  role: 'host' | 'screen' | 'guest';
  hostToken?: string;
  screenCode?: string;
  guestClientId?: string;
  disabled?: boolean;
  onRoomUpdate: (room: PublicRoomState) => void;
  onReaction?: (reaction: PartyReactionEvent) => void;
  onNotification?: (notif: RoomNotificationEvent) => void;
  onRemoteCommand?: (command: RemotePlaybackCommand) => void;
  onTelemetry?: (telemetry: PlaybackTelemetry) => void;
  onNotFound?: (message: string) => void;
  onSessionInfo?: (info: {
    expiresAt: number;
    timeoutSec: number;
    tracksSubmitted?: number;
    maxTracks?: number;
    remainingTracks?: number | null;
    timerStarted?: boolean;
  }) => void;
  onSessionExpired?: (reason: string) => void;
}

export function useRoomSocket({
  roomCode,
  role,
  hostToken,
  screenCode,
  guestClientId,
  disabled = false,
  onRoomUpdate,
  onReaction,
  onNotification,
  onRemoteCommand,
  onTelemetry,
  onNotFound,
  onSessionInfo,
  onSessionExpired,
}: UseRoomSocketOptions): {
  connected: boolean;
  sendHostCommand: (command: RemotePlaybackCommand) => void;
  sendScreenTelemetry: (telemetry: PlaybackTelemetry) => void;
  notifyScreenTrackEnded: (trackId: string) => void;
} {
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);

  const callbacksRef = useRef({
    onRoomUpdate,
    onReaction,
    onNotification,
    onRemoteCommand,
    onTelemetry,
    onNotFound,
    onSessionInfo,
    onSessionExpired,
  });
  callbacksRef.current = {
    onRoomUpdate,
    onReaction,
    onNotification,
    onRemoteCommand,
    onTelemetry,
    onNotFound,
    onSessionInfo,
    onSessionExpired,
  };

  useEffect(() => {
    if (!roomCode || disabled) {
      setConnected(false);
      socketRef.current = null;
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
          const { room } = await fetchRoom(roomCode, role === 'host' ? hostToken : undefined);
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
        socketRef.current = socket;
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
          screenCode: role === 'screen' ? screenCode : undefined,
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
          } else if (data.type === 'room:reaction') {
            callbacksRef.current.onReaction?.(data.reaction);
          } else if (data.type === 'room:notification') {
            callbacksRef.current.onNotification?.({
              event: data.event,
              trackId: data.trackId,
              trackTitle: data.trackTitle,
              trackArtist: data.trackArtist,
              submittedBy: data.submittedBy,
              rejectReason: data.rejectReason,
              targetGuestClientId: data.targetGuestClientId,
              receivedAt: Date.now(),
            });
          } else if (data.type === 'playback:command') {
            callbacksRef.current.onRemoteCommand?.(data.command);
          } else if (data.type === 'playback:telemetry') {
            callbacksRef.current.onTelemetry?.(data.telemetry);
          } else if (data.type === 'session:info') {
            callbacksRef.current.onSessionInfo?.({
              expiresAt: data.expiresAt,
              timeoutSec: data.timeoutSec,
              tracksSubmitted: data.tracksSubmitted,
              maxTracks: data.maxTracks,
              remainingTracks: data.remainingTracks,
              timerStarted: data.timerStarted,
            });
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
        if (socketRef.current === socket) {
          socketRef.current = null;
        }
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
      socketRef.current = null;
    };
  }, [roomCode, role, hostToken, screenCode, guestClientId, disabled]);

  const sendHostCommand = useCallback((command: RemotePlaybackCommand) => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'host:command', command } satisfies ClientWsMessage));
    }
  }, []);

  const sendScreenTelemetry = useCallback((telemetry: PlaybackTelemetry) => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'screen:telemetry', telemetry } satisfies ClientWsMessage));
    }
  }, []);

  const notifyScreenTrackEnded = useCallback((trackId: string) => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'screen:trackEnded', trackId } satisfies ClientWsMessage));
    }
  }, []);

  return { connected, sendHostCommand, sendScreenTelemetry, notifyScreenTrackEnded };
}
