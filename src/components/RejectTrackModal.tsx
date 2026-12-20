import { Ban, Loader2, MessageSquare, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { TrackItem } from '../shared/types';
import { TrackCover } from './TrackCover';

const QUICK_REJECTION_REASONS = [
  'Не подходит под формат / атмосферу',
  'Уже играла недавно',
  'Ненормативная лексика',
  'Слишком длинный трек',
  'Дубликат в очереди',
  'Плохое качество / не та версия',
];

const MAX_REASON_LEN = 240;

interface RejectTrackModalProps {
  track: TrackItem | null;
  mode: 'reject' | 'edit';
  busy?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}

export function RejectTrackModal({
  track,
  mode,
  busy = false,
  onClose,
  onConfirm,
}: RejectTrackModalProps) {
  const [reason, setReason] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!track) return;
    setReason(track.rejectReason ?? '');
    const timer = setTimeout(() => {
      textareaRef.current?.focus();
    }, 30);
    return () => clearTimeout(timer);
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, busy, onClose]);

  if (!track) return null;

  const trimmedReason = reason.trim();
  const isEdit = mode === 'edit';
  const isQueuedBlock = mode === 'reject' && track.status === 'queued';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    onConfirm(trimmedReason);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#12110F]/82 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#1C1A18] border border-[#EFE9DE]/[0.12] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#EFE9DE]/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#E5484D]/15 border border-[#E5484D]/35 text-[#F2B8B5] flex items-center justify-center shrink-0">
              {isEdit ? (
                <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <Ban className="w-4 h-4" strokeWidth={1.5} />
              )}
            </div>
            <div className="min-w-0">
              <h2 id="reject-modal-title" className="text-base font-semibold text-[#EFE9DE] truncate">
                {isEdit
                  ? 'Комментарий к отклонению'
                  : isQueuedBlock
                    ? 'Заблокировать трек из очереди'
                    : 'Отклонить заявку'}
              </h2>
              <p className="text-xs text-[#AAA398] truncate">
                Сообщение увидит гость, который отправил эту песню
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Закрыть"
            className="w-9 h-9 rounded-lg text-[#AAA398] hover:text-[#EFE9DE] hover:bg-[#262421] flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Track Summary */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.08]">
            <TrackCover
              src={track.thumbnailUrl}
              alt={track.title}
              className="w-12 h-12 rounded-lg shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#EFE9DE] truncate">{track.title}</p>
              <p className="text-xs text-[#AAA398] truncate mt-0.5">
                {track.artist} · {track.providerLabel}
              </p>
            </div>
          </div>

          {/* Quick Reason Presets */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#AAA398]">
              Быстрые причины:
            </span>
            <div className="flex flex-wrap gap-2">
              {QUICK_REJECTION_REASONS.map((preset) => {
                const active = trimmedReason === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={busy}
                    onClick={() => setReason(active ? '' : preset)}
                    className={`px-3 py-1.5 rounded-lg border text-xs transition-colors text-left ${
                      active
                        ? 'bg-[#E5484D]/18 border-[#E5484D]/45 text-[#F2B8B5] font-medium'
                        : 'bg-[#12110F] hover:bg-[#262421] border-[#EFE9DE]/[0.08] text-[#AAA398] hover:text-[#EFE9DE]'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Comment Textarea */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="reject-reason-textarea" className="text-xs font-medium text-[#AAA398]">
                Комментарий для гостя (необязательно)
              </label>
              <span className="text-xs font-mono tabular-nums text-[#918B80]">
                {reason.length} / {MAX_REASON_LEN}
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="reject-reason-textarea"
              rows={3}
              maxLength={MAX_REASON_LEN}
              disabled={busy}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy) {
                  e.preventDefault();
                  onConfirm(reason.trim());
                }
              }}
              placeholder="Например: этот трек уже играл 15 минут назад, выберите другой"
              className="w-full px-4 py-3 rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.1] focus:border-[#E5484D]/60 focus:outline-none text-sm text-[#EFE9DE] placeholder:text-[#918B80] resize-none leading-relaxed"
            />
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="h-10 px-4 rounded-xl bg-[#262421] hover:bg-[#312E2A] text-xs font-medium text-[#AAA398] hover:text-[#EFE9DE] transition-colors"
            >
              Отмена
            </button>

            {!isEdit && trimmedReason.length > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onConfirm('')}
                className="h-10 px-4 rounded-xl bg-[#262421] hover:bg-[#312E2A] border border-[#EFE9DE]/[0.08] text-xs font-medium text-[#EFE9DE] transition-colors"
              >
                Без комментария
              </button>
            ) : null}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#E5484D] hover:bg-[#EE5B60] disabled:opacity-50 text-[#FAF7F2] font-semibold text-xs transition-colors"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              ) : isEdit ? (
                <Send className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <Ban className="w-4 h-4" strokeWidth={1.5} />
              )}
              {isEdit
                ? 'Сохранить комментарий'
                : trimmedReason.length > 0
                  ? 'Отклонить с комментарием'
                  : 'Отклонить без комментария'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
