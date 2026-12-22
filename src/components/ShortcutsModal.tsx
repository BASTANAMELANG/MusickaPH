import { Keyboard, X } from 'lucide-react';
import { useEffect } from 'react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: ['Space'], description: 'Play or pause current track' },
  { keys: ['←'], description: 'Seek backward 10 seconds' },
  { keys: ['→'], description: 'Seek forward 10 seconds' },
  { keys: ['M'], description: 'Toggle mute' },
  { keys: ['?'], description: 'Open keyboard shortcuts' },
  { keys: ['Esc'], description: 'Close active overlay, menu, or player' },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[#141414] border border-white/[0.12] p-6 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Keyboard size={17} className="text-amber-300" />
            <h2 className="font-display text-base font-bold text-white">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="p-1.5 rounded-full text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]"
          >
            <X size={16} />
          </button>
        </div>

        <ul className="divide-y divide-white/[0.06]">
          {SHORTCUTS.map((item) => (
            <li key={item.description} className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-xs text-zinc-300">{item.description}</span>
              <div className="flex items-center gap-1 shrink-0">
                {item.keys.map((k) => (
                  <kbd
                    key={k}
                    className="px-2 py-1 rounded-lg bg-[#1E1E1E] border border-white/[0.12] text-[11px] font-mono-num text-white"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
