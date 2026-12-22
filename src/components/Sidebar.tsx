import {
  Download,
  Heart,
  Home,
  Library,
  ListMusic,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import appIcon from '../../assets/icon.png';
import type { NavSection, Playlist } from '../types/music';

interface SidebarProps {
  activeNav: NavSection;
  onNavigate: (nav: NavSection) => void;
  playlists: Playlist[];
  likedCount: number;
  downloadsCount: number;
  supabaseEnabled: boolean;
  onOpenCreatePlaylist: () => void;
  onOpenRenamePlaylist: (playlist: Playlist) => void;
  onDeletePlaylist: (playlist: Playlist) => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  activeNav,
  onNavigate,
  playlists,
  likedCount,
  downloadsCount,
  supabaseEnabled,
  onOpenCreatePlaylist,
  onOpenRenamePlaylist,
  onDeletePlaylist,
  onOpenSettings,
}: SidebarProps) {
  const navBtnClass = (active: boolean) =>
    `w-full flex items-center gap-3 px-3 py-2.5 rounded-[6px] text-sm font-medium transition-colors whitespace-nowrap shrink-0 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60 ${
      active
        ? 'bg-[#1F1A17] text-[#F5EFE6] border-[#332A24]'
        : 'text-[#B5A89B] hover:text-[#F5EFE6] hover:bg-[#1F1A17]/60 border-transparent'
    }`;

  return (
    <aside className="hidden md:flex flex-col w-[248px] shrink-0 bg-[#14110F] border-r border-[#332A24] h-full pb-[76px] select-none">
      {/* Brand Lockup */}
      <div className="px-5 pt-6 pb-5 flex items-center gap-3">
        <div className="w-9 h-9 rounded-[6px] bg-[#1F1A17] border border-[#332A24] flex items-center justify-center overflow-hidden shrink-0">
          <img
            src={appIcon}
            alt="MusickaPH logo"
            className="w-full h-full object-contain scale-[1.28]"
          />
        </div>
        <div className="min-w-0">
          <span className="block font-display text-lg font-extrabold tracking-tight text-[#F5EFE6] leading-none whitespace-nowrap">
            MusickaPH
          </span>
          <span className="block text-[9px] uppercase tracking-[0.14em] text-[#B5A89B] mt-1 whitespace-nowrap">
            Pinoy Sound Archive
          </span>
        </div>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Primary Navigation" className="px-3 space-y-1">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'home' })}
          className={navBtnClass(activeNav.type === 'home')}
        >
          <Home size={17} className={activeNav.type === 'home' ? 'text-[#E05A47]' : ''} />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'library' })}
          className={navBtnClass(activeNav.type === 'library')}
        >
          <Library size={17} className={activeNav.type === 'library' ? 'text-[#E05A47]' : ''} />
          <span>Library</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'downloads' })}
          className={navBtnClass(activeNav.type === 'downloads')}
        >
          <Download size={17} className={activeNav.type === 'downloads' ? 'text-[#E05A47]' : ''} />
          <span className="flex-1 text-left">Local Music</span>
          <span className="font-mono-num text-xs text-[#B5A89B]">{downloadsCount}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'search' })}
          className={navBtnClass(activeNav.type === 'search')}
        >
          <Search size={17} className={activeNav.type === 'search' ? 'text-[#E05A47]' : ''} />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'liked' })}
          className={navBtnClass(activeNav.type === 'liked')}
        >
          <Heart
            size={17}
            className={activeNav.type === 'liked' ? 'text-[#E05A47]' : ''}
            fill={activeNav.type === 'liked' ? 'currentColor' : 'none'}
          />
          <span className="flex-1 text-left">Liked Songs</span>
          <span className="font-mono-num text-xs text-[#B5A89B]">{likedCount}</span>
        </button>
      </nav>

      {/* Custom Playlists Section */}
      <div className="flex-1 min-h-0 flex flex-col mt-5 pt-4 border-t border-[#332A24]">
        <div className="px-5 pb-2 flex items-center justify-between">
          <span className="font-mono-num text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B5A89B]">
            Playlists
          </span>
          <button
            type="button"
            onClick={onOpenCreatePlaylist}
            title="Create playlist"
            aria-label="Create new playlist"
            className="w-7 h-7 flex items-center justify-center rounded-[6px] text-[#B5A89B] hover:text-[#F5EFE6] hover:bg-[#1F1A17] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
          >
            <Plus size={15} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 space-y-0.5 pb-4">
          {playlists.length === 0 ? (
            <div className="px-3 py-4 text-xs text-[#B5A89B] leading-relaxed">
              No playlists yet. Create one in Library or tap the plus icon.
            </div>
          ) : (
            playlists.map((playlist) => {
              const isActive =
                activeNav.type === 'playlist' && activeNav.playlistId === playlist.id;
              return (
                <div
                  key={playlist.id}
                  className={`group flex items-center gap-1 rounded-[6px] pr-1 border transition-colors ${
                    isActive
                      ? 'bg-[#1F1A17] text-[#F5EFE6] border-[#332A24]'
                      : 'text-[#B5A89B] hover:text-[#F5EFE6] hover:bg-[#1F1A17]/60 border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'playlist', playlistId: playlist.id })}
                    className="flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 text-sm text-left focus-visible:outline-none"
                  >
                    <ListMusic
                      size={15}
                      className={`shrink-0 ${isActive ? 'text-[#E05A47]' : 'text-[#B5A89B]'}`}
                    />
                    <span className="truncate">{playlist.name}</span>
                  </button>

                  <div className="flex items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenRenamePlaylist(playlist);
                      }}
                      title="Rename playlist"
                      aria-label={`Rename ${playlist.name}`}
                      className="p-1.5 rounded-[4px] text-[#B5A89B] hover:text-[#F5EFE6] transition-colors"
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePlaylist(playlist);
                      }}
                      title="Delete playlist"
                      aria-label={`Delete ${playlist.name}`}
                      className="p-1.5 rounded-[4px] text-[#B5A89B] hover:text-[#E05A47] transition-colors"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom Settings Trigger */}
      <div className="p-3 border-t border-[#332A24]">
        <button
          type="button"
          onClick={onOpenSettings}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-[6px] text-sm font-medium text-[#B5A89B] hover:text-[#F5EFE6] hover:bg-[#1F1A17] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47]/60"
        >
          <Settings size={16} />
          <span className="flex-1 text-left">Settings &amp; Sync</span>
          <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#B5A89B]">
            {supabaseEnabled ? 'Cloud' : 'Local'}
          </span>
        </button>
      </div>
    </aside>
  );
}
