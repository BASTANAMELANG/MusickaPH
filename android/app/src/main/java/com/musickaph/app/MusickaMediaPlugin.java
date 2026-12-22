package com.musickaph.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import com.getcapacitor.JSArray;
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

    @Override
    public void onStateChange(
        String trackId,
        int index,
        boolean isPlaying,
        boolean isBuffering,
        long positionMs,
        long durationMs,
        float speed
    ) {
        JSObject payload = new JSObject();
        payload.put("trackId", trackId);
        payload.put("index", index);
        payload.put("isPlaying", isPlaying);
        payload.put("isBuffering", isBuffering);
        payload.put("position", Math.max(0.0, positionMs / 1000.0));
        payload.put("duration", Math.max(0.0, durationMs / 1000.0));
        payload.put("speed", speed);
        notifyListeners("stateChange", payload);
    }

    @Override
    public void onError(String message) {
        JSObject payload = new JSObject();
        payload.put("message", message != null ? message : "Native playback error");
        notifyListeners("error", payload);
    }

    private void dispatchToService(Intent intent, boolean foregroundPreferred) {
        Context context = getContext();
        try {
            if (foregroundPreferred && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (RuntimeException ignored) {
            // Avoid crashing if background service start is restricted by OS
        }
    }

    @PluginMethod
    public void updatePlayback(PluginCall call) {
        String title = call.getString("title", "MusickaPH");
        String artist = call.getString("artist", "");
        String album = call.getString("album", "MusickaPH");
        String artworkUrl = call.getString("artworkUrl", "");
        double durationSec = call.getDouble("duration", 0.0);
        double positionSec = call.getDouble("position", 0.0);
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));

        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_UPDATE);
        intent.putExtra(MediaPlaybackService.EXTRA_TITLE, title);
        intent.putExtra(MediaPlaybackService.EXTRA_ARTIST, artist);
        intent.putExtra(MediaPlaybackService.EXTRA_ALBUM, album);
        intent.putExtra(MediaPlaybackService.EXTRA_ARTWORK_URL, artworkUrl);
        intent.putExtra(MediaPlaybackService.EXTRA_DURATION_MS, Math.max(0L, Math.round(durationSec * 1000.0)));
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION_MS, Math.max(0L, Math.round(positionSec * 1000.0)));
        intent.putExtra(MediaPlaybackService.EXTRA_IS_PLAYING, isPlaying);

        dispatchToService(intent, isPlaying);
        call.resolve();
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSArray tracks = call.getArray("tracks");
        int startIndex = call.getInt("startIndex", 0);
        double positionSec = call.getDouble("position", 0.0);
        boolean autoPlay = Boolean.TRUE.equals(call.getBoolean("autoPlay", true));

        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_SET_QUEUE);
        intent.putExtra(MediaPlaybackService.EXTRA_QUEUE_JSON, tracks != null ? tracks.toString() : "[]");
        intent.putExtra(MediaPlaybackService.EXTRA_START_INDEX, startIndex);
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION_MS, Math.max(0L, Math.round(positionSec * 1000.0)));
        intent.putExtra(MediaPlaybackService.EXTRA_AUTO_PLAY, autoPlay);

        dispatchToService(intent, autoPlay);
        call.resolve();
    }

    @PluginMethod
    public void play(PluginCall call) {
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_PLAY);
        dispatchToService(intent, true);
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_PAUSE);
        dispatchToService(intent, false);
        call.resolve();
    }

    @PluginMethod
    public void seek(PluginCall call) {
        double positionSec = call.getDouble("position", 0.0);
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_SEEK);
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION_MS, Math.max(0L, Math.round(positionSec * 1000.0)));
        dispatchToService(intent, false);
        call.resolve();
    }

    @PluginMethod
    public void next(PluginCall call) {
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_NEXT);
        dispatchToService(intent, false);
        call.resolve();
    }

    @PluginMethod
    public void previous(PluginCall call) {
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_PREV);
        dispatchToService(intent, false);
        call.resolve();
    }

    @PluginMethod
    public void setSpeed(PluginCall call) {
        double speed = call.getDouble("speed", 1.0);
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_SET_SPEED);
        intent.putExtra(MediaPlaybackService.EXTRA_SPEED, (float) speed);
        dispatchToService(intent, false);
        call.resolve();
    }

    @PluginMethod
    public void setSleepTimer(PluginCall call) {
        int minutes = call.getInt("minutes", -1);
        boolean endOfTrack = Boolean.TRUE.equals(call.getBoolean("endOfTrack", false));
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_SET_SLEEP_TIMER);
        intent.putExtra(MediaPlaybackService.EXTRA_SLEEP_MINUTES, minutes);
        intent.putExtra(MediaPlaybackService.EXTRA_SLEEP_AFTER_TRACK, endOfTrack);
        dispatchToService(intent, false);
        call.resolve();
    }

    @PluginMethod
    public void stopPlayback(PluginCall call) {
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_STOP);
        dispatchToService(intent, false);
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
