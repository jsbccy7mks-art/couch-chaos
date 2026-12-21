// Tests the online relay's room logic with fake sockets (no network, no Cloudflare).
//   node tests/relay.hub.test.mjs
import { createHub, LIMITS } from '../relay/src/hub.mjs';

let failures = 0;
function ok(c, n) { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) failures++; }

function sock(name) {
  return { name, got: [], closed: null, send(t) { this.got.push(t); }, close(code, reason) { this.closed = { code, reason }; }, last() { return this.got[this.got.length - 1]; } };
}
const KEY = 'host-key-0123456789abcdef';
const KEY2 = 'other-key-0123456789abcdef';

// a clock and timers we control
function fake() {
  let t = 1000;
  const timers = [];
  return {
    now: () => t,
    advance(ms) { t += ms; },
    setTimeout: (fn, ms) => { const x = { fn, at: t + ms, off: false }; timers.push(x); return x; },
    clearTimeout: (x) => { if (x) x.off = true; },
    runDue() { timers.filter((x) => !x.off && x.at <= t).forEach((x) => { x.off = true; x.fn(); }); }
  };
}

// --- the basic conversation
{
  const hub = createHub();
  const tv = sock('tv'), a = sock('a'), b = sock('b');
  hub.attachHost(tv, KEY);
  ok(tv.got[0] === '#room:ok', 'the TV is told the room is its own');
  hub.attachPlayer(a, 'pa');
  ok(a.got[0] === '#host:up', 'a phone is told the TV is there');
  ok(tv.got.includes('J|pa|'), 'the TV is told a phone joined');
  hub.attachPlayer(b, 'pb');
  hub.message(a, '{"t":"hello","name":"Ann"}');
  ok(tv.last() === 'M|pa|{"t":"hello","name":"Ann"}', 'a phone message reaches the TV with its pid');
  hub.message(tv, 'pa|{"t":"me"}');
  ok(a.last() === '{"t":"me"}' && b.got.length === 1, 'the TV can talk to one phone');
  hub.message(tv, '*|{"t":"all"}');
  ok(a.last() === '{"t":"all"}' && b.last() === '{"t":"all"}', 'the TV can talk to every phone');
  hub.message(tv, 'nobody|{"t":"x"}');
  hub.message(tv, 'no bar here');
  ok(a.got.length === 3 && b.got.length === 2, 'messages for unknown phones or without a target are dropped');
  hub.message(a, '#ping');
  ok(a.last() === '#pong' && tv.last() === 'M|pa|{"t":"hello","name":"Ann"}', 'ping is answered and not passed on');
  hub.message(tv, '#ping');
  ok(tv.last() === '#pong', 'the TV can ping too');
  hub.closed(b);
  ok(tv.last() === 'L|pb|', 'the TV is told when a phone leaves');
  ok(hub.stats().players === 1, 'the room counts its phones');
}

// --- who may enter
{
  const hub = createHub();
  const lost = sock('lost');
  hub.attachPlayer(lost, 'pa');
  ok(lost.last() === '#room:none' && lost.closed, 'a phone cannot join a room that was never opened');
  const bad = sock('bad');
  hub.attachHost(bad, 'short');
  ok(bad.last() === '#room:bad' && bad.closed, 'a weak host key is refused');
  const tv = sock('tv');
  hub.attachHost(tv, KEY);
  const thief = sock('thief');
  hub.attachHost(thief, KEY2);
  ok(thief.last() === '#room:taken' && thief.closed && !tv.closed, 'somebody else cannot take over a room with another key');
  const p = sock('p');
  hub.attachPlayer(p, 'bad pid!');
  ok(p.last() === '#room:bad', 'a phone id with odd characters is refused');
  const p2 = sock('p2');
  hub.attachPlayer(p2, 'x'.repeat(41));
  ok(p2.last() === '#room:bad', 'a too long phone id is refused');
}

// --- full room
{
  const hub = createHub();
  hub.attachHost(sock('tv'), KEY);
  for (let i = 0; i < LIMITS.players; i++) hub.attachPlayer(sock('p' + i), 'p' + i);
  const extra = sock('extra');
  hub.attachPlayer(extra, 'extra');
  ok(extra.last() === '#room:full' && extra.closed, 'a full room turns phones away');
  const again = sock('again');
  hub.attachPlayer(again, 'p3');
  ok(again.last() === '#host:up' && !again.closed, 'a phone that is already in can reconnect even when the room is full');
}

// --- reconnecting
{
  const hub = createHub();
  const tv = sock('tv'), a = sock('a');
  hub.attachHost(tv, KEY);
  hub.attachPlayer(a, 'pa');
  const a2 = sock('a2');
  hub.attachPlayer(a2, 'pa');
  ok(a.closed && !a2.closed && a2.last() === '#host:up', 'the same phone reconnecting replaces its old connection');
  hub.closed(a);
  ok(!tv.got.includes('L|pa|'), 'closing the replaced connection does not tell the TV the phone left');
  hub.message(a2, 'hi');
  ok(tv.last() === 'M|pa|hi', 'and the new connection works');
  // the TV drops and comes back
  hub.closed(tv);
  ok(a2.last() === '#host:down', 'phones are told when the TV drops');
  const tv2 = sock('tv2');
  hub.attachHost(tv2, KEY);
  ok(tv2.got[0] === '#room:ok' && tv2.got.includes('J|pa|'), 'a TV that comes back is told who is still here');
  ok(a2.last() === '#host:up', 'and the phones are told it is back');
  // a new TV connection replaces a stale one
  const tv3 = sock('tv3');
  hub.attachHost(tv3, KEY);
  ok(tv2.closed && !tv3.closed, 'a second connection from the same TV replaces the first');
  hub.closed(tv2);
  ok(a2.got.filter((x) => x === '#host:down').length === 1, 'the replaced connection closing is not seen as the TV leaving');
}

// --- the TV does not come back
{
  const f = fake();
  const hub = createHub(f);
  const tv = sock('tv'), a = sock('a');
  hub.attachHost(tv, KEY);
  hub.attachPlayer(a, 'pa');
  hub.closed(tv);
  f.advance(LIMITS.hostGraceMs - 1000); f.runDue();
  ok(!a.closed, 'phones keep waiting for a while');
  f.advance(2000); f.runDue();
  ok(a.closed && a.got.includes('#room:closed'), 'after a long wait the room is closed');
  const late = sock('late');
  hub.attachPlayer(late, 'pz');
  ok(late.last() === '#room:none', 'a closed room cannot be joined');
  const fresh = sock('fresh');
  hub.attachHost(fresh, KEY2);
  ok(fresh.got[0] === '#room:ok', 'and the code can be used again');
  // coming back in time cancels it
  const hub2 = createHub(f);
  const t1 = sock('t1'), p1 = sock('p1');
  hub2.attachHost(t1, KEY); hub2.attachPlayer(p1, 'pa'); hub2.closed(t1);
  f.advance(LIMITS.hostGraceMs - 1000);
  hub2.attachHost(sock('t2'), KEY);
  f.advance(5000); f.runDue();
  ok(!p1.closed, 'a TV that returns in time keeps the room open');
}

// --- limits
{
  const f = fake();
  const hub = createHub(f);
  const tv = sock('tv'), a = sock('a');
  hub.attachHost(tv, KEY);
  hub.attachPlayer(a, 'pa');
  hub.message(a, 'x'.repeat(LIMITS.message));
  ok(!a.closed && tv.last() === 'M|pa|' + 'x'.repeat(LIMITS.message), 'the biggest allowed message goes through');
  hub.message(a, 'x'.repeat(LIMITS.message + 1));
  ok(a.closed && a.last() === '#room:big', 'a message that is too big ends the connection');
  ok(tv.last() === 'L|pa|', 'and the TV is told that phone left');
  const b = sock('b');
  hub.attachPlayer(b, 'pb');
  let sent = 0;
  for (let i = 0; i < LIMITS.phoneBurst + 5; i++) { hub.message(b, 'spam'); sent++; if (b.closed) break; }
  ok(b.closed && b.last() === '#room:fast', 'a phone flooding the room is cut off');
  const c = sock('c');
  hub.attachPlayer(c, 'pc');
  for (let i = 0; i < 100; i++) { hub.message(c, 'ok'); f.advance(100); }
  ok(!c.closed, 'a phone sending ten messages a second is fine');
  const before = tv.got.length;
  for (let i = 0; i < 400; i++) hub.message(tv, 'pc|{"t":"v"}');
  ok(!tv.closed && tv.got.length >= before, 'the TV may send in big bursts (a whole round to every phone)');
}

// --- unusual input never throws
{
  const hub = createHub();
  const tv = sock('tv');
  hub.attachHost(tv, KEY);
  let threw = false;
  try {
    hub.message({}, 'nobody known'); hub.message(tv, 42); hub.message(tv, null); hub.closed({}); hub.closed(tv); hub.closed(tv);
    hub.attachPlayer(sock('x'), undefined); hub.attachHost(sock('y'), null);
    const broken = { send() { throw new Error('gone'); }, close() { throw new Error('gone'); } };
    hub.attachHost(broken, KEY);
    hub.attachPlayer(broken, 'pb');
    hub.message(broken, 'x');
  } catch (e) { threw = true; }
  ok(!threw, 'odd input and broken sockets never throw');
}

console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
