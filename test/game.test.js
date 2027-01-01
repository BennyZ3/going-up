const test = require('node:test');
const assert = require('node:assert/strict');
const { Room, judge, MODS, CLASHES, LETTERS, suits, dropVowels, clueError, accuracy, livesFor, ROUND_TYPES } = require('../game');
const THEMES = require('../themes');

// "crumb" is one word with no letter E
const clueFor = room => room.has('emoji') ? '🍕' : room.has('three') ? 'crumb crumb crumb' : room.has('letter') ? room.detail.letter + 'rumb' : 'crumb';
function seeded(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
function setup(n, seed = 1) {
  const clock = { t: 1e6 };
  const room = new Room('TEST', { rng: seeded(seed), now: () => clock.t });
  room.settings.predictions = true; // off by default; the checks below cover both
  const ids = Array.from({ length: n }, (_, i) => room.join('P' + i).id);
  ids.forEach(id => { room.setOnline(id, true); room.act(id, { type: 'ready', on: true }); });
  return { room, ids, clock };
}
const sendClues = room => { for (const c of [...room.cards]) room.act(c.owner, { type: 'clue', cardId: c.id, text: clueFor(room) }); room.tick(); };
const truth = room => [...room.cards].sort((a, b) => a.number - b.number).map(c => c.id);
const predictAll = (room, ids) => { for (const id of ids) room.act(id, { type: 'predict', order: truth(room), lock: true }); room.tick(); };
const arrange = (room, order) => order.forEach((cid, i) => room.act(room.card(cid).owner, { type: 'move', cardId: cid, to: i }));
const readyAll = (room, ids) => { for (const id of ids) room.act(id, { type: 'ready', on: true }); room.tick(); };
const flipAll = (room, clock) => {
  while (room.phase === 'reveal' && room.flipped < room.order.length) room.act(room.card(room.order[room.flipped]).owner, { type: 'flip', index: room.flipped });
  clock.t += 4000; room.tick();
  if (room.phase === 'reveal') { clock.t += 9000; room.tick(); } // the clues out of place are being taken out
};

for (const n of [3, 4, 5, 7, 10]) test(`${n} players can win a full game with every kind of twist`, () => {
  const seenMods = new Set();
  for (let seed = 1; seed <= 120; seed++) {
    const { room, ids, clock } = setup(n, seed);
    const inGame = new Set();
    room.act(ids[0], { type: 'start' });
    for (let r = 1; r <= 5; r++) {
      assert.equal(room.mods.length, r - 1);
      room.mods.forEach(m => seenMods.add(m));
      for (const m of room.mods) { assert.ok(!inGame.has(m), m + ' came up twice'); inGame.add(m); }
      assert.equal(new Set(room.cards.map(c => c.number)).size, room.cards.length);
      assert.ok(room.cards.length <= 10);
      for (const c of room.cards) if (c.as) assert.notEqual(c.as, room.player(c.owner).name);
      sendClues(room); assert.equal(room.phase, 'predict');
      predictAll(room, ids); assert.equal(room.phase, 'debate');
      arrange(room, truth(room)); assert.deepEqual(room.order, truth(room));
      readyAll(room, ids); assert.equal(room.phase, 'reveal');
      flipAll(room, clock);
      assert.ok(room.result.flawless);
      assert.equal(room.phase, r === 5 ? 'over' : 'result');
      if (r < 5) room.act(ids[0], { type: 'next' });
    }
    assert.equal(room.lives, room.maxLives);
    assert.equal(room.view(ids[0]).won, true);
  }
  const expected = Object.keys(MODS).filter(m => m !== 'two' || n === 5);
  assert.deepEqual([...seenMods].sort(), expected.sort());
});

test('hidden numbers and the mystery owner never reach other players', () => {
  for (let seed = 1; seed < 60; seed++) {
    const { room, ids, clock } = setup(6, seed);
    room.act(ids[0], { type: 'start' });
    room.round = 4; room.startRound();
    const check = () => { for (const id of ids) for (const c of room.view(id).cards ?? []) {
      const real = room.card(c.id);
      if (room.order.indexOf(c.id) >= room.flipped || room.phase !== 'reveal') assert.equal(c.number, null);
      if (c.id === room.mysteryId && real.owner !== id && c.number === null) assert.equal(c.owner, null);
    } };
    for (const id of ids) assert.equal(room.view(id).cards, undefined);
    sendClues(room); check(); predictAll(room, ids); check(); readyAll(room, ids); check();
    room.flipNext(); check();
  }
});

test('misses cost lives, near misses do not, and running out ends the game', () => {
  const { room, ids, clock } = setup(5);
  room.act(ids[0], { type: 'start' });
  [10, 9, 50, 40, 60].forEach((n, i) => { room.cards[i].number = n; });
  sendClues(room); predictAll(room, ids);
  arrange(room, room.cards.map(c => c.id)); readyAll(room, ids); flipAll(room, clock);
  assert.deepEqual(room.flips, ['ok', 'near', 'ok', 'miss', 'ok']);
  assert.equal(room.lives, 2);
  assert.equal(room.result.beatGroup.length, 5);
  room.lives = 1; room.act(ids[0], { type: 'next' });
  sendClues(room); predictAll(room, ids);
  arrange(room, truth(room).reverse()); readyAll(room, ids); flipAll(room, clock);
  assert.equal(room.lives, 0); assert.equal(room.phase, 'over'); assert.equal(room.view(ids[0]).won, false);
});

test('a flawless round restores one life, never above the maximum', () => {
  const { room, ids, clock } = setup(5);
  room.act(ids[0], { type: 'start' }); room.lives = 2;
  for (const expected of [3, 3]) {
    sendClues(room); predictAll(room, ids); arrange(room, truth(room)); readyAll(room, ids); flipAll(room, clock);
    assert.equal(room.lives, expected); room.act(ids[0], { type: 'next' });
  }
});

test('timers carry a round through when nobody acts, keeping valid drafts', () => {
  const { room, ids, clock } = setup(5);
  room.act(ids[0], { type: 'start' });
  const c = room.cards[0]; room.act(c.owner, { type: 'draft', cardId: c.id, text: 'spider' });
  for (let i = 0; i < 200 && room.phase !== 'result' && room.phase !== 'over'; i++) { clock.t += 5000; room.tick(); }
  assert.ok(['result', 'over'].includes(room.phase));
  assert.equal(room.card(c.id).clue, 'spider');
});

test('an away player does not block the round, and can come back by name', () => {
  const { room, ids, clock } = setup(5);
  room.act(ids[0], { type: 'start' });
  const gone = ids[4]; room.setOnline(gone, false);
  for (const c of room.cards) if (c.owner !== gone) room.act(c.owner, { type: 'clue', cardId: c.id, text: 'crumb' });
  room.tick(); assert.equal(room.phase, 'clue');
  clock.t += 16000; room.tick(); assert.equal(room.phase, 'predict');
  assert.equal(room.join('p4').id, gone);
  assert.throws(() => room.join('P1'), /taken/);
});

test('players cannot move others’ clues, act for the host, or cheat clue rules', () => {
  const { room, ids } = setup(5);
  assert.throws(() => room.act(ids[1], { type: 'start' }), /host/);
  room.act(ids[0], { type: 'start' }); sendClues(room); predictAll(room, ids);
  const other = room.cards.find(c => c.owner !== ids[1]);
  assert.throws(() => room.act(ids[1], { type: 'move', cardId: other.id, to: 0 }), /own clue/);
  assert.ok(clueError('about 50')); assert.ok(clueError('two words', ['oneword'])); assert.ok(clueError('café', ['noe']));
  assert.ok(clueError('pizza 🍕', ['emoji'])); assert.equal(clueError('🍕👍🏽', ['emoji']), null);
});

test('changing the line clears everyone’s ready', () => {
  const { room, ids } = setup(4);
  room.act(ids[0], { type: 'start' }); sendClues(room); predictAll(room, ids);
  room.act(ids[1], { type: 'ready', on: true });
  const c = room.card(room.order[0]); room.act(c.owner, { type: 'move', cardId: c.id, to: 3 });
  assert.equal(room.ready.size, 0);
});

test('accuracy counts correctly ordered pairs', () => {
  const f = x => x;
  assert.equal(accuracy([1, 2, 3, 4], f), 1);
  assert.equal(accuracy([4, 3, 2, 1], f), 0);
  assert.equal(accuracy([4, 1, 2, 3], f), 0.5);
});

// ---------- bots, readiness and leaving ----------
const { CLUES, botClue } = require('../bots');
const Avatar = require('../public/avatar');

test('every bot clue obeys the rule it is written for', () => {
  for (const [mod, levels] of Object.entries(CLUES)) {
    assert.equal(levels.length, 10);
    for (const text of levels.flat()) assert.equal(clueError(text, [mod]), null, `${mod}: ${text}`);
  }
  for (let level = 0; level < 10; level++) assert.ok(botClue(level, ['below', 'emoji'], [], Math.random));
});

for (const bots of [2, 3, 6, 9]) test(`one person can play whole games with ${bots} bots`, () => {
  const ends = new Set();
  for (let seed = 1; seed <= 25; seed++) {
    const { room, ids: [me], clock } = setup(1, seed);
    for (let i = 0; i < bots; i++) room.act(me, { type: 'addBot' });
    room.act(me, { type: 'start' });
    for (let i = 0; i < 4000 && room.phase !== 'over'; i++) {
      const mine = room.cards.filter(c => c.owner === me);
      if (room.phase === 'clue') for (const c of mine) if (!c.submitted) room.act(me, { type: 'clue', cardId: c.id, text: clueFor(room) });
      if (room.phase === 'predict' && !room.isDone(me)) room.act(me, { type: 'predict', order: truth(room), lock: true });
      if (room.phase === 'debate' && !room.isDone(me)) room.act(me, { type: 'ready', on: true });
      if (room.phase === 'reveal' && mine.some(c => c.id === room.order[room.flipped])) room.act(me, { type: 'flip', index: room.flipped });
      if (room.phase === 'result') room.act(me, { type: 'next' });
      clock.t += 500; room.tick();
      assert.equal(room.hostId, me);
    }
    assert.equal(room.phase, 'over');
    assert.ok(room.history.length >= 1);
    ends.add(room.lives > 0);
  }
  assert.ok(ends.size, 'finished');
});

test('bots wait for people: no timer means no rush, and a sleeping phone pauses the game', () => {
  const { room, ids: [me], clock } = setup(1);
  room.act(me, { type: 'settings', timer: 'off' });
  for (let i = 0; i < 4; i++) room.act(me, { type: 'addBot' });
  room.act(me, { type: 'start' });
  for (let i = 0; i < 1000; i++) { clock.t += 500; room.tick(); }
  assert.equal(room.phase, 'clue');
  assert.equal(room.cards.filter(c => c.submitted).length, 4);

  const timed = setup(1); const id = timed.ids[0];
  for (let i = 0; i < 4; i++) timed.room.act(id, { type: 'addBot' });
  timed.room.act(id, { type: 'start' });
  const left = timed.room.view(id).remaining;
  timed.room.tick(); timed.room.setOnline(id, false);
  for (let i = 0; i < 1000; i++) { timed.clock.t += 500; timed.room.tick(); }
  assert.equal(timed.room.phase, 'clue');
  timed.room.setOnline(id, true);
  assert.equal(timed.room.view(id).remaining, left);
});

test('the host can place a bot’s clue, and the bot leaves it there', () => {
  const { room, ids: [me, guest], clock } = setup(2);
  for (let i = 0; i < 4; i++) room.act(me, { type: 'addBot' });
  room.act(me, { type: 'start' });
  const person = () => { for (const id of [me, guest]) {
    if (room.phase === 'clue') for (const c of room.cards.filter(c => c.owner === id && !c.submitted)) room.act(id, { type: 'clue', cardId: c.id, text: 'crumb' });
    if (room.phase === 'predict' && !room.isDone(id)) room.act(id, { type: 'predict', order: truth(room), lock: true });
  } };
  for (let i = 0; i < 200 && room.phase !== 'debate'; i++) { person(); clock.t += 500; room.tick(); }
  const order = truth(room);
  const bot = room.cards.find(c => room.player(c.owner).bot);
  assert.throws(() => room.act(guest, { type: 'move', cardId: bot.id, to: 0 }), /own clue/);
  for (let i = 0; i < 20; i++) { clock.t += 500; room.tick(); }
  order.forEach((cid, i) => { const c = room.card(cid); room.act(c.owner === guest ? guest : me, { type: 'move', cardId: cid, to: i }); });
  for (let i = 0; i < 20; i++) { clock.t += 500; room.tick(); }
  assert.deepEqual(room.order, order);
  assert.equal(room.phase, 'debate');
  assert.ok(room.players.filter(p => p.bot).every(p => room.isDone(p.id)));
  room.act(me, { type: 'ready', on: true }); room.act(guest, { type: 'ready', on: true }); room.tick();
  assert.equal(room.phase, 'reveal');
});

test('only the host manages bots, and a room holds ten', () => {
  const { room, ids } = setup(3);
  assert.throws(() => room.act(ids[1], { type: 'addBot' }), /host/);
  for (let i = 0; i < 7; i++) room.act(ids[0], { type: 'addBot' });
  assert.throws(() => room.act(ids[0], { type: 'addBot' }), /full/);
  assert.equal(new Set(room.players.map(p => p.name)).size, 10);
  for (let i = 0; i < 7; i++) room.act(ids[0], { type: 'removeBot' });
  assert.throws(() => room.act(ids[0], { type: 'removeBot' }), /no bots/);
  assert.equal(room.players.length, 3);
});

test('a game starts only when everyone is connected and ready', () => {
  const { room, ids } = setup(4);
  room.act(ids[2], { type: 'ready', on: false });
  assert.throws(() => room.act(ids[0], { type: 'start' }), /ready/);
  room.act(ids[2], { type: 'ready', on: true }); room.setOnline(ids[3], false);
  assert.throws(() => room.act(ids[0], { type: 'start' }), /offline/);
  room.act(ids[0], { type: 'kick', playerId: ids[3] });
  room.act(ids[0], { type: 'start' });
  assert.equal(room.phase, 'clue');
});

test('leaving mid-round keeps the clue in play, frees the seat and hands over the host', () => {
  const { room, ids, clock } = setup(5);
  room.act(ids[0], { type: 'addBot' });
  room.act(ids[0], { type: 'start' }); sendClues(room);
  assert.equal(room.phase, 'predict');
  room.act(ids[0], { type: 'leave' });
  assert.equal(room.seated(ids[0]), false);
  assert.equal(room.hostId, ids[1]);
  assert.equal(room.view(ids[1]).players.length, 5);
  assert.equal(room.view(ids[1]).cards.length, 6);
  for (const id of room.players.filter(p => !p.left).map(p => p.id)) if (!room.isDone(id)) room.act(id, { type: 'predict', order: truth(room), lock: true });
  room.tick(); assert.equal(room.phase, 'debate');
  room.act(ids[1], { type: 'move', cardId: room.cards.find(c => c.owner === ids[0]).id, to: 0 });
  for (const p of room.players.filter(p => !p.left)) room.act(p.id, { type: 'ready', on: true });
  room.tick(); assert.equal(room.phase, 'reveal');
  for (let i = 0; i < 60 && room.phase === 'reveal'; i++) { clock.t += 5000; room.tick(); }
  assert.ok(room.view(ids[1]).cards.some(c => c.owner === 'P0'));
  if (room.phase === 'result') { room.act(ids[1], { type: 'next' }); assert.equal(room.cards.some(c => c.owner === ids[0]), false); }
});

test('looks are random but always valid, and nonsense from a phone is ignored', () => {
  const looks = Array.from({ length: 300 }, () => Avatar.randomLook());
  for (const [key, list] of Object.entries(Avatar.options)) assert.equal(new Set(looks.map(l => l[key])).size, list.length);
  const { room } = setup(1);
  const p = room.join('Eve', { colour: '"><script>', shape: 'circle', extra: 1 });
  assert.deepEqual(p.look, { colour: 'gold', shape: 'circle', expression: 'smile', accessory: 'none' });
  const draw = (key, v) => Avatar.draw({ ...p.look, [key]: v });
  for (const [key, list] of Object.entries(Avatar.options)) assert.equal(new Set(list.map(v => draw(key, v))).size, list.length);
  const jester = { ...p.look, accessory: 'jester' };
  assert.equal(Avatar.draw(jester, { crowned: true }), Avatar.draw(p.look, { crowned: true }));
});

test('a mystery clue hides its owner’s face too', () => {
  for (let seed = 1; seed < 80; seed++) {
    const { room, ids } = setup(6, seed);
    room.act(ids[0], { type: 'start' }); room.round = 4; room.startRound();
    if (!room.has('mystery')) continue;
    sendClues(room);
    for (const id of ids) { const c = room.view(id).cards.find(c => c.id === room.mysteryId); if (!c.mine) assert.equal(c.look, null); }
    return;
  }
  assert.fail('never drew a mystery clue');
});

test('every possible stack of twists has enough themes that suit all of it', () => {
  for (const t of THEMES) {
    for (const note of (t[3] ?? '').split(' ').filter(Boolean)) assert.ok(MODS[note.replace('-', '')]?.needsFit, t[0] + ': ' + note);
    assert.ok(t.length <= 5 && t[0] && t[1] && t[2]);
  }
  assert.equal(new Set(THEMES.map(t => t[0])).size, THEMES.length);
  const ofType = type => [null, ...Object.keys(MODS).filter(id => MODS[id].type === type)];
  const allow = mods => !CLASHES.some(pair => pair.every(id => mods.includes(id)));
  for (const clue of ofType('clue')) for (const number of ofType('number')) for (const theme of ofType('theme')) {
    const mods = [clue, number, theme].filter(Boolean);
    if (!allow(mods)) continue;
    const suited = THEMES.filter(t => mods.every(m => !MODS[m].needsFit || suits(t, m)));
    assert.ok(suited.length >= 5, mods + ' has only ' + suited.length);
  }
});

test('fussy twists only meet themes that suit them, and themes keep changing', () => {
  for (const mods of [['food'], ['movie'], ['animal'], ['person'], ['below'], ['era'], ['food', 'below', 'split'], ['movie', 'below', 'split'], ['person', 'below', 'era'], ['animal', 'below', 'flip']]) {
    const { room, ids } = setup(5);
    room.act(ids[0], { type: 'start' });
    room.mods = mods;
    const seen = new Set(), wanted = THEMES.filter(t => mods.every(m => !MODS[m].needsFit || suits(t, m))).map(t => t[0]);
    let before = [];
    for (let i = 0; i < 400; i++) { // far more than there are suitable themes, so they must recycle
      room.act(ids[0], { type: 'newTheme' });
      const titles = room.themes.map(t => t.title);
      assert.equal(new Set(titles).size, mods.includes('split') ? 2 : 1);
      if (!mods.includes('split')) assert.notDeepEqual(titles, before);
      for (const t of room.themes) {
        assert.ok(wanted.includes(t.title), t.title + ' with ' + mods); seen.add(t.title);
        const [, low, high, , below] = THEMES.find(x => x[0] === t.title), bottom = mods.includes('below') ? below : low;
        assert.deepEqual([t.low, t.high], mods.includes('flip') ? [high, bottom] : [bottom, high]);
      }
      before = titles;
    }
    assert.equal(seen.size, wanted.length);
  }
  // Without those twists, every theme still turns up.
  const { room, ids } = setup(5); room.act(ids[0], { type: 'start' }); room.mods = ['emoji'];
  const all = new Set();
  for (let i = 0; i < 400; i++) { room.act(ids[0], { type: 'newTheme' }); all.add(room.themes[0].title); }
  assert.equal(all.size, THEMES.length);
});

// Starts a round with exactly these twists.
function roundWith(mods, n = 6, seed = 1) {
  const g = setup(n, seed);
  g.room.act(g.ids[0], { type: 'start' }); g.room.mods = mods; g.room.act(g.ids[0], { type: 'newTheme' });
  return g;
}

test('number twists deal the numbers they promise, without giving the range away', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const ends = roundWith(['ends'], 10, seed).room.cards.map(c => c.number);
    assert.ok(ends.every(n => (n >= 1 && n <= 30) || (n >= 71 && n <= 100)));
    const { room, ids } = roundWith(['packed'], 10, seed), nums = room.cards.map(c => c.number);
    assert.equal(new Set(nums).size, 10);
    assert.ok(Math.min(...nums) >= 1 && Math.max(...nums) <= 100 && Math.max(...nums) - Math.min(...nums) < 40);
    assert.deepEqual(room.view(ids[0]).range, { min: 1, max: 100 });
  }
});

test('three words and first letter are enforced', () => {
  assert.equal(clueError('a big spider', ['three']), null);
  assert.ok(clueError('big spider', ['three'])); assert.ok(clueError('a very big spider', ['three']));
  assert.equal(clueError('“Spiders”', ['letter'], 'S'), null); assert.equal(clueError('spiders', ['letter'], 'S'), null);
  assert.match(clueError('a spider', ['letter'], 'S'), /letter S/);
  for (const letter of LETTERS) for (let level = 0; level < 10; level++) assert.equal(clueError(botClue(level, ['letter'], [], Math.random, letter), ['letter'], letter), null);
});

test('missing vowels hides them from everyone but the writer, until the reveal', () => {
  assert.equal(dropVowels('Dark attic at night'), 'Drk ttc t nght'); assert.equal(dropVowels('Café'), 'Cf'); assert.equal(dropVowels('Io'), 'Io');
  const { room, ids } = roundWith(['vowels']);
  sendClues(room);
  for (const c of room.view(ids[0]).cards) assert.equal(c.clue, c.mine ? 'crumb' : 'crmb');
  predictAll(room, ids); readyAll(room, ids); room.flipNext();
  assert.equal(room.view(ids[0]).cards[0].clue, 'crumb');
});

test('lights out and the mystery guest hide names, and tell only the owner', () => {
  const { room, ids } = roundWith(['lights']);
  sendClues(room);
  for (const id of ids) for (const c of room.view(id).cards) {
    assert.equal(c.owner, c.mine ? room.names[id] : null); assert.equal(c.look === null, !c.mine); assert.equal(c.secret, c.mine);
  }
  predictAll(room, ids); readyAll(room, ids); room.flipNext();
  assert.ok(room.view(ids[0]).cards[0].owner);
  const guest = roundWith(['mystery']); sendClues(guest.room);
  for (const id of guest.ids) for (const c of guest.room.view(id).cards) assert.equal(c.secret, c.mine && c.id === guest.room.mysteryId);
});

test('limited moves are shared, run out, and are always enough to fix the order', () => {
  const { room, ids } = roundWith(['moves']);
  sendClues(room); predictAll(room, ids);
  assert.equal(room.view(ids[0]).movesLeft, 8);
  arrange(room, truth(room)); assert.deepEqual(room.order, truth(room));
  const c = room.card(room.order[0]);
  for (let i = 0; room.movesLeft > 0; i++) room.act(c.owner, { type: 'move', cardId: c.id, to: i % 2 ? 0 : 3 });
  assert.throws(() => room.act(c.owner, { type: 'move', cardId: c.id, to: 5 }), /no moves left/);
  readyAll(room, ids); assert.equal(room.phase, 'reveal');
  const plain = roundWith([]); sendClues(plain.room); predictAll(plain.room, plain.ids); assert.equal(plain.room.view(plain.ids[0]).movesLeft, null);
});

test('rush never comes up when the timers are off', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const { room, ids } = setup(5, seed);
    room.act(ids[0], { type: 'settings', timer: 'off' }); room.act(ids[0], { type: 'start' });
    room.round = 4; room.startRound(); assert.ok(!room.has('rush'));
  }
});

test('every twist reads as finished text', () => {
  for (const id of Object.keys(MODS)) {
    const { room, ids } = roundWith([id]);
    const [m] = room.view(ids[0]).mods;
    assert.equal(typeof m.name, 'string'); assert.match(m.text, /^[A-Z].*[.!]$/); assert.doesNotMatch(m.name + m.text, /undefined|null/);
  }
});

test('without predictions, clues lead straight to the debate and nothing is scored', () => {
  assert.equal(new Room('NEW').settings.predictions, false);
  const { room, ids, clock } = setup(6);
  assert.throws(() => room.act(ids[1], { type: 'settings', predictions: false }), /host/);
  room.act(ids[0], { type: 'settings', predictions: false }); room.act(ids[0], { type: 'start' });
  for (let r = 1; r <= 5; r++) {
    sendClues(room); assert.equal(room.phase, 'debate');
    arrange(room, truth(room)); readyAll(room, ids); flipAll(room, clock);
    const { result } = room.view(ids[0]);
    for (const key of ['scores', 'best', 'clearest', 'beatGroup']) assert.deepEqual(result[key], []);
    assert.ok(result.flawless);
    if (r < 5) room.act(ids[0], { type: 'next' });
  }
  assert.equal(room.phase, 'over'); assert.deepEqual(room.view(ids[0]).standings, []);
});

test('without predictions, a half-typed clue still counts and vanishing clues last longer', () => {
  const { room, ids, clock } = roundWith(['vanish']);
  room.settings.predictions = false; room.act(ids[0], { type: 'newTheme' });
  const c = room.cards[0]; room.act(c.owner, { type: 'draft', cardId: c.id, text: 'spider' });
  assert.match(room.view(ids[0]).mods[0].text, /30 seconds/);
  room.act(ids[0], { type: 'skip', phase: 'clue' });
  assert.equal(room.phase, 'debate'); assert.equal(c.clue, 'spider');
  clock.t += 25000; assert.equal(room.vanished(), false); clock.t += 6000; assert.equal(room.vanished(), true);
});

for (const rounds of [5, 7, 10]) test(`a ${rounds}-round game runs its full length, with twists that build up and fit together`, () => {
  for (const n of [3, 5, 10]) for (let seed = 1; seed <= 40; seed++) {
    const { room, ids, clock } = setup(n, seed);
    room.settings.predictions = false;
    room.act(ids[0], { type: 'settings', rounds: String(rounds) });
    room.act(ids[0], { type: 'start' });
    assert.equal(room.view(ids[0]).totalRounds, rounds);
    assert.equal(room.maxLives, livesFor(room.cards.length, rounds));
    let before = [];
    for (let r = 1; r <= rounds; r++) {
      assert.deepEqual(room.mods.map(m => MODS[m].type), ROUND_TYPES[rounds][r - 1]);
      for (const m of room.mods) assert.ok(!before.includes(m), m + ' came up twice in a row');
      for (const pair of CLASHES) assert.ok(!pair.every(m => room.mods.includes(m)));
      before = room.mods;
      sendClues(room); arrange(room, truth(room)); readyAll(room, ids); flipAll(room, clock);
      assert.equal(room.phase, r === rounds ? 'over' : 'result');
      if (r < rounds) room.act(ids[0], { type: 'next' });
    }
    assert.equal(room.view(ids[0]).history.length, rounds);
  }
});

test('only the listed game lengths are accepted', () => {
  const { room, ids } = setup(4);
  for (const rounds of ['6', 0, '1000', 'toString', null]) room.act(ids[0], { type: 'settings', rounds });
  assert.equal(room.settings.rounds, 5);
  room.act(ids[0], { type: 'settings', rounds: 10 });
  assert.equal(room.settings.rounds, 10);
  assert.throws(() => room.act(ids[1], { type: 'settings', rounds: 5 }), /host/);
});

test('everyone gets one award of their own at the end, and its facts are true', () => {
  for (const n of [3, 6, 10]) for (let seed = 1; seed <= 40; seed++) {
    const { room, ids, clock } = setup(n, seed);
    room.settings.predictions = false;
    room.act(ids[0], { type: 'start' });
    const numbers = {};
    for (let r = 1; r <= 5; r++) {
      if (room.range.min > 0) for (const c of room.cards) (numbers[c.owner] ??= []).push(c.number);
      for (const c of [...room.cards]) { clock.t += 1000; room.act(c.owner, { type: 'clue', cardId: c.id, text: clueFor(room) }); }
      room.tick(); arrange(room, truth(room)); readyAll(room, ids); flipAll(room, clock);
      if (r < 5) { assert.equal(room.view(ids[0]).awards, undefined); room.act(ids[0], { type: 'next' }); }
    }
    const v = room.view(ids[1]);
    assert.equal(v.awards.length, n);
    assert.equal(v.awards.filter(a => a.you).length, 1);
    const titles = v.awards.map(a => a.title).filter(t => t !== 'Model Passenger' && t !== 'Great Minds');
    assert.equal(new Set(titles).size, titles.length);
    for (const a of v.awards) {
      assert.doesNotMatch(a.text, /undefined|NaN|Infinity/);
      const mine = numbers[ids[Number(a.name.slice(1))]], average = a.text.match(/averaged (\d+)/);
      if (average) assert.equal(Number(average[1]), Math.round(mine.reduce((x, y) => x + y) / mine.length));
    }
    assert.ok(v.closest.gap > 0 && v.closest.high.number - v.closest.low.number === v.closest.gap);
  }
});

// Plays one round in the given order. move: [player, card, place] to make last, before everyone agrees.
function playRound(room, ids, clock, { clues, order = truth, last } = {}) {
  room.cards.forEach((c, i) => room.act(c.owner, { type: 'clue', cardId: c.id, text: clues?.[i] ?? 'crumb' + 'abcdefghij'[i] }));
  room.tick(); clock.t += 60000;
  room.order = order(room);
  if (last) last();
  readyAll(room, ids); flipAll(room, clock);
}
function quiet(n) { // no twists or predictions, one number each
  const all = setup(n);
  all.room.settings = { ...all.room.settings, predictions: false, twists: false, each: '1' };
  all.room.act(all.ids[0], { type: 'start' });
  return all;
}
const spreadOut = room => room.cards.forEach((c, i) => { c.number = 10 + i * 20; });
const swapped = room => { const o = truth(room); [o[0], o[1]] = [o[1], o[0]]; return o; };
const awardsOf = (room, id) => room.view(id).awards.find(a => a.you);

test('the last move is credited with the cables it saved or snapped', () => {
  const { room, ids, clock } = quiet(5);
  const moveTo = (cid, to) => { const id = room.card(cid).owner; room.act(id, { type: 'move', cardId: cid, to }); return id; };
  let hero, culprit;
  spreadOut(room);
  playRound(room, ids, clock, { order: swapped, last: () => { hero = moveTo(truth(room)[0], 0); } });
  assert.equal(room.result.misses, 0);
  assert.deepEqual(room.stats[hero].saved, { clue: 'crumba', round: 1, count: 1 });
  room.act(ids[0], { type: 'next' }); spreadOut(room);
  // Nudged down one floor at a time: all one move, judged from where it began.
  playRound(room, ids, clock, { last: () => { const top = truth(room)[4]; for (const to of [3, 2, 1]) { clock.t += 500; culprit = moveTo(top, to); } } });
  assert.equal(room.stats[culprit].famous.round, 2);
  assert.equal(room.stats[culprit].famous.count, room.result.misses);
  assert.ok(room.stats[culprit].moves <= 2);
});

test('changing your mind, agreeing last and matching clues are noticed', () => {
  const { room, ids, clock } = quiet(5);
  for (let r = 1; r <= 5; r++) {
    playRound(room, ids, clock, { clues: r === 2 ? ['Pizza!', 'pizza', 'a', 'b', 'c'] : r === 3 ? ['x', 'x', 'x', 'x', 'y'] : undefined, last: () => {
      const c = room.cards[0];
      if (r === 1) for (let i = 0; i < 6; i++) { clock.t += 5000; room.act(c.owner, { type: 'move', cardId: c.id, to: room.order.indexOf(c.id) ? 0 : 4 }); }
    } });
    if (r === 1) assert.ok(Object.values(room.stats).some(s => s.fiddle?.count === 6));
    if (r < 5 && room.phase === 'result') { room.lives = room.maxLives; room.act(ids[0], { type: 'next' }); }
  }
  assert.equal(room.stats[ids[4]].held, 5); // readyAll goes in seat order
  const twins = Object.values(room.stats).filter(s => s.twin);
  assert.deepEqual(twins.map(s => s.twin.round), [2, 2]); // four of the same in round 3 is too many to count
  const texts = room.view(ids[0]).awards.filter(a => a.title === 'Great Minds').map(a => a.text);
  assert.equal(texts.length, 2);
  assert.match(texts[0], /^Wrote “[Pp]izza!?” in round 2, and so did P\d$/);
});

test('a comeback needs a single cable and a win', () => {
  for (const close of [true, false]) {
    const { room, ids, clock } = quiet(5);
    for (let r = 1; r <= 5; r++) {
      spreadOut(room);
      if (close && r === 2) room.lives = 2;
      playRound(room, ids, clock, { order: close && r === 2 ? swapped : truth });
      if (r < 5) room.act(ids[0], { type: 'next' });
    }
    const v = room.view(ids[0]);
    assert.equal(v.won, true);
    assert.deepEqual(v.comeback, close ? { round: 2 } : null);
  }
});

function toVote(n = 4) {
  const all = quiet(n), { room, ids, clock } = all;
  for (let r = 1; r <= 5; r++) { playRound(room, ids, clock); if (r < 5) room.act(ids[0], { type: 'next' }); }
  all.of = i => room.clues.find(c => c.owner === ids[i]).id;
  all.vote = (i, clueId) => room.act(ids[i], { type: 'vote', clueId });
  return all;
}

test('the vote is secret until everyone has voted, then names the winner', () => {
  const { room, ids, of, vote } = toVote();
  assert.equal(room.phase, 'over');
  assert.throws(() => vote(0, of(0)), /your own/);
  assert.throws(() => vote(0, 'nope'), /Unknown/);
  vote(0, of(1)); vote(1, of(2)); vote(2, of(1)); room.tick();
  for (const id of ids) {
    const v = room.view(id);
    assert.equal(v.vote.closed, false); assert.equal(v.vote.count, 3); assert.equal(v.vote.of, 4);
    assert.deepEqual(v.vote.winners, []); assert.equal(v.vote.most, null);
    assert.ok(v.clues.every(c => c.owner === null));
  }
  vote(0, of(2)); vote(0, of(1)); // changing your mind still leaves one vote
  vote(3, of(2)); vote(3, of(1)); room.tick();
  const v = room.view(ids[1]).vote;
  assert.equal(v.closed, true); assert.equal(v.most, 3);
  assert.deepEqual(v.winners.map(w => [w.owner, w.you]), [['P1', true]]);
  assert.throws(() => vote(0, of(2)), /already counted/);
});

test('the host can count early, and someone who left does not hold up the vote', () => {
  const a = toVote();
  assert.throws(() => a.room.act(a.ids[0], { type: 'countVotes' }), /Nobody/);
  a.vote(1, a.of(0));
  assert.throws(() => a.room.act(a.ids[1], { type: 'countVotes' }), /host/);
  a.room.act(a.ids[0], { type: 'countVotes' });
  assert.equal(a.room.view(a.ids[2]).vote.winners[0].owner, 'P0');
  a.room.act(a.ids[0], { type: 'again' });
  assert.deepEqual([a.room.votes, a.room.clues, a.room.voteClosed], [{}, [], false]);

  const b = toVote();
  for (const i of [0, 1, 2]) b.vote(i, b.of(3));
  b.room.act(b.ids[3], { type: 'leave' }); b.room.tick();
  assert.equal(b.room.voteClosed, true);
  assert.equal(b.room.view(b.ids[0]).vote.winners[0].owner, 'P3');

  const late = toVote(), id = late.room.join('Late').id;
  late.room.setOnline(id, true);
  assert.equal(late.room.view(id).vote.can, false);
  assert.throws(() => late.room.act(id, { type: 'vote', clueId: late.of(0) }), /played/);
});

test('bots vote for other people’s clues', () => {
  const { room, ids, clock } = setup(1);
  for (let i = 0; i < 4; i++) room.addBot();
  Object.assign(room.settings, { predictions: false, timer: 'off' });
  room.act(ids[0], { type: 'start' });
  for (let i = 0; i < 4000 && room.phase !== 'over'; i++) {
    clock.t += 500;
    if (room.phase === 'clue') for (const c of room.cards) if (c.owner === ids[0] && !c.submitted) room.act(ids[0], { type: 'clue', cardId: c.id, text: clueFor(room) });
    if (room.phase === 'debate' && !room.ready.has(ids[0])) room.act(ids[0], { type: 'ready', on: true });
    if (room.phase === 'result') room.act(ids[0], { type: 'next' });
    room.tick();
  }
  assert.equal(room.phase, 'over');
  for (let i = 0; i < 20; i++) { clock.t += 500; room.tick(); }
  assert.equal(Object.keys(room.votes).length, 4);
  for (const [id, clue] of Object.entries(room.votes)) assert.notEqual(room.clues.find(c => c.id === clue).owner, id);
  assert.equal(room.voteClosed, false); // still waiting for the person
});

test('a tied vote goes to one run-off between the tied clues', () => {
  const { room, ids, of, vote } = toVote(5);
  vote(0, of(1)); vote(1, of(0)); vote(2, of(1)); vote(3, of(0)); vote(4, of(2)); room.tick();
  let v = room.view(ids[3]);
  assert.deepEqual([v.vote.closed, v.vote.final, v.vote.count, v.vote.of], [false, true, 0, 5]);
  assert.deepEqual(v.clues.map(c => c.id).sort(), [of(0), of(1)].sort());
  assert.ok(v.clues.every(c => c.owner === null));
  assert.throws(() => vote(3, of(2)), /Unknown/); // out of the running
  vote(0, of(1)); vote(1, of(0)); vote(2, of(1)); vote(3, of(0)); vote(4, of(1)); room.tick();
  v = room.view(ids[3]);
  assert.equal(v.vote.closed, true);
  assert.deepEqual(v.vote.winners.map(w => w.owner), ['P1']);

  // Still tied after the run-off: they share it.
  const b = toVote(4);
  for (let round = 0; round < 2; round++) { b.vote(0, b.of(1)); b.vote(1, b.of(0)); b.vote(2, b.of(1)); b.vote(3, b.of(0)); b.room.tick(); }
  assert.equal(b.room.voteClosed, true);
  assert.equal(b.room.view(b.ids[0]).vote.winners.length, 2);

  // Every finalist belongs to one person, and only they are left: nobody could vote, so it ends there.
  const c = toVote(3), mine = c.room.clues.filter(x => x.owner === c.ids[0]);
  c.vote(1, mine[0].id); c.vote(2, mine[1].id);
  c.room.act(c.ids[1], { type: 'leave' }); c.room.act(c.ids[2], { type: 'leave' });
  c.room.act(c.ids[0], { type: 'countVotes' });
  assert.equal(c.room.voteClosed, true);
});

test('the clues out of place are the fewest you could take out to leave the rest in order', () => {
  const marks = (numbers, margin = 0) => judge(numbers, margin).map(v => v[0]).join('');
  assert.equal(marks([20, 70, 30, 40, 50, 90]), 'omoooo'); // one clue far too low is one mistake
  assert.equal(marks([50, 60, 10, 20, 30, 90]), 'mmoooo'); // and nothing stays good above a higher floor
  assert.equal(marks([90, 80, 70, 60, 50]), 'ommmm');
  assert.equal(marks([10, 9, 50, 40, 60], 3), 'onomo');
  assert.equal(marks([12, 10, 8], 3), 'onm'); // 12 and 8 are too far apart, even with 10 in between
  // Every order of six floors, against trying every possible set of clues to take out.
  const orders = a => (a.length < 2 ? [a] : a.flatMap((x, i) => orders(a.toSpliced(i, 1)).map(rest => [x, ...rest])));
  for (const margin of [0, 3]) for (const order of orders([10, 12, 15, 17, 30, 32])) {
    let fewest = 6, before = 0;
    for (let set = 0; set < 64; set++) {
      const rest = order.filter((_, i) => set >> i & 1);
      if (rest.every((n, i) => rest.slice(0, i).every(low => n >= low - margin))) fewest = Math.min(fewest, 6 - rest.length);
    }
    // Revealed one floor at a time, the count only ever goes up by one, on a floor that is out of place itself.
    for (let i = 1; i <= 6; i++) {
      const verdicts = judge(order.slice(0, i), margin), count = verdicts.filter(v => v === 'miss').length;
      assert.ok(count === before || (count === before + 1 && verdicts.at(-1) === 'miss'));
      before = count;
    }
    assert.equal(before, fewest, order.join(' '));
  }
});

test('each floor is compared with the one before, then the fewest clues are taken out', () => {
  const { room, ids, clock } = quiet(8);
  const play = numbers => {
    const before = room.lives, seen = [], look = () => room.view(ids[0]);
    sendClues(room); room.toDebate(); room.order = room.cards.map(c => c.id);
    numbers.forEach((n, i) => { room.cards[i].number = n; });
    room.toReveal();
    for (let i = 0; i < 8; i++) { room.flipNext(); seen.push(before - look().lives); }
    const live = look().flips.map(v => v[0]).join('');
    clock.t += 4000; room.tick();
    const fix = look();
    if (fix.phase === 'reveal') { clock.t += 9000; room.tick(); }
    return { seen: seen.join(''), live, fixed: fix.fixed, out: fix.flips.map(v => v[0]).join(''), more: fix.lastFlip.more, lost: before - look().lives };
  };
  // One clue far too low: one drop on the way up, and one clue to take out.
  assert.deepEqual(play([10, 70, 30, 40, 50, 60, 80, 90]), { seen: '00111111', live: 'oomooooo', fixed: true, out: 'omoooooo', more: 0, lost: 1 });
  assert.equal(room.closest.gap, 10);
  room.act(ids[0], { type: 'next' });
  // One drop, but two clues have to go, so the second cable snaps at the end.
  assert.deepEqual(play([50, 60, 10, 20, 30, 70, 80, 90]), { seen: '00111111', live: 'oomooooo', fixed: true, out: 'mmoooooo', more: 1, lost: 2 });
  room.act(ids[0], { type: 'next' }); room.lives = 6;
  // Backwards: never more than two cables.
  assert.deepEqual(play([90, 80, 70, 60, 50, 40, 30, 20]), { seen: '01222222', live: 'ommmmmmm', fixed: true, out: 'ommmmmmm', more: 0, lost: 2 });
  assert.equal(room.closest.gap, 10, 'floors out of place are never the closest call');
  room.act(ids[0], { type: 'next' }); room.lives = room.maxLives;
  // Nothing to take out: straight to the result.
  assert.equal(play([10, 20, 30, 40, 50, 60, 70, 80]).fixed, false);
  assert.deepEqual(room.history.map(h => [h.misses, h.snapped]), [[1, 1], [2, 2], [7, 2], [0, 0]]);
});

test('the drops seen on the way up never cost more than the clues taken out', () => {
  const { room } = quiet(8);
  for (let i = 0; i < 3000; i++) {
    room.cards.forEach((c, k) => { c.number = (i * 37 + k * k * 53 + (i >> 3) * k * 11) % 60; });
    room.order = room.cards.map(c => c.id); room.lives = room.maxLives; room.toReveal();
    while (room.flipped < 8) room.flipNext();
    const seen = room.maxLives - room.lives, due = room.snapsIn(room.order);
    assert.ok(seen <= due);
    if (due) { room.takeOut(); assert.equal(room.maxLives - room.lives, due); }
  }
});

test('a floor reveals itself after a few seconds, unless its owner does it first', () => {
  const { room, ids, clock } = quiet(5);
  sendClues(room); arrange(room, truth(room)); readyAll(room, ids);
  const owner = () => room.card(room.order[room.flipped]).owner;
  clock.t += 4500; room.tick(); assert.equal(room.flipped, 0);
  clock.t += 600; room.tick(); assert.equal(room.flipped, 1);
  clock.t += 2000; room.act(owner(), { type: 'flip', index: 1 }); assert.equal(room.flipped, 2);
  clock.t += 4500; room.tick(); assert.equal(room.flipped, 2, 'the next floor gets its own full wait');
  clock.t += 600; room.tick(); assert.equal(room.flipped, 3);
});

test('the host can choose the number of cables, up to one for each round', () => {
  const { room, ids } = setup(5);
  const set = s => { room.act(ids[0], { type: 'settings', ...s }); return room.settings.cables; };
  assert.equal(room.settings.cables, 'auto'); assert.equal(room.view(ids[0]).autoCables, 3);
  assert.throws(() => room.act(ids[1], { type: 'settings', cables: '5' }), /Only the host/);
  assert.equal(set({ cables: '2' }), 2);
  for (const cables of ['0', '11', '-1', '2.5', 'many', null, {}, ['3', '4']]) assert.equal(set({ cables }), 2);
  assert.equal(set({ cables: '9' }), 5); // five rounds
  assert.equal(set({ rounds: '10', cables: '9' }), 9);
  assert.equal(set({ rounds: '7' }), 7); // a shorter game brings it down too
  set({ cables: '1' });
  room.act(ids[0], { type: 'start' });
  assert.equal(room.lives, 1); assert.equal(room.maxLives, 1);
});

test('a round cannot snap cables that are not there', () => {
  const { room, ids, clock } = quiet(5);
  const play = numbers => {
    sendClues(room); room.toDebate(); room.order = room.cards.map(c => c.id); room.lives = 1;
    numbers.forEach((n, i) => { room.cards[i].number = n; });
    room.toReveal(); while (room.flipped < 5) room.flipNext();
    clock.t += 4000; room.tick();
    return room.view(ids[0]);
  };
  const v = play([50, 60, 10, 20, 30]); // one drop, two clues to take out
  assert.equal(v.fixed, true); assert.equal(v.lives, 0); assert.equal(v.lastFlip.more, 0);
  clock.t += 9000; room.tick();
  assert.equal(room.phase, 'over'); assert.deepEqual(room.history.map(h => [h.misses, h.snapped]), [[2, 1]]);
});
