const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Room } = require('./game');
const qr = require('./qr');

const PORT = Number(process.env.PORT) || 3000;
const LOCAL_ONLY = process.argv.includes('--local');
const rooms = new Map();    // code -> { room, streams: Map(playerId -> Set(res)), touched }
const sessions = new Map(); // token -> { code, id }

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

function broadcast(entry) {
  for (const [id, set] of entry.streams) {
    if (!set.size) continue;
    const msg = `data: ${JSON.stringify(entry.room.seated(id) ? entry.room.view(id) : { gone: true })}\n\n`;
    for (const res of set) res.write(msg);
  }
}

function newSession(code, id) {
  const token = crypto.randomBytes(16).toString('hex');
  sessions.set(token, { code, id });
  return { token, code };
}
function newCode() {
  const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join(''); while (rooms.has(code));
  return code;
}
function find(token) {
  const s = sessions.get(token);
  const entry = s && rooms.get(s.code);
  return entry && entry.room.seated(s.id) ? { entry, id: s.id } : null;
}

const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/avatar.js': ['avatar.js', 'text/javascript; charset=utf-8'],
  '/sound.js': ['sound.js', 'text/javascript; charset=utf-8'],
  '/effects.js': ['effects.js', 'text/javascript; charset=utf-8'],
};

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const route = `${req.method} ${url.pathname}`;

  if (req.method === 'GET' && Object.hasOwn(files, url.pathname)) {
    const [file, type] = files[url.pathname];
    return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', file)), type);
  }

  if (route === 'GET /qr.svg' || route === 'GET /api/link') {
    const code = String(url.searchParams.get('room') ?? '').toUpperCase();
    if (!rooms.has(code)) return send(res, 404, { error: 'No such room.' });
    const link = joinUrl(req, code);
    return route === 'GET /qr.svg' ? send(res, 200, qr.svg(link), 'image/svg+xml') : send(res, 200, { link, local: LOCAL_ONLY });
  }

  if (route === 'GET /api/stream') {
    const hit = find(url.searchParams.get('token'));
    if (!hit) return send(res, 404, { error: 'That game has ended.' });
    const { entry, id } = hit;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    if (!entry.streams.has(id)) entry.streams.set(id, new Set());
    const set = entry.streams.get(id);
    set.add(res);
    entry.room.setOnline(id, true);
    broadcast(entry);
    req.on('close', () => {
      set.delete(res);
      if (!set.size) { entry.room.setOnline(id, false); broadcast(entry); }
    });
    return;
  }

  if (route === 'POST /api/create') {
    const { name, look } = await readJson(req);
    const code = newCode();
    const room = new Room(code);
    const p = room.join(name, look);
    rooms.set(code, { room, streams: new Map(), touched: Date.now() });
    return send(res, 200, newSession(code, p.id));
  }

  if (route === 'POST /api/join') {
    const body = await readJson(req);
    const code = String(body.code ?? '').trim().toUpperCase();
    const entry = rooms.get(code);
    if (!entry) return send(res, 404, { error: 'No room with that code.' });
    const p = entry.room.join(body.name, body.look);
    broadcast(entry);
    return send(res, 200, newSession(code, p.id));
  }

  if (route === 'POST /api/check') {
    const { token } = await readJson(req);
    return find(token) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'That game has ended.' });
  }

  if (route === 'POST /api/act') {
    const body = await readJson(req);
    const hit = find(body.token);
    if (!hit) return send(res, 404, { error: 'That game has ended.' });
    hit.entry.touched = Date.now();
    hit.entry.room.act(hit.id, body);
    const moved = hit.entry.room.tick();
    if (moved || body.type !== 'draft') broadcast(hit.entry); // drafts are private, so no need to tell anyone
    if (!hit.entry.room.humans().length) rooms.delete(hit.entry.room.code); // the last person left
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'Not found.' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => { if (!res.headersSent) send(res, 400, { error: err.message }); else res.end(); });
});

setInterval(() => {
  for (const [code, entry] of rooms) {
    if (entry.room.tick()) broadcast(entry);
    if (Date.now() - entry.touched > 3 * 3600e3) {
      for (const set of entry.streams.values()) for (const r of set) r.end();
      rooms.delete(code);
      for (const [t, s] of sessions) if (s.code === code) sessions.delete(t);
    }
  }
}, 500);
setInterval(() => { for (const e of rooms.values()) for (const set of e.streams.values()) for (const r of set) r.write(': ping\n\n'); }, 15000);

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
