import QRCode from 'qrcode';
import { useEffect, useRef } from 'react';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  className?: string;
}

export function QrCodeCanvas({ value, size = 200, className = '' }: QrCodeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    QRCode.toCanvas(
      canvas,
      value,
      {
        width: size,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0C0D10',
          light: '#F8F7F4',
        },
      },
      () => {
        // Rendered cleanly onto canvas
      }
    );
  }, [value, size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      aria-label={`QR-код для перехода по ссылке ${value}`}
      className={`rounded-xl bg-[#F8F7F4] block ${className}`}
    />
  );
}
