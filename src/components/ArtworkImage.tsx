import { Disc3 } from 'lucide-react';
import { useState } from 'react';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
}

export function ArtworkImage({
  src,
  alt,
  className = 'w-12 h-12 rounded-lg',
  iconSize = 20,
}: ArtworkImageProps) {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#1F1F1F] via-[#141414] to-[#1D1912] text-zinc-400 border border-white/[0.06] shrink-0 ${className}`}
        aria-label={alt}
      >
        <Disc3 size={iconSize} className="text-zinc-400/80" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={`object-cover bg-[#181818] shrink-0 ${className}`}
      loading="lazy"
    />
  );
}
