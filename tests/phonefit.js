// Can a real finger press everything it needs on small phones? Plays a game with 8 phones and, while phone 0 sits on the
// drawing, guessing and voting screens, shrinks its window through a list of phone sizes (and with a keyboard open) and checks that
// every button is on screen and not covered by anything. Then taps the button for real (no force) and checks it worked.
//   java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080 &
//   node tests/phonefit.js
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
// [width, height, label]: heights are what is left under the browser bars (and a keyboard where it says so)
const SIZES = [[390, 844, 'iPhone 14 tall'], [390, 664, 'iPhone with Safari bars'], [375, 553, 'iPhone SE with Safari bars'], [360, 640, 'small Android'], [360, 520, 'small Android with bars'], [412, 780, 'big Android'], [390, 420, 'keyboard open'], [360, 330, 'small phone with keyboard open'], [667, 300, 'phone on its side'], [1024, 700, 'tablet'], [768, 1024, 'tablet upright']];
const problems = [];
const bad = (m) => { problems.push(m); console.log('  PROBLEM: ' + m); };

// what is on top at the middle of each given button? (null = not on screen)
const probe = (sel) => (page) => page.evaluate((s) => {
  const out = [];
  Array.prototype.slice.call(document.querySelectorAll(s)).forEach((e, i) => {
    e.scrollIntoView && e.scrollIntoView({ block: 'nearest' }); // a page that scrolls is fine, as long as the button can be reached
    const b = e.getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    const onscreen = b.top >= -1 && b.bottom <= window.innerHeight + 1 && b.left >= -1 && b.right <= window.innerWidth + 1;
    const top = document.elementFromPoint(cx, cy);
    const ok = !!top && (top === e || e.contains(top));
    out.push({ i, onscreen, ok, covered: ok ? '' : (top ? top.tagName + '.' + top.className + '#' + top.id : 'nothing'), top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) });
  });
  return { vh: window.innerHeight, items: out };
}, sel);

async function sweep(page, label, sels, minCanvas) {
  for (const [w, h, name] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await sleep(350);
    for (const sel of sels) {
      const r = await probe(sel)(page);
      if (!r.items.length) { bad(label + ' @' + w + 'x' + h + ' (' + name + '): ' + sel + ' is missing'); continue; }
      r.items.forEach((it) => {
        if (!it.onscreen) bad(label + ' @' + w + 'x' + h + ' (' + name + '): ' + sel + ' #' + it.i + ' is off the screen (top ' + it.top + ', bottom ' + it.bottom + ', window ' + r.vh + ')');
        else if (!it.ok) bad(label + ' @' + w + 'x' + h + ' (' + name + '): ' + sel + ' #' + it.i + ' is covered by ' + it.covered);
      });
    }
    if (process.env.SHOT && name === 'phone on its side') {
      require('fs').mkdirSync('/tmp/shots', { recursive: true });
      await page.screenshot({ path: '/tmp/shots/fit-' + label + '-side.png' });
      await page.evaluate(() => { const v = document.getElementById('v'); v.scrollTop = v.scrollHeight; });
      await sleep(200);
      await page.screenshot({ path: '/tmp/shots/fit-' + label + '-side-bottom.png' });
    }
    if (minCanvas) {
      const c = await page.evaluate(() => { const e = document.querySelector('#cv'); if (!e) return null; const b = e.getBoundingClientRect(); return Math.round(b.height); });
      if (c !== null && c < 120) bad(label + ' @' + w + 'x' + h + ' (' + name + '): the drawing board is only ' + c + 'px tall');
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(300);
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking'] });
  const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  await tv.goto(BASE + '/tv?ts=0.3');
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const names = ['Mia', 'Sam', 'Dad', 'Nan', 'Eli', 'Fay', 'Gus', 'Hal'];
  const phones = [];
  for (let i = 0; i < 8; i++) {
    const p = await ctx.newPage();
    await p.goto(BASE + '/?pid=pf' + i);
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

  // ---- drawing screen
  console.log('drawing screen');
  await until(() => phones[0].locator('#cv.board').count(), 'draw view');
  await sweep(phones[0], 'draw', ['#done', '#cols button', '.row2 button', '#skip'], true);
  // a real tap on Done (no force): it must send the drawing and show the waiting screen
  const box = await phones[0].locator('#cv').boundingBox();
  await phones[0].mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await phones[0].mouse.down();
  for (let i = 1; i <= 10; i++) await phones[0].mouse.move(box.x + box.width * (0.2 + i * 0.05), box.y + box.height * (0.5 + Math.sin(i) * 0.2));
  await phones[0].mouse.up();
  const d = await phones[0].locator('#done').boundingBox();
  await phones[0].mouse.click(d.x + d.width / 2, d.y + d.height / 2);
  await sleep(500);
  if (await phones[0].locator('#cv.board').count()) bad('draw: a real tap on Done did nothing');
  else console.log('  a real tap on Done worked');

  // the others finish quickly so the game moves on
  for (let i = 1; i < 8; i++) {
    await until(async () => (await phones[i].locator('#done').count()) > 0, 'done btn ' + i, 15000).catch(() => {});
    try { await phones[i].click('#done', { timeout: 3000 }); } catch (e) { try { await phones[i].click('#done', { force: true, timeout: 2000 }); bad('draw: phone ' + i + " had to be forced to press Done"); } catch (e2) {} }
  }

  // ---- guessing screen
  await until(async () => { const s = await peek(tv); return s.scene === 'dRun' && s.doodle.step === 1; }, 'guess step', 60000);
  await sleep(700);
  console.log('guessing screen');
  await until(() => phones[0].locator('#ans, #emo').count(), 'guess view');
  await sweep(phones[0], 'guess', ['#done', (await phones[0].locator('#emo').count()) ? '#emo [data-e]' : '#ans'], false);
  if (await phones[0].locator('#ans').count()) await phones[0].fill('#ans', 'A very sad cat');
  else await phones[0].click('#emo [data-e]:nth-of-type(3)');
  const d2 = await phones[0].locator('#done').boundingBox();
  await phones[0].mouse.click(d2.x + d2.width / 2, d2.y + d2.height / 2);
  await sleep(500);
  if (await phones[0].locator('#done').count()) bad('guess: a real tap on Done did nothing');
  else console.log('  a real tap on Done worked');
  for (let i = 1; i < 8; i++) {
    try {
      if (await phones[i].locator('#ans').count()) await phones[i].fill('#ans', 'Pizza on a bike', { timeout: 2000 });
      else await phones[i].click('#emo [data-e]:nth-of-type(3)', { timeout: 2000 });
      await phones[i].click('#done', { timeout: 2000 });
    } catch (e) { /* the pilot loop below tries again */ }
  }
  // keep every phone moving through the remaining steps
  const pilot = async (p, tag) => {
    try {
      if ((await p.locator('#cv.board').count()) && (await p.locator('#done').count())) {
        const b = await p.locator('#cv').boundingBox();
        await p.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5); await p.mouse.down(); await p.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.4); await p.mouse.up();
        await p.click('#done', { timeout: 1500 });
      } else if (await p.locator('.peek #cv').count()) {
        if (await p.locator('#emo').count()) await p.click('#emo [data-e]:nth-of-type(3)', { timeout: 1500 });
        else await p.fill('#ans', 'Grandma flying', { timeout: 1500 });
        await p.click('#done', { timeout: 1500 });
      }
    } catch (e) { /* next lap */ }
  };
  let t0 = Date.now();
  while ((await peek(tv)).scene !== 'dReveal' && Date.now() - t0 < 120000) { await Promise.all(phones.map((p, i) => pilot(p, i))); await sleep(200); }
  t0 = Date.now();
  while ((await peek(tv)).scene === 'dReveal' && Date.now() - t0 < 120000) { await key(tv, 'ok'); await sleep(80); }

  // ---- voting screen
  await until(async () => (await peek(tv)).scene === 'dVote', 'vote', 60000);
  await sleep(500);
  console.log('voting screen');
  await sweep(phones[0], 'vote', ['.opts button'], false);
  const opts = await phones[0].locator('.opts button').count();
  console.log('  ' + opts + ' vote buttons');
  const sc = await phones[0].evaluate(() => { const o = document.querySelector('.opts'); return { sh: o.scrollHeight, ch: o.clientHeight }; });
  console.log('  vote list: ' + sc.sh + 'px of content in a ' + sc.ch + 'px window' + (sc.sh > sc.ch ? ' (needs scrolling)' : ''));
  // a real tap on the second button
  const vb = await phones[0].locator('.opts button').nth(1).boundingBox();
  await phones[0].mouse.click(vb.x + vb.width / 2, vb.y + vb.height / 2);
  await sleep(500);
  if (await phones[0].locator('.opts button').count()) bad('vote: a real tap on a vote button did nothing');
  else console.log('  a real tap on a vote button worked');
  await browser.close();
  console.log(problems.length ? 'PROBLEMS: ' + problems.length : 'ALL PASSED');
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.message); process.exit(1); });
