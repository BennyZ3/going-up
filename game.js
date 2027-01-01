// All game rules live here, with no networking, so they can be tested directly.
const THEMES = require('./themes');
const Avatar = require('./public/avatar');
const { NAMES: BOT_NAMES, botClue } = require('./bots');
const { awardsFor, blank } = require('./awards');

const MAX_PLAYERS = 10;
const MIN_PLAYERS = 3; // designed for 4+, but 3 is handy for a quick try-out
const AWAY_GRACE = 15000; // a phone that locks briefly is not treated as gone
const FLIP_TIME = 5000; // then a floor reveals itself

const TIMES = {
  normal: { clue: 60, predict: 60, debate: 120 },
  relaxed: { clue: 120, predict: 120, debate: 240 },
  off: null,
};

// Names and texts can be functions of the round's details (its letter, role and so on), picked in deal().
const MODS = {
  oneword: { type: 'clue', name: 'One word', text: 'Your clue must be a single word.' },
  three: { type: 'clue', name: 'Three words', text: 'Your clue must be exactly three words.' },
  letter: { type: 'clue', name: d => `Letter ${d.letter}`, text: d => `Every clue must start with the letter ${d.letter}.` },
  emoji: { type: 'clue', name: 'Emoji only', text: 'Your clue can only be emoji, with no words.' },
  noe: { type: 'clue', name: 'No letter E', text: 'Your clue can’t contain the letter E.' },
  food: { type: 'clue', name: 'Make it food', text: 'Your clue must be a food or drink that fits your number.', needsFit: true },
  movie: { type: 'clue', name: 'At the movies', text: 'Your clue must be a movie or TV show that fits your number.', needsFit: true },
  animal: { type: 'clue', name: 'Animal kingdom', text: 'Your clue must be an animal that fits your number.', needsFit: true },
  person: { type: 'clue', name: 'Famous faces', text: 'Your clue must be a famous person or character who fits your number.', needsFit: true },
  two: { type: 'number', name: 'Double trouble', text: 'Everyone gets two numbers. To make up for it, a number up to 6 too low is forgiven instead of 3.' },
  middle: { type: 'number', name: 'Crowded middle', text: 'Every number is between 25 and 75, so they’re harder to tell apart.' },
  ends: { type: 'number', name: 'Middle floors closed', text: 'No number is between 31 and 70. Everyone is near the bottom or near the top.' },
  packed: { type: 'number', name: 'Packed elevator', text: 'All the numbers are within 40 of each other, but nobody knows which part of the scale they’re in.' },
  below: { type: 'number', name: 'The basement', text: 'Numbers run from −50 to 50. Zero is neutral, and below zero is the opposite.', needsFit: true },
  split: { type: 'theme', name: 'Two themes', text: 'Half the clues use a second theme, but they all go in the same tower.' },
  shoes: { type: 'theme', name: 'In their shoes', text: 'Answer as the player named in your question, not as yourself.' },
  role: { type: 'theme', name: d => `As ${d.role}`, text: d => `Everyone answers as ${d.role} would.` },
  era: { type: 'theme', name: 'Time travel', text: d => `Everyone answers as if they lived in ${d.era}.`, needsFit: true },
  flip: { type: 'theme', name: 'Upside down', text: 'The two ends of the scale have swapped places, so read them before you write.' },
  rush: { type: 'lineup', name: 'Rush', text: 'Half the usual time to debate.' },
  vanish: { type: 'lineup', name: 'Vanishing clues', text: d => `Clues disappear ${d.seconds} seconds into the debate, so remember them.` },
  mystery: { type: 'lineup', name: 'Mystery guest', text: 'One clue has no name on it. If it’s marked as yours in secret, don’t give yourself away.' },
  lights: { type: 'lineup', name: 'Lights out', text: 'No clue has a name on it until it’s revealed. Don’t say which one is yours.' },
  vowels: { type: 'lineup', name: 'Missing vowels', text: 'Everyone else’s clues have lost their vowels until they’re revealed. Don’t read yours out.' },
  moves: { type: 'lineup', name: 'Limited moves', text: 'The whole group shares a set number of moves, so agree before anyone taps.' },
  silence: { type: 'lineup', name: 'Silence', text: 'No talking while you work out the order.' },
};
// Pairs that would cancel out or contradict each other.
const CLASHES = [['emoji', 'vowels'], ['movie', 'era']];
const LETTERS = ['B', 'C', 'M', 'P', 'S', 'T']; // easy ones to start a clue with
const ROLES = ['a pirate', 'a five-year-old', 'a cat', 'a vampire', 'an alien', 'a medieval knight', 'a spoilt celebrity', 'a very old wizard'];
const ERAS = ['the Stone Age', 'ancient Rome', 'the Middle Ages', 'the 1980s', 'the year 3000'];
const WEIGHT = { silence: 0.35 }; // debate is the heart of the game, so silence is rare
// The types of twist in each round, for each length of game. Longer games build up more slowly, and mix the types.
const ROUND_TYPES = {
  5: [[], ['clue'], ['clue', 'number'], ['clue', 'number', 'theme'], ['clue', 'number', 'theme', 'lineup']],
  7: [[], ['clue'], ['number'], ['clue', 'theme'], ['number', 'lineup'], ['clue', 'number', 'theme'], ['clue', 'number', 'theme', 'lineup']],
  10: [[], ['clue'], ['number'], ['clue', 'theme'], ['clue', 'lineup'], ['number', 'theme'], ['clue', 'number', 'lineup'],
    ['clue', 'theme', 'lineup'], ['clue', 'number', 'theme'], ['clue', 'number', 'theme', 'lineup']],
};
const MAX_SNAPS = 2; // the most cables one round can cost
const EXTRA_LIVES = { 5: 0, 7: 2, 10: 4 }; // by simulation, 7 rounds is then about as hard as 5, and 10 is harder

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function clueError(text, modIds = [], letter) {
  if (!text) return 'Write a clue first.';
  if (/\p{N}/u.test(text)) return 'No numbers in clues.';
  if (modIds.includes('oneword') && /\s/.test(text)) return 'One word only this round.';
  if (modIds.includes('three') && text.split(/\s+/).length !== 3) return 'Exactly three words this round.';
  if (modIds.includes('letter') && text.normalize('NFD').match(/\p{L}/u)?.[0].toUpperCase() !== letter) return `Start with the letter ${letter} this round.`;
  if (modIds.includes('emoji') && (/\p{L}/u.test(text) || !/\p{Extended_Pictographic}|\p{RI}/u.test(text))) return 'Emoji only this round.';
  if (modIds.includes('noe') && /e/i.test(text.normalize('NFD'))) return 'No letter E this round.';
  return null;
}

function dropVowels(text) {
  const left = text.normalize('NFD').replace(/[aeiou]\p{M}*/giu, '').normalize('NFC').replace(/\s+/g, ' ').trim();
  return /\p{L}/u.test(left) ? left : text;
}

// The fewest clues to take out so that the rest run from lowest to highest. Those are the ones out of place.
// Numbers within the margin of each other may be either way round. When it could be either of two clues, the later one is blamed.
function judge(numbers, margin) {
  const memo = new Map();
  const most = (i, top) => {
    if (i === numbers.length) return 0;
    const key = i + ':' + top;
    if (!memo.has(key)) memo.set(key, Math.max(most(i + 1, top), fits(i, top) ? 1 + most(i + 1, Math.max(top, numbers[i])) : 0));
    return memo.get(key);
  };
  const fits = (i, top) => numbers[i] >= top - margin;
  let top = -Infinity;
  return numbers.map((n, i) => {
    if (!fits(i, top) || 1 + most(i + 1, Math.max(top, n)) < most(i, top)) return 'miss';
    const verdict = n > top ? 'ok' : 'near';
    top = Math.max(top, n);
    return verdict;
  });
}

// Share of all pairs placed the right way round. One misplaced card can't wreck the score.
function accuracy(order, numberOf) {
  const nums = order.map(numberOf);
  const n = numberOf.count ?? nums.length;
  let right = 0;
  for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) if (nums[i] < nums[j]) right++;
  const total = (n * (n - 1)) / 2;
  return total ? right / total : 0;
}

const fill = (text, detail) => typeof text === 'function' ? text(detail) : text;
const suits = (theme, mod) => {
  const notes = (theme[3] ?? '').split(' ');
  return mod === 'below' ? !!theme[4] : mod === 'era' ? !notes.includes('-era') : notes.includes(mod);
};

// "Pizza!" and "pizza" are the same clue.
const sameClue = clue => clue.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{Extended_Pictographic}\p{RI}]/gu, '') || clue;
const ONE_MOVE = 4000; // nudging the same clue again within this time is all one move, for the awards

const livesFor = (cards, rounds = 5) => Math.max(3, cards - 2) + EXTRA_LIVES[rounds];

class Room {
  constructor(code, { rng = Math.random, now = Date.now } = {}) {
    Object.assign(this, { code, rng, now });
    this.players = [];
    this.names = {}; // kept after someone leaves, for the scores
    this.deals = 0;
    this.nextId = 1;
    this.hostId = null;
    this.settings = { each: 'auto', timer: 'normal', twists: true, predictions: false, rounds: 5, cables: 'auto' };
    this.usedThemes = new Set();
    this.toLobby();
  }

  toLobby() {
    this.players = this.players.filter(p => !p.left);
    this.phase = 'lobby';
    this.round = 0;
    this.mods = [];
    this.usedMods = new Set();
    this.cards = [];
    this.order = [];
    this.predictions = {};
    this.ready = new Set();
    this.deadline = null;
    this.result = null;
    this.history = [];
    this.totals = {};
    this.stats = {};
    this.closest = null;
    this.brink = null; // the round that first left a single cable
    this.clues = []; // every clue of the game, for the vote at the end
    this.votes = {};
    this.finalists = null; // the tied clues, during a run-off
    this.voteClosed = false;
  }

  // ---------- players ----------
  player(id) { return this.players.find(p => p.id === id); }
  present(p) { return !p.left && (p.online || this.now() - p.lastSeen < AWAY_GRACE); }
  seated(id) { const p = this.player(id); return !!p && !p.left; }
  humans() { return this.players.filter(p => !p.bot && !p.left); }

  join(rawName, look) {
    const name = clean(rawName, 14);
    if (!name) throw new Error('Enter your name.');
    const same = this.players.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (same) {
      if (same.online) throw new Error('That name is taken.');
      same.lastSeen = this.now(); // the same person coming back on a new tab or phone
      same.left = false;
      if (look) same.look = Avatar.cleanLook(look);
      return same;
    }
    const p = this.seat({ name, look: Avatar.cleanLook(look), online: false });
    this.hostId ??= p.id;
    return p;
  }

  seat(details) {
    if (this.players.filter(p => !p.left).length >= MAX_PLAYERS) throw new Error('This room is full (10 players).');
    const p = { id: 'p' + this.nextId++, bot: false, left: false, lastSeen: this.now(), ...details };
    this.players.push(p);
    this.names[p.id] = p.name;
    return p;
  }

  addBot() {
    const taken = this.players.map(p => p.name.toLowerCase());
    const name = BOT_NAMES.find(n => !taken.includes(n.toLowerCase())) ?? 'Bot ' + this.nextId;
    return this.seat({ name, look: Avatar.randomLook(this.rng), online: true, bot: true });
  }

  // Mid-round, their clue stays in the line, so only mark them as gone until the round is over.
  remove(id) {
    const p = this.player(id);
    if (!p) return;
    p.left = true;
    p.online = false;
    this.ready.delete(id);
    if (this.phase === 'lobby') this.players = this.players.filter(x => x !== p);
    if (id === this.hostId) this.hostId = (this.humans().find(x => x.online) ?? this.humans()[0])?.id ?? null;
  }

  setOnline(id, online) {
    const p = this.player(id);
    if (!p) return;
    p.online = online;
    p.lastSeen = this.now();
  }

  // ---------- helpers ----------
  pick(list) { return list[Math.floor(this.rng() * list.length)]; }
  shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  card(id) { return this.cards.find(c => c.id === id); }
  has(mod) { return this.mods.includes(mod); }
  setTimer(phase, factor = 1) {
    const t = TIMES[this.settings.timer];
    this.deadline = t ? this.now() + t[phase] * 1000 * factor : null;
  }
  eachFor(count) {
    const { each } = this.settings;
    if (each === 'auto') return count <= 4 ? 2 : 1;
    return each === '2' && count <= 5 ? 2 : 1;
  }
  pickTheme() {
    // Twists that change what a clue is about only work with some themes.
    const twists = this.mods.filter(m => MODS[m].needsFit);
    const suited = THEMES.map((_, k) => k).filter(k => twists.every(m => suits(THEMES[k], m)));
    let fresh = suited.filter(k => !this.usedThemes.has(k));
    if (!fresh.length) {
      // All seen: start these over, but don't repeat a theme from the round on screen.
      const current = (this.themes ?? []).map(t => t.title);
      suited.forEach(k => this.usedThemes.delete(k));
      fresh = suited.filter(k => !current.includes(THEMES[k][0]));
    }
    const i = this.pick(fresh);
    this.usedThemes.add(i);
    const [title, low, high, , below] = THEMES[i];
    const ends = [this.has('below') ? below : low, high];
    if (this.has('flip')) ends.reverse();
    return { title, low: ends[0], high: ends[1] };
  }
  pickMods(count) {
    if (!this.settings.twists) return [];
    const picked = [];
    for (const type of ROUND_TYPES[this.settings.rounds][this.round - 1]) picked.push(this.pickMod(type, count, picked));
    return picked;
  }
  pickMod(type, count, picked) {
    const possible = Object.keys(MODS).filter(id => MODS[id].type === type
      && !(id === 'two' && (this.eachFor(count) === 2 || count > 5))
      && !(id === 'rush' && this.settings.timer === 'off')
      && !CLASHES.some(pair => pair.includes(id) && pair.some(other => picked.includes(other))));
    const fresh = possible.filter(id => !this.usedMods.has(id)); // no repeats in a game while there are others left
    const rested = possible.filter(id => !this.mods.includes(id)); // this.mods is still the last round's
    const options = fresh.length ? fresh : rested.length ? rested : possible;
    let roll = this.rng() * options.reduce((s, id) => s + (WEIGHT[id] ?? 1), 0);
    const id = options.find(id => (roll -= WEIGHT[id] ?? 1) < 0) ?? options[0];
    this.usedMods.add(id);
    return id;
  }

  // ---------- flow ----------
  start() {
    const here = this.players;
    if (here.length < MIN_PLAYERS) throw new Error(`You need at least ${MIN_PLAYERS} players.`);
    if (here.some(p => !p.online)) throw new Error('Someone is offline. Wait for them, or remove them.');
    if (here.some(p => !this.isDone(p.id))) throw new Error('Not everyone is ready yet.');
    this.toLobby();
    this.maxLives = Number(this.settings.cables) || this.autoCables(here.length);
    this.lives = this.maxLives;
    this.startRound();
  }

  startRound() {
    this.players = this.players.filter(p => !p.left);
    const inRound = this.shuffle(this.players.filter(p => this.present(p)));
    if (inRound.length < 2) return this.toLobby();
    this.round++;
    this.mods = this.pickMods(inRound.length);
    this.deal(inRound);
  }

  deal(inRound) {
    this.deals++;
    this.dealtAt = this.now();
    const each = this.has('two') ? 2 : this.eachFor(inRound.length);
    const [min, max] = this.has('middle') ? [25, 75] : this.has('below') ? [-50, 50] : [1, 100];
    this.range = { min, max };
    this.margin = this.has('two') ? 6 : 3;
    this.detail = { letter: this.pick(LETTERS), role: this.pick(ROLES), era: this.pick(ERAS),
      seconds: this.settings.predictions ? 20 : 30 }; // without predictions, the debate is the first look at the clues
    const first = this.pickTheme();
    this.themes = [first];
    if (this.has('split')) this.themes.push(this.pickTheme());

    let numbers = Array.from({ length: max - min + 1 }, (_, i) => min + i);
    if (this.has('ends')) numbers = numbers.filter(n => n <= 30 || n > 70);
    if (this.has('packed')) { const from = Math.floor(this.rng() * 61); numbers = numbers.slice(from, from + 40); } // not in this.range, which players can see
    const pool = this.shuffle(numbers);
    this.cards = [];
    for (let k = 0; k < each; k++) inRound.forEach((p, i) => {
      this.cards.push({
        id: 'c' + this.cards.length,
        owner: p.id,
        number: pool.pop(),
        clue: null,
        draft: '',
        submitted: false,
        theme: this.has('split') ? (i + k) % 2 : 0,
        // inRound is shuffled, so "the next player along" is a random other person
        as: this.has('shoes') ? inRound[(i + 1) % inRound.length].name : null,
      });
    });
    for (const c of this.cards) c.read = c.number + this.noise(8); // how a clue comes across, for bots
    this.mysteryId = this.has('mystery') ? this.pick(this.cards).id : null;
    this.order = [];
    this.predictions = {};
    this.ready = new Set();
    this.result = null;
    this.flipped = 0;
    this.flips = [];
    this.phase = 'clue';
    this.setTimer('clue', each === 2 ? 1.5 : 1);
  }

  closeClues() {
    for (const c of this.cards) if (!c.submitted) c.clue = clueError(c.draft, this.mods, this.detail.letter) ? null : c.draft;
    this.settings.predictions ? this.toPredict() : this.toDebate();
  }

  toPredict() {
    this.phase = 'predict';
    this.ready = new Set();
    this.shown = this.shuffle(this.cards.map(c => c.id));
    this.setTimer('predict', this.cards.length > 7 ? 1.25 : 1);
  }

  toDebate() {
    this.phase = 'debate';
    this.ready = new Set();
    this.order = this.shuffle(this.cards.map(c => c.id));
    this.movesLeft = this.has('moves') ? this.cards.length + 2 : null; // always enough to fix any order
    this.debateStart = this.now();
    this.lastMove = null;
    this.lastReady = null;
    this.handled = new Map();
    this.setTimer('debate', this.has('rush') ? 0.5 : 1);
  }

  noteMove(id, card) {
    const last = this.lastMove, now = this.now();
    if (last?.id === id && last.card === card && now - last.at < ONE_MOVE) { last.at = now; return; }
    this.lastMove = { id, card, at: now, before: [...this.order] };
    this.statsOf(id).moves++;
    const key = id + card, seen = this.handled.get(key) ?? { id, card, count: 0 };
    seen.count++;
    this.handled.set(key, seen);
  }

  toReveal() {
    this.phase = 'reveal';
    this.flipped = 0;
    this.flips = [];
    this.lastFlip = null;
    this.snapped = 0; // cables lost this round
    this.fixed = false; // whether the clues out of place have been taken out
    this.deadline = this.now() + FLIP_TIME;
    this.botFlipAt = this.now() + 1800;
  }

  judge(order) { return judge(order.map(id => this.card(id).number), this.margin); }
  missesIn(order) { return this.judge(order).filter(v => v === 'miss').length; }
  snapsIn(order) { return Math.min(MAX_SNAPS, this.missesIn(order)); }

  // Snaps as many of these cables as there still are, and returns how many that was.
  snap(cables) {
    const lost = Math.min(cables, this.lives);
    this.lives -= lost;
    this.snapped += lost;
    if (this.lives === 1) this.brink ??= this.round;
    return lost;
  }

  autoCables(players) { return livesFor(players * this.eachFor(players), this.settings.rounds); }

  // While floors are being revealed, each is only compared with the one before it. What was really out of place
  // comes at the end. That is never fewer clues than the drops seen here, so no cable is snapped too early.
  flipNext() {
    const [number, last] = [this.flipped, this.flipped - 1].map(i => this.card(this.order[i])?.number ?? -Infinity);
    const verdict = number > last ? 'ok' : number >= last - this.margin ? 'near' : 'miss';
    this.flips.push(verdict);
    this.lastFlip = { snapped: verdict === 'miss' && this.drops() <= MAX_SNAPS && this.snap(1) > 0 };
    this.botFlipAt = this.now() + 1300;
    this.flipped++;
    this.deadline = this.now() + (this.flipped < this.order.length ? FLIP_TIME : this.missesIn(this.order) ? 2500 : 3500);
  }
  drops() { return this.flips.filter(v => v === 'miss').length; }

  // Once every floor is known, take out the fewest clues that leave the rest in order. See effects.js for the timing.
  takeOut() {
    const more = this.snap(this.snapsIn(this.order) - Math.min(MAX_SNAPS, this.drops()));
    this.fixed = true;
    this.flips = this.judge(this.order);
    this.lastFlip = { snapped: more > 0, more };
    this.deadline = this.now() + 4500 + Math.min(3500, 700 * this.drops());
  }

  endRound() {
    const numberOf = id => this.card(id).number;
    numberOf.count = this.cards.length;
    const truth = [...this.order].sort((a, b) => numberOf(a) - numberOf(b));
    const group = accuracy(this.order, numberOf);
    this.flips = this.judge(this.order);
    const flawless = this.flips.every(v => v === 'ok');
    const misses = this.missesIn(this.order), { snapped } = this; // clues out of place, and the cables they cost
    const gained = flawless && this.lives > 0 && this.lives < this.maxLives;
    if (gained) this.lives++;

    const owners = [...new Set(this.cards.map(c => c.owner))];
    const scores = owners.filter(id => this.predictions[id]?.length)
      .map(id => ({ id, score: accuracy(this.predictions[id], numberOf) }))
      .sort((a, b) => b.score - a.score);

    // How far, on average, everyone else's guess was from each clue's true place.
    const clarity = this.cards.map(c => {
      const guesses = Object.entries(this.predictions)
        .filter(([id, o]) => id !== c.owner && o.length === this.cards.length)
        .map(([, o]) => Math.abs(o.indexOf(c.id) - truth.indexOf(c.id)));
      return { id: c.id, off: guesses.length && c.clue ? guesses.reduce((a, b) => a + b, 0) / guesses.length : null };
    }).filter(x => x.off !== null).sort((a, b) => a.off - b.off);

    for (const s of scores) {
      const t = (this.totals[s.id] ??= { sum: 0, n: 0, clear: 0 });
      t.sum += s.score; t.n++;
    }
    const clearest = clarity.filter(x => x.off === clarity[0].off);
    for (const id of new Set(clearest.map(x => this.card(x.id).owner))) (this.totals[id] ??= { sum: 0, n: 0, clear: 0 }).clear++;

    this.history.push({ round: this.round, misses, snapped, flawless, gained, cards: this.cards.length, themes: this.themes.map(t => t.title), mods: this.mods.map(m => fill(MODS[m].name, this.detail)) });
    this.addStats(truth);
    this.result = {
      truth, group, flawless, misses, snapped, gained, scores,
      best: scores.length ? scores.filter(s => s.score === scores[0].score).map(s => s.id) : [],
      clearest: clearest.map(x => x.id),
      beatGroup: scores.filter(s => s.score > group).map(s => s.id),
    };
    this.deadline = null;
    const themeOf = c => this.themes[c.theme].title;
    for (const c of this.cards) if (c.clue) this.clues.push({ id: this.round + c.id, round: this.round, theme: themeOf(c), clue: c.clue, number: c.number, owner: c.owner });
    this.voteClosed = !this.clues.length;
    this.phase = this.lives === 0 || this.round === this.settings.rounds ? 'over' : 'result';
  }

  // What the awards and highlights at the end of the game are based on.
  addStats(truth) {
    this.cards.forEach(c => {
      const s = this.statsOf(c.owner);
      s.placed++;
      if (this.order.indexOf(c.id) === truth.indexOf(c.id)) s.exact++;
      if (this.range.min > 0) s.numbers.push(c.number); // basement rounds count from −50, so they would skew the averages
      if (c.clue && /\p{L}/u.test(c.clue)) s.clues.push(c.clue);
      if (c.secs !== undefined) s.secs.push(c.secs);
    });
    for (const id of new Set(this.cards.map(c => c.owner))) this.statsOf(id).rounds++;
    const best = (id, key, card, count) => { const s = this.statsOf(id); if (count > (s[key]?.count ?? 0)) s[key] = { clue: this.card(card).clue, round: this.round, count }; };
    for (const { id, card, count } of this.handled.values()) best(id, 'fiddle', card, count);
    if (this.lastMove) {
      const { id, card, before } = this.lastMove, saved = this.snapsIn(before) - this.snapsIn(this.order);
      best(id, saved > 0 ? 'saved' : 'famous', card, Math.abs(saved));
    }
    // Two or three people with the same clue is a treat. Any more says more about the theme.
    const same = {};
    for (const c of this.cards) if (c.clue) (same['=' + sameClue(c.clue)] ??= []).push(c);
    for (const cards of Object.values(same)) {
      const ids = [...new Set(cards.map(c => c.owner))];
      if (ids.length < 2 || ids.length > 3) continue;
      for (const c of cards) this.statsOf(c.owner).twin ??= { clue: c.clue, round: this.round, with: ids.filter(id => id !== c.owner) };
    }
    for (let i = 1; i < this.order.length; i++) {
      const [low, high] = [this.card(this.order[i - 1]), this.card(this.order[i])], gap = high.number - low.number;
      if (gap <= 0 || this.flips[i - 1] === 'miss' || this.flips[i] === 'miss' || !low.clue || !high.clue || gap >= (this.closest?.gap ?? Infinity)) continue;
      const side = c => ({ clue: c.clue, owner: c.owner, number: c.number });
      this.closest = { gap, round: this.round, theme: low.theme === high.theme ? this.themes[low.theme].title : null, low: side(low), high: side(high) };
    }
  }
  // Everyone who played can vote, as long as there is a clue that isn't theirs.
  voters() { return this.players.filter(p => this.present(p) && this.stats[p.id]?.placed && this.candidates().some(c => c.owner !== p.id)); }
  candidates() { return this.finalists ? this.clues.filter(c => this.finalists.includes(c.id)) : this.clues; }
  // With so many clues to choose from, ties are common, so the first one goes to a run-off.
  countVotes() {
    const { winners } = this.ballot();
    if (!this.finalists && winners.length > 1) {
      this.finalists = winners.map(c => c.id);
      if (this.voters().length) { this.votes = {}; return; }
    }
    this.voteClosed = true;
  }
  ballot() {
    const count = {};
    for (const id of Object.values(this.votes)) count[id] = (count[id] ?? 0) + 1;
    const most = Math.max(0, ...Object.values(count));
    return { most, winners: most ? this.clues.filter(c => count[c.id] === most) : [] };
  }

  statsOf(id) { return (this.stats[id] ??= blank()); }

  isDone(id) {
    if (this.phase === 'lobby') return this.ready.has(id) || id === this.hostId || !!this.player(id)?.bot; // the host's Start counts as ready
    if (this.phase === 'clue') return this.cards.filter(c => c.owner === id).every(c => c.submitted);
    if (this.phase === 'over') return !!this.votes[id];
    return this.ready.has(id);
  }

  advance() {
    ({ clue: () => this.closeClues(), predict: () => this.toDebate(), debate: () => this.toReveal(),
      reveal: () => (this.flipped < this.order.length ? this.flipNext() : this.missesIn(this.order) && !this.fixed ? this.takeOut() : this.endRound()) })[this.phase]?.();
  }

  // ---------- bots ----------
  noise(size) { return size * Math.sqrt(-2 * Math.log(1 - this.rng())) * Math.cos(2 * Math.PI * this.rng()); }

  // Bots can't read clues, so they guess from the real numbers with some error, about as well as
  // people might. That makes them fine for trying the game out, but not for judging how hard it is.
  botTick() {
    const now = this.now(), key = this.phase + this.deals + (this.finalists ? 'final' : '');
    if (this.botPlan?.key !== key) {
      this.botPlan = { key, at: {}, placed: new Set() };
      for (const p of this.players) if (p.bot) this.botPlan.at[p.id] = now + 1200 + this.rng() * 4000;
    }
    const { at, placed } = this.botPlan;
    let changed = false;
    if (this.phase === 'reveal') {
      const next = this.card(this.order[this.flipped]);
      if (next && now >= this.botFlipAt && this.player(next.owner)?.bot) { this.flipNext(); return true; }
      return false;
    }
    if (this.phase === 'over' && !this.voteClosed) {
      for (const p of this.voters()) if (p.bot && !this.votes[p.id] && now >= (at[p.id] ?? now)) {
        this.votes[p.id] = this.pick(this.candidates().filter(c => c.owner !== p.id)).id;
        changed = true;
      }
      return changed;
    }
    if (!['clue', 'predict', 'debate'].includes(this.phase)) return false;
    for (const { id } of this.players.filter(p => p.bot && !p.left)) {
      const own = this.cards.filter(c => c.owner === id);
      if (!own.length || this.isDone(id) || now < at[id]) continue;
      changed = true;
      if (this.phase === 'clue') {
        const min = this.range.min < 0 ? this.range.min : 0;
        for (const c of own.filter(c => !c.submitted)) {
          const level = Math.max(0, Math.min(9, Math.floor((c.read - min) / 10)));
          this.act(id, { type: 'clue', cardId: c.id, text: botClue(level, this.mods, this.cards.map(x => x.clue), this.rng, this.detail.letter) });
        }
        continue;
      }
      const believed = Object.fromEntries(this.cards.map(c => [c.id, c.owner === id ? c.number : c.read + this.noise(6)]));
      const order = this.cards.map(c => c.id).sort((a, b) => believed[a] - believed[b]);
      if (this.phase === 'predict') this.act(id, { type: 'predict', order, lock: true });
      else if (placed.has(id)) this.act(id, { type: 'ready', on: true });
      else {
        placed.add(id);
        at[id] = now + 1000;
        for (const c of own) if (this.movesLeft !== 0) this.act(id, { type: 'move', cardId: c.id, to: order.indexOf(c.id) });
      }
    }
    return changed;
  }

  // Called regularly by the server. Returns true if anything changed.
  tick() {
    let changed = false;
    // With nobody watching, hold the clock instead of playing on without them.
    const now = this.now(), gap = now - (this.lastTick ?? now);
    this.lastTick = now;
    if (!this.humans().some(p => p.online)) {
      if (this.deadline) this.deadline += gap;
      if (this.debateStart) this.debateStart += gap;
      return false;
    }
    const host = this.player(this.hostId);
    if (!host || (!host.online && this.now() - host.lastSeen > 30000)) {
      const next = this.humans().find(p => p.online);
      if (next && next.id !== this.hostId) { this.hostId = next.id; changed = true; }
    }
    if (this.botTick()) changed = true;
    if (['clue', 'predict', 'debate'].includes(this.phase)) {
      const waiting = this.players.filter(p => this.present(p) && this.cards.some(c => c.owner === p.id));
      if (waiting.length && waiting.every(p => this.isDone(p.id))) {
        if (this.phase === 'debate' && this.lastReady) this.statsOf(this.lastReady).held++;
        this.advance();
        return true;
      }
    }
    if (this.phase === 'over' && !this.voteClosed) {
      const voters = this.voters();
      if (voters.length && voters.every(p => this.votes[p.id])) { this.countVotes(); return true; }
    }
    if (this.deadline && this.now() >= this.deadline) { this.advance(); return true; }
    if (this.phase === 'debate' && this.has('vanish') && !this.vanishSent && this.vanished()) { this.vanishSent = true; changed = true; }
    if (this.phase !== 'debate') this.vanishSent = false;
    return changed;
  }
  vanished() { return this.phase === 'debate' && this.has('vanish') && this.now() - this.debateStart >= this.detail.seconds * 1000; }

  act(id, a) {
    const isHost = id === this.hostId;
    const need = (ok, msg) => { if (!ok) throw new Error(msg); };
    const inPhase = (...p) => need(p.includes(this.phase), 'That moment has passed.');
    const inRound = () => need(this.cards.some(c => c.owner === id), 'You’ll join in next round.');
    const own = () => { const c = this.card(a.cardId); need(c && c.owner === id, 'That isn’t your clue.'); return c; };

    switch (a.type) {
      case 'settings': {
        need(isHost, 'Only the host can change settings.'); inPhase('lobby');
        if (['auto', '1', '2'].includes(a.each)) this.settings.each = a.each;
        if (Object.hasOwn(TIMES, a.timer)) this.settings.timer = a.timer;
        if (Object.hasOwn(ROUND_TYPES, a.rounds)) this.settings.rounds = Number(a.rounds);
        if (a.cables === 'auto' || /^([1-9]|10)$/.test(a.cables)) this.settings.cables = a.cables === 'auto' ? 'auto' : Number(a.cables);
        if (this.settings.cables > this.settings.rounds) this.settings.cables = this.settings.rounds; // never more than one a round
        for (const k of ['twists', 'predictions']) if (typeof a[k] === 'boolean') this.settings[k] = a[k];
        return;
      }
      case 'kick':
        need(isHost && a.playerId !== id, 'Only the host can remove players.');
        return this.remove(a.playerId);
      case 'leave': return this.remove(id);
      case 'addBot': need(isHost, 'Only the host can add bots.'); inPhase('lobby'); this.addBot(); return;
      case 'removeBot': {
        need(isHost, 'Only the host can remove bots.'); inPhase('lobby');
        const bot = this.players.findLast(p => p.bot); need(bot, 'There are no bots to remove.');
        return this.remove(bot.id);
      }
      case 'start': need(isHost, 'Only the host can start.'); inPhase('lobby'); return this.start();
      case 'newTheme':
        need(isHost, 'Only the host can change the theme.'); inPhase('clue');
        return this.deal(this.shuffle(this.players.filter(p => this.present(p))));
      case 'draft': { inPhase('clue'); const c = own(); if (!c.submitted) c.draft = clean(a.text, 60); return; }
      case 'clue': {
        inPhase('clue'); const c = own(); const text = clean(a.text, 60);
        const err = clueError(text, this.mods, this.detail.letter); need(!err, err);
        c.clue = c.draft = text; c.submitted = true;
        c.secs ??= (this.now() - this.dealtAt) / 1000;
        return;
      }
      case 'editClue': inPhase('clue'); own().submitted = false; return;
      case 'predict': {
        inPhase('predict'); inRound(); need(!this.ready.has(id), 'Your prediction is locked.');
        const order = Array.isArray(a.order) ? a.order : [];
        need(new Set(order).size === order.length && order.every(x => this.card(x)), 'That order isn’t valid.');
        this.predictions[id] = order;
        if (a.lock) { need(order.length === this.cards.length, 'Place every clue first.'); this.ready.add(id); }
        return;
      }
      case 'move': {
        inPhase('debate'); const c = this.card(a.cardId); need(c, 'Unknown clue.');
        need(this.canMove(id, c), 'You can only move your own clue.');
        const to = Math.max(0, Math.min(this.order.length - 1, Math.trunc(Number(a.to)) || 0));
        if (this.order.indexOf(c.id) === to) return;
        need(this.movesLeft !== 0, 'The group has no moves left.');
        if (this.movesLeft) this.movesLeft--;
        this.noteMove(id, c.id);
        this.order = this.order.filter(x => x !== c.id);
        this.order.splice(to, 0, c.id);
        this.ready.clear(); // the line changed, so everyone agrees again
        if (this.botPlan) {
          if (c.owner !== id) this.botPlan.placed.add(c.owner); // the host placed this bot, so leave it there
          const soon = this.now() + 1200;
          for (const bot of this.botPlan.placed) this.botPlan.at[bot] = Math.max(this.botPlan.at[bot] ?? 0, soon);
        }
        return;
      }
      case 'ready':
        inPhase('lobby', 'debate'); if (this.phase === 'debate') inRound();
        if (a.on && !this.ready.has(id)) this.lastReady = id;
        a.on ? this.ready.add(id) : this.ready.delete(id);
        return;
      case 'flip': {
        inPhase('reveal'); need(a.index === this.flipped && this.flipped < this.order.length, 'Already flipped.');
        const c = this.card(this.order[this.flipped]);
        need(this.canMove(id, c), 'Not your turn to flip.');
        return this.flipNext();
      }
      case 'skip': need(isHost, 'Only the host can move things on.'); inPhase('clue', 'predict', 'debate'); need(a.phase === this.phase, 'Already moved on.'); return this.advance();
      case 'next':
        need(isHost, 'Only the host can continue.'); inPhase('result'); return this.startRound();
      case 'vote': {
        inPhase('over'); need(!this.voteClosed, 'The votes are already counted.');
        need(this.stats[id]?.placed, 'Only people who played can vote.');
        const c = this.candidates().find(x => x.id === a.clueId); need(c, 'Unknown clue.');
        need(c.owner !== id, 'You can’t vote for your own clue.');
        this.votes[id] = c.id;
        return;
      }
      case 'countVotes':
        need(isHost, 'Only the host can count the votes.'); inPhase('over');
        need(Object.keys(this.votes).length, 'Nobody has voted yet.');
        this.countVotes();
        return;
      case 'again': need(isHost, 'Only the host can restart.'); inPhase('over'); return this.toLobby();
      default: throw new Error('Unknown action.');
    }
  }

  // The host can act for bots and for anyone who has dropped out.
  canMove(id, card) {
    const owner = this.player(card.owner);
    return card.owner === id || (id === this.hostId && (!owner?.online || owner.bot));
  }

  // Exactly what one player is allowed to see. Unrevealed numbers never leave the server.
  view(id) {
    const name = pid => this.names[pid];
    const look = pid => this.player(pid)?.look;
    const phase = this.phase;
    const finished = phase === 'result' || phase === 'over';
    const seen = c => finished || (phase === 'reveal' && this.order.indexOf(c.id) < this.flipped);
    const showCards = phase !== 'lobby' && phase !== 'clue';
    const v = {
      code: this.code, phase, round: this.round, totalRounds: this.settings.rounds,
      you: { id, name: name(id), host: id === this.hostId, playing: this.cards.some(c => c.owner === id) },
      players: this.players.filter(p => !p.left).map(p => ({ id: p.id, name: p.name, look: p.look, bot: p.bot, online: p.online, host: p.id === this.hostId,
        playing: this.cards.some(c => c.owner === p.id), done: this.isDone(p.id) })),
      settings: this.settings, autoCables: phase === 'lobby' ? this.autoCables(this.players.length) : undefined, minPlayers: MIN_PLAYERS, lives: this.lives, maxLives: this.maxLives,
      remaining: this.deadline ? Math.max(0, this.deadline - this.now()) : null,
    };
    if (phase === 'lobby') return v;
    Object.assign(v, {
      themes: this.themes, range: this.range, margin: this.margin,
      mods: this.mods.map(m => ({ id: m, type: MODS[m].type, name: fill(MODS[m].name, this.detail), text: fill(MODS[m].text, this.detail), value: this.detail[m] })),
      mine: this.cards.filter(c => c.owner === id).map(c => ({ id: c.id, number: c.number, clue: c.clue, draft: c.draft, submitted: c.submitted, theme: c.theme, as: c.as })),
    });
    if (showCards) {
      const ids = phase === 'predict' ? this.shown : this.order;
      v.cards = ids.map(cid => {
        const c = this.card(cid);
        const nameless = (c.id === this.mysteryId || this.has('lights')) && !seen(c), hidden = nameless && c.owner !== id;
        const clue = this.has('vowels') && c.clue && c.owner !== id && !seen(c) ? dropVowels(c.clue) : c.clue;
        const faded = this.vanished();
        return { id: c.id, clue: faded ? null : clue, faded, mine: c.owner === id, secret: nameless && !hidden, owner: hidden ? null : name(c.owner), look: hidden ? null : look(c.owner),
          movable: this.canMove(id, c), ready: !hidden && this.ready.has(c.owner), away: hidden ? false : !this.player(c.owner)?.online, theme: c.theme, as: c.as, number: seen(c) ? c.number : null };
      });
    }
    if (phase === 'debate') v.movesLeft = this.movesLeft;
    if (phase === 'predict') v.prediction = this.predictions[id] ?? [];
    if (phase === 'reveal' || finished) { v.flipped = this.flipped; v.flips = this.flips; v.lastFlip = this.lastFlip; v.fixed = this.fixed; }
    if (finished) {
      const r = this.result;
      v.result = { ...r, best: r.best.map(name), beatGroup: r.beatGroup.map(name),
        scores: r.scores.map(s => ({ name: name(s.id), look: look(s.id), best: r.best.includes(s.id), score: s.score, you: s.id === id })),
        clearest: r.clearest.map(cid => ({ name: name(this.card(cid).owner), clue: this.card(cid).clue, number: this.card(cid).number })) };
      if (phase === 'over') {
        v.history = this.history;
        v.won = this.lives > 0;
        const side = c => ({ ...c, owner: name(c.owner), look: look(c.owner) });
        v.closest = this.closest && { ...this.closest, low: side(this.closest.low), high: side(this.closest.high) };
        v.comeback = v.won && this.brink ? { round: this.brink } : null;
        // Who wrote what, and who is winning, stay secret until the votes are counted.
        const closed = this.voteClosed, { most, winners } = this.ballot(), voters = this.voters();
        v.clues = (closed ? this.clues : this.candidates()).map(c => ({ id: c.id, round: c.round, theme: c.theme, clue: c.clue, number: c.number, mine: c.owner === id, owner: closed ? name(c.owner) : null }));
        v.vote = { closed, final: !!this.finalists, can: voters.some(p => p.id === id), mine: this.votes[id] ?? null, count: Object.keys(this.votes).length, of: new Set([...voters.map(p => p.id), ...Object.keys(this.votes)]).size,
          most: closed ? most : null, winners: closed ? winners.map(c => ({ clue: c.clue, number: c.number, theme: c.theme, round: c.round, owner: name(c.owner), look: look(c.owner), you: c.owner === id })) : [] };
        v.awards = awardsFor(this.stats, name).filter(a => this.seated(a.id)).map(({ id: pid, title, text }) => ({ name: name(pid), look: look(pid), title, text, you: pid === id }));
        v.standings = Object.entries(this.totals).filter(([, t]) => t.n).map(([pid, t]) => ({ name: name(pid), look: look(pid), avg: t.sum / t.n, clear: t.clear, you: pid === id }))
          .sort((a, b) => b.avg - a.avg);
      }
    }
    return v;
  }
}

module.exports = { Room, judge, MODS, CLASHES, LETTERS, suits, dropVowels, clueError, accuracy, livesFor, MAX_PLAYERS, ROUND_TYPES };
