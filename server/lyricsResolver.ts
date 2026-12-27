import type { LyricLine, TrackLyricsResponse } from '../src/shared/types.ts';

interface LrcLibRecord {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const LYRICS_CACHE = new Map<string, { expiresAt: number; data: TrackLyricsResponse }>();
const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 160;

const LRC_TIME_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

function cleanMusicNoise(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:[^)]*(?:official|video|audio|lyrics|lyric|clip|клип|премьера|hd|4k|hq|live|remaster|remix|cover|караоке|текст|feat\.?|ft\.?|prod\.?)[^)]*)\)/gi,
      ' '
    )
    .replace(/\b(?:official\s+(?:music\s+)?(?:video|audio|visualizer)|премьера\s+трека|официальный\s+клип|клип|lyrics?|hd|4k|hq)\b/gi, ' ')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/[|•·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistTitle(rawTitle: string, rawArtist: string): { artist: string; title: string } {
  const cleanedTitle = cleanMusicNoise(rawTitle);
  const cleanedArtist = cleanMusicNoise(rawArtist);

  // Check if title itself contains "Artist - Song" (common on YouTube)
  const dashMatch = cleanedTitle.match(/^(.{2,60}?)\s+[—–-]\s+(.{2,100})$/);
  if (dashMatch) {
    return {
      artist: dashMatch[1].trim(),
      title: dashMatch[2].trim(),
    };
  }

  const genericArtists = new Set([
    'youtube',
    'youtube music',
    'soundcloud',
    'яндекс музыка',
    'vk музыка',
    'звyк',
    'звук',
    'мтс музыка',
    'spotify',
    'apple music',
    'rutube',
    'поиск',
    'аудиофайл',
  ]);

  const usefulArtist =
    cleanedArtist && !genericArtists.has(cleanedArtist.toLowerCase()) ? cleanedArtist : '';

  return {
    artist: usefulArtist,
    title: cleanedTitle,
  };
}

export function parseLrc(syncedLyrics: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const rawLines = syncedLyrics.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    LRC_TIME_RE.lastIndex = 0;

    while ((match = LRC_TIME_RE.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac =
        fracRaw.length === 1
          ? Number(fracRaw) / 10
          : fracRaw.length === 2
            ? Number(fracRaw) / 100
            : Number(fracRaw.slice(0, 3)) / 1000;
      if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(frac)) {
        timestamps.push(mins * 60 + secs + frac);
      }
    }

    if (timestamps.length === 0) continue;
    const text = rawLine.replace(LRC_TIME_RE, '').trim();
    if (!text) continue;

    for (const time of timestamps) {
      lines.push({ time: Math.round(time * 100) / 100, text });
    }
  }

  lines.sort((a, b) => a.time - b.time);
  return lines;
}

function parsePlainLyrics(plainLyrics: string): string[] {
  return plainLyrics
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));
}

async function queryLrcLib(params: Record<string, string>): Promise<LrcLibRecord[]> {
  // Strictly allowlisted hardcoded LRCLIB API endpoint (no user-supplied URLs)
  const url = new URL('https://lrclib.net/api/search');
  for (const [k, v] of Object.entries(params)) {
    if (v.trim()) url.searchParams.set(k, v.trim());
  }

  const res = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'EfirMusicPlayer/1.0 (karaoke-sync)',
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!res.ok) return [];
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? (data as LrcLibRecord[]) : [];
}

function normalizeLyricsMatch(raw: string): string {
  return cleanMusicNoise(raw)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-z0-9а-я]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lyricsTokens(raw: string): string[] {
  return normalizeLyricsMatch(raw)
    .split(' ')
    .filter((t) => t.length >= 2);
}

function scoreCandidate(
  item: LrcLibRecord,
  targetTitle: string,
  targetArtist: string,
  targetDurationSec?: number
): number {
  let score = 0;

  if (item.syncedLyrics && item.syncedLyrics.trim().length > 20) {
    score += 100;
  } else if (item.plainLyrics && item.plainLyrics.trim().length > 20) {
    score += 35;
  } else if (item.instrumental) {
    score += 10;
  } else {
    return -1000;
  }

  const candTitle = normalizeLyricsMatch(item.trackName ?? '');
  const candArtist = normalizeLyricsMatch(item.artistName ?? '');
  const tTitle = normalizeLyricsMatch(targetTitle);
  const tArtist = normalizeLyricsMatch(targetArtist);

  // Strict title verification: prevent unrelated songs from ever matching
  if (tTitle) {
    const tTokens = lyricsTokens(targetTitle);
    const titleDirect =
      candTitle === tTitle ||
      candTitle.includes(tTitle) ||
      (candTitle.length >= 3 && tTitle.includes(candTitle));
    if (titleDirect) {
      score += candTitle === tTitle ? 55 : 35;
    } else if (tTokens.length > 0) {
      const matched = tTokens.filter((tok) => candTitle.includes(tok)).length;
      const ratio = matched / tTokens.length;
      if (ratio < 0.6) {
        return -1000;
      }
      score += Math.round(ratio * 35);
    } else {
      return -1000;
    }
  }

  // Strict artist verification when artist is known
  if (tArtist) {
    const aTokens = lyricsTokens(targetArtist);
    const artistHay = `${candArtist} ${candTitle}`;
    const artistDirect =
      candArtist === tArtist ||
      candArtist.includes(tArtist) ||
      (candArtist.length >= 3 && tArtist.includes(candArtist));
    if (artistDirect) {
      score += 40;
    } else if (aTokens.length > 0) {
      const matched = aTokens.filter((tok) => artistHay.includes(tok)).length;
      if (matched === 0) {
        return -1000;
      }
      score += Math.round((matched / aTokens.length) * 30);
    }
  }

  // Penalize remixes / karaoke / instrumental variants unless requested
  if (/(remix|mix\)|club|slowed|reverb|sped up|nightcore|acoustic|live)/i.test(item.trackName ?? '')) {
    if (!/(remix|mix|slowed|reverb|acoustic|live)/i.test(targetTitle)) {
      score -= 18;
    }
  }

  // Strongly reward duration alignment so lyrics match the playing studio version
  if (targetDurationSec && targetDurationSec > 30 && typeof item.duration === 'number' && item.duration > 0) {
    const diff = Math.abs(item.duration - targetDurationSec);
    if (diff <= 4) score += 45;
    else if (diff <= 10) score += 30;
    else if (diff <= 20) score += 12;
    else if (diff > 45) score -= 25;
  }

  return score;
}

function setCachedLyrics(key: string, data: TrackLyricsResponse): void {
  if (LYRICS_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = LYRICS_CACHE.keys().next().value;
    if (oldestKey) LYRICS_CACHE.delete(oldestKey);
  }
  LYRICS_CACHE.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data });
}

export async function fetchSyncedLyrics(options: {
  title?: string;
  artist?: string;
  customQuery?: string;
  durationSec?: number;
}): Promise<TrackLyricsResponse> {
  const customQuery = (options.customQuery ?? '').trim().slice(0, 160);
  const rawTitle = (options.title ?? '').trim().slice(0, 160);
  const rawArtist = (options.artist ?? '').trim().slice(0, 120);
  const durationSec =
    typeof options.durationSec === 'number' && Number.isFinite(options.durationSec) && options.durationSec > 0
      ? Math.round(options.durationSec)
      : undefined;

  const parsed = customQuery
    ? splitArtistTitle(customQuery, '')
    : splitArtistTitle(rawTitle, rawArtist);

  const searchTitle = parsed.title;
  const searchArtist = parsed.artist;

  const cacheKey = `${searchArtist.toLowerCase()}|${searchTitle.toLowerCase()}|${
    durationSec ? Math.round(durationSec / 10) : 0
  }`;
  const cached = LYRICS_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const attempts: Array<Record<string, string>> = [];
  if (customQuery) {
    attempts.push({ q: cleanMusicNoise(customQuery) || customQuery });
  }
  if (searchArtist && searchTitle) {
    attempts.push({ track_name: searchTitle, artist_name: searchArtist });
    attempts.push({ q: `${searchArtist} ${searchTitle}` });
  } else if (searchTitle) {
    attempts.push({ q: searchTitle });
  }

  const seenIds = new Set<number>();
  const allCandidates: LrcLibRecord[] = [];

  for (const params of attempts) {
    try {
      const results = await queryLrcLib(params);
      for (const rec of results) {
        if (typeof rec.id === 'number' && !seenIds.has(rec.id)) {
          seenIds.add(rec.id);
          allCandidates.push(rec);
        }
      }
      // Stop early once we have a verified, high-confidence synced match
      const hasGreatSynced = allCandidates.some((rec) => {
        if (!rec.syncedLyrics) return false;
        const sc = scoreCandidate(rec, searchTitle, searchArtist, durationSec);
        if (sc < 140) return false;
        if (!durationSec || !rec.duration) return true;
        return Math.abs(rec.duration - durationSec) <= 12;
      });
      if (hasGreatSynced) break;
    } catch {
      // try next search variation
    }
  }

  const validCandidates = allCandidates
    .map((rec) => ({ rec, score: scoreCandidate(rec, searchTitle, searchArtist, durationSec) }))
    .filter((entry) => entry.score >= 30)
    .sort((a, b) => b.score - a.score);

  if (validCandidates.length === 0) {
    const empty: TrackLyricsResponse = {
      found: false,
      synced: false,
      instrumental: false,
      lines: [],
      plainLines: [],
    };
    setCachedLyrics(cacheKey, empty);
    return empty;
  }

  const best = validCandidates[0].rec;
  const syncedLines = best.syncedLyrics ? parseLrc(best.syncedLyrics) : [];
  const plainLines = best.plainLyrics ? parsePlainLyrics(best.plainLyrics) : [];

  const result: TrackLyricsResponse = {
    found: syncedLines.length > 0 || plainLines.length > 0 || Boolean(best.instrumental),
    synced: syncedLines.length > 0,
    instrumental: Boolean(best.instrumental && syncedLines.length === 0 && plainLines.length === 0),
    matchedTitle: best.trackName || undefined,
    matchedArtist: best.artistName || undefined,
    matchedDuration: typeof best.duration === 'number' ? Math.round(best.duration) : null,
    lines: syncedLines,
    plainLines,
  };

  setCachedLyrics(cacheKey, result);
  return result;
}
