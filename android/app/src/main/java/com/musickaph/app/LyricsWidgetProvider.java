package com.musickaph.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.view.View;
import android.widget.RemoteViews;

/**
 * 4x2 Lyrics preview home screen widget for MusickaPH.
 */
public class LyricsWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateWidgets(context, appWidgetManager, appWidgetIds);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent != null ? intent.getAction() : null;
        if (WidgetStateStore.ACTION_WIDGET_TOGGLE.equals(action)
            || WidgetStateStore.ACTION_WIDGET_NEXT.equals(action)
            || WidgetStateStore.ACTION_WIDGET_PREV.equals(action)) {
            WidgetStateStore.dispatchPlaybackAction(context, action);
            return;
        }
        super.onReceive(context, intent);
    }

    public static void updateWidgets(
        Context context,
        AppWidgetManager appWidgetManager,
        int[] appWidgetIds
    ) {
        WidgetStateStore.WidgetState state = WidgetStateStore.loadState(context);
        Bitmap art = WidgetStateStore.getCachedArtwork(context, state.artworkUrl);

        boolean hasTrack = !state.trackId.isEmpty() || !state.artist.isEmpty()
            || !"MusickaPH".equals(state.title);
        boolean hasLyrics = !state.lyricsCurrent.trim().isEmpty();

        String badgeText;
        if ("synced".equals(state.lyricsMode) && hasLyrics) {
            badgeText = "SYNCED";
        } else if ("plain".equals(state.lyricsMode) && hasLyrics) {
            badgeText = "LYRICS";
        } else {
            badgeText = "LYRICS";
        }

        int progress = 0;
        if (state.durationMs > 0L) {
            progress = (int) Math.min(1000L, Math.max(0L, (state.positionMs * 1000L) / state.durationMs));
        }

        String timeLabel = state.durationMs > 0L
            ? WidgetStateStore.formatDuration(state.positionMs) + " / " + WidgetStateStore.formatDuration(state.durationMs)
            : "0:00";

        for (int widgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_lyrics);

            views.setTextViewText(R.id.widget_lyrics_title, state.title);
            views.setTextViewText(
                R.id.widget_lyrics_artist,
                state.artist.isEmpty() ? context.getString(R.string.widget_idle_subtitle) : state.artist
            );
            views.setTextViewText(R.id.widget_lyrics_badge, badgeText);

            if (art != null) {
                views.setImageViewBitmap(R.id.widget_lyrics_art, art);
            } else {
                views.setImageViewResource(R.id.widget_lyrics_art, R.mipmap.ic_launcher);
            }

            if (hasLyrics) {
                if (state.lyricsPrev.trim().isEmpty()) {
                    views.setViewVisibility(R.id.widget_lyrics_prev, View.GONE);
                } else {
                    views.setViewVisibility(R.id.widget_lyrics_prev, View.VISIBLE);
                    views.setTextViewText(R.id.widget_lyrics_prev, state.lyricsPrev.trim());
                }

                views.setTextViewText(R.id.widget_lyrics_current, state.lyricsCurrent.trim());

                if (state.lyricsNext.trim().isEmpty()) {
                    views.setViewVisibility(R.id.widget_lyrics_next, View.GONE);
                } else {
                    views.setViewVisibility(R.id.widget_lyrics_next, View.VISIBLE);
                    views.setTextViewText(R.id.widget_lyrics_next, state.lyricsNext.trim());
                }
            } else {
                views.setViewVisibility(R.id.widget_lyrics_prev, View.GONE);
                views.setViewVisibility(R.id.widget_lyrics_next, View.GONE);
                views.setTextViewText(
                    R.id.widget_lyrics_current,
                    hasTrack
                        ? "No lyrics available yet"
                        : context.getString(R.string.widget_lyrics_empty)
                );
            }

            views.setProgressBar(R.id.widget_lyrics_progress, 1000, progress, false);
            views.setTextViewText(R.id.widget_lyrics_time, timeLabel);

            views.setImageViewResource(
                R.id.widget_lyrics_play_pause,
                state.isPlaying ? R.drawable.ic_widget_pause : R.drawable.ic_widget_play
            );

            views.setOnClickPendingIntent(
                R.id.widget_lyrics_header,
                WidgetStateStore.buildOpenAppIntent(context, 300)
            );
            views.setOnClickPendingIntent(
                R.id.widget_lyrics_body,
                WidgetStateStore.buildOpenAppIntent(context, 301)
            );
            views.setOnClickPendingIntent(
                R.id.widget_lyrics_prev_btn,
                WidgetStateStore.buildActionBroadcastIntent(
                    context,
                    LyricsWidgetProvider.class,
                    WidgetStateStore.ACTION_WIDGET_PREV,
                    302
                )
            );
            views.setOnClickPendingIntent(
                R.id.widget_lyrics_play_pause,
                WidgetStateStore.buildActionBroadcastIntent(
                    context,
                    LyricsWidgetProvider.class,
                    WidgetStateStore.ACTION_WIDGET_TOGGLE,
                    303
                )
            );
            views.setOnClickPendingIntent(
                R.id.widget_lyrics_next_btn,
                WidgetStateStore.buildActionBroadcastIntent(
                    context,
                    LyricsWidgetProvider.class,
                    WidgetStateStore.ACTION_WIDGET_NEXT,
                    304
                )
            );

            appWidgetManager.updateAppWidget(widgetId, views);
        }
    }
}
