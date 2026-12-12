// Gebeta: the controller. It owns the game state, the animation queue that follows it,
// the input, the commentary and the test API on window.__game.
import * as THREE from './vendor/three.module.min.js';
import { START_SEEDS, makeRng, legalPits, playTurn, winnerOf } from './rules.js';
import { LEVELS, chooseMove } from './ai.js';
import { createScene, pitLocal, storeLocal, pitSlot, slotLocal, SEED_R, tibebDataUrl } from './scene.js';
import * as sfx from './audio.js';
import { commentaryLine } from './commentary.js';
import { LESSONS } from './lessons.js';
import { challengeCode, parseChallenge, shareText, resultCanvas } from './share.js';

// Base durations in ms. Each action's real length is this times a factor that shrinks
// when several moves are queued, so the display always catches up.
const T = { lift: 200, beat: 220, sow: 110, pause: 150, stagger: 35, flight: 380, end: 0 };
const BACKLOG_MS = 4500;
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOTION = REDUCED ? 0.55 : 1;

const state = { board: Array(12).fill(START_SEEDS), stores: [0, 0], current: 0, over: false, winner: null };

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const scene = createScene(canvas);
const dummy = new THREE.Object3D();
const tmpCentre = new THREE.Vector3();
const tmpOut = new THREE.Vector3();
const focus = new THREE.Vector3();

// ----- seeds: one object per seed, each with a position that the frame loop computes -----
const shapeRng = makeRng(31);
const seeds = [];
for (let i = 0; i < 36; i++) {
  seeds.push({
    pos: new THREE.Vector3(),
    from: new THREE.Vector3(),
    to: new THREE.Vector3(),
    t0: -1,
    dur: 0,
    arc: 0,
    landAt: -1,
    rx: shapeRng() * Math.PI,
    ry: shapeRng() * Math.PI * 2,
    rz: shapeRng() * Math.PI,
    sx: 0.9 + shapeRng() * 0.25,
    sy: 0.7 + shapeRng() * 0.2,
    sz: 0.9 + shapeRng() * 0.25,
  });
}

// The seeds in each pit and store, in the order they rest. The labels and renderedCounts read these.
const pitList = Array.from({ length: 12 }, () => []);
const storeList = [[], []];
let hand = [];
const scheduled = [];
const queue = [];
let current = null;
let remaining = 0;
let deadline = 0;

function schedule(at, fn) {
  let i = scheduled.length;
  while (i > 0 && scheduled[i - 1].at > at) i--;
  scheduled.splice(i, 0, { at, fn });
}

// ----- labels: pit and store counts drawn on top of the scene -----
const labelLayer = $('labels');
const pitEls = [];
const storeEls = [];
function makeLabel(cls) {
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = '0';
  labelLayer.appendChild(el);
  return el;
}
for (let p = 0; p < 12; p++) pitEls.push(makeLabel('count'));
for (let s = 0; s < 2; s++) storeEls.push(makeLabel('count store'));

function setLabel(p) {
  pitEls[p].textContent = String(pitList[p].length);
}

function setStoreLabel(s) {
  const el = storeEls[s];
  el.textContent = String(storeList[s].length);
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
  $('score' + (s === 0 ? 'You' : 'Cpu')).textContent = storeScoreText(s);
}

function storeScoreText(s) {
  return `${s === 0 ? 'You' : LEVELS[levelIndex].name} ${storeList[s].length}`;
}

// ----- display actions -----
// Each action is one step of the log: lift the seeds of a pit, sow one seed, or move a
// capture or sweep into a store. Actions run in order, and their events run on the frame loop.
function actionFor(entry) {
  if (entry.t === 'lift') return { kind: 'lift', pit: entry.pit, relay: entry.relay, base: T.lift + (entry.relay ? T.beat : 0) };
  if (entry.t === 'sow') return { kind: 'sow', pit: entry.pit, base: T.sow };
  if (entry.t === 'capture') {
    return { kind: 'capture', pit: entry.pit, store: entry.store, n: entry.n, base: T.pause + T.stagger * (entry.n - 1) + T.flight };
  }
  return { kind: 'end', base: T.end };
}

function startAction(a, now) {
  const avail = Math.max(0, deadline - now);
  const f = Math.min(MOTION, avail / Math.max(1, remaining));
  current = a;
  a.end = now + a.base * f;
  if (a.kind === 'lift') {
    const list = pitList[a.pit];
    pitLocal(a.pit, tmpCentre);
    hand = list.slice();
    list.length = 0;
    setLabel(a.pit);
    hand.forEach((seed, j) => {
      seed.from.copy(seed.pos);
      slotLocal(j, 0.25, 0.45, seed.to).add(tmpCentre);
      seed.t0 = now;
      seed.dur = T.lift * f;
      seed.arc = 0.3;
      seed.landAt = -1;
    });
    if (a.relay) schedule(now, sfx.playLift);
  } else if (a.kind === 'sow') {
    const seed = hand.shift();
    if (!seed) return;
    const k = pitList[a.pit].length;
    seed.from.copy(seed.pos);
    pitLocal(a.pit, tmpCentre);
    pitSlot(k, seed.to).add(tmpCentre);
    seed.t0 = now;
    seed.dur = T.sow * f;
    seed.arc = 0.4;
    const landAt = now + seed.dur;
    schedule(landAt, () => {
      pitList[a.pit].push(seed);
      seed.landAt = landAt;
      setLabel(a.pit);
      sfx.playTick();
    });
  } else if (a.kind === 'capture') {
    const leaving = pitList[a.pit].slice();
    const pause = T.pause * f;
    schedule(now + pause, () => {
      pitList[a.pit].length = 0;
      setLabel(a.pit);
      if (a.n >= 1) sfx.playCapture();
    });
    const arriveBase = storeList[a.store].length;
    leaving.forEach((seed, i) => {
      const t0 = now + pause + T.stagger * i * f;
      seed.from.copy(seed.to);
      storeLocal(a.store, tmpCentre);
      slotLocal(arriveBase + i, 0.5, 0.02 + SEED_R * 0.75, seed.to).add(tmpCentre);
      seed.t0 = t0;
      seed.dur = T.flight * f;
      seed.arc = 0.9;
      const landAt = t0 + seed.dur;
      schedule(landAt, () => {
        storeList[a.store].push(seed);
        seed.landAt = landAt;
        setStoreLabel(a.store);
        spawnPuff(a.store, landAt);
      });
    });
    if (a.n >= 4) shakeUntil = performance.now() + 420;
  } else if (a.kind === 'end') {
    schedule(now, showEndCard);
  }
}

function advance(now) {
  for (;;) {
    while (scheduled.length && scheduled[0].at <= now) scheduled.shift().fn();
    if (current && now < current.end) return;
    if (current) {
      remaining -= current.base;
      current = null;
    }
    const next = queue.shift();
    if (!next) return;
    startAction(next, now);
  }
}

function isIdle() {
  if (current || queue.length || scheduled.length) return false;
  return sameAsState();
}

function sameAsState() {
  for (let p = 0; p < 12; p++) if (pitList[p].length !== state.board[p]) return false;
  return storeList[0].length === state.stores[0] && storeList[1].length === state.stores[1];
}

// Puffs of dust where a capture lands in a basket.
const puffs = scene.puffs;
function spawnPuff(store, at) {
  const puff = puffs.find((p) => p.t0 < 0) || puffs[0];
  storeLocal(store, puff.from);
  puff.from.y += 0.35;
  puff.t0 = at;
  puff.sprite.visible = true;
}

function updatePuffs(now) {
  for (const puff of puffs) {
    if (puff.t0 < 0) continue;
    const u = (now - puff.t0) / (puff.dur * 1000);
    if (u >= 1 || u < 0) {
      if (u >= 1) {
        puff.sprite.visible = false;
        puff.t0 = -1;
      }
      continue;
    }
    puff.sprite.position.set(puff.from.x, puff.from.y + u * 0.45, puff.from.z);
    puff.sprite.scale.setScalar(0.25 + u * 0.9);
    puff.sprite.material.opacity = 0.5 * (1 - u);
  }
}

// Where each seed is drawn this frame.
function updateSeeds(now) {
  const pos = tmpOut;
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    const flying = s.dur > 0 && now < s.t0 + s.dur;
    let spin = 0;
    if (s.dur > 0 && now < s.t0) {
      pos.copy(s.from);
    } else {
      const u = s.dur > 0 ? Math.min(1, (now - s.t0) / s.dur) : 1;
      const e = u * u * (3 - 2 * u);
      pos.lerpVectors(s.from, s.to, e);
      pos.y += Math.sin(Math.PI * u) * s.arc;
      spin = flying ? u * 3 : 0;
      if (s.landAt >= 0 && now - s.landAt < 450) {
        const dt = (now - s.landAt) / 1000;
        pos.y += Math.exp(-7 * dt) * Math.cos(22 * dt) * 0.03;
      }
    }
    dummy.position.copy(pos);
    dummy.rotation.set(s.rx, s.ry + spin, s.rz);
    dummy.scale.set(s.sx, s.sy, s.sz);
    dummy.updateMatrix();
    scene.seedMesh.setMatrixAt(i, dummy.matrix);
  }
  scene.seedMesh.instanceMatrix.needsUpdate = true;
}

// ----- the move preview: the real rules run on copies, and the net gains are drawn as ghosts -----
let previewPit = null;
function showPreview(pit) {
  if (pit === previewPit) return;
  previewPit = pit;
  const ghosts = [];
  if (pit !== null && canPlayNow(pit)) {
    const b = state.board.slice();
    const s = state.stores.slice();
    const log = [];
    playTurn(b, s, state.current, pit, log);
    const emptied = new Set(log.filter((e) => e.t === 'lift' || e.t === 'capture').map((e) => e.pit));
    for (let p = 0; p < 12; p++) {
      const base = emptied.has(p) ? 0 : pitList[p].length;
      for (let k = base; k < b[p]; k++) ghosts.push(pitLocal(p, new THREE.Vector3()).add(pitSlot(k, new THREE.Vector3())));
    }
    for (let i = 0; i < 2; i++) {
      for (let k = storeList[i].length; k < s[i]; k++) {
        ghosts.push(storeLocal(i, new THREE.Vector3()).add(slotLocal(k, 0.5, 0.02 + SEED_R * 0.75, new THREE.Vector3())));
      }
    }
  }
  const ghost = scene.ghostMesh;
  ghosts.forEach((g, i) => {
    dummy.position.copy(g);
    dummy.rotation.set(0.3 * i, 0.5 * i, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ghost.setMatrixAt(i, dummy.matrix);
  });
  ghost.count = ghosts.length;
  ghost.instanceMatrix.needsUpdate = true;
}

// ----- rings and labels -----
function canPlayNow(pit) {
  return !state.over && (!attractOn) && pit >= 0 && legalPits(state.board, state.current).includes(pit) && humanTurn();
}

function humanTurn() {
  if (tutorial) return tutorial.phase === 'play';
  return !vsComputer || state.current === 0;
}

function refreshRings() {
  const legal = state.over || attractOn || !humanTurn() ? [] : legalPits(state.board, state.current);
  for (let p = 0; p < 12; p++) scene.rings[p].visible = legal.includes(p);
}

const labelPoint = new THREE.Vector3();
function updateLabels() {
  for (let p = 0; p < 12; p++) {
    pitLocal(p, labelPoint);
    labelPoint.z += labelPoint.z > 0 ? 0.82 : -0.82;
    placeLabel(pitEls[p], labelPoint);
  }
  for (let s = 0; s < 2; s++) {
    storeLocal(s, labelPoint);
    labelPoint.z += 1.05;
    placeLabel(storeEls[s], labelPoint);
  }
}

function placeLabel(el, local) {
  const p = scene.localToScreen(local);
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  if (el.dataset.x === String(x) && el.dataset.y === String(y)) return;
  el.dataset.x = String(x);
  el.dataset.y = String(y);
  el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
}

// ----- commentary -----
const captionEl = $('caption');
let captionQueue = [];
let captionTimer = 0;
let voiceOn = localStorage.getItem('gebeta.voice') === '1';
let commentRng = makeRng(1);

function comment(kind, text) {
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
  captionQueue.push(text);
  if (captionQueue.length > 3) captionQueue = captionQueue.slice(-3);
  if (!captionTimer) nextCaption();
  speak(text);
}

function nextCaption() {
  const text = captionQueue.shift();
  if (text === undefined) {
    captionTimer = 0;
    return;
  }
  captionEl.textContent = text;
  captionTimer = setTimeout(nextCaption, 1800);
}

function speak(text) {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  const voice = speechSynthesis.getVoices().find((v) => /^en/i.test(v.lang));
  if (!voice) return;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.rate = 1.05;
  speechSynthesis.speak(u);
}

function speakerFor(mover) {
  if (attractOn || mover === 1) return { you: false, name: LEVELS[levelIndex].name };
  return { you: true, name: 'You' };
}

function commentOnMove(log, mover) {
  const who = speakerFor(mover);
  const first = log.find((e) => e.t === 'lift');
  comment('move', commentaryLine('move', who, { n: first.n }, commentRng));
  const relays = log.filter((e) => e.t === 'lift' && e.relay).length;
  if (relays > 0) comment('relay', commentaryLine('relay', who, { relays }, commentRng));
  const captured = log.filter((e) => e.t === 'capture' && !e.sweep).reduce((sum, e) => sum + e.n, 0);
  if (captured > 0) comment('capture', commentaryLine('capture', who, { captured }, commentRng));
}

function commentOnGameOver() {
  const winner = winnerOf(state.stores);
  const draw = winner === null;
  const hi = draw ? state.stores[0] : state.stores[winner];
  const lo = draw ? state.stores[0] : state.stores[1 - winner];
  const youWon = !attractOn && winner === 0;
  const name = winner === 0 && !attractOn ? 'You' : LEVELS[levelIndex].name;
  const ctx = { draw, hi, lo, winner: name, youWon };
  comment('gameover', commentaryLine('gameover', { you: youWon, name }, ctx, commentRng));
}

// ----- moves -----
function makeMove(pit) {
  const mover = state.current;
  const log = [];
  const over = playTurn(state.board, state.stores, mover, pit, log);
  moveNo++;
  state.current = 1 - mover;
  state.over = over;
  state.winner = over ? winnerOf(state.stores) : null;
  if (over) log.push({ t: 'end' });
  for (const entry of log) queue.push(actionFor(entry));
  remaining += queue.slice(-log.length).reduce((sum, a) => sum + a.base, 0);
  deadline = performance.now() + BACKLOG_MS;
  previewPit = null;
  showPreview(null);
  refreshRings();
  updateHud();

  const moves = log.filter((e) => e.t !== 'end');
  recordStats(moves, mover);
  commentOnMove(moves, mover);
  if (over) commentOnGameOver();
  scheduleComputer();
  return true;
}

// The end card's numbers: who made each capture, and how many relays were lifted.
function recordStats(log, mover) {
  stats.relays += log.filter((e) => e.t === 'lift' && e.relay).length;
  for (const e of log) if (e.t === 'capture' && !e.sweep) stats.captures.push(mover);
}

function isComputerTurn() {
  return attractOn || (vsComputer && state.current === 1);
}

let aiTimer = 0;
function scheduleComputer() {
  clearTimeout(aiTimer);
  aiTimer = 0;
  if (state.over || !isComputerTurn()) return;
  aiTimer = setTimeout(() => {
    aiTimer = 0;
    if (state.over || !isComputerTurn()) return;
    makeMove(computerChoice());
  }, attractOn ? 1400 : 900);
}

function computerChoice() {
  const rnd = makeRng(seedValue * 7919 + moveNo * 104729 + 1);
  return chooseMove(state.board, state.stores, state.current, LEVELS[levelIndex], rnd);
}

// A tap or click on a pit: the same as play(pit), and it ignores the computer's pits on its turn.
function humanTap(pit) {
  if (tutorial) return tutorialTap(pit);
  if (state.over || !humanTurn()) return false;
  if (!legalPits(state.board, state.current).includes(pit)) return false;
  sfx.playClick();
  endAttract();
  return makeMove(pit);
}

function apiPlay(pit) {
  if (state.over || !legalPits(state.board, state.current).includes(pit)) return false;
  endAttract();
  endTutorial();
  return makeMove(pit);
}

// ----- game setup -----
let seedValue = 1;
let moveNo = 0;
let vsComputer = true;
let levelIndex = 1;
let prevLevel = 1;
let attractOn = false;
let attractSeed = 100;
let used = false;
let shakeUntil = 0;
let introStart = performance.now();
let stats = { captures: [], relays: 0 };
let tutorial = null;

// Puts every seed where `state` says it is, with no animation. Seeds are dealt in order: pits first, then stores.
function placeSeeds() {
  let i = 0;
  for (let p = 0; p < 12; p++) {
    pitList[p] = [];
    for (let k = 0; k < state.board[p]; k++) {
      const s = seeds[i++];
      pitLocal(p, tmpCentre);
      pitSlot(k, s.to).add(tmpCentre);
      s.from.copy(s.to);
      s.pos.copy(s.to);
      s.t0 = -1;
      s.dur = 0;
      s.landAt = -1;
      pitList[p].push(s);
    }
  }
  for (let side = 0; side < 2; side++) {
    storeList[side] = [];
    for (let k = 0; k < state.stores[side]; k++) {
      const s = seeds[i++];
      storeLocal(side, tmpCentre);
      slotLocal(k, 0.5, 0.02 + SEED_R * 0.75, s.to).add(tmpCentre);
      s.from.copy(s.to);
      s.pos.copy(s.to);
      s.t0 = -1;
      s.dur = 0;
      s.landAt = -1;
      storeList[side].push(s);
    }
  }
}

function resetVisuals() {
  scheduled.length = 0;
  queue.length = 0;
  current = null;
  remaining = 0;
  deadline = 0;
  hand = [];
  placeSeeds();
  for (let p = 0; p < 12; p++) setLabel(p);
  setStoreLabel(0);
  setStoreLabel(1);
  previewPit = null;
  showPreview(null);
}

function startGame(seed, opts = {}) {
  seedValue = seed | 0;
  moveNo = 0;
  vsComputer = opts.vsComputer !== false;
  commentRng = makeRng(seedValue);
  state.board.fill(START_SEEDS);
  state.stores[0] = 0;
  state.stores[1] = 0;
  state.current = 0;
  state.over = false;
  state.winner = null;
  clearTimeout(endTimer);
  $('endcard').hidden = true;
  stats = { captures: [], relays: 0 };
  resetVisuals();
  refreshRings();
  updateHud();
  scheduleComputer();
}

function reset(seed, opts) {
  endAttract();
  endTutorial();
  hideTitle();
  startGame(seed === undefined ? 1 : seed, opts);
}

let endTimer = 0;
function resultTitle() {
  if (state.winner === null) return 'A draw';
  if (attractOn) return `${LEVELS[levelIndex].name} wins`;
  return state.winner === 0 ? 'You win' : `${LEVELS[levelIndex].name} wins`;
}

// What the share text and the saved image say about the game that just ended.
function resultFor() {
  return {
    title: resultTitle(),
    scores: [state.stores[0], state.stores[1]],
    opponent: LEVELS[levelIndex].name,
    level: `level ${levelIndex + 1} of ${LEVELS.length}`,
    captured: stats.captures,
    relays: stats.relays,
    code: challengeCode(seedValue, LEVELS[levelIndex].id),
  };
}

function showEndCard() {
  if (tutorial) return;
  const draw = state.winner === null;
  const r = resultFor();
  $('endTitle').textContent = r.title;
  $('endScore').textContent = `${state.stores[0]} : ${state.stores[1]}`;
  $('endMeta').textContent = `Opponent: ${r.opponent}, ${r.level}`;
  $('endStats').textContent = `Captures ${r.captured.length} · Relays ${r.relays}`;
  $('endCode').textContent = r.code;
  $('endShare').hidden = attractOn;
  $('shareFallback').hidden = true;
  $('shareStatus').textContent = '';
  $('endcard').hidden = false;
  if (!draw && !attractOn) (state.winner === 0 ? sfx.playWin : sfx.playLoss)();
  if (attractOn) endTimer = setTimeout(() => startGame(++attractSeed, { vsComputer: true }), 4500);
}

// ----- attract mode and the title screen -----
function setAttract(on) {
  if (on) {
    endTutorial();
    if (!attractOn) prevLevel = levelIndex;
    attractOn = true;
    levelIndex = 1;
    hideTitle();
    $('demo').hidden = false;
    if (state.over) startGame(++attractSeed, { vsComputer: true });
    refreshRings();
    scheduleComputer();
    updateHud();
  } else {
    endAttract();
    if (state.over) startGame(++attractSeed, { vsComputer: true });
    else scheduleComputer();
  }
}

function endAttract() {
  if (!attractOn) return;
  attractOn = false;
  clearTimeout(endTimer);
  levelIndex = prevLevel;
  $('demo').hidden = true;
  refreshRings();
  updateHud();
}

function hideTitle() {
  $('title').hidden = true;
}

// Auto attract: after 30 seconds on the title screen with no input and no API call.
setTimeout(() => {
  if (!used && !$('title').hidden) setAttract(true);
}, 30000);

// ----- tutorial: four staged positions, each solved with the player's own taps -----
// Lessons run with the computer silent. A lesson waits in 'play' for a tap, then in 'wait' while
// its animation runs, then in 'explain' once idle() would be true, and only then offers Next.
function startTutorial() {
  endAttract();
  hideTitle();
  $('demo').hidden = true;
  vsComputer = false;
  showLesson(0);
}

function showLesson(i) {
  const lesson = LESSONS[i];
  tutorial = { lesson: i, phase: 'play', log: null };
  stats = { captures: [], relays: 0 };
  state.board.splice(0, 12, ...lesson.board);
  state.stores[0] = lesson.stores[0];
  state.stores[1] = lesson.stores[1];
  state.current = 0;
  state.over = false;
  state.winner = null;
  $('endcard').hidden = true;
  resetVisuals();
  $('tutStep').textContent = `Lesson ${i + 1} of ${LESSONS.length}`;
  $('tutTitle').textContent = lesson.title;
  $('tutText').textContent = lesson.goal;
  $('tutHint').textContent = '';
  $('tutNext').hidden = true;
  $('tutNext').textContent = i === LESSONS.length - 1 ? 'Finish' : 'Next';
  $('tutorial').hidden = false;
  refreshRings();
  updateHud();
  scheduleComputer();
}

// Ends the tutorial and keeps the board as it is. Callers decide whether to start a new game.
function endTutorial() {
  if (!tutorial) return;
  tutorial = null;
  vsComputer = true;
  $('tutorial').hidden = true;
  refreshRings();
  updateHud();
  scheduleComputer();
}

function tutorialHint(text) {
  $('tutHint').textContent = text;
}

// A tap during a lesson. Only a move that solves the lesson is played. Anything else gets a hint
// and changes nothing.
function tutorialTap(pit) {
  if (tutorial.phase !== 'play') return false;
  if (!legalPits(state.board, 0).includes(pit)) {
    tutorialHint('Lift one of your own pits, 0 to 5, that has seeds in it.');
    return false;
  }
  const log = [];
  playTurn(state.board.slice(), state.stores.slice(), 0, pit, log);
  if (!LESSONS[tutorial.lesson].solves(log)) {
    tutorialHint(LESSONS[tutorial.lesson].hint);
    return false;
  }
  tutorial.phase = 'wait';
  tutorial.log = log;
  sfx.playClick();
  return makeMove(pit);
}

// Called every frame: once the board has caught up with the move, explain it and offer Next.
function tutorialTick() {
  if (!tutorial || tutorial.phase !== 'wait' || !isIdle()) return;
  tutorial.phase = 'explain';
  $('tutText').textContent = LESSONS[tutorial.lesson].explain(tutorial.log);
  $('tutHint').textContent = '';
  $('tutNext').hidden = false;
  updateHud();
}

// Skip and Next both move on. After the last lesson they start a new game.
function advanceLesson() {
  if (!tutorial) return;
  if (tutorial.lesson === LESSONS.length - 1) reset(seedValue + 1, { vsComputer: true });
  else showLesson(tutorial.lesson + 1);
}

function backLesson() {
  if (!tutorial) return;
  if (tutorial.lesson === 0) reset(seedValue + 1, { vsComputer: true });
  else showLesson(tutorial.lesson - 1);
}

// ----- HUD -----
const levelSelect = $('level');
LEVELS.forEach((lvl, i) => {
  const opt = document.createElement('option');
  opt.value = lvl.id;
  opt.textContent = lvl.name;
  levelSelect.appendChild(opt);
});

function setLevel(id) {
  const idx = LEVELS.findIndex((l) => l.id === id);
  if (idx < 0) return false;
  if (attractOn) prevLevel = idx;
  else levelIndex = idx;
  levelSelect.value = id;
  $('levelLine').textContent = `${LEVELS[idx].name}: ${LEVELS[idx].line}`;
  updateHud();
  return true;
}

function updateHud() {
  const turn = $('turn');
  if (tutorial) turn.textContent = tutorial.phase === 'play' ? 'Learning: your move' : 'Learning: watch the board';
  else if (state.over) turn.textContent = 'Game over';
  else if (attractOn) turn.textContent = 'Watching: the computer plays both sides. Tap to play.';
  else if (humanTurn()) turn.textContent = 'Your turn: sow from a pit on your row';
  else turn.textContent = `${LEVELS[levelIndex].name} is sowing…`;
  $('scoreYou').textContent = storeScoreText(0);
  $('scoreCpu').textContent = attractOn ? `${LEVELS[levelIndex].name} ${storeList[1].length}` : storeScoreText(1);
  $('levelPill').textContent = `Level: ${LEVELS[levelIndex].name}`;
}

// ----- input -----
function nearestPit(x, y) {
  let best = -1;
  let bestD = Infinity;
  for (let p = 0; p < 12; p++) {
    const c = scene.localToScreen(pitLocal(p, labelPoint));
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  const a = scene.localToScreen(pitLocal(0, tmpCentre));
  const b = scene.localToScreen(pitLocal(1, tmpOut));
  const spacing = Math.hypot(a.x - b.x, a.y - b.y);
  return bestD <= Math.max(22, spacing * 0.5) ? best : null;
}

function markUsed() {
  used = true;
  sfx.unlockAudio();
  if (attractOn) endAttract();
  hideTitle();
}

canvas.addEventListener('pointerdown', (e) => {
  markUsed();
  const pit = nearestPit(e.clientX, e.clientY);
  if (pit !== null) humanTap(pit);
  showPreview(null);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  used = true;
  const pit = nearestPit(e.clientX, e.clientY);
  showPreview(pit !== null && canPlayNow(pit) ? pit : null);
});
canvas.addEventListener('pointerleave', () => showPreview(null));
canvas.addEventListener('click', (e) => {
  // A synthetic click (detail 0) from script does what a tap does. Real taps were handled above.
  if (e.detail !== 0) return;
  markUsed();
  const pit = nearestPit(e.clientX, e.clientY);
  if (pit !== null) humanTap(pit);
});
window.addEventListener('keydown', (e) => {
  // Typing a challenge code must not hide the title card it is typed into.
  if (e.target.matches('input, textarea')) {
    used = true;
    return;
  }
  markUsed();
});

levelSelect.addEventListener('change', () => {
  sfx.unlockAudio();
  setLevel(levelSelect.value);
});
$('new').addEventListener('click', () => {
  markUsed();
  sfx.playClick();
  reset(seedValue + 1, { vsComputer: true });
});
$('again').addEventListener('click', () => {
  markUsed();
  sfx.playClick();
  reset(seedValue + 1, { vsComputer: true });
});

$('learn').addEventListener('click', () => {
  markUsed();
  sfx.playClick();
  startTutorial();
});
$('watch').addEventListener('click', () => {
  markUsed();
  sfx.playClick();
  setAttract(true);
});
$('tutNext').addEventListener('click', () => {
  sfx.playClick();
  advanceLesson();
});
$('tutSkip').addEventListener('click', () => {
  sfx.playClick();
  advanceLesson();
});
$('tutBack').addEventListener('click', () => {
  sfx.playClick();
  backLesson();
});

// A challenge code starts the exact game it names: same seed, same opponent level.
function playChallenge(text) {
  const c = parseChallenge(text);
  if (!c) return false;
  used = true;
  reset(c.seed, { vsComputer: true });
  setLevel(c.levelId);
  return true;
}
$('codeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!playChallenge($('codeInput').value)) {
    $('codeStatus').textContent = 'That is not a challenge code. It looks like GEBETA-123-neighbour.';
    return;
  }
  $('codeInput').value = '';
  $('codeStatus').textContent = '';
});

$('copy').addEventListener('click', async () => {
  sfx.playClick();
  const text = shareText(resultFor());
  const status = $('shareStatus');
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Copied. Paste it anywhere.';
  } catch {
    // The clipboard was refused: offer the text as selectable text instead.
    const box = $('shareFallback');
    box.value = text;
    box.hidden = false;
    box.focus();
    box.select();
    status.textContent = 'The clipboard refused. The text is selected: copy it by hand.';
  }
});
$('saveImg').addEventListener('click', async () => {
  sfx.playClick();
  const canvas = await resultCanvas(resultFor(), tibebDataUrl());
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `gebeta-${seedValue}-${LEVELS[levelIndex].id}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
});

function refreshToggles() {
  $('sound').textContent = `Sound: ${sfx.isMuted() ? 'off' : 'on'}`;
  $('voice').textContent = `Voice: ${voiceOn ? 'on' : 'off'}`;
}
$('sound').addEventListener('click', () => {
  markUsed();
  sfx.setMuted(!sfx.isMuted());
  refreshToggles();
});
$('voice').addEventListener('click', () => {
  markUsed();
  voiceOn = !voiceOn;
  localStorage.setItem('gebeta.voice', voiceOn ? '1' : '0');
  refreshToggles();
});
if ('speechSynthesis' in window) $('voice').hidden = false;
refreshToggles();

// ----- the frame loop -----
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  scene.layout(w, h, w / h < 0.9);
}
window.addEventListener('resize', resize);
resize();

function frame(ts) {
  const now = performance.now();
  advance(now);
  tutorialTick();
  updateSeeds(now);
  updatePuffs(now);
  const introLeft = REDUCED ? 0 : Math.max(0, 1 - (now - introStart) / 3200);
  const eased = introLeft * introLeft * (3 - 2 * introLeft);
  const pushZ = REDUCED || attractOn ? 0 : state.current === 0 ? 0.3 : -0.3;
  focus.set(0, 0, pushZ);
  const shake = REDUCED ? 0 : Math.max(0, (shakeUntil - now) / 420) * 0.05;
  scene.render(ts / 1000, focus, shake, eased);
  updateLabels();
  scene.ringMat.opacity = 0.6 + 0.3 * Math.sin(ts / 300);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Tibeb band: the one woven pattern, used as the CSS background of the header rule.
document.documentElement.style.setProperty('--tibeb', `url(${tibebDataUrl()})`);

// ----- the test API -----
function touch() {
  used = true;
}

const api = {
  state,
  legalMoves() {
    touch();
    return state.over ? [] : legalPits(state.board, state.current);
  },
  play(pit) {
    touch();
    return apiPlay(pit);
  },
  reset(seed, opts) {
    touch();
    reset(seed, opts);
  },
  pitScreenPos(pit) {
    touch();
    const p = scene.localToScreen(pitLocal(pit, labelPoint));
    return { x: p.x, y: p.y };
  },
  renderedCounts() {
    touch();
    return {
      board: pitEls.map((el) => parseInt(el.textContent, 10)),
      stores: storeEls.map((el) => parseInt(el.textContent, 10)),
    };
  },
  idle() {
    touch();
    return isIdle();
  },
  difficulties: LEVELS.map(({ id, name, line }) => ({ id, name, line })),
  setDifficulty(id) {
    touch();
    return setLevel(id);
  },
  aiMove() {
    touch();
    if (state.over) return null;
    return computerChoice();
  },
  attract(on) {
    touch();
    setAttract(!!on);
  },
};
window.__game = api;

setLevel(LEVELS[levelIndex].id);
startGame(1, { vsComputer: true });
$('demo').hidden = true;
// index.html?challenge=GEBETA-<seed>-<levelId> opens that game straight away.
const fromUrl = new URLSearchParams(location.search).get('challenge');
if (fromUrl) playChallenge(fromUrl);
