package com.musickaph.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * SharedPreferences-backed state bridge for MusickaPH home screen widgets.
 * Keeps both MiniPlayerWidgetProvider (4x1) and LyricsWidgetProvider (4x2)
 * synchronized across app launches, background playback, and process restarts.
 */
public final class WidgetStateStore {

    public static final String PREFS_NAME = "musicka_widget_prefs";

    public static final String ACTION_WIDGET_TOGGLE = "com.musickaph.app.widget.ACTION_TOGGLE";
    public static final String ACTION_WIDGET_NEXT = "com.musickaph.app.widget.ACTION_NEXT";
    public static final String ACTION_WIDGET_PREV = "com.musickaph.app.widget.ACTION_PREV";

    private static final String KEY_TRACK_ID = "track_id";
    private static final String KEY_TITLE = "title";
    private static final String KEY_ARTIST = "artist";
    private static final String KEY_ARTWORK_URL = "artwork_url";
    private static final String KEY_IS_PLAYING = "is_playing";
    private static final String KEY_POSITION_MS = "position_ms";
    private static final String KEY_DURATION_MS = "duration_ms";
    private static final String KEY_LYRICS_PREV = "lyrics_prev";
    private static final String KEY_LYRICS_CURRENT = "lyrics_current";
    private static final String KEY_LYRICS_NEXT = "lyrics_next";
    private static final String KEY_LYRICS_MODE = "lyrics_mode";
    private static final String KEY_UPDATED_AT = "updated_at";

    private static final String ART_CACHE_FILE = "widget_art.jpg";
    private static final int ART_MAX_PX = 192;

    private static final ExecutorService artExecutor = Executors.newSingleThreadExecutor();
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static volatile String cachedArtworkUrl = "";
    private static volatile Bitmap cachedArtworkBitmap = null;

    private WidgetStateStore() {}

    public static final class WidgetState {
        public final String trackId;
        public final String title;
        public final String artist;
        public final String artworkUrl;
        public final boolean isPlaying;
        public final long positionMs;
        public final long durationMs;
        public final String lyricsPrev;
        public final String lyricsCurrent;
        public final String lyricsNext;
        public final String lyricsMode;

        public WidgetState(
            String trackId,
            String title,
            String artist,
            String artworkUrl,
            boolean isPlaying,
            long positionMs,
            long durationMs,
            String lyricsPrev,
            String lyricsCurrent,
            String lyricsNext,
            String lyricsMode
        ) {
            this.trackId = trackId;
            this.title = title;
            this.artist = artist;
            this.artworkUrl = artworkUrl;
            this.isPlaying = isPlaying;
            this.positionMs = positionMs;
            this.durationMs = durationMs;
            this.lyricsPrev = lyricsPrev;
            this.lyricsCurrent = lyricsCurrent;
            this.lyricsNext = lyricsNext;
            this.lyricsMode = lyricsMode;
        }
    }

    public static WidgetState loadState(Context context) {
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return new WidgetState(
            prefs.getString(KEY_TRACK_ID, ""),
            prefs.getString(KEY_TITLE, "MusickaPH"),
            prefs.getString(KEY_ARTIST, ""),
            prefs.getString(KEY_ARTWORK_URL, ""),
            prefs.getBoolean(KEY_IS_PLAYING, false),
            Math.max(0L, prefs.getLong(KEY_POSITION_MS, 0L)),
            Math.max(0L, prefs.getLong(KEY_DURATION_MS, 0L)),
            prefs.getString(KEY_LYRICS_PREV, ""),
            prefs.getString(KEY_LYRICS_CURRENT, ""),
            prefs.getString(KEY_LYRICS_NEXT, ""),
            prefs.getString(KEY_LYRICS_MODE, "none")
        );
    }

    public static void savePlayback(
        Context context,
        String trackId,
        String title,
        String artist,
        String artworkUrl,
        boolean isPlaying,
        long positionMs,
        long durationMs,
        Bitmap artworkBitmap
    ) {
        Context app = context.getApplicationContext();
        SharedPreferences prefs = app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String previousTrackId = prefs.getString(KEY_TRACK_ID, "");
        String safeTrackId = trackId != null ? trackId : "";
        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "MusickaPH";
        String safeArtist = artist != null ? artist.trim() : "";
        String safeArt = artworkUrl != null ? artworkUrl.trim() : "";

        SharedPreferences.Editor editor = prefs.edit()
            .putString(KEY_TRACK_ID, safeTrackId)
            .putString(KEY_TITLE, safeTitle)
            .putString(KEY_ARTIST, safeArtist)
            .putString(KEY_ARTWORK_URL, safeArt)
            .putBoolean(KEY_IS_PLAYING, isPlaying)
            .putLong(KEY_POSITION_MS, Math.max(0L, positionMs))
            .putLong(KEY_DURATION_MS, Math.max(0L, durationMs))
            .putLong(KEY_UPDATED_AT, System.currentTimeMillis());

        // Clear stale lyrics only when track actually changed
        if (!safeTrackId.isEmpty() && !safeTrackId.equals(previousTrackId)) {
            editor
                .putString(KEY_LYRICS_PREV, "")
                .putString(KEY_LYRICS_CURRENT, "")
                .putString(KEY_LYRICS_NEXT, "")
                .putString(KEY_LYRICS_MODE, "none");
        }
        editor.apply();

        if (artworkBitmap != null) {
            cacheBitmap(app, safeArt, artworkBitmap);
        } else {
            ensureArtworkLoaded(app, safeArt);
        }

        refreshAllWidgets(app);
    }

    public static void saveFullState(
        Context context,
        String trackId,
        String title,
        String artist,
        String artworkUrl,
        boolean isPlaying,
        long positionMs,
        long durationMs,
        String lyricsPrev,
        String lyricsCurrent,
        String lyricsNext,
        String lyricsMode
    ) {
        Context app = context.getApplicationContext();
        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "MusickaPH";
        String safeArtist = artist != null ? artist.trim() : "";
        String safeArt = artworkUrl != null ? artworkUrl.trim() : "";
        String safeMode = ("synced".equals(lyricsMode) || "plain".equals(lyricsMode))
            ? lyricsMode
            : "none";

        SharedPreferences prefs = app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_TRACK_ID, trackId != null ? trackId : "")
            .putString(KEY_TITLE, safeTitle)
            .putString(KEY_ARTIST, safeArtist)
            .putString(KEY_ARTWORK_URL, safeArt)
            .putBoolean(KEY_IS_PLAYING, isPlaying)
            .putLong(KEY_POSITION_MS, Math.max(0L, positionMs))
            .putLong(KEY_DURATION_MS, Math.max(0L, durationMs))
            .putString(KEY_LYRICS_PREV, lyricsPrev != null ? lyricsPrev : "")
            .putString(KEY_LYRICS_CURRENT, lyricsCurrent != null ? lyricsCurrent : "")
            .putString(KEY_LYRICS_NEXT, lyricsNext != null ? lyricsNext : "")
            .putString(KEY_LYRICS_MODE, safeMode)
            .putLong(KEY_UPDATED_AT, System.currentTimeMillis())
            .apply();

        ensureArtworkLoaded(app, safeArt);
        refreshAllWidgets(app);
    }

    public static Bitmap getCachedArtwork(Context context, String artworkUrl) {
        if (artworkUrl == null || artworkUrl.isEmpty()) {
            return null;
        }
        if (artworkUrl.equals(cachedArtworkUrl) && cachedArtworkBitmap != null) {
            return cachedArtworkBitmap;
        }
        File file = new File(context.getApplicationContext().getCacheDir(), ART_CACHE_FILE);
        if (file.exists()) {
            try {
                SharedPreferences prefs = context.getApplicationContext()
                    .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String savedUrl = prefs.getString(KEY_ARTWORK_URL, "");
                if (artworkUrl.equals(savedUrl)) {
                    Bitmap decoded = BitmapFactory.decodeFile(file.getAbsolutePath());
                    if (decoded != null) {
                        cachedArtworkUrl = artworkUrl;
                        cachedArtworkBitmap = decoded;
                        return decoded;
                    }
                }
            } catch (Exception ignored) {
                // Fall back to launcher icon
            }
        }
        return null;
    }

    private static void cacheBitmap(Context app, String artUrl, Bitmap raw) {
        if (raw == null) return;
        try {
            Bitmap scaled = scaleDown(raw, ART_MAX_PX);
            cachedArtworkUrl = artUrl;
            cachedArtworkBitmap = scaled;
            artExecutor.execute(() -> {
                File file = new File(app.getCacheDir(), ART_CACHE_FILE);
                try (FileOutputStream out = new FileOutputStream(file)) {
                    scaled.compress(Bitmap.CompressFormat.JPEG, 82, out);
                    out.flush();
                } catch (Exception ignored) {
                    // Non-fatal
                }
            });
        } catch (Exception ignored) {
            // Non-fatal
        }
    }

    private static void ensureArtworkLoaded(Context app, String artUrl) {
        if (artUrl == null || artUrl.isEmpty()) {
            cachedArtworkUrl = "";
            cachedArtworkBitmap = null;
            return;
        }
        if (artUrl.equals(cachedArtworkUrl) && cachedArtworkBitmap != null) {
            return;
        }
        if (!artUrl.startsWith("https://") && !artUrl.startsWith("http://")) {
            return;
        }
        artExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(artUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(5000);
                conn.setDoInput(true);
                conn.connect();
                try (InputStream in = conn.getInputStream()) {
                    Bitmap decoded = BitmapFactory.decodeStream(in);
                    if (decoded != null) {
                        Bitmap scaled = scaleDown(decoded, ART_MAX_PX);
                        cachedArtworkUrl = artUrl;
                        cachedArtworkBitmap = scaled;
                        File file = new File(app.getCacheDir(), ART_CACHE_FILE);
                        try (FileOutputStream out = new FileOutputStream(file)) {
                            scaled.compress(Bitmap.CompressFormat.JPEG, 82, out);
                            out.flush();
                        } catch (Exception ignored) {
                            // Ignore cache write failures
                        }
                        mainHandler.post(() -> refreshAllWidgets(app));
                    }
                }
            } catch (Exception ignored) {
                // Keep placeholder artwork if offline or blocked
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    private static Bitmap scaleDown(Bitmap source, int maxPx) {
        int w = source.getWidth();
        int h = source.getHeight();
        if (w <= maxPx && h <= maxPx) return source;
        float ratio = Math.min((float) maxPx / Math.max(1, w), (float) maxPx / Math.max(1, h));
        int newW = Math.max(1, Math.round(w * ratio));
        int newH = Math.max(1, Math.round(h * ratio));
        return Bitmap.createScaledBitmap(source, newW, newH, true);
    }

    public static void refreshAllWidgets(Context context) {
        Context app = context.getApplicationContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(app);

        int[] miniIds = manager.getAppWidgetIds(new ComponentName(app, MiniPlayerWidgetProvider.class));
        if (miniIds != null && miniIds.length > 0) {
            MiniPlayerWidgetProvider.updateWidgets(app, manager, miniIds);
        }

        int[] lyricsIds = manager.getAppWidgetIds(new ComponentName(app, LyricsWidgetProvider.class));
        if (lyricsIds != null && lyricsIds.length > 0) {
            LyricsWidgetProvider.updateWidgets(app, manager, lyricsIds);
        }
    }

    public static PendingIntent buildOpenAppIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    public static PendingIntent buildActionBroadcastIntent(
        Context context,
        Class<?> receiverClass,
        String action,
        int requestCode
    ) {
        Intent intent = new Intent(context, receiverClass);
        intent.setAction(action);
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    public static void dispatchPlaybackAction(Context context, String widgetAction) {
        String serviceAction;
        boolean preferForeground = false;
        if (ACTION_WIDGET_TOGGLE.equals(widgetAction)) {
            serviceAction = MediaPlaybackService.ACTION_TOGGLE;
            preferForeground = !loadState(context).isPlaying;
        } else if (ACTION_WIDGET_NEXT.equals(widgetAction)) {
            serviceAction = MediaPlaybackService.ACTION_NEXT;
        } else if (ACTION_WIDGET_PREV.equals(widgetAction)) {
            serviceAction = MediaPlaybackService.ACTION_PREV;
        } else {
            return;
        }

        Intent serviceIntent = new Intent(context, MediaPlaybackService.class);
        serviceIntent.setAction(serviceAction);
        try {
            if (preferForeground && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent);
            } else {
                context.startService(serviceIntent);
            }
        } catch (RuntimeException ignored) {
            // If Android blocks background service start, open the app cleanly
            Intent launch = new Intent(context, MainActivity.class);
            launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                context.startActivity(launch);
            } catch (RuntimeException ignoreLaunch) {
                // Non-fatal
            }
        }
    }

    public static String formatDuration(long ms) {
        long totalSec = Math.max(0L, ms / 1000L);
        long minutes = totalSec / 60L;
        long seconds = totalSec % 60L;
        return String.format(Locale.US, "%d:%02d", minutes, seconds);
    }
}
