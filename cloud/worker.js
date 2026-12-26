// The Cloudflare entry. Pages come straight from public/, and every room lives in one Durable Object,
// so a whole evening of games fits in the free plan. Phones hold one connection each.
import { DurableObject } from 'cloudflare:workers';
import hub from '../hub.js';
import qr from '../qr.js';

const { Hub, limiter } = hub;
const PREFIX = 'room:';
const TICK = 500, SAVE_EVERY = 5000;
const SILENCE = 75000; // phones check in every 25 seconds, so one this quiet has gone
const MOST_CONNECTIONS = 40; // per address

export class Rooms extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.hub = new Hub();
    this.sockets = new Set(); // { socket, visitor, heard, stop }
    this.saved = new Map(); // code -> what was last written
    ctx.blockConcurrencyWhile(() => this.restore());
  }

  async restore() {
    for (const [key, json] of await this.storage.list({ prefix: PREFIX })) {
      let code = null;
      try { code = this.hub.load(json); } catch (err) { console.error('A saved room could not be read.', err); }
      if (code) this.saved.set(code, '');
      else await this.storage.delete(key);
    }
  }

  fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response(null, { status: 426 });
    // Only this site's own pages may connect.
    const origin = request.headers.get('Origin');
    if (origin && !(URL.canParse(origin) && new URL(origin).host === new URL(request.url).host)) return new Response(null, { status: 403 });
    const visitor = request.headers.get('CF-Connecting-IP') ?? 'local';
    if ([...this.sockets].filter(s => s.visitor === visitor).length >= MOST_CONNECTIONS) return new Response(null, { status: 429 });

    const pair = new WebSocketPair(), socket = pair[1];
    const link = { socket, visitor, heard: Date.now(), stop: null }, steady = limiter(100, 10000);
    socket.accept();
    this.sockets.add(link);
    socket.addEventListener('close', () => this.drop(link));
    socket.addEventListener('error', () => this.drop(link));
    socket.addEventListener('message', ({ data }) => {
      link.heard = Date.now();
      if (!steady('')) return this.drop(link, 1008, 'Too many messages');
      this.receive(link, data);
    });
    this.start();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  receive(link, data) {
    const send = message => { try { link.socket.send(JSON.stringify(message)); } catch { this.drop(link); } };
    let message;
    try { if (typeof data !== 'string' || data.length > 10000) throw 0; message = JSON.parse(data); if (!message || typeof message !== 'object') throw 0; }
    catch { return send({ id: 0, status: 400, body: { error: 'Bad request.' } }); }
    const { id, path, body } = message;
    if (path === 'ping') return send({ id, status: 200, body: {} });
    if (path === 'watch') {
      link.stop?.();
      link.stop = this.hub.watch(body?.token, view => send({ view }));
      return send(link.stop ? { id, status: 200, body: {} } : { id, status: 404, body: { error: 'That game has ended.' } });
    }
    send({ id, ...this.hub.answer(path, body, link.visitor) });
  }

  drop(link, code, reason) {
    if (!this.sockets.delete(link)) return;
    link.stop?.();
    try { link.socket.close(code ?? 1000, reason); } catch {}
  }

  // The clock only runs while someone is connected. An idle object costs nothing.
  start() {
    this.ticking ??= setInterval(() => {
      this.hub.tick();
      for (const link of this.sockets) if (Date.now() - link.heard > SILENCE) this.drop(link);
    }, TICK);
    this.writing ??= setInterval(() => this.save(), SAVE_EVERY);
  }

  // Writes only the rooms that changed.
  async save() {
    if (this.busy) return;
    this.busy = true;
    try {
      const idle = !this.sockets.size;
      for (const code of [...this.hub.rooms.keys()]) {
        const json = this.hub.save(code), content = json.replace(/"(lastSeen|lastTick|touched|deadline|debateStart)":\d+/g, ''); // these move by themselves
        if (content === this.saved.get(code)) continue;
        await this.storage.put(PREFIX + code, json);
        this.saved.set(code, content);
      }
      for (const code of [...this.saved.keys()]) if (!this.hub.rooms.has(code)) {
        await this.storage.delete(PREFIX + code);
        this.saved.delete(code);
      }
      if (idle && !this.sockets.size) {
        clearInterval(this.ticking); clearInterval(this.writing);
        this.ticking = this.writing = undefined;
      }
    } catch (err) {
      console.error('Rooms could not be saved.', err);
    } finally {
      this.busy = false;
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/live') return env.ROOMS.get(env.ROOMS.idFromName('rooms')).fetch(request);
    if (url.pathname === '/qr.svg' && request.method === 'GET') {
      const code = (url.searchParams.get('room') ?? '').toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) return new Response(null, { status: 404 });
      return new Response(qr.svg(`${url.origin}/?room=${code}`), { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' } });
    }
    return new Response('Not found.', { status: 404 });
  },
};
