// Plays every tune into an offline audio buffer in a real browser and checks the sound itself.
//   node tests/music.render.js        (dev server running; writes WAV files to /tmp/music)
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs');

const BASE = 'http://127.0.0.1:' + (process.env.PORT || 8080);
const OUT = '/tmp/music';
fs.mkdirSync(OUT, { recursive: true });
let failures = 0;
function ok(cond, name) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) failures++; }

function wav(samples, sr) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return b;
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-background-networking', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '/info');
  await page.setContent('<html><body>music</body></html>');
  await page.addScriptTag({ url: BASE + '/music.js' });
  const names = await page.evaluate(() => Object.keys(CC.Music.tracks));
  const VOL = await page.evaluate(() => CC.Music.VOL);
  const SR = 22050;
  const rows = [];
  for (const n of names) {
    const r = await page.evaluate(async ({ n, SR }) => {
      const buf = await CC.Music.renderOffline(n, 8, SR);
      const d = buf.getChannelData(0);
      let peak = 0, sum = 0, mean = 0, clipped = 0, nan = 0;
      for (let i = 0; i < d.length; i++) { const v = d[i]; if (v !== v) nan++; const a = Math.abs(v); if (a > peak) peak = a; if (a >= 0.999) clipped++; sum += v * v; mean += v; }
      // loudness per half second, to see that the music is steady and not just a few loud notes
      const win = Math.floor(SR / 2);
      const parts = [];
      for (let i = 0; i + win <= d.length - SR; i += win) { let s = 0; for (let j = i; j < i + win; j++) s += d[j] * d[j]; parts.push(Math.sqrt(s / win)); }
      const quiet = parts.filter((x) => x < 0.004).length;
      return { len: d.length, peak, rms: Math.sqrt(sum / d.length), mean: mean / d.length, clipped, nan, quiet, windows: parts.length, pcm: Array.from(d) };
    }, { n, SR });
    const db = (x) => (20 * Math.log10(x)).toFixed(1);
    rows.push({ n, r });
    fs.writeFileSync(`${OUT}/${n}.wav`, wav(r.pcm, SR));
    console.log(`${n.padEnd(7)} ${(r.len / SR).toFixed(1)}s  peak ${db(r.peak)} dBFS  rms ${db(r.rms)} dBFS  silent windows ${r.quiet}/${r.windows}`);
    ok(r.nan === 0, n + ': no broken samples');
    ok(r.peak > 0.05, n + ': it is not silent');
    ok(r.clipped === 0, n + ': it never clips at full volume');
    ok(Math.abs(r.mean) < 0.01, n + ': no DC offset');
    ok(r.quiet <= Math.max(1, Math.floor(r.windows * 0.1)), n + ': steady, no long gaps');
  }
  // tunes should have similar loudness so switching does not jump (within 2.5 dB)
  const rms = rows.map((x) => 20 * Math.log10(x.r.rms));
  ok(Math.max(...rms) - Math.min(...rms) < 2.5, 'all tunes are about equally loud (spread ' + (Math.max(...rms) - Math.min(...rms)).toFixed(1) + ' dB)');
  // at medium volume the music should be a background level, well under speech
  const med = rows.map((x) => 20 * Math.log10(x.r.rms * VOL[2]));
  console.log('rms at medium volume: ' + med.map((x) => x.toFixed(1)).join(', ') + ' dBFS');
  ok(Math.max(...med) < -24 && Math.min(...med) > -34, 'medium volume is a comfortable background level');

  // live playback in a real (headless) browser: starts, switches, fades, hurries, goes quiet
  await page.evaluate(() => { CC.Music.setLevel(2); CC.Music.play('menu'); });
  await new Promise((r) => setTimeout(r, 1200));
  let st = await page.evaluate(() => CC.Music.state());
  ok(st.running && st.track === 'menu', 'live: the menu tune plays (' + JSON.stringify(st) + ')');
  await page.evaluate(() => CC.Music.play('guess'));
  await new Promise((r) => setTimeout(r, 600));
  st = await page.evaluate(() => CC.Music.state());
  ok(st.track === 'guess', 'live: it switches to another tune');
  await page.evaluate(() => CC.Music.hurry(true));
  st = await page.evaluate(() => CC.Music.state());
  ok(st.tempo > 1, 'live: hurry speeds it up');
  await page.evaluate(() => { CC.Music.hurry(false); CC.Music.fanfare(); });
  await new Promise((r) => setTimeout(r, 500));
  await page.evaluate(() => CC.Music.setLevel(0));
  st = await page.evaluate(() => CC.Music.state());
  ok(st.track === null && st.level === 0, 'live: level 0 stops the music');
  await page.evaluate(() => CC.Music.setLevel(2));
  st = await page.evaluate(() => CC.Music.state());
  ok(st.track === 'guess', 'live: turning it back on resumes the tune that was wanted');
  ok(errors.length === 0, 'no JavaScript errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})();
