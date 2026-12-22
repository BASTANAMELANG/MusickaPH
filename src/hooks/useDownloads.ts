import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearAllOfflineTracks,
  deleteOfflineTrack,
  fetchAndStoreOfflineTrack,
  getAllOfflineTracks,
  getOfflineAudioUrl,
} from '../services/offlineStorage';
import type { OfflineTrackRecord, Track } from '../types/music';

export function useDownloads(storageCapMb = 0) {
  const [downloads, setDownloads] = useState<OfflineTrackRecord[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);

  const inFlightRef = useRef<Set<string>>(new Set());

  const refreshDownloads = useCallback(async () => {
    setIsLoading(true);
    try {
      const list = await getAllOfflineTracks();
      setDownloads(list);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshDownloads();
  }, [refreshDownloads]);

  const downloadedIds = useMemo(
    () => new Set(downloads.map((item) => item.track_id)),
    [downloads]
  );

  const totalBytes = useMemo(
    () => downloads.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
    [downloads]
  );

  const isTrackDownloaded = useCallback(
    (trackId: string) => downloadedIds.has(trackId),
    [downloadedIds]
  );

  const isTrackDownloading = useCallback(
    (trackId: string) => downloadingIds.has(trackId),
    [downloadingIds]
  );

  const downloadTrack = useCallback(
    async (
      track: Track,
      isAutoCached = false
    ): Promise<{ ok: boolean; record?: OfflineTrackRecord; error?: string }> => {
      if (downloadedIds.has(track.track_id)) {
        return { ok: true };
      }
      if (inFlightRef.current.has(track.track_id)) {
        return { ok: false };
      }
      if (storageCapMb > 0 && totalBytes >= storageCapMb * 1024 * 1024) {
        return {
          ok: false,
          error: `Local Music storage cap (${storageCapMb} MB) reached. Raise cap in Settings or remove downloads.`,
        };
      }

      inFlightRef.current.add(track.track_id);
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.add(track.track_id);
        return next;
      });

      try {
        const { record, error } = await fetchAndStoreOfflineTrack(track, isAutoCached);
        if (error || !record) {
          return { ok: false, error: error || 'Failed to download track.' };
        }

        setDownloads((prev) => {
          const filtered = prev.filter((d) => d.track_id !== record.track_id);
          return [record, ...filtered];
        });
        return { ok: true, record };
      } finally {
        inFlightRef.current.delete(track.track_id);
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.track_id);
          return next;
        });
      }
    },
    [downloadedIds, storageCapMb, totalBytes]
  );

  const downloadPlaylistTracks = useCallback(
    async (tracks: Track[]) => {
      const pending = tracks.filter((t) => !downloadedIds.has(t.track_id));
      let downloadedCount = 0;
      let failedCount = 0;
      let firstError: string | undefined;

      for (const track of pending) {
        const result = await downloadTrack(track, false);
        if (result.ok) {
          downloadedCount += 1;
        } else if (result.error) {
          failedCount += 1;
          if (!firstError) firstError = result.error;
        }
      }

      return { downloadedCount, failedCount, firstError };
    },
    [downloadTrack, downloadedIds]
  );

  const deleteDownload = useCallback(async (trackId: string) => {
    await deleteOfflineTrack(trackId);
    setDownloads((prev) => prev.filter((item) => item.track_id !== trackId));
  }, []);

  const clearAllDownloads = useCallback(async () => {
    await clearAllOfflineTracks();
    setDownloads([]);
  }, []);

  return {
    downloads,
    downloadedIds,
    downloadingIds,
    totalBytes,
    isLoading,
    isTrackDownloaded,
    isTrackDownloading,
    downloadTrack,
    downloadPlaylistTracks,
    deleteDownload,
    clearAllDownloads,
    getOfflineAudioUrl,
  };
}
