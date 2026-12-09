import { Check, Copy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { QrCodeCanvas } from './QrCodeCanvas';

interface QrModalProps {
  open: boolean;
  roomName: string;
  roomCode: string;
  guestJoinUrl: string;
  onClose: () => void;
}

export function QrModal({ open, roomName, roomCode, guestJoinUrl, onClose }: QrModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(guestJoinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#05080D]/90 backdrop-blur-md flex items-center justify-center p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-kiosk-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-[#111822] border border-white/[0.1] p-7 sm:p-9 text-center space-y-6 relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно QR-кода"
          className="absolute top-5 right-5 w-10 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-slate-100 flex items-center justify-center transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="space-y-1.5 pt-1">
          <p className="text-xs font-medium text-teal-400">{roomName}</p>
          <h2 id="qr-kiosk-title" className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
            Отправьте свой трек в эфир
          </h2>
          <p className="text-sm text-slate-400">
            Отсканируйте QR-код камерой телефона, найдите песню или вставьте ссылку
          </p>
        </div>

        <div className="flex justify-center">
          <div className="p-3.5 rounded-2xl bg-[#F8FAFC] shadow-2xl shadow-black/50">
            <QrCodeCanvas value={guestJoinUrl} size={280} />
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-center gap-3 text-sm text-slate-400">
            <span>Код комнаты</span>
            <span className="font-mono text-xl font-semibold tracking-[0.22em] text-slate-50 tabular-nums">
              {roomCode}
            </span>
          </div>

          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.08] text-sm font-medium text-slate-100 transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
