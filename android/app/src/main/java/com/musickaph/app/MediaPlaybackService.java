package com.musickaph.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.LruCache;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MediaPlaybackService extends Service {

    public static final String ACTION_UPDATE = "com.musickaph.app.action.MEDIA_UPDATE";
    public static final String ACTION_STOP = "com.musickaph.app.action.MEDIA_STOP";
    public static final String ACTION_PLAY = "com.musickaph.app.action.MEDIA_PLAY";
    public static final String ACTION_PAUSE = "com.musickaph.app.action.MEDIA_PAUSE";
    public static final String ACTION_TOGGLE = "com.musickaph.app.action.MEDIA_TOGGLE";
    public static final String ACTION_NEXT = "com.musickaph.app.action.MEDIA_NEXT";
    public static final String ACTION_PREV = "com.musickaph.app.action.MEDIA_PREV";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_ARTWORK_URL = "artworkUrl";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_POSITION_MS = "positionMs";
    public static final String EXTRA_IS_PLAYING = "isPlaying";

    private static final String CHANNEL_ID = "musicka_playback";
    private static final int NOTIFICATION_ID = 1001;
    private static final long WAKE_LOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L;

    public interface MediaActionListener {
        void onMediaAction(String action, long seekTimeMs);
    }

    private static WeakReference<MediaActionListener> listenerRef = new WeakReference<>(null);

    public static void setActionListener(MediaActionListener listener) {
        listenerRef = new WeakReference<>(listener);
    }

    private MediaSession mediaSession;
    private NotificationManager notificationManager;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean hasAudioFocus = false;
    private boolean resumeOnFocusGain = false;
    private PowerManager.WakeLock wakeLock;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();
    private final LruCache<String, Bitmap> artworkCache = new LruCache<>(16);

    private final AudioManager.OnAudioFocusChangeListener audioFocusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (currentIsPlaying) {
                resumeOnFocusGain = true;
                dispatchAction("pause", -1L);
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            hasAudioFocus = false;
            resumeOnFocusGain = false;
            if (currentIsPlaying) {
                dispatchAction("pause", -1L);
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            hasAudioFocus = true;
            if (resumeOnFocusGain) {
                resumeOnFocusGain = false;
                dispatchAction("play", -1L);
            }
        }
    };

    private String currentTitle = "MusickaPH";
    private String currentArtist = "";
    private String currentAlbum = "MusickaPH";
    private String currentArtworkUrl = "";
    private Bitmap currentArtworkBitmap = null;
    private long currentDurationMs = 0L;
    private long currentPositionMs = 0L;
    private boolean currentIsPlaying = false;
    private boolean isForeground = false;

    @Override
    public void onCreate() {
        super.onCreate();
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createNotificationChannel();

        mediaSession = new MediaSession(this, "MusickaPH");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(
            new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    dispatchAction("play", -1L);
                }

                @Override
                public void onPause() {
                    dispatchAction("pause", -1L);
                }

                @Override
                public void onSkipToNext() {
                    dispatchAction("next", -1L);
                }

                @Override
                public void onSkipToPrevious() {
                    dispatchAction("previous", -1L);
                }

                @Override
                public void onSeekTo(long pos) {
                    currentPositionMs = Math.max(0L, pos);
                    updatePlaybackState();
                    dispatchAction("seekto", currentPositionMs);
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

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        switch (action) {
            case ACTION_UPDATE:
                applyUpdate(intent);
                break;
            case ACTION_PLAY:
                dispatchAction("play", -1L);
                break;
            case ACTION_PAUSE:
                dispatchAction("pause", -1L);
                break;
            case ACTION_TOGGLE:
                dispatchAction(currentIsPlaying ? "pause" : "play", -1L);
                break;
            case ACTION_NEXT:
                dispatchAction("next", -1L);
                break;
            case ACTION_PREV:
                dispatchAction("previous", -1L);
                break;
            case ACTION_STOP:
                stopAndRelease();
                stopSelf();
                return START_NOT_STICKY;
            default:
                break;
        }

        return START_NOT_STICKY;
    }

    private void applyUpdate(Intent intent) {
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

        String normalizedArt = artworkUrl != null ? artworkUrl : "";
        if (!normalizedArt.equals(currentArtworkUrl)) {
            currentArtworkUrl = normalizedArt;
            if (normalizedArt.isEmpty()) {
                currentArtworkBitmap = null;
            } else {
                Bitmap cached = artworkCache.get(normalizedArt);
                if (cached != null) {
                    currentArtworkBitmap = cached;
                } else {
                    currentArtworkBitmap = null;
                    fetchArtworkAsync(normalizedArt);
                }
            }
        }

        if (currentIsPlaying) {
            requestAudioFocus();
        }

        updateMetadata();
        updatePlaybackState();
        updateNotification();
        updateWakeLock();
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

    private void updatePlaybackState() {
        if (mediaSession == null) return;
        long actions =
            PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_SEEK_TO;

        int state = currentIsPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        float speed = currentIsPlaying ? 1.0f : 0.0f;

        PlaybackState playbackState = new PlaybackState.Builder()
            .setActions(actions)
            .setState(state, currentPositionMs, speed)
            .build();

        mediaSession.setPlaybackState(playbackState);
    }

    private void updateNotification() {
        Notification notification = buildNotification();
        if (currentIsPlaying) {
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

    private void requestAudioFocus() {
        if (audioManager == null || hasAudioFocus) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener(audioFocusChangeListener, mainHandler)
                    .setAcceptsDelayedFocusGain(true)
                    .build();
            }
            int result = audioManager.requestAudioFocus(audioFocusRequest);
            hasAudioFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        } else {
            int result = audioManager.requestAudioFocus(
                audioFocusChangeListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN
            );
            hasAudioFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
    }

    private void abandonAudioFocus() {
        if (audioManager == null || !hasAudioFocus) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
            audioManager.abandonAudioFocusRequest(audioFocusRequest);
        } else {
            audioManager.abandonAudioFocus(audioFocusChangeListener);
        }
        hasAudioFocus = false;
        resumeOnFocusGain = false;
    }

    private void stopAndRelease() {
        currentIsPlaying = false;
        abandonAudioFocus();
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
        stopAndRelease();
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        stopAndRelease();
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        artworkExecutor.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
