// One playful award for every player at the end of a game, each backed by something they really did.
// Titles go to whoever fits best, but the text only states facts, so it is true even for a runner-up.
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const letters = clue => [...clue].length;
const longest = s => s.clues.reduce((a, b) => (letters(b) > letters(a) ? b : a));
const shortest = s => s.clues.reduce((a, b) => (letters(b) < letters(a) ? b : a));
const spread = s => Math.max(...s.numbers) - Math.min(...s.numbers);
const secs = n => (n < 1.5 ? 'about a second' : Math.round(n) + ' seconds');
const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times');

// fits: can this player have it. score: higher suits them better. text: the fact behind it.
// Awards marked luck come from the numbers someone was dealt, so they only go to players the others don't suit.
const quote = clue => (clue ? `“${clue}”` : 'a blank clue');
const cables = n => (n === 1 ? 'a cable' : n + ' cables');
const and = names => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1));
const AWARDS = [
  { id: 'twins', title: 'Great Minds', fits: s => !!s.twin, score: s => s.twin.with.length, text: (s, name) => `Wrote ${quote(s.twin.clue)} in round ${s.twin.round}, and so did ${and(s.twin.with.map(name))}` },
  { id: 'saved', title: 'Saved the Cable', fits: s => !!s.saved, score: s => s.saved.count, text: s => `Made the last move of round ${s.saved.round}, with ${quote(s.saved.clue)}, and saved ${cables(s.saved.count)}` },
  { id: 'famous', title: 'Famous Last Words', fits: s => !!s.famous, score: s => s.famous.count, text: s => `Made the last move of round ${s.famous.round}, with ${quote(s.famous.clue)}, and snapped ${cables(s.famous.count)}` },
  { id: 'fiddle', title: 'Can’t Pick a Floor', fits: s => s.fiddle?.count >= 3, score: s => s.fiddle.count, text: s => `Moved ${quote(s.fiddle.clue)} ${times(s.fiddle.count)} in round ${s.fiddle.round}` },
  { id: 'held', title: 'Hold the Door', fits: s => s.held >= 2, score: s => s.held, text: s => `Last to agree in ${s.held} of ${s.rounds} debates` },
  { id: 'exact', title: 'Right Where I Belong', fits: s => s.exact >= 1, score: s => s.exact / s.placed, text: s => `${s.exact} of ${s.placed} clues ended up on exactly the right floor` },
  { id: 'fast', title: 'Express Elevator', fits: s => s.secs.length > 0 && mean(s.secs) < 40, score: s => -mean(s.secs), text: s => `Clues ready in ${secs(mean(s.secs))} on average` },
  { id: 'long', title: 'Reads the Safety Manual', fits: s => s.clues.length > 0, score: s => letters(longest(s)), text: s => `Longest clue: “${longest(s)}”` },
  { id: 'moves', title: 'Button Masher', fits: s => s.moves >= 2, score: s => s.moves, text: s => `Moved clues ${times(s.moves)} during the debates` },
  { id: 'high', luck: true, title: 'Penthouse Regular', fits: s => s.numbers.length > 0 && mean(s.numbers) > 55, score: s => mean(s.numbers), text: s => `Secret floors averaged ${Math.round(mean(s.numbers))}` },
  { id: 'low', luck: true, title: 'Basement Dweller', fits: s => s.numbers.length > 0 && mean(s.numbers) < 46, score: s => -mean(s.numbers), text: s => `Secret floors averaged ${Math.round(mean(s.numbers))}` },
  { id: 'range', luck: true, title: 'Up and Down All Day', fits: s => s.numbers.length > 1 && spread(s) >= 40, score: spread, text: s => `Secret floors from ${Math.min(...s.numbers)} up to ${Math.max(...s.numbers)}` },
  { id: 'slow', title: 'Took the Stairs', fits: s => s.secs.length > 0 && mean(s.secs) > 15, score: s => mean(s.secs), text: s => `Clues ready in ${secs(mean(s.secs))} on average, and worth the wait` },
  { id: 'short', title: 'Person of Few Words', fits: s => s.clues.length > 0, score: s => -letters(shortest(s)), text: s => `Shortest clue: “${shortest(s)}”` },
  { id: 'middle', luck: true, title: 'Middle Management', fits: s => s.numbers.length > 0, score: s => -Math.abs(mean(s.numbers) - 50), text: s => `Secret floors averaged ${Math.round(mean(s.numbers))}` },
  { id: 'still', title: 'Please Stand Clear', fits: s => s.moves <= 3, score: s => -s.moves, text: s => (s.moves ? `Moved clues only ${times(s.moves)} all game` : 'Never moved a single clue') },
];

const blank = () => ({ clues: [], secs: [], numbers: [], moves: 0, exact: 0, placed: 0, rounds: 0, held: 0, twin: null, saved: null, famous: null, fiddle: null });

// stats: { playerId: blank() filled in }. Everyone gets the free award they come closest to topping.
// Only Great Minds can go to more than one player.
function awardsFor(stats, name = id => id) {
  const ids = Object.keys(stats).filter(id => stats[id].placed);
  const ranked = AWARDS.map(a => ids.filter(id => a.fits(stats[id])).sort((x, y) => a.score(stats[y]) - a.score(stats[x])));
  const given = {}, used = new Set();
  const give = (a, id) => { used.add(a.id); given[id] ??= { id, title: a.title, text: a.text(stats[id], name) }; };
  const handOut = (luck, from, to) => {
    for (let rank = from; rank < to; rank++) AWARDS.forEach((a, i) => {
      const id = ranked[i][rank];
      if (!!a.luck !== luck || id === undefined || given[id] || used.has(a.id)) return;
      give(a, id);
      if (a.id === 'twins') for (const twin of stats[id].twin.with) if (stats[twin]?.twin?.round === stats[id].twin.round) give(a, twin);
    });
  };
  // First and second best before any award for luck, then whoever is left.
  handOut(false, 0, 2); handOut(true, 0, 2); handOut(false, 2, ids.length); handOut(true, 2, ids.length);
  return ids.map(id => given[id] ?? { id, title: 'Model Passenger', text: `Placed ${stats[id].placed === 1 ? 'a clue' : stats[id].placed + ' clues'} and kept the ride going` });
}

module.exports = { awardsFor, blank, AWARDS };
