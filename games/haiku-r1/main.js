// Wiring: game state, turns, the computer's moves, attract mode, the HUD and the test API.

import { LEVELS, newGame, legalPits, applyMove, choosePit, sowTurn, makeRng } from './rules.js';
import { createBoard, tibebDataUrl } from './board.js';
import { commentate, speak, isVoiceOn, setVoiceOn } from './commentary.js';
import { sfx, unlock, seedAudio, isMuted, setMuted } from './audio.js';
import { LESSONS, showLesson, setLessonHint, hideLesson } from './tutorial.js';
import { challengeCode, parseChallenge, shareText, drawEndCard, savePng, copyText } from './share.js';

const DEFAULT_SEED = 2026;
const AUTO_ATTRACT_MS = 30000;
const AI_DELAY_MS = 900;
const DEMO_DELAY_MS = 1700;
const DEMO_NEXT_GAME_MS = 4000;
const MIDDLE_LEVEL = 1;
const WATCH_CAPTION = 'The computer is playing both sides. Tap the board to take over.';
const LEVEL_IDS = LEVELS.map((l) => l.id);

const canvas = document.getElementById('scene');
const labelLayer = document.getElementById('labels');
const board = createBoard({ canvas, labelLayer });

// The state object is live and never replaced. Its arrays are mutated in place.
const state = newGame();
let seed = DEFAULT_SEED;
let rng = makeRng(seed);
let plies = 0;
let vsComputer = true;
let levelIndex = 1;
let attractOn = false;
let touched = false;
let aiTimer = null;
let demoTimer = null;
let autoAttractTimer = null;
let gen = 0;
let captionQueue = [];
let captionTimer = null;
// null, or { i: lesson index, phase }: 'ask' waits for the right tap, 'wait' is an animation running, 'done' has the explanation.
let tut = null;
// Counts for the end card: turns with a capture, seeds captured, and relays.
let stats = { captures: 0, seeds: 0, relays: 0 };
// The facts behind the end card, for copying and saving.
let endResult = null;

// ----- helpers -----------------------------------------------------------------

// Any input ends the title screen's auto-demo. A tap also clears the hint.
function markInput() {
  touched = true;
  clearTimeout(autoAttractTimer);
}

function touch() {
  markInput();
  hideHint();
}

function level() {
  return attractOn ? LEVELS[MIDDLE_LEVEL] : LEVELS[levelIndex];
}

// The computer's random choices depend only on the seed and the ply, so aiMove() and the real move agree.
function aiRng() {
  return makeRng((seed * 7919 + plies * 104729 + 17) >>> 0);
}

function computerTurn() {
  return !state.over && (attractOn || (vsComputer && state.current === 1));
}

function sideName(p) {
  if (attractOn || !vsComputer) return p === 0 ? 'Player 1' : 'Player 2';
  return p === 0 ? 'You' : LEVELS[levelIndex].name;
}

function legalNow() {
  return state.over ? [] : legalPits(state.board, state.current);
}

// Only a person's turn shows the glow, and a lesson shows it only while it waits for the right tap.
function glowPits() {
  return computerTurn() || (tut && tut.phase !== 'ask') ? [] : legalNow();
}

// ----- captions and commentary -------------------------------------------------

// The caption slot shows a commentary line, or else the title or demo hint.
let hintText = 'Tap a pit to begin';

function paintCaption(text, isHint) {
  const el = document.getElementById('caption');
  el.textContent = text;
  el.classList.toggle('hint', isHint);
  el.classList.toggle('show', text !== '');
}

function showCaption(text) {
  paintCaption(text, false);
  const el = document.getElementById('caption');
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

function queueCaption(text) {
  captionQueue.push(text);
  if (captionQueue.length > 4) captionQueue = captionQueue.slice(-2);
  if (!captionTimer) nextCaption();
}

function nextCaption() {
  const text = captionQueue.shift();
  if (text === undefined) {
    captionTimer = null;
    paintCaption(hintText, true);
    return;
  }
  showCaption(text);
  captionTimer = setTimeout(nextCaption, Math.max(1600, text.length * 45));
}

function clearCaptions() {
  captionQueue = [];
  clearTimeout(captionTimer);
  captionTimer = null;
  paintCaption(hintText, true);
}

function announce(info, n) {
  const twoPlayer = attractOn || !vsComputer;
  const facts = {
    human: !attractOn && (!vsComputer || info.player === 0),
    side: sideName(info.player),
    pit: (info.pit % 6) + 1,
    n,
    relays: info.relays,
    captured: info.captured,
    over: info.over,
    winner: info.winner,
    stores: state.stores,
    twoPlayer,
    names: [sideName(0), sideName(1)],
  };
  for (const line of commentate(facts, rng)) {
    window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind: line.kind, text: line.text } }));
    queueCaption(line.text);
    speak(line.text);
  }
}

// ----- moves -------------------------------------------------------------------

// In a lesson only the lesson's goal pit is a legal tap.
function legalMove(pit) {
  if (!Number.isInteger(pit) || state.over || !legalPits(state.board, state.current).includes(pit)) return false;
  return !tut || (tut.phase === 'ask' && pit === LESSONS[tut.i].goal);
}

function doMove(pit) {
  const n = state.board[pit];
  const steps = [];
  const info = applyMove(state, pit, steps);
  plies++;
  if (info.captured > 0) {
    stats.captures++;
    stats.seeds += info.captured;
  }
  stats.relays += info.relays;
  if (tut) tut.phase = 'wait';
  board.enqueue(steps);
  if (info.captured >= 4) board.shake(0.1);
  board.setLegal(glowPits());
  board.setActiveRow(state.current);
  board.setPreview(-1, null);
  announce(info, n);
  if (state.over) {
    if (attractOn) demoTimer = setTimeout(newDemoGame, DEMO_NEXT_GAME_MS);
  } else if (computerTurn()) {
    scheduleAI(attractOn ? DEMO_DELAY_MS : AI_DELAY_MS);
  }
  return true;
}

function play(pit) {
  if (!legalMove(pit)) {
    if (tut) nudge();
    return false;
  }
  return doMove(pit);
}

// A wrong tap in a lesson changes nothing and says what to do instead.
function nudge() {
  if (tut.phase === 'ask') setLessonHint(LESSONS[tut.i].wrong);
  else if (tut.phase === 'wait') setLessonHint('Watch the seeds settle first.');
  else setLessonHint('Press Next to go on.');
}

function scheduleAI(delay) {
  clearTimeout(aiTimer);
  const g = gen;
  const t0 = performance.now();
  aiTimer = setTimeout(() => aiTick(g, t0), delay);
}

// The computer waits briefly for the display to catch up, but never longer than 2.2 s,
// so its move reaches `state` within 3 s of the human's.
function aiTick(g, t0) {
  aiTimer = null;
  if (g !== gen || !computerTurn()) return;
  if (!attractOn && board.isBusy() && performance.now() - t0 < 2200) {
    aiTimer = setTimeout(() => aiTick(g, t0), 100);
    return;
  }
  const pit = choosePit(state.board, state.stores, state.current, level(), aiRng());
  if (pit >= 0) doMove(pit);
}

function aiMove() {
  if (state.over) return -1;
  return choosePit(state.board, state.stores, state.current, level(), aiRng());
}

// ----- game lifecycle ----------------------------------------------------------

// opts.position starts a lesson's staged position; without it this is a plain game and any tutorial ends.
function startGame(newSeed, opts) {
  gen++;
  clearTimeout(aiTimer);
  clearTimeout(demoTimer);
  aiTimer = null;
  demoTimer = null;
  if (!opts.position) leaveTutorial();
  seed = newSeed | 0;
  rng = makeRng(seed);
  seedAudio(seed);
  plies = 0;
  stats = { captures: 0, seeds: 0, relays: 0 };
  vsComputer = opts.vsComputer !== false;
  const fresh = opts.position || newGame();
  for (let p = 0; p < 12; p++) state.board[p] = fresh.board[p];
  state.stores[0] = fresh.stores[0];
  state.stores[1] = fresh.stores[1];
  state.current = 0;
  state.over = false;
  state.winner = null;
  board.snap(state.board, state.stores);
  board.setLegal(glowPits());
  board.setActiveRow(0);
  board.setPreview(-1, null);
  clearCaptions();
  hideEndCard();
  updateHud();
}

function newDemoGame() {
  if (!attractOn) return;
  startGame(Math.floor(Math.random() * 1e9), { vsComputer: true });
  scheduleAI(DEMO_DELAY_MS);
}

function setAttract(on) {
  if (on) {
    if (attractOn) return;
    const wasLesson = tut !== null;
    leaveTutorial();
    attractOn = true;
    showHint('Demonstration: the computer plays both sides. Tap to play.');
    board.setLegal([]);
    if (state.over || wasLesson) newDemoGame();
    else scheduleAI(400);
  } else {
    if (!attractOn) return;
    attractOn = false;
    clearTimeout(demoTimer);
    hideHint();
    board.setLegal(glowPits());
    if (computerTurn()) scheduleAI(600);
  }
  updateHud();
}

// ----- end of game -------------------------------------------------------------

function showEndCard() {
  const w = state.winner;
  if (w === 0) sfx.win();
  else if (w === 1) sfx.lose();
  if (attractOn || tut) return;
  let title = 'A draw';
  if (w !== null) title = !vsComputer ? `${sideName(w)} wins` : w === 0 ? 'You win' : `${LEVELS[levelIndex].name} wins`;
  const opponent = vsComputer ? LEVELS[levelIndex].name : null;
  const code = vsComputer ? challengeCode(seed, LEVELS[levelIndex].id) : null;
  endResult = {
    title,
    winner: w,
    you: state.stores[0],
    them: state.stores[1],
    opponent,
    level: vsComputer ? `level ${levelIndex + 1} of ${LEVELS.length}` : null,
    captures: stats.captures,
    seeds: stats.seeds,
    relays: stats.relays,
    code,
  };
  document.getElementById('end-title').textContent = title;
  document.getElementById('end-score').textContent = `${endResult.you} to ${endResult.them}`;
  document.getElementById('end-opponent').textContent = opponent
    ? `Opponent: ${opponent}, ${endResult.level}`
    : 'Two players on this device';
  document.getElementById('end-stats').textContent = `Captures: ${stats.captures} (${stats.seeds} seeds) · Relays: ${stats.relays}`;
  document.getElementById('end-code').textContent = code || 'not for two players';
  document.getElementById('share-text').hidden = true;
  document.getElementById('share-status').textContent = '';
  document.getElementById('end-card').hidden = false;
}

function hideEndCard() {
  document.getElementById('end-card').hidden = true;
}

// ----- the tutorial ------------------------------------------------------------

function startLesson(i) {
  setAttract(false);
  tut = { i, phase: 'ask' };
  startGame(seed, { vsComputer: false, position: LESSONS[i] });
  showLesson(i);
}

// Back and Skip (and Next on the last lesson) move through the lessons; past either end, the tutorial ends.
function lessonStep(delta) {
  const i = tut.i + delta;
  if (i < 0 || i >= LESSONS.length) {
    leaveTutorial();
    startGame(Math.floor(Math.random() * 1e9), { vsComputer: true });
    return;
  }
  startLesson(i);
}

// Called by the frame loop: once the lesson's move has finished on screen, its explanation appears.
function tutorialTick() {
  if (tut && tut.phase === 'wait' && board.isIdle(state.board, state.stores)) {
    tut.phase = 'done';
    showLesson(tut.i, { done: true });
  }
}

function leaveTutorial() {
  if (tut === null) return;
  tut = null;
  hideLesson();
}

// ----- HUD ---------------------------------------------------------------------

function updateHud() {
  const turn = document.getElementById('turn');
  if (tut) turn.textContent = `Learning, lesson ${tut.i + 1} of ${LESSONS.length}`;
  else if (state.over) turn.textContent = 'Game over';
  else if (attractOn) turn.textContent = `Demonstration, ${LEVELS[MIDDLE_LEVEL].name} level`;
  else if (computerTurn()) turn.textContent = `${LEVELS[levelIndex].name} is thinking`;
  else turn.textContent = vsComputer ? 'Your turn' : `Player ${state.current + 1} to move`;
  document.getElementById('who1').textContent = tut ? 'Far row' : vsComputer ? LEVELS[levelIndex].name : 'Player 2';
  document.getElementById('who0').textContent = tut || vsComputer ? 'You' : 'Player 1';
  const chips = document.querySelectorAll('[data-level]');
  chips.forEach((b) => b.setAttribute('aria-pressed', String(LEVELS[levelIndex].id === b.dataset.level)));
  document.getElementById('level-line').textContent = LEVELS[levelIndex].name + ': ' + LEVELS[levelIndex].line;
  document.getElementById('sound-toggle').textContent = isMuted() ? 'Sound off' : 'Sound on';
  document.getElementById('sound-toggle').setAttribute('aria-pressed', String(!isMuted()));
  document.getElementById('voice-toggle').textContent = isVoiceOn() ? 'Voice on' : 'Voice off';
  document.getElementById('voice-toggle').setAttribute('aria-pressed', String(isVoiceOn()));
}

let lastScore = '';
function hudTick() {
  const s0 = board.disp.stores[0];
  const s1 = board.disp.stores[1];
  const key = `${s0}-${s1}`;
  if (key !== lastScore) {
    lastScore = key;
    document.getElementById('score0').textContent = String(s0);
    document.getElementById('score1').textContent = String(s1);
  }
}

function showHint(text) {
  hintText = text;
  if (!captionTimer) paintCaption(hintText, true);
}

function hideHint() {
  hintText = '';
  if (!captionTimer) paintCaption('', true);
}

// ----- input -------------------------------------------------------------------

// The pit whose centre is nearest the pointer, if it is within half a pit spacing.
function pitAt(x, y) {
  let best = -1;
  let bestD = Infinity;
  const centres = [];
  for (let p = 0; p < 12; p++) {
    const s = board.pitScreenPos(p);
    centres.push(s);
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  const spacing = Math.hypot(centres[0].x - centres[1].x, centres[0].y - centres[1].y);
  return bestD <= 0.5 * spacing ? best : -1;
}

function ghostFor(pit) {
  const cur = state.current;
  const steps = [];
  const b = state.board.slice();
  const s = state.stores.slice();
  sowTurn(b, s, cur, pit, steps);
  const hits = Array(12).fill(0);
  for (const st of steps) if (st.k === 'drop') hits[st.to]++;
  return hits;
}

function tapAt(x, y) {
  touch();
  unlock();
  sfx.click();
  if (attractOn) setAttract(false);
  if (vsComputer && !attractOn && state.current === 1) return;
  const pit = pitAt(x, y);
  if (pit < 0) return;
  play(pit);
  board.setPreview(-1, null);
}

window.addEventListener('pointerdown', (e) => {
  if (e.target instanceof Element && e.target.closest('button, .end-card, .overlay, .lesson')) return;
  tapAt(e.clientX, e.clientY);
});

window.addEventListener('pointermove', (e) => {
  markInput();
  if (e.pointerType !== 'mouse' || state.over || attractOn) return;
  if (vsComputer && state.current === 1) return board.setPreview(-1, null);
  const pit = pitAt(e.clientX, e.clientY);
  if (pit < 0 || !legalMove(pit)) return board.setPreview(-1, null);
  board.setPreview(pit, ghostFor(pit));
});

window.addEventListener('pointerleave', () => board.setPreview(-1, null));
window.addEventListener('keydown', () => {
  touch();
  unlock();
});
window.addEventListener('touchstart', touch, { passive: true });
window.addEventListener('resize', () => board.fit());

// ----- the page's UI -----------------------------------------------------------

function bindUi() {
  document.querySelector('.tibeb').style.backgroundImage = `url("${tibebDataUrl()}")`;
  document.querySelectorAll('[data-level]').forEach((b) => {
    b.addEventListener('click', () => {
      unlock();
      sfx.click();
      touch();
      setDifficulty(b.dataset.level);
    });
  });
  document.getElementById('new-game').addEventListener('click', () => {
    unlock();
    sfx.click();
    touch();
    setAttract(false);
    startGame(Math.floor(Math.random() * 1e9), { vsComputer: true });
  });
  document.getElementById('end-again').addEventListener('click', () => {
    unlock();
    sfx.click();
    touch();
    startGame(Math.floor(Math.random() * 1e9), { vsComputer: true });
  });
  document.getElementById('learn').addEventListener('click', () => {
    unlock();
    sfx.click();
    touch();
    startLesson(0);
  });
  document.getElementById('watch').addEventListener('click', () => {
    unlock();
    sfx.click();
    touch();
    setAttract(true);
    queueCaption(WATCH_CAPTION);
  });
  document.getElementById('lesson-back').addEventListener('click', () => {
    unlock();
    sfx.click();
    touch();
    lessonStep(-1);
  });
  document.getElementById('lesson-skip').addEventListener('click', () => {
    unlock();
    sfx.click();
    touch();
    lessonStep(1);
  });
  document.getElementById('lesson-next').addEventListener('click', () => {
    unlock();
    sfx.click();
    touch();
    lessonStep(1);
  });
  document.getElementById('end-copy').addEventListener('click', onCopy);
  document.getElementById('end-save').addEventListener('click', onSave);
  document.getElementById('challenge-open').addEventListener('click', () => {
    unlock();
    sfx.click();
    touch();
    openChallenge();
  });
  document.getElementById('challenge-go').addEventListener('click', playChallenge);
  document.getElementById('challenge-cancel').addEventListener('click', () => {
    document.getElementById('challenge').hidden = true;
  });
  document.getElementById('challenge-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') playChallenge();
  });
  document.getElementById('sound-toggle').addEventListener('click', () => {
    unlock();
    setMuted(!isMuted());
    if (!isMuted()) sfx.click();
    updateHud();
  });
  document.getElementById('voice-toggle').addEventListener('click', () => {
    unlock();
    setVoiceOn(!isVoiceOn());
    updateHud();
  });
  board.setEndHandler(showEndCard);
}

function setDifficulty(id) {
  const idx = LEVELS.findIndex((l) => l.id === id);
  if (idx < 0) return false;
  levelIndex = idx;
  updateHud();
  queueCaption(`${LEVELS[idx].name}: ${LEVELS[idx].line}`);
  return true;
}

// ----- sharing and challenges --------------------------------------------------

// The text goes to the clipboard. If the clipboard refuses, the text is shown selected so it can be copied by hand.
async function onCopy() {
  unlock();
  sfx.click();
  if (!endResult) return;
  const box = document.getElementById('share-text');
  const status = document.getElementById('share-status');
  if (await copyText(shareText(endResult))) {
    box.hidden = true;
    status.textContent = 'Copied. Paste it anywhere.';
    return;
  }
  box.value = shareText(endResult);
  box.hidden = false;
  box.focus();
  box.select();
  status.textContent = 'The clipboard is blocked here. The text is selected: press Ctrl+C or ⌘C to copy it.';
}

async function onSave() {
  unlock();
  sfx.click();
  if (!endResult) return;
  const canvas = await drawEndCard(endResult);
  savePng(canvas, `gebeta-${endResult.code ? endResult.code.toLowerCase() : 'result'}.png`);
}

function openChallenge() {
  document.getElementById('challenge-error').textContent = '';
  document.getElementById('challenge').hidden = false;
  document.getElementById('challenge-input').focus();
}

function playChallenge() {
  const c = parseChallenge(document.getElementById('challenge-input').value, LEVEL_IDS);
  if (!c) {
    document.getElementById('challenge-error').textContent = 'That is not a code. It looks like GEBETA-2026-neighbour.';
    return;
  }
  document.getElementById('challenge').hidden = true;
  startChallenge(c);
}

// The same seed at the same level, so the computer answers the same way as it did for the sender.
function startChallenge({ seed: newSeed, levelId }) {
  levelIndex = LEVELS.findIndex((l) => l.id === levelId);
  setAttract(false);
  startGame(newSeed, { vsComputer: true });
}

// ----- the test API ------------------------------------------------------------

// Any call into the API counts as input: it ends the title screen's auto-demo.
function api(fn) {
  return (...args) => {
    touch();
    return fn(...args);
  };
}

window.__game = {
  state,
  legalMoves: api(() => legalNow().slice()),
  play: api((pit) => play(pit)),
  reset: api((newSeed, opts = {}) => {
    setAttract(false);
    startGame(newSeed, { vsComputer: opts.vsComputer !== false });
    return undefined;
  }),
  pitScreenPos: api((pit) => board.pitScreenPos(pit)),
  renderedCounts: api(() => ({ board: board.disp.board.slice(), stores: board.disp.stores.slice() })),
  idle: api(() => board.isIdle(state.board, state.stores)),
  difficulties: LEVELS.map(({ id, name, line }) => ({ id, name, line })),
  setDifficulty: api((id) => setDifficulty(id)),
  aiMove: api(() => aiMove()),
  attract: api((on) => {
    setAttract(!!on);
    return attractOn;
  }),
};

// ----- start -------------------------------------------------------------------

function boot() {
  bindUi();
  paintCaption(hintText, true);
  board.fit();
  board.setReduced(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const challenge = parseChallenge(new URLSearchParams(window.location.search).get('challenge') || '', LEVEL_IDS);
  if (challenge) {
    // A shared link opens a game, not the title screen, so the auto-demo stays off.
    markInput();
    startChallenge(challenge);
  } else {
    startGame(DEFAULT_SEED, { vsComputer: true });
    autoAttractTimer = setTimeout(() => {
      if (!touched) setAttract(true);
    }, AUTO_ATTRACT_MS);
  }
  const loop = (now) => {
    board.frame(now);
    hudTick();
    tutorialTick();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

boot();
