// Talks to a deployed relay the way a TV and a phone do, and checks the answers.
//   node tests/relay.live.mjs https://couch-chaos-relay.YOUR-NAME.workers.dev
// Used by the deploy workflow right after a deploy; also handy by hand.
const base = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(base)) { console.error('usage: node tests/relay.live.mjs https://the-relay-address'); process.exit(2); }
const wsBase = base.replace(/^http/, 'ws');
let failures = 0;
function ok(c, n) { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) { failures++; console.log('::error::relay check failed: ' + n); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n, chars) => Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join('');

function open(query) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsBase + '/ws?' + query);
    const got = [];
    ws.onmessage = (e) => got.push(String(e.data));
    ws.onopen = () => resolve({ ws, got });
    ws.onerror = () => reject(new Error('could not open ' + query.replace(/key=[^&]+/, 'key=...')));
    setTimeout(() => reject(new Error('timed out opening ' + query.replace(/key=[^&]+/, 'key=...'))), 15000);
  });
}
async function waitFor(got, text, what) {
  for (let i = 0; i < 100; i++) { if (got.includes(text)) return true; await sleep(100); }
  return false;
}

(async () => {
  const health = await fetch(base + '/health').then((r) => r.text()).catch(() => '');
  ok(health === 'ok', 'the relay answers /health');
  const page = await fetch(base + '/?room=ABCDE').then((r) => r.text()).catch(() => '');
  ok(page.includes('CC_ONLINE') && page.includes('play.js'), 'the phone page is served');
  const js = await fetch(base + '/play.js').then((r) => r.text()).catch(() => '');
  ok(js.includes('role=player'), 'the phone script is served');

  const room = rnd(5, 'ABCDEFGHJKLMNPQRSTUVWXYZ');
  const key = rnd(32, 'abcdefghijklmnopqrstuvwxyz0123456789');
  const tv = await open('role=host&room=' + room + '&key=' + key);
  ok(await waitFor(tv.got, '#room:ok'), 'the TV gets its room');

  const phone = await open('role=player&room=' + room.toLowerCase() + '&pid=livetest1');
  ok(await waitFor(phone.got, '#host:up'), 'a phone joining (even with a lower-case code) is told the TV is there');
  ok(await waitFor(tv.got, 'J|livetest1|'), 'the TV is told the phone joined');
  phone.ws.send('{"t":"hello","name":"Live"}');
  ok(await waitFor(tv.got, 'M|livetest1|{"t":"hello","name":"Live"}'), 'a phone message reaches the TV');
  tv.ws.send('livetest1|{"t":"me"}');
  ok(await waitFor(phone.got, '{"t":"me"}'), 'the TV reaches the phone');
  tv.ws.send('*|{"t":"all"}');
  ok(await waitFor(phone.got, '{"t":"all"}'), 'the TV reaches every phone');
  phone.ws.send('#ping');
  ok(await waitFor(phone.got, '#pong'), 'ping is answered');
  const big = '{"t":"submit","d":"' + 'x'.repeat(200 * 1024) + '"}';
  phone.ws.send(big);
  ok(await waitFor(tv.got, 'M|livetest1|' + big), 'a large drawing gets through');

  const thief = await open('role=host&room=' + room + '&key=' + rnd(32, 'abcdefghijklmnopqrstuvwxyz'));
  ok(await waitFor(thief.got, '#room:taken'), 'a second TV cannot take over the room');
  const stranger = await open('role=player&room=' + rnd(5, 'ABCDEFGHJKLMNPQRSTUVWXYZ') + '&pid=livetest2');
  ok(await waitFor(stranger.got, '#room:none'), 'a phone cannot join a room that does not exist');
  const rejected = await fetch(base + '/ws?room=ABCDE').then((r) => r.status).catch(() => 0);
  ok(rejected === 426, 'plain requests to /ws are turned away');

  phone.ws.close();
  ok(await waitFor(tv.got, 'L|livetest1|'), 'the TV is told when the phone leaves');
  tv.ws.close(); thief.ws.close(); stranger.ws.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.message); console.log('::error::relay check failed: ' + e.message); process.exit(1); });
