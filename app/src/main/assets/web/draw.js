// Drawing helpers shared by the TV (replaying drawings) and phones (making them).
// A drawing is an array of strokes: { c: colourIndex, w: lineWidth, p: [x1, y1, x2, y2, ...] }
// Coordinates live on a fixed 1000 x 750 board, so it looks the same on any screen.
(function () {
  var CC = (window.CC = window.CC || {});
  CC.DW = 1000;
  CC.DH = 750;
  CC.PAPER = '#fffdf5';
  // last colour is the rubber: it paints in paper colour
  CC.PEN = ['#222222', '#e63946', '#ff8a3d', '#ffd23f', '#2ecc71', '#1d9bf0', '#8b5cf6', '#ff4fa3', '#8d5a3b', '#fffdf5'];
  CC.RUBBER = 9;
  CC.SIZES = [6, 14, 30];

  CC.countPoints = function (strokes) {
    var n = 0;
    for (var i = 0; i < strokes.length; i++) n += strokes[i].p.length / 2;
    return n;
  };

  // Paint the first `frac` (0..1) of a drawing onto a canvas. frac = 1 paints everything.
  CC.paint = function (canvas, strokes, frac) {
    var ctx = canvas.getContext('2d');
    var w = canvas.width;
    var h = canvas.height;
    var s = w / CC.DW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = CC.PAPER;
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    var budget = frac >= 1 || frac == null ? Infinity : Math.floor(CC.countPoints(strokes) * frac);
    for (var i = 0; i < strokes.length && budget > 0; i++) {
      var st = strokes[i];
      var pts = st.p;
      var n = Math.min(pts.length / 2, budget);
      budget -= n;
      var colour = CC.PEN[st.c] || CC.PEN[0];
      var lw = Math.max(1, (st.w || 8) * s);
      if (n <= 1 || (n === 2 && pts[0] === pts[2] && pts[1] === pts[3])) {
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.arc(pts[0] * s, pts[1] * s, lw / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.strokeStyle = colour;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(pts[0] * s, pts[1] * s);
      for (var k = 1; k < n; k++) ctx.lineTo(pts[k * 2] * s, pts[k * 2 + 1] * s);
      ctx.stroke();
    }
  };

  // Animate a drawing being drawn. Returns a function that cancels the animation.
  CC.replay = function (canvas, strokes, ms, done) {
    var total = CC.countPoints(strokes);
    if (total === 0) {
      CC.paint(canvas, strokes, 1);
      if (done) setTimeout(done, 0);
      return function () {};
    }
    var start = null;
    var stopped = false;
    function frame(ts) {
      if (stopped) return;
      if (start === null) start = ts;
      var f = Math.min(1, (ts - start) / ms);
      CC.paint(canvas, strokes, f);
      if (f < 1) requestAnimationFrame(frame);
      else if (done) done();
    }
    requestAnimationFrame(frame);
    return function () { stopped = true; };
  };

  // Keep a stroke list sane: whole numbers, in range, and not enormous.
  CC.sanitizeStrokes = function (strokes) {
    var out = [];
    if (!Array.isArray(strokes)) return out;
    var total = 0;
    for (var i = 0; i < strokes.length && out.length < 400; i++) {
      var st = strokes[i];
      if (!st || !Array.isArray(st.p) || st.p.length < 2) continue;
      var p = [];
      for (var k = 0; k + 1 < st.p.length && total < 12000; k += 2) {
        var x = +st.p[k];
        var y = +st.p[k + 1];
        if (isNaN(x) || isNaN(y)) continue;
        p.push(Math.max(0, Math.min(CC.DW, Math.round(x))), Math.max(0, Math.min(CC.DH, Math.round(y))));
        total++;
      }
      if (p.length < 2) continue;
      var c = st.c | 0;
      if (c < 0 || c >= CC.PEN.length) c = 0;
      var w = st.w | 0;
      if (w < 2 || w > 60) w = 8;
      out.push({ c: c, w: w, p: p });
    }
    return out;
  };
})();
