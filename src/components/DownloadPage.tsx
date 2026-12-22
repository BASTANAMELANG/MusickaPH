import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import appIcon from '../../assets/icon.png';
import { PWAInstallButton } from './PWAInstallButton';

const FALLBACK_RELEASE_URL = 'https://github.com/BASTANAMELANG/MusickaPH/releases/latest';
const GITHUB_LATEST_RELEASE_API =
  'https://api.github.com/repos/BASTANAMELANG/MusickaPH/releases/latest';

interface VersionManifest {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  notes: string[];
  mandatory: boolean;
  sha256: string | null;
}

type DetectedPlatform = 'android' | 'ios' | 'desktop';

function detectPlatform(): DetectedPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  ) {
    return 'ios';
  }
  return 'desktop';
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

interface DownloadPageProps {
  onBackToApp: () => void;
}

export function DownloadPage({ onBackToApp }: DownloadPageProps) {
  const platform = useMemo(() => detectPlatform(), []);
  const [manifest, setManifest] = useState<VersionManifest>({
    versionCode: 11,
    versionName: '1.3.5',
    apkUrl: FALLBACK_RELEASE_URL,
    notes: [],
    mandatory: false,
    sha256: null,
  });
  const [loading, setLoading] = useState(true);
  const [usingFallback, setUsingFallback] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'sha256' | 'release' | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const cacheBust = Date.now();

    const loadRelease = async () => {
      let versionJsonData: Record<string, unknown> | null = null;
      try {
        const res = await fetch(`/version.json?t=${cacheBust}`, {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (res.ok) {
          versionJsonData = (await res.json()) as Record<string, unknown>;
        }
      } catch (err) {
        console.warn('[DownloadPage] version.json fetch failed:', err);
      }

      try {
        const ghRes = await fetch(`${GITHUB_LATEST_RELEASE_API}?t=${cacheBust}`, {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json' },
          signal: controller.signal,
        });
        if (ghRes.ok) {
          const gh = (await ghRes.json()) as {
            tag_name?: string;
            body?: string;
            html_url?: string;
            assets?: Array<{ name?: string; browser_download_url?: string }>;
          };
          if (!active) return;

          const tagVersion = (gh.tag_name || '').trim().replace(/^v/i, '');
          const apkAsset = (gh.assets || []).find(
            (a) =>
              typeof a.name === 'string' &&
              a.name.toLowerCase().endsWith('.apk') &&
              typeof a.browser_download_url === 'string' &&
              isSafeHttpUrl(a.browser_download_url)
          );
          const ghNotes =
            typeof gh.body === 'string'
              ? gh.body
                  .split(/\r?\n/)
                  .map((line) => line.replace(/^[-*•]\s*/, '').trim())
                  .filter(Boolean)
                  .slice(0, 10)
              : [];
          const fallbackCode =
            typeof versionJsonData?.versionCode === 'number' &&
            Number.isFinite(versionJsonData.versionCode)
              ? Math.floor(versionJsonData.versionCode)
              : 11;
          const fallbackSha =
            typeof versionJsonData?.sha256 === 'string' && versionJsonData.sha256.trim()
              ? versionJsonData.sha256.trim()
              : null;

          const resolvedUrl =
            apkAsset?.browser_download_url ||
            (typeof versionJsonData?.apkUrl === 'string' &&
            isSafeHttpUrl(versionJsonData.apkUrl.trim())
              ? versionJsonData.apkUrl.trim()
              : gh.html_url || FALLBACK_RELEASE_URL);

          setManifest({
            versionCode: fallbackCode,
            versionName:
              tagVersion ||
              (typeof versionJsonData?.versionName === 'string' &&
              versionJsonData.versionName.trim()
                ? versionJsonData.versionName.trim()
                : '1.3.5'),
            apkUrl: resolvedUrl,
            notes:
              ghNotes.length > 0
                ? ghNotes
                : Array.isArray(versionJsonData?.notes)
                  ? versionJsonData.notes.filter(
                      (n): n is string => typeof n === 'string' && Boolean(n.trim())
                    )
                  : [],
            mandatory: Boolean(versionJsonData?.mandatory),
            sha256: fallbackSha,
          });
          setUsingFallback(resolvedUrl === FALLBACK_RELEASE_URL);
          return;
        }
        console.warn(`[DownloadPage] GitHub Releases API HTTP ${ghRes.status}`);
      } catch (err) {
        console.warn('[DownloadPage] GitHub Releases API fetch failed:', err);
      }

      if (!active) return;
      if (versionJsonData) {
        const apkUrl =
          typeof versionJsonData.apkUrl === 'string' &&
          isSafeHttpUrl(versionJsonData.apkUrl.trim())
            ? versionJsonData.apkUrl.trim()
            : FALLBACK_RELEASE_URL;
        setManifest({
          versionCode:
            typeof versionJsonData.versionCode === 'number' &&
            Number.isFinite(versionJsonData.versionCode)
              ? Math.floor(versionJsonData.versionCode)
              : 11,
          versionName:
            typeof versionJsonData.versionName === 'string' &&
            versionJsonData.versionName.trim()
              ? versionJsonData.versionName.trim()
              : '1.3.5',
          apkUrl,
          notes: Array.isArray(versionJsonData.notes)
            ? versionJsonData.notes.filter(
                (n): n is string => typeof n === 'string' && Boolean(n.trim())
              )
            : [],
          mandatory: Boolean(versionJsonData.mandatory),
          sha256:
            typeof versionJsonData.sha256 === 'string' && versionJsonData.sha256.trim()
              ? versionJsonData.sha256.trim()
              : null,
        });
        setUsingFallback(apkUrl === FALLBACK_RELEASE_URL);
      } else {
        setUsingFallback(true);
      }
    };

    void loadRelease().finally(() => {
      clearTimeout(timer);
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const handleCopy = async (value: string, key: 'sha256' | 'release') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const platformLabel =
    platform === 'android' ? 'Android' : platform === 'ios' ? 'iPhone / iPad' : 'Desktop';

  return (
    <div
      className="min-h-screen w-full bg-[#000000] text-white"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'calc(40px + env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      <div className="max-w-3xl mx-auto px-4 sm:px-8 pt-6 pb-10 space-y-8">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#161616] hover:bg-[#222222] border border-white/[0.08] text-xs font-medium text-zinc-200 hover:text-white transition-colors"
          >
            <ArrowLeft size={14} />
            <span>Back to Musicka</span>
          </button>

          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-[#1F1A17] border border-[#332A24] flex items-center justify-center overflow-hidden shrink-0">
              <img
                src={appIcon}
                alt="MusickaPH logo"
                className="w-full h-full object-contain scale-[1.28]"
              />
            </div>
            <span className="font-display font-bold text-sm tracking-tight text-[#F5EFE6]">
              MusickaPH
            </span>
          </div>
        </header>

        {/* Hero Section */}
        <section
          className="rounded-3xl border border-white/[0.09] p-6 sm:p-8 space-y-5"
          style={{
            backgroundImage:
              'linear-gradient(135deg, #241A0F 0%, #131315 55%, #0D1117 100%)',
          }}
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/30 text-amber-200 text-[11px] font-semibold">
            <Sparkles size={12} className="text-amber-300" />
            <span>
              {loading
                ? 'Checking latest release...'
                : `v${manifest.versionName} (Build ${manifest.versionCode})`}
            </span>
            <span aria-hidden="true" className="text-amber-300/40">
              ·
            </span>
            <span>Detected: {platformLabel}</span>
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Get MusickaPH on your device
            </h1>
            <p className="text-sm text-[#9CA3AF] max-w-xl leading-relaxed">
              Stream music with background playback, lockscreen controls, synchronized lyrics,
              offline downloads, and a built-in equalizer.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <a
              href={manifest.apkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-6 py-3 rounded-full bg-amber-400 hover:bg-amber-300 text-black text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-[0_10px_28px_rgba(251,191,36,0.25)]"
            >
              <Download size={16} />
              <span>Download Android APK</span>
              <ExternalLink size={13} className="opacity-75" />
            </a>

            <a
              href={FALLBACK_RELEASE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 py-3 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>GitHub Release</span>
              <ExternalLink size={13} className="opacity-70" />
            </a>
          </div>

          {usingFallback && (
            <p className="text-[11px] text-amber-200/80">
              Using the GitHub Releases page fallback. Check your connection if direct download
              details did not load.
            </p>
          )}
        </section>

        {/* Platform-Specific Install Options */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Android Card */}
          <div
            className={`rounded-3xl border p-5 space-y-3 ${
              platform === 'android'
                ? 'bg-[#16130E] border-amber-300/45 ring-1 ring-amber-300/20'
                : 'bg-[#121212] border-white/[0.07]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-300/25 flex items-center justify-center text-amber-300">
                  <Smartphone size={17} />
                </div>
                <h2 className="font-display text-base font-bold text-white">Android App (APK)</h2>
              </div>
              {platform === 'android' && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-200 text-[10px] font-semibold uppercase tracking-wider">
                  Recommended
                </span>
              )}
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Full native Capacitor app with background audio, notification &amp; lockscreen
              controls, edge-to-edge display, and in-app update prompts.
            </p>
            <a
              href={manifest.apkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-black text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Download size={14} />
              <span>Download APK v{manifest.versionName}</span>
            </a>
          </div>

          {/* Web / iOS / Desktop PWA Card */}
          <div
            className={`rounded-3xl border p-5 space-y-3 ${
              platform === 'ios' || platform === 'desktop'
                ? 'bg-[#14171B] border-amber-300/35 ring-1 ring-amber-300/15'
                : 'bg-[#121212] border-white/[0.07]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/[0.08] border border-white/[0.1] flex items-center justify-center text-white">
                  {platform === 'ios' ? <Share size={16} /> : <Laptop size={17} />}
                </div>
                <h2 className="font-display text-base font-bold text-white">
                  {platform === 'ios' ? 'iOS Web App (PWA)' : 'Desktop / Web App (PWA)'}
                </h2>
              </div>
              {(platform === 'ios' || platform === 'desktop') && (
                <span className="px-2.5 py-0.5 rounded-full bg-white/[0.12] text-white text-[10px] font-semibold uppercase tracking-wider">
                  Recommended
                </span>
              )}
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              {platform === 'ios'
                ? 'On iPhone or iPad, open MusickaPH in Safari, tap Share, then choose "Add to Home Screen".'
                : 'Install directly from Chrome, Edge, or Brave for an app-like window with offline Local Music support.'}
            </p>
            <PWAInstallButton />
          </div>
        </section>

        {/* Release Notes */}
        {manifest.notes.length > 0 && (
          <section className="rounded-3xl bg-[#121212] border border-white/[0.07] p-6 space-y-3.5">
            <h2 className="font-display text-base font-bold text-white">
              Release Notes · v{manifest.versionName}
            </h2>
            <ul className="space-y-2">
              {manifest.notes.map((note, idx) => (
                <li
                  key={`${idx}-${note.slice(0, 24)}`}
                  className="flex items-start gap-2.5 text-sm text-zinc-200 leading-relaxed"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0 mt-2" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Android Sideload Guide */}
        <section className="rounded-3xl bg-[#121212] border border-white/[0.07] p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck size={18} className="text-amber-300 shrink-0" />
            <h2 className="font-display text-base font-bold text-white">
              How to install on Android (sideload guide)
            </h2>
          </div>
          <ol className="space-y-3 text-sm text-zinc-300">
            {[
              'Tap "Download Android APK" above to save the APK file.',
              'Open the downloaded file from your browser or Files app.',
              'If prompted, allow your browser/Files app to "Install unknown apps".',
              'Tap Install, then open MusickaPH and allow notifications for lockscreen controls.',
            ].map((step, i) => (
              <li key={step} className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-white/[0.08] border border-white/[0.1] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 font-mono-num">
                  {i + 1}
                </span>
                <span className="leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </section>

        {/* Verification / Copyable Release & SHA-256 */}
        <section className="rounded-3xl bg-[#121212] border border-white/[0.07] p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Release Link
              </div>
              <div className="text-xs font-mono text-zinc-300 truncate mt-0.5">
                {manifest.apkUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy(manifest.apkUrl, 'release')}
              className="self-start sm:self-auto px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors shrink-0"
            >
              {copiedKey === 'release' ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
              <span>{copiedKey === 'release' ? 'Copied' : 'Copy Link'}</span>
            </button>
          </div>

          {manifest.sha256 && (
            <div className="pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  SHA-256 Checksum
                </div>
                <div className="text-xs font-mono text-zinc-300 truncate mt-0.5">
                  {manifest.sha256}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(manifest.sha256!, 'sha256')}
                className="self-start sm:self-auto px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors shrink-0"
              >
                {copiedKey === 'sha256' ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
                <span>{copiedKey === 'sha256' ? 'Copied' : 'Copy SHA-256'}</span>
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
