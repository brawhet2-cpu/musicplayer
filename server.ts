import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { WebSocket, WebSocketServer } from 'ws';
import {
  handleAudioStreamRequest,
  isAudioProxyAvailable,
  prefetchAudioUrl,
} from './server/audioProxy.ts';
import {
  findFullLengthYouTubeMatch,
  resolveTrackMetadata,
  searchPlayableTracks,
} from './server/linkResolver.ts';
import { fetchSyncedLyrics } from './server/lyricsResolver.ts';
import {
  resolveBulkCandidateToTrack,
  resolvePublicPlaylist,
} from './server/playlistResolver.ts';
import { RoomStore } from './server/roomStore.ts';
import type {
  ClientWsMessage,
  PlaybackTelemetry,
  RemotePlaybackCommand,
  SearchSourceFilter,
  ServerWsMessage,
} from './src/shared/types.ts';

const __filename =
  typeof import.meta?.url === 'string' && import.meta.url
    ? fileURLToPath(import.meta.url)
    : path.resolve(process.argv[1] || 'server.cjs');
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DESKTOP_MODE = process.env.DESKTOP_MODE === '1';
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN || '';
let publicBaseUrl: string | null =
  typeof process.env.PUBLIC_BASE_URL === 'string' &&
  /^https?:\/\/[^\s]+$/i.test(process.env.PUBLIC_BASE_URL.trim())
    ? process.env.PUBLIC_BASE_URL.trim().replace(/\/+$/, '')
    : null;
const store = new RoomStore();

function isLoopbackRequest(req: express.Request): boolean {
  const addr = req.socket.remoteAddress ?? '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

interface SocketMeta {
  ws: WebSocket;
  roomCode: string | null;
  role: 'host' | 'screen' | 'guest';
  guestClientId: string | null;
  cookieGuestId: string | null;
  guestSessionKey: string | null;
  joinedAt: number;
  expiresAt: number | null;
  kickTimer: ReturnType<typeof setTimeout> | null;
}

const GUEST_COOKIE_NAME = 'efir_gid';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const COOKIE_SECRET_PATH = path.join(DATA_DIR, '.cookie_secret');

function loadOrCreateCookieSecret(): string {
  if (process.env.COOKIE_SECRET && process.env.COOKIE_SECRET.length >= 16) {
    return process.env.COOKIE_SECRET;
  }
  try {
    if (fs.existsSync(COOKIE_SECRET_PATH)) {
      const existing = fs.readFileSync(COOKIE_SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(COOKIE_SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const COOKIE_SECRET = loadOrCreateCookieSecret();

function signGuestId(id: string): string {
  const sig = crypto.createHmac('sha256', COOKIE_SECRET).update(id).digest('base64url').slice(0, 24);
  return `${id}.${sig}`;
}

function verifySignedGuestId(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const dotIdx = raw.lastIndexOf('.');
  if (dotIdx <= 4) return null;
  const id = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(id)) return null;
  const expected = crypto.createHmac('sha256', COOKIE_SECRET).update(id).digest('base64url').slice(0, 24);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return id;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function readVerifiedGuestCookie(cookieHeader: string | undefined): string | null {
  const cookies = parseCookies(cookieHeader);
  return verifySignedGuestId(cookies[GUEST_COOKIE_NAME]);
}

function sanitizeGuestClientId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned.length >= 6 ? cleaned : null;
}

function resolveGuestSessionKey(
  req: express.Request,
  res: express.Response,
  bodyGuestClientId?: unknown
): string {
  const fromCookie = readVerifiedGuestCookie(req.headers.cookie);
  if (fromCookie) {
    return fromCookie;
  }

  const fromClient =
    sanitizeGuestClientId(bodyGuestClientId) ??
    sanitizeGuestClientId(req.header('x-guest-client-id')) ??
    sanitizeGuestClientId(req.query?.guestClientId);

  const chosen = fromClient ?? `gst_${crypto.randomBytes(10).toString('hex')}`;
  const isHttps =
    req.secure ||
    (req.header('x-forwarded-proto') ?? '').toLowerCase().includes('https');
  const cookieAttrs = [
    `${GUEST_COOKIE_NAME}=${encodeURIComponent(signGuestId(chosen))}`,
    'Path=/',
    'Max-Age=2592000',
    'HttpOnly',
    isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax',
  ];
  res.append('Set-Cookie', cookieAttrs.join('; '));
  return chosen;
}

const clients = new Set<SocketMeta>();
const roomTelemetryCache = new Map<string, PlaybackTelemetry>();

// Sliding-window rate limiter per IP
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

function getRoomPresence(roomCode: string): {
  connectedGuests: number;
  hostOnline: boolean;
  screenOnline: boolean;
} {
  const normalized = store.normalizeCode(roomCode);
  let hostOnline = false;
  let screenOnline = false;
  const guestIds = new Set<string>();
  let anonGuests = 0;

  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.roomCode !== normalized) continue;
    if (client.role === 'host') {
      hostOnline = true;
    } else if (client.role === 'screen') {
      screenOnline = true;
    } else if (client.guestClientId) {
      guestIds.add(client.guestClientId);
    } else {
      anonGuests += 1;
    }
  }

  return {
    connectedGuests: guestIds.size + anonGuests,
    hostOnline,
    screenOnline,
  };
}

function broadcastRoom(
  roomCode: string,
  notification?: {
    event: 'track_submitted' | 'track_approved' | 'track_rejected';
    trackId?: string;
    trackTitle: string;
    trackArtist?: string;
    submittedBy: string;
    rejectReason?: string;
    targetGuestClientId?: string;
  }
): void {
  const normalized = store.normalizeCode(roomCode);
  const presence = getRoomPresence(normalized);
  const guestState = store.toPublicState(normalized, presence, false);
  const privilegedState = store.toPublicState(normalized, presence, true);
  if (!guestState || !privilegedState) return;

  const guestPayload = JSON.stringify({
    type: 'room:state',
    room: guestState,
  } satisfies ServerWsMessage);

  const privilegedPayload = JSON.stringify({
    type: 'room:state',
    room: privilegedState,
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
    client.ws.send(client.role === 'guest' ? guestPayload : privilegedPayload);
    if (notifPayload) {
      if (notification?.targetGuestClientId) {
        if (
          client.role === 'guest' &&
          (client.guestClientId === notification.targetGuestClientId ||
            client.guestSessionKey === notification.targetGuestClientId)
        ) {
          client.ws.send(notifPayload);
        }
      } else {
        client.ws.send(notifPayload);
      }
    }
  }
}

function formatTimeoutLabel(sec: number): string {
  if (sec < 60) return `${sec} сек.`;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (rem === 0) {
    if (mins === 1) return '1 минута';
    if (mins >= 2 && mins <= 4) return `${mins} минуты`;
    return `${mins} минут`;
  }
  return `${mins} мин ${rem} сек`;
}

function scheduleGuestAutoKickForClient(meta: SocketMeta, roomCode: string): void {
  if (meta.kickTimer) {
    clearTimeout(meta.kickTimer);
    meta.kickTimer = null;
  }

  const sessionKey = meta.guestSessionKey || meta.cookieGuestId || meta.guestClientId;
  const session = sessionKey
    ? store.getOrCreateGuestSession(roomCode, sessionKey, { allowCreate: true })
    : null;

  const timeoutMs = store.getGuestTimeoutMs(roomCode);
  const timeoutSec = Math.round(timeoutMs / 1000);

  if (session?.expired) {
    meta.expiresAt = session.expiresAt;
    if (meta.ws.readyState === WebSocket.OPEN) {
      meta.ws.send(
        JSON.stringify({
          type: 'session:expired',
          reason: `Прошло время сессии (${formatTimeoutLabel(timeoutSec)}) — гость автоматически отключён для разгрузки комнаты.`,
        } satisfies ServerWsMessage)
      );
      meta.ws.close(4001, 'guest_timeout');
    }
    clients.delete(meta);
    return;
  }

  if (session && session.timerStarted === false) {
    meta.expiresAt = null;
    if (meta.ws.readyState === WebSocket.OPEN) {
      meta.ws.send(
        JSON.stringify({
          type: 'session:info',
          expiresAt: 0,
          timeoutSec,
          tracksSubmitted: session.tracksSubmitted,
          maxTracks: session.maxTracks,
          remainingTracks: session.remainingTracks,
          timerStarted: false,
        } satisfies ServerWsMessage)
      );
    }
    return;
  }

  const expiresAt = session ? session.expiresAt : Date.now() + timeoutMs;
  const remainingMs = Math.max(1500, expiresAt - Date.now());
  meta.expiresAt = expiresAt;

  if (meta.ws.readyState === WebSocket.OPEN) {
    meta.ws.send(
      JSON.stringify({
        type: 'session:info',
        expiresAt,
        timeoutSec,
        tracksSubmitted: session?.tracksSubmitted ?? 0,
        maxTracks: session?.maxTracks ?? 0,
        remainingTracks: session?.remainingTracks ?? null,
        timerStarted: true,
      } satisfies ServerWsMessage)
    );
  }

  meta.kickTimer = setTimeout(() => {
    const prevRoom = meta.roomCode;
    meta.kickTimer = null;
    if (meta.ws.readyState === WebSocket.OPEN) {
      meta.ws.send(
        JSON.stringify({
          type: 'session:expired',
          reason: `Прошло время сессии (${formatTimeoutLabel(timeoutSec)}) — гость автоматически отключён для разгрузки комнаты.`,
        } satisfies ServerWsMessage)
      );
      meta.ws.close(4001, 'guest_timeout');
    }
    clients.delete(meta);
    if (prevRoom) {
      broadcastRoom(prevRoom);
    }
  }, remainingMs);
}

function pushGuestSessionInfoForKey(roomCode: string, guestKey: string): void {
  const normalized = store.normalizeCode(roomCode);
  const session = store.getOrCreateGuestSession(normalized, guestKey, { allowCreate: false });
  if (!session) return;

  for (const client of clients) {
    if (
      client.ws.readyState === WebSocket.OPEN &&
      client.roomCode === normalized &&
      client.role === 'guest' &&
      client.guestSessionKey === guestKey
    ) {
      if (session.timerStarted !== false && !client.kickTimer) {
        scheduleGuestAutoKickForClient(client, normalized);
      } else {
        client.ws.send(
          JSON.stringify({
            type: 'session:info',
            expiresAt: session.expiresAt,
            timeoutSec: session.timeoutSec,
            tracksSubmitted: session.tracksSubmitted,
            maxTracks: session.maxTracks,
            remainingTracks: session.remainingTracks,
            timerStarted: session.timerStarted,
          } satisfies ServerWsMessage)
        );
      }
    }
  }
}

function rescheduleGuestsInRoom(roomCode: string): void {
  const normalized = store.normalizeCode(roomCode);
  for (const client of clients) {
    if (client.roomCode === normalized && client.role === 'guest' && client.ws.readyState === WebSocket.OPEN) {
      scheduleGuestAutoKickForClient(client, normalized);
    }
  }
}

function sanitizeRemoteCommand(raw: unknown): RemotePlaybackCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const cmd = raw as Record<string, unknown>;
  switch (cmd.action) {
    case 'play':
    case 'pause':
    case 'togglePlay':
      return { action: cmd.action };
    case 'seek':
      if (typeof cmd.seconds === 'number' && Number.isFinite(cmd.seconds)) {
        return { action: 'seek', seconds: Math.max(0, Math.min(7200, cmd.seconds)) };
      }
      return null;
    case 'setVolume':
      if (typeof cmd.volume === 'number' && Number.isFinite(cmd.volume)) {
        return { action: 'setVolume', volume: Math.max(0, Math.min(100, Math.round(cmd.volume))) };
      }
      return null;
    case 'setMuted':
      if (typeof cmd.muted === 'boolean') {
        return { action: 'setMuted', muted: cmd.muted };
      }
      return null;
    case 'setRepeatOne':
      if (typeof cmd.repeatOne === 'boolean') {
        return { action: 'setRepeatOne', repeatOne: cmd.repeatOne };
      }
      return null;
    default:
      return null;
  }
}

function sanitizeTelemetry(raw: unknown): PlaybackTelemetry | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  return {
    trackId: typeof t.trackId === 'string' ? t.trackId.slice(0, 48) : null,
    isPlaying: Boolean(t.isPlaying),
    isBuffering: Boolean(t.isBuffering),
    currentTime:
      typeof t.currentTime === 'number' && Number.isFinite(t.currentTime)
        ? Math.max(0, Math.min(7200, t.currentTime))
        : 0,
    duration:
      typeof t.duration === 'number' && Number.isFinite(t.duration)
        ? Math.max(0, Math.min(7200, t.duration))
        : 0,
    volume:
      typeof t.volume === 'number' && Number.isFinite(t.volume)
        ? Math.max(0, Math.min(100, Math.round(t.volume)))
        : 85,
    muted: Boolean(t.muted),
    preloadedTrackId: typeof t.preloadedTrackId === 'string' ? t.preloadedTrackId.slice(0, 48) : null,
    isCrossfading: Boolean(t.isCrossfading),
    autoplayBlocked: Boolean(t.autoplayBlocked),
    updatedAt: Date.now(),
  };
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
  app.use(express.json({ limit: '160kb' }));

  // Lightweight gzip compression for JSON & text/JS/CSS assets (cuts mobile guest payload ~4x)
  app.use((req, res, next) => {
    const accept = req.headers['accept-encoding'];
    if (typeof accept !== 'string' || !accept.includes('gzip')) {
      next();
      return;
    }
    if (req.path === '/api/audio-stream' || req.path === '/api/cover-proxy') {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      try {
        const raw = Buffer.from(JSON.stringify(body), 'utf8');
        if (raw.length < 1024) {
          return origJson(body);
        }
        const gz = zlib.gzipSync(raw, { level: 4 });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(gz.length));
        return res.send(gz);
      } catch {
        return origJson(body);
      }
    }) as typeof res.json;
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      publicUrl: publicBaseUrl,
      desktopMode: DESKTOP_MODE,
      audioProxyEnabled: process.env.ENABLE_LOCAL_AUDIO_PROXY === '1' && isAudioProxyAvailable(),
    });
  });

  app.post('/api/internal/public-url', (req, res) => {
    if (!isLoopbackRequest(req)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (INTERNAL_TOKEN && req.header('x-internal-token') !== INTERNAL_TOKEN) {
      res.status(403).json({ error: 'Invalid token' });
      return;
    }
    const raw = typeof req.body?.publicUrl === 'string' ? req.body.publicUrl.trim() : '';
    if (!raw) {
      publicBaseUrl = null;
      res.json({ ok: true, publicUrl: null });
      return;
    }
    if (!/^https:\/\/[a-zA-Z0-9.-]+(:\d+)?(\/.*)?$/.test(raw)) {
      res.status(400).json({ error: 'Invalid public URL' });
      return;
    }
    publicBaseUrl = raw.replace(/\/+$/, '');
    res.json({ ok: true, publicUrl: publicBaseUrl });
  });

  app.get('/api/audio-stream', async (req, res) => {
    if (!isLoopbackRequest(req)) {
      res.status(403).json({ error: 'Local playback only' });
      return;
    }
    await handleAudioStreamRequest(req, res);
  });

  app.post('/api/audio-prefetch', (req, res) => {
    if (!isLoopbackRequest(req)) {
      res.status(403).json({ error: 'Local playback only' });
      return;
    }
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (rawUrl) {
      prefetchAudioUrl(rawUrl);
    }
    res.json({ ok: true });
  });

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

  // Resolve a public playlist URL from YouTube, Spotify, Deezer, SoundCloud, Yandex, Apple, or Audius
  app.post('/api/resolve-playlist', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`playlist:${ip}`, 15, 60_000)) {
      res.status(429).json({ error: 'Слишком много запросов плейлистов. Подождите немного.' });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    try {
      const playlist = await resolvePublicPlaylist(rawUrl);
      res.json({ playlist });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось загрузить плейлист.',
      });
    }
  });

  // Safe allowlisted image proxy strictly for adaptive track-cover color extraction (zero CORS canvas taint)
  const ALLOWED_COVER_HOST_SUFFIXES = [
    'ytimg.com',
    'ggpht.com',
    'googleusercontent.com',
    'scdn.co',
    'sndcdn.com',
    'dzcdn.net',
    'mzstatic.com',
    'yandex.net',
    'userapi.com',
    'vk.com',
    'vimeocdn.com',
    'audius.co',
    'zvuk.com',
  ];

  app.get('/api/cover-proxy', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`cover:${ip}`, 90, 60_000)) {
      res.status(429).end();
      return;
    }
    const rawUrl = typeof req.query?.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 1000) {
      res.status(400).end();
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).end();
      return;
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      parsed.protocol === 'https:' &&
      ALLOWED_COVER_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
    if (!isAllowed) {
      res.status(403).end();
      return;
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(4000),
        headers: {
          Accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8',
          'User-Agent': 'Mozilla/5.0 (compatible; EfirCoverPalette/1.0)',
        },
      });
      if (!upstream.ok) {
        res.status(404).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.toLowerCase().startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length === 0 || buf.length > 2_200_000) {
        res.status(413).end();
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(buf);
    } catch {
      res.status(502).end();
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
    const rawSource = typeof req.query?.source === 'string' ? req.query.source.trim().toLowerCase() : 'all';
    const source: SearchSourceFilter =
      rawSource === 'youtube' ||
      rawSource === 'deezer' ||
      rawSource === 'apple' ||
      rawSource === 'audius'
        ? rawSource
        : 'all';
    if (q.length < 2) {
      res.json({ tracks: [] });
      return;
    }
    try {
      const tracks = await searchPlayableTracks(q, source);
      res.json({ tracks });
    } catch {
      res.json({ tracks: [] });
    }
  });

  // Lookup real song BPM via Deezer public search + track endpoint (cached in memory)
  const trackBpmCache = new Map<string, number | null>();
  app.get('/api/track-bpm', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`bpm:${ip}`, 45, 60_000)) {
      res.json({ bpm: null });
      return;
    }

    const title = typeof req.query?.title === 'string' ? req.query.title.trim().slice(0, 140) : '';
    const artist = typeof req.query?.artist === 'string' ? req.query.artist.trim().slice(0, 100) : '';
    if (!title) {
      res.json({ bpm: null });
      return;
    }

    const cleanTitle = title
      .replace(/\s*[\(\[](official|audio|video|lyrics?|mv|hd|4k|feat\.?|ft\.?)[^\)\]]*[\)\]]/gi, '')
      .trim();
    const cleanArtist = artist.replace(/\s*-\s*topic$/i, '').trim();
    const cacheKey = `${cleanArtist.toLowerCase()}|${cleanTitle.toLowerCase()}`;

    if (trackBpmCache.has(cacheKey)) {
      res.json({ bpm: trackBpmCache.get(cacheKey) ?? null });
      return;
    }

    const rememberBpm = (val: number | null) => {
      if (trackBpmCache.size >= 300) {
        const oldest = trackBpmCache.keys().next().value;
        if (oldest) trackBpmCache.delete(oldest);
      }
      trackBpmCache.set(cacheKey, val);
    };

    try {
      const query = cleanArtist && !cleanTitle.toLowerCase().includes(cleanArtist.toLowerCase())
        ? `${cleanArtist} ${cleanTitle}`
        : cleanTitle;
      const searchUrl = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=3`;
      const searchResp = await fetch(searchUrl, {
        signal: AbortSignal.timeout(3200),
        headers: { Accept: 'application/json' },
      });
      if (!searchResp.ok) {
        rememberBpm(null);
        res.json({ bpm: null });
        return;
      }
      const searchJson = (await searchResp.json()) as {
        data?: Array<{ id?: number }>;
      };
      const candidates = (searchJson.data ?? [])
        .map((item) => item.id)
        .filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
        .slice(0, 2);

      let foundBpm: number | null = null;
      for (const trackId of candidates) {
        const detailResp = await fetch(`https://api.deezer.com/track/${trackId}`, {
          signal: AbortSignal.timeout(2600),
          headers: { Accept: 'application/json' },
        });
        if (!detailResp.ok) continue;
        const detail = (await detailResp.json()) as { bpm?: number };
        if (typeof detail.bpm === 'number' && Number.isFinite(detail.bpm) && detail.bpm >= 55 && detail.bpm <= 205) {
          let normalized = Math.round(detail.bpm);
          // Fold half/double-time outliers into natural visual beat range (65..185)
          if (normalized < 65) normalized *= 2;
          if (normalized > 185) normalized = Math.round(normalized / 2);
          foundBpm = Math.max(60, Math.min(195, normalized));
          break;
        }
      }

      rememberBpm(foundBpm);
      res.json({ bpm: foundBpm });
    } catch {
      res.json({ bpm: null });
    }
  });

  // Fetch synced karaoke lyrics (LRC) or plain lyrics safely via allowlisted LRCLIB endpoint
  app.get('/api/lyrics', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`lyrics:${ip}`, 45, 60_000)) {
      res.status(429).json({ error: 'Слишком много запросов текста. Подождите пару секунд.' });
      return;
    }

    const title = typeof req.query?.title === 'string' ? req.query.title.trim().slice(0, 160) : '';
    const artist = typeof req.query?.artist === 'string' ? req.query.artist.trim().slice(0, 120) : '';
    const customQuery = typeof req.query?.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
    const rawDuration = typeof req.query?.duration === 'string' ? Number(req.query.duration) : NaN;
    const durationSec =
      Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration < 3600 ? rawDuration : undefined;

    if (!title && !customQuery) {
      res.json({
        found: false,
        synced: false,
        instrumental: false,
        lines: [],
        plainLines: [],
      });
      return;
    }

    try {
      const lyrics = await fetchSyncedLyrics({ title, artist, customQuery, durationSec });
      res.json(lyrics);
    } catch {
      res.json({
        found: false,
        synced: false,
        instrumental: false,
        lines: [],
        plainLines: [],
      });
    }
  });

  // Create a new Host/Moderator room (generates both guest code and distinct screen pairing code)
  app.post('/api/rooms', (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`create:${ip}`, 15, 60_000)) {
      res.status(429).json({ error: 'Слишком много созданных комнат. Подождите минуту.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name : undefined;
    const { code, screenCode, hostToken } = store.createRoom(name);
    const room = store.toPublicState(code, getRoomPresence(code), true);
    res.status(201).json({ room, hostToken, screenCode });
  });

  // Smart code lookup: determines whether an entered code is a Guest room code OR a Screen pairing code
  app.get('/api/join-code/:code', (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`joinlookup:${ip}`, 40, 60_000)) {
      res.status(429).json({ error: 'Слишком много попыток входа. Подождите немного.' });
      return;
    }
    const resolved = store.resolveJoinCode(req.params.code);
    if (!resolved) {
      res.status(404).json({ error: 'Комната или код экрана не найдены.' });
      return;
    }
    const includeScreen = resolved.role === 'screen';
    const room = store.toPublicState(resolved.roomCode, getRoomPresence(resolved.roomCode), includeScreen);
    if (!room) {
      res.status(404).json({ error: 'Комната не найдена.' });
      return;
    }
    const guestSession =
      resolved.role === 'guest'
        ? store.getOrCreateGuestSession(
            resolved.roomCode,
            resolveGuestSessionKey(req, res),
            { allowCreate: true }
          ) ?? undefined
        : undefined;
    res.json({
      role: resolved.role,
      room,
      screenCode: resolved.screenCode,
      guestSession,
    });
  });

  // Fetch public room state (includes screenCode only if caller presents valid Host Bearer token)
  app.get('/api/rooms/:code', (req, res) => {
    const code = store.normalizeCode(req.params.code);
    const bearer = extractBearerToken(req);
    const isHost = Boolean(bearer && store.verifyHost(code, bearer));
    const room = store.toPublicState(code, getRoomPresence(code), isHost);
    if (!room) {
      res.status(404).json({ error: 'Комната с таким кодом не найдена.' });
      return;
    }
    const guestSession = !isHost
      ? store.getOrCreateGuestSession(code, resolveGuestSessionKey(req, res), {
          allowCreate: true,
        }) ?? undefined
      : undefined;
    res.json({ room, guestSession });
  });

  // Renew a guest session ONLY when the previous session has genuinely expired (anti-bypass)
  app.post('/api/rooms/:code/guest-session/renew', (req, res) => {
    const code = store.normalizeCode(req.params.code);
    if (!store.hasRoom(code)) {
      res.status(404).json({ error: 'Комната не найдена.' });
      return;
    }
    const guestKey = resolveGuestSessionKey(req, res, req.body?.guestClientId);
    const guestSession = store.getOrCreateGuestSession(code, guestKey, {
      renewIfExpired: true,
      allowCreate: true,
    });
    const room = store.toPublicState(code, getRoomPresence(code), false);
    res.json({ room, guestSession });
  });

  // Host-only: reset guest per-session track counters in this room
  app.post('/api/rooms/:code/reset-guest-limits', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      store.resetGuestSessions(code);
      rescheduleGuestsInRoom(code);
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка сброса лимитов.' });
    }
  });

  // Submit a track (Guest -> Moderation queue, or Host/Moderator -> Direct to queue)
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

      if (!meta.videoId && !meta.audioUrl && meta.provider !== 'soundcloud') {
        const searchHint = [customArtist, customTitle].filter(Boolean).join(' ').trim();
        if (searchHint.length >= 2) {
          const ytMatch = await findFullLengthYouTubeMatch(searchHint);
          if (ytMatch) {
            meta.videoId = ytMatch.videoId;
            meta.fallbackVideoIds = ytMatch.fallbackVideoIds;
            meta.durationText = ytMatch.durationText;
            meta.autoAdvanceSupported = true;
            if (!meta.thumbnailUrl) {
              meta.thumbnailUrl = ytMatch.thumbnailUrl;
            }
          }
        }
      }

      if (Array.isArray(req.body?.fallbackVideoIds)) {
        const validBackups = (req.body.fallbackVideoIds as unknown[])
          .filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id))
          .slice(0, 4);
        if (validBackups.length > 0 && (!meta.fallbackVideoIds || meta.fallbackVideoIds.length === 0)) {
          meta.fallbackVideoIds = validBackups;
        }
      }
      if (typeof req.body?.durationText === 'string' && !meta.durationText) {
        meta.durationText = req.body.durationText.slice(0, 16);
      }
      if (
        meta.provider === 'youtube' &&
        (req.body?.providerLabel === 'YouTube Music' || req.body?.providerLabel === 'YouTube')
      ) {
        meta.providerLabel = req.body.providerLabel;
      }

      const guestSessionKey = isHostDirect
        ? undefined
        : resolveGuestSessionKey(req, res, guestClientId);

      const { track, requiresModeration, guestSession } = store.submitTrack({
        code,
        meta,
        customTitle,
        customArtist,
        submittedBy,
        guestClientId,
        guestSessionKey,
        note,
        isHostDirect,
      });

      if (guestSessionKey) {
        pushGuestSessionInfoForKey(code, guestSessionKey);
      }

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
        guestSession,
        room: store.toPublicState(code, getRoomPresence(code), isHostDirect),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось добавить трек.',
      });
    }
  });

  // Bulk-submit multiple tracks (from public playlist import or pasted list)
  app.post('/api/rooms/:code/tracks/bulk', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(`bulk:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Слишком много массовых добавлений. Подождите немного.' });
      return;
    }

    const code = store.normalizeCode(req.params.code);
    if (!store.hasRoom(code)) {
      res.status(404).json({ error: 'Комната не найдена.' });
      return;
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'Не выбрано ни одного трека для добавления.' });
      return;
    }

    const bearer = extractBearerToken(req);
    const isHostDirect = Boolean(bearer && store.verifyHost(code, bearer));
    const submittedBy =
      typeof req.body?.submittedBy === 'string' && req.body.submittedBy.trim()
        ? req.body.submittedBy.trim()
        : isHostDirect
          ? 'Модератор'
          : 'Гость';
    const guestClientId =
      typeof req.body?.guestClientId === 'string' && req.body.guestClientId.trim()
        ? req.body.guestClientId.trim()
        : `ip_${ip}`;

    const guestSessionKey = isHostDirect
      ? undefined
      : resolveGuestSessionKey(req, res, guestClientId);

    let maxBatch = 60;
    if (!isHostDirect && guestSessionKey) {
      const currentSession = store.getOrCreateGuestSession(code, guestSessionKey, {
        allowCreate: true,
      });
      if (currentSession?.expired) {
        res.status(400).json({
          error:
            'Время вашей сессии истекло. Нажмите «Подключиться снова», чтобы начать новую сессию.',
        });
        return;
      }
      if (currentSession && currentSession.maxTracks > 0) {
        const remaining = currentSession.remainingTracks ?? 0;
        if (remaining <= 0) {
          res.status(400).json({
            error: `Лимит треков за сессию исчерпан (${currentSession.tracksSubmitted} из ${currentSession.maxTracks}).`,
          });
          return;
        }
        maxBatch = Math.min(60, remaining);
      }
    }

    const candidates = rawItems.slice(0, maxBatch);

    // Resolve tracks in bounded parallel waves (concurrency = 4) preserving original playlist order
    const resolvedMetas: Array<Awaited<ReturnType<typeof resolveBulkCandidateToTrack>>> = new Array(
      candidates.length
    ).fill(null);

    let cursor = 0;
    const workerCount = Math.min(4, candidates.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (cursor < candidates.length) {
          const idx = cursor++;
          const raw = candidates[idx];
          if (!raw || typeof raw !== 'object') continue;
          const obj = raw as Record<string, unknown>;
          resolvedMetas[idx] = await resolveBulkCandidateToTrack({
            url: typeof obj.url === 'string' ? obj.url : undefined,
            title: typeof obj.title === 'string' ? obj.title : undefined,
            artist: typeof obj.artist === 'string' ? obj.artist : undefined,
            provider: typeof obj.provider === 'string' ? (obj.provider as never) : undefined,
            providerLabel: typeof obj.providerLabel === 'string' ? obj.providerLabel : undefined,
            durationText: typeof obj.durationText === 'string' ? obj.durationText : null,
            thumbnailUrl: typeof obj.thumbnailUrl === 'string' ? obj.thumbnailUrl : null,
            videoId: typeof obj.videoId === 'string' ? obj.videoId : null,
            audioUrl: typeof obj.audioUrl === 'string' ? obj.audioUrl : null,
            rawLine: typeof obj.rawLine === 'string' ? obj.rawLine : undefined,
          });
        }
      })
    );

    const addedTracks = [];
    let skippedCount = Math.max(0, rawItems.length - candidates.length);
    let requiresModeration = false;
    let lastError: string | null = null;
    let latestGuestSession = undefined;

    for (const meta of resolvedMetas) {
      if (!meta) {
        skippedCount++;
        continue;
      }
      try {
        const result = store.submitTrack({
          code,
          meta,
          submittedBy,
          guestClientId,
          guestSessionKey,
          note: '',
          isHostDirect,
        });
        addedTracks.push(result.track);
        requiresModeration = requiresModeration || result.requiresModeration;
        if (result.guestSession) {
          latestGuestSession = result.guestSession;
        }
      } catch (err) {
        skippedCount++;
        lastError = err instanceof Error ? err.message : null;
        if (!isHostDirect) {
          // Stop if guest hit their session or pending quota
          break;
        }
      }
    }

    if (addedTracks.length === 0) {
      res.status(400).json({
        error:
          lastError ||
          'Не удалось распознать ни один трек из выбранных. Проверьте ссылки или названия.',
      });
      return;
    }

    if (guestSessionKey) {
      pushGuestSessionInfoForKey(code, guestSessionKey);
    }

    broadcastRoom(
      code,
      requiresModeration
        ? {
            event: 'track_submitted',
            trackTitle:
              addedTracks.length === 1
                ? addedTracks[0].title
                : `${addedTracks[0].title} и ещё ${addedTracks.length - 1}`,
            submittedBy,
          }
        : undefined
    );

    res.status(201).json({
      addedCount: addedTracks.length,
      skippedCount,
      requiresModeration,
      tracks: addedTracks,
      guestSession: latestGuestSession,
      room: store.toPublicState(code, getRoomPresence(code), isHostDirect),
    });
  });

  // Host/Moderator-only middleware helper
  function requireHost(req: express.Request, res: express.Response): string | null {
    const code = store.normalizeCode(req.params.code);
    if (!store.hasRoom(code)) {
      res.status(404).json({ error: 'Комната не найдена.' });
      return null;
    }
    const token = extractBearerToken(req);
    if (!store.verifyHost(code, token)) {
      res.status(403).json({ error: 'Только модератор может управлять очередью и экраном.' });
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
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка одобрения.' });
    }
  });

  // Reject pending, queued, or currently playing track with an optional moderator comment
  app.post('/api/rooms/:code/tracks/:trackId/reject', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    try {
      const track = store.rejectTrack(code, req.params.trackId, reason);
      broadcastRoom(code, {
        event: 'track_rejected',
        trackId: track.id,
        trackTitle: track.title,
        trackArtist: track.artist,
        submittedBy: track.submittedBy,
        rejectReason: track.rejectReason,
        targetGuestClientId: track.guestClientId,
      });
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка отклонения.' });
    }
  });

  // Update or add a rejection comment on an already-rejected track in history
  app.patch('/api/rooms/:code/tracks/:trackId/reject-reason', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
    try {
      const track = store.updateRejectReason(code, req.params.trackId, reason);
      broadcastRoom(code, {
        event: 'track_rejected',
        trackId: track.id,
        trackTitle: track.title,
        trackArtist: track.artist,
        submittedBy: track.submittedBy,
        rejectReason: track.rejectReason,
        targetGuestClientId: track.guestClientId,
      });
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Ошибка обновления комментария.',
      });
    }
  });

  // Play a specific track immediately
  app.post('/api/rooms/:code/tracks/:trackId/play', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      const track = store.playNow(code, req.params.trackId);
      broadcastRoom(code);
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка запуска.' });
    }
  });

  // Reorder queued track up or down
  app.post('/api/rooms/:code/tracks/:trackId/move', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    const direction =
      req.body?.direction === 'up' ? 'up' : req.body?.direction === 'down' ? 'down' : null;
    if (!direction) {
      res.status(400).json({ error: 'Некорректное направление.' });
      return;
    }
    try {
      store.moveQueuedTrack(code, req.params.trackId, direction);
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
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
      res.json({ track, room: store.toPublicState(code, getRoomPresence(code), true) });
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
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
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
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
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
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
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
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка очистки.' });
    }
  });

  // Guest vote to smoothly crossfade-skip the currently playing track
  app.post('/api/rooms/:code/skip-vote', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!store.hasRoom(code)) {
      res.status(404).json({ error: 'Комната не найдена.' });
      return;
    }
    const headerClientId = sanitizeGuestClientId(req.header('x-guest-client-id'));
    const bodyClientId = sanitizeGuestClientId(req.body?.guestClientId);
    const cookieId = readVerifiedGuestCookie(req.headers.cookie);
    const voterKey = headerClientId || bodyClientId || cookieId;
    if (!voterKey) {
      res.status(400).json({ error: 'Не удалось определить сессию гостя.' });
      return;
    }
    try {
      const result = store.voteToSkip(code, voterKey);
      broadcastRoom(code);
      res.json({
        ...result,
        room: store.toPublicState(code, getRoomPresence(code), false),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Не удалось проголосовать.' });
    }
  });

  // Host resets current track skip votes
  app.post('/api/rooms/:code/skip-vote/reset', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      store.resetSkipVotes(code);
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка сброса голосов.' });
    }
  });

  // Live lightweight party reactions -> broadcast to Screen & connected clients
  const ALLOWED_REACTIONS = new Set(['🔥', '❤️', '🎤', '⚡', '👏']);
  const reactionCooldowns = new Map<string, number>();

  app.post('/api/rooms/:code/reactions', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!store.hasRoom(code)) {
      res.status(404).json({ error: 'Комната не найдена.' });
      return;
    }
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
    if (!ALLOWED_REACTIONS.has(emoji)) {
      res.status(400).json({ error: 'Неподдерживаемая реакция.' });
      return;
    }
    const headerClientId = sanitizeGuestClientId(req.header('x-guest-client-id'));
    const bodyClientId = sanitizeGuestClientId(req.body?.guestClientId);
    const key = `${code}:${headerClientId || bodyClientId || getClientIp(req)}`;
    const now = Date.now();
    const lastTs = reactionCooldowns.get(key) ?? 0;
    if (now - lastTs < 2000) {
      res.status(429).json({ error: 'Подождите пару секунд перед следующей реакцией.' });
      return;
    }
    reactionCooldowns.set(key, now);
    if (reactionCooldowns.size > 500) {
      for (const [k, ts] of reactionCooldowns) {
        if (now - ts > 10_000) reactionCooldowns.delete(k);
      }
    }

    const senderName =
      typeof req.body?.senderName === 'string' ? req.body.senderName.trim().slice(0, 24) : undefined;
    const reaction = {
      id: `rx_${crypto.randomBytes(4).toString('hex')}`,
      emoji,
      senderName: senderName || undefined,
      ts: now,
    };

    const normalized = store.normalizeCode(code);
    const payload = JSON.stringify({ type: 'room:reaction', reaction } satisfies ServerWsMessage);
    for (const client of clients) {
      if (client.ws.readyState === WebSocket.OPEN && client.roomCode === normalized) {
        client.ws.send(payload);
      }
    }
    res.json({ ok: true, reaction });
  });

  // Update room settings, guest auto-kick timeout, screen display toggles, and karaoke offset
  app.patch('/api/rooms/:code/settings', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      const { guestTimeoutChanged, guestLimitsChanged } = store.updateSettings(code, {
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        moderationEnabled:
          typeof req.body?.moderationEnabled === 'boolean'
            ? req.body.moderationEnabled
            : undefined,
        allowGuestNotes:
          typeof req.body?.allowGuestNotes === 'boolean' ? req.body.allowGuestNotes : undefined,
        guestTimeoutSec:
          typeof req.body?.guestTimeoutSec === 'number' ? req.body.guestTimeoutSec : undefined,
        guestTimeoutFromFirstTrack:
          typeof req.body?.guestTimeoutFromFirstTrack === 'boolean'
            ? req.body.guestTimeoutFromFirstTrack
            : undefined,
        maxTracksPerGuestSession:
          typeof req.body?.maxTracksPerGuestSession === 'number'
            ? req.body.maxTracksPerGuestSession
            : undefined,
        skipVotesRequired:
          typeof req.body?.skipVotesRequired === 'number'
            ? req.body.skipVotesRequired
            : undefined,
        preventDuplicates:
          typeof req.body?.preventDuplicates === 'boolean'
            ? req.body.preventDuplicates
            : undefined,
        crossfade:
          req.body?.crossfade && typeof req.body.crossfade === 'object'
            ? {
                enabled:
                  typeof req.body.crossfade.enabled === 'boolean'
                    ? req.body.crossfade.enabled
                    : undefined,
                durationSec:
                  typeof req.body.crossfade.durationSec === 'number'
                    ? req.body.crossfade.durationSec
                    : undefined,
              }
            : undefined,
        screenDisplay:
          req.body?.screenDisplay && typeof req.body.screenDisplay === 'object'
            ? {
                showLyrics:
                  typeof req.body.screenDisplay.showLyrics === 'boolean'
                    ? req.body.screenDisplay.showLyrics
                    : undefined,
                showQueue:
                  typeof req.body.screenDisplay.showQueue === 'boolean'
                    ? req.body.screenDisplay.showQueue
                    : undefined,
                showQr:
                  typeof req.body.screenDisplay.showQr === 'boolean'
                    ? req.body.screenDisplay.showQr
                    : undefined,
                showSkipVotes:
                  typeof req.body.screenDisplay.showSkipVotes === 'boolean'
                    ? req.body.screenDisplay.showSkipVotes
                    : undefined,
                showReactions:
                  typeof req.body.screenDisplay.showReactions === 'boolean'
                    ? req.body.screenDisplay.showReactions
                    : undefined,
              }
            : undefined,
        screenLayout:
          req.body?.screenLayout && typeof req.body.screenLayout === 'object'
            ? {
                globalTheme: req.body.screenLayout.globalTheme,
                slots: req.body.screenLayout.slots,
                slotThemes: req.body.screenLayout.slotThemes,
                slotCustomColors: req.body.screenLayout.slotCustomColors,
                customGlobalColors: req.body.screenLayout.customGlobalColors,
                widgetStyles: req.body.screenLayout.widgetStyles,
                windowFrames: req.body.screenLayout.windowFrames,
                windowEffects: req.body.screenLayout.windowEffects,
                windowEffectColors: req.body.screenLayout.windowEffectColors,
                beatSync:
                  typeof req.body.screenLayout.beatSync === 'boolean'
                    ? req.body.screenLayout.beatSync
                    : undefined,
                beatBpm:
                  typeof req.body.screenLayout.beatBpm === 'number'
                    ? req.body.screenLayout.beatBpm
                    : undefined,
                adaptiveTheme:
                  typeof req.body.screenLayout.adaptiveTheme === 'boolean'
                    ? req.body.screenLayout.adaptiveTheme
                    : undefined,
              }
            : undefined,
        screenEffects:
          req.body?.screenEffects && typeof req.body.screenEffects === 'object'
            ? {
                type: req.body.screenEffects.type,
                intensity: req.body.screenEffects.intensity,
                speed:
                  typeof req.body.screenEffects.speed === 'number'
                    ? req.body.screenEffects.speed
                    : undefined,
                wind:
                  typeof req.body.screenEffects.wind === 'number'
                    ? req.body.screenEffects.wind
                    : undefined,
                opacity:
                  typeof req.body.screenEffects.opacity === 'number'
                    ? req.body.screenEffects.opacity
                    : undefined,
                reactToPlayback:
                  typeof req.body.screenEffects.reactToPlayback === 'boolean'
                    ? req.body.screenEffects.reactToPlayback
                    : undefined,
                applyToSite:
                  typeof req.body.screenEffects.applyToSite === 'boolean'
                    ? req.body.screenEffects.applyToSite
                    : undefined,
                colorOverride:
                  req.body.screenEffects.colorOverride === null ||
                  typeof req.body.screenEffects.colorOverride === 'string'
                    ? req.body.screenEffects.colorOverride
                    : undefined,
              }
            : undefined,
        lyricsOffsetSec:
          typeof req.body?.lyricsOffsetSec === 'number' ? req.body.lyricsOffsetSec : undefined,
      });

      broadcastRoom(code);
      if (guestTimeoutChanged || guestLimitsChanged) {
        rescheduleGuestsInRoom(code);
      }
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка настроек.' });
    }
  });

  // Push or clear custom lyrics prepared by Moderator directly onto the Screen
  app.post('/api/rooms/:code/custom-lyrics', (req, res) => {
    const code = requireHost(req, res);
    if (!code) return;
    try {
      const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : null;
      const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
      const bindToCurrentTrack =
        typeof req.body?.bindToCurrentTrack === 'boolean' ? req.body.bindToCurrentTrack : true;

      store.setCustomLyrics(code, { rawText, title, bindToCurrentTrack });
      broadcastRoom(code);
      res.json({ room: store.toPublicState(code, getRoomPresence(code), true) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка сохранения текста.' });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const cookieGuestId = readVerifiedGuestCookie(req.headers.cookie);
    const meta: SocketMeta = {
      ws,
      roomCode: null,
      role: 'guest',
      guestClientId: null,
      cookieGuestId,
      guestSessionKey: cookieGuestId,
      joinedAt: Date.now(),
      expiresAt: null,
      kickTimer: null,
    };
    clients.add(meta);

    const clearKickTimer = () => {
      if (meta.kickTimer) {
        clearTimeout(meta.kickTimer);
        meta.kickTimer = null;
      }
    };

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

          const verifiedHost = msg.role === 'host' && store.verifyHost(code, msg.hostToken);
          const verifiedScreen =
            !verifiedHost && msg.role === 'screen' && store.verifyScreenCode(code, msg.screenCode);

          meta.roomCode = code;
          meta.role = verifiedHost ? 'host' : verifiedScreen ? 'screen' : 'guest';
          meta.guestClientId =
            typeof msg.guestClientId === 'string' ? msg.guestClientId.slice(0, 64) : null;
          meta.guestSessionKey = meta.cookieGuestId || meta.guestClientId;
          meta.joinedAt = Date.now();

          if (meta.role === 'host' || meta.role === 'screen') {
            clearKickTimer();
            meta.expiresAt = null;
          } else {
            scheduleGuestAutoKickForClient(meta, code);
          }

          if (prevRoom && prevRoom !== code) {
            broadcastRoom(prevRoom);
          }
          broadcastRoom(code);

          // Send cached playback telemetry to newly joined Host if Screen is active
          if (meta.role === 'host') {
            const cachedTel = roomTelemetryCache.get(code);
            if (cachedTel && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'playback:telemetry',
                  telemetry: cachedTel,
                } satisfies ServerWsMessage)
              );
            }
          }
          return;
        }

        // Moderator -> Screen real-time remote playback control (strictly requires verified host!)
        if (msg.type === 'host:command' && meta.role === 'host' && meta.roomCode) {
          const safeCmd = sanitizeRemoteCommand(msg.command);
          if (!safeCmd) return;
          const payload = JSON.stringify({
            type: 'playback:command',
            command: safeCmd,
          } satisfies ServerWsMessage);
          for (const client of clients) {
            if (
              client.ws.readyState === WebSocket.OPEN &&
              client.roomCode === meta.roomCode &&
              client.role === 'screen'
            ) {
              client.ws.send(payload);
            }
          }
          return;
        }

        // Screen -> Moderator live playback telemetry (strictly requires verified screen!)
        if (msg.type === 'screen:telemetry' && meta.role === 'screen' && meta.roomCode) {
          const safeTel = sanitizeTelemetry(msg.telemetry);
          if (!safeTel) return;
          roomTelemetryCache.set(meta.roomCode, safeTel);
          const payload = JSON.stringify({
            type: 'playback:telemetry',
            telemetry: safeTel,
          } satisfies ServerWsMessage);
          for (const client of clients) {
            if (
              client.ws.readyState === WebSocket.OPEN &&
              client.roomCode === meta.roomCode &&
              client.role === 'host'
            ) {
              client.ws.send(payload);
            }
          }
          return;
        }

        // Screen notifies server that the active track finished -> advance queue authoritatively
        if (
          msg.type === 'screen:trackEnded' &&
          meta.role === 'screen' &&
          meta.roomCode &&
          typeof msg.trackId === 'string'
        ) {
          try {
            store.advanceTrack(meta.roomCode, msg.trackId.slice(0, 48));
            broadcastRoom(meta.roomCode);
          } catch {
            // ignore race if already advanced
          }
        }
      } catch {
        // Ignore malformed WebSocket payloads
      }
    });

    ws.on('close', () => {
      clearKickTimer();
      const prevRoom = meta.roomCode;
      clients.delete(meta);
      if (prevRoom) {
        if (!getRoomPresence(prevRoom).screenOnline) {
          roomTelemetryCache.delete(prevRoom);
        }
        broadcastRoom(prevRoom);
      }
    });

    ws.on('error', () => {
      clearKickTimer();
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

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.STATIC_DIST_DIR
      ? path.resolve(process.env.STATIC_DIST_DIR)
      : path.resolve(__dirname, 'dist');

    // Serve gzip-compressed JS/CSS/HTML assets with immutable caching for Vite hashed files
    const gzipAssetCache = new Map<string, { buf: Buffer; mime: string }>();
    app.get('/assets/*', (req, res, next) => {
      const accept = req.headers['accept-encoding'];
      if (typeof accept !== 'string' || !accept.includes('gzip')) {
        next();
        return;
      }
      const rel = req.path.replace(/^\/+/, '');
      if (rel.includes('..')) {
        res.status(400).end();
        return;
      }
      const fullPath = path.join(distDir, rel);
      const ext = path.extname(fullPath).toLowerCase();
      if (ext !== '.js' && ext !== '.css' && ext !== '.svg') {
        next();
        return;
      }
      let cached = gzipAssetCache.get(fullPath);
      if (!cached) {
        try {
          if (!fs.existsSync(fullPath)) {
            next();
            return;
          }
          const raw = fs.readFileSync(fullPath);
          const mime =
            ext === '.js'
              ? 'application/javascript; charset=utf-8'
              : ext === '.css'
                ? 'text/css; charset=utf-8'
                : 'image/svg+xml';
          cached = { buf: zlib.gzipSync(raw, { level: 6 }), mime };
          gzipAssetCache.set(fullPath, cached);
        } catch {
          next();
          return;
        }
      }
      res.setHeader('Content-Type', cached.mime);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Content-Length', String(cached.buf.length));
      res.send(cached.buf);
    });

    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Efir server listening on http://0.0.0.0:${PORT}`);
  });

  const handleShutdown = () => {
    store.flushPersistSync();
    process.exit(0);
  };
  process.once('SIGINT', handleShutdown);
  process.once('SIGTERM', handleShutdown);
}

startServer();
