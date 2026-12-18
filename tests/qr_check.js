// Writes QR matrices to JSON so an independent decoder (OpenCV) can verify them.
global.window = {};
require('../app/src/main/assets/web/qr.js');
const fs = require('fs');
const samples = [
  'http://192.168.1.23:8080/',
  'http://10.0.0.5:8080/',
  'http://192.168.100.100:8085/',
  'A',
  'http://192.168.1.23:8080/?room=ABCD&name=%F0%9F%A6%8A',
  'x'.repeat(40),
  'y'.repeat(90),
  'The quick brown fox jumps over the lazy dog. '.repeat(3),
  'z'.repeat(180),
  'q'.repeat(213),
];
const out = samples.map((t) => {
  const q = window.CC.qrBuild(t);
  return { text: t, version: q.version, size: q.size, mask: q.mask, rows: q.modules.map((r) => r.map((b) => (b ? 1 : 0)).join('')) };
});
fs.writeFileSync('/tmp/qr_samples.json', JSON.stringify(out));
console.log(out.map((o) => `v${o.version} mask${o.mask} len${o.text.length}`).join('\n'));
const svg = window.CC.qrSvg('http://192.168.1.23:8080/');
console.log('svg bytes', svg.length, svg.slice(0, 60));
