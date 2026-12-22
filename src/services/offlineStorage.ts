import { isConfiguredApiUrl, isDocumentSameOriginUrl } from '../config/api';
import type { OfflineTrackRecord, Track } from '../types/music';
import { musicSource } from './musicSource';

const DB_NAME = 'musicka_offline_db';
const DB_VERSION = 1;
const STORE_DOWNLOADS = 'downloads';
const offlineBlobUrlCache = new Map<string, string>();

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_DOWNLOADS)) {
        const store = db.createObjectStore(STORE_DOWNLOADS, { keyPath: 'id' });
        store.createIndex('downloadedAt', 'downloadedAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB.'));
  });
}

export async function saveOfflineTrack(
  track: Track,
  audioBlob: Blob,
  isAutoCached: boolean
): Promise<OfflineTrackRecord> {
  const db = await openOfflineDb();
  const record: OfflineTrackRecord = {
    id: track.track_id,
    track_id: track.track_id,
    source: track.source,
    title: track.title,
    artist: track.artist,
    artwork_url: track.artwork_url || '',
    stream_url:
      track.stream_url.startsWith('blob:') ||
      track.source === 'youtube' ||
      track.source === 'itunes'
        ? ''
        : track.stream_url,
    duration: Math.round(track.duration || 0),
    album: track.album,
    genre: track.genre,
    audioBlob,
    sizeBytes: audioBlob.size,
    downloadedAt: new Date().toISOString(),
    isAutoCached,
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DOWNLOADS, 'readwrite');
    const store = tx.objectStore(STORE_DOWNLOADS);
    const req = store.put(record);
    req.onsuccess = () => {
      // Refresh object URL cache for immediate offline playback
      const prevUrl = offlineBlobUrlCache.get(record.id);
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
      }
      offlineBlobUrlCache.set(record.id, URL.createObjectURL(audioBlob));
      resolve(record);
    };
    req.onerror = () => reject(req.error || new Error('Failed to store offline track.'));
  });
}

export async function getOfflineTrack(trackId: string): Promise<OfflineTrackRecord | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOWNLOADS, 'readonly');
      const store = tx.objectStore(STORE_DOWNLOADS);
      const req = store.get(trackId);
      req.onsuccess = () => resolve((req.result as OfflineTrackRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[OfflineStorage] Failed to read track from IndexedDB:', err);
    return null;
  }
}

export async function getOfflineAudioUrl(trackId: string): Promise<string | null> {
  const cachedUrl = offlineBlobUrlCache.get(trackId);
  if (cachedUrl) return cachedUrl;

  const record = await getOfflineTrack(trackId);
  if (!record || !(record.audioBlob instanceof Blob) || record.audioBlob.size === 0) {
    return null;
  }

  const objectUrl = URL.createObjectURL(record.audioBlob);
  offlineBlobUrlCache.set(trackId, objectUrl);
  return objectUrl;
}

export async function getAllOfflineTracks(): Promise<OfflineTrackRecord[]> {
  try {
    const db = await openOfflineDb();
    const rows = await new Promise<OfflineTrackRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_DOWNLOADS, 'readonly');
      const store = tx.objectStore(STORE_DOWNLOADS);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as OfflineTrackRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    return rows.sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt));
  } catch (err) {
    console.warn('[OfflineStorage] Failed to list IndexedDB tracks:', err);
    return [];
  }
}

export async function deleteOfflineTrack(trackId: string): Promise<void> {
  const cachedUrl = offlineBlobUrlCache.get(trackId);
  if (cachedUrl) {
    URL.revokeObjectURL(cachedUrl);
    offlineBlobUrlCache.delete(trackId);
  }

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_DOWNLOADS, 'readwrite');
    const store = tx.objectStore(STORE_DOWNLOADS);
    const req = store.delete(trackId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to delete offline track.'));
  });
}

export async function clearAllOfflineTracks(): Promise<void> {
  for (const url of offlineBlobUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  offlineBlobUrlCache.clear();

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_DOWNLOADS, 'readwrite');
    const store = tx.objectStore(STORE_DOWNLOADS);
    const req = store.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to clear offline downloads.'));
  });
}

export async function fetchAndStoreOfflineTrack(
  track: Track,
  isAutoCached: boolean
): Promise<{ record?: OfflineTrackRecord; error?: string }> {
  try {
    const candidates = await musicSource.getStreamCandidates(track);

    if (candidates.length === 0) {
      return { error: `No playable audio source available for "${track.title}".` };
    }

    let lastStatusError = '';
    for (const candidateUrl of candidates) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      try {
        const isSameOrigin = isDocumentSameOriginUrl(candidateUrl);
        const isApiStream = isConfiguredApiUrl(candidateUrl);
        const response = await fetch(candidateUrl, {
          mode: isSameOrigin ? 'same-origin' : 'cors',
          credentials: isApiStream ? 'omit' : undefined,
          signal: controller.signal,
        });

        if (!response.ok) {
          lastStatusError = `server returned ${response.status}`;
          continue;
        }

        const blob = await response.blob();
        if (!blob || blob.size === 0) {
          lastStatusError = 'empty audio payload';
          continue;
        }

        const contentType = (blob.type || '').toLowerCase();
        if (contentType.includes('text/html') || contentType.includes('application/json')) {
          lastStatusError = 'invalid audio response type';
          continue;
        }

        const record = await saveOfflineTrack(track, blob, isAutoCached);
        return { record };
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        lastStatusError = isAbort ? 'timeout' : 'CORS or network restriction';
      } finally {
        clearTimeout(timeout);
      }
    }

    return {
      error: `Could not cache "${track.title}" offline (${lastStatusError || 'all stream mirrors failed'}).`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[OfflineStorage] Download failed (${track.title}):`, message);
    return {
      error: `Could not cache "${track.title}" offline due to CORS or network restrictions.`,
    };
  }
}
