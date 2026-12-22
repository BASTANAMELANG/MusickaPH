import { ListMusic, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Playlist } from '../types/music';

interface CreatePlaylistModalProps {
  open: boolean;
  editingPlaylist: Playlist | null;
  onClose: () => void;
  onSubmit: (name: string, description?: string) => Promise<void>;
}

export function CreatePlaylistModal({
  open,
  editingPlaylist,
  onClose,
  onSubmit,
}: CreatePlaylistModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(editingPlaylist?.name || '');
      setDescription(editingPlaylist?.description || '');
    }
  }, [open, editingPlaylist]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSubmit(name.trim(), description.trim() || undefined);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingPlaylist ? 'Rename Playlist' : 'Create Playlist'}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#141414] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-white">
            {editingPlaylist ? 'Rename Playlist' : 'Create Playlist'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-full text-[#9CA3AF] hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              Playlist Name
            </label>
            <input
              type="text"
              autoFocus
              required
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Late Night Focus"
              className="w-full px-4 py-2.5 rounded-full bg-[#1A1A1A] border border-white/[0.08] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
            />
          </div>

          {!editingPlaylist && (
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Description (optional)
              </label>
              <input
                type="text"
                maxLength={140}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Notes or mood for this mix"
                className="w-full px-4 py-2.5 rounded-full bg-[#1A1A1A] border border-white/[0.08] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
              />
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-sm font-medium text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="px-5 py-2 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-50 text-sm font-semibold text-black"
            >
              {saving ? 'Saving...' : editingPlaylist ? 'Save Name' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface MobilePlaylistsSheetProps {
  open: boolean;
  playlists: Playlist[];
  activePlaylistId?: string;
  onClose: () => void;
  onSelectPlaylist: (playlistId: string) => void;
  onCreatePlaylist: () => void;
  onRenamePlaylist: (playlist: Playlist) => void;
  onDeletePlaylist: (playlist: Playlist) => void;
}

export function MobilePlaylistsSheet({
  open,
  playlists,
  activePlaylistId,
  onClose,
  onSelectPlaylist,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
}: MobilePlaylistsSheetProps) {
  if (!open) return null;

  return (
    <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end">
      <div className="fixed inset-0 bg-black/65" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 rounded-t-3xl bg-[#141414] border-t border-white/[0.1] max-h-[75vh] flex flex-col">
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto my-3" />
        <div className="px-5 pb-3 border-b border-white/[0.06] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-white">Your Playlists</h2>
          <button
            type="button"
            onClick={() => {
              onClose();
              onCreatePlaylist();
            }}
            className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-semibold flex items-center gap-1"
          >
            <Plus size={14} />
            <span>New</span>
          </button>
        </div>

        <div className="overflow-y-auto p-3 space-y-1">
          {playlists.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-400">
              No custom playlists yet. Tap New to create one.
            </div>
          ) : (
            playlists.map((pl) => {
              const active = activePlaylistId === pl.id;
              return (
                <div
                  key={pl.id}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 ${
                    active ? 'bg-white/[0.09] text-white' : 'text-zinc-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPlaylist(pl.id);
                      onClose();
                    }}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left py-1"
                  >
                    <ListMusic size={18} className="text-zinc-400 shrink-0" />
                    <span className="text-sm font-medium truncate">{pl.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRenamePlaylist(pl);
                    }}
                    aria-label={`Rename ${pl.name}`}
                    className="p-2 text-zinc-400 hover:text-white"
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePlaylist(pl)}
                    aria-label={`Delete ${pl.name}`}
                    className="p-2 text-zinc-400 hover:text-rose-400"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
