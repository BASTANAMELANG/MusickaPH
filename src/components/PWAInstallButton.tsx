import { Capacitor } from '@capacitor/core';
import { Download, ExternalLink, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

const FALLBACK_APK_RELEASE_URL = 'https://github.com/BASTANAMELANG/MusickaPH/releases/tag/v1.0.0';

interface ApkManifestInfo {
  url: string;
  versionName: string | null;
}

let cachedApkManifestPromise: Promise<ApkManifestInfo> | null = null;

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function loadApkManifestInfo(): Promise<ApkManifestInfo> {
  if (cachedApkManifestPromise) return cachedApkManifestPromise;

  cachedApkManifestPromise = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch('/version.json', {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          return { url: FALLBACK_APK_RELEASE_URL, versionName: null };
        }
        const data = (await res.json()) as { apkUrl?: unknown; versionName?: unknown };
        const apkUrl = typeof data.apkUrl === 'string' ? data.apkUrl.trim() : '';
        const versionName = typeof data.versionName === 'string' ? data.versionName.trim() : '';
        return {
          url: apkUrl && isSafeHttpUrl(apkUrl) ? apkUrl : FALLBACK_APK_RELEASE_URL,
          versionName: versionName || null,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return { url: FALLBACK_APK_RELEASE_URL, versionName: null };
    }
  })();

  return cachedApkManifestPromise;
}

interface AndroidApkDownloadButtonProps {
  compact?: boolean;
}

export function AndroidApkDownloadButton({ compact = false }: AndroidApkDownloadButtonProps) {
  const [manifest, setManifest] = useState<ApkManifestInfo>({
    url: FALLBACK_APK_RELEASE_URL,
    versionName: null,
  });

  const isNativeApk = typeof window !== 'undefined' && Capacitor.isNativePlatform();

  useEffect(() => {
    if (isNativeApk) return;
    let active = true;
    void loadApkManifestInfo().then((info) => {
      if (active) setManifest(info);
    });
    return () => {
      active = false;
    };
  }, [isNativeApk]);

  if (isNativeApk) return null;

  if (compact) {
    return (
      <a
        href={manifest.url}
        target="_blank"
        rel="noopener noreferrer"
        className="px-3 py-1.5 rounded-full bg-amber-400/15 hover:bg-amber-400/25 border border-amber-300/30 text-amber-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
      >
        <Smartphone size={13} className="text-amber-300" />
        <span>Download APK</span>
      </a>
    );
  }

  return (
    <a
      href={manifest.url}
      target="_blank"
      rel="noopener noreferrer"
      className="w-full rounded-2xl bg-amber-400/10 hover:bg-amber-400/18 border border-amber-300/30 px-4 py-3 flex items-center justify-between gap-3 text-white transition-colors"
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <span className="w-8 h-8 rounded-xl bg-amber-400/20 flex items-center justify-center text-amber-300 shrink-0">
          <Smartphone size={15} />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-white truncate">
            Download Android APK
          </span>
          <span className="block text-[11px] text-amber-200/80 font-mono-num truncate">
            {manifest.versionName ? `v${manifest.versionName} · Direct install` : 'Latest release on GitHub'}
          </span>
        </span>
      </span>
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 shrink-0">
        <Download size={13} />
        <ExternalLink size={11} />
      </span>
    </a>
  );
}

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0'
            : 'px-4 py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-black text-xs font-semibold flex items-center justify-center gap-2 transition-colors w-full'
        }
      >
        <Download size={14} />
        <span>Install Musicka</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0'
              : 'px-4 py-2.5 rounded-xl bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.1] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors w-full'
          }
        >
          <Smartphone size={14} />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install Musicka on iOS"
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-3xl bg-[#141414] border border-white/[0.1] p-6 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">Install on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-full text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]"
                >
                  <X size={16} />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-zinc-300">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-white/[0.1] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Tap the <strong className="text-white inline-flex items-center gap-1">Share <Share size={13} /></strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-white/[0.1] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 rounded-full bg-white text-black text-xs font-semibold hover:bg-zinc-200 transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineBanner({
  forcedOffline = false,
  hasMiniPlayer = false,
}: {
  forcedOffline?: boolean;
  hasMiniPlayer?: boolean;
}) {
  const isOnline = useOnlineStatus();
  if (isOnline && !forcedOffline) return null;

  return (
    <div
      role="status"
      className="fixed left-4 z-[45] flex items-center gap-2 rounded-full bg-amber-400 text-black px-3.5 py-1.5 text-[11px] font-semibold shadow-xl backdrop-blur-md transition-[bottom] duration-200 md:bottom-[96px]"
      style={{
        bottom: hasMiniPlayer
          ? 'calc(148px + env(safe-area-inset-bottom, 0px))'
          : 'calc(80px + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <WifiOff size={13} />
      <span>{forcedOffline ? 'Offline Mode — playing Local Music only' : 'No internet — Local Music ready'}</span>
    </div>
  );
}
