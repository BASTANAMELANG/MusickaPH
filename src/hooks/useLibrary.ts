import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createActiveRepository,
  getStoredSupabaseConfig,
  localRepository,
  saveSupabaseConfig,
  SupabaseRepository,
  toTrackReference,
} from '../services/database';
import type {
  LibraryBackup,
  LikedSongRecord,
  Playlist,
  PlaylistTrackRecord,
  SupabaseConfig,
  Track,
  TrackReference,
} from '../types/music';

export function useLibrary() {
  const [supabaseConfig, setSupabaseConfig] = useState<SupabaseConfig>(() =>
    getStoredSupabaseConfig()
  );
  const [likedSongs, setLikedSongs] = useState<LikedSongRecord[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistTracks, setPlaylistTracks] = useState<PlaylistTrackRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const activeRepo = useMemo(
    () =>
      createActiveRepository(supabaseConfig, (err) => {
        setSyncError(err.message);
      }),
    [supabaseConfig]
  );

  const hydrateFromRepo = useCallback(
    async (repo = activeRepo) => {
      setIsLoading(true);
      setSyncError(null);
      try {
        const [likes, pls, plTracks] = await Promise.all([
          repo.getLikedSongs(),
          repo.getPlaylists(),
          repo.getPlaylistTracks(),
        ]);

        setLikedSongs(likes);
        setPlaylists(pls);
        setPlaylistTracks(plTracks);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load library';
        console.error('[Library] Failed to hydrate library:', message, err);
        setSyncError(message);
        if (repo !== localRepository) {
          const [likes, pls, plTracks] = await Promise.all([
            localRepository.getLikedSongs(),
            localRepository.getPlaylists(),
            localRepository.getPlaylistTracks(),
          ]);
          setLikedSongs(likes);
          setPlaylists(pls);
          setPlaylistTracks(plTracks);
        }
      } finally {
        setIsLoading(false);
      }
    },
    [activeRepo]
  );

  useEffect(() => {
    void hydrateFromRepo(activeRepo);
  }, [activeRepo, hydrateFromRepo]);

  const likedTrackIds = useMemo(
    () => new Set(likedSongs.map((item) => item.track_id)),
    [likedSongs]
  );

  const isTrackLiked = useCallback(
    (trackId: string) => likedTrackIds.has(trackId),
    [likedTrackIds]
  );

  const toggleLike = useCallback(
    async (track: Track | TrackReference) => {
      const liked = likedTrackIds.has(track.track_id);
      if (liked) {
        setLikedSongs((prev) => prev.filter((item) => item.track_id !== track.track_id));
        try {
          await activeRepo.unlikeTrack(track.track_id);
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Failed to update liked songs';
          console.error('[Library] unlikeTrack error:', message, err);
          setSyncError(message);
          await hydrateFromRepo();
        }
      } else {
        const ref = toTrackReference(track);
        const optimistic: LikedSongRecord = {
          ...ref,
          stream_url: track.stream_url || ref.stream_url,
          liked_at: new Date().toISOString(),
        };
        setLikedSongs((prev) => [optimistic, ...prev]);
        try {
          await activeRepo.likeTrack(ref);
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Failed to save liked song';
          console.error('[Library] likeTrack error:', message, err);
          setSyncError(message);
          await hydrateFromRepo();
        }
      }
    },
    [activeRepo, hydrateFromRepo, likedTrackIds]
  );

  const createPlaylist = useCallback(
    async (name: string, description?: string): Promise<Playlist> => {
      const created = await activeRepo.createPlaylist(name, description);
      setPlaylists((prev) => [...prev, created]);
      return created;
    },
    [activeRepo]
  );

  const renamePlaylist = useCallback(
    async (playlistId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId ? { ...pl, name: trimmed, updated_at: new Date().toISOString() } : pl
        )
      );
      await activeRepo.renamePlaylist(playlistId, trimmed);
    },
    [activeRepo]
  );

  const deletePlaylist = useCallback(
    async (playlistId: string) => {
      setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
      setPlaylistTracks((prev) => prev.filter((pt) => pt.playlist_id !== playlistId));
      await activeRepo.deletePlaylist(playlistId);
    },
    [activeRepo]
  );

  const addTrackToPlaylist = useCallback(
    async (playlistId: string, track: Track | TrackReference) => {
      const ref = toTrackReference(track);
      const added = await activeRepo.addTrackToPlaylist(playlistId, ref);
      const hydrated: PlaylistTrackRecord = {
        ...added,
        stream_url: track.stream_url || added.stream_url,
      };
      setPlaylistTracks((prev) => {
        if (prev.some((pt) => pt.playlist_id === playlistId && pt.track_id === track.track_id)) {
          return prev;
        }
        return [...prev, hydrated];
      });
    },
    [activeRepo]
  );

  const removeTrackFromPlaylist = useCallback(
    async (playlistId: string, trackId: string) => {
      setPlaylistTracks((prev) =>
        prev.filter((pt) => !(pt.playlist_id === playlistId && pt.track_id === trackId))
      );
      await activeRepo.removeTrackFromPlaylist(playlistId, trackId);
    },
    [activeRepo]
  );

  const reorderPlaylistTracks = useCallback(
    async (playlistId: string, fromIndex: number, toIndex: number) => {
      let orderedIds: string[] = [];
      setPlaylistTracks((prev) => {
        const list = prev
          .filter((pt) => pt.playlist_id === playlistId)
          .sort((a, b) => a.position - b.position);
        if (
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= list.length ||
          toIndex >= list.length ||
          fromIndex === toIndex
        ) {
          return prev;
        }
        const reordered = [...list];
        const [moved] = reordered.splice(fromIndex, 1);
        reordered.splice(toIndex, 0, moved);
        orderedIds = reordered.map((item) => item.track_id);
        const posMap = new Map<string, number>();
        reordered.forEach((item, idx) => posMap.set(item.track_id, idx));
        return prev.map((pt) => {
          if (pt.playlist_id !== playlistId) return pt;
          const nextPos = posMap.get(pt.track_id);
          return nextPos !== undefined ? { ...pt, position: nextPos } : pt;
        });
      });

      if (orderedIds.length > 0) {
        try {
          await activeRepo.reorderPlaylistTracks(playlistId, orderedIds);
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Failed to save playlist order';
          setSyncError(message);
        }
      }
    },
    [activeRepo]
  );

  const getTracksForPlaylist = useCallback(
    (playlistId: string): PlaylistTrackRecord[] => {
      return playlistTracks
        .filter((pt) => pt.playlist_id === playlistId)
        .sort((a, b) => a.position - b.position);
    },
    [playlistTracks]
  );

  const connectSupabase = useCallback(
    async (url: string, anonKey: string, pushLocalFirst: boolean) => {
      setSyncMessage(null);
      setSyncError(null);
      const trimmedUrl = url.trim();
      const trimmedKey = anonKey.trim();

      if (!trimmedUrl || !trimmedKey) {
        throw new Error('Both Supabase URL and Anon Key are required.');
      }

      const remote = new SupabaseRepository(trimmedUrl, trimmedKey);
      await remote.testConnection();

      if (pushLocalFirst) {
        const localSnapshot = await localRepository.exportLibrary();
        await remote.importLibrary(localSnapshot);
      }

      const nextConfig: SupabaseConfig = {
        url: trimmedUrl,
        anonKey: trimmedKey,
        enabled: true,
      };
      saveSupabaseConfig(nextConfig);
      setSupabaseConfig(nextConfig);
      await hydrateFromRepo(remote);
      setSyncMessage('Connected and synced with Supabase.');
    },
    [hydrateFromRepo]
  );

  const disconnectSupabase = useCallback(async () => {
    const nextConfig: SupabaseConfig = {
      ...supabaseConfig,
      enabled: false,
    };
    saveSupabaseConfig(nextConfig);
    setSupabaseConfig(nextConfig);
    setSyncMessage('Switched back to offline localStorage.');
    setSyncError(null);
    await hydrateFromRepo(localRepository);
  }, [hydrateFromRepo, supabaseConfig]);

  const syncNow = useCallback(async () => {
    setSyncMessage(null);
    setSyncError(null);
    if (!supabaseConfig.enabled) {
      await hydrateFromRepo(localRepository);
      setSyncMessage('Local library refreshed.');
      return;
    }
    const remote = new SupabaseRepository(supabaseConfig.url, supabaseConfig.anonKey);
    await remote.testConnection();
    const localSnapshot = await localRepository.exportLibrary();
    await remote.importLibrary(localSnapshot);
    await hydrateFromRepo(remote);
    setSyncMessage('Library synced with Supabase.');
  }, [hydrateFromRepo, supabaseConfig]);

  const exportBackupJson = useCallback(async () => {
    const backup = await activeRepo.exportLibrary();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `musicka-library-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [activeRepo]);

  const importBackupJson = useCallback(
    async (file: File) => {
      const text = await file.text();
      const parsed = JSON.parse(text) as LibraryBackup;
      await activeRepo.importLibrary(parsed);
      if (activeRepo !== localRepository) {
        await localRepository.importLibrary(parsed);
      }
      await hydrateFromRepo();
      setSyncMessage('Library backup imported successfully.');
    },
    [activeRepo, hydrateFromRepo]
  );

  return {
    likedSongs,
    playlists,
    playlistTracks,
    isLoading,
    supabaseConfig,
    syncMessage,
    syncError,
    isTrackLiked,
    toggleLike,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    getTracksForPlaylist,
    connectSupabase,
    disconnectSupabase,
    syncNow,
    exportBackupJson,
    importBackupJson,
  };
}
