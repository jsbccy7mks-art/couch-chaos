// The Play again screen shows who is still here, and nobody shows up twice.
//   java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080 &
//   node tests/e2e7.js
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
const SHOTS = '/tmp/shots';
require('fs').mkdirSync(SHOTS, { recursive: true });
const chipsOn = (tv) => tv.evaluate(() => Array.from(document.querySelectorAll('.chip')).map((c) => ({ nm: c.querySelector('.nm').textContent, away: c.classList.contains('away') })));

async function sameNameTwice(browser) {
  console.log('--- the same person coming back as a new player does not show up twice');
  const tv = await openTv(browser, 0.3);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phones = [];
  for (let i = 0; i < 3; i++) { const p = await openPhone(ctx, 'D' + i, 'dup' + i); await join(p, ['Ann', 'Ben', 'Cat'][i], i + 1, 'k'); phones.push(p); }
  await until(async () => (await peek(tv)).players === 3, '3 players');
  await phones[2].close(); // Cat's phone forgets who it was ...
  const again = await openPhone(ctx, 'Cat again', 'dupNEW'); // ... and comes back with a new id
  await join(again, 'Cat', 3, 'k');
  await until(async () => (await peek(tv)).active === 3, 'Cat is back');
  await until(async () => (await chipsOn(tv)).length === 3, 'the old Cat goes away', 8000);
  const chips = await chipsOn(tv);
  ok(chips.length === 3 && chips.every((c) => !c.away), 'three players, nobody greyed out (' + JSON.stringify(chips) + ')');
  ok(chips.filter((c) => c.nm === 'Cat').length === 1, 'Cat appears once');

  // a player who really leaves stays greyed for a little, then is forgotten
  await phones[1].close();
  await until(async () => (await chipsOn(tv)).some((c) => c.away), 'Ben greyed out');
  ok((await peek(tv)).players === 3, 'Ben is greyed out for now (still listed)');
  await tv.context().close();
  await ctx.close();
}

async function playAgainScreen(browser, n) {
  console.log('--- the Play again screen: ' + n + ' players, then somebody drops out');
  const tv = await openTv(browser, 0.3);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phones = [];
  const names = ['Ann', 'Ben', 'Cat', 'Dev', 'Eli', 'Fay', 'Gus', 'Hal'];
  for (let i = 0; i < n; i++) { const p = await openPhone(ctx, 'E' + i, 'end' + n + i); await join(p, names[i], i + 1, 'k'); phones.push(p); }
  await until(async () => (await peek(tv)).players === n, n + ' players');
  await key(tv, 'ok'); await key(tv, 'down'); await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'dRun', 'game start');
  const t0 = Date.now();
  while ((await peek(tv)).scene !== 'dVote' && Date.now() - t0 < 160000) {
    const sc = (await peek(tv)).scene;
    if (sc === 'dRun') await pilotAll(phones);
    else if (sc === 'dReveal') { await key(tv, 'ok'); await sleep(60); }
    else await sleep(200);
  }
  for (let lap = 0; lap < 40 && (await peek(tv)).scene === 'dVote'; lap++) { await pilotAll(phones); await sleep(150); }
  await until(async () => (await peek(tv)).scene === 'dResult', 'result');
  await sleep(500);
  const here = await tv.locator('#here').innerText();
  ok(new RegExp('All ' + n + ' players are here').test(here), 'everybody connected: "' + here.split('\n').pop() + '"');
  ok((await tv.locator('#here .chip.done').count()) === n, n + ' players with a tick');
  const box = await tv.locator('.buttons').boundingBox();
  ok(box && box.y + box.height <= 1080, 'the Play again buttons are on the screen with ' + n + ' players (bottom ' + Math.round(box.y + box.height) + ' of 1080)');
  await tv.screenshot({ path: SHOTS + '/tv-result-all-here-' + n + '.png' });

  await phones[1].close(); // Ben drops out
  await until(async () => /Waiting for Ben/.test(await tv.locator('#here').innerText()), 'the TV notices Ben left');
  ok((await tv.locator('#here .chip.away').count()) === 1, 'Ben is greyed out');
  const box2 = await tv.locator('.buttons').boundingBox();
  ok(box2 && box2.y + box2.height <= 1080, 'the buttons are still on the screen with the waiting line (bottom ' + Math.round(box2.y + box2.height) + ')');
  await tv.screenshot({ path: SHOTS + '/tv-result-waiting-' + n + '.png' });

  // Play again goes on without Ben
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'dRun', 'new game');
  const st = await peek(tv);
  ok(st.players === n - 1 && st.doodle.N === n - 1, 'the new game has the ' + (n - 1) + ' who are still here (players ' + st.players + ', N ' + st.doodle.N + ')');
  await tv.context().close();
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking', '--autoplay-policy=no-user-gesture-required'] });
  try {
    await sameNameTwice(browser);
    await playAgainScreen(browser, 4);
    await playAgainScreen(browser, 8);
  } catch (e) { console.log('FAIL ' + e.message); failures++; }
  await browser.close();
  ok(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})();
