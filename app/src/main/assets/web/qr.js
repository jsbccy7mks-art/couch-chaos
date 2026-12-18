// Small QR code generator (byte mode, error correction level M, versions 1-10).
// Enough for a join link such as http://192.168.1.23:8080/
// Usage: CC.qrSvg('http://...', { dark: '#000', light: '#fff', margin: 2 }) -> SVG string
(function () {
  var CC = (window.CC = window.CC || {});

  // [ecc codewords per block, [blocks, data codewords per block], ...] for level M, versions 1..10
  var M_TABLE = [
    null,
    [10, [1, 16]],
    [16, [1, 28]],
    [26, [1, 44]],
    [18, [2, 32]],
    [24, [2, 43]],
    [16, [4, 27]],
    [18, [4, 31]],
    [22, [2, 38], [2, 39]],
    [22, [3, 36], [2, 37]],
    [26, [4, 43], [1, 44]]
  ];
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  var ECC_FORMAT_BITS_M = 0;

  function dataCapacity(ver) {
    var t = M_TABLE[ver];
    var n = 0;
    for (var i = 1; i < t.length; i++) n += t[i][0] * t[i][1];
    return n;
  }

  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function rsDivisor(degree) {
    var result = [];
    for (var i = 0; i < degree - 1; i++) result.push(0);
    result.push(1);
    var root = 1;
    for (var k = 0; k < degree; k++) {
      for (var j = 0; j < result.length; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < result.length) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 2);
    }
    return result;
  }

  function rsRemainder(data, divisor) {
    var result = [];
    for (var i = 0; i < divisor.length; i++) result.push(0);
    for (var d = 0; d < data.length; d++) {
      var factor = data[d] ^ result.shift();
      result.push(0);
      for (var k = 0; k < divisor.length; k++) result[k] ^= gfMul(divisor[k], factor);
    }
    return result;
  }

  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function getBit(x, i) {
    return ((x >>> i) & 1) !== 0;
  }

  function encode(text) {
    var bytes = utf8Bytes(text);
    var ver;
    for (ver = 1; ver <= 10; ver++) {
      var countBits = ver < 10 ? 8 : 16;
      if (4 + countBits + bytes.length * 8 <= dataCapacity(ver) * 8) break;
    }
    if (ver > 10) throw new Error('QR text too long');
    var capacity = dataCapacity(ver);

    // 1. bit stream
    var bits = [];
    function put(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }
    put(4, 4); // byte mode
    put(bytes.length, ver < 10 ? 8 : 16);
    for (var b = 0; b < bytes.length; b++) put(bytes[b], 8);
    put(0, Math.min(4, capacity * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    var data = [];
    for (var i = 0; i < bits.length; i += 8) {
      var v = 0;
      for (var j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      data.push(v);
    }
    for (var pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

    // 2. split into blocks, add error correction, interleave
    var t = M_TABLE[ver];
    var eccLen = t[0];
    var blocks = [];
    var pos = 0;
    var divisor = rsDivisor(eccLen);
    for (var g = 1; g < t.length; g++) {
      for (var n = 0; n < t[g][0]; n++) {
        var d = data.slice(pos, pos + t[g][1]);
        pos += t[g][1];
        blocks.push({ data: d, ecc: rsRemainder(d, divisor) });
      }
    }
    var result = [];
    var maxData = 0;
    for (var bi = 0; bi < blocks.length; bi++) maxData = Math.max(maxData, blocks[bi].data.length);
    for (var col = 0; col < maxData; col++) {
      for (var bj = 0; bj < blocks.length; bj++) if (col < blocks[bj].data.length) result.push(blocks[bj].data[col]);
    }
    for (var ec = 0; ec < eccLen; ec++) {
      for (var bk = 0; bk < blocks.length; bk++) result.push(blocks[bk].ecc[ec]);
    }
    return { version: ver, codewords: result };
  }

  function build(text) {
    var enc = encode(text);
    var ver = enc.version;
    var size = ver * 4 + 17;
    var modules = [];
    var isFn = [];
    for (var y = 0; y < size; y++) {
      modules.push([]);
      isFn.push([]);
      for (var x = 0; x < size; x++) {
        modules[y].push(false);
        isFn[y].push(false);
      }
    }
    function setFn(x, y, dark) {
      modules[y][x] = dark;
      isFn[y][x] = true;
    }

    // timing patterns
    for (var i = 0; i < size; i++) {
      setFn(6, i, i % 2 === 0);
      setFn(i, 6, i % 2 === 0);
    }
    // finder patterns
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          var xx = cx + dx;
          var yy = cy + dy;
          if (xx >= 0 && xx < size && yy >= 0 && yy < size) setFn(xx, yy, dist !== 2 && dist !== 4);
        }
      }
    }
    finder(3, 3);
    finder(size - 4, 3);
    finder(3, size - 4);
    // alignment patterns
    var ap = ALIGN[ver];
    for (var ai = 0; ai < ap.length; ai++) {
      for (var aj = 0; aj < ap.length; aj++) {
        if ((ai === 0 && aj === 0) || (ai === 0 && aj === ap.length - 1) || (ai === ap.length - 1 && aj === 0)) continue;
        for (var dy = -2; dy <= 2; dy++) {
          for (var dx = -2; dx <= 2; dx++) setFn(ap[ai] + dx, ap[aj] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }

    function drawFormat(mask) {
      var d = (ECC_FORMAT_BITS_M << 3) | mask;
      var rem = d;
      for (var k = 0; k < 10; k++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var fb = ((d << 10) | rem) ^ 0x5412;
      for (var a = 0; a <= 5; a++) setFn(8, a, getBit(fb, a));
      setFn(8, 7, getBit(fb, 6));
      setFn(8, 8, getBit(fb, 7));
      setFn(7, 8, getBit(fb, 8));
      for (var b = 9; b < 15; b++) setFn(14 - b, 8, getBit(fb, b));
      for (var c = 0; c < 8; c++) setFn(size - 1 - c, 8, getBit(fb, c));
      for (var e = 8; e < 15; e++) setFn(8, size - 15 + e, getBit(fb, e));
      setFn(8, size - 8, true);
    }
    drawFormat(0); // reserve the space

    if (ver >= 7) {
      var rem = ver;
      for (var r = 0; r < 12; r++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      var vb = (ver << 12) | rem;
      for (var vi = 0; vi < 18; vi++) {
        var col = getBit(vb, vi);
        var a2 = size - 11 + (vi % 3);
        var b2 = Math.floor(vi / 3);
        setFn(a2, b2, col);
        setFn(b2, a2, col);
      }
    }

    // place data bits in the zig-zag pattern
    var cw = enc.codewords;
    var bi2 = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var xx = right - j;
          var upward = ((right + 1) & 2) === 0;
          var yy = upward ? size - 1 - vert : vert;
          if (!isFn[yy][xx] && bi2 < cw.length * 8) {
            modules[yy][xx] = getBit(cw[bi2 >>> 3], 7 - (bi2 & 7));
            bi2++;
          }
        }
      }
    }

    function applyMask(mask) {
      for (var y2 = 0; y2 < size; y2++) {
        for (var x2 = 0; x2 < size; x2++) {
          var inv;
          switch (mask) {
            case 0: inv = (x2 + y2) % 2 === 0; break;
            case 1: inv = y2 % 2 === 0; break;
            case 2: inv = x2 % 3 === 0; break;
            case 3: inv = (x2 + y2) % 3 === 0; break;
            case 4: inv = (Math.floor(x2 / 3) + Math.floor(y2 / 2)) % 2 === 0; break;
            case 5: inv = ((x2 * y2) % 2) + ((x2 * y2) % 3) === 0; break;
            case 6: inv = (((x2 * y2) % 2) + ((x2 * y2) % 3)) % 2 === 0; break;
            default: inv = (((x2 + y2) % 2) + ((x2 * y2) % 3)) % 2 === 0; break;
          }
          if (!isFn[y2][x2] && inv) modules[y2][x2] = !modules[y2][x2];
        }
      }
    }

    function penalty() {
      var score = 0;
      var x2, y2, run, prev;
      for (var pass = 0; pass < 2; pass++) {
        for (var a = 0; a < size; a++) {
          run = 1;
          prev = pass ? modules[0][a] : modules[a][0];
          for (var b = 1; b < size; b++) {
            var cur = pass ? modules[b][a] : modules[a][b];
            if (cur === prev) {
              run++;
              if (run === 5) score += 3;
              else if (run > 5) score++;
            } else {
              run = 1;
              prev = cur;
            }
          }
        }
      }
      for (y2 = 0; y2 < size - 1; y2++) {
        for (x2 = 0; x2 < size - 1; x2++) {
          var c = modules[y2][x2];
          if (c === modules[y2][x2 + 1] && c === modules[y2 + 1][x2] && c === modules[y2 + 1][x2 + 1]) score += 3;
        }
      }
      var dark = 0;
      for (y2 = 0; y2 < size; y2++) for (x2 = 0; x2 < size; x2++) if (modules[y2][x2]) dark++;
      var k = Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1;
      score += Math.max(0, k) * 10;
      return score;
    }

    var bestMask = 0;
    var bestScore = Infinity;
    for (var m = 0; m < 8; m++) {
      applyMask(m);
      drawFormat(m);
      var p = penalty();
      if (p < bestScore) {
        bestScore = p;
        bestMask = m;
      }
      applyMask(m); // undo
    }
    applyMask(bestMask);
    drawFormat(bestMask);
    return { size: size, modules: modules, version: ver, mask: bestMask };
  }

  CC.qrBuild = build;

  CC.qrSvg = function (text, opts) {
    opts = opts || {};
    var dark = opts.dark || '#000000';
    var light = opts.light || '#ffffff';
    var margin = opts.margin == null ? 2 : opts.margin;
    var qr = build(text);
    var n = qr.size + margin * 2;
    var d = '';
    for (var y = 0; y < qr.size; y++) {
      var x = 0;
      while (x < qr.size) {
        if (qr.modules[y][x]) {
          var start = x;
          while (x < qr.size && qr.modules[y][x]) x++;
          d += 'M' + (start + margin) + ',' + (y + margin) + 'h' + (x - start) + 'v1h-' + (x - start) + 'z';
        } else x++;
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges">' +
      '<rect width="' + n + '" height="' + n + '" fill="' + light + '"/><path d="' + d + '" fill="' + dark + '"/></svg>';
  };
})();
