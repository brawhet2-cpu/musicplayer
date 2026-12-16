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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#111822] border border-white/[0.1] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 flex items-center justify-center shrink-0">
              {isEdit ? <MessageSquare className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h2 id="reject-modal-title" className="text-base font-bold text-slate-50 truncate">
                {isEdit
                  ? 'Комментарий к отклонению'
                  : isQueuedBlock
                    ? 'Заблокировать трек из очереди'
                    : 'Отклонить заявку'}
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Сообщение увидит гость, который отправил эту песню
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Закрыть"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.07] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Track Summary */}
          <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#090E14] border border-white/[0.07]">
            <TrackCover
              src={track.thumbnailUrl}
              alt={track.title}
              className="w-12 h-12 rounded-lg shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-100 truncate">{track.title}</p>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                {track.artist} · {track.providerLabel}
              </p>
            </div>
          </div>

          {/* Quick Reason Presets */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-300">
              Быстрые причины:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REJECTION_REASONS.map((preset) => {
                const active = trimmedReason === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={busy}
                    onClick={() => setReason(active ? '' : preset)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs transition-colors text-left ${
                      active
                        ? 'bg-rose-500/20 border-rose-400/50 text-rose-200 font-medium'
                        : 'bg-[#090E14] hover:bg-[#172130] border-white/[0.08] text-slate-300 hover:text-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Comment Textarea */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="reject-reason-textarea" className="text-xs font-medium text-slate-300">
                Комментарий для гостя (необязательно)
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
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
              placeholder="Например: Этот трек уже играл 15 минут назад, закажите другой..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#090E14] border border-white/[0.1] focus:border-rose-400/60 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500 resize-none leading-relaxed"
            />
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-3.5 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-slate-300 transition-colors"
            >
              Отмена
            </button>

            {!isEdit && trimmedReason.length > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onConfirm('')}
                className="px-3.5 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-300 transition-colors"
              >
                Без комментария
              </button>
            ) : null}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white font-semibold text-xs transition-colors"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isEdit ? (
                <Send className="w-3.5 h-3.5" />
              ) : (
                <Ban className="w-3.5 h-3.5" />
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
