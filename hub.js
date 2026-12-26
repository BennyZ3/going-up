// Every room and who is sitting in it. Knows nothing about how phones connect, so the home server (server.js)
// and the Cloudflare one (cloud/worker.js) run exactly the same game.
const { Room } = require('./game');

const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
const ROOM_LIFE = 3 * 3600e3; // a room closes this long after anyone last did something
const MAX_ROOMS = 500;

const random = size => crypto.getRandomValues(new Uint8Array(size));
const newToken = () => [...random(16)].map(b => b.toString(16).padStart(2, '0')).join('');

// Counts events per visitor in a fixed window.
function limiter(most, windowMs) {
  const counts = new Map();
  return (key, now = Date.now()) => {
    if (counts.size > 5000) for (const [k, c] of counts) if (c.ends <= now) counts.delete(k);
    const entry = counts.get(key);
    if (!entry || entry.ends <= now) { counts.set(key, { count: 1, ends: now + windowMs }); return true; }
    return ++entry.count <= most;
  };
}

// Rooms hold Sets and Maps, which JSON would lose.
const pack = (key, v) => (v instanceof Set ? { $set: [...v] } : v instanceof Map ? { $map: [...v] } : v);
const unpack = (key, v) => (v && Array.isArray(v.$set) ? new Set(v.$set) : v && Array.isArray(v.$map) ? new Map(v.$map) : v);

class Hub {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.rooms = new Map(); // code -> { room, links: Map(playerId -> Set(send)), touched }
    this.sessions = new Map(); // token -> { code, id }
    // Friends on one Wi-Fi share an address, so these leave room for a full party.
    this.mayCreate = limiter(20, 3600e3);
    this.mayMiss = limiter(40, 600e3);
  }

  find(token) {
    const s = this.sessions.get(token), entry = s && this.rooms.get(s.code);
    return entry && entry.room.seated(s.id) ? { entry, id: s.id } : null;
  }
  seat(code, id) {
    const token = newToken();
    this.sessions.set(token, { code, id });
    return { token, code };
  }
  newCode() {
    let code;
    do code = [...random(4)].map(n => LETTERS[n % LETTERS.length]).join(''); while (this.rooms.has(code));
    return code;
  }
  close(code) {
    for (const set of this.rooms.get(code)?.links.values() ?? []) for (const send of set) send({ ended: true });
    this.rooms.delete(code);
    for (const [token, s] of this.sessions) if (s.code === code) this.sessions.delete(token);
  }

  broadcast({ room, links }) {
    for (const [id, set] of links) {
      if (!set.size) continue;
      const view = room.seated(id) ? room.view(id) : { gone: true };
      for (const send of set) send(view);
    }
  }

  // Answers one request from a phone. visitor is set only online, where strangers could try codes or flood it with rooms.
  answer(path, body, visitor) {
    const fail = (status, error) => ({ status, body: { error } });
    const noRoom = error => (visitor && !this.mayMiss(visitor, this.now()) ? fail(429, 'Too many tries. Wait ten minutes.') : fail(404, error));
    if (!body || typeof body !== 'object') return fail(400, 'Bad request.');
    try {
      if (path === 'create') {
        if (visitor && !this.mayCreate(visitor, this.now())) return fail(429, 'Too many new rooms. Try again in an hour.');
        if (this.rooms.size >= MAX_ROOMS) return fail(503, 'The game is very busy. Try again soon.');
        const code = this.newCode(), room = new Room(code, { now: this.now });
        const player = room.join(body.name, body.look);
        this.rooms.set(code, { room, links: new Map(), touched: this.now() });
        return { status: 200, body: this.seat(code, player.id) };
      }
      if (path === 'join' || path === 'room') {
        const code = String(body.code ?? '').trim().toUpperCase(), entry = this.rooms.get(code);
        if (!entry) return noRoom('No room with that code.');
        if (path === 'room') return { status: 200, body: { ok: true } };
        const player = entry.room.join(body.name, body.look);
        this.broadcast(entry);
        return { status: 200, body: this.seat(code, player.id) };
      }
      const hit = this.find(body.token);
      if (path === 'check') return hit ? { status: 200, body: { ok: true } } : fail(404, 'That game has ended.');
      if (path === 'act') {
        if (!hit) return fail(404, 'That game has ended.');
        const { entry, id } = hit;
        entry.touched = this.now();
        entry.room.act(id, body);
        const moved = entry.room.tick();
        if (moved || body.type !== 'draft') this.broadcast(entry); // drafts are private, so no need to tell anyone
        if (!entry.room.humans().length) this.close(entry.room.code); // the last person left
        return { status: 200, body: { ok: true } };
      }
      return fail(404, 'Not found.');
    } catch (err) {
      return fail(400, err.message);
    }
  }

  // Keeps a phone up to date by calling send with everything its player may see. Returns a function that stops it.
  watch(token, send) {
    const hit = this.find(token);
    if (!hit) return null;
    const { entry, id } = hit;
    if (!entry.links.has(id)) entry.links.set(id, new Set());
    const set = entry.links.get(id);
    set.add(send);
    entry.room.setOnline(id, true);
    this.broadcast(entry);
    return () => {
      if (!set.delete(send) || set.size) return;
      entry.room.setOnline(id, false);
      this.broadcast(entry);
    };
  }

  tick() {
    for (const [code, entry] of this.rooms) {
      if (this.now() - entry.touched > ROOM_LIFE) { this.close(code); continue; }
      try { if (entry.room.tick()) this.broadcast(entry); } catch (err) { console.error('Room ' + code + ' failed.', err); }
    }
  }

  // ---------- saving, so rooms survive a restart ----------
  save(code) {
    const { room, touched } = this.rooms.get(code);
    const { rng, now, ...state } = room;
    return JSON.stringify({ state, touched, tokens: [...this.sessions].filter(([, s]) => s.code === code).map(([token, s]) => [token, s.id]) }, pack);
  }
  load(json) {
    const { state, touched, tokens } = JSON.parse(json, unpack);
    if (this.now() - touched > ROOM_LIFE) return null;
    const room = Object.assign(new Room(state.code, { now: this.now }), state);
    // Nobody is connected yet. The clock waits until the first person is back (see tick in game.js).
    for (const p of room.players) if (!p.bot) p.online = false;
    this.rooms.set(room.code, { room, links: new Map(), touched });
    for (const [token, id] of tokens) this.sessions.set(token, { code: room.code, id });
    return room.code;
  }
}

module.exports = { Hub, limiter, ROOM_LIFE };
