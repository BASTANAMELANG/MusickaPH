package com.musickaph.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.widget.RemoteViews;

/**
 * 4x1 compact Mini Player home screen widget for MusickaPH.
 */
public class MiniPlayerWidgetProvider extends AppWidgetProvider {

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

        for (int widgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_mini_player);

            views.setTextViewText(R.id.widget_mini_title, state.title);
            views.setTextViewText(
                R.id.widget_mini_artist,
                state.artist.isEmpty() ? context.getString(R.string.widget_idle_subtitle) : state.artist
            );

            if (art != null) {
                views.setImageViewBitmap(R.id.widget_mini_art, art);
            } else {
                views.setImageViewResource(R.id.widget_mini_art, R.mipmap.ic_launcher);
            }

            views.setImageViewResource(
                R.id.widget_mini_play_pause,
                state.isPlaying ? R.drawable.ic_widget_pause : R.drawable.ic_widget_play
            );

            views.setOnClickPendingIntent(
                R.id.widget_mini_info,
                WidgetStateStore.buildOpenAppIntent(context, 200)
            );
            views.setOnClickPendingIntent(
                R.id.widget_mini_art_wrap,
                WidgetStateStore.buildOpenAppIntent(context, 201)
            );
            views.setOnClickPendingIntent(
                R.id.widget_mini_play_pause,
                WidgetStateStore.buildActionBroadcastIntent(
                    context,
                    MiniPlayerWidgetProvider.class,
                    WidgetStateStore.ACTION_WIDGET_TOGGLE,
                    202
                )
            );
            views.setOnClickPendingIntent(
                R.id.widget_mini_next,
                WidgetStateStore.buildActionBroadcastIntent(
                    context,
                    MiniPlayerWidgetProvider.class,
                    WidgetStateStore.ACTION_WIDGET_NEXT,
                    203
                )
            );

            appWidgetManager.updateAppWidget(widgetId, views);
        }
    }
}
