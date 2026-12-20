import { Disc3 } from 'lucide-react';
import { useEffect, useState } from 'react';

export const FALLBACK_DECK_ART = '/src/assets/images/vinyl_deck_fallback_1796782045723.jpg';
export const STUDIO_HERO_ART = '/src/assets/images/studio_hero_backdrop_1796782046961.jpg';

interface TrackCoverProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
}

export function TrackCover({ src, alt, className = 'w-12 h-12 rounded-lg' }: TrackCoverProps) {
  const [stage, setStage] = useState<'primary' | 'fallback' | 'icon'>(src ? 'primary' : 'fallback');

  useEffect(() => {
    setStage(src ? 'primary' : 'fallback');
  }, [src]);

  if (stage === 'icon') {
    return (
      <div
        className={`${className} bg-[#262421] border border-[#EFE9DE]/[0.08] flex items-center justify-center shrink-0 text-[#918B80]`}
        aria-label={alt}
      >
        <Disc3 className="w-1/2 h-1/2" strokeWidth={1.5} />
      </div>
    );
  }

  const resolvedSrc = stage === 'primary' && src ? src : FALLBACK_DECK_ART;

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setStage((prev) => (prev === 'primary' ? 'fallback' : 'icon'))}
      className={`${className} object-cover bg-[#1C1A18] shrink-0`}
    />
  );
}
