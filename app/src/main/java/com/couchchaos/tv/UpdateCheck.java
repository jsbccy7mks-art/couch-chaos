package com.couchchaos.tv;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Map;

/**
 * Finding and fetching a newer Couch Chaos from its GitHub releases. Plain Java (no Android), so it can be
 * tested on a normal computer. Nothing about the players or the TV is ever sent.
 */
final class UpdateCheck {
    private UpdateCheck() { }

    /** A published build. {@code build} is also the Android version code. */
    static final class Release {
        final int build;
        final String version;
        final String apkUrl;
        final long size;

        Release(int build, String version, String apkUrl, long size) {
            this.build = build;
            this.version = version;
            this.apkUrl = apkUrl;
            this.size = size;
        }
    }

    interface Progress {
        void percent(int p);
    }

    interface Cancel {
        boolean cancelled();
    }

    /** Reads the answer of GitHub's "latest release" call. Releases are tagged like v1.0.7, where 7 is the build number. */
    static Release parse(String body, String repo, String apkName) throws IOException {
        Object root = MiniJson.parse(body);
        if (!(root instanceof Map)) throw new IOException("The newest release could not be read.");
        Map<?, ?> m = (Map<?, ?>) root;
        Object tag = m.get("tag_name");
        int build = buildOf(tag instanceof String ? (String) tag : "");
        if (build <= 0) throw new IOException("The newest release is not a Couch Chaos build.");
        Object assets = m.get("assets");
        if (assets instanceof List) {
            for (Object a : (List<?>) assets) {
                if (!(a instanceof Map)) continue;
                Map<?, ?> asset = (Map<?, ?>) a;
                if (!apkName.equals(asset.get("name"))) continue;
                Object url = asset.get("browser_download_url");
                String u = url instanceof String ? (String) url : "";
                if (!u.startsWith("https://github.com/" + repo + "/releases/download/")) {
                    throw new IOException("The download address is not Couch Chaos's own.");
                }
                Object size = asset.get("size");
                long bytes = size instanceof Number ? ((Number) size).longValue() : 0L;
                return new Release(build, ((String) tag).substring(1), u, bytes);
            }
        }
        throw new IOException("The newest release has no app attached.");
    }

    /** v1.0.7 gives 7. Anything else gives 0. */
    static int buildOf(String tag) {
        if (!tag.matches("v\\d{1,4}\\.\\d{1,4}\\.\\d{1,6}")) return 0;
        return Integer.parseInt(tag.substring(tag.lastIndexOf('.') + 1));
    }

    private static HttpURLConnection open(String address, boolean json) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "CouchChaos-TV");
        if (json) c.setRequestProperty("Accept", "application/vnd.github+json");
        int code = c.getResponseCode();
        if (code != HttpURLConnection.HTTP_OK) {
            c.disconnect();
            if (code == 404) throw new IOException("No release has been published yet.");
            if (code == 403 || code == 429) throw new IOException("GitHub is busy. Try again in an hour.");
            throw new IOException("GitHub answered with error " + code + ". Try again later.");
        }
        return c;
    }

    static String fetch(String address) throws IOException {
        HttpURLConnection c = open(address, true);
        try {
            InputStream in = c.getInputStream();
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) >= 0) {
                out.write(buf, 0, n);
                if (out.size() > 2 * 1024 * 1024) throw new IOException("The answer from GitHub was too big.");
            }
            return new String(out.toByteArray(), "UTF-8");
        } finally {
            c.disconnect();
        }
    }

    /**
     * Saves the file at {@code address} to {@code target}. If {@code expectedSize} is known, a download that stops
     * early is deleted and reported, so a broken file never reaches the installer.
     */
    static void download(String address, File target, long expectedSize, Progress progress, Cancel cancel) throws IOException {
        File dir = target.getParentFile();
        if (dir != null) dir.mkdirs();
        HttpURLConnection c = open(address, false);
        long done = 0;
        int shown = -1;
        boolean ok = false;
        try {
            InputStream in = c.getInputStream();
            OutputStream out = new FileOutputStream(target);
            try {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) >= 0) {
                    if (cancel.cancelled()) throw new IOException("Cancelled");
                    out.write(buf, 0, n);
                    done += n;
                    int pct = expectedSize > 0 ? (int) Math.min(100L, done * 100L / expectedSize) : 0;
                    if (pct != shown) {
                        shown = pct;
                        progress.percent(pct);
                    }
                }
            } finally {
                out.close();
            }
            if (expectedSize > 0 && done != expectedSize) throw new IOException("The download was cut short.");
            ok = true;
        } finally {
            c.disconnect();
            if (!ok) target.delete();
        }
    }
}
