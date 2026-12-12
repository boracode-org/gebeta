// Gebeta controller: the live rules state, the animated display that follows it, input, the computer, attract mode and the test API.
import * as THREE from './vendor/three.module.min.js';
import { createScene } from './scene.js';

var R = window.GebetaRules;
var C = window.GebetaCommentary;
var A = window.GebetaAudio;
var S = window.GebetaShare;
var LESSONS = window.GebetaLessons;
var LEVELS = R.LEVELS;
var DUR = { pick: 200, relay: 380, drop: 110, gather: 600, sweep: 260, end: 500 };
var IDLE_TITLE_MS = 30000;

var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
var scene = createScene(document.getElementById('stage'));

// The live rules state. Its object identity never changes; reset() rewrites its fields.
var state = R.startState();
var touched = false;          // any input or __game call on this page load
var vsComputer = true;
var attractOn = false;
var savedLevel = null;
var levelId = LEVELS[1].id;
var seedNo = 1;
var attractSeed = 1000;
var aiRand = R.rng(1);
var commentRand = R.rng(2);
var moveCount = 0;
var aiTimer = null;
var attractTimer = null;
var titleTimer = null;
var gameLevel = levelId;      // the level the current game was started at; a challenge code uses it
var stats = { captures: 0, relays: 0, symbols: [] };
var endInfo = null;           // what the end card shares: the result, the code and the share text
var tutOn = false;
var tutLesson = 0;
var tutStage = 'ask';         // 'ask': waiting for a tap, 'busy': the tap is animating, 'done': explanation shown
var tutTimer = null;
var ATTRACT_LINE = 'The computer plays both sides. Watch the demo, or tap the board to take over.';

// The display: what is drawn. It catches up with `state` by replaying rule events.
var dBoard = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
var dStores = [0, 0];
var pitSeeds = [];
var storeSeeds = [[], []];
var carried = [];
var seedPos = [];
var queue = [];
var cur = null;
for (var p = 0; p < 12; p++) pitSeeds.push([]);
for (var i = 0; i < 36; i++) seedPos.push(new THREE.Vector3());

// DOM count labels: one per pit and per store, placed over the canvas each frame.
var labelsEl = document.getElementById('labels');
function makeLabel(cls) {
  var d = document.createElement('div');
  d.className = 'count ' + cls;
  d.textContent = '0';
  labelsEl.appendChild(d);
  return d;
}
var pitLabels = [], storeLabels = [], labelWorld = [], storeWorld = [];
for (p = 0; p < 12; p++) {
  pitLabels.push(makeLabel('pit'));
  var pp = scene.pitPos[p];
  labelWorld.push(new THREE.Vector3(pp.x, pp.y, pp.z + (p < 6 ? 0.62 : -0.62)));
}
for (var s = 0; s < 2; s++) {
  storeLabels.push(makeLabel('store'));
  var sp = scene.storePos[s];
  storeWorld.push(new THREE.Vector3(sp.x, sp.y + 0.85, sp.z));
}
var tmpP = { x: 0, y: 0 };
var tmpV = new THREE.Vector3();
var ghostSet = [false, false, false, false, false, false, false, false, false, false, false, false];

var captionEl = document.getElementById('caption');
var endEl = document.getElementById('end');
var turnEl = document.getElementById('turn');
var levelLine = document.getElementById('level-line');
var levelsEl = document.getElementById('levels');
var muteBtn = document.getElementById('mute');
var voiceBtn = document.getElementById('voice');
var lessonNextBtn = document.getElementById('lesson-next');
var codePanelEl = document.getElementById('code-panel');
var codeInEl = document.getElementById('code-in');
var codeMsgEl = document.getElementById('code-msg');
var shareTextEl = document.getElementById('share-text');
var shareMsgEl = document.getElementById('share-msg');

function announce(kind, text) {
  C.announce(kind, text);
  C.speak(text);
}

function levelName(id) {
  for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === (id || levelId)) return LEVELS[i].name;
  return LEVELS[LEVELS.length - 1].name;
}

function touchInput() {
  touched = true;
  clearTimeout(titleTimer);
  A.unlock();
}

// Seeds ---------------------------------------------------------------------

function putSeed(id, v) {
  scene.setSeed(id, v.x, v.y, v.z);
}

// Puts every seed on its resting place for `state`. Used on reset and when a fresh game starts.
function resync() {
  var id = 0;
  carried = [];
  for (var q = 0; q < 12; q++) {
    pitSeeds[q] = [];
    for (var k = 0; k < state.board[q]; k++) {
      pitSeeds[q].push(id);
      scene.slotInto(seedPos[id], q, k);
      putSeed(id, seedPos[id]);
      id++;
    }
  }
  for (var st = 0; st < 2; st++) {
    storeSeeds[st] = [];
    for (var j = 0; j < state.stores[st]; j++) {
      storeSeeds[st].push(id);
      scene.slotInto(seedPos[id], 12 + st, j);
      putSeed(id, seedPos[id]);
      id++;
    }
  }
  for (var h = id; h < 40; h++) scene.hideSeed(h);
  dBoard = state.board.slice();
  dStores = state.stores.slice();
}

function handPos(pit, i, out) {
  out.copy(scene.pitPos[pit]);
  out.y += 1.0 + 0.05 * i;
  out.x += Math.cos(i * 2.4) * 0.1;
  out.z += Math.sin(i * 2.4) * 0.1;
  return out;
}

// Rule events become animation plans. Each plan runs when it reaches the front of the queue.

function planPick(e) {
  var ids = pitSeeds[e.pit].slice();
  var dur = e.relay ? DUR.relay : DUR.pick;
  var flights = ids.map(function (id, i) {
    return { id: id, from: seedPos[id], to: handPos(e.pit, i, new THREE.Vector3()), arc: 0.35, delay: 0, span: 1, bounce: false };
  });
  return {
    dur: dur,
    flights: flights,
    onStart: function () {
      if (e.relay) A.sfx.lift();
      pitSeeds[e.pit] = [];
      carried = carried.concat(ids);
      dBoard[e.pit] = 0;
    },
    onDone: function () {}
  };
}

function planDrop(e) {
  var id = carried.pop();
  var to = scene.slotInto(new THREE.Vector3(), e.pit, pitSeeds[e.pit].length);
  return {
    dur: DUR.drop,
    flights: [{ id: id, from: seedPos[id], to: to, arc: 0.35, delay: 0, span: 1, bounce: true }],
    onStart: function () {},
    onDone: function () {
      pitSeeds[e.pit].push(id);
      dBoard[e.pit]++;
      A.sfx.seed();
    }
  };
}

// A capture or sweep: the pit's seeds lift together and fly to a store.
function planGather(e, dur, delay, big) {
  var ids = pitSeeds[e.pit].slice();
  var base = storeSeeds[e.store].length;
  var flights = ids.map(function (id, i) {
    var to = scene.slotInto(new THREE.Vector3(), 12 + e.store, base + i);
    return { id: id, from: seedPos[id], to: to, arc: 0.8, delay: delay, span: 1 - delay, bounce: false };
  });
  return {
    dur: dur,
    flights: flights,
    onStart: function () {
      pitSeeds[e.pit] = [];
      dBoard[e.pit] = 0;
    },
    onDone: function () {
      storeSeeds[e.store] = storeSeeds[e.store].concat(ids);
      dStores[e.store] += ids.length;
      if (big) {
        scene.shake(0.12);
        A.sfx.capture();
        storeLabels[e.store].classList.remove('pop');
        void storeLabels[e.store].offsetWidth;
        storeLabels[e.store].classList.add('pop');
      } else {
        A.sfx.seed();
      }
    }
  };
}

function planSay(text) {
  return {
    dur: 0,
    flights: [],
    onStart: function () { captionEl.textContent = text; },
    onDone: function () {}
  };
}

function planEnd(e) {
  return {
    dur: DUR.end,
    flights: [],
    onStart: function () {
      if (attractOn || !vsComputer) return;
      if (e.winner === 0) A.sfx.win();
      else if (e.winner === 1) A.sfx.lose();
    },
    onDone: function () {
      // The last lesson's sweep ends quietly; the lesson text explains it.
      if (tutOn) return;
      if (!attractOn) {
        showEnd();
        return;
      }
      // The demo plays on: a new game once the last one has been swept.
      clearTimeout(attractTimer);
      attractTimer = setTimeout(function () { if (attractOn) whenIdle(newAttractGame); }, 4000);
    }
  };
}

function planEvent(e) {
  if (e.t === 'say') return planSay(e.text);
  if (e.t === 'pick') return planPick(e);
  if (e.t === 'drop') return planDrop(e);
  if (e.t === 'capture') return planGather(e, DUR.gather, 0.25, e.n >= 4);
  if (e.t === 'sweep') return planGather(e, DUR.sweep, 0, false);
  if (e.t === 'end') return planEnd(e);
  return null;
}

function flightPos(f, lt, out) {
  var em = f.bounce ? Math.min(1, lt / 0.8) : lt * lt * (3 - 2 * lt);
  out.lerpVectors(f.from, f.to, em);
  out.y += f.arc * Math.sin(Math.PI * em);
  if (f.bounce && lt > 0.8) {
    var u = (lt - 0.8) / 0.2;
    out.y += 0.05 * Math.sin(u * Math.PI) * (1 - u);
  }
  return out;
}

function finishAction() {
  var a = cur;
  cur = null;
  for (var i = 0; i < a.flights.length; i++) {
    var f = a.flights[i];
    seedPos[f.id].copy(f.to);
    putSeed(f.id, f.to);
  }
  a.onDone();
}

// Runs queued actions. Long queues run faster and then snap, so the display always catches up.
function pump(now) {
  for (;;) {
    if (!cur) {
      if (!queue.length) return;
      var e = queue.shift();
      var a = planEvent(e);
      var backlog = queue.length + 1;
      var pace = backlog > 24 ? 0 : backlog > 8 ? 0.35 : backlog > 3 ? 0.6 : 1;
      if (reducedQuery.matches && pace > 0) pace *= 0.5;
      a.dur *= pace;
      a.t0 = now;
      cur = a;
      a.onStart();
    }
    var t = cur.dur > 0 ? (now - cur.t0) / cur.dur : 1;
    if (t < 1) {
      for (var k = 0; k < cur.flights.length; k++) {
        var f = cur.flights[k];
        var lt = Math.min(1, Math.max(0, (t - f.delay) / f.span));
        putSeed(f.id, flightPos(f, lt, tmpV));
      }
      return;
    }
    finishAction();
  }
}

function idle() {
  if (queue.length || cur) return false;
  for (var i = 0; i < 12; i++) if (dBoard[i] !== state.board[i]) return false;
  return dStores[0] === state.stores[0] && dStores[1] === state.stores[1];
}

// Commentary and moves -------------------------------------------------------

function queueMove(mover, pit, ev) {
  var who = mover === 0 ? 'you' : 'computer';
  var relays = 0, captured = 0;
  for (var i = 0; i < ev.length; i++) {
    if (ev[i].t === 'pick' && ev[i].relay) relays++;
    if (ev[i].t === 'capture') captured += ev[i].n;
  }
  stats.relays += relays;
  for (var r = 0; r < relays; r++) stats.symbols.push('🔁');
  if (captured) {
    stats.captures++;
    stats.symbols.push('🧺');
  }
  var info = { who: who, pit: pit, name: levelName(), relays: relays, captured: captured };
  var moveLine = C.line('move', info, commentRand);
  announce('move', moveLine);
  var relayLine = relays ? C.line('relay', info, commentRand) : null;
  if (relayLine) announce('relay', relayLine);
  var capLine = captured ? C.line('capture', info, commentRand) : null;
  if (capLine) announce('capture', capLine);
  var overLine = null;
  if (state.over) {
    var go = { mine: state.stores[0], theirs: state.stores[1], winner: state.winner, name: levelName() };
    overLine = C.line('gameover', go, commentRand);
    announce('gameover', overLine);
  }
  queue.push({ t: 'say', text: moveLine });
  var relayDone = false, capDone = false;
  for (var j = 0; j < ev.length; j++) {
    var e = ev[j];
    if (e.t === 'pick' && e.relay && relayLine && !relayDone) {
      queue.push({ t: 'say', text: relayLine });
      relayDone = true;
    }
    if (e.t === 'capture' && capLine && !capDone) {
      queue.push({ t: 'say', text: capLine });
      capDone = true;
    }
    if (e.t === 'end' && overLine) queue.push({ t: 'say', text: overLine });
    queue.push(e);
  }
}

function play(pit) {
  if (state.over) return false;
  var mover = state.current;
  var ev = R.applyMove(state, pit);
  if (!ev) return false;
  moveCount++;
  queueMove(mover, pit, ev);
  scheduleAI();
  return true;
}

function scheduleAI() {
  if (state.over || aiTimer !== null) return;
  var computerTurn = state.current === 1 && vsComputer;
  if (!computerTurn && !attractOn) return;
  aiTimer = setTimeout(aiTurn, attractOn ? 1200 : 700);
}

function aiTurn() {
  aiTimer = null;
  if (state.over) return;
  var computerTurn = state.current === 1 && vsComputer;
  if (!computerTurn && !attractOn) return;
  var pit = R.chooseMove(state, levelId, aiRand);
  if (pit >= 0) play(pit);
}

// Game setup -----------------------------------------------------------------

// Puts `board` and `stores` on the table as a fresh position, for the player to move. Clears any queued animation.
function stageBoard(board, stores) {
  queue.length = 0;
  cur = null;
  endEl.hidden = true;
  for (var i = 0; i < 12; i++) state.board[i] = board[i];
  state.stores[0] = stores[0];
  state.stores[1] = stores[1];
  state.current = 0;
  state.over = false;
  state.winner = null;
  captionEl.textContent = '';
  resync();
}

function resetGame(seed, vs) {
  seedNo = seed;
  aiRand = R.rng(seed);
  commentRand = R.rng(seed * 7919 + 13);
  var s0 = R.startState();
  stageBoard(s0.board, [0, 0]);
  vsComputer = vs !== false;
  gameLevel = levelId;
  stats = { captures: 0, relays: 0, symbols: [] };
  updateLevelUI();
}

// Builds the end card from the finished game: the result, the score, the opponent, the counts and the share text.
function showEnd() {
  var mine = state.stores[0], theirs = state.stores[1];
  var opponent = levelName(gameLevel);
  var lvIndex = 0;
  for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === gameLevel) lvIndex = i;
  var code = S.challengeCode(seedNo, gameLevel);
  var symbols = stats.symbols.join('');
  endInfo = {
    title: state.winner === 0 ? 'You win' : state.winner === 1 ? opponent + ' wins' : 'A draw',
    mine: mine,
    theirs: theirs,
    opponent: opponent,
    stats: 'Captures ' + stats.captures + ' · Relays ' + stats.relays,
    symbols: symbols,
    code: code,
    seed: seedNo,
    levelId: gameLevel
  };
  endInfo.text = S.shareText({ mine: mine, theirs: theirs, opponent: opponent, symbols: symbols, code: code });
  document.getElementById('end-title').textContent = endInfo.title;
  document.getElementById('end-score').textContent = 'You ' + mine + ' · ' + opponent + ' ' + theirs;
  document.getElementById('end-opponent').textContent =
    'Opponent: ' + opponent + ' (level ' + (lvIndex + 1) + ' of ' + LEVELS.length + ')';
  document.getElementById('end-stats').textContent = endInfo.stats;
  document.getElementById('end-symbols').textContent = symbols || '·';
  document.getElementById('end-code').textContent = 'Challenge code ' + code;
  shareTextEl.hidden = true;
  shareMsgEl.textContent = '';
  endEl.hidden = false;
}

function startAttract() {
  exitTutorial();
  attractOn = true;
  savedLevel = levelId;
  levelId = LEVELS[Math.floor(LEVELS.length / 2)].id;
  newAttractGame();
  captionEl.textContent = ATTRACT_LINE;
}

function newAttractGame() {
  attractSeed++;
  resetGame(attractSeed, true);
  updateLevelUI();
  scheduleAI();
}

// Ends attract mode without touching the board. Callers decide what the board should show next.
function leaveAttract() {
  attractOn = false;
  clearTimeout(attractTimer);
  attractTimer = null;
  if (savedLevel) levelId = savedLevel;
  savedLevel = null;
}

// Waits for the display to catch up before starting something that would wipe it.
function whenIdle(fn) {
  if (idle()) fn();
  else setTimeout(function () { whenIdle(fn); }, 300);
}

function endAttract() {
  if (!attractOn) return;
  leaveAttract();
  updateLevelUI();
  if (state.over) whenIdle(function () { resetGame(++seedNo, true); scheduleAI(); });
  else scheduleAI();
}

// HUD ------------------------------------------------------------------------

function updateLevelUI() {
  var buttons = levelsEl.querySelectorAll('button');
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].setAttribute('aria-checked', buttons[i].dataset.id === levelId ? 'true' : 'false');
  }
  var lv = null;
  for (var k = 0; k < LEVELS.length; k++) if (LEVELS[k].id === levelId) lv = LEVELS[k];
  // The tutorial and the demo each put their own line here.
  if (lv && !tutOn) levelLine.textContent = attractOn ? ATTRACT_LINE : lv.name + ': ' + lv.line;
}

function buildLevels() {
  LEVELS.forEach(function (lv) {
    var b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.id = lv.id;
    b.textContent = lv.name;
    b.addEventListener('click', function () {
      touchInput();
      if (attractOn) endAttract();
      setDifficulty(lv.id);
      A.sfx.click();
    });
    levelsEl.appendChild(b);
  });
}

function setDifficulty(id) {
  for (var i = 0; i < LEVELS.length; i++) {
    if (LEVELS[i].id === id) {
      levelId = id;
      updateLevelUI();
      return true;
    }
  }
  return false;
}

function updateMuteUI() {
  var m = A.isMuted();
  muteBtn.textContent = m ? 'Sound off' : 'Sound on';
  muteBtn.setAttribute('aria-pressed', m ? 'true' : 'false');
}

function updateTurnText() {
  if (tutOn) return;   // the lesson sets this line itself
  var text;
  if (state.over) text = 'Game over';
  else if (state.current === 0) text = 'Your turn';
  else text = levelName() + ' is sowing…';
  if (attractOn) text = 'Demo: ' + text;
  if (turnEl.textContent !== text) turnEl.textContent = text;
}

function updateLabels() {
  for (var i = 0; i < 12; i++) {
    var el = pitLabels[i];
    scene.project(labelWorld[i], tmpP);
    el.style.left = tmpP.x + 'px';
    el.style.top = tmpP.y + 'px';
    var txt = String(dBoard[i]);
    if (el.textContent !== txt) el.textContent = txt;
    var legal = !state.over && state.current === 0 && state.board[i] > 0;
    el.classList.toggle('legal', legal);
    el.classList.toggle('ghost', ghostSet[i]);
  }
  for (var s = 0; s < 2; s++) {
    var se = storeLabels[s];
    scene.project(storeWorld[s], tmpP);
    se.style.left = tmpP.x + 'px';
    se.style.top = tmpP.y + 'px';
    var st = String(dStores[s]);
    if (se.textContent !== st) se.textContent = st;
  }
}

// Pits under a pointer, by distance from each projected pit centre.
function pitAt(x, y) {
  var best = -1, bestD = Infinity;
  var spacing = Infinity;
  var first = scene.project(scene.pitPos[0], {});
  var second = scene.project(scene.pitPos[1], {});
  spacing = Math.hypot(second.x - first.x, second.y - first.y);
  var limit = Math.max(28, spacing * 0.5);
  for (var i = 0; i < 12; i++) {
    var c = scene.project(scene.pitPos[i], tmpP);
    var d = Math.hypot(c.x - x, c.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return bestD <= limit ? best : -1;
}

// Marks where the seeds from a hovered pit would land, using the real rules on a copy.
function setGhost(pit) {
  ghostSet.fill(false);
  if (pit < 0 || state.over || state.current !== 0 || state.board[pit] === 0) return;
  var ev = R.applyMove(R.clone(state), pit) || [];
  for (var i = 0; i < ev.length; i++) {
    if (ev[i].t === 'drop') ghostSet[ev[i].pit] = true;
  }
}

// Tutorial -------------------------------------------------------------------

// Each lesson is a staged position. A tap on a target pit plays the move; any other tap only shows the hint.
function startTutorial() {
  touchInput();
  leaveAttract();
  clearTimeout(aiTimer);
  aiTimer = null;
  tutOn = true;
  vsComputer = false;
  document.body.classList.add('tutorial');
  loadLesson(0);
}

function exitTutorial() {
  if (!tutOn) return;
  tutOn = false;
  clearTimeout(tutTimer);
  tutTimer = null;
  document.body.classList.remove('tutorial');
  updateLevelUI();
}

function finishTutorial() {
  exitTutorial();
  resetGame(++seedNo, true);
  scheduleAI();
}

function loadLesson(i) {
  tutLesson = i;
  tutStage = 'ask';
  clearTimeout(tutTimer);
  tutTimer = null;
  var L = LESSONS[i];
  stageBoard(L.board, L.stores);
  turnEl.textContent = 'Lesson ' + (i + 1) + ' of ' + LESSONS.length + ': ' + L.title;
  levelLine.textContent = L.intro;
  lessonNextBtn.hidden = true;
  lessonNextBtn.textContent = i === LESSONS.length - 1 ? 'Finish' : 'Next';
}

// Skip and Next both go forward. Back goes to the previous lesson, or leaves the tutorial from the first one.
function lessonForward() {
  if (tutLesson >= LESSONS.length - 1) finishTutorial();
  else loadLesson(tutLesson + 1);
}

function lessonBack() {
  if (tutLesson === 0) finishTutorial();
  else loadLesson(tutLesson - 1);
}

// Polls until the display has caught up with `state`, then calls fn. Stops if the lesson changes first.
function waitTutorialIdle(fn) {
  var lesson = tutLesson;
  clearTimeout(tutTimer);
  tutTimer = null;
  function poll() {
    tutTimer = null;
    if (!tutOn || lesson !== tutLesson) return;
    if (idle()) fn();
    else tutTimer = setTimeout(poll, 100);
  }
  poll();
}

function tutorialTap(pit) {
  if (tutStage !== 'ask') return;
  var L = LESSONS[tutLesson];
  if (L.targets.indexOf(pit) < 0) {
    captionEl.textContent = L.hint;
    return;
  }
  var n = state.board[pit];
  tutStage = 'busy';
  captionEl.textContent = '';
  if (play(pit)) A.sfx.click();
  waitTutorialIdle(function () {
    tutStage = 'done';
    levelLine.textContent = L.done(pit, n);
    lessonNextBtn.hidden = false;
  });
}

// Share -----------------------------------------------------------------------

function showShareFallback(text) {
  shareTextEl.value = text;
  shareTextEl.hidden = false;
  shareTextEl.focus();
  shareTextEl.select();
  shareMsgEl.textContent = 'The clipboard refused. The text is selected, so copy it by hand.';
}

function copyShare() {
  touchInput();
  if (!endInfo) return;
  var text = endInfo.text;
  if (!navigator.clipboard || !navigator.clipboard.writeText) {
    showShareFallback(text);
    return;
  }
  navigator.clipboard.writeText(text).then(function () {
    shareMsgEl.textContent = 'Copied. Paste it anywhere.';
  }, function () {
    showShareFallback(text);
  });
}

// Draws the card once the Ethiopic face is loaded, then downloads it as a PNG.
function saveImage() {
  touchInput();
  if (!endInfo) return;
  var info = endInfo;
  var name = 'gebeta-' + info.seed + '-' + info.levelId + '.png';
  var fontReady = document.fonts && document.fonts.load ? document.fonts.load('64px "Noto Sans Ethiopic Gebeta"') : null;
  Promise.resolve(fontReady).catch(function () {}).then(function () {
    var canvas = document.createElement('canvas');
    S.drawCard(canvas, info);
    canvas.toBlob(function (blob) {
      var a = document.createElement('a');
      a.download = name;
      a.href = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      a.remove();
      shareMsgEl.textContent = 'Saved ' + name + '.';
    }, 'image/png');
  });
}

// A challenge code starts that exact game: same seed, same level, so the computer plays the same way.
function loadChallenge(seed, id) {
  leaveAttract();
  exitTutorial();
  clearTimeout(aiTimer);
  aiTimer = null;
  clearTimeout(titleTimer);
  levelId = id;
  codePanelEl.hidden = true;
  codeInEl.value = '';
  codeMsgEl.textContent = '';
  resetGame(seed, true);
  scheduleAI();
}

function challengeFromUrl() {
  var q = new URLSearchParams(window.location.search).get('challenge');
  return q ? S.parseChallenge(q, LEVELS) : null;
}

// Input ----------------------------------------------------------------------

var stage = document.getElementById('stage');
stage.addEventListener('pointerdown', function (e) {
  if (e.button > 0) return;
  touchInput();
  if (attractOn) endAttract();
  var pit = pitAt(e.clientX, e.clientY);
  if (tutOn) {
    if (pit >= 0) tutorialTap(pit);
    return;
  }
  if (pit < 0 || state.current !== 0) return;
  if (play(pit)) A.sfx.click();
});
stage.addEventListener('pointermove', function (e) {
  touchInput();
  if (e.pointerType !== 'mouse') return;
  setGhost(pitAt(e.clientX, e.clientY));
});
stage.addEventListener('pointerleave', function () { setGhost(-1); });
['keydown', 'wheel'].forEach(function (name) {
  window.addEventListener(name, touchInput, { passive: true });
});

muteBtn.addEventListener('click', function () {
  touchInput();
  A.setMuted(!A.isMuted());
  updateMuteUI();
});
voiceBtn.addEventListener('click', function () {
  touchInput();
  C.speech.on = !C.speech.on;
  voiceBtn.textContent = C.speech.on ? 'Voice on' : 'Voice off';
  voiceBtn.setAttribute('aria-pressed', C.speech.on ? 'true' : 'false');
});
function newGameClick() {
  touchInput();
  leaveAttract();
  exitTutorial();
  resetGame(++seedNo, true);
  scheduleAI();
}
document.getElementById('new').addEventListener('click', newGameClick);
document.getElementById('again').addEventListener('click', newGameClick);

document.getElementById('learn').addEventListener('click', function () {
  A.sfx.click();
  startTutorial();
});
document.getElementById('watch').addEventListener('click', function () {
  touchInput();
  A.sfx.click();
  if (!attractOn) startAttract();
});
document.getElementById('lesson-back').addEventListener('click', function () {
  touchInput();
  A.sfx.click();
  lessonBack();
});
document.getElementById('lesson-skip').addEventListener('click', function () {
  touchInput();
  A.sfx.click();
  lessonForward();
});
lessonNextBtn.addEventListener('click', function () {
  touchInput();
  A.sfx.click();
  lessonForward();
});
document.getElementById('code-open').addEventListener('click', function () {
  touchInput();
  A.sfx.click();
  codeMsgEl.textContent = '';
  codePanelEl.hidden = false;
  codeInEl.focus();
});
document.getElementById('code-close').addEventListener('click', function () {
  codePanelEl.hidden = true;
});
document.getElementById('code-form').addEventListener('submit', function (e) {
  e.preventDefault();
  touchInput();
  var ch = S.parseChallenge(codeInEl.value, LEVELS);
  if (!ch) {
    codeMsgEl.textContent = 'That is not a challenge code. It looks like GEBETA-1234-elder.';
    return;
  }
  loadChallenge(ch.seed, ch.levelId);
});
document.getElementById('copy').addEventListener('click', copyShare);
document.getElementById('save').addEventListener('click', saveImage);

// The main loop: animate queued events, place labels and HUD text, and drive the camera.
var lastRow = -1;
function frame(now) {
  pump(now);
  updateLabels();
  updateTurnText();
  var row = state.current;
  if (row !== lastRow && !state.over) {
    lastRow = row;
    scene.focusRow(row);
  }
  requestAnimationFrame(frame);
}

// Test API ----------------------------------------------------------------------

function api(fn) {
  return function () {
    touched = true;
    clearTimeout(titleTimer);
    return fn.apply(null, arguments);
  };
}

var gameApi = {
  state: state,
  legalMoves: api(function () { return R.legalMoves(state); }),
  play: api(function (pit) { return play(pit); }),
  reset: api(function (seed, opts) {
    leaveAttract();
    exitTutorial();
    clearTimeout(aiTimer);
    aiTimer = null;
    seedNo = seed;
    resetGame(seed, opts ? opts.vsComputer : true);
    scheduleAI();
  }),
  pitScreenPos: api(function (pit) { return scene.project(scene.pitPos[pit], {}); }),
  renderedCounts: api(function () { return { board: dBoard.slice(), stores: dStores.slice() }; }),
  idle: api(function () { return idle(); }),
  difficulties: LEVELS.map(function (lv) { return { id: lv.id, name: lv.name, line: lv.line }; }),
  setDifficulty: api(function (id) { return setDifficulty(id); }),
  aiMove: api(function () {
    return R.chooseMove(state, levelId, R.rng(seedNo * 131 + moveCount));
  }),
  attract: api(function (on) {
    if (on) {
      if (!attractOn) startAttract();
    } else {
      endAttract();
    }
  })
};
Object.defineProperty(gameApi, 'state', {
  enumerable: true,
  get: function () { touched = true; return state; }
});
window.__game = gameApi;

// Setup ------------------------------------------------------------------------

function init() {
  buildLevels();
  updateLevelUI();
  updateMuteUI();
  scene.setReduced(reducedQuery.matches);
  var challenge = challengeFromUrl();
  if (challenge) loadChallenge(challenge.seed, challenge.levelId);
  else resetGame(seedNo, true);
  requestAnimationFrame(frame);
  if (challenge) return;
  // The title screen starts the demo by itself after a quiet half minute.
  titleTimer = setTimeout(function () {
    if (!touched && !attractOn) startAttract();
  }, IDLE_TITLE_MS);
}

init();
