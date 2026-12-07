# Cup Shuffle for Jibo

A classic shell game. Jibo shows you the ball under one of three cups, hides it,
then shuffles the cups. When they stop, find the ball by **touching a cup** on
Jibo's screen or by **saying** "one", "two", "three" (also "left", "middle",
"right"). Swipe down at any time to leave.

## Modes

| Mode   | Shuffle length | Pace (per move)         | Moves            |
| ------ | -------------- | ----------------------- | ---------------- |
| Easy   | 10 seconds     | ~0.9 s, easing to 0.65 s | swaps            |
| Medium | 20 seconds     | ~0.7 s, easing to 0.4 s  | swaps + rotates  |
| Hard   | 30 seconds     | ~0.5 s, easing to 0.24 s | more rotates     |

Pick a mode by tapping it or saying "easy", "medium", or "hard". After each
round say "again", "change mode", or a mode name, or tap a button.

## Install on BEam

Requires 5x1 / BEam 3.2.0 or later and working speech recognition. In
**BEacon -> Store -> ... -> Upload Skill ZIP**, select the packaged ZIP, then
open **Cup Shuffle** from Jibo's menu.

Build the upload ZIP from the repository root:

```
npm run package          # or: sh scripts/package.sh
```

This writes `dist/cup-shuffle.zip` with the files at the root of the archive
(no enclosing folder), which is what BEacon expects:

```
manifest.json icon.png README.md package.json index.html compat.js game.js index.js
```

## How the shuffle works

`game.js` builds each round ahead of time:

1. The ball starts under a random cup.
2. A list of timed **moves** is generated until the mode's duration is reached.
   A move is either a *swap* of two slots or a *rotate* of all three. Each move
   is a permutation `dest[slot] -> newSlot`.
3. A move that would exactly undo the previous one is rejected, so every move
   visibly changes the board.
4. Move times ease from the mode's start pace to its end pace (the shuffle
   speeds up), then the whole schedule is scaled to be **exactly** 10/20/30 s.
5. Following the ball through every move gives the correct answer, so the answer
   is computed from the same data that drives the animation.

`index.js` animates those moves on a 1280x720 canvas (cups moving right pass
behind, cups moving left pass in front) and handles touch and voice.

## Platform adapter

All device calls live in the `Platform` object at the top of `index.js`
(`say`, `listen`, `stopListening`, `exit`). It uses `window.jibo.say/listen/exit`
when present and falls back to the browser Web Speech API, then to touch-only.
If your BEam build exposes different hooks, change them there. Nothing else in
the skill touches the device.

## Development

```
npm test
```

* `test/game.test.js` - unit tests: exact durations, permutation validity, no
  undo moves, ball tracking, answer fairness, speech parsing.
* `test/smoke.test.js` - runs the real `index.js` against a fake DOM and a
  controllable clock, playing full easy/medium/hard rounds by touch.

For desktop testing, open `index.html` in a browser. Keys: `e`/`m`/`h` pick a
mode from the menu, `1`/`2`/`3` choose a cup, `Esc` exits.

## Privacy

Speech transcripts are used only in memory to understand the current turn. Nothing
is stored or sent anywhere by this skill.
