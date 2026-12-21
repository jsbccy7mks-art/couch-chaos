// The online relay running on a normal computer, for testing without Cloudflare.
// It uses exactly the same room logic (../src/hub.mjs) and the same addresses as the real one.
//
//   relay/build-public.sh
//   node relay/dev/dev-relay.mjs 8787
//
// Needs the "ws" package (it is only used here, never by the real relay). Point WS_PATH at it if it lives elsewhere.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHub } from '../src/hub.mjs';

const require = createRequire(import.meta.url);
const { WebSocketServer } = require(process.env.WS_PATH || '/opt/npm-tools/node_modules/ws');
const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, '..', 'public');
const port = Number(process.argv[2] || 8787);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8' };
const ROOM = /^[A-Z0-9]{4,8}$/;

const rooms = new Map();
function hubFor(code) {
  let h = rooms.get(code);
  if (!h) { h = createHub(); rooms.set(code, h); }
  return h;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
  if (url.pathname === '/ws') { res.writeHead(426, { 'content-type': 'text/plain' }); res.end('Expected a WebSocket'); return; }
  if (url.pathname === '/debug/rooms') {
    const o = {};
    rooms.forEach((h, k) => { o[k] = h.stats(); });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(o));
    return;
  }
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.join(pub, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(pub) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  const room = (url.searchParams.get('room') || '').toUpperCase();
  if (url.pathname !== '/ws' || !ROOM.test(room)) { socket.write('HTTP/1.1 400 Bad Request\r\n\r\n'); socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const hub = hubFor(room);
    const sock = { send: (t) => ws.send(t), close: (c, r) => ws.close(c, r) };
    ws.on('message', (data, isBinary) => { if (!isBinary) hub.message(sock, data.toString()); });
    ws.on('close', () => hub.closed(sock));
    ws.on('error', () => hub.closed(sock));
    const role = url.searchParams.get('role');
    if (role === 'host') hub.attachHost(sock, url.searchParams.get('key'));
    else if (role === 'player') hub.attachPlayer(sock, url.searchParams.get('pid'));
    else { sock.send('#room:bad'); sock.close(1000, 'room:bad'); }
  });
});
server.listen(port, '127.0.0.1', () => console.log('relay on http://127.0.0.1:' + port));
