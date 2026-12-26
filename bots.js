// Stand-in players for testing. Their clues describe how high the number is, from 0 (lowest) to 9
// (highest), because they can't come up with anything about the theme itself.
const NAMES = ['Dot', 'Tally', 'Pip', 'Digit', 'Abacus', 'Decimal', 'Sigma', 'Zero', 'Pixel'];

const CLUES = {
  plain: [
    ['As low as it gets', 'Rock bottom', 'Not even a little'],
    ['Barely registers', 'Hardly worth a mention', 'Next to nothing'],
    ['On the low side', 'A mild case', 'Just a touch'],
    ['Below average', 'A little under the middle', 'Kind of low'],
    ['Nearly halfway', 'Middling, leaning low', 'Just short of the middle'],
    ['A bit past halfway', 'Middling, leaning high', 'Just over the middle'],
    ['Above average', 'More than most', 'Fairly strong'],
    ['Quite a lot', 'Pretty high up', 'Seriously strong'],
    ['Very nearly the top', 'Extremely high', 'Hard to beat'],
    ['As high as it gets', 'Off the charts', 'The absolute maximum'],
  ],
  oneword: [['Nothing', 'Zilch'], ['Barely', 'Hardly'], ['Slightly', 'Mildly'], ['Lowish', 'Somewhat'], ['Middling', 'Ordinary'],
    ['Decent', 'Moderate'], ['Fairly', 'Solid'], ['Very', 'Strongly'], ['Extremely', 'Intensely'], ['Maximum', 'Ultimate']],
  emoji: [['🪨', '🕳️'], ['🐌', '😴'], ['🥱', '🌱'], ['😐', '🚶'], ['🙂', '🚲'], ['😀', '🚗'], ['😮', '🚄'], ['🔥', '✈️'], ['🔥🔥', '🚀'], ['🌋', '🤯💥']],
  noe: [['Rock bottom', 'Nothing at all'], ['A tiny bit', 'Tiny'], ['Mild', 'A bit low'], ['Kind of low', 'Lowish'], ['Almost halfway', 'Just shy of mid'],
    ['Just past mid', 'Slightly high'], ['Fairly strong', 'Highish'], ['Strong', 'Way up high'], ['Almost top', 'Vastly strong'], ['Maximum', 'Top of it all']],
  food: [['Plain water', 'An ice cube'], ['Dry toast', 'Rice cakes'], ['Porridge', 'Cucumber'], ['Boiled potatoes', 'A cheese sandwich'], ['Tomato soup', 'Pasta'],
    ['Pizza', 'Tacos'], ['Barbecue ribs', 'Garlic bread'], ['Spicy curry', 'Triple chocolate cake'], ['Vindaloo', 'Raw chilli'], ['Ghost pepper', 'Pure hot sauce']],
  three: [['Nothing at all', 'Lowest of all'], ['Barely a flicker', 'Hardly there really'], ['Just a touch', 'Quite low down'], ['A bit low', 'Under the middle'], ['Not quite halfway', 'Nearly the middle'],
    ['Just past halfway', 'Over the middle'], ['More than most', 'Pretty strong stuff'], ['Really rather high', 'Way up there'], ['Almost the top', 'Extremely high up'], ['Off the charts', 'Highest of all']],
  animal: [['Goldfish', 'Ladybird'], ['Snail', 'Hamster'], ['Rabbit', 'Duck'], ['Hedgehog', 'Cat'], ['Sheep', 'Fox'], ['Badger', 'Goose'], ['Horse', 'Wolf'], ['Rhino', 'Gorilla'], ['Grizzly bear', 'Crocodile'], ['Great white shark', 'Tiger']],
  person: [['Winnie the Pooh', 'Tinker Bell'], ['Paddington', 'Big Bird'], ['Bambi', 'Cinderella'], ['Mary Poppins', 'Scooby-Doo'], ['Homer Simpson', 'Robin Hood'],
    ['Sherlock Holmes', 'Indiana Jones'], ['James Bond', 'Wonder Woman'], ['Batman', 'Gandalf'], ['Dracula', 'The Hulk'], ['Darth Vader', 'Godzilla']],
  movie: [['Teletubbies', 'Peppa Pig'], ['Bluey', 'Paddington'], ['Finding Nemo', 'Mary Poppins'], ['Toy Story', 'Friends'], ['Shrek', 'Home Alone'],
    ['Back to the Future', 'Ghostbusters'], ['Jurassic Park', 'Stranger Things'], ['Jaws', 'Gladiator'], ['Alien', 'Mad Max'], ['The Exorcist', 'The Shining']],
};

// For the letter twist, one of these goes in front: "Surely off the charts".
const OPENERS = { B: 'Basically', C: 'Certainly', M: 'Maybe', P: 'Probably', S: 'Surely', T: 'Truly' };

function botClue(level, mods, used, rng, letter) {
  if (mods.includes('letter')) {
    const text = botClue(level, [], used.map(u => u && u.replace(/^\S+ /, '')), rng);
    return `${OPENERS[letter]} ${text[0].toLowerCase()}${text.slice(1)}`;
  }
  const set = CLUES[mods.find(m => CLUES[m]) ?? 'plain'][level];
  const fresh = set.filter(text => !used.includes(text));
  const from = fresh.length ? fresh : set;
  return from[Math.floor(rng() * from.length)];
}

module.exports = { NAMES, CLUES, botClue };
