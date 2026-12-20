// Background music for the TV, made from scratch with the Web Audio API (no audio files, nothing to download).
// Seven little tunes, one for each mood of the game. Each is a loop of 8 bars of 4/4 with a bass line,
// chord "strums", a melody and light drums, all built from simple notes in a key so it always sounds friendly.
//
//   CC.Music.play('menu')     start (or switch to) a tune; the old one fades out
//   CC.Music.setLevel(0..3)   0 off, 1 quiet, 2 medium, 3 loud
//   CC.Music.hurry(true)      speeds the tune up a little (used when the time is nearly up)
//   CC.Music.fanfare()        a short "ta-da!" on top of whatever is playing
//
// Written in plain ES5 so it runs on old Android WebViews. Safe to load where there is no audio at all.
(function () {
  var CC = (window.CC = window.CC || {});

  var MAJOR = [0, 2, 4, 5, 7, 9, 11];
  var MINOR = [0, 2, 3, 5, 7, 8, 10];

  // Melodies are written one string per bar: "degree:steps" pairs, 16 steps (sixteenth notes) to a bar,
  // 'r' is a rest. Degree 0 is the key note, 7 an octave above it, -2 two scale steps below it.
  // chords: the root of the triad (a scale degree) for each bar. bass: [step, 'r'oot | 'f'ifth, length in steps].
  // Drum rows are 16 characters: x = hit, o = soft hit, . = nothing.
  var DEFS = {
    // Friendly and bouncy: the menu and settings
    menu: {
      level: 0.67, bpm: 112, root: 60, scale: MAJOR, chords: [0, 4, 5, 3, 0, 4, 3, 4],
      melody: [
        '4:2 7:2 9:2 7:2 4:4 5:2 4:2', '8:2 6:2 4:2 6:2 8:4 6:2 4:2', '9:2 7:2 5:2 7:2 9:4 8:2 7:2', '7:2 5:2 3:2 5:2 7:4 5:2 7:2',
        '7:2 9:2 11:4 9:2 7:2 9:4', '8:2 9:2 8:2 6:2 8:4 6:4', '5:2 7:2 9:2 7:2 10:4 9:2 7:2', '8:4 6:2 4:2 4:6 6:2'
      ],
      bass: [[0, 'r', 3], [4, 'f', 3], [8, 'r', 3], [12, 'f', 3]], comp: [2, 6, 10, 14],
      kick: 'x.......x.......', clap: '....x.......x...', hat: '..x...x...x...x.', shk: '',
      lead: 'pluck', leadVel: 0.5
    },
    // Calm, curious, ticking: drawing
    draw: {
      level: 1.0, bpm: 96, root: 65, scale: MAJOR, chords: [0, 4, 5, 3, 0, 4, 3, 0],
      melody: [
        '2:2 4:2 2:2 r:2 0:3 r:1 2:2 4:2', '4:2 6:2 8:2 r:2 6:3 r:1 4:4', '2:2 0:2 -2:2 r:2 0:3 r:1 2:2 0:2', '5:2 3:2 5:2 r:2 7:3 r:1 5:2 3:2',
        '4:2 2:2 0:2 r:2 2:3 r:1 4:2 2:2', '6:2 4:2 6:2 r:2 8:3 r:1 6:2 4:2', '7:2 5:2 3:2 r:2 5:3 r:1 7:2 5:2', '4:4 2:2 0:2 2:4 r:2 4:2'
      ],
      bass: [[0, 'r', 2], [8, 'f', 2]], comp: [4, 12], tick: [0, 4, 8, 12],
      kick: '', clap: '', hat: '', shk: '',
      lead: 'pluck', leadVel: 0.42
    },
    // A little brighter and quicker, for guessing
    guess: {
      level: 1.08, bpm: 104, root: 67, scale: MAJOR, chords: [0, 3, 0, 4, 0, 3, 4, 0],
      melody: [
        '0:3 2:1 4:2 2:2 0:4 r:4', '3:3 5:1 7:2 5:2 3:4 r:4', '4:3 2:1 0:2 2:2 4:4 r:4', '4:3 6:1 8:2 6:2 4:4 r:4',
        '2:2 4:2 7:2 4:2 2:4 r:4', '5:2 7:2 9:2 7:2 5:4 r:4', '6:2 8:2 6:2 4:2 6:4 r:4', '7:4 4:4 0:8'
      ],
      bass: [[0, 'r', 2], [8, 'f', 2]], comp: [4, 12], tick: [0, 4, 8, 12],
      kick: '', clap: '', hat: '', shk: 'o.o.o.o.o.o.o.o.',
      lead: 'pluck', leadVel: 0.42
    },
    // Sneaky and playful: the reveal
    reveal: {
      level: 0.84, bpm: 92, root: 57, scale: MINOR, chords: [0, 5, 2, 6, 0, 5, 6, 0],
      melody: [
        '7:2 r:2 9:2 r:2 11:2 r:2 9:2 7:2', '7:2 r:2 9:2 r:2 7:2 r:2 5:4', '9:2 r:2 11:2 r:2 9:2 r:2 11:2 9:2', '8:2 r:2 10:2 r:2 8:2 r:2 6:4',
        '7:2 9:2 11:2 9:2 7:4 r:4', '9:2 7:2 5:2 7:2 9:4 r:4', '10:2 8:2 6:2 8:2 10:4 r:4', '11:4 9:2 7:2 7:8'
      ],
      bass: [[0, 'r', 2], [6, 'f', 2], [8, 'r', 2], [14, 'f', 2]], comp: [4, 12],
      kick: 'o.......o.......', clap: '', hat: '..o...o...o...o.', shk: '',
      lead: 'pluck', leadVel: 0.5
    },
    // Gently tense: the vote
    vote: {
      level: 0.38, bpm: 108, root: 62, scale: MINOR, chords: [0, 5, 3, 4, 0, 5, 4, 0], pad: true,
      melody: [
        '4:4 2:4 0:4 2:4', '5:4 7:4 9:4 7:4', '3:4 5:4 7:4 5:4', '4:4 6:4 8:4 6:4',
        '7:2 r:2 7:2 r:2 9:2 r:2 9:2 r:2', '9:2 r:2 9:2 r:2 7:2 r:2 7:2 r:2', '8:2 r:2 8:2 r:2 6:2 r:2 6:2 r:2', '7:4 5:4 4:4 r:4'
      ],
      bass: [[0, 'r', 8], [8, 'f', 8]], comp: [], tick: [0, 4, 8, 12],
      kick: 'o.o.....o.o.....', clap: '', hat: '', shk: '',
      lead: 'pluck', leadVel: 0.4
    },
    // Lively and quick: Act It Out
    act: {
      level: 0.55, bpm: 132, root: 62, scale: MAJOR, chords: [0, 3, 4, 0, 5, 3, 4, 4],
      melody: [
        '7:3 r:1 7:2 4:2 7:3 r:1 9:2 7:2', '7:3 r:1 5:2 3:2 5:3 r:1 7:2 5:2', '8:3 r:1 6:2 4:2 6:3 r:1 8:2 6:2', '9:3 r:1 7:2 4:2 7:3 r:1 9:2 11:2',
        '9:3 r:1 7:2 5:2 7:3 r:1 9:2 7:2', '7:3 r:1 5:2 3:2 5:3 r:1 7:2 5:2', '8:3 r:1 6:2 4:2 6:3 r:1 8:2 6:2', '8:2 r:2 8:2 r:2 8:2 6:2 4:4'
      ],
      bass: [[0, 'r', 2], [2, 'r', 2], [4, 'f', 2], [6, 'r', 2], [8, 'r', 2], [10, 'r', 2], [12, 'f', 2], [14, 'r', 2]], comp: [2, 6, 10, 14],
      kick: 'x...x...x..xx...', clap: '....x.......x...', hat: '..x...x...x...x.', shk: 'ooooooooooooooo.',
      lead: 'pluck', leadVel: 0.5
    },
    // Party time: the winner
    win: {
      level: 0.68, bpm: 120, root: 60, scale: MAJOR, chords: [0, 3, 4, 0, 0, 3, 4, 0],
      melody: [
        '7:2 9:2 11:2 9:2 7:2 9:2 11:4', '10:2 9:2 7:2 9:2 10:4 9:2 7:2', '11:2 9:2 8:2 9:2 11:4 8:2 6:2', '7:2 9:2 11:4 9:2 7:2 4:4',
        '11:2 11:2 9:2 7:2 9:4 r:4', '10:2 10:2 9:2 7:2 7:4 r:4', '11:2 11:2 9:2 8:2 8:4 r:4', '7:2 9:2 11:2 9:2 7:8'
      ],
      bass: [[0, 'r', 3], [4, 'f', 3], [8, 'r', 3], [12, 'f', 3]], comp: [2, 6, 10, 14],
      kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', shk: '',
      lead: 'both', leadVel: 0.5
    }
  };

  // ---- turn the written music into something easy to play
  function pitch(def, deg) {
    var o = Math.floor(deg / 7);
    return def.root + 12 * o + def.scale[deg - o * 7];
  }
  function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  // Bass notes live in one octave (about 116 to 220 Hz): low enough to be a bass, high enough for a small TV speaker.
  function bassMidi(def, deg) {
    var m = pitch(def, deg);
    while (m >= 58) m -= 12;
    while (m < 46) m += 12;
    return m;
  }
  function parseBar(str) {
    var notes = [];
    var s = 0;
    str.split(/\s+/).forEach(function (tok) {
      var p = tok.split(':');
      var n = parseInt(p[1], 10);
      if (p[0] !== 'r') notes.push({ s: s, d: parseInt(p[0], 10), n: n });
      s += n;
    });
    return { notes: notes, total: s };
  }
  Object.keys(DEFS).forEach(function (k) {
    var d = DEFS[k];
    d.name = k;
    d.bars = d.melody.map(parseBar);
    d.stepDur = 60 / d.bpm / 4;
    d.steps = d.chords.length * 16;
  });

  // ---- the instruments
  function noiseBuf(c) {
    if (!c.__noise) {
      var len = Math.floor(c.sampleRate * 1);
      var b = c.createBuffer(1, len, c.sampleRate);
      var data = b.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      c.__noise = b;
    }
    return c.__noise;
  }
  // One oscillator through an optional low-pass filter and a volume envelope into out.
  function tone(c, out, type, f, t, peak, atk, end, lp) {
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + end);
    if (lp) {
      var fl = c.createBiquadFilter();
      fl.type = 'lowpass';
      fl.frequency.value = lp;
      o.connect(fl);
      fl.connect(g);
    } else {
      o.connect(g);
    }
    g.connect(out);
    o.start(t);
    o.stop(t + end + 0.05);
  }
  function pluck(c, out, f, t, dur, v) { // soft wooden "marimba"
    var d = Math.min(Math.max(dur, 0.2), 1.1);
    tone(c, out, 'triangle', f, t, v * 0.55, 0.004, d);
    tone(c, out, 'sine', f, t, v * 0.45, 0.004, d);
    tone(c, out, 'sine', f * 4, t, v * 0.12, 0.002, Math.min(d, 0.16));
  }
  function bell(c, out, f, t, dur, v) { // little glockenspiel
    var d = Math.min(Math.max(dur, 0.4), 1.4);
    tone(c, out, 'sine', f, t, v * 0.5, 0.003, d);
    tone(c, out, 'sine', f * 2.76, t, v * 0.18, 0.003, d * 0.45);
    tone(c, out, 'sine', f * 5.4, t, v * 0.06, 0.003, d * 0.2);
  }
  function bass(c, out, f, t, dur, v) {
    var d = Math.max(dur, 0.12);
    tone(c, out, 'triangle', f, t, v, 0.008, d, 700);
    tone(c, out, 'sine', f, t, v * 0.6, 0.008, d);
  }
  function strum(c, out, freqs, t, v) { // short soft chord, like a ukulele
    for (var i = 0; i < freqs.length; i++) tone(c, out, 'triangle', freqs[i], t + i * 0.012, v, 0.004, 0.2, 2400);
  }
  function pad(c, out, freqs, t, dur, v) {
    for (var i = 0; i < freqs.length; i++) {
      var o = c.createOscillator();
      var g = c.createGain();
      var fl = c.createBiquadFilter();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freqs[i], t);
      o.detune.value = (i - 1) * 4;
      fl.type = 'lowpass';
      fl.frequency.value = 900;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + Math.min(0.5, dur * 0.3));
      g.gain.linearRampToValueAtTime(v * 0.7, t + dur * 0.8);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      o.connect(fl);
      fl.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }
  function tick(c, out, t, v) { tone(c, out, 'sine', 1900, t, v, 0.001, 0.045); }
  function kick(c, out, t, v) {
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(58, t + 0.1);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + 0.3);
  }
  function hiss(c, out, t, v, type, freq, q, dur) { // clap, hat, shaker: filtered noise
    var s = c.createBufferSource();
    var fl = c.createBiquadFilter();
    var g = c.createGain();
    s.buffer = noiseBuf(c);
    fl.type = type;
    fl.frequency.value = freq;
    fl.Q.value = q;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(fl);
    fl.connect(g);
    g.connect(out);
    s.start(t, 0.1);
    s.stop(t + dur + 0.02);
  }

  // ---- play one sixteenth-note step of a tune
  function chordTones(def, r) { return [r, r + 2, r + 4]; }
  function scheduleStep(def, step, t, c, out) {
    var bar = Math.floor(step / 16) % def.chords.length;
    var s = step % 16;
    var r = def.chords[bar];
    var sd = def.stepDur;
    var hit = function (row) { return row && row.charAt(s); };

    var v = hit(def.kick);
    if (v === 'x' || v === 'o') kick(c, out, t, v === 'x' ? 0.55 : 0.3);
    v = hit(def.clap);
    if (v === 'x' || v === 'o') hiss(c, out, t, v === 'x' ? 0.22 : 0.1, 'bandpass', 1600, 0.9, 0.13);
    v = hit(def.hat);
    if (v === 'x' || v === 'o') hiss(c, out, t, v === 'x' ? 0.07 : 0.035, 'highpass', 8000, 0.7, 0.05);
    v = hit(def.shk);
    if (v === 'x' || v === 'o') hiss(c, out, t, v === 'x' ? 0.05 : 0.03, 'bandpass', 5500, 0.8, 0.06);

    if (def.tick && def.tick.indexOf(s) >= 0) tick(c, out, t, s === 0 ? 0.07 : 0.045);

    for (var i = 0; i < def.bass.length; i++) {
      var b = def.bass[i];
      if (b[0] !== s) continue;
      bass(c, out, hz(bassMidi(def, b[1] === 'f' ? r + 4 : r)), t, b[2] * sd * 0.95, 0.5);
    }
    if (def.comp.indexOf(s) >= 0) {
      var fr = chordTones(def, r).map(function (d) { return hz(pitch(def, d)); });
      strum(c, out, fr, t, 0.07);
    }
    if (def.pad && s === 0) {
      var pf = chordTones(def, r).map(function (d) { return hz(pitch(def, d - 7)); });
      pad(c, out, pf, t, 16 * sd, 0.09);
    }
    var notes = def.bars[bar].notes;
    for (var j = 0; j < notes.length; j++) {
      var n = notes[j];
      if (n.s !== s) continue;
      var f = hz(pitch(def, n.d));
      var len = n.n * sd;
      if (def.lead !== 'bell') pluck(c, out, f, t, len * 1.1, def.leadVel);
      if (def.lead === 'bell' || def.lead === 'both') bell(c, out, f * (def.lead === 'both' ? 2 : 1), t, len * 1.6, def.leadVel * (def.lead === 'both' ? 0.35 : 1));
    }
  }

  // ---- the player
  var VOL = [0, 0.3, 0.55, 0.9];   // master volume for off, quiet, medium, loud
  var ctx = null;
  var chain = null;
  var level = 2;
  var wanted = null;
  var cur = null;
  var timer = null;
  var tempo = 1;

  function makeChain(c, gain) {
    var comp = c.createDynamicsCompressor();
    var master = c.createGain();
    comp.threshold.value = -22;
    comp.knee.value = 14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    master.gain.value = gain;
    comp.connect(master);
    master.connect(c.destination);
    return { input: comp, master: master };
  }
  function ensure() {
    if (ctx) return ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      chain = makeChain(ctx, VOL[level]);
    } catch (e) { ctx = null; return null; }
    return ctx;
  }
  function wake() {
    if (ctx && ctx.state === 'suspended' && level > 0) { try { ctx.resume(); } catch (e) { /* ignore */ } }
  }
  function pump() {
    if (!cur || !ctx || ctx.state !== 'running') return;
    var horizon = ctx.currentTime + 0.35;
    var guard = 0;
    while (cur.next < horizon && guard++ < 80) {
      scheduleStep(cur.def, cur.step, cur.next, ctx, cur.bus);
      cur.next += cur.def.stepDur / tempo;
      cur.step = (cur.step + 1) % cur.def.steps;
    }
  }
  function startTrack(name) {
    var c = ensure();
    if (!c) return;
    wake();
    var bus = c.createGain();
    bus.gain.setValueAtTime(0.0001, c.currentTime);
    bus.gain.linearRampToValueAtTime(DEFS[name].level || 1, c.currentTime + 0.6);
    bus.connect(chain.input);
    cur = { name: name, def: DEFS[name], bus: bus, step: 0, next: c.currentTime + 0.1 };
    if (!timer) timer = setInterval(pump, 40);
    pump();
  }
  function stopTrack(tr, fade) {
    if (!tr || !ctx) return;
    try {
      var t = ctx.currentTime;
      tr.bus.gain.cancelScheduledValues(t);
      tr.bus.gain.setValueAtTime(Math.max(tr.bus.gain.value, 0.0001), t);
      tr.bus.gain.linearRampToValueAtTime(0.0001, t + fade);
    } catch (e) { /* ignore */ }
    setTimeout(function () { try { tr.bus.disconnect(); } catch (e) { /* ignore */ } }, fade * 1000 + 600);
  }

  // the "ta-da!": a quick run up the chord, then the chord itself with a bell and a sparkle
  function fanfareInto(c, out, t) {
    var run = [72, 76, 79, 84];
    for (var i = 0; i < run.length; i++) {
      pluck(c, out, hz(run[i]), t + i * 0.11, 0.5, 0.45);
      bell(c, out, hz(run[i]), t + i * 0.11, 0.8, 0.35);
    }
    var tt = t + 0.5;
    [72, 76, 79].forEach(function (m) { tone(c, out, 'triangle', hz(m), tt, 0.16, 0.01, 1.4, 2600); tone(c, out, 'triangle', hz(m - 12), tt, 0.12, 0.01, 1.4, 1800); });
    bell(c, out, hz(84), tt, 1.6, 0.35);
    hiss(c, out, tt, 0.09, 'highpass', 6500, 0.6, 1.1);
  }

  var Music = {
    tracks: DEFS,
    play: function (name) {
      if (!DEFS[name]) return;
      wanted = name;
      if (level === 0) return;
      if (cur && cur.name === name) return;
      if (cur) stopTrack(cur, 0.5);
      cur = null;
      startTrack(name);
    },
    stop: function () {
      wanted = null;
      if (cur) stopTrack(cur, 0.5);
      cur = null;
    },
    setLevel: function (l) {
      l = Math.max(0, Math.min(3, l | 0));
      level = l;
      if (chain && ctx) { try { chain.master.gain.setTargetAtTime(VOL[l], ctx.currentTime, 0.05); } catch (e) { chain.master.gain.value = VOL[l]; } }
      if (l === 0) { if (cur) stopTrack(cur, 0.3); cur = null; }
      else if (!cur && wanted) startTrack(wanted);
    },
    hurry: function (on) { tempo = on ? 1.2 : 1; },
    fanfare: function () {
      if (level === 0) return;
      var c = ensure();
      if (!c) return;
      wake();
      var out = c.createGain();
      out.gain.value = 1;
      out.connect(chain.input);
      fanfareInto(c, out, c.currentTime + 0.05);
      setTimeout(function () { try { out.disconnect(); } catch (e) { /* ignore */ } }, 3000);
    },
    state: function () {
      return { track: cur ? cur.name : null, wanted: wanted, level: level, running: !!(ctx && ctx.state === 'running'), tempo: tempo, hasAudio: !!ctx };
    },
    // The AudioContext the music uses, so sound effects can share it (browsers limit how many may exist)
    context: function () { return ensure(); },
    // Plays a few bars into an offline buffer at full volume (used by the tests and the preview page)
    renderOffline: function (name, bars, sampleRate, speed) {
      var def = DEFS[name];
      var OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var sr = sampleRate || 22050;
      var sp = speed || 1; // 1.2 is the "hurry up" tempo
      var steps = (bars || def.chords.length) * 16;
      var secs = steps * def.stepDur / sp + 2;
      var c = new OC(1, Math.ceil(secs * sr), sr);
      var ch = makeChain(c, 1);
      var bus = c.createGain();
      bus.gain.value = def.level || 1; // each tune is balanced to the same loudness
      bus.connect(ch.input);
      for (var i = 0; i < steps; i++) scheduleStep(def, i % def.steps, 0.05 + i * def.stepDur / sp, c, bus);
      return c.startRendering();
    },
    renderFanfare: function (sampleRate) {
      var OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var sr = sampleRate || 22050;
      var c = new OC(1, Math.ceil(4 * sr), sr);
      var ch = makeChain(c, 1);
      var out = c.createGain();
      out.connect(ch.input);
      fanfareInto(c, out, 0.05);
      return c.startRendering();
    },
    // for the tests: the notes of a bar as MIDI numbers
    _pitch: pitch,
    _bassMidi: bassMidi,
    _parseBar: parseBar,
    VOL: VOL
  };
  CC.Music = Music;

  // Browsers only let sound start after a key press or tap; the TV app allows it straight away.
  ['keydown', 'pointerdown', 'touchstart', 'click'].forEach(function (ev) {
    try { window.addEventListener(ev, wake, true); } catch (e) { /* ignore */ }
  });
  try {
    document.addEventListener('visibilitychange', function () {
      if (!ctx) return;
      if (document.hidden) { try { ctx.suspend(); } catch (e) { /* ignore */ } }
      else wake();
    });
  } catch (e) { /* no document in the tests */ }
})();
