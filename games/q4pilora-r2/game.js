// Gebeta (ገበጣ) — the Ethiopian sowing game.
// A carved wooden board on a low table, warm late-afternoon light,
// rough pebble-seed counters, woven baskets for captures.

import * as THREE from './vendor/three.module.min.js';
import { initialState, cloneState, legalMoves, applyMove } from './rules.js';
import { DIFFICULTIES, chooseMove, bestMove } from './ai.js';

// ---------------------------------------------------------------- utilities

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

const prefersReduced =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- DOM refs

const canvas = document.getElementById('scene');
const stage = document.getElementById('stage');
const captionEl = document.getElementById('caption');
const blurbEl = document.getElementById('blurb');
const statusEl = document.getElementById('status');
const score0El = document.getElementById('score0');
const score1El = document.getElementById('score1');
const pname1El = document.getElementById('pname1');
const diffsEl = document.getElementById('diffs');
const muteBtn = document.getElementById('btn-mute');
const speakBtn = document.getElementById('btn-speak');
const newBtn = document.getElementById('btn-new');
const overlay = document.getElementById('title-overlay');
const playBtn = document.getElementById('btn-play');
const endcard = document.getElementById('endcard');
const endcardText = document.getElementById('endcard-text');
const againBtn = document.getElementById('btn-again');

// ---------------------------------------------------------------- game state

const state = initialState(); // the single live object handed to tests
const disp = { board: state.board.slice(), stores: [0, 0] }; // what is drawn right now

let gameSeed = 12345;
let rng = mulberry32(gameSeed); // seeded: AI noise, commentary, jitter
let vsComputer = true;
let difficultyId = 'neighbour';
let attractOn = false;
let interacted = false; // any user input or __game call
let titleVisible = true;
let idleTimer = 0;
let autoAttractFired = false;

let animQueue = [];
let activeScript = null;
let pendingComputer = false;
let nextComputerAt = 0;
let endCardShown = false;

// ---------------------------------------------------------------- commentary

const LINES = {
  move: [
    'You sow {n} seeds from pit {pit}.',
    'A steady hand: {n} seeds leave pit {pit}.',
    'You take pit {pit} and sow {n} seeds anticlockwise.',
    '{name} sows {n} seeds from pit {pit}.',
    '{name} counts {n} seeds out of pit {pit}.',
    'Pit {pit} empties as {name} sows {n} seeds.',
  ],
  relay: [
    'Relay! {n} more seeds join the sowing.',
    'The last seed landed full — {name} relays {n} more.',
    'One after another: {name} relays {n} extra seeds.',
    'A second turn of the hand: {n} seeds relayed.',
  ],
  capture: [
    'Capture! {name} gathers {n} seeds into the store.',
    'A clever close — {n} seeds captured.',
    '{name} captures {n} seeds for the store.',
    'The store grows: {n} seeds captured.',
  ],
  gameover: [
    'The board is swept. {name} wins {a} to {b}.',
    'Game over — {name} takes it {a} to {b}.',
    'The seeds are counted: {name} wins {a} to {b}.',
    'Well played. {name} wins {a} to {b}.',
  ],
  draw: [
    'A perfect balance — {a} all. Draw.',
    'The counts are level: {a} all. A draw.',
    'Seeds even, honours even. {a} all — draw.',
  ],
};

function fillLine(kind, vars) {
  const pool = LINES[kind];
  let line = pool[Math.floor(rng() * pool.length)];
  line = line.replace(/\{n\}/g, vars.n ?? '');
  line = line.replace(/\{pit\}/g, vars.pit ?? '');
  line = line.replace(/\{name\}/g, vars.name ?? '');
  line = line.replace(/\{a\}/g, vars.a ?? '');
  line = line.replace(/\{b\}/g, vars.b ?? '');
  if (line.length > 80) line = line.slice(0, 77) + '...';
  return line;
}

function playerName(p) {
  if (p === 0) return attractOn ? 'Player one' : 'You';
  const d = DIFFICULTIES.find((x) => x.id === difficultyId);
  return d ? d.name : 'Neighbour';
}

let captionTimer = 0;
let speakOn = localStorage.getItem('gebeta.speak') === '1';

function comment(kind, text) {
  captionEl.textContent = text;
  captionEl.classList.add('show');
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => captionEl.classList.remove('show'), 3400);
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
  if (speakOn && 'speechSynthesis' in window) {
    try {
      const voices = window.speechSynthesis.getVoices();
      if (voices && voices.length > 0) {
        const u = new SpeechSynthesisUtterance(text);
        const v = voices.find((x) => /^en/i.test(x.lang || ''));
        if (v) u.voice = v;
        window.speechSynthesis.speak(u);
      }
    } catch (e) {
      /* no voice available: stay silent */
    }
  }
}

// ---------------------------------------------------------------- audio

let actx = null;
let muted = localStorage.getItem('gebeta.mute') === '1';

function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) actx = new AC();
  }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}

function noiseBurst(dur, freq, q, gain) {
  const a = actx;
  if (!a || muted) return;
  const t0 = a.currentTime;
  const len = Math.max(16, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq * (0.92 + Math.random() * 0.16);
  f.Q.value = q;
  const g = a.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f);
  f.connect(g);
  g.connect(a.destination);
  src.start(t0);
}

function tone(freq, dur, gain, type, delay) {
  const a = actx;
  if (!a || muted) return;
  const t0 = a.currentTime + (delay || 0);
  const o = a.createOscillator();
  o.type = type || 'sine';
  o.frequency.value = freq;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

const sfx = {
  seedTick() {
    noiseBurst(0.05, 1500 + Math.random() * 900, 6, 0.22);
    tone(480 + Math.random() * 200, 0.045, 0.05, 'triangle');
  },
  lift() {
    noiseBurst(0.16, 650, 2, 0.1);
    tone(290, 0.15, 0.05, 'sine');
  },
  capture() {
    noiseBurst(0.22, 850, 3, 0.18);
    tone(392, 0.2, 0.12, 'sine');
    tone(587, 0.24, 0.1, 'sine', 0.08);
  },
  win() {
    tone(523, 0.16, 0.13, 'sine');
    tone(659, 0.16, 0.13, 'sine', 0.14);
    tone(784, 0.32, 0.15, 'sine', 0.28);
  },
  loss() {
    tone(392, 0.22, 0.11, 'sine');
    tone(311, 0.36, 0.11, 'sine', 0.18);
  },
  click() {
    noiseBurst(0.03, 2400, 8, 0.1);
  },
};

// ---------------------------------------------------------------- three.js setup

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a1c10);
scene.fog = new THREE.Fog(0x2a1c10, 20, 38);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);

const hemi = new THREE.HemisphereLight(0xffe2b8, 0x402c18, 0.75);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd9a0, 2.4);
sun.position.set(6, 9, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -8;
sun.shadow.camera.right = 8;
sun.shadow.camera.top = 8;
sun.shadow.camera.bottom = -8;
sun.shadow.camera.near = 2;
sun.shadow.camera.far = 30;
sun.shadow.bias = -0.0004;
sun.shadow.radius = 4;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xb8c4e0, 0.35);
fill.position.set(-5, 4, -6);
scene.add(fill);

// ---------------------------------------------------------------- textures

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function woodTexture(w, h, base, dark, light, grain) {
  const c = makeCanvas(w, h);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, w, h);
  const r = mulberry32(77);
  for (let i = 0; i < grain; i++) {
    const y0 = r() * h;
    const amp = 2 + r() * 6;
    const freq = 0.004 + r() * 0.01;
    x.strokeStyle = r() > 0.5 ? dark : light;
    x.globalAlpha = 0.05 + r() * 0.12;
    x.lineWidth = 0.6 + r() * 2.2;
    x.beginPath();
    for (let px = 0; px <= w; px += 4) {
      const y = y0 + Math.sin(px * freq + r() * 0.02) * amp + Math.sin(px * 0.05) * 1.2;
      if (px === 0) x.moveTo(px, y);
      else x.lineTo(px, y);
    }
    x.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const kx = r() * w,
      ky = r() * h,
      kr = 3 + r() * 9;
    const g = x.createRadialGradient(kx, ky, 1, kx, ky, kr);
    g.addColorStop(0, dark);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.globalAlpha = 0.25;
    x.fillStyle = g;
    x.beginPath();
    x.arc(kx, ky, kr, 0, 7);
    x.fill();
  }
  x.globalAlpha = 0.08;
  for (let i = 0; i < 60; i++) {
    const sx = r() * w,
      sy = r() * h,
      a = r() * Math.PI;
    x.strokeStyle = r() > 0.5 ? light : dark;
    x.lineWidth = 1 + r() * 2;
    x.beginPath();
    x.moveTo(sx, sy);
    x.lineTo(sx + Math.cos(a) * (6 + r() * 18), sy + Math.sin(a) * (6 + r() * 18));
    x.stroke();
  }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function tibebTexture() {
  const c = makeCanvas(512, 64);
  const x = c.getContext('2d');
  x.fillStyle = '#efe6d2';
  x.fillRect(0, 0, 512, 64);
  x.fillStyle = '#c98f3c';
  x.fillRect(0, 2, 512, 3);
  x.fillRect(0, 59, 512, 3);
  for (let i = 0; i < 16; i++) {
    const cx = 16 + i * 32;
    x.fillStyle = '#b5543a';
    x.beginPath();
    x.moveTo(cx, 14);
    x.lineTo(cx + 12, 32);
    x.lineTo(cx, 50);
    x.lineTo(cx - 12, 32);
    x.closePath();
    x.fill();
    x.fillStyle = '#efe6d2';
    x.beginPath();
    x.moveTo(cx, 23);
    x.lineTo(cx + 6, 32);
    x.lineTo(cx, 41);
    x.lineTo(cx - 6, 32);
    x.closePath();
    x.fill();
    x.fillStyle = '#39506b';
    x.beginPath();
    x.moveTo(cx, 28);
    x.lineTo(cx + 3, 32);
    x.lineTo(cx, 36);
    x.lineTo(cx - 3, 32);
    x.closePath();
    x.fill();
    if (i < 15) {
      const px = cx + 16;
      x.fillStyle = '#39506b';
      x.fillRect(px - 4, 30, 8, 4);
      x.fillRect(px - 2, 26, 4, 12);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

function weaveTexture() {
  const c = makeCanvas(256, 256);
  const x = c.getContext('2d');
  x.fillStyle = '#8a6a3c';
  x.fillRect(0, 0, 256, 256);
  const r = mulberry32(9);
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 16; col++) {
      const px = col * 16,
        py = row * 16;
      const over = (row + col) % 2 === 0;
      x.fillStyle = over ? '#a5804a' : '#77582f';
      x.fillRect(px + 1, py + 1, 14, 14);
      x.fillStyle = over ? '#b8925a' : '#8a6a3c';
      if (over) x.fillRect(px + 1, py + 1, 14, 5);
      else x.fillRect(px + 1, py + 9, 14, 5);
      x.globalAlpha = 0.25;
      x.fillStyle = r() > 0.5 ? '#5f4522' : '#c9a468';
      x.fillRect(px + 2 + r() * 8, py + 2, 2, 12);
      x.globalAlpha = 1;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function groundTexture() {
  const c = makeCanvas(512, 512);
  const x = c.getContext('2d');
  x.fillStyle = '#6b4a2c';
  x.fillRect(0, 0, 512, 512);
  const r = mulberry32(31);
  for (let i = 0; i < 2600; i++) {
    const px = r() * 512,
      py = r() * 512;
    x.fillStyle = r() > 0.5 ? '#7d5a36' : '#59391f';
    x.globalAlpha = 0.25 + r() * 0.3;
    x.beginPath();
    x.arc(px, py, 1 + r() * 3, 0, 7);
    x.fill();
  }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  return t;
}

// ---------------------------------------------------------------- board layout

// Pit world positions. Near row (player 0): pits 0-5 left-to-right at z=+0.62.
// Sowing is anticlockwise: 5 -> 6 wraps to the FAR row's right end, and the
// far row runs right-to-left (pit 6 at x=+2.75 ... pit 11 at x=-2.75).
const PIT_R = 0.46;
const PIT_DEPTH = 0.3;
const pitPos = [];
for (let i = 0; i < 12; i++) {
  let x, z;
  if (i < 6) {
    x = -2.75 + i * 1.1;
    z = 0.62;
  } else {
    x = 2.75 - (i - 6) * 1.1;
    z = -0.62;
  }
  pitPos.push(new THREE.Vector3(x, 0, z));
}

const BOARD_W = 7.4;
const BOARD_D = 3.3;
const BOARD_THICK = 0.42;

const boardGroup = new THREE.Group();
scene.add(boardGroup);

function buildBoardTop() {
  const segX = 160,
    segZ = 76;
  const geo = new THREE.PlaneGeometry(BOARD_W, BOARD_D, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const wood = new THREE.Color(0x9a6b3f);
  const inner = new THREE.Color(0x4a2f1a);
  const edge = new THREE.Color(0x6e4a28);
  const r = mulberry32(5);
  const noise = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) noise[i] = r();

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i),
      pz = pos.getZ(i);
    let y = 0;
    let inBowl = 0;
    for (let p = 0; p < 12; p++) {
      const dx = px - pitPos[p].x,
        dz = pz - pitPos[p].z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < PIT_R) {
        const t = d / PIT_R;
        const bowl = -PIT_DEPTH * (Math.cos(t * Math.PI) * 0.5 + 0.5);
        const lip =
          d > PIT_R * 0.86
            ? 0.03 * Math.sin(((d - PIT_R * 0.86) / (PIT_R * 0.14)) * Math.PI)
            : 0;
        y = Math.min(y, bowl + lip);
        inBowl = Math.max(inBowl, 1 - t);
      }
    }
    const edgeDist = Math.min(BOARD_W / 2 - Math.abs(px), BOARD_D / 2 - Math.abs(pz));
    const wear = edgeDist < 0.25 ? (0.25 - edgeDist) * 0.22 : 0;
    y += (noise[i] - 0.5) * 0.016 - wear * 0.4;
    pos.setY(i, y);

    const col = wood.clone();
    if (inBowl > 0) col.lerp(inner, clamp(inBowl * 1.4, 0, 0.92));
    if (edgeDist < 0.3) col.lerp(edge, (0.3 - edgeDist) * 2.2);
    const v = 0.92 + noise[i] * 0.16;
    colors[i * 3] = col.r * v;
    colors[i * 3 + 1] = col.g * v;
    colors[i * 3 + 2] = col.b * v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const tex = woodTexture(1024, 512, '#9a6b3f', '#5f3d1e', '#c08a52', 220);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

const boardTop = buildBoardTop();
boardGroup.add(boardTop);

const bodyMat = new THREE.MeshStandardMaterial({
  map: woodTexture(512, 256, '#7a5230', '#4a2f18', '#96683c', 120),
  roughness: 0.9,
});
const body = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W, BOARD_THICK, BOARD_D), bodyMat);
body.position.y = -PIT_DEPTH - 0.02 - BOARD_THICK / 2;
body.castShadow = true;
body.receiveShadow = true;
boardGroup.add(body);

// one thin tibeb band along the near rim
const tibebMesh = new THREE.Mesh(
  new THREE.BoxGeometry(BOARD_W, 0.045, 0.3),
  new THREE.MeshStandardMaterial({ map: tibebTexture(), roughness: 0.85 })
);
tibebMesh.position.set(0, 0.023, BOARD_D / 2 - 0.18);
tibebMesh.receiveShadow = true;
boardGroup.add(tibebMesh);

// ---------------------------------------------------------------- stores (baskets)

const storePos = [new THREE.Vector3(4.15, 0, 0.62), new THREE.Vector3(-4.15, 0, -0.62)];
const basketMat = new THREE.MeshStandardMaterial({
  map: weaveTexture(),
  roughness: 0.95,
  side: THREE.DoubleSide,
});

function buildBasket() {
  const pts = [
    new THREE.Vector2(0.02, 0),
    new THREE.Vector2(0.3, 0.02),
    new THREE.Vector2(0.42, 0.18),
    new THREE.Vector2(0.5, 0.42),
    new THREE.Vector2(0.52, 0.62),
    new THREE.Vector2(0.46, 0.66),
    new THREE.Vector2(0.42, 0.6),
    new THREE.Vector2(0.4, 0.4),
  ];
  const g = new THREE.LatheGeometry(pts, 24);
  const m = new THREE.Mesh(g, basketMat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const baskets = [];
for (let s = 0; s < 2; s++) {
  const g = new THREE.Group();
  g.add(buildBasket());
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 20),
    new THREE.MeshStandardMaterial({ color: 0x3a2812, roughness: 1 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.06;
  g.add(floor);
  g.position.copy(storePos[s]);
  boardGroup.add(g);
  baskets.push(g);
}

// ---------------------------------------------------------------- labels

function makeLabelSprite(scale) {
  const c = makeCanvas(128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scale, scale, 1);
  sp.userData.canvas = c;
  sp.userData.tex = t;
  sp.userData.shown = '';
  return sp;
}

function drawLabel(sp, text, accent) {
  if (sp.userData.shown === text) return;
  sp.userData.shown = text;
  const c = sp.userData.canvas;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 128);
  x.font = '700 72px system-ui, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineWidth = 10;
  x.strokeStyle = 'rgba(20,12,6,0.9)';
  x.strokeText(text, 64, 68);
  x.fillStyle = accent ? '#ffd98a' : '#f5ead2';
  x.fillText(text, 64, 68);
  sp.userData.tex.needsUpdate = true;
}

const pitLabels = [];
for (let i = 0; i < 12; i++) {
  const sp = makeLabelSprite(0.52);
  sp.position.set(pitPos[i].x, 0.66, pitPos[i].z);
  boardGroup.add(sp);
  pitLabels.push(sp);
}
const storeLabels = [];
for (let s = 0; s < 2; s++) {
  const sp = makeLabelSprite(0.6);
  sp.position.set(storePos[s].x, 1.2, storePos[s].z);
  boardGroup.add(sp);
  storeLabels.push(sp);
}

const dirtyPits = new Uint8Array(12).fill(1);
const dirtyStores = [true, true];

function refreshLabels() {
  for (let i = 0; i < 12; i++) {
    if (dirtyPits[i]) {
      drawLabel(pitLabels[i], String(disp.board[i]), false);
      dirtyPits[i] = 0;
    }
  }
  for (let s = 0; s < 2; s++) {
    if (dirtyStores[s]) {
      drawLabel(storeLabels[s], String(disp.stores[s]), true);
      dirtyStores[s] = false;
    }
  }
}

// ---------------------------------------------------------------- seeds

const SEED_GEO = (() => {
  const g = new THREE.IcosahedronGeometry(0.085, 1);
  const pos = g.attributes.position;
  const r = mulberry32(42);
  const seen = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = pos.getX(i).toFixed(3) + ',' + pos.getY(i).toFixed(3) + ',' + pos.getZ(i).toFixed(3);
    let j = seen.get(key);
    if (!j) {
      j = [(r() - 0.5) * 0.5, (r() - 0.5) * 0.5, (r() - 0.5) * 0.5];
      seen.set(key, j);
    }
    pos.setXYZ(
      i,
      pos.getX(i) * (1 + j[0]) * 1.15,
      pos.getY(i) * (1 + j[1]) * 0.72,
      pos.getZ(i) * (1 + j[2])
    );
  }
  g.computeVertexNormals();
  return g;
})();

const MAX_SEEDS = 80;
const seedMat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 });
const seedMesh = new THREE.InstancedMesh(SEED_GEO, seedMat, MAX_SEEDS);
seedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
seedMesh.castShadow = true;
seedMesh.receiveShadow = true;
seedMesh.count = 0;
boardGroup.add(seedMesh);

const seedTraits = [];
{
  const r = mulberry32(7);
  const tones = [
    [0.62, 0.48, 0.3],
    [0.5, 0.4, 0.26],
    [0.72, 0.6, 0.38],
    [0.44, 0.36, 0.24],
    [0.66, 0.52, 0.24],
    [0.55, 0.5, 0.4],
    [0.78, 0.66, 0.42],
    [0.4, 0.32, 0.22],
  ];
  for (let i = 0; i < MAX_SEEDS; i++) {
    const t = tones[Math.floor(r() * tones.length)];
    seedTraits.push({
      rot: new THREE.Euler(r() * Math.PI, r() * Math.PI, r() * Math.PI),
      scale: 0.82 + r() * 0.4,
      color: new THREE.Color(
        t[0] * (0.9 + r() * 0.2),
        t[1] * (0.9 + r() * 0.2),
        t[2] * (0.9 + r() * 0.2)
      ),
    });
  }
}

// stable ownership: which seed instances rest in which pit / basket
const pitSeeds = Array.from({ length: 12 }, () => []);
const storeSeeds = [[], []];
let seedCount = 0;

const _slotV = new THREE.Vector3();
function pitSlot(pit, idx, out) {
  let ring, inRing, cap;
  if (idx < 1) {
    ring = 0;
    inRing = 0;
    cap = 1;
  } else if (idx < 7) {
    ring = 1;
    inRing = idx - 1;
    cap = 6;
  } else if (idx < 19) {
    ring = 2;
    inRing = idx - 7;
    cap = 12;
  } else {
    ring = 3;
    inRing = (idx - 19) % 12;
    cap = 12;
  }
  const rad = ring === 0 ? 0 : ring === 1 ? 0.15 : ring === 2 ? 0.27 : 0.36;
  const a = (inRing / cap) * Math.PI * 2 + ring * 0.7;
  const extra = idx >= 31 ? ((idx - 31) % 4) * 0.06 : 0;
  const p = pitPos[pit];
  out.set(
    p.x + Math.cos(a) * (rad + extra),
    -PIT_DEPTH + 0.075 + ring * 0.02 + extra,
    p.z + Math.sin(a) * (rad + extra)
  );
  return out;
}

function storeSlot(store, idx, out) {
  let ring, inRing, cap;
  if (idx < 6) {
    ring = 0;
    inRing = idx;
    cap = 6;
  } else if (idx < 18) {
    ring = 1;
    inRing = idx - 6;
    cap = 12;
  } else if (idx < 30) {
    ring = 2;
    inRing = idx - 18;
    cap = 12;
  } else {
    ring = 3;
    inRing = (idx - 30) % 12;
    cap = 12;
  }
  const rad = ring === 0 ? 0.1 : ring === 1 ? 0.24 : ring === 2 ? 0.28 : 0.18;
  const a = (inRing / cap) * Math.PI * 2 + ring * 1.1;
  const p = storePos[store];
  out.set(p.x + Math.cos(a) * rad, 0.11 + ring * 0.09, p.z + Math.sin(a) * rad);
  return out;
}

// ---------------------------------------------------------------- glow / ghost / puffs

const glowGeo = new THREE.RingGeometry(PIT_R * 0.98, PIT_R * 1.3, 32);
const glows = [];
for (let i = 0; i < 12; i++) {
  const m = new THREE.Mesh(
    glowGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffc46a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(pitPos[i].x, 0.02, pitPos[i].z);
  boardGroup.add(m);
  glows.push(m);
}

const GHOST_MAX = 40;
const ghostMesh = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.07, 8, 6),
  new THREE.MeshBasicMaterial({ color: 0xfff2cf, transparent: true, opacity: 0.4, depthWrite: false }),
  GHOST_MAX
);
ghostMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
ghostMesh.count = 0;
boardGroup.add(ghostMesh);

const PUFF_MAX = 30;
const puffMesh = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.05, 6, 5),
  new THREE.MeshBasicMaterial({ color: 0xd8c29a, transparent: true, opacity: 0.5, depthWrite: false }),
  PUFF_MAX
);
puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
puffMesh.count = 0;
boardGroup.add(puffMesh);
const puffs = [];

function spawnPuff(x, y, z, n) {
  for (let i = 0; i < n && puffs.length < PUFF_MAX; i++) {
    puffs.push({
      x: x + (Math.random() - 0.5) * 0.3,
      y: y + Math.random() * 0.1,
      z: z + (Math.random() - 0.5) * 0.3,
      vy: 0.4 + Math.random() * 0.5,
      t: 0,
    });
  }
}

// ---------------------------------------------------------------- setting

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(24, 40),
  new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -2.35;
ground.receiveShadow = true;
scene.add(ground);

const tableMat = new THREE.MeshStandardMaterial({
  map: woodTexture(512, 512, '#6e4a2a', '#452c14', '#8a6238', 140),
  roughness: 0.88,
});
const TABLE_Y = -PIT_DEPTH - 0.02 - BOARD_THICK; // top surface just under the board body
const tableTop = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.28, 5.2), tableMat);
tableTop.position.set(0, TABLE_Y - 0.14, 0);
tableTop.castShadow = true;
tableTop.receiveShadow = true;
scene.add(tableTop);
const legGeo = new THREE.CylinderGeometry(0.16, 0.2, 2.0, 10);
for (const [lx, lz] of [
  [-4.6, -2.0],
  [4.6, -2.0],
  [-4.6, 2.0],
  [4.6, 2.0],
]) {
  const leg = new THREE.Mesh(legGeo, tableMat);
  leg.position.set(lx, TABLE_Y - 0.28 - 1.0, lz);
  leg.castShadow = true;
  scene.add(leg);
}

const clayMat = new THREE.MeshStandardMaterial({ color: 0x5c3a24, roughness: 0.75 });
{
  const jg = new THREE.Group();
  const bodyPts = [
    new THREE.Vector2(0.02, 0),
    new THREE.Vector2(0.26, 0.03),
    new THREE.Vector2(0.34, 0.2),
    new THREE.Vector2(0.3, 0.42),
    new THREE.Vector2(0.16, 0.56),
    new THREE.Vector2(0.09, 0.66),
    new THREE.Vector2(0.075, 0.8),
    new THREE.Vector2(0.1, 0.86),
  ];
  const jb = new THREE.Mesh(new THREE.LatheGeometry(bodyPts, 20), clayMat);
  jb.castShadow = true;
  jg.add(jb);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.035, 0.22, 8), clayMat);
  spout.position.set(0.3, 0.34, 0);
  spout.rotation.z = -0.9;
  jg.add(spout);
  jg.position.set(-4.3, TABLE_Y, -1.9);
  scene.add(jg);
}
{
  const cupMat = new THREE.MeshStandardMaterial({ color: 0xe8dcc4, roughness: 0.6 });
  for (const [cx, cz] of [
    [4.35, -1.85],
    [4.7, -1.5],
  ]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.09, 0.14, 14), cupMat);
    cup.position.set(cx, TABLE_Y + 0.07, cz);
    cup.castShadow = true;
    scene.add(cup);
  }
}
{
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x5a7a34,
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const bladeGeo = new THREE.PlaneGeometry(0.03, 0.34);
  const r = mulberry32(17);
  const inst = new THREE.InstancedMesh(bladeGeo, grassMat, 60);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pv = new THREE.Vector3();
  const sv = new THREE.Vector3();
  for (let i = 0; i < 60; i++) {
    const a = r() * Math.PI * 2;
    const rad = 5.6 + r() * 2.4;
    e.set((r() - 0.5) * 0.6, r() * Math.PI, (r() - 0.5) * 0.9);
    q.setFromEuler(e);
    pv.set(Math.cos(a) * rad, -2.2, Math.sin(a) * rad);
    sv.set(1, 0.7 + r() * 0.8, 1);
    m.compose(pv, q, sv);
    inst.setMatrixAt(i, m);
  }
  scene.add(inst);
}

// ---------------------------------------------------------------- animation engine

const SEED_MS = prefersReduced ? 55 : 110;

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpE = new THREE.Euler();

// Script: list of events with absolute times on the script clock (ms).
// Event kinds: begin, sow, relay, capture, sweep.
// A script also tracks: hand (lifted seeds), flights (in-air seeds).

function buildScript(pit) {
  // Simulate on a clone with a recording sink: events match the engine exactly.
  const c = cloneState(state);
  const evts = [];
  let t = 0;
  const sink = {
    begin(p, n) {
      evts.push({ kind: 'begin', pit: p, n, t, dur: prefersReduced ? 120 : 240 });
      t += evts[evts.length - 1].dur;
    },
    sow(p) {
      evts.push({ kind: 'sow', pit: p, t, dur: SEED_MS });
      t += SEED_MS;
    },
    relay(p, n) {
      evts.push({ kind: 'relay', pit: p, n, t, dur: prefersReduced ? 100 : 220 });
      t += evts[evts.length - 1].dur;
    },
    capture(store, fromPit, n) {
      evts.push({
        kind: 'capture',
        store,
        pit: fromPit,
        n,
        t,
        pause: 150,
        dur: prefersReduced ? 200 : 400,
      });
      t += 150 + evts[evts.length - 1].dur;
    },
    sweep(store) {
      evts.push({ kind: 'sweep', store, t, dur: prefersReduced ? 400 : 900 });
      t += evts[evts.length - 1].dur;
    },
  };
  const info = applyMove(c, pit, sink);
  if (!info) return null;
  return { evts, dur: t, info, t0: 0, cursor: 0, hand: [], flights: [], pendingPit: new Array(12).fill(0), pendingStore: [0, 0], captureStore: -1 };
}

function handPos(sc, out) {
  // hover above the last lifted pit
  const home = sc.handHome ?? 0;
  out.set(pitPos[home].x, 0.95, pitPos[home].z);
  return out;
}

function setSeedMatrix(id, px, py, pz, tilt) {
  const tr = seedTraits[id % seedTraits.length];
  tmpE.copy(tr.rot);
  if (tilt) tmpE.x += 0.5;
  tmpQ.setFromEuler(tmpE);
  tmpV.set(px, py, pz);
  tmpS.setScalar(tr.scale);
  tmpM.compose(tmpV, tmpQ, tmpS);
  seedMesh.setMatrixAt(id, tmpM);
}

function ensureSeedColor(id) {
  if (!seedMesh.instanceColor) {
    seedMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEEDS * 3), 3);
  }
  const tr = seedTraits[id % seedTraits.length];
  seedMesh.instanceColor.setXYZ(id, tr.color.r, tr.color.g, seedTraits[(id + 3) % seedTraits.length].color.b);
}

function addSeed() {
  const id = seedCount++;
  ensureSeedColor(id);
  return id;
}

function fireEvent(sc, ev) {
  if (ev.kind === 'begin') {
    const ids = pitSeeds[ev.pit];
    const n = Math.min(ev.n, ids.length);
    for (let i = 0; i < n; i++) sc.hand.push({ id: ids[i] });
    ids.length = 0;
    disp.board[ev.pit] -= n;
    dirtyPits[ev.pit] = 1;
    sc.handHome = ev.pit;
    sfx.lift();
  } else if (ev.kind === 'sow') {
    const item = sc.hand.shift();
    disp.board[ev.pit] += 1;
    dirtyPits[ev.pit] = 1;
    if (item) {
      const slot = pitSeeds[ev.pit].length + sc.pendingPit[ev.pit];
      pitSlot(ev.pit, slot, _slotV);
      handPos(sc, tmpV);
      sc.flights.push({
        id: item.id,
        kind: 'pit',
        target: ev.pit,
        t0: ev.t,
        dur: ev.dur,
        fx: tmpV.x,
        fy: tmpV.y,
        fz: tmpV.z,
        tx: _slotV.x,
        ty: _slotV.y,
        tz: _slotV.z,
        landed: false,
      });
      sc.pendingPit[ev.pit]++;
    }
    sfx.seedTick();
  } else if (ev.kind === 'relay') {
    const ids = pitSeeds[ev.pit];
    for (const id of ids) sc.hand.push({ id });
    ids.length = 0;
    disp.board[ev.pit] = 0;
    dirtyPits[ev.pit] = 1;
    sc.handHome = ev.pit;
    sfx.lift();
  } else if (ev.kind === 'capture') {
    const ids = pitSeeds[ev.pit];
    const n = Math.min(ev.n, ids.length);
    const taken = ids.splice(0, n);
    disp.board[ev.pit] -= n;
    dirtyPits[ev.pit] = 1;
    sc.captureStore = ev.store;
    sfx.capture();
    if (n >= 6) camShake = 1;
    // flights start after the ~150 ms pause
    for (let i = 0; i < n; i++) {
      const slot = storeSeeds[ev.store].length + sc.pendingStore[ev.store];
      storeSlot(ev.store, slot, _slotV);
      sc.flights.push({
        id: taken[i],
        kind: 'store',
        target: ev.store,
        t0: ev.t + ev.pause,
        dur: ev.dur,
        fx: pitPos[ev.pit].x,
        fy: 0.2,
        fz: pitPos[ev.pit].z,
        tx: _slotV.x,
        ty: _slotV.y,
        tz: _slotV.z,
        landed: false,
      });
      sc.pendingStore[ev.store]++;
    }
  } else if (ev.kind === 'sweep') {
    // every remaining seed flies to the winner's store, staggered
    let k = 0;
    for (let p = 0; p < 12; p++) {
      const ids = pitSeeds[p];
      if (ids.length === 0) continue;
      disp.board[p] = 0;
      dirtyPits[p] = 1;
      for (const id of ids) {
        const slot = storeSeeds[ev.store].length + sc.pendingStore[ev.store];
        storeSlot(ev.store, slot, _slotV);
        sc.flights.push({
          id,
          kind: 'store',
          target: ev.store,
          t0: ev.t + k * 55,
          dur: prefersReduced ? 150 : 320,
          fx: pitPos[p].x,
          fy: 0.1,
          fz: pitPos[p].z,
          tx: _slotV.x,
          ty: _slotV.y,
          tz: _slotV.z,
          landed: false,
        });
        sc.pendingStore[ev.store]++;
        k++;
      }
      ids.length = 0;
    }
  }
  refreshLabels();
}

function updateFlights(sc, elapsed) {
  let any = false;
  let write = 0;
  for (let i = 0; i < sc.flights.length; i++) {
    const f = sc.flights[i];
    const t = clamp((elapsed - f.t0) / f.dur, 0, 1);
    if (t >= 1 && !f.landed) {
      f.landed = true;
      if (f.kind === 'pit') {
        pitSeeds[f.target].push(f.id);
        sc.pendingPit[f.target]--;
        pitSlot(f.target, pitSeeds[f.target].length - 1, _slotV);
        setSeedMatrix(f.id, _slotV.x, _slotV.y, _slotV.z, false);
      } else {
        storeSeeds[f.target].push(f.id);
        sc.pendingStore[f.target]--;
        storeSlot(f.target, storeSeeds[f.target].length - 1, _slotV);
        setSeedMatrix(f.id, _slotV.x, _slotV.y, _slotV.z, false);
        disp.stores[f.target] += 1;
        dirtyStores[f.target] = 1;
        refreshLabels();
        if (f.kind === 'store' && sc.captureStore >= 0) {
          spawnPuff(_slotV.x, _slotV.y + 0.1, _slotV.z, 2);
        }
      }
      seedMesh.instanceMatrix.needsUpdate = true;
      continue;
    }
    if (!f.landed) {
      any = true;
      const x = lerp(f.fx, f.tx, t);
      const z = lerp(f.fz, f.tz, t);
      const arc = Math.sin(t * Math.PI) * 0.45;
      let y = lerp(f.fy, f.ty, easeOut(Math.min(1, t * 1.12)));
      if (t > 0.72) {
        const bt = (t - 0.72) / 0.28;
        y += Math.abs(Math.sin(bt * Math.PI * 2)) * 0.045 * (1 - bt);
      }
      setSeedMatrix(f.id, x, y + arc * 0.35, z, true);
      seedMesh.instanceMatrix.needsUpdate = true;
    }
    sc.flights[write++] = f;
  }
  sc.flights.length = write;
  return any;
}

function updateHand(sc, now) {
  if (sc.hand.length === 0) return;
  handPos(sc, tmpV);
  for (let i = 0; i < sc.hand.length; i++) {
    const a = now * 0.002 + i * 0.9;
    const px = tmpV.x + Math.cos(a) * 0.16;
    const pz = tmpV.z + Math.sin(a) * 0.16;
    const py = tmpV.y + Math.sin(now * 0.004 + i * 1.3) * 0.04 + i * 0.02;
    setSeedMatrix(sc.hand[i].id, px, py, pz, true);
  }
  seedMesh.instanceMatrix.needsUpdate = true;
}

function scriptSpeed(now) {
  const pending = animQueue.length + (activeScript ? 1 : 0);
  let speed = pending <= 1 ? 1 : clamp(1 + (pending - 1) * 2.5, 1, 80);
  // hard guarantee: drain any backlog well inside 10 s
  if (lastMoveAt > 0 && now - lastMoveAt > 5000 && pending > 0) speed = Math.max(speed, 40);
  return speed;
}

let lastMoveAt = 0;

function updateAnimations(now, dt) {
  if (!activeScript && animQueue.length > 0) {
    activeScript = animQueue.shift();
    activeScript.t0 = now;
  }
  if (activeScript) {
    const sc = activeScript;
    const speed = scriptSpeed(now);
    const elapsed = (now - sc.t0) * speed;
    while (sc.cursor < sc.evts.length && sc.evts[sc.cursor].t <= elapsed) {
      fireEvent(sc, sc.evts[sc.cursor]);
      sc.cursor++;
    }
    const anyFlying = updateFlights(sc, elapsed);
    updateHand(sc, now);
    if (sc.cursor >= sc.evts.length && !anyFlying && sc.hand.length === 0 && sc.flights.length === 0) {
      activeScript = null;
      refreshLabels();
      if (state.over && !endCardShown) showEndCard();
    }
  }
  tryComputerMove(now);

  if (!interacted && !autoAttractFired && titleVisible) {
    idleTimer += dt;
    if (idleTimer > 30000) {
      autoAttractFired = true;
      startAttract();
    }
  }
}

function showEndCard() {
  endCardShown = true;
  let txt;
  if (state.winner === null) txt = 'Draw — ' + state.stores[0] + ' all';
  else if (state.winner === 0 && !attractOn) txt = 'You win ' + state.stores[0] + '–' + state.stores[1] + '!';
  else if (state.winner === 0) txt = 'Player one wins ' + state.stores[0] + '–' + state.stores[1];
  else txt = playerName(1) + ' wins ' + state.stores[1] + '–' + state.stores[0];
  endcardText.textContent = txt;
  endcard.classList.remove('gone');
  if (!attractOn) {
    if (state.winner === 0) sfx.win();
    else if (state.winner === 1) sfx.loss();
  }
}

function hideEndCard() {
  endCardShown = false;
  endcard.classList.add('gone');
}

// ---------------------------------------------------------------- display sync

function dispMatchesState() {
  for (let i = 0; i < 12; i++) if (disp.board[i] !== state.board[i]) return false;
  return disp.stores[0] === state.stores[0] && disp.stores[1] === state.stores[1];
}

function snapDisplayToState() {
  animQueue.length = 0;
  activeScript = null;
  for (const arr of pitSeeds) arr.length = 0;
  for (const arr of storeSeeds) arr.length = 0;
  seedCount = 0;
  for (let i = 0; i < 12; i++) {
    for (let k = 0; k < state.board[i]; k++) {
      const id = addSeed();
      pitSeeds[i].push(id);
      pitSlot(i, k, _slotV);
      setSeedMatrix(id, _slotV.x, _slotV.y, _slotV.z, false);
    }
  }
  for (let s = 0; s < 2; s++) {
    for (let k = 0; k < state.stores[s]; k++) {
      const id = addSeed();
      storeSeeds[s].push(id);
      storeSlot(s, k, _slotV);
      setSeedMatrix(id, _slotV.x, _slotV.y, _slotV.z, false);
    }
  }
  for (let i = 0; i < 12; i++) disp.board[i] = state.board[i];
  disp.stores[0] = state.stores[0];
  disp.stores[1] = state.stores[1];
  seedMesh.count = seedCount;
  seedMesh.instanceMatrix.needsUpdate = true;
  if (seedMesh.instanceColor) seedMesh.instanceColor.needsUpdate = true;
  dirtyPits.fill(1);
  dirtyStores[0] = dirtyStores[1] = true;
  refreshLabels();
}

// ---------------------------------------------------------------- moves

function emitCommentary(info) {
  const name = playerName(info.player);
  comment('move', fillLine('move', { n: info.seeds, pit: info.pit, name }));
  if (info.relays.length > 0) {
    const total = info.relays.reduce((a, r) => a + r.n, 0);
    comment('relay', fillLine('relay', { n: total, name }));
  }
  if (info.captured > 0) {
    comment('capture', fillLine('capture', { n: info.captured, name }));
  }
  if (info.gameOver) {
    const a = state.stores[0],
      b = state.stores[1];
    if (state.winner === null) {
      comment('gameover', fillLine('draw', { a, b }));
    } else {
      comment('gameover', fillLine('gameover', { a: Math.max(a, b), b: Math.min(a, b), name: playerName(state.winner) }));
    }
  }
}

function applyAndAnimate(pit) {
  // Build the animation script from the pre-move state first (exact engine
  // replay via the sink), then apply the move to the live state.
  const script = buildScript(pit);
  if (!script) return false;
  const info = applyMove(state, pit);
  if (!info) return false; // script built but state rejected: cannot happen
  pendingComputer = false;
  lastMoveAt = performance.now();
  animQueue.push(script);
  emitCommentary(info);
  updateHUD();
  return true;
}

// ---------------------------------------------------------------- ghost preview

function updateGhost(pit) {
  ghostMesh.count = 0;
  if (pit < 0 || state.over) return;
  if (attractOn || titleVisible) return;
  if (vsComputer && state.current === 1) return;
  if (pit < 0 || pit > 11) return;
  if (state.board[pit] <= 0) return;
  if (!(state.current === 0 ? pit < 6 : pit >= 6)) return;
  const c = cloneState(state);
  const land = new Array(12).fill(0);
  const sink = {
    sow(p) {
      land[p]++;
    },
  };
  applyMove(c, pit, sink);
  let gi = 0;
  for (let i = 0; i < 12 && gi < GHOST_MAX; i++) {
    const n = Math.min(land[i], GHOST_MAX - gi);
    for (let k = 0; k < n; k++) {
      pitSlot(i, disp.board[i] + k, _slotV);
      tmpQ.identity();
      tmpV.copy(_slotV);
      tmpS.setScalar(0.85);
      tmpM.compose(tmpV, tmpQ, tmpS);
      ghostMesh.setMatrixAt(gi++, tmpM);
    }
  }
  ghostMesh.count = gi;
  ghostMesh.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- glow

function updateGlows(time) {
  const humanTurn = !attractOn && !state.over && !titleVisible && !(vsComputer && state.current === 1);
  const pulse = 0.2 + 0.12 * Math.sin(time * 0.004);
  for (let i = 0; i < 12; i++) {
    const legal = humanTurn && state.board[i] > 0 && (state.current === 0 ? i < 6 : i >= 6);
    glows[i].material.opacity = legal ? pulse : 0;
  }
}

// ---------------------------------------------------------------- HUD

function updateHUD() {
  score0El.textContent = String(state.stores[0]);
  score1El.textContent = String(state.stores[1]);
  pname1El.firstChild.nodeValue = playerName(1) + ' ';
  if (state.over) {
    if (state.winner === null) statusEl.textContent = 'Draw';
    else if (state.winner === 0 && !attractOn) statusEl.textContent = 'You win!';
    else statusEl.textContent = playerName(state.winner) + ' wins';
  } else if (attractOn) {
    statusEl.textContent = 'Demo — ' + playerName(0) + ' vs ' + playerName(1);
  } else if (vsComputer && state.current === 1) {
    statusEl.textContent = playerName(1) + ' is thinking…';
  } else {
    statusEl.textContent = 'Your turn';
  }
}

function buildDiffButtons() {
  diffsEl.innerHTML = '';
  for (const d of DIFFICULTIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = d.name;
    b.dataset.id = d.id;
    b.className = d.id === difficultyId ? 'on' : '';
    b.addEventListener('click', () => {
      interacted = true;
      dismissTitle();
      setDifficulty(d.id);
      sfx.click();
      showBlurb(d.name + ' — ' + d.blurb);
    });
    diffsEl.appendChild(b);
  }
}

let blurbTimer = 0;
function showBlurb(text) {
  blurbEl.textContent = text;
  blurbEl.classList.add('show');
  clearTimeout(blurbTimer);
  blurbTimer = setTimeout(() => blurbEl.classList.remove('show'), 3600);
}

function setDifficulty(id) {
  if (!DIFFICULTIES.some((d) => d.id === id)) return false;
  difficultyId = id;
  for (const b of diffsEl.children) b.className = b.dataset.id === id ? 'on' : '';
  updateHUD();
  return true;
}

// ---------------------------------------------------------------- audio UI

function refreshMuteBtn() {
  muteBtn.textContent = muted ? 'Sound off' : 'Sound on';
  muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
}
function refreshSpeakBtn() {
  speakBtn.textContent = speakOn ? 'Speak on' : 'Speak off';
  speakBtn.setAttribute('aria-pressed', speakOn ? 'true' : 'false');
}

muteBtn.addEventListener('click', () => {
  interacted = true;
  muted = !muted;
  localStorage.setItem('gebeta.mute', muted ? '1' : '0');
  refreshMuteBtn();
  if (!muted) sfx.click();
});
speakBtn.addEventListener('click', () => {
  interacted = true;
  speakOn = !speakOn;
  localStorage.setItem('gebeta.speak', speakOn ? '1' : '0');
  refreshSpeakBtn();
  sfx.click();
});
newBtn.addEventListener('click', () => {
  interacted = true;
  dismissTitle();
  audio();
  if (attractOn) stopAttract();
  else doReset((Math.random() * 1e9) | 0, { vsComputer });
  sfx.click();
});
againBtn.addEventListener('click', () => {
  interacted = true;
  dismissTitle();
  if (attractOn) stopAttract();
  else doReset((Math.random() * 1e9) | 0, { vsComputer });
  sfx.click();
});

// ---------------------------------------------------------------- title / attract

function dismissTitle() {
  if (!titleVisible) return;
  titleVisible = false;
  overlay.classList.add('gone');
}

let attractTimer = 0;

function startAttract() {
  if (attractOn) return;
  attractOn = true;
  dismissTitle();
  hideEndCard();
  setDifficulty('neighbour');
  doReset((Math.random() * 1e9) | 0, { vsComputer: true });
  scheduleAttractMove();
}

function stopAttract() {
  if (!attractOn) return;
  attractOn = false;
  clearTimeout(attractTimer);
  hideEndCard();
  doReset((Math.random() * 1e9) | 0, { vsComputer: true });
}

function scheduleAttractMove() {
  clearTimeout(attractTimer);
  if (!attractOn) return;
  attractTimer = setTimeout(() => {
    if (!attractOn) return;
    if (state.over) {
      hideEndCard();
      doReset((Math.random() * 1e9) | 0, { vsComputer: true });
      scheduleAttractMove();
      return;
    }
    const pit = chooseMove(state, 'neighbour', rng);
    if (pit >= 0) applyAndAnimate(pit);
    scheduleAttractMove();
  }, 1500 + rng() * 900);
}

// ---------------------------------------------------------------- reset

function doReset(seed, opts) {
  opts = opts || {};
  gameSeed = Number.isInteger(seed) ? seed : 12345;
  rng = mulberry32(gameSeed);
  vsComputer = opts.vsComputer !== undefined ? !!opts.vsComputer : true;

  state.board.fill(3);
  state.stores[0] = 0;
  state.stores[1] = 0;
  state.current = 0;
  state.over = false;
  state.winner = null;

  animQueue.length = 0;
  activeScript = null;
  pendingComputer = false;
  lastMoveAt = 0;
  puffs.length = 0;
  hideEndCard();

  snapDisplayToState();
  updateGhost(-1);
  updateHUD();
}

// ---------------------------------------------------------------- computer turn

function maybeScheduleComputer(now) {
  if (!vsComputer || attractOn) return;
  if (state.over || state.current !== 1) return;
  if (pendingComputer) return;
  pendingComputer = true;
  nextComputerAt = now + 700 + rng() * 800;
}

function tryComputerMove(now) {
  if (!pendingComputer || now < nextComputerAt) return;
  pendingComputer = false;
  if (state.over || state.current !== 1 || !vsComputer || attractOn) return;
  const pit = chooseMove(state, difficultyId, difficultyId === 'elder' ? null : rng);
  if (pit >= 0) applyAndAnimate(pit);
}

// ---------------------------------------------------------------- input

const raycaster = new THREE.Raycaster();
const pointerV = new THREE.Vector2();

function pickPit(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointerV.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerV.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerV, camera);
  const hits = raycaster.intersectObject(boardTop, false);
  if (hits.length === 0) return -1;
  const pt = boardGroup.worldToLocal(tmpV.copy(hits[0].point));
  let best = -1,
    bestD = PIT_R * 1.2;
  for (let i = 0; i < 12; i++) {
    const dx = pt.x - pitPos[i].x,
      dz = pt.z - pitPos[i].z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function humanTap(pit) {
  interacted = true;
  dismissTitle();
  if (attractOn) {
    stopAttract();
    return;
  }
  if (pit < 0 || state.over) return;
  if (vsComputer && state.current === 1) return;
  if (applyAndAnimate(pit)) {
    maybeScheduleComputer(performance.now());
  }
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio();
  const pit = pickPit(e.clientX, e.clientY);
  humanTap(pit);
  updateGhost(pit);
});
canvas.addEventListener('pointermove', (e) => {
  if (attractOn || titleVisible) return;
  updateGhost(pickPit(e.clientX, e.clientY));
});
canvas.addEventListener('pointerup', () => {
  if (!attractOn) updateGhost(-1);
});
canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

window.addEventListener('keydown', (e) => {
  if (e.key >= '1' && e.key <= '6' && !attractOn && !titleVisible && !state.over) {
    const pit = state.current === 0 ? Number(e.key) - 1 : Number(e.key) + 5;
    humanTap(pit);
  }
});

playBtn.addEventListener('click', () => {
  interacted = true;
  dismissTitle();
  audio();
  sfx.click();
});

window.addEventListener(
  'pointerdown',
  () => {
    interacted = true;
    idleTimer = 0;
  },
  true
);
window.addEventListener(
  'keydown',
  () => {
    interacted = true;
    idleTimer = 0;
  },
  true
);

// ---------------------------------------------------------------- camera

const camBase = new THREE.Vector3(0, 7.6, 6.4);
const camTarget = new THREE.Vector3(0, 0, 0);
const camPos = new THREE.Vector3().copy(camBase);
let camShake = 0;
let camIntro = 0;
let camPush = 0;

function fitCamera() {
  const w = stage.clientWidth || 1;
  const h = stage.clientHeight || 1;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const aspect = w / h;
  let dist = 1;
  if (aspect < 1) dist = 1 + (1 - aspect) * 0.9;
  camBase.set(0, 7.6 * dist, 6.4 * dist);
  camera.updateProjectionMatrix();
}

window.addEventListener('resize', fitCamera);

function updateCamera(dt, time) {
  if (prefersReduced) {
    camera.position.copy(camBase);
    camera.lookAt(camTarget);
    return;
  }
  camIntro = Math.min(1, camIntro + dt / 2600);
  const ie = easeInOut(camIntro);
  const targetPush = state.over ? 0 : state.current === 0 ? 0.45 : -0.45;
  camPush += (targetPush - camPush) * Math.min(1, dt / 900);
  const by = camBase.y * lerp(1.35, 1, ie);
  const bz = camBase.z * lerp(1.3, 1, ie);
  camPos.set(camBase.x, by, bz + camPush * 0.9);
  camTarget.set(0, 0, camPush * 0.3);
  if (camShake > 0) {
    camShake = Math.max(0, camShake - dt / 350);
    const s = camShake * 0.05;
    camPos.x += Math.sin(time * 0.09) * s;
    camPos.y += Math.cos(time * 0.13) * s;
  }
  camera.position.copy(camPos);
  camera.lookAt(camTarget);
}

// ---------------------------------------------------------------- puffs

function updatePuffs(dt) {
  let n = 0;
  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    p.t += dt;
    p.y += (p.vy * dt) / 1000;
    if (p.t < 700 && n < PUFF_MAX) {
      tmpV.set(p.x, p.y, p.z);
      tmpQ.identity();
      tmpS.setScalar(0.6 + p.t / 500);
      tmpM.compose(tmpV, tmpQ, tmpS);
      puffMesh.setMatrixAt(n++, tmpM);
    }
  }
  // compact in place
  let w = 0;
  for (let i = 0; i < puffs.length; i++) if (puffs[i].t < 700) puffs[w++] = puffs[i];
  puffs.length = w;
  puffMesh.count = n;
  if (n) puffMesh.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- main loop

let lastFrame = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(50, now - lastFrame);
  lastFrame = now;
  updateAnimations(now, dt);
  updatePuffs(dt);
  updateGlows(now);
  updateCamera(dt, now);
  refreshLabels();
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- public API

window.__game = {
  state,
  legalMoves() {
    interacted = true;
    return legalMoves(state);
  },
  play(pit) {
    interacted = true;
    dismissTitle();
    if (attractOn) stopAttract();
    const ok = applyAndAnimate(pit);
    if (ok) maybeScheduleComputer(performance.now());
    return ok;
  },
  reset(seed, opts) {
    interacted = true;
    dismissTitle();
    clearTimeout(attractTimer);
    if (attractOn && !(opts && opts.attract)) {
      attractOn = false;
    }
    doReset(seed, opts);
    return true;
  },
  pitScreenPos(pit) {
    const p = pitPos[clamp(pit | 0, 0, 11)];
    tmpV.copy(p);
    tmpV.y = 0.1;
    boardGroup.localToWorld(tmpV);
    tmpV.project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + ((tmpV.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - tmpV.y) / 2) * rect.height,
    };
  },
  renderedCounts() {
    interacted = true;
    return { board: disp.board.slice(), stores: [disp.stores[0], disp.stores[1]] };
  },
  idle() {
    interacted = true;
    return (
      animQueue.length === 0 &&
      activeScript === null &&
      dispMatchesState() &&
      !pendingComputer &&
      puffs.length === 0
    );
  },
  difficulties: DIFFICULTIES.map((d) => ({ id: d.id, name: d.name })),
  setDifficulty(id) {
    interacted = true;
    return setDifficulty(id);
  },
  aiMove() {
    interacted = true;
    if (state.over) return -1;
    if (difficultyId === 'elder') return bestMove(state);
    return chooseMove(state, difficultyId, mulberry32(gameSeed ^ 0x9e3779b9));
  },
  attract(on) {
    interacted = true;
    if (on) startAttract();
    else stopAttract();
    return !!attractOn;
  },
};

// ---------------------------------------------------------------- boot

buildDiffButtons();
refreshMuteBtn();
refreshSpeakBtn();
fitCamera();
doReset(12345, { vsComputer: true });
requestAnimationFrame(frame);