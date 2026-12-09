import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PublicRoomState,
  ResolvedTrackMeta,
  RoomSettings,
  TrackItem,
} from '../src/shared/types.ts';

interface StoredRoom {
  code: string;
  name: string;
  hostToken: string;
  settings: RoomSettings;
  nowPlaying: TrackItem | null;
  queue: TrackItem[];
  pending: TrackItem[];
  history: TrackItem[];
  createdAt: number;
  updatedAt: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 80;
const MAX_HISTORY = 50;
const MAX_QUEUE_SIZE = 100;
const MAX_PENDING_SIZE = 60;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'rooms.json');

export class RoomStore {
  private rooms = new Map<string, StoredRoom>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(STORE_PATH)) return;
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as StoredRoom).code === 'string' &&
          typeof (item as StoredRoom).hostToken === 'string'
        ) {
          const room = item as StoredRoom;
          this.rooms.set(room.code, room);
        }
      }
    } catch {
      // Ignore corrupt or missing store file on startup
    }
  }

  private schedulePersist(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        const sorted = Array.from(this.rooms.values())
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, MAX_ROOMS);
        const tmpPath = `${STORE_PATH}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(sorted, null, 2), 'utf8');
        fs.renameSync(tmpPath, STORE_PATH);
      } catch {
        // Non-fatal persistence error
      }
    }, 350);
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(4).toString('hex').toUpperCase();
  }

  public normalizeCode(code: string): string {
    return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  }

  public verifyHost(code: string, candidateToken: string | undefined): boolean {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room || !candidateToken || typeof candidateToken !== 'string') return false;
    const expectedBuf = Buffer.from(room.hostToken, 'utf8');
    const actualBuf = Buffer.from(candidateToken, 'utf8');
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }

  public hasRoom(code: string): boolean {
    return this.rooms.has(this.normalizeCode(code));
  }

  public toPublicState(
    code: string,
    presence: { connectedGuests: number; hostOnline: boolean }
  ): PublicRoomState | null {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) return null;
    return {
      code: room.code,
      name: room.name,
      settings: { ...room.settings },
      nowPlaying: room.nowPlaying,
      queue: room.queue,
      pending: room.pending,
      history: room.history,
      connectedGuests: presence.connectedGuests,
      hostOnline: presence.hostOnline,
      createdAt: room.createdAt,
    };
  }

  public createRoom(customName?: string): { code: string; hostToken: string } {
    const code = this.generateRoomCode();
    const hostToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const safeName =
      typeof customName === 'string' && customName.trim().length > 0
        ? customName.trim().slice(0, 60)
        : 'Главная колонка';

    const room: StoredRoom = {
      code,
      name: safeName,
      hostToken,
      settings: {
        moderationEnabled: true,
        allowGuestNotes: true,
        maxPendingPerGuest: 5,
      },
      nowPlaying: null,
      queue: [],
      pending: [],
      history: [],
      createdAt: now,
      updatedAt: now,
    };

    this.rooms.set(code, room);
    this.schedulePersist();
    return { code, hostToken };
  }

  public submitTrack(params: {
    code: string;
    meta: ResolvedTrackMeta;
    customTitle?: string;
    customArtist?: string;
    submittedBy: string;
    guestClientId: string;
    note: string;
    isHostDirect: boolean;
  }): { track: TrackItem; requiresModeration: boolean } {
    const room = this.rooms.get(this.normalizeCode(params.code));
    if (!room) {
      throw new Error('Комната не найдена.');
    }

    const requiresModeration = !params.isHostDirect && room.settings.moderationEnabled;

    if (requiresModeration) {
      if (room.pending.length >= MAX_PENDING_SIZE) {
        throw new Error('Список модерации переполнен. Подождите немного.');
      }
      const guestPendingCount = room.pending.filter(
        (t) => t.guestClientId === params.guestClientId
      ).length;
      if (guestPendingCount >= room.settings.maxPendingPerGuest) {
        throw new Error(
          `У вас уже ${room.settings.maxPendingPerGuest} заявок на проверке. Дождитесь решения хоста.`
        );
      }
    } else if (room.queue.length >= MAX_QUEUE_SIZE) {
      throw new Error('Очередь переполнена.');
    }

    const now = Date.now();
    const title =
      params.customTitle && params.customTitle.trim().length > 0
        ? params.customTitle.trim().slice(0, 160)
        : params.meta.title;
    const artist =
      params.customArtist && params.customArtist.trim().length > 0
        ? params.customArtist.trim().slice(0, 100)
        : params.meta.artist;

    const track: TrackItem = {
      ...params.meta,
      id: `trk_${crypto.randomBytes(6).toString('hex')}`,
      roomCode: room.code,
      title,
      artist,
      submittedBy: params.submittedBy.trim().slice(0, 40) || (params.isHostDirect ? 'Хост' : 'Гость'),
      guestClientId: params.guestClientId.slice(0, 64),
      note: room.settings.allowGuestNotes ? params.note.trim().slice(0, 140) : '',
      status: requiresModeration ? 'pending' : 'queued',
      createdAt: now,
    };

    if (requiresModeration) {
      room.pending.push(track);
    } else {
      track.approvedAt = now;
      if (!room.nowPlaying) {
        track.status = 'playing';
        track.playedAt = now;
        room.nowPlaying = track;
      } else {
        track.status = 'queued';
        room.queue.push(track);
      }
    }

    room.updatedAt = now;
    this.schedulePersist();
    return { track, requiresModeration };
  }

  public approveTrack(code: string, trackId: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const idx = room.pending.findIndex((t) => t.id === trackId);
    if (idx === -1) throw new Error('Заявка уже обработана или не найдена.');

    const [track] = room.pending.splice(idx, 1);
    const now = Date.now();
    track.approvedAt = now;

    if (!room.nowPlaying) {
      track.status = 'playing';
      track.playedAt = now;
      room.nowPlaying = track;
    } else {
      track.status = 'queued';
      room.queue.push(track);
    }

    room.updatedAt = now;
    this.schedulePersist();
    return track;
  }

  public rejectTrack(code: string, trackId: string, reason?: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const idx = room.pending.findIndex((t) => t.id === trackId);
    if (idx === -1) throw new Error('Заявка уже обработана или не найдена.');

    const [track] = room.pending.splice(idx, 1);
    track.status = 'rejected';
    if (reason && reason.trim()) {
      track.rejectReason = reason.trim().slice(0, 120);
    }
    this.pushHistory(room, track);
    room.updatedAt = Date.now();
    this.schedulePersist();
    return track;
  }

  public advanceTrack(code: string, expectedCurrentId?: string): TrackItem | null {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    if (expectedCurrentId && room.nowPlaying && room.nowPlaying.id !== expectedCurrentId) {
      // Idempotent guard: already advanced
      return room.nowPlaying;
    }

    if (room.nowPlaying) {
      const finished: TrackItem = {
        ...room.nowPlaying,
        status: 'played',
      };
      this.pushHistory(room, finished);
      room.nowPlaying = null;
    }

    if (room.queue.length > 0) {
      const next = room.queue.shift()!;
      next.status = 'playing';
      next.playedAt = Date.now();
      room.nowPlaying = next;
    }

    room.updatedAt = Date.now();
    this.schedulePersist();
    return room.nowPlaying;
  }

  public previousTrack(code: string): TrackItem | null {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const prevIdx = room.history.findIndex((t) => t.status === 'played');
    if (prevIdx === -1) return room.nowPlaying;

    const [prevTrack] = room.history.splice(prevIdx, 1);
    if (room.nowPlaying) {
      room.queue.unshift({
        ...room.nowPlaying,
        status: 'queued',
      });
    }

    prevTrack.status = 'playing';
    prevTrack.playedAt = Date.now();
    room.nowPlaying = prevTrack;
    room.updatedAt = Date.now();
    this.schedulePersist();
    return room.nowPlaying;
  }

  public playNow(code: string, trackId: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    let found: TrackItem | null = null;
    const qIdx = room.queue.findIndex((t) => t.id === trackId);
    if (qIdx !== -1) {
      found = room.queue.splice(qIdx, 1)[0];
    } else {
      const pIdx = room.pending.findIndex((t) => t.id === trackId);
      if (pIdx !== -1) {
        found = room.pending.splice(pIdx, 1)[0];
        found.approvedAt = Date.now();
      }
    }

    if (!found) {
      throw new Error('Трек не найден в очереди.');
    }

    if (room.nowPlaying) {
      this.pushHistory(room, { ...room.nowPlaying, status: 'played' });
    }

    found.status = 'playing';
    found.playedAt = Date.now();
    room.nowPlaying = found;
    room.updatedAt = Date.now();
    this.schedulePersist();
    return found;
  }

  public moveQueuedTrack(code: string, trackId: string, direction: 'up' | 'down'): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const idx = room.queue.findIndex((t) => t.id === trackId);
    if (idx === -1) return;

    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= room.queue.length) return;

    const [item] = room.queue.splice(idx, 1);
    room.queue.splice(targetIdx, 0, item);
    room.updatedAt = Date.now();
    this.schedulePersist();
  }

  public removeTrack(code: string, trackId: string): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    if (room.nowPlaying?.id === trackId) {
      this.advanceTrack(code, trackId);
      return;
    }

    const qIdx = room.queue.findIndex((t) => t.id === trackId);
    if (qIdx !== -1) {
      room.queue.splice(qIdx, 1);
      room.updatedAt = Date.now();
      this.schedulePersist();
      return;
    }

    const pIdx = room.pending.findIndex((t) => t.id === trackId);
    if (pIdx !== -1) {
      room.pending.splice(pIdx, 1);
      room.updatedAt = Date.now();
      this.schedulePersist();
    }
  }

  public requeueFromHistory(code: string, trackId: string): TrackItem {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    const original = room.history.find((t) => t.id === trackId);
    if (!original) throw new Error('Трек не найден в истории.');

    const now = Date.now();
    const cloned: TrackItem = {
      ...original,
      id: `trk_${crypto.randomBytes(6).toString('hex')}`,
      status: room.nowPlaying ? 'queued' : 'playing',
      rejectReason: undefined,
      approvedAt: now,
      createdAt: now,
      playedAt: room.nowPlaying ? undefined : now,
    };

    if (!room.nowPlaying) {
      room.nowPlaying = cloned;
    } else {
      room.queue.push(cloned);
    }

    room.updatedAt = now;
    this.schedulePersist();
    return cloned;
  }

  public clearQueue(code: string): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');
    room.queue = [];
    room.updatedAt = Date.now();
    this.schedulePersist();
  }

  public updateSettings(
    code: string,
    patch: { name?: string; moderationEnabled?: boolean; allowGuestNotes?: boolean }
  ): void {
    const room = this.rooms.get(this.normalizeCode(code));
    if (!room) throw new Error('Комната не найдена.');

    if (typeof patch.name === 'string' && patch.name.trim().length > 0) {
      room.name = patch.name.trim().slice(0, 60);
    }
    if (typeof patch.moderationEnabled === 'boolean') {
      room.settings.moderationEnabled = patch.moderationEnabled;
    }
    if (typeof patch.allowGuestNotes === 'boolean') {
      room.settings.allowGuestNotes = patch.allowGuestNotes;
    }

    room.updatedAt = Date.now();
    this.schedulePersist();
  }

  private pushHistory(room: StoredRoom, track: TrackItem): void {
    room.history.unshift(track);
    if (room.history.length > MAX_HISTORY) {
      room.history.length = MAX_HISTORY;
    }
  }
}
