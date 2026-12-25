package com.notetrace.app;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    /** The app's own links: notetrace://new/<kind> from the shortcuts, widget and tile. */
    static final String LINK_SCHEME = "notetrace";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Reopened from Recents, a shortcut's link that started the app is not
        // a new tap: drop it before the bridge reads the launch URL.
        AppShortcutActivity.dropReplayedLink(this, savedInstanceState);
        registerPlugin(ShareIntentPlugin.class);
        registerPlugin(NoteRemindersPlugin.class);
        registerPlugin(FoldPlugin.class);
        registerPlugin(BarThemePlugin.class);
        registerPlugin(VoiceRecorderPlugin.class);
        registerPlugin(NotePrintPlugin.class);
        registerPlugin(NoteWidgetPlugin.class);
        registerPlugin(WearPairingPlugin.class);
        registerPlugin(InstallMarkerPlugin.class);
        registerPlugin(ServerMediaPlugin.class);
        ServerMediaPlugin.loadSaved(getApplicationContext());
        super.onCreate(savedInstanceState);
        // A plain-HTTP server's pictures, audio and video come through the
        // app's own origin (ServerMediaPlugin); everything else is the
        // bridge's as before.
        final String ownHost = bridge.getHost();
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse media = ServerMediaPlugin.intercept(request, ownHost);
                if (media != null) return media;
                return super.shouldInterceptRequest(view, request);
            }
        });
        ShareIntentPlugin.handleIntent(getIntent());
        NoteRemindersPlugin.handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        ShareIntentPlugin.handleIntent(intent);
        NoteRemindersPlugin.handleIntent(intent);
    }
}
