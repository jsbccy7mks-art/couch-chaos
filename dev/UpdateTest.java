package com.couchchaos.tv;

import com.sun.net.httpserver.HttpServer;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Random;
import java.util.concurrent.atomic.AtomicInteger;

/** Tests the update check on a normal JVM: javac -d /tmp/ut app/src/main/java/com/couchchaos/tv/{MiniJson,UpdateCheck}.java dev/UpdateTest.java */
public class UpdateTest {
    static int failed = 0;

    static void ok(boolean c, String name) {
        System.out.println((c ? "PASS " : "FAIL ") + name);
        if (!c) failed++;
    }

    static final String REPO = "jsbccy7mks-art/couch-chaos";
    static final String FIXTURE = "{\"url\":\"https://api.github.com/repos/x/releases/1\",\"tag_name\":\"v1.0.7\",\"name\":\"Couch Chaos 1.0.7\","
            + "\"draft\":false,\"prerelease\":false,\"author\":{\"login\":\"github-actions[bot]\",\"id\":41898282,\"site_admin\":false},"
            + "\"body\":\"Fun \\u2728 stuff\\nline two \\\"quoted\\\"\",\"assets\":["
            + "{\"name\":\"notes.txt\",\"size\":12,\"browser_download_url\":\"https://github.com/" + REPO + "/releases/download/v1.0.7/notes.txt\"},"
            + "{\"name\":\"CouchChaos.apk\",\"size\":1234567,\"content_type\":\"application/vnd.android.package-archive\","
            + "\"browser_download_url\":\"https://github.com/" + REPO + "/releases/download/v1.0.7/CouchChaos.apk\"}]}";

    static boolean throwsMessage(Runnable0 r, String contains) {
        try {
            r.run();
            return false;
        } catch (IOException e) {
            return e.getMessage() != null && e.getMessage().contains(contains);
        }
    }

    interface Runnable0 {
        void run() throws IOException;
    }

    public static void main(String[] args) throws Exception {
        // ---- JSON reader
        Object o = MiniJson.parse(" {\"a\": [1, 2.5, -3e2, true, false, null, \"x\\u00e9\\n\"], \"b\": {}, \"c\": []} ");
        java.util.Map<?, ?> m = (java.util.Map<?, ?>) o;
        java.util.List<?> a = (java.util.List<?>) m.get("a");
        ok(a.size() == 7 && ((Double) a.get(0)).doubleValue() == 1.0 && ((Double) a.get(1)).doubleValue() == 2.5 && ((Double) a.get(2)).doubleValue() == -300.0, "numbers parse");
        ok(Boolean.TRUE.equals(a.get(3)) && Boolean.FALSE.equals(a.get(4)), "true and false parse");
        ok(a.get(6).equals("x\u00e9\n"), "string escapes parse");
        ok(a.get(5) == null, "null parses");
        for (String bad : new String[] {"", "{", "{\"a\":}", "[1,]", "{\"a\" 1}", "\"abc", "tru", "{\"a\":1} x", "[\"\\q\"]", "[\"\\u12\"]"}) {
            boolean threw = false;
            try {
                MiniJson.parse(bad);
            } catch (IOException e) {
                threw = true;
            }
            ok(threw, "bad json is refused: " + bad);
        }
        StringBuilder deep = new StringBuilder();
        for (int i = 0; i < 200; i++) deep.append('[');
        boolean threw = false;
        try { MiniJson.parse(deep.toString()); } catch (IOException e) { threw = true; }
        ok(threw, "very deep nesting is refused instead of crashing");

        // ---- release parsing
        UpdateCheck.Release r = UpdateCheck.parse(FIXTURE, REPO, "CouchChaos.apk");
        ok(r.build == 7 && r.version.equals("1.0.7") && r.size == 1234567 && r.apkUrl.endsWith("/v1.0.7/CouchChaos.apk"), "a real-looking release is read (build 7)");
        ok(UpdateCheck.buildOf("v1.0.12") == 12 && UpdateCheck.buildOf("build-5") == 0 && UpdateCheck.buildOf("v1.0") == 0 && UpdateCheck.buildOf("") == 0, "tags: v1.0.12 is build 12, others are not builds");
        ok(throwsMessage(() -> UpdateCheck.parse(FIXTURE.replace("v1.0.7", "latest"), REPO, "CouchChaos.apk"), "not a Couch Chaos build"), "a release with a strange tag is refused");
        ok(throwsMessage(() -> UpdateCheck.parse(FIXTURE.replace("CouchChaos.apk", "Other.apk"), REPO, "CouchChaos.apk"), "no app attached"), "a release without the app is refused");
        ok(throwsMessage(() -> UpdateCheck.parse(FIXTURE.replace("github.com/" + REPO, "evil.example.com/x"), REPO, "CouchChaos.apk"), "not Couch Chaos's own"), "a download address on another site is refused");
        ok(throwsMessage(() -> UpdateCheck.parse("[1,2]", REPO, "CouchChaos.apk"), "could not be read"), "an answer that is not an object is refused");

        // ---- network: a fake GitHub
        final byte[] apk = new byte[300000];
        new Random(5).nextBytes(apk);
        final AtomicInteger hits = new AtomicInteger();
        HttpServer srv = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        srv.createContext("/latest", ex -> { hits.incrementAndGet(); byte[] b = FIXTURE.getBytes("UTF-8"); ex.sendResponseHeaders(200, b.length); ex.getResponseBody().write(b); ex.close(); });
        srv.createContext("/missing", ex -> { ex.sendResponseHeaders(404, -1); ex.close(); });
        srv.createContext("/busy", ex -> { ex.sendResponseHeaders(403, -1); ex.close(); });
        srv.createContext("/broken", ex -> { ex.sendResponseHeaders(500, -1); ex.close(); });
        srv.createContext("/file", ex -> { ex.sendResponseHeaders(200, apk.length); OutputStream os = ex.getResponseBody(); os.write(apk); os.close(); });
        srv.createContext("/redirect", ex -> { ex.getResponseHeaders().add("Location", "http://127.0.0.1:" + srv0(ex) + "/file"); ex.sendResponseHeaders(302, -1); ex.close(); });
        srv.start();
        final String base = "http://127.0.0.1:" + srv.getAddress().getPort();
        try {
            ok(UpdateCheck.parse(UpdateCheck.fetch(base + "/latest"), REPO, "CouchChaos.apk").build == 7, "fetching the latest release over http works");
            ok(throwsMessage(() -> UpdateCheck.fetch(base + "/missing"), "No release has been published"), "404 says no release has been published");
            ok(throwsMessage(() -> UpdateCheck.fetch(base + "/busy"), "GitHub is busy"), "403 says GitHub is busy");
            ok(throwsMessage(() -> UpdateCheck.fetch(base + "/broken"), "error 500"), "500 gives a readable message");

            File dir = Files.createTempDirectory("cc-upd").toFile();
            File f = new File(dir, "sub/CouchChaos-7.apk");
            final AtomicInteger last = new AtomicInteger(-1);
            final AtomicInteger calls = new AtomicInteger();
            UpdateCheck.download(base + "/file", f, apk.length, p -> { last.set(p); calls.incrementAndGet(); }, () -> false);
            ok(f.exists() && Arrays.equals(Files.readAllBytes(f.toPath()), apk), "the download is saved byte for byte");
            ok(last.get() == 100 && calls.get() >= 2, "progress is reported up to 100 (" + calls.get() + " updates)");

            File g = new File(dir, "viaredirect.apk");
            UpdateCheck.download(base + "/redirect", g, apk.length, p -> { }, () -> false);
            ok(g.exists() && g.length() == apk.length, "a redirect to another address is followed (like GitHub does)");

            File h = new File(dir, "short.apk");
            ok(throwsMessage(() -> UpdateCheck.download(base + "/file", h, apk.length + 10, p -> { }, () -> false), "cut short"), "a download that is shorter than promised is refused");
            ok(!h.exists(), "and the broken file is deleted");

            File k = new File(dir, "cancel.apk");
            ok(throwsMessage(() -> UpdateCheck.download(base + "/file", k, apk.length, p -> { }, () -> true), "Cancelled"), "cancelling stops the download");
            ok(!k.exists(), "and leaves no file behind");

            File l = new File(dir, "nosize.apk");
            UpdateCheck.download(base + "/file", l, 0, p -> { }, () -> false);
            ok(l.length() == apk.length, "a download without a known size still works");
        } finally {
            srv.stop(0);
        }
        System.out.println(failed == 0 ? "ALL PASSED" : failed + " FAILED");
        System.exit(failed == 0 ? 0 : 1);
    }

    static int srv0(com.sun.net.httpserver.HttpExchange ex) {
        return ex.getLocalAddress().getPort();
    }
}
