package com.couchchaos.tv;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.BufferedInputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Tiny web server that lives on the TV.
 *
 * - Serves the game pages (TV screen and phone controller) from the app's assets.
 * - Runs a WebSocket hub: the TV page connects as the "host", phones connect as "players".
 *   The hub never looks inside game messages, it only forwards them.
 *
 * Wire format (plain text, no JSON parsing needed here):
 *   player -> server        <payload>
 *   server -> host          M|<pid>|<payload>   (message from a player)
 *                           J|<pid>|            (player connected)
 *                           L|<pid>|            (player disconnected)
 *   host   -> server        <target>|<payload>  (target is a pid, or * for every player)
 *   server -> player        <payload>           (or "#host:up" / "#host:down" status lines)
 *
 * Pure Java (no Android classes) so it can be tested on a normal JVM.
 * Java 8 syntax only.
 */
public class GameServer {

    public interface Resources {
        /** Open a file under the web root, e.g. "tv.html". Throw FileNotFoundException if missing. */
        InputStream open(String path) throws IOException;
    }

    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final Charset LATIN1 = Charset.forName("ISO-8859-1");
    private static final String WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final int MAX_MESSAGE = 2 * 1024 * 1024;
    private static final int MAX_PENDING_BYTES = 8 * 1024 * 1024;
    private static final int PING_EVERY_MS = 15000;
    private static final int IDLE_TIMEOUT_MS = 50000;

    private final Resources resources;
    private final int preferredPort;
    private ServerSocket serverSocket;
    private volatile boolean running;
    private volatile int port;
    private ExecutorService pool;
    private ScheduledExecutorService timer;
    private volatile WsConn host;
    private final ConcurrentHashMap<String, WsConn> players = new ConcurrentHashMap<String, WsConn>();

    public GameServer(int preferredPort, Resources resources) {
        this.preferredPort = preferredPort;
        this.resources = resources;
    }

    public int getPort() {
        return port;
    }

    /** Starts listening. Tries the preferred port and the next few if it is busy. Returns the bound port. */
    public synchronized int start() throws IOException {
        if (running) return port;
        IOException last = null;
        ServerSocket ss = null;
        for (int p = preferredPort; p < preferredPort + 12; p++) {
            try {
                ss = new ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new InetSocketAddress(p), 64);
                port = p;
                break;
            } catch (IOException e) {
                last = e;
                try { ss.close(); } catch (Exception ignore) { }
                ss = null;
            }
        }
        if (ss == null) throw last != null ? last : new IOException("Could not open a port");
        serverSocket = ss;
        running = true;
        pool = Executors.newCachedThreadPool(new DaemonFactory("cc-conn"));
        timer = Executors.newSingleThreadScheduledExecutor(new DaemonFactory("cc-ping"));
        timer.scheduleAtFixedRate(new Runnable() {
            public void run() {
                WsConn h = host;
                if (h != null) h.sendPing();
                for (WsConn c : players.values()) c.sendPing();
            }
        }, PING_EVERY_MS, PING_EVERY_MS, TimeUnit.MILLISECONDS);
        Thread t = new Thread(new Runnable() {
            public void run() { acceptLoop(); }
        }, "cc-accept");
        t.setDaemon(true);
        t.start();
        return port;
    }

    public synchronized void stop() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (IOException ignore) { }
        WsConn h = host;
        if (h != null) h.close();
        for (WsConn c : players.values()) c.close();
        if (timer != null) timer.shutdownNow();
        if (pool != null) pool.shutdownNow();
    }

    // ------------------------------------------------------------------ accept / HTTP

    private void acceptLoop() {
        while (running) {
            try {
                final Socket s = serverSocket.accept();
                pool.execute(new Runnable() {
                    public void run() { handle(s); }
                });
            } catch (IOException e) {
                if (!running) return;
            } catch (RuntimeException e) {
                if (!running) return;
            }
        }
    }

    private void handle(Socket s) {
        boolean keepOpen = false;
        try {
            s.setTcpNoDelay(true);
            s.setSoTimeout(15000);
            InputStream in = new BufferedInputStream(s.getInputStream(), 8192);
            OutputStream out = s.getOutputStream();
            String head = readHead(in);
            if (head == null) return;
            String[] lines = head.split("\r\n");
            String[] first = lines[0].split(" ");
            if (first.length < 2) return;
            String method = first[0];
            String target = first[1];
            Map<String, String> headers = new HashMap<String, String>();
            for (int i = 1; i < lines.length; i++) {
                int c = lines[i].indexOf(':');
                if (c > 0) headers.put(lines[i].substring(0, c).trim().toLowerCase(), lines[i].substring(c + 1).trim());
            }
            String path = target;
            String query = "";
            int qi = target.indexOf('?');
            if (qi >= 0) { path = target.substring(0, qi); query = target.substring(qi + 1); }

            if ("/ws".equals(path) && "websocket".equalsIgnoreCase(headers.get("upgrade"))) {
                keepOpen = true;
                handleWebSocket(s, in, out, headers, query);
            } else {
                handleHttp(method, path, out);
            }
        } catch (IOException e) {
            // client went away, nothing to do
        } catch (RuntimeException e) {
            // never let one bad request take the server down
        } finally {
            if (!keepOpen) {
                try { s.close(); } catch (IOException ignore) { }
            }
        }
    }

    private void handleHttp(String method, String path, OutputStream out) throws IOException {
        boolean head = "HEAD".equals(method);
        if (!"GET".equals(method) && !head) {
            sendHttp(out, 405, "text/plain; charset=utf-8", "Method not allowed".getBytes(UTF8), false);
            return;
        }
        if ("/".equals(path)) path = "/play.html";
        else if ("/tv".equals(path)) path = "/tv.html";
        else if ("/info".equals(path)) {
            String ip = findLanIp();
            String json = "{\"ip\":" + (ip == null ? "null" : "\"" + ip + "\"") + ",\"port\":" + port + "}";
            sendHttp(out, 200, "application/json; charset=utf-8", json.getBytes(UTF8), head);
            return;
        } else if ("/favicon.ico".equals(path)) {
            sendHttp(out, 204, "image/x-icon", new byte[0], head);
            return;
        }
        String rel = path.startsWith("/") ? path.substring(1) : path;
        if (rel.length() == 0 || !rel.matches("[A-Za-z0-9_./-]+") || rel.contains("..") || rel.startsWith(".")) {
            sendHttp(out, 404, "text/plain; charset=utf-8", "Not found".getBytes(UTF8), head);
            return;
        }
        byte[] data;
        try {
            InputStream is = resources.open(rel);
            try { data = readAll(is); } finally { try { is.close(); } catch (IOException ignore) { } }
        } catch (FileNotFoundException e) {
            sendHttp(out, 404, "text/plain; charset=utf-8", "Not found".getBytes(UTF8), head);
            return;
        }
        sendHttp(out, 200, contentType(rel), data, head);
    }

    private static void sendHttp(OutputStream out, int code, String type, byte[] body, boolean headOnly) throws IOException {
        String reason = code == 200 ? "OK" : code == 204 ? "No Content" : code == 404 ? "Not Found" : code == 405 ? "Method Not Allowed" : code == 403 ? "Forbidden" : "Bad Request";
        String head = "HTTP/1.1 " + code + " " + reason + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Cache-Control: no-cache\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes(LATIN1));
        if (!headOnly) out.write(body);
        out.flush();
    }

    private static String contentType(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".html")) return "text/html; charset=utf-8";
        if (n.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (n.endsWith(".css")) return "text/css; charset=utf-8";
        if (n.endsWith(".json")) return "application/json; charset=utf-8";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".ico")) return "image/x-icon";
        if (n.endsWith(".woff2")) return "font/woff2";
        if (n.endsWith(".woff")) return "font/woff";
        if (n.endsWith(".txt")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        int state = 0;
        while (bos.size() < 16384) {
            int b = in.read();
            if (b < 0) return null;
            bos.write(b);
            if (b == '\r' && (state == 0 || state == 2)) state++;
            else if (b == '\n' && (state == 1 || state == 3)) state++;
            else state = (b == '\r') ? 1 : 0;
            if (state == 4) return new String(bos.toByteArray(), LATIN1);
        }
        return null;
    }

    private static byte[] readAll(InputStream is) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toByteArray();
    }

    private static Map<String, String> parseQuery(String q) {
        Map<String, String> m = new HashMap<String, String>();
        if (q == null || q.length() == 0) return m;
        for (String part : q.split("&")) {
            int e = part.indexOf('=');
            if (e > 0) m.put(part.substring(0, e), part.substring(e + 1));
        }
        return m;
    }

    // ------------------------------------------------------------------ WebSocket hub

    private void handleWebSocket(Socket s, InputStream in, OutputStream out, Map<String, String> headers, String query) throws IOException {
        String key = headers.get("sec-websocket-key");
        Map<String, String> q = parseQuery(query);
        String role = q.get("role");
        String pid = null;
        if (key == null) {
            sendHttp(out, 400, "text/plain", "Bad request".getBytes(UTF8), false);
            closeQuietly(s);
            return;
        }
        if ("host".equals(role)) {
            // Only the TV itself may be the host, so a phone can never take over the game.
            if (!s.getInetAddress().isLoopbackAddress()) {
                sendHttp(out, 403, "text/plain", "Forbidden".getBytes(UTF8), false);
                closeQuietly(s);
                return;
            }
        } else if ("player".equals(role)) {
            pid = q.get("pid");
            if (pid == null || !pid.matches("[A-Za-z0-9_-]{1,40}")) {
                sendHttp(out, 400, "text/plain", "Bad request".getBytes(UTF8), false);
                closeQuietly(s);
                return;
            }
        } else {
            sendHttp(out, 400, "text/plain", "Bad request".getBytes(UTF8), false);
            closeQuietly(s);
            return;
        }

        String accept;
        try {
            MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
            accept = base64(sha1.digest((key + WS_GUID).getBytes(LATIN1)));
        } catch (java.security.NoSuchAlgorithmException e) {
            closeQuietly(s);
            return;
        }
        String resp = "HTTP/1.1 101 Switching Protocols\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
        out.write(resp.getBytes(LATIN1));
        out.flush();
        s.setSoTimeout(IDLE_TIMEOUT_MS);

        final WsConn c = new WsConn(s, in, out, pid);
        pool.execute(new Runnable() {
            public void run() { c.writerLoop(); }
        });
        if (pid == null) registerHost(c); else registerPlayer(c);
        try {
            c.readLoop();
        } catch (IOException e) {
            // closed or timed out
        } finally {
            c.close();
            unregister(c);
        }
    }

    private void registerHost(WsConn c) {
        WsConn old = host;
        host = c;
        if (old != null) old.close();
        for (String pid : players.keySet()) c.sendText("J|" + pid + "|");
        for (WsConn p : players.values()) p.sendText("#host:up");
    }

    private void registerPlayer(WsConn c) {
        WsConn old = players.put(c.pid, c);
        if (old != null) old.close();
        c.sendText(host != null ? "#host:up" : "#host:down");
        WsConn h = host;
        if (h != null) h.sendText("J|" + c.pid + "|");
    }

    private void unregister(WsConn c) {
        if (c.pid == null) {
            if (host == c) {
                host = null;
                for (WsConn p : players.values()) p.sendText("#host:down");
            }
        } else if (players.remove(c.pid, c)) {
            WsConn h = host;
            if (h != null) h.sendText("L|" + c.pid + "|");
        }
    }

    private void onText(WsConn c, String text) {
        if (c.pid != null) {
            if ("#ping".equals(text)) { c.sendText("#pong"); return; } // the phone checking that the connection is alive
            WsConn h = host;
            if (h != null) h.sendText("M|" + c.pid + "|" + text);
            return;
        }
        // from the host: "<target>|<payload>"
        int bar = text.indexOf('|');
        if (bar < 0) return;
        String target = text.substring(0, bar);
        String payload = text.substring(bar + 1);
        if ("*".equals(target)) {
            for (WsConn p : players.values()) p.sendText(payload);
        } else {
            WsConn p = players.get(target);
            if (p != null) p.sendText(payload);
        }
    }

    private static void closeQuietly(Socket s) {
        try { s.close(); } catch (IOException ignore) { }
    }

    private final class WsConn {
        final Socket socket;
        final InputStream in;
        final OutputStream out;
        final String pid; // null for the host
        final LinkedBlockingQueue<byte[]> queue = new LinkedBlockingQueue<byte[]>();
        final AtomicInteger pending = new AtomicInteger();
        volatile boolean open = true;

        WsConn(Socket socket, InputStream in, OutputStream out, String pid) {
            this.socket = socket;
            this.in = in;
            this.out = out;
            this.pid = pid;
        }

        void sendText(String s) {
            enqueue(frame(0x1, s.getBytes(UTF8)));
        }

        void sendPing() {
            enqueue(frame(0x9, new byte[0]));
        }

        void enqueue(byte[] f) {
            if (!open) return;
            if (pending.addAndGet(f.length) > MAX_PENDING_BYTES) {
                close(); // a phone that cannot keep up is dropped rather than stalling the game
                return;
            }
            queue.offer(f);
        }

        void writerLoop() {
            try {
                while (open) {
                    byte[] f = queue.poll(1, TimeUnit.SECONDS);
                    if (f == null) continue;
                    pending.addAndGet(-f.length);
                    out.write(f);
                    if (queue.isEmpty()) out.flush();
                }
            } catch (Exception e) {
                // fall through to close
            } finally {
                close();
            }
        }

        void close() {
            if (!open) return;
            open = false;
            try { socket.close(); } catch (IOException ignore) { }
        }

        private int readByte() throws IOException {
            int b = in.read();
            if (b < 0) throw new EOFException();
            return b;
        }

        private void readFully(byte[] buf) throws IOException {
            int off = 0;
            while (off < buf.length) {
                int n = in.read(buf, off, buf.length - off);
                if (n < 0) throw new EOFException();
                off += n;
            }
        }

        void readLoop() throws IOException {
            ByteArrayOutputStream msg = new ByteArrayOutputStream();
            int msgOp = 0;
            while (open) {
                int b0 = readByte();
                int b1 = readByte();
                boolean fin = (b0 & 0x80) != 0;
                int op = b0 & 0x0F;
                boolean masked = (b1 & 0x80) != 0;
                long len = b1 & 0x7F;
                if (len == 126) {
                    len = (readByte() << 8) | readByte();
                } else if (len == 127) {
                    len = 0;
                    for (int i = 0; i < 8; i++) len = (len << 8) | readByte();
                }
                if (len < 0 || len > MAX_MESSAGE) throw new IOException("message too large");
                byte[] mask = null;
                if (masked) {
                    mask = new byte[4];
                    readFully(mask);
                }
                byte[] data = new byte[(int) len];
                readFully(data);
                if (masked) {
                    for (int i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
                }
                switch (op) {
                    case 0x8: // close
                        return;
                    case 0x9: // ping -> pong
                        enqueue(frame(0xA, data));
                        break;
                    case 0xA: // pong, nothing to do (any traffic resets the idle timeout)
                        break;
                    case 0x0:
                    case 0x1:
                    case 0x2:
                        if (op != 0) { msg.reset(); msgOp = op; }
                        msg.write(data, 0, data.length);
                        if (msg.size() > MAX_MESSAGE) throw new IOException("message too large");
                        if (fin) {
                            if (msgOp == 0x1) onText(this, new String(msg.toByteArray(), UTF8));
                            msg.reset();
                        }
                        break;
                    default:
                        break;
                }
            }
        }
    }

    private static byte[] frame(int opcode, byte[] payload) {
        int len = payload.length;
        int headLen = len < 126 ? 2 : (len <= 0xFFFF ? 4 : 10);
        byte[] f = new byte[headLen + len];
        f[0] = (byte) (0x80 | opcode);
        if (len < 126) {
            f[1] = (byte) len;
        } else if (len <= 0xFFFF) {
            f[1] = 126;
            f[2] = (byte) (len >> 8);
            f[3] = (byte) len;
        } else {
            f[1] = 127;
            for (int i = 0; i < 8; i++) f[2 + i] = (byte) (((long) len) >> (8 * (7 - i)));
        }
        System.arraycopy(payload, 0, f, headLen, len);
        return f;
    }

    private static String base64(byte[] in) {
        final String chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < in.length; i += 3) {
            int b = (in[i] & 0xFF) << 16;
            if (i + 1 < in.length) b |= (in[i + 1] & 0xFF) << 8;
            if (i + 2 < in.length) b |= (in[i + 2] & 0xFF);
            sb.append(chars.charAt((b >> 18) & 63));
            sb.append(chars.charAt((b >> 12) & 63));
            sb.append(i + 1 < in.length ? chars.charAt((b >> 6) & 63) : '=');
            sb.append(i + 2 < in.length ? chars.charAt(b & 63) : '=');
        }
        return sb.toString();
    }

    private static final class DaemonFactory implements ThreadFactory {
        private final String name;
        private final AtomicInteger n = new AtomicInteger();
        DaemonFactory(String name) { this.name = name; }
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, name + "-" + n.incrementAndGet());
            t.setDaemon(true);
            return t;
        }
    }

    // ------------------------------------------------------------------ helpers for the app

    /** The TV's address on the home network, or null if it is not connected to Wi-Fi or Ethernet. */
    public static String findLanIp() {
        String override = System.getProperty("cc.ip");
        if (override != null && override.length() > 0) return override;
        String best = null;
        int bestScore = -1;
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            while (ifs != null && ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName() == null ? "" : ni.getName().toLowerCase();
                if (name.startsWith("rmnet") || name.startsWith("tun") || name.startsWith("dummy")
                        || name.startsWith("docker") || name.startsWith("p2p") || name.startsWith("veth")
                        || name.startsWith("ccmni") || name.startsWith("lo")) continue;
                int score = name.startsWith("wlan") ? 30 : (name.startsWith("eth") || name.startsWith("en")) ? 20 : 10;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress() || a.isLinkLocalAddress()) continue;
                    int sc = score + (a.isSiteLocalAddress() ? 5 : 0);
                    if (sc > bestScore) {
                        bestScore = sc;
                        best = a.getHostAddress();
                    }
                }
            }
        } catch (SocketException e) {
            // no network
        }
        return best;
    }
}
