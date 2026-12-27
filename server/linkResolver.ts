import type {
  ResolvedTrackMeta,
  SearchSourceFilter,
  TrackProvider,
} from '../src/shared/types.ts';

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

const MUSIC_SHORTLINK_HOSTS = new Set([
  'on.soundcloud.com',
  'snd.sc',
  'spotify.link',
  'spoti.fi',
  'ya.cc',
  'clck.ru',
  'vk.cc',
  'apple.co',
  'zvuk.cc',
  'music.ya.ru',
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
const DEEZER_HOSTS = new Set(['deezer.com', 'www.deezer.com', 'deezer.page.link']);
const AUDIUS_HOSTS = new Set(['audius.co', 'www.audius.co', 'discoveryprovider.audius.co']);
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

/**
 * Extracts a clean external music URL even if the user pasted mobile share text like:
 * "Listen to Midnight City by M83 on #SoundCloud https://on.soundcloud.com/abc123"
 */
export function validateExternalMusicUrl(rawInput: string): URL | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 1500) return null;

  let candidate = trimmed;

  // If pasted text contains commentary + URL (mobile Share button), pull out the first http(s) URL
  const embeddedUrlMatch = trimmed.match(/https?:\/\/[^\s<>"')\]}]+/i);
  if (embeddedUrlMatch) {
    candidate = embeddedUrlMatch[0].replace(/[.,;!?]+$/, '');
  } else if (!/^https?:\/\//i.test(candidate)) {
    const domainMatch = trimmed.match(/\b([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+\/[^\s<>"')\]}]*)/);
    if (domainMatch) {
      candidate = `https://${domainMatch[1].replace(/[.,;!?]+$/, '')}`;
    } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/|$)/.test(candidate)) {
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

/**
 * Parses optional artist/title embedded in mobile share text (e.g. SoundCloud "Listen to X by Y on #SoundCloud")
 */
function extractShareTextHint(rawInput: string): { title: string; artist: string | null } | null {
  const withoutUrl = rawInput.replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim();
  if (withoutUrl.length < 3) return null;

  const scEn = withoutUrl.match(/^Listen to\s+(.+?)\s+by\s+(.+?)(?:\s+on\s+#?SoundCloud.*)?$/i);
  if (scEn) {
    return {
      title: sanitizeText(scEn[1], '', 160),
      artist: sanitizeText(scEn[2], '', 100) || null,
    };
  }
  const scRu = withoutUrl.match(/^Слушай(?:те)?\s+(.+?)\s+(?:от|—|-)\s+(.+?)(?:\s+(?:на|в)\s+#?SoundCloud.*)?$/i);
  if (scRu) {
    return {
      title: sanitizeText(scRu[1], '', 160),
      artist: sanitizeText(scRu[2], '', 100) || null,
    };
  }
  const cleaned = withoutUrl
    .replace(/\s*(?:on|в|на)\s+#?(?:SoundCloud|Spotify|Яндекс Музык[ае]|VK Музык[ае]|Apple Music).*$/i, '')
    .trim();
  if (cleaned.length >= 3 && cleaned.length <= 160) {
    const split = cleanRussianPlatformTitle(cleaned);
    if (split.title) return split;
  }
  return null;
}

/**
 * Safely expands allowlisted music share/short links (on.soundcloud.com, spotify.link, ya.cc, vk.cc, etc.)
 * by manually following up to 5 hops and verifying non-private public hostnames on EVERY hop.
 */
async function expandMusicShortLink(initialUrl: URL): Promise<URL> {
  if (!MUSIC_SHORTLINK_HOSTS.has(initialUrl.hostname.toLowerCase())) {
    return initialUrl;
  }

  let current = initialUrl;
  for (let hop = 0; hop < 5; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.6',
          'User-Agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        },
        signal: controller.signal,
      });

      const status = res.status;
      if (status >= 300 && status < 400) {
        const location = res.headers.get('location');
        if (!location) break;
        const resolved = new URL(location, current.toString());
        if (
          (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') ||
          isPrivateOrLocalHostname(resolved.hostname)
        ) {
          break;
        }
        current = resolved;
        // Stop early once we landed on a real destination music platform!
        if (!MUSIC_SHORTLINK_HOSTS.has(current.hostname.toLowerCase())) {
          return current;
        }
        continue;
      }

      if (status >= 200 && status < 300) {
        const html = (await res.text()).slice(0, 100_000);
        const candidates = [
          html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i)?.[1],
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:url["']/i)?.[1],
          html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1],
          html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i)?.[1],
          html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"';\s]+)/i)?.[1],
          html.match(/https:\/\/(?:www\.|m\.)?soundcloud\.com\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+(?:\/s-[a-zA-Z0-9_-]+)?/i)?.[0],
          html.match(/https:\/\/open\.spotify\.com\/(?:track|album|playlist)\/[a-zA-Z0-9]{10,40}/i)?.[0],
          html.match(/https:\/\/music\.yandex\.(?:ru|com|by|kz)\/album\/\d+\/track\/\d+/i)?.[0],
        ];
        for (const rawTarget of candidates) {
          if (!rawTarget) continue;
          try {
            const target = new URL(rawTarget.replace(/&amp;/g, '&'), current.toString());
            if (
              (target.protocol === 'http:' || target.protocol === 'https:') &&
              !isPrivateOrLocalHostname(target.hostname) &&
              !MUSIC_SHORTLINK_HOSTS.has(target.hostname.toLowerCase())
            ) {
              return target;
            }
          } catch {
            // ignore invalid candidate
          }
        }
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
  sourceLabel: 'YouTube Music' | 'YouTube';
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
        const rawArtist = sanitizeText(v?.ownerText?.runs?.[0]?.text, 'YouTube', 100);
        const isTopicChannel = /\s*-\s*Topic$/i.test(rawArtist);
        const artist = isTopicChannel
          ? rawArtist.replace(/\s*-\s*Topic$/i, '').trim() || rawArtist
          : rawArtist;
        const sourceLabel: 'YouTube Music' | 'YouTube' = isTopicChannel
          ? 'YouTube Music'
          : 'YouTube';
        const rawThumb =
          v?.thumbnail?.thumbnails?.[v.thumbnail.thumbnails.length - 1]?.url ??
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        const thumbnailUrl =
          safeHttpsUrl(rawThumb) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        hits.push({
          videoId,
          title,
          artist,
          sourceLabel,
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
function normalizeForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\[[^\]]*\]|\([^)]*(?:official|video|audio|lyrics|clip|клип|премьера|hd|4k|hq|feat\.?|ft\.?|prod\.?)[^)]*\)/gi, ' ')
    .replace(/[^a-z0-9а-я]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMatchTokens(raw: string): string[] {
  const stopWords = new Set(['official', 'audio', 'video', 'music', 'lyrics', 'feat', 'ft', 'prod', 'hd', '4k', 'hq', 'the', 'and', 'with']);
  return normalizeForMatch(raw)
    .split(' ')
    .filter((t) => t.length >= 2 && !stopWords.has(t));
}

function scoreYouTubeMatch(
  cand: { title: string; artist: string },
  expectedTitle?: string,
  expectedArtist?: string
): number {
  const hay = normalizeForMatch(`${cand.title} ${cand.artist}`);
  const titleNorm = expectedTitle ? normalizeForMatch(expectedTitle) : '';
  const artistNorm = expectedArtist ? normalizeForMatch(expectedArtist) : '';

  let score = 0;

  if (titleNorm) {
    const titleTokens = extractMatchTokens(expectedTitle!);
    if (hay.includes(titleNorm)) {
      score += 80;
    } else if (titleTokens.length > 0) {
      const matched = titleTokens.filter((t) => hay.includes(t)).length;
      const ratio = matched / titleTokens.length;
      if (ratio < 0.5) {
        // Wrong song (e.g. "Скинни" instead of "Карри") -> reject!
        return -1000;
      }
      score += Math.round(ratio * 60);
    }
  }

  if (artistNorm) {
    const artistTokens = extractMatchTokens(expectedArtist!);
    if (hay.includes(artistNorm)) {
      score += 40;
    } else if (artistTokens.length > 0) {
      const matched = artistTokens.filter((t) => hay.includes(t)).length;
      if (matched === 0) {
        score -= 35;
      } else {
        score += Math.round((matched / artistTokens.length) * 30);
      }
    }
  }

  const candTitleLower = cand.title.toLowerCase();
  const expTitleLower = (expectedTitle ?? '').toLowerCase();
  if (/(remix|slowed|reverb|sped up|nightcore|cover|karaoke|караоке|live|концерт|реакция|разбор)/i.test(candTitleLower)) {
    if (!/(remix|slowed|reverb|sped up|nightcore|cover|karaoke|караоке|live)/i.test(expTitleLower)) {
      score -= 25;
    }
  }

  return score;
}

export async function findFullLengthYouTubeMatch(
  query: string,
  expected?: { title?: string; artist?: string }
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

  let candidates = await searchYouTubeFullTracks(`${clean} official audio`, 6);
  if (candidates.length === 0) {
    candidates = await searchYouTubeFullTracks(`${clean} песня`, 6);
  }
  if (candidates.length === 0) {
    candidates = await searchYouTubeFullTracks(clean, 6);
  }
  if (candidates.length === 0) return null;

  let ordered = candidates;
  if (expected?.title || expected?.artist) {
    const scored = candidates
      .map((c) => ({ c, score: scoreYouTubeMatch(c, expected.title, expected.artist) }))
      .filter((x) => x.score > -500)
      .sort((a, b) => b.score - a.score);

    // If first search ("official audio") had no matching song title, retry plain query once
    if (scored.length === 0) {
      const plainCandidates = await searchYouTubeFullTracks(clean, 6);
      const plainScored = plainCandidates
        .map((c) => ({ c, score: scoreYouTubeMatch(c, expected.title, expected.artist) }))
        .filter((x) => x.score > -500)
        .sort((a, b) => b.score - a.score);
      if (plainScored.length === 0) return null;
      ordered = plainScored.map((x) => x.c);
    } else {
      ordered = scored.map((x) => x.c);
    }
  }

  const [primary, ...backups] = ordered;
  return {
    videoId: primary.videoId,
    fallbackVideoIds: backups.map((b) => b.videoId),
    title: primary.title,
    artist: primary.artist,
    durationText: primary.durationText,
    thumbnailUrl: primary.thumbnailUrl,
  };
}

function formatDurationSec(sec: unknown): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return null;
  const totalSec = Math.round(sec);
  const mins = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

async function searchDeezerTracks(query: string, limit = 6): Promise<ResolvedTrackMeta[]> {
  const data = await fetchJsonWithTimeout(
    `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}`
  );
  const items = Array.isArray(data?.data) ? data.data : [];
  const results: ResolvedTrackMeta[] = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = item.id;
    if (typeof id !== 'number' && typeof id !== 'string') continue;
    const idStr = String(id).replace(/[^0-9]/g, '');
    if (!idStr) continue;

    const artistObj =
      item.artist && typeof item.artist === 'object'
        ? (item.artist as Record<string, unknown>)
        : null;
    const albumObj =
      item.album && typeof item.album === 'object'
        ? (item.album as Record<string, unknown>)
        : null;

    const title = sanitizeText(item.title, '', 160);
    const artist = sanitizeText(artistObj?.name, 'Deezer', 100);
    if (!title) continue;

    const rawCover = albumObj?.cover_big ?? albumObj?.cover_medium ?? artistObj?.picture_medium;
    const thumbnailUrl = safeHttpsUrl(rawCover);
    const durationText = formatDurationSec(item.duration);

    results.push({
      url: `https://www.deezer.com/track/${idStr}`,
      provider: 'deezer',
      providerLabel: 'Deezer',
      title,
      artist,
      durationText,
      thumbnailUrl,
      embedUrl: null,
      videoId: null,
      fallbackVideoIds: [],
      audioUrl: null,
      autoAdvanceSupported: true,
    });
  }
  return results;
}

async function searchAppleMusicTracks(query: string, limit = 6): Promise<ResolvedTrackMeta[]> {
  const data = await fetchJsonWithTimeout(
    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}&country=RU`
  );
  const items = Array.isArray(data?.results) ? data.results : [];
  const results: ResolvedTrackMeta[] = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.wrapperType !== 'track') continue;
    const trackUrl = safeHttpsUrl(item.trackViewUrl);
    if (!trackUrl) continue;

    const title = sanitizeText(item.trackName, '', 160);
    const artist = sanitizeText(item.artistName, 'Apple Music', 100);
    if (!title) continue;

    const rawArt =
      typeof item.artworkUrl100 === 'string'
        ? item.artworkUrl100.replace('100x100bb', '400x400bb')
        : null;

    results.push({
      url: trackUrl,
      provider: 'apple',
      providerLabel: 'Apple Music',
      title,
      artist,
      durationText: formatDurationMs(item.trackTimeMillis),
      thumbnailUrl: safeHttpsUrl(rawArt),
      embedUrl: null,
      videoId: null,
      fallbackVideoIds: [],
      audioUrl: null,
      autoAdvanceSupported: true,
    });
  }
  return results;
}

async function searchAudiusTracks(query: string, limit = 6): Promise<ResolvedTrackMeta[]> {
  const data = await fetchJsonWithTimeout(
    `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}`
  );
  const items = Array.isArray(data?.data) ? data.data : [];
  const results: ResolvedTrackMeta[] = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const trackId = typeof item.id === 'string' ? item.id.trim() : '';
    if (!trackId || !/^[a-zA-Z0-9_-]{3,32}$/.test(trackId)) continue;
    const duration = typeof item.duration === 'number' ? item.duration : 0;
    if (duration < 45 || duration > 1200) continue;

    const userObj =
      item.user && typeof item.user === 'object' ? (item.user as Record<string, unknown>) : null;
    const artObj =
      item.artwork && typeof item.artwork === 'object'
        ? (item.artwork as Record<string, unknown>)
        : null;

    const title = sanitizeText(item.title, '', 160);
    const artist = sanitizeText(userObj?.name, 'Audius', 100);
    if (!title) continue;

    const thumbnailUrl = safeHttpsUrl(artObj?.['480x480'] ?? artObj?.['150x150']);
    const streamUrl = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream`;

    results.push({
      url: `https://audius.co/track/${encodeURIComponent(trackId)}`,
      provider: 'audius',
      providerLabel: 'Audius',
      title,
      artist,
      durationText: formatDurationSec(duration),
      thumbnailUrl,
      embedUrl: null,
      videoId: null,
      fallbackVideoIds: [],
      audioUrl: streamUrl,
      autoAdvanceSupported: true,
    });
  }
  return results;
}

/**
 * Multi-platform full-length song search API used by both Host and Guest "Поиск по названию".
 * Queries YouTube / YouTube Music, Deezer, Apple Music, and Audius in parallel (or a chosen source).
 */
export async function searchPlayableTracks(
  query: string,
  source: SearchSourceFilter = 'all'
): Promise<ResolvedTrackMeta[]> {
  const clean = query.trim().slice(0, 120);
  if (clean.length < 2) return [];

  const fetchYouTube = async (limit: number): Promise<ResolvedTrackMeta[]> => {
    const ytHits = await searchYouTubeFullTracks(clean, limit);
    if (ytHits.length < 2) {
      const musicHits = await searchYouTubeFullTracks(`${clean} песня`, limit);
      const seen = new Set(ytHits.map((h) => h.videoId));
      for (const h of musicHits) {
        if (!seen.has(h.videoId)) {
          seen.add(h.videoId);
          ytHits.push(h);
        }
      }
    }
    return ytHits.slice(0, limit).map((hit, idx) => {
      const backups = ytHits
        .filter((other, oIdx) => oIdx !== idx && other.videoId !== hit.videoId)
        .slice(0, 3)
        .map((o) => o.videoId);

      return {
        url: `https://www.youtube.com/watch?v=${hit.videoId}`,
        provider: 'youtube',
        providerLabel: hit.sourceLabel,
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
  };

  if (source === 'youtube') return fetchYouTube(8);
  if (source === 'deezer') return searchDeezerTracks(clean, 8);
  if (source === 'apple') return searchAppleMusicTracks(clean, 8);
  if (source === 'audius') return searchAudiusTracks(clean, 8);

  // source === 'all': query all 4 platforms concurrently and interleave cleanly!
  const [ytRes, deezerRes, appleRes, audiusRes] = await Promise.allSettled([
    fetchYouTube(5),
    searchDeezerTracks(clean, 4),
    searchAppleMusicTracks(clean, 4),
    searchAudiusTracks(clean, 3),
  ]);

  const buckets: ResolvedTrackMeta[][] = [
    ytRes.status === 'fulfilled' ? ytRes.value : [],
    deezerRes.status === 'fulfilled' ? deezerRes.value : [],
    appleRes.status === 'fulfilled' ? appleRes.value : [],
    audiusRes.status === 'fulfilled' ? audiusRes.value : [],
  ];

  const merged: ResolvedTrackMeta[] = [];
  const seenUrls = new Set<string>();
  const maxDepth = Math.max(...buckets.map((b) => b.length), 0);

  for (let i = 0; i < maxDepth; i++) {
    for (const bucket of buckets) {
      const item = bucket[i];
      if (!item || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      merged.push(item);
      if (merged.length >= 12) return merged;
    }
  }

  return merged;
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

/**
 * Detects opaque random shortlink/ID slugs (e.g. "xY7zK9pQ2", "7f3a91c8", "s-AbC12")
 * so we NEVER feed random hashes into YouTube search and return an unrelated track!
 */
function isOpaqueSlug(value: string): boolean {
  const s = value.trim();
  if (!s || s.length < 3) return true;
  if (/^\d+$/.test(s)) return true;
  if (/^[0-9a-f]{8,}$/i.test(s)) return true;
  if (s.includes(' ')) return false;
  // Single token with both digits and letters (like shortlink codes "abC83kLp") or mixed internal uppercase ("xYzAbCdE")
  const hasDigit = /\d/.test(s);
  const hasLetter = /[a-zA-Z]/.test(s);
  const hasCyrillic = /[а-яА-ЯёЁ]/.test(s);
  if (!hasCyrillic && hasLetter && hasDigit) return true;
  if (!hasCyrillic && /[a-z][A-Z]/.test(s) && /[A-Z][a-z]/.test(s)) return true;
  return false;
}

function readableTitleFromPath(url: URL, fallback: string): string {
  const parts = url.pathname.split('/').filter(Boolean);
  // Skip SoundCloud secret share token suffix (/s-XXXXX) when reading track slug
  let last = parts[parts.length - 1];
  if (last && /^s-[a-zA-Z0-9_-]{4,}$/.test(last) && parts.length >= 2) {
    last = parts[parts.length - 2];
  }
  if (!last) return fallback;
  try {
    const decoded = decodeURIComponent(last)
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[-_+]+/g, ' ')
      .trim();
    if (decoded.length >= 2 && !isOpaqueSlug(decoded)) {
      return decoded.slice(0, 140);
    }
  } catch {
    // ignore malformed URI sequences
  }
  return fallback;
}

function cleanSoundCloudTitle(rawTitle: string): { title: string; artist: string | null } {
  const stripped = rawTitle
    .replace(/^Stream\s+/i, '')
    .replace(/\s*\|\s*Listen online for free on SoundCloud.*$/i, '')
    .replace(/\s+on SoundCloud.*$/i, '')
    .trim();

  const byMatch = stripped.match(/^(.+?)\s+by\s+(.+)$/i);
  if (byMatch) {
    return {
      title: byMatch[1].trim().slice(0, 160),
      artist: byMatch[2].trim().slice(0, 100),
    };
  }
  return cleanRussianPlatformTitle(stripped);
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
  const initialParsed = validateExternalMusicUrl(rawUrl);
  if (!initialParsed) {
    throw new Error('Укажите корректную ссылку на трек (http или https).');
  }

  const shareTextHint = extractShareTextHint(rawUrl);
  const parsed = await expandMusicShortLink(initialParsed);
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

  // 9. SoundCloud (including expanded on.soundcloud.com & snd.sc share links!)
  if (SOUNDCLOUD_HOSTS.has(host) || host === 'on.soundcloud.com' || host === 'snd.sc') {
    const isUnexpandedShortlink = host === 'on.soundcloud.com' || host === 'snd.sc';
    const canonicalScUrl = isUnexpandedShortlink
      ? normalizedUrl
      : `https://soundcloud.com${parsed.pathname.replace(/\/+$/, '')}`;

    const oembed = await fetchJsonWithTimeout(
      `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(canonicalScUrl)}`
    );

    let title = sanitizeText(oembed?.title, '', 160);
    let artist = sanitizeText(oembed?.author_name, '', 100);
    let thumbnailUrl = safeHttpsUrl(oembed?.thumbnail_url);

    // Fallback to page og:title / og:image when oEmbed fails on mobile/secret links
    if (!title && !isUnexpandedShortlink) {
      const pageMeta = await fetchAllowlistedPageMeta(canonicalScUrl);
      if (pageMeta.title) {
        const cleaned = cleanSoundCloudTitle(pageMeta.title);
        if (cleaned.title && !/^soundcloud$/i.test(cleaned.title)) {
          title = cleaned.title;
        }
        if (cleaned.artist && !artist) {
          artist = cleaned.artist;
        }
      }
      if (!thumbnailUrl && pageMeta.image) {
        thumbnailUrl = pageMeta.image;
      }
    }

    // If shortlink couldn't be expanded by server, use embedded mobile Share text hint if present
    if (!title && shareTextHint?.title) {
      title = shareTextHint.title;
      if (!artist && shareTextHint.artist) artist = shareTextHint.artist;
    }

    // Clean "Track by Artist" inside SoundCloud oEmbed titles (SoundCloud oEmbed often appends " by Author")
    if (title && artist) {
      const suffix = ` by ${artist}`;
      if (title.toLowerCase().endsWith(suffix.toLowerCase())) {
        title = title.slice(0, -suffix.length).trim();
      }
    }

    // Extract readable slug from canonical /artist/track path as last resort (never from random shortlink hash)
    if (!title && !isUnexpandedShortlink) {
      const pathParts = parsed.pathname.split('/').filter(Boolean);
      const trackSlug = readableTitleFromPath(parsed, '');
      if (trackSlug) title = trackSlug;
      if (!artist && pathParts[0] && !isOpaqueSlug(pathParts[0])) {
        artist = decodeURIComponent(pathParts[0]).replace(/[-_]+/g, ' ').trim().slice(0, 100);
      }
    }

    const finalTitle = title || 'Трек SoundCloud';
    const finalArtist = artist || 'SoundCloud';

    // Match full-length playable stream whenever we have a real track title (avoids 30s SoundCloud Go+ previews
    // and enables full dual-deck crossfade + accurate duration across all links, while keeping embedUrl for widget mode!)
    let videoId: string | null = null;
    let fallbackVideoIds: string[] = [];
    let durationText: string | null = null;
    if (title && title.length >= 2 && !/^трек soundcloud$/i.test(title)) {
      const ytMatch = await findFullLengthYouTubeMatch(
        artist && artist !== 'SoundCloud' ? `${artist} ${title}` : title
      );
      if (ytMatch) {
        videoId = ytMatch.videoId;
        fallbackVideoIds = ytMatch.fallbackVideoIds;
        durationText = ytMatch.durationText;
        if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
      }
    }

    const embedUrl = !isUnexpandedShortlink
      ? `https://w.soundcloud.com/player/?url=${encodeURIComponent(
          canonicalScUrl
        )}&color=%232dd4bf&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false`
      : null;

    return {
      url: canonicalScUrl,
      provider: 'soundcloud',
      providerLabel: 'SoundCloud',
      title: finalTitle,
      artist: finalArtist,
      durationText,
      thumbnailUrl,
      embedUrl,
      videoId,
      fallbackVideoIds,
      audioUrl: null,
      autoAdvanceSupported: Boolean(videoId || embedUrl),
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

  // 11b. Deezer — official track metadata + FULL-LENGTH playback match
  if (DEEZER_HOSTS.has(host)) {
    const trackMatch = parsed.pathname.match(/\/track\/(\d{4,16})/);
    const deezerId = trackMatch?.[1] ?? null;
    if (deezerId) {
      const dz = await fetchJsonWithTimeout(`https://api.deezer.com/track/${deezerId}`);
      const artistObj =
        dz?.artist && typeof dz.artist === 'object' ? (dz.artist as Record<string, unknown>) : null;
      const albumObj =
        dz?.album && typeof dz.album === 'object' ? (dz.album as Record<string, unknown>) : null;

      const title = sanitizeText(dz?.title, `Deezer #${deezerId}`, 160);
      const artist = sanitizeText(artistObj?.name, 'Deezer', 100);
      let thumbnailUrl = safeHttpsUrl(albumObj?.cover_big ?? albumObj?.cover_medium);
      let durationText = formatDurationSec(dz?.duration);
      let videoId: string | null = null;
      let fallbackVideoIds: string[] = [];

      if (title && !title.startsWith('Deezer #')) {
        const ytMatch = await findFullLengthYouTubeMatch(
          artist !== 'Deezer' ? `${artist} ${title}` : title
        );
        if (ytMatch) {
          videoId = ytMatch.videoId;
          fallbackVideoIds = ytMatch.fallbackVideoIds;
          if (!thumbnailUrl) thumbnailUrl = ytMatch.thumbnailUrl;
          if (!durationText) durationText = ytMatch.durationText;
        }
      }

      return {
        url: `https://www.deezer.com/track/${deezerId}`,
        provider: 'deezer',
        providerLabel: 'Deezer',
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
  }

  // 11c. Audius — full-length direct native MP3 stream (zero YouTube needed!)
  if (AUDIUS_HOSTS.has(host)) {
    const idMatch =
      parsed.pathname.match(/^\/(?:v1\/tracks|track)\/([a-zA-Z0-9_-]{3,32})/) ?? null;
    const audiusId = idMatch?.[1] ?? null;
    if (audiusId) {
      const res = await fetchJsonWithTimeout(
        `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(audiusId)}`
      );
      const item =
        res?.data && typeof res.data === 'object' ? (res.data as Record<string, unknown>) : null;
      const userObj =
        item?.user && typeof item.user === 'object'
          ? (item.user as Record<string, unknown>)
          : null;
      const artObj =
        item?.artwork && typeof item.artwork === 'object'
          ? (item.artwork as Record<string, unknown>)
          : null;

      return {
        url: `https://audius.co/track/${encodeURIComponent(audiusId)}`,
        provider: 'audius',
        providerLabel: 'Audius',
        title: sanitizeText(item?.title, `Audius #${audiusId}`, 160),
        artist: sanitizeText(userObj?.name, 'Audius', 100),
        durationText: formatDurationSec(item?.duration),
        thumbnailUrl: safeHttpsUrl(artObj?.['480x480'] ?? artObj?.['150x150']),
        embedUrl: null,
        videoId: null,
        fallbackVideoIds: [],
        audioUrl: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(audiusId)}/stream`,
        autoAdvanceSupported: true,
      };
    }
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

  // 14. Generic music link -> NEVER search YouTube using opaque shortlink hashes or random IDs!
  const provider: TrackProvider = 'link';
  const cleanHost = host.replace(/^www\./, '');
  const guessedTitle = shareTextHint?.title || readableTitleFromPath(parsed, '');
  const guessedArtist = shareTextHint?.artist || null;

  // Only attempt YouTube matching if we have a genuinely human-readable title (never an opaque hash!)
  const hasRealReadableTitle = Boolean(
    guessedTitle &&
      guessedTitle.length >= 4 &&
      !isOpaqueSlug(guessedTitle) &&
      !MUSIC_SHORTLINK_HOSTS.has(host)
  );
  const ytMatch = hasRealReadableTitle
    ? await findFullLengthYouTubeMatch(guessedArtist ? `${guessedArtist} ${guessedTitle}` : guessedTitle)
    : null;

  return {
    url: normalizedUrl,
    provider,
    providerLabel: cleanHost,
    title: ytMatch?.title ?? (guessedTitle || `Трек с ${cleanHost}`),
    artist: ytMatch?.artist ?? (guessedArtist || cleanHost),
    durationText: ytMatch?.durationText ?? null,
    thumbnailUrl: ytMatch?.thumbnailUrl ?? null,
    embedUrl: null,
    videoId: ytMatch?.videoId ?? null,
    fallbackVideoIds: ytMatch?.fallbackVideoIds ?? [],
    audioUrl: null,
    autoAdvanceSupported: Boolean(ytMatch?.videoId),
  };
}
