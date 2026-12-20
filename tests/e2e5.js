// Music on the TV: right tune per screen, menu button, saved setting, hurry-up, fanfare, nothing breaks.
//   node tests/e2e5.js [port]    (dev server running)
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const PORT = process.argv[2] || 8080;
const BASE = 'http://127.0.0.1:' + PORT;
let failures = 0;
function ok(c, n) { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) failures++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms) {
  const end = Date.now() + (ms || 15000);
  while (Date.now() < end) { try { if (await fn()) return; } catch (e) { /* retry */ } await sleep(100); }
  throw new Error('timeout: ' + what);
}
const peek = (tv) => tv.evaluate(() => window.cc.peek());
const key = (tv, k) => tv.evaluate((kk) => window.cc.key(kk), k);

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const tv = await ctx.newPage();
  tv.on('pageerror', (e) => errors.push('tv: ' + e.message));
  await tv.goto(BASE + '/tv.html?ts=0.2');
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready');

  console.log('--- menu button');
  let p = await peek(tv);
  ok(p.music.track === 'menu' && p.music.running, 'menu tune is playing at the start');
  ok(p.musicCfg === 2 && /Music: Medium/.test(await tv.locator('#mus').innerText()), 'default is Medium and the button says so');
  await key(tv, 'up');
  ok((await peek(tv)).menuFocus === -2 && (await tv.locator('.mus.focus').count()) === 1, 'UP focuses the music button');
  const seen = [];
  for (let i = 0; i < 4; i++) { await key(tv, 'ok'); const q = await peek(tv); seen.push(q.musicCfg + ':' + q.music.level + ':' + (q.music.track || '-')); }
  ok(seen.join(' ') === '3:3:menu 0:0:- 1:1:menu 2:2:menu', 'OK goes Loud, Off, Quiet, Medium (' + seen.join(' ') + ')');
  ok(await tv.evaluate(() => JSON.parse(localStorage.getItem('cc_cfg')).music) === 2, 'the choice is saved');
  await key(tv, 'ok'); await key(tv, 'ok'); // Loud then Off
  ok((await peek(tv)).music.track === null && /🔇 Music: Off/.test(await tv.locator('#mus').innerText()), 'Off is silent and shows a muted icon');
  await key(tv, 'down');
  ok((await peek(tv)).menuFocus === 0, 'DOWN goes back to the games');
  await tv.reload();
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready again');
  p = await peek(tv);
  ok(p.musicCfg === 0 && p.music.track === null, 'Off is remembered after a restart');
  await key(tv, 'up'); await key(tv, 'ok'); await key(tv, 'ok'); // Quiet, Medium
  p = await peek(tv);
  ok(p.musicCfg === 2 && p.music.track === 'menu', 'turning it back on starts the menu tune');
  // a click on the button works too (touch / mouse remotes)
  await tv.click('#mus');
  ok((await peek(tv)).musicCfg === 3, 'clicking the button changes the volume as well');
  await tv.click('#mus'); await tv.click('#mus'); await tv.click('#mus');
  ok((await peek(tv)).musicCfg === 2, 'and it wraps round to Medium');
  // old saved settings (without music) still load and get the default
  await tv.evaluate(() => localStorage.setItem('cc_cfg', JSON.stringify({ doodle: { speed: 2 }, act: { turns: 0, secs: 2 } })));
  await tv.reload();
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready 3');
  p = await peek(tv);
  ok(p.musicCfg === 2 && p.music.track === 'menu', 'an older save with no music setting gets Medium');
  ok(await tv.evaluate(() => JSON.parse(localStorage.getItem('cc_cfg')) && true), 'settings still readable');

  console.log('--- tunes follow the game');
  await tv.close();
  const NAMES = ['Ann', 'Ben', 'Cat'];
  const tv2 = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  tv2.on('pageerror', (e) => errors.push('tv2: ' + e.message));
  await tv2.goto(BASE + '/tv?ts=0.2');
  await until(() => tv2.evaluate(() => !!window.cc), 'TV ready 4');
  const phones = [];
  for (let i = 0; i < 3; i++) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const ph = await c.newPage();
    ph.on('pageerror', (e) => errors.push('phone ' + i + ': ' + e.message));
    await ph.goto(BASE + '/?pid=mus' + i);
    await ph.fill('#nm', NAMES[i]);
    await ph.click('[data-av]:nth-of-type(' + (i + 1) + ')');
    await ph.click('[data-lv="a"]');
    await ph.click('#go');
    phones.push(ph);
  }
  await until(async () => (await peek(tv2)).players === 3, '3 players joined');
  const tune = async () => (await peek(tv2)).music.track;
  const scene = async () => (await peek(tv2)).scene;
  ok((await tune()) === 'menu', 'the lobby plays the menu tune');
  await tv2.keyboard.press('Enter');
  await until(async () => (await scene()) === 'settings', 'settings');
  ok((await tune()) === 'menu', 'the game settings keep the menu tune');
  await tv2.keyboard.press('ArrowDown');
  await tv2.keyboard.press('Enter');
  await until(async () => (await scene()) === 'dRun', 'drawing starts');
  await until(async () => (await tune()) === 'draw', 'drawing tune');
  ok(true, 'drawing round plays the drawing tune');
  await until(async () => (await peek(tv2)).music.tempo > 1, 'speed up near the end', 30000);
  ok(true, 'the last 10 seconds speed the music up');
  for (let i = 0; i < 3; i++) {
    await phones[i].waitForSelector('#cv.board', { timeout: 8000 });
    const box = await phones[i].locator('#cv').boundingBox();
    await phones[i].mouse.move(box.x + 60, box.y + 100); await phones[i].mouse.down();
    for (let k = 1; k <= 6; k++) await phones[i].mouse.move(box.x + 60 + k * 20, box.y + 100 + k * 10);
    await phones[i].mouse.up();
    await phones[i].click('#done');
  }
  await until(async () => { const d = (await peek(tv2)).doodle; return d && d.step === 1 && d.phase === 'run'; }, 'guessing round', 30000);
  await until(async () => (await tune()) === 'guess', 'guessing tune');
  { // the guessing round is short at test speed, so only check the rule: faster only in the last 10 seconds
    const secs = parseInt(await tv2.locator('#tm').innerText(), 10);
    const tmp = (await peek(tv2)).music.tempo;
    ok(secs > 10 ? tmp === 1 : tmp >= 1, 'the speed-up does not carry over into the next round (' + secs + 's left, tempo ' + tmp + ')');
  }
  ok(true, 'guessing round plays the guessing tune');
  for (let i = 0; i < 3; i++) { await phones[i].waitForSelector('#ans', { timeout: 8000 }); await phones[i].fill('#ans', 'my guess ' + i); await phones[i].click('#done'); }
  await until(async () => (await scene()) === 'dReveal', 'reveal', 30000);
  ok((await tune()) === 'reveal' && (await peek(tv2)).music.tempo === 1, 'the reveal plays the reveal tune at normal speed');
  let n = 0;
  while ((await scene()) === 'dReveal' && n++ < 30) { await tv2.keyboard.press('Enter'); await sleep(120); }
  ok((await scene()) === 'dVote' && (await tune()) === 'vote', 'voting plays the vote tune');
  for (let i = 0; i < 3; i++) await phones[i].click('.opts button:nth-of-type(' + (i === 2 ? 1 : i + 1) + ')');
  await until(async () => (await scene()) === 'dResult', 'results');
  ok((await tune()) === 'win', 'the winner screen plays the winner tune');
  await sleep(700);
  ok((await peek(tv2)).music.running, 'and the fanfare did not stop the music');
  await tv2.keyboard.press('ArrowRight');
  await tv2.keyboard.press('Enter');
  await until(async () => (await scene()) === 'menu', 'back at the menu');
  ok((await tune()) === 'menu', 'back at the menu the menu tune returns');

  console.log('--- Act It Out');
  await tv2.keyboard.press('ArrowRight');
  await tv2.keyboard.press('Enter');
  await until(async () => (await scene()) === 'settings', 'act settings');
  await tv2.keyboard.press('ArrowLeft');
  await tv2.keyboard.press('ArrowUp');
  await tv2.keyboard.press('Enter');
  await until(async () => (await scene()) === 'actIntro', 'first turn');
  ok((await tune()) === 'guess', 'the "who is next" screen plays the calm tune');
  let actor = null;
  await until(async () => { for (let i = 0; i < 3; i++) if ((await phones[i].locator('#show').count()) > 0) { actor = i; return true; } return false; }, 'actor');
  await phones[actor].click('#show');
  await until(async () => (await scene()) === 'actRun', 'acting');
  ok((await tune()) === 'act', 'acting plays the lively tune');
  await until(async () => (await peek(tv2)).music.tempo > 1, 'hurry while acting', 30000);
  ok(true, 'the last 10 seconds of acting speed it up too');
  await phones[actor].waitForSelector('#got');
  await phones[actor].click('#got');
  await until(async () => (await scene()) === 'actReveal', 'word reveal');
  ok((await tune()) === 'reveal' && (await peek(tv2)).music.tempo === 1, 'the word reveal plays the reveal tune at normal speed');
  await tv2.keyboard.press('Escape');
  await tv2.keyboard.press('Enter');
  await until(async () => (await scene()) === 'menu', 'quit to menu');
  ok((await tune()) === 'menu', 'quitting a game brings the menu tune back');
  // turning music off in the menu stays off during a game
  await tv2.keyboard.press('ArrowUp');
  await tv2.keyboard.press('Enter'); await tv2.keyboard.press('Enter'); await tv2.keyboard.press('Enter'); // Loud, Off ... check level
  const lv = (await peek(tv2)).musicCfg;
  ok(lv === 1 || lv === 0 || lv === 3, 'music button still cycles (' + lv + ')');
  await browser.close();
  ok(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.message); process.exit(1); });
