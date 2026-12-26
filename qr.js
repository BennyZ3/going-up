// Minimal QR encoder: version 3, error level L, byte mode, mask 0. Holds up to 53 bytes,
// which is plenty for a local join link, and keeps the project free of dependencies.
const N = 29, DATA = 55, EC = 15;

const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function errorCodewords(data) {
  let gen = [1];
  for (let i = 0; i < EC; i++) {
    const next = Array(gen.length + 1).fill(0);
    gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); });
    gen = next;
  }
  const rem = [...data, ...Array(EC).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rem[i];
    if (f) gen.forEach((g, j) => { rem[i + j] ^= mul(g, f); });
  }
  return rem.slice(data.length);
}

function matrix(text) {
  const bytes = [...Buffer.from(text, 'utf8')];
  if (bytes.length > 53) throw new Error('Text too long for this QR size');
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map(b => b.toString(2).padStart(8, '0')).join('') + '0000';
  const data = bits.match(/.{8}/g).map(b => parseInt(b, 2));
  for (let pad = 0xec; data.length < DATA; pad ^= 0xec ^ 0x11) data.push(pad);
  bits = [...data, ...errorCodewords(data)].map(b => b.toString(2).padStart(8, '0')).join('');

  const m = Array.from({ length: N }, () => Array(N).fill(null));
  const finder = (r, c) => {
    for (let y = -1; y <= 7; y++) for (let x = -1; x <= 7; x++) {
      if (r + y < 0 || r + y >= N || c + x < 0 || c + x >= N) continue;
      const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3));
      m[r + y][c + x] = ring !== 2 && ring !== 4;
    }
  };
  finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) m[22 + y][22 + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1;
  for (let i = 8; i < N - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  m[N - 8][8] = true;

  const f = [...'111011111000100'].map(b => b === '1'); // level L, mask 0
  for (let i = 0; i < 6; i++) { m[8][i] = f[i]; m[5 - i][8] = f[9 + i]; }
  m[8][7] = f[6]; m[8][8] = f[7]; m[7][8] = f[8];
  for (let i = 0; i < 7; i++) m[N - 1 - i][8] = f[i];
  for (let i = 0; i < 8; i++) m[8][N - 8 + i] = f[7 + i];

  let k = 0, up = true;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < N; i++) {
      const r = up ? N - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (m[r][c] !== null) continue;
        m[r][c] = (bits[k++] === '1') !== ((r + c) % 2 === 0);
      }
    }
    up = !up;
  }
  return m;
}

function svg(text) {
  const size = N + 8;
  let d = '';
  matrix(text).forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c + 4} ${r + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${d}"/></svg>`;
}

module.exports = { matrix, svg };
