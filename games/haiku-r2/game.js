// Controller: game state, moves, commentary, computer turns, attract mode, input, camera, labels,
// and the window.__game test hooks.
import * as THREE from './vendor/three.module.min.js';
import { startBoard, sow, settle, legalMoves, winnerOf } from './rules.js';
import { DIFFICULTIES, chooseMove } from './ai.js';
import { commentaryLine, mover, publishCommentary } from './commentary.js';
import * as sound from './sound.js';
import { createWorld, pitLocal, storeLocal } from './scene.js';
import { createDisplay } from './display.js';
import { LESSONS, hintFor } from './tutorial.js';
import { challengeCode, parseChallenge, shareText, drawCard } from './share.js';

const ATTRACT_LEVEL = 'neighbour';
const ATTRACT_LINE = 'The computer plays both sides. Sit back and watch the furrow.';
const AI_DELAY = 600;
const ATTRACT_PACE = 1600;
const ATTRACT_RESTART = 5000;
const AUTO_ATTRACT = 30000;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = (id) => document.getElementById(id);

// The live state object. Mutated in place, never replaced.
const state = { board: startBoard(), stores: [0, 0], current: 0, over: false, winner: null };

let seedNo = 1;
let commentRng = mulberry(1);
let ply = 0;
let level = 'neighbour';
let vsComputer = true;
let attractOn = false;
let titleOn = true;
let touched = false;
let voiceOn = false;
let gameLevel = 'neighbour';
let stats = { captures: [0, 0], relays: [0, 0] };
let card = null;
let tutOn = false;
let tutAt = 0;
let tutSolved = false;
let tutWaiting = false;
let aiTimer = null;
let restartTimer = null;
let captionTimer = null;
let autoTimer = null;
let stateVersion = 0;
let hoverPit = null;
let previewPits = [];
let previewKey = '';
let shakeUntil = 0;
let shakeAmp = 0;
let basePos = new THREE.Vector3(0, 8, 6);
const look = new THREE.Vector3(0, -0.1, 0);
const want = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const startT = performance.now();

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const stage = $('stage');
const canvas = $('scene');

// The menu and controls are wired before the 3D world, so they still work if WebGL is missing.
buildTitle();
wireControls();
setLevel(level);

const scene = createWorld(canvas);
const disp = createDisplay(scene, { onStart, onEnd });

// ---- DOM: count labels (12 pits, then 2 stores) ----
const labelsEl = $('labels');
const labels = [];
for (let k = 0; k < 14; k++) {
  const el = document.createElement('div');
  el.className = k < 12 ? 'count pit' : 'count store';
  labelsEl.appendChild(el);
  labels.push({ el, shown: -1 });
}

// ---- Camera fit, resize ----
function resize() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (!w || !h) return;
  scene.renderer.setSize(w, h, false);
  scene.fit(w / h, h > w);
  basePos.copy(scene.camera.position);
}
new ResizeObserver(resize).observe(stage);
window.addEventListener('resize', resize);

// Board-local point to CSS px on the canvas.
function screenOf(local, out) {
  tmpV.set(local.x, local.y ?? 0, local.z);
  tmpV.applyMatrix4(scene.world.matrixWorld).project(scene.camera);
  const r = canvas.getBoundingClientRect();
  out.x = (tmpV.x + 1) / 2 * r.width;
  out.y = (1 - tmpV.y) / 2 * r.height;
  return out;
}

const pitScreen = Array.from({ length: 12 }, () => ({ x: 0, y: 0 }));
const centreScreen = { x: 0, y: 0 };

function pitPoint(p) {
  const l = pitLocal(p);
  return { x: l.x, y: 0, z: l.z };
}

function pitAtClient(cx, cy) {
  const r = canvas.getBoundingClientRect();
  const x = cx - r.left;
  const y = cy - r.top;
  let best = -1;
  let bd = Infinity;
  for (let p = 0; p < 12; p++) {
    screenOf(pitPoint(p), pitScreen[p]);
    const d = Math.hypot(pitScreen[p].x - x, pitScreen[p].y - y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  if (best < 0) return null;
  let spacing = Infinity;
  for (let q = 0; q < 12; q++) {
    if (q === best) continue;
    spacing = Math.min(spacing, Math.hypot(pitScreen[q].x - pitScreen[best].x, pitScreen[q].y - pitScreen[best].y));
  }
  return bd <= 0.5 * spacing ? best : null;
}

// ---- Captions, speech ----
function showCaption(text) {
  const el = $('caption');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => el.classList.remove('show'), 4200);
}

function speak(text) {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  const voices = window.speechSynthesis.getVoices();
  const v = voices.find((x) => /^en/i.test(x.lang));
  if (!v) return;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v;
  u.lang = v.lang;
  window.speechSynthesis.speak(u);
}

// ---- Display hooks ----
function onStart(ev) {
  if (ev.caption) showCaption(ev.caption);
  if (ev.k === 'drop') sound.seedTick();
  else if (ev.k === 'pick' && ev.relay) sound.handLift();
  else if (ev.k === 'capture' || ev.k === 'sweep') sound.capture(ev.n);
}

function onEnd(ev) {
  if (ev.k === 'capture' && ev.n >= 5) {
    shakeAmp = reduced ? 0 : 0.06;
    shakeUntil = performance.now() + 400;
  }
  if (ev.k === 'note' && ev.endCard) showEndCard();
}

function showEndCard() {
  if (tutOn) return;
  const w = state.winner;
  const a = state.stores[0];
  const b = state.stores[1];
  const title = w === null ? 'A draw' : attractOn ? (w === 0 ? 'Left hand wins' : 'Right hand wins') : w === 0 ? 'You win' : 'The computer wins';
  const opp = levelName(gameLevel);
  card = {
    result: title,
    a,
    b,
    opp,
    levelId: gameLevel,
    seed: seedNo,
    captures: stats.captures.slice(),
    relays: stats.relays.slice(),
    code: challengeCode(seedNo, gameLevel),
  };
  $('endTitle').textContent = title;
  $('endScore').textContent = `${a} : ${b}`;
  $('endOpp').textContent = `Opponent: ${opp}, level ${gameLevel}`;
  $('endCounts').textContent = `Captures: you ${card.captures[0]}, computer ${card.captures[1]}. Relays: you ${card.relays[0]}, computer ${card.relays[1]}.`;
  $('endCode').textContent = card.code;
  $('shareBox').hidden = attractOn;
  $('shareText').hidden = true;
  $('shareMsg').textContent = '';
  $('endcard').classList.add('show');
  if (attractOn) sound.uiClick();
  else if (w === 0) sound.win();
  else if (w === 1) sound.loss();
  else sound.uiClick();
}

function hideEndCard() {
  $('endcard').classList.remove('show');
}

// ---- Title ----
function hideTitle() {
  if (!titleOn) return;
  titleOn = false;
  $('title').classList.add('hidden');
}

function showTitle() {
  titleOn = true;
  $('title').classList.remove('hidden');
}

// ---- HUD ----
function levelName(id) {
  const d = DIFFICULTIES.find((x) => x.id === id);
  return d ? d.name : id;
}

function updateHud() {
  let turn;
  if (state.over) turn = 'Game over';
  else if (tutOn) turn = 'Learning the sowing';
  else if (attractOn) turn = 'Demo: computer against computer';
  else if (state.current === 0) turn = 'Your sowing';
  else turn = 'The computer is sowing';
  $('hudTurn').textContent = turn;
  $('hudScore').textContent = `You ${state.stores[0]} : ${state.stores[1]} Computer`;
  $('hudLevel').textContent = tutOn ? 'Learn' : attractOn ? 'Demo' : levelName(level);
  const d = DIFFICULTIES.find((x) => x.id === level);
  $('levelLine').textContent = tutOn ? '' : attractOn ? ATTRACT_LINE : d ? `${d.name}: ${d.line}` : '';
}

function setLevel(id) {
  const d = DIFFICULTIES.find((x) => x.id === id);
  if (!d) return false;
  level = id;
  $('levelSelect').value = id;
  updateHud();
  return true;
}

// ---- Game flow ----
function stopAI() {
  clearTimeout(aiTimer);
  aiTimer = null;
}

function scheduleAI(ms) {
  clearTimeout(aiTimer);
  aiTimer = setTimeout(aiTurn, ms);
}

function aiTurn() {
  aiTimer = null;
  if (state.over || tutOn) return;
  if (!attractOn && !(vsComputer && state.current === 1)) return;
  const lv = attractOn ? ATTRACT_LEVEL : level;
  doMove(chooseMove(lv, state.board, state.stores, state.current, seedNo, ply));
}

// Puts the given position on the board and the display, with player 0 to move.
function setPosition(board, storeCounts) {
  for (let i = 0; i < 12; i++) state.board[i] = board[i];
  state.stores[0] = storeCounts[0];
  state.stores[1] = storeCounts[1];
  state.current = 0;
  state.over = false;
  state.winner = null;
  hoverPit = null;
  previewPits = [];
  previewKey = '';
  disp.placeAll(state.board, state.stores);
  hideEndCard();
  stateVersion++;
  updateHud();
}

function newGame(seed) {
  seedNo = seed | 0;
  commentRng = mulberry(seedNo);
  ply = 0;
  gameLevel = level;
  stats = { captures: [0, 0], relays: [0, 0] };
  const b = startBoard();
  setPosition(b, [0, 0]);
}

function cancelModes() {
  stopAI();
  clearTimeout(restartTimer);
  attractOn = false;
  tutOn = false;
  tutWaiting = false;
  $('tutorial').hidden = true;
  hideTitle();
}

// One move: state changes now, the display plays the events back, commentary is dispatched now.
function doMove(pit) {
  const mv = state.current;
  const who = mover(mv, attractOn);
  const ev = [];
  const r = sow(state.board, state.stores, mv, pit, ev);
  const endedNow = settle(state.board, state.stores, ev);
  state.current = 1 - mv;
  if (endedNow) {
    state.over = true;
    state.winner = winnerOf(state.stores);
  }
  ply++;
  stateVersion++;
  stats.relays[mv] += r.relays;
  if (ev.some((e) => e.k === 'capture')) stats.captures[mv]++;

  const pick = ev[0];
  const moveLine = commentaryLine(commentRng, 'move', Object.assign({}, who, { n: pick.n }));
  pick.caption = moveLine;
  publishCommentary('move', moveLine);
  speak(moveLine);

  if (r.relays > 0) {
    const relayEv = ev.find((e) => e.k === 'pick' && e.relay);
    const line = commentaryLine(commentRng, 'relay', r.relays);
    relayEv.caption = line;
    publishCommentary('relay', line);
    speak(line);
  }
  const capEv = ev.find((e) => e.k === 'capture');
  if (capEv) {
    const line = commentaryLine(commentRng, 'capture', { who: who.who, s: who.s, c: capEv.n });
    capEv.caption = line;
    publishCommentary('capture', line);
    speak(line);
  }
  if (state.over) {
    const w = state.winner;
    let result;
    if (w === null) result = 'A draw, and a fine one.';
    else if (attractOn) result = w === 0 ? 'The left hand takes it.' : 'The right hand takes it.';
    else result = w === 0 ? 'Well sown, you take it.' : 'The computer takes this one. Sow again!';
    const line = commentaryLine(commentRng, 'gameover', {
      a: state.stores[0],
      b: state.stores[1],
      result,
    });
    ev.push({ k: 'note', endCard: true, caption: line });
    publishCommentary('gameover', line);
    speak(line);
  }
  disp.enqueue(ev);
  updateHud();

  if (state.over) {
    if (attractOn) restartTimer = setTimeout(attractNextGame, ATTRACT_RESTART);
  } else if (attractOn) {
    scheduleAI(ATTRACT_PACE);
  } else if (vsComputer && state.current === 1 && !tutOn) {
    scheduleAI(AI_DELAY);
  }
}

// Attract mode: a fresh game with the demo still running.
function attractNextGame() {
  if (!attractOn) return;
  newGame(seedNo + 1);
  scheduleAI(900);
}

function legalNow(pit) {
  return !state.over && Number.isInteger(pit) && legalMoves(state.board, state.current).includes(pit);
}

// The first human tap ends attract mode and any title, then plays as usual.
// In a lesson the tap is the lesson's input, so it goes to the lesson instead.
function humanTap(pit) {
  if (tutOn) {
    tutorialTap(pit);
    return;
  }
  if (attractOn) setAttract(false);
  hideTitle();
  if (state.current !== 0 || !legalNow(pit)) return;
  doMove(pit);
}

// True when no animation is pending and the display shows `state` exactly.
function isIdle() {
  if (disp.busy()) return false;
  for (let i = 0; i < 12; i++) if (disp.view.board[i] !== state.board[i]) return false;
  return disp.view.stores[0] === state.stores[0] && disp.view.stores[1] === state.stores[1];
}

// ---- Tutorial: staged positions, solved with the player's own taps ----
function tutorialShow() {
  const L = LESSONS[tutAt];
  tutSolved = false;
  tutWaiting = false;
  setPosition(L.board, L.stores);
  $('tutStep').textContent = `Lesson ${tutAt + 1} of ${LESSONS.length}`;
  $('tutTitle').textContent = L.title;
  $('tutText').textContent = L.intro;
  $('tutHint').textContent = '';
  $('tutNext').textContent = tutAt === LESSONS.length - 1 ? 'Finish' : 'Next';
  $('tutNext').hidden = true;
}

function startTutorial() {
  cancelModes();
  tutOn = true;
  tutAt = 0;
  $('tutorial').hidden = false;
  tutorialShow();
}

// Back and Skip move one lesson; leaving the last lesson or the first one returns to the title screen.
function tutorialGo(step) {
  const to = tutAt + step;
  if (to < 0 || to >= LESSONS.length) {
    cancelModes();
    newGame(Math.floor(Math.random() * 1000000));
    showTitle();
    return;
  }
  tutAt = to;
  tutorialShow();
}

function tutorialTap(pit) {
  const L = LESSONS[tutAt];
  if (tutWaiting) return;
  if (tutSolved) {
    $('tutHint').textContent = 'This one is solved. Press Next to go on.';
    return;
  }
  if (pit !== L.target || !legalNow(pit)) {
    $('tutHint').textContent = hintFor(pit, state.board);
    return;
  }
  $('tutHint').textContent = '';
  tutWaiting = true;
  doMove(pit);
}

// The explanation waits for the display to catch up with the move, not for a timer.
function tutorialCheck() {
  if (!tutWaiting || !isIdle()) return;
  tutWaiting = false;
  tutSolved = true;
  $('tutText').textContent = LESSONS[tutAt].done;
  $('tutNext').hidden = false;
}

function setAttract(on) {
  if (on) {
    attractOn = true;
    hideTitle();
    stopAI();
    newGame(Math.floor(Math.random() * 1000000));
    showCaption('The computer plays both sides, on both rows. Watch it go.');
    scheduleAI(900);
  } else {
    if (!attractOn) return;
    attractOn = false;
    clearTimeout(restartTimer);
    stopAI();
    if (state.over) newGame(seedNo + 1);
    else if (vsComputer && state.current === 1) scheduleAI(AI_DELAY);
  }
  updateHud();
}

// Any input (or __game call) stops the automatic demo from starting by itself.
function markInput() {
  touched = true;
  clearTimeout(autoTimer);
}

// ---- Hover preview: where the seeds would go, relays included ----
function updatePreview() {
  const key = `${hoverPit}:${stateVersion}`;
  if (key === previewKey) return;
  previewKey = key;
  previewPits = [];
  if (hoverPit === null || state.over || attractOn || state.current !== 0) return;
  if (!legalNow(hoverPit)) return;
  const b = state.board.slice();
  const s = state.stores.slice();
  const ev = [];
  sow(b, s, 0, hoverPit, ev);
  for (const e of ev) if (e.k === 'drop' && !previewPits.includes(e.pit)) previewPits.push(e.pit);
}

// ---- Per-frame: rings, labels, camera, smoke ----
function updateRings(now) {
  updatePreview();
  const myTurn = !state.over && state.current === 0 && !attractOn && !tutOn;
  const tutPit = tutOn && !tutSolved && !tutWaiting ? LESSONS[tutAt].target : -1;
  for (let p = 0; p < 12; p++) {
    const ring = scene.rings[p];
    let op = 0;
    if (previewPits.includes(p)) op = 0.7;
    else if (p === tutPit) op = 0.5 + 0.3 * Math.sin(now * 0.006);
    else if (myTurn && state.board[p] > 0) op = 0.26 + 0.12 * Math.sin(now * 0.004);
    ring.material.opacity = op;
    ring.material.color.setHex(previewPits.includes(p) ? 0xffa64d : 0xffd27a);
  }
}

function updateLabels() {
  const cx = centreScreen;
  screenOf({ x: 0, y: 0, z: 0 }, cx);
  for (let k = 0; k < 14; k++) {
    const isPit = k < 12;
    const value = isPit ? disp.view.board[k] : disp.view.stores[k - 12];
    const L = labels[k];
    const local = isPit ? pitLocal(k) : storeLocal(k - 12);
    const s = screenOf({ x: local.x, y: 0, z: local.z }, { x: 0, y: 0 });
    let dx = s.x - cx.x;
    let dy = s.y - cx.y;
    const len = Math.hypot(dx, dy) || 1;
    const off = isPit ? 34 : 0;
    const x = s.x + (dx / len) * off;
    const y = s.y + (dy / len) * off;
    L.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    if (value !== L.shown) {
      L.shown = value;
      L.el.textContent = String(value);
      L.el.classList.remove('pop');
      void L.el.offsetWidth;
      L.el.classList.add('pop');
    }
  }
}

function updateCamera(now) {
  const cam = scene.camera;
  const t = (now - startT) / 1000;
  let scale = 1;
  if (!reduced) {
    const u = Math.min(1, t / 3.5);
    scale = 1 + 0.5 * Math.pow(1 - u, 3);
  }
  // Gentle push toward the active row.
  const activeZ = state.current === 0 ? 0.25 : -0.25;
  want.set(0, -0.1, reduced ? 0 : activeZ).applyAxisAngle(tmpV.set(0, 1, 0), scene.world.rotation.y);
  look.lerp(want, 0.03);
  cam.position.copy(basePos).multiplyScalar(scale);
  if (now < shakeUntil) {
    cam.position.x += (Math.random() - 0.5) * shakeAmp;
    cam.position.y += (Math.random() - 0.5) * shakeAmp;
  }
  cam.lookAt(look);
  cam.updateMatrixWorld();
}

function updateSmoke(now) {
  const sm = scene.smoke;
  for (let i = 0; i < sm.length; i++) {
    const f = (now / 9000 + i / sm.length) % 1;
    const sp = sm[i];
    sp.position.set(-5.3 + Math.sin(f * 6 + i) * 0.12, -0.2 + f * 1.6, 1.4);
    sp.scale.setScalar(0.4 + f * 0.8);
    sp.material.opacity = 0.16 * Math.sin(Math.PI * f);
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  disp.update(performance.now());
  tutorialCheck();
  updateRings(now);
  updateCamera(now);
  updateSmoke(now);
  updateLabels();
  scene.renderer.render(scene.scene, scene.camera);
}

// ---- Title screen: level cards and Play ----
function buildTitle() {
  const box = $('levelCards');
  for (const d of DIFFICULTIES) {
    const b = document.createElement('button');
    b.className = 'card';
    b.dataset.id = d.id;
    b.innerHTML = `<strong></strong><span></span>`;
    b.querySelector('strong').textContent = d.name;
    b.querySelector('span').textContent = d.line;
    b.addEventListener('click', () => {
      markInput();
      setLevel(d.id);
      sound.uiClick();
    });
    box.appendChild(b);
  }
  const sel = $('levelSelect');
  for (const d of DIFFICULTIES) {
    const o = document.createElement('option');
    o.value = d.id;
    o.textContent = d.name;
    sel.appendChild(o);
  }
  sel.addEventListener('change', () => {
    markInput();
    setLevel(sel.value);
  });
}

// Plays a challenge code as the exact game it names: same seed, same level. False if the text is not a code.
function startChallenge(text) {
  const ch = parseChallenge(text, DIFFICULTIES.map((d) => d.id));
  if (!ch) return false;
  cancelModes();
  setLevel(ch.levelId);
  newGame(ch.seed);
  return true;
}

async function copyShare() {
  const text = shareText(card);
  try {
    await navigator.clipboard.writeText(text);
    $('shareMsg').textContent = 'Copied. Paste it anywhere.';
  } catch (e) {
    // The clipboard refused: show the text, selected, for copying by hand.
    const box = $('shareText');
    box.value = text;
    box.hidden = false;
    box.focus();
    box.select();
    $('shareMsg').textContent = 'The clipboard refused. The text is selected: copy it yourself.';
  }
}

async function saveImage() {
  const c = document.createElement('canvas');
  await drawCard(c, card);
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `gebeta-${card.seed}-${card.levelId}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

function wireControls() {
  $('playBtn').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    hideTitle();
    cancelModes();
    newGame(Math.floor(Math.random() * 1000000));
  });
  $('learnBtn').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    startTutorial();
  });
  $('watchBtn').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    cancelModes();
    setAttract(true);
  });
  const codeIn = $('codeIn');
  const playCode = () => {
    markInput();
    sound.uiClick();
    const ok = startChallenge(codeIn.value);
    $('codeMsg').textContent = ok ? '' : 'That is not a challenge code. It looks like GEBETA-123456-elder.';
  };
  $('codeBtn').addEventListener('click', playCode);
  codeIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') playCode();
  });
  $('tutBack').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    tutorialGo(-1);
  });
  $('tutSkip').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    tutorialGo(1);
  });
  $('tutNext').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    tutorialGo(1);
  });
  $('copyBtn').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    copyShare();
  });
  $('saveBtn').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    saveImage();
  });
  $('newBtn').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    cancelModes();
    newGame(Math.floor(Math.random() * 1000000));
  });
  $('againBtn').addEventListener('click', () => {
    markInput();
    sound.uiClick();
    hideEndCard();
    if (attractOn) attractNextGame();
    else {
      cancelModes();
      newGame(Math.floor(Math.random() * 1000000));
    }
  });
  const mute = $('muteBtn');
  const paintMute = () => (mute.textContent = `Sound: ${sound.isMuted() ? 'off' : 'on'}`);
  paintMute();
  mute.addEventListener('click', () => {
    markInput();
    sound.setMuted(!sound.isMuted());
    paintMute();
    sound.uiClick();
  });
  const voice = $('voiceBtn');
  voice.addEventListener('click', () => {
    markInput();
    voiceOn = !voiceOn;
    voice.textContent = `Voice: ${voiceOn ? 'on' : 'off'}`;
  });

  // Pointer input: a tap on a pit does what play(pit) does.
  canvas.addEventListener('pointerdown', (e) => {
    markInput();
    sound.unlock();
    const p = pitAtClient(e.clientX, e.clientY);
    hoverPit = p;
    if (p !== null) humanTap(p);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    hoverPit = pitAtClient(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerleave', () => {
    hoverPit = null;
  });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') hoverPit = null;
  });
  window.addEventListener('keydown', (e) => {
    markInput();
    sound.unlock();
    // Typing in the code box or a select must not play pits.
    if (e.target.matches('input, textarea, select')) return;
    const n = Number(e.key);
    if (n >= 1 && n <= 6) humanTap(n - 1);
  });
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(ev, () => sound.unlock(), { capture: true, passive: true });
  }
}

// ---- __game: the test hooks ----
window.__game = {
  state,
  legalMoves() {
    markInput();
    return state.over ? [] : legalMoves(state.board, state.current);
  },
  play(pit) {
    markInput();
    if (!legalNow(pit)) return false;
    hideTitle();
    if (tutOn) cancelModes();
    doMove(pit);
    return true;
  },
  reset(seed, opts) {
    markInput();
    cancelModes();
    vsComputer = !(opts && opts.vsComputer === false);
    newGame(seed);
  },
  pitScreenPos(pit) {
    markInput();
    const r = canvas.getBoundingClientRect();
    const s = screenOf(pitPoint(pit), { x: 0, y: 0 });
    return { x: r.left + s.x, y: r.top + s.y };
  },
  renderedCounts() {
    markInput();
    return { board: disp.view.board.slice(), stores: disp.view.stores.slice() };
  },
  idle() {
    markInput();
    return isIdle();
  },
  difficulties: DIFFICULTIES.map((d) => ({ id: d.id, name: d.name, line: d.line })),
  setDifficulty(id) {
    markInput();
    return setLevel(id);
  },
  aiMove() {
    markInput();
    if (state.over) return null;
    return chooseMove(level, state.board, state.stores, state.current, seedNo, ply);
  },
  attract(on) {
    markInput();
    if (on) {
      cancelModes();
      setAttract(true);
    } else {
      setAttract(false);
    }
  },
};

// ---- Start ----
newGame(seedNo);
resize();
requestAnimationFrame(frame);
// A challenge link opens that exact game. It hides the title, so the automatic demo never starts.
const challenge = new URLSearchParams(location.search).get('challenge');
if (challenge) startChallenge(challenge);
autoTimer = setTimeout(() => {
  if (!touched && titleOn) setAttract(true);
}, AUTO_ATTRACT);
