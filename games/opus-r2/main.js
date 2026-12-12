// Gebeta: game controller, display animation, camera, input, HUD and the test hooks.
import * as THREE from './vendor/three.module.min.js';
import * as R from './rules.js';
import { DIFFICULTIES, chooseMove, mulberry32, hash3 } from './ai.js';
import { L, pitCenter, storeCenter, slotPatterns, handOffsets } from './layout.js';
import { buildScene } from './scene.js';
import { Sfx } from './audio.js';
import { linesForMove } from './commentary.js';
import { tibebDataURL } from './textures.js';
import { fitFor } from './camerafit.js';
import { LESSONS, DONE_TEXT } from './tutorial.js';
import { makeCode, parseCode, challengeFromURL, shareText, emojiLine, drawCard, downloadCanvas } from './share.js';

const $ = id => document.getElementById(id);
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const nowMs = () => performance.now();

// =====================================================================================
// Game state and controller
// =====================================================================================
const state = R.createState();
let gameSeed = 1;
let ply = 0;
let version = 0;
let vsComputer = true;
let mode = 'title'; // 'title' | 'play' | 'attract' | 'tutorial'
let levelId = 'neighbour';
let commRng = mulberry32(1);
let aiTimer = 0;
let attractTimer = 0;
let touched = false;
let attractGames = 0;
const sfx = new Sfx();
// Per-game tallies for the end card and the share text.
const stats = { caps: [0, 0], capSeeds: [0, 0], relays: [0, 0], capSeq: [] };
let lastSummary = null;
const randomSeed = () => 100000 + Math.floor(Math.random() * 900000);

const LEVEL = id => DIFFICULTIES.find(d => d.id === id);

function sideInfo(p) {
  if (mode === 'tutorial') return p === 0 ? { name: 'you', you: true, cpu: false } : { name: 'the far side', you: false, cpu: false };
  if (mode === 'attract') return { name: p === 0 ? 'the near side' : 'the far side', you: false, cpu: false };
  if (!vsComputer) return { name: p === 0 ? 'the near player' : 'the far player', you: false, cpu: false };
  if (p === 0) return { name: 'you', you: true, cpu: false };
  return { name: LEVEL(levelId).short, you: false, cpu: true };
}

function sideLabel(p) {
  if (mode === 'tutorial') return p === 0 ? 'You' : 'Far side';
  if (mode === 'attract') return p === 0 ? 'Near side' : 'Far side';
  if (!vsComputer) return p === 0 ? 'Near player' : 'Far player';
  return p === 0 ? 'You' : LEVEL(levelId).name;
}

function aiLevelNow() {
  return mode === 'attract' ? DIFFICULTIES[1].id : levelId;
}

function aiPick() {
  if (state.over) return -1;
  const lvl = aiLevelNow();
  const rng = mulberry32(hash3(gameSeed, ply, DIFFICULTIES.findIndex(d => d.id === lvl) + 1));
  return chooseMove(state, lvl, rng);
}

function playMove(pit) {
  if (!R.isLegal(state, pit)) return false;
  if (mode === 'title') leaveTitle();
  const mover = state.current;
  const trace = [];
  const sum = R.applyMove(state, pit, trace);
  lastSummary = { sum, trace };
  stats.relays[mover] += sum.relays;
  if (sum.captured > 0) {
    stats.caps[mover]++;
    stats.capSeeds[mover] += sum.captured;
    stats.capSeq.push(mover);
  }
  ply++;
  version++;
  const lines = linesForMove(sum, sideInfo(mover), [sideInfo(0), sideInfo(1)], state, commRng);
  const items = lines.map(makeComment);
  compileMove(trace, items);
  scheduleComputer();
  return true;
}

// `stage` ({board, stores}) sets up a tutorial position instead of the start position.
function startGame(seed, stage) {
  gameSeed = Number.isFinite(seed) ? Math.floor(seed) : randomSeed();
  R.resetState(state);
  if (stage) {
    for (let i = 0; i < 12; i++) state.board[i] = stage.board[i];
    state.stores[0] = stage.stores[0];
    state.stores[1] = stage.stores[1];
  }
  stats.caps[0] = stats.caps[1] = 0;
  stats.capSeeds[0] = stats.capSeeds[1] = 0;
  stats.relays[0] = stats.relays[1] = 0;
  stats.capSeq.length = 0;
  lastSummary = null;
  ply = 0;
  version++;
  commRng = mulberry32(hash3(gameSeed, 7919, 3));
  clearTimeout(aiTimer);
  aiTimer = 0;
  cancelComments();
  clearPreview();
  snapDisplay();
  hideEndCard();
  updateHUD();
}

function closeOverlays() {
  $('rules').hidden = true;
  $('levelMenu').hidden = true;
  $('codeBox').hidden = true;
  hideEndCard();
}

function leaveTitle() {
  if (mode === 'title') mode = 'play';
  document.body.classList.remove('title-mode');
  updateHUD();
  fitCamera();
}

// Public reset: ends attract, tutorial and title; plain game.
function newGame(seed, opts) {
  clearTimeout(attractTimer);
  endTutorial();
  mode = 'play';
  document.body.classList.remove('title-mode');
  $('demoBadge').hidden = true;
  closeOverlays();
  vsComputer = !(opts && opts.vsComputer === false);
  startGame(seed);
  fitCamera();
  viewSnap = true;
  scheduleComputer();
}

function startAttract() {
  endTutorial();
  closeOverlays();
  document.body.classList.remove('title-mode');
  mode = 'attract';
  vsComputer = false;
  $('demoBadge').hidden = false;
  attractGames++;
  startGame(Math.floor(Math.random() * 2147483647));
  fitCamera();
  scheduleComputer();
}

function stopAttract() {
  if (mode !== 'attract') {
    if (mode === 'title') leaveTitle();
    return;
  }
  $('demoBadge').hidden = true;
  mode = 'play';
  vsComputer = true;
  clearTimeout(attractTimer);
  startGame(undefined);
  scheduleComputer();
}

// The computer moves after the display has mostly caught up, but always within ~2.5 s.
function scheduleComputer() {
  clearTimeout(aiTimer);
  aiTimer = 0;
  clearTimeout(attractTimer);
  if (state.over) {
    if (mode === 'attract') {
      const wait = clamp(remainingRealMs() + 900, 900, 2000);
      attractTimer = setTimeout(() => {
        if (mode !== 'attract') return;
        if (pendingComments.length) fireComment(pendingComments[pendingComments.length - 1]);
        attractGames++;
        startGame(Math.floor(Math.random() * 2147483647));
        scheduleComputer();
      }, wait);
    }
    return;
  }
  const cpu = mode === 'attract' || (vsComputer && state.current === 1);
  if (!cpu) return;
  const v = version;
  const delay = mode === 'attract'
    ? clamp(remainingRealMs() + 450, 650, 2400)
    : clamp(remainingRealMs() + 550, 800, 2300);
  aiTimer = setTimeout(() => {
    aiTimer = 0;
    if (v !== version || state.over) return;
    if (!(mode === 'attract' || (vsComputer && state.current === 1))) return;
    const pit = aiPick();
    if (pit >= 0) playMove(pit);
  }, delay);
}

// =====================================================================================
// Tutorial: staged lessons solved by the player's own taps
// =====================================================================================
// phase: 'wait' for the right tap, 'anim' until idle(), 'done' explained, 'finished' after the last lesson.
const tut = { on: false, idx: 0, phase: 'wait', markPit: -1 };

function startTutorial() {
  clearTimeout(attractTimer);
  closeOverlays();
  $('demoBadge').hidden = true;
  document.body.classList.remove('title-mode');
  document.body.classList.add('tut-mode');
  mode = 'tutorial';
  vsComputer = false;
  tut.on = true;
  $('tutorial').hidden = false;
  loadLesson(0);
}

function endTutorial() {
  if (!tut.on) return;
  tut.on = false;
  tut.markPit = -1;
  document.body.classList.remove('tut-mode');
  $('tutorial').hidden = true;
  $('tutMark').hidden = true;
  if (mode === 'tutorial') mode = 'play';
  fitCamera();
}

// Leave the tutorial for the title screen, with a fresh board.
function exitTutorial() {
  endTutorial();
  mode = 'title';
  vsComputer = true;
  document.body.classList.add('title-mode');
  startGame(undefined);
  $('capNow').textContent = 'Welcome to the board. You sow first.';
  $('capPrev').textContent = '';
  fitCamera();
}

function loadLesson(i) {
  tut.idx = i;
  clearTimeout(aiTimer);
  const L = LESSONS[i];
  startGame(9100 + i, L || { board: new Array(12).fill(3), stores: [0, 0] });
  if (!L) {
    tut.phase = 'finished';
    setMark(-1, '');
    renderTutorial('You are ready', DONE_TEXT);
    return;
  }
  tut.phase = 'wait';
  tut.markPit = L.target;
  setMark(L.target, L.mark);
  renderTutorial(L.title, L.intro);
}

function renderTutorial(title, text, hint = '') {
  const last = tut.idx >= LESSONS.length;
  $('tutStep').textContent = last ? 'Done' : `Lesson ${tut.idx + 1} of ${LESSONS.length}`;
  $('tutTitle').textContent = title;
  $('tutText').textContent = text;
  $('tutHint').textContent = hint;
  $('tutSkip').hidden = last;
  const next = $('tutNext');
  next.hidden = !(tut.phase === 'done' || last);
  next.textContent = last ? 'Play a game' : tut.idx === LESSONS.length - 1 ? 'Finish' : 'Next lesson';
  updateHUD();
  fitCamera();
}

function setMark(pit, text) {
  tut.markPit = pit;
  $('tutMark').firstElementChild.textContent = text;
  $('tutMark').hidden = pit < 0;
  markLast.x = -1;
}

function tutHint(text) {
  const h = $('tutHint');
  h.textContent = text;
  h.classList.remove('flash');
  void h.offsetWidth;
  h.classList.add('flash');
}

// A tap (or play()) during the tutorial. Only the lesson's pit is accepted; anything else changes nothing.
function tutorialTap(pit) {
  const L = LESSONS[tut.idx];
  if (tut.phase === 'anim') { tutHint('Watch the seeds land first.'); return false; }
  if (tut.phase !== 'wait' || !L) {
    tutHint(tut.phase === 'finished' ? 'Press "Play a game" to start a real game.' : 'Press Next to carry on.');
    return false;
  }
  if (pit !== L.target) {
    tutHint(L.hint);
    ringFlash[L.target] = animClock;
    sfx.click();
    return false;
  }
  if (!playMove(pit)) return false;
  tut.phase = 'anim';
  $('tutMark').hidden = true;
  $('tutHint').textContent = '';
  return true;
}

// Called every frame: once the move has fully played out, explain it on the board.
function tutorialTick() {
  if (!tut.on || tut.phase !== 'anim' || !isIdle()) return;
  const L = LESSONS[tut.idx];
  const ex = L.explain(lastSummary.sum, lastSummary.trace, state);
  tut.phase = 'done';
  setMark(ex.pit, ex.mark);
  if (ex.pit >= 0) ringFlash[ex.pit] = animClock;
  renderTutorial(L.title, ex.text);
}

function tutorialBack() {
  if (tut.idx === 0) exitTutorial();
  else loadLesson(tut.idx - 1);
}

function tutorialNext() {
  if (tut.idx >= LESSONS.length) newGame(undefined, { vsComputer: true });
  else loadLesson(tut.idx + 1);
}

// =====================================================================================
// Commentary
// =====================================================================================
const pendingComments = [];

function makeComment(line) {
  const c = { kind: line.kind, text: line.text, fired: false, timer: 0 };
  c.timer = setTimeout(() => fireComment(c), 2200);
  pendingComments.push(c);
  return c;
}

function fireComment(c) {
  if (c.fired) return;
  while (pendingComments.length) {
    const x = pendingComments.shift();
    x.fired = true;
    clearTimeout(x.timer);
    emitComment(x);
    if (x === c) break;
  }
}

function cancelComments() {
  for (const c of pendingComments) { c.fired = true; clearTimeout(c.timer); }
  pendingComments.length = 0;
}

function emitComment(c) {
  const now = $('capNow'), prev = $('capPrev');
  prev.textContent = now.textContent;
  now.textContent = c.text;
  speak(c.text);
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind: c.kind, text: c.text } }));
}

// Optional spoken commentary.
let voiceOn = false;
function englishVoice() {
  const ss = window.speechSynthesis;
  if (!ss || typeof ss.getVoices !== 'function') return null;
  const vs = ss.getVoices() || [];
  return vs.find(v => /^en[-_]?(GB|US|AU|IE|ZA|IN|NZ|CA)?/i.test(v.lang || '')) || null;
}
function speak(text) {
  if (!voiceOn) return;
  try {
    const v = englishVoice();
    if (!v || typeof SpeechSynthesisUtterance === 'undefined') return;
    const ss = window.speechSynthesis;
    ss.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v;
    u.lang = v.lang;
    u.rate = 1.05;
    ss.speak(u);
  } catch (e) { /* no speech on this device */ }
}

// =====================================================================================
// Display model: 36 pebbles with fixed identities, a hand, flights and a timeline
// =====================================================================================
const SPEED_BASE = reducedMotion ? 1.7 : 1;
const D = {
  LIFT: 260, GAP: 50, SOW: 115, FLY: 250, BEAT: 210, CAP_PAUSE: 150, CAP_LIFT: 230, CAP_FLY: 480,
  CAP_STAGGER: 14, AFTER_CAP: 260, TURN_GAP: 320, SWEEP_FLY: 520, SWEEP_STEP: 130, BOUNCE: 280,
};
const HAND_Y = L.TOP + 0.72;
const REST = 0, HAND = 1, FLY = 2;
const LAND_NONE = 0, LAND_PIT = 1, LAND_STORE = 2, LAND_HAND = 3;

const SLOTS = slotPatterns();
const HAND_OFF = handOffsets(40).map(o => new THREE.Vector3(o.x, o.y, o.z));
const visRng = mulberry32(99);
const pitSlots = [];
for (let i = 0; i < 12; i++) {
  const c = pitCenter(i), a = visRng() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
  pitSlots.push(SLOTS.pit.map(s => new THREE.Vector3(c.x + s.x * ca - s.z * sa, L.TOP + s.y, c.z + s.x * sa + s.z * ca)));
}
const storeSlots = [];
for (let p = 0; p < 2; p++) {
  const c = storeCenter(p), a = visRng() * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
  storeSlots.push(SLOTS.store.map(s => new THREE.Vector3(c.x + s.x * ca - s.z * sa, s.y, c.z + s.x * sa + s.z * ca)));
}
const slotFor = (list, k) => list[Math.min(k, list.length - 1)];

const seeds = [];
for (let i = 0; i < 36; i++) {
  seeds.push({
    id: i, mode: REST, pos: new THREE.Vector3(), slot: null, from: new THREE.Vector3(), to: new THREE.Vector3(),
    t0: 0, dur: 1, h: 0, landKind: LAND_NONE, landIdx: 0, handK: 0, bounceT0: -1e9, look: null,
  });
}
const pitSeeds = Array.from({ length: 12 }, () => []);
const storeSeeds = [[], []];
const hand = [];
const flying = [];
const shown = { board: new Array(12).fill(3), stores: [0, 0] };
let dispCurrent = 0;
let dispOver = false;

let actions = [];
let actIdx = 0;
let animClock = 0;
let timelineEnd = 0;
let movesPending = 0;
let lastBounceEnd = 0;
let speedNow = 1;
let catchDeadline = 0; // wall-clock time by which every queued move must have played out

const handPos = new THREE.Vector3(0, HAND_Y, 0);
const handFrom = new THREE.Vector3(0, HAND_Y, 0);
const handTo = new THREE.Vector3(0, HAND_Y, 0);
let handT0 = 0, handDur = 1;

function abovePit(pit, out) {
  const c = pitCenter(pit);
  return out.set(c.x, HAND_Y, c.z);
}

function compileMove(trace, items) {
  const byKind = k => items.find(c => c.kind === k);
  const cMove = byKind('move'), cRelay = byKind('relay'), cCap = byKind('capture'), cOver = byKind('gameover');
  let t = Math.max(animClock, timelineEnd);
  let lastLand = t;
  let relayDone = false;
  const A = (at, type, a = 0, b = 0, c = null) => actions.push({ at, type, a, b, c });
  for (const e of trace) {
    switch (e.t) {
      case 'take':
        if (cMove) A(t, 'comment', 0, 0, cMove);
        A(t, 'take', e.pit);
        t += D.LIFT + D.GAP;
        break;
      case 'sow':
        A(t, 'sow', e.pit);
        lastLand = t + D.FLY;
        t += D.SOW;
        break;
      case 'relay':
        t = Math.max(t, lastLand) + D.BEAT;
        if (!relayDone && cRelay) A(t, 'comment', 0, 0, cRelay);
        relayDone = true;
        A(t, 'relay', e.pit);
        t += D.LIFT + D.GAP;
        break;
      case 'capture':
        t = Math.max(t, lastLand);
        A(t, 'pulse', e.pit);
        t += D.CAP_PAUSE;
        if (e.n > 0) {
          if (cCap) A(t, 'comment', 0, 0, cCap);
          A(t, 'capLift', e.pit);
          t += D.CAP_LIFT;
          A(t, 'capFly', e.player);
          lastLand = t + D.CAP_FLY + D.CAP_STAGGER * e.n;
          t = lastLand;
          A(t, 'capFx', e.player, e.n);
          t += D.AFTER_CAP;
        }
        break;
      case 'stop':
        t = Math.max(t, lastLand) + 80;
        break;
      case 'putback':
        t = Math.max(t, lastLand);
        A(t, 'putback', e.pit);
        lastLand = t + D.FLY;
        t = lastLand;
        break;
      case 'turnEnd':
        t = Math.max(t, lastLand);
        A(t, 'turn', e.next);
        t += D.TURN_GAP;
        break;
      case 'sweep':
        t += 200;
        for (const s of e.pits) {
          A(t, 'sweepPit', s.pit, e.player);
          lastLand = t + D.SWEEP_FLY;
          t += D.SWEEP_STEP;
        }
        t = Math.max(t, lastLand) + 250;
        break;
      case 'over':
        if (cOver) A(t, 'comment', 0, 0, cOver);
        A(t, 'over', e.winner === null ? -1 : e.winner);
        t += 200;
        break;
    }
  }
  A(t, 'end');
  timelineEnd = t;
  movesPending++;
  catchDeadline = nowMs() + 4500;
}

function computeSpeed() {
  const remaining = Math.max(0, timelineEnd - animClock);
  let sp = SPEED_BASE;
  if (movesPending > 2) sp *= 2.6;
  else if (movesPending > 1) sp *= 1.7;
  // Finish the whole backlog by the deadline, however much is queued.
  return Math.max(sp, remaining / Math.max(16, catchDeadline - nowMs()));
}

function remainingRealMs() {
  return Math.max(0, timelineEnd - animClock) / computeSpeed();
}

function setShownPit(i, n) {
  shown.board[i] = n;
  labelNums[i].textContent = String(n);
}
function setShownStore(p, n) {
  shown.stores[p] = n;
  labelNums[12 + p].textContent = String(n);
  chipNums[p].textContent = String(n);
}

function launch(s, t0, dur, to, h, kind, idx) {
  if (s.mode !== FLY) flying.push(s);
  s.from.copy(s.pos);
  if (to) s.to.copy(to);
  s.t0 = t0;
  s.dur = dur;
  s.h = h;
  s.mode = FLY;
  s.landKind = kind;
  s.landIdx = idx;
}

function landNow(s) {
  const i = flying.indexOf(s);
  if (i >= 0) { flying[i] = flying[flying.length - 1]; flying.pop(); }
  land(s);
}

function land(s) {
  const tEnd = s.t0 + s.dur;
  if (s.landKind === LAND_HAND) {
    s.mode = HAND;
  } else {
    s.mode = REST;
    s.bounceT0 = tEnd;
    lastBounceEnd = Math.max(lastBounceEnd, tEnd + D.BOUNCE);
    if (s.landKind === LAND_PIT) {
      setShownPit(s.landIdx, shown.board[s.landIdx] + 1);
      if (speedNow < 6) sfx.tick(0.8 + Math.min(0.4, shown.board[s.landIdx] * 0.03));
    } else if (s.landKind === LAND_STORE) {
      setShownStore(s.landIdx, shown.stores[s.landIdx] + 1);
    }
  }
  s.landKind = LAND_NONE;
}

function liftToHand(pit, t) {
  const list = pitSeeds[pit];
  for (const id of list) if (seeds[id].mode === FLY) landNow(seeds[id]);
  abovePit(pit, handFrom);
  handTo.copy(handFrom);
  handPos.copy(handFrom);
  handT0 = t; handDur = 1;
  for (const id of list) {
    const s = seeds[id];
    s.handK = hand.length;
    hand.push(id);
    s.slot = null;
    launch(s, t, D.LIFT, null, 0.1, LAND_HAND, 0);
  }
  list.length = 0;
  setShownPit(pit, 0);
}

function exec(a) {
  switch (a.type) {
    case 'comment':
      fireComment(a.c);
      break;
    case 'take':
    case 'relay':
      liftToHand(a.a, a.at);
      if (speedNow < 6) sfx.lift();
      break;
    case 'sow': {
      if (!hand.length) break;
      const s = seeds[hand.pop()];
      const list = pitSeeds[a.a];
      const slot = slotFor(pitSlots[a.a], list.length);
      list.push(s.id);
      s.slot = slot;
      launch(s, a.at, D.FLY, slot, 0.3, LAND_PIT, a.a);
      handFrom.copy(handPos);
      abovePit(a.a, handTo);
      handT0 = a.at; handDur = D.SOW;
      break;
    }
    case 'pulse':
      ringFlash[a.a] = animClock;
      break;
    case 'capLift':
      liftToHand(a.a, a.at);
      break;
    case 'capFly': {
      const p = a.a;
      for (let k = 0; k < hand.length; k++) {
        const s = seeds[hand[k]];
        const slot = slotFor(storeSlots[p], storeSeeds[p].length);
        storeSeeds[p].push(s.id);
        s.slot = slot;
        launch(s, a.at + k * D.CAP_STAGGER, D.CAP_FLY, slot, 0.9, LAND_STORE, p);
      }
      hand.length = 0;
      break;
    }
    case 'capFx':
      captureEffect(a.a, a.b);
      break;
    case 'putback': {
      while (hand.length) {
        const s = seeds[hand.pop()];
        const list = pitSeeds[a.a];
        const slot = slotFor(pitSlots[a.a], list.length);
        list.push(s.id);
        s.slot = slot;
        launch(s, a.at, D.FLY, slot, 0.3, LAND_PIT, a.a);
      }
      break;
    }
    case 'turn':
      dispCurrent = a.a;
      updateHUD();
      break;
    case 'sweepPit': {
      const pit = a.a, p = a.b;
      const list = pitSeeds[pit];
      for (let k = 0; k < list.length; k++) {
        const s = seeds[list[k]];
        if (s.mode === FLY) landNow(s);
      }
      for (let k = 0; k < list.length; k++) {
        const s = seeds[list[k]];
        const slot = slotFor(storeSlots[p], storeSeeds[p].length);
        storeSeeds[p].push(s.id);
        s.slot = slot;
        launch(s, a.at + k * 18, D.SWEEP_FLY, slot, 0.7, LAND_STORE, p);
      }
      list.length = 0;
      setShownPit(pit, 0);
      if (speedNow < 6) sfx.lift();
      break;
    }
    case 'over':
      dispOver = true;
      gameOverShown(a.a);
      break;
    case 'end':
      movesPending = Math.max(0, movesPending - 1);
      updateHUD();
      break;
  }
}

// Advance the display by `dtReal` milliseconds of wall time.
function advance(dtReal) {
  speedNow = computeSpeed();
  animClock += dtReal * speedNow;
  for (let guard = 0; guard < 100000; guard++) {
    const nextAct = actIdx < actions.length ? actions[actIdx].at : Infinity;
    let fl = -1, flT = Infinity;
    for (let k = 0; k < flying.length; k++) {
      const e = flying[k].t0 + flying[k].dur;
      if (e < flT) { flT = e; fl = k; }
    }
    if (Math.min(nextAct, flT) > animClock) break;
    if (flT <= nextAct) {
      const s = flying[fl];
      flying[fl] = flying[flying.length - 1];
      flying.pop();
      land(s);
    } else {
      exec(actions[actIdx++]);
    }
  }
  if (actIdx >= actions.length && actions.length) {
    actions.length = 0;
    actIdx = 0;
    movesPending = 0;
  }
  // Safety net: once everything has played out, the display must equal the state.
  if (actIdx >= actions.length && flying.length === 0 && !countsMatch()) snapDisplay();
}

function countsMatch() {
  for (let i = 0; i < 12; i++) if (shown.board[i] !== state.board[i]) return false;
  return shown.stores[0] === state.stores[0] && shown.stores[1] === state.stores[1] && hand.length === 0;
}

function isIdle() {
  return actIdx >= actions.length && flying.length === 0 && hand.length === 0 &&
    animClock >= lastBounceEnd && countsMatch();
}

function snapDisplay() {
  actions.length = 0;
  actIdx = 0;
  movesPending = 0;
  timelineEnd = animClock;
  flying.length = 0;
  hand.length = 0;
  lastBounceEnd = 0;
  for (const l of pitSeeds) l.length = 0;
  storeSeeds[0].length = 0;
  storeSeeds[1].length = 0;
  let id = 0;
  const place = (list, slots, n) => {
    for (let k = 0; k < n && id < 36; k++, id++) {
      const s = seeds[id];
      list.push(id);
      s.mode = REST;
      s.slot = slotFor(slots, k);
      s.pos.copy(s.slot);
      s.bounceT0 = -1e9;
      s.landKind = LAND_NONE;
    }
  };
  for (let i = 0; i < 12; i++) place(pitSeeds[i], pitSlots[i], state.board[i]);
  for (let p = 0; p < 2; p++) place(storeSeeds[p], storeSlots[p], state.stores[p]);
  for (let i = 0; i < 12; i++) setShownPit(i, state.board[i]);
  setShownStore(0, state.stores[0]);
  setShownStore(1, state.stores[1]);
  dispCurrent = state.current;
  dispOver = state.over;
  updateHUD();
}

function readRendered() {
  const board = [];
  for (let i = 0; i < 12; i++) board.push(parseInt(labelNums[i].textContent, 10) || 0);
  return { board, stores: [parseInt(labelNums[12].textContent, 10) || 0, parseInt(labelNums[13].textContent, 10) || 0] };
}

// =====================================================================================
// HUD, labels, menus
// =====================================================================================
const labelsEl = $('labels');
const labelEls = [], labelNums = [], labelGhosts = [], labelLast = [];
for (let i = 0; i < 14; i++) {
  const el = document.createElement('div');
  el.className = 'lbl' + (i >= 12 ? ' store' : '');
  const inner = document.createElement('span');
  inner.className = 'in';
  const num = document.createElement('span');
  num.className = 'num';
  num.textContent = i < 12 ? '3' : '0';
  const ghost = document.createElement('span');
  ghost.className = 'ghost';
  inner.append(num, ghost);
  el.append(inner);
  labelsEl.append(el);
  labelEls.push(el); labelNums.push(num); labelGhosts.push(ghost);
  labelLast.push({ x: -1, y: -1 });
}
const markLast = { x: -1, y: -1 };
const chipNums = [$('chip0').querySelector('.n'), $('chip1').querySelector('.n')];
const chipNames = [$('chip0').querySelector('.who'), $('chip1').querySelector('.who')];

function updateHUD() {
  chipNames[0].textContent = sideLabel(0);
  chipNames[1].textContent = sideLabel(1);
  $('levelName').textContent = LEVEL(levelId).name;
  document.body.classList.toggle('no-level', mode === 'attract' || !vsComputer);
  const cur = dispCurrent;
  $('chip0').classList.toggle('active', !dispOver && cur === 0);
  $('chip1').classList.toggle('active', !dispOver && cur === 1);
  let t;
  if (mode === 'tutorial') t = 'Learning the game';
  else if (dispOver) t = 'Game over';
  else if (mode === 'attract') t = cur === 0 ? 'Near side to sow' : 'Far side to sow';
  else if (!vsComputer) t = cur === 0 ? 'Near player to sow' : 'Far player to sow';
  else if (mode === 'title') t = 'Your turn';
  else t = cur === 0 ? 'Your turn' : `${LEVEL(levelId).name} is thinking…`;
  $('turn').textContent = t;
}

let toastTimer = 0;
function toast(text, ms = 3200) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function setLevel(id) {
  const lv = LEVEL(id);
  if (!lv) return false;
  levelId = id;
  updateHUD();
  buildLevelMenu();
  return true;
}

function buildLevelMenu() {
  const m = $('levelMenu');
  m.textContent = '';
  for (const d of DIFFICULTIES) {
    const b = document.createElement('button');
    b.setAttribute('role', 'menuitem');
    if (d.id === levelId) b.classList.add('on');
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = d.name;
    const ln = document.createElement('span'); ln.className = 'ln'; ln.textContent = d.line;
    b.append(nm, ln);
    b.addEventListener('click', () => {
      sfx.click();
      setLevel(d.id);
      m.hidden = true;
      toast(`${d.name}: ${d.line}`);
    });
    m.append(b);
  }
}

function showLevelMenu() {
  const m = $('levelMenu');
  m.hidden = !m.hidden;
}

let lastResult = null;

function buildResult(winner) {
  const a = state.stores[0], b = state.stores[1];
  const lv = LEVEL(levelId), li = DIFFICULTIES.indexOf(lv) + 1;
  let title, headline;
  if (vsComputer) {
    title = winner === -1 ? 'A draw' : winner === 0 ? 'You win!' : `${lv.name} wins`;
    headline = winner === -1 ? `Drew with the ${lv.name}` : winner === 0 ? `Beat the ${lv.name}` : `Lost to the ${lv.name}`;
  } else {
    title = winner === -1 ? 'A draw' : winner === 0 ? 'Near player wins' : 'Far player wins';
    headline = winner === -1 ? 'A draw' : winner === 0 ? 'Near player won' : 'Far player won';
  }
  const n0 = sideLabel(0), n1 = sideLabel(1);
  const r = {
    title, headline, a, b,
    score: `${n0} ${a} · ${n1} ${b}`,
    opponent: vsComputer
      ? `Opponent: ${lv.name}, level ${li} of ${DIFFICULTIES.length}`
      : `Two players on one board (level ${lv.name})`,
    stats: `Captures: ${n0} ${stats.caps[0]}, ${n1} ${stats.caps[1]} · Relays: ${n0} ${stats.relays[0]}, ${n1} ${stats.relays[1]}`,
    code: makeCode(gameSeed, levelId),
    capSeq: stats.capSeq.slice(),
    relays: stats.relays.slice(),
  };
  r.emoji = emojiLine(r);
  r.share = shareText(r);
  return r;
}

function gameOverShown(winner) {
  updateHUD();
  if (mode === 'attract') return;
  if (mode === 'tutorial') { sfx.win(); return; }
  const r = buildResult(winner);
  lastResult = r;
  $('endTitle').textContent = r.title;
  $('endScore').textContent = r.score;
  $('endOpp').textContent = r.opponent;
  $('endStats').textContent = r.stats;
  $('endEmoji').textContent = r.emoji;
  $('endEmoji').title = 'One brown seed per capture of yours, one white per capture against you; 🔁 relays';
  $('endCode').textContent = r.code;
  $('shareText').value = r.share;
  $('shareFallback').hidden = true;
  $('btnCopy').textContent = 'Copy';
  $('btnEndLevel').hidden = !vsComputer;
  $('endCard').hidden = false;
  if (vsComputer && winner === 1) sfx.lose(); else sfx.win();
}

function hideEndCard() {
  $('endCard').hidden = true;
  $('shareFallback').hidden = true;
}

// Copy the share text; if the clipboard is refused, show it as selectable text instead.
async function copyShare() {
  if (!lastResult) return;
  const text = lastResult.share;
  $('shareText').value = text;
  let ok = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await Promise.race([
        navigator.clipboard.writeText(text),
        new Promise((_, no) => setTimeout(() => no(new Error('clipboard timeout')), 1500)),
      ]);
      ok = true;
    }
  } catch (e) { ok = false; }
  if (ok) {
    $('shareFallback').hidden = true;
    $('btnCopy').textContent = 'Copied ✓';
    setTimeout(() => { $('btnCopy').textContent = 'Copy'; }, 2200);
  } else {
    $('shareFallback').hidden = false;
    const ta = $('shareText');
    ta.focus();
    ta.select();
  }
}

async function saveImage() {
  if (!lastResult) return;
  const b = $('btnSaveImg');
  b.disabled = true;
  try {
    const c = await drawCard(lastResult, tibebDataURL());
    await downloadCanvas(c, `${lastResult.code.toLowerCase()}.png`);
  } catch (e) {
    toast('The image could not be saved on this device', 2400);
  }
  b.disabled = false;
}

// A challenge code replays an exact game: same seed, same level.
function startChallenge(code) {
  const c = parseCode(code);
  if (!c || !LEVEL(c.levelId)) return false;
  setLevel(c.levelId);
  newGame(c.seed, { vsComputer: true });
  $('capPrev').textContent = '';
  $('capNow').textContent = `Challenge ${makeCode(c.seed, c.levelId)}. You sow first.`;
  toast(`Challenge game against the ${LEVEL(c.levelId).name}: same seed, same level`, 3200);
  return true;
}

function submitCode() {
  if (startChallenge($('codeInput').value)) return;
  $('codeErr').textContent = 'That code was not recognised. Codes look like GEBETA-123456-elder.';
}

// =====================================================================================
// Three.js view
// =====================================================================================
const canvas = $('view');
let renderer = null;
let world = null;
let software = false;
let qualityScale = 1;
const camera = new THREE.PerspectiveCamera(32, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 80);
const ringFlash = new Float64Array(14).fill(-1e9);
const previewMask = new Int8Array(12);
let previewPit = -1;

function detectSoftware() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(r);
  } catch (e) {
    return false;
  }
}

function initView() {
  software = detectSoftware();
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !software, powerPreference: 'high-performance' });
  } catch (e) {
    renderer = null;
  }
  qualityScale = software ? 0.6 : 1;
  if (renderer) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = software ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = !software;
  }
  world = buildScene({ shadowSize: software ? 1024 : 2048, cheap: software });
  for (const s of seeds) s.look = world.seedLooks[s.id];
  resize();
}

function pixelRatio() {
  return Math.min(window.devicePixelRatio || 1, 2) * qualityScale;
}

// ---- camera fitting ----
const base = { target: new THREE.Vector3(0, 0.2, 0), dist: 12, el: 0.9, az: 0 };
// `view` eases toward `base` when the layout changes (tutorial panel, title screen); a resize snaps it.
const view = { target: new THREE.Vector3(0, 0.2, 0), dist: 12, el: 0.9, az: 0 };
let viewSnap = true;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

function safeRect(vw, vh) {
  const top = $('top').getBoundingClientRect().bottom + 6;
  let bottom = vh - $('bottom').getBoundingClientRect().height - 4;
  if (document.body.classList.contains('title-mode')) bottom = Math.min(bottom, $('intro').getBoundingClientRect().top - 4);
  return { l: 8, r: vw - 8, t: top, b: Math.max(top + 50, bottom) };
}

function fitCamera() {
  const vw = window.innerWidth, vh = Math.max(1, window.innerHeight);
  camera.aspect = vw / vh;
  camera.updateProjectionMatrix();
  const safe = safeRect(vw, vh);
  const land = fitFor(camera.fov, 0.9, 0, vw, vh, safe);
  const port = fitFor(camera.fov, 1.12, -Math.PI / 2, vw, vh, safe);
  const best = port.minGap > land.minGap * 1.05 ? port : land;
  base.target.copy(best.target);
  base.dist = best.dist;
  base.el = best.el;
  base.az = best.az;
  if (world && world.scene.fog) {
    world.scene.fog.near = base.dist + 5;
    world.scene.fog.far = base.dist + 24;
  }
}

function resize() {
  const vw = window.innerWidth, vh = Math.max(1, window.innerHeight);
  if (renderer) {
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(vw, vh, false);
  }
  fitCamera();
  viewSnap = true;
  updateCamera(0);
  for (const l of labelLast) l.x = -1;
  markLast.x = -1;
}

// ---- per-frame camera ----
const loadTime = nowMs();
const ESTAB_MS = 3400;
let pushZ = 0;
let shakeT0 = -1e9, shakeAmp = 0;
const camTarget = new THREE.Vector3();

function updateCamera(dt) {
  if (viewSnap || reducedMotion) {
    view.target.copy(base.target);
    view.dist = base.dist; view.el = base.el; view.az = base.az;
    viewSnap = false;
  } else {
    const k = Math.min(1, dt * 0.005);
    view.target.lerp(base.target, k);
    view.dist += (base.dist - view.dist) * k;
    view.el += (base.el - view.el) * k;
    view.az += (base.az - view.az) * k;
  }
  let el = view.el, az = view.az, dist = view.dist;
  if (!reducedMotion) {
    const p = clamp((nowMs() - loadTime) / ESTAB_MS, 0, 1);
    const e = 1 - (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
    el += e * 0.22;
    az += e * 0.42;
    dist *= 1 + e * 0.32;
    const want = mode === 'title' || dispOver ? 0 : (dispCurrent === 0 ? 0.13 : -0.13);
    pushZ += (want - pushZ) * Math.min(1, dt * 0.0022);
  } else {
    pushZ = 0;
  }
  camTarget.copy(view.target);
  camTarget.z += pushZ;
  dist *= 1 - Math.abs(pushZ) * 0.15;
  placeCameraNoUpdate(camTarget, dist, el, az);
  if (!reducedMotion) {
    const st = (nowMs() - shakeT0) / 450;
    if (st < 1) {
      const a = shakeAmp * (1 - st) * (1 - st);
      camera.position.x += Math.sin(st * 61) * a;
      camera.position.y += Math.sin(st * 47 + 1) * a * 0.6;
      camera.position.z += Math.sin(st * 53 + 2) * a;
    }
  }
  camera.updateMatrixWorld(true);
}

function placeCameraNoUpdate(target, dist, el, az) {
  camera.position.set(
    target.x + Math.sin(az) * Math.cos(el) * dist,
    target.y + Math.sin(el) * dist,
    target.z + Math.cos(az) * Math.cos(el) * dist);
  camera.lookAt(target);
}

// ---- screen positions ----
const _sp = { x: 0, y: 0 };
function projectTo(x, y, z, out) {
  _v2.set(x, y, z).project(camera);
  out.x = (_v2.x + 1) / 2 * window.innerWidth;
  out.y = (1 - _v2.y) / 2 * window.innerHeight;
  return out;
}

function pitScreenPos(pit) {
  if (!Number.isInteger(pit) || pit < 0 || pit > 11) return null;
  camera.updateMatrixWorld(true);
  const c = pitCenter(pit);
  projectTo(c.x, L.TOP - 0.05, c.z, _sp);
  return { x: _sp.x, y: _sp.y };
}

function pitAt(cx, cy) {
  camera.updateMatrixWorld(true);
  let best = -1, bestD = Infinity;
  const pts = [];
  for (let i = 0; i < 12; i++) {
    const c = pitCenter(i);
    projectTo(c.x, L.TOP - 0.05, c.z, _sp);
    pts.push(_sp.x, _sp.y);
    const d = Math.hypot(_sp.x - cx, _sp.y - cy);
    if (d < bestD) { bestD = d; best = i; }
  }
  const gap = Math.hypot(pts[0] - pts[2], pts[1] - pts[3]);
  return bestD <= Math.max(24, gap * 0.56) ? best : -1;
}

function updateLabels() {
  const vw = window.innerWidth, vh = window.innerHeight;
  for (let i = 0; i < 14; i++) {
    let x, y, z;
    if (i < 12) {
      const c = pitCenter(i);
      x = c.x; y = L.TOP + 0.02; z = c.z + (i < 6 ? 1 : -1) * (L.R + 0.2);
    } else {
      const c = storeCenter(i - 12);
      x = c.x; y = L.BASKET_H + 0.02; z = c.z + L.BASKET_R + 0.26;
    }
    projectTo(x, y, z, _sp);
    const px = Math.round(clamp(_sp.x, 16, vw - 16)), py = Math.round(clamp(_sp.y, 12, vh - 12));
    const last = labelLast[i];
    if (px !== last.x || py !== last.y) {
      last.x = px; last.y = py;
      labelEls[i].style.transform = `translate(${px}px, ${py}px)`;
    }
  }
  // The tutorial's on-board marker points at a pit (0-11) or a basket (12-13).
  if (tut.on && tut.markPit >= 0) {
    const m = tut.markPit;
    if (m < 12) { const c = pitCenter(m); projectTo(c.x, L.TOP + 0.1, c.z, _sp); }
    else { const c = storeCenter(m - 12); projectTo(c.x, L.BASKET_H + 0.1, c.z, _sp); }
    const px = Math.round(clamp(_sp.x, 60, vw - 60)), py = Math.round(clamp(_sp.y, 70, vh - 12));
    if (px !== markLast.x || py !== markLast.y) {
      markLast.x = px; markLast.y = py;
      $('tutMark').style.transform = `translate(${px}px, ${py}px)`;
    }
  }
}

// ---- rings: legal pits, preview, flashes ----
function humanCanAct() {
  if (mode === 'tutorial') return tut.phase === 'wait' && !state.over;
  if (state.over || mode === 'attract') return false;
  if (vsComputer && state.current !== 0) return false;
  return actIdx >= actions.length;
}

function updateRings(tReal) {
  const canAct = humanCanAct();
  const pulse = 0.5 + 0.5 * Math.sin(tReal * 0.004);
  for (let i = 0; i < 14; i++) {
    const r = world.rings[i];
    let op = 0, color = 0xffb860;
    if (i < 12) {
      const legal = canAct && state.board[i] > 0 && R.ownerOf(i) === state.current &&
        (mode !== 'tutorial' || i === LESSONS[tut.idx].target);
      const pm = previewMask[i];
      if (pm === 1) { op = 0.42; color = 0xfff0c8; }
      else if (pm === 2) { op = 0.75; color = 0xfff0c8; }
      else if (pm === 3) { op = 0.8; color = 0xff7a4a; }
      else if (legal) op = (i === previewPit ? 0.7 : 0.22 + 0.2 * pulse);
    }
    const f = (animClock - ringFlash[i]) / 700;
    if (f >= 0 && f < 1) { op = Math.max(op, 0.95 * (1 - f)); color = i < 12 ? 0xff8a50 : 0xffd080; }
    r.visible = op > 0.01;
    r.material.opacity = op;
    r.material.color.setHex(color);
  }
}

// ---- seeds ----
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3();

function updateSeeds() {
  // hand position
  const he = clamp((animClock - handT0) / handDur, 0, 1);
  const hs = he * he * (3 - 2 * he);
  handPos.lerpVectors(handFrom, handTo, hs);
  for (let i = 0; i < 36; i++) {
    const s = seeds[i];
    const look = s.look;
    _q.copy(look.rest);
    if (s.mode === REST) {
      _p.copy(s.slot || s.pos);
      const bt = animClock - s.bounceT0;
      if (bt >= 0 && bt < D.BOUNCE) {
        _p.y += 0.05 * Math.abs(Math.sin(bt / D.BOUNCE * Math.PI * 2.5)) * Math.exp(-bt / 70);
      }
    } else if (s.mode === HAND) {
      _p.copy(handPos).add(HAND_OFF[s.handK % 40]);
      _p.y += Math.sin(animClock * 0.01 + i) * 0.01;
    } else {
      const e = clamp((animClock - s.t0) / s.dur, 0, 1);
      if (s.landKind === LAND_HAND) s.to.copy(handPos).add(HAND_OFF[s.handK % 40]);
      _p.lerpVectors(s.from, s.to, e);
      _p.y += 4 * s.h * e * (1 - e);
      _q2.setFromAxisAngle(look.spinAxis, e * 2.4);
      _q.premultiply(_q2);
    }
    s.pos.copy(_p);
    _m.compose(_p, _q, look.scale);
    look.mesh.setMatrixAt(look.idx, _m);
  }
  const ms = world.meshes;
  for (let k = 0; k < ms.length; k++) ms[k].instanceMatrix.needsUpdate = true;
}

// ---- capture effect: dust puff, basket glow, counter pop, camera shake ----
let dustT0 = -1e9;
function captureEffect(p, n) {
  ringFlash[12 + p] = animClock;
  const c = storeCenter(p);
  if (world) {
    const pos = world.dustPos, vel = world.dustVel;
    for (let k = 0; k < world.NP; k++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.35;
      pos[k * 3] = c.x + Math.cos(a) * r;
      pos[k * 3 + 1] = L.BASKET_H * 0.8 + Math.random() * 0.1;
      pos[k * 3 + 2] = c.z + Math.sin(a) * r;
      vel[k * 3] = Math.cos(a) * (0.4 + Math.random() * 0.6);
      vel[k * 3 + 1] = 0.5 + Math.random() * 0.7;
      vel[k * 3 + 2] = Math.sin(a) * (0.4 + Math.random() * 0.6);
    }
    world.dust.geometry.attributes.position.needsUpdate = true;
    world.dust.visible = true;
  }
  dustT0 = animClock;
  const num = labelNums[12 + p];
  num.classList.remove('pop-num');
  void num.offsetWidth;
  num.classList.add('pop-num');
  chipNums[p].classList.remove('pop-num');
  void chipNums[p].offsetWidth;
  chipNums[p].classList.add('pop-num');
  if (speedNow < 6) sfx.capture(n);
  if (n >= 4 && speedNow < 3) {
    shakeT0 = nowMs();
    shakeAmp = n >= 8 ? 0.07 : 0.04;
  }
}

function updateDust(dtAnim) {
  if (!world.dust.visible) return;
  const t = (animClock - dustT0) / 750;
  if (t >= 1 || t < 0) { world.dust.visible = false; return; }
  const pos = world.dustPos, vel = world.dustVel, dt = dtAnim / 1000;
  for (let k = 0; k < world.NP; k++) {
    pos[k * 3] += vel[k * 3] * dt;
    pos[k * 3 + 1] += vel[k * 3 + 1] * dt;
    pos[k * 3 + 2] += vel[k * 3 + 2] * dt;
    vel[k * 3 + 1] -= 1.2 * dt;
  }
  world.dust.geometry.attributes.position.needsUpdate = true;
  world.dust.material.opacity = 0.55 * (1 - t);
}

// =====================================================================================
// Preview (ghost of the move under the pointer)
// =====================================================================================
function setPreview(pit) {
  if (pit === previewPit) return;
  clearPreview();
  if (pit < 0 || !humanCanAct() || !R.isLegal(state, pit) || (mode === 'tutorial' && pit !== LESSONS[tut.idx].target)) {
    canvas.classList.remove('pointer');
    return;
  }
  canvas.classList.add('pointer');
  previewPit = pit;
  const pv = R.previewMove(state, pit);
  let last = -1;
  for (const e of pv.trace) {
    if (e.t === 'sow') { previewMask[e.pit] = 1; last = e.pit; }
  }
  if (last >= 0) previewMask[last] = 2;
  const s = pv.summary;
  if (s.capPit >= 0 && s.captured > 0) {
    previewMask[s.capPit] = 3;
    labelEls[s.capPit].classList.add('cap');
  }
  for (let i = 0; i < 12; i++) {
    if (pv.after.board[i] !== state.board[i]) labelGhosts[i].textContent = `→${pv.after.board[i]}`;
  }
  const bits = [];
  bits.push(`${s.sown} sown`);
  if (s.relays) bits.push(`${s.relays} ${s.relays === 1 ? 'relay' : 'relays'}`);
  if (s.captured) bits.push(`captures ${s.captured}`);
  if (s.over) bits.push('ends the game');
  $('hint').textContent = bits.join(' · ');
}

function clearPreview() {
  previewPit = -1;
  previewMask.fill(0);
  for (let i = 0; i < 12; i++) {
    labelGhosts[i].textContent = '';
    labelEls[i].classList.remove('cap');
  }
  $('hint').textContent = '';
}

// =====================================================================================
// Input
// =====================================================================================
let suppressUntil = 0;
let lastUpAt = -1e9;
let autoAttractTimer = 0;

function markTouched() {
  if (!touched) {
    touched = true;
    clearTimeout(autoAttractTimer);
  }
}

function humanTap(pit) {
  if (mode === 'attract') return;
  if (mode === 'tutorial') { tutorialTap(pit); clearPreview(); return; }
  if (mode === 'title') leaveTitle();
  if (vsComputer && state.current === 1) return;
  if (playMove(pit)) clearPreview();
}

window.addEventListener('pointerdown', e => {
  markTouched();
  sfx.unlock();
  if (mode === 'attract' && !(e.target.closest && e.target.closest('#btnDemo'))) {
    stopAttract();
    suppressUntil = nowMs() + 700;
  }
  if (!(e.target.closest && e.target.closest('#levelMenu, #btnLevel, #chip1'))) $('levelMenu').hidden = true;
}, true);
window.addEventListener('keydown', e => {
  markTouched();
  sfx.unlock();
  const typing = e.target && e.target.closest && e.target.closest('input, textarea');
  if (typing) {
    if (e.key === 'Escape') closeOverlays();
    if (e.key === 'Enter' && e.target.id === 'codeInput') submitCode();
    return;
  }
  if (mode === 'attract') { stopAttract(); return; }
  if (e.key === 'Escape') closeOverlays();
  if (/^[1-6]$/.test(e.key) && !e.repeat) humanTap(parseInt(e.key, 10) - 1);
}, true);
window.addEventListener('wheel', () => markTouched(), { passive: true });
document.addEventListener('touchmove', e => { if (!e.target.closest || !e.target.closest('.card.text, .card.end, textarea')) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());

canvas.addEventListener('pointerdown', e => {
  if (nowMs() < suppressUntil) return;
  setPreview(pitAt(e.clientX, e.clientY));
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') setPreview(pitAt(e.clientX, e.clientY));
});
canvas.addEventListener('pointerleave', () => clearPreview());
canvas.addEventListener('pointerup', e => {
  lastUpAt = nowMs();
  if (nowMs() < suppressUntil) return;
  const pit = pitAt(e.clientX, e.clientY);
  if (pit >= 0) humanTap(pit);
  if (e.pointerType !== 'mouse') clearPreview();
});
canvas.addEventListener('click', e => {
  if (nowMs() - lastUpAt < 800 || nowMs() < suppressUntil) return;
  const pit = pitAt(e.clientX, e.clientY);
  if (pit >= 0) humanTap(pit);
});
canvas.addEventListener('contextmenu', e => e.preventDefault());

// ---- buttons ----
const ICONS = {
  soundOn: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
  voice: '<svg viewBox="0 0 24 24"><path d="M4 5h16v10H10l-5 4v-4H4z"/><path d="M8 9h8M8 12h5"/></svg>',
  rules: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><path d="M12 17.2v.1"/></svg>',
  newGame: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/></svg>',
};

function refreshToggles() {
  const bs = $('btnSound');
  bs.innerHTML = sfx.muted ? ICONS.soundOff : ICONS.soundOn;
  bs.classList.toggle('off', sfx.muted);
  bs.setAttribute('aria-label', sfx.muted ? 'Sound off' : 'Sound on');
  const bv = $('btnVoice');
  bv.innerHTML = ICONS.voice;
  bv.classList.toggle('off', !voiceOn);
  bv.setAttribute('aria-label', voiceOn ? 'Spoken commentary on' : 'Spoken commentary off');
}

function bindButtons() {
  $('btnRules').innerHTML = ICONS.rules;
  $('btnNew').innerHTML = ICONS.newGame;
  refreshToggles();
  $('btnSound').addEventListener('click', () => {
    sfx.setMuted(!sfx.muted);
    sfx.click();
    refreshToggles();
    toast(sfx.muted ? 'Sound off' : 'Sound on', 1400);
  });
  $('btnVoice').addEventListener('click', () => {
    sfx.click();
    voiceOn = !voiceOn;
    if (voiceOn && !englishVoice()) {
      voiceOn = false;
      toast('No English voice is available on this device', 2200);
    } else {
      toast(voiceOn ? 'Spoken commentary on' : 'Spoken commentary off', 1400);
      if (!voiceOn && window.speechSynthesis) window.speechSynthesis.cancel();
    }
    refreshToggles();
  });
  $('btnRules').addEventListener('click', () => { sfx.click(); $('rules').hidden = false; });
  $('btnHow').addEventListener('click', () => { sfx.click(); $('rules').hidden = false; });
  $('btnRulesClose').addEventListener('click', () => { sfx.click(); $('rules').hidden = true; });
  $('rules').addEventListener('click', e => { if (e.target === $('rules')) $('rules').hidden = true; });
  $('btnNew').addEventListener('click', () => { sfx.click(); newGame(undefined, { vsComputer: true }); });
  $('btnPlay').addEventListener('click', () => {
    sfx.click();
    leaveTitle();
    toast('Tap one of your glowing pits in the near row', 2600);
  });
  $('btnDemo').addEventListener('click', () => { sfx.click(); startAttract(); });
  $('btnLearn').addEventListener('click', () => { sfx.click(); startTutorial(); });
  $('tutBack').addEventListener('click', () => { sfx.click(); tutorialBack(); });
  $('tutSkip').addEventListener('click', () => { sfx.click(); tutorialNext(); });
  $('tutNext').addEventListener('click', () => { sfx.click(); tutorialNext(); });
  $('tutExit').addEventListener('click', () => { sfx.click(); exitTutorial(); });
  $('btnCopy').addEventListener('click', () => { sfx.click(); copyShare(); });
  $('btnSaveImg').addEventListener('click', () => { sfx.click(); saveImage(); });
  $('btnCode').addEventListener('click', () => {
    sfx.click();
    $('codeErr').textContent = '';
    $('codeBox').hidden = false;
    $('codeInput').focus();
  });
  $('btnCodeGo').addEventListener('click', () => { sfx.click(); submitCode(); });
  $('btnCodeCancel').addEventListener('click', () => { sfx.click(); $('codeBox').hidden = true; });
  $('btnAgain').addEventListener('click', () => { sfx.click(); newGame(undefined, { vsComputer: true }); });
  $('btnEndLevel').addEventListener('click', () => { sfx.click(); hideEndCard(); $('levelMenu').hidden = false; });
  $('btnLevel').addEventListener('click', () => { sfx.click(); showLevelMenu(); });
  $('chip1').addEventListener('click', () => {
    if (mode === 'attract' || !vsComputer) return;
    sfx.click();
    showLevelMenu();
  });
  if (window.speechSynthesis && typeof window.speechSynthesis.addEventListener === 'function') {
    window.speechSynthesis.addEventListener('voiceschanged', () => {});
  }
}

// =====================================================================================
// Main loop
// =====================================================================================
let lastFrame = nowMs();
let fpsFrames = 0, fpsT0 = nowMs();
let frameNo = 0;

function step(now) {
  const dt = clamp(now - lastFrame, 0, 100);
  lastFrame = now;
  const before = animClock;
  advance(dt);
  tutorialTick();
  if (!world) return;
  updateSeeds();
  updateDust(animClock - before);
  updateCamera(dt);
  updateRings(now);
  updateLabels();
}

function frame(now) {
  requestAnimationFrame(frame);
  step(now);
  frameNo++;
  if (renderer && world) {
    if (software) {
      const moving = flying.length > 0 || hand.length > 0 || animClock < lastBounceEnd;
      renderer.shadowMap.needsUpdate = frameNo % (moving ? 2 : 6) === 0;
    }
    renderer.render(world.scene, camera);
  }
  // adaptive resolution: keep the frame rate up on slow machines
  fpsFrames++;
  if (now - fpsT0 > 1500) {
    const fps = fpsFrames * 1000 / (now - fpsT0);
    fpsFrames = 0;
    fpsT0 = now;
    if (renderer && now - loadTime > 2500 && fps < 45 && qualityScale > 0.42) {
      qualityScale = Math.max(0.4, qualityScale - 0.15);
      renderer.setPixelRatio(pixelRatio());
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  }
}

// Keep the display catching up even if frames are throttled.
setInterval(() => {
  if (nowMs() - lastFrame > 400) step(nowMs());
}, 250);

// =====================================================================================
// Boot
// =====================================================================================
const wrap = fn => (...args) => { markTouched(); return fn(...args); };

window.__dbg = () => ({ world: !!world, actIdx, nAct: actions.length, flying: flying.length, hand: hand.length, animClock, lastBounceEnd, timelineEnd, movesPending, shown: JSON.stringify(shown), speedNow });
window.__game = {
  state,
  legalMoves: wrap(() => R.legalMoves(state)),
  play: wrap(pit => (mode === 'tutorial' ? tutorialTap(pit) : playMove(pit))),
  reset: wrap((seed, opts) => { newGame(seed, opts); return true; }),
  pitScreenPos: wrap(pit => pitScreenPos(pit)),
  renderedCounts: wrap(() => readRendered()),
  idle: wrap(() => isIdle()),
  difficulties: DIFFICULTIES.map(d => ({ id: d.id, name: d.name, line: d.line })),
  setDifficulty: wrap(id => setLevel(id)),
  aiMove: wrap(() => aiPick()),
  attract: wrap(on => {
    if (on) startAttract(); else stopAttract();
    return true;
  }),
};

$('top').querySelector('.tibeb').style.backgroundImage = `url(${tibebDataURL()})`;
bindButtons();
buildLevelMenu();
try {
  initView();
} catch (e) {
  world = null;
  window.__initError = e;
}
startGame(1);
$('capNow').textContent = 'Welcome to the board. You sow first.';
const urlChallenge = challengeFromURL(window.location.search);
if (urlChallenge && !startChallenge(urlChallenge.raw)) {
  toast('That challenge code was not recognised. Codes look like GEBETA-123456-elder.', 4200);
}
window.addEventListener('resize', resize);
window.addEventListener('load', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
if (document.fonts && document.fonts.load) document.fonts.load('24px "Noto Sans Ethiopic"', 'ገበጣ').catch(() => {});
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => resize());
autoAttractTimer = setTimeout(() => {
  if (!touched && mode === 'title') startAttract();
}, 30000);
requestAnimationFrame(frame);
