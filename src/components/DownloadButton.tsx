import { Check, Download, Loader2, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface DownloadButtonProps {
  trackTitle: string;
  isDownloaded: boolean;
  isDownloading: boolean;
  onDownload: () => void;
  onDelete: () => void;
  size?: 'sm' | 'md';
  alwaysVisible?: boolean;
}

export function DownloadButton({
  trackTitle,
  isDownloaded,
  isDownloading,
  onDownload,
  onDelete,
  size = 'sm',
  alwaysVisible = false,
}: DownloadButtonProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const iconDim = size === 'md' ? 17 : 15;
  const btnSize = size === 'md' ? 'min-w-[38px] min-h-[38px]' : 'min-w-[36px] min-h-[36px]';

  if (isDownloading) {
    return (
      <span
        aria-label={`Downloading ${trackTitle}`}
        title="Downloading for offline playback..."
        className={`${btnSize} flex items-center justify-center rounded-full text-amber-300 shrink-0`}
      >
        <Loader2 size={iconDim} className="animate-spin" />
      </span>
    );
  }

  if (isDownloaded) {
    return (
      <div className="relative shrink-0" ref={menuRef}>
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((prev) => !prev);
          }}
          title="Saved in Local Music (click to manage)"
          aria-label={`${trackTitle} saved in Local Music. Manage download`}
          className={`${btnSize} flex items-center justify-center rounded-full text-emerald-400 hover:bg-white/[0.08] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40`}
        >
          <Check size={iconDim} />
        </button>

        {menuOpen && (
          <div className="absolute right-0 bottom-full mb-1.5 z-50 w-44 rounded-2xl bg-[#181818] border border-white/[0.1] shadow-2xl py-1 text-xs">
            <div className="px-3 py-1.5 text-zinc-400 border-b border-white/[0.06]">
              Available offline
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                onDelete();
              }}
              className="w-full px-3 py-2 text-left text-rose-400 hover:bg-white/[0.07] flex items-center gap-2 transition-colors"
            >
              <Trash2 size={13} />
              <span>Remove download</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onDownload();
      }}
      title="Download for offline"
      aria-label={`Download ${trackTitle} for offline playback`}
      className={`${btnSize} flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 shrink-0 ${
        alwaysVisible ? '' : 'md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus-visible:opacity-100'
      }`}
    >
      <Download size={iconDim} />
    </button>
  );
}
