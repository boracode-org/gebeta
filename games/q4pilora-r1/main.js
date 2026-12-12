// Gebeta (ገበጣ) — Ethiopian sowing game. 3D board, per-seed animation,
// procedural audio, commentary, computer opponents, attract mode.
import * as THREE from './vendor/three.module.min.js';
import {
  newBoard, applyMove, legalMoves, bestMove, makeRng,
} from './engine.js';
import {
  pitPos, handPos, STORE_POS, BOARD_W, BOARD_D, BOWL_R, TABLE_TOP_Y,
  PIT_DX, PIT_DZ, sceneRotY, fitCamera, applySceneRot,
} from './src/layout.js';

// ---------------------------------------------------------------- helpers
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => t * t * (3 - 2 * t);
const easeOut = (t) => 1 - (1 - t) * (1 - t);

function hash2(a, b) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const reducedMotion = window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
  : false;

// ---------------------------------------------------------------- dom
const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const captionEl = $('caption');
const hintEl = $('hint');
const scoreEl = $('score');
const titleEl = $('title-overlay');
const endEl = $('end-overlay');
const endTextEl = $('end-text');
const diffSel = $('difficulty');
const diffLine = $('difficulty-line');
const muteBtn = $('mute');
const speakBtn = $('speak');
const newBtn = $('new');
const learnBtn = $('learn');
const watchBtn = $('watch');
const tutBar = $('tutorial-bar');
const tutTitle = $('tutorial-title');
const tutProgress = $('tutorial-progress');
const tutText = $('tutorial-text');
const tutBack = $('tutorial-back');
const tutSkip = $('tutorial-skip');
const tutNext = $('tutorial-next');
const titleLearn = $('title-learn');
const titleWatch = $('title-watch');
const challengeInput = $('challenge-input');
const challengeGo = $('challenge-go');
const endStatsEl = $('end-stats');
const endOppEl = $('end-opp');
const endCodeEl = $('end-code');
const endCopyBtn = $('end-copy');
const endSaveBtn = $('end-save');
const endAgainBtn = $('end-again');
const endFallback = $('end-fallback');

// ---------------------------------------------------------------- state
const state = {
  board: newBoard(),
  stores: [0, 0],
  current: 0,
  over: false,
  winner: null,
};

let gameSeed = (Math.random() * 2 ** 31) | 0;
let rng = makeRng(gameSeed);          // gameplay randomness, reseeded on reset
let vsComputer = true;
let attractOn = false;
let difficulty = 'neighbour';
let computerTimer = null;
let attractTimer = null;
let endTimer = null;
let userInteracted = false;
let apiUsed = false;
let started = false;                   // title dismissed / game begun
let gameStats = { captures: 0, relays: 0 }; // per game, for the share card
let challengeCode = '';
let lastResult = null;               // full result of the most recent move

// Tutorial: never automatic — only the Learn buttons start it.
const tutorial = { active: false, index: 0, phase: 'idle' };
let tutWaiter = 0;

const DIFFS = [
  { id: 'newcomer', name: 'Newcomer', line: 'Newcomer — still learning the pits, plays with a light hand.' },
  { id: 'neighbour', name: 'Neighbour', line: 'Neighbour — a friendly rival who likes an easy capture.' },
  { id: 'elder', name: 'Village Elder', line: 'Village Elder — patient and deep-reading. A hard game.' },
];

// ---------------------------------------------------------------- tutorial lessons
// Four staged positions, each solved by the player's own taps. The lesson
// explains, on the board, what just happened and why.
const LESSONS = [
  {
    title: 'Lesson 1 — Your first move',
    board: () => new Array(12).fill(3),
    stores: () => [0, 0],
    prompt: 'You play the near row — the six pits closest to you. Tap any one of them to lift its seeds and sow.',
    hint: 'Tap one of the six glowing pits in your row — any of them works.',
    accepts: (pit) => pit >= 0 && pit < 6,
    explain: (r) => {
      let t = `You lifted ${r.trace.lifts[0].seeds} seeds from pit ${r.pit} and sowed them one by one, anticlockwise. `;
      if (r.trace.relayCount > 0) {
        t += `Some sowings landed on seeded ground, so the hand relayed ${r.trace.relayCount} time${r.trace.relayCount === 1 ? '' : 's'}. The next lesson shows that clearly.`;
      } else {
        t += 'The turn ends where the last seed lands. In a real game your rival would now move.';
      }
      return t;
    },
  },
  {
    title: 'Lesson 2 — The relay',
    board: () => [0, 3, 3, 3, 3, 4, 0, 0, 0, 0, 0, 0],
    stores: () => [0, 0],
    prompt: 'Pit 1 — the second pit from the left in your row — holds 3 seeds. Tap it, and watch what happens when a sowing lands on a pit that already has seeds.',
    hint: 'Tap pit 1 — the second pit from the left in your row.',
    accepts: (pit) => pit === 1,
    explain: (r) => (r.trace.relayCount > 0
      ? `Relay! Your last seed landed in a pit that already held seeds, so the next pit lifted its seeds into your hand and the sow kept going. Relays are how long turns are built — this one relayed ${r.trace.relayCount} time.`
      : 'Look again at the board: a relay happens when the last seed lands on seeded ground and the next pit hands its seeds to the hand.'),
  },
  {
    title: 'Lesson 3 — The capture',
    board: () => [0, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0, 2],
    stores: () => [0, 0],
    prompt: 'Pit 2 — the third pit from the left — holds 3 seeds, and pit 6 holds 4. Tap pit 2 and see what happens when a seed lands on empty ground.',
    hint: 'Tap pit 2 — the third pit from the left in your row.',
    accepts: (pit) => pit === 2,
    explain: (r) => {
      const cap = r.trace.captures.find((c) => c.seeds > 0);
      return (cap
        ? `Capture! Your last seed landed in an empty pit, so the ${cap.seeds} seeds in the very next pit flew straight into your store. Captures are how a big store is built.`
        : 'The turn ended without a capture this time — a capture needs the last seed to land on empty ground, with seeds right after it.');
    },
  },
  {
    title: 'Lesson 4 — Finishing the game',
    board: () => [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
    stores: () => [14, 10],
    prompt: 'Your store leads 14–10, and pit 5 — the rightmost pit in your row, beside your basket — holds the last seed left in it. Tap pit 5 to finish the game.',
    hint: 'Tap pit 5 — the rightmost pit in your row, next to your basket.',
    accepts: (pit) => pit === 5,
    explain: (r) => `The game ends when one row is empty. Your rival gathers the seeds still on the board — but your store was bigger, so you win ${r.stores[0]} to ${r.stores[1]}. Sow, relay, capture, count: that is Gebeta.`,
  },
];

// ---------------------------------------------------------------- commentary
const LINES = {
  move: [
    'A steady hand: {n} seeds sweep from pit {p}.',
    'The seeds leave pit {p} and dance across the board.',
    'Pit {p} empties — {n} seeds on the move.',
    'A clever sowing from pit {p}: {n} seeds find new homes.',
  ],
  relay: [
    'Relay! The hand gathers {n} more seeds and keeps sowing.',
    'One more turn of the hand — {n} seeds join the sow.',
    'The seeds bounce on: a relay of {n} from the next pit.',
    'And again! {n} seeds lift and fly onward.',
  ],
  capture: [
    'Capture! {n} seeds travel to the basket.',
    'A tidy capture — {n} seeds banked for the store.',
    'The hand closes: {n} seeds captured.',
    'Harvest! {n} seeds gathered into the basket.',
  ],
  gameover: [
    'Game over — {a} to {b}. Well played.',
    'The board is empty. Final count {a} to {b}.',
    'Gebeta ends: {a} against {b}. A good game.',
  ],
};

function pickLine(kind, vars) {
  const arr = LINES[kind];
  const line = arr[Math.floor(rng() * arr.length)];
  return line.replace(/\{(\w)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : ''));
}

function captionOnly(text) {
  // On-screen caption without a commentary event (tutorial text is not play).
  captionEl.textContent = text;
  captionEl.classList.remove('flash');
  void captionEl.offsetWidth;
  captionEl.classList.add('flash');
}

let speechOn = false;
function comment(kind, text) {
  captionEl.textContent = text;
  captionEl.classList.remove('flash');
  void captionEl.offsetWidth;
  captionEl.classList.add('flash');
  try {
    window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
  } catch (e) { /* never throw */ }
  if (speechOn) {
    try {
      if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US';
        const v = window.speechSynthesis.getVoices().filter((x) => /^en/i.test(x.lang));
        if (v.length) u.voice = v[0];
        window.speechSynthesis.speak(u);
      }
    } catch (e) { /* silent */ }
  }
}

// ---------------------------------------------------------------- audio
let actx = null;
let muted = localStorage.getItem('gebeta-muted') === '1';

function audio() {
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) { actx = null; }
  }
  if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}

function blip(freq, dur, type, gain, decay) {
  const a = audio();
  if (!a || muted) return;
  const t = a.currentTime;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (decay || dur));
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noiseBurst(dur, freq, gain) {
  const a = audio();
  if (!a || muted) return;
  const t = a.currentTime;
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 1.2;
  const g = a.createGain();
  g.gain.value = gain || 0.2;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

const sfx = {
  tick() { noiseBurst(0.05, 1400 + Math.random() * 900, 0.16); },
  lift() { blip(300 + Math.random() * 60, 0.16, 'triangle', 0.10, 0.14); noiseBurst(0.09, 700, 0.06); },
  capture() {
    noiseBurst(0.16, 500, 0.22);
    blip(220, 0.25, 'sine', 0.14, 0.22);
    setTimeout(() => blip(330, 0.22, 'sine', 0.10, 0.2), 90);
  },
  ui() { blip(660, 0.06, 'square', 0.05, 0.05); },
  win() { [440, 550, 660, 880].forEach((f, i) => setTimeout(() => blip(f, 0.3, 'triangle', 0.12, 0.28), i * 130)); },
  lose() { [330, 262, 208, 165].forEach((f, i) => setTimeout(() => blip(f, 0.32, 'triangle', 0.10, 0.3), i * 150)); },
  draw() { [392, 392, 330].forEach((f, i) => setTimeout(() => blip(f, 0.28, 'triangle', 0.10, 0.26), i * 160)); },
};

function setMuted(m) {
  muted = m;
  localStorage.setItem('gebeta-muted', m ? '1' : '0');
  muteBtn.textContent = m ? 'Sound off' : 'Sound on';
  muteBtn.setAttribute('aria-pressed', String(!m));
}
muteBtn.addEventListener('click', () => { userInteracted = true; audio(); sfx.ui(); setMuted(!muted); });
setMuted(muted);

try {
  speechOn = localStorage.getItem('gebeta-speech') === '1';
} catch (e) { speechOn = false; }
function setSpeech(on) {
  speechOn = on;
  try { localStorage.setItem('gebeta-speech', on ? '1' : '0'); } catch (e) { /* ignore */ }
  speakBtn.textContent = on ? 'Voice on' : 'Voice off';
  speakBtn.setAttribute('aria-pressed', String(on));
  if (!on && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }
}
speakBtn.addEventListener('click', () => { userInteracted = true; sfx.ui(); setSpeech(!speechOn); });
setSpeech(speechOn);

// ---------------------------------------------------------------- three: renderer
function detectSoftwareGL() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rn = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software|basic render/i.test(rn);
  } catch (e) {
    return false;
  }
}
const softwareGL = detectSoftwareGL();
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !softwareGL });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, softwareGL ? 1 : 2));
  renderer.shadowMap.enabled = !softwareGL;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
} catch (e) {
  renderer = null; // no WebGL: the game keeps running headlessly
}
window.__renderer = renderer;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a1d12);
scene.fog = new THREE.Fog(0x2a1d12, 18, 34);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);

// Lights: warm late afternoon.
const hemi = new THREE.HemisphereLight(0xffe6c4, 0x5a4028, 0.75);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd9a0, 2.1);
sun.position.set(6, 9, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -9; sun.shadow.camera.right = 9;
sun.shadow.camera.top = 9; sun.shadow.camera.bottom = -9;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 30;
sun.shadow.bias = -0.0015;
scene.add(sun);
if (!softwareGL) {
  const fill = new THREE.DirectionalLight(0x8fb0d8, 0.25);
  fill.position.set(-5, 4, -6);
  scene.add(fill);
}

// World group: everything that rotates in portrait.
const world = new THREE.Group();
scene.add(world);

// ---------------------------------------------------------------- textures
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Carved wood with grain, tool marks and worn, darker edges.
const woodTex = canvasTexture(1024, 512, (g, w, h) => {
  g.fillStyle = '#7a5230';
  g.fillRect(0, 0, w, h);
  // grain: long wavy strokes
  for (let i = 0; i < 220; i++) {
    const y0 = Math.random() * h;
    const amp = 2 + Math.random() * 7;
    const per = 60 + Math.random() * 160;
    const dark = Math.random() < 0.5;
    g.strokeStyle = dark ? 'rgba(58,34,16,0.20)' : 'rgba(190,140,90,0.14)';
    g.lineWidth = 0.6 + Math.random() * 2.2;
    g.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = y0 + Math.sin((x / per) * Math.PI * 2 + i) * amp + Math.sin(x * 0.013 + i * 3) * 2;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  // knots
  for (let i = 0; i < 7; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    for (let r = 14; r > 2; r -= 3) {
      g.strokeStyle = 'rgba(50,28,12,0.25)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(x, y, r * 1.6, r, 0.3, 0, Math.PI * 2);
      g.stroke();
    }
  }
  // tool marks: shallow arc scrapes
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    const r = 8 + Math.random() * 26;
    const a0 = Math.random() * Math.PI * 2;
    g.strokeStyle = 'rgba(40,22,10,0.10)';
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    g.arc(x, y, r, a0, a0 + 0.5 + Math.random());
    g.stroke();
    g.strokeStyle = 'rgba(210,160,105,0.10)';
    g.beginPath();
    g.arc(x, y + 1.5, r, a0, a0 + 0.5);
    g.stroke();
  }
  // worn edges: darker, smoother band near borders
  const edge = g.createLinearGradient(0, 0, 0, h);
  edge.addColorStop(0, 'rgba(46,26,12,0.55)');
  edge.addColorStop(0.10, 'rgba(46,26,12,0.12)');
  edge.addColorStop(0.5, 'rgba(46,26,12,0)');
  edge.addColorStop(0.9, 'rgba(46,26,12,0.12)');
  edge.addColorStop(1, 'rgba(46,26,12,0.55)');
  g.fillStyle = edge;
  g.fillRect(0, 0, w, h);
  const edge2 = g.createLinearGradient(0, 0, w, 0);
  edge2.addColorStop(0, 'rgba(46,26,12,0.5)');
  edge2.addColorStop(0.07, 'rgba(46,26,12,0)');
  edge2.addColorStop(0.93, 'rgba(46,26,12,0)');
  edge2.addColorStop(1, 'rgba(46,26,12,0.5)');
  g.fillStyle = edge2;
  g.fillRect(0, 0, w, h);
});
woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;

// Smooth dark wood for bowl insides.
const bowlTex = canvasTexture(256, 256, (g, w, h) => {
  const grad = g.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w / 2);
  grad.addColorStop(0, '#241206');
  grad.addColorStop(0.7, '#33200e');
  grad.addColorStop(1, '#4a2f16');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) {
    g.strokeStyle = 'rgba(90,60,30,0.10)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(w / 2, h / 2, 6 + Math.random() * (w / 2 - 6), 0, Math.PI * 2);
    g.stroke();
  }
});

// One thin tibeb band: repeated diamonds, crosses and steps on off-white.
const tibebTex = canvasTexture(1024, 96, (g, w, h) => {
  g.fillStyle = '#f2ead8';
  g.fillRect(0, 0, w, h);
  const cols = ['#8e2f23', '#274a78', '#c98a2d', '#3f6b4a'];
  const cell = 64;
  for (let x = 0; x < w; x += cell) {
    const c = cols[(x / cell) % cols.length];
    const cx = x + cell / 2, cy = h / 2;
    const kind = (x / cell) % 3;
    g.fillStyle = c;
    if (kind === 0) {           // diamond
      g.beginPath();
      g.moveTo(cx, cy - 26); g.lineTo(cx + 22, cy); g.lineTo(cx, cy + 26); g.lineTo(cx - 22, cy);
      g.closePath(); g.fill();
      g.fillStyle = '#f2ead8';
      g.beginPath();
      g.moveTo(cx, cy - 12); g.lineTo(cx + 10, cy); g.lineTo(cx, cy + 12); g.lineTo(cx - 10, cy);
      g.closePath(); g.fill();
    } else if (kind === 1) {    // cross
      g.fillRect(cx - 5, cy - 24, 10, 48);
      g.fillRect(cx - 24, cy - 5, 48, 10);
    } else {                    // steps
      for (let s = 0; s < 4; s++) {
        g.fillRect(cx - 24 + s * 6, cy + 18 - s * 12, 48 - s * 12, 6);
      }
    }
  }
  // thin borders top and bottom
  g.fillStyle = '#8e2f23';
  g.fillRect(0, 0, w, 5);
  g.fillRect(0, h - 5, w, 5);
});
tibebTex.wrapS = THREE.RepeatWrapping;
tibebTex.repeat.set(3, 1);

// Woven basket texture.
const weaveTex = canvasTexture(256, 256, (g, w, h) => {
  g.fillStyle = '#9a6b3a';
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) {
    for (let x = 0; x < w; x += 16) {
      const o = (y / 16) % 2 ? 8 : 0;
      g.fillStyle = ((x + y) / 16) % 2 ? '#8a5c30' : '#a87844';
      g.fillRect(x + o % 8, y, 14, 14);
      g.strokeStyle = 'rgba(60,35,15,0.5)';
      g.strokeRect(x + o % 8, y, 14, 14);
    }
  }
});
weaveTex.wrapS = weaveTex.wrapT = THREE.RepeatWrapping;
weaveTex.repeat.set(3, 1);

// Packed earth ground.
const groundTex = canvasTexture(512, 512, (g, w, h) => {
  g.fillStyle = '#6e5136';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    const v = Math.random();
    g.fillStyle = v < 0.5 ? 'rgba(90,66,42,0.5)' : 'rgba(58,40,24,0.5)';
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = 'rgba(40,26,14,0.3)';
    g.beginPath();
    const x = Math.random() * w, y = Math.random() * h;
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60);
    g.stroke();
  }
});
groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
groundTex.repeat.set(6, 6);

// ---------------------------------------------------------------- scene build
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(30, 40),
  new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Low wooden table (rekebot) — lives in world so it turns with the board.
const tableMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.9, color: 0x9a7a55 });
const tableTop = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W + 2.6, 0.22, BOARD_D + 2.2), tableMat);
tableTop.position.y = TABLE_TOP_Y - 0.11;
tableTop.receiveShadow = true;
tableTop.castShadow = true;
world.add(tableTop);
const legGeo = new THREE.CylinderGeometry(0.16, 0.2, TABLE_TOP_Y - 0.2, 10);
{
  const legs = new THREE.InstancedMesh(legGeo, tableMat, 4);
  const d = new THREE.Object3D();
  const spots = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (let i = 0; i < 4; i++) {
    d.position.set(spots[i][0] * (BOARD_W / 2 + 0.7), (TABLE_TOP_Y - 0.2) / 2, spots[i][1] * (BOARD_D / 2 + 0.6));
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 1, 1);
    d.updateMatrix();
    legs.setMatrixAt(i, d.matrix);
  }
  legs.castShadow = true;
  world.add(legs);
}

// Board slab with carved depressions (vertex-displaced top).
const boardGeo = new THREE.PlaneGeometry(BOARD_W, BOARD_D, 168, 72);
boardGeo.rotateX(-Math.PI / 2);
{
  const pos = boardGeo.attributes.position;
  const p = new THREE.Vector3();
  const pit = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    let y = 0;
    for (let k = 0; k < 12; k++) {
      pitPos(k, pit);
      const d = Math.hypot(p.x - pit.x, p.z - pit.z);
      if (d < BOWL_R * 1.9) {
        // depression + raised worn rim
        const t = clamp(1 - d / (BOWL_R * 1.55), 0, 1);
        y -= 0.16 * easeOut(t);
        const rim = Math.exp(-Math.pow((d - BOWL_R * 1.25) / 0.12, 2));
        y += 0.045 * rim;
      }
    }
    // gentle overall wear: centre slightly dished
    y -= 0.02 * Math.cos((p.x / BOARD_W) * Math.PI) * Math.cos((p.z / BOARD_D) * Math.PI);
    pos.setY(i, y);
  }
  boardGeo.computeVertexNormals();
}
const boardMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.85 });
const boardTop = new THREE.Mesh(boardGeo, boardMat);
boardTop.position.y = TABLE_TOP_Y + 0.001;
boardTop.receiveShadow = true;
world.add(boardTop);

// Board sides (skirt) so it reads as a thick slab.
const skirtMat = new THREE.MeshStandardMaterial({ color: 0x5f3d20, roughness: 0.95 });
const skirt = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W, 0.3, BOARD_D), skirtMat);
skirt.position.y = TABLE_TOP_Y - 0.15;
skirt.receiveShadow = true;
world.add(skirt);

// Pits: dark smooth bowls sunk into the board.
const bowlGeo = new THREE.SphereGeometry(BOWL_R, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
bowlGeo.rotateX(Math.PI); // opening up
const bowlMat = new THREE.MeshStandardMaterial({
  map: bowlTex, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide,
});
const pitWorld = [];
{
  const bowls = new THREE.InstancedMesh(bowlGeo, bowlMat, 12);
  const rimGeo = new THREE.TorusGeometry(BOWL_R * 1.02, 0.028, 8, 28);
  rimGeo.rotateX(Math.PI / 2);
  const rims = new THREE.InstancedMesh(
    rimGeo,
    new THREE.MeshStandardMaterial({ color: 0x3a2410, roughness: 0.8 }),
    12
  );
  const d = new THREE.Object3D();
  for (let i = 0; i < 12; i++) {
    pitPos(i, d.position);
    d.position.y = TABLE_TOP_Y + 0.14;   // rim slightly above surface
    d.rotation.set(0, 0, 0);
    d.scale.set(1, 0.62, 1);
    d.updateMatrix();
    bowls.setMatrixAt(i, d.matrix);
    pitWorld.push(new THREE.Vector3().copy(d.position));
    d.scale.set(1, 1, 1);
    d.position.y += 0.005;
    d.updateMatrix();
    rims.setMatrixAt(i, d.matrix);
  }
  bowls.receiveShadow = true;
  world.add(bowls);
  world.add(rims);
}

// Tibeb band along the board's near rim (one thin band).
const tibeb = new THREE.Mesh(
  new THREE.PlaneGeometry(BOARD_W * 0.96, 0.34),
  new THREE.MeshStandardMaterial({ map: tibebTex, roughness: 0.95 })
);
tibeb.rotation.x = -Math.PI / 2;
tibeb.position.set(0, TABLE_TOP_Y + 0.012, BOARD_D / 2 - 0.28);
world.add(tibeb);

// Stores: woven mesob-style baskets.
const basketGeo = new THREE.LatheGeometry(
  [
    new THREE.Vector2(0.02, 0), new THREE.Vector2(0.42, 0.02),
    new THREE.Vector2(0.55, 0.18), new THREE.Vector2(0.58, 0.42),
    new THREE.Vector2(0.52, 0.5), new THREE.Vector2(0.46, 0.46),
    new THREE.Vector2(0.44, 0.2), new THREE.Vector2(0.02, 0.12),
  ], 22
);
const basketMat = new THREE.MeshStandardMaterial({ map: weaveTex, roughness: 1, side: THREE.DoubleSide });
for (let s = 0; s < 2; s++) {
  const b = new THREE.Mesh(basketGeo, basketMat);
  b.position.copy(STORE_POS[s]);
  b.castShadow = true;
  b.receiveShadow = true;
  world.add(b);
}

// Props: a clay jebena and two small sini cups, at the back edge.
const clayMat = new THREE.MeshStandardMaterial({ color: 0x2e1c10, roughness: 0.6 });
const jebena = new THREE.Group();
{
  const body = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.02, 0), new THREE.Vector2(0.34, 0.05), new THREE.Vector2(0.42, 0.3),
    new THREE.Vector2(0.3, 0.62), new THREE.Vector2(0.12, 0.78), new THREE.Vector2(0.09, 0.95),
    new THREE.Vector2(0.13, 1.0),
  ], 18), clayMat);
  body.castShadow = true;
  jebena.add(body);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.4, 8), clayMat);
  spout.position.set(0.3, 0.55, 0);
  spout.rotation.z = -0.7;
  jebena.add(spout);
}
jebena.position.set(-BOARD_W / 2 - 0.4, TABLE_TOP_Y, -BOARD_D / 2 - 0.55);
jebena.scale.setScalar(0.9);
world.add(jebena);
const cupGeo = new THREE.CylinderGeometry(0.14, 0.1, 0.16, 14, 1, true);
const cupMat = new THREE.MeshStandardMaterial({ color: 0xf0e8d8, roughness: 0.5, side: THREE.DoubleSide });
for (const [cx, cz] of [[-BOARD_W / 2 + 0.4, -BOARD_D / 2 - 0.6], [-BOARD_W / 2 + 0.95, -BOARD_D / 2 - 0.35]]) {
  const cup = new THREE.Mesh(cupGeo, cupMat);
  cup.position.set(cx, TABLE_TOP_Y + 0.08, cz);
  cup.castShadow = true;
  world.add(cup);
}
// A little scattered grass at the table's edge.
{
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x4a6b32, roughness: 1 });
  const blade = new THREE.BoxGeometry(0.02, 0.005, 0.5);
  const g = new THREE.InstancedMesh(blade, grassMat, 26);
  const d = new THREE.Object3D();
  for (let i = 0; i < 26; i++) {
    d.position.set(
      BOARD_W / 2 + 0.6 + (hash2(i, 7) - 0.5) * 2.2,
      0.01,
      BOARD_D / 2 + 1.2 + (hash2(i, 13) - 0.5) * 1.6
    );
    d.rotation.set(-0.1 - hash2(i, 5) * 0.2, hash2(i, 3) * Math.PI, 0);
    d.scale.set(1, 1, 1);
    d.updateMatrix();
    g.setMatrixAt(i, d.matrix);
  }
  world.add(g);
}

// ---------------------------------------------------------------- seeds
const SEED_CAP = 320;
{
  var seedGeo = new THREE.IcosahedronGeometry(0.085, 1);
  const sp = seedGeo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < sp.count; i++) {
    v.fromBufferAttribute(sp, i);
    const j = 0.75 + hash2(Math.round(v.x * 997), Math.round(v.y * 991) + Math.round(v.z * 983) * 7) * 0.5;
    v.multiplyScalar(j);
    sp.setXYZ(i, v.x, v.y * 0.82, v.z);
  }
  seedGeo.computeVertexNormals();
}
const seedMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
const seeds = new THREE.InstancedMesh(seedGeo, seedMat, SEED_CAP);
seeds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
seeds.castShadow = true;
seeds.count = 0;
seeds.frustumCulled = false;
{
  const c = new THREE.Color();
  for (let i = 0; i < SEED_CAP; i++) {
    const t = hash2(i, 91);
    // dried-seed tones: ochre, umber, sand, grey-brown
    c.setHSL(0.07 + t * 0.06, 0.35 + hash2(i, 17) * 0.25, 0.3 + hash2(i, 29) * 0.3);
    seeds.setColorAt(i, c);
  }
  seeds.instanceColor.needsUpdate = true;
}
world.add(seeds);

// Slot positions (stable per pit+index): shallow mound in the bowl.
const _sp = new THREE.Vector3();
function slotPos(pit, idx, out) {
  out = out || _sp;
  pitPos(pit, out);
  const r = BOWL_R * 0.62 * Math.sqrt((idx + 0.6) / 42);
  const a = idx * 2.39996 + hash2(pit, 5) * 6.28;
  out.x += Math.cos(a) * r + (hash2(pit, idx * 2 + 1) - 0.5) * 0.03;
  out.z += Math.sin(a) * r + (hash2(pit, idx * 2 + 77) - 0.5) * 0.03;
  out.y = TABLE_TOP_Y + 0.02 + Math.min(idx, 40) * 0.012 + hash2(pit, idx) * 0.015;
  return out;
}
function storeSlot(store, idx, out) {
  out = out || _sp;
  const base = STORE_POS[store];
  const r = 0.4 * Math.sqrt((idx + 0.5) / 34);
  const a = idx * 2.39996 + store * 1.7;
  out.set(
    base.x + Math.cos(a) * r,
    base.y + 0.16 + Math.min(idx, 30) * 0.014 + hash2(store + 40, idx) * 0.02,
    base.z + Math.sin(a) * r
  );
  return out;
}

// ---------------------------------------------------------------- labels
function makeLabel() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const spr = new THREE.Sprite(mat);
  spr.scale.set(0.62, 0.62, 1);
  spr.renderOrder = 5;
  world.add(spr);
  return { canvas: c, tex, spr, val: -1 };
}
function drawLabel(L, n) {
  if (L.val === n) return;
  L.val = n;
  const g = L.canvas.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.font = '700 74px "Noto Sans", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(30,16,6,0.9)';
  g.strokeText(String(n), 64, 68);
  g.fillStyle = '#f5e9d0';
  g.fillText(String(n), 64, 68);
  L.tex.needsUpdate = true;
}
const pitLabels = [];
for (let i = 0; i < 12; i++) {
  const L = makeLabel();
  pitPos(i, L.spr.position);
  L.spr.position.y = TABLE_TOP_Y + 0.62;
  pitLabels.push(L);
}
const storeLabels = [];
for (let s = 0; s < 2; s++) {
  const L = makeLabel();
  L.spr.position.copy(STORE_POS[s]);
  L.spr.position.y = TABLE_TOP_Y + 0.95;
  storeLabels.push(L);
}

// Legal-move glow rings + ghost preview.
const glowRings = [];
for (let i = 0; i < 12; i++) {
  const m = new THREE.Mesh(
    new THREE.RingGeometry(BOWL_R * 1.1, BOWL_R * 1.45, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffc46b, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  m.rotation.x = -Math.PI / 2;
  pitPos(i, m.position);
  m.position.y = TABLE_TOP_Y + 0.03;
  world.add(m);
  glowRings.push(m);
}
const ghostGeo = new THREE.IcosahedronGeometry(0.07, 1);
const ghostMat = new THREE.MeshBasicMaterial({ color: 0xffe9b8, transparent: true, opacity: 0.4, depthWrite: false });
const ghosts = [];
for (let i = 0; i < 18; i++) {
  const m = new THREE.Mesh(ghostGeo, ghostMat);
  m.visible = false;
  world.add(m);
  ghosts.push(m);
}

// Dust puff for captures (pre-allocated points).
const DUST_N = 26;
const dustGeo = new THREE.BufferGeometry();
const dustPos = new Float32Array(DUST_N * 3);
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dustMat = new THREE.PointsMaterial({
  color: 0xd8c29a, size: 0.09, transparent: true, opacity: 0, depthWrite: false,
});
const dust = new THREE.Points(dustGeo, dustMat);
dust.frustumCulled = false;
world.add(dust);
const dustVel = new Float32Array(DUST_N * 3);
let dustLife = 0;
function puffDust(at) {
  for (let i = 0; i < DUST_N; i++) {
    dustPos[i * 3] = at.x; dustPos[i * 3 + 1] = at.y + 0.1; dustPos[i * 3 + 2] = at.z;
    const a = hash2(i, (Math.random() * 1000) | 0) * Math.PI * 2;
    const s = 0.6 + hash2(i, 7) * 1.2;
    dustVel[i * 3] = Math.cos(a) * s * 0.5;
    dustVel[i * 3 + 1] = 0.8 + hash2(i, 11) * 0.9;
    dustVel[i * 3 + 2] = Math.sin(a) * s * 0.5;
  }
  dustGeo.attributes.position.needsUpdate = true;
  dustLife = 1;
}

// ---------------------------------------------------------------- animation
// Displayed counts (what the player can see). Equals state when idle.
const visBoard = state.board.slice();
const visStores = [0, 0];

const animQueue = [];      // pending moves: {ev:[], dur, elapsed, over}
let currentMove = null;    // {ev, dur, elapsed}
let timeScale = 1;

const D = { lift: 240, beat: 90, drop: 110, pause: 150, fly: 340, sweepStep: 46, sweepFly: 520 };
if (reducedMotion) { D.lift *= 0.55; D.beat *= 0.5; D.drop *= 0.6; D.fly *= 0.6; }

// flight pool
const FLIGHT_CAP = 96;
const flights = [];
for (let i = 0; i < FLIGHT_CAP; i++) {
  flights.push({
    active: false, t0: 0, t1: 0, kind: 0, // 0 drop, 1 lift, 2 fly, 3 sweep
    fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0, arc: 0, idx: 0,
  });
}
function freeFlight() {
  for (const f of flights) if (!f.active) return f;
  return null;
}

// Held (in-hand) cluster: seeds waiting above the current hand pit.
let held = 0;
let heldPit = -1;

function buildMove(trace, isOver, finalBoard) {
  const ev = [];
  let t = 0;
  let si = 0;
  for (let b = 0; b < trace.lifts.length; b++) {
    const lift = trace.lifts[b];
    ev.push({ kind: 'lift', t, dur: D.lift, pit: lift.pit, seeds: lift.seeds, fired: false, done: false });
    t += D.lift;
    ev.push({ kind: 'beat', t, dur: D.beat, fired: false, done: false });
    t += D.beat;
    while (si < trace.sowings.length && trace.sowings[si].from === lift.pit) {
      const s = trace.sowings[si++];
      ev.push({ kind: 'drop', t, dur: D.drop, from: s.from, to: s.to, fired: false, done: false });
      t += D.drop;
    }
  }
  for (const cap of trace.captures) {
    if (cap.seeds <= 0) continue; // nothing to fly, nothing to hear
    ev.push({ kind: 'pause', t, dur: D.pause, fired: false, done: false });
    t += D.pause;
    ev.push({ kind: 'capture', t, dur: D.fly, pit: cap.from, seeds: cap.seeds, store: cap.store, fired: false, done: false });
    t += D.fly;
    ev.push({ kind: 'pop', t, dur: 260, store: cap.store, fired: false, done: false });
    t += 260;
  }
  if (trace.sweep && trace.sweep.before) {
    // gather the remaining board seeds into the winner's store
    let stagger = 0;
    for (let p = 0; p < 12; p++) {
      const n = trace.sweep.before[p];
      for (let k = 0; k < n; k++) {
        ev.push({
          kind: 'sweepseed', t: t + stagger, dur: D.sweepFly, pit: p, idx: k,
          store: trace.sweep.to, fired: false, done: false,
        });
        stagger += D.sweepStep;
      }
    }
    t += stagger + D.sweepFly;
  }
  return { ev, dur: Math.max(t, 1), elapsed: 0, over: isOver };
}

function fireEvent(e, move, nowAbs) {
  switch (e.kind) {
    case 'lift': {
      held = e.seeds;
      heldPit = e.pit;
      visBoard[e.pit] = Math.max(0, visBoard[e.pit] - e.seeds);
      refreshLabels();
      sfx.lift();
      // lift flights: from old slots to the hand
      for (let k = 0; k < e.seeds; k++) {
        const f = freeFlight();
        if (!f) break;
        f.active = true; f.kind = 1;
        f.t0 = nowAbs; f.t1 = nowAbs + e.dur * timeScale;
        slotPos(e.pit, visBoard[e.pit] + k, tmpV);
        f.fx = tmpV.x; f.fy = tmpV.y; f.fz = tmpV.z;
        handPos(e.pit, tmpV);
        f.tx = tmpV.x + (hash2(e.pit, k) - 0.5) * 0.24;
        f.ty = tmpV.y + (hash2(k, e.pit) - 0.5) * 0.1;
        f.tz = tmpV.z + (hash2(k * 3, e.pit) - 0.5) * 0.24;
        f.arc = 0.1; f.idx = k;
      }
      break;
    }
    case 'beat': break;
    case 'drop': {
      const slot = visBoard[e.to];
      const f = freeFlight();
      if (f) {
        f.active = true; f.kind = 0;
        f.t0 = nowAbs; f.t1 = nowAbs + e.dur * timeScale;
        handPos(e.from, tmpV);
        f.fx = tmpV.x + (hash2(e.to, slot) - 0.5) * 0.24;
        f.fy = tmpV.y - 0.05;
        f.fz = tmpV.z + (hash2(slot, e.to) - 0.5) * 0.24;
        slotPos(e.to, slot, tmpV);
        f.tx = tmpV.x; f.ty = tmpV.y; f.tz = tmpV.z;
        f.arc = 0.55; f.idx = slot;
      }
      held = Math.max(0, held - 1);
      visBoard[e.to] += 1;
      refreshLabels();
      sfx.tick();
      break;
    }
    case 'pause': break;
    case 'capture': {
      const n = Math.min(e.seeds, visBoard[e.pit]);
      for (let k = 0; k < n; k++) {
        const f = freeFlight();
        if (!f) break;
        f.active = true; f.kind = 2;
        f.t0 = nowAbs; f.t1 = nowAbs + e.dur * timeScale;
        slotPos(e.pit, k, tmpV);
        f.fx = tmpV.x; f.fy = tmpV.y; f.fz = tmpV.z;
        storeSlot(e.store, visStores[e.store] + k, tmpV);
        f.tx = tmpV.x; f.ty = tmpV.y; f.tz = tmpV.z;
        f.arc = 1.1; f.idx = k;
      }
      visBoard[e.pit] = Math.max(0, visBoard[e.pit] - n);
      visStores[e.store] += n;
      refreshLabels();
      popLabels[e.store] = 1;
      sfx.capture();
      puffDust(STORE_POS[e.store]);
      if (n >= 5) shake = Math.max(shake, 0.5);
      break;
    }
    case 'pop': break;
    case 'sweepseed': {
      const f = freeFlight();
      if (f) {
        f.active = true; f.kind = 3;
        f.t0 = nowAbs; f.t1 = nowAbs + e.dur * timeScale;
        slotPos(e.pit, e.idx, tmpV);
        f.fx = tmpV.x; f.fy = tmpV.y; f.fz = tmpV.z;
        storeSlot(e.store, visStores[e.store], tmpV);
        f.tx = tmpV.x; f.ty = tmpV.y; f.tz = tmpV.z;
        f.arc = 0.9; f.idx = e.idx;
      }
      visBoard[e.pit] = Math.max(0, visBoard[e.pit] - 1);
      visStores[e.store] += 1;
      refreshLabels();
      if (e.idx % 3 === 0) sfx.tick();
      break;
    }
  }
}

const popLabels = [0, 0];

function refreshLabels() {
  for (let i = 0; i < 12; i++) drawLabel(pitLabels[i], visBoard[i]);
  for (let s = 0; s < 2; s++) drawLabel(storeLabels[s], visStores[s]);
  scoreEl.textContent = `You ${visStores[0]} · Computer ${visStores[1]}`;
}

function syncScore() {
  scoreEl.textContent = `You ${visStores[0]} · Computer ${visStores[1]}`;
}

function idle() {
  if (currentMove || animQueue.length) return false;
  for (const f of flights) if (f.active) return false;
  for (let i = 0; i < 12; i++) if (visBoard[i] !== state.board[i]) return false;
  return visStores[0] === state.stores[0] && visStores[1] === state.stores[1];
}

function renderedCounts() {
  return { board: visBoard.slice(), stores: [visStores[0], visStores[1]] };
}

// ---------------------------------------------------------------- game flow
function commentaryFor(trace) {
  const mover = trace.player;
  const nSown = trace.sowings.length;
  let who;
  if (attractOn || !vsComputer) who = mover === 0 ? 'Player one' : 'Player two';
  else who = mover === 0 ? 'You' : 'The computer';
  const verb = who === 'You' ? 'sow' : 'sows';
  comment('move', `${who} ${verb} pit ${trace.pit} — ${nSown} seed${nSown === 1 ? '' : 's'} on the move.`);
  if (trace.relayCount > 0) {
    const lastLift = trace.lifts[trace.lifts.length - 1];
    comment('relay', pickLine('relay', { n: lastLift ? lastLift.seeds : 0 }));
  }
  for (const cap of trace.captures) {
    if (cap.seeds > 0) comment('capture', pickLine('capture', { n: cap.seeds }));
  }
}

function doPlay(pit) {
  const player = state.current;
  const r = applyMove(state.board, state.stores, player, pit);
  if (!r) return false;
  // mutate live state in place
  for (let i = 0; i < 12; i++) state.board[i] = r.board[i];
  state.stores[0] = r.stores[0];
  state.stores[1] = r.stores[1];
  state.current = r.current;
  state.over = r.over;
  state.winner = r.winner;

  commentaryFor(r.trace);
  lastResult = r;
  gameStats.captures += r.trace.captures.filter((c) => c.seeds > 0).length;
  if (r.trace.relayCount > 0) gameStats.relays += 1;
  const move = buildMove(r.trace, r.over, r.board);
  animQueue.push(move);
  retime(true);
  refreshLabels();
  updateGhosts();
  if (r.over && !attractOn) {
    comment('gameover', pickLine('gameover', { a: r.stores[0], b: r.stores[1] }));
  }
  scheduleAfterMove(r);
  return true;
}

function scheduleAfterMove(r) {
  if (tutorial.active) return; // the lesson flow drives what happens next
  if (r.over) {
    if (attractOn) return; // the attract loop restarts the game
    clearTimeout(endTimer);
    endTimer = setTimeout(showEndCard, reducedMotion ? 1200 : 2600);
    if (state.winner === 0) sfx.win();
    else if (state.winner === 1 && vsComputer) sfx.lose();
    else sfx.draw();
    return;
  }
  if (!attractOn && vsComputer && state.current === 1) {
    clearTimeout(computerTimer);
    const delay = 620 + rng() * 520;
    computerTimer = setTimeout(computerMove, delay);
  }
}

function choosePit(player, level, rand) {
  const lvl = level || difficulty;
  const r = rand || rng;
  const moves = legalMoves(state.board, player);
  if (moves.length === 0) return -1;
  if (lvl === 'newcomer') {
    return moves[Math.floor(r() * moves.length)];
  }
  if (lvl === 'neighbour') {
    if (r() < 0.3) return moves[Math.floor(r() * moves.length)];
    return bestMove(state.board, state.stores, player, 2);
  }
  return bestMove(state.board, state.stores, player, 7); // elder: deterministic
}

function computerMove() {
  computerTimer = null;
  if (state.over) return;
  if (state.current !== 1) return;
  const pit = choosePit(1);
  if (pit >= 0) doPlay(pit);
}

function aiMove() {
  apiUsed = true;
  if (state.over) return -1;
  // The pit the computer would play for the CURRENT player at this level.
  // Uses a private RNG stream so it never perturbs the game's seeded randomness.
  return choosePit(state.current, difficulty, makeRng((gameSeed ^ 0x5eed57ed) >>> 0));
}

// Speed up when moves pile up so the display always catches up quickly.
// While several moves are pending, everything drains by a fixed deadline;
// a lone move plays at normal speed (unless it is enormous).
let fastDeadline = 0;
function retime(onEnqueue) {
  const pending = animQueue.length + (currentMove ? 1 : 0);
  let total = 0;
  if (currentMove) total += Math.max(0, currentMove.dur - currentMove.elapsed);
  for (const m of animQueue) total += m.dur;
  const nowMs = performance.now();
  if (pending >= 2) {
    if (onEnqueue) fastDeadline = nowMs + 5500;
    timeScale = clamp(total / Math.max(400, fastDeadline - nowMs), 1, 60);
  } else {
    fastDeadline = 0;
    timeScale = total > 8000 ? clamp(total / 8000, 1, 60) : 1;
  }
}

function showEndCard() {
  const a = state.stores[0], b = state.stores[1];
  let t;
  if (state.winner === null) t = `A draw — ${a} to ${b}.`;
  else if (state.winner === 0) t = `You win, ${a} to ${b}!`;
  else t = `The computer wins, ${b} to ${a}.`;
  endTextEl.textContent = t;
  const lvl = DIFFS.find((d) => d.id === difficulty) || DIFFS[0];
  endStatsEl.textContent = `Captures ${gameStats.captures} · relays ${gameStats.relays}`;
  endOppEl.textContent = `Opponent: ${lvl.name}`;
  challengeCode = `GEBETA-${gameSeed >>> 0}-${lvl.id}`;
  endCodeEl.textContent = challengeCode;
  endFallback.hidden = true;
  endFallback.value = '';
  endCopyBtn.textContent = 'Copy';
  endEl.classList.add('show');
}

function resetGame(seed, opts = {}) {
  apiUsed = true;
  // Any reset leaves the tutorial and shows a plain game.
  if (tutorial.active) {
    tutorial.active = false;
    tutorial.phase = 'idle';
    cancelTutWaiter();
    tutBar.hidden = true;
  }
  clearTimeout(computerTimer); computerTimer = null;
  clearTimeout(endTimer); endTimer = null;
  clearTimeout(attractTimer); attractTimer = null;
  gameSeed = seed >>> 0;
  rng = makeRng(gameSeed);
  vsComputer = opts.vsComputer !== undefined ? !!opts.vsComputer : true;
  attractOn = !!opts.attract;
  gameStats = { captures: 0, relays: 0 };
  lastResult = null;

  for (let i = 0; i < 12; i++) state.board[i] = 3;
  state.stores[0] = 0; state.stores[1] = 0;
  state.current = 0; state.over = false; state.winner = null;

  // snap display to state
  snapDisplayToState();

  endEl.classList.remove('show');
  refreshLabels();
  syncScore();
  updateGhosts();
  if (!attractOn && started) {
    comment('move', 'A fresh board — 36 seeds, three to a pit. Your move.');
  }
}

// ---------------------------------------------------------------- tutorial flow
function cancelTutWaiter() {
  if (tutWaiter) { cancelAnimationFrame(tutWaiter); tutWaiter = 0; }
}

// A lesson that waits for an animation continues when idle() is true —
// never on a timer guess.
function waitUntilIdle(cb) {
  cancelTutWaiter();
  const step = () => {
    tutWaiter = 0;
    if (!tutorial.active) return;
    if (idle()) { cb(); return; }
    tutWaiter = requestAnimationFrame(step);
  };
  tutWaiter = requestAnimationFrame(step);
}

function snapDisplayToState() {
  animQueue.length = 0;
  currentMove = null;
  for (const f of flights) f.active = false;
  for (let i = 0; i < 12; i++) visBoard[i] = state.board[i];
  visStores[0] = state.stores[0];
  visStores[1] = state.stores[1];
  held = 0; heldPit = -1;
  timeScale = 1;
  dustLife = 0; dustMat.opacity = 0;
  shake = 0;
}

function loadLesson(i) {
  tutorial.index = i;
  tutorial.phase = 'solve';
  cancelTutWaiter();
  const L = LESSONS[i];
  const b = L.board();
  const s = L.stores();
  for (let k = 0; k < 12; k++) state.board[k] = b[k];
  state.stores[0] = s[0];
  state.stores[1] = s[1];
  state.current = 0;
  state.over = false;
  state.winner = null;
  gameStats = { captures: 0, relays: 0 };
  snapDisplayToState();
  refreshLabels();
  syncScore();
  updateGhosts();
  tutBar.hidden = false;
  tutTitle.textContent = L.title;
  tutProgress.textContent = `${i + 1} / ${LESSONS.length}`;
  tutText.textContent = L.prompt;
  tutNext.hidden = true;
  captionOnly(L.prompt);
}

function startTutorial() {
  userInteracted = true;
  apiUsed = true;
  audio();
  started = true;
  titleEl.classList.remove('show');
  endEl.classList.remove('show');
  clearTimeout(computerTimer); computerTimer = null;
  clearTimeout(endTimer); endTimer = null;
  clearTimeout(attractTimer); attractTimer = null;
  attractOn = false;
  clearTimeout(attractSideTimer); attractSideTimer = null;
  tutorial.active = true;
  loadLesson(0);
  sfx.ui();
}

function tutorialTap(pit) {
  if (!tutorial.active || tutorial.phase !== 'solve') return;
  const L = LESSONS[tutorial.index];
  if (pit >= 0 && L.accepts(pit) && legalMoves(state.board, 0).includes(pit)) {
    sfx.ui();
    tutorial.phase = 'waiting';
    doPlay(pit);
    // Continue when the animation has truly finished (idle()), not on a timer.
    waitUntilIdle(() => {
      if (!tutorial.active || tutorial.phase !== 'waiting') return;
      tutorial.phase = 'explain';
      const text = L.explain(lastResult);
      tutText.textContent = text;
      captionOnly(text);
      tutNext.hidden = false;
      tutNext.textContent = tutorial.index === LESSONS.length - 1 ? 'Finish' : 'Next';
      if (tutorial.index === LESSONS.length - 1) sfx.win();
    });
  } else {
    // Wrong tap: a hint, and nothing changes.
    sfx.ui();
    tutText.textContent = L.hint;
  }
}

function exitTutorial(msg) {
  const was = tutorial.active;
  tutorial.active = false;
  tutorial.phase = 'idle';
  cancelTutWaiter();
  tutBar.hidden = true;
  if (was) resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true });
  if (msg) comment('move', msg);
}

function tutorialBack() {
  if (!tutorial.active) return;
  sfx.ui();
  if (tutorial.index > 0) loadLesson(tutorial.index - 1);
  else exitTutorial('The tutorial is closed — a fresh board. Your move.');
}

function tutorialSkip() {
  if (!tutorial.active) return;
  sfx.ui();
  if (tutorial.index < LESSONS.length - 1) loadLesson(tutorial.index + 1);
  else exitTutorial('That was the last lesson — a fresh board. Your move.');
}

function tutorialNext() {
  if (!tutorial.active || tutorial.phase !== 'explain') return;
  sfx.ui();
  if (tutorial.index < LESSONS.length - 1) loadLesson(tutorial.index + 1);
  else exitTutorial('You know Gebeta — sow, relay, capture, count. A fresh board awaits.');
}

// ---------------------------------------------------------------- share
function shareText() {
  const a = state.stores[0], b = state.stores[1];
  const result = state.winner === 0 ? 'won' : state.winner === 1 ? 'lost' : 'drew';
  const emoji = '🟤'.repeat(Math.min(gameStats.captures, 12));
  return `Gebeta ገበጣ — I ${result} ${a}–${b} ${emoji} ${challengeCode}`;
}

async function copyShare() {
  const text = shareText();
  try {
    await navigator.clipboard.writeText(text);
    endCopyBtn.textContent = 'Copied!';
    return;
  } catch (e) { /* clipboard refused: fall back to selectable text */ }
  endFallback.hidden = false;
  endFallback.value = text;
  endCopyBtn.textContent = 'Copy';
  try {
    endFallback.focus();
    endFallback.select();
    endFallback.setSelectionRange(0, text.length);
  } catch (e) { /* selection is best-effort */ }
}

// One thin tibeb band, drawn in code: diamonds, crosses and steps.
function drawTibebBand(g, x, y, w, h) {
  g.fillStyle = '#f2ead8';
  g.fillRect(x, y, w, h);
  const cols = ['#8e2f23', '#274a78', '#c98a2d', '#3f6b4a'];
  const cell = h * 0.66;
  let i = 0;
  for (let cx = x + cell / 2; cx < x + w - cell / 4; cx += cell, i++) {
    const c = cols[i % cols.length];
    const cy = y + h / 2;
    const kind = i % 3;
    g.fillStyle = c;
    if (kind === 0) {           // diamond
      g.beginPath();
      g.moveTo(cx, cy - h * 0.3); g.lineTo(cx + h * 0.26, cy); g.lineTo(cx, cy + h * 0.3); g.lineTo(cx - h * 0.26, cy);
      g.closePath(); g.fill();
      g.fillStyle = '#f2ead8';
      g.beginPath();
      g.moveTo(cx, cy - h * 0.14); g.lineTo(cx + h * 0.12, cy); g.lineTo(cx, cy + h * 0.14); g.lineTo(cx - h * 0.12, cy);
      g.closePath(); g.fill();
    } else if (kind === 1) {    // cross
      g.fillRect(cx - h * 0.06, cy - h * 0.28, h * 0.12, h * 0.56);
      g.fillRect(cx - h * 0.28, cy - h * 0.06, h * 0.56, h * 0.12);
    } else {                    // steps
      for (let s = 0; s < 4; s++) {
        g.fillRect(cx - h * 0.28 + s * h * 0.07, cy + h * 0.21 - s * h * 0.14, h * 0.56 - s * h * 0.14, h * 0.07);
      }
    }
  }
  g.fillStyle = '#8e2f23';
  g.fillRect(x, y, w, 3);
  g.fillRect(x, y + h - 3, w, 3);
}

function saveEndImage() {
  try {
    const W = 900, H = 520;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#2a1d12';
    g.fillRect(0, 0, W, H);
    drawTibebBand(g, 0, 26, W, 54);
    drawTibebBand(g, 0, H - 80, W, 54);
    g.textAlign = 'center';
    g.fillStyle = '#e8c87a';
    g.font = "700 64px 'Noto Sans Ethiopic', system-ui, sans-serif";
    g.fillText('ገበጣ', W / 2, 168);
    g.fillStyle = '#f5e9d0';
    g.font = '700 40px system-ui, sans-serif';
    g.fillText('Gebeta', W / 2, 218);
    g.font = '700 34px system-ui, sans-serif';
    g.fillText(endTextEl.textContent, W / 2, 290);
    g.font = '400 24px system-ui, sans-serif';
    g.fillStyle = '#e8d9b8';
    g.fillText(`${endOppEl.textContent} · ${endStatsEl.textContent}`, W / 2, 336);
    g.fillStyle = '#ffe9b8';
    g.font = '700 26px monospace, system-ui, sans-serif';
    g.fillText(challengeCode, W / 2, 392);
    const download = (url, name) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
    if (c.toBlob) {
      c.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        download(url, 'gebeta-result.png');
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, 'image/png');
    } else {
      download(c.toDataURL('image/png'), 'gebeta-result.png');
    }
  } catch (e) { /* save image is best-effort */ }
}

function parseChallenge(s) {
  const m = /^GEBETA-(\d+)-([a-zA-Z]+)$/.exec(String(s || '').trim());
  if (!m) return null;
  const seed = parseInt(m[1], 10) >>> 0;
  const lvl = DIFFS.find((d) => d.id === m[2].toLowerCase());
  if (!lvl) return null;
  return { seed, level: lvl.id, name: lvl.name };
}

function startChallenge(seed, levelId) {
  userInteracted = true;
  apiUsed = true;
  audio();
  started = true;
  titleEl.classList.remove('show');
  endEl.classList.remove('show');
  tutorial.active = false;
  tutorial.phase = 'idle';
  cancelTutWaiter();
  tutBar.hidden = true;
  attractOn = false;
  clearTimeout(attractSideTimer); attractSideTimer = null;
  clearTimeout(attractTimer); attractTimer = null;
  difficulty = levelId;
  diffSel.value = levelId;
  const d = DIFFS.find((x) => x.id === levelId);
  if (d) diffLine.textContent = d.line;
  resetGame(seed, { vsComputer: true });
  challengeCode = `GEBETA-${seed >>> 0}-${levelId}`;
  comment('move', `Challenge game — same board and opponent as ${challengeCode}. Your move.`);
}

// ---------------------------------------------------------------- attract
function startAttract() {
  if (attractOn) return;
  tutorial.active = false;
  tutorial.phase = 'idle';
  cancelTutWaiter();
  tutBar.hidden = true;
  attractOn = true;
  resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true, attract: true });
  attractLoop();
}
let attractSideTimer = null;
function attractLoop() {
  clearTimeout(attractSideTimer); attractSideTimer = null;
  if (!attractOn) return;
  if (state.over) {
    // new game when one ends
    attractSideTimer = setTimeout(() => {
      if (!attractOn) return;
      resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true, attract: true });
      attractSideTimer = setTimeout(attractLoop, 1100);
    }, 2600);
    return;
  }
  const pit = choosePit(state.current, 'neighbour'); // middle level so games vary
  if (pit >= 0) doPlay(pit);
  attractSideTimer = setTimeout(attractLoop, 1400 + rng() * 600);
}

// ---------------------------------------------------------------- input
const ray = new THREE.Vector2();
function pitAtScreen(px, py) {
  // nearest pit within a generous radius of (px, py) in CSS pixels
  const rect = canvas.getBoundingClientRect();
  const rotY = sceneRotY(camera.aspect);
  let best = -1, bestD = Infinity;
  const v = new THREE.Vector3();
  for (let i = 0; i < 12; i++) {
    applySceneRot(pitWorld[i], rotY, v).project(camera);
    const x = rect.left + ((v.x + 1) / 2) * rect.width;
    const y = rect.top + ((1 - v.y) / 2) * rect.height;
    const d = Math.hypot(x - px, y - py);
    if (d < bestD) { bestD = d; best = i; }
  }
  const spacing = minSpacingCache;
  return bestD <= Math.max(34, spacing * 0.48) ? best : -1;
}
let minSpacingCache = 60;

function humanTap(px, py) {
  userInteracted = true;
  audio();
  if (titleEl.classList.contains('show')) {
    startGame();
    return;
  }
  if (attractOn) {
    stopAttractAndStart();
    return;
  }
  const pit = pitAtScreen(px, py);
  if (tutorial.active) {
    tutorialTap(pit);
    return;
  }
  if (pit < 0) return;
  if (state.over) return;
  if (vsComputer && state.current === 1) return; // taps on computer pits do nothing
  if (legalMoves(state.board, state.current).includes(pit)) {
    sfx.ui();
    doPlay(pit);
  }
}

function stopAttractAndStart() {
  attractOn = false;
  tutorial.active = false;
  tutorial.phase = 'idle';
  cancelTutWaiter();
  tutBar.hidden = true;
  clearTimeout(attractSideTimer); attractSideTimer = null;
  clearTimeout(endTimer); endTimer = null;
  resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true });
  comment('move', 'Your game — you play the near row. Tap a glowing pit.');
}

function startGame() {
  started = true;
  titleEl.classList.remove('show');
  if (attractOn) { stopAttractAndStart(); return; }
  resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true });
  comment('move', 'Welcome to Gebeta. You play the near row — tap a glowing pit.');
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  humanTap(e.clientX, e.clientY);
}, { passive: false });
canvas.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

let hoverPit = -1;
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const p = pitAtScreen(e.clientX, e.clientY);
  if (p !== hoverPit) { hoverPit = p; updateGhosts(); }
});
canvas.addEventListener('pointerleave', () => { hoverPit = -1; updateGhosts(); });

// ---------------------------------------------------------------- ghost preview
function updateGhosts() {
  for (const g of ghosts) g.visible = false;
  const showGlow = !attractOn && started && !state.over && (!vsComputer || state.current === 0);
  const legal = showGlow ? legalMoves(state.board, state.current) : [];
  for (let i = 0; i < 12; i++) {
    glowRings[i].userData.target = legal.includes(i) ? 1 : 0;
  }
  if (hoverPit < 0 || !showGlow || !legal.includes(hoverPit)) return;
  // real-rules preview including relays
  const r = applyMove(state.board, state.stores, state.current, hoverPit);
  if (!r) return;
  const incoming = new Array(12).fill(0);
  for (const s of r.trace.sowings) incoming[s.to] += 1;
  let gi = 0;
  for (let p = 0; p < 12 && gi < ghosts.length; p++) {
    const n = incoming[p];
    if (!n) continue;
    for (let k = 0; k < Math.min(n, 3); k++) {
      const g = ghosts[gi++];
      slotPos(p, visBoard[p] + k, g.position);
      g.visible = true;
    }
  }
}

// ---------------------------------------------------------------- camera motion
let shake = 0;
const baseCam = new THREE.Vector3();
const camOffset = new THREE.Vector3();
let pushRow = 0;      // -1 far, 0 none, +1 near
let establishing = reducedMotion ? 1 : 0;

function updateCamera(dt, now) {
  const aspect = camera.aspect;
  fitCamera(camera, aspect);
  baseCam.copy(camera.position);

  if (!reducedMotion) {
    if (establishing < 1) {
      establishing = Math.min(1, establishing + dt / 3.5);
      const k = 1 - easeInOut(establishing);
      camOffset.set(0, k * 3.2, k * 2.4);
    } else {
      // gentle push toward the active row
      const target = !state.over && started && !attractOn ? (state.current === 0 ? 0.34 : -0.34) : 0;
      pushRow += (target - pushRow) * Math.min(1, dt * 2);
      const rotY = sceneRotY(aspect);
      camOffset.set(0, 0, pushRow);
      applySceneRot(camOffset, rotY, camOffset);
    }
    if (shake > 0.001) {
      shake *= Math.exp(-dt * 5);
      camOffset.x += (hash2((now * 60) | 0, 3) - 0.5) * shake * 0.3;
      camOffset.y += (hash2((now * 60) | 0, 7) - 0.5) * shake * 0.22;
    }
  } else {
    camOffset.set(0, 0, 0);
  }
  camera.position.add(camOffset);
  camera.lookAt(0, TABLE_TOP_Y - 0.15, 0);
  camera.updateMatrixWorld();
}

// Software rendering: PBR fragment shading is too expensive there —
// downgrade every built material to cheap Lambert (keeps maps/colors).
if (softwareGL) {
  const toLambert = (mat) => {
    if (!mat || !mat.isMeshStandardMaterial) return mat;
    return new THREE.MeshLambertMaterial({
      color: mat.color, map: mat.map || null, side: mat.side,
      transparent: mat.transparent, opacity: mat.opacity,
      emissive: mat.emissive, emissiveIntensity: mat.emissiveIntensity,
      depthWrite: mat.depthWrite,
    });
  };
  scene.traverse((o) => {
    if (o.isMesh || o.isInstancedMesh) o.material = toLambert(o.material);
  });
}

// ---------------------------------------------------------------- render loop
const dummy = new THREE.Object3D();
const tmpV = new THREE.Vector3();

function flightPos(f, t, out) {
  // t in [0,1]
  const u = easeInOut(t);
  out.set(lerp(f.fx, f.tx, u), lerp(f.fy, f.ty, u), lerp(f.fz, f.tz, u));
  if (f.kind === 0) {
    // arc down then small damped bounce
    const arc = f.arc * Math.sin(Math.PI * Math.min(1, t * 1.15));
    out.y += arc;
    if (t > 0.78) {
      const b = (t - 0.78) / 0.22;
      out.y += Math.abs(Math.sin(b * Math.PI * 2)) * 0.05 * Math.exp(-4 * b);
    }
  } else if (f.kind === 2 || f.kind === 3) {
    out.y += f.arc * Math.sin(Math.PI * t);
  } else if (f.kind === 1) {
    out.y += f.arc * Math.sin(Math.PI * t) * 0.4;
  }
  return out;
}

function updateSeeds(now) {
  let n = 0;
  const setInst = (x, y, z, i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(hash2(i, 1) * 3.1, hash2(i, 2) * 3.1, hash2(i, 3) * 3.1);
    const s = 0.8 + hash2(i, 4) * 0.5;
    dummy.scale.set(s, s * (0.85 + hash2(i, 6) * 0.3), s);
    dummy.updateMatrix();
    seeds.setMatrixAt(n++, dummy.matrix);
  };
  for (let p = 0; p < 12; p++) {
    for (let k = 0; k < visBoard[p] && n < SEED_CAP; k++) {
      slotPos(p, k, tmpV);
      setInst(tmpV.x, tmpV.y, tmpV.z, p * 64 + k);
    }
  }
  for (let s = 0; s < 2; s++) {
    for (let k = 0; k < visStores[s] && n < SEED_CAP; k++) {
      storeSlot(s, k, tmpV);
      setInst(tmpV.x, tmpV.y, tmpV.z, 800 + s * 64 + k);
    }
  }
  // held cluster bobbing above the hand
  if (held > 0 && heldPit >= 0) {
    handPos(heldPit, tmpV);
    for (let k = 0; k < held && n < SEED_CAP; k++) {
      const a = k * 2.4 + now * 0.001;
      setInst(
        tmpV.x + Math.cos(a) * 0.13,
        tmpV.y + Math.sin(now * 0.004 + k) * 0.03,
        tmpV.z + Math.sin(a) * 0.13,
        1600 + k
      );
    }
  }
  for (const f of flights) {
    if (!f.active || n >= SEED_CAP) continue;
    const t = clamp((now - f.t0) / (f.t1 - f.t0), 0, 1);
    flightPos(f, t, tmpV);
    setInst(tmpV.x, tmpV.y, tmpV.z, 2400 + f.idx);
  }
  seeds.count = n;
  seeds.instanceMatrix.needsUpdate = true;
}

let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;

  // advance animation
  const ms = dt * 1000 * timeScale;
  let active = currentMove;
  if (!active && animQueue.length) {
    active = animQueue.shift();
    currentMove = active;
  }
  if (active) {
    active.elapsed += ms;
    for (const e of active.ev) {
      if (!e.fired && active.elapsed >= e.t) {
        e.fired = true;
        fireEvent(e, active, now);
      }
    }
    if (active.elapsed >= active.dur + 60) {
      currentMove = null;
      if (animQueue.length) currentMove = animQueue.shift();
      retime();
      if (!currentMove && state.over && !attractOn && !endEl.classList.contains('show')) {
        // end card timing handled by timer; nothing else
      }
    }
  }
  // expire flights
  for (const f of flights) {
    if (f.active && now >= f.t1 + 40) f.active = false;
  }

  updateSeeds(now);

  // label pops
  for (let s = 0; s < 2; s++) {
    if (popLabels[s] > 0) {
      popLabels[s] = Math.max(0, popLabels[s] - dt * 3);
      const sc = 0.62 * (1 + popLabels[s] * 0.5);
      storeLabels[s].spr.scale.set(sc, sc, 1);
    }
  }

  // glow rings pulse
  const pulse = 0.28 + 0.14 * Math.sin(now * 0.004);
  for (let i = 0; i < 12; i++) {
    const m = glowRings[i];
    const target = m.userData.target || 0;
    m.material.opacity += ((target ? pulse : 0) - m.material.opacity) * Math.min(1, dt * 8);
  }

  // dust
  if (dustLife > 0) {
    dustLife = Math.max(0, dustLife - dt * 1.6);
    dustMat.opacity = dustLife * 0.8;
    for (let i = 0; i < DUST_N; i++) {
      dustPos[i * 3] += dustVel[i * 3] * dt;
      dustPos[i * 3 + 1] += dustVel[i * 3 + 1] * dt;
      dustPos[i * 3 + 2] += dustVel[i * 3 + 2] * dt;
      dustVel[i * 3 + 1] -= 2.2 * dt;
    }
    dustGeo.attributes.position.needsUpdate = true;
  }

  updateCamera(dt, now);
  if (renderer) renderer.render(scene, camera);
}

// ---------------------------------------------------------------- resize
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  // Software rendering: render below native resolution and upscale (fill rate).
  const rs = softwareGL ? 0.5 : 1;
  if (renderer) renderer.setSize(Math.max(2, Math.round(w * rs)), Math.max(2, Math.round(h * rs)), false);
  camera.aspect = w / h;
  const rotY = sceneRotY(camera.aspect);
  world.rotation.y = rotY;
  fitCamera(camera, camera.aspect);
  minSpacingCache = minPitSpacingPxFromCamera();
}
function minPitSpacingPxFromCamera() {
  const rotY = sceneRotY(camera.aspect);
  const w = window.innerWidth, h = window.innerHeight;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  let min = Infinity;
  for (let i = 0; i < 12; i++) {
    applySceneRot(pitWorld[i], rotY, a).project(camera);
    for (let j = i + 1; j < 12; j++) {
      applySceneRot(pitWorld[j], rotY, b).project(camera);
      const dx = ((a.x - b.x) * w) / 2;
      const dy = ((a.y - b.y) * h) / 2;
      const d = Math.hypot(dx, dy);
      if (d < min) min = d;
    }
  }
  return min;
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------- UI wiring
for (const d of DIFFS) {
  const o = document.createElement('option');
  o.value = d.id;
  o.textContent = d.name;
  diffSel.appendChild(o);
}
diffSel.value = difficulty;
diffLine.textContent = DIFFS.find((d) => d.id === difficulty).line;
diffSel.addEventListener('change', () => {
  userInteracted = true;
  sfx.ui();
  difficulty = diffSel.value;
  diffLine.textContent = DIFFS.find((d) => d.id === difficulty).line;
});
newBtn.addEventListener('click', () => {
  userInteracted = true;
  sfx.ui();
  started = true;
  titleEl.classList.remove('show');
  if (attractOn) { stopAttractAndStart(); return; }
  if (tutorial.active) { exitTutorial('A fresh board. You move first — tap a glowing pit.'); return; }
  resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true });
  comment('move', 'A fresh board. You move first — tap a glowing pit.');
});
learnBtn.addEventListener('click', () => { sfx.ui(); startTutorial(); });
watchBtn.addEventListener('click', () => { userInteracted = true; audio(); sfx.ui(); startWatch(); });
titleLearn.addEventListener('click', () => { startTutorial(); });
titleWatch.addEventListener('click', () => { userInteracted = true; audio(); sfx.ui(); startWatch(); });
challengeGo.addEventListener('click', () => {
  const c = parseChallenge(challengeInput.value);
  if (!c) {
    challengeInput.value = '';
    challengeInput.placeholder = 'Code must be GEBETA-seed-level';
    return;
  }
  startChallenge(c.seed, c.level);
});
challengeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') challengeGo.click();
  e.stopPropagation();
});
tutBack.addEventListener('click', tutorialBack);
tutSkip.addEventListener('click', tutorialSkip);
tutNext.addEventListener('click', tutorialNext);
endCopyBtn.addEventListener('click', () => { sfx.ui(); copyShare(); });
endSaveBtn.addEventListener('click', () => { sfx.ui(); saveEndImage(); });
endAgainBtn.addEventListener('click', () => {
  userInteracted = true;
  sfx.ui();
  endEl.classList.remove('show');
  resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true });
});
titleEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  // Buttons and the challenge input handle their own taps.
  if (e.target.closest('button, input')) return;
  userInteracted = true;
  audio();
  startGame();
}, { passive: false });

// Attract mode auto-start after 30s of stillness on the title screen.
window.addEventListener('keydown', () => { userInteracted = true; });
attractTimer = setTimeout(() => {
  if (!userInteracted && !apiUsed && titleEl.classList.contains('show')) {
    started = true;
    titleEl.classList.remove('show');
    startAttract();
  }
}, 30000);

// ---------------------------------------------------------------- API
function pitScreenPos(pit) {
  apiUsed = true;
  const v = new THREE.Vector3();
  applySceneRot(pitWorld[pit], sceneRotY(camera.aspect), v);
  v.project(camera);
  const rect = canvas.getBoundingClientRect();
  return {
    x: rect.left + ((v.x + 1) / 2) * rect.width,
    y: rect.top + ((1 - v.y) / 2) * rect.height,
  };
}

window.__game = {
  state,
  legalMoves: () => { apiUsed = true; return legalMoves(state.board, state.current); },
  play(pit) {
    apiUsed = true;
    userInteracted = true;
    if (attractOn) {
      // an explicit play ends the demo and leaves a playable board
      attractOn = false;
      clearTimeout(attractSideTimer); attractSideTimer = null;
      clearTimeout(endTimer); endTimer = null;
      resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true });
    }
    if (tutorial.active && tutorial.phase === 'solve') {
      // A tap-equivalent: route through the lesson (wrong taps only hint).
      if (!Number.isInteger(pit)) return false;
      const before = JSON.stringify([state.board, state.stores, state.current]);
      tutorialTap(pit);
      return JSON.stringify([state.board, state.stores, state.current]) !== before;
    }
    if (tutorial.active) exitTutorial();
    if (state.over) return false;
    if (!Number.isInteger(pit)) return false;
    return doPlay(pit);
  },
  reset(seed, opts) {
    resetGame(seed === undefined ? (Math.random() * 2 ** 31) | 0 : seed | 0, opts || {});
    return true;
  },
  pitScreenPos,
  renderedCounts,
  idle,
  difficulties: DIFFS.map((d) => ({ id: d.id, name: d.name })),
  setDifficulty(id) {
    apiUsed = true;
    const d = DIFFS.find((x) => x.id === id);
    if (!d) return false;
    difficulty = id;
    diffSel.value = id;
    diffLine.textContent = d.line;
    return true;
  },
  aiMove,
  attract(on) {
    apiUsed = true;
    userInteracted = true;
    clearTimeout(attractTimer); attractTimer = null;
    if (on) {
      started = true;
      titleEl.classList.remove('show');
      startAttract();
    } else {
      attractOn = false;
      clearTimeout(attractSideTimer); attractSideTimer = null;
      clearTimeout(endTimer); endTimer = null;
      resetGame((Math.random() * 2 ** 31) | 0, { vsComputer: true });
    }
    return true;
  },
  // round 2: tutorial + challenge replay
  tutorial: {
    start() { startTutorial(); return true; },
    stop() { exitTutorial(); return true; },
    get active() { return tutorial.active; },
    get lesson() { return tutorial.active ? tutorial.index : -1; },
    get phase() { return tutorial.active ? tutorial.phase : 'idle'; },
    lessons: LESSONS.length,
  },
  loadChallenge(code) {
    const c = parseChallenge(code);
    if (!c) return false;
    startChallenge(c.seed, c.level);
    return true;
  },
};

// ---------------------------------------------------------------- boot
window.__dbg = () => ({
  q: animQueue.length,
  cur: currentMove ? { elapsed: Math.round(currentMove.elapsed), dur: Math.round(currentMove.dur), scale: timeScale, ev: currentMove.ev.map((e) => e.kind[0] + (e.fired ? 1 : 0)).join('') } : null,
  fl: flights.filter((f) => f.active).length,
  held,
  vis: visBoard.slice(),
  st: state.board.slice(),
  vs: visStores.slice(),
  ss: state.stores.slice(),
});

resize();
refreshLabels();
syncScore();
requestAnimationFrame(frame);

// Watch button: attract mode with a caption explaining both sides are the computer.
function startWatch() {
  started = true;
  titleEl.classList.remove('show');
  endEl.classList.remove('show');
  tutorial.active = false;
  tutorial.phase = 'idle';
  cancelTutWaiter();
  tutBar.hidden = true;
  clearTimeout(attractTimer); attractTimer = null;
  startAttract();
  comment('move', 'Watch: the computer plays both sides — yours and its own.');
}

// R-SHARE-3: a challenge URL replays the exact game: same seed, same level.
try {
  const qs = new URLSearchParams(window.location.search);
  const ch = parseChallenge(qs.get('challenge'));
  if (ch) startChallenge(ch.seed, ch.level);
} catch (e) { /* never throw at boot */ }

// title screen visible until first interaction
if (!tutorial.active && !started) titleEl.classList.add('show');