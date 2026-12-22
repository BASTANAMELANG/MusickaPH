import {
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Instagram,
  Keyboard,
  RefreshCw,
  Sliders,
  SlidersHorizontal,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { InstalledAppVersion } from '../services/appUpdate';
import { SUPABASE_SCHEMA_SQL } from '../services/database';
import { getPresetLabel } from '../services/equalizer';
import type {
  AudioQuality,
  CrossfadeSeconds,
  PlayerPreferences,
  StorageCapMb,
} from '../services/playerPrefs';
import type { SupabaseConfig } from '../types/music';
import { AndroidApkDownloadButton, PWAInstallButton } from './PWAInstallButton';

type SettingsTab = 'playback' | 'storage' | 'cloud';

interface SettingsModalProps {
  open: boolean;
  supabaseConfig: SupabaseConfig;
  syncMessage: string | null;
  syncError: string | null;
  likedCount: number;
  playlistCount: number;
  prefs: PlayerPreferences;
  onUpdatePrefs: (next: PlayerPreferences) => void;
  onClose: () => void;
  onOpenShortcuts?: () => void;
  onOpenEqualizer?: () => void;
  onConnectSupabase: (url: string, anonKey: string, pushLocalFirst: boolean) => Promise<void>;
  onDisconnectSupabase: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onExportJson: () => Promise<void>;
  onImportJson: (file: File) => Promise<void>;
  appVersion: InstalledAppVersion;
  isCheckingUpdate: boolean;
  updateStatusMessage: string | null;
  updateStatusTone: 'neutral' | 'success' | 'error' | null;
  onCheckForUpdates: () => Promise<void>;
  onOpenDownloadPage?: () => void;
}

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'playback', label: 'Playback' },
  { id: 'storage', label: 'Storage & Backup' },
  { id: 'cloud', label: 'Cloud Sync' },
];

export function SettingsModal({
  open,
  supabaseConfig,
  syncMessage,
  syncError,
  likedCount,
  playlistCount,
  prefs,
  onUpdatePrefs,
  onClose,
  onOpenShortcuts,
  onOpenEqualizer,
  onConnectSupabase,
  onDisconnectSupabase,
  onSyncNow,
  onExportJson,
  onImportJson,
  appVersion,
  isCheckingUpdate,
  updateStatusMessage,
  updateStatusTone,
  onCheckForUpdates,
  onOpenDownloadPage,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('playback');
  const [url, setUrl] = useState(supabaseConfig.url);
  const [anonKey, setAnonKey] = useState(supabaseConfig.anonKey);
  const [pushLocalFirst, setPushLocalFirst] = useState(true);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);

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

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      await onConnectSupabase(url, anonKey, pushLocalFirst);
      setLocalSuccess('Supabase connected and library synced.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Connection failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      await onDisconnectSupabase();
      setLocalSuccess('Switched to offline localStorage.');
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setBusy(true);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      await onSyncNow();
      setLocalSuccess('Library synced successfully.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setLocalError(null);
    setLocalSuccess(null);
    try {
      await onImportJson(file);
      setLocalSuccess('Library JSON backup imported.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Invalid JSON backup file.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden rounded-3xl bg-[#141414] border border-white/[0.1] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-3 border-b border-white/[0.06] space-y-4 shrink-0">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-white">Settings</h2>
              <p className="text-xs text-[#9CA3AF]">
                {likedCount} liked songs · {playlistCount} playlists ·{' '}
                {supabaseConfig.enabled ? 'Cloud Sync active' : 'Local storage'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="p-2 rounded-full text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]"
            >
              <X size={18} />
            </button>
          </div>

          {/* Tabbed Switcher */}
          <div
            role="tablist"
            aria-label="Settings sections"
            className="flex items-center gap-1 p-1 rounded-full bg-[#0B0B0B] border border-white/[0.07]"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                    active ? 'bg-white text-black' : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {(localError || syncError) && (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
              {localError || syncError}
            </div>
          )}

          {(localSuccess || syncMessage) && !localError && !syncError && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-300">
              {localSuccess || syncMessage}
            </div>
          )}

          {activeTab === 'playback' && (
            <section className="space-y-4">
              <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.07] p-4 space-y-4">
                <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                  <Sliders size={15} className="text-amber-300" />
                  <span>Audio &amp; Playback</span>
                </h3>

                {/* Audio Quality */}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium text-white">Audio Quality</div>
                    <div className="text-[11px] text-[#9CA3AF]">
                      {prefs.audioQuality === 'high'
                        ? 'Best available bitrate (up to 320 kbps)'
                        : 'Lower bandwidth (96 kbps saver)'}
                    </div>
                  </div>
                  <div className="flex items-center p-0.5 rounded-full bg-black/50 border border-white/[0.08] shrink-0">
                    {(['high', 'saver'] as AudioQuality[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onUpdatePrefs({ ...prefs, audioQuality: q })}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                          prefs.audioQuality === q
                            ? 'bg-white text-black'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {q === 'high' ? 'High' : 'Saver'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Crossfade */}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium text-white">Crossfade</div>
                    <div className="text-[11px] text-[#9CA3AF]">Smooth fade between tracks</div>
                  </div>
                  <div className="flex items-center p-0.5 rounded-full bg-black/50 border border-white/[0.08] shrink-0">
                    {([0, 3, 6] as CrossfadeSeconds[]).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onUpdatePrefs({ ...prefs, crossfadeSeconds: sec })}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                          prefs.crossfadeSeconds === sec
                            ? 'bg-white text-black'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {sec === 0 ? 'Off' : `${sec}s`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Offline Mode Toggle */}
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
                  <div className="flex items-center gap-2.5">
                    <WifiOff
                      size={15}
                      className={prefs.offlineMode ? 'text-amber-300' : 'text-[#9CA3AF]'}
                    />
                    <div>
                      <div className="text-xs font-medium text-white">Offline Mode</div>
                      <div className="text-[11px] text-[#9CA3AF]">
                        Play only saved Local Music tracks
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.offlineMode}
                    aria-label="Toggle Offline Mode"
                    onClick={() => onUpdatePrefs({ ...prefs, offlineMode: !prefs.offlineMode })}
                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                      prefs.offlineMode ? 'bg-amber-400' : 'bg-white/[0.14]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-black transition-transform ${
                        prefs.offlineMode ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {onOpenEqualizer && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenEqualizer();
                  }}
                  className="w-full rounded-2xl bg-[#1A1A1A] hover:bg-[#222222] border border-white/[0.07] px-4 py-3.5 flex items-center justify-between text-xs font-medium text-white transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <SlidersHorizontal size={15} className="text-amber-300" />
                    <span>Equalizer</span>
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      prefs.equalizerEnabled
                        ? 'bg-amber-400/15 text-amber-300 border border-amber-300/30'
                        : 'bg-white/[0.07] text-[#9CA3AF]'
                    }`}
                  >
                    {prefs.equalizerEnabled ? getPresetLabel(prefs.equalizerPreset) : 'Off'}
                  </span>
                </button>
              )}

              {onOpenShortcuts && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenShortcuts();
                  }}
                  className="w-full rounded-2xl bg-[#1A1A1A] hover:bg-[#222222] border border-white/[0.07] px-4 py-3.5 flex items-center justify-between text-xs font-medium text-white transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Keyboard size={15} className="text-amber-300" />
                    <span>Keyboard Shortcuts</span>
                  </span>
                  <kbd className="px-2 py-0.5 rounded bg-black/50 border border-white/[0.1] font-mono-num text-[11px] text-[#9CA3AF]">
                    ?
                  </kbd>
                </button>
              )}

              <PWAInstallButton />
              <AndroidApkDownloadButton />
              {!appVersion.isNative && (
                <a
                  href="/download"
                  onClick={(e) => {
                    if (onOpenDownloadPage) {
                      e.preventDefault();
                      onOpenDownloadPage();
                    }
                  }}
                  className="block text-center text-[11px] font-medium text-[#9CA3AF] hover:text-amber-300 transition-colors pt-0.5"
                >
                  Open full download &amp; install guide (/download) →
                </a>
              )}

              {appVersion.isNative && (
                <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.07] px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white">App Updates</div>
                    <div className="text-[11px] text-[#9CA3AF] font-mono-num">
                      Installed: v{appVersion.versionName} ({appVersion.versionCode})
                    </div>
                    {updateStatusMessage && (
                      <div
                        className={`mt-1 text-[11px] ${
                          updateStatusTone === 'success'
                            ? 'text-emerald-300'
                            : updateStatusTone === 'error'
                              ? 'text-amber-300'
                              : 'text-zinc-300'
                        }`}
                      >
                        {updateStatusMessage}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isCheckingUpdate}
                    onClick={() => void onCheckForUpdates()}
                    className="px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-60 border border-white/[0.08] text-[11px] font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw size={12} className={isCheckingUpdate ? 'animate-spin' : ''} />
                    <span>{isCheckingUpdate ? 'Checking...' : 'Check for updates'}</span>
                  </button>
                </div>
              )}
            </section>
          )}

          {activeTab === 'storage' && (
            <section className="space-y-4">
              {/* Storage Cap */}
              <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.07] p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-white">Local Music Storage Cap</div>
                  <div className="text-[11px] text-[#9CA3AF]">
                    Maximum offline IndexedDB cache size
                  </div>
                </div>
                <select
                  aria-label="Local Music storage cap"
                  value={prefs.storageCapMb}
                  onChange={(e) =>
                    onUpdatePrefs({
                      ...prefs,
                      storageCapMb: Number(e.target.value) as StorageCapMb,
                    })
                  }
                  className="px-3 py-1.5 rounded-full bg-black/50 border border-white/[0.1] text-xs font-medium text-white focus:outline-none focus:border-white/30"
                >
                  <option value={250}>250 MB</option>
                  <option value={500}>500 MB</option>
                  <option value={1000}>1 GB</option>
                  <option value={0}>Unlimited</option>
                </select>
              </div>

              {/* JSON Export / Import */}
              <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.07] p-4 space-y-3">
                <h3 className="font-display text-sm font-semibold text-white">
                  JSON Backup &amp; Restore
                </h3>
                <p className="text-xs text-[#9CA3AF]">
                  Export references for your liked songs and playlists, or restore from a previous backup.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void onExportJson()}
                    className="px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white flex items-center gap-2 transition-colors"
                  >
                    <Download size={14} />
                    <span>Export JSON</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => importInputRef.current?.click()}
                    className="px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white flex items-center gap-2 transition-colors"
                  >
                    <Upload size={14} />
                    <span>Import JSON</span>
                  </button>

                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
              </div>
            </section>
          )}

          {activeTab === 'cloud' && (
            <section className="space-y-4">
              {/* Active Storage Summary */}
              <div className="rounded-2xl bg-[#1A1A1A] border border-white/[0.07] p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-white/[0.08] flex items-center justify-center text-white">
                    {supabaseConfig.enabled ? <Cloud size={18} /> : <HardDrive size={18} />}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {supabaseConfig.enabled
                        ? 'Supabase Cloud Sync Active'
                        : 'Offline LocalStorage Active'}
                    </div>
                    <div className="text-xs text-[#9CA3AF] font-mono-num">
                      {likedCount} liked songs · {playlistCount} playlists
                    </div>
                  </div>
                </div>

                {supabaseConfig.enabled && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSync}
                    className="px-3.5 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    Sync Now
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                  <Database size={15} className="text-zinc-400" />
                  <span>Supabase Sync (Optional)</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowSql((prev) => !prev)}
                  className="text-xs font-medium text-amber-300 hover:underline whitespace-nowrap shrink-0"
                >
                  {showSql ? 'Hide SQL Schema' : 'View SQL Schema'}
                </button>
              </div>

              {showSql && (
                <div className="rounded-xl bg-[#0D0D0D] border border-white/[0.08] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-400">
                      Tables: liked_songs, playlists, playlist_tracks
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopySql()}
                      className="px-2.5 py-1 rounded-md bg-white/[0.07] hover:bg-white/[0.12] text-[11px] text-zinc-200 flex items-center gap-1"
                    >
                      {copiedSql ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
                    </button>
                  </div>
                  <pre className="text-[11px] font-mono text-zinc-300 overflow-x-auto leading-relaxed">
                    {SUPABASE_SCHEMA_SQL}
                  </pre>
                </div>
              )}

              <form onSubmit={handleConnect} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Supabase Project URL
                  </label>
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://your-project.supabase.co"
                    className="w-full px-4 py-2.5 rounded-full bg-[#1A1A1A] border border-white/[0.08] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Supabase Anon Key
                  </label>
                  <input
                    type="password"
                    value={anonKey}
                    onChange={(e) => setAnonKey(e.target.value)}
                    placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                    className="w-full px-4 py-2.5 rounded-full bg-[#1A1A1A] border border-white/[0.08] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={pushLocalFirst}
                    onChange={(e) => setPushLocalFirst(e.target.checked)}
                    className="rounded border-white/20 bg-[#1A1A1A] accent-amber-300"
                  />
                  <span>Push existing local playlists &amp; liked songs to Supabase on connect</span>
                </label>

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-5 py-2.5 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-50 text-black text-sm font-semibold transition-colors"
                  >
                    {busy ? 'Connecting...' : supabaseConfig.enabled ? 'Update & Sync' : 'Connect & Sync'}
                  </button>

                  {supabaseConfig.enabled && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDisconnect()}
                      className="px-4 py-2.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-sm font-medium text-zinc-200 transition-colors"
                    >
                      Use LocalStorage Only
                    </button>
                  )}
                </div>
              </form>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-white/[0.06] bg-[#111111] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-[#9CA3AF]">Follow Musicka</span>
          <a
            href="https://www.instagram.com/musickaph/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Follow @musikaph on Instagram"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-xs font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50"
          >
            <Instagram size={14} className="text-amber-300" />
            <span>@musikaph</span>
            <ExternalLink size={11} className="text-[#9CA3AF]" />
          </a>
        </div>
      </div>
    </div>
  );
}
