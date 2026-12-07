/*
 * Cup Shuffle for Jibo - game logic.
 *
 * Pure logic only (no DOM, no Jibo calls) so it can be unit tested in Node:
 *   npm test
 *
 * Terminology
 *   cup   - a physical cup, identified by the slot it STARTED in (0, 1, 2)
 *   slot  - a position on the table, left to right (0, 1, 2). Players call
 *           slots "cup 1, 2, 3" based on where cups are when shuffling ends.
 *   move  - one animation step. `dest[s]` is the slot that the cup currently
 *           in slot `s` travels to. A swap exchanges two slots; a rotate
 *           moves all three cups around in a cycle.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CupGame = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Difficulty modes                                                    */
  /* ------------------------------------------------------------------ */

  // durationMs : total shuffle time (10 / 20 / 30 seconds)
  // startSwapMs: time of the first move; endSwapMs: time of the last move.
  //              Moves speed up linearly in between.
  // rotateChance: probability that a move is a 3-cup rotation instead of a swap
  var MODES = {
    easy: {
      key: 'easy', label: 'Easy', sub: '10 seconds, relaxed pace',
      durationMs: 10000, startSwapMs: 900, endSwapMs: 650, rotateChance: 0
    },
    medium: {
      key: 'medium', label: 'Medium', sub: '20 seconds, quicker',
      durationMs: 20000, startSwapMs: 720, endSwapMs: 400, rotateChance: 0.15
    },
    hard: {
      key: 'hard', label: 'Hard', sub: '30 seconds, fast!',
      durationMs: 30000, startSwapMs: 540, endSwapMs: 240, rotateChance: 0.3
    }
  };
  var MODE_KEYS = ['easy', 'medium', 'hard'];

  /* ------------------------------------------------------------------ */
  /* Random numbers                                                      */
  /* ------------------------------------------------------------------ */

  // Small seedable PRNG (mulberry32) so tests are repeatable.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, n) {
    return Math.floor(rng() * n);
  }

  /* ------------------------------------------------------------------ */
  /* Shuffle schedule                                                    */
  /* ------------------------------------------------------------------ */

  var SWAP_PAIRS = [[0, 1], [1, 2], [0, 2]];
  var ROTATIONS = [[1, 2, 0], [2, 0, 1]];

  function makeSwap(rng) {
    var pair = SWAP_PAIRS[randInt(rng, SWAP_PAIRS.length)];
    var dest = [0, 1, 2];
    dest[pair[0]] = pair[1];
    dest[pair[1]] = pair[0];
    return { type: 'swap', dest: dest };
  }

  function makeRotate(rng) {
    return { type: 'rotate', dest: ROTATIONS[randInt(rng, ROTATIONS.length)].slice() };
  }

  // True when `next` exactly undoes `prev` (e.g. the same swap twice). Such a
  // pair of moves would look busy but change nothing, so we avoid it.
  function undoes(prev, next) {
    if (!prev) { return false; }
    for (var s = 0; s < 3; s++) {
      if (next.dest[prev.dest[s]] !== s) { return false; }
    }
    return true;
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  /**
   * Build the full list of timed moves for a mode.
   * Total length is scaled to exactly mode.durationMs.
   */
  function buildSchedule(modeKey, rng) {
    var mode = MODES[modeKey];
    if (!mode) { throw new Error('Unknown mode: ' + modeKey); }
    rng = rng || Math.random;

    var moves = [];
    var elapsed = 0;
    var prev = null;

    while (elapsed < mode.durationMs) {
      var ms = lerp(mode.startSwapMs, mode.endSwapMs, elapsed / mode.durationMs);
      var move = null;
      for (var tries = 0; tries < 12; tries++) {
        var candidate = (rng() < mode.rotateChance) ? makeRotate(rng) : makeSwap(rng);
        if (!undoes(prev, candidate)) { move = candidate; break; }
      }
      if (!move) { move = makeSwap(rng); }
      move.ms = ms;
      moves.push(move);
      elapsed += ms;
      prev = move;
    }

    // If the final move overshoots by more than half its length, drop it.
    if (moves.length > 1) {
      var last = moves[moves.length - 1];
      if (elapsed - mode.durationMs > last.ms / 2) {
        elapsed -= last.ms;
        moves.pop();
      }
    }

    // Scale so the schedule lasts exactly durationMs, then stamp start times.
    var k = mode.durationMs / elapsed;
    var t = 0;
    for (var i = 0; i < moves.length; i++) {
      moves[i].ms *= k;
      moves[i].startMs = t;
      t += moves[i].ms;
    }
    return { moves: moves, totalMs: mode.durationMs };
  }

  /**
   * Create one round: where the ball starts, the moves, the cup->slot layout
   * before every move (`arrangements[i]`), and where everything ends up.
   */
  function createRound(modeKey, rng) {
    rng = rng || Math.random;
    var schedule = buildSchedule(modeKey, rng);
    var ballCup = randInt(rng, 3);

    var arrangements = [];
    var arr = [0, 1, 2]; // arr[cup] = slot
    for (var i = 0; i < schedule.moves.length; i++) {
      arrangements.push(arr.slice());
      var dest = schedule.moves[i].dest;
      arr = [dest[arr[0]], dest[arr[1]], dest[arr[2]]];
    }

    return {
      mode: modeKey,
      ballCup: ballCup,
      moves: schedule.moves,
      totalMs: schedule.totalMs,
      arrangements: arrangements,
      finalArrangement: arr,
      finalBallSlot: arr[ballCup]
    };
  }

  /* ------------------------------------------------------------------ */
  /* Speech parsing                                                      */
  /* ------------------------------------------------------------------ */

  var has = Object.prototype.hasOwnProperty;

  function tokenize(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  }

  var CUP_WORDS = {
    one: 0, '1': 0, won: 0, first: 0, left: 0,
    two: 1, '2': 1, second: 1, middle: 1, center: 1, centre: 1,
    three: 2, '3': 2, tree: 2, third: 2, right: 2
  };

  /** Returns slot 0-2 for "one/two/three/left/middle/right...", else null. */
  function parseCup(text) {
    var tokens = tokenize(text);
    var found = null;
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      var idx;
      if (has.call(CUP_WORDS, tok)) {
        idx = CUP_WORDS[tok];
      } else if ((tok === 'to' || tok === 'too') &&
                 (tokens.length <= 3 || tokens[i - 1] === 'cup' || tokens[i - 1] === 'number')) {
        idx = 1; // recognizers often hear "two" as "to"
      } else {
        continue;
      }
      if (found === null) { found = idx; }
      else if (found !== idx) { return null; } // ambiguous
    }
    return found;
  }

  var MODE_WORDS = {
    easy: 'easy', simple: 'easy', beginner: 'easy', slow: 'easy',
    medium: 'medium', normal: 'medium', regular: 'medium',
    hard: 'hard', difficult: 'hard', expert: 'hard', fast: 'hard'
  };

  /** Returns 'easy' | 'medium' | 'hard' or null. */
  function parseMode(text) {
    var tokens = tokenize(text);
    var found = null;
    for (var i = 0; i < tokens.length; i++) {
      if (has.call(MODE_WORDS, tokens[i])) {
        var m = MODE_WORDS[tokens[i]];
        if (found === null) { found = m; }
        else if (found !== m) { return null; }
      }
    }
    return found;
  }

  var AGAIN_WORDS = ['again', 'yes', 'yeah', 'yep', 'sure', 'ok', 'okay', 'replay', 'more'];
  var MENU_WORDS = ['menu', 'change', 'mode', 'different', 'difficulty', 'levels', 'level'];
  var QUIT_WORDS = ['no', 'nope', 'stop', 'quit', 'exit', 'done', 'bye', 'goodbye'];

  function anyOf(tokens, list) {
    for (var i = 0; i < tokens.length; i++) {
      if (list.indexOf(tokens[i]) !== -1) { return true; }
    }
    return false;
  }

  /**
   * After a round: returns {action:'again'} | {action:'menu'} |
   * {action:'quit'} | {action:'mode', mode:'easy|medium|hard'} | null.
   */
  function parseResultChoice(text) {
    var tokens = tokenize(text);
    var mode = parseMode(text);
    if (mode) { return { action: 'mode', mode: mode }; }
    if (anyOf(tokens, MENU_WORDS)) { return { action: 'menu' }; }
    if (anyOf(tokens, AGAIN_WORDS)) { return { action: 'again' }; }
    if (anyOf(tokens, QUIT_WORDS)) { return { action: 'quit' }; }
    return null;
  }

  return {
    MODES: MODES,
    MODE_KEYS: MODE_KEYS,
    mulberry32: mulberry32,
    buildSchedule: buildSchedule,
    createRound: createRound,
    parseCup: parseCup,
    parseMode: parseMode,
    parseResultChoice: parseResultChoice
  };
});
