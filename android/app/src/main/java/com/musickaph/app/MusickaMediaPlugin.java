package com.musickaph.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "MusickaMedia",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class MusickaMediaPlugin extends Plugin implements MediaPlaybackService.MediaActionListener {

    @Override
    public void load() {
        super.load();
        MediaPlaybackService.setActionListener(this);
    }

    @Override
    protected void handleOnDestroy() {
        MediaPlaybackService.setActionListener(null);
        super.handleOnDestroy();
    }

    @Override
    public void onMediaAction(String action, long seekTimeMs) {
        JSObject payload = new JSObject();
        payload.put("action", action);
        if (seekTimeMs >= 0L) {
            payload.put("seekTime", seekTimeMs / 1000.0);
        }
        notifyListeners("mediaAction", payload);
    }

    @PluginMethod
    public void updatePlayback(PluginCall call) {
        Context context = getContext();
        String title = call.getString("title", "MusickaPH");
        String artist = call.getString("artist", "");
        String album = call.getString("album", "MusickaPH");
        String artworkUrl = call.getString("artworkUrl", "");
        double durationSec = call.getDouble("duration", 0.0);
        double positionSec = call.getDouble("position", 0.0);
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));

        Intent intent = new Intent(context, MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_UPDATE);
        intent.putExtra(MediaPlaybackService.EXTRA_TITLE, title);
        intent.putExtra(MediaPlaybackService.EXTRA_ARTIST, artist);
        intent.putExtra(MediaPlaybackService.EXTRA_ALBUM, album);
        intent.putExtra(MediaPlaybackService.EXTRA_ARTWORK_URL, artworkUrl);
        intent.putExtra(MediaPlaybackService.EXTRA_DURATION_MS, Math.max(0L, Math.round(durationSec * 1000.0)));
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION_MS, Math.max(0L, Math.round(positionSec * 1000.0)));
        intent.putExtra(MediaPlaybackService.EXTRA_IS_PLAYING, isPlaying);

        try {
            if (isPlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (RuntimeException ignored) {
            // Avoid crashing if background service start is restricted by OS
        }

        call.resolve();
    }

    @PluginMethod
    public void stopPlayback(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_STOP);
        try {
            context.startService(intent);
        } catch (RuntimeException ignored) {
            // Service may not be running
        }
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }

        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }

        requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
    }

    @PermissionCallback
    private void notificationsPermissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }
}
