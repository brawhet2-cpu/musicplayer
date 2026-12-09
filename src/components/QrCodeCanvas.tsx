import QRCode from 'qrcode';
import { useEffect, useRef } from 'react';

export type QrDotStyle = 'square' | 'rounded' | 'dots';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  className?: string;
  dotStyle?: QrDotStyle;
  fgColor?: string;
  bgColor?: string;
}

function isFinderEye(row: number, col: number, count: number): boolean {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= count - 7;
  const inBottomLeft = row >= count - 7 && col < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fill();
}

function drawFinderPattern(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  cell: number,
  fgColor: string,
  bgColor: string,
  rounded: boolean
) {
  const outer = cell * 7;
  const mid = cell * 5;
  const inner = cell * 3;

  ctx.fillStyle = fgColor;
  if (rounded) {
    drawRoundedRect(ctx, startX, startY, outer, outer, cell * 1.6);
  } else {
    ctx.fillRect(startX, startY, outer, outer);
  }

  ctx.fillStyle = bgColor;
  if (rounded) {
    drawRoundedRect(ctx, startX + cell, startY + cell, mid, mid, cell * 1.05);
  } else {
    ctx.fillRect(startX + cell, startY + cell, mid, mid);
  }

  ctx.fillStyle = fgColor;
  if (rounded) {
    drawRoundedRect(ctx, startX + cell * 2, startY + cell * 2, inner, inner, cell * 0.8);
  } else {
    ctx.fillRect(startX + cell * 2, startY + cell * 2, inner, inner);
  }
}

export function QrCodeCanvas({
  value,
  size = 200,
  className = '',
  dotStyle = 'square',
  fgColor = '#0C0D10',
  bgColor = '#F8F7F4',
}: QrCodeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, size, size);

    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const count = qr.modules.size;
      const quietModules = 2;
      const totalModules = count + quietModules * 2;
      const cell = size / totalModules;
      const offset = quietModules * cell;
      const roundedEyes = dotStyle !== 'square';

      // Draw crisp 7x7 finder patterns at the three corners first
      drawFinderPattern(ctx, offset, offset, cell, fgColor, bgColor, roundedEyes);
      drawFinderPattern(
        ctx,
        offset + (count - 7) * cell,
        offset,
        cell,
        fgColor,
        bgColor,
        roundedEyes
      );
      drawFinderPattern(
        ctx,
        offset,
        offset + (count - 7) * cell,
        cell,
        fgColor,
        bgColor,
        roundedEyes
      );

      // Draw data modules with chosen visual geometry
      ctx.fillStyle = fgColor;
      for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
          if (isFinderEye(row, col, count)) continue;
          if (!qr.modules.get(row, col)) continue;

          const x = offset + col * cell;
          const y = offset + row * cell;

          if (dotStyle === 'dots') {
            ctx.beginPath();
            ctx.arc(x + cell * 0.5, y + cell * 0.5, cell * 0.43, 0, Math.PI * 2);
            ctx.fill();
          } else if (dotStyle === 'rounded') {
            const pad = cell * 0.06;
            drawRoundedRect(ctx, x + pad, y + pad, cell - pad * 2, cell - pad * 2, cell * 0.34);
          } else {
            ctx.fillRect(x, y, Math.ceil(cell), Math.ceil(cell));
          }
        }
      }
    } catch {
      // Fallback to standard renderer if QR matrix generation fails
      QRCode.toCanvas(
        canvas,
        value,
        {
          width: size,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: { dark: fgColor, light: bgColor },
        },
        () => {}
      );
    }
  }, [value, size, dotStyle, fgColor, bgColor]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size, backgroundColor: bgColor }}
      aria-label={`QR-код для перехода по ссылке ${value}`}
      className={`rounded-xl block ${className}`}
    />
  );
}
