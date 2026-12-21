import { FileText, Loader2, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { musicSource } from '../services/musicSource';
import type { Track } from '../types/music';

interface ImportPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onImportTracks: (playlistName: string, tracks: Track[]) => Promise<void>;
  onOpenBackupSettings: () => void;
}

function parseTrackLines(raw: string): string[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const queries: string[] = [];
  for (const line of lines) {
    if (/^#EXTM3U/i.test(line)) continue;
    if (/^#EXTINF:/i.test(line)) {
      const commaIdx = line.indexOf(',');
      if (commaIdx !== -1) {
        const label = line.slice(commaIdx + 1).trim();
        if (label) queries.push(label);
      }
      continue;
    }
    if (line.startsWith('#') || /^https?:\/\//i.test(line)) continue;
    // Strip CSV quotes & split first 2 columns if CSV header/rows
    if (line.includes(',')) {
      const cols = line
        .split(',')
        .map((c) => c.replace(/^["']|["']$/g, '').trim())
        .filter(Boolean);
      if (
        cols.length >= 2 &&
        /^(title|track|song|name)$/i.test(cols[0]) &&
        /^(artist|performer|singer)/i.test(cols[1])
      ) {
        continue;
      }
      queries.push(cols.slice(0, 2).join(' '));
    } else {
      queries.push(line);
    }
  }
  return queries.slice(0, 40);
}

export function ImportPlaylistModal({
  open,
  onClose,
  onImportTracks,
  onOpenBackupSettings,
}: ImportPlaylistModalProps) {
  const [name, setName] = useState('Imported Playlist');
  const [rawText, setRawText] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawText(text);
      const baseName = file.name.replace(/\.(m3u8?|csv|txt)$/i, '').trim();
      if (baseName) setName(baseName);
      setError(null);
    } catch {
      setError('Could not read the selected file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const queries = parseTrackLines(rawText);
    if (queries.length === 0) {
      setError('Paste one "Song - Artist" per line, or upload a .m3u / .csv file.');
      return;
    }

    setBusy(true);
    setError(null);
    const matched: Track[] = [];
    const seen = new Set<string>();

    try {
      for (let i = 0; i < queries.length; i += 4) {
        const batch = queries.slice(i, i + 4);
        setProgress(`Matching tracks ${Math.min(i + batch.length, queries.length)} / ${queries.length}...`);
        const results = await Promise.all(
          batch.map((q) => musicSource.searchTracks(q, 2).then((r) => r.tracks[0] || null).catch(() => null))
        );
        for (const t of results) {
          if (t && !seen.has(t.track_id)) {
            seen.add(t.track_id);
            matched.push(t);
          }
        }
      }

      if (matched.length === 0) {
        setError('No matching tracks were found in the catalog.');
        setBusy(false);
        setProgress('');
        return;
      }

      setProgress('Saving playlist...');
      await onImportTracks(name.trim() || 'Imported Playlist', matched);
      setRawText('');
      setProgress('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import playlist.');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import Playlist"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-[#141414] border border-white/[0.1] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Import Playlist</h2>
            <p className="text-xs text-[#9CA3AF]">
              Paste tracks or upload a .m3u / .csv / .txt list (up to 40 tracks)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-2 rounded-full text-[#9CA3AF] hover:text-white hover:bg-white/[0.08]"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="import-playlist-name" className="text-xs font-medium text-[#9CA3AF]">
              Playlist name
            </label>
            <input
              id="import-playlist-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#1A1A1A] border border-white/[0.08] text-sm text-white placeholder:text-[#6B7280] focus:outline-none focus:border-white/30"
              placeholder="My Imported Mix"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="import-playlist-lines" className="text-xs font-medium text-[#9CA3AF]">
                Track list
              </label>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="text-xs text-amber-300 hover:text-amber-200 font-medium flex items-center gap-1"
              >
                <Upload size={12} />
                <span>Load .m3u / .csv</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".m3u,.m3u8,.csv,.txt,text/plain"
                onChange={(e) => void handleFilePick(e)}
                className="hidden"
              />
            </div>
            <textarea
              id="import-playlist-lines"
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={'Pasilyo - SunKissed Lola\nUhaw - Dilaw\nPalagi - TJ Monterde'}
              className="w-full rounded-xl bg-[#1A1A1A] border border-white/[0.08] p-3.5 text-sm text-white placeholder:text-[#6B7280] focus:outline-none focus:border-white/30 resize-none font-mono-num"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/25 px-3.5 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBackupSettings();
              }}
              className="text-xs text-[#9CA3AF] hover:text-white flex items-center gap-1.5"
            >
              <FileText size={13} />
              <span>Restore JSON backup</span>
            </button>

            <button
              type="submit"
              disabled={busy || !rawText.trim()}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-40 text-black text-xs font-semibold flex items-center gap-2 transition-colors"
            >
              {busy && <Loader2 size={14} className="animate-spin" />}
              <span>{busy ? progress || 'Importing...' : 'Match & Create'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
