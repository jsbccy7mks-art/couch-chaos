// Couch Chaos - phone / tablet controller. The TV decides what this screen shows;
// this page just draws what it is told to and sends back what the player does.
(function () {
  'use strict';
  var CC = window.CC;
  var $v = document.getElementById('v');
  var $top = document.getElementById('top');
  var $banner = document.getElementById('banner');

  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function lget(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lset(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function sget(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sset(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  // Each browser tab is its own player, and a refresh keeps the same identity.
  var pid = sget('cc_pid') || (location.search.match(/[?&]pid=([A-Za-z0-9_-]{1,40})/) || [])[1];
  if (!pid) pid = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  sset('cc_pid', pid);

  // The tab's own identity lives in sessionStorage (so a refresh keeps it); localStorage only remembers
  // the last choices to pre-fill the join form next time.
  var profile = { name: '', av: '', lvl: '' };
  var joined = false;
  try {
    var tabP = JSON.parse(sget('cc_tab') || 'null');
    if (tabP && typeof tabP === 'object' && tabP.lvl && sget('cc_joined') === '1') { profile = tabP; joined = true; }
    else {
      var sp = JSON.parse(lget('cc_profile') || 'null');
      if (sp && typeof sp === 'object') profile = sp;
    }
  } catch (e) { /* first visit */ }

  // When this page came from the online relay (not from the TV itself) it first asks which room to join.
  var ONLINE = !!window.CC_ONLINE;
  var ROOM = '';
  if (ONLINE) {
    ROOM = ((location.search.match(/[?&]room=([A-Za-z0-9]{4,8})/) || [])[1] || sget('cc_room') || '').toUpperCase();
    if (ROOM) sset('cc_room', ROOM);
  }
  var noRetry = false;
  var everUp = false; // the TV has been there at some point since this page opened

  // ------------------------------------------------------------------ connection
  var ws = null;
  var open = false;
  var hostUp = false;
  var retryDelay = 700;
  var retryT = null;

  function updateBanner() {
    var msg = noRetry ? '' : (!open ? 'Reconnecting…' : (!hostUp ? 'Waiting for the TV…' : ''));
    $banner.textContent = msg;
    $banner.className = msg ? 'show' : '';
  }
  function connect() {
    clearTimeout(retryT);
    var sock;
    try {
      sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?role=player' +
        (ONLINE ? '&room=' + encodeURIComponent(ROOM) : '') + '&pid=' + encodeURIComponent(pid));
    } catch (e) { scheduleRetry(); return; }
    ws = sock;
    sock.onopen = function () {
      if (sock !== ws) return;
      open = true;
      retryDelay = 700;
      updateBanner();
      if (joined) hello();
    };
    sock.onmessage = function (ev) { if (sock === ws) onMsg(String(ev.data)); };
    sock.onclose = function () {
      if (sock !== ws) return;
      open = false;
      hostUp = false;
      updateBanner();
      if (!noRetry) scheduleRetry();
    };
    sock.onerror = function () { };
  }
  function scheduleRetry() {
    if (noRetry) return;
    clearTimeout(retryT);
    retryT = setTimeout(connect, retryDelay);
    retryDelay = Math.min(4000, Math.round(retryDelay * 1.5));
  }
  function send(o) {
    if (open && ws) {
      try { ws.send(JSON.stringify(o)); return true; } catch (e) { /* fall through */ }
    }
    return false;
  }
  function hello() { send({ t: 'hello', name: profile.name, av: profile.av, lvl: profile.lvl }); }

  if (ONLINE) {
    setInterval(function () { if (open && ws) { try { ws.send('#ping'); } catch (e) { /* ignore */ } } }, 25000);
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !open) { retryDelay = 700; connect(); }
  });

  function onMsg(s) {
    if (s === '#pong') return;
    if (s.indexOf('#room:') === 0) { onRoomLine(s.slice(6)); return; }
    if (s === '#host:up') { hostUp = true; everUp = true; updateBanner(); if (joined) hello(); return; }
    if (s === '#host:down') { hostUp = false; updateBanner(); return; }
    var m;
    try { m = JSON.parse(s); } catch (e) { return; }
    if (!m || !m.t) return;
    switch (m.t) {
      case 'me':
        profile.av = m.av;
        profile.name = m.name;
        lset('cc_profile', JSON.stringify(profile));
        sset('cc_tab', JSON.stringify(profile));
        drawTop();
        break;
      case 'wait': viewWait(m); break;
      case 'draw': viewDraw(m); break;
      case 'text': viewText(m); break;
      case 'timeup': onTimeup(m); break;
      case 'actor': viewActor(m); break;
      case 'rev': viewRev(m); break;
      case 'vote': viewVote(m); break;
      case 'full': viewFull(); break;
      case 'rejoin': if (joined) hello(); else viewJoin(); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ shared bits
  var cur = { kind: 'none' };
  var timerT = null;
  var endAt = 0;
  var onResize = null;

  function drawTop() {
    var title = 'Couch Chaos' + (ONLINE && ROOM ? ' · ' + esc(ROOM) : '');
    if (!joined) { $top.innerHTML = '<span></span><span>' + title + '</span>'; return; }
    $top.innerHTML = '<span class="me"><span class="av">' + esc(profile.av) + '</span><span>' + esc(profile.name) + '</span></span><span>' + title + '</span>';
  }
  function cleanup() {
    clearInterval(timerT);
    timerT = null;
    onResize = null;
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
  }
  function show(html) { $v.innerHTML = html; }
  window.addEventListener('resize', function () { if (onResize) onResize(); });

  function startTimer(secs) {
    endAt = Date.now() + secs * 1000;
    clearInterval(timerT);
    timerT = setInterval(tickTimer, 250);
    tickTimer();
  }
  function tickTimer() {
    var left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
    var el = byId('pt');
    if (el) {
      if (el.textContent !== String(left)) el.textContent = left;
      el.className = 'pt' + (left <= 10 ? ' low' : '');
    }
    if (left <= 0) {
      clearInterval(timerT);
      timerT = null;
      if (cur.kind === 'draw' && !cur.submitted) submitDraw();
      else if (cur.kind === 'text' && !cur.submitted) submitText(true);
    }
  }
  function onTimeup(m) {
    if (cur.step !== m.step || cur.submitted) return;
    if (cur.kind === 'draw') submitDraw();
    else if (cur.kind === 'text') submitText(true);
  }
  function speak(text) {
    try {
      if (!window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-GB';
      u.rate = 0.9;
      window.speechSynthesis.speak(u);
    } catch (e) { /* no voice available */ }
  }

  // ------------------------------------------------------------------ views
  function viewWait(m) {
    cleanup();
    cur = { kind: 'wait' };
    show('<div class="wait"><div class="e">' + esc(m.e || '⏳') + '</div><div class="m">' + esc(m.msg || '') + '</div><div class="s">' + esc(m.sub || '') + '</div></div>');
  }

  // ---- online: which room?
  var ROOM_TEXT = {
    none: "We couldn't find that room. Check the code on the TV and try again.",
    full: 'That room is full.',
    closed: 'That game has ended.',
    bad: "That code doesn't look right.",
    fast: 'Connection problem. Please try again.',
    big: 'Connection problem. Please try again.'
  };
  function onRoomLine(what) {
    if (what === 'ok') return;
    if (!ONLINE) return;
    if (what === 'none' && everUp) return; // the room is being set up again (the relay restarted): keep trying
    leaveRoom(ROOM_TEXT[what] || 'Something went wrong. Please try again.');
  }
  function leaveRoom(msg) {
    noRetry = true;
    clearTimeout(retryT);
    open = false;
    hostUp = false;
    try { if (ws) ws.close(); } catch (e) { /* ignore */ }
    ROOM = '';
    try { sessionStorage.removeItem('cc_room'); sessionStorage.removeItem('cc_joined'); } catch (e) { /* ignore */ }
    joined = false;
    $banner.className = '';
    viewRoom(msg);
  }
  function viewRoom(err) {
    cleanup();
    cur = { kind: 'room' };
    drawTop();
    show('<div class="join"><div class="logo"><b>COUCH</b><i>CHAOS</i></div>' +
      '<label>Room code</label><input id="rc" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Code from the TV">' +
      '<small>The TV shows a code like ABCDE when it is playing online.</small>' +
      (err ? '<div class="roomerr" id="rerr">' + esc(err) + '</div>' : '') +
      '<button class="big" id="goroom">Join this room</button></div>');
    var inp = byId('rc');
    function go() {
      var v = inp.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (v.length < 4) { inp.focus(); return; }
      ROOM = v;
      sset('cc_room', ROOM);
      noRetry = false;
      retryDelay = 700;
      $v.onclick = null;
      drawTop();
      viewJoin();
      connect();
    }
    byId('goroom').onclick = go;
    inp.onkeydown = function (e) { if (e.key === 'Enter') go(); };
    inp.oninput = function () { inp.value = inp.value.toUpperCase(); };
  }

  function viewFull() {
    cleanup();
    cur = { kind: 'full' };
    show('<div class="wait"><div class="e">🚪</div><div class="m">The game is full</div><div class="s">8 players is the limit. Try again in a moment!</div><button class="big yellow" id="again">Try again</button></div>');
    byId('again').onclick = function () { hello(); };
  }

  function viewJoin() {
    cleanup();
    cur = { kind: 'join' };
    drawTop();
    var sel = { av: profile.av || CC.AVATARS[Math.floor(Math.random() * CC.AVATARS.length)], lvl: profile.lvl || '' };
    var avs = '';
    CC.AVATARS.forEach(function (a) { avs += '<button data-av="' + a + '">' + a + '</button>'; });
    var lvs = '';
    ['l', 'k', 'a'].forEach(function (id) {
      var L = CC.LEVELS[id];
      lvs += '<button data-lv="' + id + '"><span class="e">' + L.emoji + '</span><span>' + L.name + '<small>' + L.hint + '</small></span></button>';
    });
    show('<div class="join"><div class="logo"><b>COUCH</b><i>CHAOS</i></div>' +
      '<label>Your name</label><input id="nm" maxlength="12" autocomplete="off" placeholder="Name (or two, like Mia &amp; Dad)" value="' + esc(profile.name) + '">' +
      '<small>Sharing one device? Put both names in!</small>' +
      '<label>Pick your pal</label><div class="avs">' + avs + '</div>' +
      '<label>Who\'s playing?</label><div class="lvs">' + lvs + '</div>' +
      '<button class="big" id="go">Join the fun! 🎉</button></div>');
    function mark() {
      var b = $v.querySelectorAll('[data-av]');
      for (var i = 0; i < b.length; i++) b[i].className = b[i].getAttribute('data-av') === sel.av ? 'sel' : '';
      var l = $v.querySelectorAll('[data-lv]');
      for (var j = 0; j < l.length; j++) l[j].className = l[j].getAttribute('data-lv') === sel.lvl ? 'sel' : '';
      byId('go').disabled = !sel.lvl;
    }
    $v.onclick = function (e) {
      var t = e.target;
      while (t && t !== $v && !(t.getAttribute && (t.getAttribute('data-av') || t.getAttribute('data-lv') || t.id === 'go'))) t = t.parentNode;
      if (!t || t === $v) return;
      if (t.getAttribute('data-av')) { sel.av = t.getAttribute('data-av'); mark(); }
      else if (t.getAttribute('data-lv')) { sel.lvl = t.getAttribute('data-lv'); mark(); }
      else if (t.id === 'go' && sel.lvl) {
        profile = { name: byId('nm').value.replace(/[<>]/g, '').trim().slice(0, 12) || 'Player', av: sel.av, lvl: sel.lvl };
        lset('cc_profile', JSON.stringify(profile));
        sset('cc_tab', JSON.stringify(profile));
        sset('cc_joined', '1');
        joined = true;
        $v.onclick = null;
        drawTop();
        viewWait({ e: '⏳', msg: 'Joining…', sub: '' });
        hello();
      }
    };
    mark();
  }

  // ---- drawing
  function fitCanvas(wrapId, cv, strokes, reserveId) {
    var bw = byId(wrapId);
    if (!bw || !cv) return;
    cv.style.width = '1px';
    cv.style.height = '1px';
    var reserve = reserveId && byId(reserveId) ? byId(reserveId).offsetHeight + 12 : 0;
    var w = Math.floor(Math.min(bw.clientWidth - 8, (bw.clientHeight - reserve - 8) * 4 / 3));
    if (w < 60) w = 60;
    var h = Math.floor(w * 3 / 4);
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    CC.paint(cv, strokes, 1);
  }

  function viewDraw(m) {
    cleanup();
    cur = { kind: 'draw', step: m.step, submitted: false, strokes: [], colour: 0, size: 1, active: null, clearArmed: false };
    var prompt;
    if (m.big) prompt = '<div class="prompt bigemoji">' + esc(m.txt) + '</div>';
    else prompt = '<div class="prompt">' + (m.e ? '<span class="em">' + esc(m.e) + '</span>' : '') + esc(m.txt) + (m.skip ? '<button class="skip" id="skip">🔄 Skip</button>' : '') + '<button class="say" id="say">🔊</button></div>';
    var cols = '';
    CC.PEN.forEach(function (c, i) {
      if (i !== CC.RUBBER) cols += '<button data-c="' + i + '" style="background:' + c + '"></button>';
    });
    var sizes = '';
    CC.SIZES.forEach(function (s, i) {
      var d = 6 + i * 8;
      sizes += '<button class="sz" data-s="' + i + '"><i style="width:' + d + 'px;height:' + d + 'px"></i></button>';
    });
    show('<div class="hdr">' + prompt + '<div class="pt" id="pt">' + Math.round(m.left || m.secs) + '</div></div>' +
      '<div class="boardwrap" id="bw"><canvas class="board" id="cv"></canvas>' +
      '<div class="tools" id="tl"><div class="cols" id="cols">' + cols + '</div><div class="row2">' + sizes +
      '<button class="rub" data-c="' + CC.RUBBER + '">🧽</button><button id="undo">↩️</button><button id="clear">🗑️</button></div></div></div>' +
      '<button class="big" id="done">Done ✓</button>');
    var cv = byId('cv');
    onResize = function () { fitCanvas('bw', cv, cur.strokes, 'tl'); };
    onResize();
    startTimer(m.left || m.secs);
    var say = byId('say');
    if (say) say.onclick = function () { speak(m.txt); };
    // One skip per game: swaps the idea for a new one (the TV sends a fresh drawing screen back).
    var skipBtn = byId('skip');
    if (skipBtn) {
      var skipArmed = false;
      skipBtn.onclick = function () {
        if (cur.submitted) return;
        if (cur.strokes.length && !skipArmed) {
          skipArmed = true;
          skipBtn.textContent = 'Sure?';
          setTimeout(function () { skipArmed = false; skipBtn.textContent = '🔄 Skip'; }, 2200);
          return;
        }
        skipBtn.disabled = true;
        if (!send({ t: 'skip', step: cur.step })) skipBtn.disabled = false;
      };
    }

    function markTools() {
      var c = $v.querySelectorAll('[data-c]');
      for (var i = 0; i < c.length; i++) c[i].className = c[i].className.replace(' sel', '') + (+c[i].getAttribute('data-c') === cur.colour ? ' sel' : '');
      var s = $v.querySelectorAll('[data-s]');
      for (var j = 0; j < s.length; j++) s[j].className = 'sz' + (+s[j].getAttribute('data-s') === cur.size ? ' sel' : '');
    }
    markTools();
    byId('tl').onclick = function (e) {
      var t = e.target.closest ? e.target.closest('button') : e.target;
      if (t && t.getAttribute('data-c') !== null) { cur.colour = +t.getAttribute('data-c'); markTools(); }
    };
    var sz = $v.querySelectorAll('[data-s]');
    for (var si = 0; si < sz.length; si++) {
      sz[si].onclick = function () { cur.size = +this.getAttribute('data-s'); markTools(); };
    }
    byId('undo').onclick = function () { if (cur.submitted) return; cur.strokes.pop(); CC.paint(cv, cur.strokes, 1); };
    var clearBtn = byId('clear');
    clearBtn.onclick = function () {
      if (cur.submitted) return;
      if (!cur.clearArmed) {
        cur.clearArmed = true;
        clearBtn.textContent = 'Sure?';
        setTimeout(function () { cur.clearArmed = false; clearBtn.textContent = '🗑️'; }, 2200);
        return;
      }
      cur.strokes = [];
      cur.clearArmed = false;
      clearBtn.textContent = '🗑️';
      CC.paint(cv, cur.strokes, 1);
    };
    byId('done').onclick = function () { submitDraw(); };

    // pen
    function pt(e) {
      var r = cv.getBoundingClientRect();
      return [Math.round((e.clientX - r.left) / r.width * CC.DW), Math.round((e.clientY - r.top) / r.height * CC.DH)];
    }
    function seg(a, i) {
      var ctx = cv.getContext('2d');
      var s = cv.width / CC.DW;
      ctx.strokeStyle = CC.PEN[a.c];
      ctx.lineWidth = a.w * s;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(a.p[i] * s, a.p[i + 1] * s);
      ctx.lineTo(a.p[i + 2] * s, a.p[i + 3] * s);
      ctx.stroke();
    }
    cv.addEventListener('pointerdown', function (e) {
      if (cur.submitted || CC.countPoints(cur.strokes) > 11000) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      var p = pt(e);
      var rub = cur.colour === CC.RUBBER;
      cur.active = { c: cur.colour, w: CC.SIZES[cur.size] * (rub ? 2 : 1), p: [p[0], p[1]] };
      cur.strokes.push(cur.active);
      var ctx = cv.getContext('2d');
      var s = cv.width / CC.DW;
      ctx.fillStyle = CC.PEN[cur.active.c];
      ctx.beginPath();
      ctx.arc(p[0] * s, p[1] * s, cur.active.w * s / 2, 0, Math.PI * 2);
      ctx.fill();
    });
    cv.addEventListener('pointermove', function (e) {
      var a = cur.active;
      if (!a) return;
      e.preventDefault();
      var p = pt(e);
      var n = a.p.length;
      var dx = p[0] - a.p[n - 2];
      var dy = p[1] - a.p[n - 1];
      if (dx * dx + dy * dy < 9) return;
      if (CC.countPoints(cur.strokes) > 11000) return;
      a.p.push(p[0], p[1]);
      seg(a, n - 2);
    });
    function up() { cur.active = null; }
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function submitDraw() {
    if (cur.kind !== 'draw' || cur.submitted) return;
    cur.submitted = true;
    cur.active = null;
    if (!send({ t: 'submit', step: cur.step, d: cur.strokes })) {
      cur.submitted = false; // connection blip: let them tap Done again
      return;
    }
    clearInterval(timerT);
    viewWaitKeep({ e: '✅', msg: 'Sent!', sub: 'Waiting for the others…' });
  }
  // like viewWait, but keeps `cur` so a late "timeup" from the TV is ignored cleanly
  function viewWaitKeep(m) {
    var keep = cur;
    viewWait(m);
    cur = { kind: 'wait', step: keep.step, submitted: true };
  }

  // ---- guessing
  function viewText(m) {
    cleanup();
    cur = { kind: 'text', step: m.step, submitted: false, emoji: !!m.emoji, picked: [] };
    var input;
    if (m.emoji) {
      var grid = '';
      CC.EMOJI.forEach(function (e) { grid += '<button data-e="' + e + '">' + e + '</button>'; });
      input = '<div class="picked" id="picked"><span class="ph">Tap up to 3 pictures</span></div><div class="emo" id="emo">' + grid + '</div>';
    } else {
      input = '<div class="ans"><input id="ans" maxlength="60" autocomplete="off" autocapitalize="sentences" placeholder="What is it?"></div>';
    }
    show('<div class="hdr"><div class="prompt">🤔 What is this a drawing of?</div><div class="pt" id="pt">' + Math.round(m.left || m.secs) + '</div></div>' +
      '<div class="peek" id="pk"><canvas id="cv"></canvas></div>' + input + '<button class="big" id="done">Done ✓</button>');
    var cv = byId('cv');
    onResize = function () { fitCanvas('pk', cv, m.strokes || []); };
    onResize();
    startTimer(m.left || m.secs);
    if (m.emoji) {
      var picked = byId('picked');
      var draw = function () {
        picked.innerHTML = cur.picked.length ? cur.picked.join(' ') + ' <button id="bk" style="font-size:22px;padding:4px 10px;margin-left:8px">⌫</button>' : '<span class="ph">Tap up to 3 pictures</span>';
        var bk = byId('bk');
        if (bk) bk.onclick = function () { cur.picked.pop(); draw(); };
      };
      byId('emo').onclick = function (e) {
        var t = e.target;
        if (t && t.getAttribute && t.getAttribute('data-e') && cur.picked.length < 3 && !cur.submitted) {
          cur.picked.push(t.getAttribute('data-e'));
          draw();
        }
      };
    } else {
      var ans = byId('ans');
      ans.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submitText(false); } });
    }
    byId('done').onclick = function () { submitText(false); };
  }

  function submitText(auto) {
    if (cur.kind !== 'text' || cur.submitted) return;
    var d = cur.emoji ? cur.picked.join('') : byId('ans').value;
    if (!auto && !String(d).replace(/\s/g, '')) {
      var f = byId(cur.emoji ? 'picked' : 'ans');
      if (f && f.focus) f.focus();
      return;
    }
    cur.submitted = true;
    if (!send({ t: 'submit', step: cur.step, d: d })) {
      cur.submitted = false;
      return;
    }
    clearInterval(timerT);
    viewWaitKeep({ e: '✅', msg: 'Sent!', sub: 'Waiting for the others…' });
  }

  // ---- Act It Out
  function viewActor(m) {
    cleanup();
    cur = { kind: 'act', phase: m.phase };
    if (m.phase === 'ready') {
      show('<div class="actcard"><h2>🎭 Your turn!</h2><div class="shh">Turn ' + m.n + ' of ' + m.of + '</div>' +
        '<div class="wait" style="flex:none"><div class="s">Make sure nobody else can see your screen, then tap the button. The timer starts straight away!</div></div>' +
        '<button class="big" id="show">Show my word 👀</button></div>');
      byId('show').onclick = function () { send({ t: 'act', a: 'ready' }); };
    } else if (m.phase === 'acting') {
      show('<div class="hdr"><div class="prompt" style="background:#fffdf5">🤫 Shhh! Act it out!</div><div class="pt" id="pt">' + Math.round(m.left) + '</div></div>' +
        '<div class="actcard"><div class="word">' + (m.e ? '<span class="em">' + esc(m.e) + '</span>' : '') + esc(m.txt) + '</div>' +
        (m.lvl === 'l' ? '<button id="say" class="yellow" style="font-size:24px">🔊 Read it to me</button>' : '') + '</div>' +
        '<div class="btnrow"><button class="pink" id="skip">Skip ⏭️</button><button style="background:#2ee59d" id="got">Got it! ✅</button></div>');
      startTimer(m.left);
      byId('got').onclick = function () { send({ t: 'act', a: 'got' }); };
      byId('skip').onclick = function () { send({ t: 'act', a: 'skip' }); };
      var say = byId('say');
      if (say) say.onclick = function () { speak(m.txt); };
    } else {
      show('<div class="actcard"><h2>' + (m.ok ? '🎉 Brilliant!' : '⏰ Time\'s up!') + '</h2><div class="shh">The word was</div>' +
        '<div class="word">' + (m.e ? '<span class="em">' + esc(m.e) + '</span>' : '') + esc(m.txt) + '</div></div>' +
        '<button class="big" id="next">Next turn ▶</button>');
      byId('next').onclick = function () { send({ t: 'act', a: 'next' }); };
    }
  }

  // ---- reveal and vote
  function viewRev(m) {
    cleanup();
    cur = { kind: 'rev' };
    show('<div class="wait"><div class="e">📺</div><div class="m">Watch the TV!</div><div class="s">Drawing ' + m.chain + ' of ' + m.of + '</div></div>' +
      '<button class="big yellow" id="next">Next ▶</button>');
    byId('next').onclick = function () { send({ t: 'next', at: m.at }); };
  }

  function viewVote(m) {
    cleanup();
    cur = { kind: 'vote', done: false };
    var h = '';
    m.opts.forEach(function (o) {
      h += '<button data-i="' + o.i + '"><span class="no">' + (o.i + 1) + '</span><span class="tx">' + esc(o.a) + ' ' + esc(o.l) + '</span></button>';
    });
    show('<div class="vt">🗳️ Which one was the funniest?</div><div class="opts" id="opts">' + h + '</div>');
    byId('opts').onclick = function (e) {
      var t = e.target;
      while (t && t.tagName !== 'BUTTON' && t !== this) t = t.parentNode;
      if (!t || t === this || cur.done) return;
      cur.done = true;
      send({ t: 'vote', i: +t.getAttribute('data-i') });
    };
  }

  // ------------------------------------------------------------------ go
  drawTop();
  if (ONLINE && !ROOM) { viewRoom(''); }
  else {
    if (joined) viewWait({ e: '⏳', msg: 'Joining…', sub: '' });
    else viewJoin();
    connect();
  }
})();
