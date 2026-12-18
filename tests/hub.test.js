// Tests the WebSocket hub in GameServer.java (run the dev server first: see dev/DevMain.java).
// node tests/hub.test.js [port]
const PORT = process.argv[2] || 8080;
const base = 'ws://127.0.0.1:' + PORT + '/ws';
let failures = 0;
function ok(cond, name) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) failures++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function open(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.inbox = [];
    ws.onmessage = (e) => ws.inbox.push(e.data);
    ws.onopen = () => resolve(ws);
    ws.onerror = () => reject(new Error('connect failed ' + url));
  });
}

(async () => {
  const host = await open(base + '?role=host');
  await sleep(100);
  const a = await open(base + '?role=player&pid=alice');
  const b = await open(base + '?role=player&pid=bob');
  await sleep(200);

  ok(host.inbox.includes('J|alice|') && host.inbox.includes('J|bob|'), 'host is told when players join');
  ok(a.inbox.includes('#host:up'), 'player is told the TV is there');

  a.send('{"t":"hello","name":"Alice 🦊"}');
  await sleep(100);
  ok(host.inbox.includes('M|alice|{"t":"hello","name":"Alice 🦊"}'), 'player message reaches host with their id (unicode ok)');

  host.send('alice|{"t":"wait"}');
  host.send('*|{"t":"all"}');
  await sleep(100);
  ok(a.inbox.includes('{"t":"wait"}') && !b.inbox.includes('{"t":"wait"}'), 'host can message one player');
  ok(a.inbox.includes('{"t":"all"}') && b.inbox.includes('{"t":"all"}'), 'host can broadcast to everyone');

  // big message (a drawing), forces the 64-bit length path in the frame parser and writer
  const big = JSON.stringify({ t: 'submit', d: 'x'.repeat(300000) });
  b.send(big);
  await sleep(500);
  ok(host.inbox.some((m) => m === 'M|bob|' + big), 'a 300KB message goes through intact');
  host.send('*|' + big);
  await sleep(500);
  ok(a.inbox.includes(big) && b.inbox.includes(big), 'a 300KB broadcast goes through intact');

  // reconnect with same pid replaces the old connection
  const a2 = await open(base + '?role=player&pid=alice');
  await sleep(200);
  ok(a.readyState === 3 || a.readyState === 2, 'old connection with same id is dropped');
  host.send('alice|{"t":"again"}');
  await sleep(100);
  ok(a2.inbox.includes('{"t":"again"}'), 'new connection gets the messages');
  ok(host.inbox.lastIndexOf('J|alice|') > -1 && host.inbox.indexOf('L|alice|') === -1, 'host is not told alice left when she just reconnected');

  // leaving
  b.close();
  await sleep(300);
  ok(host.inbox.includes('L|bob|'), 'host is told when a player leaves');

  // bad pid refused
  let refused = false;
  try { await open(base + '?role=player&pid=' + encodeURIComponent('bad id!')); } catch (e) { refused = true; }
  ok(refused, 'invalid player id is refused');

  // host going away
  host.close();
  await sleep(300);
  ok(a2.inbox.includes('#host:down'), 'players are told when the TV goes away');

  // a second host replaces the first and gets the current player list
  const host2 = await open(base + '?role=host');
  await sleep(200);
  ok(host2.inbox.includes('J|alice|'), 'a new host is told who is already connected');
  ok(a2.inbox.includes('#host:up'), 'players are told the TV is back');

  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
