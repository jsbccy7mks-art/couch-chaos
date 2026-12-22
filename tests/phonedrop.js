// What happens when a phone's connection goes bad right before it presses Done or votes (an iPhone that slept, wifi that blipped)?
// Three cases, played on a real game with 8 phones, the way a finger would do it:
//   A  the connection is dead but the phone doesn't know yet (nothing gets through, no close signal)
//   B  the phone knows it is offline for a few seconds (the socket closed and new ones are refused for a while)
//   C  the same as A, but on the voting screen
// A good phone page makes the tap reach the TV anyway, or tells the player what is going on and sends it as soon as it can.
//   java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080 &
//   node tests/phonedrop.js
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const BASE = 'http://127.0.0.1:' + (process.env.PORT || 8080);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 40000) {
  const t0 = Date.now();
  for (;;) {
    let v; try { v = await fn(); } catch (e) { v = false; }
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await sleep(100);
  }
}
const peek = (tv) => tv.evaluate(() => window.cc.peek());
const key = (tv, k) => tv.evaluate((kk) => window.cc.key(kk), k);
const problems = [];
const bad = (m) => { problems.push(m); console.log('  PROBLEM: ' + m); };
const tvText = (tv, id) => tv.evaluate((i) => { const e = document.getElementById(i); return e ? e.textContent : ''; }, id);
const num = (s) => { const m = /(\d+) of (\d+)/.exec(s || ''); return m ? +m[1] : -1; };

// wraps WebSocket in the phone page so the test can make a socket dead (zombie), close it, or refuse new ones
const INIT = () => {
  const Native = window.WebSocket;
  window.__socks = [];
  window.__block = false;
  function W(url, p) {
    if (window.__block) throw new Error('offline');
    const s = p ? new Native(url, p) : new Native(url);
    window.__socks.push(s);
    const send = s.send.bind(s);
    s.send = function (d) { if (s.__zombie) return; return send(d); };
    const desc = Object.getOwnPropertyDescriptor(Native.prototype, 'onmessage');
    Object.defineProperty(s, 'onmessage', { configurable: true, get() { return desc.get.call(s); }, set(fn) { desc.set.call(s, fn ? (ev) => { if (!s.__zombie) fn(ev); } : fn); } });
    return s;
  }
  W.prototype = Native.prototype; W.CONNECTING = 0; W.OPEN = 1; W.CLOSING = 2; W.CLOSED = 3;
  window.WebSocket = W;
};
const zombie = (p) => p.evaluate(() => { window.__socks.forEach((s) => { s.__zombie = true; }); });
const offline = (p, on) => p.evaluate((o) => { window.__block = o; if (o) window.__socks.forEach((s) => { try { s.close(); } catch (e) {} }); }, on);

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking'] });
  const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  await tv.goto(BASE + '/tv?ts=0.3');
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(INIT);
  const names = ['Mia', 'Sam', 'Dad', 'Nan', 'Eli', 'Fay', 'Gus', 'Hal'];
  const phones = [];
  for (let i = 0; i < 8; i++) {
    const p = await ctx.newPage();
    await p.goto(BASE + '/?pid=pd' + i);
    await p.fill('#nm', names[i]);
    await p.click('[data-av]:nth-of-type(' + (i + 1) + ')');
    await p.click('[data-lv="k"]');
    await p.click('#go');
    phones.push(p);
  }
  await until(async () => (await peek(tv)).players === 8, 'players');
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'settings', 'settings');
  await key(tv, 'down'); await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'dRun', 'game start');
  await sleep(600);

  const scribble = async (p) => {
    const b = await p.locator('#cv').boundingBox();
    await p.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5); await p.mouse.down();
    await p.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.4, { steps: 5 }); await p.mouse.up();
  };
  const tapDone = async (p) => { const d = await p.locator('#done').boundingBox(); await p.mouse.click(d.x + d.width / 2, d.y + d.height / 2); };
  const others = async (from) => {
    for (let i = from; i < 8; i++) {
      try {
        if (await phones[i].locator('#cv.board').count()) await scribble(phones[i]);
        else if (await phones[i].locator('#emo').count()) await phones[i].click('#emo [data-e]:nth-of-type(3)', { timeout: 1500 });
        else if (await phones[i].locator('#ans').count()) await phones[i].fill('#ans', 'Pizza on a bike', { timeout: 1500 });
        await phones[i].click('#done', { timeout: 1500 });
      } catch (e) { /* ignore */ }
    }
  };
  const state = async (p) => p.evaluate(() => ({ banner: document.getElementById('banner').textContent, hasDone: !!document.getElementById('done'), view: (document.getElementById('v').innerText || '').replace(/\s+/g, ' ').slice(0, 60) }));

  // ---- A: dead connection, the phone doesn't know, on the drawing screen
  console.log('A: dead connection on the drawing screen');
  await until(() => phones[0].locator('#cv.board').count(), 'draw view');
  await scribble(phones[0]);
  await zombie(phones[0]);
  await tapDone(phones[0]);
  await sleep(400);
  console.log('  phone right after the tap: ' + JSON.stringify(await state(phones[0])));
  await others(1);
  await sleep(1200);
  const a0 = num(await tvText(tv, 'dn'));
  console.log('  TV after the others finish: ' + a0 + ' of 8 have finished');
  const tA = Date.now();
  let advanced = false, a1 = a0;
  while (Date.now() - tA < 20000 && !advanced) { const d = (await peek(tv)).doodle; if (d && d.step >= 1) advanced = true; else { a1 = num(await tvText(tv, 'dn')); await sleep(300); } }
  console.log('  TV: ' + (advanced ? 'got all 8 drawings and moved on' : a1 + ' of 8 finished, still waiting') + ' after ' + Math.round((Date.now() - tA) / 100) / 10 + ' s; phone: ' + JSON.stringify(await state(phones[0])));
  if (!advanced) bad('A: the drawing from the phone with the dead connection never reached the TV');

  // ---- B: the phone knows it is offline for a few seconds, on the guessing screen
  await until(async () => { const s = await peek(tv); return s.scene === 'dRun' && s.doodle.step === 1; }, 'guess step', 90000);
  await sleep(1200);
  console.log('B: offline for 4 s on the guessing screen');
  await until(() => phones[0].locator('#ans, #emo').count(), 'guess view', 15000);
  if (await phones[0].locator('#ans').count()) await phones[0].fill('#ans', 'A very sad cat');
  else await phones[0].click('#emo [data-e]:nth-of-type(3)');
  await offline(phones[0], true);
  await sleep(300);
  await tapDone(phones[0]);
  await sleep(400);
  const sb = await state(phones[0]);
  console.log('  phone right after the tap: ' + JSON.stringify(sb));
  if (sb.hasDone && !/reconnect|offline|connect|try again|send/i.test(sb.banner + ' ' + sb.view)) bad('B: tapping Done while offline gave no sign at all of what is going on');
  await sleep(3500);
  await offline(phones[0], false);
  await others(1);
  const tB = Date.now();
  let advB = false, b1 = -1;
  while (Date.now() - tB < 20000 && !advB) { const pk = await peek(tv); if (pk.scene !== 'dRun' || (pk.doodle && pk.doodle.step >= 2)) advB = true; else { b1 = num(await tvText(tv, 'dn')); await sleep(300); } }
  console.log('  TV: ' + (advB ? 'got all 8 guesses and moved on' : b1 + ' of 8 finished, still waiting') + ' ' + Math.round((Date.now() - tB) / 100) / 10 + ' s after the connection came back; phone: ' + JSON.stringify(await state(phones[0])));
  if (!advB) bad('B: the guess typed while offline never reached the TV once the connection was back');

  // ---- keep going to the voting screen
  const pilot = async (p) => {
    try {
      if ((await p.locator('#cv.board').count()) && (await p.locator('#done').count())) { await scribble(p); await p.click('#done', { timeout: 1500 }); }
      else if (await p.locator('.peek #cv').count()) {
        if (await p.locator('#emo').count()) await p.click('#emo [data-e]:nth-of-type(3)', { timeout: 1500 }); else await p.fill('#ans', 'Grandma flying', { timeout: 1500 });
        await p.click('#done', { timeout: 1500 });
      }
    } catch (e) { /* next lap */ }
  };
  let t0 = Date.now();
  while ((await peek(tv)).scene !== 'dReveal' && Date.now() - t0 < 150000) { await Promise.all(phones.map(pilot)); await sleep(250); }
  t0 = Date.now();
  while ((await peek(tv)).scene === 'dReveal' && Date.now() - t0 < 120000) { await key(tv, 'ok'); await sleep(80); }
  await until(async () => (await peek(tv)).scene === 'dVote', 'vote', 60000);
  await sleep(600);

  // ---- C: dead connection, the phone doesn't know, on the voting screen
  console.log('C: dead connection on the voting screen');
  await until(() => phones[0].locator('.opts button').count(), 'vote buttons');
  await zombie(phones[0]);
  const vb = await phones[0].locator('.opts button').nth(1).boundingBox();
  await phones[0].mouse.click(vb.x + vb.width / 2, vb.y + vb.height / 2);
  await sleep(400);
  console.log('  phone right after the tap: ' + JSON.stringify(await state(phones[0])));
  for (let i = 1; i < 8; i++) { try { await phones[i].locator('.opts button').nth(i % 3).click({ timeout: 2000 }); } catch (e) { /* ignore */ } }
  await sleep(1500);
  const c0 = num(await tvText(tv, 'vc'));
  const tC = Date.now();
  let ended = false, c1 = c0;
  while (Date.now() - tC < 20000 && !ended) { if ((await peek(tv)).scene !== 'dVote') ended = true; else { c1 = num(await tvText(tv, 'vc')); await sleep(300); } }
  console.log('  TV: ' + c0 + ' votes in at first; ' + (ended ? 'all 8 votes counted and the result came up' : c1 + ' of 8 votes in, still waiting') + ' after ' + Math.round((Date.now() - tC) / 100) / 10 + ' s');
  if (!ended) bad('C: the vote from the phone with the dead connection never reached the TV');
  await browser.close();
  console.log(problems.length ? 'PROBLEMS: ' + problems.length : 'ALL PASSED');
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.message); process.exit(1); });
