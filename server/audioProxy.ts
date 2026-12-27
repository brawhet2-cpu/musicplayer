import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';

const AUDIO_CACHE_DIR = path.resolve(process.cwd(), 'data', 'audio-cache');
const MAX_CACHE_FILES = 16;
const MAX_CACHE_BYTES = 180 * 1024 * 1024; // 180 MB cap for lightweight laptops

const ALLOWED_AUDIO_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'soundcloud.com',
  'www.soundcloud.com',
  'm.soundcloud.com',
  'on.soundcloud.com',
]);

interface CachedAudioEntry {
  filePath: string;
  contentType: string;
  size: number;
  mtimeMs: number;
}

const inFlightDownloads = new Map<string, Promise<CachedAudioEntry>>();
let resolvedYtDlpPath: string | null | undefined = undefined;
let youtubeProxyCooldownUntil = 0;

function isYouTubeUrl(rawUrl: string): boolean {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('youtube.com') || h === 'youtu.be';
  } catch {
    return false;
  }
}

function detectYtDlpPath(): string | null {
  if (resolvedYtDlpPath !== undefined) return resolvedYtDlpPath;

  const candidates: string[] = [];
  if (process.env.YT_DLP_PATH) {
    candidates.push(process.env.YT_DLP_PATH);
  }
  const cwd = process.cwd();
  const exeName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  candidates.push(
    path.join(cwd, 'bin', exeName),
    path.join(cwd, 'src-tauri', 'bin', exeName),
    path.join(path.dirname(process.execPath), 'bin', exeName),
    path.join(path.dirname(process.execPath), exeName)
  );

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        resolvedYtDlpPath = candidate;
        return resolvedYtDlpPath;
      }
    } catch {
      // continue
    }
  }

  // Fallback: check PATH via sync probe on first call
  resolvedYtDlpPath = null;
  return null;
}

export function refreshAudioProxyAvailability(): boolean {
  resolvedYtDlpPath = undefined;
  return Boolean(detectYtDlpPath());
}

export function isAudioProxyAvailable(): boolean {
  return Boolean(detectYtDlpPath());
}

export function isAllowedAudioSourceUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return ALLOWED_AUDIO_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function hashUrlKey(url: string): string {
  return crypto.createHash('sha1').update(url.trim()).digest('hex').slice(0, 20);
}

function mimeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.m4a' || ext === '.mp4') return 'audio/mp4';
  if (ext === '.webm') return 'audio/webm';
  if (ext === '.opus') return 'audio/ogg; codecs=opus';
  if (ext === '.ogg') return 'audio/ogg';
  if (ext === '.mp3') return 'audio/mpeg';
  return 'application/octet-stream';
}

function ensureCacheDir(): void {
  if (!fs.existsSync(AUDIO_CACHE_DIR)) {
    fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
  }
}

function findExistingCachedFile(key: string): CachedAudioEntry | null {
  try {
    ensureCacheDir();
    const files = fs.readdirSync(AUDIO_CACHE_DIR);
    for (const file of files) {
      if (file.startsWith(`${key}.`) && !file.endsWith('.part') && !file.endsWith('.ytdl')) {
        const full = path.join(AUDIO_CACHE_DIR, file);
        const stat = fs.statSync(full);
        if (stat.isFile() && stat.size > 4096) {
          return {
            filePath: full,
            contentType: mimeFromExt(full),
            size: stat.size,
            mtimeMs: stat.mtimeMs,
          };
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function pruneAudioCache(): void {
  try {
    ensureCacheDir();
    const entries = fs
      .readdirSync(AUDIO_CACHE_DIR)
      .filter((f) => !f.endsWith('.part') && !f.endsWith('.ytdl'))
      .map((f) => {
        const full = path.join(AUDIO_CACHE_DIR, f);
        const stat = fs.statSync(full);
        return { full, size: stat.size, mtimeMs: stat.mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs); // newest first

    let totalBytes = 0;
    for (let i = 0; i < entries.length; i += 1) {
      const item = entries[i];
      totalBytes += item.size;
      if (i >= MAX_CACHE_FILES || totalBytes > MAX_CACHE_BYTES) {
        try {
          fs.unlinkSync(item.full);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

async function downloadAudioToCache(url: string): Promise<CachedAudioEntry> {
  const ytDlp = detectYtDlpPath();
  if (!ytDlp) {
    throw new Error('yt-dlp not available');
  }

  const key = hashUrlKey(url);
  const existing = findExistingCachedFile(key);
  if (existing) {
    try {
      const now = new Date();
      fs.utimesSync(existing.filePath, now, now);
    } catch {
      // ignore
    }
    return existing;
  }

  const running = inFlightDownloads.get(key);
  if (running) return running;

  const task = new Promise<CachedAudioEntry>((resolve, reject) => {
    ensureCacheDir();
    const outTemplate = path.join(AUDIO_CACHE_DIR, `${key}.%(ext)s`);

    // Download audio-only without ffmpeg re-encoding -> minimal CPU usage
    const args = [
      '--no-playlist',
      '--no-warnings',
      '--no-part',
      '--socket-timeout',
      '15',
      '-f',
      'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio[ext=mp3]/bestaudio',
      '-o',
      outTemplate,
      url,
    ];

    const child = spawn(ytDlp, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      reject(new Error('Audio download timed out'));
    }, 35_000);

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 1000) {
        stderr += chunk.toString('utf8');
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        if (
          isYouTubeUrl(url) &&
          /sign in to confirm|not a bot|cookies/i.test(stderr)
        ) {
          youtubeProxyCooldownUntil = Date.now() + 10 * 60_000;
        }
        reject(new Error(stderr.trim() || `yt-dlp exited with code ${code}`));
        return;
      }
      const downloaded = findExistingCachedFile(key);
      if (!downloaded) {
        reject(new Error('Downloaded audio file not found'));
        return;
      }
      pruneAudioCache();
      resolve(downloaded);
    });
  }).finally(() => {
    inFlightDownloads.delete(key);
  });

  inFlightDownloads.set(key, task);
  return task;
}

export function prefetchAudioUrl(url: string): void {
  if (!isAudioProxyAvailable() || !isAllowedAudioSourceUrl(url)) return;
  if (isYouTubeUrl(url) && Date.now() < youtubeProxyCooldownUntil) return;
  const key = hashUrlKey(url);
  if (findExistingCachedFile(key) || inFlightDownloads.has(key)) return;
  // Limit concurrent background prefetches to keep laptop light
  if (inFlightDownloads.size >= 2) return;
  void downloadAudioToCache(url).catch(() => {
    // ignore prefetch failures silently
  });
}

export async function handleAudioStreamRequest(
  req: express.Request,
  res: express.Response
): Promise<void> {
  if (!isAudioProxyAvailable()) {
    res.status(501).json({ error: 'Local audio proxy is not enabled on this server' });
    return;
  }

  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl || !isAllowedAudioSourceUrl(rawUrl)) {
    res.status(400).json({ error: 'Invalid or unsupported audio URL' });
    return;
  }
  if (isYouTubeUrl(rawUrl) && Date.now() < youtubeProxyCooldownUntil) {
    res.status(503).json({ error: 'YouTube direct proxy in cooldown; use iframe fallback' });
    return;
  }

  try {
    const entry = await downloadAudioToCache(rawUrl);
    const total = entry.size;
    const range = req.headers.range;

    res.setHeader('Content-Type', entry.contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=600');

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(chunkSize));
      const stream = fs.createReadStream(entry.filePath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      stream.pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(total));
    const stream = fs.createReadStream(entry.filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    stream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load audio stream',
      });
    }
  }
}
