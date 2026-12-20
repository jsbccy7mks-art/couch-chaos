// Harder scenarios: 8 players, late joiner, phone refresh, TV restart, Back button, touch drawing.
//   node tests/e2e2.js [big | resume | tv | back | touch | all]
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const BASE = 'http://127.0.0.1:' + (process.env.PORT || 8080);
let failures = 0;
const errors = [];
function ok(cond, name) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) failures++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function watch(page, label) {
  page.on('pageerror', (e) => errors.push(label + ' pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(label + ' console: ' + m.text()); });
}
async function until(fn, what, ms = 20000) {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch (e) { v = false; }
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await sleep(100);
  }
}
const peek = (tv) => tv.evaluate(() => window.cc.peek());
const key = (tv, k) => tv.evaluate((kk) => window.cc.key(kk), k);

async function openTv(browser, ts) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watch(tv, 'TV');
  await tv.goto(BASE + '/tv' + (ts ? '?ts=' + ts : ''));
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready');
  return tv;
}
async function openPhone(ctx, label, pid) {
  const page = await ctx.newPage();
  watch(page, label);
  await page.goto(BASE + '/?pid=' + pid);
  return page;
}
async function join(page, name, avIndex, lvl) {
  await page.fill('#nm', name);
  await page.click('[data-av]:nth-of-type(' + (((avIndex - 1) % 12) + 1) + ')');
  await page.click('[data-lv="' + lvl + '"]');
  await page.click('#go');
}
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

async function bigGame(browser) {
  console.log('--- 7 players, a late joiner, the 8-player limit, and a full game');
  const tv = await openTv(browser, 0.3);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const phones = [];
  const levels = ['l', 'k', 'a', 'k', 'a', 'l', 'k'];
  for (let i = 0; i < 7; i++) {
    const p = await openPhone(ctx, 'P' + i, 'big' + i);
    await join(p, 'Kid' + i, i + 1, levels[i]);
    phones.push(p);
  }
  await until(async () => (await peek(tv)).players === 7, '7 players');
  const names = await tv.locator('.chip .nm').allInnerTexts();
  ok(new Set(names).size === 7, 'seven different players are listed on the TV');

  await key(tv, 'ok'); await key(tv, 'down'); await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'dRun', 'game start');
  const st = (await peek(tv)).doodle;
  ok(st.N === 7 && st.S === 2, 'seven players still get one draw step and one guess step (N=' + st.N + ' S=' + st.S + ')');

  // late joiner while the game runs
  const late = await openPhone(ctx, 'late', 'late1');
  await join(late, 'Late', 8, 'k');
  await until(async () => (await late.locator('.m').count()) && (await late.locator('.m').innerText()).includes('in progress'), 'late joiner told to wait');
  ok(true, 'someone joining mid-game is told the game is in progress');
  ok((await peek(tv)).doodle.N === 7, 'late joiner is not added to the running game');

  // play everything on autopilot until the vote
  const t0 = Date.now();
  let presses = 0;
  while ((await peek(tv)).scene !== 'dVote' && Date.now() - t0 < 150000) {
    const pk = await peek(tv);
    const sc = pk.scene;
    if (process.env.DEBUG && Date.now() % 3 === 0) console.log('  ..', JSON.stringify(pk.doodle), Math.round((Date.now() - t0) / 1000) + 's');
    if (sc === 'dRun') await pilotAll(phones);
    else if (sc === 'dReveal') { await key(tv, 'ok'); presses++; await sleep(60); }
    else await sleep(200);
  }
  ok((await peek(tv)).scene === 'dVote', 'both steps and the reveal complete (' + presses + ' reveal presses)');
  // 7 drawings, each shown as drawing -> guess -> secret idea = 21 screens, so 21 presses (20 moves + 1 into the vote)
  ok(presses === 7 * 3, 'reveal shows all three parts of every drawing (' + presses + ' presses, expected 21)');

  for (let lap = 0; lap < 40 && (await peek(tv)).scene === 'dVote'; lap++) { await pilotAll(phones); await sleep(150); }
  await until(async () => (await peek(tv)).scene === 'dResult', 'result');
  ok(true, 'votes from 7 phones produce a result');
  await key(tv, 'right'); await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'menu', 'menu');
  await sleep(400);
  ok((await late.locator('.m').innerText()).includes("You're in"), 'late joiner moves to the menu waiting screen when the game ends');

  // now there are 8 on the menu: the 9th is turned away
  const ninth = await openPhone(ctx, 'ninth', 'ninth1');
  await join(ninth, 'Nine', 9, 'k');
  await until(async () => (await ninth.locator('.m').count()) && (await ninth.locator('.m').innerText()).includes('full'), 'full message');
  ok((await peek(tv)).players === 8, 'ninth phone is turned away at the limit, TV still shows 8');
  await tv.context().close();
  await ctx.close();
}

async function resume(browser) {
  console.log('--- a phone refreshes in the middle of a round');
  const tv = await openTv(browser, 0.5);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phones = [];
  for (let i = 0; i < 3; i++) { const p = await openPhone(ctx, 'R' + i, 'res' + i); await join(p, 'R' + i, i + 1, 'k'); phones.push(p); }
  await until(async () => (await peek(tv)).players === 3, 'players');
  await key(tv, 'ok'); await key(tv, 'down'); await key(tv, 'ok');
  await phones[1].waitForSelector('#cv.board');
  const before = parseInt(await phones[1].locator('#pt').innerText(), 10);
  await phones[1].reload();
  await phones[1].waitForSelector('#cv.board', { timeout: 8000 });
  const after = parseInt(await phones[1].locator('#pt').innerText(), 10);
  ok(after > 0 && after <= before, 'after a refresh the drawing screen comes back with the time that is left (' + before + 's then ' + after + 's)');
  ok((await phones[1].locator('.me').innerText()).includes('R1'), 'and it is still the same player');
  ok((await peek(tv)).players === 3, 'the refresh did not create a duplicate player');
  for (let lap = 0; lap < 12 && (await peek(tv)).doodle.step === 0; lap++) { await pilotAll(phones); await sleep(300); }
  ok((await peek(tv)).doodle.step >= 1, 'round moves on with the refreshed phone taking part');
  await tv.context().close();
  await ctx.close();
}

async function tvRestart(browser) {
  console.log('--- the TV app restarts while phones stay connected');
  const tv = await openTv(browser);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phones = [];
  for (let i = 0; i < 3; i++) { const p = await openPhone(ctx, 'T' + i, 'tvr' + i); await join(p, 'T' + i, i + 1, 'a'); phones.push(p); }
  await until(async () => (await peek(tv)).players === 3, 'players');
  await tv.reload();
  await until(() => tv.evaluate(() => !!window.cc), 'TV back');
  await until(async () => (await peek(tv)).players === 3, 'players to come back after TV restart', 8000);
  ok(true, 'all three phones rejoin by themselves when the TV page restarts');
  await sleep(300);
  ok((await phones[0].locator('.m').innerText()).includes("You're in"), 'and show the waiting screen again');
  await tv.context().close();
  await ctx.close();
}

async function backButton(browser) {
  console.log('--- the remote BACK button');
  const tv = await openTv(browser, 0.5);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phones = [];
  for (let i = 0; i < 2; i++) { const p = await openPhone(ctx, 'B' + i, 'bk' + i); await join(p, 'B' + i, i + 1, 'k'); phones.push(p); }
  await until(async () => (await peek(tv)).players === 2, 'players');
  ok((await tv.evaluate(() => window.cc.onBack())) === false, 'BACK on the menu is not handled (so the app can close)');
  await key(tv, 'ok');
  ok((await peek(tv)).scene === 'settings', 'OK opens the settings');
  ok((await tv.evaluate(() => window.cc.onBack())) === true && (await peek(tv)).scene === 'menu', 'BACK from the settings returns to the menu');
  await key(tv, 'ok'); await key(tv, 'down'); await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'dRun', 'game running');
  ok((await tv.evaluate(() => window.cc.onBack())) === true, 'BACK during a game is handled');
  ok((await tv.locator('#overlay.show').count()) === 1, 'and asks whether to stop the game');
  await tv.evaluate(() => window.cc.onBack());
  ok((await tv.locator('#overlay.show').count()) === 0 && (await peek(tv)).scene === 'dRun', 'BACK again keeps playing');
  await tv.evaluate(() => window.cc.onBack());
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'menu', 'back at menu');
  ok(true, 'confirming stops the game and returns to the menu');
  await sleep(300);
  ok((await phones[0].locator('.m').innerText()).includes("You're in"), 'phones return to the waiting screen');
  await tv.context().close();
  await ctx.close();
}

async function touch(browser) {
  console.log('--- drawing with a finger on a touch screen');
  const tv = await openTv(browser, 0.5);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const a = await openPhone(ctx, 'touch', 'touch0');
  const b = await openPhone(ctx, 'other', 'touch1');
  await a.fill('#nm', 'Finger'); await a.tap('[data-av]:nth-of-type(2)'); await a.tap('[data-lv="l"]'); await a.tap('#go');
  await b.fill('#nm', 'Other'); await b.tap('[data-av]:nth-of-type(3)'); await b.tap('[data-lv="k"]'); await b.tap('#go');
  await until(async () => (await peek(tv)).players === 2, 'players');
  await key(tv, 'ok'); await key(tv, 'down'); await key(tv, 'ok');
  await a.waitForSelector('#cv.board');
  const box = await a.locator('#cv').boundingBox();
  const cdp = await ctx.newCDPSession(a);
  const pt = (fx, fy) => [{ x: box.x + box.width * fx, y: box.y + box.height * fy, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(0.2, 0.2) });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(0.2 + i * 0.06, 0.2 + i * 0.05) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const ink = await a.evaluate(() => {
    const c = document.getElementById('cv');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 120 && d[i + 1] < 120) n++;
    return n;
  });
  ok(ink > 300, 'a finger drag leaves a line on the canvas (' + ink + ' dark pixels)');
  const scrolled = await a.evaluate(() => window.scrollY + document.documentElement.scrollTop);
  ok(scrolled === 0, 'drawing does not scroll or pull the page');
  const dot = await a.evaluate(() => { const r = document.getElementById('cv').getBoundingClientRect(); return { x: r.left + r.width * 0.8, y: r.top + r.height * 0.8 }; });
  await a.touchscreen.tap(dot.x, dot.y);
  const hasDot = await a.evaluate((p) => {
    const c = document.getElementById('cv'); const r = c.getBoundingClientRect();
    const x = Math.round((p.x - r.left) * c.width / r.width), y = Math.round((p.y - r.top) * c.height / r.height);
    return c.getContext('2d').getImageData(x, y, 1, 1).data[0] < 120;
  }, dot);
  ok(hasDot, 'a single tap draws a dot');
  await a.screenshot({ path: '/tmp/shots/phone-touch.png' });
  await tv.context().close();
  await ctx.close();
}

(async () => {
  const flow = process.argv[2] || 'all';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking'] });
  const flows = { big: bigGame, resume, tv: tvRestart, back: backButton, touch };
  for (const name of Object.keys(flows)) {
    if (flow !== 'all' && flow !== name) continue;
    try { await flows[name](browser); } catch (e) { console.log('FAIL ' + name + ' crashed: ' + e.message); failures++; }
    // a crashed flow must not leave a stale TV or phones behind for the next one
    for (const c of browser.contexts()) { try { await c.close(); } catch (e) { /* already gone */ } }
    await sleep(500);
  }
  const real = errors.filter((e) => !/WebSocket|favicon|ERR_|Failed to load resource/.test(e));
  ok(real.length === 0, 'no JavaScript errors on any page' + (real.length ? '\n  ' + real.join('\n  ') : ''));
  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})();
