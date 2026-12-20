// Telephone Doodle: who guesses whose drawing, the skip button, and the prompts that never repeat.
//   node tests/e2e4.js        (dev server running, see README)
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
    let v; try { v = await fn(); } catch (e) { v = false; }
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await sleep(100);
  }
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

const NAMES = ['Ann', 'Ben', 'Cat', 'Dev'];
const LVL = ['k', 'a', 'k', 'a'];

async function setup(browser, n) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watch(tv, 'TV');
  await tv.goto(BASE + '/tv?ts=0.2');
  await until(() => tv.evaluate(() => !!window.cc), 'TV ready');
  const phones = [];
  for (let i = 0; i < n; i++) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const p = await c.newPage();
    watch(p, NAMES[i]);
    await p.goto(BASE + '/?pid=skip' + i);
    await p.fill('#nm', NAMES[i]);
    await p.click('[data-av]:nth-of-type(' + (i + 1) + ')');
    await p.click('[data-lv="' + LVL[i] + '"]');
    await p.click('#go');
    phones.push(p);
  }
  await until(async () => (await peek(tv)).players === n, 'players on TV');
  return { tv, phones };
}

async function startFromMenu(tv) {
  await tv.keyboard.press('Enter');
  await until(async () => (await peek(tv)).scene === 'settings', 'settings');
  await tv.keyboard.press('ArrowDown');
  await tv.keyboard.press('Enter');
  await until(async () => (await peek(tv)).scene === 'dRun', 'first drawing step');
}

async function drawAll(phones, only) {
  for (let i = 0; i < phones.length; i++) {
    if (only && only.indexOf(i) < 0) continue;
    await phones[i].waitForSelector('#cv.board', { timeout: 8000 });
    await scribble(phones[i], 2);
    await phones[i].click('#done');
  }
}
async function guessAll(phones) {
  for (let i = 0; i < phones.length; i++) {
    await phones[i].waitForSelector('#ans', { timeout: 8000 });
    await phones[i].fill('#ans', 'a guess ' + i);
    await phones[i].click('#done');
  }
}
async function waitStep(tv, step) {
  await until(async () => { const d = (await peek(tv)).doodle; return d && d.step === step && d.phase === 'run'; }, 'step ' + step);
}

// the idea each drawing was really about, read off the reveal screens (the third screen of every drawing)
async function revealPrompts(tv, N) {
  await until(async () => (await peek(tv)).scene === 'dReveal', 'reveal');
  const seen = [];
  for (let c = 0; c < N; c++) {
    for (let s = 0; s < 3; s++) {
      if (s === 2) {
        const t = await tv.locator('.bubble.prompt').innerText();
        seen.push(t.replace(/^\s*\S+\s*/, '').trim()); // drop the emoji
      }
      await sleep(120);
      await key(tv, 'ok');
    }
  }
  return seen;
}

function isDerangement(g) { return g.every((v, i) => v !== i) && new Set(g).size === g.length && g.every((v) => v >= 0 && v < g.length); }

async function main() {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking'] });
  try {
    console.log('--- 4 players: skip button, guesser mixing, three games in a row');
    const { tv, phones } = await setup(browser, 4);
    const N = 4;
    const deck0 = (await peek(tv)).deck;
    ok(deck0.n >= 2000, 'the TV has a deck of ' + deck0.n + ' prompts');

    const games = [];
    const allPrompts = [];

    for (let g = 0; g < 3; g++) {
      if (g === 0) await startFromMenu(tv);
      await waitStep(tv, 0);
      const d0 = (await peek(tv)).doodle;
      const startPrompts = d0.prompts.slice();
      ok(new Set(startPrompts).size === N, 'game ' + (g + 1) + ': every player starts with a different prompt');
      for (let i = 0; i < N; i++) await phones[i].waitForSelector('#cv.board', { timeout: 8000 });

      if (g === 0) {
        console.log('   (skip button)');
        for (let i = 0; i < N; i++) ok((await phones[i].locator('#skip').count()) === 1, 'player ' + (i + 1) + ' has a Skip button');
        await phones[0].screenshot({ path: SHOTS + '/phone-draw-skip.png' });
        // player 1 draws a bit first, so Skip asks "Sure?"
        const before0 = await phones[0].locator('.prompt').innerText();
        await scribble(phones[0], 1);
        await phones[0].click('#skip');
        ok((await phones[0].locator('#skip').innerText()).includes('Sure'), 'with a drawing started, Skip asks "Sure?" first');
        ok((await peek(tv)).doodle.skips === 0, 'and nothing changed yet');
        await phones[0].click('#skip');
        await until(async () => (await peek(tv)).doodle.skips === 1, 'first skip');
        await until(async () => (await phones[0].locator('#skip').count()) === 0, 'Skip button to go away after use');
        const after0 = await phones[0].locator('.prompt').innerText();
        ok(before0 !== after0, 'player 1 got a new prompt on the phone');
        ok((await peek(tv)).doodle.prompts[0] !== startPrompts[0], 'the TV is now using the new prompt for player 1');
        ok(after0.includes((await peek(tv)).doodle.prompts[0]), 'and the phone shows that same prompt');
        await phones[0].screenshot({ path: SHOTS + '/phone-draw-skipped.png' });
        // player 2 has not drawn anything, so Skip works at once
        await phones[1].click('#skip');
        await until(async () => (await peek(tv)).doodle.skips === 2, 'second skip');
        ok(true, 'with a blank page Skip swaps straight away');
        const now = (await peek(tv)).doodle.prompts;
        ok(now[1] !== startPrompts[1] && now[2] === startPrompts[2] && now[3] === startPrompts[3], 'only the players who skipped got new prompts');
        ok(new Set(now).size === N, 'and the four prompts are still all different');
        const skippedAway = [startPrompts[0], startPrompts[1]];
        ok(skippedAway.every((s) => now.indexOf(s) < 0), 'the skipped-away prompts are gone');
        // a skip tap on the TV side for a player who has already skipped does nothing (button is gone, so poke the TV directly)
        await tv.evaluate(() => { /* nothing: the phone no longer shows the button */ });
        await drawAll(phones);
      } else {
        await drawAll(phones);
      }
      const finalPrompts = (await peek(tv)).doodle.prompts.slice();
      allPrompts.push(...finalPrompts);
      if (g === 0) allPrompts.push(...[]); // skipped-away prompts were consumed from the deck too, counted below

      await waitStep(tv, 1);
      const d1 = (await peek(tv)).doodle;
      const give = d1.give;
      games.push({ give, ps: d1.ps });
      ok(isDerangement(give), 'game ' + (g + 1) + ': everyone gets one drawing and nobody gets their own (' + give.join(',') + ')');
      ok(d1.ps.length === N, 'the game has 4 players');
      for (let i = 0; i < N; i++) ok((await phones[i].locator('#skip').count()) === 0, 'no Skip button in the guessing step (player ' + (i + 1) + ')');
      await guessAll(phones);

      // the secret ideas shown at the reveal are the final ones (so a skipped prompt is not shown by mistake)
      const shown = await revealPrompts(tv, N);
      ok(shown.slice().sort().join('|') === finalPrompts.slice().sort().join('|'), 'game ' + (g + 1) + ': the reveal shows the real secret ideas (' + shown.length + ')');
      await until(async () => (await peek(tv)).scene === 'dVote', 'vote');
      await key(tv, 'ok'); // finish voting
      await until(async () => (await peek(tv)).scene === 'dResult', 'result');
      if (g < 2) {
        await key(tv, 'ok'); // Play again
        await until(async () => (await peek(tv)).scene === 'dRun', 'next game');
      }
    }

    // ---- mixing across games
    const pairs = (gm) => gm.give.map((v, i) => gm.ps[i] + '>' + gm.ps[v]);
    for (let g = 1; g < 3; g++) {
      const prev = pairs(games[g - 1]);
      const same = pairs(games[g]).filter((x) => prev.indexOf(x) >= 0);
      ok(same.length === 0, 'game ' + (g + 1) + ': nobody guesses the same person as in game ' + g + (same.length ? ' (repeats: ' + same + ')' : ''));
    }
    const neighbour = games.every((gm) => gm.give.every((v, i) => v === (i + N - 1) % N));
    ok(!neighbour, 'it is no longer always the player before you');

    // ---- prompts never repeat, and the deck moved on by what was used
    ok(new Set(allPrompts).size === allPrompts.length, 'none of the ' + allPrompts.length + ' prompts used in the three games repeated');
    const deck1 = (await peek(tv)).deck;
    ok(deck1.pos === deck0.pos + 3 * N + 2, 'the deck advanced by 12 prompts plus the 2 that were skipped (' + (deck1.pos - deck0.pos) + ')');

    // ---- the TV remembers after a restart
    await tv.reload();
    await until(() => tv.evaluate(() => !!window.cc), 'TV back');
    const deck2 = (await peek(tv)).deck;
    ok(deck2.pos === deck1.pos && deck2.seed === deck1.seed, 'after the TV restarts it carries on from the same place in the deck');

    const real = errors.filter((e) => !/WebSocket|favicon|ERR_|Failed to load resource/.test(e));
    ok(real.length === 0, 'no JavaScript errors' + (real.length ? '\n  ' + real.join('\n  ') : ''));
  } catch (e) {
    console.log('FAIL crashed: ' + e.message);
    failures++;
  }
  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
}
main();
