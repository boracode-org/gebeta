// Gebeta — main wiring: game state, display, AI, input, HUD, attract mode.
import * as THREE from '../vendor/three.module.min.js';
import { createState, resetState, applyMove, legalMoves, previewMove, mulberry32 } from './logic.js';
import { aiMoveFor, DIFFICULTIES } from './ai.js';
import { createWorld, L } from './world.js';
import { Display } from './display.js';
import { SoundEngine } from './sound.js';
import { makeTibebTexture } from './textures.js';
import { LESSONS, Tutorial } from './tutorial.js';
import { challengeCode, parseChallenge, shareText, copyText } from './share.js';
import { downloadEndCardPng } from './endcard.js';

// ---------- DOM ----------
const container = document.getElementById('scene');
const labelsWrap = document.getElementById('labels');
const titleEl = document.getElementById('title-bar');
const commentaryEl = document.getElementById('commentary');
const endCardEl = document.getElementById('end-card');
const endCardTitleEl = document.getElementById('end-card-title');
const endCardScoreEl = document.getElementById('end-card-score');
const endCardBtn = document.getElementById('end-card-btn');
const titleScreenEl = document.getElementById('title-screen');
const playBtn = document.getElementById('play-btn');
const difficultyBar = document.getElementById('difficulty-bar');
const muteBtn = document.getElementById('mute-btn');
const voiceBtn = document.getElementById('voice-btn');
const restartBtn = document.getElementById('restart-btn');
const speakEl = document.getElementById('speak-flag');
// --- Phase 2 additions ---
const learnBtn = document.getElementById('learn-btn');
const watchBtn = document.getElementById('watch-btn');
const challengeForm = document.getElementById('challenge-form');
const challengeInput = document.getElementById('challenge-input');
const challengeMsg = document.getElementById('challenge-msg');
const tutorialCaptionEl = document.getElementById('tutorial-caption');
const tutorialPanelEl = document.getElementById('tutorial-panel');
const tutorialStepEl = document.getElementById('tutorial-step');
const tutorialTitleEl = document.getElementById('tutorial-title');
const tutorialBackBtn = document.getElementById('tutorial-back');
const tutorialSkipBtn = document.getElementById('tutorial-skip');
const tutorialNextBtn = document.getElementById('tutorial-next');
const attractCaptionEl = document.getElementById('attract-caption');
const endCardOpponentEl = document.getElementById('end-card-opponent');
const endCardStatsEl = document.getElementById('end-card-stats');
const endCardCodeEl = document.getElementById('end-card-code');
const endCardCopyBtn = document.getElementById('end-card-copy');
const endCardSaveBtn = document.getElementById('end-card-save');
const endCardFallbackEl = document.getElementById('end-card-fallback');
const endCardCopyMsgEl = document.getElementById('end-card-copy-msg');

const pitLabels = [];
for (let i = 0; i < 12; i++) {
  const el = document.createElement('div');
  el.className = 'pit-label';
  el.textContent = '3';
  labelsWrap.appendChild(el);
  pitLabels.push(el);
}
const storeLabel0 = document.createElement('div');
storeLabel0.className = 'store-label';
storeLabel0.textContent = '0';
labelsWrap.appendChild(storeLabel0);
const storeLabel1 = document.createElement('div');
storeLabel1.className = 'store-label';
storeLabel1.textContent = '0';
labelsWrap.appendChild(storeLabel1);
const playerTag0 = document.createElement('div');
playerTag0.className = 'player-tag';
playerTag0.textContent = 'You';
labelsWrap.appendChild(playerTag0);
const playerTag1 = document.createElement('div');
playerTag1.className = 'player-tag';
playerTag1.textContent = 'Computer';
labelsWrap.appendChild(playerTag1);

// ---------- World ----------
const world = createWorld(container);
const display = new Display(world);
window.__dbg = { display, world };
const sound = new SoundEngine();

display.onSowLanded = () => sound.tick();
display.onRelayLift = () => sound.relayLift();
display.onCaptureStarted = () => sound.capture();
display.onCaptureEnded = () => sound.uiClick();
display.onSweepStarted = () => sound.capture();

// ---------- Game state ----------
const st = createState();
let rng = mulberry32(2026);
let commentaryRng = mulberry32(2026 ^ 0x9E3779B9);
let difficulty = 'neighbour';
let vsComputer = true;
let attractMode = false;
let currentSeed = 2026;
let gameStarted = false;      // real game has started (after title dismissed / first tap / play())
let titleDismissed = false;
let computerTimer = null;
let titleTimer = null;
let speakEnabled = false;
let attractStartedAt = 0;
let matchCaptures = 0;
let matchRelays = 0;
let challengeSeed = null;      // seed of the current game if replaying a challenge
const tutorial = new Tutorial();
let tutorialLastMove = null;   // last tutorial move result, used by the lesson explanation

const _v3 = new THREE.Vector3();
const _scratchPos = { x: 0, z: 0 };
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();

// seed tile for the smoke wisp texture
function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 128;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.0)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 96, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    ctx.lineWidth = 2 + i * 0.8;
    ctx.beginPath();
    ctx.moveTo(48 + Math.sin(i * 1.3) * 7, 8);
    ctx.bezierCurveTo(30 + Math.sin(i) * 11, 42, 64 + Math.cos(i * 2) * 10, 88, 48, 122);
    ctx.stroke();
  }
  return new THREE.CanvasTexture(c);
}
const smokeTex = smokeTexture();
world.smoke.material = new THREE.MeshBasicMaterial({ map: smokeTex, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false });
world.smoke2.material = new THREE.MeshBasicMaterial({ map: smokeTex, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });

// tibeb band for the title screen (data url)
try {
  const tibebTex = makeTibebTexture(7, 1024, 72);
  const dom = tibebTex.image;
  if (dom) {
    const dataUrl = `url(${dom.toDataURL('image/png')})`;
    const bandStrip = document.getElementById('title-band');
    if (bandStrip) bandStrip.style.backgroundImage = dataUrl;
    const bandStrip2 = document.getElementById('title-band2');
    if (bandStrip2) bandStrip2.style.backgroundImage = dataUrl;
    document.querySelectorAll('.end-tibeb').forEach((el) => { el.style.backgroundImage = dataUrl; });
  }
} catch (e) { /* no tibeb */ }

// ---------- Commentary ----------
const LINES = {
  move: [
    (pit, n) => `You sow from pit ${pit} — ${n} seeds.`,
    (pit, n) => `Pit ${pit} gives its ${n} seeds away.`,
    (pit, n) => `${n} seeds leave pit ${pit}.`
  ],
  moveCompute: [
    (pit, n) => `The computer sows from pit ${pit} — ${n} seeds.`,
    (pit, n) => `Computer: pit ${pit}, ${n} seeds fly.`,
    (pit, n) => `Pit ${pit} gives ${n} seeds to the computer.`
  ],
  relay: [
    (r, n, p) => `Relay x${r} — ${n} seeds lift from pit ${p}.`,
    (r, n, p) => `Relay! ${r} relay${r > 1 ? 's' : ''}, pit ${p} hands ${n} more seeds.`,
    (r, n, p) => `The relays: ${n} seeds from pit ${p} sow on.`
  ],
  capture: [
    (n) => `Capture! ${n} seeds fly to your store.`,
    (n) => `Capture — ${n} seeds into your basket.`,
    (n) => `You take ${n} seeds.`
  ],
  captureCompute: [
    (n) => `Capture! ${n} seeds fly to the computer's store.`,
    (n) => `The computer captures ${n} seeds.`,
    (n) => `Strong capture — ${n} seeds gained.`
  ],
  gameover: [
    (winner, s0, s1) => winner === 0 ? `Game over. You win ${s0} — ${s1}.` : winner === 1 ? `Game over. The computer wins ${s1} — ${s0}.` : `Game over. A draw at ${s0} — ${s1}.`,
    (winner, s0, s1) => winner === 0 ? `It is over. You take the match ${s0} — ${s1}.` : winner === 1 ? `It is over. The computer takes it ${s1} — ${s0}.` : `It is over. Equal stores, ${s0} — ${s1}.`,
    (winner, s0, s1) => winner === 0 ? `Final tally. You win ${s0} — ${s1}.` : winner === 1 ? `Final tally. The computer wins ${s1} — ${s0}.` : `Final tally. ${s0} — ${s1}. A draw.`
  ]
};

const commentaryEvents = [];
window.__commentary = commentaryEvents;

function dispatchCommentary(kind, text) {
  commentaryEl.textContent = text;
  const ev = { kind, text };
  commentaryEvents.push(ev);
  if (commentaryEvents.length > 200) commentaryEvents.shift();
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: ev }));
  if (speakEnabled) {
    try {
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US';
        u.rate = 1.05;
        const voices = window.speechSynthesis.getVoices();
        const en = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
        if (en) u.voice = en;
        window.speechSynthesis.speak(u);
      }
    } catch (e) { /* no voice */ }
  }
}

function dispatchMoveCommentary(events, player, pit) {
  const isYou = player === 0;
  const sows = events.filter((e) => e.type === 'sow').length;
  const moveLines = isYou ? LINES.move : LINES.moveCompute;
  const mi = Math.floor(commentaryRng() * moveLines.length);
  dispatchCommentary('move', moveLines[mi](pit, sows));
  const relayEvents = events.filter((e) => e.type === 'relay');
  if (relayEvents.length > 0) {
    const relayCount = relayEvents.reduce((a, b) => a + b.count, 0);
    const ri = Math.floor(commentaryRng() * LINES.relay.length);
    dispatchCommentary('relay', LINES.relay[ri](relayEvents.length, relayCount, relayEvents[0].pit));
  }
  const captureEvents = events.filter((e) => e.type === 'capture');
  if (captureEvents.length > 0) {
    const count = captureEvents[0].count;
    const captureLines = isYou ? LINES.capture : LINES.captureCompute;
    const ci = Math.floor(commentaryRng() * captureLines.length);
    dispatchCommentary('capture', captureLines[ci](count));
  }
  const gameoverEvents = events.filter((e) => e.type === 'gameover');
  if (gameoverEvents.length > 0 || st.over) {
    const gi = Math.floor(commentaryRng() * LINES.gameover.length);
    dispatchCommentary('gameover', LINES.gameover[gi](st.winner, st.stores[0], st.stores[1]));
  }
}

// ---------- Move lifecycle ----------
function performMove(pit, player) {
  const result = applyMove(st, pit, rng);
  if (!result) return false;
  const cap = result.events.find((e) => e.type === 'capture');
  if (cap) matchCaptures++;
  if (result.relays) matchRelays += result.relays;
  const job = display.buildJob(result.events, result);
  job.onDone = () => onMoveJobDone(result);
  display.enqueueJob(job);
  stateVersion++;
  dispatchMoveCommentary(result.events, result.events.find((e) => e.type === 'take').player, result.events.find((e) => e.type === 'take').pit);
  return result;
}

function onMoveJobDone(result) {
  if (st.over) {
    if (!tutorial.active && !attractMode) {
      setTimeout(() => {
        showEndCard();
        playOutcomeSound();
      }, 520);
    }
    return;
  }
  if (!attractMode && vsComputer && !tutorial.active) scheduleComputer();
}

function scheduleComputer() {
  clearTimeout(computerTimer);
  if (!vsComputer || st.over || attractMode || !gameStarted) return;
  computerTimer = setTimeout(() => {
    if (!st.over && !attractMode && vsComputer && st.current === 1) doComputerSideMove();
  }, 720);
}

function doComputerSideMove() {
  if (st.over) return;
  // attract mode plays both sides at the middle level so games vary
  const level = attractMode ? 'neighbour' : difficulty;
  const pit = aiMoveFor(level, st, rng);
  if (pit === null || pit === undefined) return;
  performMove(pit, st.current);
}

function attractTick() {
  if (!attractMode) return;
  if (st.over) {
    computerTimer = setTimeout(() => {
      if (!attractMode) return;
      resetGame(currentSeed, { vsComputer: true });
      scheduleAttractIn();
    }, 2600);
    return;
  }
  if (display.pendingJobs() > 0) {
    computerTimer = setTimeout(attractTick, 230);
    return;
  }
  computerTimer = setTimeout(() => {
    if (!attractMode) return;
    doComputerSideMove();
    scheduleAttractIn();
  }, 620);
}

function scheduleAttractIn() {
  clearTimeout(computerTimer);
  if (!attractMode) return;
  computerTimer = setTimeout(attractTick, 500);
}

let stateVersion = 0;

function noteGameCall() {
  // cancel the 30s title auto-attract after ANY __game call
  if (titleTimer) { clearTimeout(titleTimer); titleTimer = null; }
  gameStarted = true;
}

// ---------- Game reset / start ----------
function resetGame(seedValue, opts = {}) {
  if (tutorial.active) endTutorial();
  currentSeed = (seedValue === undefined ? currentSeed : seedValue) | 0;
  vsComputer = opts.vsComputer !== undefined ? opts.vsComputer : true;
  resetState(st);
  rng = mulberry32(currentSeed);
  commentaryRng = mulberry32(currentSeed ^ 0x9E3779B9);
  matchCaptures = 0;
  matchRelays = 0;
  tutorialLastMove = null;
  endCardEl.classList.add('hidden');
  clearTimeout(computerTimer);
  display.resetSeeds(st.board, st.stores);
  stateVersion++;
}

function startRealGame(seedValue) {
  stopAttract();
  hideTitleScreen();
  gameStarted = true;
  resetGame(seedValue === undefined ? Math.floor(Math.random() * 100000) + 1 : seedValue, { vsComputer: true });
}

function hideTitleScreen() {
  if (titleScreenEl.classList.contains('hidden')) return;
  titleScreenEl.classList.add('hidden');
  titleDismissed = true;
}

function stopAttract() {
  if (!attractMode) return;
  attractMode = false;
  clearTimeout(computerTimer);
  if (attractCaptionEl) attractCaptionEl.classList.add('hidden');
}

function startAttract() {
  hideTitleScreen();
  attractMode = true;
  attractStartedAt = performance.now();
  gameStarted = true;
  resetGame(currentSeed, { vsComputer: true });
  scheduleAttractIn();
  if (attractCaptionEl) {
    attractCaptionEl.classList.remove('hidden');
    attractCaptionEl.textContent = 'The computer plays both sides — watch the game play itself. Tap the board to take over.';
  }
}

// ---------- Tutorial ----------
function explainInfo(result) {
  const sows = result.events.filter((e) => e.type === 'sow').length;
  const cap = result.events.find((e) => e.type === 'capture');
  return { count: sows, relays: result.relays || 0, captured: cap ? cap.count : 0, stores: [st.stores[0], st.stores[1]] };
}

function applyTutorialStage() {
  const lesson = tutorial.lesson;
  if (lesson && lesson.stage) {
    const stage = lesson.stage;
    for (let i = 0; i < 12; i++) st.board[i] = stage.board[i];
    st.stores[0] = stage.stores[0];
    st.stores[1] = stage.stores[1];
    st.current = stage.current;
  } else {
    for (let i = 0; i < 12; i++) st.board[i] = 3;
    st.stores[0] = 0;
    st.stores[1] = 0;
    st.current = 0;
  }
  st.over = false;
  st.winner = null;
  matchCaptures = 0;
  matchRelays = 0;
  tutorialLastMove = null;
  endCardEl.classList.add('hidden');
  display.resetSeeds(st.board, st.stores);
  stateVersion++;
}

function updateTutorialPanel() {
  const lesson = tutorial.lesson;
  if (!lesson) return;
  tutorialStepEl.textContent = `Lesson ${tutorial.lessonIndex + 1} of ${LESSONS.length}`;
  tutorialTitleEl.textContent = lesson.title;
  tutorialSkipBtn.textContent = tutorial.lessonIndex >= LESSONS.length - 1 ? 'Finish' : 'Skip';
}

function startTutorial(index) {
  stopAttract();
  hideTitleScreen();
  gameStarted = true;
  clearTimeout(titleTimer);
  tutorial.start(index);
  applyTutorialStage();
  vsComputer = false;
  tutorialCaptionEl.classList.remove('hidden');
  tutorialPanelEl.classList.remove('hidden');
  tutorialCaptionEl.textContent = tutorial.lesson.prompt;
  tutorialNextBtn.classList.add('hidden');
  updateTutorialPanel();
  sound.ensure();
  sound.uiClick();
}

function endTutorial() {
  tutorial.stop();
  tutorialCaptionEl.classList.add('hidden');
  tutorialPanelEl.classList.add('hidden');
  vsComputer = true;
}

function finishTutorial() {
  endTutorial();
  resetGame(Math.floor(Math.random() * 100000) + 1);
  gameStarted = true;
}

function tutorialUpdate() {
  if (!tutorial.active) return;
  if (tutorial.state !== 'animating') return;
  if (!display.idle()) return;
  tutorial.state = 'explained';
  const info = tutorialLastMove;
  tutorialCaptionEl.textContent = info && tutorial.lesson ? tutorial.lesson.explain(info) : '';
  tutorialNextBtn.classList.remove('hidden');
}

function handleTutorialTap(pit) {
  if (pit < 0) return;
  const lesson = tutorial.lesson;
  if (!lesson) return;
  const handled = tutorial.handleTap(pit);
  if (handled.kind === 'hint') {
    tutorialCaptionEl.textContent = handled.text;
    sound.uiClick();
    return;
  }
  if (handled.kind !== 'move') return;
  const result = performMove(pit, 0);
  if (!result) {
    tutorial.state = 'awaiting';
    tutorialCaptionEl.textContent = lesson.prompt;
    return;
  }
  tutorialLastMove = explainInfo(result);
  tutorialCaptionEl.textContent = 'Watch the seeds fly…';
}

function tutorialNext() {
  if (tutorial.lessonIndex >= LESSONS.length - 1) {
    finishTutorial();
    return;
  }
  tutorial.select(tutorial.lessonIndex + 1);
  tutorial.beginLesson();
  applyTutorialStage();
  tutorialCaptionEl.textContent = tutorial.lesson.prompt;
  tutorialNextBtn.classList.add('hidden');
  updateTutorialPanel();
  sound.uiClick();
}

function tutorialSkip() {
  if (tutorial.lessonIndex >= LESSONS.length - 1) {
    finishTutorial();
    return;
  }
  tutorialNext();
}

function tutorialBack() {
  if (tutorial.lessonIndex <= 0) {
    // back out of the tutorial entirely
    finishTutorial();
    return;
  }
  tutorial.select(tutorial.lessonIndex - 1);
  tutorial.beginLesson();
  applyTutorialStage();
  tutorialCaptionEl.textContent = tutorial.lesson.prompt;
  tutorialNextBtn.classList.add('hidden');
  updateTutorialPanel();
  sound.uiClick();
}

// ---------- End of game ----------
function showEndCard() {
  if (attractMode || tutorial.active) return;
  const winner = st.winner;
  endCardTitleEl.textContent = winner === 0 ? 'You win' : winner === 1 ? 'The computer wins' : 'A draw';
  endCardScoreEl.textContent = `You ${st.stores[0]} — ${st.stores[1]} Computer`;
  endCardBtn.textContent = 'Play again';
  const levelIdx = Math.max(0, DIFFICULTIES.findIndex((d) => d.id === difficulty));
  const level = DIFFICULTIES[levelIdx];
  endCardOpponentEl.textContent = `Computer — Level ${levelIdx + 1} · ${level.name}`;
  endCardStatsEl.textContent = `Captures ${matchCaptures} · Relays ${matchRelays}`;
  endCardCodeEl.textContent = challengeCode(currentSeed, difficulty);
  endCardFallbackEl.classList.add('hidden');
  endCardFallbackEl.value = '';
  endCardCopyMsgEl.textContent = '';
  endCardEl.classList.remove('hidden');
}

function playOutcomeSound() {
  if (st.winner === 0) sound.win();
  else if (st.winner === 1 && !attractMode) sound.loss();
  else sound.uiClick();
}

// ---------- Camera / rendering ----------
const clock = new THREE.Clock();
let establishing = true;
let establishStart = performance.now();
let cameraPush = 0;
let shakeAmount = 0;
const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function updateCamera(now, dt) {
  const targetZ = (st.current === 0 ? L.nearRowZ : L.farRowZ) * 0.55;
  cameraPush = lerp(cameraPush, targetZ, 1 - Math.pow(0.002, dt));
  const homePos = world.homePos, homeLook = world.homeLook;
  let cx = homePos.x, cy = homePos.y, cz = homePos.z, lookZ = homeLook.z;
  if (establishing && !reduced) {
    const t = Math.min(1, (now - establishStart) / 2500);
    const e = 1 - Math.pow(1 - t, 3);
    cx = lerp(homePos.x + 1.6, cx, e);
    cy = lerp(homePos.y + 3.0, cy, e);
    cz = lerp(homePos.z + 4.2, cz, e);
    lookZ = lerp(homeLook.z + 1.5, lookZ, e);
    if (t >= 1) establishing = false;
  }
  world.camera.position.set(cx, cy, cz + cameraPush * 0.30);
  world.camera.lookAt(0, 0.42, lookZ + cameraPush * 0.24);
  if (shakeAmount > 0.002) {
    shakeAmount *= Math.exp(-5.2 * dt);
    const a = shakeAmount;
    world.camera.position.x += (Math.sin(now * 0.085) * 0.55 + Math.sin(now * 0.031) * 0.45) * a;
    world.camera.position.y += (Math.sin(now * 0.11) * 0.55) * a * 0.55;
    world.camera.lookAt(0, 0.42, lookZ + cameraPush * 0.24);
  }
}

function lerp(a, b, t) { return a + (b - a) * t; }
function setShake(a) { shakeAmount = Math.max(shakeAmount, a); }

function updateSmoke(now) {
  const t = now * 0.001;
  world.smoke.position.y = L.tableTopY + 0.90 + Math.sin(t * 0.9) * 0.05;
  world.smoke.material.opacity = 0.22 + Math.sin(t * 1.25) * 0.07;
  world.smoke.rotation.y = 0.6 + Math.sin(t * 0.55) * 0.28;
  world.smoke2.position.y = L.tableTopY + 0.90 + Math.sin(t * 0.8 + 2.1) * 0.05;
  world.smoke2.material.opacity = 0.20 + Math.sin(t * 1.1 + 1.2) * 0.07;
  world.smoke2.rotation.y = -1.1 + Math.cos(t * 0.7) * 0.28;
}

let _legalCache = null;
let _legalCacheVersion = -1;
function _legal() {
  if (_legalCacheVersion !== stateVersion) {
    _legalCache = legalMoves(st);
    _legalCacheVersion = stateVersion;
  }
  return _legalCache;
}

function updateGlow() {
  const legal = _legal();
  const humanTurn = st.current === 0 && !attractMode && !st.over && gameStarted;
  for (let i = 0; i < 12; i++) {
    const mesh = world.glowMeshes[i];
    const show = humanTurn && legal.includes(i);
    mesh.material.opacity = lerp(mesh.material.opacity, show ? 0.30 : 0.0, 0.16);
    mesh.visible = mesh.material.opacity > 0.01;
  }
}

let _ghostCache = { pit: -1, version: -1, preview: null, dests: null };
function updateGhost() {
  for (const g of world.ghostMeshes) g.visible = false;
  const humanTurn = st.current === 0 && !attractMode && !st.over && gameStarted;
  if (!humanTurn) return;
  const pit = pressState.pit;
  if (pit < 0) return;
  const legal = _legal();
  if (!legal.includes(pit)) return;
  if (_ghostCache.pit !== pit || _ghostCache.version !== stateVersion) {
    const preview = previewMove(st, pit);
    const dests = preview && preview.sows ? [...new Set(preview.sows.map((s) => s.to))] : null;
    _ghostCache = { pit, version: stateVersion, preview, dests };
  }
  const preview = _ghostCache.preview;
  if (!preview || !preview.sows) return;
  const dests = _ghostCache.dests;
  if (!dests) return;
  let gi = 0;
  const wobble = Math.sin(performance.now() * 0.009) * 0.10;
  for (const d of dests) {
    if (gi >= world.ghostMeshes.length) break;
    const pos = world.pitPosition(d, _scratchPos);
    const ghost = world.ghostMeshes[gi++];
    ghost.visible = true;
    ghost.position.set(pos.x, L.boardY + 0.13, pos.z);
    ghost.material.opacity = 0.24 + wobble;
  }
}

const _labelCache = [];
for (let i = 0; i < 12; i++) _labelCache.push({ x: NaN, y: NaN });
const _storeCache = [{ x: -9999, y: -9999 }, { x: -9999, y: -9999 }];
function updateLabels() {
  const shownBoard = display.shown.board;
  const shownStores = display.shown.stores;
  const W = container.clientWidth, H = container.clientHeight;
  for (let i = 0; i < 12; i++) {
    const t = String(shownBoard[i]);
    if (pitLabels[i].textContent !== t) pitLabels[i].textContent = t;
    const pos = world.pitPosition(i, _scratchPos);
    _v3.set(pos.x, L.boardY, pos.z).project(world.camera);
    const x = (_v3.x * 0.5 + 0.5) * W;
    const y = (-_v3.y * 0.5 + 0.5) * H;
    const dy = i < 6 ? 28 : -34;
    const cache = _labelCache[i];
    if (Math.abs(cache.x - x) < 0.5 && Math.abs(cache.y - y) < 0.5) continue;
    cache.x = x; cache.y = y;
    pitLabels[i].style.transform = `translate(-50%,-50%) translate(${x}px, ${y + dy}px)`;
  }
  _v3.set(0, L.tableTopY + 0.26, L.storeZ).project(world.camera);
  const x0 = (_v3.x * 0.5 + 0.5) * W;
  const y0 = (-_v3.y * 0.5 + 0.5) * H;
  _v3.set(0, L.tableTopY + 0.26, -L.storeZ).project(world.camera);
  const x1 = (_v3.x * 0.5 + 0.5) * W;
  const y1 = (-_v3.y * 0.5 + 0.5) * H;
  const t0 = String(shownStores[0]);
  if (storeLabel0.textContent !== t0) storeLabel0.textContent = t0;
  const t1 = String(shownStores[1]);
  if (storeLabel1.textContent !== t1) storeLabel1.textContent = t1;
  if (Math.abs(_storeCache[0].x - x0) > 0.5 || Math.abs(_storeCache[0].y - y0) > 0.5) {
    _storeCache[0].x = x0; _storeCache[0].y = y0;
    storeLabel0.style.transform = `translate(-50%,-50%) translate(${x0}px, ${y0}px)`;
    playerTag0.style.transform = `translate(-50%,-50%) translate(${x0}px, ${y0 + 24}px)`;
  }
  if (Math.abs(_storeCache[1].x - x1) > 0.5 || Math.abs(_storeCache[1].y - y1) > 0.5) {
    _storeCache[1].x = x1; _storeCache[1].y = y1;
    storeLabel1.style.transform = `translate(-50%,-50%) translate(${x1}px, ${y1}px)`;
    playerTag1.style.transform = `translate(-50%,-50%) translate(${x1}px, ${y1 - 32}px)`;
  }
}

// ---------- Input ----------
const pressState = { active: false, pit: -1 };

function pitScreenPos(pit) {
  world.camera.updateMatrixWorld();
  const pos = world.pitPosition(pit);
  _v3.set(pos.x, L.boardY, pos.z).project(world.camera);
  return { x: (_v3.x * 0.5 + 0.5) * container.clientWidth, y: (-_v3.y * 0.5 + 0.5) * container.clientHeight };
}

function pitAtScreen(x, y) {
  let best = -1, bestDist = Infinity;
  for (let i = 0; i < 12; i++) {
    const p = pitScreenPos(i);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < Math.min(bestDist, 48)) { bestDist = d; best = i; }
  }
  return best;
}

function onPointerDown(e) {
  sound.ensure();
  sound.resume();
  const rec = container.getBoundingClientRect();
  const x = e.clientX - rec.left;
  const y = e.clientY - rec.top;
  const pit = pitAtScreen(x, y);
  pressState.active = true;
  pressState.pit = pit;

  if (attractMode) {
    stopAttract();
    gameStarted = true;
    hideTitleScreen();
    clearTimeout(titleTimer);
    return;   // first human tap only cancels attract — no move
  }

  if (tutorial.active) {
    handleTutorialTap(pit);
    return;
  }

  if (!gameStarted) {
    gameStarted = true;
    hideTitleScreen();
  }
  clearTimeout(titleTimer);

  if (pit >= 0 && !st.over) {
    if (st.current === 0) {
      doHumanMove(pit);
    }
  }
}

function onPointerMove(e) {
  const rec = container.getBoundingClientRect();
  const x = e.clientX - rec.left;
  const y = e.clientY - rec.top;
  pressState.pit = pitAtScreen(x, y);
}

function onPointerUp() { pressState.active = false; pressState.pit = -1; }

function doHumanMove(pit) {
  const ok = performMove(pit, 0);
  if (ok) {
    if (!st.over) scheduleComputer();
  }
}

// ---------- Buttons ----------
playBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); sound.uiClick(); startRealGame(); });

titleScreenEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return; // buttons manage themselves
  if (e.target.closest('#challenge-form')) return; // form manages itself
  sound.ensure(); sound.resume();
  // tutorial dismissed — no game change
  if (attractMode) { stopAttract(); }
  hideTitleScreen();
  gameStarted = true;
  clearTimeout(titleTimer);
});
titleScreenEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#difficulty-bar button')) return;
  clearTimeout(titleTimer);
});
restartBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); sound.uiClick(); if (tutorial.active) endTutorial(); stopAttract(); gameStarted = true; resetGame(Math.floor(Math.random() * 100000) + 1); });

// --- Learn / Watch / challenge code ---
learnBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); startTutorial(0); });
watchBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); sound.uiClick(); startAttract(); });

challengeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  e.stopPropagation();
  sound.ensure(); sound.resume(); sound.uiClick();
  const parsed = parseChallenge(challengeInput.value);
  if (!parsed) {
    challengeMsg.textContent = 'Enter a code like GEBETA-2026-neighbour.';
    return;
  }
  const level = DIFFICULTIES.find((d) => d.id === parsed.levelId);
  if (!level) {
    challengeMsg.textContent = 'That level is not known — try newcomer, neighbour or elder.';
    return;
  }
  startChallenge(parsed.seed, parsed.levelId);
});

function startChallenge(seed, levelId) {
  stopAttract();
  hideTitleScreen();
  gameStarted = true;
  clearTimeout(titleTimer);
  tutorial.stop();
  tutorialCaptionEl.classList.add('hidden');
  tutorialPanelEl.classList.add('hidden');
  setDifficulty(levelId);
  resetGame(seed, { vsComputer: true });
  challengeMsg.textContent = '';
}

// --- Tutorial panel buttons ---
tutorialBackBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); tutorialBack(); });
tutorialSkipBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); tutorialSkip(); });
tutorialNextBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); tutorialNext(); });

// --- End card: copy / save image ---
endCardCopyBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  sound.ensure(); sound.uiClick();
  const code = challengeCode(currentSeed, difficulty);
  const text = shareText({ winner: st.winner, captures: matchCaptures, relays: matchRelays, code });
  const res = await copyText(text);
  if (res.ok) {
    endCardCopyMsgEl.textContent = 'Copied to clipboard.';
    endCardFallbackEl.classList.add('hidden');
  } else {
    endCardFallbackEl.value = text;
    endCardFallbackEl.classList.remove('hidden');
    endCardCopyMsgEl.textContent = 'Clipboard refused — select and copy the text below.';
    endCardFallbackEl.focus();
    endCardFallbackEl.select();
  }
});

endCardSaveBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  sound.ensure(); sound.uiClick();
  const winner = st.winner;
  const levelIdx = Math.max(0, DIFFICULTIES.findIndex((d) => d.id === difficulty));
  const level = DIFFICULTIES[levelIdx];
  const resultTxt = winner === 0 ? 'You win' : winner === 1 ? 'Computer wins' : 'A draw';
  const code = challengeCode(currentSeed, difficulty);
  try {
    await downloadEndCardPng({
      result: resultTxt,
      score: `You ${st.stores[0]} — ${st.stores[1]} Computer`,
      opponentLine: `Computer · Level ${levelIdx + 1} · ${level.name}`,
      statsLine: `Captures ${matchCaptures} · Relays ${matchRelays}`,
      code,
      filename: `gebeta-${resultTxt.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
    });
    endCardCopyMsgEl.textContent = 'Image downloaded.';
  } catch (err) {
    endCardCopyMsgEl.textContent = 'Could not save image — try again.';
  }
});
muteBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); const m = sound.toggle(); updateMuteBtn(); });
voiceBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); speakEnabled = !speakEnabled; updateSpeakFlag(); sound.uiClick(); });
endCardBtn.addEventListener('click', (e) => { e.stopPropagation(); sound.ensure(); sound.uiClick(); stopAttract(); gameStarted = true; resetGame(Math.floor(Math.random() * 100000) + 1); scheduleComputer(); });

function updateMuteBtn() { muteBtn.textContent = sound.muted ? 'Sound on' : 'Sound off'; }
function updateSpeakFlag() {
  voiceBtn.textContent = speakEnabled ? 'Voice on' : 'Voice off';
  voiceBtn.classList.toggle('selected', speakEnabled);
}

// ---------- Difficulty bar ----------
function buildDifficultyBar() {
  difficultyBar.innerHTML = '';
  for (const d of DIFFICULTIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = d.id;
    b.innerHTML = `<strong>${d.name}</strong><span>${d.character}</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      sound.ensure(); sound.uiClick();
      setDifficulty(d.id);
    });
    difficultyBar.appendChild(b);
  }
  updateDifficultyBar();
}

function updateDifficultyBar() {
  difficultyBar.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('selected', b.dataset.id === difficulty);
  });
}

function setDifficulty(id) {
  const d = DIFFICULTIES.find((x) => x.id === id);
  if (!d) return false;
  difficulty = id;
  updateDifficultyBar();
  return true;
}

// ---------- Test hooks ----------
window.__display = display;
window.__game = {
  state: st,
  legalMoves() { noteGameCall(); return legalMoves(st); },
  play(pit) {
    noteGameCall();
    const wasAttract = attractMode;
    if (wasAttract) { stopAttract(); gameStarted = true; hideTitleScreen(); }
    if (!gameStarted) { gameStarted = true; hideTitleScreen(); }
    const ok = performMove(pit, st.current);
    if (ok) {
      if (!st.over && !attractMode && vsComputer) scheduleComputer();
    }
    return ok;
  },
  reset(seedValue, opts) {
    noteGameCall();
    stopAttract();
    const seed = (seedValue === undefined ? currentSeed : seedValue) | 0;
    resetGame(seed, { vsComputer: opts && opts.vsComputer !== undefined ? opts.vsComputer : true });
    gameStarted = true;
    hideTitleScreen();
    updateDifficultyBar();
    return true;
  },
  pitScreenPos(pit) { noteGameCall(); return pitScreenPos(pit); },
  renderedCounts() { noteGameCall(); return display.renderedCounts(); },
  idle() { noteGameCall(); return display.idle(); },
  difficulties: DIFFICULTIES.map((d) => ({ id: d.id, name: d.name })),
  setDifficulty(id) { noteGameCall(); return setDifficulty(id); },
  aiMove() {
    noteGameCall();
    const localRng = mulberry32(currentSeed ^ 0xABCDEF);
    return aiMoveFor(difficulty, st, localRng);
  },
  attract(on) {
    noteGameCall();
    if (on) { startAttract(); return true; }
    stopAttract();
    gameStarted = true;
    hideTitleScreen();
    if (st.over) { resetGame(currentSeed, { vsComputer: true }); }
    return false;
  }
};

// ---------- Render loop ----------
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  const now = performance.now();
  const depth = display.pendingJobs();
  const baseSpeed = depth > 1 ? Math.min(12, 1 + (depth - 1) * 2.2) : 1;
  display.update(dt, baseSpeed);
  updateCamera(now, dt);
  updateLabels();
  tutorialUpdate();
  updateSmoke(now);
  updateGlow();
  updateGhost();
  world.renderer.render(world.scene, world.camera);
  requestAnimationFrame(frame);
}

// ---------- Init ----------
buildDifficultyBar();
updateMuteBtn();
updateSpeakFlag();
updateDifficultyBar();
resetGame(2026, { vsComputer: true });

titleTimer = setTimeout(() => {
  if (!gameStarted && !attractMode) {
    startAttract();
  }
}, 30000);

// Replay a challenge from the URL: ?challenge=GEBETA-<seed>-<levelId>
try {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('challenge');
  if (code) {
    const parsed = parseChallenge(code);
    const level = parsed && DIFFICULTIES.find((d) => d.id === parsed.levelId);
    if (parsed && level) {
      startChallenge(parsed.seed, parsed.levelId);
    }
  }
} catch (e) { /* no challenge in URL */ }

container.addEventListener('pointerdown', onPointerDown);
container.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerUp);

requestAnimationFrame(frame);
