// Couch Chaos - TV side. This page IS the game host: it keeps the players, runs the games
// and tells every phone what to show. The little server on the TV only passes messages along.
(function () {
  'use strict';
  var CC = window.CC;
  var MAXP = 8;
  var MINP = 2;
  var $app = document.getElementById('app');
  var $overlay = document.getElementById('overlay');
  var $toast = document.getElementById('toast');
  var $conn = document.getElementById('conn');
  var $fx = document.getElementById('fx');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function now() { return Date.now(); }
  function byId(id) { return document.getElementById(id); }
  function setText(id, t) { var e = byId(id); if (e && e.textContent !== String(t)) e.textContent = t; }
  function copy(o) { var c = {}; for (var k in o) c[k] = o[k]; return c; }

  var toastT = null;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.className = 'show';
    clearTimeout(toastT);
    toastT = setTimeout(function () { $toast.className = ''; }, 2800);
    if (typeof screens !== 'undefined' && screenCount()) for (var pid in screens) if (screens.hasOwnProperty(pid)) send(pid, { t: 'toast', m: msg }); // other TVs in the room see it too
  }

  // ------------------------------------------------------------------ sound
  var actx = null;
  function beep(freq, dur, vol) {
    try {
      if (!actx) {
        // share the music's audio context where there is one (browsers allow only a few)
        actx = (CC.Music && CC.Music.context && CC.Music.context()) || null;
        if (!actx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          actx = new AC();
        }
      }
      if (actx.state === 'suspended') actx.resume();
      var o = actx.createOscillator();
      var g = actx.createGain();
      o.type = 'square';
      o.frequency.value = freq;
      g.gain.value = vol || 0.04;
      o.connect(g);
      g.connect(actx.destination);
      o.start();
      o.stop(actx.currentTime + (dur || 0.12));
    } catch (e) { /* sound is a bonus */ }
  }
  function chime(good) {
    var notes = good ? [523, 659, 784, 1047] : [330, 262];
    notes.forEach(function (f, i) { setTimeout(function () { beep(f, 0.16, 0.05); }, i * 130); });
  }

  function confetti() {
    var h = '';
    for (var i = 0; i < 70; i++) {
      h += '<i style="left:' + (Math.random() * 100) + '%;background:' + CC.COLORS[i % CC.COLORS.length] +
        ';animation-duration:' + (2 + Math.random() * 2.6) + 's;animation-delay:' + (Math.random() * 0.9) + 's"></i>';
    }
    $fx.innerHTML = h;
    setTimeout(function () { $fx.innerHTML = ''; }, 6000);
  }

  // ------------------------------------------------------------------ connection to the TV's own server
  var ws = null;
  var wsReady = false;
  var retryT = null;
  var info = null;

  function connect() {
    try {
      ws = new WebSocket('ws://' + location.host + '/ws?role=host');
    } catch (e) { retry(); return; }
    ws.onopen = function () { wsReady = true; $conn.className = ''; };
    ws.onmessage = function (ev) { onServer('local', String(ev.data)); };
    ws.onclose = function () {
      wsReady = false;
      $conn.className = 'show';
      for (var i = 0; i < players.length; i++) if (via[players[i].pid] !== 'relay') players[i].conn = false;
      retry();
    };
    ws.onerror = function () { };
  }
  function retry() { clearTimeout(retryT); retryT = setTimeout(connect, 1000); }
  // Phones come in two ways: over the home Wi-Fi ('local') or through the online relay ('relay').
  // via[pid] remembers which, so a message goes the right way. A phone not heard from yet gets it both ways.
  var via = {};
  function send(pid, obj) {
    var line = pid + '|' + JSON.stringify(obj);
    var route = via[pid];
    if (route !== 'relay' && ws && wsReady) {
      try { ws.send(line); } catch (e) { /* ignore */ }
    }
    if (route !== 'local' && online.ws && online.ready) {
      try { online.ws.send(line); } catch (e) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ online room (through the relay on the internet)
  var RELAY = '';
  try {
    RELAY = String(window.CC_RELAY || '');
    var relayArg = (location.search.match(/[?&]relay=([A-Za-z0-9.:-]+)/) || [])[1]; // for testing against a relay on this computer
    if (relayArg) RELAY = relayArg;
  } catch (e) { /* keep the default */ }
  var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O, they look like 1 and 0
  var KEY_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  var online = { on: false, code: '', key: '', ws: null, ready: false, state: 'off', retryT: null, pingT: null, tries: 0 };
  function randomText(n, chars) {
    var out = '';
    var buf = null;
    try { buf = new Uint32Array(n); (window.crypto || window.msCrypto).getRandomValues(buf); } catch (e) { buf = null; }
    for (var i = 0; i < n; i++) out += chars.charAt((buf ? buf[i] : Math.floor(Math.random() * 4294967296)) % chars.length);
    return out;
  }
  function relayLocal() { return /^(127\.|localhost)/.test(RELAY); }
  function onlineUrl() { return RELAY && online.ready ? (relayLocal() ? 'http://' : 'https://') + RELAY + '/?room=' + online.code : null; }
  function menuRefresh() { if (scene && scene.name === 'menu') render(); }

  function onlineStart() {
    if (!RELAY || online.on) return;
    online.on = true;
    online.code = randomText(5, CODE_CHARS);
    online.key = randomText(32, KEY_CHARS);
    online.state = 'connecting';
    online.tries = 0;
    onlineConnect();
    menuRefresh();
  }
  function onlineStop() {
    online.on = false;
    clearTimeout(online.retryT);
    clearInterval(online.pingT);
    var w = online.ws;
    online.ws = null;
    online.ready = false;
    online.state = 'off';
    if (w) { w.onclose = null; try { w.close(); } catch (e) { /* ignore */ } }
    relayPlayersAway();
    menuRefresh();
  }
  function onlineConnect() {
    if (!online.on) return;
    var w;
    try {
      w = new WebSocket((relayLocal() ? 'ws://' : 'wss://') + RELAY + '/ws?role=host&room=' + online.code + '&key=' + online.key);
    } catch (e) { onlineRetry(); return; }
    online.ws = w;
    w.onmessage = function (ev) { if (w === online.ws) onRelayLine(String(ev.data)); };
    w.onclose = function () {
      if (w !== online.ws) return;
      online.ws = null;
      online.ready = false;
      clearInterval(online.pingT);
      if (online.on) online.state = 'retry';
      relayPlayersAway();
      menuRefresh();
      onlineRetry();
    };
    w.onerror = function () { };
  }
  function onlineRetry() {
    if (!online.on) return;
    clearTimeout(online.retryT);
    online.tries++;
    online.retryT = setTimeout(onlineConnect, Math.min(8000, 1000 * online.tries));
  }
  function onRelayLine(data) {
    if (data === '#room:ok') {
      online.ready = true;
      online.state = 'up';
      online.tries = 0;
      clearInterval(online.pingT);
      online.pingT = setInterval(function () { try { if (online.ws) online.ws.send('#ping'); } catch (e) { /* ignore */ } }, 25000);
      menuRefresh();
      return;
    }
    if (data === '#room:taken') { online.code = randomText(5, CODE_CHARS); return; } // somebody else has this code: the retry uses a new one
    if (data.charAt(0) === '#') return; // #pong and other relay lines
    onServer('relay', data);
  }
  // phones that came in through the relay are not reachable while the relay is away
  function relayPlayersAway() {
    screens = {}; // other TVs come back by themselves when the relay replays who is connected
    var changed = false;
    for (var i = 0; i < players.length; i++) {
      if (via[players[i].pid] === 'relay' && players[i].conn) { players[i].conn = false; players[i].leftAt = now(); changed = true; }
    }
    if (changed) presenceChanged();
  }
  function toggleOnline() { if (online.on) onlineStop(); else onlineStart(); }
  function onlineLabel() {
    if (online.state === 'up') return '🌐 Online · ' + online.code;
    if (online.state === 'off') return '🌐 Play online';
    return '🌐 Connecting…';
  }

  function pollInfo() {
    try {
      fetch('/info').then(function (r) { return r.json(); }).then(function (j) {
        if (!info || info.ip !== j.ip || info.port !== j.port) {
          info = j;
          if (scene.name === 'menu') render();
        }
      }).catch(function () { });
    } catch (e) { /* old webview */ }
  }
  function joinUrl() { return info && info.ip ? 'http://' + info.ip + ':' + info.port + '/' : null; }

  // ------------------------------------------------------------------ players
  var players = []; // { pid, name, av, lvl, color, conn, view, dl, spectator, leftAt }
  var D = null; // Telephone Doodle game in progress

  function byPid(pid) {
    for (var i = 0; i < players.length; i++) if (players[i].pid === pid) return players[i];
    return null;
  }
  function inGame() { return D !== null; }
  function activePlayers() {
    return players.filter(function (p) { return p.conn && !p.spectator; });
  }
  // The same person can come back as a brand new player (a phone that lost its saved id). When someone
  // greyed-out has the same name as someone connected, the greyed-out one is just the old copy.
  function oldCopy(p) {
    if (p.conn) return false;
    var nm = String(p.name).toLowerCase();
    for (var i = 0; i < players.length; i++) if (players[i] !== p && players[i].conn && String(players[i].name).toLowerCase() === nm) return true;
    return false;
  }
  function freeColor() {
    for (var i = 0; i < CC.COLORS.length; i++) {
      var used = false;
      for (var j = 0; j < players.length; j++) if (players[j].color === CC.COLORS[i]) used = true;
      if (!used) return CC.COLORS[i];
    }
    return CC.COLORS[players.length % CC.COLORS.length];
  }
  function pickAvatar(p, want) {
    function taken(a) {
      for (var i = 0; i < players.length; i++) if (players[i] !== p && players[i].av === a) return true;
      return false;
    }
    if (want && CC.AVATARS.indexOf(want) >= 0 && !taken(want)) return want;
    if (p.av && !taken(p.av)) return p.av;
    for (var i = 0; i < CC.AVATARS.length; i++) if (!taken(CC.AVATARS[i])) return CC.AVATARS[i];
    return CC.AVATARS[0];
  }
  function cleanName(n) { return String(n == null ? '' : n).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12); }

  function menuView() { return { t: 'wait', e: '🛋️', msg: "You're in!", sub: 'Pick a game on the TV' }; }

  function sendView(p, view, secs) {
    p.view = view;
    p.dl = secs ? now() + secs * 1000 : 0;
    if (!p.conn) return;
    var v = view;
    if (secs) { v = copy(view); v.left = secs; }
    send(p.pid, v);
  }
  function resend(p) {
    var v = p.view || menuView();
    if (p.dl) { v = copy(v); v.left = Math.max(0, Math.round((p.dl - now()) / 1000)); }
    send(p.pid, v);
  }
  function sendAll(fn) { players.forEach(function (p) { fn(p); }); }

  function onHello(pid, m) {
    var p = byPid(pid);
    var lvl = CC.LEVELS[m.lvl] ? m.lvl : 'k';
    if (!p) {
      if (players.length >= MAXP) {
        var gone = null;
        for (var i = 0; i < players.length; i++) if (!players[i].conn) gone = players[i];
        if (gone && !inGame()) players.splice(players.indexOf(gone), 1);
        else { send(pid, { t: 'full' }); return; }
      }
      p = { pid: pid, name: '', av: '', lvl: lvl, color: freeColor(), conn: true, view: null, dl: 0, spectator: inGame(), leftAt: 0 };
      players.push(p);
      if (p.spectator) p.view = { t: 'wait', e: '👀', msg: 'Game in progress', sub: "You'll be in the next one!" };
    }
    p.conn = true;
    p.lvl = lvl;
    p.name = cleanName(m.name) || ('Player ' + (players.indexOf(p) + 1));
    p.av = pickAvatar(p, m.av);
    send(p.pid, { t: 'me', av: p.av, name: p.name });
    resend(p);
    presenceChanged();
  }

  function presenceChanged() {
    if (scene.name === 'menu') render();
    var sc = scenes[scene.name];
    if (sc && sc.status) sc.status();
    if (D && D.phase === 'run') doodleCheckDone();
    if (D && D.phase === 'vote') doodleCheckVotes();
  }

  function onServer(src, data) {
    var a = data.indexOf('|');
    var b = data.indexOf('|', a + 1);
    if (a < 0 || b < 0) return;
    var type = data.slice(0, a);
    var pid = data.slice(a + 1, b);
    var payload = data.slice(b + 1);
    if (isScreenPid(pid)) { via[pid] = src; onScreenLine(src, type, pid, payload); return; } // another TV, not a player
    var p = byPid(pid);
    if (type === 'J' || type === 'M') via[pid] = src;
    if (type === 'J') {
      if (p) { p.conn = true; presenceChanged(); }
    } else if (type === 'L') {
      if (p) { p.conn = false; p.leftAt = now(); presenceChanged(); }
    } else if (type === 'M') {
      var m;
      try { m = JSON.parse(payload); } catch (e) { return; }
      if (!m || typeof m !== 'object') return;
      onMessage(pid, m);
    }
  }

  function onMessage(pid, m) {
    if (m.t === 'hello') { onHello(pid, m); return; }
    var p = byPid(pid);
    if (!p) { send(pid, { t: 'rejoin' }); return; }
    if (!p.conn) { p.conn = true; presenceChanged(); }
    switch (m.t) {
      case 'submit': onSubmit(p, m); break;
      case 'skip': onSkip(p, m); break;
      case 'next': onNextRequest(p, m); break;
      case 'vote': onVote(p, m); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ app updates
  // Only inside the Android app, which offers window.CCApp. In a normal browser there is nothing to update.
  var APP = (typeof window.CCApp !== 'undefined' && window.CCApp) ? window.CCApp : null;
  var U = null;      // what the app last said about updates
  var uRaw = '';
  function pollUpdate() {
    if (!APP) return;
    var raw;
    try { raw = String(APP.state()); } catch (e) { return; }
    if (raw === uRaw) return;
    uRaw = raw;
    try { U = JSON.parse(raw); } catch (e) { return; }
    if (scene.name === 'update' || scene.name === 'menu') render();
  }
  function appVersion() { return (U && U.cur) ? U.cur : CC.VERSION; }
  function updateWaiting() {
    return !!U && (U.s === 'available' || U.s === 'downloading' || U.s === 'ready' || (U.s === 'failed' && !!U.v));
  }
  function appDo(name) {
    if (!APP) return;
    try { APP[name](); } catch (e) { /* the app will say what went wrong in its state */ }
    pollUpdate();
  }
  function openUpdate() {
    go('update', { f: 0 });
    if (!U || U.s === 'idle' || U.s === 'uptodate' || (U.s === 'failed' && !U.v)) appDo('check');
  }

  // ------------------------------------------------------------------ scenes and navigation
  var scene = { name: 'menu', data: {} };
  var scenes = {};
  var menuFocus = 0;
  var overlayOpen = false;
  var cancelReplay = null;

  // which tune goes with which screen
  function tuneFor(name) {
    if (name === 'dRun') return D && D.kind === 'draw' ? 'draw' : 'guess';
    if (name === 'dReveal') return 'reveal';
    if (name === 'dVote') return 'vote';
    if (name === 'dResult') return 'win';
    if (name === 'screen') return scr.snap ? scr.snap.tn : 'menu';
    return 'menu';
  }
  function go(name, data) {
    if (cancelReplay) { cancelReplay(); cancelReplay = null; }
    scene = { name: name, data: data || {} };
    CC.Music.hurry(false);
    CC.Music.play(tuneFor(name));
    if (name !== 'menu') seenChips = {};
    render();
    enterAnim();
  }
  var enterT = null;
  var seenChips = {}; // players already on the menu, so only a new one pops in
  function enterAnim() {
    $app.className = 'enter';
    clearTimeout(enterT);
    enterT = setTimeout(function () { $app.className = ''; }, 1000);
  }
  function render() {
    if (cancelReplay) { cancelReplay(); cancelReplay = null; }
    scenes[scene.name].render();
  }

  var GAMES = [
    {
      id: 'doodle', emoji: '✏️📞', title: 'Telephone Doodle',
      desc: 'Draw a secret idea. Your neighbour has to guess it. Watch it go wonderfully wrong!',
      how: [['✏️', 'Everyone gets a silly idea and draws it'], ['👉', 'Pass it on! The next person guesses what they see'], ['😂', 'Watch the TV to see what they thought it was'], ['🗳️', 'Vote for the funniest one']],
      rows: [{ key: 'speed', label: 'Drawing time', opts: ['Relaxed', 'Normal', 'Speedy'] }]
    }
  ];
  var cfg = { doodle: { speed: 1 }, music: 2 };
  try {
    var saved = JSON.parse(localStorage.getItem('cc_cfg') || 'null');
    if (saved && saved.doodle) cfg = { doodle: saved.doodle, music: saved.music }; // older saves also held the charades settings
  } catch (e) { /* first run */ }
  if (typeof cfg.music !== 'number' || cfg.music < 0 || cfg.music > 3) cfg.music = 2; // older saves had no music setting
  function saveCfg() { try { localStorage.setItem('cc_cfg', JSON.stringify(cfg)); } catch (e) { /* ignore */ } }
  var MUSIC_NAMES = ['Off', 'Quiet', 'Medium', 'Loud'];
  function cycleMusic() {
    cfg.music = (cfg.music + 1) % 4;
    saveCfg();
    CC.Music.setLevel(cfg.music);
  }
  CC.Music.setLevel(cfg.music);

  function keyName(e) {
    var k = e.key;
    var c = e.keyCode;
    if (k === 'ArrowLeft' || c === 37) return 'left';
    if (k === 'ArrowRight' || c === 39) return 'right';
    if (k === 'ArrowUp' || c === 38) return 'up';
    if (k === 'ArrowDown' || c === 40) return 'down';
    if (k === 'Enter' || k === ' ' || c === 13 || c === 23 || c === 32 || c === 66) return 'ok';
    if (k === 'Escape' || k === 'Backspace' || c === 27 || c === 8) return 'back';
    return null;
  }
  document.addEventListener('keydown', function (e) {
    var k = keyName(e);
    if (!k) return;
    e.preventDefault();
    if (e.repeat) return;
    handleKey(k);
  });
  function handleKey(k) {
    if (overlayOpen) {
      if (k === 'ok') endGame();
      else if (k === 'back') closeOverlay();
      return;
    }
    if (k === 'back') { onBack(); return; }
    var sc = scenes[scene.name];
    if (sc && sc.key) sc.key(k);
  }
  document.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== document.body && !(el.getAttribute && el.getAttribute('data-i') !== null)) el = el.parentNode;
    if (!el || el === document.body || overlayOpen) return;
    var sc = scenes[scene.name];
    if (sc && sc.click) sc.click(parseInt(el.getAttribute('data-i'), 10));
  });

  function openQuit() {
    overlayOpen = true;
    $overlay.className = 'show';
    $overlay.innerHTML = '<div class="box">Stop this game?<small>OK = yes, go back to the menu<br>BACK = keep playing</small></div>';
  }
  function closeOverlay() { overlayOpen = false; $overlay.className = ''; $overlay.innerHTML = ''; }

  // Called by the Android app when the remote's BACK button is pressed. Returns true if we handled it.
  function onBack() {
    if (overlayOpen) { closeOverlay(); return true; }
    if (scene.name === 'screen') { screenBack(); return true; }
    if (scene.name === 'joinRoom') { joinBack(); return true; }
    if (scene.name === 'menu') return false;
    if (scene.name === 'settings') { go('menu'); return true; }
    if (scene.name === 'update') {
      if (U && U.s === 'downloading') appDo('cancel');
      go('menu');
      return true;
    }
    openQuit();
    return true;
  }

  function endGame() {
    D = null;
    closeOverlay();
    $fx.innerHTML = '';
    players = players.filter(function (p) { return p.conn; }); // anyone who dropped out is gone for the next game
    players.forEach(function (p) { p.spectator = false; sendView(p, menuView()); });
    go('menu');
  }

  var pollN = 0;
  setInterval(function () {
    if (APP && ++pollN % 2 === 0) pollUpdate();
    var sc = scenes[scene.name];
    if (sc && sc.tick) sc.tick();
    if (screenCount()) queueSnap();
    // forget phones that left the menu for a minute, and the old copy of anyone who came back as a new player
    if (scene.name === 'menu') {
      var before = players.length;
      players = players.filter(function (p) { return p.conn || (now() - p.leftAt < 60 * 1000 && !oldCopy(p)); });
      if (players.length !== before) render();
    }
  }, 250);

  // ------------------------------------------------------------------ small html helpers
  function chipHtml(p, cls, info2) {
    var src = info2 || p;
    return '<div class="chip ' + (cls || '') + (p.conn === false ? ' away' : '') + '" style="background:' + src.color + '"><span class="av">' +
      src.av + '</span><span class="nm">' + esc(src.name) + '</span>' + (src.lvl ? '<span class="lv">' + CC.LEVELS[src.lvl].emoji + '</span>' : '') + '</div>';
  }
  function logoHtml(small) {
    return '<div class="logo' + (small ? ' small' : '') + '"><span class="l1">COUCH</span><span class="l2">CHAOS</span></div>';
  }

  // ------------------------------------------------------------------ MENU
  function menuHtml(forScreen) {
      var url = joinUrl();
      var join;
      var ourl = onlineUrl();
      if (!forScreen && url && ourl) {
        var shown2 = url.replace('http://', '').replace(/\/$/, '');
        join = '<div class="join-box two"><div class="jcols">' +
          '<div class="jcol"><div class="qr">' + CC.qrSvg(url, { dark: '#0d0720', light: '#fffdf5', margin: 1 }) + '</div>' +
          '<div class="jt">Same Wi-Fi</div><div class="ju small">' + esc(shown2) + '</div></div>' +
          '<div class="jcol"><div class="qr">' + CC.qrSvg(ourl, { dark: '#0d0720', light: '#fffdf5', margin: 1 }) + '</div>' +
          '<div class="jt">Anywhere</div><div class="ju code" id="rcode">' + esc(online.code) + '</div></div></div>' +
          '<div class="jh">Friends far away: open <b>' + esc(RELAY) + '</b> and type the code</div></div>';
      } else if (ourl) {
        join = '<div class="join-box"><div class="qr">' + CC.qrSvg(ourl, { dark: '#0d0720', light: '#fffdf5', margin: 1 }) + '</div>' +
          '<div class="jt">Scan to join!</div><div class="ju code" id="rcode">' + esc(online.code) + '</div>' +
          '<div class="jh">Open <b>' + esc(RELAY) + '</b> and type the code</div></div>';
      } else if (url && !forScreen) {
        var shown = url.replace('http://', '').replace(/\/$/, '');
        join = '<div class="join-box"><div class="qr">' + CC.qrSvg(url, { dark: '#0d0720', light: '#fffdf5', margin: 1 }) + '</div>' +
          '<div class="jt">Scan to join!</div><div class="ju">' + esc(shown) + '</div>' +
          '<div class="jh">Phone or tablet on the same Wi-Fi</div></div>';
      } else {
        join = '<div class="join-box nowifi"><div class="jt">📡 No network found</div><div class="jh" style="color:#0d0720">Connect this TV to Wi-Fi or Ethernet so phones can join.</div></div>';
      }
      var ready = activePlayers().length >= MINP;
      var cards = '';
      GAMES.forEach(function (g, i) {
        cards += '<div class="card c' + i + (menuFocus === i ? ' focus' : '') + (ready ? '' : ' disabled') + '" data-i="' + i + '" id="card' + i + '">' +
          '<div class="ci">' + g.emoji + '</div><div class="ct">' + g.title + '</div><div class="cd">' + g.desc + '</div><div class="cn">2 to 8 players</div></div>';
      });
      // a board of seats: joined players fill them one by one, the rest wait as dashed "?" seats
      var pl = '';
      for (var si = 0; si < Math.max(MAXP, players.length); si++) {
        var sp = players[si];
        if (sp) {
          pl += '<div class="seat">' + chipHtml(sp, !forScreen && !seenChips[sp.pid] ? 'pop' : '') + '</div>';
          if (!forScreen) seenChips[sp.pid] = 1;
        } else {
          pl += '<div class="seat empty' + (si < MINP ? ' need' : '') + '"><span class="av">?</span><span class="nm">Player ' + (si + 1) + '</span></div>';
        }
      }
      var title = players.length === 0 ? 'Scan the code to grab a seat!' : (players.length + ' of ' + MAXP + ' players' + (ready ? '' : ' · need at least ' + MINP));
      var verText = 'v' + appVersion();
      if (APP) verText += updateWaiting() ? ' · ⬆️ Update available' : ' · Check for updates';
      var ver = '<div class="ver' + (APP ? ' btnlike' : '') + (menuFocus === -1 ? ' focus' : '') + (updateWaiting() ? ' new' : '') + '" data-i="-1" id="ver">' + verText + '</div>';
      var mus = '<div class="mus' + (menuFocus === -2 ? ' focus' : '') + (cfg.music === 0 ? ' off' : '') + '" data-i="-2" id="mus">' +
        (cfg.music === 0 ? '🔇' : '🎵') + ' Music: ' + MUSIC_NAMES[cfg.music] + '</div>';
      var joinBtn = RELAY ? '<div class="mus net' + (menuFocus === -4 ? ' focus' : '') + '" data-i="-4" id="joinbtn">🤝 Join a game</div>' : '';
      var net = RELAY ? '<div class="mus net' + (menuFocus === -3 ? ' focus' : '') + (online.state === 'off' ? ' off' : '') + '" data-i="-3" id="net">' + onlineLabel() + '</div>' : '';
      return '<div class="screen menu">' + (forScreen ? '' : '<div class="topbar">' + joinBtn + net + mus + ver + '</div>') +
        '<div class="menu-left">' + logoHtml() + join + '</div>' +
        '<div class="menu-right"><div class="pick">' + (GAMES.length > 1 ? 'Pick a game!' : 'Ready to play?') + '</div><div class="cards">' + cards + '</div>' +
        '<div class="players-box"><div class="players-title">' + title + '</div><div class="players">' + pl + '</div></div></div>' +
        (forScreen ? '<div class="hint"><b>OK</b> to start · <b>BACK</b> to leave</div></div>' : '<div class="hint">' + (GAMES.length > 1 ? '◀ ▶ choose a game · <b>OK</b> to pick' : '<b>OK</b> to start') + ' · ▲ ' + (RELAY ? 'online, ' : '') + 'music' + (APP ? ' &amp; updates' : '') + ' · <b>BACK</b> to quit</div></div>');
  }
  scenes.menu = {
    render: function () { $app.innerHTML = menuHtml(false); },
    key: function (k) {
      if (menuFocus === -4) {
        if (k === 'down') { menuFocus = 0; render(); }
        else if (k === 'right') { menuFocus = -3; render(); }
        else if (k === 'ok') openJoin();
        return;
      }
      if (menuFocus === -3) {
        if (k === 'down') { menuFocus = 0; render(); }
        else if (k === 'left') { menuFocus = -4; render(); }
        else if (k === 'right') { menuFocus = -2; render(); }
        else if (k === 'ok') { toggleOnline(); render(); }
        return;
      }
      if (menuFocus === -2) {
        if (k === 'down') { menuFocus = 0; render(); }
        else if (k === 'left' && RELAY) { menuFocus = -3; render(); }
        else if (k === 'right' && APP) { menuFocus = -1; render(); }
        else if (k === 'ok') { cycleMusic(); render(); }
        return;
      }
      if (menuFocus === -1) {
        if (k === 'down') { menuFocus = 0; render(); }
        else if (k === 'left') { menuFocus = -2; render(); }
        else if (k === 'ok') openUpdate();
        return;
      }
      if (k === 'up') { menuFocus = -2; render(); }
      else if (k === 'left') { menuFocus = 0; render(); }
      else if (k === 'right') { menuFocus = GAMES.length - 1; render(); }
      else if (k === 'ok') this.click(menuFocus);
    },
    click: function (i) {
      if (i === -4) { menuFocus = -4; openJoin(); return; }
      if (i === -3) { menuFocus = -3; toggleOnline(); render(); return; }
      if (i === -2) { menuFocus = -2; cycleMusic(); render(); return; }
      if (i === -1) { if (APP) { menuFocus = -1; openUpdate(); } return; }
      menuFocus = i;
      if (activePlayers().length < MINP) {
        toast('Need at least ' + MINP + ' players. Scan the code with a phone!');
        render();
        var c = byId('card' + i);
        if (c) c.className += ' shake';
        return;
      }
      go('settings', { game: i, f: 0 });
    }
  };

  // ------------------------------------------------------------------ UPDATES
  function updateView() {
    var u = U || { s: 'idle' };
    var body = '';
    var btns = [];
    if (u.s === 'checking' || u.s === 'idle') {
      body = '<div class="big">🔎</div><div class="line">Looking for a newer version…</div>';
      btns = [['Close', 'pink', 'close']];
    } else if (u.s === 'uptodate') {
      body = '<div class="big">✅</div><div class="line">You have the newest version</div><div class="sub">Version ' + esc(u.cur) + '</div>';
      btns = [['Check again', 'green', 'check'], ['Close', 'pink', 'close']];
    } else if (u.s === 'available') {
      body = '<div class="big">🎁</div><div class="line">Version ' + esc(u.v) + ' is ready!</div><div class="sub">You have ' + esc(u.cur) + ' · ' + esc(u.mb) + ' MB · your games and players are not affected</div>';
      btns = [['Update now', 'green', 'update'], ['Not now', 'pink', 'close']];
    } else if (u.s === 'downloading') {
      body = '<div class="big">⬇️</div><div class="line">Getting version ' + esc(u.v) + '…</div><div class="pbar"><i style="width:' + (u.pct | 0) + '%"></i></div><div class="sub">' + (u.pct | 0) + '%</div>';
      btns = [['Cancel', 'pink', 'cancel']];
    } else if (u.s === 'ready') {
      if (u.perm) {
        body = '<div class="big">🔐</div><div class="line">Android needs your OK first</div><div class="sub">In the settings screen that opened, switch on “Allow from this source” for Couch Chaos, press BACK to come back here, then choose Install.</div>';
        btns = [['Install', 'green', 'install'], ['Close', 'pink', 'close']];
      } else {
        body = '<div class="big">📲</div><div class="line">Choose Install when Android asks</div><div class="sub">Couch Chaos will close and open again with version ' + esc(u.v) + '. Phones join again by themselves.</div>';
        btns = [['Install again', 'green', 'install'], ['Close', 'pink', 'close']];
      }
    } else {
      body = '<div class="big">😕</div><div class="line">Couldn\'t update</div><div class="sub">' + esc(u.msg || 'Something went wrong.') + '</div>';
      btns = [[u.v ? 'Try again' : 'Check again', 'green', u.v ? 'update' : 'check'], ['Close', 'pink', 'close']];
    }
    return { body: body, btns: btns };
  }
  scenes.update = {
    render: function () {
      var v = updateView();
      var f = Math.min(scene.data.f || 0, v.btns.length - 1);
      scene.data.f = f;
      var b = '';
      v.btns.forEach(function (x, i) { b += '<div class="btn ' + x[1] + (f === i ? ' focus' : '') + '" data-i="' + i + '">' + x[0] + '</div>'; });
      $app.innerHTML = '<div class="screen update"><h1>⬆️ Updates</h1><div class="ubox">' + v.body + '</div><div class="buttons">' + b + '</div>' +
        '<div class="hint">◀ ▶ choose · <b>OK</b> select · <b>BACK</b> menu</div></div>';
    },
    key: function (k) {
      var v = updateView();
      var n = v.btns.length;
      var f = scene.data.f || 0;
      if (k === 'left' || k === 'up') scene.data.f = (f + n - 1) % n;
      else if (k === 'right' || k === 'down') scene.data.f = (f + 1) % n;
      else if (k === 'ok') { this.act(v.btns[Math.min(f, n - 1)][2]); return; }
      render();
    },
    click: function (i) { scene.data.f = i; this.key('ok'); },
    act: function (what) {
      if (what === 'close') { go('menu'); return; }
      appDo(what);
      scene.data.f = 0;
      render();
    }
  };

  // ------------------------------------------------------------------ SETTINGS / HOW TO PLAY
  scenes.settings = {
    render: function () {
      var g = GAMES[scene.data.game];
      var how = '';
      g.how.forEach(function (s, i) { how += '<div class="step"><span class="n">' + s[0] + '</span>' + s[1] + '</div>'; });
      var rows = '';
      g.rows.forEach(function (r, i) {
        var v = cfg[g.id][r.key];
        rows += '<div class="row' + (scene.data.f === i ? ' focus' : '') + '" data-i="' + i + '"><span>' + r.label + '</span><span class="val">◀ ' + r.opts[v] + ' ▶</span></div>';
      });
      rows += '<div class="row go' + (scene.data.f === g.rows.length ? ' focus' : '') + '" data-i="' + g.rows.length + '">Let\'s go! 🎉</div>';
      $app.innerHTML = '<div class="screen settings"><h1>' + g.emoji + ' ' + g.title + '</h1><div class="how">' + how + '</div><div class="rows">' + rows + '</div>' +
        '<div class="hint">▲ ▼ move · ◀ ▶ change · <b>OK</b> start · <b>BACK</b> menu</div></div>';
    },
    key: function (k) {
      var g = GAMES[scene.data.game];
      var n = g.rows.length + 1;
      var f = scene.data.f;
      if (k === 'up') scene.data.f = (f + n - 1) % n;
      else if (k === 'down') scene.data.f = (f + 1) % n;
      else if ((k === 'left' || k === 'right') && f < g.rows.length) {
        var r = g.rows[f];
        var c = cfg[g.id];
        c[r.key] = (c[r.key] + (k === 'right' ? 1 : r.opts.length - 1)) % r.opts.length;
        saveCfg();
      } else if (k === 'ok') {
        if (f === g.rows.length) { this.start(); return; }
        // OK on an option row cycles it
        var rr = g.rows[f];
        cfg[g.id][rr.key] = (cfg[g.id][rr.key] + 1) % rr.opts.length;
        saveCfg();
      }
      render();
    },
    click: function (i) {
      scene.data.f = i;
      var g = GAMES[scene.data.game];
      if (i === g.rows.length) this.start();
      else this.key('ok');
    },
    start: function () {
      if (activePlayers().length < MINP) { toast('Need at least ' + MINP + ' players'); go('menu'); return; }
      doodleStart();
    }
  };

  // ================================================================== TELEPHONE DOODLE
  var DRAW_SECS = 75;
  var TEXT_SECS = 40;
  // ?ts=0.1 makes every timer ten times shorter (used by the automated tests)
  var TS = parseFloat((location.search.match(/[?&]ts=([0-9.]+)/) || [])[1]) || 1;
  function scaled(secs) { return TS === 1 ? secs : Math.max(3, Math.round(secs * TS)); }
  var SPEED_MULT = [1.5, 1, 0.7];

  // ---- the prompts: dealt from a shuffled deck the TV remembers, so nothing repeats until all have been seen
  if (!CC.PROMPTS || !CC.PROMPTS.length) CC.PROMPTS = [['🐶🚲', 'A dog riding a bicycle'], ['🐉🍰', 'A dragon eating a birthday cake'], ['🐧🏄', 'A penguin surfing a huge wave']];
  var memStore = { v: {}, getItem: function (k) { return this.v[k] || null; }, setItem: function (k, x) { this.v[k] = x; } };
  var promptDeck = CC.makeDeck(CC.PROMPTS.length, (function () { try { return window.localStorage || memStore; } catch (e) { return memStore; } })(), 'cc_deck');
  // avoid: texts already in use this game, so two players never draw the same thing
  function nextPrompt(avoid) {
    var i = promptDeck.next(function (c) { return avoid.indexOf(CC.PROMPTS[c][1]) >= 0; });
    return CC.PROMPTS[i];
  }

  // ---- who guesses whose drawing: a fresh shuffle every game. Nobody gets their own, everybody gets one,
  // and (when there is a choice) nobody gets the drawing they guessed last game.
  var lastDeal = null; // guesser pid -> drawer pid, from the previous game
  function dealGuesses(ps) {
    var N = ps.length;
    var idx = ps.map(function (p, i) { return i; });
    var pick = null;
    var fallback = null;
    for (var t = 0; t < 400 && !pick; t++) {
      var perm = CC.shuffle(idx);
      var mine = perm.some(function (v, i) { return v === i; });
      if (mine) continue;
      if (!fallback) fallback = perm;
      var again = lastDeal && perm.some(function (v, i) { return lastDeal[ps[i].pid] === ps[v].pid; });
      if (!again) pick = perm;
    }
    pick = pick || fallback || idx.map(function (i) { return (i + 1) % N; });
    lastDeal = {};
    pick.forEach(function (v, i) { lastDeal[ps[i].pid] = ps[v].pid; });
    return pick;
  }

  function doodleStart() {
    var ps = activePlayers().slice();
    var N = ps.length;
    D = {
      ps: ps, N: N, S: 2, speed: cfg.doodle.speed, step: -1, chains: [], sub: {}, info: {}, skips: {}, give: dealGuesses(ps),
      deadline: 0, phase: 'idle', kind: 'draw', rev: null, votes: {}
    };
    var used = [];
    ps.forEach(function (p) {
      var pr = nextPrompt(used);
      used.push(pr[1]);
      D.info[p.pid] = { name: p.name, av: p.av, color: p.color };
      D.chains.push({ start: p.pid, items: [{ k: 'prompt', e: pr[0], t: pr[1] }] });
    });
    players.forEach(function (p) {
      p.spectator = ps.indexOf(p) < 0;
      if (p.spectator) sendView(p, { t: 'wait', e: '👀', msg: 'Game in progress', sub: "You'll be in the next one!" });
    });
    doodleNextStep();
  }

  // step 0: everyone draws their own idea. step 1: everyone guesses a drawing picked for them by dealGuesses().
  function chainIndex(pi, step) { return step === 0 ? pi : D.give[pi]; }

  function drawView(p, ch, secs) {
    var prev = ch.items[ch.items.length - 1];
    return { t: 'draw', step: D.step, e: prev.k === 'prompt' ? prev.e : '', txt: prev.t, big: prev.k === 'emoji', secs: secs, round: D.step + 1, rounds: D.S, lvl: p.lvl, skip: D.step === 0 && !D.skips[p.pid] };
  }

  // A player can swap their prompt once, if it is too hard or they have had it before.
  function onSkip(p, m) {
    if (!D || D.phase !== 'run' || D.kind !== 'draw' || D.step !== 0 || m.step !== 0) return;
    var pi = D.ps.indexOf(p);
    if (pi < 0 || D.sub[p.pid] || D.skips[p.pid]) return;
    var ch = D.chains[pi];
    var np = nextPrompt(D.chains.map(function (c) { return c.items[0].t; }));
    D.skips[p.pid] = true;
    ch.items[0] = { k: 'prompt', e: np[0], t: np[1] };
    var secs = Math.max(1, Math.round((p.dl - now()) / 1000));
    sendView(p, drawView(p, ch, secs), secs);
  }

  function doodleNextStep() {
    D.step++;
    if (D.step >= D.S) { doodleReveal(); return; }
    D.sub = {};
    D.finishing = false;
    D.timeupSent = false;
    D.lastBeep = -1;
    D.kind = D.step % 2 === 0 ? 'draw' : 'text';
    var base = (D.kind === 'draw' ? DRAW_SECS : TEXT_SECS) * SPEED_MULT[D.speed];
    var maxSecs = 0;
    D.ps.forEach(function (p, pi) {
      var ch = D.chains[chainIndex(pi, D.step)];
      var prev = ch.items[ch.items.length - 1];
      var secs = scaled(Math.round(base * (p.lvl === 'l' ? 1.5 : 1)));
      if (secs > maxSecs) maxSecs = secs;
      if (D.kind === 'draw') {
        sendView(p, drawView(p, ch, secs), secs);
      } else {
        sendView(p, { t: 'text', step: D.step, strokes: prev.strokes, secs: secs, round: D.step + 1, rounds: D.S, emoji: p.lvl === 'l' }, secs);
      }
    });
    D.deadline = now() + maxSecs * 1000;
    D.total = maxSecs * 1000;
    D.phase = 'run';
    go('dRun');
  }

  function onSubmit(p, m) {
    if (!D || D.phase !== 'run' || m.step !== D.step) return;
    var pi = D.ps.indexOf(p);
    if (pi >= 0 && D.sub[p.pid]) { sendView(p, { t: 'wait', e: '✅', msg: 'Sent!', sub: 'Waiting for the others…' }); return; } // a repeat from a phone that missed our reply
    if (pi < 0) return;
    var ch = D.chains[chainIndex(pi, D.step)];
    if (D.kind === 'draw') {
      ch.items.push({ k: 'draw', by: p.pid, strokes: CC.sanitizeStrokes(m.d) });
    } else {
      var txt = CC.clean(m.d) || (p.lvl === 'l' ? '❓' : '???');
      ch.items.push({ k: p.lvl === 'l' ? 'emoji' : 'text', by: p.pid, t: txt });
    }
    D.sub[p.pid] = true;
    sendView(p, { t: 'wait', e: '✅', msg: 'Sent!', sub: 'Waiting for the others…' });
    if (scenes.dRun.status) scenes.dRun.status();
    doodleCheckDone();
  }

  function doodleCheckDone() {
    if (!D || D.phase !== 'run' || D.finishing) return;
    var all = D.ps.every(function (p) { return D.sub[p.pid] || !p.conn; });
    if (all) {
      D.finishing = true;
      setTimeout(doodleFinishStep, 700);
    }
  }

  function doodleFinishStep() {
    if (!D || D.phase !== 'run') return;
    D.phase = 'between';
    D.ps.forEach(function (p, pi) {
      if (!D.sub[p.pid]) {
        var ch = D.chains[chainIndex(pi, D.step)];
        if (D.kind === 'draw') ch.items.push({ k: 'draw', by: p.pid, strokes: [] });
        else ch.items.push({ k: p.lvl === 'l' ? 'emoji' : 'text', by: p.pid, t: p.lvl === 'l' ? '❓' : '???' });
        D.sub[p.pid] = true;
      }
      sendView(p, { t: 'wait', e: '🔄', msg: 'Passing it on…', sub: '' });
    });
    var stepAtFinish = D.step;
    setTimeout(function () { if (D && D.step === stepAtFinish) doodleNextStep(); }, 1000);
  }

  scenes.dRun = {
    render: function () {
      var draw = D.kind === 'draw';
      $app.innerHTML = '<div class="screen run"><div class="rnd">STEP ' + (D.step + 1) + ' OF ' + D.S + '</div>' +
        '<div class="big">' + (draw ? '🎨 Everyone, draw it!' : '🤔 Everyone, what is it?') + '</div>' +
        '<div class="timer" id="tmw"><svg class="ring" viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="44"/><circle class="arc" id="tarc" cx="50" cy="50" r="44"/></svg>' +
        '<span id="tm">' + Math.max(0, Math.ceil((D.deadline - now()) / 1000)) + '</span></div>' +
        '<div class="doneline" id="dn"></div><div class="players" id="st"></div><div class="hint">👀 Look at your phone!</div></div>';
      this.status();
      this.ring();
    },
    ring: function () {
      var arc = byId('tarc');
      var tmw = byId('tmw');
      if (!arc || !D) return;
      var frac = D.total > 0 ? Math.max(0, Math.min(1, (D.deadline - now()) / D.total)) : 0;
      arc.style.strokeDashoffset = (276.46 * (1 - frac)).toFixed(1);
      if (tmw) {
        var left = Math.max(0, Math.ceil((D.deadline - now()) / 1000));
        tmw.className = 'timer' + (left <= 10 ? ' low' : (frac < 0.5 ? ' mid' : ''));
      }
    },
    status: function () {
      var el = byId('st');
      if (!el || !D) return;
      var h = '';
      var nDone = 0;
      D.ps.forEach(function (p) { if (D.sub[p.pid]) nDone++; h += chipHtml(p, D.sub[p.pid] ? 'done' : 'working', D.info[p.pid]); });
      el.innerHTML = h;
      setText('dn', nDone === D.ps.length ? '✅ Everyone is finished!' : '✏️ ' + nDone + ' of ' + D.ps.length + ' finished');
    },
    tick: function () {
      if (!D || D.phase !== 'run') return;
      var ms = D.deadline - now();
      var left = Math.max(0, Math.ceil(ms / 1000));
      setText('tm', left);
      this.ring();
      CC.Music.hurry(left <= 10 && left > 0);
      if (left <= 5 && left > 0 && D.lastBeep !== left) { D.lastBeep = left; beep(660, 0.1); }
      if (ms <= 0 && !D.timeupSent) {
        D.timeupSent = true;
        D.graceAt = now() + 2500;
        beep(220, 0.4, 0.06);
        D.ps.forEach(function (p) { if (!D.sub[p.pid]) send(p.pid, { t: 'timeup', step: D.step }); });
      }
      if (D.timeupSent && now() > D.graceAt) doodleFinishStep();
      // everybody left? stop wasting the evening
      if (!D.ps.some(function (p) { return p.conn; })) {
        D.alone = D.alone || now();
        if (now() - D.alone > 45000) endGame();
      } else D.alone = 0;
    }
  };

  // ---- reveal
  function doodleReveal() {
    D.phase = 'reveal';
    D.chains = CC.shuffle(D.chains); // reveal (and vote) in a different order every game
    D.rev = { c: 0, shown: 1, ctr: 0 };
    sendRevViews();
    go('dReveal');
  }
  function sendRevViews() {
    D.ps.forEach(function (p) { sendView(p, { t: 'rev', at: D.rev.ctr, chain: D.rev.c + 1, of: D.N }); });
  }
  // The TV shows the drawing first, then the guess, and the secret idea last.
  function revSeq(ch) { return [ch.items[1], ch.items[2], ch.items[0]]; }
  function onNextRequest(p, m) {
    if (D && D.phase === 'reveal' && m.at === D.rev.ctr) revealNext();
  }
  function revealNext() {
    var r = D.rev;
    var ch = D.chains[r.c];
    if (r.shown < ch.items.length) r.shown++;
    else if (r.c < D.N - 1) { r.c++; r.shown = 1; }
    else { doodleVote(); return; }
    r.ctr++;
    sendRevViews();
    render();
  }
  function lastLabel(it) { return it.k === 'emoji' ? it.t : '“' + it.t + '”'; }
  function itemWho(it) { var i = D.info[it.by]; return i ? i.av + ' ' + esc(i.name) : '❓'; }

  scenes.dReveal = {
    render: function () {
      var r = D.rev;
      var ch = D.chains[r.c];
      var seq = revSeq(ch);
      var it = seq[r.shown - 1];
      var st = D.info[ch.start];
      var stage;
      // the drawing stays on screen next to what was made of it
      function frameOf(i) { return seq[i] && seq[i].k === 'draw' ? '<div class="frame sm"><canvas width="800" height="600" data-th="' + i + '"></canvas></div>' : ''; }
      function duo(i, bubble) { var f = frameOf(i); return f ? '<div class="duo">' + f + bubble + '</div>' : bubble; }
      if (it.k === 'prompt') stage = '<div class="who">The secret idea was…</div>' + duo(0, '<div class="bubble prompt pop"><span class="em">' + it.e + '</span>' + esc(it.t) + '</div>');
      else if (it.k === 'draw') stage = '<div class="who">' + itemWho(it) + ' drew a secret idea…</div><div class="frame"><canvas id="stagecv" width="800" height="600"></canvas></div>';
      else if (it.k === 'emoji') stage = '<div class="who">' + itemWho(it) + ' picked…</div>' + duo(r.shown - 2, '<div class="bubble guess emojis pop">' + esc(it.t) + '</div>');
      else stage = '<div class="who">' + itemWho(it) + ' guessed…</div>' + duo(r.shown - 2, '<div class="bubble guess pop">“' + esc(it.t) + '”</div>');
      var summary = '';
      if (r.shown === seq.length) {
        summary = '<div class="summary">' + itemWho(ch.items[2]) + ' thought it was <b>' + esc(lastLabel(ch.items[2])) + '</b> · it was really <b>' + esc(ch.items[0].t) + '</b></div>';
      }
      var thumbs = '';
      for (var i = 0; i < r.shown; i++) {
        var t = seq[i];
        var cur = i === r.shown - 1 ? ' cur' : '';
        if (t.k === 'prompt') thumbs += '<div class="thumb p' + cur + '">' + t.e + '</div>';
        else if (t.k === 'draw') thumbs += '<div class="thumb' + cur + '"><canvas width="160" height="120" data-th="' + i + '"></canvas></div>';
        else thumbs += '<div class="thumb t' + cur + '">' + esc(t.k === 'emoji' ? t.t : t.t.slice(0, 28)) + '</div>';
      }
      var last = r.c === D.N - 1 && r.shown === seq.length;
      $app.innerHTML = '<div class="screen reveal"><div class="rev-head">Drawing <b>' + (r.c + 1) + '</b> of ' + D.N + ' · drawn by <b>' + st.av + ' ' + esc(st.name) + '</b></div>' +
        '<div class="stage">' + stage + '</div>' + summary + '<div class="thumbs">' + thumbs + '</div>' +
        '<div class="hint">Press <b>OK</b> ' + (last ? 'to vote for the funniest one' : 'for the next one') + ' · any phone can tap Next too</div></div>';
      var cvs = $app.getElementsByTagName('canvas');
      for (var k = 0; k < cvs.length; k++) {
        var th = cvs[k].getAttribute('data-th');
        if (th !== null) CC.paint(cvs[k], seq[parseInt(th, 10)].strokes, 1);
      }
      var sc = byId('stagecv');
      if (sc) {
        var ms = Math.max(1500, Math.min(4500, CC.countPoints(it.strokes) * 7));
        cancelReplay = CC.replay(sc, it.strokes, ms);
      }
    },
    key: function (k) { if (k === 'ok' || k === 'right') revealNext(); }
  };

  // ---- vote
  function chainLabel(ch) {
    var last = ch.items[ch.items.length - 1];
    return ch.items[0].t + ' → ' + (last.k === 'emoji' ? last.t : last.t);
  }
  function doodleVote() {
    D.phase = 'vote';
    D.finishing = false;
    D.votes = {};
    var opts = D.chains.map(function (ch, i) {
      var s = D.info[ch.start];
      return { i: i, a: s.av, l: chainLabel(ch).slice(0, 80) };
    });
    D.ps.forEach(function (p) { sendView(p, { t: 'vote', opts: opts }); });
    go('dVote');
  }
  function onVote(p, m) {
    if (!D || D.phase !== 'vote') return;
    var i = m.i | 0;
    if (D.ps.indexOf(p) < 0 || i < 0 || i >= D.N) return;
    if (D.votes[p.pid] !== undefined) { sendView(p, { t: 'wait', e: '🗳️', msg: 'Vote counted!', sub: 'Waiting for the others…' }); return; } // a repeat
    D.votes[p.pid] = i;
    sendView(p, { t: 'wait', e: '🗳️', msg: 'Vote counted!', sub: 'Waiting for the others…' });
    setText('vc', voteCountText());
    doodleCheckVotes();
  }
  function voteCountText() {
    var voted = Object.keys(D.votes).length;
    var need = D.ps.filter(function (p) { return p.conn || D.votes[p.pid] !== undefined; }).length;
    return voted + ' of ' + need + ' votes in';
  }
  function doodleCheckVotes() {
    if (!D || D.phase !== 'vote' || D.finishing) return;
    var all = D.ps.every(function (p) { return D.votes[p.pid] !== undefined || !p.conn; });
    if (all) { D.finishing = true; setTimeout(doodleResult, 900); }
  }
  scenes.dVote = {
    render: function () {
      var h = '';
      D.chains.forEach(function (ch, i) {
        var s = D.info[ch.start];
        h += '<div class="chain"><span class="no">' + (i + 1) + '</span><span class="tx"><small>' + s.av + ' ' + esc(s.name) + '\'s drawing</small>' + esc(chainLabel(ch)) + '</span></div>';
      });
      $app.innerHTML = '<div class="screen vote"><h1>🗳️ Vote for the funniest one!</h1><div class="chains">' + h + '</div>' +
        '<div class="sub-line" id="vc" style="margin-top:2rem">' + voteCountText() + '</div><div class="hint">Pick on your phone · <b>OK</b> to finish voting</div></div>';
    },
    key: function (k) { if (k === 'ok') { D.finishing = true; doodleResult(); } }
  };

  function doodleResult() {
    if (!D || D.phase === 'result') return;
    D.phase = 'result';
    var tally = D.chains.map(function () { return 0; });
    Object.keys(D.votes).forEach(function (pid) { tally[D.votes[pid]]++; });
    var best = Math.max.apply(null, tally);
    var winners = [];
    tally.forEach(function (n, i) { if (n === best) winners.push(i); });
    if (best === 0) winners = [Math.floor(Math.random() * D.N)];
    D.tally = tally;
    D.winners = winners;
    D.ps.forEach(function (p) { sendView(p, { t: 'wait', e: '🏆', msg: 'Look at the TV!', sub: '' }); });
    go('dResult', { f: 0 });
    chime(true);
    CC.Music.fanfare();
    confetti();
  }
  scenes.dResult = {
    render: function () {
      var w = D.chains[D.winners[0]];
      var last = w.items[w.items.length - 1];
      var s = D.info[w.start];
      var joint = D.winners.length > 1;
      var list = '';
      D.chains.forEach(function (ch, i) {
        var win = D.winners.indexOf(i) >= 0;
        list += '<div class="chain' + (win ? ' win' : '') + '"><span class="no">' + (i + 1) + '</span><span class="tx">' + esc(chainLabel(ch)) + '</span><span class="vt">' + D.tally[i] + ' 👍</span></div>';
      });
      $app.innerHTML = '<div class="screen result' + (D.N > 4 ? ' dense' : '') + '"><h1>🏆 ' + (joint ? 'It\'s a tie! Showing one favourite' : 'Funniest one!') + '</h1>' +
        '<div class="big-win"><div class="bubble prompt"><span class="em">' + w.items[0].e + '</span>' + esc(w.items[0].t) + '</div><div class="arrow">→</div><div class="bubble guess">' + esc(lastLabel(last)) + '</div></div>' +
        '<div class="chains">' + list + '</div><div class="here" id="here">' + hereHtml() + '</div>' + endButtons(scene.data.f) + '</div>';
      fitResult();
    },
    status: function () { var e = byId('here'); if (e) { e.innerHTML = hereHtml(); fitResult(); } },
    key: function (k) { endKey(k); },
    click: function (i) { scene.data.f = i; endKey('ok'); }
  };

  // With many players the results screen is taller than the TV: shrink it so the buttons always show.
  function fitResult() {
    var el = $app.firstChild;
    if (!el || !el.style || !/result/.test(el.className)) return;
    el.style.transform = '';
    var last = el.lastChild;
    var bottom = last.getBoundingClientRect().bottom - el.getBoundingClientRect().top;
    var avail = window.innerHeight - parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5;
    if (bottom > avail) {
      el.style.transformOrigin = '50% 0';
      el.style.transform = 'scale(' + (avail / bottom).toFixed(3) + ')';
    }
  }
  // Who is still here, shown above Play again so you know whether to wait
  function hereHtml() {
    var chips = '';
    var gone = [];
    var shown = 0;
    players.forEach(function (p) {
      if (oldCopy(p)) return;
      shown++;
      chips += chipHtml(p, p.conn ? 'done' : '');
      if (!p.conn) gone.push(p.name);
    });
    var line;
    if (!shown) line = '';
    else if (gone.length) line = '<div class="hline wait">⏳ Waiting for ' + esc(gone.join(', ')) + '</div>';
    else if (shown < MINP) line = '<div class="hline wait">Need at least ' + MINP + ' players</div>';
    else line = '<div class="hline ok">✅ All ' + shown + ' players are here</div>';
    return '<div class="players">' + chips + '</div>' + line;
  }
  function endButtons(f) {
    return '<div class="buttons"><div class="btn green' + (f === 0 ? ' focus' : '') + '" data-i="0">🔁 Play again</div><div class="btn pink' + (f === 1 ? ' focus' : '') + '" data-i="1">🏠 Back to menu</div></div>';
  }
  function endKey(k) {
    if (k === 'left' || k === 'right' || k === 'up' || k === 'down') { scene.data.f = scene.data.f ? 0 : 1; render(); }
    else if (k === 'ok') {
      var playAgain = scene.data.f === 0;
      endGame();
      if (playAgain) {
        if (activePlayers().length >= MINP) doodleStart();
        else toast('Need at least ' + MINP + ' players');
      }
    }
  }

  // ================================================================== OTHER TVs IN THE ROOM
  // A friend's TV can join an online room. It shows the same screen as this TV and its remote works here too.
  // This TV stays the one that runs the game: it sends a picture of its screen, and the other TV sends its keys back.
  var screens = {}; // pid -> { ck: the drawings that TV already has }
  var snapT = null;
  var lastBase = '';
  function isScreenPid(pid) { return pid.indexOf('scr-') === 0; }
  function screenCount() { var n = 0; for (var k in screens) if (screens.hasOwnProperty(k)) n++; return n; }

  function screenPicture() {
    if (scene.name === 'update') return '<div class="screen"><h1>One moment…</h1></div>';
    if (scene.name === 'menu') return menuHtml(true);
    return $app.innerHTML;
  }
  // The reveal paints drawings on canvases, so those travel as strokes. They are only sent when they change.
  function revCanvases() {
    if (scene.name !== 'dReveal' || !D || !D.rev) return { ck: '', cv: null };
    var r = D.rev;
    var seq = revSeq(D.chains[r.c]);
    var it = seq[r.shown - 1];
    var cv = { st: it.k === 'draw' ? it.strokes : null, th: {} };
    for (var i = 0; i < r.shown; i++) if (seq[i].k === 'draw') cv.th[i] = seq[i].strokes;
    return { ck: r.c + ':' + r.shown + ':' + r.ctr, cv: cv };
  }
  function snapBase() {
    return { t: 'scr', sc: scene.name, html: screenPicture(), ov: overlayOpen ? $overlay.innerHTML : '', tn: tuneFor(scene.name), hu: CC.Music.state().tempo > 1, code: online.code };
  }
  function sendSnap(pid, base) {
    var st = screens[pid];
    if (!st) return;
    var m = base || snapBase();
    var rc = revCanvases();
    var out = {};
    for (var k in m) if (m.hasOwnProperty(k)) out[k] = m[k];
    out.ck = rc.ck;
    if (rc.cv && st.ck !== rc.ck) out.cv = rc.cv;
    st.ck = rc.ck;
    send(pid, out);
  }
  function snapAll() {
    if (!screenCount()) return;
    var base = snapBase();
    var key = JSON.stringify(base);
    if (key === lastBase) return;
    lastBase = key;
    for (var pid in screens) if (screens.hasOwnProperty(pid)) sendSnap(pid, base);
  }
  function queueSnap() {
    if (snapT || !screenCount()) return;
    snapT = setTimeout(function () { snapT = null; snapAll(); }, 120);
  }
  try {
    var mo = new MutationObserver(queueSnap);
    var mopts = { childList: true, subtree: true, characterData: true, attributes: true };
    mo.observe($app, mopts);
    mo.observe($overlay, mopts);
  } catch (e) { /* a very old WebView: the other TV still follows each 250 ms tick */ }

  function onScreenLine(src, type, pid, payload) {
    if (src !== 'relay') return;
    if (type === 'J') { screens[pid] = { ck: '' }; sendSnap(pid); }
    else if (type === 'L') { delete screens[pid]; }
    else if (type === 'M') {
      var m;
      try { m = JSON.parse(payload); } catch (e) { return; }
      if (!m || m.t !== 'k') return;
      if (!screens[pid]) { screens[pid] = { ck: '' }; sendSnap(pid); }
      screenKey(String(m.k));
    }
  }
  function screenKey(k) {
    if (['left', 'right', 'up', 'down', 'ok', 'back'].indexOf(k) < 0) return;
    if (scene.name === 'update') return;
    if (scene.name === 'menu') {
      if (k === 'up' || k === 'back') return; // the buttons along the top of the menu and quitting the app belong to this TV
      if (menuFocus < 0) menuFocus = 0; // this TV's cursor was left on one of them: back to the games
    }
    handleKey(k);
  }

  // ---- this TV joins somebody else's room
  var scr = { on: false, code: '', pid: '', ws: null, up: false, hostUp: false, everUp: false, snap: null, shown: '', cv: null, replay: false, tn: '', retryT: null, pingT: null, joinT: null, tries: 0, badge: null };
  var ROOM_ERR = { none: 'No game with that code. Check the letters!', full: 'That game is full.', closed: 'That game has ended.', bad: 'That does not look like a game code.', fast: 'Too many tries. Wait a moment.' };

  function openJoin() { if (RELAY) go('joinRoom', { code: '', f: 0, msg: '' }); }
  function screenJoin(code) {
    if (online.on) onlineStop(); // this TV is not hosting while it joins another game
    screenClose();
    scr.on = true;
    scr.code = code;
    scr.pid = 'scr-' + randomText(8, KEY_CHARS);
    scr.everUp = false;
    scr.tries = 0;
    scr.tn = '';
    scr.joinT = setTimeout(function () { if (scr.on && !scr.snap) screenFail('Could not reach that game. Check the internet and the letters.'); }, 12000);
    screenConnect();
    scene.data.msg = 'Joining…';
    render();
  }
  function screenClose() {
    scr.on = false;
    clearTimeout(scr.retryT);
    clearTimeout(scr.joinT);
    clearInterval(scr.pingT);
    var w = scr.ws;
    scr.ws = null;
    scr.up = false;
    scr.hostUp = false;
    scr.snap = null;
    scr.shown = '';
    scr.cv = null;
    if (w) { w.onclose = null; try { w.close(); } catch (e) { /* ignore */ } }
    if (scr.badge && scr.badge.parentNode) scr.badge.parentNode.removeChild(scr.badge);
    scr.badge = null;
    if (!overlayOpen) { $overlay.className = ''; $overlay.innerHTML = ''; }
    $fx.innerHTML = '';
    CC.Music.hurry(false);
  }
  function screenFail(msg) {
    var code = scr.code;
    screenClose();
    go('joinRoom', { code: code, f: 25, msg: msg });
  }
  function screenLeave() { screenClose(); go('menu'); }
  function screenBack() {
    if (!scr.snap || !scr.up || !scr.hostUp || scr.snap.sc === 'menu') screenLeave();
    else screenSend('back');
  }
  function joinBack() {
    var d = scene.data;
    if (scr.on) { screenClose(); d.msg = ''; render(); return; }
    if (d.code.length) { d.code = d.code.slice(0, -1); d.msg = ''; render(); }
    else go('menu');
  }
  function screenConnect() {
    if (!scr.on) return;
    var w;
    try { w = new WebSocket((relayLocal() ? 'ws://' : 'wss://') + RELAY + '/ws?role=player&room=' + scr.code + '&pid=' + scr.pid); } catch (e) { screenRetry(); return; }
    scr.ws = w;
    w.onopen = function () {
      if (w !== scr.ws) return;
      scr.up = true;
      scr.tries = 0;
      clearInterval(scr.pingT);
      scr.pingT = setInterval(function () { try { w.send('#ping'); } catch (e) { /* ignore */ } }, 25000);
      screenBadge();
    };
    w.onmessage = function (ev) { if (w === scr.ws) onScreenData(String(ev.data)); };
    w.onclose = function () {
      if (w !== scr.ws) return;
      scr.ws = null;
      scr.up = false;
      clearInterval(scr.pingT);
      screenBadge();
      screenRetry();
    };
    w.onerror = function () { };
  }
  function screenRetry() {
    if (!scr.on) return;
    clearTimeout(scr.retryT);
    scr.tries++;
    scr.retryT = setTimeout(screenConnect, Math.min(5000, 700 * scr.tries));
  }
  function onScreenData(line) {
    if (line.charAt(0) === '#') {
      if (line === '#host:up') { scr.hostUp = true; scr.everUp = true; screenBadge(); }
      else if (line === '#host:down') { scr.hostUp = false; screenBadge(); }
      else if (line.indexOf('#room:') === 0) {
        var why = line.slice(6);
        if (why === 'none' && scr.everUp) return; // the relay restarted: keep trying
        if (ROOM_ERR[why]) screenFail(ROOM_ERR[why]);
      }
      return;
    }
    var m;
    try { m = JSON.parse(line); } catch (e) { return; }
    if (m && m.t === 'scr') onSnap(m);
    else if (m && m.t === 'toast' && scene.name === 'screen') toast(String(m.m));
  }
  function onSnap(m) {
    var prev = scr.snap;
    scr.snap = m;
    scr.everUp = true;
    clearTimeout(scr.joinT);
    if (scene.name === 'joinRoom') go('screen');
    else if (scene.name === 'screen') applySnap(prev);
  }
  function screenBadge() {
    if (!scr.on || !scr.snap) return;
    if (!scr.badge) { scr.badge = document.createElement('div'); scr.badge.id = 'rbadge'; document.body.appendChild(scr.badge); }
    scr.badge.textContent = '🤝 ' + scr.code + (!scr.up ? ' · reconnecting…' : !scr.hostUp ? ' · waiting for the host TV…' : '');
  }
  function applySnap(prev) {
    var m = scr.snap;
    if (!m) return;
    if (m.cv) { scr.cv = m.cv; scr.replay = true; }
    if (m.html !== scr.shown) {
      if (cancelReplay) { cancelReplay(); cancelReplay = null; }
      $app.innerHTML = m.html;
      scr.shown = m.html;
      paintScreenCanvases();
    }
    $overlay.className = m.ov ? 'show' : '';
    $overlay.innerHTML = m.ov || '';
    if (m.tn !== scr.tn) { scr.tn = m.tn; CC.Music.play(m.tn); }
    CC.Music.hurry(!!m.hu);
    if (m.sc === 'dResult' && (!prev || prev.sc !== 'dResult')) { CC.Music.fanfare(); confetti(); }
    if (prev && prev.sc === 'dResult' && m.sc !== 'dResult') $fx.innerHTML = '';
    screenBadge();
  }
  function paintScreenCanvases() {
    var cv = scr.cv;
    if (!cv) return;
    var cvs = $app.getElementsByTagName('canvas');
    for (var k = 0; k < cvs.length; k++) {
      var th = cvs[k].getAttribute('data-th');
      if (th !== null && cv.th && cv.th[th]) CC.paint(cvs[k], cv.th[th], 1);
    }
    var sc = byId('stagecv');
    if (sc && cv.st) {
      if (scr.replay) cancelReplay = CC.replay(sc, cv.st, Math.max(1500, Math.min(4500, CC.countPoints(cv.st) * 7)));
      else CC.paint(sc, cv.st, 1);
    }
    scr.replay = false;
  }
  function screenSend(k) {
    if (scr.ws && scr.up) { try { scr.ws.send(JSON.stringify({ t: 'k', k: k })); } catch (e) { /* ignore */ } }
  }
  scenes.screen = {
    render: function () { scr.shown = ''; applySnap(null); },
    key: function (k) { screenSend(k); }
  };

  // type the 5 letter code with the remote: 24 letters in 6 columns, then Delete and Join
  scenes.joinRoom = {
    render: function () {
      var d = scene.data;
      var slots = '';
      for (var i = 0; i < 5; i++) slots += '<div class="slot' + (i === d.code.length ? ' cur' : '') + '">' + esc(d.code.charAt(i)) + '</div>';
      var keys = '';
      for (var j = 0; j < CODE_CHARS.length; j++) keys += '<div class="k' + (d.f === j ? ' focus' : '') + '" data-i="' + j + '">' + CODE_CHARS.charAt(j) + '</div>';
      $app.innerHTML = '<div class="screen joinroom"><h1>🤝 Join a game</h1><p>Type the 5 letter code from your friend\'s TV</p>' +
        '<div class="codeslots">' + slots + '</div><div class="msg">' + esc(d.msg || '') + '</div><div class="kbd">' + keys + '</div>' +
        '<div class="krow"><div class="k wide' + (d.f === 24 ? ' focus' : '') + '" data-i="24">⌫ Delete</div><div class="k wide' + (d.f === 25 ? ' focus' : '') + '" data-i="25">✅ Join</div></div>' +
        '<div class="hint">◀ ▶ ▲ ▼ move · <b>OK</b> pick · <b>BACK</b> delete a letter or go back</div></div>';
    },
    key: function (k) {
      var d = scene.data;
      var f = d.f;
      if (k === 'ok') { this.pick(f); return; }
      if (f < 24) {
        if (k === 'left' && f % 6 > 0) f--;
        else if (k === 'right' && f % 6 < 5) f++;
        else if (k === 'up' && f >= 6) f -= 6;
        else if (k === 'down') f = f < 18 ? f + 6 : (f % 6 < 3 ? 24 : 25);
      } else if (f === 24) {
        if (k === 'right') f = 25;
        else if (k === 'up') f = 19;
      } else {
        if (k === 'left') f = 24;
        else if (k === 'up') f = 22;
      }
      d.f = f;
      render();
    },
    pick: function (f) {
      var d = scene.data;
      d.msg = '';
      if (scr.on) return; // already joining
      if (f < 24) {
        if (d.code.length < 5) { d.code += CODE_CHARS.charAt(f); if (d.code.length === 5) d.f = 25; }
      } else if (f === 24) d.code = d.code.slice(0, -1);
      else if (d.code.length === 5) { screenJoin(d.code); return; }
      else d.msg = 'Type all 5 letters first';
      render();
    },
    click: function (i) { scene.data.f = i; this.pick(i); }
  };

  // ------------------------------------------------------------------ go!
  window.cc = {
    onBack: onBack,
    key: handleKey,
    // read-only peek used by the automated tests
    peek: function () {
      return { scene: scene.name, update: U ? U.s : null, menuFocus: menuFocus, players: players.length, screens: screenCount(), join: scene.name === 'joinRoom' ? { code: scene.data.code, f: scene.data.f, msg: scene.data.msg } : null, tv2: { on: scr.on, up: scr.up, hostUp: scr.hostUp, sc: scr.snap ? scr.snap.sc : null }, doodle: D ? { step: D.step, phase: D.phase, S: D.S, N: D.N, kind: D.kind, give: D.give, ps: D.ps.map(function (q) { return q.pid; }), skips: Object.keys(D.skips).length, owners: D.chains.map(function (c) { return c.start; }), prompts: D.chains.map(function (c) { return c.items[0].t; }) } : null, deck: promptDeck.state(), music: CC.Music.state(), musicCfg: cfg.music, active: activePlayers().length, online: { relay: RELAY, on: online.on, state: online.state, code: online.code, ready: online.ready }, via: via };
    }
  };
  pollUpdate(); // know about a waiting update before the first menu is drawn
  CC.Music.play('menu');
  render();
  connect();
  pollInfo();
  setInterval(pollInfo, 5000);
})();
