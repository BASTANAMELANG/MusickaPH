import { AlertTriangle, Download, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import {
  type AppUpdateManifest,
  type InstalledAppVersion,
  openExternalApkUrl,
} from '../services/appUpdate';

interface UpdateModalProps {
  open: boolean;
  currentVersion: InstalledAppVersion;
  manifest: AppUpdateManifest | null;
  onDismiss?: () => void;
}

export function UpdateModal({
  open,
  currentVersion,
  manifest,
}: UpdateModalProps) {
  const [opening, setOpening] = useState(false);

  if (!open || !manifest) return null;

  const handleDownload = async () => {
    setOpening(true);
    try {
      const targetUrl = manifest.downloadPageUrl || manifest.apkUrl;
      await openExternalApkUrl(targetUrl);
    } finally {
      setOpening(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Required update available"
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm"
    >
      <div
        className="w-full max-w-md rounded-3xl bg-[#141414] border border-amber-300/30 shadow-2xl overflow-hidden"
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
                Required Update Available
              </h2>
              <p className="mt-1 text-xs text-[#9CA3AF] font-mono-num">
                Installed: v{currentVersion.versionName} ({currentVersion.versionCode}) →{' '}
                <span className="text-amber-300 font-semibold">
                  v{manifest.versionName} ({manifest.versionCode})
                </span>
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-amber-400/10 border border-amber-300/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-200">
            <AlertTriangle size={15} className="text-amber-300 shrink-0 mt-0.5" />
            <span>
              This update is required to continue using MusickaPH. Please install v
              {manifest.versionName} now.
            </span>
          </div>

          {/* Release Notes */}
          {manifest.notes.length > 0 && (
            <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.07] p-4 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                What&apos;s New
              </div>
              <ul className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {manifest.notes.map((note, idx) => (
                  <li
                    key={`${idx}-${note.slice(0, 24)}`}
                    className="flex items-start gap-2.5 text-xs text-zinc-200 leading-relaxed"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0 mt-1.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Signature mismatch guidance */}
          <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-[11px] text-zinc-300 leading-relaxed">
            If Android shows a <span className="text-white font-semibold">signature mismatch</span>{' '}
            or &ldquo;App not installed&rdquo;, export your playlists/favorites backup in{' '}
            <span className="text-white font-medium">Settings → Storage</span>, uninstall the older{' '}
            <span className="font-mono">v2.0.0b</span> APK, then install this update.
          </div>

          {/* Force-update action only */}
          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={opening}
              onClick={() => void handleDownload()}
              className="w-full px-5 py-3 rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Download size={15} />
              <span>{opening ? 'Opening...' : 'Update Now'}</span>
              <ExternalLink size={13} className="opacity-75" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
