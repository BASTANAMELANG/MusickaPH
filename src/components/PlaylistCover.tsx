import { Heart, ListMusic } from 'lucide-react';
import type { Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface PlaylistCoverProps {
  tracks: Track[];
  alt: string;
  mode?: 'liked' | 'playlist';
  className?: string;
  iconSize?: number;
}

export function PlaylistCover({
  tracks,
  alt,
  mode = 'playlist',
  className = 'w-full h-full rounded-2xl',
  iconSize = 36,
}: PlaylistCoverProps) {
  const uniqueCovers: string[] = [];
  const seen = new Set<string>();
  for (const t of tracks) {
    const url = t.artwork_url?.trim();
    if (url && !seen.has(url)) {
      seen.add(url);
      uniqueCovers.push(url);
      if (uniqueCovers.length === 4) break;
    }
  }

  if (uniqueCovers.length >= 4) {
    return (
      <div
        className={`grid grid-cols-2 grid-rows-2 overflow-hidden bg-[#181818] border border-white/[0.08] ${className}`}
        aria-label={alt}
      >
        {uniqueCovers.map((src, idx) => (
          <img
            key={`${src}_${idx}`}
            src={src}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ))}
      </div>
    );
  }

  if (uniqueCovers.length > 0) {
    return (
      <ArtworkImage
        src={uniqueCovers[0]}
        alt={alt}
        className={className}
        iconSize={iconSize}
      />
    );
  }

  return (
    <div
      className={`bg-gradient-to-br from-[#232018] via-[#141414] to-[#121212] border border-white/[0.08] flex items-center justify-center shrink-0 ${className}`}
    >
      {mode === 'liked' ? (
        <Heart size={iconSize} className="text-amber-300" fill="currentColor" />
      ) : (
        <ListMusic size={iconSize} className="text-[#9CA3AF]" />
      )}
    </div>
  );
}
