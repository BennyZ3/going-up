const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub, ROOM_LIFE } = require('../hub');

// A phone that remembers the last thing it was shown.
function phone(hub, name, code) {
  const { status, body } = hub.answer(code ? 'join' : 'create', { name, code });
  assert.equal(status, 200, body.error);
  const p = { name, ...body, act: (type, extra) => hub.answer('act', { token: p.token, type, ...extra }), connect: () => { p.stop = hub.watch(p.token, v => { p.view = v; }); return p; } };
  return p.connect();
}
function party(n) {
  const clock = { t: 1e12 }, hub = new Hub({ now: () => clock.t });
  const host = phone(hub, 'P0'), phones = [host];
  for (let i = 1; i < n; i++) phones.push(phone(hub, 'P' + i, host.code));
  return { clock, hub, phones, host };
}
const clueFor = v => { const m = v.mods.map(x => x.id), L = v.mods.find(x => x.id === 'letter')?.value; return m.includes('emoji') ? '🍕' : m.includes('three') ? 'crumb crumb crumb' : m.includes('letter') ? L + 'rumb' : 'crumb'; };
// One step for every phone, using only what is on its own screen.
function step(phones) {
  for (const p of phones) {
    const v = p.view;
    if (v.phase === 'lobby' && !v.you.host && !v.players.find(x => x.id === v.you.id).done) p.act('ready', { on: true });
    if (v.phase === 'clue') for (const c of v.mine) if (!c.submitted) p.act('clue', { cardId: c.id, text: clueFor(v) });
    if (v.phase === 'debate' && !v.players.find(x => x.id === v.you.id).done) p.act('ready', { on: true });
    if (v.phase === 'reveal' && v.cards[v.flipped]?.movable) p.act('flip', { index: v.flipped });
    if (v.phase === 'result' && v.you.host) p.act('next');
  }
}

test('ten phones join by code and play a whole game', () => {
  const { clock, hub, phones, host } = party(10);
  assert.equal(host.view.players.length, 10);
  assert.equal(hub.answer('join', { name: 'Eleven', code: host.code }).status, 400);
  step(phones);
  assert.equal(host.act('start').status, 200);
  for (let i = 0; i < 400 && host.view.phase !== 'over'; i++) { clock.t += 500; hub.tick(); step(phones); }
  assert.ok(phones.every(p => p.view.phase === 'over'));
  phones.forEach((p, i) => assert.equal(p.view.you.name, 'P' + i));
});

test('a saved room comes back exactly as it was, at every point of the game', () => {
  let { clock, hub, phones, host } = party(4);
  for (const k of ['predictions']) host.act('settings', { [k]: true });
  const seen = new Set();
  const restart = () => {
    const before = phones.map(p => JSON.stringify({ ...p.view, remaining: null }));
    const json = hub.save(host.code);
    clock.t += 3600e3; // an hour with the server gone
    const left = phones[0].view.remaining;
    hub = new Hub({ now: () => clock.t });
    assert.equal(hub.load(json), host.code);
    hub.tick();
    for (const p of phones) { p.stop = null; p.act = (type, extra) => hub.answer('act', { token: p.token, type, ...extra }); }
    for (const p of phones) p.stop = hub.watch(p.token, v => { p.view = v; });
    assert.deepEqual(phones.map(p => JSON.stringify({ ...p.view, remaining: null })), before);
    if (left !== null) assert.ok(Math.abs(phones[0].view.remaining - left) <= 1000, 'the clock waited');
  };
  step(phones); restart(); host.act('start');
  for (let i = 0; i < 600 && host.view.phase !== 'over'; i++) {
    const key = host.view.phase + host.view.round;
    if (!seen.has(key)) { seen.add(key); restart(); }
    clock.t += 500; hub.tick();
    if (host.view.phase === 'predict') for (const p of phones) p.act('predict', { order: p.view.cards.map(c => c.id), lock: true });
    step(phones);
  }
  restart();
  assert.equal(host.view.phase, 'over');
  assert.ok(seen.size >= 5);
});

test('losing the connection frees nothing, and the same seat comes back', () => {
  const { hub, phones, host } = party(4);
  phones[2].stop();
  assert.equal(host.view.players[2].online, false);
  assert.equal(hub.answer('check', { token: phones[2].token }).status, 200);
  phones[2].connect();
  assert.equal(host.view.players[2].online, true);
  // A second tab keeps the player online until both are gone.
  const stop = hub.watch(phones[2].token, () => {});
  phones[2].stop(); assert.equal(host.view.players[2].online, true);
  stop(); assert.equal(host.view.players[2].online, false);
});

test('rooms close when everyone leaves or nobody has played for hours', () => {
  const a = party(3);
  for (const p of a.phones) p.act('leave');
  assert.equal(a.hub.rooms.size, 0); assert.equal(a.hub.sessions.size, 0);

  const b = party(3), json = b.hub.save(b.host.code);
  b.clock.t += ROOM_LIFE + 1000; b.hub.tick();
  assert.deepEqual(b.host.view, { ended: true });
  assert.equal(b.hub.answer('act', { token: b.host.token, type: 'start' }).status, 404);
  assert.equal(b.hub.load(json), null);
});

test('one visitor cannot flood the game with rooms or guess codes forever', () => {
  const hub = new Hub();
  const make = who => hub.answer('create', { name: 'A' }, who).status;
  for (let i = 0; i < 20; i++) assert.equal(make('1.1.1.1'), 200);
  assert.equal(make('1.1.1.1'), 429); assert.equal(make('2.2.2.2'), 200);
  const guess = who => hub.answer('join', { name: 'A', code: 'IIII' }, who).status; // I is never in a code
  for (let i = 0; i < 40; i++) assert.equal(guess('1.1.1.1'), 404);
  assert.equal(guess('1.1.1.1'), 429); assert.equal(guess('2.2.2.2'), 404);
  for (let i = 0; i < 60; i++) assert.equal(guess(undefined), 404); // at home there are no strangers
});

test('nonsense from a phone gets an answer, not a crash', () => {
  const { hub, host } = party(3);
  for (const body of [null, 'x', 7, {}, { token: host.token }, { token: host.token, type: 'constructor' }, { token: '__proto__', type: 'start' }])
    for (const path of ['act', 'join', 'create', 'room', 'check', 'toString']) assert.ok(hub.answer(path, body).status >= 200);
  assert.equal(hub.watch('nope', () => {}), null);
});
