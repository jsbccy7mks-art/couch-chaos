// Stage two: a second TV joins an online room. It shows the same screen as the host TV and its remote works.
//   java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080 &       (the host TV's server)
//   node tests/e2e8.js        (starts its own relay on 8788 and a second TV server on 8081)
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const RELAY = '127.0.0.1:8788';
const HOST = 'http://127.0.0.1:8080';
const FRIEND = 'http://127.0.0.1:8081';
let failures = 0;
const errors = [];
function ok(c, n) { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) failures++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function watch(page, label) { page.on('pageerror', (e) => errors.push(label + ' pageerror: ' + e.message)); }
async function until(fn, what, ms = 15000) {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch (e) { v = false; }
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await sleep(100);
  }
}
const procs = [];
function run(cmd, args, opts) { const p = spawn(cmd, args, Object.assign({ stdio: 'ignore' }, opts || {})); procs.push(p); return p; }
async function stopAll() { for (const p of procs) { try { p.kill('SIGKILL'); } catch (e) { /* gone */ } } }
const peek = (pg) => pg.evaluate(() => window.cc.peek());
const text = (pg) => pg.locator('#app').innerText();

async function scribble(page) {
  const box = await page.locator('#cv').boundingBox();
  const x0 = box.x + box.width * 0.25, y0 = box.y + box.height * 0.4;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(x0 + i * 15, y0 + Math.sin(i) * 30);
  await page.mouse.up();
}
// does whatever the phone is asking for right now (draw, guess, vote), if anything
async function pilot(page, tag) {
  try {
    if ((await page.locator('#cv.board').count()) && (await page.locator('#done').count())) {
      await scribble(page);
      await page.click('#done', { timeout: 1500, force: true });
    } else if ((await page.locator('.peek #cv').count()) && (await page.locator('#done').count())) {
      if (await page.locator('#emo').count()) { await page.click('#emo [data-e]:nth-of-type(3)', { timeout: 1500, force: true }); }
      else await page.fill('#ans', 'guess ' + tag, { timeout: 1500, force: true });
      await page.click('#done', { timeout: 1500, force: true });
    } else if (await page.locator('.opts button').count()) {
      await page.click('.opts button:nth-of-type(' + (1 + (tag % 3)) + ')', { timeout: 1500, force: true });
    }
  } catch (e) { if (process.env.DEBUG) console.log('  pilot', tag, 'retry:', e.message.split('\n').slice(0,12).join(' | ')); }
}
async function pilotAll(pages) { await Promise.all(pages.map((p, i) => pilot(p, i))); }

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
async function typeCode(page, code) {
  for (const ch of code) {
    const t = LETTERS.indexOf(ch);
    for (let guard = 0; guard < 40; guard++) {
      const f = (await peek(page)).join.f;
      if (f === t) break;
      const row = Math.floor(f / 6), col = f % 6, tr = Math.floor(t / 6), tc = t % 6;
      let k;
      if (f >= 24) k = 'ArrowUp';
      else if (col < tc) k = 'ArrowRight';
      else if (col > tc) k = 'ArrowLeft';
      else k = row < tr ? 'ArrowDown' : 'ArrowUp';
      await page.keyboard.press(k);
    }
    await page.keyboard.press('Enter');
  }
}
// how much of a canvas is not blank paper
const ink = (page, sel) => page.evaluate((s) => {
  const c = document.querySelector(s);
  if (!c) return -1;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 235) n++;
  return n;
}, sel);

(async () => {
  run('node', [path.join(ROOT, 'relay', 'dev', 'dev-relay.mjs'), '8788']);
  run('java', ['-cp', '/tmp/ccdev', 'DevMain', path.join(ROOT, 'app/src/main/assets/web'), '8081']);
  await until(async () => (await fetch('http://' + RELAY + '/health')).ok, 'relay up', 8000);
  await until(async () => (await fetch(FRIEND + '/tv')).ok, 'second TV server up', 15000);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking', '--autoplay-policy=no-user-gesture-required'] });
  try {
    // ---------------------------------------------------------------- host opens a room
    console.log('--- the host TV opens a room');
    const host = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    watch(host, 'host');
    await host.goto(HOST + '/tv?ts=0.2&relay=' + RELAY);
    await until(() => host.evaluate(() => !!window.cc), 'host ready');
    await host.keyboard.press('ArrowUp'); await host.keyboard.press('ArrowLeft'); await host.keyboard.press('Enter');
    await until(async () => (await peek(host)).online.ready, 'room open');
    const code = (await peek(host)).online.code;
    ok(/^[A-HJ-NP-Z]{5}$/.test(code), 'room ' + code);

    // ---------------------------------------------------------------- the friend's TV
    console.log("--- the friend's TV finds Join a game and types the code");
    const fr = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    watch(fr, 'friend');
    await fr.goto(FRIEND + '/tv?ts=0.2&relay=' + RELAY);
    await until(() => fr.evaluate(() => !!window.cc), 'friend ready');
    ok((await fr.locator('#joinbtn').count()) === 1, 'the menu has a Join a game button');
    await fr.keyboard.press('ArrowUp'); await fr.keyboard.press('ArrowLeft'); await fr.keyboard.press('ArrowLeft');
    ok((await peek(fr)).menuFocus === -4, 'UP, LEFT, LEFT reaches it');
    await fr.keyboard.press('Enter');
    ok((await peek(fr)).scene === 'joinRoom', 'OK opens the code screen');
    await typeCode(fr, 'ZZZZZ');
    ok((await peek(fr)).join.code === 'ZZZZZ' && (await peek(fr)).join.f === 25, 'five letters typed, cursor jumps to Join');
    await fr.screenshot({ path: '/tmp/shots/tv2-code.png' });
    await fr.keyboard.press('Enter');
    await until(async () => /No game with that code/.test((await peek(fr)).join && (await peek(fr)).join.msg || ''), 'wrong code message', 8000);
    ok((await peek(fr)).scene === 'joinRoom' && (await peek(fr)).join.code === 'ZZZZZ', 'a wrong code says so and keeps the letters');
    await fr.keyboard.press('Escape');
    ok((await peek(fr)).join.code === 'ZZZZ', 'BACK deletes a letter');
    for (let i = 0; i < 4; i++) await fr.keyboard.press('Escape');
    ok((await peek(fr)).join.code === '', 'BACK clears the code');
    await typeCode(fr, code);
    await fr.keyboard.press('Enter');
    await until(async () => (await peek(fr)).scene === 'screen', "the friend's TV shows the game");
    await until(async () => (await peek(host)).screens === 1, 'host knows about the other TV');
    ok(true, "the friend's TV joined with the right code");
    const ft = await text(fr);
    ok(ft.includes(code) && !(await fr.locator('#mus').count()), "the friend's menu shows the room code and none of the host's buttons");
    ok((await fr.locator('.card .ct').innerText()) === (await host.locator('.card .ct').innerText()), 'same game card as the host');
    await fr.screenshot({ path: '/tmp/shots/tv2-menu.png' });

    await fr.keyboard.press('Enter'); // nobody has joined yet
    await until(async () => /Need at least 2/.test(await fr.locator('#toast').innerText()), "the friend's TV shows the host's message too", 5000);
    ok(true, "messages like 'Need at least 2 players' show on both TVs");
    await host.keyboard.press('ArrowUp'); await host.keyboard.press('ArrowLeft'); // the host leaves its cursor on the Play online button again

    // ---------------------------------------------------------------- phones at the friend's house join with the same code
    console.log("--- phones join, the friend's TV shows them");
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const phones = [];
    for (let i = 0; i < 3; i++) {
      const p = await pctx.newPage();
      watch(p, 'phone' + i);
      await p.goto('http://' + RELAY + '/?room=' + code + '&pid=fr' + i);
      await p.fill('#nm', ['Ann', 'Ben', 'Cat'][i]);
      await p.click('[data-av]:nth-of-type(' + (i + 1) + ')');
      await p.click('[data-lv="k"]');
      await p.click('#go');
      phones.push(p);
    }
    await until(async () => (await peek(host)).players === 3, '3 players');
    await until(async () => (await fr.locator('.chip .nm').allInnerTexts()).join() === (await host.locator('.chip .nm').allInnerTexts()).join(), "friend's TV lists the same players");
    ok((await fr.locator('.chip .nm').count()) === 3, 'three players on the friend TV');

    // ---------------------------------------------------------------- the friend's remote works
    console.log("--- the friend's remote");
    ok((await peek(host)).menuFocus === -3, "the host's cursor was left on its Play online button");
    await fr.keyboard.press('ArrowUp');
    await sleep(500);
    ok((await peek(host)).menuFocus === -3 && (await peek(host)).online.ready, "UP on the friend's remote does not move the host's cursor to its top buttons");
    await fr.keyboard.press('Enter');
    await until(async () => (await peek(host)).scene === 'settings', "friend's OK opens the settings on the host");
    await until(async () => (await fr.locator('.screen.settings').count()) === 1, "and the friend's TV follows");
    await fr.keyboard.press('ArrowUp');
    await fr.keyboard.press('Enter');
    await until(async () => (await peek(host)).scene === 'dRun', 'friend starts the game');
    await until(async () => (await fr.locator('.screen.run').count()) === 1, "friend's TV shows the drawing screen");
    ok((await peek(fr)).music.track === 'draw', "friend's TV plays the drawing tune");
    await fr.screenshot({ path: '/tmp/shots/tv2-run.png' });

    // play everything; the reveal is stepped alternately from the host's and the friend's remote
    let presses = 0, sawInk = false;
    const t0 = Date.now();
    while ((await peek(host)).scene !== 'dVote' && Date.now() - t0 < 120000) {
      const sc = (await peek(host)).scene;
      if (sc === 'dRun') await pilotAll(phones);
      else if (sc === 'dReveal') {
        if (!sawInk && (await host.locator('#stagecv').count())) {
          await until(async () => (await fr.locator('#stagecv').count()) === 1, "friend's reveal shows the drawing canvas");
          await sleep(4800); // the drawing replays itself on both TVs
          const a = await ink(host, '#stagecv'), b = await ink(fr, '#stagecv');
          ok(a > 200 && b > 200 && Math.abs(a - b) / a < 0.15, "the drawing appears on both TVs (host " + a + " px, friend " + b + " px)");
          const ta = await ink(fr, 'canvas[data-th]');
          ok(ta > 20, "and the small pictures under it");
          await fr.screenshot({ path: '/tmp/shots/tv2-reveal.png' });
          sawInk = true;
        }
        await (presses++ % 2 ? host : fr).keyboard.press('Enter');
        await sleep(150);
      } else await sleep(200);
    }
    ok((await peek(host)).scene === 'dVote' && sawInk, 'the reveal was stepped from both remotes (' + presses + ' presses)');
    await until(async () => /votes in/.test(await text(fr)) || (await fr.locator('.screen.vote').count()) === 1, "friend's TV shows the vote");
    for (let lap = 0; lap < 40 && (await peek(host)).scene === 'dVote'; lap++) { await pilotAll(phones); await sleep(150); }
    await until(async () => (await peek(host)).scene === 'dResult', 'result');
    await until(async () => (await fr.locator('#here').count()) === 1, "friend's result screen");
    await until(async () => (await peek(fr)).music.track === 'win', "friend's TV plays the winner tune");
    ok(/All 3 players are here/.test(await fr.locator('#here').innerText()), "friend's TV shows who is here");
    await fr.screenshot({ path: '/tmp/shots/tv2-result.png' });

    // ---------------------------------------------------------------- play again and quit from the friend's remote
    console.log("--- Play again and Stop from the friend's remote");
    await fr.keyboard.press('Enter');
    await until(async () => (await peek(host)).scene === 'dRun', "friend's Play again starts a new game");
    await until(async () => (await fr.locator('.screen.run').count()) === 1, "friend's TV follows");
    await fr.keyboard.press('Escape');
    await until(async () => (await fr.locator('#overlay.show').count()) === 1, 'the Stop this game? box shows on the friend TV');
    ok((await peek(host)).scene === 'dRun', 'and the game is still going');
    await fr.keyboard.press('Escape');
    await until(async () => (await fr.locator('#overlay.show').count()) === 0, 'BACK keeps playing');
    await fr.keyboard.press('Escape');
    await until(async () => (await fr.locator('#overlay.show').count()) === 1, 'box again');
    await fr.keyboard.press('Enter');
    await until(async () => (await peek(host)).scene === 'menu', 'OK stops the game, host back at the menu');
    await until(async () => (await peek(fr)).tv2.sc === 'menu' && (await fr.locator('.card').count()) === 1, "friend's TV at the menu too");

    // ---------------------------------------------------------------- leaving, and the host going away
    console.log('--- leaving');
    await fr.keyboard.press('Escape');
    await until(async () => (await peek(fr)).scene === 'menu', "BACK at the menu leaves the game");
    ok((await fr.locator('#mus').count()) === 1 && (await fr.locator('#rbadge').count()) === 0, "the friend's own menu is back");
    await until(async () => (await peek(host)).screens === 0, 'the host sees the other TV leave');
    await fr.keyboard.press('ArrowUp'); await fr.keyboard.press('ArrowLeft'); await fr.keyboard.press('ArrowLeft');
    await fr.keyboard.press('Enter');
    await typeCode(fr, code);
    await fr.keyboard.press('Enter');
    await until(async () => (await peek(fr)).scene === 'screen', 'joins again');
    await host.keyboard.press('ArrowUp'); await host.keyboard.press('ArrowLeft'); await host.keyboard.press('Enter'); // host turns online off
    await until(async () => /waiting for the host TV|reconnecting/.test(await fr.locator('#rbadge').innerText().catch(() => '')), "the friend's TV says the host went away", 8000);
    await fr.screenshot({ path: '/tmp/shots/tv2-hostgone.png' });
    await fr.keyboard.press('Escape');
    await until(async () => (await peek(fr)).scene === 'menu', 'BACK leaves when the host has gone');
    ok(true, 'the friend can always leave');
  } catch (e) { console.log('FAIL ' + e.message); failures++; }
  await browser.close();
  await stopAll();
  ok(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})();
