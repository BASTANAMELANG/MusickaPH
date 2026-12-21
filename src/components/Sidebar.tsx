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
    `w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
      active
        ? 'bg-[#1A1A1A] text-white border border-white/[0.08]'
        : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.05] border border-transparent'
    }`;

  return (
    <aside className="hidden md:flex flex-col w-[248px] shrink-0 bg-[#050505] border-r border-white/[0.06] h-full select-none">
      {/* Brand Monogram & Wordmark */}
      <div className="px-5 pt-6 pb-5 flex items-center gap-3">
        <div className="w-8 h-8 rounded-full bg-[#1A1A1A] border border-white/[0.12] flex items-center justify-center text-white font-display font-bold text-sm shrink-0">
          M
        </div>
        <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
          Musicka
        </span>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Primary Navigation" className="px-3 space-y-1">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'home' })}
          className={navBtnClass(activeNav.type === 'home')}
        >
          <Home size={17} />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'library' })}
          className={navBtnClass(activeNav.type === 'library')}
        >
          <Library size={17} />
          <span>Library</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'downloads' })}
          className={navBtnClass(activeNav.type === 'downloads')}
        >
          <Download size={17} />
          <span className="flex-1 text-left">Local Music</span>
          <span className="font-mono-num text-xs text-zinc-500">{downloadsCount}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'search' })}
          className={navBtnClass(activeNav.type === 'search')}
        >
          <Search size={17} />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'liked' })}
          className={navBtnClass(activeNav.type === 'liked')}
        >
          <Heart
            size={17}
            className={activeNav.type === 'liked' ? 'text-amber-300' : ''}
            fill={activeNav.type === 'liked' ? 'currentColor' : 'none'}
          />
          <span className="flex-1 text-left">Liked Songs</span>
          <span className="font-mono-num text-xs text-zinc-500">{likedCount}</span>
        </button>
      </nav>

      {/* Custom Playlists Section */}
      <div className="flex-1 min-h-0 flex flex-col mt-5 pt-4 border-t border-white/[0.06]">
        <div className="px-5 pb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Playlists
          </span>
          <button
            type="button"
            onClick={onOpenCreatePlaylist}
            title="Create playlist"
            aria-label="Create new playlist"
            className="w-7 h-7 flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-white hover:bg-[#1A1A1A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <Plus size={15} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 space-y-0.5 pb-4">
          {playlists.length === 0 ? (
            <div className="px-3 py-4 text-xs text-zinc-500 leading-relaxed">
              No playlists yet. Create one in Library or tap the plus icon.
            </div>
          ) : (
            playlists.map((playlist) => {
              const isActive =
                activeNav.type === 'playlist' && activeNav.playlistId === playlist.id;
              return (
                <div
                  key={playlist.id}
                  className={`group flex items-center gap-1 rounded-full pr-1 transition-colors ${
                    isActive
                      ? 'bg-[#1A1A1A] text-white border border-white/[0.08]'
                      : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate({ type: 'playlist', playlistId: playlist.id })}
                    className="flex-1 min-w-0 flex items-center gap-2.5 px-3.5 py-2 text-sm text-left focus-visible:outline-none"
                  >
                    <ListMusic size={15} className="shrink-0 text-zinc-500" />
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
                      className="p-1.5 rounded-full text-[#9CA3AF] hover:text-white transition-colors"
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
                      className="p-1.5 rounded-full text-[#9CA3AF] hover:text-amber-300 transition-colors"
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
      <div className="p-3 border-t border-white/[0.06]">
        <button
          type="button"
          onClick={onOpenSettings}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm font-medium text-[#9CA3AF] hover:text-white hover:bg-[#1A1A1A] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          <Settings size={16} />
          <span className="flex-1 text-left">Settings & Sync</span>
          <span className="text-[11px] text-zinc-500">
            {supabaseEnabled ? 'Cloud' : 'Local'}
          </span>
        </button>
      </div>
    </aside>
  );
}
