import type { ResolvedTrackMeta, TrackProvider } from '../src/shared/types.ts';

const OEMBED_TIMEOUT_MS = 3500;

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
]);

const APPLE_HOSTS = new Set(['music.apple.com']);
const VK_HOSTS = new Set(['vk.com', 'm.vk.com', 'vk.ru', 'm.vk.ru']);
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

  // IPv4 private / loopback / link-local ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 private / link-local prefixes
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
    // Allow users pasting "youtu.be/..." or "open.spotify.com/..."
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

function safeHttpsImageUrl(candidate: unknown): string | null {
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.length > 1000) {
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
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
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

async function fetchAllowlistedOEmbed(endpointBase: string, targetUrl: string): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OEMBED_TIMEOUT_MS);
  try {
    const apiUrl = `${endpointBase}?format=json&url=${encodeURIComponent(targetUrl)}`;
    const response = await fetch(apiUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'EfirMusicHost/1.0',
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

export async function resolveTrackMetadata(rawUrl: string): Promise<ResolvedTrackMeta> {
  const parsed = validateExternalMusicUrl(rawUrl);
  if (!parsed) {
    throw new Error('Укажите корректную ссылку на трек (http или https).');
  }

  const host = parsed.hostname.toLowerCase();
  const normalizedUrl = parsed.toString();

  // 1. YouTube & YouTube Music
  if (YOUTUBE_HOSTS.has(host)) {
    const videoId = extractYouTubeId(parsed);
    const isYtMusic = host === 'music.youtube.com';
    const providerLabel = isYtMusic ? 'YouTube Music' : 'YouTube';

    if (videoId) {
      const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const oembed = await fetchAllowlistedOEmbed('https://www.youtube.com/oembed', canonicalWatchUrl);
      const title = sanitizeText(oembed?.title, `Видео YouTube (${videoId})`, 160);
      const artist = sanitizeText(oembed?.author_name, providerLabel, 100);
      const thumbnailUrl =
        safeHttpsImageUrl(oembed?.thumbnail_url) ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      return {
        url: canonicalWatchUrl,
        provider: 'youtube',
        providerLabel,
        title,
        artist,
        thumbnailUrl,
        embedUrl: `https://www.youtube.com/embed/${videoId}?autoplay=1&enablejsapi=1`,
        videoId,
        audioUrl: null,
        autoAdvanceSupported: true,
      };
    }
  }

  // 2. SoundCloud
  if (SOUNDCLOUD_HOSTS.has(host)) {
    const cleanUrl = `${parsed.origin}${parsed.pathname}`;
    const oembed = await fetchAllowlistedOEmbed('https://soundcloud.com/oembed', cleanUrl);
    const title = sanitizeText(oembed?.title, readableTitleFromPath(parsed, 'Трек SoundCloud'), 160);
    const artist = sanitizeText(oembed?.author_name, 'SoundCloud', 100);
    const thumbnailUrl = safeHttpsImageUrl(oembed?.thumbnail_url);
    const embedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(
      cleanUrl
    )}&color=%23f59e0b&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false`;

    return {
      url: cleanUrl,
      provider: 'soundcloud',
      providerLabel: 'SoundCloud',
      title,
      artist,
      thumbnailUrl,
      embedUrl,
      videoId: null,
      audioUrl: null,
      autoAdvanceSupported: true,
    };
  }

  // 3. Spotify
  if (SPOTIFY_HOSTS.has(host)) {
    const parts = parsed.pathname.split('/').filter(Boolean);
    // Support optional locale prefix like /intl-ru/track/...
    const startIdx = parts[0]?.startsWith('intl-') ? 1 : 0;
    const kind = parts[startIdx];
    const spotifyId = parts[startIdx + 1];
    const validKind = kind === 'track' || kind === 'album' || kind === 'playlist' || kind === 'episode';

    if (validKind && spotifyId && /^[a-zA-Z0-9]{10,40}$/.test(spotifyId)) {
      const canonicalSpotifyUrl = `https://open.spotify.com/${kind}/${spotifyId}`;
      const oembed = await fetchAllowlistedOEmbed('https://open.spotify.com/oembed', canonicalSpotifyUrl);
      const title = sanitizeText(oembed?.title, `Spotify ${kind}`, 160);
      const artist = sanitizeText(oembed?.author_name, 'Spotify', 100);
      const thumbnailUrl = safeHttpsImageUrl(oembed?.thumbnail_url);

      return {
        url: canonicalSpotifyUrl,
        provider: 'spotify',
        providerLabel: 'Spotify',
        title,
        artist,
        thumbnailUrl,
        embedUrl: `https://open.spotify.com/embed/${kind}/${spotifyId}?utm_source=generator&theme=0`,
        videoId: null,
        audioUrl: null,
        autoAdvanceSupported: false,
      };
    }
  }

  // 4. Yandex Music
  if (YANDEX_HOSTS.has(host)) {
    const albumTrackMatch = parsed.pathname.match(/\/album\/(\d+)\/track\/(\d+)/);
    const trackOnlyMatch = parsed.pathname.match(/\/track\/(\d+)/);
    let embedUrl: string | null = null;
    let fallbackTitle = 'Трек Яндекс Музыки';

    if (albumTrackMatch) {
      const albumId = albumTrackMatch[1];
      const trackId = albumTrackMatch[2];
      embedUrl = `https://music.yandex.ru/iframe/track/${trackId}/${albumId}`;
      fallbackTitle = `Яндекс Музыка · трек #${trackId}`;
    } else if (trackOnlyMatch) {
      const trackId = trackOnlyMatch[1];
      embedUrl = `https://music.yandex.ru/iframe/track/${trackId}`;
      fallbackTitle = `Яндекс Музыка · трек #${trackId}`;
    }

    return {
      url: normalizedUrl,
      provider: 'yandex',
      providerLabel: 'Яндекс Музыка',
      title: fallbackTitle,
      artist: 'Яндекс Музыка',
      thumbnailUrl: null,
      embedUrl,
      videoId: null,
      audioUrl: null,
      autoAdvanceSupported: false,
    };
  }

  // 5. Apple Music
  if (APPLE_HOSTS.has(host)) {
    const embedUrl = `https://embed.music.apple.com${parsed.pathname}${parsed.search}`;
    const parts = parsed.pathname.split('/').filter(Boolean);
    // Pattern: /{country}/album/{slug}/{id}
    const slugPart = parts.length >= 3 ? parts[2] : parts[parts.length - 1];
    let title = 'Трек Apple Music';
    if (slugPart && !/^\d+$/.test(slugPart)) {
      try {
        title = decodeURIComponent(slugPart).replace(/-/g, ' ').trim().slice(0, 140) || title;
        title = title.charAt(0).toUpperCase() + title.slice(1);
      } catch {
        // keep default
      }
    }

    return {
      url: normalizedUrl,
      provider: 'apple',
      providerLabel: 'Apple Music',
      title,
      artist: 'Apple Music',
      thumbnailUrl: null,
      embedUrl,
      videoId: null,
      audioUrl: null,
      autoAdvanceSupported: false,
    };
  }

  // 6. Vimeo
  if (VIMEO_HOSTS.has(host)) {
    const idMatch = parsed.pathname.match(/\/(\d{5,15})/);
    if (idMatch) {
      const vimeoId = idMatch[1];
      const canonical = `https://vimeo.com/${vimeoId}`;
      const oembed = await fetchAllowlistedOEmbed('https://vimeo.com/api/oembed.json', canonical);
      return {
        url: canonical,
        provider: 'vimeo',
        providerLabel: 'Vimeo',
        title: sanitizeText(oembed?.title, `Vimeo #${vimeoId}`, 160),
        artist: sanitizeText(oembed?.author_name, 'Vimeo', 100),
        thumbnailUrl: safeHttpsImageUrl(oembed?.thumbnail_url),
        embedUrl: `https://player.vimeo.com/video/${vimeoId}?autoplay=1`,
        videoId: null,
        audioUrl: null,
        autoAdvanceSupported: false,
      };
    }
  }

  // 7. Direct Audio Files (.mp3, .wav, .ogg, .m4a, etc.)
  if (AUDIO_EXTENSIONS.test(parsed.pathname)) {
    return {
      url: normalizedUrl,
      provider: 'audio',
      providerLabel: 'Аудиофайл',
      title: readableTitleFromPath(parsed, 'Прямая аудиоссылка'),
      artist: host.replace(/^www\./, ''),
      thumbnailUrl: null,
      embedUrl: null,
      videoId: null,
      audioUrl: normalizedUrl,
      autoAdvanceSupported: true,
    };
  }

  // 8. VK Music
  if (VK_HOSTS.has(host)) {
    return {
      url: normalizedUrl,
      provider: 'vk',
      providerLabel: 'VK Музыка',
      title: readableTitleFromPath(parsed, 'Трек из VK Музыки'),
      artist: 'VK Музыка',
      thumbnailUrl: null,
      embedUrl: null,
      videoId: null,
      audioUrl: null,
      autoAdvanceSupported: false,
    };
  }

  // 9. Generic external music service link
  const provider: TrackProvider = 'link';
  const cleanHost = host.replace(/^www\./, '');
  return {
    url: normalizedUrl,
    provider,
    providerLabel: cleanHost,
    title: readableTitleFromPath(parsed, `Трек с ${cleanHost}`),
    artist: cleanHost,
    thumbnailUrl: null,
    embedUrl: null,
    videoId: null,
    audioUrl: null,
    autoAdvanceSupported: false,
  };
}
