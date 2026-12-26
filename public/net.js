// How the page talks to the game. Online (Cloudflare) it holds one WebSocket. At home (server.js) it uses plain
// requests plus a one-way stream, which need nothing installed. server.js marks the page so it knows which.
const Net = (() => {
  const HOME = 'home' in document.documentElement.dataset;
  // Someone typing the address by hand can land on the insecure version.
  if (!HOME && location.protocol === 'http:' && !/^(localhost|127\.)/.test(location.hostname)) location.replace(location.href.replace('http:', 'https:'));
  const unreachable = () => new TypeError('Can’t reach the game.');
  let watching = null; // { token, onView, onEnd } while sitting in a room
  let retry;

  const failed = (status, body) => Object.assign(new Error(body?.error || 'Something went wrong.'), { status });
  function received(view, from) {
    if (from !== watching) return;
    if (view.ended) return from.onEnd('That game has ended.');
    if (view.gone) return from.onEnd('You’re no longer in that room.');
    from.onView(view);
  }
  // Keep trying for as long as the seat might still be there.
  function again(from, tries = 0) {
    clearTimeout(retry);
    if (from !== watching) return;
    if (tries === 2) from.onTrouble?.();
    retry = setTimeout(() => from === watching && follow(from, tries), Math.min(8000, 500 * 2 ** tries));
  }

  // ---------- at home ----------
  let stream;
  const home = {
    async ask(path, body) {
      const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw failed(r.status, j);
      return j;
    },
    follow(from, tries) {
      stream?.close();
      const es = stream = new EventSource('/api/stream?token=' + encodeURIComponent(from.token));
      es.onmessage = e => { tries = 0; if (es === stream) received(JSON.parse(e.data), from); };
      // A closed stream can just mean a page reload or a Wi-Fi blip, so only leave if the server says the seat is gone.
      es.onerror = () => {
        if (es !== stream || es.readyState !== EventSource.CLOSED) return;
        home.ask('check', { token: from.token }).then(() => again(from, tries + 1), e => (e.status === 404 && from === watching ? from.onEnd('That game has ended.') : again(from, tries + 1)));
      };
    },
    stop() { stream?.close(); stream = null; },
    wake() { if (stream?.readyState !== EventSource.OPEN) follow(watching); },
  };

  // ---------- online ----------
  const PING = 25000, PATIENCE = 10000;
  let line = null, nextId = 1; // line: { ws, open: Promise, waiting: Map(id -> { resolve, reject }) }
  function dial() {
    if (line) return line;
    const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/live');
    const mine = line = { ws, waiting: new Map() };
    mine.open = new Promise((resolve, reject) => { ws.onopen = resolve; mine.fail = reject; });
    mine.open.catch(() => {});
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.view) return received(m.view, mine.from);
      const w = mine.waiting.get(m.id);
      mine.waiting.delete(m.id);
      if (w) m.status === 200 ? w.resolve(m.body) : w.reject(failed(m.status, m.body));
    };
    ws.onclose = ws.onerror = () => hangUp(mine);
    return mine;
  }
  function hangUp(which) {
    if (which.dead) return;
    which.dead = true;
    if (line === which) line = null;
    which.ws.close();
    which.fail(unreachable());
    for (const w of which.waiting.values()) w.reject(unreachable());
    if (which.from && which.from === watching) again(watching);
  }
  const live = {
    async ask(path, body, patience = PATIENCE) {
      const on = dial(), id = nextId++;
      let timer;
      const late = new Promise((_, reject) => { timer = setTimeout(() => { reject(unreachable()); hangUp(on); }, patience); });
      try {
        await Promise.race([on.open, late]);
        const answer = new Promise((resolve, reject) => on.waiting.set(id, { resolve, reject }));
        on.ws.send(JSON.stringify({ id, path, body }));
        return await Promise.race([answer, late]);
      } finally { clearTimeout(timer); on.waiting.delete(id); }
    },
    async follow(from, tries) {
      try {
        dial().from = from;
        await live.ask('watch', { token: from.token });
      } catch (e) {
        if (from !== watching) return;
        e.status === 404 ? from.onEnd('That game has ended.') : again(from, tries + 1);
      }
    },
    stop() { if (line) { line.from = null; hangUp(line); } },
    // A phone can wake up holding a connection that only looks alive.
    wake() { line ? live.ask('ping', {}, 4000).catch(() => {}) : follow(watching); },
  };
  if (!HOME) setInterval(() => { if (watching && line) live.ask('ping', {}).catch(() => {}); }, PING);

  const way = HOME ? home : live;
  function follow(from, tries = 0) { clearTimeout(retry); way.follow(from, tries); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && watching) way.wake(); });
  addEventListener('online', () => { if (watching) way.wake(); });

  return {
    HOME,
    ask: way.ask,
    sit(token, handlers) { watching = { token, ...handlers }; follow(watching); },
    stand() { watching = null; clearTimeout(retry); way.stop(); },
  };
})();
