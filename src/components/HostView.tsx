import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  Maximize2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import {
  advanceNextTrack,
  approveTrack,
  clearRoomQueue,
  formatRelativeTime,
  goPreviousTrack,
  isSafeHttpUrl,
  moveQueuedTrack,
  playTrackNow,
  rejectTrack,
  removeTrack,
  requeueTrack,
  updateRoomSettings,
} from '../lib/api';
import type { PublicRoomState, TrackItem } from '../shared/types';
import { AddTrackModal } from './AddTrackModal';
import { HostPlayer } from './HostPlayer';
import { QrCodeCanvas } from './QrCodeCanvas';
import { QrModal } from './QrModal';
import { TrackCover } from './TrackCover';

type HostTab = 'moderation' | 'queue' | 'history';

interface HostViewProps {
  room: PublicRoomState;
  hostToken: string;
  connected: boolean;
  recentSubmissionAlert: { trackTitle: string; submittedBy: string } | null;
  onDismissAlert: () => void;
  onRoomChange: (room: PublicRoomState) => void;
  onSwitchToGuestPreview: () => void;
  onLeaveHost: () => void;
}

export function HostView({
  room,
  hostToken,
  connected,
  recentSubmissionAlert,
  onDismissAlert,
  onRoomChange,
  onSwitchToGuestPreview,
  onLeaveHost,
}: HostViewProps) {
  const [activeTab, setActiveTab] = useState<HostTab>('moderation');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(room.name);

  const guestJoinUrl = `${window.location.origin}/?join=${encodeURIComponent(room.code)}`;

  const runHostAction = useCallback(
    async (id: string, fn: () => Promise<{ room: PublicRoomState }>) => {
      setBusyId(id);
      setActionError(null);
      try {
        const res = await fn();
        onRoomChange(res.room);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Не удалось выполнить действие.');
      } finally {
        setBusyId(null);
      }
    },
    [onRoomChange]
  );

  const handleTrackEnded = useCallback(
    (trackId: string) => {
      advanceNextTrack(room.code, hostToken, trackId)
        .then((res) => onRoomChange(res.room))
        .catch(() => {
          // ignore transient end sync error
        });
    },
    [room.code, hostToken, onRoomChange]
  );

  const handleSkipNext = () => {
    runHostAction('next', () => advanceNextTrack(room.code, hostToken, room.nowPlaying?.id));
  };

  const handleSkipPrev = () => {
    runHostAction('prev', () => goPreviousTrack(room.code, hostToken));
  };

  const handleApprove = (trackId: string) => {
    runHostAction(trackId, () => approveTrack(room.code, trackId, hostToken));
  };

  const handleReject = (trackId: string) => {
    runHostAction(trackId, () => rejectTrack(room.code, trackId, hostToken));
  };

  const handlePlayNow = (trackId: string) => {
    runHostAction(trackId, () => playTrackNow(room.code, trackId, hostToken));
  };

  const handleMove = (trackId: string, direction: 'up' | 'down') => {
    runHostAction(trackId, () => moveQueuedTrack(room.code, trackId, direction, hostToken));
  };

  const handleRemove = (trackId: string) => {
    runHostAction(trackId, () => removeTrack(room.code, trackId, hostToken));
  };

  const handleRequeue = (trackId: string) => {
    runHostAction(trackId, () => requeueTrack(room.code, trackId, hostToken));
  };

  const handleClearQueue = () => {
    runHostAction('clear', () => clearRoomQueue(room.code, hostToken));
  };

  const handleToggleModeration = () => {
    runHostAction('moderation-toggle', () =>
      updateRoomSettings(
        room.code,
        { moderationEnabled: !room.settings.moderationEnabled },
        hostToken
      )
    );
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === room.name) {
      setEditingName(false);
      setNameDraft(room.name);
      return;
    }
    await runHostAction('rename', () =>
      updateRoomSettings(room.code, { name: trimmed }, hostToken)
    );
    setEditingName(false);
  };

  const handleCopyGuestLink = async () => {
    try {
      await navigator.clipboard.writeText(guestJoinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F4F3EF] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#0C0D10]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={onLeaveHost}
            className="text-xl font-extrabold tracking-tight text-[#F4F3EF] whitespace-nowrap shrink-0 font-[var(--font-display)] hover:text-amber-400 transition-colors"
          >
            Эфир
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('moderation')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'moderation'
                  ? 'border-amber-500 text-[#F4F3EF]'
                  : 'border-transparent text-[#8D909B] hover:text-[#F4F3EF]'
              }`}
            >
              Модерация{room.pending.length > 0 ? ` (${room.pending.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'queue'
                  ? 'border-amber-500 text-[#F4F3EF]'
                  : 'border-transparent text-[#8D909B] hover:text-[#F4F3EF]'
              }`}
            >
              Очередь{room.queue.length > 0 ? ` (${room.queue.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'history'
                  ? 'border-amber-500 text-[#F4F3EF]'
                  : 'border-transparent text-[#8D909B] hover:text-[#F4F3EF]'
              }`}
            >
              История
            </button>
            <button
              type="button"
              onClick={onSwitchToGuestPreview}
              className="py-1 border-b-2 border-transparent text-[#8D909B] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
            >
              Экран гостя
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0C0D10] font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Добавить трек
            </button>
          </div>
        </div>
      </header>

      {/* Main Console Viewport */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Workspace Context Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 mb-6 border-b border-white/[0.07]">
          <div className="space-y-1">
            {editingName ? (
              <form onSubmit={handleSaveName} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={60}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  autoFocus
                  className="px-3 py-1.5 rounded-lg bg-[#14161B] border border-amber-500/60 text-lg font-bold text-[#F4F3EF] focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-amber-500 text-[#0C0D10] text-xs font-semibold whitespace-nowrap"
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingName(false);
                    setNameDraft(room.name);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] text-xs text-[#B4B7C0]"
                >
                  Отмена
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F4F3EF]">
                  {room.name}
                </h1>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(room.name);
                    setEditingName(true);
                  }}
                  aria-label="Переименовать комнату"
                  className="p-1.5 rounded-lg text-[#7F828E] hover:text-[#F4F3EF] hover:bg-white/[0.06] transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8D909B]">
              <span>Режим хоста</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#D6D8DF]">Код {room.code}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Гостей подключено: {room.connectedGuests}</span>
              <span aria-hidden="true">·</span>
              <span className={connected ? 'text-emerald-400/90' : 'text-amber-400'}>
                {connected ? 'Синхронизация активна' : 'Переподключение...'}
              </span>
            </div>
          </div>

          {/* Moderation Policy Toggle */}
          <button
            type="button"
            onClick={handleToggleModeration}
            disabled={busyId === 'moderation-toggle'}
            className="inline-flex items-center gap-2.5 px-4 py-2 rounded-xl bg-[#14161B] hover:bg-[#1B1E25] border border-white/[0.08] text-xs font-medium text-[#D6D8DF] transition-colors whitespace-nowrap shrink-0"
          >
            {room.settings.moderationEnabled ? (
              <>
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <span>Модерация включена</span>
              </>
            ) : (
              <>
                <ShieldOff className="w-4 h-4 text-[#8D909B]" />
                <span>Автодобавление без проверки</span>
              </>
            )}
          </button>
        </div>

        {/* Live incoming submission toast banner if host is on another tab */}
        {recentSubmissionAlert && activeTab !== 'moderation' ? (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm">
            <p className="text-amber-100">
              Новая заявка на модерацию от{' '}
              <span className="font-semibold">{recentSubmissionAlert.submittedBy}</span>:{' '}
              {recentSubmissionAlert.trackTitle}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('moderation');
                  onDismissAlert();
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0C0D10] font-semibold text-xs whitespace-nowrap"
              >
                Открыть модерацию
              </button>
              <button
                type="button"
                onClick={onDismissAlert}
                aria-label="Скрыть уведомление"
                className="p-1.5 rounded-lg text-amber-200/70 hover:text-amber-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : null}

        {actionError ? (
          <div className="mb-6 flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-200">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs underline whitespace-nowrap"
            >
              Скрыть
            </button>
          </div>
        ) : null}

        {/* 2-Column Main Console Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Column: Active Player + Moderation / Queue / History */}
          <div className="lg:col-span-8 space-y-6">
            <HostPlayer
              track={room.nowPlaying}
              queueLength={room.queue.length}
              hasPreviousTrack={room.history.some((t) => t.status === 'played')}
              onTrackEnded={handleTrackEnded}
              onSkipNext={handleSkipNext}
              onSkipPrev={handleSkipPrev}
              onOpenAddModal={() => setAddModalOpen(true)}
              onOpenQrModal={() => setQrModalOpen(true)}
            />

            {/* Queue & Moderation Panel */}
            <section className="rounded-2xl bg-[#14161B] border border-white/[0.08] overflow-hidden">
              {/* Segmented Workspace Controls */}
              <div className="px-5 py-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0C0D10] border border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('moderation');
                      onDismissAlert();
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === 'moderation'
                        ? 'bg-[#1F222A] text-[#F4F3EF]'
                        : 'text-[#8D909B] hover:text-[#F4F3EF]'
                    }`}
                  >
                    Модерация ({room.pending.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('queue')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === 'queue'
                        ? 'bg-[#1F222A] text-[#F4F3EF]'
                        : 'text-[#8D909B] hover:text-[#F4F3EF]'
                    }`}
                  >
                    Очередь ({room.queue.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === 'history'
                        ? 'bg-[#1F222A] text-[#F4F3EF]'
                        : 'text-[#8D909B] hover:text-[#F4F3EF]'
                    }`}
                  >
                    История ({room.history.length})
                  </button>
                </div>

                {activeTab === 'queue' && room.queue.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleClearQueue}
                    disabled={busyId === 'clear'}
                    className="text-xs text-[#8D909B] hover:text-red-300 transition-colors whitespace-nowrap"
                  >
                    Очистить очередь
                  </button>
                ) : null}
              </div>

              {/* TAB 1: MODERATION INBOX */}
              {activeTab === 'moderation' ? (
                room.pending.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-2">
                    <p className="text-sm font-medium text-[#D6D8DF]">
                      Новых заявок на проверку пока нет
                    </p>
                    <p className="text-xs text-[#8D909B] max-w-md mx-auto leading-relaxed">
                      Когда гость отсканирует QR-код и отправит ссылку на песню, она появится здесь. После одобрения трек автоматически встанет в очередь.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-white/[0.06]">
                    {room.pending.map((item) => (
                      <ModerationRow
                        key={item.id}
                        item={item}
                        busy={busyId === item.id}
                        onApprove={() => handleApprove(item.id)}
                        onReject={() => handleReject(item.id)}
                      />
                    ))}
                  </ul>
                )
              ) : null}

              {/* TAB 2: APPROVED FIFO QUEUE */}
              {activeTab === 'queue' ? (
                room.queue.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-3">
                    <p className="text-sm font-medium text-[#D6D8DF]">Очередь пуста</p>
                    <p className="text-xs text-[#8D909B] max-w-md mx-auto">
                      Одобренные треки из модерации выстраиваются сюда по порядку и включаются друг за другом.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAddModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-[#F4F3EF] transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Добавить трек вручную
                    </button>
                  </div>
                ) : (
                  <ul className="divide-y divide-white/[0.06]">
                    {room.queue.map((item, idx) => (
                      <QueueRow
                        key={item.id}
                        item={item}
                        index={idx}
                        total={room.queue.length}
                        busy={busyId === item.id}
                        onPlayNow={() => handlePlayNow(item.id)}
                        onMoveUp={() => handleMove(item.id, 'up')}
                        onMoveDown={() => handleMove(item.id, 'down')}
                        onRemove={() => handleRemove(item.id)}
                      />
                    ))}
                  </ul>
                )
              ) : null}

              {/* TAB 3: HISTORY */}
              {activeTab === 'history' ? (
                room.history.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-1.5">
                    <p className="text-sm font-medium text-[#D6D8DF]">История пока пуста</p>
                    <p className="text-xs text-[#8D909B]">
                      Здесь отображаются прозвучавшие и отклонённые композиции этой комнаты.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-white/[0.06]">
                    {room.history.map((item) => (
                      <li
                        key={`${item.id}-${item.playedAt ?? item.createdAt}`}
                        className="px-5 py-3.5 flex items-center gap-4 hover:bg-white/[0.02] transition-colors"
                      >
                        <TrackCover
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="w-11 h-11 rounded-lg opacity-85"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#E4E5EA] truncate">{item.title}</p>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#8D909B] mt-0.5">
                            <span
                              className={
                                item.status === 'rejected' ? 'text-red-400' : 'text-emerald-400/90'
                              }
                            >
                              {item.status === 'rejected' ? 'Отклонено' : 'Сыграно'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.providerLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span>от {item.submittedBy}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRequeue(item.id)}
                          disabled={busyId === item.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] text-xs font-medium text-[#D6D8DF] transition-colors whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          В очередь
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </section>
          </div>

          {/* Side Rail: QR Code Access + Quick Glance */}
          <aside className="lg:col-span-4 rounded-2xl bg-[#14161B] border border-white/[0.08] overflow-hidden">
            {/* QR Code Block */}
            <div className="p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#F4F3EF]">QR-код для гостей</h2>
                  <p className="text-xs text-[#8D909B] mt-1 leading-relaxed">
                    Любой человек может отсканировать код и прислать ссылку на трек
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setQrModalOpen(true)}
                  aria-label="Открыть QR на весь экран"
                  title="Крупный QR на экран"
                  className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#B4B7C0] hover:text-[#F4F3EF] transition-colors shrink-0"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>

              <div className="flex justify-center py-1">
                <div className="p-3 rounded-2xl bg-[#F8F7F4]">
                  <QrCodeCanvas value={guestJoinUrl} size={204} />
                </div>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0C0D10] border border-white/[0.07]">
                <span className="text-xs text-[#8D909B]">Код комнаты</span>
                <span className="font-mono text-base font-semibold tracking-[0.2em] text-[#F4F3EF] tabular-nums">
                  {room.code}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyGuestLink}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copied ? 'Скопировано' : 'Ссылка'}
                </button>
                <button
                  type="button"
                  onClick={() => setQrModalOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  На экран
                </button>
              </div>

              <button
                type="button"
                onClick={onSwitchToGuestPreview}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-transparent hover:bg-white/[0.05] border border-white/[0.08] text-xs font-medium text-[#B4B7C0] hover:text-[#F4F3EF] transition-colors whitespace-nowrap"
              >
                <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                Проверить экран гостя здесь
              </button>
            </div>

            {/* Contextual Glance Section separated by clean hairline */}
            <div className="px-6 py-5 border-t border-white/[0.07] space-y-3">
              {activeTab === 'moderation' ? (
                <>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#B4B7C0]">Далее в очереди</h3>
                    <span className="text-xs font-mono tabular-nums text-[#7F828E]">
                      {room.queue.length}
                    </span>
                  </div>
                  {room.queue.length === 0 ? (
                    <p className="text-xs text-[#737682]">После текущего трека очередь пуста.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {room.queue.slice(0, 4).map((q, idx) => (
                        <li key={q.id} className="flex items-center gap-3">
                          <span className="text-xs font-mono tabular-nums text-[#737682] w-5">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[#E4E5EA] truncate">{q.title}</p>
                            <p className="text-[11px] text-[#8D909B] truncate">
                              {q.providerLabel} · от {q.submittedBy}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#B4B7C0]">Ждут модерации</h3>
                    <span className="text-xs font-mono tabular-nums text-amber-400">
                      {room.pending.length}
                    </span>
                  </div>
                  {room.pending.length === 0 ? (
                    <p className="text-xs text-[#737682]">Нет непроверенных заявок.</p>
                  ) : (
                    <ul className="space-y-3">
                      {room.pending.slice(0, 3).map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[#E4E5EA] truncate">{p.title}</p>
                            <p className="text-[11px] text-[#8D909B] truncate">от {p.submittedBy}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleApprove(p.id)}
                              disabled={busyId === p.id}
                              aria-label="Одобрить"
                              className="w-8 h-8 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 flex items-center justify-center transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReject(p.id)}
                              disabled={busyId === p.id}
                              aria-label="Отклонить"
                              className="w-8 h-8 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 flex items-center justify-center transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      </main>

      <AddTrackModal
        open={addModalOpen}
        roomCode={room.code}
        hostToken={hostToken}
        onClose={() => setAddModalOpen(false)}
        onAdded={onRoomChange}
      />

      <QrModal
        open={qrModalOpen}
        roomName={room.name}
        roomCode={room.code}
        guestJoinUrl={guestJoinUrl}
        onClose={() => setQrModalOpen(false)}
      />
    </div>
  );
}

function ModerationRow({
  item,
  busy,
  onApprove,
  onReject,
}: {
  item: TrackItem;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <li className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-4 hover:bg-white/[0.02] transition-colors">
      <div className="flex items-start gap-3.5 min-w-0 flex-1">
        <TrackCover src={item.thumbnailUrl} alt={item.title} className="w-12 h-12 rounded-lg mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-[#F4F3EF] truncate">{item.title}</p>
            {isSafeHttpUrl(item.url) ? (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Проверить ссылку в новой вкладке"
                title="Открыть ссылку"
                className="text-[#7F828E] hover:text-amber-400 transition-colors shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#8D909B]">
            <span>{item.artist}</span>
            <span aria-hidden="true">·</span>
            <span>{item.providerLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#C8CAD3]">от {item.submittedBy}</span>
            <span aria-hidden="true">·</span>
            <span>{formatRelativeTime(item.createdAt)}</span>
          </div>
          {item.note ? (
            <p className="text-xs text-amber-200/80 pt-0.5">«{item.note}»</p>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 sm:pl-2">
        <button
          type="button"
          onClick={onApprove}
          disabled={busy}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 border border-emerald-500/30 text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <Check className="w-4 h-4" />
          В очередь
        </button>
        <button
          type="button"
          onClick={onReject}
          disabled={busy}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 disabled:opacity-50 border border-red-500/25 text-red-300 text-xs font-medium transition-colors whitespace-nowrap"
        >
          <X className="w-4 h-4" />
          Отклонить
        </button>
      </div>
    </li>
  );
}

function QueueRow({
  item,
  index,
  total,
  busy,
  onPlayNow,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  item: TrackItem;
  index: number;
  total: number;
  busy: boolean;
  onPlayNow: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="px-5 py-3.5 flex items-center gap-3.5 hover:bg-white/[0.02] transition-colors">
      <span className="text-xs font-mono tabular-nums text-[#7F828E] w-6 shrink-0">
        {String(index + 1).padStart(2, '0')}
      </span>

      <TrackCover src={item.thumbnailUrl} alt={item.title} className="w-11 h-11 rounded-lg" />

      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-[#F4F3EF] truncate">{item.title}</p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#8D909B] mt-0.5">
          <span className="truncate max-w-[180px]">{item.artist}</span>
          <span aria-hidden="true">·</span>
          <span>{item.providerLabel}</span>
          <span aria-hidden="true">·</span>
          <span>от {item.submittedBy}</span>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onPlayNow}
          disabled={busy}
          aria-label="Включить сейчас"
          title="Включить сейчас"
          className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-amber-500 hover:text-[#0C0D10] text-[#D6D8DF] flex items-center justify-center transition-colors"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
        </button>
        <button
          type="button"
          onClick={onMoveUp}
          disabled={busy || index === 0}
          aria-label="Поднять выше"
          title="Выше в очереди"
          className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#B4B7C0] flex items-center justify-center transition-colors"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onMoveDown}
          disabled={busy || index === total - 1}
          aria-label="Опустить ниже"
          title="Ниже в очереди"
          className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#B4B7C0] flex items-center justify-center transition-colors"
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          aria-label="Удалить из очереди"
          title="Удалить"
          className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-[#8D909B] hover:text-red-300 flex items-center justify-center transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </li>
  );
}
