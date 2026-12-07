/*
 * Cup Shuffle for Jibo - skill entry point.
 *
 * Flow:  menu -> show ball -> shuffle (10/20/30 s) -> pick -> result -> menu/again
 * Input: touch a cup / button on Jibo's screen, or speak ("one", "two",
 *        "three", "easy", "again" ...). Swipe down at any time to leave.
 *
 * All speech/exit calls go through `Platform` below. That is the ONLY place that
 * talks to the device, so if your firmware exposes different hooks, edit it there.
 */
(function () {
  'use strict';

  var G = window.CupGame;

  /* ------------------------------------------------------------------ */
  /* Layout constants (logical 1280x720 screen)                          */
  /* ------------------------------------------------------------------ */

  var W = 1280, H = 720;
  var TABLE_Y = 500;
  var CUP_W = 200, CUP_H = 220, LIFT_PX = 110;
  var SLOT_X = [320, 640, 960];
  var BALL_R = 26;

  var canvas = document.getElementById('stage');
  var ctx = canvas.getContext('2d');
  canvas.width = W;
  canvas.height = H;

  /* ------------------------------------------------------------------ */
  /* Platform adapter (speech out, speech in, exit)                      */
  /* ------------------------------------------------------------------ */

  var Platform = (function () {
    var recognizer = null;

    // Resolve after the utterance (or a safety timeout, so a missing/failed
    // speech engine never stalls the game).
    function say(text) {
      return new Promise(function (resolve) {
        var done = false;
        function finish() { if (!done) { done = true; resolve(); } }
        setTimeout(finish, 1500 + text.length * 90);
        try {
          if (window.jibo && typeof window.jibo.say === 'function') {
            Promise.resolve(window.jibo.say(text)).then(finish, finish);
          } else if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
            var u = new window.SpeechSynthesisUtterance(text);
            u.onend = finish;
            u.onerror = finish;
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(u);
          }
        } catch (e) { finish(); }
      });
    }

    // Resolve with the transcript, or null on silence / error / no recognizer.
    function listen(timeoutMs) {
      return new Promise(function (resolve) {
        var done = false;
        function finish(text) {
          if (done) { return; }
          done = true;
          clearTimeout(timer);
          recognizer = null;
          resolve(text || null);
        }
        var timer = setTimeout(function () { stopListening(); finish(null); }, timeoutMs);
        try {
          if (window.jibo && typeof window.jibo.listen === 'function') {
            Promise.resolve(window.jibo.listen(timeoutMs)).then(finish, function () { finish(null); });
            return;
          }
          var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SR) { finish(null); return; }
          var rec = new SR();
          rec.lang = 'en-US';
          rec.interimResults = false;
          rec.maxAlternatives = 3;
          rec.onresult = function (ev) {
            var alts = [];
            var res = ev.results[ev.results.length - 1];
            for (var i = 0; i < res.length; i++) { alts.push(res[i].transcript); }
            finish(alts.join(' '));
          };
          rec.onerror = function () { finish(null); };
          rec.onend = function () { finish(null); };
          recognizer = rec;
          rec.start();
        } catch (e) { finish(null); }
      });
    }

    function stopListening() {
      try {
        if (recognizer) { recognizer.abort(); }
        if (window.jibo && typeof window.jibo.stopListening === 'function') { window.jibo.stopListening(); }
      } catch (e) { /* ignore */ }
      recognizer = null;
    }

    function stopSpeaking() {
      try { if (window.speechSynthesis) { window.speechSynthesis.cancel(); } } catch (e) { /* ignore */ }
    }

    function exit() {
      stopListening();
      stopSpeaking();
      try {
        if (window.jibo && typeof window.jibo.exit === 'function') { window.jibo.exit(); return; }
        window.close();
        if (window.history && window.history.length > 1) { window.history.back(); }
      } catch (e) { /* ignore */ }
    }

    return { say: say, listen: listen, stopListening: stopListening, stopSpeaking: stopSpeaking, exit: exit };
  })();

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */

  var state = 'menu';        // menu | show | shuffle | pick | reveal | result
  var modeKey = 'easy';
  var round = null;
  var run = 0;               // bumping this cancels stale async flows
  var clock = 0;             // latest animation-frame timestamp (ms)
  var lastClock = 0;
  var shuffleStart = 0;
  var cupSlot = [0, 1, 2];   // cup -> slot when not mid-shuffle
  var cupPose = [{ x: SLOT_X[0], dy: 0 }, { x: SLOT_X[1], dy: 0 }, { x: SLOT_X[2], dy: 0 }];
  var lift = [0, 0, 0];
  var liftTarget = [0, 0, 0];
  var message = '';
  var buttons = [];
  var wins = 0, plays = 0;
  var lastResult = null;     // 'win' | 'lose' | null

  function setLifts(v) { liftTarget = [v, v, v]; }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  // Keep listening in short windows until we understand something.
  function voiceLoop(my, parse, handler, attempts) {
    if (my !== run || attempts <= 0) { return; }
    Platform.listen(7000).then(function (text) {
      if (my !== run) { return; }
      var value = text ? parse(text) : null;
      if (value !== null && value !== undefined) { handler(value); }
      else { voiceLoop(my, parse, handler, attempts - 1); }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Game flow                                                           */
  /* ------------------------------------------------------------------ */

  function showMenu() {
    var my = ++run;
    Platform.stopListening();
    state = 'menu';
    message = '';
    lastResult = null;
    cupSlot = [0, 1, 2];
    setLifts(0);
    buttons = G.MODE_KEYS.map(function (k, i) {
      var m = G.MODES[k];
      return { id: 'mode:' + k, x: 90 + i * 380, y: 290, w: 340, h: 190, label: m.label, sub: m.sub };
    });
    Platform.say('Cup Shuffle! Choose easy, medium, or hard.').then(function () {
      voiceLoop(my, G.parseMode, startRound, 4);
    });
  }

  function startRound(key) {
    var my = ++run;
    Platform.stopListening();
    modeKey = key;
    round = G.createRound(key);
    state = 'show';
    buttons = [];
    cupSlot = [0, 1, 2];
    lift = [0, 0, 0];
    setLifts(0);
    message = 'Watch where the ball goes!';
    lastResult = null;

    Platform.say('Watch the ball!');
    delay(700).then(function () {
      if (my !== run) { return; }
      liftTarget[round.ballCup] = 1;
      return delay(1500);
    }).then(function () {
      if (my !== run) { return; }
      setLifts(0);
      return delay(700);
    }).then(function () {
      if (my !== run) { return; }
      Platform.say('Here we go!');
      return delay(800);
    }).then(function () {
      if (my !== run) { return; }
      state = 'shuffle';
      shuffleStart = clock;
      message = 'Keep your eyes on the ball!';
    });
  }

  function beginPick() {
    var my = ++run;
    state = 'pick';
    message = 'Which cup? Tap one or say one, two, or three.';
    Platform.say('Which cup has the ball?').then(function () {
      voiceLoop(my, G.parseCup, function (slot) { choose(slot); }, 5);
    });
  }

  function choose(slot) {
    if (state !== 'pick') { return; }
    var my = ++run;
    Platform.stopListening();
    Platform.stopSpeaking();
    state = 'reveal';

    var chosenCup = cupSlot.indexOf(slot);
    var win = slot === round.finalBallSlot;
    plays++;
    if (win) { wins++; }
    lastResult = win ? 'win' : 'lose';
    message = win ? 'You found it!' : 'Not this time. It was cup ' + (round.finalBallSlot + 1) + '.';

    liftTarget[chosenCup] = 1;
    delay(600).then(function () {
      if (my !== run) { return; }
      setLifts(1);
      return Platform.say(win ? 'You found it! Nice eyes!' : 'Oh no! It was cup ' + (round.finalBallSlot + 1) + '.');
    }).then(function () {
      if (my !== run) { return; }
      return delay(300);
    }).then(function () {
      if (my !== run) { return; }
      showResultChoices(my);
    });
  }

  function showResultChoices(my) {
    state = 'result';
    buttons = [
      { id: 'again', x: 300, y: 600, w: 300, h: 90, label: 'Play again', sub: '' },
      { id: 'menu', x: 680, y: 600, w: 300, h: 90, label: 'Change mode', sub: '' }
    ];
    Platform.say('Say again, or change mode.').then(function () {
      voiceLoop(my, G.parseResultChoice, function (choice) { handleResultChoice(choice); }, 4);
    });
  }

  function handleResultChoice(choice) {
    if (choice.action === 'again') { startRound(modeKey); }
    else if (choice.action === 'mode') { startRound(choice.mode); }
    else if (choice.action === 'menu') { showMenu(); }
    else if (choice.action === 'quit') { Platform.say('Thanks for playing!'); setTimeout(Platform.exit, 1800); }
  }

  function updateShuffle() {
    var elapsed = clock - shuffleStart;
    if (elapsed >= round.totalMs) {
      cupSlot = round.finalArrangement.slice();
      for (var c = 0; c < 3; c++) { cupPose[c] = { x: SLOT_X[cupSlot[c]], dy: 0 }; }
      beginPick();
      return;
    }
    var idx = 0;
    while (idx + 1 < round.moves.length && round.moves[idx + 1].startMs <= elapsed) { idx++; }
    var move = round.moves[idx];
    var t = Math.min(1, Math.max(0, (elapsed - move.startMs) / move.ms));
    var e = t * t * (3 - 2 * t);
    var arr = round.arrangements[idx];
    for (var cup = 0; cup < 3; cup++) {
      var from = arr[cup];
      var to = move.dest[from];
      var dist = Math.abs(to - from);
      var dy = 0;
      if (dist > 0) {
        // Cups moving right pass behind (up), cups moving left pass in front (down).
        dy = Math.sin(Math.PI * t) * 55 * dist * (to > from ? -1 : 1);
      }
      cupPose[cup] = { x: SLOT_X[from] + (SLOT_X[to] - SLOT_X[from]) * e, dy: dy };
    }
  }

  /* ------------------------------------------------------------------ */
  /* Input                                                               */
  /* ------------------------------------------------------------------ */

  function toLogical(ev) {
    var r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / r.width * W, y: (ev.clientY - r.top) / r.height * H };
  }

  function handleTap(p) {
    var i;
    for (i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
        if (b.id.indexOf('mode:') === 0) { startRound(b.id.slice(5)); }
        else if (b.id === 'again') { startRound(modeKey); }
        else if (b.id === 'menu') { showMenu(); }
        return;
      }
    }
    if (state === 'pick') {
      for (var c = 0; c < 3; c++) {
        var x = SLOT_X[cupSlot[c]];
        if (Math.abs(p.x - x) <= CUP_W / 2 + 10 && p.y >= TABLE_Y - CUP_H - 30 && p.y <= TABLE_Y + 30) {
          choose(cupSlot[c]);
          return;
        }
      }
    }
  }

  var down = null;
  canvas.addEventListener('pointerdown', function (ev) {
    down = toLogical(ev);
  });
  canvas.addEventListener('pointerup', function (ev) {
    if (!down) { return; }
    var up = toLogical(ev);
    var dx = up.x - down.x, dy = up.y - down.y;
    var start = down;
    down = null;
    if (dy > 160 && Math.abs(dx) < dy * 0.6) { Platform.exit(); return; } // swipe down
    if (Math.abs(dx) < 25 && Math.abs(dy) < 25) { handleTap(start); }
  });

  // Keyboard shortcuts for desktop testing.
  window.addEventListener('keydown', function (ev) {
    if (state === 'pick' && (ev.key === '1' || ev.key === '2' || ev.key === '3')) { choose(Number(ev.key) - 1); }
    else if (state === 'menu') {
      if (ev.key === 'e') { startRound('easy'); }
      if (ev.key === 'm') { startRound('medium'); }
      if (ev.key === 'h') { startRound('hard'); }
    } else if (ev.key === 'Escape') { Platform.exit(); }
  });

  /* ------------------------------------------------------------------ */
  /* Drawing                                                             */
  /* ------------------------------------------------------------------ */

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function text(str, x, y, size, color, weight, align) {
    ctx.font = (weight || 'bold') + ' ' + size + 'px Arial, Helvetica, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2b2d6e');
    g.addColorStop(1, '#14153a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    var t = ctx.createLinearGradient(0, TABLE_Y - 20, 0, H);
    t.addColorStop(0, '#8a5a2b');
    t.addColorStop(1, '#4b2e14');
    ctx.fillStyle = t;
    ctx.fillRect(0, TABLE_Y - 20, W, H - TABLE_Y + 20);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, TABLE_Y - 20, W, 4);
  }

  function drawCup(x, dy, liftAmt, badge, hasBall) {
    var by = TABLE_Y + dy - liftAmt * LIFT_PX; // cup bottom edge
    var topY = by - CUP_H;

    // table shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(x, TABLE_Y + dy + 12, CUP_W / 2 + 6, 16, 0, 0, Math.PI * 2);
    ctx.fill();

    // ball rests on the table; the cup hides it when lowered
    if (hasBall) {
      var bg = ctx.createRadialGradient(x - 8, TABLE_Y + dy - BALL_R - 8, 4, x, TABLE_Y + dy - BALL_R, BALL_R);
      bg.addColorStop(0, '#fff6a8');
      bg.addColorStop(1, '#f2b705');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(x, TABLE_Y + dy - BALL_R, BALL_R, 0, Math.PI * 2);
      ctx.fill();
    }

    // body (narrow top, wide bottom)
    var body = ctx.createLinearGradient(x - CUP_W / 2, 0, x + CUP_W / 2, 0);
    body.addColorStop(0, '#ff8f7a');
    body.addColorStop(0.5, '#e8452c');
    body.addColorStop(1, '#a52714');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(x - 70, topY);
    ctx.lineTo(x + 70, topY);
    ctx.lineTo(x + CUP_W / 2, by);
    ctx.quadraticCurveTo(x, by + 22, x - CUP_W / 2, by);
    ctx.closePath();
    ctx.fill();

    // stripe
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(x - 86, by - 70);
    ctx.lineTo(x + 86, by - 70);
    ctx.lineTo(x + 92, by - 40);
    ctx.lineTo(x - 92, by - 40);
    ctx.closePath();
    ctx.fill();

    // top cap
    ctx.fillStyle = '#ff9d8a';
    ctx.beginPath();
    ctx.ellipse(x, topY, 70, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    if (badge) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, by - 120, 28, 0, Math.PI * 2);
      ctx.fill();
      text(String(badge), x, by - 118, 36, '#a52714', 'bold');
    }
  }

  function drawButton(b) {
    roundRect(b.x, b.y, b.w, b.h, 24);
    var g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
    g.addColorStop(0, '#FF9F5A');
    g.addColorStop(1, '#C25E00');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.stroke();
    if (b.sub) {
      text(b.label, b.x + b.w / 2, b.y + b.h * 0.38, 58, '#ffffff');
      text(b.sub, b.x + b.w / 2, b.y + b.h * 0.74, 26, '#fff1e0', 'normal');
    } else {
      text(b.label, b.x + b.w / 2, b.y + b.h / 2, 40, '#ffffff');
    }
  }

  function draw() {
    drawBackground();

    if (state === 'menu') {
      text('Cup Shuffle', W / 2, 110, 84, '#ffffff');
      text('Pick a difficulty: tap it or say it', W / 2, 200, 34, '#cfd2ff', 'normal');
    } else {
      // draw cups back-to-front
      var order = [0, 1, 2].sort(function (a, b) { return cupPose[a].dy - cupPose[b].dy; });
      for (var i = 0; i < order.length; i++) {
        var c = order[i];
        var pose = state === 'shuffle' ? cupPose[c] : { x: SLOT_X[cupSlot[c]], dy: 0 };
        var showBadge = state === 'pick' ? cupSlot[c] + 1 : 0;
        drawCup(pose.x, pose.dy, lift[c], showBadge, round && c === round.ballCup);
      }
      var color = lastResult === 'win' ? '#9dffb0' : lastResult === 'lose' ? '#ffb3a8' : '#ffffff';
      text(message, W / 2, 90, message.length > 40 ? 40 : 52, color);

      if (state === 'shuffle') {
        var frac = Math.min(1, (clock - shuffleStart) / round.totalMs);
        roundRect(340, 150, 600, 16, 8);
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.fill();
        if (frac > 0.01) {
          roundRect(340, 150, 600 * frac, 16, 8);
          ctx.fillStyle = '#FF9F5A';
          ctx.fill();
        }
      }
      if (plays > 0) {
        text('Wins ' + wins + ' / ' + plays, W - 40, 40, 28, '#cfd2ff', 'bold', 'right');
      }
    }

    for (var j = 0; j < buttons.length; j++) { drawButton(buttons[j]); }
  }

  /* ------------------------------------------------------------------ */
  /* Main loop                                                           */
  /* ------------------------------------------------------------------ */

  function frame(now) {
    clock = now;
    var dt = Math.min(0.1, Math.max(0, (now - lastClock) / 1000));
    lastClock = now;

    if (state === 'shuffle') { updateShuffle(); }
    for (var c = 0; c < 3; c++) {
      lift[c] += (liftTarget[c] - lift[c]) * Math.min(1, dt * 10);
    }
    draw();
    window.requestAnimationFrame(frame);
  }

  function fit() {
    var s = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = Math.floor(W * s) + 'px';
    canvas.style.height = Math.floor(H * s) + 'px';
  }
  window.addEventListener('resize', fit);
  fit();

  // Read-only hook used by the smoke test.
  window.CupShuffleApp = {
    getState: function () {
      return { state: state, round: round, wins: wins, plays: plays, message: message, buttons: buttons, cupSlot: cupSlot };
    },
    startRound: startRound,
    choose: choose
  };

  showMenu();
  window.requestAnimationFrame(frame);
})();
