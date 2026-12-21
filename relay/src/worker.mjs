// Couch Chaos online relay for Cloudflare Workers.
//
//   /ws?room=ABCDE&role=host&key=...     the TV joins (or creates) a room
//   /ws?room=ABCDE&role=player&pid=...   a phone joins the room
//   /health                              answers "ok"
//   everything else                      the phone page (built into ./public by build-public.sh)
//
// Each room is one Durable Object, named by its code. It lives only while somebody is connected to it.
import { createHub } from './hub.mjs';

const ROOM = /^[A-Z0-9]{4,8}$/;

export class Room {
  constructor(state, env) {
    this.hub = createHub();
  }

  async fetch(request) {
    const url = new URL(request.url);
    const role = url.searchParams.get('role');
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    const sock = {
      send(text) { server.send(text); },
      close(code, reason) { server.close(code, reason); }
    };
    const hub = this.hub;
    server.addEventListener('message', (ev) => { if (typeof ev.data === 'string') hub.message(sock, ev.data); });
    const gone = () => hub.closed(sock);
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    if (role === 'host') hub.attachHost(sock, url.searchParams.get('key'));
    else if (role === 'player') hub.attachPlayer(sock, url.searchParams.get('pid'));
    else { server.send('#room:bad'); server.close(1000, 'room:bad'); }
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok', { headers: { 'cache-control': 'no-store' } });
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const room = (url.searchParams.get('room') || '').toUpperCase();
      if (!ROOM.test(room)) return new Response('Bad room code', { status: 400 });
      return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};
