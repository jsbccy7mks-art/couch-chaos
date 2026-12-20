// End-to-end test: a real TV page + several real phone pages talking through the real GameServer.
//   java -cp /tmp/ccdev DevMain app/src/main/assets/web 8080 &
//   node tests/e2e.js [flow]      flow = doodle | act | timeouts | all (default)
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs');

const BASE = 'http://127.0.0.1:' + (process.env.PORT || 8080);
const SHOTS = '/tmp/shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const errors = [];
function ok(cond, name) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) failures++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function watch(page, label) {
  page.on('pageerror', (e) => errors.push(label + ' pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(label + ' console: ' + m.text()); });
}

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

async function openTv(browser, ts) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watch(tv, 'TV');
  await tv.goto(BASE + '/tv' + (ts ? '?ts=' + ts : ''));
  await until(() => tv.evaluate(() => !!window.cc), 'TV page ready');
  return tv;
}

async function openPhone(browser, label, pid) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  watch(page, label);
  await page.goto(BASE + '/?pid=' + pid);
  page.label = label;
  return page;
}

async function join(page, name, avIndex, lvl) {
  await page.fill('#nm', name);
  await page.click('[data-av]:nth-of-type(' + avIndex + ')');
  await page.click('[data-lv="' + lvl + '"]');
  await page.click('#go');
}

const peek = (tv) => tv.evaluate(() => window.cc.peek());
const key = (tv, k) => tv.evaluate((kk) => window.cc.key(kk), k);

async function scribble(page, n) {
  const box = await page.locator('#cv').boundingBox();
  for (let s = 0; s < n; s++) {
    const x0 = box.x + box.width * (0.2 + 0.15 * s);
    const y0 = box.y + box.height * 0.3;
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x0 + i * 12, y0 + Math.sin(i + s) * 40 + i * 8);
    await page.mouse.up();
  }
}

async function newGameSetup(browser, ts, people) {
  const tv = await openTv(browser, ts);
  const phones = [];
  for (let i = 0; i < people.length; i++) {
    const p = await openPhone(browser, people[i].name, 'test' + i);
    await join(p, people[i].name, i + 1, people[i].lvl);
    phones.push(p);
  }
  await until(async () => (await peek(tv)).players === people.length, 'players to appear on TV');
  return { tv, phones };
}

// ---------------------------------------------------------------- flows
async function doodleFlow(browser) {
  console.log('--- Telephone Doodle, 3 players (little one, big kid, grown-up)');
  const { tv, phones } = await newGameSetup(browser, 0.2, [
    { name: 'Mia', lvl: 'l' }, { name: 'Sam', lvl: 'k' }, { name: 'Dad', lvl: 'a' }
  ]);
  await sleep(300);
  await tv.screenshot({ path: SHOTS + '/tv-menu.png' });
  await phones[0].screenshot({ path: SHOTS + '/phone-waiting.png' });
  ok((await phones[0].locator('.m').textContent()).includes("You're in"), 'phone shows you are in after joining');

  // settings screen via real key presses
  await tv.keyboard.press('Enter');
  await until(async () => (await peek(tv)).scene === 'settings', 'settings screen');
  await tv.screenshot({ path: SHOTS + '/tv-settings-doodle.png' });
  await tv.keyboard.press('ArrowDown');
  await tv.keyboard.press('Enter');
  await until(async () => (await peek(tv)).scene === 'dRun', 'first drawing round');
  ok(true, 'game starts from the menu using the remote keys');

  const S = (await peek(tv)).doodle.S;
  ok(S === 2, 'a game is always one drawing step and one guessing step (S=' + S + ')');

  for (let step = 0; step < S; step++) {
    const kind = step % 2 === 0 ? 'draw' : 'text';
    await until(async () => { const d = (await peek(tv)).doodle; return d && d.step === step && d.phase === 'run'; }, 'step ' + step);
    for (let i = 0; i < 3; i++) await phones[i].waitForSelector(kind === 'draw' ? '#cv.board' : '.peek #cv', { timeout: 8000 });
    if (step === 0) {
      await phones[0].screenshot({ path: SHOTS + '/phone-draw.png' });
      await tv.screenshot({ path: SHOTS + '/tv-run.png' });
    }
    for (let i = 0; i < 3; i++) {
      const p = phones[i];
      if (kind === 'draw') {
        await scribble(p, 2 + i);
        if (step === 0 && i === 1) {
          // undo then redo a stroke to test the tool buttons, and colour/size
          await p.click('[data-c="1"]');
          await p.click('[data-s="2"]');
          await p.click('#undo');
          await scribble(p, 1);
        }
        await p.click('#done');
      } else if (i === 0) {
        if (step === 1) await p.screenshot({ path: SHOTS + '/phone-emoji.png' });
        await p.click('#emo [data-e]:nth-of-type(1)');
        await p.click('#emo [data-e]:nth-of-type(5)');
        await p.click('#done');
      } else {
        if (step === 1 && i === 2) await phones[2].screenshot({ path: SHOTS + '/phone-guess.png' });
        await p.fill('#ans', i === 2 && step === 1 ? 'what the fuck' : 'guess ' + step + ' from ' + i);
        await p.click('#done');
      }
    }
  }

  await until(async () => (await peek(tv)).scene === 'dReveal', 'reveal');
  ok(true, 'all steps finished and the reveal starts');
  let presses = 0;
  let sawRude = false;
  while ((await peek(tv)).scene === 'dReveal' && presses < 40) {
    if (presses === 0 || presses === 1 || presses === 4) await sleep(1200);
    if (presses === 0) await tv.screenshot({ path: SHOTS + '/tv-reveal-draw.png' });
    if (presses === 1 || presses === 2 || presses === 4) await tv.screenshot({ path: SHOTS + '/tv-reveal-' + presses + '.png' });
    const txt = await tv.locator('#app').innerText();
    if (txt.includes('🙈')) sawRude = true;
    if (presses === 3) {
      // a phone can also move things along
      const before = await tv.locator('#app').innerHTML();
      await phones[1].click('#next');
      await sleep(400);
      const after = await tv.locator('#app').innerHTML();
      ok(before !== after, 'tapping Next on a phone moves the reveal on');
      presses++;
      continue;
    }
    await key(tv, 'ok');
    presses++;
    await sleep(120);
  }
  ok((await peek(tv)).scene === 'dVote', 'reveal ends in the vote (after ' + presses + ' presses)');
  ok(presses === 9, 'reveal shows drawing, guess and secret idea for each of the 3 drawings (' + presses + ' presses, expected 9)');
  ok(sawRude, 'rude word was replaced with a monkey on the TV');
  // last chain screen has the summary line
  await tv.screenshot({ path: SHOTS + '/tv-vote.png' });
  await phones[0].screenshot({ path: SHOTS + '/phone-vote.png' });

  for (let i = 0; i < 3; i++) await phones[i].click('.opts button:nth-of-type(' + (i === 2 ? 1 : i + 1) + ')');
  await until(async () => (await peek(tv)).scene === 'dResult', 'results');
  await sleep(500);
  await tv.screenshot({ path: SHOTS + '/tv-result.png' });
  const resTxt = await tv.locator('#app').innerText();
  ok(/Funniest one|tie/.test(resTxt), 'result screen shows the funniest one');

  // back to menu using the buttons
  await key(tv, 'right');
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'menu', 'back at menu');
  ok(true, 'Back to menu works');
  await sleep(200);
  ok((await phones[0].locator('.m').textContent()).includes("You're in"), 'phones go back to the waiting screen');
  return { tv, phones };
}

async function actFlow(browser, tv, phones) {
  console.log('--- Act It Out, same 3 players');
  await key(tv, 'right');
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'settings', 'act settings');
  await key(tv, 'left'); // turns each: 2 -> 1
  await tv.screenshot({ path: SHOTS + '/tv-settings-act.png' });
  await key(tv, 'up'); // wraps to the start button
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'actIntro', 'first turn');
  const total = (await peek(tv)).act.of;
  ok(total === 3, 'one turn each for three players makes 3 turns (was ' + total + ')');
  await tv.screenshot({ path: SHOTS + '/tv-act-intro.png' });

  const seen = {};
  for (let turn = 0; turn < total; turn++) {
    await until(async () => { const a = (await peek(tv)).act; return a && a.idx === turn && a.phase === 'intro'; }, 'turn ' + turn + ' intro');
    let actor = null;
    await until(async () => {
      for (let i = 0; i < 3; i++) if ((await phones[i].locator('#show').count()) > 0) { actor = i; return true; }
      return false;
    }, 'actor to see the Show button');
    seen[actor] = (seen[actor] || 0) + 1;
    if (turn === 0) await phones[actor].screenshot({ path: SHOTS + '/phone-actor-ready.png' });
    await phones[actor].click('#show');
    await until(async () => (await peek(tv)).scene === 'actRun', 'acting');
    await phones[actor].waitForSelector('.word');
    const w1 = await phones[actor].locator('.word').innerText();
    if (turn === 0) {
      await tv.screenshot({ path: SHOTS + '/tv-act-run.png' });
      await phones[actor].screenshot({ path: SHOTS + '/phone-actor-word.png' });
      const others = [0, 1, 2].filter((i) => i !== actor);
      ok(!(await phones[others[0]].locator('body').innerText()).includes(w1.split('\n').pop()), 'the other players cannot see the secret word');
      await phones[actor].click('#skip');
      await sleep(400);
      const w2 = await phones[actor].locator('.word').innerText();
      ok(w1 !== w2, 'Skip gives a different word');
      await phones[actor].click('#got');
    } else if (turn === 1) {
      // let the timer run out
      await until(async () => (await peek(tv)).scene === 'actReveal', 'time to run out', 20000);
    } else {
      await phones[actor].click('#got');
    }
    await until(async () => (await peek(tv)).scene === 'actReveal', 'word reveal');
    if (turn === 0) await tv.screenshot({ path: SHOTS + '/tv-act-reveal.png' });
    const t = await tv.locator('#app').innerText();
    ok(t.includes(turn === 1 ? "Time's up" : 'Got it'), 'turn ' + (turn + 1) + ' ends with ' + (turn === 1 ? "'Time's up'" : "'Got it'"));
    if (turn === 1) await key(tv, 'ok');
    else await phones[actor].click('#next');
  }
  ok(Object.keys(seen).length === 3, 'every player got a turn as actor');
  await until(async () => (await peek(tv)).scene === 'actEnd', 'end of acting');
  await tv.screenshot({ path: SHOTS + '/tv-act-end.png' });
  await key(tv, 'right');
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'menu', 'menu again');
  ok(true, 'game ends back at the menu');
}

async function timeoutFlow(browser) {
  console.log('--- timeouts and a player dropping out (2 players, one never plays)');
  const { tv, phones } = await newGameSetup(browser, 0.05, [{ name: 'Active', lvl: 'k' }, { name: 'Sleepy', lvl: 'k' }]);
  await key(tv, 'ok');
  await key(tv, 'down');
  await key(tv, 'ok');
  await until(async () => (await peek(tv)).scene === 'dRun', 'run');
  for (let step = 0; step < 2; step++) {
    await until(async () => { const d = (await peek(tv)).doodle; return d && d.step === step && d.phase === 'run'; }, 'step ' + step, 20000);
    const kind = step % 2 === 0 ? 'draw' : 'text';
    await phones[0].waitForSelector(kind === 'draw' ? '#cv.board' : '.peek #cv');
    if (step === 0) { await phones[0].close(); phones.splice(0, 1); } // one player vanishes, the other never answers
  }
  await until(async () => (await peek(tv)).scene === 'dReveal', 'reveal despite nobody submitting', 30000);
  ok(true, 'game still reaches the reveal when players never answer (blank drawings, ??? guesses)');
  const t = await tv.locator('#app').innerText();
  ok(t.length > 0, 'reveal shows something');
}

(async () => {
  const flow = process.argv[2] || 'all';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking', '--autoplay-policy=no-user-gesture-required'] });
  try {
    let st = null;
    if (flow === 'doodle' || flow === 'all' || flow === 'act') st = await doodleFlow(browser);
    if (flow === 'act' || flow === 'all') await actFlow(browser, st.tv, st.phones);
    if (st) for (const pg of [st.tv].concat(st.phones)) await pg.context().close(); // keep flows independent
    if (flow === 'timeouts' || flow === 'all') await timeoutFlow(browser);
  } catch (e) {
    console.log('FAIL flow crashed: ' + e.message);
    failures++;
  }
  const real = errors.filter((e) => !/WebSocket|favicon|ERR_|Failed to load resource/.test(e));
  ok(real.length === 0, 'no JavaScript errors on any page' + (real.length ? '\n  ' + real.join('\n  ') : ''));
  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})();
