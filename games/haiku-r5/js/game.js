// The game controller: rules state, the animated display, the computer's turns, attract mode and the test API.
import {
  newPosition, playMove, legalMovesOf, clonePosition, sow, makeRng, nextRandom, pickMove, DIFFICULTIES,
} from './rules.js';
import { createBoard3D } from './board3d.js';
import { createAudio } from './audio.js';
import { line, verdictFor } from './commentary.js';
import { LESSONS } from './lessons.js';
import { parseChallenge, challengeCode, shareText, drawShareCard, CARD_W, CARD_H } from './share.js';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const board = createBoard3D(canvas);
const audio = createAudio();
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const COMPUTER_DELAY_MS = 700;
const ATTRACT_PACE_MS = 1800;
const IDLE_BEFORE_ATTRACT_MS = 30000;
const DEMO_CAPTION = 'Demo: the computer plays both sides. Tap the board to take over.';

// The live rules state. Mutated in place, never replaced.
const state = newPosition();
let vsComputer = true;
let level = 'neighbour';
let rng = makeRng(1);
let talkRng = makeRng(2);
let attractRng = makeRng(3);
let attractOn = false;
let interacted = false;
let voiceOn = false;
// The game in progress: its seed (for the challenge code), what happened in it, and the last move played.
let gameSeed = 1;
let stats = { captures: 0, relays: 0, captureSides: [] };
let lastMove = null;
// The tutorial, when on: {lesson, phase} where phase is 'try', 'moving' (animating) or 'explained'.
let tutorial = null;
let endResult = null;

// What is drawn. It catches up with `state` by working through `queue`.
let disp = { board: state.board.slice(), stores: [0, 0] };
let queue = [];
let timers = [];
let nextAt = 0;
let attractTimer = 0;
let computerTimer = 0;
let idleTimer = 0;
let captions = [];
let captionAt = 0;
let captionShown = '';
let hoverPit = -1;
let hlDirty = true;
let legalNow = [];
let ghostNow = [];
let endShown = false;
let snapped = true;

const pitLabels = [];
const storeLabels = [];
const labelsEl = $('labels');
const tmpPt = { x: 0, y: 0 };

function touch() {
  interacted = true;
  clearTimeout(idleTimer);
  idleTimer = 0;
}

function speak(text) {
  if (!voiceOn) return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  const voice = synth.getVoices().find((v) => /^en/i.test(v.lang));
  if (!voice) return;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  synth.speak(u);
}

function emit(kind, text) {
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
  captions.push(text);
  speak(text);
}

function comment(kind, facts) {
  const { text } = line(kind, facts, talkRng, nextRandom);
  emit(kind, text);
}

function levelName() {
  return DIFFICULTIES.find((d) => d.id === level).name;
}

function sideName(p) {
  if (tutorial) return p === 0 ? 'You' : levelName();
  if (attractOn) return p === 0 ? 'Left' : 'Right';
  if (!vsComputer) return p === 0 ? 'Player one' : 'Player two';
  return p === 0 ? 'You' : levelName();
}

function legalForShow() {
  if (tutorial) return tutorial.phase === 'try' ? legalMovesOf(state.board, 0) : [];
  if (attractOn || state.over || (vsComputer && state.current === 1)) return [];
  return legalMovesOf(state.board, state.current);
}

function refreshHighlights() {
  legalNow = legalForShow();
  ghostNow = [];
  if (hoverPit >= 0 && legalNow.indexOf(hoverPit) >= 0) {
    // The preview runs the real rules on a copy, relays included.
    const copy = clonePosition(state);
    const ev = [];
    sow(copy.board, copy.stores, copy.current, hoverPit, ev);
    for (const e of ev) if (e.t === 'drop' && ghostNow.indexOf(e.pit) < 0) ghostNow.push(e.pit);
  }
  hlDirty = false;
}

// ---- Display: applies queued engine events one by one, as seeds land and leave ----

function pendingMoves() {
  let n = 0;
  for (const e of queue) if (e.t === 'lift') n++;
  return n;
}

function flushTimers(now) {
  if (timers.length === 0) return;
  const due = timers.filter((t) => t.at <= now);
  if (due.length === 0) return;
  timers = timers.filter((t) => t.at > now);
  for (const t of due) t.fn();
}

function popLabel(el) {
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}

function arrive(store) {
  return () => {
    disp.stores[store]++;
    popLabel(storeLabels[store]);
  };
}

function slow() {
  return reduceMotion ? 0.5 : 1;
}

// Applies one event to the display. Returns how long to wait before the next one, in ms.
function apply(ev, fast, now) {
  const k = slow();
  if (ev.t === 'lift' || ev.t === 'relay') {
    disp.board[ev.pit] = 0;
    board.lift(ev.pit);
    if (!fast) audio.lift();
    return fast ? 0 : (ev.t === 'lift' ? 220 : 380) * k;
  }
  if (ev.t === 'drop') {
    const dur = fast ? 0 : 110 * k;
    const pit = ev.pit;
    board.drop(pit, dur);
    timers.push({
      at: now + dur,
      fn: () => {
        disp.board[pit]++;
        popLabel(pitLabels[pit]);
        if (!fast) audio.seed();
      },
    });
    return dur;
  }
  if (ev.t === 'capture') {
    const { pit, n, store } = ev;
    const delay = fast ? 0 : 150 * k;
    const dur = fast ? 0 : 300 * k;
    board.capture(pit, store, n, delay, dur);
    timers.push({
      at: now + delay,
      fn: () => {
        disp.board[pit] = 0;
        if (!fast) audio.capture(n);
      },
    });
    for (let i = 0; i < n; i++) {
      timers.push({ at: now + delay + (fast ? 0 : 45 * k * i) + dur, fn: arrive(store) });
    }
    return fast ? 0 : (150 + 300 + 45 * Math.min(n, 10)) * k;
  }
  return 0;
}

function pump(now) {
  flushTimers(now);
  let budget = 400;
  while (queue.length > 0 && now >= nextAt && budget-- > 0) {
    // Several moves waiting: play them quickly, and skip the in-between waits.
    const fast = pendingMoves() >= 3;
    // An event may not start until the labels from earlier events have landed.
    if (fast) flushTimers(Infinity);
    else if (timers.length > 0) break;
    const ev = queue.shift();
    const dur = apply(ev, fast, now);
    flushTimers(fast ? Infinity : now);
    if (fast) board.snapAll();
    nextAt = now + dur;
    snapped = false;
  }
}

function idle() {
  return queue.length === 0 && timers.length === 0 && !board.inFlight(performance.now());
}

// ---- Game flow ----

function newGame(seed, vs) {
  rng = makeRng(seed);
  talkRng = makeRng((seed ^ 0x9e3779b9) >>> 0);
  attractRng = makeRng((seed + 17) >>> 0);
  gameSeed = seed;
  loadPosition(newPosition(), vs);
}

// Puts `pos` on the board as a fresh game. Ends any tutorial and clears queued moves, timers and captions.
function loadPosition(pos, vs) {
  clearTimeout(attractTimer);
  clearTimeout(computerTimer);
  attractTimer = 0;
  computerTimer = 0;
  tutorial = null;
  hideLesson();
  vsComputer = vs;
  state.board.splice(0, 12, ...pos.board);
  state.stores[0] = pos.stores[0];
  state.stores[1] = pos.stores[1];
  state.current = pos.current;
  state.over = pos.over;
  state.winner = pos.winner;
  queue = [];
  timers = [];
  captions = [];
  captionShown = '';
  stats = { captures: 0, relays: 0, captureSides: [] };
  lastMove = null;
  board.setup(state.board, state.stores);
  disp = { board: state.board.slice(), stores: [state.stores[0], state.stores[1]] };
  board.setTurnFocus(state.current);
  endShown = false;
  $('end').hidden = true;
  $('title').hidden = true;
  hlDirty = true;
  snapped = true;
}

// A challenge: the same seed and level, so the computer answers the same way to the same moves.
function playChallenge(ch) {
  touch();
  level = ch.level;
  markLevel();
  newGame(ch.seed, true);
}

// ---- Tutorial: each lesson is a staged position, played with the player's own taps ----

function startLesson(i) {
  const l = LESSONS[i];
  attractOn = false;
  loadPosition({ board: l.board.slice(), stores: l.stores.slice(), current: 0, over: false, winner: null }, false);
  tutorial = { lesson: i, phase: 'try' };
  hlDirty = true;
  $('lesson-text').textContent = l.instruction;
  showLesson();
}

function showLesson() {
  const i = tutorial.lesson;
  $('lesson-step').textContent = `Lesson ${i + 1} of ${LESSONS.length}: ${LESSONS[i].title}`;
  $('lesson-next').textContent = i === LESSONS.length - 1 ? 'Finish' : 'Next';
  $('lesson-next').hidden = tutorial.phase !== 'explained';
  $('lesson').hidden = false;
}

function hideLesson() {
  $('lesson').hidden = true;
}

// Leaves the tutorial for a fresh game, shown under the menu.
function exitTutorial() {
  newGame(Math.floor(Math.random() * 1e9), true);
  $('title').hidden = false;
}

function lessonTap(pit) {
  const l = LESSONS[tutorial.lesson];
  if (tutorial.phase !== 'try') return;
  if (l.answers.indexOf(pit) < 0) {
    $('lesson-hint').textContent = l.hint;
    return;
  }
  tutorial.phase = 'moving';
  $('lesson-hint').textContent = '';
  $('lesson-text').textContent = '';
  play(pit);
  showLesson();
}

// Called once the lesson's move has fully landed on the board.
function explainLesson() {
  const l = LESSONS[tutorial.lesson];
  tutorial.phase = 'explained';
  $('lesson-text').textContent = l.explain(lastMove, state.stores);
  showLesson();
}

function maybeScheduleComputer() {
  clearTimeout(computerTimer);
  computerTimer = 0;
  if (!vsComputer || attractOn || state.over || state.current !== 1) return;
  computerTimer = setTimeout(() => {
    computerTimer = 0;
    if (!vsComputer || attractOn || state.over || state.current !== 1) return;
    play(pickMove(state, level, rng));
  }, COMPUTER_DELAY_MS);
}

function play(pit) {
  const mover = state.current;
  const events = [];
  const info = playMove(state, pit, events);
  if (!info) return false;
  for (const e of events) queue.push(e);
  hlDirty = true;
  lastMove = { pit, seeds: events[0].n, relays: info.relays, captured: info.captured };
  stats.relays += info.relays;
  if (info.captured > 0) {
    stats.captures++;
    stats.captureSides.push(mover);
  }
  comment('move', { name: sideName(mover), seeds: events[0].n });
  if (info.relays > 0) comment('relay', { relays: info.relays });
  if (info.captured > 0) comment('capture', { name: sideName(mover), seeds: info.captured });
  if (state.over) {
    const scoreText = `${sideName(0)} ${state.stores[0]}, ${sideName(1)} ${state.stores[1]}`;
    const verdict = attractOn ? `${sideName(state.winner === null ? 0 : state.winner)} takes it.` : verdictFor(state.winner, 0);
    comment('gameover', { scoreText, verdict });
  }
  maybeScheduleComputer();
  return true;
}

function nearestPit(x, y, maxDist) {
  let best = -1;
  let bestD = Infinity;
  for (let p = 0; p < 12; p++) {
    const s = board.screenOf(p, tmpPt);
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return bestD <= maxDist ? best : -1;
}

function stopAttract() {
  attractOn = false;
  clearTimeout(attractTimer);
  attractTimer = 0;
  hlDirty = true;
  maybeScheduleComputer();
}

function startAttract() {
  attractOn = true;
  newGame(Math.floor(Math.random() * 1e9), true);
  attractStep();
}

// The Watch button: the demo, with a caption saying who is playing.
function watch() {
  startAttract();
  captions.unshift(DEMO_CAPTION);
}

function attractStep() {
  clearTimeout(attractTimer);
  attractTimer = 0;
  if (!attractOn) return;
  if (state.over) {
    // Wait until the final sweep has been drawn, then start a new game.
    attractTimer = setTimeout(() => {
      if (!attractOn) return;
      if (!idle()) {
        attractStep();
        return;
      }
      newGame(Math.floor(Math.random() * 1e9), true);
      attractStep();
    }, 2500);
    return;
  }
  play(pickMove(state, 'neighbour', attractRng));
  attractTimer = setTimeout(attractStep, ATTRACT_PACE_MS);
}

function setDifficulty(id) {
  const d = DIFFICULTIES.find((x) => x.id === id);
  if (!d) return false;
  level = id;
  markLevel();
  captions.push(`${d.name}: ${d.blurb}`);
  return true;
}

function aiMove() {
  if (state.over) return -1;
  return pickMove(state, level, { s: rng.s });
}

// ---- UI: pits and stores as labels over the 3D board ----

function buildLabels() {
  for (let p = 0; p < 12; p++) {
    const el = document.createElement('span');
    el.className = 'count';
    labelsEl.appendChild(el);
    pitLabels.push(el);
  }
  // storeLabels[0] is the human's store (right), storeLabels[1] the computer's (left)
  for (const name of ['store-right', 'store-left']) {
    const el = document.createElement('span');
    el.className = 'count store ' + name;
    labelsEl.appendChild(el);
    storeLabels.push(el);
  }
}

function updateLabels() {
  for (let p = 0; p < 12; p++) {
    const el = pitLabels[p];
    const txt = String(disp.board[p]);
    if (el.textContent !== txt) el.textContent = txt;
    const s = board.screenOf(p, tmpPt);
    el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`;
  }
  for (let st = 0; st < 2; st++) {
    const el = storeLabels[st];
    const txt = String(disp.stores[st]);
    if (el.textContent !== txt) el.textContent = txt;
    const s = board.screenOf(12 + st, tmpPt);
    el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`;
  }
}

function updateCaption(now) {
  if (captions.length === 0 || now < captionAt) return;
  const text = captions.shift();
  captionShown = text;
  $('caption').textContent = text;
  captionAt = now + (captions.length > 3 ? 500 : 1600);
}

function updateStatus() {
  let text;
  if (state.over) text = 'Game over';
  else if (tutorial) text = `Tutorial: ${LESSONS[tutorial.lesson].title}`;
  else if (attractOn) text = 'Demo: the computer plays both sides';
  else if (vsComputer && state.current === 1) text = `${levelName()} is sowing…`;
  else text = vsComputer ? 'Your turn' : `${sideName(state.current)} to sow`;
  if ($('turn').textContent !== text) $('turn').textContent = text;
  if ($('level-name').textContent !== levelName()) $('level-name').textContent = levelName();
}

function markLevel() {
  for (const b of document.querySelectorAll('[data-level]')) {
    b.setAttribute('aria-pressed', String(b.dataset.level === level));
  }
  $('level-name').textContent = levelName();
}

function showEnd() {
  const w = state.winner;
  let headline;
  if (w === null) headline = 'A draw';
  else if (attractOn) headline = `${sideName(w)} wins`;
  else if (!vsComputer) headline = `${sideName(w)} wins`;
  else headline = w === 0 ? 'You win' : `${levelName()} wins`;
  $('end-head').textContent = headline;
  $('end-score').textContent = `${sideName(0)} ${disp.stores[0]} : ${disp.stores[1]} ${sideName(1)}`;
  const shareable = vsComputer && !attractOn;
  endResult = {
    headline,
    winner: w,
    stores: state.stores.slice(),
    opponent: levelName(),
    levelNo: DIFFICULTIES.findIndex((d) => d.id === level) + 1,
    levelId: level,
    seed: gameSeed,
    captures: stats.captures,
    relays: stats.relays,
    captureSides: stats.captureSides.slice(),
  };
  $('end-opponent').textContent = `Opponent: level ${endResult.levelNo}, ${endResult.opponent}`;
  $('end-counts').textContent = `Captures ${stats.captures} · Relays ${stats.relays}`;
  $('end-code').textContent = challengeCode(gameSeed, level);
  $('share').hidden = !shareable;
  $('share-text').hidden = true;
  $('share-status').textContent = '';
  $('end').hidden = false;
  endShown = true;
  if (w === 0) audio.win();
  else if (w === 1) audio.lose();
}

async function copyShare() {
  const text = shareText(endResult);
  try {
    await navigator.clipboard.writeText(text);
    $('share-text').hidden = true;
    $('share-status').textContent = 'Copied. Paste it anywhere.';
  } catch (err) {
    // The clipboard refused, or there is none: show the text selected, to copy by hand.
    const box = $('share-text');
    box.value = text;
    box.hidden = false;
    box.focus();
    box.setSelectionRange(0, text.length);
    $('share-status').textContent = 'The clipboard refused. The text is selected: copy it by hand.';
  }
}

async function saveImage() {
  await document.fonts.load(`700 64px "Noto Sans Ethiopic"`);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  drawShareCard(canvas.getContext('2d'), endResult);
  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `gebeta-${gameSeed}-${level}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

function frame(now) {
  pump(now);
  if (hlDirty) refreshHighlights();
  board.setTurnFocus(state.current);
  board.highlight(legalNow, ghostNow);
  board.render(now);
  updateLabels();
  updateCaption(now);
  updateStatus();
  if (idle() && !snapped) {
    board.snapAll();
    snapped = true;
  }
  // A lesson's move is explained once its animation has landed, not on a timer.
  if (tutorial && tutorial.phase === 'moving' && idle()) explainLesson();
  if (state.over && !attractOn && !tutorial && !endShown && idle()) showEnd();
  requestAnimationFrame(frame);
}

// ---- Input: tap or click on a pit does exactly what play(pit) does ----

const PIT_TAP_PX = 60;

function userInput() {
  touch();
  audio.unlock();
}

canvas.addEventListener('pointerdown', (e) => {
  userInput();
  if (attractOn) stopAttract();
  const pit = nearestPit(e.clientX, e.clientY, PIT_TAP_PX);
  if (pit < 0) return;
  if (tutorial) return lessonTap(pit);
  if (vsComputer && state.current === 1 && pit >= 6) return;
  $('title').hidden = true;
  play(pit);
});

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const pit = nearestPit(e.clientX, e.clientY, PIT_TAP_PX);
  if (pit !== hoverPit) {
    hoverPit = pit;
    hlDirty = true;
  }
});
canvas.addEventListener('pointerleave', () => {
  hoverPit = -1;
  hlDirty = true;
});

for (const type of ['keydown', 'touchstart']) {
  window.addEventListener(type, userInput, { passive: true });
}

function buildLevelButtons() {
  for (const host of document.querySelectorAll('[data-levels]')) {
    for (const d of DIFFICULTIES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = d.name;
      b.dataset.level = d.id;
      b.addEventListener('click', () => {
        userInput();
        setDifficulty(d.id);
      });
      host.appendChild(b);
    }
  }
  markLevel();
}

function setupChrome() {
  buildLabels();
  buildLevelButtons();
  const muteBtn = $('mute');
  const syncMute = () => {
    muteBtn.textContent = audio.isMuted() ? 'Sound off' : 'Sound on';
    muteBtn.setAttribute('aria-pressed', String(audio.isMuted()));
  };
  syncMute();
  muteBtn.addEventListener('click', () => {
    userInput();
    audio.setMuted(!audio.isMuted());
    audio.click();
    syncMute();
  });
  const voiceBtn = $('voice');
  voiceBtn.addEventListener('click', () => {
    userInput();
    voiceOn = !voiceOn;
    voiceBtn.setAttribute('aria-pressed', String(voiceOn));
    voiceBtn.textContent = voiceOn ? 'Voice on' : 'Voice off';
  });
  $('start').addEventListener('click', () => {
    userInput();
    $('title').hidden = true;
  });
  $('learn').addEventListener('click', () => {
    userInput();
    startLesson(0);
  });
  $('watch').addEventListener('click', () => {
    userInput();
    watch();
  });
  $('menu').addEventListener('click', () => {
    userInput();
    if (tutorial) exitTutorial();
    $('title').hidden = false;
  });
  $('code-form').addEventListener('submit', (e) => {
    e.preventDefault();
    userInput();
    const ch = parseChallenge($('code').value);
    $('code-msg').textContent = ch ? '' : 'That is not a code. It looks like GEBETA-123456789-neighbour.';
    if (ch) playChallenge(ch);
  });
  $('lesson-back').addEventListener('click', () => {
    userInput();
    if (tutorial.lesson === 0) exitTutorial();
    else startLesson(tutorial.lesson - 1);
  });
  $('lesson-skip').addEventListener('click', () => {
    userInput();
    if (tutorial.lesson === LESSONS.length - 1) exitTutorial();
    else startLesson(tutorial.lesson + 1);
  });
  $('lesson-next').addEventListener('click', () => {
    userInput();
    if (tutorial.lesson === LESSONS.length - 1) exitTutorial();
    else startLesson(tutorial.lesson + 1);
  });
  $('again').addEventListener('click', () => {
    userInput();
    newGame(Math.floor(Math.random() * 1e9), vsComputer);
  });
  $('copy-share').addEventListener('click', () => {
    userInput();
    copyShare();
  });
  $('save-image').addEventListener('click', () => {
    userInput();
    saveImage();
  });
  $('end-close').addEventListener('click', () => {
    userInput();
    $('end').hidden = true;
  });
  // Title screen with no input for a while: start the demo by itself.
  setTimeout(() => {
    if (!interacted) startIdleAttract();
  }, IDLE_BEFORE_ATTRACT_MS);
}

function startIdleAttract() {
  if (interacted) return;
  attractOn = true;
  newGame(Math.floor(Math.random() * 1e9), true);
  attractStep();
}

// ---- Test hooks ----

window.__game = {
  get state() {
    touch();
    return state;
  },
  legalMoves() {
    touch();
    return state.over ? [] : legalMovesOf(state.board, state.current);
  },
  play(pit) {
    touch();
    // A direct move is a plain game, not a lesson.
    tutorial = null;
    hideLesson();
    return play(pit);
  },
  reset(seed, opts) {
    touch();
    attractOn = false;
    const vs = !(opts && opts.vsComputer === false);
    newGame(seed >>> 0, vs);
    hlDirty = true;
  },
  pitScreenPos(pit) {
    touch();
    const s = board.screenOf(pit, { x: 0, y: 0 });
    return { x: s.x, y: s.y };
  },
  renderedCounts() {
    touch();
    return { board: disp.board.slice(), stores: disp.stores.slice() };
  },
  idle() {
    touch();
    return idle();
  },
  get difficulties() {
    touch();
    return DIFFICULTIES.map((d) => ({ id: d.id, name: d.name, blurb: d.blurb }));
  },
  setDifficulty(id) {
    touch();
    return setDifficulty(id);
  },
  aiMove() {
    touch();
    return aiMove();
  },
  attract(on) {
    touch();
    if (on) {
      if (!attractOn) startAttract();
    } else if (attractOn) {
      stopAttract();
    }
  },
};

// ---- Boot ----

setupChrome();
const challenge = parseChallenge(new URLSearchParams(location.search).get('challenge'));
if (challenge) {
  playChallenge(challenge);
} else {
  newGame(Math.floor(Math.random() * 1e9), true);
  $('title').hidden = false;
}
requestAnimationFrame(frame);
