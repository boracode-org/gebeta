import { Display } from './display.js';
import { createScene } from './scene.js';
import { tibebDataURL } from './textures.js';
import { makeCommentator } from './comm.js';
import { pitXZ, storeXZ } from './layout.js';
import * as sfx from './audio.js';

const E = window.GebetaEngine;
const $ = id => document.getElementById(id);
const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.style.setProperty('--tibeb', `url(${tibebDataURL()})`);

/* ---------------- game state (one live object, never replaced) ---------------- */
const state = E.newState();
const difficulties = E.DIFFICULTIES.map(d => ({ id: d.id, name: d.name, character: d.character }));
let level = 'neighbour', vsComputer = true, attractOn = false;
let gameSeed = 100000 + Math.floor(Math.random() * 900000), moveCount = 0, commentate = null;
let turnToken = 0, cpuPending = false, userTouched = false, inputSeen = false, cpuTimer = 0, attractTimer = 0, attractLast = 0, attractRestartAt = 0;
let cardShown = false;
let tut = null, lastRec = null, lastResult = null;
const stats = { caps: [0, 0], relays: [0, 0], seq: [] };

const display = new Display({
  onLand: d => { sfx.tick(); void d; },
  onLift: () => sfx.lift(),
  onRelay: rec => emitKind(rec, 'relay'),
  onCapturePause: pit => { scene.captureRing(pit, performance.now(), 600); },
  onCapture: (rec, e, x, z) => {
    emitKind(rec, 'capture');
    sfx.capture();
    scene.burst(x, 0.4, z, 14, 'dust');
    scene.burst(x, 0.5, z, 10, 'glow');
    if (e.n >= 6) scene.shake(0.14);
    popStore(e.to);
  },
  onMoveStart: () => {},
  onMoveEnd: rec => { flushLines(rec); afterAnimated(rec); }
});
display.reduced = reduced;

/* ---------------- scene ---------------- */
const canvas = $('gl');
const scene = createScene(canvas, display, { reduced });
const pitPos = { x: 0, z: 0 }, scr = { x: 0, y: 0 }, scr2 = { x: 0, y: 0 };

/* ---------------- labels ---------------- */
const labelsEl = $('labels');
const pitLbl = [], pitN = [], ghosts = [], storeLbl = [], storeN = [];
for (let p = 0; p < 12; p++) {
  const d = document.createElement('div'); d.className = 'lbl'; const n = document.createElement('span'); n.className = 'n'; n.textContent = '3'; d.appendChild(n);
  labelsEl.appendChild(d); pitLbl.push(d); pitN.push(n);
  const g = document.createElement('div'); g.className = 'ghost'; labelsEl.appendChild(g); ghosts.push(g);
}
for (let s = 0; s < 2; s++) {
  const d = document.createElement('div'); d.className = 'slbl';
  const small = document.createElement('small'); small.textContent = s === 0 ? 'You' : 'CPU';
  const n = document.createElement('span'); n.className = 'n'; n.textContent = '0';
  d.appendChild(small); d.appendChild(n); labelsEl.appendChild(d); storeLbl.push(d); storeN.push(n);
}
function refreshLabels() {
  for (let p = 0; p < 12; p++) { const t = String(display.shown[p]); if (pitN[p].textContent !== t) pitN[p].textContent = t; }
  for (let s = 0; s < 2; s++) { const t = String(display.shownStore[s]); if (storeN[s].textContent !== t) storeN[s].textContent = t; }
  display.labelsDirty = false;
}
const put = (el, x, y) => { el.style.transform = `translate(${(x - el.offsetWidth / 2).toFixed(1)}px,${(y - el.offsetHeight / 2).toFixed(1)}px)`; };
function positionLabels() {
  for (let p = 0; p < 12; p++) {
    pitXZ(p, pitPos);
    scene.project(pitPos.x, 0, pitPos.z + (p < 6 ? 1.25 : -1.25), scr);
    put(pitLbl[p], scr.x, scr.y);
    if (ghosts[p].style.display === 'block') { scene.project(pitPos.x, -0.1, pitPos.z, scr); put(ghosts[p], scr.x, scr.y); }
  }
  for (let s = 0; s < 2; s++) {
    storeXZ(s, pitPos);
    scene.project(pitPos.x, 0, s === 0 ? 2.55 : -2.55, scr);
    put(storeLbl[s], scr.x, scr.y);
  }
  placePin();
}
function popStore(s) { const el = storeLbl[s]; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }

/* ---------------- layout ---------------- */
function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  scene.resize(w, h, $('top').offsetHeight, $('bottom').offsetHeight);
  scene.frame(performance.now());
  positionLabels();
}
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 120));
if (window.ResizeObserver) new ResizeObserver(() => layout()).observe($('bottom'));

/* ---------------- commentary ---------------- */
const capsEl = $('captions');
let speech = false;
function speak(text) {
  if (!speech || !('speechSynthesis' in window)) return;
  try {
    const voices = window.speechSynthesis.getVoices();
    const v = voices.find(x => /^en/i.test(x.lang));
    if (!v) return;
    const u = new SpeechSynthesisUtterance(text); u.voice = v; u.rate = 1.05;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
  } catch (e) { /* no voice: stay silent */ }
}
function emit(kind, text) {
  const d = document.createElement('div'); d.className = 'cap k-' + kind; d.textContent = text;
  capsEl.appendChild(d);
  while (capsEl.children.length > 3) capsEl.removeChild(capsEl.firstChild);
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
  speak(text);
}
function emitKind(rec, kind) {
  for (const l of rec.lines) if (l.kind === kind && !l.sent) { l.sent = true; emit(l.kind, l.text); }
}
function flushLines(rec) { for (const l of rec.lines) if (!l.sent) { l.sent = true; emit(l.kind, l.text); } }

/* ---------------- game flow ---------------- */
function newGame(seed, opts) {
  clearTimeout(cpuTimer); turnToken++; cpuPending = false;
  if (seed !== undefined && seed !== null) gameSeed = seed | 0;
  vsComputer = !(opts && opts.vsComputer === false);
  for (let i = 0; i < 12; i++) state.board[i] = 3;
  state.stores[0] = 0; state.stores[1] = 0; state.current = 0; state.over = false; state.winner = null;
  moveCount = 0;
  stats.caps[0] = stats.caps[1] = stats.relays[0] = stats.relays[1] = 0; stats.seq.length = 0; lastRec = null;
  commentate = makeCommentator(E.mulberry32(gameSeed ^ 0x9e3779b9));
  display.hardReset(state.board, state.stores);
  refreshLabels();
  hideCard(); capsEl.textContent = ''; setPin(-1);
  scene.push(0);
  hidePreview();
  updateStatus();
}

function aiPick(forLevel) {
  const rnd = E.mulberry32((gameSeed * 7919 + moveCount * 104729 + 17) | 0);
  return E.chooseMove(state, forLevel || level, rnd);
}

function doMove(pit) {
  const rec = E.applyToState(state, pit);
  if (!rec) return false;
  moveCount++;
  lastRec = rec;
  stats.relays[rec.player] += rec.relays;
  if (rec.captured > 0) { stats.caps[rec.player]++; stats.seq.push(rec.player); }
  hidePreview();
  rec.lines = commentate(rec, vsComputer);
  display.enqueue(rec);
  const first = rec.lines[0];
  setTimeout(() => { if (!first.sent) { first.sent = true; emit(first.kind, first.text); } }, 0);
  setTimeout(() => flushLines(rec), 2000);
  turnToken++; clearTimeout(cpuTimer); cpuPending = false;
  scene.push(state.over ? 0 : state.current);
  updateStatus();
  if (!state.over && vsComputer && !attractOn && state.current === 1) scheduleComputer();
  return true;
}

function scheduleComputer() {
  const token = ++turnToken, t0 = performance.now();
  cpuPending = true;
  const tick = () => {
    if (token !== turnToken) return;
    if (state.over || state.current !== 1 || !vsComputer || attractOn) { cpuPending = false; return; }
    if (display.busy() && performance.now() - t0 < 1500) { cpuTimer = setTimeout(tick, 80); return; }
    cpuPending = false;
    const pit = aiPick();
    if (pit >= 0) doMove(pit);
  };
  cpuTimer = setTimeout(tick, 650);
}

function afterAnimated(rec) {
  updateStatus();
  if (rec.over && !attractOn && !tut && !display.queue.length && !display.cur) showCard(rec);
  if (rec.over && attractOn) attractRestartAt = performance.now() + 3200;
}

function updateStatus() {
  const st = $('status');
  $('demo').hidden = !attractOn;
  if (tut) st.textContent = 'Tutorial';
  else if (attractOn) st.textContent = 'Demo: the computer plays both sides. Tap anywhere to play.';
  else if (state.over) st.textContent = 'Game over.';
  else if (!vsComputer) st.textContent = `Player ${state.current + 1}'s turn: tap a pit on your row.`;
  else if (state.current === 0) st.textContent = 'Your turn: tap a glowing pit.';
  else st.textContent = 'The computer is thinking...';
}

function showCard(rec) {
  const a = state.stores[0], b = state.stores[1];
  const di = Math.max(0, difficulties.findIndex(d => d.id === level)), d = difficulties[di];
  let title;
  if (!vsComputer) title = state.winner === null ? 'A draw' : `Player ${state.winner + 1} wins`;
  else title = state.winner === null ? 'A draw' : state.winner === 0 ? 'You win!' : 'The computer wins';
  lastResult = {
    title, a, b, winner: state.winner, vs: vsComputer, seed: gameSeed, levelId: d.id, levelName: d.name,
    levelNo: di + 1, levelCount: difficulties.length,
    caps: stats.caps.slice(), relays: stats.relays.slice(), seq: stats.seq.slice(),
    code: `GEBETA-${gameSeed}-${d.id}`
  };
  const r = lastResult;
  $('card-title').textContent = title;
  $('card-score').textContent = vsComputer ? `You ${a} : ${b} Computer` : `Player 1 ${a} : ${b} Player 2`;
  $('card-opp').textContent = vsComputer ? `${d.name} (level ${r.levelNo} of ${r.levelCount})` : 'Another player';
  $('card-caps').textContent = `${r.caps[0] + r.caps[1]} (you ${r.caps[0]}, ${vsComputer ? 'computer' : 'player 2'} ${r.caps[1]})`;
  $('card-relays').textContent = `${r.relays[0] + r.relays[1]} (you ${r.relays[0]}, ${vsComputer ? 'computer' : 'player 2'} ${r.relays[1]})`;
  $('card-code').textContent = r.code;
  $('share-text').hidden = true; $('card-msg').textContent = '';
  $('card').hidden = false; cardShown = true;
  if (state.winner === 0) sfx.win(); else if (state.winner === 1) sfx.lose(); else sfx.win();
  void rec;
}
function hideCard() { $('card').hidden = true; cardShown = false; }

/* ---------------- attract mode ---------------- */
function startAttract() {
  clearTimeout(cpuTimer); turnToken++; cpuPending = false;
  attractOn = true;
  newGame(undefined, { vsComputer: true });
  attractOn = true; attractLast = performance.now(); attractRestartAt = 0;
  clearInterval(attractTimer);
  attractTimer = setInterval(attractTick, 120);
  updateStatus();
}
function stopAttract() {
  if (!attractOn) return;
  attractOn = false; clearInterval(attractTimer);
  newGame(undefined, { vsComputer: true });
}
function attractTick() {
  if (!attractOn) return;
  const now = performance.now();
  if (state.over) {
    if (attractRestartAt && now > attractRestartAt && !display.busy()) { newGame(gameSeed + 1, { vsComputer: true }); attractLast = now; attractRestartAt = 0; updateStatus(); }
    else if (!attractRestartAt && !display.busy()) attractRestartAt = now + 3000;
    return;
  }
  const waited = now - attractLast;
  if ((!display.busy() && waited > 500) || waited > 2400) {
    const pit = aiPick('neighbour');
    if (pit >= 0) { doMove(pit); attractLast = now; }
  }
}

/* ---------------- input ---------------- */
function hitPit(cx, cy) {
  scene.refreshCamera();
  let best = -1, bd = 1e9, rpx = 30;
  for (let p = 0; p < 12; p++) {
    pitXZ(p, pitPos);
    scene.project(pitPos.x, -0.15, pitPos.z, scr);
    const d = Math.hypot(scr.x - cx, scr.y - cy);
    if (d < bd) {
      bd = d; best = p;
      scene.project(pitPos.x + 0.82, -0.15, pitPos.z, scr2);
      rpx = Math.max(24, Math.hypot(scr2.x - scr.x, scr2.y - scr.y) * 1.2);
    }
  }
  return bd <= rpx ? best : -1;
}
const humanCanAct = pit => state.current === (pit < 6 ? 0 : 1) && (!vsComputer || pit < 6) && !state.over && state.board[pit] > 0;

function onPointerDown(e) {
  inputSeen = true;
  if (e.pointerType === 'mouse') sfx.unlock();
  scene.skipIntro();
  const ui = e.target.closest && e.target.closest('button, .panel');
  if (attractOn) { stopAttract(); }
  if ($('howto').hidden === false && !(ui && ui.closest('#howto'))) $('howto').hidden = true;
  if (ui) return;
  const pit = hitPit(e.clientX, e.clientY);
  if (pit < 0) return;
  if (tut) { api.play(pit, true); return; }
  if (vsComputer && state.current === 1) return;
  if (state.over) return;
  if (!state.board[pit] || (pit < 6 ? 0 : 1) !== state.current) { return; }
  api.play(pit, true);
}
window.addEventListener('pointerdown', onPointerDown, true);
window.addEventListener('pointerup', () => hidePreview(), true);
window.addEventListener('pointercancel', () => hidePreview(), true);
window.addEventListener('keydown', () => { inputSeen = true; sfx.unlock(); });
// audio may only start inside an activating gesture (touch counts on release)
for (const t of ['pointerup', 'touchend', 'click']) window.addEventListener(t, () => sfx.unlock(), true);
let hoverPit = -1;
window.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return;
  const p = hitPit(e.clientX, e.clientY);
  if (p !== hoverPit) { hoverPit = p; if (p >= 0 && humanCanAct(p) && !display.busy()) showPreview(p); else hidePreview(); }
});

/* ghost preview: real rules, relays included */
let ghostPit = -1;
const ghostCount = new Int16Array(12);
function showPreview(pit) {
  if (ghostPit === pit) return;
  hidePreview();
  const rec = E.preview(state, pit);
  if (!rec) return;
  ghostPit = pit; ghostCount.fill(0);
  for (const ev of rec.events) if (ev.t === 'sow') ghostCount[ev.pit]++;
  for (let p = 0; p < 12; p++) {
    const g = ghosts[p];
    if (ghostCount[p] > 0) { g.textContent = '+' + ghostCount[p]; g.className = 'ghost' + (p === rec.last ? ' end' : ''); g.style.display = 'block'; }
  }
  if (rec.captured > 0) {
    const cp = (rec.last + 1) % 12, g = ghosts[cp];
    g.textContent = 'x' + rec.captured; g.className = 'ghost cap'; g.style.display = 'block';
  }
  positionLabels();
}
function hidePreview() {
  if (ghostPit < 0) return;
  ghostPit = -1;
  for (let p = 0; p < 12; p++) ghosts[p].style.display = 'none';
}

/* ---------------- HUD ---------------- */
const levelsEl = $('levels');
function buildLevels() {
  difficulties.forEach(d => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = d.name; b.dataset.id = d.id;
    b.addEventListener('click', () => { sfx.click(); setLevel(d.id); });
    levelsEl.appendChild(b);
  });
  setLevel(level);
}
function setLevel(id) {
  const d = difficulties.find(x => x.id === id);
  if (!d) return false;
  level = id;
  for (const b of levelsEl.children) b.classList.toggle('on', b.dataset.id === id);
  $('levelinfo').textContent = d.character;
  return true;
}
buildLevels();

const soundBtn = $('btn-sound');
function paintSound() { soundBtn.textContent = sfx.isMuted() ? 'Sound off' : 'Sound on'; soundBtn.setAttribute('aria-pressed', String(!sfx.isMuted())); }
soundBtn.addEventListener('click', () => { sfx.unlock(); sfx.setMuted(!sfx.isMuted()); paintSound(); sfx.click(); });
paintSound();

const voiceBtn = $('btn-voice');
if (!('speechSynthesis' in window)) voiceBtn.disabled = true;
voiceBtn.addEventListener('click', () => { speech = !speech; voiceBtn.textContent = speech ? 'Voice on' : 'Voice off'; voiceBtn.classList.toggle('on', speech); sfx.click(); if (!speech && 'speechSynthesis' in window) window.speechSynthesis.cancel(); });
$('btn-howto').addEventListener('click', () => { sfx.click(); $('howto').hidden = !$('howto').hidden; });
$('howto-close').addEventListener('click', () => { $('howto').hidden = true; });
$('btn-new').addEventListener('click', () => { sfx.click(); newGame(); });
$('card-again').addEventListener('click', () => { sfx.click(); newGame(); });


/* ---------------- tutorial ---------------- */
const LESSONS = [
  { title: 'Your first move', board: [2, 0, 1, 0, 0, 0, 0, 0, 3, 0, 0, 0], stores: [15, 15], pit: 0,
    pin: 'Tap this pit', intro: 'Tap the glowing pit. Its seeds are lifted and sown one by one, anticlockwise.',
    hint: 'Not that one. Tap the glowing pit on your row.',
    pinAfter: 'Last seed',
    after: () => 'You sowed 2 seeds, one per pit. The last one fell into a pit that already had a seed, but the next pit is empty, so your turn ends.' },
  { title: 'The relay', board: [1, 2, 2, 0, 1, 0, 0, 0, 3, 0, 0, 0], stores: [14, 13], pit: 0,
    pin: 'Tap this pit', intro: 'Tap the glowing pit. Its seed will land on seeds, and the next pit is full too.',
    hint: 'Not that one. Tap the glowing pit to see a relay.',
    pinAfter: 'Relay ended here',
    after: r => `Your seed landed in a pit that already had seeds, and the next pit was not empty. So you picked those up and kept sowing: ${r.relays} relay. It stopped here because the next pit was empty.` },
  { title: 'The capture', board: [2, 0, 0, 4, 0, 0, 0, 0, 3, 0, 0, 0], stores: [14, 13], pit: 0,
    pin: 'Tap this pit', intro: 'Tap the glowing pit. Its last seed will fall into an empty pit.',
    hint: 'Not that one. Tap the glowing pit: its last seed lands in an empty pit.',
    pinAfter: 'Last seed: empty pit',
    after: r => `Your last seed landed in an empty pit, so you captured the ${r.captured} seeds in the very next pit. They went to your store, which now holds ${state.stores[0]}.` },
  { title: 'Finish the game', board: [3, 0, 0, 0, 1, 0, 2, 0, 0, 0, 0, 0], stores: [15, 15], pit: 4,
    pin: 'Tap this pit', intro: 'The other side has only 2 seeds left. Capture them, and the game is over. Tap the right pit.',
    hint: 'Not that one. Find the pit whose last seed lands in an empty pit just before the other side\'s seeds.',
    pinAfter: 'Captured the last seeds',
    after: () => `You captured the last seeds on the other side. When a row is empty the game ends, and you keep everything left on your side. Final score: you ${state.stores[0]}, the computer ${state.stores[1]}. ${state.stores[0] > state.stores[1] ? 'You win!' : 'Well played.'}` }
];
const pinEl = $('pin');
let pinAt = -1, hintTimer = 0;
function setPin(pit, text) {
  if (pit < 0 || !text) { pinAt = -1; pinEl.hidden = true; return; }
  pinAt = pit; pinEl.textContent = text; pinEl.hidden = false; placePin();
}
function placePin() {
  if (pinAt < 0) return;
  pitXZ(pinAt, pitPos);
  scene.project(pitPos.x, 0, 0, scr); // on the midline between the rows, level with the pit
  const w = pinEl.offsetWidth, h = pinEl.offsetHeight;
  const x = Math.max(4, Math.min(window.innerWidth - w - 4, scr.x - w / 2));
  const y = scr.y - h / 2;
  pinEl.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
}
function tutRender() {
  const L = LESSONS[tut.i], last = tut.i === LESSONS.length - 1;
  $('tut-step').textContent = `Lesson ${tut.i + 1} of ${LESSONS.length}`;
  $('tut-title').textContent = L.title;
  $('tut').classList.remove('hint');
  $('tut-text').textContent = tut.phase === 'wait' ? L.intro : tut.phase === 'anim' ? 'Watch the seeds...' : L.after(tut.rec);
  $('tut-next').hidden = tut.phase !== 'done';
  $('tut-next').textContent = last ? 'Finish' : 'Next';
  $('tut-skip').textContent = 'Skip';
}
function stageLesson(i) {
  clearTimeout(cpuTimer); turnToken++; cpuPending = false; clearTimeout(hintTimer);
  const L = LESSONS[i];
  tut.i = i; tut.phase = 'wait'; tut.rec = null;
  vsComputer = false;
  for (let p = 0; p < 12; p++) state.board[p] = L.board[p];
  state.stores[0] = L.stores[0]; state.stores[1] = L.stores[1];
  state.current = 0; state.over = false; state.winner = null;
  display.hardReset(state.board, state.stores);
  refreshLabels(); hideCard(); hidePreview(); scene.push(0);
  setPin(L.pit, L.pin);
  tutRender(); updateStatus();
}
function startTutorial() {
  clearInterval(attractTimer); attractOn = false;
  $('howto').hidden = true; $('challenge').hidden = true; hideCard();
  tut = { i: 0, phase: 'wait', rec: null };
  document.body.classList.add('tutoring');
  $('tut').hidden = false;
  stageLesson(0);
}
function exitTutorial(fresh) {
  if (!tut) return;
  clearTimeout(hintTimer);
  tut = null;
  document.body.classList.remove('tutoring');
  $('tut').hidden = true; setPin(-1);
  if (fresh) newGame();
}
function tutHint(text) {
  clearTimeout(hintTimer);
  $('tut-text').textContent = text; $('tut').classList.add('hint');
  if (!pinEl.hidden) { pinEl.classList.remove('shake'); void pinEl.offsetWidth; pinEl.classList.add('shake'); }
  hintTimer = setTimeout(() => { if (tut) tutRender(); }, 3000);
}
function tutPlay(pit) {
  if (tut.phase === 'wait' && pit === LESSONS[tut.i].pit) {
    clearTimeout(hintTimer);
    if (!doMove(pit)) return false;
    tut.phase = 'anim'; tut.rec = lastRec;
    setPin(-1); tutRender();
    return true;
  }
  tutHint(tut.phase === 'wait' ? LESSONS[tut.i].hint : 'Wait for the seeds to settle, then tap Next.');
  return false;
}
// a lesson waiting on its animation continues the moment the display is idle: no timers
function tutCheck() {
  if (!tut || tut.phase !== 'anim' || !idleNow()) return;
  tut.phase = 'done';
  setPin(tut.rec.last, LESSONS[tut.i].pinAfter);
  tutRender();
}
function tutAdvance() { if (tut.i + 1 < LESSONS.length) stageLesson(tut.i + 1); else exitTutorial(true); }
$('btn-learn').addEventListener('click', () => { sfx.click(); startTutorial(); });
$('tut-next').addEventListener('click', () => { sfx.click(); tutAdvance(); });
$('tut-skip').addEventListener('click', () => { sfx.click(); tutAdvance(); });
$('tut-back').addEventListener('click', () => { sfx.click(); if (tut.i > 0) stageLesson(tut.i - 1); else exitTutorial(true); });
$('tut-exit').addEventListener('click', () => { sfx.click(); exitTutorial(true); });
window.addEventListener('keydown', e => { if (e.key === 'Escape' && tut) exitTutorial(true); });
$('btn-watch').addEventListener('click', () => { sfx.click(); exitTutorial(false); $('howto').hidden = true; $('challenge').hidden = true; startAttract(); });

/* ---------------- share, challenge ---------------- */
function shareText(r) {
  const opp = r.vs ? r.levelName : 'a friend';
  let head;
  if (r.winner === null) head = `I drew ${r.a}-${r.b} with ${opp}`;
  else if (r.winner === 0) head = `I beat ${opp} ${r.a}-${r.b}`;
  else head = r.vs ? `${opp} beat me ${r.b}-${r.a}` : `My friend beat me ${r.b}-${r.a}`;
  const caps = r.seq.slice(0, 24).map(p => (p === 0 ? '🟠' : '⚪')).join('') + (r.seq.length > 24 ? '…' : '');
  const relays = r.relays[0] + r.relays[1];
  const line = (caps || '🌱 no captures') + (relays ? ` 🔁${relays}` : '');
  return `Gebeta ገበጣ: ${head}\n${line}\nCan you do better? ${r.code}`;
}
function cardMsg(t) { $('card-msg').textContent = t; }
async function copyShare() {
  if (!lastResult) return;
  const text = shareText(lastResult), ta = $('share-text');
  ta.value = text;
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    ta.hidden = true; cardMsg('Copied. Paste it to a friend.');
  } catch (e) {
    ta.hidden = false; ta.focus(); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    cardMsg(ok ? 'Copied. Paste it to a friend.' : 'The clipboard was refused. The text is selected: copy it by hand.');
  }
}
function loadImage(src) { return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }
async function drawCardImage(r) {
  const W = 900, H = 1200, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  try { await document.fonts.load('700 100px "Noto Sans Ethiopic"', 'ገበጣ'); } catch (e) { /* fall back to default font */ }
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#3b2616'); bg.addColorStop(1, '#22150d');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#c79a5e'; g.lineWidth = 6; g.strokeRect(24, 24, W - 48, H - 48);
  const im = await loadImage(tibebDataURL());
  if (im) { g.imageSmoothingEnabled = false; for (let x = 0; x < W; x += im.width) g.drawImage(im, x, 40); }
  g.textAlign = 'center'; g.fillStyle = '#f6ead4';
  g.font = '700 96px Georgia, serif'; g.fillText('Gebeta', W / 2, 250);
  g.fillStyle = '#e2b36b'; g.font = '700 130px "Noto Sans Ethiopic", sans-serif'; g.fillText('ገበጣ', W / 2, 410);
  g.fillStyle = '#f6ead4'; g.font = '700 84px Georgia, serif'; g.fillText(r.title, W / 2, 600);
  g.font = '600 56px system-ui, sans-serif';
  g.fillText(r.vs ? `You ${r.a} : ${r.b} Computer` : `Player 1 ${r.a} : ${r.b} Player 2`, W / 2, 690);
  g.fillStyle = '#e8d3ad'; g.font = '500 38px system-ui, sans-serif';
  g.fillText(r.vs ? `Opponent: ${r.levelName} (level ${r.levelNo} of ${r.levelCount})` : 'Opponent: another player', W / 2, 790);
  g.fillText(`Captures ${r.caps[0] + r.caps[1]}   Relays ${r.relays[0] + r.relays[1]}`, W / 2, 850);
  g.fillStyle = '#f6ead4'; g.font = '700 44px ui-monospace, Menlo, Consolas, monospace';
  g.fillText(r.code, W / 2, 1010);
  g.fillStyle = '#e8d3ad'; g.font = '500 30px system-ui, sans-serif'; g.fillText('Challenge code: can you beat it?', W / 2, 1060);
  return c;
}
async function saveImage() {
  if (!lastResult) return;
  const c = await drawCardImage(lastResult);
  c.toBlob(blob => {
    if (!blob) { cardMsg('Could not make the image.'); return; }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `gebeta-${lastResult.seed}-${lastResult.levelId}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    cardMsg('Image saved.');
  }, 'image/png');
}
function parseChallenge(code) {
  const m = /^GEBETA-(-?\d{1,10})-([a-z]+)$/i.exec(String(code || '').trim());
  if (!m) return null;
  const seed = Number(m[1]), id = m[2].toLowerCase();
  if (seed > 2147483647 || seed < -2147483648 || !difficulties.some(d => d.id === id)) return null;
  return { seed, level: id };
}
function startChallenge(code) {
  const c = parseChallenge(code);
  if (!c) return false;
  userTouched = true;
  clearInterval(attractTimer); attractOn = false; exitTutorial(false);
  $('howto').hidden = true; $('challenge').hidden = true;
  setLevel(c.level);
  newGame(c.seed, { vsComputer: true });
  return true;
}
function openChallenge() {
  $('howto').hidden = true; $('challenge-msg').textContent = ''; $('challenge-msg').className = '';
  $('challenge').hidden = false; $('challenge-input').focus();
}
function submitChallenge() {
  if (startChallenge($('challenge-input').value)) { $('challenge-input').value = ''; return; }
  $('challenge-msg').className = 'err';
  $('challenge-msg').textContent = 'That code does not look right. It looks like GEBETA-123456-elder.';
}
$('card-copy').addEventListener('click', () => { sfx.click(); copyShare(); });
$('card-save').addEventListener('click', () => { sfx.click(); saveImage(); });
$('card-replay').addEventListener('click', () => { sfx.click(); if (lastResult) startChallenge(lastResult.code); });
$('card-enter').addEventListener('click', () => { sfx.click(); openChallenge(); });
$('btn-challenge').addEventListener('click', () => { sfx.click(); if ($('challenge').hidden) openChallenge(); else $('challenge').hidden = true; });
$('challenge-go').addEventListener('click', () => { sfx.click(); submitChallenge(); });
$('challenge-close').addEventListener('click', () => { $('challenge').hidden = true; });
$('challenge-input').addEventListener('keydown', e => { if (e.key === 'Enter') submitChallenge(); e.stopPropagation(); });

/* ---------------- test hooks ---------------- */
const touch = fn => (...a) => { userTouched = true; scene.skipIntro(); return fn(...a); };
function idleNow() {
  if (attractOn) return false;
  if (display.busy() || cpuPending) return false;
  if (!display.matches(state.board, state.stores)) { display.snapTo(state.board, state.stores); refreshLabels(); }
  return true;
}
const api = {
  state,
  legalMoves: touch(() => E.legalMovesFor(state.board, state.current)),
  play: touch((pit, fromUi) => {
    void fromUi;
    if (tut) return tutPlay(pit);
    if (attractOn && !fromUi) return false;
    return doMove(pit);
  }),
  reset: touch((seed, opts) => {
    clearInterval(attractTimer); attractOn = false; $('howto').hidden = true; $('challenge').hidden = true;
    exitTutorial(false);
    newGame(seed, opts);
  }),
  pitScreenPos: touch(pit => { scene.refreshCamera(); pitXZ(pit, pitPos); scene.project(pitPos.x, -0.15, pitPos.z, scr); return { x: scr.x, y: scr.y }; }),
  renderedCounts: touch(() => {
    refreshLabels();
    return { board: pitN.map(n => parseInt(n.textContent, 10)), stores: storeN.map(n => parseInt(n.textContent, 10)) };
  }),
  idle: touch(() => idleNow()),
  difficulties,
  setDifficulty: touch(id => setLevel(id)),
  aiMove: touch(() => aiPick()),
  tutorial: touch(on => { if (on) startTutorial(); else exitTutorial(true); return !!tut; }),
  challengeCode: touch(() => `GEBETA-${gameSeed}-${level}`),
  startChallenge: touch(code => startChallenge(code)),
  shareText: touch(() => (lastResult ? shareText(lastResult) : '')),
  cardImage: touch(() => (lastResult ? drawCardImage(lastResult).then(c => c.toDataURL('image/png')) : Promise.resolve(''))),
  attract: touch(on => {
    if (on) { startAttract(); return true; }
    stopAttract(); return false;
  })
};
// play() from the test hook while attract runs is ignored; UI taps use fromUi
window.__game = api;

/* ---------------- loop ---------------- */
let lastFrame = 0;
function frame() {
  const now = performance.now();
  lastFrame = now;
  display.update(now);
  scene.frame(now);
  if (display.labelsDirty) refreshLabels();
  const sig = scene.camSig();
  if (sig !== frame.sig) { frame.sig = sig; positionLabels(); }
  tutCheck();
  // legal-pit glow
  const can = !state.over && !attractOn && !display.busy() && !cardShown;
  if (tut) for (let p = 0; p < 12; p++) glowMask[p] = tut.phase === 'wait' && p === LESSONS[tut.i].pit;
  else for (let p = 0; p < 12; p++) glowMask[p] = can && (vsComputer ? (state.current === 0 && p < 6) : (state.current === (p < 6 ? 0 : 1))) && state.board[p] > 0;
  scene.setGlow(glowMask);
  requestAnimationFrame(frame);
}
const glowMask = new Array(12).fill(false);
frame.sig = 0;
setInterval(() => { const now = performance.now(); if (now - lastFrame > 150) display.update(now); tutCheck(); }, 100);

newGame(gameSeed);
{
  const q = new URLSearchParams(window.location.search).get('challenge');
  if (q !== null) {
    if (startChallenge(q)) $('status').textContent = `Challenge ${q.trim()}: you move first.`;
    else $('status').textContent = 'That challenge code was not understood, so here is a fresh game.';
  }
}
layout();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
scene.startIntro(performance.now());
requestAnimationFrame(frame);

// title screen: after 30 s with no input and no test calls, run the demo
setTimeout(() => { if (!userTouched && !inputSeen && !attractOn) startAttract(); }, 30000);
