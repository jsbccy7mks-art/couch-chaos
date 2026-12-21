// Online play: a TV opens a room on the relay, phones join through the relay page (and one on the local Wi-Fi),
// a whole Telephone Doodle is played, then the relay is restarted under them.
//   node tests/e2e6.js     (needs the dev TV server on 8080; it starts its own relay on 8788)
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const { spawn } = require('child_process');
const path = require('path');

const TVPORT = process.argv[2] || 8080;
const RPORT = 8788;
const TV = 'http://127.0.0.1:' + TVPORT;
const RELAY = '127.0.0.1:' + RPORT;
let failures = 0;
function ok(c, n) { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) failures++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms) {
  const end = Date.now() + (ms || 15000);
  while (Date.now() < end) { try { if (await fn()) return; } catch (e) { /* retry */ } await sleep(100); }
  throw new Error('timeout: ' + what);
}

let relayProc = null;
function startRelay() {
  relayProc = spawn('node', [path.join(__dirname, '..', 'relay', 'dev', 'dev-relay.mjs'), String(RPORT)], { stdio: 'ignore' });
  return until(async () => (await fetch('http://' + RELAY + '/health')).ok, 'relay up', 8000);
}
async function stopRelay() {
  if (!relayProc) return;
  const p = relayProc; relayProc = null;
  p.kill('SIGKILL');
  await new Promise((r) => p.on('exit', r));
}

(async () => {
  await startRelay();
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking'] });
  const errors = [];
  const watch = (pg, n) => { pg.on('pageerror', (e) => errors.push(n + ': ' + e.message)); };

  // ---------------------------------------------------------------- the code screen on a phone
  console.log('--- the room code screen');
  const lone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  watch(lone, 'lone');
  await lone.goto('http://' + RELAY + '/');
  await lone.waitForSelector('#rc');
  ok(true, 'a phone that opens the relay page is asked for a room code');
  await lone.fill('#rc', 'zzzzz');
  ok((await lone.inputValue('#rc')) === 'ZZZZZ', 'the code is shown in capitals');
  await lone.click('#goroom');
  await lone.waitForSelector('#rerr', { timeout: 8000 });
  ok(/couldn't find that room/i.test(await lone.locator('#rerr').innerText()) && (await lone.locator('#rc').count()) === 1, 'a wrong code says so and asks again');
  await sleep(600);
  ok((await lone.locator('#banner.show').count()) === 0, 'and no "Reconnecting" bar stays on the code screen');
  await lone.fill('#rc', 'ab');
  await lone.click('#goroom');
  ok((await lone.locator('#rc').count()) === 1, 'a code that is too short does nothing');

  // ---------------------------------------------------------------- the TV opens a room
  console.log('--- the TV opens a room');
  const tvp = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  watch(tvp, 'tv');
  const peek = () => tvp.evaluate(() => window.cc.peek());
  await tvp.goto(TV + '/tv?ts=0.2&relay=' + RELAY);
  await until(() => tvp.evaluate(() => !!window.cc), 'TV ready');
  ok((await tvp.locator('#net').count()) === 1 && /Play online/.test(await tvp.locator('#net').innerText()), 'the menu has a Play online button');
  await tvp.keyboard.press('ArrowUp');
  await tvp.keyboard.press('ArrowLeft');
  ok((await peek()).menuFocus === -3, 'UP then LEFT reaches the online button');
  await tvp.keyboard.press('Enter');
  await until(async () => (await peek()).online.ready, 'room opened');
  let o = (await peek()).online;
  ok(/^[A-HJ-NP-Z]{5}$/.test(o.code), 'the room code is five letters, no I or O (' + o.code + ')');
  ok(/Online · /.test(await tvp.locator('#net').innerText()), 'the button shows the code');
  ok((await tvp.locator('.join-box.two').count()) === 1 && (await tvp.locator('#rcode').innerText()) === o.code, 'the join box shows both ways to join, with the code');
  const rooms = await (await fetch('http://' + RELAY + '/debug/rooms')).json();
  ok(rooms[o.code] && rooms[o.code].host === true, 'the relay knows the room');
  await tvp.keyboard.press('ArrowDown');
  const CODE = o.code;

  // ---------------------------------------------------------------- phones join: three online, one on the local Wi-Fi
  console.log('--- phones join');
  const NAMES = ['Ann', 'Ben', 'Cat', 'Dan'];
  const phones = [];
  async function newPhone(i, url) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const ph = await c.newPage();
    watch(ph, 'phone ' + NAMES[i]);
    await ph.goto(url);
    return ph;
  }
  async function joinForm(ph, i) {
    await ph.fill('#nm', NAMES[i]);
    await ph.click('[data-av]:nth-of-type(' + (i + 1) + ')');
    await ph.click('[data-lv="a"]');
    await ph.click('#go');
  }
  phones.push(await newPhone(0, 'http://' + RELAY + '/?room=' + CODE.toLowerCase()));
  phones.push(await newPhone(1, 'http://' + RELAY + '/'));
  await phones[1].waitForSelector('#rc');
  await phones[1].fill('#rc', CODE);
  await phones[1].click('#goroom');
  phones.push(await newPhone(2, 'http://' + RELAY + '/?room=' + CODE));
  phones.push(await newPhone(3, TV + '/'));
  for (let i = 0; i < 4; i++) { await phones[i].waitForSelector('#nm'); await joinForm(phones[i], i); }
  await until(async () => (await peek()).players === 4, 'all four joined');
  const via = (await peek()).via;
  const routes = Object.values(via).sort().join(',');
  ok(routes === 'local,relay,relay,relay', 'three phones came through the relay and one over the Wi-Fi (' + routes + ')');
  ok((await phones[0].locator('#top').innerText()).includes(CODE), 'an online phone shows the room code at the top');
  ok(!(await phones[3].locator('#top').innerText()).includes(CODE), 'the Wi-Fi phone does not');
  await until(async () => /You're in/.test(await phones[0].locator('#v').innerText()), 'online phone is in');
  await until(async () => /You're in/.test(await phones[3].locator('#v').innerText()), 'wifi phone is in');
  ok(true, 'every phone is told "You\'re in!"');

  // ---------------------------------------------------------------- a whole game
  console.log('--- a whole Telephone Doodle');
  const scene = async () => (await peek()).scene;
  await tvp.keyboard.press('Enter');
  await until(async () => (await scene()) === 'settings', 'settings');
  await tvp.keyboard.press('ArrowDown');
  await tvp.keyboard.press('Enter');
  await until(async () => (await scene()) === 'dRun', 'drawing starts');
  async function drawAll() {
    for (let i = 0; i < 4; i++) {
      await phones[i].waitForSelector('#cv.board', { timeout: 10000 });
      const box = await phones[i].locator('#cv').boundingBox();
      await phones[i].mouse.move(box.x + 60, box.y + 100); await phones[i].mouse.down();
      for (let k = 1; k <= 6; k++) await phones[i].mouse.move(box.x + 60 + k * 20, box.y + 100 + k * 10);
      await phones[i].mouse.up();
      await phones[i].click('#done');
    }
  }
  await drawAll();
  ok(true, 'all four phones got a prompt and sent a drawing');
  await until(async () => { const d = (await peek()).doodle; return d && d.step === 1 && d.phase === 'run'; }, 'guessing', 30000);
  for (let i = 0; i < 4; i++) { await phones[i].waitForSelector('#ans', { timeout: 10000 }); await phones[i].fill('#ans', 'a guess ' + i); await phones[i].click('#done'); }
  ok(true, 'all four phones saw a drawing and sent a guess');
  await until(async () => (await scene()) === 'dReveal', 'reveal', 30000);
  let n = 0;
  while ((await scene()) === 'dReveal' && n++ < 40) { await tvp.keyboard.press('Enter'); await sleep(120); }
  ok((await scene()) === 'dVote', 'the reveal finished and voting began');
  for (let i = 0; i < 4; i++) await phones[i].click('.opts button:nth-of-type(' + (i === 3 ? 1 : i + 1) + ')');
  await until(async () => (await scene()) === 'dResult', 'results', 30000);
  ok(true, 'votes from online and Wi-Fi phones were all counted');
  await tvp.keyboard.press('ArrowRight');
  await tvp.keyboard.press('Enter');
  await until(async () => (await scene()) === 'menu', 'back to the menu');

  // ---------------------------------------------------------------- the relay restarts under everyone
  console.log('--- the relay restarts');
  await stopRelay();
  await until(async () => (await peek()).online.state === 'retry', 'TV notices', 10000);
  ok(true, 'the TV notices the relay has gone');
  await until(async () => (await peek()).active === 1, 'online phones marked away', 10000);
  ok(true, 'the three online phones are marked away and the Wi-Fi phone is not');
  await startRelay();
  await until(async () => (await peek()).online.ready, 'TV back', 20000);
  o = (await peek()).online;
  ok(o.code === CODE, 'the TV comes back to the same room code');
  await until(async () => /You're in/.test(await phones[0].locator('#v').innerText()) && !(await phones[0].locator('#banner.show').count()), 'phone rejoined', 20000);
  ok(true, 'online phones rejoin by themselves, with no screen asking for the code again');
  await until(async () => (await peek()).active === 4, 'everyone counted again', 10000);
  const back = (await peek()).players;
  ok(back === 4, 'nobody was lost from the lobby (' + back + ' players, all present)');
  ok((await phones[0].locator('#rc').count()) === 0, 'no phone was sent back to the code screen');

  // ---------------------------------------------------------------- switching it off
  console.log('--- switching it off');
  await tvp.keyboard.press('ArrowUp');
  await tvp.keyboard.press('ArrowLeft');
  await tvp.keyboard.press('Enter');
  await until(async () => (await peek()).online.state === 'off', 'off');
  ok((await tvp.locator('.join-box.two').count()) === 0 && /Play online/.test(await tvp.locator('#net').innerText()), 'turning it off brings back the single join box');
  const rooms2 = await (await fetch('http://' + RELAY + '/debug/rooms')).json();
  ok(!rooms2[CODE] || rooms2[CODE].host === false, 'the relay no longer has a TV in the room');
  await until(async () => /Waiting for the TV|Reconnecting/.test(await phones[0].locator('#banner').innerText()), 'phone told', 8000);
  ok(true, 'online phones are told the TV is gone');
  ok((await phones[3].locator('#banner.show').count()) === 0, 'the Wi-Fi phone is not bothered');

  await browser.close();
  await stopRelay();
  ok(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.log('FAIL ' + e.message); await stopRelay(); process.exit(1); });
