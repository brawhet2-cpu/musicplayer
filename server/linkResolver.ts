import type { ResolvedTrackMeta, TrackProvider } from '../src/shared/types.ts';

const FETCH_TIMEOUT_MS = 4500;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const SOUNDCLOUD_HOSTS = new Set([
  'soundcloud.com',
  'www.soundcloud.com',
  'm.soundcloud.com',
]);

const SPOTIFY_HOSTS = new Set(['open.spotify.com']);

const YANDEX_HOSTS = new Set([
  'music.yandex.ru',
  'music.yandex.com',
  'music.yandex.by',
  'music.yandex.kz',
  'music.yandex.uz',
]);

const APPLE_HOSTS = new Set(['music.apple.com']);
const VK_HOSTS = new Set(['vk.com', 'm.vk.com', 'vk.ru', 'm.vk.ru', 'vkvideo.ru', 'm.vkvideo.ru']);
const ZVUK_HOSTS = new Set(['zvuk.com', 'www.zvuk.com', 'sber-zvuk.com', 'www.sber-zvuk.com']);
const MTS_HOSTS = new Set(['music.mts.ru', 'www.music.mts.ru']);
const OK_HOSTS = new Set(['ok.ru', 'm.ok.ru', 'www.ok.ru']);
const RUTUBE_HOSTS = new Set(['rutube.ru', 'www.rutube.ru', 'm.rutube.ru']);
const ZAYCEV_HOSTS = new Set(['zaycev.net', 'www.zaycev.net', 'm.zaycev.net']);
const VIMEO_HOSTS = new Set(['vimeo.com', 'www.vimeo.com', 'player.vimeo.com']);

const AUDIO_EXTENSIONS = /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)(\?.*)?$/i;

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

  if (host.includes(':')) {
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
      return true;
    }
  }

  return false;
}

export function validateExternalMusicUrl(rawInput: string): URL | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 1200) return null;

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/|$)/.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || isPrivateOrLocalHostname(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function safeHttpsUrl(candidate: unknown): string | null {
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.length > 1200) {
    return null;
  }
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:') return null;
    if (isPrivateOrLocalHostname(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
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
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

async function fetchJsonWithTimeout(
  url: string,
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        ...extraHeaders,
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as unknown;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return data as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchAllowlistedPageMeta(
  url: string
): Promise<{ title: string | null; image: string | null }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.5',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      signal: controller.signal,
    });
    if (!response.ok) return { title: null, image: null };
    const html = (await response.text()).slice(0, 120_000);

    const ogTitle =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1] ??
      html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ??
      null;

    const ogImage =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1] ??
      null;

    return {
      title: ogTitle ? sanitizeText(ogTitle, '', 180) || null : null,
      image: safeHttpsUrl(ogImage),
    };
  } catch {
    return { title: null, image: null };
  } finally {
    clearTimeout(timeout);
  }
}

function parseDurationToSeconds(durationText: string): number {
  const parts = durationText.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function formatDurationMs(ms: unknown): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export interface FullTrackSearchHit {
  videoId: string;
  title: string;
  artist: string;
  durationText: string;
  durationSeconds: number;
  thumbnailUrl: string;
}

/**
 * Searches YouTube directly for full-length songs (not 30-second previews).
 * Only connects to the hardcoded https://www.youtube.com/results endpoint.
 */
export async function searchYouTubeFullTracks(
  query: string,
  limit = 8
): Promise<FullTrackSearchHit[]> {
  const clean = query.trim().slice(0, 140);
  if (clean.length < 2) return [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      clean
    )}&hl=ru&gl=RU`;

    const res = await fetch(searchUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.6',
      },
      signal: controller.signal,
    });

    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
    if (!match) return [];

    const data = JSON.parse(match[1]) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      ownerText?: { runs?: Array<{ text?: string }> };
                      lengthText?: { simpleText?: string };
                      thumbnail?: { thumbnails?: Array<{ url?: string }> };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };

    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents ?? [];

    const hits: FullTrackSearchHit[] = [];
    const seenIds = new Set<string>();

    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents ?? [];
      for (const item of items) {
        const v = item?.videoRenderer;
        const videoId = v?.videoId;
        const durationText = v?.lengthText?.simpleText;
        if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seenIds.has(videoId)) {
          continue;
        }
        if (!durationText) continue; // Skip live streams without length

        const durationSeconds = parseDurationToSeconds(durationText);
        // Strictly reject 30s previews / shorts (< 60s) and multi-hour compilations (> 18m)
        if (durationSeconds < 60 || durationSeconds > 1080) continue;

        seenIds.add(videoId);
        const title = sanitizeText(v?.title?.runs?.[0]?.text, `Трек (${videoId})`, 160);
        const artist = sanitizeText(v?.ownerText?.runs?.[0]?.text, 'YouTube', 100);
        const rawThumb =
          v?.thumbnail?.thumbnails?.[v.thumbnail.thumbnails.length - 1]?.url ??
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        const thumbnailUrl =
          safeHttpsUrl(rawThumb) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        hits.push({
          videoId,
          title,
          artist,
          durationText,
          durationSeconds,
          thumbnailUrl,
        });

        if (hits.length >= limit * 2) break;
      }
      if (hits.length >= limit * 2) break;
    }

    // Prefer full standard song durations (2:00 - 8:30) and official audio/topic uploads
    hits.sort((a, b) => {
      const score = (h: FullTrackSearchHit) => {
        let s = 0;
        if (h.durationSeconds >= 120 && h.durationSeconds <= 510) s += 4;
        else if (h.durationSeconds >= 90 && h.durationSeconds <= 600) s += 2;
        if (/topic|official audio|audio|lyrics|музык|песня/i.test(`${h.artist} ${h.title}`)) s += 2;
        if (/teaser|trailer|тизер|отрывок|сниппет|snippet|preview|shorts/i.test(h.title)) s -= 6;
        return s;
      };
      return score(b) - score(a);
    });

    return hits.slice(0, limit);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Finds primary + backup full-length YouTube video IDs for any song query
 * so tracks from Russian platforms / Spotify / Apple play in FULL (not 30s).
 */
export async function findFullLengthYouTubeMatch(
  query: string
): Promise<{
  videoId: string;
  fallbackVideoIds: string[];
  title: string;
  artist: string;
  durationText: string;
  thumbnailUrl: string;
} | null> {
  const clean = query.trim();
  if (clean.length < 2) return null;

  let candidates = await searchYouTubeFullTracks(`${clean} official audio`, 5);
  if (candidates.length === 0) {
    candidates = await searchYouTubeFullTracks(`${clean} песня`, 5);
  }
  if (candidates.length === 0) {
    candidates = await searchYouTubeFullTracks(clean, 5);
  }
  if (candidates.length === 0) return null;

  const [primary, ...backups] = candidates;
  return {
    videoId: primary.videoId,
    fallbackVideoIds: backups.map((b) => b.videoId),
    title: primary.title,
    artist: primary.artist,
    durationText: primary.durationText,
    thumbnailUrl: primary.thumbnailUrl,
  };
}

/**
 * Full-length song search API used by both Host and Guest "Поиск по названию".
 */
export async function searchPlayableTracks(query: string): Promise<ResolvedTrackMeta[]> {
  const clean = query.trim().slice(0, 120);
  if (clean.length < 2) return [];

  let ytHits = await searchYouTubeFullTracks(clean, 8);
  // Handle ambiguous Russian words like "Кино" (movies vs band) by retrying with "песня"
  if (ytHits.length < 3) {
    const musicHits = await searchYouTubeFullTracks(`${clean} песня`, 8);
    const seen = new Set(ytHits.map((h) => h.videoId));
    for (const h of musicHits) {
      if (!seen.has(h.videoId)) {
        seen.add(h.videoId);
        ytHits.push(h);
      }
    }
  }

  if (ytHits.length > 0) {
    return ytHits.slice(0, 8).map((hit, idx) => {
      const backups = ytHits
        .filter((other, oIdx) => oIdx !== idx && other.videoId !== hit.videoId)
        .slice(0, 3)
        .map((o) => o.videoId);

      return {
        url: `https://www.youtube.com/watch?v=${hit.videoId}`,
        provider: 'search',
        providerLabel: 'Полный трек',
        title: hit.title,
        artist: hit.artist,
        durationText: hit.durationText,
        thumbnailUrl: hit.thumbnailUrl,
        embedUrl: `https://www.youtube.com/embed/${hit.videoId}?autoplay=1&enablejsapi=1`,
        videoId: hit.videoId,
        fallbackVideoIds: backups,
        audioUrl: null,
        autoAdvanceSupported: true,
      };
    });
  }

  return [];
}

function extractYouTubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  let candidate: string | null = null;

  if (host === 'youtu.be') {
    candidate = url.pathname.split('/').filter(Boolean)[0] ?? null;
  } else {
    const vParam = url.searchParams.get('v');
    if (vParam) {
      candidate = vParam;
    } else {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live')) {
        candidate = parts[1];
      }
    }
  }

  if (candidate && /^[a-zA-Z0-9_-]{11}$/.test(candidate)) {
    return candidate;
  }
  return null;
}

function readableTitleFromPath(url: URL, fallback: string): string {
  const parts = url.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1];
  if (!last) return fallback;
  try {
    const decoded = decodeURIComponent(last)
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[-_+]+/g, ' ')
      .trim();
    if (decoded.length >= 2 && !/^\d+$/.test(decoded)) {
      return decoded.slice(0, 140);
    }
  } catch {
    // ignore malformed URI sequences
  }
  return fallback;
}

function cleanRussianPlatformTitle(rawTitle: string): { title: string; artist: string | null } {
  const stripped = rawTitle
    .replace(/\s*[—–|-]\s*(слушать онлайн.*|Яндекс Музыка.*|Звук.*|МТС Музыка.*|ВКонтакте.*|VK Музыка.*|ОК.*|Одноклассники.*|Zaycev\.net.*|RUTUBE.*)$/i, '')
    .replace(/^Слушать\s+/i, '')
    .trim();

  const dashParts = stripped.split(/\s+[—–-]\s+/);
  if (dashParts.length >= 2) {
    return {
      artist: dashParts[0].trim().slice(0, 100),
      title: dashParts.slice(1).join(' — ').trim().slice(0, 160),
    };
  }
  return { title: stripped.slice(0, 160), artist: null };
}

async function lookupYandexTrack(trackId: string): Promise<{
  title: string;
  artist: string;
  thumbnailUrl: string | null;
  durationText: string | null;
} | null> {
  if (!/^\d{3,16}$/.test(trackId)) return null;
  const data = await fetchJsonWithTimeout(`https://api.music.yandex.net/tracks/${trackId}`, {
    'User-Agent': 'Mozilla/5.0 (compatible; YandexBot/3.0)',
  });
  const resultList = Array.isArray(data?.result) ? data.result : [];
  const item = resultList[0] as Record<string, unknown> | undefined;
  if (!item || typeof item.title !== 'string') return null;

  const artistsArr = Array.isArray(item.artists) ? item.artists : [];
  const artistNames = artistsArr
    .map((a) => (a && typeof a === 'object' ? (a as Record<string, unknown>).name : null))
    .filter((n): n is string => typeof n === 'string' && n.trim().length > 0);

  const coverUri = typeof item.coverUri === 'string' ? item.coverUri : null;
  const thumbnailUrl = coverUri
    ? safeHttpsUrl(`https://${coverUri.replace('%%', '400x400')}`)
    : null;

  return {
    title: sanitizeText(item.title, `Яндекс Музыка #${trackId}`, 160),
    artist: sanitizeText(artistNames.join(', '), 'Яндекс Музыка', 100),
    thumbnailUrl,
    durationText: formatDurationMs(item.durationMs),
  };
}

async function lookupItunesTrackById(trackId: string): Promise<{
  title: string;
  artist: string;
  thumbnailUrl: string | null;
} | null> {
  if (!/^\d{4,15}$/.test(trackId)) return null;
  const data = await fetchJsonWithTimeout(`https://itunes.apple.com/lookup?id=${trackId}&entity=song`);
  const items = Array.isArray(data?.results) ? data.results : [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.wrapperType !== 'track') continue;
    const rawArt =
      typeof item.artworkUrl100 === 'string'
        ? item.artworkUrl100.replace('100x100bb', '600x600bb')
        : null;
    return {
      title: sanitizeText(item.trackName, 'Трек Apple Music', 160),
      artist: sanitizeText(item.artistName, 'Apple Music', 100),
      thumbnailUrl: safeHttpsUrl(rawArt),
    };
  }
  return null;
}

export async function resolveTrackMetadata(rawUrl: string): Promise<ResolvedTrackMeta> {
  const parsed = validateExternalMusicUrl(rawUrl);
  if (!parsed) {
    throw new Error('Укажите корректную ссылку на трек (http или https).');
  }

  const host = parsed.hostname.toLowerCase();
  const normalizedUrl = parsed.toString();

  // 1. YouTube & YouTube Music — full-length native playback
  if (YOUTUBE_HOSTS.has(host)) {
    const videoId = extractYouTubeId(parsed);
    const isYtMusic = host === 'music.youtube.com';
    const providerLabel = isYtMusic ? 'YouTube Music' : 'YouTube';

    if (videoId) {
      const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const oembed = await fetchJsonWithTimeout(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(canonicalWatchUrl)}`
      );
      const title = sanitizeText(oembed?.title, `Трек YouTube (${videoId})`, 160);
      const artist = sanitizeText(oembed?.author_name, providerLabel, 100);
      const thumbnailUrl =
        safeHttpsUrl(oembed?.thumbnail_url) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      return {
        url: canonicalWatchUrl,
        provider: 'youtube',
        providerLabel,
        title,
        artist,
        durationText: null,
        thumbnailUrl,
        embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&enablejsapi=1`,
        videoId,
        fallbackVideoIds: [],
        audioUrl: null,
        autoAdvanceSupported: true,
      };
    }
  }

  // 2. Яндекс Музыка — official track metadata + full-length playable audio match!
  if (YANDEX_HOSTS.has(host)) {
    const albumTrackMatch = parsed.pathname.match(/\/album\/(\d+)\/track\/(\d+)/);
    const trackOnlyMatch = parsed.pathname.match(/\/track\/(\d+)/);
    const trackId = albumTrackMatch?.[2] ?? trackOnlyMatch?.[1] ?? null;

    let title = trackId ? `Яндекс Музыка · трек #${trackId}` : 'Трек Яндекс Музыки';
    let artist = 'Яндекс Музыка';
    let thumbnailUrl: string | null = null;
    let durationText: string | null = null;
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];

    if (trackId) {
      const yandexMeta = await lookupYandexTrack(trackId);
      if (yandexMeta) {
        title = yandexMeta.title;
        artist = yandexMeta.artist;
        thumbnailUrl = yandexMeta.thumbnailUrl;
        durationText = yandexMeta.durationText;

        const ytMatch = await findFullLengthYouTubeMatch(`${artist} ${title}`);
        if (ytMatch) {
          videoId = ytMatch.videoId;
          fallbackVideoIds = ytMatch.fallbackVideoIds;
          if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
          if (!durationText) durationText = ytMatch.durationText;
        }
      }
    }

    return {
      url: normalizedUrl,
      provider: 'yandex',
      providerLabel: 'Яндекс Музыка',
      title,
      artist,
      durationText,
      thumbnailUrl,
      // Do NOT fall back to Yandex 30s preview iframe when we play full tracks
      embedUrl: null,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId),
    };
  }

  // 3. Звук (СберЗвук)
  if (ZVUK_HOSTS.has(host)) {
    const pageMeta = await fetchAllowlistedPageMeta(normalizedUrl);
    const parsedName = pageMeta.title ? cleanRussianPlatformTitle(pageMeta.title) : null;
    const title = parsedName?.title || readableTitleFromPath(parsed, 'Трек из Звука');
    const artist = parsedName?.artist || 'Звук';
    let thumbnailUrl = pageMeta.image;
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];
    let durationText: string | null = null;

    if (title && !title.startsWith('Трек из Звука')) {
      const ytMatch = await findFullLengthYouTubeMatch(
        artist !== 'Звук' ? `${artist} ${title}` : title
      );
      if (ytMatch) {
        videoId = ytMatch.videoId;
        fallbackVideoIds = ytMatch.fallbackVideoIds;
        durationText = ytMatch.durationText;
        if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
      }
    }

    return {
      url: normalizedUrl,
      provider: 'zvuk',
      providerLabel: 'Звук',
      title,
      artist,
      durationText,
      thumbnailUrl,
      embedUrl: null,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId),
    };
  }

  // 4. МТС Музыка
  if (MTS_HOSTS.has(host)) {
    const pageMeta = await fetchAllowlistedPageMeta(normalizedUrl);
    const parsedName = pageMeta.title ? cleanRussianPlatformTitle(pageMeta.title) : null;
    const title = parsedName?.title || readableTitleFromPath(parsed, 'Трек из МТС Музыки');
    const artist = parsedName?.artist || 'МТС Музыка';
    let thumbnailUrl = pageMeta.image;
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];
    let durationText: string | null = null;

    if (title && !title.startsWith('Трек из МТС') && title !== 'Яндекс') {
      const ytMatch = await findFullLengthYouTubeMatch(
        artist !== 'МТС Музыка' ? `${artist} ${title}` : title
      );
      if (ytMatch) {
        videoId = ytMatch.videoId;
        fallbackVideoIds = ytMatch.fallbackVideoIds;
        durationText = ytMatch.durationText;
        if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
      }
    }

    return {
      url: normalizedUrl,
      provider: 'mts',
      providerLabel: 'МТС Музыка',
      title: title === 'Яндекс' ? 'Трек из МТС Музыки' : title,
      artist,
      durationText,
      thumbnailUrl,
      embedUrl: null,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId),
    };
  }

  // 5. RuTube
  if (RUTUBE_HOSTS.has(host)) {
    const idMatch = parsed.pathname.match(/\/(?:video|shorts|play\/embed)\/([a-zA-Z0-9]+)/);
    const rtId = idMatch?.[1] ?? null;
    const oembed = await fetchJsonWithTimeout(
      `https://rutube.ru/api/oembed/?format=json&url=${encodeURIComponent(normalizedUrl)}`
    );
    const rawTitle = sanitizeText(oembed?.title, 'Трек с RuTube', 160);
    const parsedName = cleanRussianPlatformTitle(rawTitle);
    const title = parsedName.title || rawTitle;
    const artist = sanitizeText(oembed?.author_name, parsedName.artist ?? 'RuTube', 100);
    let thumbnailUrl = safeHttpsUrl(oembed?.thumbnail_url);
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];
    let durationText: string | null = null;

    if (title && title !== 'Трек с RuTube') {
      const ytMatch = await findFullLengthYouTubeMatch(title);
      if (ytMatch) {
        videoId = ytMatch.videoId;
        fallbackVideoIds = ytMatch.fallbackVideoIds;
        durationText = ytMatch.durationText;
        if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
      }
    }

    return {
      url: normalizedUrl,
      provider: 'rutube',
      providerLabel: 'RuTube',
      title,
      artist,
      durationText,
      thumbnailUrl,
      embedUrl: rtId ? `https://rutube.ru/play/embed/${rtId}` : null,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId),
    };
  }

  // 6. VK Музыка / VK Видео
  if (VK_HOSTS.has(host)) {
    const pageMeta = await fetchAllowlistedPageMeta(normalizedUrl);
    const genericVk =
      !pageMeta.title ||
      /^(вконтакте|vk|войти|вход|музыка|vk music)/i.test(pageMeta.title.trim());
    const parsedName = !genericVk && pageMeta.title ? cleanRussianPlatformTitle(pageMeta.title) : null;
    const title = parsedName?.title || readableTitleFromPath(parsed, 'Трек из VK Музыки');
    const artist = parsedName?.artist || 'VK Музыка';
    let thumbnailUrl = pageMeta.image;
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];
    let durationText: string | null = null;

    if (parsedName?.title) {
      const ytMatch = await findFullLengthYouTubeMatch(
        parsedName.artist ? `${parsedName.artist} ${parsedName.title}` : parsedName.title
      );
      if (ytMatch) {
        videoId = ytMatch.videoId;
        fallbackVideoIds = ytMatch.fallbackVideoIds;
        durationText = ytMatch.durationText;
        if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
      }
    }

    return {
      url: normalizedUrl,
      provider: 'vk',
      providerLabel: 'VK Музыка',
      title,
      artist,
      durationText,
      thumbnailUrl,
      embedUrl: null,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId),
    };
  }

  // 7. Музыка Одноклассники (OK.ru)
  if (OK_HOSTS.has(host)) {
    const pageMeta = await fetchAllowlistedPageMeta(normalizedUrl);
    const parsedName = pageMeta.title ? cleanRussianPlatformTitle(pageMeta.title) : null;
    const title = parsedName?.title || readableTitleFromPath(parsed, 'Трек из ОК Музыки');
    const artist = parsedName?.artist || 'ОК Музыка';
    let thumbnailUrl = pageMeta.image;
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];
    let durationText: string | null = null;

    if (parsedName?.title && !/^одноклассники/i.test(parsedName.title)) {
      const ytMatch = await findFullLengthYouTubeMatch(
        parsedName.artist ? `${parsedName.artist} ${parsedName.title}` : parsedName.title
      );
      if (ytMatch) {
        videoId = ytMatch.videoId;
        fallbackVideoIds = ytMatch.fallbackVideoIds;
        durationText = ytMatch.durationText;
        if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
      }
    }

    return {
      url: normalizedUrl,
      provider: 'ok',
      providerLabel: 'ОК Музыка',
      title,
      artist,
      durationText,
      thumbnailUrl,
      embedUrl: null,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId),
    };
  }

  // 8. Zaycev.net
  if (ZAYCEV_HOSTS.has(host)) {
    const pageMeta = await fetchAllowlistedPageMeta(normalizedUrl);
    const parsedName = pageMeta.title ? cleanRussianPlatformTitle(pageMeta.title) : null;
    const title = parsedName?.title || readableTitleFromPath(parsed, 'Трек с Zaycev.net');
    const artist = parsedName?.artist || 'Zaycev.net';
    let thumbnailUrl = pageMeta.image;
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];
    let durationText: string | null = null;

    if (parsedName?.title) {
      const ytMatch = await findFullLengthYouTubeMatch(
        parsedName.artist ? `${parsedName.artist} ${parsedName.title}` : parsedName.title
      );
      if (ytMatch) {
        videoId = ytMatch.videoId;
        fallbackVideoIds = ytMatch.fallbackVideoIds;
        durationText = ytMatch.durationText;
        if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
      }
    }

    return {
      url: normalizedUrl,
      provider: 'zaycev',
      providerLabel: 'Zaycev.net',
      title,
      artist,
      durationText,
      thumbnailUrl,
      embedUrl: null,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId),
    };
  }

  // 9. SoundCloud — full-length Widget playback
  if (SOUNDCLOUD_HOSTS.has(host)) {
    const cleanUrl = `${parsed.origin}${parsed.pathname}`;
    const oembed = await fetchJsonWithTimeout(
      `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(cleanUrl)}`
    );
    const title = sanitizeText(oembed?.title, readableTitleFromPath(parsed, 'Трек SoundCloud'), 160);
    const artist = sanitizeText(oembed?.author_name, 'SoundCloud', 100);
    const thumbnailUrl = safeHttpsUrl(oembed?.thumbnail_url);
    const embedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(
      cleanUrl
    )}&color=%23f59e0b&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false`;

    return {
      url: cleanUrl,
      provider: 'soundcloud',
      providerLabel: 'SoundCloud',
      title,
      artist,
      durationText: null,
      thumbnailUrl,
      embedUrl,
      videoId: null,
      fallbackVideoIds: [],
      audioUrl: null,
      autoAdvanceSupported: true,
    };
  }

  // 10. Spotify — oEmbed metadata + FULL-LENGTH YouTube match (not 30s preview!)
  if (SPOTIFY_HOSTS.has(host)) {
    const parts = parsed.pathname.split('/').filter(Boolean);
    const startIdx = parts[0]?.startsWith('intl-') ? 1 : 0;
    const kind = parts[startIdx];
    const spotifyId = parts[startIdx + 1];
    const validKind = kind === 'track' || kind === 'album' || kind === 'playlist' || kind === 'episode';

    if (validKind && spotifyId && /^[a-zA-Z0-9]{10,40}$/.test(spotifyId)) {
      const canonicalSpotifyUrl = `https://open.spotify.com/${kind}/${spotifyId}`;
      const oembed = await fetchJsonWithTimeout(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalSpotifyUrl)}`
      );
      const rawTitle = sanitizeText(oembed?.title, `Spotify ${kind}`, 160);
      let artist = sanitizeText(oembed?.author_name, 'Spotify', 100);
      let thumbnailUrl = safeHttpsUrl(oembed?.thumbnail_url);
      let videoId: string | null = null;
      let fallbackVideoIds: string[] = [];
      let durationText: string | null = null;

      if (kind === 'track' && rawTitle && !rawTitle.startsWith('Spotify ')) {
        const ytMatch = await findFullLengthYouTubeMatch(rawTitle);
        if (ytMatch) {
          videoId = ytMatch.videoId;
          fallbackVideoIds = ytMatch.fallbackVideoIds;
          durationText = ytMatch.durationText;
          if (artist === 'Spotify') artist = ytMatch.artist;
          if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
        }
      }

      return {
        url: canonicalSpotifyUrl,
        provider: 'spotify',
        providerLabel: 'Spotify',
        title: rawTitle,
        artist,
        durationText,
        thumbnailUrl,
        // Never use Spotify's 30-second preview embed; always play full track
        embedUrl: null,
        videoId,
        fallbackVideoIds,
        audioUrl: null,
        autoAdvanceSupported: Boolean(videoId),
      };
    }
  }

  // 11. Apple Music — exact track title + FULL-LENGTH YouTube match
  if (APPLE_HOSTS.has(host)) {
    const songIdParam = parsed.searchParams.get('i');
    const parts = parsed.pathname.split('/').filter(Boolean);
    const lastNumeric = parts[parts.length - 1];
    const lookupId =
      songIdParam && /^\d+$/.test(songIdParam)
        ? songIdParam
        : /^\d+$/.test(lastNumeric ?? '')
          ? lastNumeric
          : null;

    const itunesMeta = lookupId ? await lookupItunesTrackById(lookupId) : null;
    const slugPart = parts.length >= 3 ? parts[2] : parts[parts.length - 1];
    let fallbackTitle = 'Трек Apple Music';
    if (slugPart && !/^\d+$/.test(slugPart)) {
      try {
        const decoded = decodeURIComponent(slugPart).replace(/-/g, ' ').trim().slice(0, 140);
        if (decoded) fallbackTitle = decoded.charAt(0).toUpperCase() + decoded.slice(1);
      } catch {
        // keep default
      }
    }

    const title = itunesMeta?.title ?? fallbackTitle;
    const artist = itunesMeta?.artist ?? 'Apple Music';
    let thumbnailUrl = itunesMeta?.thumbnailUrl ?? null;
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];
    let durationText: string | null = null;

    if (title !== 'Трек Apple Music') {
      const ytMatch = await findFullLengthYouTubeMatch(
        artist !== 'Apple Music' ? `${artist} ${title}` : title
      );
      if (ytMatch) {
        videoId = ytMatch.videoId;
        fallbackVideoIds = ytMatch.fallbackVideoIds;
        durationText = ytMatch.durationText;
        if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
      }
    }

    return {
      url: normalizedUrl,
      provider: 'apple',
      providerLabel: 'Apple Music',
      title,
      artist,
      durationText,
      thumbnailUrl,
      // Never use Apple Music's 30-second preview embed; always play full track
      embedUrl: null,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId),
    };
  }

  // 12. Vimeo
  if (VIMEO_HOSTS.has(host)) {
    const idMatch = parsed.pathname.match(/\/(\d{5,15})/);
    if (idMatch) {
      const vimeoId = idMatch[1];
      const canonical = `https://vimeo.com/${vimeoId}`;
      const oembed = await fetchJsonWithTimeout(
        `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(canonical)}`
      );
      return {
        url: canonical,
        provider: 'vimeo',
        providerLabel: 'Vimeo',
        title: sanitizeText(oembed?.title, `Vimeo #${vimeoId}`, 160),
        artist: sanitizeText(oembed?.author_name, 'Vimeo', 100),
        durationText: null,
        thumbnailUrl: safeHttpsUrl(oembed?.thumbnail_url),
        embedUrl: `https://player.vimeo.com/video/${vimeoId}?autoplay=1`,
        videoId: null,
        fallbackVideoIds: [],
        audioUrl: null,
        autoAdvanceSupported: false,
      };
    }
  }

  // 13. Direct Audio Files (.mp3, .wav, .ogg, .m4a, .flac)
  if (AUDIO_EXTENSIONS.test(parsed.pathname)) {
    return {
      url: normalizedUrl,
      provider: 'audio',
      providerLabel: 'Аудиофайл',
      title: readableTitleFromPath(parsed, 'Прямая аудиоссылка'),
      artist: host.replace(/^www\./, ''),
      durationText: null,
      thumbnailUrl: null,
      embedUrl: null,
      videoId: null,
      fallbackVideoIds: [],
      audioUrl: normalizedUrl,
      autoAdvanceSupported: true,
    };
  }

  // 14. Generic music link -> try matching full-length song from URL slug
  const provider: TrackProvider = 'link';
  const cleanHost = host.replace(/^www\./, '');
  const guessedTitle = readableTitleFromPath(parsed, '');
  const ytMatch = guessedTitle ? await findFullLengthYouTubeMatch(guessedTitle) : null;

  return {
    url: normalizedUrl,
    provider,
    providerLabel: cleanHost,
    title: ytMatch?.title ?? (guessedTitle || `Трек с ${cleanHost}`),
    artist: ytMatch?.artist ?? cleanHost,
    durationText: ytMatch?.durationText ?? null,
    thumbnailUrl: ytMatch?.thumbnailUrl ?? null,
    embedUrl: null,
    videoId: ytMatch?.videoId ?? null,
    fallbackVideoIds: ytMatch?.fallbackVideoIds ?? [],
    audioUrl: null,
    autoAdvanceSupported: Boolean(ytMatch?.videoId),
  };
}
