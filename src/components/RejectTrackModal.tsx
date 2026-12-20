import { Ban, Loader2, MessageSquare, Send, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadRecentRejectReasons, saveRecentRejectReason } from '../lib/storage';
import type { TrackItem } from '../shared/types';
import { TrackCover } from './TrackCover';

export const QUICK_REJECTION_REASONS = [
  'Не подходит под формат',
  'Уже играла недавно',
  'Ненормативная лексика',
  'Слишком длинный трек',
  'Дубликат в очереди',
  'Не та версия / качество',
] as const;

export const MAX_REJECT_REASON_LEN = 240;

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
  const [recentReasons, setRecentReasons] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!track) return;
    setReason(track.rejectReason ?? '');
    setRecentReasons(loadRecentRejectReasons());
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

  const customRecent = useMemo(() => {
    const builtInLower = new Set(QUICK_REJECTION_REASONS.map((r) => r.toLowerCase()));
    return recentReasons.filter((r) => !builtInLower.has(r.toLowerCase()));
  }, [recentReasons]);

  if (!track) return null;

  const trimmedReason = reason.trim();
  const isEdit = mode === 'edit';
  const isQueuedBlock = mode === 'reject' && track.status === 'queued';

  const submitReason = (value: string) => {
    if (busy) return;
    const clean = value.trim();
    if (clean) {
      setRecentReasons(saveRecentRejectReason(clean));
    }
    onConfirm(clean);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitReason(reason);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#060607]/82 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="motion-scale-in w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.12] overflow-hidden pb-[env(safe-area-inset-bottom)]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#F5F5F7]/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#E5535B]/15 border border-[#E5535B]/35 text-[#F4B8BC] flex items-center justify-center shrink-0">
              {isEdit ? (
                <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <Ban className="w-4 h-4" strokeWidth={1.5} />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="reject-modal-title"
                className="text-base font-semibold text-[#F5F5F7] truncate"
              >
                {isEdit
                  ? 'Комментарий к отклонению'
                  : isQueuedBlock
                    ? 'Снять трек из очереди'
                    : 'Отклонить с комментарием'}
              </h2>
              <p className="text-xs text-[#A6A6AE] truncate">
                Сообщение сразу появится на экране у гостя
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Закрыть"
            className="w-11 h-11 rounded-full text-[#A6A6AE] hover:text-[#F5F5F7] hover:bg-[#1C1C20] flex items-center justify-center transition-colors duration-150 shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Track Summary */}
          <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.08]">
            <TrackCover
              src={track.thumbnailUrl}
              alt={track.title}
              className="w-12 h-12 rounded-xl shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#F5F5F7] truncate">{track.title}</p>
              <p className="text-xs text-[#A6A6AE] truncate mt-0.5">
                {track.artist} · {track.providerLabel}
                {track.submittedBy ? ` · ${track.submittedBy}` : ''}
              </p>
            </div>
          </div>

          {/* Quick Reason Presets */}
          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-[#A6A6AE]">
              Быстрые причины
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
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-full border text-xs transition-colors duration-150 text-left ${
                      active
                        ? 'bg-[#E5535B]/18 border-[#E5535B]/50 text-[#F4B8BC] font-medium'
                        : 'bg-[#060607] hover:bg-[#1C1C20] border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>

            {customRecent.length > 0 ? (
              <div className="pt-1 space-y-1.5">
                <span className="block text-xs text-[#7C7C85]">Недавние ваши причины</span>
                <div className="flex flex-wrap gap-2">
                  {customRecent.map((preset) => {
                    const active = trimmedReason === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        disabled={busy}
                        onClick={() => setReason(active ? '' : preset)}
                        className={`min-h-[36px] max-w-full px-3.5 py-1.5 rounded-full border text-xs transition-colors duration-150 truncate ${
                          active
                            ? 'bg-[#E5535B]/18 border-[#E5535B]/50 text-[#F4B8BC] font-medium'
                            : 'bg-[#1C1C20] hover:bg-[#26262C] border-[#F5F5F7]/[0.10] text-[#F5F5F7]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* Custom Comment Textarea */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="reject-reason-textarea"
                className="text-xs font-medium text-[#A6A6AE]"
              >
                Комментарий гостю
              </label>
              <span className="text-xs font-mono tabular-nums text-[#7C7C85]">
                {reason.length} / {MAX_REJECT_REASON_LEN}
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="reject-reason-textarea"
              rows={3}
              maxLength={MAX_REJECT_REASON_LEN}
              disabled={busy}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy) {
                  e.preventDefault();
                  submitReason(reason);
                }
              }}
              placeholder="Например: этот трек уже звучал 15 минут назад, выберите другой"
              className="w-full px-4 py-3 rounded-2xl bg-[#060607] border border-[#F5F5F7]/[0.10] focus:border-[#E5535B]/60 focus:outline-none text-sm text-[#F5F5F7] placeholder:text-[#7C7C85] resize-none leading-relaxed"
            />
          </div>

          {/* Actions (44px+ touch targets) */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="h-11 px-4 rounded-full bg-[#1C1C20] hover:bg-[#26262C] text-xs font-medium text-[#A6A6AE] hover:text-[#F5F5F7] transition-colors duration-150 whitespace-nowrap"
            >
              Отмена
            </button>

            <div className="flex items-center gap-2">
              {!isEdit && trimmedReason.length > 0 ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submitReason('')}
                  className="h-11 px-4 rounded-full bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-xs font-medium text-[#F5F5F7] transition-colors duration-150 whitespace-nowrap"
                >
                  Без комментария
                </button>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-[#E5535B] hover:bg-[#EE5B60] active:scale-[0.98] disabled:opacity-50 text-[#F5F5F7] font-semibold text-xs transition-[background-color,transform] duration-150 whitespace-nowrap"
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
          </div>
        </form>
      </div>
    </div>
  );
}
