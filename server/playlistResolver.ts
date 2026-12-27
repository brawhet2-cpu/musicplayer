import crypto from 'node:crypto';
import type {
  PlaylistTrackCandidate,
  ResolvedPlaylistResponse,
  ResolvedTrackMeta,
  TrackProvider,
} from '../src/shared/types.ts';
import {
  findFullLengthYouTubeMatch,
  resolveTrackMetadata,
  validateExternalMusicUrl,
} from './linkResolver.ts';

const PLAYLIST_FETCH_TIMEOUT_MS = 9500;
const MAX_PLAYLIST_TRACKS = 300;

const SHORTLINK_HOSTS = new Set([
  'on.soundcloud.com',
  'snd.sc',
  'spotify.link',
  'spoti.fi',
  'ya.cc',
  'clck.ru',
  'vk.cc',
  'apple.co',
  'deezer.page.link',
]);

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (host.includes(':') && (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80'))) {
    return true;
  }
  return false;
}

function sanitizeText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function safeHttpsUrl(candidate: unknown): string | null {
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.length > 1200) return null;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:') return null;
    if (isPrivateOrLocalHostname(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function formatDurationSec(seconds: unknown): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatDurationMs(ms: unknown): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  return formatDurationSec(ms / 1000);
}

function makeCandidateId(seed: string, idx: number): string {
  const hash = crypto.createHash('sha1').update(`${seed}|${idx}`).digest('hex').slice(0, 10);
  return `pl_${hash}`;
}

async function fetchTextSafe(
  url: string,
  extraHeaders: Record<string, string> = {},
  maxChars = 2_800_000
): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PLAYLIST_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.7',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        ...extraHeaders,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    return text.slice(0, maxChars);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJsonSafe(
  url: string,
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PLAYLIST_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        ...extraHeaders,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    return data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function expandShortUrl(initialUrl: URL): Promise<URL> {
  if (!SHORTLINK_HOSTS.has(initialUrl.hostname.toLowerCase())) {
    return initialUrl;
  }
  let current = initialUrl;
  for (let hop = 0; hop < 5; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        },
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
        const next = new URL(loc, current.toString());
        if (
          (next.protocol !== 'http:' && next.protocol !== 'https:') ||
          isPrivateOrLocalHostname(next.hostname)
        ) {
          break;
        }
        current = next;
        if (!SHORTLINK_HOSTS.has(current.hostname.toLowerCase())) {
          return current;
        }
        continue;
      }
      break;
    } catch {
      break;
    } finally {
      clearTimeout(timeout);
    }
  }
  return current;
}

/** Extract a balanced JSON object starting after a marker like "var ytInitialData = " */
function extractJsonObjectAfter(source: string, marker: string): Record<string, unknown> | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(source.slice(start, i + 1)) as unknown;
          return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function getYtText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (r && typeof r === 'object' ? String((r as Record<string, unknown>).text ?? '') : ''))
      .join('');
  }
  return '';
}

function collectObjectsByKey(
  root: unknown,
  targetKey: string,
  out: Array<Record<string, unknown>>,
  limit = 340
): void {
  if (!root || typeof root !== 'object' || out.length >= limit) return;
  if (Array.isArray(root)) {
    for (const item of root) {
      collectObjectsByKey(item, targetKey, out, limit);
      if (out.length >= limit) return;
    }
    return;
  }
  const obj = root as Record<string, unknown>;
  if (targetKey in obj && obj[targetKey] && typeof obj[targetKey] === 'object') {
    out.push(obj[targetKey] as Record<string, unknown>);
    if (out.length >= limit) return;
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectObjectsByKey(val, targetKey, out, limit);
      if (out.length >= limit) return;
    }
  }
}

async function resolveYouTubePlaylist(parsed: URL): Promise<ResolvedPlaylistResponse> {
  const listId = parsed.searchParams.get('list')?.trim() ?? '';
  if (!/^[a-zA-Z0-9_-]{10,80}$/.test(listId)) {
    throw new Error('Некорректный ID плейлиста YouTube.');
  }

  const canonicalUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`;
  const isYtMusic = parsed.hostname.toLowerCase().includes('music.youtube.com');
  const providerLabel = isYtMusic ? 'YouTube Music' : 'YouTube';

  const tracks: PlaylistTrackCandidate[] = [];
  const seenIds = new Set<string>();
  let playlistTitle = 'Плейлист YouTube';
  let coverUrl: string | null = null;

  // 1. Primary: parse ytInitialData from public playlist HTML
  const html = await fetchTextSafe(
    canonicalUrl,
    {
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+667',
    },
    2_500_000
  );
  if (html) {
    const initialData =
      extractJsonObjectAfter(html, 'var ytInitialData = ') ??
      extractJsonObjectAfter(html, 'window["ytInitialData"] = ');

    if (initialData) {
      const metaObj = (initialData.metadata as Record<string, unknown> | undefined)
        ?.playlistMetadataRenderer as Record<string, unknown> | undefined;
      if (typeof metaObj?.title === 'string' && metaObj.title.trim()) {
        playlistTitle = sanitizeText(metaObj.title, playlistTitle, 140);
      }

      const renderers: Array<Record<string, unknown>> = [];
      collectObjectsByKey(initialData, 'playlistVideoRenderer', renderers, MAX_PLAYLIST_TRACKS + 10);
      if (renderers.length === 0) {
        collectObjectsByKey(
          initialData,
          'playlistPanelVideoRenderer',
          renderers,
          MAX_PLAYLIST_TRACKS + 10
        );
      }

      for (const item of renderers) {
        const videoId = typeof item.videoId === 'string' ? item.videoId : '';
        if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seenIds.has(videoId)) continue;
        const title = sanitizeText(getYtText(item.title), '', 160);
        if (!title || /^\[(deleted|private)\s+video\]$/i.test(title)) continue;

        const artist = sanitizeText(
          getYtText(item.shortBylineText) || getYtText(item.longBylineText),
          'YouTube',
          100
        ).replace(/\s*-\s*Topic$/i, '');
        const durationText = sanitizeText(getYtText(item.lengthText), '', 16) || null;
        const thumbUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        if (!coverUrl) coverUrl = thumbUrl;

        seenIds.add(videoId);
        tracks.push({
          id: makeCandidateId(videoId, tracks.length),
          url: `https://www.youtube.com/watch?v=${videoId}`,
          provider: 'youtube',
          providerLabel,
          title,
          artist,
          durationText,
          thumbnailUrl: thumbUrl,
          videoId,
          audioUrl: null,
          embedUrl: null,
        });
        if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
      }
    }
  }

  // 2. Fallback: public YouTube Atom feed (fast, reliable for standard public playlists)
  if (tracks.length === 0) {
    const xml = await fetchTextSafe(
      `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(listId)}`,
      {},
      220_000
    );
    if (xml) {
      const feedTitle = xml.match(/<feed[\s\S]*?<title>([^<]+)<\/title>/i)?.[1];
      if (feedTitle) playlistTitle = sanitizeText(feedTitle, playlistTitle, 140);

      const entryMatches = xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi);
      for (const match of entryMatches) {
        const block = match[1];
        const videoId = block.match(/<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/i)?.[1];
        if (!videoId || seenIds.has(videoId)) continue;
        const title = sanitizeText(block.match(/<title>([^<]+)<\/title>/i)?.[1], '', 160);
        if (!title) continue;
        const artist = sanitizeText(
          block.match(/<author>[\s\S]*?<name>([^<]+)<\/name>/i)?.[1],
          'YouTube',
          100
        ).replace(/\s*-\s*Topic$/i, '');
        const thumbUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        if (!coverUrl) coverUrl = thumbUrl;

        seenIds.add(videoId);
        tracks.push({
          id: makeCandidateId(videoId, tracks.length),
          url: `https://www.youtube.com/watch?v=${videoId}`,
          provider: 'youtube',
          providerLabel,
          title,
          artist,
          durationText: null,
          thumbnailUrl: thumbUrl,
          videoId,
          audioUrl: null,
          embedUrl: null,
        });
        if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
      }
    }
  }

  if (tracks.length === 0) {
    throw new Error('Не удалось прочитать треки из этого плейлиста YouTube. Убедитесь, что он публичный.');
  }

  return {
    title: playlistTitle,
    provider: 'youtube',
    providerLabel,
    coverUrl,
    sourceUrl: canonicalUrl,
    totalFound: tracks.length,
    tracks,
  };
}

async function resolveDeezerPlaylist(parsed: URL): Promise<ResolvedPlaylistResponse> {
  const plMatch = parsed.pathname.match(/\/(playlist|album)\/(\d{3,16})/);
  if (!plMatch) {
    throw new Error('Вставьте ссылку на публичный плейлист или альбом Deezer.');
  }
  const kind = plMatch[1];
  const id = plMatch[2];
  const data = await fetchJsonSafe(`https://api.deezer.com/${kind}/${id}`);
  if (!data || data.error) {
    throw new Error('Плейлист Deezer не найден или закрыт настройками приватности.');
  }

  const title = sanitizeText(data.title, kind === 'album' ? 'Альбом Deezer' : 'Плейлист Deezer', 140);
  const coverUrl = safeHttpsUrl(
    data.picture_big ?? data.cover_big ?? data.picture_medium ?? data.cover_medium
  );
  const albumArtistObj =
    data.artist && typeof data.artist === 'object' ? (data.artist as Record<string, unknown>) : null;
  const fallbackArtist = sanitizeText(albumArtistObj?.name, 'Deezer', 100);

  const tracksObj =
    data.tracks && typeof data.tracks === 'object' ? (data.tracks as Record<string, unknown>) : null;
  const rawList = Array.isArray(tracksObj?.data) ? tracksObj.data : [];

  const tracks: PlaylistTrackCandidate[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const trackId = item.id ? String(item.id) : '';
    const trackTitle = sanitizeText(item.title_short ?? item.title, '', 160);
    if (!trackTitle) continue;
    const artistObj =
      item.artist && typeof item.artist === 'object' ? (item.artist as Record<string, unknown>) : null;
    const albumObj =
      item.album && typeof item.album === 'object' ? (item.album as Record<string, unknown>) : null;
    const artist = sanitizeText(artistObj?.name, fallbackArtist, 100);
    const thumb =
      safeHttpsUrl(albumObj?.cover_big ?? albumObj?.cover_medium ?? albumObj?.cover) ?? coverUrl;

    tracks.push({
      id: makeCandidateId(trackId || trackTitle, tracks.length),
      url: trackId ? `https://www.deezer.com/track/${trackId}` : parsed.toString(),
      provider: 'deezer',
      providerLabel: 'Deezer',
      title: trackTitle,
      artist,
      durationText: formatDurationSec(item.duration),
      thumbnailUrl: thumb,
      videoId: null,
      audioUrl: null,
      embedUrl: null,
    });
    if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
  }

  if (tracks.length === 0) {
    throw new Error('В этом плейлисте Deezer нет доступных треков.');
  }

  return {
    title,
    provider: 'deezer',
    providerLabel: 'Deezer',
    coverUrl,
    sourceUrl: `https://www.deezer.com/${kind}/${id}`,
    totalFound: tracks.length,
    tracks,
  };
}

async function resolveSpotifyPlaylist(parsed: URL): Promise<ResolvedPlaylistResponse> {
  const m = parsed.pathname.match(/\/(playlist|album)\/([a-zA-Z0-9]{10,40})/);
  if (!m) {
    throw new Error('Вставьте ссылку на публичный плейлист или альбом Spotify.');
  }
  const kind = m[1];
  const id = m[2];
  const embedUrl = `https://open.spotify.com/embed/${kind}/${id}`;
  const html = await fetchTextSafe(embedUrl, {}, 650_000);
  if (!html) {
    throw new Error('Не удалось загрузить публичный плейлист Spotify.');
  }

  const nextDataMatch = html.match(
    /<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (!nextDataMatch) {
    throw new Error('Плейлист Spotify закрыт или недоступен для чтения.');
  }

  let parsedJson: Record<string, unknown> | null = null;
  try {
    parsedJson = JSON.parse(nextDataMatch[1]) as Record<string, unknown>;
  } catch {
    parsedJson = null;
  }

  const entity = (
    ((parsedJson?.props as Record<string, unknown> | undefined)?.pageProps as
      | Record<string, unknown>
      | undefined)?.state as Record<string, unknown> | undefined
  )?.data as Record<string, unknown> | undefined;
  const entityObj =
    entity?.entity && typeof entity.entity === 'object'
      ? (entity.entity as Record<string, unknown>)
      : null;

  if (!entityObj) {
    throw new Error('Не удалось прочитать список треков Spotify.');
  }

  const title = sanitizeText(
    entityObj.name ?? entityObj.title,
    kind === 'album' ? 'Альбом Spotify' : 'Плейлист Spotify',
    140
  );
  const coverSources = (
    (entityObj.visualIdentity as Record<string, unknown> | undefined)?.image as
      | Array<Record<string, unknown>>
      | undefined
  ) ??
    ((entityObj.coverArt as Record<string, unknown> | undefined)?.sources as
      | Array<Record<string, unknown>>
      | undefined) ??
    [];
  const coverUrl =
    coverSources.map((s) => safeHttpsUrl(s?.url)).find((u): u is string => Boolean(u)) ?? null;

  const rawTracks = Array.isArray(entityObj.trackList) ? entityObj.trackList : [];
  const tracks: PlaylistTrackCandidate[] = [];

  for (const raw of rawTracks) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const trackTitle = sanitizeText(item.title, '', 160);
    if (!trackTitle) continue;
    const artist = sanitizeText(item.subtitle, 'Spotify', 100).replace(/\u00A0/g, ' ');
    const uri = typeof item.uri === 'string' ? item.uri : '';
    const spotifyTrackId = uri.startsWith('spotify:track:') ? uri.slice('spotify:track:'.length) : '';
    const trackUrl = spotifyTrackId
      ? `https://open.spotify.com/track/${spotifyTrackId}`
      : `https://open.spotify.com/${kind}/${id}`;

    tracks.push({
      id: makeCandidateId(spotifyTrackId || `${artist}-${trackTitle}`, tracks.length),
      url: trackUrl,
      provider: 'spotify',
      providerLabel: 'Spotify',
      title: trackTitle,
      artist,
      durationText: formatDurationMs(item.duration),
      thumbnailUrl: coverUrl,
      videoId: null,
      audioUrl: null,
      embedUrl: null,
    });
    if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
  }

  if (tracks.length === 0) {
    throw new Error('Плейлист Spotify пуст или недоступен.');
  }

  return {
    title,
    provider: 'spotify',
    providerLabel: 'Spotify',
    coverUrl,
    sourceUrl: `https://open.spotify.com/${kind}/${id}`,
    totalFound: tracks.length,
    tracks,
  };
}

async function resolveAudiusPlaylist(parsed: URL): Promise<ResolvedPlaylistResponse> {
  const resolved = await fetchJsonSafe(
    `https://discoveryprovider.audius.co/v1/resolve?url=${encodeURIComponent(parsed.toString())}`
  );
  const data = Array.isArray(resolved?.data)
    ? (resolved?.data[0] as Record<string, unknown> | undefined)
    : resolved?.data && typeof resolved.data === 'object'
      ? (resolved.data as Record<string, unknown>)
      : null;

  const playlistId = typeof data?.id === 'string' ? data.id : null;
  if (!playlistId) {
    throw new Error('Не удалось загрузить плейлист Audius.');
  }

  const title = sanitizeText(data?.playlist_name, 'Плейлист Audius', 140);
  const artworkObj =
    data?.artwork && typeof data.artwork === 'object'
      ? (data.artwork as Record<string, unknown>)
      : null;
  const coverUrl = safeHttpsUrl(artworkObj?.['480x480'] ?? artworkObj?.['150x150']);

  const tracksRes = await fetchJsonSafe(
    `https://discoveryprovider.audius.co/v1/playlists/${encodeURIComponent(playlistId)}/tracks`
  );
  const rawList = Array.isArray(tracksRes?.data) ? tracksRes.data : [];
  const tracks: PlaylistTrackCandidate[] = [];

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const trackId = typeof item.id === 'string' ? item.id : '';
    const trackTitle = sanitizeText(item.title, '', 160);
    if (!trackId || !trackTitle) continue;
    const userObj =
      item.user && typeof item.user === 'object' ? (item.user as Record<string, unknown>) : null;
    const artObj =
      item.artwork && typeof item.artwork === 'object'
        ? (item.artwork as Record<string, unknown>)
        : null;
    tracks.push({
      id: makeCandidateId(trackId, tracks.length),
      url: `https://audius.co/track/${encodeURIComponent(trackId)}`,
      provider: 'audius',
      providerLabel: 'Audius',
      title: trackTitle,
      artist: sanitizeText(userObj?.name, 'Audius', 100),
      durationText: formatDurationSec(item.duration),
      thumbnailUrl: safeHttpsUrl(artObj?.['480x480'] ?? artObj?.['150x150']) ?? coverUrl,
      videoId: null,
      audioUrl: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream`,
      embedUrl: null,
    });
    if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
  }

  if (tracks.length === 0) {
    throw new Error('Плейлист Audius пуст.');
  }

  return {
    title,
    provider: 'audius',
    providerLabel: 'Audius',
    coverUrl,
    sourceUrl: parsed.toString(),
    totalFound: tracks.length,
    tracks,
  };
}

let cachedSoundCloudClientId: { value: string; expiresAt: number } | null = null;

async function extractSoundCloudClientId(
  pageHtml: string,
  hydration?: Array<Record<string, unknown>>
): Promise<string | null> {
  if (hydration) {
    const apiClient = hydration.find((h) => h.hydratable === 'apiClient');
    const apiData =
      apiClient?.data && typeof apiClient.data === 'object'
        ? (apiClient.data as Record<string, unknown>)
        : null;
    if (typeof apiData?.id === 'string' && /^[a-zA-Z0-9]{20,48}$/.test(apiData.id)) {
      cachedSoundCloudClientId = {
        value: apiData.id,
        expiresAt: Date.now() + 6 * 60 * 60 * 1000,
      };
      return apiData.id;
    }
  }

  if (cachedSoundCloudClientId && cachedSoundCloudClientId.expiresAt > Date.now()) {
    return cachedSoundCloudClientId.value;
  }

  const inlineMatch = pageHtml.match(/client_id["']?\s*[:=]\s*["']([a-zA-Z0-9]{24,40})["']/);
  if (inlineMatch?.[1]) {
    cachedSoundCloudClientId = {
      value: inlineMatch[1],
      expiresAt: Date.now() + 12 * 60 * 60 * 1000,
    };
    return inlineMatch[1];
  }

  // SoundCloud places its public web client_id in one of the last a-v2.sndcdn.com/assets/*.js bundles
  const scriptUrls = Array.from(
    pageHtml.matchAll(/<script[^>]+src=["'](https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js)["']/gi)
  )
    .map((m) => m[1])
    .slice(-5)
    .reverse();

  for (const scriptUrl of scriptUrls) {
    const js = await fetchTextSafe(scriptUrl, {}, 1_200_000);
    if (!js) continue;
    const match =
      js.match(/client_id\s*:\s*["']([a-zA-Z0-9]{24,40})["']/) ??
      js.match(/client_id=([a-zA-Z0-9]{24,40})/);
    if (match?.[1]) {
      cachedSoundCloudClientId = {
        value: match[1],
        expiresAt: Date.now() + 12 * 60 * 60 * 1000,
      };
      return match[1];
    }
  }
  return null;
}

function buildSoundCloudCandidate(
  item: Record<string, unknown>,
  fallbackUrl: string,
  fallbackCover: string | null,
  idx: number
): PlaylistTrackCandidate | null {
  const trackTitle = sanitizeText(item.title, '', 160);
  if (!trackTitle) return null;
  const userObj =
    item.user && typeof item.user === 'object' ? (item.user as Record<string, unknown>) : null;
  const artist = sanitizeText(userObj?.username, 'SoundCloud', 100);
  const permalink = safeHttpsUrl(item.permalink_url) ?? fallbackUrl;
  const art = safeHttpsUrl(
    typeof item.artwork_url === 'string'
      ? item.artwork_url.replace('-large.', '-t500x500.')
      : null
  );
  return {
    id: makeCandidateId(String(item.id ?? permalink), idx),
    url: permalink,
    provider: 'soundcloud',
    providerLabel: 'SoundCloud',
    title: trackTitle,
    artist,
    durationText: formatDurationMs(item.duration),
    thumbnailUrl: art ?? fallbackCover,
    videoId: null,
    audioUrl: null,
    embedUrl: null,
  };
}

async function resolveSoundCloudPlaylist(parsed: URL): Promise<ResolvedPlaylistResponse> {
  const html = await fetchTextSafe(parsed.toString(), {}, 1_200_000);
  if (!html) {
    throw new Error('Не удалось загрузить плейлист SoundCloud.');
  }

  let title = 'Плейлист SoundCloud';
  let coverUrl: string | null = null;
  const tracks: PlaylistTrackCandidate[] = [];
  const seenUrls = new Set<string>();

  const hydrationMatch = html.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/i);
  if (hydrationMatch) {
    try {
      const hydration = JSON.parse(hydrationMatch[1]) as Array<Record<string, unknown>>;
      const plEntry = hydration.find((h) => h.hydratable === 'playlist');
      const data =
        plEntry?.data && typeof plEntry.data === 'object'
          ? (plEntry.data as Record<string, unknown>)
          : null;
      if (data) {
        title = sanitizeText(data.title, title, 140);
        coverUrl = safeHttpsUrl(
          typeof data.artwork_url === 'string'
            ? data.artwork_url.replace('-large.', '-t500x500.')
            : null
        );

        // SoundCloud __sc_hydration only hydrates the first 5 tracks with full metadata;
        // tracks 6..N are bare { id: 123456 } stubs that must be fetched via api-v2/tracks?ids=...
        const rawTracks = (Array.isArray(data.tracks) ? data.tracks : []).slice(
          0,
          MAX_PLAYLIST_TRACKS
        );
        const hydratedById = new Map<string, Record<string, unknown>>();
        const missingIds: string[] = [];

        for (const raw of rawTracks) {
          if (!raw || typeof raw !== 'object') continue;
          const item = raw as Record<string, unknown>;
          const idStr =
            typeof item.id === 'number' || typeof item.id === 'string' ? String(item.id) : '';
          if (sanitizeText(item.title, '', 160)) {
            if (idStr) hydratedById.set(idStr, item);
          } else if (idStr && /^\d+$/.test(idStr)) {
            missingIds.push(idStr);
          }
        }

        if (missingIds.length > 0) {
          const clientId = await extractSoundCloudClientId(html, hydration);
          if (clientId) {
            // SoundCloud api-v2 /tracks?ids= rejects requests with >50 IDs (HTTP 400),
            // so hydrate missing IDs in chunks of 45 in parallel waves.
            const SC_BATCH = 45;
            const chunks: string[][] = [];
            for (let i = 0; i < missingIds.length; i += SC_BATCH) {
              chunks.push(missingIds.slice(i, i + SC_BATCH));
            }
            const fetchBatch = async (idsChunk: string[]) => {
              const controller = new AbortController();
              const timeout = setTimeout(() => controller.abort(), PLAYLIST_FETCH_TIMEOUT_MS);
              try {
                const apiRes = await fetch(
                  `https://api-v2.soundcloud.com/tracks?ids=${encodeURIComponent(idsChunk.join(','))}&client_id=${encodeURIComponent(clientId)}`,
                  {
                    headers: {
                      Accept: 'application/json',
                      'User-Agent':
                        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                    },
                    signal: controller.signal,
                  }
                );
                if (apiRes.ok) {
                  const arr = (await apiRes.json()) as unknown;
                  if (Array.isArray(arr)) {
                    for (const entry of arr) {
                      if (!entry || typeof entry !== 'object') continue;
                      const obj = entry as Record<string, unknown>;
                      const idStr =
                        typeof obj.id === 'number' || typeof obj.id === 'string'
                          ? String(obj.id)
                          : '';
                      if (idStr) hydratedById.set(idStr, obj);
                    }
                  }
                }
              } catch {
                // ignore single batch error so other batches still hydrate
              } finally {
                clearTimeout(timeout);
              }
            };
            // Run up to 3 chunks concurrently
            for (let i = 0; i < chunks.length; i += 3) {
              await Promise.all(chunks.slice(i, i + 3).map(fetchBatch));
            }
          }
        }

        for (const raw of rawTracks) {
          if (!raw || typeof raw !== 'object') continue;
          const item = raw as Record<string, unknown>;
          const idStr =
            typeof item.id === 'number' || typeof item.id === 'string' ? String(item.id) : '';
          const fullItem = (idStr ? hydratedById.get(idStr) : undefined) ?? item;
          const candidate = buildSoundCloudCandidate(
            fullItem,
            parsed.toString(),
            coverUrl,
            tracks.length
          );
          if (candidate) {
            tracks.push(candidate);
            seenUrls.add(candidate.url.toLowerCase());
          }
          if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
        }
      }
    } catch {
      // fallback below
    }
  }

  // Merge public noscript track list links in SoundCloud HTML (covers remaining tracks if API hydration skipped)
  if (tracks.length < MAX_PLAYLIST_TRACKS) {
    if (title === 'Плейлист SoundCloud') {
      const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1];
      if (ogTitle) title = sanitizeText(ogTitle, title, 140);
    }
    if (!coverUrl) {
      const ogImage = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
      coverUrl = safeHttpsUrl(ogImage);
    }

    const itemMatches = html.matchAll(
      /<article[^>]*itemprop=["']track["'][\s\S]*?<a[^>]+itemprop=["']url["'][^>]+href=["']([^"']+)["'][^>]*>([^<]+)<\/a>/gi
    );
    for (const m of itemMatches) {
      const relHref = m[1];
      const trackTitle = sanitizeText(m[2], '', 160);
      if (!trackTitle) continue;
      const fullUrl = relHref.startsWith('http') ? relHref : `https://soundcloud.com${relHref}`;
      if (seenUrls.has(fullUrl.toLowerCase())) continue;
      seenUrls.add(fullUrl.toLowerCase());
      const artistSlug = relHref.split('/').filter(Boolean)[0] ?? 'SoundCloud';
      tracks.push({
        id: makeCandidateId(fullUrl, tracks.length),
        url: fullUrl,
        provider: 'soundcloud',
        providerLabel: 'SoundCloud',
        title: trackTitle,
        artist: sanitizeText(artistSlug.replace(/-/g, ' '), 'SoundCloud', 100),
        durationText: null,
        thumbnailUrl: coverUrl,
        videoId: null,
        audioUrl: null,
        embedUrl: null,
      });
      if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
    }
  }

  if (tracks.length === 0) {
    throw new Error('Не удалось прочитать треки из этого плейлиста SoundCloud.');
  }

  return {
    title,
    provider: 'soundcloud',
    providerLabel: 'SoundCloud',
    coverUrl,
    sourceUrl: parsed.toString(),
    totalFound: tracks.length,
    tracks,
  };
}

function parseJsonLdPlaylistTracks(
  html: string,
  provider: TrackProvider,
  providerLabel: string,
  sourceUrl: string
): ResolvedPlaylistResponse | null {
  const scripts = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  for (const m of scripts) {
    try {
      const parsed = JSON.parse(m[1]) as unknown;
      const nodes = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const obj = node as Record<string, unknown>;
        const rawTracks = Array.isArray(obj.track)
          ? obj.track
          : Array.isArray((obj.track as Record<string, unknown> | undefined)?.itemListElement)
            ? ((obj.track as Record<string, unknown>).itemListElement as unknown[])
            : null;
        if (!rawTracks || rawTracks.length === 0) continue;

        const title = sanitizeText(obj.name, `Плейлист ${providerLabel}`, 140);
        const coverUrl = safeHttpsUrl(
          typeof obj.image === 'string'
            ? obj.image
            : Array.isArray(obj.image)
              ? obj.image[0]
              : (obj.image as Record<string, unknown> | undefined)?.url
        );

        const tracks: PlaylistTrackCandidate[] = [];
        for (const entry of rawTracks) {
          if (!entry || typeof entry !== 'object') continue;
          const rec = entry as Record<string, unknown>;
          const item =
            rec.item && typeof rec.item === 'object' ? (rec.item as Record<string, unknown>) : rec;
          const trackTitle = sanitizeText(item.name, '', 160);
          if (!trackTitle) continue;
          const byArtist = item.byArtist;
          const artist = sanitizeText(
            typeof byArtist === 'string'
              ? byArtist
              : Array.isArray(byArtist)
                ? (byArtist[0] as Record<string, unknown> | undefined)?.name
                : (byArtist as Record<string, unknown> | undefined)?.name,
            providerLabel,
            100
          );
          const trackUrl = safeHttpsUrl(item.url) ?? sourceUrl;
          tracks.push({
            id: makeCandidateId(`${artist}-${trackTitle}`, tracks.length),
            url: trackUrl,
            provider,
            providerLabel,
            title: trackTitle,
            artist,
            durationText: null,
            thumbnailUrl: coverUrl,
            videoId: null,
            audioUrl: null,
            embedUrl: null,
          });
          if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
        }
        if (tracks.length > 0) {
          return {
            title,
            provider,
            providerLabel,
            coverUrl,
            sourceUrl,
            totalFound: tracks.length,
            tracks,
          };
        }
      }
    } catch {
      // continue to next script
    }
  }
  return null;
}

async function resolveYandexPlaylist(parsed: URL): Promise<ResolvedPlaylistResponse> {
  const userPl = parsed.pathname.match(/\/users\/([^/]+)\/playlists\/(\d+)/);
  const albumMatch = parsed.pathname.match(/\/album\/(\d+)/);

  if (userPl) {
    const owner = encodeURIComponent(userPl[1]);
    const kinds = encodeURIComponent(userPl[2]);
    const data = await fetchJsonSafe(
      `https://${parsed.hostname}/handlers/playlist.jsx?owner=${owner}&kinds=${kinds}`,
      { Referer: parsed.toString() }
    );
    const pl =
      data?.playlist && typeof data.playlist === 'object'
        ? (data.playlist as Record<string, unknown>)
        : null;
    const rawTracks = Array.isArray(pl?.tracks) ? pl.tracks : [];
    if (rawTracks.length > 0) {
      const title = sanitizeText(pl?.title, 'Плейлист Яндекс Музыки', 140);
      const coverUri = typeof pl?.ogImage === 'string' ? pl.ogImage : null;
      const coverUrl = coverUri
        ? safeHttpsUrl(`https://${coverUri.replace('%%', '400x400')}`)
        : null;
      const tracks: PlaylistTrackCandidate[] = [];
      for (const raw of rawTracks) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const trackTitle = sanitizeText(item.title, '', 160);
        if (!trackTitle) continue;
        const artistsArr = Array.isArray(item.artists) ? item.artists : [];
        const artist =
          artistsArr
            .map((a) => (a && typeof a === 'object' ? String((a as Record<string, unknown>).name ?? '') : ''))
            .filter(Boolean)
            .join(', ') || 'Яндекс Музыка';
        const albumsArr = Array.isArray(item.albums) ? item.albums : [];
        const firstAlbum = albumsArr[0] as Record<string, unknown> | undefined;
        const trackCoverUri = typeof item.coverUri === 'string' ? item.coverUri : null;
        const thumb = trackCoverUri
          ? safeHttpsUrl(`https://${trackCoverUri.replace('%%', '400x400')}`)
          : coverUrl;
        const trackUrl =
          firstAlbum?.id && item.id
            ? `https://music.yandex.ru/album/${firstAlbum.id}/track/${item.id}`
            : parsed.toString();

        tracks.push({
          id: makeCandidateId(String(item.id ?? trackTitle), tracks.length),
          url: trackUrl,
          provider: 'yandex',
          providerLabel: 'Яндекс Музыка',
          title: trackTitle,
          artist: sanitizeText(artist, 'Яндекс Музыка', 100),
          durationText: formatDurationMs(item.durationMs),
          thumbnailUrl: thumb,
          videoId: null,
          audioUrl: null,
          embedUrl: null,
        });
        if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
      }
      if (tracks.length > 0) {
        return {
          title,
          provider: 'yandex',
          providerLabel: 'Яндекс Музыка',
          coverUrl,
          sourceUrl: parsed.toString(),
          totalFound: tracks.length,
          tracks,
        };
      }
    }
  }

  if (albumMatch) {
    const albumId = albumMatch[1];
    const data = await fetchJsonSafe(
      `https://${parsed.hostname}/handlers/album.jsx?album=${encodeURIComponent(albumId)}`,
      { Referer: parsed.toString() }
    );
    const volumes = Array.isArray(data?.volumes) ? data.volumes : [];
    const rawTracks = volumes.flatMap((v) => (Array.isArray(v) ? v : []));
    if (rawTracks.length > 0) {
      const title = sanitizeText(data?.title, 'Альбом Яндекс Музыки', 140);
      const coverUri = typeof data?.coverUri === 'string' ? data.coverUri : null;
      const coverUrl = coverUri
        ? safeHttpsUrl(`https://${coverUri.replace('%%', '400x400')}`)
        : null;
      const tracks: PlaylistTrackCandidate[] = [];
      for (const raw of rawTracks) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const trackTitle = sanitizeText(item.title, '', 160);
        if (!trackTitle) continue;
        const artistsArr = Array.isArray(item.artists) ? item.artists : [];
        const artist =
          artistsArr
            .map((a) => (a && typeof a === 'object' ? String((a as Record<string, unknown>).name ?? '') : ''))
            .filter(Boolean)
            .join(', ') || 'Яндекс Музыка';
        tracks.push({
          id: makeCandidateId(String(item.id ?? trackTitle), tracks.length),
          url: item.id
            ? `https://music.yandex.ru/album/${albumId}/track/${item.id}`
            : parsed.toString(),
          provider: 'yandex',
          providerLabel: 'Яндекс Музыка',
          title: trackTitle,
          artist: sanitizeText(artist, 'Яндекс Музыка', 100),
          durationText: formatDurationMs(item.durationMs),
          thumbnailUrl: coverUrl,
          videoId: null,
          audioUrl: null,
          embedUrl: null,
        });
        if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
      }
      if (tracks.length > 0) {
        return {
          title,
          provider: 'yandex',
          providerLabel: 'Яндекс Музыка',
          coverUrl,
          sourceUrl: parsed.toString(),
          totalFound: tracks.length,
          tracks,
        };
      }
    }
  }

  const html = await fetchTextSafe(parsed.toString(), {}, 600_000);
  if (html) {
    const ld = parseJsonLdPlaylistTracks(html, 'yandex', 'Яндекс Музыка', parsed.toString());
    if (ld) return ld;
  }

  throw new Error(
    'Не удалось открыть плейлист Яндекс Музыки. Проверьте, что плейлист открыт для всех по ссылке.'
  );
}

async function resolveAppleMusicPlaylist(parsed: URL): Promise<ResolvedPlaylistResponse> {
  const html = await fetchTextSafe(parsed.toString(), {}, 700_000);
  if (html) {
    const ld = parseJsonLdPlaylistTracks(html, 'apple', 'Apple Music', parsed.toString());
    if (ld) return ld;
  }
  throw new Error('Не удалось прочитать публичный плейлист Apple Music.');
}

export function isLikelyPlaylistUrl(rawInput: string): boolean {
  const parsed = validateExternalMusicUrl(rawInput);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();

  if (
    (host.includes('youtube.com') || host === 'youtu.be') &&
    Boolean(parsed.searchParams.get('list'))
  ) {
    return true;
  }
  if (host.includes('spotify.com') && /\/(playlist|album)\//.test(path)) return true;
  if (host.includes('deezer.com') && /\/(playlist|album)\//.test(path)) return true;
  if (host.includes('soundcloud.com') && /\/sets\//.test(path)) return true;
  if (host.includes('audius.co') && /\/(playlist|album)\//.test(path)) return true;
  if (host.includes('music.yandex.') && (/\/playlists?\//.test(path) || (/\/album\/\d+$/.test(path)))) {
    return true;
  }
  if (host.includes('music.apple.com') && /\/(playlist|album)\//.test(path)) return true;
  return false;
}

export async function resolvePublicPlaylist(rawInput: string): Promise<ResolvedPlaylistResponse> {
  const initial = validateExternalMusicUrl(rawInput);
  if (!initial) {
    throw new Error('Вставьте корректную публичную ссылку на плейлист.');
  }

  const parsed = await expandShortUrl(initial);
  const host = parsed.hostname.toLowerCase();

  if (
    (host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtu.be') &&
    parsed.searchParams.get('list')
  ) {
    return resolveYouTubePlaylist(parsed);
  }

  if (host === 'deezer.com' || host === 'www.deezer.com') {
    return resolveDeezerPlaylist(parsed);
  }

  if (host === 'open.spotify.com') {
    return resolveSpotifyPlaylist(parsed);
  }

  if (host === 'audius.co' || host === 'www.audius.co') {
    return resolveAudiusPlaylist(parsed);
  }

  if (host === 'soundcloud.com' || host === 'www.soundcloud.com' || host === 'm.soundcloud.com') {
    return resolveSoundCloudPlaylist(parsed);
  }

  if (host.startsWith('music.yandex.')) {
    return resolveYandexPlaylist(parsed);
  }

  if (host === 'music.apple.com') {
    return resolveAppleMusicPlaylist(parsed);
  }

  throw new Error(
    'Эта ссылка не похожа на публичный плейлист. Поддерживаются плейлисты YouTube, YouTube Music, Spotify, Deezer, SoundCloud, Яндекс Музыки, Apple Music и Audius.'
  );
}

/**
 * Resolves a single candidate from a loaded playlist (or raw URL / "Artist - Title" text line)
 * into a ready-to-play full-length ResolvedTrackMeta.
 */
export async function resolveBulkCandidateToTrack(input: {
  url?: string;
  title?: string;
  artist?: string;
  provider?: TrackProvider;
  providerLabel?: string;
  durationText?: string | null;
  thumbnailUrl?: string | null;
  videoId?: string | null;
  audioUrl?: string | null;
  rawLine?: string;
}): Promise<ResolvedTrackMeta | null> {
  // Fast path 1: already has verified YouTube videoId (e.g. from YouTube playlist)
  if (input.videoId && /^[a-zA-Z0-9_-]{11}$/.test(input.videoId)) {
    return {
      url: `https://www.youtube.com/watch?v=${input.videoId}`,
      provider: input.provider ?? 'youtube',
      providerLabel: sanitizeText(input.providerLabel, 'YouTube', 40),
      title: sanitizeText(input.title, 'Без названия', 160),
      artist: sanitizeText(input.artist, 'YouTube', 100),
      durationText: input.durationText ? sanitizeText(input.durationText, '', 16) || null : null,
      thumbnailUrl:
        safeHttpsUrl(input.thumbnailUrl) ??
        `https://i.ytimg.com/vi/${input.videoId}/hqdefault.jpg`,
      embedUrl: null,
      videoId: input.videoId,
      fallbackVideoIds: [],
      audioUrl: null,
      autoAdvanceSupported: true,
    };
  }

  // Fast path 2: already has verified direct HTTPS audioUrl (e.g. Audius playlist)
  const safeAudio = safeHttpsUrl(input.audioUrl);
  if (safeAudio) {
    return {
      url: safeHttpsUrl(input.url) ?? safeAudio,
      provider: input.provider ?? 'audius',
      providerLabel: sanitizeText(input.providerLabel, 'Audius', 40),
      title: sanitizeText(input.title, 'Без названия', 160),
      artist: sanitizeText(input.artist, 'Audius', 100),
      durationText: input.durationText ? sanitizeText(input.durationText, '', 16) || null : null,
      thumbnailUrl: safeHttpsUrl(input.thumbnailUrl),
      embedUrl: null,
      videoId: null,
      fallbackVideoIds: [],
      audioUrl: safeAudio,
      autoAdvanceSupported: true,
    };
  }

  // Path 3: playlist entry with title + artist from Spotify / Deezer / Apple / Yandex / SoundCloud
  // Try strict verified YouTube match first (enables fast dual-deck A/B preloading & crossfade without wrong-song swaps),
  // and fall back directly to exact SoundCloud embedUrl if the track is a SoundCloud-only exclusive.
  const cleanTitle = sanitizeText(input.title, '', 160);
  const cleanArtist = sanitizeText(input.artist, '', 100);
  const safeDirectUrl = safeHttpsUrl(input.url);
  if (cleanTitle) {
    const isGenericArtist = ['Spotify', 'Deezer', 'Apple Music', 'Яндекс Музыка', 'SoundCloud'].includes(
      cleanArtist
    );
    const query =
      cleanArtist &&
      !isGenericArtist &&
      !cleanTitle.toLowerCase().includes(cleanArtist.toLowerCase())
        ? `${cleanArtist} ${cleanTitle}`
        : cleanTitle;

    const ytMatch = await findFullLengthYouTubeMatch(query, {
      title: cleanTitle,
      artist: isGenericArtist ? undefined : cleanArtist,
    });
    if (ytMatch) {
      return {
        url: safeDirectUrl ?? `https://www.youtube.com/watch?v=${ytMatch.videoId}`,
        provider: input.provider ?? 'youtube',
        providerLabel: sanitizeText(input.providerLabel, 'YouTube Music', 40),
        title: cleanTitle,
        artist: cleanArtist || ytMatch.artist,
        durationText:
          (input.durationText ? sanitizeText(input.durationText, '', 16) || null : null) ??
          ytMatch.durationText,
        thumbnailUrl: safeHttpsUrl(input.thumbnailUrl) ?? ytMatch.thumbnailUrl,
        embedUrl: null,
        videoId: ytMatch.videoId,
        fallbackVideoIds: ytMatch.fallbackVideoIds,
        audioUrl: null,
        autoAdvanceSupported: true,
      };
    }

    // Exact SoundCloud fallback for tracks not found on YouTube
    if (input.provider === 'soundcloud' && safeDirectUrl) {
      const scEmbedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(
        safeDirectUrl
      )}&color=%232dd4bf&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false`;
      return {
        url: safeDirectUrl,
        provider: 'soundcloud',
        providerLabel: sanitizeText(input.providerLabel, 'SoundCloud', 40),
        title: cleanTitle,
        artist: cleanArtist || 'SoundCloud',
        durationText: input.durationText ? sanitizeText(input.durationText, '', 16) || null : null,
        thumbnailUrl: safeHttpsUrl(input.thumbnailUrl),
        embedUrl: scEmbedUrl,
        videoId: null,
        fallbackVideoIds: [],
        audioUrl: null,
        autoAdvanceSupported: true,
      };
    }

    return null;
  }

  // Path 4: raw line pasted by user (either URL or "Artist - Title")
  const rawLine = sanitizeText(input.rawLine ?? input.url, '', 400);
  if (!rawLine || rawLine.length < 2) return null;

  if (validateExternalMusicUrl(rawLine)) {
    try {
      const meta = await resolveTrackMetadata(rawLine);
      if (meta.videoId || meta.audioUrl || meta.provider === 'soundcloud') {
        return meta;
      }
      return null;
    } catch {
      return null;
    }
  }

  const ytMatch = await findFullLengthYouTubeMatch(rawLine);
  if (!ytMatch) return null;
  return {
    url: `https://www.youtube.com/watch?v=${ytMatch.videoId}`,
    provider: 'youtube',
    providerLabel: 'YouTube Music',
    title: ytMatch.title,
    artist: ytMatch.artist,
    durationText: ytMatch.durationText,
    thumbnailUrl: ytMatch.thumbnailUrl,
    embedUrl: null,
    videoId: ytMatch.videoId,
    fallbackVideoIds: ytMatch.fallbackVideoIds,
    audioUrl: null,
    autoAdvanceSupported: true,
  };
}
