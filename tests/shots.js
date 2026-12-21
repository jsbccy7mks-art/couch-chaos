// Takes a picture of every screen of a whole game, on the TV and on a phone, for looking at the design.
// It is not a pass/fail test. Pictures go to /tmp/shots/<prefix>-*.png
//   java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080 &
//   node tests/shots.js [players] [prefix]
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const BASE = 'http://127.0.0.1:' + (process.env.PORT || 8080);
const N = parseInt(process.argv[2] || '4', 10);
const PREFIX = process.argv[3] || 'new';
const SHOTS = '/tmp/shots';
require('fs').mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 30000) {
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
async function shot(page, name, wait) {
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await sleep(wait || 900);
  await page.screenshot({ path: SHOTS + '/' + PREFIX + '-' + name + '.png' });
  console.log('shot ' + name);
}
async function scribble(page) {
  const box = await page.locator('#cv').boundingBox();
  const x0 = box.x + box.width * 0.2, y0 = box.y + box.height * 0.5;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) await page.mouse.move(x0 + i * box.width * 0.04, y0 + Math.sin(i / 1.5) * box.height * 0.3);
  await page.mouse.up();
}
async function pilot(page, tag, quick) {
  try {
    if ((await page.locator('#cv.board').count()) && (await page.locator('#done').count())) {
      await scribble(page);
      if (quick) await page.click('#done', { timeout: 1500, force: true });
    } else if ((await page.locator('.peek #cv').count()) && (await page.locator('#done').count())) {
      if (await page.locator('#emo').count()) await page.click('#emo [data-e]:nth-of-type(3)', { timeout: 1500, force: true });
      else await page.fill('#ans', ['A very sad cat', 'Pizza on a bike', 'My dad dancing', 'Grandma flying'][tag % 4], { timeout: 1500, force: true });
      if (quick) await page.click('#done', { timeout: 1500, force: true });
    } else if (await page.locator('.opts button').count()) {
      if (quick) await page.click('.opts button:nth-of-type(' + (1 + (tag % 3)) + ')', { timeout: 1500, force: true });
    }
  } catch (e) { /* try again next lap */ }
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking', '--autoplay-policy=no-user-gesture-required'] });
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await tvCtx.newPage();
  tv.on('pageerror', (e) => console.log('TV error: ' + e.message));
  await tv.goto(BASE + '/tv?ts=0.3');
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready');
  await shot(tv, 'tv-menu-empty');

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const names = ['Mia', 'Sam', 'Dad', 'Nan', 'Eli', 'Fay', 'Gus', 'Hal'];
  const phones = [];
  for (let i = 0; i < N; i++) {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('phone error: ' + e.message));
    await p.goto(BASE + '/?pid=shot' + i);
    if (i === 0) await shot(p, 'phone-join');
    await p.fill('#nm', names[i]);
    await p.click('[data-av]:nth-of-type(' + (i + 1) + ')');
    await p.click('[data-lv="k"]');
    if (i === 0) await shot(p, 'phone-join-filled', 300);
    await p.click('#go');
    phones.push(p);
    if (i === 0) await shot(p, 'phone-wait');
  }
  await until(async () => (await peek(tv)).players === N, 'players');
  await shot(tv, 'tv-menu-players');
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'settings', 'settings');
  await shot(tv, 'tv-settings');
  await key(tv, 'down'); await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'dRun', 'game start');
  await sleep(500);
  await pilot(phones[0], 0, false);
  await shot(phones[0], 'phone-draw', 300);
  await shot(tv, 'tv-draw', 300);
  for (let i = 0; i < N; i++) await pilot(phones[i], i, i > 1);
  await sleep(600);
  await shot(tv, 'tv-draw-partial', 300);
  await Promise.all(phones.map((p, i) => pilot(p, i, true)));

  // guess step
  await until(async () => { const s = await peek(tv); return s.scene === 'dRun' && s.doodle.step === 1; }, 'guess step', 40000);
  await sleep(700);
  await pilot(phones[0], 0, false);
  await shot(phones[0], 'phone-guess', 300);
  await shot(tv, 'tv-guess', 300);
  await Promise.all(phones.map((p, i) => pilot(p, i, true)));

  // reveal: the first drawing, step by step
  await until(async () => (await peek(tv)).scene === 'dReveal', 'reveal', 40000);
  await sleep(500);
  await shot(tv, 'tv-reveal-1', 5200);
  await key(tv, 'ok'); await shot(tv, 'tv-reveal-2', 1200);
  await key(tv, 'ok'); await shot(tv, 'tv-reveal-3', 1200);
  const t0 = Date.now();
  while ((await peek(tv)).scene === 'dReveal' && Date.now() - t0 < 120000) { await key(tv, 'ok'); await sleep(80); }
  await until(async () => (await peek(tv)).scene === 'dVote', 'vote');
  await sleep(300);
  await shot(phones[0], 'phone-vote', 300);
  await shot(tv, 'tv-vote', 300);
  for (let lap = 0; lap < 40 && (await peek(tv)).scene === 'dVote'; lap++) { await Promise.all(phones.map((p, i) => pilot(p, i, true))); await sleep(150); }
  await until(async () => (await peek(tv)).scene === 'dResult', 'result');
  await shot(tv, 'tv-result', 2500);
  await shot(phones[0], 'phone-result', 300);
  await browser.close();
  console.log('done');
})().catch((e) => { console.log('FAIL ' + e.message); process.exit(1); });
