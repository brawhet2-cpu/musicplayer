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
      className="fixed inset-0 z-50 bg-[#060607]/88 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-kiosk-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-[#131316] border border-[#F5F5F7]/[0.12] p-6 sm:p-8 text-center space-y-6 relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно QR-кода"
          className="absolute top-4 right-4 w-10 h-10 rounded-2xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.08] text-[#A6A6AE] hover:text-[#F5F5F7] flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
        </button>

        <div className="space-y-2 pt-1">
          <p className="text-xs font-medium text-[#F5F5F7]">{roomName}</p>
          <h2 id="qr-kiosk-title" className="text-2xl font-semibold text-[#F5F5F7]">
            Отправьте свой трек в эфир
          </h2>
          <p className="text-sm text-[#A6A6AE]">
            Отсканируйте QR-код камерой телефона, найдите песню или вставьте ссылку
          </p>
        </div>

        <div className="flex justify-center">
          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#F5F5F7]/[0.12]">
            <QrCodeCanvas value={guestJoinUrl} size={272} />
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-center gap-3 text-sm text-[#A6A6AE]">
            <span>Код комнаты</span>
            <span className="font-mono text-xl font-medium tracking-[0.18em] text-[#F5F5F7] tabular-nums">
              {roomCode}
            </span>
          </div>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-2xl bg-[#1C1C20] hover:bg-[#26262C] border border-[#F5F5F7]/[0.1] text-sm font-medium text-[#F5F5F7] transition-colors whitespace-nowrap"
            >
              {copied ? (
                <Check className="w-4 h-4 text-[#4CC38A]" strokeWidth={1.5} />
              ) : (
                <Copy className="w-4 h-4 text-[#A6A6AE]" strokeWidth={1.5} />
              )}
              {copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
