// The home server: runs the game on this computer for phones on the same Wi-Fi. Online, cloud/worker.js does this job.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Hub } = require('./hub');
const qr = require('./qr');

const PORT = Number(process.env.PORT) || 3000;
const LOCAL_ONLY = process.argv.includes('--local');
const hub = new Hub();
const streams = new Set(); // open connections, one per phone

// The address other phones on the Wi-Fi can reach.
function lanAddress() {
  const found = [];
  for (const [nic, list] of Object.entries(os.networkInterfaces())) {
    if (/zerotier|tailscale|vmware|virtualbox|vethernet|wsl|hyper-v|bluetooth/i.test(nic)) continue;
    for (const a of list) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) found.push(a.address);
  }
  const rank = ip => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return found.sort((a, b) => rank(a) - rank(b))[0] ?? 'localhost';
}
function joinUrl(req, code) {
  const host = req.headers.host ?? '';
  const local = /^(localhost|127\.|\[::1\])/.test(host);
  return `http://${local && !LOCAL_ONLY ? `${lanAddress()}:${PORT}` : host}/?room=${code}`;
}

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json/.test(req.headers['content-type'] ?? '')) return reject(new Error('Expected JSON.'));
    let raw = '';
    req.on('data', d => { raw += d; if (raw.length > 10000) { reject(new Error('Too much data.')); req.destroy(); } });
    req.on('end', () => {
      try { const v = JSON.parse(raw); v && typeof v === 'object' ? resolve(v) : reject(new Error('Bad request.')); }
      catch { reject(new Error('Bad request.')); }
    });
    req.on('error', reject);
  });
}

const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/net.js': ['net.js', 'text/javascript; charset=utf-8'],
  '/avatar.js': ['avatar.js', 'text/javascript; charset=utf-8'],
  '/sound.js': ['sound.js', 'text/javascript; charset=utf-8'],
  '/effects.js': ['effects.js', 'text/javascript; charset=utf-8'],
};

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const route = `${req.method} ${url.pathname}`;

  if (req.method === 'GET' && Object.hasOwn(files, url.pathname)) {
    const [file, type] = files[url.pathname];
    let content = fs.readFileSync(path.join(__dirname, 'public', file));
    if (file === 'index.html') content = String(content).replace('<html', '<html data-home'); // see public/net.js
    return send(res, 200, content, type);
  }

  if (route === 'GET /qr.svg' || route === 'GET /api/link') {
    const code = String(url.searchParams.get('room') ?? '').toUpperCase();
    if (!hub.rooms.has(code)) return send(res, 404, { error: 'No such room.' });
    const link = joinUrl(req, code);
    return route === 'GET /qr.svg' ? send(res, 200, qr.svg(link), 'image/svg+xml') : send(res, 200, { link, local: LOCAL_ONLY });
  }

  if (route === 'GET /api/stream') {
    const stop = hub.watch(url.searchParams.get('token'), view => {
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(view)}\n\n`);
    });
    if (!stop) return send(res, 404, { error: 'That game has ended.' });
    streams.add(res);
    req.on('close', () => { streams.delete(res); stop(); });
    return;
  }

  const action = route.match(/^POST \/api\/(create|join|room|check|act)$/)?.[1];
  if (action) {
    const { status, body } = hub.answer(action, await readJson(req));
    return send(res, status, body);
  }

  return send(res, 404, { error: 'Not found.' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => { if (!res.headersSent) send(res, 400, { error: err.message }); else res.end(); });
});

setInterval(() => hub.tick(), 500);
setInterval(() => { for (const res of streams) res.write(': ping\n\n'); }, 15000);

server.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is the game already running?` : e);
  process.exit(1);
});
server.listen(PORT, LOCAL_ONLY ? '127.0.0.1' : '0.0.0.0', () => {
  console.log('\n  Going Up is running');
  console.log(`  On this computer:  http://localhost:${PORT}`);
  if (!LOCAL_ONLY) console.log(`  On phones (same Wi-Fi):  http://${lanAddress()}:${PORT}`);
  console.log('\n  Press Ctrl+C to stop.\n');
});
