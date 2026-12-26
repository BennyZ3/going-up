const test = require('node:test');
const assert = require('node:assert/strict');
const { matrix } = require('../qr');

// Reads a code back the way a scanner would, using only the module layout.
test('QR code decodes back to the join link', () => {
  const text = 'http://192.168.100.100:3000/?room=ABCD';
  const m = matrix(text), N = 29;
  const reserved = (r, c) => (r < 9 && c < 9) || (r < 9 && c > 20) || (r > 20 && c < 9) || r === 6 || c === 6 || (r >= 20 && r <= 24 && c >= 20 && c <= 24);
  let bits = '', up = true;
  for (let col = 28; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < N; i++) { const r = up ? 28 - i : i; for (const c of [col, col - 1]) if (!reserved(r, c)) bits += m[r][c] !== ((r + c) % 2 === 0) ? 1 : 0; }
    up = !up;
  }
  const len = parseInt(bits.slice(4, 12), 2);
  assert.equal(Buffer.from(bits.slice(12, 12 + len * 8).match(/.{8}/g).map(b => parseInt(b, 2))).toString(), text);
});
