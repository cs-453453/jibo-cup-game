'use strict';
// Runs the real index.js against a fake DOM with a controllable clock and
// plays a full round in each mode (touch input), then a voice-less replay.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = (html.match(/<script src="[^"]+"><\/script>/g) || []).map((tag) => tag.split('"')[1]);

function makeEnv(hasNativeFrame = true) {
  const listeners = { canvas: {}, window: {} };
  const ctx = new Proxy({}, {
    get(t, p) { return p in t ? t[p] : function () { return ctx; }; },
    set(t, p, v) { t[p] = v; return true; }
  });
  const canvas = {
    style: {}, width: 0, height: 0,
    getContext: () => ctx,
    addEventListener: (type, fn) => { listeners.canvas[type] = fn; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 })
  };
  let now = 0, timers = [], timerId = 0, raf = null;
  const win = {
    innerWidth: 1280, innerHeight: 720,
    addEventListener: (type, fn) => { listeners.window[type] = fn; },
    closed: false, close() { this.closed = true; }
  };
  const sandbox = {
    window: win, document: { getElementById: () => canvas },
    setTimeout: (fn, ms) => { timers.push({ id: ++timerId, at: now + ms, fn }); return timerId; },
    clearTimeout: (id) => { timers = timers.filter((t) => t.id !== id); },
    Promise, Math, console, Object, Number, String, Array
  };
  if (hasNativeFrame) { win.requestAnimationFrame = (cb) => { raf = cb; }; }
  win.setTimeout = sandbox.setTimeout;
  sandbox.Date = { now: () => now };
  win.window = win;
  sandbox.self = win;
  vm.createContext(sandbox);
  scripts.forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox, { filename: f });
  });
  async function advance(ms) {
    const end = now + ms;
    while (now < end) {
      now = Math.min(end, now + 16);
      const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at);
      timers = timers.filter((t) => t.at > now);
      due.forEach((t) => t.fn());
      if (raf) { const cb = raf; raf = null; cb(now); }
      await new Promise((r) => setImmediate(r));
    }
  }
  return { app: win.CupShuffleApp, listeners, advance, win,
    tap(x, y) { listeners.canvas.pointerdown({ clientX: x, clientY: y }); listeners.canvas.pointerup({ clientX: x, clientY: y }); } };
}

async function playMode(modeIndex, seconds, wantWin, hasNativeFrame) {
  const env = makeEnv(hasNativeFrame);
  await env.advance(100);
  assert.strictEqual(env.app.getState().state, 'menu');

  // tap the mode button
  const b = env.app.getState().buttons[modeIndex];
  env.tap(b.x + 10, b.y + 10);
  assert.strictEqual(env.app.getState().state, 'show');

  // intro (~3.7 s) then shuffle for `seconds`
  await env.advance(3700 + 500);
  assert.strictEqual(env.app.getState().state, 'shuffle', 'should be shuffling');
  await env.advance(seconds * 1000 - 800);
  assert.strictEqual(env.app.getState().state, 'shuffle', 'still shuffling just before the end');
  await env.advance(1500);
  assert.strictEqual(env.app.getState().state, 'pick', 'ready to pick after ' + seconds + 's');

  const s = env.app.getState();
  const right = s.round.finalBallSlot;
  const slot = wantWin ? right : (right + 1) % 3;
  const cup = s.cupSlot.indexOf(slot);
  env.tap([320, 640, 960][slot], 400); // tap the cup
  assert.strictEqual(env.app.getState().state, 'reveal');
  await env.advance(6000);
  const after = env.app.getState();
  assert.strictEqual(after.state, 'result');
  assert.strictEqual(after.plays, 1);
  assert.strictEqual(after.wins, wantWin ? 1 : 0);
  assert.ok(after.message.length > 0);
  assert.ok(cup >= 0);

  // "Play again" button
  const again = after.buttons.find((x) => x.id === 'again');
  env.tap(again.x + 5, again.y + 5);
  assert.strictEqual(env.app.getState().state, 'show');
}

(async function () {
  await playMode(0, 10, true, false);
  console.log('  ok  easy: launch and play using the animation timer fallback');
  await playMode(1, 20, false);  console.log('  ok  medium: 20s round, touch pick (lose), play again');
  await playMode(2, 30, true);   console.log('  ok  hard: 30s round, touch pick (win), play again');

  // swipe down exits
  const env = makeEnv();
  await env.advance(100);
  env.listeners.canvas.pointerdown({ clientX: 600, clientY: 100 });
  env.listeners.canvas.pointerup({ clientX: 610, clientY: 400 });
  assert.ok(env.win.closed, 'swipe down should call exit');
  console.log('  ok  swipe down exits');
  console.log('smoke tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
