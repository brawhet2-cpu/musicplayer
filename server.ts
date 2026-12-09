import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  findPlayableAudioFallback,
  resolveTrackMetadata,
  searchPlayableTracks,
} from './server/linkResolver.ts';
import { RoomStore } from './server/roomStore.ts';
import type { ClientWsMessage, ServerWsMessage } from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const store = new RoomStore();

interface SocketMeta {
  ws: WebSocket;
  roomCode: string | null;
  role: 'host' | 'guest';
  guestClientId: string | null;
}

const clients = new Set<SocketMeta>();

// Simple sliding-window rate limiter per IP for URL resolution & submissions
const rateMap = new Map<string, number[]>();
function isRateLimited(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const timestamps = (rateMap.get(key) ?? []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    rateMap.set(key, timestamps);
    return true;
  }
  timestamps.push(now);
  rateMap.set(key, timestamps);
  return false;
}

function getRoomPresence(roomCode: string): { connectedGuests: number; hostOnline: boolean } {
  const normalized = store.normalizeCode(roomCode);
  let hostOnline = false;
  const guestIds = new Set<string>();
  let anonGuests = 0;

  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.roomCode !== normalized) continue;
    if (client.role === 'host') {
      hostOnline = true;
    } else if (client.guestClientId) {
      guestIds.add(client.guestClientId);
    } else {
      anonGuests += 1;
    }
  }

  return {
    connectedGuests: guestIds.size + anonGuests,
    hostOnline,
  };
}

function broadcastRoom(
  roomCode: string,
  notification?: { event: 'track_submitted' | 'track_approved' | 'track_rejected'; trackTitle: string; submittedBy: string }
): void {
  const normalized = store.normalizeCode(roomCode);
  const publicState = store.toPublicState(normalized, getRoomPresence(normalized));
  if (!publicState) return;

  const statePayload = JSON.stringify({
    type: 'room:state',
    room: publicState,
  } satisfies ServerWsMessage);

  const notifPayload = notification
    ? JSON.stringify({
        type: 'room:notification',
        ...notification,
      } satisfies ServerWsMessage)
    : null;

  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.roomCode !== normalized) continue;
    client.ws.send(statePayload);
    if (notifPayload) {
      client.ws.send(notifPayload);
    }
  }
}

function extractBearerToken(req: express.Request): string | undefined {
  const header = req.header('authorization');
  if (!header) return undefined;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim();
}

function getClientIp(req: express.Request): string {
  const forwarded = req.header('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Resolve music link metadata safely via allowlisted oEmbed endpoints
  app.post('/api/resolve-track', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`resolve:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Слишком много запросов. Подождите пару секунд.' });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    try {
      const meta = await resolveTrackMetadata(rawUrl);
      res.json({ meta });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось распознать ссылку.',
      });
    }
  });

  // Search playable tracks by song title or artist
  app.get('/api/search-tracks', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`search:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Слишком много поисковых запросов. Подождите пару секунд.' });
      return;
    }
    const q = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      res.json({ tracks: [] });
      return;
    }
    try {
      const tracks = await searchPlayableTracks(q);
      res.json({ tracks });
    } catch {
      res.json({ tracks: [] });
    }
  });

  // Create a new Host room
  app.post('/api/rooms', (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`create:${ip}`, 15, 60_000)) {
      res.status(429).json({ error: 'Слишком много созданных комнат. Подождите минуту.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
    const { code, hostToken } = store.createRoom(name);
    const room = store.toPublicState(code, getRoomPresence(code));
    res.status(201).json({ room, hostToken });
  });

  // Fetch public room state
  app.get('/api/rooms/:code', (req, res) => {
    const code = store.normalizeCode(req.params.code);
    const room = store.toPublicState(code, getRoomPresence(code));
    if (!room) {
      res.status(404).json({ error: 'Комната с таким кодом не найдена.' });
      return;
    }
    res.json({ room });
  });

  // Submit a track (Guest -> Moderation queue, or Host -> Direct to queue)
  app.post('/api/rooms/:code/tracks', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`submit:${ip}`, 20, 60_000)) {
      res.status(429).json({ error: 'Слишком частая отправка треков. Подождите немного.' });
      return;
    }

    const code = store.normalizeCode(req.params.code);
    if (!store.hasRoom(code)) {
      res.status(404).json({ error: 'Комната не найдена.' });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const customTitle = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const customArtist = typeof req.body?.artist === 'string' ? req.body.artist : undefined;
    const submittedBy = typeof req.body?.submittedBy === 'string' ? req.body.submittedBy : 'Гость';
    const guestClientId =
      typeof req.body?.guestClientId === 'string' && req.body.guestClientId.trim()
        ? req.body.guestClientId.trim()
        : `ip_${ip}`;
    const note = typeof req.body?.note === 'string' ? req.body.note : '';

    const bearer = extractBearerToken(req);
    const isHostDirect = Boolean(bearer && store.verifyHost(code, bearer));

    try {
      const meta = await resolveTrackMetadata(rawUrl);

      // If service doesn't provide direct playback (e.g. VK/Yandex) and a title/artist is given,
      // resolve a playable audio stream so the host's built-in player can play it directly.
      if (!meta.videoId && !meta.audioUrl && meta.provider !== 'soundcloud') {
        const searchHint = [customArtist, customTitle].filter(Boolean).join(' ').trim();
        if (searchHint.length >= 2) {
          const fallbackMatch = await findPlayableAudioFallback(searchHint);
          if (fallbackMatch) {
            meta.audioUrl = fallbackMatch.audioUrl;
            meta.autoAdvanceSupported = true;
            if (!meta.thumbnailUrl && fallbackMatch.thumbnailUrl) {
              meta.thumbnailUrl = fallbackMatch.thumbnailUrl;
            }
          }
        }
      }

      const { track, requiresModeration } = store.submitTrack({
        code,
        meta,
        customTitle,
        customArtist,
        submittedBy,
        guestClientId,
        note,
        isHostDirect,
      });

      broadcastRoom(
        code,
        requiresModeration
          ? {
              event: 'track_submitted',
              trackTitle: track.title,
              submittedBy: track.submittedBy,
            }
          : undefined
      );

      res.status(201).json({
        track,
        requiresModeration,
        room: store.toPublicState(code, getRoomPresence(code)),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось добавить трек.',
      });
    }
  });

  // Host-only middleware helper
  function requireHost(req: express.Request, res: express.Response): string | null {
    const code = store.normalizeCode(req.params.code);
    if (!store.hasRoom(code)) {
      res.status(404).json({ error: 'Комната не найдена.' });
      return null;
    }
    const token = extractBearerToken(req);
    if (!store.verifyHost(code, token)) {
      res.status(403).json({ error: 'Только хост может управлять очередью и модерацией.' });
      return null;
    }
    return code;
  }

  // Approve pending track
  app.post('/api/rooms/:code/tracks/:trackId/approve', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      const track = store.approveTrack(code, req.params.trackId);
      broadcastRoom(code, {
        event: 'track_approved',
        trackTitle: track.title,
        submittedBy: track.submittedBy,
      });
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка одобрения.' });
    }
  });

  // Reject pending track
  app.post('/api/rooms/:code/tracks/:trackId/reject', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    try {
      const track = store.rejectTrack(code, req.params.trackId, reason);
      broadcastRoom(code, {
        event: 'track_rejected',
        trackTitle: track.title,
        submittedBy: track.submittedBy,
      });
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка отклонения.' });
    }
  });

  // Play a specific track immediately
  app.post('/api/rooms/:code/tracks/:trackId/play', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      const track = store.playNow(code, req.params.trackId);
      broadcastRoom(code);
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка запуска.' });
    }
  });

  // Reorder queued track up or down
  app.post('/api/rooms/:code/tracks/:trackId/move', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    const direction = req.body?.direction === 'up' ? 'up' : req.body?.direction === 'down' ? 'down' : null;
    if (!direction) {
      res.status(400).json({ error: 'Некорректное направление.' });
      return;
    }
    try {
      store.moveQueuedTrack(code, req.params.trackId, direction);
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка перемещения.' });
    }
  });

  // Re-add track from history to queue
  app.post('/api/rooms/:code/tracks/:trackId/requeue', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      const track = store.requeueFromHistory(code, req.params.trackId);
      broadcastRoom(code);
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка возврата в очередь.' });
    }
  });

  // Delete track from queue, pending, or stop current
  app.delete('/api/rooms/:code/tracks/:trackId', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      store.removeTrack(code, req.params.trackId);
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка удаления.' });
    }
  });

  // Advance to next track in FIFO queue
  app.post('/api/rooms/:code/next', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    const expectedCurrentId =
      typeof req.body?.expectedCurrentId === 'string' ? req.body.expectedCurrentId : undefined;
    try {
      store.advanceTrack(code, expectedCurrentId);
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка переключения.' });
    }
  });

  // Go back to previous played track
  app.post('/api/rooms/:code/prev', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      store.previousTrack(code);
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка возврата к треку.' });
    }
  });

  // Clear waiting queue
  app.post('/api/rooms/:code/clear-queue', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      store.clearQueue(code);
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка очистки.' });
    }
  });

  // Update room settings (name, moderationEnabled, allowGuestNotes)
  app.patch('/api/rooms/:code/settings', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      store.updateSettings(code, {
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        moderationEnabled:
          typeof req.body?.moderationEnabled === 'boolean'
            ? req.body.moderationEnabled
            : undefined,
        allowGuestNotes:
          typeof req.body?.allowGuestNotes === 'boolean' ? req.body.allowGuestNotes : undefined,
      });
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка настроек.' });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const meta: SocketMeta = {
      ws,
      roomCode: null,
      role: 'guest',
      guestClientId: null,
    };
    clients.add(meta);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as ClientWsMessage;
        if (msg.type === 'join' && typeof msg.roomCode === 'string') {
          const prevRoom = meta.roomCode;
          const code = store.normalizeCode(msg.roomCode);
          if (!store.hasRoom(code)) {
            ws.send(
              JSON.stringify({
                type: 'error',
                message: 'Комната не найдена.',
              } satisfies ServerWsMessage)
            );
            return;
          }

          const verifiedHost =
            msg.role === 'host' && store.verifyHost(code, msg.hostToken);
          meta.roomCode = code;
          meta.role = verifiedHost ? 'host' : 'guest';
          meta.guestClientId =
            typeof msg.guestClientId === 'string' ? msg.guestClientId.slice(0, 64) : null;

          if (prevRoom && prevRoom !== code) {
            broadcastRoom(prevRoom);
          }
          broadcastRoom(code);
        }
      } catch {
        // Ignore malformed WebSocket payloads
      }
    });

    ws.on('close', () => {
      const prevRoom = meta.roomCode;
      clients.delete(meta);
      if (prevRoom) {
        broadcastRoom(prevRoom);
      }
    });

    ws.on('error', () => {
      clients.delete(meta);
    });
  });

  // Heartbeat to prune dead sockets cleanly
  setInterval(() => {
    for (const client of clients) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.ping();
      }
    }
  }, 30_000);

  // Vite dev middleware or production static files
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Efir server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
