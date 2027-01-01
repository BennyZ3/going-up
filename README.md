# Going Up (prototype)

An in-person party game for 4 to 10 players. Everyone gets a secret floor from 1 to 100 and writes a clue
that fits it on the theme's scale. Then the group debates and stacks the clues into a tower, lowest at the bottom.

## Play online

Open <https://going-up.bennyz3.workers.dev>, start a room, and share the QR code, the link or the four-letter code.
Phones can join from anywhere, on any connection. A room closes three hours after anyone last did something in it.

## Play at home, without the internet

1. Run `npm start` on a computer (needs Node.js, nothing to install).
2. If Windows asks, allow Node.js on **private** networks so phones can connect.
3. Open the phone address it prints, on a device on the same Wi-Fi, and start a room.
4. Everyone else scans the QR code in the lobby, picks a name and a face, and taps Ready up.

A phone that refreshes or locks keeps its seat. If its tab was closed, scanning again offers "Return as ...".

## Publish changes, on Cloudflare

```sh
npm install
npx wrangler login
npm run deploy
```

`npm run deploy` runs the checks first. `npm run dev:cloud` runs the same thing on this computer. Everything fits
Cloudflare's free plan: all rooms live in one Durable Object (`cloud/worker.js`), each phone holds one connection, and
rooms that changed are saved every five seconds, so a game carries on after an update. If the free daily allowance
ever runs out, the game pauses until midnight UTC and costs nothing.

## Testing alone

Create a room and add bots under **Bots for testing**. They play every phase by themselves, and as host you can
move their clues too. Bots can't read clues: theirs only describe how high the number is, and they judge everyone
else's from the real numbers with some random error. Use them to try the game out, not to judge its difficulty.

You can also open several tabs, each as a different player. Browsers allow about five at once.

## Rules in this version

- Five, seven or ten rounds (a lobby setting) of clue, debate, reveal. The host can turn on **Predictions**, which adds a private guess at the order
  before the debate, plus the awards and accuracy scores that come from it.
- Lives are elevator cables: number of clues minus 2, and at least 3, plus 2 in a
  7-round game and 4 in a 10-round game. The host can choose a number instead, up to the number of rounds.
- Each floor reveals itself after 5 seconds, unless its owner does it first, and snaps a cable if it is below the one
  before. Then the clues out of place are taken out of the tower. In all, the cables lost are the fewest clues you would have to take out to
  leave the rest in order, and never more than 2 a round.
- Near misses within 3 are forgiven. A flawless order repairs a cable.
- Groups of 4 or fewer get two numbers each, unless the host changes it.
- In five rounds, one more type of twist is added each round: clue, number, theme, then lineup. Longer games build up
  more slowly and mix the types (`ROUND_TYPES`). There are 26 twists, and none repeats within a game while there are
  others of its type left.
- At the end, everyone votes for the Clue of the Game (a tie means one run-off), and every player gets one award based on what they did. Awards
  that come down to the numbers someone was dealt are only given to players the others don't suit.

## Where to change things

- `themes.js`: the themes, what each end of the scale means, and which twists suit them
- `game.js`: twists (`MODS`, and `CLASHES` for pairs that can't meet), timers (`TIMES`), lives (`livesFor`) and scoring
- `hub.js`: the rooms and who is in them, shared by the home server (`server.js`) and Cloudflare (`cloud/worker.js`)
- `awards.js`: the end-of-game awards and who qualifies for them
- `bots.js`: bot names and clues (how they play is in `botTick` in `game.js`)
- `public/avatar.js`: the faces, ported from Court of Words
- `public/index.html`: everything on the phone screen
- `public/net.js`: how the page talks to either server, and gets back in after losing its connection
- `public/sound.js`: the sounds and the elevator music, all made in code
- `public/effects.js`: which sound and animation goes with each thing that happens
- `npm test`: checks the rules
