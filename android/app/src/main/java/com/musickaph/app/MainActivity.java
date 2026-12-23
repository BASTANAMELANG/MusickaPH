package com.musickaph.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.SystemBarStyle;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private long lastBackPressAtMs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(MusickaMediaPlugin.class);
        super.onCreate(savedInstanceState);

        EdgeToEdge.enable(
            this,
            SystemBarStyle.dark(Color.TRANSPARENT),
            SystemBarStyle.dark(Color.TRANSPARENT)
        );

        // Force white status bar & navigation bar icons on dark background
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        // Harden WebView settings and session persistence
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            WebSettings settings = webView.getSettings();
            settings.setDomStorageEnabled(true);
            settings.setSupportZoom(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            CookieManager.getInstance().setAcceptCookie(true);
            WebView.setWebContentsDebuggingEnabled(false);
        }

        // Double-tap back to minimize at root; keep MediaPlaybackService alive
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView currentWebView = getBridge() != null ? getBridge().getWebView() : null;
                if (currentWebView != null && currentWebView.canGoBack()) {
                    currentWebView.goBack();
                    return;
                }
                long now = System.currentTimeMillis();
                if (now - lastBackPressAtMs < 2000L) {
                    moveTaskToBack(true);
                } else {
                    lastBackPressAtMs = now;
                    Toast.makeText(
                        MainActivity.this,
                        "Press back again to minimize",
                        Toast.LENGTH_SHORT
                    ).show();
                }
            }
        });
    }
}
