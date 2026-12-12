// Gebeta — main application.
import * as THREE from '../vendor/three.module.min.js';
import { applyMove, legalMoves, Sim, freshBoard } from './rules.js';
import { DIFFICULTIES, aiMoveFor } from './ai.js';
import * as Audio from './audio.js';

// ---------------------------------------------------------------- utilities
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);

const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- DOM
const canvas = document.getElementById('scene');
const labelEls = [];
for (let i = 0; i < 12; i++) labelEls.push(document.getElementById('lbl' + i));
const captionEl = document.getElementById('caption');
const score0El = document.getElementById('score0');
const score1El = document.getElementById('score1');
const diffHudEl = document.getElementById('difficulty-hud');
const turnHudEl = document.getElementById('turn-hud');
const titleScreen = document.getElementById('title-screen');
const endcard = document.getElementById('endcard');
const endTitle = document.getElementById('end-title');
const endScore = document.getElementById('end-score');
const btnMute = document.getElementById('btn-mute');
const btnVoice = document.getElementById('btn-voice');
const btnNew = document.getElementById('btn-new');
const btnAgain = document.getElementById('btn-again');
const dpickButtons = document.getElementById('dpick-buttons');
const dpickChar = document.getElementById('dpick-char');
const btnLearn = document.getElementById('btn-learn');
const btnWatch = document.getElementById('btn-watch');
const btnLearnTitle = document.getElementById('btn-learn-title');
const btnWatchTitle = document.getElementById('btn-watch-title');
const challengeInput = document.getElementById('challenge-input');
const btnChallenge = document.getElementById('btn-challenge');
// end card
const endDetail = document.getElementById('end-detail');
const endCode = document.getElementById('end-code');
const btnCopy = document.getElementById('btn-copy');
const btnSave = document.getElementById('btn-save');
const endFallback = document.getElementById('end-fallback');
const endShareText = document.getElementById('end-share-text');
const endcardTibeb = document.getElementById('endcard-tibeb');
// tutorial panel
const tutEl = document.getElementById('tut');
const tutStepEl = document.getElementById('tut-step');
const tutTextEl = document.getElementById('tut-text');
const tutBack = document.getElementById('tut-back');
const tutSkip = document.getElementById('tut-skip');
const tutNext = document.getElementById('tut-next');

// store count labels (created in JS so they can sit near the baskets)
const storeLabelEls = [];
for (let s = 0; s < 2; s++) {
  const d = document.createElement('div');
  d.className = 'pitlabel storelabel';
  d.textContent = '0';
  document.getElementById('labels').appendChild(d);
  storeLabelEls.push(d);
}

// ---------------------------------------------------------------- commentary lines
const LINES = {
  move: [
    '{S} sows from pit {n}.',
    'Seeds lift from pit {n} — here we go.',
    '{S} takes pit {n} and starts sowing.',
    'Pit {n} empties into a careful hand.',
    '{S} plays pit {n}, steady as ever.',
  ],
  relay: [
    '{k} relay{ks} — the hand never stops.',
    'Relay! {k} more to sow.',
    'The sowing hops on: {k} relay{ks}.',
    'Quick hands — {k} relay{ks} in a row.',
    'Pit to pit, {k} relay{ks}. Beautiful.',
  ],
  capture: [
    '{S} capture{s} {c} seed{cs}!',
    'Capture! {c} seed{cs} into the basket.',
    '{c} seed{cs} caught — tidy sowing.',
    'The basket grows by {c}.',
    'A clean capture: {c} seed{cs}.',
  ],
  gameover: [
    'Game over — you {a}, computer {b}.',
    'The board is swept: you {a}, {b}.',
    'Final count — you {a}, computer {b}.',
    'Game over. Seeds rest: you {a}, {b}.',
  ],
};

function fillLine(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

// ---------------------------------------------------------------- game state (the live object)
const state = {
  board: freshBoard(),
  stores: [0, 0],
  current: 0,
  over: false,
  winner: null,
};

let vsComputer = true;
let difficultyId = 'elder';
let attractOn = false;
let everInteracted = false;
let gameSeed = (Math.random() * 1e9) | 0;
let rngComment = mulberry32(1);
let rngAi = mulberry32(2);
let aiCommentMode = false; // in attract mode, "S" is always the computer
let challengeSeed = null;  // seed this game was started from, when known (share/replay)
let challengeLevel = null; // difficulty id this game was started at, when known
let gameLevelId = 'elder'; // level the opponent is playing at right now

// per-game statistics for the end card and share text
const gameStats = { captures: 0, relays: 0, capSymbols: 0 };

// display (rendered) counters — what the player sees
const dispBoard = new Array(12).fill(3);
const dispStores = [0, 0];

// ---------------------------------------------------------------- animation event engine
const events = [];        // active + pending animation events
const pendingRecords = []; // turn records waiting to be built into events
let animClock = 0;        // ms of animation time elapsed
let speed = 1;
let endCardShown = false;
let gameOverPending = false;

const DUR = {
  lift: reducedMotion ? 110 : 200,
  beat: reducedMotion ? 60 : 130,
  sowFly: reducedMotion ? 45 : 78,
  sowBounce: reducedMotion ? 20 : 34,
  capHold: 150,
  capFly: reducedMotion ? 140 : 260,
  sweepFly: reducedMotion ? 120 : 220,
};

function totalEventMs() {
  let m = 0;
  for (const e of events) m = Math.max(m, e.t0 + e.dur);
  m = Math.max(0, m - animClock);
  for (const r of pendingRecords) m += estimateRecordMs(r);
  return m;
}
function estimateRecordMs(R) {
  let ms = 0;
  for (const ph of R.phases) ms += DUR.lift + DUR.beat + ph.count * (DUR.sowFly + DUR.sowBounce);
  if (R.capture && R.capture.count > 0) ms += DUR.lift + DUR.capHold + DUR.capFly + 60;
  if (R.sweep) ms += R.sweep.length * (DUR.sweepFly + 120) + 200;
  return ms + 300;
}

function updateSpeed() {
  const backlog = pendingRecords.length;
  let s = 1 + Math.max(0, backlog - 1) * 0.8;
  const est = totalEventMs();
  if (est > 4000) s = Math.max(s, est / 3500);
  speed = clamp(s, 1, 60);
}

// ---------------------------------------------------------------- seeds (instanced)
const SEED_N = 36;
const seedGeo = (() => {
  const g = new THREE.IcosahedronGeometry(0.075, 1);
  const pos = g.attributes.position;
  const rng = mulberry32(12345);
  // deterministic per-vertex deformation shared by all seeds; per-seed shape
  // variation comes from per-instance scale + rotation
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = 1 + (rng() - 0.5) * 0.5;
    v.multiplyScalar(n);
    v.y *= 0.72; // squashed pebble
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
})();
const seedMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0.0 });
const seedMesh = new THREE.InstancedMesh(seedGeo, seedMat, SEED_N);
seedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
seedMesh.castShadow = true;
seedMesh.frustumCulled = false;

const seedColors = [0x9c7a4a, 0x8a6a3e, 0xa8895c, 0x6f5636, 0xb59a6e, 0x7d6a52, 0x937048, 0x5f4c33];
{
  const rng = mulberry32(777);
  const c = new THREE.Color();
  const colArr = new Float32Array(SEED_N * 3);
  for (let i = 0; i < SEED_N; i++) {
    c.setHex(seedColors[i % seedColors.length]);
    const j = 1 + (rng() - 0.5) * 0.25;
    colArr[i * 3] = c.r * j; colArr[i * 3 + 1] = c.g * j; colArr[i * 3 + 2] = c.b * j;
  }
  seedMesh.instanceColor = new THREE.InstancedBufferAttribute(colArr, 3);
}

// seed logical state
const seedMode = new Uint8Array(SEED_N);   // 0 rest, 1 hand, 2 flying, 3 store
const seedPit = new Int8Array(SEED_N).fill(-1);
const seedSlot = new Int16Array(SEED_N).fill(-1);
const seedPos = new Float32Array(SEED_N * 3);
const seedScale = new Float32Array(SEED_N);
const seedRot = new Float32Array(SEED_N * 3);
{
  const rng = mulberry32(4242);
  for (let i = 0; i < SEED_N; i++) {
    seedScale[i] = 0.82 + rng() * 0.4;
    seedRot[i * 3] = rng() * Math.PI * 2;
    seedRot[i * 3 + 1] = rng() * Math.PI * 2;
    seedRot[i * 3 + 2] = rng() * Math.PI * 2;
  }
}

// slot positions
const PIT_X0 = -2.5, PIT_DX = 1.0, ROW_Z = 0.62, BOWL_FLOOR = -0.115;
function pitCenter(pit, out) {
  const row = pit < 6 ? 0 : 1;
  const x = PIT_X0 + (pit % 6) * PIT_DX;
  const z = row === 0 ? ROW_Z : -ROW_Z;
  out.set(x, 0, z);
  return out;
}
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _m1 = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _e1 = new THREE.Euler(), _s1 = new THREE.Vector3();
const legalBuf = new Uint8Array(12); // per-frame legal-pit flags (no allocation)

function pitSlotPos(pit, j, out) {
  pitCenter(pit, _v3);
  const ring = j < 18 ? 0 : 1;
  const jj = j < 18 ? j : j - 18;
  const r = 0.045 + 0.20 * Math.sqrt((jj + 0.5) / 18);
  const a = jj * 2.39996 + pit * 0.7;
  out.set(_v3.x + Math.cos(a) * r, BOWL_FLOOR + 0.05 + ring * 0.055, _v3.z + Math.sin(a) * r);
  return out;
}

const STORE_POS = [new THREE.Vector3(-4.35, -0.4, ROW_Z), new THREE.Vector3(4.35, -0.4, -ROW_Z)];
function storeSlotPos(store, j, out) {
  const base = STORE_POS[store];
  const layer = Math.floor(j / 12);
  const jj = j % 12;
  const r = 0.04 + 0.17 * Math.sqrt((jj + 0.5) / 12);
  const a = jj * 2.39996 + store * 1.3 + layer * 0.5;
  out.set(base.x + Math.cos(a) * r, base.y + 0.10 + layer * 0.075, base.z + Math.sin(a) * r);
  return out;
}

function handPos(pit, j, out) {
  pitCenter(pit, out);
  const a = j * 2.39996;
  const r = 0.10 + 0.05 * ((j % 3) / 3);
  out.x += Math.cos(a) * r;
  out.z += Math.sin(a) * r;
  out.y = 0.52 + (j % 4) * 0.03;
  return out;
}

function placeSeedRest(seedIdx, pit, slot) {
  seedMode[seedIdx] = 0;
  seedPit[seedIdx] = pit;
  seedSlot[seedIdx] = slot;
  pitSlotPos(pit, slot, _v1);
  seedPos[seedIdx * 3] = _v1.x;
  seedPos[seedIdx * 3 + 1] = _v1.y;
  seedPos[seedIdx * 3 + 2] = _v1.z;
}

function placeSeedStore(seedIdx, store, slot) {
  seedMode[seedIdx] = 3;
  seedPit[seedIdx] = -1;
  seedSlot[seedIdx] = -1;
  storeSlotPos(store, slot, _v1);
  seedPos[seedIdx * 3] = _v1.x;
  seedPos[seedIdx * 3 + 1] = _v1.y;
  seedPos[seedIdx * 3 + 2] = _v1.z;
}

function seedsInPit(pit) {
  const out = [];
  for (let i = 0; i < SEED_N; i++) {
    if (seedMode[i] === 0 && seedPit[i] === pit) out.push(i);
  }
  return out;
}

function resetSeedsToStart() {
  const counters = new Array(12).fill(0);
  // deterministic assignment: seed i -> pit i%12 slot floor(i/12)
  for (let i = 0; i < SEED_N; i++) {
    const pit = i % 12;
    placeSeedRest(i, pit, counters[pit]++);
  }
  for (let s = 0; s < 2; s++) dispStores[s] = 0;
  for (let p = 0; p < 12; p++) dispBoard[p] = 3;
}

// ---------------------------------------------------------------- three.js scene
// Detect a software rasteriser (SwiftShader / llvmpipe / ANGLE-software). On such
// renderers the per-pixel fill cost dominates, so we trade resolution + MSAA for a
// playable frame rate. On real GPUs we keep full quality.
function detectSoftwareGL() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
    if (!gl) return true; // no GL at all -> treat as slow fallback
    let s = '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      s = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') + ' ' +
          String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '');
    }
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return /SwiftShader|llvmpipe|softpipe|software|Microsoft Basic Render/i.test(s);
  } catch (e) { return false; }
}

const SOFTWARE_GL = detectSoftwareGL();

let renderer, scene, camera;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !SOFTWARE_GL, powerPreference: 'high-performance' });
} catch (e) {
  renderer = null;
}
const DPR_CAP = Math.min(window.devicePixelRatio || 1, 2);
let pixelRatio = SOFTWARE_GL ? 0.68 : DPR_CAP; // current render scale
if (renderer) {
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = SOFTWARE_GL ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  // Software renderers: every shadow caster except the seeds is static, and the
  // seeds don't cast shadows, so the shadow map only has to be drawn once.
  renderer.shadowMap.autoUpdate = !SOFTWARE_GL;
  if (SOFTWARE_GL) seedMesh.castShadow = false;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x241407);
  scene.fog = new THREE.Fog(0x241407, 14, 30);
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 60);
  camera.position.set(0, 8.5, 9.5);
  camera.lookAt(0, 0, 0);
  scene.add(seedMesh);
}

// ---- procedural textures
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function woodTexture() {
  const c = makeCanvas(1024, 384);
  const g = c.getContext('2d');
  const rng = mulberry32(99);
  // base
  g.fillStyle = '#7c4f2a';
  g.fillRect(0, 0, 1024, 384);
  // grain: long horizontal streaks
  for (let i = 0; i < 260; i++) {
    const y = rng() * 384;
    const w = 1 + rng() * 3;
    const light = rng();
    const alpha = 0.05 + rng() * 0.12;
    g.strokeStyle = light > 0.5
      ? `rgba(${150 + rng() * 60},${95 + rng() * 40},${45 + rng() * 25},${alpha})`
      : `rgba(${40 + rng() * 30},${22 + rng() * 18},${8 + rng() * 12},${alpha + 0.05})`;
    g.lineWidth = w;
    g.beginPath();
    let x = -20;
    let yy = y;
    g.moveTo(x, yy);
    while (x < 1050) {
      x += 30 + rng() * 60;
      yy += (rng() - 0.5) * 7;
      g.lineTo(x, yy);
    }
    g.stroke();
  }
  // knots
  for (let i = 0; i < 5; i++) {
    const x = rng() * 1024, y = rng() * 384;
    for (let r = 14; r > 2; r -= 3) {
      g.strokeStyle = `rgba(45,25,10,${0.12 + rng() * 0.1})`;
      g.lineWidth = 1.6;
      g.beginPath();
      g.ellipse(x, y, r * 1.4, r, rng() * 0.6, 0, Math.PI * 2);
      g.stroke();
    }
  }
  // tool marks: short chisel arcs
  for (let i = 0; i < 90; i++) {
    const x = rng() * 1024, y = rng() * 384;
    const r = 6 + rng() * 16;
    const a0 = rng() * Math.PI * 2;
    g.strokeStyle = `rgba(30,16,6,${0.08 + rng() * 0.1})`;
    g.lineWidth = 1 + rng() * 2;
    g.beginPath();
    g.arc(x, y, r, a0, a0 + 0.5 + rng() * 0.9);
    g.stroke();
    g.strokeStyle = `rgba(190,140,90,${0.05 + rng() * 0.07})`;
    g.beginPath();
    g.arc(x, y + 1.5, r, a0, a0 + 0.4 + rng() * 0.7);
    g.stroke();
  }
  // worn edges (hands reach in): lighten + smooth the long edges
  const edge = g.createLinearGradient(0, 0, 0, 384);
  edge.addColorStop(0, 'rgba(210,170,120,0.20)');
  edge.addColorStop(0.12, 'rgba(210,170,120,0)');
  edge.addColorStop(0.88, 'rgba(210,170,120,0)');
  edge.addColorStop(1, 'rgba(210,170,120,0.20)');
  g.fillStyle = edge;
  g.fillRect(0, 0, 1024, 384);
  // speckle
  const img = g.getImageData(0, 0, 1024, 384);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * 18;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function earthTexture() {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  const rng = mulberry32(555);
  g.fillStyle = '#8a6a48';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const x = rng() * 512, y = rng() * 512, r = 1 + rng() * 5;
    const v = rng();
    g.fillStyle = v > 0.5
      ? `rgba(${150 + rng() * 50},${115 + rng() * 40},${75 + rng() * 30},${0.05 + rng() * 0.1})`
      : `rgba(${70 + rng() * 30},${50 + rng() * 20},${30 + rng() * 15},${0.05 + rng() * 0.12})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  return t;
}

function weaveTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const rng = mulberry32(313);
  g.fillStyle = '#6e4a26';
  g.fillRect(0, 0, 256, 256);
  const cell = 16;
  for (let y = 0; y < 256; y += cell) {
    for (let x = 0; x < 256; x += cell) {
      const over = ((x / cell) + (y / cell)) % 2 === 0;
      const base = over ? [148, 104, 56] : [96, 64, 32];
      const j = 1 + (rng() - 0.5) * 0.2;
      g.fillStyle = `rgb(${base[0] * j | 0},${base[1] * j | 0},${base[2] * j | 0})`;
      g.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      // strand highlight
      g.fillStyle = over ? 'rgba(200,160,100,0.35)' : 'rgba(40,24,10,0.35)';
      if (over) g.fillRect(x + 2, y + 2, cell - 4, 3);
      else g.fillRect(x + 2, y + cell - 5, cell - 4, 3);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}

// tibeb band: small repeated diamonds, crosses and steps on off-white cotton.
// Drawn into any 2D context so it can serve both the CSS band and the PNG export.
function drawTibeb(g, w, h) {
  const cotton = '#f0e6d2';
  g.fillStyle = cotton;
  g.fillRect(0, 0, w, h);
  // thin border lines
  g.fillStyle = '#7a2e20';
  g.fillRect(0, 0, w, 1);
  g.fillRect(0, h - 1, w, 1);
  const motifs = ['#7a2e20', '#2e4a3a', '#b3562e'];
  const unit = h / 16;
  const sy = h / 16; // scale motifs vertically with the band height
  g.save();
  g.translate(0, 0);
  g.scale(1, sy);
  // unit = 24px: diamond, cross, step pattern
  for (let u = 0; u * 24 < w; u++) {
    const x = u * 24;
    const col = motifs[u % 3];
    if (u % 3 === 0) {
      // diamond
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(x + 12, 3); g.lineTo(x + 21, 8); g.lineTo(x + 12, 13); g.lineTo(x + 3, 8);
      g.closePath(); g.fill();
      g.fillStyle = cotton;
      g.beginPath();
      g.moveTo(x + 12, 6); g.lineTo(x + 17, 8); g.lineTo(x + 12, 10); g.lineTo(x + 7, 8);
      g.closePath(); g.fill();
    } else if (u % 3 === 1) {
      // cross
      g.fillStyle = col;
      g.fillRect(x + 10, 3, 4, 10);
      g.fillRect(x + 7, 6, 10, 4);
    } else {
      // steps
      g.fillStyle = col;
      g.fillRect(x + 4, 10, 4, 3);
      g.fillRect(x + 8, 7, 4, 6);
      g.fillRect(x + 12, 4, 4, 9);
      g.fillRect(x + 16, 7, 4, 6);
    }
  }
  g.restore();
}

function tibebDataURL() {
  const c = makeCanvas(192, 16);
  drawTibeb(c.getContext('2d'), 192, 16);
  return c.toDataURL('image/png');
}
const tibebURL = tibebDataURL();
document.getElementById('tibeb').style.backgroundImage = `url(${tibebURL})`;
endcardTibeb.style.backgroundImage = `url(${tibebURL})`;

// ---------------------------------------------------------------- board & setting
const woodTex = woodTexture();
const boardWoodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.85, metalness: 0.0, bumpMap: woodTex, bumpScale: 0.6 });

if (renderer) {
  // board slab
  const board = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.42, 2.34), boardWoodMat);
  board.position.y = -0.21;
  board.receiveShadow = true;
  board.castShadow = true;
  scene.add(board);

  // carved pit bowls
  const bowlProfile = [];
  bowlProfile.push(new THREE.Vector2(0.015, -0.135));
  bowlProfile.push(new THREE.Vector2(0.10, -0.128));
  bowlProfile.push(new THREE.Vector2(0.19, -0.10));
  bowlProfile.push(new THREE.Vector2(0.26, -0.05));
  bowlProfile.push(new THREE.Vector2(0.31, 0.005));
  bowlProfile.push(new THREE.Vector2(0.345, 0.012));
  bowlProfile.push(new THREE.Vector2(0.36, 0.006));
  const bowlGeo = new THREE.LatheGeometry(bowlProfile, 28);
  const bowlMat = new THREE.MeshStandardMaterial({
    color: 0x3a2412, roughness: 0.5, metalness: 0.0, side: THREE.DoubleSide,
  });
  for (let p = 0; p < 12; p++) {
    const bowl = new THREE.Mesh(bowlGeo, bowlMat);
    pitCenter(p, _v1);
    bowl.position.set(_v1.x, 0.002, _v1.z);
    bowl.receiveShadow = true;
    scene.add(bowl);
  }

  // woven baskets (stores)
  const weaveTex = weaveTexture();
  const basketProfile = [];
  basketProfile.push(new THREE.Vector2(0.02, 0.0));
  basketProfile.push(new THREE.Vector2(0.24, 0.01));
  basketProfile.push(new THREE.Vector2(0.33, 0.08));
  basketProfile.push(new THREE.Vector2(0.37, 0.20));
  basketProfile.push(new THREE.Vector2(0.33, 0.32));
  basketProfile.push(new THREE.Vector2(0.26, 0.38));
  basketProfile.push(new THREE.Vector2(0.24, 0.40));
  const basketGeo = new THREE.LatheGeometry(basketProfile, 24);
  const basketMat = new THREE.MeshStandardMaterial({ map: weaveTex, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
  for (let s = 0; s < 2; s++) {
    const b = new THREE.Mesh(basketGeo, basketMat);
    b.position.copy(STORE_POS[s]);
    b.castShadow = true;
    b.receiveShadow = true;
    scene.add(b);
  }

  // low wooden table (rekebot)
  const tableMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x9a7a5a, roughness: 0.9 });
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.16, 3.9), tableMat);
  tableTop.position.y = -0.5;
  tableTop.receiveShadow = true;
  tableTop.castShadow = true;
  scene.add(tableTop);
  const legGeo = new THREE.CylinderGeometry(0.09, 0.12, 1.0, 10);
  const legMat = new THREE.MeshStandardMaterial({ color: 0x4a3018, roughness: 0.95 });
  for (const [lx, lz] of [[-4.7, -1.6], [4.7, -1.6], [-4.7, 1.6], [4.7, 1.6]]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(lx, -1.08, lz);
    leg.castShadow = true;
    scene.add(leg);
  }

  // floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ map: earthTexture(), roughness: 1.0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.58;
  floor.receiveShadow = true;
  scene.add(floor);

  // props: clay jebena pot + two sini cups, at the edge
  const clayMat = new THREE.MeshStandardMaterial({ color: 0x3d2a1c, roughness: 0.75 });
  const jebenaProfile = [];
  jebenaProfile.push(new THREE.Vector2(0.02, 0));
  jebenaProfile.push(new THREE.Vector2(0.16, 0.01));
  jebenaProfile.push(new THREE.Vector2(0.24, 0.10));
  jebenaProfile.push(new THREE.Vector2(0.26, 0.24));
  jebenaProfile.push(new THREE.Vector2(0.18, 0.40));
  jebenaProfile.push(new THREE.Vector2(0.07, 0.50));
  jebenaProfile.push(new THREE.Vector2(0.05, 0.62));
  jebenaProfile.push(new THREE.Vector2(0.075, 0.66));
  const jebena = new THREE.Mesh(new THREE.LatheGeometry(jebenaProfile, 20), clayMat);
  jebena.position.set(-5.9, -0.42, -1.15);
  jebena.castShadow = true;
  scene.add(jebena);

  const cupProfile = [];
  cupProfile.push(new THREE.Vector2(0.01, 0));
  cupProfile.push(new THREE.Vector2(0.09, 0.005));
  cupProfile.push(new THREE.Vector2(0.12, 0.05));
  cupProfile.push(new THREE.Vector2(0.13, 0.11));
  cupProfile.push(new THREE.Vector2(0.125, 0.13));
  const cupGeo = new THREE.LatheGeometry(cupProfile, 16);
  const cupMat = new THREE.MeshStandardMaterial({ color: 0xe8dcc8, roughness: 0.6 });
  const cup1 = new THREE.Mesh(cupGeo, cupMat);
  cup1.position.set(5.7, -0.42, 1.2);
  cup1.castShadow = true;
  scene.add(cup1);
  const cup2 = new THREE.Mesh(cupGeo, cupMat);
  cup2.position.set(6.15, -0.42, 0.75);
  cup2.castShadow = true;
  scene.add(cup2);

  // lights: warm late afternoon
  const hemi = new THREE.HemisphereLight(0xffe2b8, 0x4a3020, 0.75);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd9a6, 2.0);
  sun.position.set(7, 6.5, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SOFTWARE_GL ? 512 : 1024, SOFTWARE_GL ? 512 : 1024);
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -6;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 25;
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0015;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd0e0, 0.25);
  fill.position.set(-5, 4, -3);
  scene.add(fill);
}

// legal-move glow rings
const glowRings = [];
if (renderer) {
  const ringGeo = new THREE.RingGeometry(0.38, 0.47, 32);
  for (let p = 0; p < 12; p++) {
    const m = new THREE.MeshBasicMaterial({
      color: 0xffc873, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, m);
    pitCenter(p, _v1);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(_v1.x, 0.015, _v1.z);
    scene.add(ring);
    glowRings.push(ring);
  }
}

// ghost preview dots
const ghostDots = [];
if (renderer) {
  const gGeo = new THREE.SphereGeometry(0.05, 8, 6);
  const gMat = new THREE.MeshBasicMaterial({ color: 0xffe9c4, transparent: true, opacity: 0.45, depthWrite: false });
  for (let i = 0; i < 30; i++) {
    const d = new THREE.Mesh(gGeo, gMat);
    d.visible = false;
    scene.add(d);
    ghostDots.push(d);
  }
}

// dust puff sprites
const puffs = [];
if (renderer) {
  const pc = makeCanvas(64, 64);
  const pg = pc.getContext('2d');
  const grad = pg.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(230,205,170,0.9)');
  grad.addColorStop(1, 'rgba(230,205,170,0)');
  pg.fillStyle = grad;
  pg.fillRect(0, 0, 64, 64);
  const pTex = new THREE.CanvasTexture(pc);
  for (let i = 0; i < 8; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: pTex, transparent: true, opacity: 0, depthWrite: false }));
    sp.visible = false;
    scene.add(sp);
    puffs.push({ sp, life: 0 });
  }
}
function spawnPuff(x, y, z) {
  for (const p of puffs) {
    if (p.life <= 0) {
      p.life = 1;
      p.sp.visible = true;
      p.sp.position.set(x, y, z);
      p.sp.scale.setScalar(0.2);
      return;
    }
  }
}

// invisible hit areas
const hitMeshes = [];
if (renderer) {
  const hitGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.5, 12);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  for (let p = 0; p < 12; p++) {
    const h = new THREE.Mesh(hitGeo, hitMat);
    pitCenter(p, _v1);
    h.position.set(_v1.x, 0, _v1.z);
    h.userData.pit = p;
    scene.add(h);
    hitMeshes.push(h);
  }
  const basketHitGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.6, 12);
  for (let s = 0; s < 2; s++) {
    const h = new THREE.Mesh(basketHitGeo, hitMat);
    h.position.set(STORE_POS[s].x, STORE_POS[s].y + 0.2, STORE_POS[s].z);
    h.userData.store = s;
    scene.add(h);
    hitMeshes.push(h);
  }
}

// ---------------------------------------------------------------- animation event builders
function pushEvent(e) {
  e.t0 = animClock;
  events.push(e);
  animClock += e.dur;
  return e;
}

// Seed identities are assigned when a lift event STARTS, not at build time:
// a relay may lift a pit that received seeds earlier in the same turn, and
// those seeds are still in flight when the record is built.
function buildRecordEvents(R) {
  let sowIdx = 0;

  for (const ph of R.phases) {
    const L = pushEvent({
      type: 'lift', dur: DUR.lift, pit: ph.pit, count: ph.count,
      hand: null, from: null,
    });
    pushEvent({ type: 'beat', dur: DUR.beat });
    for (let k = 0; k < ph.count; k++) {
      pushEvent({
        type: 'sow', dur: DUR.sowFly + DUR.sowBounce,
        lift: L, k, to: R.sowSeq[sowIdx++].to,
      });
    }
  }

  if (R.capture && R.capture.count > 0) {
    const cap = R.capture;
    const L = pushEvent({
      type: 'lift', dur: DUR.lift * 0.6, pit: cap.pit, count: cap.count,
      hand: null, from: null, captureLift: true,
    });
    pushEvent({ type: 'beat', dur: DUR.capHold, captureHold: true, capture: cap, liftRef: L });
    pushEvent({
      type: 'capfly', dur: DUR.capFly, store: cap.store,
      fromPit: cap.pit, count: cap.count, liftRef: L,
    });
  }

  if (R.sweep) {
    for (const sw of R.sweep) {
      const L = pushEvent({
        type: 'lift', dur: DUR.lift * 0.5, pit: sw.pit, count: sw.count,
        hand: null, from: null,
      });
      pushEvent({
        type: 'capfly', dur: DUR.sweepFly, store: sw.store,
        fromPit: sw.pit, sweep: true, count: sw.count, liftRef: L,
      });
    }
  }
}

// store slot counters (how many seeds already piled per store, for slotting)
const storeSlotCount = [0, 0];

function eventStart(e) {
  if (e.type === 'lift') {
    // assign seed identities now: seeds resting in this pit
    const atRest = seedsInPit(e.pit);
    const hand = atRest.slice(0, e.count);
    e.hand = hand;
    e.from = hand.map(i => ({ x: seedPos[i * 3], y: seedPos[i * 3 + 1], z: seedPos[i * 3 + 2] }));
    for (const i of hand) seedMode[i] = 1; // in hand
    dispBoard[e.pit] -= hand.length;
    Audio.lift();
  } else if (e.type === 'sow') {
    const hand = e.lift.hand;
    const i = hand && hand.length > e.k ? hand[e.k] : -1;
    e.seed = i;
    if (i >= 0) {
      e.from = { x: seedPos[i * 3], y: seedPos[i * 3 + 1], z: seedPos[i * 3 + 2] };
    }
    e.toSlot = dispBoard[e.to]; // next free slot in the target pit
  } else if (e.type === 'beat' && e.captureHold) {
    e.seeds = e.liftRef.hand || [];
  } else if (e.type === 'capfly') {
    e.seeds = (e.liftRef.hand || []).slice();
    e.from = [];
    e.to = [];
    for (let j = 0; j < e.seeds.length; j++) {
      const i = e.seeds[j];
      e.from.push({ x: seedPos[i * 3], y: seedPos[i * 3 + 1], z: seedPos[i * 3 + 2] });
      storeSlotPos(e.store, storeSlotCount[e.store] + j, _v1);
      e.to.push({ x: _v1.x, y: _v1.y, z: _v1.z });
    }
    storeSlotCount[e.store] += e.seeds.length;
  }
}

function eventUpdate(e, t) {
  // t in [0,1]
  if (e.type === 'lift') {
    const k = smooth(t);
    for (let j = 0; j < e.hand.length; j++) {
      const i = e.hand[j];
      handPos(e.pit, j, _v1);
      seedPos[i * 3] = lerp(e.from[j].x, _v1.x, k);
      seedPos[i * 3 + 1] = lerp(e.from[j].y, _v1.y, k) + Math.sin(k * Math.PI) * 0.06;
      seedPos[i * 3 + 2] = lerp(e.from[j].z, _v1.z, k);
    }
  } else if (e.type === 'sow') {
    const i = e.seed;
    if (i < 0) return;
    const flyDur = DUR.sowFly / (DUR.sowFly + DUR.sowBounce);
    const from = e.from;
    // target slot was assigned at event start
    pitSlotPos(e.to, e.toSlot, _v2);
    if (t < flyDur) {
      const k = t / flyDur;
      const arc = Math.sin(k * Math.PI) * (0.28 + Math.abs(from.x - _v2.x) * 0.05);
      seedPos[i * 3] = lerp(from.x, _v2.x, k);
      seedPos[i * 3 + 1] = lerp(from.y, _v2.y, k) + arc;
      seedPos[i * 3 + 2] = lerp(from.z, _v2.z, k);
    } else {
      // damped bounce
      const kb = (t - flyDur) / (1 - flyDur);
      const bounce = Math.abs(Math.sin(kb * Math.PI * 2.2)) * (1 - kb) * 0.045;
      seedPos[i * 3] = _v2.x;
      seedPos[i * 3 + 1] = _v2.y + bounce;
      seedPos[i * 3 + 2] = _v2.z;
    }
  } else if (e.type === 'capfly') {
    const k = smooth(t);
    for (let j = 0; j < e.seeds.length; j++) {
      const i = e.seeds[j];
      const f = e.from[j], to = e.to[j];
      const arc = Math.sin(k * Math.PI) * 0.5;
      seedPos[i * 3] = lerp(f.x, to.x, k);
      seedPos[i * 3 + 1] = lerp(f.y, to.y, k) + arc;
      seedPos[i * 3 + 2] = lerp(f.z, to.z, k);
    }
  } else if (e.type === 'beat' && e.captureHold) {
    // hover gently above the pit
    for (let j = 0; j < e.seeds.length; j++) {
      const i = e.seeds[j];
      seedPos[i * 3 + 1] += Math.sin(t * Math.PI * 4 + j) * 0.0015;
    }
  }
}

function eventEnd(e) {
  if (e.type === 'sow') {
    const i = e.seed;
    dispBoard[e.to]++;
    Audio.tick();
    if (i >= 0) placeSeedRest(i, e.to, e.toSlot);
  } else if (e.type === 'capfly') {
    const store = e.store;
    for (let j = 0; j < e.seeds.length; j++) {
      const i = e.seeds[j];
      placeSeedStore(i, store, storeSlotCount[store] - e.seeds.length + j);
      dispStores[store]++;
    }
    Audio.capture(e.count >= 5);
    pitCenter(e.fromPit, _v1);
    spawnPuff(_v1.x, 0.1, _v1.z);
    popLabel(store === 0 ? storeLabelEls[0] : storeLabelEls[1]);
    if (e.count >= 5 && !reducedMotion) shakeAmp = Math.min(0.5, shakeAmp + e.count * 0.03);
  }
}

// ---------------------------------------------------------------- labels
function setLabel(el, v) {
  if (el._lv !== v) { el._lv = v; el.textContent = v; }
}
// Position a label, writing to the DOM only when it moved visibly. Steady-state
// frames (camera at rest) therefore allocate no strings.
function placeLabel(el, x, y, mx, vw, vh) {
  const lx = clamp(x, mx, vw - mx);
  const ly = clamp(y, 10, vh - 12);
  if (el._lx === undefined || Math.abs(lx - el._lx) > 0.05 || Math.abs(ly - el._ly) > 0.05) {
    el._lx = lx; el._ly = ly;
    el.style.left = lx.toFixed(1) + 'px';
    el.style.top = ly.toFixed(1) + 'px';
  }
}
function popLabel(el) {
  el.classList.remove('pop');
  // force reflow-free restart
  void el.offsetWidth;
  el.classList.add('pop');
  setTimeout(() => el.classList.remove('pop'), 140);
}

// ---------------------------------------------------------------- camera
const camBase = new THREE.Vector3(0, 4.7, 4.9);
const camTarget = new THREE.Vector3(0, -0.1, 0);
let camPushZ = 0;
let shakeAmp = 0;
let introT = reducedMotion ? 1 : 0; // 0..1 establishing move
const camPos = new THREE.Vector3();
const lookAt = new THREE.Vector3();

function updateCamera(dt) {
  if (!renderer) return;
  if (introT < 1) {
    introT = Math.min(1, introT + dt / (reducedMotion ? 0.01 : 2.2));
  }
  const k = smooth(introT);
  // target row push
  let pushZ = 0;
  if (!state.over && !attractOn && vsComputer && state.current === 0) pushZ = 0.22;
  else if (!state.over && state.current === 1) pushZ = -0.18;
  if (attractOn) pushZ = 0;
  camPushZ = lerp(camPushZ, pushZ, 1 - Math.pow(0.001, dt));

  // establishing move: start further along the same direction so the whole
  // board stays on screen the entire time
  const zoom = lerp(1.55, 1, k);
  const lift = (1 - k) * 1.5;
  camPos.set(camBase.x * zoom, camBase.y * zoom + lift, (camBase.z + camPushZ) * zoom);
  lookAt.set(camTarget.x, camTarget.y, camTarget.z + camPushZ * 0.4);

  if (shakeAmp > 0.001) {
    const t = performance.now() * 0.001;
    camPos.x += Math.sin(t * 47) * shakeAmp * 0.05;
    camPos.y += Math.sin(t * 39 + 1) * shakeAmp * 0.04;
    shakeAmp *= Math.pow(0.02, dt);
  }
  camera.position.copy(camPos);
  camera.lookAt(lookAt);
}

// ---------------------------------------------------------------- screen projection
const _proj = new THREE.Vector3();
function worldToScreen(x, y, z, out) {
  _proj.set(x, y, z).project(camera);
  out.x = (_proj.x * 0.5 + 0.5) * window.innerWidth;
  out.y = (-_proj.y * 0.5 + 0.5) * window.innerHeight;
  return out;
}
const _sp = { x: 0, y: 0 };

function pitScreenPos(pit) {
  pitCenter(pit, _v1);
  if (!camera) {
    // fallback if WebGL is unavailable: approximate layout positions
    const row = pit < 6 ? 0 : 1;
    const w = window.innerWidth, h = window.innerHeight;
    return {
      x: w * (0.2 + (pit % 6) * 0.12),
      y: h * (row === 0 ? 0.62 : 0.42),
    };
  }
  worldToScreen(_v1.x, 0.02, _v1.z, _sp);
  return { x: _sp.x, y: _sp.y };
}

// ---------------------------------------------------------------- commentary
let captionTimer = 0;
let voiceOn = false;
try { voiceOn = localStorage.getItem('gebeta-voice') === '1'; } catch (e) { /* ignore */ }

function speak(text) {
  if (!voiceOn) return;
  try {
    const ss = window.speechSynthesis;
    if (!ss) return;
    // No voice available -> do nothing and log nothing (R-COMM-3).
    let voices = [];
    try { voices = ss.getVoices() || []; } catch (e) { voices = []; }
    if (!voices.length) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    ss.speak(u);
  } catch (e) { /* no voice available: stay silent */ }
}

function comment(kind, text) {
  captionEl.textContent = text;
  captionEl.classList.add('show');
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => captionEl.classList.remove('show'), 3200);
  try {
    window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
  } catch (e) { /* ignore */ }
  speak(text);
}

function moverName(m) {
  if (attractOn || aiCommentMode) return 'The computer';
  return m === 0 ? 'You' : 'The computer';
}

function commentaryForMove(R) {
  const s = R.player;
  const S = moverName(s);
  const n = R.pit;
  comment('move', fillLine(LINES.move[(rngComment() * LINES.move.length) | 0], { S, n }));
  if (R.relayCount > 0) {
    const k = R.relayCount;
    comment('relay', fillLine(LINES.relay[(rngComment() * LINES.relay.length) | 0], {
      k, ks: k === 1 ? '' : 's',
    }));
  }
  if (R.capture && R.capture.count > 0) {
    const c = R.capture.count;
    comment('capture', fillLine(LINES.capture[(rngComment() * LINES.capture.length) | 0], {
      S, s: s === 0 ? '' : 's', c, cs: c === 1 ? '' : 's',
    }));
  }
}

function commentaryForEnd() {
  const a = state.stores[0], b = state.stores[1];
  comment('gameover', fillLine(LINES.gameover[(rngComment() * LINES.gameover.length) | 0], { a, b }));
}

// ---------------------------------------------------------------- game flow
let computerTimer = 0;
let attractTimer = 0;
let endCardTimer = 0;

function hideEndCard() {
  endcard.classList.add('hidden');
  endCardShown = false;
}

function showEndCard() {
  if (endCardShown) return;
  endCardShown = true;
  const a = state.stores[0], b = state.stores[1];
  let t;
  if (state.winner === null) t = 'A draw';
  else if (state.winner === 0) t = 'You win!';
  else t = attractOn ? 'Computer wins the demo' : 'The computer wins';
  endTitle.textContent = t;
  endScore.textContent = `You ${a} — Computer ${b}`;
  const d = DIFFICULTIES.find(x => x.id === gameLevelId);
  endDetail.textContent =
    `Opponent: ${d ? d.name : gameLevelId} · your captures: ${gameStats.captures} · your relays: ${gameStats.relays}`;
  endCode.textContent = challengeCode();
  endFallback.classList.add('hidden');
  endcard.classList.remove('hidden');
  if (state.winner === 0) Audio.winSound();
  else if (state.winner === 1 && !attractOn) Audio.loseSound();
}

// ---------------------------------------------------------------- challenge codes & sharing
function challengeCode() {
  const seed = challengeSeed === null ? gameSeed : challengeSeed;
  return `GEBETA-${seed}-${gameLevelId}`;
}

function parseChallenge(str) {
  if (typeof str !== 'string') return null;
  const m = /^\s*GEBETA-(\d+)-([a-z0-9_-]+)\s*$/i.exec(str);
  if (!m) return null;
  const seed = parseInt(m[1], 10);
  if (!Number.isFinite(seed)) return null;
  const id = m[2].toLowerCase();
  if (!DIFFICULTIES.some(d => d.id === id)) return null;
  return { seed: seed >>> 0, level: id };
}

function startChallenge(str) {
  const ch = parseChallenge(str);
  if (!ch) return false;
  everInteracted = true;
  attractStop();
  endTutorial(false);
  titleScreen.classList.add('hidden');
  setDifficulty(ch.level);
  doReset(ch.seed, { vsComputer: true });
  challengeSeed = ch.seed;
  challengeLevel = ch.level;
  updateHUD();
  return true;
}

// Short, spoiler-free share text: result, one emoji per capture, challenge code.
function shareText() {
  const result = state.winner === 0 ? 'I won' : state.winner === 1 ? 'I lost' : 'We drew';
  const emojis = '🌱'.repeat(Math.max(0, Math.min(12, gameStats.capSymbols)));
  return `Gebeta ገበጣ — ${result} ${emojis} ${challengeCode()}`.trim();
}

function showShareFallback() {
  endShareText.value = shareText();
  endFallback.classList.remove('hidden');
  try {
    endShareText.focus();
    endShareText.select();
  } catch (e) { /* ignore */ }
}

function copyShare() {
  const text = shareText();
  const done = () => { btnCopy.textContent = 'Copied!'; setTimeout(() => { btnCopy.textContent = 'Copy'; }, 1600); };
  const fallback = () => showShareFallback();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  } catch (e) { fallback(); }
}

// ---------------------------------------------------------------- save-image (PNG end card)
function saveCardImage() {
  try {
    const W = 900, H = 560;
    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    // warm background
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#2a1808');
    bg.addColorStop(1, '#1a0e05');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    // tibeb band along the top
    const band = makeCanvas(192, 28);
    drawTibeb(band.getContext('2d'), 192, 28);
    const pat = g.createPattern(band, 'repeat');
    if (pat) { g.fillStyle = pat; g.fillRect(0, 0, W, 28); }
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.beginPath(); g.moveTo(0, 28.5); g.lineTo(W, 28.5); g.stroke();
    // titles
    g.textAlign = 'center';
    g.fillStyle = '#f3e9d8';
    g.font = 'bold 44px Georgia, serif';
    g.fillText('Gebeta', W / 2, 96);
    g.font = "40px 'Noto Sans Ethiopic', sans-serif";
    g.fillStyle = '#d8c8ae';
    g.fillText('ገበጣ', W / 2, 148);
    // result
    g.font = 'bold 40px Georgia, serif';
    g.fillStyle = '#f3e9d8';
    g.fillText(endTitle.textContent, W / 2, 232);
    g.font = '32px Georgia, serif';
    g.fillStyle = '#d8c8ae';
    g.fillText(endScore.textContent, W / 2, 284);
    g.font = '22px Georgia, serif';
    g.fillText(endDetail.textContent, W / 2, 330);
    // challenge code
    g.font = 'bold 26px monospace';
    g.fillStyle = '#b3562e';
    g.fillText(challengeCode(), W / 2, 392);
    // bottom tibeb band
    if (pat) { g.fillStyle = pat; g.fillRect(0, H - 28, W, 28); }
    const a = document.createElement('a');
    a.download = 'gebeta-result.png';
    a.href = c.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (e) { /* export refused: stay quiet */ }
}

// ---------------------------------------------------------------- tutorial
// Each lesson is a staged position (36 seeds total) that the player solves with
// their own tap. Wrong taps only ever produce a hint; nothing changes.
const TUT_LESSONS = [
  {
    title: 'Your first move',
    board: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], stores: [0, 0], current: 0,
    accept: 'any',
    intro: 'Lesson 1 — Your first move. Tap any glowing pit in your row (the near row). All of its seeds lift into your hand and sow anticlockwise, one seed per pit.',
    hint: 'Tap any pit in your own row that holds seeds — the glowing ones.',
    explain(R) {
      const parts = [`You sowed ${R.phases[0].count} seed${R.phases[0].count === 1 ? '' : 's'} anticlockwise from pit ${R.pit}.`];
      if (R.relayCount > 0) parts.push(`Your last seed landed in a pit that already held seeds, so the sowing relayed on ${R.relayCount} more time${R.relayCount === 1 ? '' : 's'}.`);
      else parts.push('The turn ended when the last seed landed, and it is now the computer’s turn.');
      return parts.join(' ');
    },
  },
  {
    title: 'The relay',
    board: [5, 3, 3, 3, 3, 1, 2, 3, 3, 0, 5, 5], stores: [0, 0], current: 0,
    accept: 0,
    intro: 'Lesson 2 — The relay. Play pit 0. When your last seed lands in a pit that was NOT empty, look at the next pit: if it holds seeds, they lift into your hand and the sowing continues.',
    hint: 'Play pit 0 — its five seeds end on pit 5, which already holds a seed. The relay begins there.',
    explain() {
      return 'Relay! Your last seed landed in pit 5, which was not empty. The next pit’s seeds lifted into your hand and you kept sowing from pit 6. The turn ended when the pit after your last seed was empty.';
    },
  },
  {
    title: 'The capture',
    board: [3, 3, 3, 4, 3, 1, 0, 4, 4, 4, 4, 3], stores: [0, 0], current: 0,
    accept: 5,
    intro: 'Lesson 3 — The capture. Play pit 5 — a single seed. When your last seed lands in an EMPTY pit, you capture every seed in the very next pit into your basket.',
    hint: 'Play pit 5. Its one seed lands in the empty pit 6, and captures the seeds waiting in pit 7.',
    explain() {
      return 'Capture! Your single seed landed in the empty pit 6, so you took the 4 seeds from pit 7 into your basket. A clean capture: 4 seeds.';
    },
  },
  {
    title: 'Finishing a game',
    board: [3, 0, 0, 0, 0, 0, 5, 5, 6, 6, 6, 5], stores: [0, 0], current: 0,
    accept: 0,
    intro: 'Lesson 4 — Finishing a game. Play pit 0. A game ends the moment one row is empty: every seed still on the board then sweeps into the other player’s basket, and the bigger basket wins.',
    hint: 'Play pit 0 — it is your only move that empties your row.',
    explain() {
      return 'Your row is now empty, so the game is over. Every seed left on the board swept into the computer’s basket. The bigger basket wins — that is how a game of Gebeta finishes.';
    },
  },
];

let tutorialActive = false;
let tutLessonIdx = 0;
let tutDone = false;       // current lesson solved; waiting on "Next"
let tutWaitingIdle = false; // lesson is waiting for the animation to settle
let tutHint = '';
let lastTutRec = null;     // the move record of the lesson tap just played
let tutPreReset = null;    // the plain game to restore when leaving the tutorial

function tutShowPanel() {
  tutEl.classList.remove('hidden');
}

function tutStage(idx) {
  const L = TUT_LESSONS[idx];
  // a fresh, quiet board carrying only the lesson position
  doReset(0, { vsComputer: false });
  vsComputer = false;
  const b = state.board;
  for (let i = 0; i < 12; i++) b[i] = L.board[i];
  state.stores[0] = L.stores[0];
  state.stores[1] = L.stores[1];
  state.current = L.current;
  resetSeedsToStart();
  // the display must agree with the staged position right away
  for (let i = 0; i < 12; i++) dispBoard[i] = L.board[i];
  dispStores[0] = L.stores[0];
  dispStores[1] = L.stores[1];
  // re-place the instanced seeds to match the staged counts
  const counters = new Array(12).fill(0);
  for (let i = 0; i < SEED_N; i++) {
    let pit = i % 12;
    while (counters[pit] >= L.board[pit]) pit = (pit + 1) % 12;
    placeSeedRest(i, pit, counters[pit]++);
  }
  updateHUD();
  tutDone = false;
  tutWaitingIdle = false;
  tutHint = '';
  tutStepEl.textContent = `Lesson ${idx + 1} of ${TUT_LESSONS.length} — ${L.title}`;
  tutTextEl.textContent = L.intro;
  tutNext.classList.add('hidden');
  tutShowPanel();
}

function tutorialStart() {
  everInteracted = true;
  if (!tutorialActive) {
    endTutorial(false); // leave any previous tutorial session with a plain game
    attractStop();      // and any demo
    // remember the plain game so Skip can restore it
    tutPreReset = {
      seed: gameSeed, stores: [state.stores[0], state.stores[1]],
      board: state.board.slice(), current: state.current, vsComputer,
    };
  }
  titleScreen.classList.add('hidden');
  tutorialActive = true;
  hideEndCard();
  tutLessonIdx = 0;
  tutStage(0);
}

function endTutorial(restore) {
  if (!tutorialActive) return;
  tutorialActive = false;
  tutEl.classList.add('hidden');
  const pre = tutPreReset;
  tutPreReset = null;
  if (restore && pre && pre.board.some(v => v > 0)) {
    // hand the player back the plain game they left
    doReset(pre.seed, { vsComputer: pre.vsComputer });
    const b = state.board;
    for (let i = 0; i < 12; i++) b[i] = pre.board[i];
    state.stores[0] = pre.stores[0];
    state.stores[1] = pre.stores[1];
    state.current = pre.current;
    resetSeedsToStart();
    for (let i = 0; i < 12; i++) dispBoard[i] = pre.board[i];
    dispStores[0] = pre.stores[0];
    dispStores[1] = pre.stores[1];
    const counters = new Array(12).fill(0);
    for (let i = 0; i < SEED_N; i++) {
      let pit = i % 12;
      while (counters[pit] >= state.board[pit]) pit = (pit + 1) % 12;
      placeSeedRest(i, pit, counters[pit]++);
    }
    updateHUD();
    if (vsComputer && state.current === 1 && !state.over) scheduleComputer(300);
  } else {
    doReset((Math.random() * 1e9) | 0, { vsComputer: true });
  }
}

function tutHintNow() {
  const L = TUT_LESSONS[tutLessonIdx];
  tutTextEl.textContent = tutHint || L.hint;
}

function tutOnTap(pit) {
  const L = TUT_LESSONS[tutLessonIdx];
  if (tutDone || tutWaitingIdle) return; // solved or animating: taps are ignored
  const cur = state.current;
  const ownRow = cur === 0 ? pit < 6 : pit >= 6;
  if (!ownRow || state.board[pit] <= 0) {
    tutHint = 'Not that one — ' + L.hint;
    tutHintNow();
    Audio.uiClick();
    return false; // wrong tap: hint only, nothing changes
  }
  if (L.accept !== 'any' && pit !== L.accept) {
    tutHint = 'Not that pit yet. ' + L.hint;
    tutHintNow();
    Audio.uiClick();
    return false;
  }
  // correct tap: play it for real
  internalPlay(pit);
  tutDone = true;
  tutWaitingIdle = true;
  tutNext.classList.add('hidden');
  return true;
}

// Called from the frame loop once the display has caught up with the move.
function tutOnIdle() {
  if (!tutorialActive || !tutWaitingIdle || !tutDone) return;
  tutWaitingIdle = false;
  const L = TUT_LESSONS[tutLessonIdx];
  const what = lastTutRec && L.explain ? L.explain(lastTutRec) : '';
  tutTextEl.textContent = what +
    (tutLessonIdx < TUT_LESSONS.length - 1 ? ' Tap “Next” when you are ready.' : '');
  tutNext.classList.remove('hidden');
  tutNext.textContent = tutLessonIdx < TUT_LESSONS.length - 1 ? 'Next' : 'Finish';
}

function tutNextLesson() {
  if (!tutorialActive || !tutDone) return;
  if (tutLessonIdx < TUT_LESSONS.length - 1) {
    tutLessonIdx++;
    tutStage(tutLessonIdx);
  } else {
    endTutorial(true);
  }
}

function tutBackLesson() {
  if (!tutorialActive) return;
  if (tutLessonIdx === 0) {
    // nothing before lesson 1: re-stage it
    tutStage(0);
    return;
  }
  tutLessonIdx--;
  tutStage(tutLessonIdx);
}

function doReset(seed, opts) {
  clearTimeout(computerTimer);
  clearTimeout(attractTimer);
  clearTimeout(endCardTimer);
  events.length = 0;
  pendingRecords.length = 0;
  animClock = 0;
  speed = 1;
  storeSlotCount[0] = 0;
  storeSlotCount[1] = 0;
  hideEndCard();
  gameOverPending = false;

  gameSeed = seed >>> 0;
  rngComment = mulberry32(gameSeed ^ 0x9e3779b9);
  rngAi = mulberry32(gameSeed ^ 0x51ab3d);
  challengeSeed = null;
  challengeLevel = null;
  gameLevelId = difficultyId;
  gameStats.captures = 0;
  gameStats.relays = 0;
  gameStats.capSymbols = 0;

  const board = state.board;
  for (let i = 0; i < 12; i++) board[i] = 3;
  state.stores[0] = 0;
  state.stores[1] = 0;
  state.current = 0;
  state.over = false;
  state.winner = null;

  if (opts && opts.vsComputer === false) vsComputer = false;
  else vsComputer = true;

  resetSeedsToStart();
  updateHUD();
}

function scheduleComputer(delayMs) {
  clearTimeout(computerTimer);
  computerTimer = setTimeout(() => {
    computerTimer = 0;
    if (state.over) return;
    if (state.current !== 1) return;
    if (!vsComputer && !attractOn) return;
    const pit = aiMoveFor(difficultyId, state, rngAi);
    if (pit >= 0) internalPlay(pit);
  }, delayMs);
}

function internalPlay(pit) {
  const recs = [];
  const ok = applyMove(state, pit, recs);
  if (!ok) return false;
  for (const R of recs) pendingRecords.push(R);
  const R = recs[0];
  if (tutorialActive) lastTutRec = R;
  if (R.relayCount > 0) gameStats.relays += R.relayCount;
  if (R.capture && R.capture.count > 0) {
    gameStats.captures++;
    gameStats.capSymbols += R.capture.count;
  }
  commentaryForMove(R);
  if (state.over) {
    gameOverPending = true;
    commentaryForEnd();
  }
  updateSpeed();
  updateHUD();
  // computer replies (not in the same call as the human's play)
  if (!state.over && vsComputer && state.current === 1 && !attractOn) {
    scheduleComputer(420 + rngAi() * 350);
  }
  return true;
}

function play(pit) {
  if (typeof pit !== 'number' || !Number.isInteger(pit)) return false;
  return internalPlay(pit);
}

// ---------------------------------------------------------------- attract mode
function attractStart() {
  if (attractOn) return;
  everInteracted = true;
  endTutorial(false);
  attractOn = true;
  titleScreen.classList.add('hidden');
  hideEndCard();
  difficultyId = 'neighbour';
  gameLevelId = 'neighbour';
  updateHUD();
  comment('move', 'Watch mode — the computer plays both sides.');
  if (state.over) doReset((Math.random() * 1e9) | 0, { vsComputer: true });
  // let the caption be read before the first move takes it over
  clearTimeout(attractTimer);
  attractTimer = setTimeout(attractLoop, 2600);
}

function attractLoop() {
  clearTimeout(attractTimer);
  if (!attractOn) return;
  if (state.over) {
    attractTimer = setTimeout(() => {
      if (!attractOn) return;
      doReset((Math.random() * 1e9) | 0, { vsComputer: true });
      attractLoop();
    }, 2200);
    return;
  }
  const pit = aiMoveFor('neighbour', state, rngAi);
  if (pit >= 0) internalPlay(pit);
  attractTimer = setTimeout(attractLoop, 1650 + rngAi() * 500);
}

function attractStop() {
  if (!attractOn) return;
  attractOn = false;
  clearTimeout(attractTimer);
  clearTimeout(computerTimer);
  difficultyId = 'neighbour';
  gameLevelId = 'neighbour';
  updateHUD();
  if (state.over || state.current === 1) {
    doReset((Math.random() * 1e9) | 0, { vsComputer: true });
  }
}

// ---------------------------------------------------------------- HUD
function updateHUD() {
  setLabel(score0El, state.stores[0]);
  setLabel(score1El, state.stores[1]);
  const d = DIFFICULTIES.find(x => x.id === difficultyId);
  diffHudEl.textContent = d ? d.name : difficultyId;
  if (state.over) turnHudEl.textContent = 'Game over';
  else if (attractOn) turnHudEl.textContent = 'Demo';
  else if (state.current === 0) turnHudEl.textContent = 'Your turn';
  else turnHudEl.textContent = 'Computer thinking…';
}

function updateButtons() {
  btnMute.textContent = Audio.isMuted() ? 'Sound off' : 'Sound on';
  btnMute.classList.toggle('off', Audio.isMuted());
  btnVoice.textContent = voiceOn ? 'Voice on' : 'Voice off';
  btnVoice.classList.toggle('off', !voiceOn);
}

// difficulty picker on the title screen
function buildDifficultyPicker() {
  dpickButtons.textContent = '';
  for (const d of DIFFICULTIES) {
    const b = document.createElement('button');
    b.textContent = d.name;
    b.dataset.id = d.id;
    if (d.id === difficultyId) b.classList.add('sel');
    b.addEventListener('click', (ev) => {
      setDifficulty(d.id);
      for (const el of dpickButtons.children) el.classList.toggle('sel', el.dataset.id === d.id);
      dpickChar.textContent = d.blurb;
      firstGesture(ev);
      Audio.uiClick();
    });
    dpickButtons.appendChild(b);
  }
  const cur = DIFFICULTIES.find(x => x.id === difficultyId);
  if (cur) dpickChar.textContent = cur.blurb;
}

function setDifficulty(id) {
  const d = DIFFICULTIES.find(x => x.id === id);
  if (!d) return false;
  difficultyId = id;
  gameLevelId = id;
  updateHUD();
  return true;
}

// ---------------------------------------------------------------- input
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
let hoverPit = -1;

function firstGesture(ev) {
  everInteracted = true;
  if (ev && ev.isTrusted) Audio.ensureAudio();
}

function onPointerDown(ev) {
  firstGesture(ev);
  if (attractOn) {
    attractStop();
    doReset((Math.random() * 1e9) | 0, { vsComputer: true });
    titleScreen.classList.add('hidden');
    return;
  }
  titleScreen.classList.add('hidden');
  if (!renderer) return;
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObjects(hitMeshes, false);
  if (hits.length === 0) return;
  const obj = hits[0].object;
  if (obj.userData.pit !== undefined) {
    const pit = obj.userData.pit;
    if (tutorialActive) {
      // during a tutorial the taps go through the lesson logic; a wrong tap
      // only produces a hint and changes nothing
      tutOnTap(pit);
      return;
    }
    // during the computer's turn, taps on its pits do nothing
    if (vsComputer && state.current === 1 && pit >= 6) return;
    play(pit);
  }
}

function onPointerMove(ev) {
  if (!renderer) return;
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObjects(hitMeshes, false);
  let pit = -1;
  for (const h of hits) {
    if (h.object.userData.pit !== undefined) { pit = h.object.userData.pit; break; }
  }
  hoverPit = pit;
  updateGhost();
}

canvas.addEventListener('pointerdown', onPointerDown);
canvas.addEventListener('pointermove', onPointerMove);
canvas.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());

btnMute.addEventListener('click', (ev) => {
  firstGesture(ev);
  Audio.setMuted(!Audio.isMuted());
  updateButtons();
  Audio.uiClick();
});
btnVoice.addEventListener('click', (ev) => {
  firstGesture(ev);
  voiceOn = !voiceOn;
  try { localStorage.setItem('gebeta-voice', voiceOn ? '1' : '0'); } catch (e) { /* ignore */ }
  if (!voiceOn) { try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
  updateButtons();
  Audio.uiClick();
});
btnNew.addEventListener('click', (ev) => {
  firstGesture(ev);
  attractStop();
  endTutorial(false);
  doReset((Math.random() * 1e9) | 0, { vsComputer });
  Audio.uiClick();
});
btnAgain.addEventListener('click', (ev) => {
  firstGesture(ev);
  doReset((Math.random() * 1e9) | 0, { vsComputer });
  Audio.uiClick();
});
btnLearn.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); tutorialStart(); });
btnLearnTitle.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); tutorialStart(); });
btnWatch.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); attractStart(); });
btnWatchTitle.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); attractStart(); });
btnCopy.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); copyShare(); });
btnSave.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); saveCardImage(); });
btnChallenge.addEventListener('click', (ev) => {
  firstGesture(ev);
  Audio.uiClick();
  if (!startChallenge(challengeInput.value)) {
    challengeInput.classList.add('bad');
    setTimeout(() => challengeInput.classList.remove('bad'), 1200);
  }
});
challengeInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') btnChallenge.click();
});
tutBack.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); tutBackLesson(); });
tutSkip.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); endTutorial(false); });
tutNext.addEventListener('click', (ev) => { firstGesture(ev); Audio.uiClick(); tutNextLesson(); });

// ghost preview
const previewSim = new Sim();
function updateGhost() {
  for (const d of ghostDots) d.visible = false;
  if (hoverPit < 0 || state.over || attractOn) return;
  if (vsComputer && state.current !== 0) return;
  if (state.board[hoverPit] <= 0) return;
  if ((hoverPit < 6 ? 0 : 1) !== state.current) return;
  // simulate the move to find where seeds go
  previewSim.load(state);
  const b = state.board;
  // walk the rules on a copy, tracking destination pits
  let hand = b[hoverPit];
  const copy = b.slice();
  copy[hoverPit] = 0;
  let last = hoverPit;
  let sown = 0;
  const destCount = new Array(12).fill(0);
  outer:
  while (true) {
    for (let k = 0; k < hand; k++) {
      last = (last + 1) % 12;
      copy[last]++;
      destCount[last]++;
      sown++;
      if (sown >= 1000) break outer;
    }
    if (copy[last] >= 2) {
      const nxt = (last + 1) % 12;
      if (copy[nxt] === 0) break;
      hand = copy[nxt];
      copy[nxt] = 0;
      last = nxt;
    } else {
      break; // capture: ends
    }
  }
  let gi = 0;
  for (let p = 0; p < 12 && gi < ghostDots.length; p++) {
    const show = Math.min(destCount[p], ghostDots.length - gi, 6);
    for (let k = 0; k < show; k++) {
      const d = ghostDots[gi++];
      pitSlotPos(p, b[p] + destCount[p] - 1 - k, _v1);
      d.position.set(_v1.x, 0.25 + k * 0.05, _v1.z);
      d.visible = true;
    }
  }
}

// ---------------------------------------------------------------- render loop
let lastT = performance.now();

// Adaptive resolution: on slow / software renderers the fill cost dominates, so
// we scale the drawing buffer to hold a playable frame rate. Scalars only - no
// per-frame allocation. Hysteresis + streaks avoid oscillation.
let emaMs = 16;
let adaptTimer = 1.5; // wait for startup to settle before adapting
let slowStreak = 0, fastStreak = 0;
function applyPixelRatio() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
}
function adaptResolution(realDtMs) {
  if (!renderer) return;
  emaMs += (realDtMs - emaMs) * 0.06;
  adaptTimer -= realDtMs / 1000;
  if (adaptTimer > 0) return;
  adaptTimer = 0.6;
  const fps = 1000 / Math.max(1, emaMs);
  if (fps < 32 && pixelRatio > 0.5) {
    fastStreak = 0; slowStreak++;
    if (slowStreak >= 2) {
      pixelRatio = Math.max(0.5, pixelRatio - 0.1);
      applyPixelRatio();
      slowStreak = 0;
    }
  } else if (fps > 55 && pixelRatio < DPR_CAP) {
    slowStreak = 0; fastStreak++;
    if (fastStreak >= 4) {
      pixelRatio = Math.min(DPR_CAP, pixelRatio + 0.05);
      applyPixelRatio();
      fastStreak = 0;
    }
  } else { slowStreak = 0; fastStreak = 0; }
}

function frame(nowMs) {
  requestAnimationFrame(frame);
  const realDtMs = nowMs - lastT;
  const dt = Math.min(0.1, realDtMs / 1000);
  lastT = nowMs;
  adaptResolution(realDtMs);

  // advance animation clock
  const dtMs = dt * 1000 * speed;
  animClock += dtMs;

  // start / update / end events (forward order: sequential events must see
  // the display-count updates of the events before them)
  let removals = null;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.started === undefined) {
      if (animClock >= e.t0) {
        e.started = true;
        eventStart(e);
      } else continue;
    }
    const t = clamp((animClock - e.t0) / e.dur, 0, 1);
    eventUpdate(e, t);
    if (animClock >= e.t0 + e.dur) {
      eventEnd(e);
      e.dead = true;
      if (!removals) removals = [];
      removals.push(e);
    }
  }
  if (removals) {
    for (const e of removals) {
      const idx = events.indexOf(e);
      if (idx >= 0) events.splice(idx, 1);
    }
  }
  if (events.length === 0 && pendingRecords.length > 0) {
    const R = pendingRecords.shift();
    buildRecordEvents(R);
    updateSpeed();
  }

  if (events.length === 0 && pendingRecords.length === 0) {
    // a lesson that waited for the animation continues here, on idle(), not on a timer
    tutOnIdle();
  }

  // end card after the board has settled (never over the tutorial or the demo)
  if (gameOverPending && events.length === 0 && pendingRecords.length === 0) {
    gameOverPending = false;
    if (state.over && !attractOn && !tutorialActive) {
      endCardTimer = setTimeout(showEndCard, 350);
    }
  }

  updateCamera(dt);

  // write seed matrices
  if (renderer) {
    for (let i = 0; i < SEED_N; i++) {
      _e1.set(seedRot[i * 3], seedRot[i * 3 + 1], seedRot[i * 3 + 2]);
      _q1.setFromEuler(_e1);
      _v1.set(seedPos[i * 3], seedPos[i * 3 + 1], seedPos[i * 3 + 2]);
      _s1.setScalar(seedScale[i]);
      _m1.compose(_v1, _q1, _s1);
      seedMesh.setMatrixAt(i, _m1);
    }
    seedMesh.instanceMatrix.needsUpdate = true;

    // glow rings for legal pits
    const showGlow = !state.over && !attractOn && (!vsComputer || state.current === 0);
    for (let p = 0; p < 12; p++) legalBuf[p] = 0;
    if (showGlow) {
      const lo = state.current * 6;
      for (let i = lo; i < lo + 6; i++) if (state.board[i] > 0) legalBuf[i] = 1;
    }
    const pulse = 0.28 + 0.14 * Math.sin(nowMs * 0.004);
    for (let p = 0; p < 12; p++) {
      const on = legalBuf[p] === 1;
      const m = glowRings[p].material;
      m.opacity = lerp(m.opacity, on ? pulse : 0, 0.15);
      glowRings[p].visible = m.opacity > 0.01;
    }

    // dust puffs
    for (const p of puffs) {
      if (p.life > 0) {
        p.life -= dt * 2.2;
        p.sp.material.opacity = Math.max(0, p.life) * 0.7;
        p.sp.scale.setScalar(0.2 + (1 - p.life) * 0.5);
        p.sp.position.y += dt * 0.3;
        if (p.life <= 0) p.sp.visible = false;
      }
    }

    // labels
    const vw = window.innerWidth, vh = window.innerHeight;
    for (let p = 0; p < 12; p++) {
      const row = p < 6 ? 0 : 1;
      pitCenter(p, _v1);
      const lz = _v1.z + (row === 0 ? 0.52 : -0.52);
      worldToScreen(_v1.x, 0.02, lz, _sp);
      const el = labelEls[p];
      placeLabel(el, _sp.x, _sp.y, 14, vw, vh);
      setLabel(el, dispBoard[p]);
    }
    for (let s = 0; s < 2; s++) {
      worldToScreen(STORE_POS[s].x, STORE_POS[s].y + 0.55, STORE_POS[s].z, _sp);
      const el = storeLabelEls[s];
      placeLabel(el, _sp.x, _sp.y, 16, vw, vh);
      setLabel(el, dispStores[s]);
    }

    renderer.render(scene, camera);
  }
}

// ---------------------------------------------------------------- resize
let portraitMode = false;
function resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  portraitMode = camera.aspect < 0.8;
  // keep the whole board (and baskets) on screen:
  // portrait -> rotate the view 90 degrees so the long axis runs vertically
  if (portraitMode) {
    const d = 9.05;
    camBase.set(d * 0.78, d * 0.72, 0.001);
  } else {
    const needHalf = 5.3;
    const vFov = (camera.fov * Math.PI) / 180;
    const distW = needHalf / (Math.tan(vFov / 2) * camera.aspect);
    const distH = 3.2 / Math.tan(vFov / 2);
    const dist = clamp(Math.max(distW, distH), 6.9, 13);
    camBase.set(0, dist * 0.72, dist * 0.75);
  }
  if (scene.fog) {
    const d = camBase.length();
    scene.fog.near = d + 4;
    scene.fog.far = d + 26;
  }
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------- auto-attract on idle title screen
const bootTime = performance.now();
setInterval(() => {
  if (everInteracted || attractOn) return;
  if (!titleScreen.classList.contains('hidden') && performance.now() - bootTime > 30000) {
    attractStart();
  }
}, 2000);

// ---------------------------------------------------------------- public API
window.__game = {
  state,
  legalMoves() {
    everInteracted = true;
    if (state.over) return [];
    return legalMoves(state.board, state.current);
  },
  play(pit) {
    everInteracted = true;
    return play(pit);
  },
  reset(seed, opts) {
    everInteracted = true;
    clearTimeout(attractTimer);
    attractOn = false;
    endTutorial(false); // reset() exits the tutorial
    doReset(seed === undefined ? (Math.random() * 1e9) | 0 : seed | 0, opts || {});
    titleScreen.classList.add('hidden');
    return true;
  },
  pitScreenPos(pit) {
    everInteracted = true;
    return pitScreenPos(pit);
  },
  renderedCounts() {
    everInteracted = true;
    return { board: dispBoard.slice(), stores: [dispStores[0], dispStores[1]] };
  },
  idle() {
    everInteracted = true;
    if (events.length > 0 || pendingRecords.length > 0) return false;
    for (let i = 0; i < 12; i++) if (dispBoard[i] !== state.board[i]) return false;
    return dispStores[0] === state.stores[0] && dispStores[1] === state.stores[1];
  },
  difficulties: DIFFICULTIES.map(d => ({ id: d.id, name: d.name })),
  setDifficulty(id) {
    everInteracted = true;
    return setDifficulty(id);
  },
  aiMove() {
    everInteracted = true;
    if (state.over) return -1;
    return aiMoveFor(difficultyId, state, mulberry32(1));
  },
  attract(on) {
    everInteracted = true;
    if (on) attractStart();
    else attractStop();
    return !!attractOn;
  },
};

// ---------------------------------------------------------------- boot
buildDifficultyPicker();
updateButtons();
updateHUD();
resetSeedsToStart();
resize();
// a shared challenge in the URL starts that exact game
try {
  const qs = new URLSearchParams(window.location.search);
  const chStr = qs.get('challenge');
  if (chStr) startChallenge(chStr);
} catch (e) { /* ignore */ }
if (SOFTWARE_GL && renderer) renderer.shadowMap.needsUpdate = true; // draw static shadow map once
requestAnimationFrame(frame);