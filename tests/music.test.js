// The written music, checked like sheet music (no sound needed):  node tests/music.test.js
const path = require('path');
global.window = global;
global.CC = {};
require(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'web', 'music.js'));

let failures = 0;
function ok(cond, name) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) failures++; }
const T = CC.Music.tracks;
const names = Object.keys(T);
ok(names.join() === 'menu,draw,guess,reveal,vote,act,win', 'the seven tunes exist: ' + names.join(', '));

const mod7 = (d) => ((d % 7) + 7) % 7;
for (const n of names) {
  const d = T[n];
  console.log('--- ' + n);
  ok(d.chords.length === 8 && d.melody.length === 8, n + ': 8 bars of chords and melody');
  ok(d.bars.every((b) => b.total === 16), n + ': every melody bar adds up to exactly 16 steps');
  ok(d.bpm >= 80 && d.bpm <= 140, n + ': a sensible tempo (' + d.bpm + ' bpm)');

  // On the strong beats (1 and 3) the melody must sit on a note of the chord, so it never clashes.
  let clashes = [];
  d.bars.forEach((b, bi) => {
    const r = d.chords[bi];
    const tones = [mod7(r), mod7(r + 2), mod7(r + 4)];
    b.notes.forEach((note) => {
      if ((note.s === 0 || note.s === 8) && tones.indexOf(mod7(note.d)) < 0) clashes.push('bar ' + (bi + 1) + ' step ' + note.s + ' degree ' + note.d);
    });
  });
  ok(clashes.length === 0, n + ': melody notes on beats 1 and 3 belong to the chord' + (clashes.length ? ' (' + clashes + ')' : ''));

  // No note should leave the range that small TV speakers and kids' ears are happy with.
  const mids = [];
  d.bars.forEach((b) => b.notes.forEach((note) => mids.push(CC.Music._pitch(d, note.d))));
  ok(Math.min.apply(null, mids) >= 57 && Math.max.apply(null, mids) <= 92, n + ': melody stays between MIDI ' + Math.min.apply(null, mids) + ' and ' + Math.max.apply(null, mids));
  const basses = [];
  d.chords.forEach((r) => { basses.push(CC.Music._bassMidi(d, r), CC.Music._bassMidi(d, r + 4)); });
  ok(Math.min.apply(null, basses) >= 45 && Math.max.apply(null, basses) <= 60, n + ': bass notes stay between MIDI ' + Math.min.apply(null, basses) + ' and ' + Math.max.apply(null, basses) + ' (not too low for a TV speaker)');

  // melody that leaps too far between neighbouring notes sounds jumpy
  let big = 0;
  const flat = [];
  d.bars.forEach((b) => b.notes.forEach((note) => flat.push(note.d)));
  for (let i = 1; i < flat.length; i++) if (Math.abs(flat[i] - flat[i - 1]) > 5) big++;
  ok(big <= 3, n + ': the melody moves smoothly (' + big + ' big leaps)');

  ok(['kick', 'clap', 'hat', 'shk'].every((k) => d[k] === '' || d[k].length === 16), n + ': drum rows are 16 steps');
  ok(d.bass.every((b) => b[0] >= 0 && b[0] < 16 && b[2] >= 1) && d.comp.every((s) => s >= 0 && s < 16), n + ': bass and strum steps are inside the bar');
  const ends = d.bars[7].notes;
  ok(ends.length > 0, n + ': the last bar has notes, so the loop joins up');
}

// tunes should differ from each other
const sig = names.map((n) => T[n].melody.join('|'));
ok(new Set(sig).size === names.length, 'no two tunes share a melody');
ok(new Set(names.map((n) => T[n].root + ':' + T[n].bpm)).size === names.length, 'every tune has its own key and tempo');

// the API works with no audio device at all (like this test)
CC.Music.play('menu');
CC.Music.setLevel(0);
CC.Music.setLevel(2);
CC.Music.hurry(true);
CC.Music.fanfare();
CC.Music.stop();
const st = CC.Music.state();
ok(st.hasAudio === false && st.level === 2, 'without audio everything is a safe no-op');
ok(CC.Music.VOL.length === 4 && CC.Music.VOL[0] === 0 && CC.Music.VOL[1] < CC.Music.VOL[2] && CC.Music.VOL[2] < CC.Music.VOL[3], 'four volume levels, off to loud');

console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
