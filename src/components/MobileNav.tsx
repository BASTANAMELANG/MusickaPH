import { Download, Home, Library, Search } from 'lucide-react';
import type { NavSection } from '../types/music';

interface MobileNavProps {
  activeNav: NavSection;
  onNavigate: (nav: NavSection) => void;
  onOpenPlaylistsSheet?: () => void;
}

export function MobileNav({ activeNav, onNavigate }: MobileNavProps) {
  const isLibraryActive =
    activeNav.type === 'library' ||
    activeNav.type === 'liked' ||
    activeNav.type === 'playlist';

  const items: Array<{
    key: string;
    label: string;
    active: boolean;
    icon: typeof Home;
    onClick: () => void;
  }> = [
    {
      key: 'home',
      label: 'Home',
      active: activeNav.type === 'home',
      icon: Home,
      onClick: () => onNavigate({ type: 'home' }),
    },
    {
      key: 'library',
      label: 'Library',
      active: isLibraryActive,
      icon: Library,
      onClick: () => onNavigate({ type: 'library' }),
    },
    {
      key: 'downloads',
      label: 'Local Music',
      active: activeNav.type === 'downloads',
      icon: Download,
      onClick: () => onNavigate({ type: 'downloads' }),
    },
    {
      key: 'search',
      label: 'Search',
      active: activeNav.type === 'search',
      icon: Search,
      onClick: () => onNavigate({ type: 'search' }),
    },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed z-40 h-[58px] px-1.5 rounded-full bg-[#121212]/80 border border-white/[0.1] shadow-[0_14px_40px_rgba(0,0,0,0.8)] grid grid-cols-4 items-center gap-1"
      style={{
        left: 'calc(12px + env(safe-area-inset-left, 0px))',
        right: 'calc(12px + env(safe-area-inset-right, 0px))',
        bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
      }}
    >
      {items.map(({ key, label, active, icon: Icon, onClick }) => (
        <button
          key={key}
          type="button"
          onClick={onClick}
          aria-current={active ? 'page' : undefined}
          className={`h-[46px] px-1 rounded-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60 ${
            active
              ? 'bg-white/[0.12] text-white'
              : 'text-[#9CA3AF] hover:text-white active:bg-white/[0.06]'
          }`}
        >
          <Icon size={17} strokeWidth={active ? 2.2 : 1.8} />
          <span className="truncate max-w-full">{label}</span>
        </button>
      ))}
    </nav>
  );
}
