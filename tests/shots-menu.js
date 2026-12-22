// Pictures of the TV menu with 0, 3 and 8 players (long names included) for looking at the seat board.
//   java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080 &
//   node tests/shots-menu.js [prefix]
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const BASE = 'http://127.0.0.1:' + (process.env.PORT || 8080);
const PREFIX = process.argv[2] || 'seats';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const peek = (tv) => tv.evaluate(() => window.cc.peek());
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking'] });
  const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  const errs = [];
  tv.on('pageerror', (e) => errs.push(e.message));
  tv.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await tv.goto(BASE + '/tv?ts=0.3');
  await tv.waitForFunction(() => !!window.cc);
  const snap = async (n) => { await tv.evaluate(() => document.fonts.ready); await sleep(900); await tv.screenshot({ path: '/tmp/shots/' + PREFIX + '-' + n + '.png' }); console.log('shot ' + n); };
  await snap('0');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const names = ['Mia', 'Grandmother1', 'Dad', 'Mia & Dad', 'Eli', 'Fay', 'Mr Wigglesby', 'Hal'];
  for (let i = 0; i < 8; i++) {
    const p = await ctx.newPage();
    await p.goto(BASE + '/?pid=sm' + i);
    await p.fill('#nm', names[i]);
    await p.click('[data-av]:nth-of-type(' + (i + 1) + ')');
    await p.click('[data-lv="k"]');
    await p.click('#go');
    if (i === 0) { while ((await peek(tv)).players < 1) await sleep(100); await snap('1'); }
    if (i === 2) { while ((await peek(tv)).players < 3) await sleep(100); await snap('3'); }
  }
  while ((await peek(tv)).players < 8) await sleep(100);
  await snap('8');
  // geometry: does everything sit above the hint line, and is nothing clipped sideways?
  const g = await tv.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) }; };
    const seats = Array.prototype.slice.call(document.querySelectorAll('.seat')).map((e) => { const b = e.getBoundingClientRect(); return Math.round(b.right); });
    return { card: r('.card'), players: r('.players'), hint: r('.hint'), seats: seats.length, maxSeatRight: Math.max.apply(null, seats), screenW: document.documentElement.clientWidth };
  });
  console.log(JSON.stringify(g));
  console.log('errors: ' + (errs.length ? errs.join(' | ') : 'none'));
  await browser.close();
})();
