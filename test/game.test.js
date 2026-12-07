'use strict';
const assert = require('assert');
const G = require('../game.js');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }

test('mode durations are exactly 10 / 20 / 30 seconds', () => {
  const expected = { easy: 10000, medium: 20000, hard: 30000 };
  G.MODE_KEYS.forEach((k) => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = G.buildSchedule(k, G.mulberry32(seed));
      const last = s.moves[s.moves.length - 1];
      assert.ok(Math.abs(last.startMs + last.ms - expected[k]) < 1e-6, k + ' total');
      assert.strictEqual(s.totalMs, expected[k]);
    }
  });
});

test('harder modes are faster (shorter average move)', () => {
  const avg = (k) => { const s = G.buildSchedule(k, G.mulberry32(7)); return s.totalMs / s.moves.length; };
  assert.ok(avg('easy') > avg('medium'));
  assert.ok(avg('medium') > avg('hard'));
});

test('every move is a valid permutation, with positive timing', () => {
  G.MODE_KEYS.forEach((k) => {
    const s = G.buildSchedule(k, G.mulberry32(42));
    s.moves.forEach((m) => {
      assert.deepStrictEqual(m.dest.slice().sort(), [0, 1, 2]);
      assert.ok(m.ms > 100 && m.ms < 1500, 'ms ' + m.ms);
      assert.ok(m.type === 'swap' || m.type === 'rotate');
    });
  });
});

test('easy mode never rotates; medium/hard can', () => {
  const types = (k) => new Set(G.buildSchedule(k, G.mulberry32(3)).moves.map((m) => m.type));
  assert.ok(!types('easy').has('rotate'));
  assert.ok(types('hard').has('rotate'));
});

test('no move immediately undoes the previous one', () => {
  G.MODE_KEYS.forEach((k) => {
    for (let seed = 1; seed <= 30; seed++) {
      const mv = G.buildSchedule(k, G.mulberry32(seed)).moves;
      for (let i = 1; i < mv.length; i++) {
        let identity = true;
        for (let s = 0; s < 3; s++) { if (mv[i].dest[mv[i - 1].dest[s]] !== s) identity = false; }
        assert.ok(!identity, k + ' seed ' + seed + ' move ' + i);
      }
    }
  });
});

test('ball tracking: finalBallSlot matches replaying every move', () => {
  G.MODE_KEYS.forEach((k) => {
    for (let seed = 1; seed <= 50; seed++) {
      const r = G.createRound(k, G.mulberry32(seed));
      let slot = r.ballCup;
      r.moves.forEach((m) => { slot = m.dest[slot]; });
      assert.strictEqual(slot, r.finalBallSlot);
      assert.deepStrictEqual(r.finalArrangement.slice().sort(), [0, 1, 2]);
      assert.strictEqual(r.arrangements.length, r.moves.length);
    }
  });
});

test('ball start cup and end slot are both roughly uniform', () => {
  const start = [0, 0, 0], end = [0, 0, 0];
  for (let seed = 1; seed <= 600; seed++) {
    const r = G.createRound('medium', G.mulberry32(seed));
    start[r.ballCup]++; end[r.finalBallSlot]++;
  }
  start.concat(end).forEach((n) => assert.ok(n > 120 && n < 280, 'count ' + n));
});

test('parseCup understands numbers, ordinals and positions', () => {
  const cases = { 'one': 0, 'cup two': 1, 'number three': 2, 'the left one': 0,
    'middle': 1, 'I think the right': 2, '3': 2, 'second': 1, 'to': 1, 'cup to': 1, 'tree': 2 };
  Object.keys(cases).forEach((t) => assert.strictEqual(G.parseCup(t), cases[t], t));
  assert.strictEqual(G.parseCup('one or two'), null);
  assert.strictEqual(G.parseCup('banana'), null);
  assert.strictEqual(G.parseCup(''), null);
  assert.strictEqual(G.parseCup(null), null);
  assert.strictEqual(G.parseCup('constructor'), null);
  assert.strictEqual(G.parseCup('I want to go home now please'), null);
});

test('parseMode', () => {
  assert.strictEqual(G.parseMode('easy'), 'easy');
  assert.strictEqual(G.parseMode("let's do hard mode"), 'hard');
  assert.strictEqual(G.parseMode('medium please'), 'medium');
  assert.strictEqual(G.parseMode('easy or hard'), null);
  assert.strictEqual(G.parseMode('hello'), null);
});

test('parseResultChoice', () => {
  assert.deepStrictEqual(G.parseResultChoice('again'), { action: 'again' });
  assert.deepStrictEqual(G.parseResultChoice('yes please'), { action: 'again' });
  assert.deepStrictEqual(G.parseResultChoice('change mode'), { action: 'menu' });
  assert.deepStrictEqual(G.parseResultChoice('hard'), { action: 'mode', mode: 'hard' });
  assert.deepStrictEqual(G.parseResultChoice('no'), { action: 'quit' });
  assert.strictEqual(G.parseResultChoice('purple'), null);
});

console.log(passed + ' tests passed');
