package com.couchchaos.tv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.content.FileProvider;

import java.io.File;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

/**
 * Keeps Couch Chaos up to date from its GitHub releases. The TV page asks for the state (see {@link #json()})
 * and can start a check, a download or the install. Android itself asks for the final OK and only accepts an
 * update that was signed with the same key as the installed app.
 */
final class Updater {
    static final String REPO = "jsbccy7mks-art/couch-chaos";
    static final String APK = "CouchChaos.apk";
    private static final String LATEST = "https://api.github.com/repos/" + REPO + "/releases/latest";
    private static final String TAG = "CouchChaos";

    private final Activity act;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(new ThreadFactory() {
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "cc-updates");
            t.setDaemon(true);
            return t;
        }
    });

    // All of these are guarded by "this".
    private String state = "idle"; // idle checking uptodate available downloading ready failed
    private UpdateCheck.Release release;
    private File file;
    private int percent;
    private String message = "";
    private boolean needsPermission;
    private int turn; // goes up whenever something new starts, so late answers from before are dropped

    Updater(Activity act) {
        this.act = act;
    }

    // ------------------------------------------------------------------ what the TV page sees

    private int installedBuild() {
        try {
            PackageInfo pi = act.getPackageManager().getPackageInfo(act.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    private String installedVersion() {
        try {
            String v = act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName;
            return v == null ? "" : v;
        } catch (Exception e) {
            return "";
        }
    }

    private static String q(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20) b.append(String.format(Locale.US, "\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    /** The state as JSON: s, cur (installed version), v (new version), mb (size), pct, msg, perm. */
    synchronized String json() {
        StringBuilder b = new StringBuilder("{");
        b.append("\"s\":").append(q(state));
        b.append(",\"cur\":").append(q(installedVersion()));
        b.append(",\"v\":").append(q(release == null ? "" : release.version));
        b.append(",\"mb\":").append(release == null ? "0" : String.format(Locale.US, "%.1f", release.size / 1048576.0));
        b.append(",\"pct\":").append(percent);
        b.append(",\"msg\":").append(q(message));
        b.append(",\"perm\":").append(needsPermission);
        return b.append('}').toString();
    }

    private synchronized boolean waiting() {
        return "available".equals(state) || "downloading".equals(state) || "ready".equals(state) || ("failed".equals(state) && release != null);
    }

    // ------------------------------------------------------------------ actions

    /** Looks for a newer version. {@code quiet} is the look taken as the app opens: if it fails, nothing is said. */
    void check(final boolean quiet) {
        final int mine;
        synchronized (this) {
            if (waiting() || "checking".equals(state)) return;
            mine = ++turn;
            if (!quiet) {
                state = "checking";
                message = "";
            }
        }
        worker.execute(new Runnable() {
            @Override
            public void run() {
                UpdateCheck.Release found = null;
                String error = null;
                try {
                    found = UpdateCheck.parse(UpdateCheck.fetch(LATEST), REPO, APK);
                } catch (Exception e) {
                    error = explain(e);
                    Log.w(TAG, "update check failed: " + e);
                }
                synchronized (Updater.this) {
                    if (mine != turn) return;
                    if (found != null) {
                        if (found.build > installedBuild()) {
                            release = found;
                            state = "available";
                        } else {
                            state = "uptodate";
                        }
                    } else if (quiet) {
                        state = "idle";
                    } else {
                        state = "failed";
                        message = error;
                    }
                }
            }
        });
    }

    /** Downloads the new version and then hands it to Android to install. */
    void update() {
        final UpdateCheck.Release rel;
        final int mine;
        synchronized (this) {
            if (release == null || "downloading".equals(state)) return;
            rel = release;
            mine = ++turn;
            state = "downloading";
            percent = 0;
            message = "";
            needsPermission = false;
        }
        worker.execute(new Runnable() {
            @Override
            public void run() {
                File dir = new File(act.getCacheDir(), "updates");
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                final File target = new File(dir, "CouchChaos-" + rel.build + ".apk");
                try {
                    UpdateCheck.download(rel.apkUrl, target, rel.size, new UpdateCheck.Progress() {
                        @Override
                        public void percent(int p) {
                            synchronized (Updater.this) {
                                if (mine == turn) percent = p;
                            }
                        }
                    }, new UpdateCheck.Cancel() {
                        @Override
                        public boolean cancelled() {
                            synchronized (Updater.this) {
                                return mine != turn;
                            }
                        }
                    });
                    if (differentKey(target)) {
                        target.delete();
                        fail(mine, "This update was signed with a different key, so Android will not put it over the installed app. "
                                + "Uninstall Couch Chaos once, then install it again with Downloader. Later updates will work from here.");
                        return;
                    }
                    synchronized (Updater.this) {
                        if (mine != turn) return;
                        file = target;
                    }
                    startInstall(mine);
                } catch (Exception e) {
                    Log.w(TAG, "update download failed: " + e);
                    fail(mine, explain(e));
                }
            }
        });
    }

    /** Tries the install again (for example after the person allowed installing in Android's settings). */
    void install() {
        final int mine;
        synchronized (this) {
            if (file == null || !file.exists() || !"ready".equals(state)) return;
            mine = ++turn;
        }
        startInstall(mine);
    }

    void cancel() {
        synchronized (this) {
            if (!"downloading".equals(state)) return;
            turn++;
            state = release != null ? "available" : "idle";
        }
    }

    void shutdown() {
        synchronized (this) {
            turn++;
        }
        worker.shutdownNow();
    }

    // ------------------------------------------------------------------ install

    private void fail(int mine, String text) {
        synchronized (this) {
            if (mine != turn) return;
            state = "failed";
            message = text;
        }
    }

    private void startInstall(final int mine) {
        final File apk;
        synchronized (this) {
            if (mine != turn) return;
            apk = file;
        }
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !act.getPackageManager().canRequestPackageInstalls()) {
                        try {
                            act.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + act.getPackageName()))
                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        } catch (ActivityNotFoundException e) {
                            // some boxes have no shortcut to that page; the TV page says where to look
                        }
                        done(mine, true);
                        return;
                    }
                    Uri uri = FileProvider.getUriForFile(act, act.getPackageName() + ".updates", apk);
                    Intent i = new Intent(Intent.ACTION_VIEW)
                            .setDataAndType(uri, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i);
                    done(mine, false);
                } catch (ActivityNotFoundException e) {
                    fail(mine, "This TV has no app installer.");
                } catch (Exception e) {
                    Log.w(TAG, "install failed: " + e);
                    fail(mine, explain(e));
                }
            }
        });
    }

    private void done(int mine, boolean permission) {
        synchronized (this) {
            if (mine != turn) return;
            state = "ready";
            needsPermission = permission;
        }
    }

    /** True only when both keys can be read and they differ. If Android will not tell us, we let its installer decide. */
    @SuppressWarnings("deprecation")
    private boolean differentKey(File apk) {
        try {
            PackageManager pm = act.getPackageManager();
            Signature[] mine;
            Signature[] theirs;
            if (Build.VERSION.SDK_INT >= 28) {
                PackageInfo a = pm.getPackageInfo(act.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                PackageInfo b = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
                mine = a.signingInfo == null ? null : a.signingInfo.getApkContentsSigners();
                theirs = b == null || b.signingInfo == null ? null : b.signingInfo.getApkContentsSigners();
            } else {
                PackageInfo a = pm.getPackageInfo(act.getPackageName(), PackageManager.GET_SIGNATURES);
                PackageInfo b = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNATURES);
                mine = a.signatures;
                theirs = b == null ? null : b.signatures;
            }
            if (mine == null || theirs == null || mine.length == 0 || theirs.length == 0) return false;
            return !new HashSet<Signature>(Arrays.asList(mine)).equals(new HashSet<Signature>(Arrays.asList(theirs)));
        } catch (Exception e) {
            return false;
        }
    }

    private static String explain(Throwable e) {
        if (e instanceof UnknownHostException) return "Could not reach the internet. Check that the TV is online.";
        String m = e.getMessage();
        return m == null || m.trim().isEmpty() ? "Something went wrong. Try again." : m;
    }
}
