package com.couchchaos.tv;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;

/**
 * Couch Chaos for Android TV.
 *
 * The app is a thin shell: it starts a tiny web server (GameServer) and shows the TV page from it in a
 * WebView. Phones and tablets open the same server in their browser by scanning the QR code, so nobody
 * has to install anything. All of the game itself lives in the web files under assets/web.
 */
public class MainActivity extends Activity {

    private static final String TAG = "CouchChaos";
    private static final int PREFERRED_PORT = 8080;

    private WebView webView;
    private GameServer server;
    private Updater updater;
    private volatile boolean destroyed;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF1B1035);
        webView.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        updater = new Updater(this);
        configure(webView);
        webView.addJavascriptInterface(new UpdateBridge(), "CCApp");
        setContentView(webView);
        webView.requestFocus();
        goImmersive();

        startServerAndLoad();
    }

    private void configure(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);                       // the TV's font size setting must not change the layout
        s.setCacheMode(WebSettings.LOAD_NO_CACHE); // always use the pages that ship inside this version of the app
        w.clearCache(true);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);

        w.setWebViewClient(new WebViewClient() {
            private boolean mine(String url) {
                return url != null && url.startsWith("http://127.0.0.1:");
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !mine(request.getUrl().toString()); // never wander off to another site
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !mine(url);
            }

            @android.annotation.TargetApi(Build.VERSION_CODES.O)
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The WebView's own process died (usually out of memory). Start the screen again
                // instead of crashing; phones reconnect by themselves.
                Log.w(TAG, "WebView render process gone, restarting");
                if (!destroyed) recreate();
                return true;
            }
        });

        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d(TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
                return true;
            }
        });
    }

    private void startServerAndLoad() {
        final GameServer.Resources assets = new GameServer.Resources() {
            @Override
            public InputStream open(String path) throws IOException {
                try {
                    return getAssets().open("web/" + path);
                } catch (IOException e) {
                    throw new FileNotFoundException(path);
                }
            }
        };
        // Opening sockets happens off the main thread.
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    final GameServer gs = new GameServer(PREFERRED_PORT, assets);
                    final int port = gs.start();
                    if (destroyed) { gs.stop(); return; } // the screen was closed while we were starting
                    server = gs;
                    updater.check(true); // a quiet look for a newer version; the menu shows it if there is one
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            if (destroyed) return;
                            webView.loadUrl("http://127.0.0.1:" + port + "/tv");
                        }
                    });
                } catch (final Exception e) {
                    Log.e(TAG, "could not start the game server", e);
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            if (destroyed) return;
                            webView.loadData("<body style='background:#1B1035;color:#fff;font:32px sans-serif;text-align:center;padding-top:20%'>"
                                    + "Couch Chaos could not start.<br><br><small>Please check that the TV is connected to Wi-Fi or a network cable, then restart the app.<br>"
                                    + String.valueOf(e.getMessage()).replace("<", "") + "</small></body>", "text/html", "UTF-8");
                        }
                    });
                }
            }
        }, "cc-start").start();
    }

    /** The remote's BACK button: let the game handle it first (menus, "stop the game?"), and leave the app only if it says no. */
    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return !!(window.cc&&window.cc.onBack&&window.cc.onBack());}catch(e){return false;}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (!"true".equals(value)) finish();
                    }
                });
    }

    private void goImmersive() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            goImmersive();
            if (webView != null) webView.requestFocus();
        }
    }

    /**
     * What the TV page can ask the app for. The page is only ever loaded from this app's own server (see
     * shouldOverrideUrlLoading), and phones are not in this WebView, so nobody else can reach these.
     */
    private class UpdateBridge {
        @JavascriptInterface
        public String state() {
            return updater.json();
        }

        @JavascriptInterface
        public void check() {
            updater.check(false);
        }

        @JavascriptInterface
        public void update() {
            updater.update();
        }

        @JavascriptInterface
        public void install() {
            updater.install();
        }

        @JavascriptInterface
        public void cancel() {
            updater.cancel();
        }
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        if (updater != null) updater.shutdown();
        GameServer gs = server;
        if (gs != null) gs.stop();
        if (webView != null) {
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) parent.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
