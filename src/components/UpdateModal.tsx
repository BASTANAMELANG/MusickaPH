import { AlertTriangle, Download, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  type AppUpdateManifest,
  type InstalledAppVersion,
  openExternalApkUrl,
} from '../services/appUpdate';

interface UpdateModalProps {
  open: boolean;
  currentVersion: InstalledAppVersion;
  manifest: AppUpdateManifest | null;
  onDismiss: () => void;
}

export function UpdateModal({
  open,
  currentVersion,
  manifest,
  onDismiss,
}: UpdateModalProps) {
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (!open || !manifest || manifest.mandatory) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, manifest, onDismiss]);

  if (!open || !manifest) return null;

  const handleDownload = async () => {
    setOpening(true);
    try {
      await openExternalApkUrl(manifest.apkUrl);
    } finally {
      setOpening(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={manifest.mandatory ? 'Required update available' : 'Update available'}
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={() => {
        if (!manifest.mandatory) onDismiss();
      }}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-[#141414] border border-white/[0.1] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 space-y-5">
          {/* Header */}
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-300/30 flex items-center justify-center text-amber-300 shrink-0">
              <Download size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-white leading-tight">
                {manifest.mandatory ? 'Required Update Available' : 'Update Available'}
              </h2>
              <p className="mt-1 text-xs text-[#9CA3AF] font-mono-num">
                v{currentVersion.versionName} ({currentVersion.versionCode}) →{' '}
                <span className="text-amber-300 font-semibold">
                  v{manifest.versionName} ({manifest.versionCode})
                </span>
              </p>
            </div>
          </div>

          {manifest.mandatory && (
            <div className="rounded-2xl bg-amber-400/10 border border-amber-300/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle size={15} className="text-amber-300 shrink-0 mt-0.5" />
              <span>
                This update is mandatory. Please install v{manifest.versionName} to continue using
                MusickaPH.
              </span>
            </div>
          )}

          {/* Release Notes */}
          {manifest.notes.length > 0 && (
            <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.07] p-4 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                What&apos;s New
              </div>
              <ul className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {manifest.notes.map((note, idx) => (
                  <li key={`${idx}-${note.slice(0, 24)}`} className="flex items-start gap-2.5 text-xs text-zinc-200 leading-relaxed">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0 mt-1.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
            {!manifest.mandatory && (
              <button
                type="button"
                onClick={onDismiss}
                className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-zinc-200 hover:text-white transition-colors"
              >
                Later
              </button>
            )}
            <button
              type="button"
              disabled={opening}
              onClick={() => void handleDownload()}
              className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Download size={15} />
              <span>{opening ? 'Opening...' : 'Download Update'}</span>
              <ExternalLink size={13} className="opacity-75" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
