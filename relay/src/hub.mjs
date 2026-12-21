// The room logic of the Couch Chaos online relay.
//
// One "room" connects one TV (the host) with the phones that joined it. It speaks exactly the same plain-text
// messages as the TV's own server (GameServer.java), so the game on the TV does not need to know whether a phone
// came in over the home Wi-Fi or over the internet:
//
//   phone -> relay      <payload>
//   relay -> host       M|<pid>|<payload>    a message from a phone
//                       J|<pid>|             a phone connected
//                       L|<pid>|             a phone disconnected
//   host  -> relay      <target>|<payload>   target is a pid, or * for every phone
//   relay -> phone      <payload>            (or the lines "#host:up" and "#host:down")
//
// Extra lines only the relay uses:
//   "#ping" from anyone is answered with "#pong" (keeps the connection awake)
//   "#room:ok"      to the host: the room is yours
//   "#room:taken"   to the host: somebody else already uses this code, pick another one
//   "#room:none"    to a phone: there is no such room
//   "#room:full"    to a phone: the room has no space left
//   "#room:closed"  to a phone: the TV left and did not come back
//   "#room:bad" / "#room:big" / "#room:fast"   bad request, message too large, too many messages
//
// The relay never looks inside game messages and keeps nothing: when everyone leaves, the room is gone.
// This file knows nothing about Cloudflare. A "socket" is any object with send(text) and close(code, reason).

export const LIMITS = {
  players: 16,                 // phones in one room (the game itself allows 8; spare room for reconnects)
  message: 600 * 1024,         // biggest single message, in characters (a drawing is about 100 KB at most)
  hostGraceMs: 15 * 60 * 1000, // how long phones wait for a TV that dropped out before the room is closed
  phoneRate: 40,               // messages per second a phone may send, on average
  phoneBurst: 120,
  hostRate: 300,
  hostBurst: 800
};

const PID = /^[A-Za-z0-9_-]{1,40}$/;
const KEY = /^[A-Za-z0-9_-]{16,64}$/;

export function createHub(options) {
  const opt = options || {};
  const setT = opt.setTimeout || setTimeout;
  const clearT = opt.clearTimeout || clearTimeout;
  const now = opt.now || Date.now;

  let host = null;
  let hostKey = null;
  let grace = null;
  const players = new Map(); // pid -> socket
  const meta = new Map();    // socket -> { role, pid, tokens, stamp }

  function say(sock, text) {
    try { sock.send(text); } catch (e) { /* the other side is gone */ }
  }
  function end(sock, line) {
    if (line) say(sock, line);
    try { sock.close(1000, line ? line.slice(1) : 'bye'); } catch (e) { /* already closed */ }
  }
  function forget(sock) { meta.delete(sock); }

  function closeRoom() {
    clearT(grace);
    grace = null;
    const all = Array.from(players.values());
    players.clear();
    all.forEach((s) => { forget(s); end(s, '#room:closed'); });
    if (host) { forget(host); end(host, null); }
    host = null;
    hostKey = null;
  }

  // a socket may send `rate` messages a second, with a burst of `burst` at once
  function allowed(m) {
    const t = now();
    const rate = m.role === 'host' ? LIMITS.hostRate : LIMITS.phoneRate;
    const burst = m.role === 'host' ? LIMITS.hostBurst : LIMITS.phoneBurst;
    m.tokens = Math.min(burst, m.tokens + (t - m.stamp) * rate / 1000);
    m.stamp = t;
    if (m.tokens < 1) return false;
    m.tokens -= 1;
    return true;
  }
  function track(sock, role, pid) {
    const burst = role === 'host' ? LIMITS.hostBurst : LIMITS.phoneBurst;
    meta.set(sock, { role, pid, tokens: burst, stamp: now() });
  }

  return {
    attachHost(sock, key) {
      if (typeof key !== 'string' || !KEY.test(key)) { end(sock, '#room:bad'); return; }
      if (hostKey && key !== hostKey) { end(sock, '#room:taken'); return; }
      hostKey = key;
      clearT(grace);
      grace = null;
      const old = host;
      host = sock;
      track(sock, 'host', null);
      if (old && old !== sock) { forget(old); end(old, null); }
      say(sock, '#room:ok');
      players.forEach((s, pid) => say(sock, 'J|' + pid + '|'));
      players.forEach((s) => say(s, '#host:up'));
    },

    attachPlayer(sock, pid) {
      if (typeof pid !== 'string' || !PID.test(pid)) { end(sock, '#room:bad'); return; }
      if (!hostKey) { end(sock, '#room:none'); return; }
      const old = players.get(pid);
      if (!old && players.size >= LIMITS.players) { end(sock, '#room:full'); return; }
      players.set(pid, sock);
      track(sock, 'player', pid);
      if (old) { forget(old); end(old, null); }
      say(sock, host ? '#host:up' : '#host:down');
      if (host) say(host, 'J|' + pid + '|');
    },

    message(sock, text) {
      const m = meta.get(sock);
      if (!m || typeof text !== 'string') return;
      if (text.length > LIMITS.message) { this.closed(sock); end(sock, '#room:big'); return; }
      if (!allowed(m)) { this.closed(sock); end(sock, '#room:fast'); return; }
      if (text === '#ping') { say(sock, '#pong'); return; }
      if (m.role === 'player') {
        if (host) say(host, 'M|' + m.pid + '|' + text);
        return;
      }
      const bar = text.indexOf('|');
      if (bar < 0) return;
      const target = text.slice(0, bar);
      const payload = text.slice(bar + 1);
      if (target === '*') players.forEach((s) => say(s, payload));
      else { const p = players.get(target); if (p) say(p, payload); }
    },

    closed(sock) {
      const m = meta.get(sock);
      if (!m) return; // already replaced or removed
      forget(sock);
      if (m.role === 'host') {
        if (host !== sock) return;
        host = null;
        players.forEach((s) => say(s, '#host:down'));
        clearT(grace);
        grace = setT(closeRoom, LIMITS.hostGraceMs);
      } else if (players.get(m.pid) === sock) {
        players.delete(m.pid);
        if (host) say(host, 'L|' + m.pid + '|');
      }
    },

    stats() { return { host: !!host, players: players.size, open: !!hostKey }; }
  };
}
