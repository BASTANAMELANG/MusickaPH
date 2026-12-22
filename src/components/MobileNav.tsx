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
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 px-2 bg-[#14110F] border-t border-[#332A24] grid grid-cols-4 items-center gap-1"
      style={{
        height: 'calc(58px + env(safe-area-inset-bottom, 0px))',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {items.map(({ key, label, active, icon: Icon, onClick }) => (
        <button
          key={key}
          type="button"
          onClick={onClick}
          aria-current={active ? 'page' : undefined}
          className={`h-[44px] px-1 rounded-[6px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 ${
            active
              ? 'bg-[#1F1A17] text-[#F5EFE6]'
              : 'text-[#B5A89B] hover:text-[#F5EFE6]'
          }`}
        >
          <Icon
            size={17}
            strokeWidth={active ? 2.2 : 1.8}
            className={active ? 'text-[#E05A47]' : ''}
          />
          <span className="truncate max-w-full">{label}</span>
        </button>
      ))}
    </nav>
  );
}
