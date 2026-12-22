package com.musickaph.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.audiofx.LoudnessEnhancer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.LruCache;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public class MediaPlaybackService extends Service {

    public static final String ACTION_UPDATE = "com.musickaph.app.action.MEDIA_UPDATE";
    public static final String ACTION_STOP = "com.musickaph.app.action.MEDIA_STOP";
    public static final String ACTION_PLAY = "com.musickaph.app.action.MEDIA_PLAY";
    public static final String ACTION_PAUSE = "com.musickaph.app.action.MEDIA_PAUSE";
    public static final String ACTION_TOGGLE = "com.musickaph.app.action.MEDIA_TOGGLE";
    public static final String ACTION_NEXT = "com.musickaph.app.action.MEDIA_NEXT";
    public static final String ACTION_PREV = "com.musickaph.app.action.MEDIA_PREV";
    public static final String ACTION_SEEK = "com.musickaph.app.action.MEDIA_SEEK";
    public static final String ACTION_SET_QUEUE = "com.musickaph.app.action.MEDIA_SET_QUEUE";
    public static final String ACTION_SET_SPEED = "com.musickaph.app.action.MEDIA_SET_SPEED";
    public static final String ACTION_SET_SLEEP_TIMER = "com.musickaph.app.action.MEDIA_SET_SLEEP_TIMER";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_ARTWORK_URL = "artworkUrl";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_POSITION_MS = "positionMs";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_QUEUE_JSON = "queueJson";
    public static final String EXTRA_START_INDEX = "startIndex";
    public static final String EXTRA_AUTO_PLAY = "autoPlay";
    public static final String EXTRA_SPEED = "speed";
    public static final String EXTRA_SLEEP_MINUTES = "sleepMinutes";
    public static final String EXTRA_SLEEP_AFTER_TRACK = "sleepAfterTrack";

    private static final String CHANNEL_ID = "musicka_playback";
    private static final int NOTIFICATION_ID = 1001;
    private static final long WAKE_LOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L;
    private static final String PREFS_NAME = "musicka_native_audio_prefs";
    private static final String KEY_LAST_QUEUE = "last_queue_json";
    private static final String KEY_LAST_INDEX = "last_index";
    private static final String KEY_LAST_POS_MS = "last_pos_ms";

    public interface MediaActionListener {
        void onMediaAction(String action, long seekTimeMs);
        void onStateChange(String trackId, int index, boolean isPlaying, boolean isBuffering, long positionMs, long durationMs, float speed);
        void onError(String message);
    }

    private static WeakReference<MediaActionListener> listenerRef = new WeakReference<>(null);
    private static WeakReference<MediaPlaybackService> instanceRef = new WeakReference<>(null);

    public static void setActionListener(MediaActionListener listener) {
        listenerRef = new WeakReference<>(listener);
    }

    public static MediaPlaybackService getInstance() {
        return instanceRef.get();
    }

    public static class QueueEntry {
        public final String trackId;
        public final String title;
        public final String artist;
        public final String album;
        public final String artworkUrl;
        public final String streamUrl;
        public final long durationMs;

        public QueueEntry(String trackId, String title, String artist, String album, String artworkUrl, String streamUrl, long durationMs) {
            this.trackId = trackId;
            this.title = title;
            this.artist = artist;
            this.album = album;
            this.artworkUrl = artworkUrl;
            this.streamUrl = streamUrl;
            this.durationMs = durationMs;
        }
    }

    private MediaSession mediaSession;
    private NotificationManager notificationManager;
    private PowerManager.WakeLock wakeLock;
    private ExoPlayer exoPlayer;
    private LoudnessEnhancer loudnessEnhancer;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();
    private final LruCache<String, Bitmap> artworkCache = new LruCache<>(16);

    private final List<QueueEntry> queue = new ArrayList<>();
    private String currentTrackId = "";
    private String currentTitle = "MusickaPH";
    private String currentArtist = "";
    private String currentAlbum = "MusickaPH";
    private String currentArtworkUrl = "";
    private Bitmap currentArtworkBitmap = null;
    private long currentDurationMs = 0L;
    private long currentPositionMs = 0L;
    private int currentIndex = 0;
    private boolean currentIsPlaying = false;
    private boolean currentIsBuffering = false;
    private float currentSpeed = 1.0f;
    private boolean isForeground = false;
    private boolean usingNativeEngine = false;
    private boolean stopPlaybackRequested = false;

    private Runnable sleepTimerRunnable = null;
    private boolean sleepAfterTrack = false;
    private final Runnable positionSyncRunnable = new Runnable() {
        @Override
        public void run() {
            if (usingNativeEngine && exoPlayer != null && exoPlayer.isPlaying()) {
                currentPositionMs = Math.max(0L, exoPlayer.getCurrentPosition());
                long dur = exoPlayer.getDuration();
                if (dur > 0 && dur != C.TIME_UNSET) {
                    currentDurationMs = dur;
                }
                updatePlaybackState();
                dispatchStateChange();
                persistSession();
                mainHandler.postDelayed(this, 1000L);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        instanceRef = new WeakReference<>(this);
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        createNotificationChannel();

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build();

        exoPlayer = new ExoPlayer.Builder(this)
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build();

        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (!usingNativeEngine) return;
                currentIsPlaying = isPlaying;
                updatePlaybackState();
                updateNotification();
                updateWakeLock();
                dispatchStateChange();
                mainHandler.removeCallbacks(positionSyncRunnable);
                if (isPlaying) {
                    mainHandler.postDelayed(positionSyncRunnable, 1000L);
                } else {
                    persistSession();
                }
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (!usingNativeEngine) return;
                currentIsBuffering = playbackState == Player.STATE_BUFFERING;
                if (playbackState == Player.STATE_READY) {
                    long dur = exoPlayer.getDuration();
                    if (dur > 0 && dur != C.TIME_UNSET) {
                        currentDurationMs = dur;
                    }
                    initLoudnessEnhancer();
                } else if (playbackState == Player.STATE_ENDED) {
                    if (sleepAfterTrack) {
                        sleepAfterTrack = false;
                        exoPlayer.pause();
                        currentIsPlaying = false;
                    }
                }
                updatePlaybackState();
                dispatchStateChange();
            }

            @Override
            public void onMediaItemTransition(MediaItem mediaItem, int reason) {
                if (!usingNativeEngine) return;
                if (sleepAfterTrack && reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) {
                    sleepAfterTrack = false;
                    exoPlayer.pause();
                    currentIsPlaying = false;
                    updatePlaybackState();
                    updateNotification();
                    dispatchStateChange();
                    return;
                }
                int idx = exoPlayer.getCurrentMediaItemIndex();
                if (idx >= 0 && idx < queue.size()) {
                    currentIndex = idx;
                    applyQueueEntryMetadata(queue.get(idx));
                    updateMetadata();
                    updateNotification();
                    syncWidgets();
                    dispatchStateChange();
                    persistSession();
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                if (!usingNativeEngine) return;
                currentIsBuffering = false;
                currentIsPlaying = false;
                updatePlaybackState();
                updateNotification();
                dispatchError(error.getMessage() != null ? error.getMessage() : "Native playback error");
                dispatchStateChange();
            }
        });

        mediaSession = new MediaSession(this, "MusickaPH");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(
            new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    if (usingNativeEngine && exoPlayer != null) {
                        exoPlayer.play();
                    } else {
                        dispatchAction("play", -1L);
                    }
                }

                @Override
                public void onPause() {
                    if (usingNativeEngine && exoPlayer != null) {
                        exoPlayer.pause();
                    } else {
                        dispatchAction("pause", -1L);
                    }
                }

                @Override
                public void onSkipToNext() {
                    if (usingNativeEngine && exoPlayer != null && exoPlayer.hasNextMediaItem()) {
                        exoPlayer.seekToNextMediaItem();
                    } else {
                        dispatchAction("next", -1L);
                    }
                }

                @Override
                public void onSkipToPrevious() {
                    if (usingNativeEngine && exoPlayer != null) {
                        if (exoPlayer.getCurrentPosition() > 3000L) {
                            exoPlayer.seekTo(0L);
                        } else if (exoPlayer.hasPreviousMediaItem()) {
                            exoPlayer.seekToPreviousMediaItem();
                        } else {
                            exoPlayer.seekTo(0L);
                        }
                    } else {
                        dispatchAction("previous", -1L);
                    }
                }

                @Override
                public void onSeekTo(long pos) {
                    long clamped = Math.max(0L, pos);
                    currentPositionMs = clamped;
                    if (usingNativeEngine && exoPlayer != null) {
                        exoPlayer.seekTo(clamped);
                    } else {
                        dispatchAction("seekto", clamped);
                    }
                    updatePlaybackState();
                }
            }
        );
        mediaSession.setActive(true);

        PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "MusickaPH:MediaPlayback"
            );
            wakeLock.setReferenceCounted(false);
        }
    }

    private void initLoudnessEnhancer() {
        if (exoPlayer == null) return;
        try {
            int sessionId = exoPlayer.getAudioSessionId();
            if (sessionId == C.AUDIO_SESSION_ID_UNSET || sessionId <= 0) return;
            if (loudnessEnhancer != null) {
                loudnessEnhancer.release();
            }
            loudnessEnhancer = new LoudnessEnhancer(sessionId);
            // Gentle loudness normalization target boost (+250 mB = +2.5 dB)
            loudnessEnhancer.setTargetGain(250);
            loudnessEnhancer.setEnabled(true);
        } catch (Exception ignored) {
            loudnessEnhancer = null;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_STICKY;
        }

        String action = intent.getAction();
        switch (action) {
            case ACTION_UPDATE:
                applyMetadataUpdate(intent);
                break;
            case ACTION_SET_QUEUE:
                handleSetQueue(
                    intent.getStringExtra(EXTRA_QUEUE_JSON),
                    intent.getIntExtra(EXTRA_START_INDEX, 0),
                    intent.getLongExtra(EXTRA_POSITION_MS, 0L),
                    intent.getBooleanExtra(EXTRA_AUTO_PLAY, true)
                );
                break;
            case ACTION_PLAY:
                if (usingNativeEngine && exoPlayer != null) {
                    exoPlayer.play();
                } else {
                    dispatchAction("play", -1L);
                }
                break;
            case ACTION_PAUSE:
                if (usingNativeEngine && exoPlayer != null) {
                    exoPlayer.pause();
                } else {
                    dispatchAction("pause", -1L);
                }
                break;
            case ACTION_TOGGLE:
                if (usingNativeEngine && exoPlayer != null) {
                    if (exoPlayer.isPlaying()) exoPlayer.pause();
                    else exoPlayer.play();
                } else {
                    dispatchAction(currentIsPlaying ? "pause" : "play", -1L);
                }
                break;
            case ACTION_NEXT:
                if (usingNativeEngine && exoPlayer != null && exoPlayer.hasNextMediaItem()) {
                    exoPlayer.seekToNextMediaItem();
                } else {
                    dispatchAction("next", -1L);
                }
                break;
            case ACTION_PREV:
                if (usingNativeEngine && exoPlayer != null) {
                    if (exoPlayer.getCurrentPosition() > 3000L) exoPlayer.seekTo(0L);
                    else if (exoPlayer.hasPreviousMediaItem()) exoPlayer.seekToPreviousMediaItem();
                    else exoPlayer.seekTo(0L);
                } else {
                    dispatchAction("previous", -1L);
                }
                break;
            case ACTION_SEEK:
                long seekPos = Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L));
                currentPositionMs = seekPos;
                if (usingNativeEngine && exoPlayer != null) {
                    exoPlayer.seekTo(seekPos);
                }
                updatePlaybackState();
                dispatchStateChange();
                break;
            case ACTION_SET_SPEED:
                float speed = intent.getFloatExtra(EXTRA_SPEED, 1.0f);
                setPlaybackSpeed(speed);
                break;
            case ACTION_SET_SLEEP_TIMER:
                int minutes = intent.getIntExtra(EXTRA_SLEEP_MINUTES, -1);
                boolean endOfTrack = intent.getBooleanExtra(EXTRA_SLEEP_AFTER_TRACK, false);
                setSleepTimer(minutes, endOfTrack);
                break;
            case ACTION_STOP:
                stopPlaybackRequested = true;
                stopAndRelease();
                stopSelf();
                return START_NOT_STICKY;
            default:
                break;
        }

        return START_STICKY;
    }

    private void handleSetQueue(String queueJson, int startIndex, long positionMs, boolean autoPlay) {
        if (queueJson == null || queueJson.isEmpty() || exoPlayer == null) return;
        try {
            JSONArray array = new JSONArray(queueJson);
            List<QueueEntry> parsed = new ArrayList<>();
            List<MediaItem> mediaItems = new ArrayList<>();
            for (int i = 0; i < array.length(); i++) {
                JSONObject obj = array.getJSONObject(i);
                String streamUrl = obj.optString("streamUrl", "");
                if (streamUrl.isEmpty()) continue;
                QueueEntry entry = new QueueEntry(
                    obj.optString("trackId", ""),
                    obj.optString("title", "MusickaPH"),
                    obj.optString("artist", ""),
                    obj.optString("album", "MusickaPH"),
                    obj.optString("artworkUrl", ""),
                    streamUrl,
                    Math.max(0L, obj.optLong("durationMs", 0L))
                );
                parsed.add(entry);
                mediaItems.add(MediaItem.fromUri(Uri.parse(streamUrl)));
            }
            if (parsed.isEmpty()) return;

            queue.clear();
            queue.addAll(parsed);
            int clampedIndex = Math.max(0, Math.min(startIndex, queue.size() - 1));
            currentIndex = clampedIndex;
            usingNativeEngine = true;
            applyQueueEntryMetadata(queue.get(clampedIndex));

            exoPlayer.setMediaItems(mediaItems, clampedIndex, Math.max(0L, positionMs));
            exoPlayer.setPlaybackParameters(new PlaybackParameters(currentSpeed, 1.0f));
            exoPlayer.prepare();
            exoPlayer.setPlayWhenReady(autoPlay);
            currentIsPlaying = autoPlay;

            updateMetadata();
            updatePlaybackState();
            updateNotification();
            updateWakeLock();
            dispatchStateChange();
            persistSession();
        } catch (Exception e) {
            dispatchError("Invalid queue payload: " + e.getMessage());
        }
    }

    private void applyQueueEntryMetadata(QueueEntry entry) {
        currentTrackId = entry.trackId;
        currentTitle = entry.title.isEmpty() ? "MusickaPH" : entry.title;
        currentArtist = entry.artist;
        currentAlbum = entry.album.isEmpty() ? "MusickaPH" : entry.album;
        currentDurationMs = entry.durationMs;
        updateArtwork(entry.artworkUrl);
    }

    private void setPlaybackSpeed(float rawSpeed) {
        float clamped = Math.max(0.75f, Math.min(1.5f, rawSpeed));
        currentSpeed = clamped;
        if (exoPlayer != null) {
            // Pitch locked at 1.0f
            exoPlayer.setPlaybackParameters(new PlaybackParameters(clamped, 1.0f));
        }
        updatePlaybackState();
        dispatchStateChange();
    }

    private void setSleepTimer(int minutes, boolean endOfTrack) {
        if (sleepTimerRunnable != null) {
            mainHandler.removeCallbacks(sleepTimerRunnable);
            sleepTimerRunnable = null;
        }
        sleepAfterTrack = endOfTrack;
        if (minutes > 0) {
            sleepTimerRunnable = () -> {
                sleepTimerRunnable = null;
                if (usingNativeEngine && exoPlayer != null) {
                    exoPlayer.pause();
                } else {
                    dispatchAction("pause", -1L);
                }
            };
            mainHandler.postDelayed(sleepTimerRunnable, minutes * 60L * 1000L);
        }
    }

    private void applyMetadataUpdate(Intent intent) {
        // Metadata-only sync when WebView <audio> is active; never interrupts ExoPlayer if active
        if (usingNativeEngine && exoPlayer != null && exoPlayer.isPlaying()) {
            return;
        }
        String title = intent.getStringExtra(EXTRA_TITLE);
        String artist = intent.getStringExtra(EXTRA_ARTIST);
        String album = intent.getStringExtra(EXTRA_ALBUM);
        String artworkUrl = intent.getStringExtra(EXTRA_ARTWORK_URL);

        currentTitle = title != null && !title.isEmpty() ? title : "MusickaPH";
        currentArtist = artist != null ? artist : "";
        currentAlbum = album != null && !album.isEmpty() ? album : "MusickaPH";
        currentDurationMs = Math.max(0L, intent.getLongExtra(EXTRA_DURATION_MS, 0L));
        currentPositionMs = Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L));
        currentIsPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false);

        updateArtwork(artworkUrl != null ? artworkUrl : "");
        updateMetadata();
        updatePlaybackState();
        updateNotification();
        syncWidgets();
        updateWakeLock();
    }

    private void updateArtwork(String normalizedArt) {
        if (normalizedArt.equals(currentArtworkUrl)) return;
        currentArtworkUrl = normalizedArt;
        if (normalizedArt.isEmpty()) {
            currentArtworkBitmap = null;
            return;
        }
        Bitmap cached = artworkCache.get(normalizedArt);
        if (cached != null) {
            currentArtworkBitmap = cached;
        } else {
            currentArtworkBitmap = null;
            fetchArtworkAsync(normalizedArt);
        }
    }

    private void fetchArtworkAsync(String artUrl) {
        artworkExecutor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                URL url = new URL(artUrl);
                connection = (HttpURLConnection) url.openConnection();
                connection.setConnectTimeout(5000);
                connection.setReadTimeout(5000);
                connection.setDoInput(true);
                connection.connect();
                try (InputStream input = connection.getInputStream()) {
                    Bitmap bitmap = BitmapFactory.decodeStream(input);
                    if (bitmap != null) {
                        artworkCache.put(artUrl, bitmap);
                        mainHandler.post(() -> {
                            if (artUrl.equals(currentArtworkUrl)) {
                                currentArtworkBitmap = bitmap;
                                updateMetadata();
                                updateNotification();
                                syncWidgets();
                            }
                        });
                    }
                }
            } catch (Exception ignored) {
                // Keep notification without artwork if fetch fails
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
        });
    }

    private void persistSession() {
        if (queue.isEmpty()) return;
        try {
            JSONArray array = new JSONArray();
            for (QueueEntry entry : queue) {
                JSONObject obj = new JSONObject();
                obj.put("trackId", entry.trackId);
                obj.put("title", entry.title);
                obj.put("artist", entry.artist);
                obj.put("album", entry.album);
                obj.put("artworkUrl", entry.artworkUrl);
                obj.put("streamUrl", entry.streamUrl);
                obj.put("durationMs", entry.durationMs);
                array.put(obj);
            }
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            prefs.edit()
                .putString(KEY_LAST_QUEUE, array.toString())
                .putInt(KEY_LAST_INDEX, currentIndex)
                .putLong(KEY_LAST_POS_MS, currentPositionMs)
                .apply();
        } catch (Exception ignored) {
            // Non-fatal
        }
    }

    private void updateMetadata() {
        if (mediaSession == null) return;
        MediaMetadata.Builder builder = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationMs);

        if (currentArtworkBitmap != null) {
            builder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, currentArtworkBitmap);
            builder.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, currentArtworkBitmap);
        }

        mediaSession.setMetadata(builder.build());
    }

    private void syncWidgets() {
        WidgetStateStore.savePlayback(
            this,
            currentTrackId,
            currentTitle,
            currentArtist,
            currentArtworkUrl,
            currentIsPlaying,
            currentPositionMs,
            currentDurationMs,
            currentArtworkBitmap
        );
    }

    private void updatePlaybackState() {
        if (mediaSession == null) return;
        long actions =
            PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SEEK_TO;

        int state = currentIsPlaying
            ? PlaybackState.STATE_PLAYING
            : (currentIsBuffering ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PAUSED);
        float speed = currentIsPlaying ? currentSpeed : 0.0f;

        PlaybackState playbackState = new PlaybackState.Builder()
            .setActions(actions)
            .setState(state, currentPositionMs, speed)
            .build();

        mediaSession.setPlaybackState(playbackState);
        syncWidgets();
    }

    private void updateNotification() {
        Notification notification = buildNotification();
        if (currentIsPlaying || currentIsBuffering) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    );
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
                isForeground = true;
            } catch (RuntimeException ignored) {
                if (notificationManager != null) {
                    notificationManager.notify(NOTIFICATION_ID, notification);
                }
            }
        } else {
            if (isForeground) {
                stopForeground(STOP_FOREGROUND_DETACH);
                isForeground = false;
            }
            if (notificationManager != null) {
                notificationManager.notify(NOTIFICATION_ID, notification);
            }
        }
    }

    private Notification buildNotification() {
        Intent contentIntent = new Intent(this, MainActivity.class);
        contentIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPendingIntent = PendingIntent.getActivity(
            this,
            0,
            contentIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent prevIntent = buildServiceIntent(ACTION_PREV, 1);
        PendingIntent toggleIntent = buildServiceIntent(ACTION_TOGGLE, 2);
        PendingIntent nextIntent = buildServiceIntent(ACTION_NEXT, 3);

        Notification.MediaStyle mediaStyle = new Notification.MediaStyle()
            .setMediaSession(mediaSession.getSessionToken())
            .setShowActionsInCompactView(0, 1, 2);

        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText(currentAlbum)
            .setSmallIcon(
                currentIsPlaying
                    ? android.R.drawable.ic_media_play
                    : android.R.drawable.ic_media_pause
            )
            .setContentIntent(contentPendingIntent)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(currentIsPlaying)
            .setShowWhen(false)
            .setStyle(mediaStyle)
            .addAction(
                new Notification.Action.Builder(
                    android.R.drawable.ic_media_previous,
                    "Previous",
                    prevIntent
                ).build()
            )
            .addAction(
                new Notification.Action.Builder(
                    currentIsPlaying
                        ? android.R.drawable.ic_media_pause
                        : android.R.drawable.ic_media_play,
                    currentIsPlaying ? "Pause" : "Play",
                    toggleIntent
                ).build()
            )
            .addAction(
                new Notification.Action.Builder(
                    android.R.drawable.ic_media_next,
                    "Next",
                    nextIntent
                ).build()
            );

        if (currentArtworkBitmap != null) {
            builder.setLargeIcon(currentArtworkBitmap);
        }

        return builder.build();
    }

    private PendingIntent buildServiceIntent(String action, int requestCode) {
        Intent intent = new Intent(this, MediaPlaybackService.class);
        intent.setAction(action);
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void createNotificationChannel() {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Playback controls",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Media playback notification and lockscreen controls");
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        if (notificationManager != null) {
            notificationManager.createNotificationChannel(channel);
        }
    }

    private void updateWakeLock() {
        if (wakeLock == null) return;
        if (currentIsPlaying) {
            if (!wakeLock.isHeld()) {
                wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
            }
        } else if (wakeLock.isHeld()) {
            wakeLock.release();
        }
    }

    private void dispatchAction(String action, long seekTimeMs) {
        MediaActionListener listener = listenerRef.get();
        if (listener != null) {
            mainHandler.post(() -> listener.onMediaAction(action, seekTimeMs));
        }
    }

    private void dispatchStateChange() {
        MediaActionListener listener = listenerRef.get();
        if (listener != null) {
            final String tid = currentTrackId;
            final int idx = currentIndex;
            final boolean playing = currentIsPlaying;
            final boolean buffering = currentIsBuffering;
            final long pos = currentPositionMs;
            final long dur = currentDurationMs;
            final float spd = currentSpeed;
            mainHandler.post(() -> listener.onStateChange(tid, idx, playing, buffering, pos, dur, spd));
        }
    }

    private void dispatchError(String message) {
        MediaActionListener listener = listenerRef.get();
        if (listener != null) {
            mainHandler.post(() -> listener.onError(message));
        }
    }

    private void stopAndRelease() {
        currentIsPlaying = false;
        currentIsBuffering = false;
        mainHandler.removeCallbacks(positionSyncRunnable);
        if (sleepTimerRunnable != null) {
            mainHandler.removeCallbacks(sleepTimerRunnable);
            sleepTimerRunnable = null;
        }
        if (exoPlayer != null) {
            exoPlayer.stop();
            exoPlayer.clearMediaItems();
        }
        updateWakeLock();
        if (isForeground) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            isForeground = false;
        }
        if (notificationManager != null) {
            notificationManager.cancel(NOTIFICATION_ID);
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        persistSession();
        if (stopPlaybackRequested) {
            stopAndRelease();
            stopSelf();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        instanceRef = new WeakReference<>(null);
        if (stopPlaybackRequested) {
            stopAndRelease();
            if (loudnessEnhancer != null) {
                loudnessEnhancer.release();
                loudnessEnhancer = null;
            }
            if (exoPlayer != null) {
                exoPlayer.release();
                exoPlayer = null;
            }
            if (mediaSession != null) {
                mediaSession.release();
                mediaSession = null;
            }
            artworkExecutor.shutdownNow();
        } else {
            persistSession();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
