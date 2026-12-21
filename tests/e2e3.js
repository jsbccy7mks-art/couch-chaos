// The TV's update screen, against a stand-in for the Android app's update bridge (window.CCApp).
//   node tests/e2e3.js
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const BASE = 'http://127.0.0.1:' + (process.env.PORT || 8080);
const SHOTS = '/tmp/shots';
let failures = 0;
const errors = [];
function ok(cond, name) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) failures++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    let v; try { v = await fn(); } catch (e) { v = false; }
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await sleep(80);
  }
}

// The stand-in. Scenario knobs are set before the page loads: start state, what a check finds, what an update does.
function bridge(opts) {
  window.__log = [];
  window.__st = Object.assign({ s: 'idle', cur: '1.0.5', v: '', mb: '0', pct: 0, msg: '', perm: false }, opts.start || {});
  const set = (o) => { window.__st = Object.assign({}, window.__st, o); };
  window.CCApp = {
    state() { return JSON.stringify(window.__st); },
    check() {
      window.__log.push('check'); set({ s: 'checking' });
      setTimeout(() => set(opts.found || { s: 'uptodate' }), 400);
    },
    update() {
      window.__log.push('update'); set({ s: 'downloading', pct: 0 });
      let p = 0;
      window.__t = setInterval(() => {
        p += 20; set({ pct: p });
        if (p >= (opts.stopAt || 100)) {
          clearInterval(window.__t);
          if (opts.stopAt) return; // stays "downloading" so the test can look at it
          set(opts.afterDownload || { s: 'ready', perm: false });
        }
      }, 150);
    },
    install() { window.__log.push('install'); set({ s: 'ready', perm: false }); },
    cancel() { window.__log.push('cancel'); clearInterval(window.__t); set({ s: 'available' }); },
  };
}

async function open(browser, opts) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  tv.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  tv.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (opts) await tv.addInitScript(bridge, opts);
  await tv.goto(BASE + '/tv');
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready');
  return tv;
}
const peek = (tv) => tv.evaluate(() => window.cc.peek());
const key = (tv, k) => tv.evaluate((kk) => window.cc.key(kk), k);
const text = (tv) => tv.locator('#app').innerText();
const log = (tv) => tv.evaluate(() => window.__log);
const back = (tv) => tv.evaluate(() => window.cc.onBack());
const AVAILABLE = { s: 'available', v: '1.0.9', mb: '0.1' };

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking'] });
  try {
    console.log('--- in a normal browser (no app): nothing about updates');
    let tv = await open(browser, null);
    ok(!/update/i.test(await text(tv)), 'no update wording anywhere on the menu');
    await key(tv, 'up');
    ok((await peek(tv)).menuFocus === -2 && (await tv.locator('.mus.focus').count()) === 1, 'UP focuses the music button (and only that)');
    await key(tv, 'right');
    ok((await peek(tv)).menuFocus === -2, 'RIGHT stays on the music button when there is no version button');
    ok((await tv.locator('.ver').innerText()).trim() === 'v0.1.0', 'just shows a plain version number');
    await tv.context().close();

    console.log('--- inside the app, already up to date');
    tv = await open(browser, { start: {}, found: { s: 'uptodate' } });
    ok(/Check for updates/.test(await tv.locator('.ver').innerText()), 'version label says "Check for updates"');
    ok(/v1\.0\.5/.test(await tv.locator('.ver').innerText()), 'and shows the real app version from the app');
    ok((await tv.locator('.ver.new').count()) === 0, 'it is not highlighted as new');
    await key(tv, 'up');
    ok((await peek(tv)).menuFocus === -2 && (await tv.locator('.mus.focus').count()) === 1, 'UP focuses the music button first');
    await key(tv, 'right');
    ok((await peek(tv)).menuFocus === -1 && (await tv.locator('.ver.focus').count()) === 1, 'RIGHT moves to the version label');
    await key(tv, 'left');
    ok((await peek(tv)).menuFocus === -2, 'LEFT goes back to music');
    await key(tv, 'right');
    await key(tv, 'down');
    ok((await peek(tv)).menuFocus === 0 && (await tv.locator('.ver.focus').count()) === 0, 'DOWN goes back to the games');
    await key(tv, 'up'); await key(tv, 'right'); await key(tv, 'ok');
    ok((await peek(tv)).scene === 'update', 'OK opens the update screen');
    await until(async () => /newest version/.test(await text(tv)), 'up to date message');
    ok(/Version 1\.0\.5/.test(await text(tv)), 'says you have the newest version');
    ok((await log(tv)).join() === 'check', 'a check was started when the screen opened');
    await key(tv, 'ok'); // Check again
    await until(async () => (await log(tv)).length === 2, 'second check');
    await until(async () => /newest version/.test(await text(tv)), 'up to date again');
    ok(true, '"Check again" checks again');
    await key(tv, 'right'); await key(tv, 'ok');
    ok((await peek(tv)).scene === 'menu', 'Close goes back to the menu');
    await key(tv, 'up'); await key(tv, 'right'); await key(tv, 'ok');
    ok((await back(tv)) === true && (await peek(tv)).scene === 'menu', 'BACK from the update screen goes to the menu');
    ok((await back(tv)) === false, 'BACK on the menu still lets the app close');
    await tv.context().close();

    console.log('--- a newer version is waiting');
    tv = await open(browser, { start: AVAILABLE, stopAt: 60 });
    await until(async () => /Update available/.test(await tv.locator('.ver').innerText()), 'update label');
    ok((await tv.locator('.ver.new').count()) === 1, 'menu label shows "Update available" in green');
    ok(/▲ (online, )?music & updates/.test(await text(tv)), 'the hint mentions the UP key for music and updates');
    await tv.screenshot({ path: SHOTS + '/tv-menu-update.png' });
    await key(tv, 'up'); await key(tv, 'right'); await key(tv, 'ok');
    ok(/Version 1\.0\.9 is ready/.test(await text(tv)) && /You have 1\.0\.5/.test(await text(tv)) && /0\.1 MB/.test(await text(tv)), 'shows the new and current version and the size');
    ok((await log(tv)).length === 0, 'opening the screen does not re-check while an update is known');
    await tv.screenshot({ path: SHOTS + '/tv-update-available.png' });
    await key(tv, 'ok'); // Update now
    await until(async () => /Getting version 1\.0\.9/.test(await text(tv)), 'downloading');
    await until(async () => (await tv.locator('.pbar i').getAttribute('style')).includes('60%'), 'progress reaches 60%');
    ok(true, 'a progress bar follows the download');
    await tv.screenshot({ path: SHOTS + '/tv-update-progress.png' });
    ok((await log(tv)).join() === 'update', 'Update now starts the download');
    ok((await back(tv)) === true, 'BACK during the download is handled');
    ok((await log(tv)).join() === 'update,cancel' && (await peek(tv)).scene === 'menu', 'and cancels it and returns to the menu');
    await until(async () => /Update available/.test(await tv.locator('.ver').innerText()), 'still offered after cancel');
    ok(true, 'the update is still on offer after cancelling');
    await tv.context().close();

    console.log('--- download finishes, the Android installer opens');
    tv = await open(browser, { start: AVAILABLE });
    await key(tv, 'up'); await key(tv, 'right'); await key(tv, 'ok'); await key(tv, 'ok');
    await until(async () => /Choose Install when Android asks/.test(await text(tv)), 'install prompt');
    ok(/version 1\.0\.9/.test(await text(tv)), 'tells you to choose Install on the TV');
    await tv.screenshot({ path: SHOTS + '/tv-update-ready.png' });
    await key(tv, 'ok');
    ok((await log(tv)).join() === 'update,install', '"Install again" asks the app to install again');
    await tv.context().close();

    console.log('--- Android has not allowed installing yet');
    tv = await open(browser, { start: AVAILABLE, afterDownload: { s: 'ready', perm: true } });
    await key(tv, 'up'); await key(tv, 'right'); await key(tv, 'ok'); await key(tv, 'ok');
    await until(async () => /Android needs your OK first/.test(await text(tv)), 'permission message');
    ok(/Allow from this source/.test(await text(tv)), 'explains which switch to turn on');
    await tv.screenshot({ path: SHOTS + '/tv-update-permission.png' });
    await key(tv, 'ok'); // Install
    await until(async () => /Choose Install when Android asks/.test(await text(tv)), 'installer after permission');
    ok(true, 'after allowing it, Install moves on to the installer');
    await tv.context().close();

    console.log('--- something goes wrong');
    tv = await open(browser, { start: AVAILABLE, afterDownload: { s: 'failed', v: '1.0.9', msg: 'The download was cut short.' } });
    await key(tv, 'up'); await key(tv, 'right'); await key(tv, 'ok'); await key(tv, 'ok');
    await until(async () => /cut short/.test(await text(tv)), 'failure message');
    ok(/Try again/.test(await text(tv)) && /Couldn't update/.test(await text(tv)), 'shows the reason and a Try again button');
    await tv.screenshot({ path: SHOTS + '/tv-update-failed.png' });
    await key(tv, 'ok');
    ok((await log(tv)).filter((x) => x === 'update').length === 2, 'Try again downloads again');
    await tv.context().close();

    console.log('--- no internet while checking');
    tv = await open(browser, { found: { s: 'failed', v: '', msg: 'Could not reach the internet. Check that the TV is online.' } });
    await key(tv, 'up'); await key(tv, 'right'); await key(tv, 'ok');
    await until(async () => /reach the internet/.test(await text(tv)), 'offline message');
    ok(/Check again/.test(await text(tv)), 'offers to check again');
    await tv.context().close();

    console.log('--- the page knows about a waiting update');
    tv = await open(browser, { start: AVAILABLE });
    ok((await peek(tv)).update === 'available', 'the page knows an update is waiting');
  } catch (e) {
    console.log('FAIL crashed: ' + e.message);
    failures++;
  }
  const real = errors.filter((e) => !/WebSocket|favicon|ERR_|Failed to load resource/.test(e));
  ok(real.length === 0, 'no JavaScript errors' + (real.length ? '\n  ' + real.join('\n  ') : ''));
  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})();
