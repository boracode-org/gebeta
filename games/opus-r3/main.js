// Gebeta: game controller, display/animation, camera, input, HUD and the
// window.__game test hooks.
import * as THREE from './vendor/three.module.min.js';
import * as E from './engine.js';
import * as S from './scene.js';
import * as SFX from './audio.js';
import { speckleCanvas, tibebDataURL } from './textures.js';

const NSEEDS = E.TOTAL_SEEDS;
const HAND = 14;
const AIR = 15;
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const now = () => performance.now();

// =================================================================== game state

const state = E.newState();
let gameSeed = 1;
let ply = 0;
let vsComputer = true;
let level = 'neighbour';
let attractOn = false;
let attractSeed = 1000;
let titleShown = true;
let userTouched = false;   // any human input this page load
let apiTouched = false;    // any window.__game use this page load
let moveSerial = 0;
let gameSeedRaw = 1;       // the seed as given, for the challenge code
let lastMove = null;
// per-game tallies for the end card and share text
const stats = { caps: [0, 0], seeds: [0, 0], relays: [0, 0], seq: [] };
// tutorial: lesson index and phase ('wait' for the tap, 'anim', 'done')
const tut = { on: false, idx: 0, phase: 'wait', move: null };

const levelIndex = (id) => E.DIFFICULTIES.findIndex((d) => d.id === id);
const levelName = (id) => E.DIFFICULTIES[levelIndex(id)].name;

function rngFor(lvl) {
  return E.mulberry32(E.hash32(gameSeed, ply, levelIndex(lvl) + 1, state.current));
}
function currentAiLevel() { return attractOn ? 'neighbour' : level; }
function computeAiMove() {
  if (state.over) return -1;
  const lvl = currentAiLevel();
  return E.chooseMove(state.board, state.stores, state.current, lvl, rngFor(lvl));
}

// =================================================================== renderer

function probeSoftware() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { ok: false, low: true };
    let r = String(gl.getParameter(gl.RENDERER) || '');
    if (!/swiftshader|llvmpipe|software|mesa offscreen/i.test(r)) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) r += ' ' + gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    }
    return { ok: true, low: /swiftshader|llvmpipe|software|mesa offscreen/i.test(r) };
  } catch (e) {
    return { ok: false, low: true };
  }
}

const probe = probeSoftware();
const LOW = probe.low && !/[?&]hq\b/.test(location.search);
const canvas = document.getElementById('view');
let renderer = null;
try {
  if (probe.ok) {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW, powerPreference: 'high-performance' });
  }
} catch (e) {
  renderer = null;
}
if (!renderer) document.getElementById('nogl').classList.remove('hidden');

const MAX_DPR = Math.min(window.devicePixelRatio || 1, 2);
let dpr = LOW ? Math.min(0.75, MAX_DPR) : MAX_DPR;
if (renderer) {
  renderer.setPixelRatio(dpr);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = LOW ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  // the board and room never move: redraw the shadow map only when seeds do
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

const world = S.buildScene({
  low: LOW,
  anisotropy: renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1,
});
const scene = world.scene;
const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.1, 120);

// =================================================================== seeds

const SEED_R = 0.098;

// Drops spheres one at a time into a carved cup and keeps the lowest stable
// spot each time, so every seed rests on the wood or on the seeds below it.
function packSlots(cx, cz, rx, rz, count, seed) {
  const rng = E.mulberry32(seed);
  const cand = [];
  const step = 0.02;
  const ix = rx - SEED_R * 0.6, iz = rz - SEED_R * 0.6;
  for (let x = -rx; x <= rx; x += step) {
    for (let z = -rz; z <= rz; z += step) {
      if ((x / ix) ** 2 + (z / iz) ** 2 > 1) continue;
      const u = Math.sqrt((x / rx) ** 2 + (z / rz) ** 2);
      cand.push(x, z, S.cupHeight(cx + x, cz + z) + SEED_R * (0.72 + u * 0.3), rng() * 0.012);
    }
  }
  const out = [];
  const lim = (2 * SEED_R) ** 2;
  for (let k = 0; k < count; k++) {
    let best = Infinity, bx = 0, bz = 0, by = 0;
    for (let c = 0; c < cand.length; c += 4) {
      const x = cand[c], z = cand[c + 1];
      let h = cand[c + 2];
      for (let j = 0; j < out.length; j++) {
        const s = out[j];
        const dx = x - s.x, dz = z - s.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < lim) {
          const y = s.y + Math.sqrt(lim - d2) * 0.78;
          if (y > h) h = y;
        }
      }
      const score = h + cand[c + 3] + Math.abs(x) * 0.004;
      if (score < best) { best = score; bx = x; bz = z; by = h; }
    }
    out.push({ x: bx, y: by, z: bz });
  }
  return out;
}

const [p0x, p0z] = S.pitXZ(0);
const pitTemplate = packSlots(p0x, p0z, S.PIT_R, S.PIT_R, NSEEDS, 4);
const [s0x, s0z] = S.storeXZ(0);
const storeTemplate = packSlots(s0x, s0z, S.STORE_RX, S.STORE_RZ, NSEEDS, 9);
const pitAngle = [];
for (let i = 0; i < 12; i++) pitAngle.push(i * 1.913 + 0.4);

function slotPos(cont, k, out) {
  if (cont < 12) {
    const t = pitTemplate[Math.min(k, pitTemplate.length - 1)];
    const a = pitAngle[cont], c = Math.cos(a), s = Math.sin(a);
    const [x, z] = S.pitXZ(cont);
    out.set(x + t.x * c - t.z * s, t.y, z + t.x * s + t.z * c);
  } else {
    const t = storeTemplate[Math.min(k, storeTemplate.length - 1)];
    const p = cont - 12;
    const [x, z] = S.storeXZ(p);
    const m = p === 0 ? 1 : -1;
    out.set(x + t.x * m, t.y, z + t.z * m);
  }
  return out;
}

function makePebbleGeometry() {
  const g = new THREE.SphereGeometry(1, 14, 10);
  const p = g.attributes.position;
  const rnd = E.mulberry32(17);
  const waves = [];
  for (let i = 0; i < 6; i++) {
    const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize();
    waves.push([v, 1.2 + rnd() * 2.2, rnd() * 6.28, 0.03 + rnd() * 0.05]);
  }
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let k = 1;
    for (const [d, f, ph, a] of waves) k += a * Math.sin(v.dot(d) * f + ph);
    // a flatter underside and a few facets, like a river pebble
    if (v.y < -0.4) k *= 0.93;
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const seedMat = new THREE.MeshStandardMaterial({
  map: (() => { const t = new THREE.CanvasTexture(speckleCanvas()); t.colorSpace = THREE.SRGBColorSpace; return t; })(),
  roughness: 0.93,
  metalness: 0,
});
const seedMesh = new THREE.InstancedMesh(makePebbleGeometry(), seedMat, NSEEDS);
seedMesh.castShadow = true;
seedMesh.receiveShadow = true;
seedMesh.frustumCulled = false;
seedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(seedMesh);

const PEBBLE_TONES = [0x9a8f80, 0x7e7468, 0xb1a28a, 0x6b625a, 0xa58c6c, 0x8c7a66, 0xc0b39c, 0x857c72, 0x9c8065];
const seedScale = [];
const seedQuat = [];
const seedPos = [];
const seedLoc = new Int8Array(NSEEDS);
{
  const rnd = E.mulberry32(2024);
  const col = new THREE.Color();
  for (let i = 0; i < NSEEDS; i++) {
    const m = 0.104 * (0.86 + rnd() * 0.24);
    seedScale.push(new THREE.Vector3(m * (0.95 + rnd() * 0.15), m * (0.62 + rnd() * 0.16), m * (0.78 + rnd() * 0.18)));
    seedQuat.push(new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.5, rnd() * 6.28, (rnd() - 0.5) * 0.5)));
    seedPos.push(new THREE.Vector3());
    col.setHex(PEBBLE_TONES[Math.floor(rnd() * PEBBLE_TONES.length)]);
    col.offsetHSL((rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.08);
    seedMesh.setColorAt(i, col);
  }
  seedMesh.instanceColor.needsUpdate = true;
}

// Flights: one per seed at most.
const fOn = new Uint8Array(NSEEDS);       // 1 flying, 2 settling bounce
const fLanded = new Uint8Array(NSEEDS);
const fT = new Float32Array(NSEEDS);
const fDelay = new Float32Array(NSEEDS);
const fDur = new Float32Array(NSEEDS);
const fArc = new Float32Array(NSEEDS);
const fMode = new Int8Array(NSEEDS);
const fCont = new Int8Array(NSEEDS);
const fSpin = new Float32Array(NSEEDS);
const fBounce = new Float32Array(NSEEDS);
const fFrom = [], fTo = [], fAxis = [];
for (let i = 0; i < NSEEDS; i++) {
  fFrom.push(new THREE.Vector3()); fTo.push(new THREE.Vector3());
  fAxis.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize());
}
const LAND_PIT = 1, LAND_STORE = 2, LAND_HAND = 3, LAND_AIR = 4;
let flying = 0;    // flights not yet landed
let settling = 0;  // flights landed but still bouncing

const cont = [];   // seed ids per container: 0..11 pits, 12..13 stores
for (let i = 0; i < 14; i++) cont.push([]);
const hand = [];
const air = [];
const lab = new Int16Array(14);   // the counts drawn on the labels
const handPos = new THREE.Vector3(0, 1, 0);
const handTarget = new THREE.Vector3(0, 1, 0);
const handOffsets = pitTemplate.map((t) => new THREE.Vector3(t.x * 0.8, (t.y - pitTemplate[0].y) * 0.8, t.z * 0.8));
let seedsDirty = true;
let shadowDirty = true;
let frameNo = 0;
let quiet = false; // suppress sound during instant catch-up

function launch(i, to, dur, arc, mode, contIdx, delay = 0, bounce = 1) {
  if (fOn[i] === 1 && !fLanded[i]) flying--;
  if (fOn[i] === 2) settling--;
  fFrom[i].copy(seedPos[i]);
  fTo[i].copy(to);
  fT[i] = 0;
  fDelay[i] = delay;
  fDur[i] = dur;
  fArc[i] = arc;
  fMode[i] = mode;
  fCont[i] = contIdx;
  fSpin[i] = (Math.random() - 0.5) * 6;
  fBounce[i] = bounce;
  fOn[i] = 1;
  fLanded[i] = 0;
  flying++;
}

function onLand(i) {
  const m = fMode[i];
  if (m === LAND_PIT) {
    const c = fCont[i];
    lab[c]++;
    labelDirty[c] = 1;
    if (!quiet) SFX.tick(Math.min(lab[c], 12));
  } else if (m === LAND_STORE) {
    const c = fCont[i];
    lab[c]++;
    labelDirty[c] = 1;
    if (!quiet && (lab[c] % 2 === 0)) SFX.tick(4);
  }
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();

function updateFlights(dtA) {
  for (let i = 0; i < NSEEDS; i++) {
    if (!fOn[i]) continue;
    fT[i] += dtA;
    const t = fT[i] - fDelay[i];
    if (t < 0) continue;
    const u = Math.min(1, t / fDur[i]);
    if (fOn[i] === 1) {
      const a = fFrom[i], b = fTo[i];
      // quadratic arc: up and over, then a straight drop
      const e = u * u * (3 - 2 * u) * 0.35 + u * 0.65;
      seedPos[i].set(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * e);
      seedPos[i].y += fArc[i] * 4 * u * (1 - u);
      if (u >= 1) {
        fLanded[i] = 1;
        flying--;
        seedPos[i].copy(b);
        if (fSpin[i] !== 0) {
          tmpQ.setFromAxisAngle(fAxis[i], fSpin[i]);
          seedQuat[i].premultiply(tmpQ).normalize();
          fSpin[i] = 0;
        }
        onLand(i);
        if (fBounce[i] > 0) { fOn[i] = 2; fT[i] = 0; fDelay[i] = 0; settling++; } else fOn[i] = 0;
      }
    } else {
      // small damped bounce on landing
      const s = t / 1000;
      seedPos[i].copy(fTo[i]);
      seedPos[i].y += 0.045 * fBounce[i] * Math.exp(-s * 22) * Math.abs(Math.sin(s * 48));
      if (s > 0.18) { fOn[i] = 0; settling--; seedPos[i].copy(fTo[i]); }
    }
    seedsDirty = true;
  }
}

function completeFlights() {
  let guard = 0;
  while ((flying > 0 || settling > 0) && guard++ < 4) {
    for (let i = 0; i < NSEEDS; i++) {
      if (!fOn[i]) continue;
      if (fOn[i] === 1) {
        fLanded[i] = 1;
        flying--;
        seedPos[i].copy(fTo[i]);
        onLand(i);
      } else settling--;
      fOn[i] = 0;
    }
  }
  flying = 0;
  settling = 0;
  seedsDirty = true;
}

function writeSeedMatrices(t) {
  // seeds in the hand follow it with a little lag and jostle
  let handMoving = hand.length > 0 || air.length > 0;
  if (handMoving) {
    for (let k = 0; k < hand.length; k++) {
      const i = hand[k];
      if (fOn[i]) continue;
      tmpV.copy(handPos).add(handOffsets[k]);
      tmpV.y += Math.sin(t * 0.009 + k) * 0.008;
      seedPos[i].lerp(tmpV, 0.35);
    }
    seedsDirty = true;
  }
  if (!seedsDirty) return;
  for (let i = 0; i < NSEEDS; i++) {
    if (fOn[i] === 1 && fSpin[i] !== 0) {
      const u = Math.max(0, Math.min(1, (fT[i] - fDelay[i]) / fDur[i]));
      tmpQ.setFromAxisAngle(fAxis[i], fSpin[i] * u).multiply(seedQuat[i]);
      tmpM.compose(seedPos[i], tmpQ, seedScale[i]);
    } else {
      tmpM.compose(seedPos[i], seedQuat[i], seedScale[i]);
    }
    seedMesh.setMatrixAt(i, tmpM);
  }
  seedMesh.instanceMatrix.needsUpdate = true;
  seedsDirty = false;
  shadowDirty = true;
}

// Puts every seed straight onto its resting place for `state`.
function snapDisplay() {
  completeFlights();
  for (const c of cont) c.length = 0;
  hand.length = 0;
  air.length = 0;
  let id = 0;
  const place = (c, n) => {
    for (let k = 0; k < n; k++) {
      const i = id++;
      cont[c].push(i);
      seedLoc[i] = c;
      slotPos(c, k, seedPos[i]);
    }
    lab[c] = n;
    labelDirty[c] = 1;
  };
  for (let p = 0; p < 12; p++) place(p, state.board[p]);
  place(12, state.stores[0]);
  place(13, state.stores[1]);
  seedsDirty = true;
}

// =================================================================== puff effect

const PUFF = 28;
const puffPos = new Float32Array(PUFF * 3);
const puffCol = new Float32Array(PUFF * 4);
const puffVel = new Float32Array(PUFF * 3);
const puffLife = new Float32Array(PUFF);
const puffGeo = new THREE.BufferGeometry();
puffGeo.setAttribute('position', new THREE.BufferAttribute(puffPos, 3));
puffGeo.setAttribute('color', new THREE.BufferAttribute(puffCol, 4));
const puffPoints = new THREE.Points(puffGeo, new THREE.PointsMaterial({
  size: 0.42, map: new THREE.CanvasTexture(world.softDot()), transparent: true, depthWrite: false, vertexColors: true,
}));
puffPoints.frustumCulled = false;
scene.add(puffPoints);
let puffActive = false;

function puff(x, y, z, big) {
  for (let i = 0; i < PUFF; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = (0.4 + Math.random() * 0.9) * (big ? 1.4 : 1);
    puffPos[i * 3] = x + Math.cos(a) * 0.1;
    puffPos[i * 3 + 1] = y + 0.05;
    puffPos[i * 3 + 2] = z + Math.sin(a) * 0.1;
    puffVel[i * 3] = Math.cos(a) * s;
    puffVel[i * 3 + 1] = 0.5 + Math.random() * 0.8;
    puffVel[i * 3 + 2] = Math.sin(a) * s;
    puffLife[i] = 1;
  }
  puffActive = true;
}

function updatePuff(dt) {
  if (!puffActive) return;
  let alive = false;
  for (let i = 0; i < PUFF; i++) {
    if (puffLife[i] <= 0) { puffCol[i * 4 + 3] = 0; continue; }
    alive = true;
    puffLife[i] -= dt * 1.4;
    const k = Math.exp(-dt * 3.5);
    puffVel[i * 3] *= k; puffVel[i * 3 + 1] *= k; puffVel[i * 3 + 2] *= k;
    puffPos[i * 3] += puffVel[i * 3] * dt;
    puffPos[i * 3 + 1] += puffVel[i * 3 + 1] * dt;
    puffPos[i * 3 + 2] += puffVel[i * 3 + 2] * dt;
    puffCol[i * 4] = 0.86; puffCol[i * 4 + 1] = 0.74; puffCol[i * 4 + 2] = 0.58;
    puffCol[i * 4 + 3] = Math.max(0, puffLife[i]) * 0.45;
  }
  puffGeo.attributes.position.needsUpdate = true;
  puffGeo.attributes.color.needsUpdate = true;
  puffActive = alive;
}

// =================================================================== labels (HTML chips)

const labelsEl = document.getElementById('labels');
const labelEls = [];
const labelNum = [];
const labelGhost = [];
const labelDirty = new Uint8Array(14);
const labelWorld = [];
for (let i = 0; i < 14; i++) {
  const el = document.createElement('div');
  el.className = i < 12 ? 'lab' : 'lab store';
  const n = document.createElement('span');
  n.className = 'n';
  n.textContent = '3';
  el.appendChild(n);
  if (i >= 12) {
    const w = document.createElement('span');
    w.className = 'who';
    el.appendChild(w);
  }
  const g = document.createElement('span');
  g.className = 'g';
  el.appendChild(g);
  labelsEl.appendChild(el);
  labelEls.push(el);
  labelNum.push(n);
  labelGhost.push(g);
  if (i < 12) {
    const [x, z] = S.pitXZ(i);
    labelWorld.push(new THREE.Vector3(x, 0, z > 0 ? S.HZ + 0.34 : -S.HZ - 0.34));
  } else {
    const [x] = S.storeXZ(i - 12);
    labelWorld.push(new THREE.Vector3(x, 0, i === 12 ? S.HZ + 0.4 : -S.HZ - 0.4));
  }
}
function setStoreNames() {
  const sides = (attractOn || !vsComputer) && !tut.on;
  labelEls[12].querySelector('.who').textContent = sides ? 'South' : 'You';
  labelEls[13].querySelector('.who').textContent = tut.on ? 'Them' : sides ? 'North' : levelName(level);
}

function flushLabels() {
  for (let i = 0; i < 14; i++) {
    if (!labelDirty[i]) continue;
    labelDirty[i] = 0;
    labelNum[i].textContent = String(lab[i]);
  }
}

function popLabel(i) {
  const el = labelEls[i];
  if (el.animate && !reducedMotion) {
    el.animate([{ scale: '1' }, { scale: '1.45' }, { scale: '1' }], { duration: 420, easing: 'ease-out' });
  }
}

const projV = new THREE.Vector3();
function project(v, out) {
  projV.copy(v).project(camera);
  out.x = (projV.x + 1) * 0.5 * viewW;
  out.y = (1 - projV.y) * 0.5 * viewH;
  return out;
}
const labelXY = { x: 0, y: 0 };
function placeLabels() {
  for (let i = 0; i < 14; i++) {
    project(labelWorld[i], labelXY);
    labelEls[i].style.transform = `translate(${labelXY.x.toFixed(1)}px, ${labelXY.y.toFixed(1)}px) translate(-50%, -50%)`;
  }
  placeMarks();
}

// Tutorial markers: small tags pinned above pits on the board.
const MARKS = 5;
const markEls = [];
const markPit = new Int8Array(MARKS).fill(-1);
for (let k = 0; k < MARKS; k++) {
  const el = document.createElement('div');
  el.className = 'tmark';
  labelsEl.appendChild(el);
  markEls.push(el);
}
function setMarks(list) {
  for (let k = 0; k < MARKS; k++) {
    const m = list[k];
    markPit[k] = m ? m.pit : -1;
    markEls[k].className = 'tmark' + (m ? ' on' + (m.cls ? ' ' + m.cls : '') : '');
    markEls[k].textContent = m ? m.text : '';
  }
  placeMarks();
}
function placeMarks() {
  for (let k = 0; k < MARKS; k++) {
    if (markPit[k] < 0) continue;
    project(pitWorld[markPit[k]], labelXY);
    // Neighbouring tags alternate height in landscape so they never overlap.
    // In portrait the rows face each other, so near-row tags hang below.
    const below = portrait && markPit[k] < 6;
    markEls[k].classList.toggle('below', below);
    const dy = below ? 18 : -(portrait ? 18 : 18 + (k % 2) * 26);
    markEls[k].style.transform = `translate(${labelXY.x.toFixed(1)}px, ${(labelXY.y + dy).toFixed(1)}px) translate(-50%, ${below ? '0%' : '-100%'})`;
  }
}

// =================================================================== animation queue

const queue = [];       // moves waiting to be shown
let cur = null;         // move being shown
let opIdx = 0;
let opWait = 0;
let moveSpeed = 1;

const T_SOW = 115, T_SOW_FLY = 250, T_PICK = 230;

function buildOps(move) {
  const ops = [{ k: 'begin', w: 0 }];
  let firstRelay = true;
  let sweepStarted = false;
  for (const e of move.trace) {
    if (e.t === 'pick') {
      if (e.relay) {
        ops.push({ k: 'sync', w: 90 });
        ops.push({ k: 'pick', pit: e.pit, relay: true, first: firstRelay, w: T_PICK + 170 });
        firstRelay = false;
      } else {
        ops.push({ k: 'pick', pit: e.pit, relay: false, w: T_PICK + 90 });
      }
    } else if (e.t === 'sow') {
      ops.push({ k: 'sow', pit: e.pit, w: T_SOW });
    } else if (e.t === 'cap') {
      ops.push({ k: 'sync', w: 150 });
      ops.push({ k: 'caplift', pit: e.pit, player: e.player, n: e.n, w: 260 });
      ops.push({ k: 'sync', w: 0 });
      ops.push({ k: 'capfly', pit: e.pit, player: e.player, n: e.n, w: 0 });
      ops.push({ k: 'sync', w: 0 });
      ops.push({ k: 'capfx', pit: e.pit, player: e.player, n: e.n, w: 260 });
    } else if (e.t === 'sweep') {
      if (!sweepStarted) { ops.push({ k: 'sync', w: 380 }); sweepStarted = true; }
      ops.push({ k: 'sweep', pit: e.pit, player: e.player, n: e.n, w: 170 });
    }
  }
  ops.push({ k: 'sync', w: 0 });
  ops.push({ k: 'end', w: move.result.over ? 450 : 120 });
  if (move.result.over) ops.push({ k: 'card', w: 0 });
  let est = 0;
  for (const o of ops) est += o.w;
  return { ops, est: est + 400 };
}

function aboveCup(c, out) {
  if (c < 12) { const [x, z] = S.pitXZ(c); out.set(x, 0.95, z); } else { const [x, z] = S.storeXZ(c - 12); out.set(x, 0.95, z); }
  return out;
}

function execOp(op) {
  const m = cur;
  switch (op.k) {
    case 'begin':
      fireComments(m, 'move');
      break;
    case 'pick': {
      const list = cont[op.pit];
      aboveCup(op.pit, handTarget);
      if (hand.length === 0) handPos.copy(handTarget);
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        hand.push(i);
        seedLoc[i] = HAND;
        tmpV.copy(handTarget).add(handOffsets[hand.length - 1]);
        launch(i, tmpV, T_PICK - 30, 0.12, LAND_HAND, HAND, k * 12, 0);
      }
      list.length = 0;
      lab[op.pit] = 0;
      labelDirty[op.pit] = 1;
      if (!quiet) SFX.lift(hand.length);
      if (op.relay && op.first) fireComments(m, 'relay');
      break;
    }
    case 'sow': {
      const i = hand.pop();
      if (i === undefined) break;
      const list = cont[op.pit];
      slotPos(op.pit, list.length, tmpV2);
      list.push(i);
      seedLoc[i] = op.pit;
      launch(i, tmpV2, T_SOW_FLY, 0.32, LAND_PIT, op.pit);
      if (hand.length) {
        aboveCup((op.pit + 1) % 12, handTarget);
        handTarget.lerp(aboveCup(op.pit, tmpV), 0.4);
      }
      break;
    }
    case 'caplift': {
      const list = cont[op.pit];
      aboveCup(op.pit, tmpV2);
      tmpV2.y = 0.75;
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        air.push(i);
        seedLoc[i] = AIR;
        tmpV.copy(tmpV2).add(handOffsets[k]);
        launch(i, tmpV, 200, 0.05, LAND_AIR, AIR, 0, 0);
      }
      list.length = 0;
      lab[op.pit] = 0;
      labelDirty[op.pit] = 1;
      if (op.n > 0) fireComments(m, 'capture');
      if (!quiet && op.n > 0) SFX.lift(op.n);
      if (op.n === 0) {
        if (!quiet) puff(tmpV2.x, -0.15, tmpV2.z, false);
      }
      break;
    }
    case 'capfly': {
      const sc = 12 + op.player;
      for (let k = 0; k < air.length; k++) {
        const i = air[k];
        slotPos(sc, cont[sc].length, tmpV);
        cont[sc].push(i);
        seedLoc[i] = sc;
        launch(i, tmpV, 430, 0.9, LAND_STORE, sc, k * 10);
      }
      air.length = 0;
      break;
    }
    case 'capfx': {
      if (op.n > 0) {
        const [x, z] = S.storeXZ(op.player);
        if (!quiet) {
          puff(x, 0, z, op.n >= 4);
          SFX.capture(op.n);
          popLabel(12 + op.player);
          glowStore = op.player;
          glowStoreT = 1;
          if (op.n >= 4) shake = Math.min(1, 0.4 + op.n * 0.06);
        }
      }
      break;
    }
    case 'sweep': {
      const list = cont[op.pit];
      const sc = 12 + op.player;
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        slotPos(sc, cont[sc].length, tmpV);
        cont[sc].push(i);
        seedLoc[i] = sc;
        launch(i, tmpV, 480, 0.8, LAND_STORE, sc, k * 25);
      }
      list.length = 0;
      lab[op.pit] = 0;
      labelDirty[op.pit] = 1;
      if (!quiet) SFX.lift(op.n);
      break;
    }
    case 'end':
      break;
    case 'card':
      fireComments(m, 'gameover');
      if (m.gameToken !== gameToken) break;
      if (m.tut) { if (!quiet) SFX.win(); } else showEndCard(m);
      break;
  }
}

function startNextMove() {
  cur = queue.shift();
  const b = buildOps(cur);
  cur.ops = b.ops;
  opIdx = 0;
  opWait = 0;
  moveSpeed = Math.max(1, b.est / 4200);
}

function queueSpeed() {
  const base = reducedMotion ? 1.6 : 1;
  const waiting = queue.length;
  return base * Math.max(moveSpeed, waiting === 0 ? 1 : waiting === 1 ? 1.9 : 3.2);
}

function stepOps(dtA) {
  opWait -= dtA;
  let guard = 0;
  while (opWait <= 0 && guard++ < 400) {
    if (!cur) {
      if (!queue.length) { opWait = 0; return; }
      startNextMove();
    }
    if (opIdx >= cur.ops.length) { cur = null; continue; }
    const op = cur.ops[opIdx];
    if (op.k === 'sync' && flying > 0) { opWait = 0; return; }
    opIdx++;
    execOp(op);
    opWait += op.w;
  }
}

// Shows everything still queued at once (used when far behind).
function catchUpInstantly(keep) {
  quiet = true;
  completeFlights();
  while (cur || queue.length > keep) {
    if (!cur) startNextMove();
    while (opIdx < cur.ops.length) {
      const op = cur.ops[opIdx++];
      if (op.k === 'sync') completeFlights();
      else execOp(op);
    }
    completeFlights();
    cur = null;
  }
  for (const i of hand) { seedPos[i].copy(handPos); }
  quiet = false;
  seedsDirty = true;
}

function enqueueMove(move) {
  queue.push(move);
  if (queue.length > 3) catchUpInstantly(2);
}

function displayMatchesState() {
  for (let i = 0; i < 12; i++) if (lab[i] !== state.board[i] || cont[i].length !== state.board[i]) return false;
  return lab[12] === state.stores[0] && lab[13] === state.stores[1] &&
    cont[12].length === state.stores[0] && cont[13].length === state.stores[1];
}

function animBusy() {
  return !!cur || queue.length > 0 || flying > 0 || settling > 0 || hand.length > 0 || air.length > 0;
}

// =================================================================== commentary

const captionEl = document.getElementById('caption');
const pendingComments = [];
let captionTimer = 0;
let voiceOn = false;

function buildComments(move) {
  const r = move.result;
  const mover = r.mover;
  const demo = (move.demo || !vsComputer) && !move.tut;
  const group = demo ? 'demo' : mover === 0 ? 'you' : 'cpu';
  const who = levelName(level);
  const ctx = {
    pit: move.pit % 6, n: move.trace[0].n, who, side: mover === 0 ? 'South' : 'North',
    r: r.relays, sown: r.sown, mine: state.stores[mover], a: state.stores[0], b: state.stores[1],
  };
  const list = [];
  const deadline = move.at + 2000;
  const add = (kind, grp) => list.push({ kind, text: E.commentLine(kind, grp, ctx, gameSeed, ply), deadline, fired: false });
  add('move', group);
  if (r.relays > 0) add('relay', group);
  if (r.captured > 0) {
    ctx.n = r.captured;
    add('capture', group);
  }
  if (r.over) {
    const g = demo ? 'demo' : state.winner === 0 ? 'win' : state.winner === 1 ? 'lose' : 'draw';
    add('gameover', g);
  }
  return list;
}

function emitComment(c) {
  if (c.fired) return;
  c.fired = true;
  const i = pendingComments.indexOf(c);
  if (i >= 0) pendingComments.splice(i, 1);
  captionEl.textContent = c.text;
  captionEl.classList.remove('fade');
  captionTimer = now() + 4200;
  speak(c.text, c.kind);
}

function fireComments(move, kind) {
  if (!move || !move.comments) return;
  for (const c of move.comments) if (c.kind === kind && !c.fired) emitComment(c);
}

function checkCommentDeadlines(t) {
  for (let k = 0; k < pendingComments.length; k++) {
    const c = pendingComments[k];
    if (t >= c.deadline) { emitComment(c); k--; }
  }
}

// A new game drops captions still waiting for their moment on screen.
function dropComments() {
  for (const c of pendingComments) c.fired = true;
  pendingComments.length = 0;
}

// Spoken commentary: off by default; silent when no English voice exists.
let voice = null;
function findVoice() {
  if (!('speechSynthesis' in window)) return null;
  try {
    const vs = window.speechSynthesis.getVoices() || [];
    return vs.find((v) => /^en[-_]GB/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  } catch (e) {
    return null;
  }
}
function speak(text, kind) {
  if (!voiceOn || SFX.isMuted()) return;
  if (!voice) voice = findVoice();
  if (!voice) return;
  try {
    const synth = window.speechSynthesis;
    if (kind === 'move' && synth.speaking) synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1.05;
    synth.speak(u);
  } catch (e) { /* no speech on this device */ }
}

// =================================================================== moves and turns

let gameToken = 0;
let aiPending = false;
let aiEarliest = 0;
let aiTimer = 0;
let lastMoveAt = 0;
let demoNextAt = 0;
let demoRestartAt = 0;

function doPlay(pit, demo) {
  const trace = [];
  const before = ply;
  const r = E.playOn(state, pit, trace);
  if (!r) return false;
  ply = before + 1;
  const move = { pit, trace, result: r, at: now(), demo: !!demo, tut: tut.on, serial: ++moveSerial, gameToken };
  lastMove = move;
  stats.relays[r.mover] += r.relays;
  if (r.captured > 0) {
    stats.caps[r.mover]++;
    stats.seeds[r.mover] += r.captured;
    stats.seq.push(r.mover);
  }
  move.comments = buildComments(move);
  // The event goes out now, with the state; the caption waits for the animation.
  for (const c of move.comments) {
    pendingComments.push(c);
    window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind: c.kind, text: c.text } }));
  }
  lastMoveAt = move.at;
  setTimeout(() => checkCommentDeadlines(now()), 2050);
  enqueueMove(move);
  if (titleShown) hideTitle();
  hideRings();
  if (!attractOn && vsComputer && !state.over && state.current === 1) scheduleAi();
  updateTurnText();
  return true;
}

function scheduleAi() {
  aiPending = true;
  aiEarliest = now() + 650;
  clearTimeout(aiTimer);
  const token = gameToken;
  aiTimer = setTimeout(() => runAi(token), 2100);
}

function runAi(token) {
  if (!aiPending || token !== gameToken) return;
  aiPending = false;
  clearTimeout(aiTimer);
  if (attractOn || !vsComputer || state.over || state.current !== 1) return;
  const m = computeAiMove();
  if (m >= 0) doPlay(m, false);
}

function newGame(seed, vs) {
  gameToken++;
  dropComments();
  aiPending = false;
  clearTimeout(aiTimer);
  queue.length = 0;
  cur = null;
  opWait = 0;
  completeFlights();
  gameSeed = seed | 0;
  gameSeedRaw = seed;
  ply = 0;
  lastMove = null;
  stats.caps[0] = stats.caps[1] = 0;
  stats.seeds[0] = stats.seeds[1] = 0;
  stats.relays[0] = stats.relays[1] = 0;
  stats.seq.length = 0;
  vsComputer = vs;
  E.resetState(state);
  snapDisplay();
  hideEndCard();
  hideRings();
  setStoreNames();
  updateTurnText();
  captionEl.textContent = '';
  pushSign = 0;
}

// =================================================================== attract mode

function startAttract() {
  exitTutorial();
  hidePanels();
  hideTitle();
  attractOn = true;
  document.body.classList.add('demo');
  newGame(attractSeed++, true);
  attractOn = true;
  setStoreNames();
  demoNextAt = now() + 600;
  demoRestartAt = 0;
  updateTurnText();
}

function stopAttract() {
  attractOn = false;
  document.body.classList.remove('demo');
}

function demoTick(t) {
  if (!attractOn) return;
  if (state.over) {
    if (!demoRestartAt) demoRestartAt = lastMoveAt + 2400;
    if (t >= demoRestartAt || (!animBusy() && t >= lastMoveAt + 1200 && endCardShownAt && t >= endCardShownAt + 900)) {
      newGame(attractSeed++, true);
      demoRestartAt = 0;
      demoNextAt = t + 350;
    }
    return;
  }
  const idleNow = !animBusy();
  if ((idleNow && t >= demoNextAt) || t >= lastMoveAt + 2500) {
    const m = computeAiMove();
    if (m >= 0) doPlay(m, true);
    demoNextAt = now() + 700;
  } else if (!idleNow) {
    demoNextAt = Math.max(demoNextAt, t + 500);
  }
}

// =================================================================== HUD

const body = document.body;
const turnEl = document.getElementById('turn');
const levelNameEl = document.getElementById('level-name');
const soundBtn = document.getElementById('btn-sound');
const voiceBtn = document.getElementById('btn-voice');
const endCard = document.getElementById('endcard');
const levelPanel = document.getElementById('level-panel');
const codePanel = document.getElementById('code-panel');
const codeInput = document.getElementById('code-input');
const shareMsg = document.getElementById('end-share-msg');
const shareBox = document.getElementById('end-share-text');
let endCardShownAt = 0;

const tibebURL = tibebDataURL();
document.getElementById('tibeb').style.backgroundImage = `url(${tibebURL})`;
body.classList.add('title');

let turnKeyN = -1;
let turnKeyL = '';
function updateTurnText() {
  const key = (attractOn ? 8 : 0) + (state.over ? 4 : 0) + (vsComputer ? 2 : 0) + state.current;
  if (key === turnKeyN && level === turnKeyL) return;
  turnKeyN = key;
  turnKeyL = level;
  let s;
  if (attractOn) s = 'Watch mode';
  else if (state.over) s = 'Game over';
  else if (!vsComputer) s = state.current === 0 ? 'South to play' : 'North to play';
  else s = state.current === 0 ? 'Your turn' : `${levelName(level)} is thinking`;
  if (turnEl.textContent !== s) turnEl.textContent = s;
}

// The bottom bar is taller on the title screen and in the tutorial, so the
// board is refitted whenever those change.
function hideTitle() {
  const was = body.classList.contains('title');
  titleShown = false;
  body.classList.remove('title');
  if (was) fitCamera();
}

function showTitle() {
  newGame((Math.random() * 1e9) | 0, true);
  titleShown = true;
  body.classList.add('title');
  fitCamera();
}

function hidePanels() {
  levelPanel.classList.add('hidden');
  codePanel.classList.add('hidden');
}

function refreshSoundBtn() {
  soundBtn.textContent = SFX.isMuted() ? 'Sound off' : 'Sound on';
  soundBtn.classList.toggle('on', !SFX.isMuted());
}
function refreshVoiceBtn() {
  voiceBtn.textContent = voiceOn ? 'Voice on' : 'Voice off';
  voiceBtn.classList.toggle('on', voiceOn);
}

function buildLevelButtons(host, blurbEl, onPick) {
  host.textContent = '';
  for (const d of E.DIFFICULTIES) {
    const b = document.createElement('button');
    b.className = 'chip' + (d.id === level ? ' on' : '');
    b.textContent = d.name;
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      markInput();
      SFX.unlock();
      SFX.click();
      setLevel(d.id);
      onPick && onPick();
    });
    host.appendChild(b);
  }
  blurbEl.textContent = E.DIFFICULTIES[levelIndex(level)].blurb;
}

function refreshLevelUI() {
  levelNameEl.textContent = levelName(level);
  buildLevelButtons(document.getElementById('start-levels'), document.getElementById('start-blurb'));
  buildLevelButtons(document.getElementById('panel-levels'), document.getElementById('panel-blurb'));
  setStoreNames();
  updateTurnText();
}

function setLevel(id) {
  if (levelIndex(id) < 0) return false;
  level = id;
  refreshLevelUI();
  return true;
}

// Result lines shared by the end card, the share text and the saved image.
function resultInfo() {
  const a = state.stores[0], b = state.stores[1];
  const opp = levelName(level);
  const w = state.winner;
  if (!vsComputer) {
    return {
      title: w === 0 ? 'South wins' : w === 1 ? 'North wins' : 'A draw',
      score: `South ${a}  ·  North ${b}`,
      share: w === 0 ? `South won ${a}-${b}` : w === 1 ? `North won ${b}-${a}` : `A draw, ${a}-${b}`,
      me: 'South', them: 'North',
    };
  }
  return {
    title: w === 0 ? 'You win!' : w === 1 ? `${opp} wins` : 'A draw',
    score: `You ${a}  ·  ${opp} ${b}`,
    share: w === 0 ? `I beat ${opp} ${a}-${b}` : w === 1 ? `${opp} beat me ${b}-${a}` : `I drew with ${opp} ${a}-${b}`,
    me: 'You', them: opp,
  };
}

function challengeCode() {
  const seed = Number.isSafeInteger(gameSeedRaw) && gameSeedRaw >= 0 ? gameSeedRaw : gameSeed >>> 0;
  return `GEBETA-${seed}-${level}`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function statsLine(p, who) {
  return `${who}: ${plural(stats.caps[p], 'capture', 'captures')} (${plural(stats.seeds[p], 'seed', 'seeds')}), ` +
    plural(stats.relays[p], 'relay', 'relays');
}

// Short and spoiler-free: the result, one symbol per capture, the code.
function shareText() {
  const info = resultInfo();
  let caps = '';
  for (const p of stats.seq) caps += p === 0 ? '🟤' : '⚪';
  return `Gebeta ገበጣ · ${info.share}\n${caps || '➖'} 🔁${stats.relays[0]}\n${challengeCode()}`;
}

function showEndCard(m) {
  const info = resultInfo();
  document.getElementById('end-title').textContent = info.title;
  document.getElementById('end-score').textContent = info.score;
  const lv = levelIndex(level);
  document.getElementById('end-opp').textContent =
    `Opponent: ${levelName(level)}, level ${lv + 1} of ${E.DIFFICULTIES.length}`;
  document.getElementById('end-stats').textContent = `${statsLine(0, info.me)}.\n${statsLine(1, info.them)}.`;
  document.getElementById('end-code').textContent = challengeCode();
  shareMsg.textContent = '';
  shareBox.classList.add('hidden');
  document.getElementById('end-share').classList.toggle('hidden', !!m.demo);
  document.getElementById('end-buttons').classList.toggle('hidden', !!m.demo);
  endCard.classList.remove('hidden');
  endCardShownAt = now();
  if (!m.demo && vsComputer) (state.winner === 1 ? SFX.lose : SFX.win)();
  else SFX.win();
  updateTurnText();
}
function hideEndCard() {
  endCard.classList.add('hidden');
  endCardShownAt = 0;
}

function onButton(id, fn) {
  document.getElementById(id).addEventListener('click', (ev) => {
    ev.stopPropagation();
    markInput();
    SFX.unlock();
    fn();
    SFX.click();
  });
}
onButton('btn-sound', () => { SFX.setMuted(!SFX.isMuted()); refreshSoundBtn(); if (SFX.isMuted() && 'speechSynthesis' in window) window.speechSynthesis.cancel(); });
onButton('btn-voice', () => {
  voiceOn = !voiceOn;
  refreshVoiceBtn();
  if (!voiceOn && 'speechSynthesis' in window) window.speechSynthesis.cancel();
});
onButton('btn-new', () => { userNewGame(); });
onButton('btn-level', () => { codePanel.classList.add('hidden'); levelPanel.classList.toggle('hidden'); });
onButton('panel-close', () => { levelPanel.classList.add('hidden'); });
onButton('end-again', () => { userNewGame(); });
onButton('end-level', () => { hideEndCard(); levelPanel.classList.remove('hidden'); });
onButton('start-learn', () => startTutorial(0));
onButton('panel-learn', () => startTutorial(0));
onButton('start-watch', () => startAttract());
onButton('panel-watch', () => startAttract());
onButton('start-code', openCodePanel);
onButton('panel-code', openCodePanel);
onButton('code-cancel', () => { codePanel.classList.add('hidden'); });
onButton('code-play', submitCode);
codeInput.addEventListener('keydown', (ev) => {
  ev.stopPropagation();
  if (ev.key === 'Enter') { ev.preventDefault(); submitCode(); }
});
onButton('end-copy', copyShare);
onButton('end-save', () => { saveImage().catch(() => {}); });
onButton('tut-back', () => { if (tut.idx > 0) stageLesson(tut.idx - 1); else finishTutorial(); });
onButton('tut-skip', () => { if (tut.idx < LESSONS.length - 1) stageLesson(tut.idx + 1); else finishTutorial(); });
onButton('tut-next', () => { if (tut.idx < LESSONS.length - 1) stageLesson(tut.idx + 1); else finishTutorial(); });
onButton('tut-exit', () => finishTutorial());
for (const el of [levelPanel, endCard, codePanel, document.getElementById('start'), document.getElementById('tut')]) {
  el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  el.addEventListener('pointerup', (ev) => { ev.stopPropagation(); SFX.unlock(); });
}
document.getElementById('top').addEventListener('pointerdown', (ev) => ev.stopPropagation());
document.getElementById('top').addEventListener('pointerup', (ev) => { ev.stopPropagation(); SFX.unlock(); });

function userNewGame() {
  if (attractOn) stopAttract();
  exitTutorial();
  hideTitle();
  hidePanels();
  newGame((Math.random() * 1e9) | 0, true);
}

refreshSoundBtn();
refreshVoiceBtn();
refreshLevelUI();

// =================================================================== tutorial

// Each lesson is a staged position the player solves with one tap. The board
// totals 36 seeds with the stores, like a real game.
const LESSONS = [
  {
    title: 'Your first move',
    board: [0, 3, 1, 1, 2, 0, 3, 3, 3, 3, 3, 3], stores: [5, 6], target: 1,
    ask: 'Your pits are the near row. Tap the glowing pit to lift its seeds and sow them.',
    hint: 'For this lesson, tap the glowing pit.',
    explain: () => 'You lifted all 3 seeds and dropped one into each following pit, anticlockwise. ' +
      'The last landed on seeds, but the pit after it was empty, so your turn ended.',
  },
  {
    title: 'A relay',
    board: [2, 1, 1, 2, 1, 1, 0, 3, 3, 3, 3, 3], stores: [6, 7], target: 0,
    ask: 'Tap the glowing pit and watch where its last seed lands.',
    hint: 'That pit would not show a relay. Tap the glowing pit.',
    explain: () => 'Your last seed landed in a pit that already had seeds, so you picked up the next ' +
      'pit and kept sowing: a relay. It stopped when the next pit was empty.',
  },
  {
    title: 'A capture',
    board: [1, 2, 1, 2, 1, 0, 5, 2, 2, 2, 2, 2], stores: [7, 7], target: 3,
    ask: 'Tap the glowing pit. Its last seed will fall into an empty pit.',
    hint: 'That pit would not capture. Tap the glowing pit.',
    explain: (r) => `Your last seed fell into an empty pit, so you captured the next pit: ` +
      `${r.captured} seeds into your basket. A capture ends your turn.`,
  },
  {
    title: 'Finishing a game',
    board: [2, 1, 2, 1, 1, 0, 4, 0, 0, 0, 0, 0], stores: [13, 12], target: 4,
    ask: 'Their row has one pit left. Tap the glowing pit to capture it and empty their row.',
    hint: 'Tap the glowing pit: it captures their last seeds.',
    explain: () => `Their row is empty, so the game is over and you take every seed left on the board. ` +
      `Bigger basket wins: you win ${state.stores[0]} to ${state.stores[1]}!`,
  },
];
const tutGlow = new Int8Array(12); // 1 tap here, 2 path, 3 capture
const tutStepEl = document.getElementById('tut-step');
const tutTextEl = document.getElementById('tut-text');
const tutHintEl = document.getElementById('tut-hint');
const tutNextBtn = document.getElementById('tut-next');

function startTutorial(idx) {
  if (attractOn) stopAttract();
  hidePanels();
  hideTitle();
  tut.on = true;
  body.classList.add('tutorial');
  stageLesson(idx);
  fitCamera();
}

function stageLesson(idx) {
  const L = LESSONS[idx];
  tut.idx = idx;
  tut.phase = 'wait';
  tut.move = null;
  newGame(7000 + idx, false);
  for (let i = 0; i < 12; i++) state.board[i] = L.board[i];
  state.stores[0] = L.stores[0];
  state.stores[1] = L.stores[1];
  snapDisplay();
  setStoreNames();
  tutStepEl.textContent = `Lesson ${idx + 1} of ${LESSONS.length} · ${L.title}`;
  tutTextEl.textContent = L.ask;
  tutHintEl.textContent = '';
  tutNextBtn.classList.add('hidden');
  tutNextBtn.textContent = idx < LESSONS.length - 1 ? 'Next' : 'Finish';
  tutGlow.fill(0);
  tutGlow[L.target] = 1;
  setMarks([{ pit: L.target, text: 'Tap here', cls: 'tap' }]);
}

// Leaves the tutorial UI; the caller decides which game comes next.
function exitTutorial() {
  if (!tut.on) return;
  tut.on = false;
  tut.move = null;
  body.classList.remove('tutorial');
  tutGlow.fill(0);
  setMarks([]);
  setStoreNames();
  fitCamera();
}

function finishTutorial() {
  exitTutorial();
  hidePanels();
  showTitle();
}

function tutHint(text) {
  tutHintEl.textContent = text;
  tutHintEl.classList.remove('flash');
  void tutHintEl.offsetWidth;
  tutHintEl.classList.add('flash');
}

// Wrong taps only get a hint; nothing on the board changes.
function tutTap(pit) {
  const L = LESSONS[tut.idx];
  if (tut.phase === 'anim') { tutHint('Watch the seeds land first.'); return; }
  if (tut.phase === 'done') {
    tutHint(tut.idx < LESSONS.length - 1 ? 'Press Next for the next lesson.' : 'Press Finish to play a real game.');
    return;
  }
  if (pit !== L.target) {
    if (E.ownerOf(pit) !== 0) tutHint('That pit is in the far row, your opponent\'s. Tap the glowing pit.');
    else if (state.board[pit] === 0) tutHint('That pit is empty, so there is nothing to sow. Tap the glowing pit.');
    else tutHint(L.hint);
    return;
  }
  tutGlow.fill(0);
  setMarks([]);
  tutHintEl.textContent = '';
  tut.phase = 'anim';
  if (!doPlay(pit, false)) { stageLesson(tut.idx); return; }
  tut.move = lastMove;
  tutTextEl.textContent = 'Watch the seeds…';
}

// Tags on the board for what the move did, read from its trace.
function tutExplain() {
  const m = tut.move;
  tut.phase = 'done';
  tutGlow.fill(0);
  if (!m) return;
  const marks = [];
  const tag = (pit, text, cls, glow) => {
    if (marks.length < MARKS && !marks.some((x) => x.pit === pit)) marks.push({ pit, text, cls });
    if (glow > tutGlow[pit]) tutGlow[pit] = glow;
  };
  let lastSow = -1;
  if (m.result.relays === 0) tag(m.pit, 'start', '', 2);
  for (const e of m.trace) {
    if (e.t === 'sow') lastSow = e.pit;
    else if (e.t === 'pick' && e.relay) {
      tag(lastSow, 'lands on seeds', '', 2);
      tag(e.pit, 'relay: pick up', '', 2);
    } else if (e.t === 'cap') {
      tag(lastSow, 'was empty', '', 2);
      tag(e.pit, `captured ${e.n}`, 'take', 3);
    }
  }
  if (!m.result.captureEvent && lastSow >= 0) {
    tag(lastSow, 'last seed', '', 2);
    tag((lastSow + 1) % 12, 'empty: stop', '', 2);
  }
  setMarks(marks);
  tutTextEl.textContent = LESSONS[tut.idx].explain(m.result);
  tutHintEl.textContent = '';
  tutNextBtn.classList.remove('hidden');
}

// =================================================================== share and challenges

const CODE_RE = /^\s*GEBETA-(\d{1,15})-([a-z]+)\s*$/i;
function parseCode(text) {
  const m = CODE_RE.exec(String(text || ''));
  if (!m) return null;
  const id = m[2].toLowerCase();
  if (levelIndex(id) < 0) return null;
  return { seed: Number(m[1]), level: id };
}

function startChallenge(c) {
  if (attractOn) stopAttract();
  exitTutorial();
  hidePanels();
  hideTitle();
  setLevel(c.level);
  newGame(c.seed, true);
  captionEl.textContent = `Challenge: game ${c.seed} against ${levelName(c.level)}. Your move.`;
  captionEl.classList.remove('fade');
  captionTimer = now() + 6000;
}

function openCodePanel() {
  levelPanel.classList.add('hidden');
  codePanel.classList.remove('hidden');
  document.getElementById('code-error').textContent = '';
  codeInput.focus();
}

function submitCode() {
  const c = parseCode(codeInput.value);
  if (!c) {
    document.getElementById('code-error').textContent = 'That code doesn\'t look right. It reads like GEBETA-12345-elder.';
    return;
  }
  codeInput.blur();
  startChallenge(c);
}

function copyShare() {
  const text = shareText();
  shareBox.value = text;
  const fallback = () => {
    shareBox.classList.remove('hidden');
    shareBox.focus();
    shareBox.select();
    shareMsg.textContent = 'Copying was blocked. The text is selected below: copy it from there.';
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        shareBox.classList.add('hidden');
        shareMsg.textContent = 'Copied! Paste it to a friend.';
      }, fallback);
    } else fallback();
  } catch (e) {
    fallback();
  }
}

let tibebImg = null;
function loadTibeb() {
  return new Promise((resolve) => {
    if (tibebImg) { resolve(tibebImg); return; }
    const im = new Image();
    im.onload = () => { tibebImg = im; resolve(im); };
    im.onerror = () => resolve(null);
    im.src = tibebURL;
  });
}

// Draws the end card on a canvas and downloads it as a PNG.
async function saveImage() {
  const W = 1200, H = 630;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return;
  try {
    if (document.fonts && document.fonts.load) await document.fonts.load('600 64px "Noto Sans Ethiopic"', 'ገበጣ');
  } catch (e) { /* draw with what is loaded */ }
  const band = await loadTibeb();
  const info = resultInfo();
  const code = challengeCode();

  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#4a2e19');
  bg.addColorStop(1, '#1f130b');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // a little wood grain
  const rnd = E.mulberry32(gameSeed);
  g.lineWidth = 2;
  for (let k = 0; k < 70; k++) {
    const y = rnd() * H;
    g.strokeStyle = `rgba(${rnd() < 0.5 ? '255,220,170' : '0,0,0'},${(0.03 + rnd() * 0.05).toFixed(3)})`;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(W * 0.3, y + (rnd() - 0.5) * 30, W * 0.7, y + (rnd() - 0.5) * 30, W, y + (rnd() - 0.5) * 20);
    g.stroke();
  }

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  const latin = '72px Georgia, "Times New Roman", serif';
  const geez = '600 64px "Noto Sans Ethiopic", sans-serif';
  g.font = latin;
  const w1 = g.measureText('Gebeta').width;
  g.font = geez;
  const w2 = g.measureText('ገበጣ').width;
  let x = (W - w1 - 28 - w2) / 2;
  g.font = latin;
  g.fillStyle = '#fbeedb';
  g.fillText('Gebeta', x, 122);
  g.font = geez;
  g.fillStyle = '#f2b45c';
  g.fillText('ገበጣ', x + w1 + 28, 122);

  // the one tibeb band
  const by = 160, bh = 28;
  g.fillStyle = '#f3ecdc';
  g.fillRect(0, by - 2, W, bh + 4);
  if (band) {
    g.imageSmoothingEnabled = false;
    const bw = band.width * (bh / band.height);
    for (let bx = 0; bx < W; bx += bw) g.drawImage(band, bx, by, bw, bh);
  }

  g.textAlign = 'center';
  g.fillStyle = '#fbeedb';
  g.font = '64px Georgia, "Times New Roman", serif';
  g.fillText(info.title, W / 2, 292);
  g.font = '600 42px system-ui, "Segoe UI", Roboto, Arial, sans-serif';
  g.fillText(info.score.replace(/\s+·\s+/, '   ·   '), W / 2, 360);
  g.fillStyle = '#d9c4a3';
  g.font = '28px system-ui, "Segoe UI", Roboto, Arial, sans-serif';
  g.fillText(`Opponent: ${levelName(level)}, level ${levelIndex(level) + 1} of ${E.DIFFICULTIES.length}`, W / 2, 418);
  g.fillText(`${statsLine(0, info.me)}   ·   ${statsLine(1, info.them)}`, W / 2, 462);
  g.fillStyle = '#f2b45c';
  g.font = '26px system-ui, "Segoe UI", Roboto, Arial, sans-serif';
  g.fillText('Play the same game: enter this challenge code', W / 2, 534);
  g.fillStyle = '#ffe2b4';
  g.font = '600 40px ui-monospace, Menlo, Consolas, monospace';
  g.fillText(code, W / 2, 584);

  c.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${code}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    shareMsg.textContent = 'Image saved.';
  }, 'image/png');
}

// =================================================================== input

let hoverPit = -1;
let pressPit = -1;
let pressId = -1;

function markInput() {
  userTouched = true;
}

const pitXY = [];
for (let i = 0; i < 12; i++) pitXY.push({ x: 0, y: 0 });
const pitWorld = [];
for (let i = 0; i < 12; i++) { const [x, z] = S.pitXZ(i); pitWorld.push(new THREE.Vector3(x, -0.1, z)); }

function updatePitScreen() {
  for (let i = 0; i < 12; i++) project(pitWorld[i], pitXY[i]);
}

function pickPit(x, y) {
  camera.updateMatrixWorld();
  updatePitScreen();
  let best = -1, bd = Infinity;
  for (let i = 0; i < 12; i++) {
    const dx = x - pitXY[i].x, dy = y - pitXY[i].y;
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) return -1;
  // accept within a bit more than half the local spacing
  const nb = best % 6 === 5 ? best - 1 : best + 1;
  const sp = Math.hypot(pitXY[nb].x - pitXY[best].x, pitXY[nb].y - pitXY[best].y);
  return Math.sqrt(bd) <= Math.max(24, sp * 0.62) ? best : -1;
}

function canHumanPlay(pit) {
  if (tut.on) return tut.phase === 'wait' && pit === LESSONS[tut.idx].target;
  if (attractOn || state.over) return false;
  if (vsComputer && state.current !== 0) return false;
  return E.ownerOf(pit) === state.current && state.board[pit] > 0;
}

function tapPit(pit) {
  markInput();
  if (tut.on) { tutTap(pit); return; }
  if (attractOn) {
    stopAttract();
    hideTitle();
    newGame((Math.random() * 1e9) | 0, true);
    return;
  }
  if (titleShown) hideTitle();
  if (vsComputer && state.current !== 0) return;
  if (E.ownerOf(pit) !== state.current) return;
  doPlay(pit, false);
}

canvas.addEventListener('pointerdown', (ev) => {
  markInput();
  levelPanel.classList.add('hidden');
  pressPit = pickPit(ev.clientX, ev.clientY);
  pressId = ev.pointerId;
  if (pressPit < 0 && attractOn) { pressPit = -2; }
  if (ev.pointerType !== 'mouse' && pressPit >= 0 && canHumanPlay(pressPit)) hoverPit = pressPit;
  ev.preventDefault();
});
canvas.addEventListener('pointerup', (ev) => {
  SFX.unlock();
  const p = pickPit(ev.clientX, ev.clientY);
  const was = pressPit;
  pressPit = -1;
  if (ev.pointerType !== 'mouse') hoverPit = -1;
  if (was === -2 && attractOn) { tapPit(0); return; }
  if (was >= 0 && (p === was || ev.pointerId !== pressId || p < 0)) tapPit(was);
});
canvas.addEventListener('pointercancel', () => { pressPit = -1; hoverPit = -1; });
canvas.addEventListener('pointermove', (ev) => {
  if (ev.pointerType === 'mouse') {
    const p = pickPit(ev.clientX, ev.clientY);
    hoverPit = p >= 0 && canHumanPlay(p) ? p : -1;
    canvas.style.cursor = hoverPit >= 0 ? 'pointer' : 'default';
  }
});
canvas.addEventListener('pointerleave', () => { if (pressPit < 0) hoverPit = -1; });
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
document.addEventListener('touchmove', (ev) => ev.preventDefault(), { passive: false });
window.addEventListener('keydown', (ev) => {
  markInput();
  SFX.unlock();
  if (attractOn && (ev.key === 'Enter' || ev.key === ' ')) { stopAttract(); hideTitle(); newGame((Math.random() * 1e9) | 0, true); }
});

// =================================================================== rings: legal glow and preview

let glowStore = -1;
let glowStoreT = 0;
let shownPreview = -2;
const GLOW_LEGAL = new THREE.Color(0xffbf66);
const GLOW_DROP = new THREE.Color(0xfff0c8);
const GLOW_TAKE = new THREE.Color(0xff8a5c);

function hideRings() {
  for (const r of world.rings) { r.visible = false; r.material.opacity = 0; }
  shownPreview = -2;
  for (let i = 0; i < 12; i++) labelEls[i].classList.remove('ghost', 'take');
}

function updateRings(t) {
  const humanTurn = !attractOn && !state.over && (!vsComputer || state.current === 0);
  const preview = humanTurn && hoverPit >= 0 && canHumanPlay(hoverPit) ? hoverPit : -1;
  if (preview !== shownPreview) {
    for (let i = 0; i < 12; i++) labelEls[i].classList.remove('ghost', 'take');
    if (preview >= 0) {
      const pv = E.previewMove(state.board, state.stores, state.current, preview);
      for (let i = 0; i < 12; i++) {
        const d = pv.drops[i];
        if (i === pv.capPit && pv.captured > 0) {
          labelGhost[i].textContent = `take ${pv.captured}`;
          labelEls[i].classList.add('ghost', 'take');
        } else if (d > 0) {
          labelGhost[i].textContent = `+${d}`;
          labelEls[i].classList.add('ghost');
        }
        world.rings[i].userData.drop = d;
        world.rings[i].userData.take = i === pv.capPit && pv.captured > 0 ? 1 : 0;
      }
    }
    shownPreview = preview;
  }
  const pulse = 0.5 + 0.5 * Math.sin(t * 0.004);
  for (let i = 0; i < 14; i++) {
    const r = world.rings[i];
    let o = 0;
    let c = GLOW_LEGAL;
    if (i < 12) {
      if (preview >= 0) {
        if (r.userData.take) { o = 0.7; c = GLOW_TAKE; }
        else if (i === preview) { o = 0.75; c = GLOW_LEGAL; }
        else if (r.userData.drop > 0) { o = Math.min(0.65, 0.25 + 0.12 * r.userData.drop); c = GLOW_DROP; }
      } else if (tut.on) {
        const g = tutGlow[i];
        if (g === 1) o = 0.3 + 0.3 * pulse;
        else if (g === 2) { o = 0.5; c = GLOW_DROP; }
        else if (g === 3) { o = 0.7; c = GLOW_TAKE; }
      } else if (humanTurn && E.ownerOf(i) === state.current && state.board[i] > 0) {
        o = 0.17 + 0.14 * pulse;
      }
    } else if (glowStore === i - 12 && glowStoreT > 0) {
      o = glowStoreT * 0.9;
      c = GLOW_LEGAL;
    }
    if (o > 0.005) {
      r.visible = true;
      r.material.opacity = o;
      r.material.color.copy(c);
    } else if (r.visible) {
      r.visible = false;
    }
  }
}

// =================================================================== camera

let viewW = window.innerWidth, viewH = window.innerHeight;
let portrait = false;
const pose = { target: new THREE.Vector3(), dir: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), dist: 14 };
const fitPts = [];
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  fitPts.push(new THREE.Vector3(sx * (S.HX + 0.05), 0.1, sz * (S.HZ + 0.62)));
  fitPts.push(new THREE.Vector3(sx * (S.HX + 0.05), -S.BOARD_T, sz * (S.HZ + 0.05)));
}

function layoutMode() {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  portrait = viewW / viewH < 0.95;
  body.classList.toggle('portrait', portrait);
  body.classList.toggle('short', !portrait && viewH < 520);
}

function fitCamera() {
  layoutMode();
  camera.aspect = viewW / viewH;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  const topH = document.getElementById('top').getBoundingClientRect().height;
  const botH = document.getElementById('bottom').getBoundingClientRect().height;
  if (portrait) {
    const a = THREE.MathUtils.degToRad(13);
    pose.dir.set(-Math.sin(a), Math.cos(a), 0);
    pose.up.set(1, 0, 0);
    camera.fov = 30;
  } else {
    const a = THREE.MathUtils.degToRad(44);
    pose.dir.set(0, Math.sin(a), Math.cos(a));
    pose.up.set(0, 1, 0);
    camera.fov = 30;
  }
  camera.updateProjectionMatrix();
  pose.target.set(0, -0.1, portrait ? 0 : 0.05);
  const freeH = Math.max(120, viewH - topH - botH - 16);
  const xl = portrait ? (viewW - 56) / viewW : Math.min(0.84, (viewW - 40) / viewW);
  const yl = freeH / viewH;
  let lo = 4, hi = 80;
  for (let it = 0; it < 30; it++) {
    const d = (lo + hi) / 2;
    placeCamera(pose.target, pose.dir, d, pose.up, 0, 0);
    let ok = true;
    let minY = Infinity, maxY = -Infinity;
    for (const p of fitPts) {
      projV.copy(p).project(camera);
      if (Math.abs(projV.x) > xl) ok = false;
      if (projV.y < minY) minY = projV.y;
      if (projV.y > maxY) maxY = projV.y;
    }
    if (maxY - minY > 2 * yl) ok = false;
    if (ok) hi = d; else lo = d;
  }
  pose.dist = hi;
  // centre the board vertically in the free band between the bars, including
  // the asymmetry of the perspective
  placeCamera(pose.target, pose.dir, pose.dist, pose.up, 0, 0);
  let minY = Infinity, maxY = -Infinity;
  for (const p of fitPts) {
    projV.copy(p).project(camera);
    minY = Math.min(minY, projV.y);
    maxY = Math.max(maxY, projV.y);
  }
  const midNdc = (minY + maxY) / 2;                 // where the board centre is
  const wantPx = topH + 8 + freeH / 2;              // where it should be
  const havePx = (1 - midNdc) * 0.5 * viewH;
  viewOffsetY = havePx - wantPx;
  camera.setViewOffset(viewW, viewH, 0, viewOffsetY, viewW, viewH);
  camera.updateProjectionMatrix();
  if (renderer) renderer.setSize(viewW, viewH, false);
  camDirty = true;
}
let viewOffsetY = 0;
let camDirty = true;

const camPos = new THREE.Vector3();
function placeCamera(target, dir, dist, up, shakeX, shakeY) {
  camPos.copy(dir).multiplyScalar(dist).add(target);
  camera.position.copy(camPos);
  camera.up.copy(up);
  camera.lookAt(target);
  if (shakeX || shakeY) {
    camera.position.x += shakeX;
    camera.position.y += shakeY;
  }
  camera.updateMatrixWorld();
}

// live camera values, eased toward the pose
const camT = new THREE.Vector3();
const camDir = new THREE.Vector3();
let camDist = 14;
let pushSign = 0;
let shake = 0;
const introStart = now();
const INTRO_MS = reducedMotion ? 0 : 3400;
const introDir = new THREE.Vector3();

function updateCamera(t, dt) {
  // gentle push toward the row whose turn it is
  const want = reducedMotion ? 0 : (state.over || attractOn) ? 0 : state.current === 0 ? 1 : -1;
  pushSign += (want - pushSign) * Math.min(1, dt * 1.5);
  tmpV.copy(pose.target);
  tmpV.z += pushSign * 0.09;
  let dist = pose.dist * (1 - Math.abs(pushSign) * 0.012);
  const k = Math.min(1, dt * 3);
  if (reducedMotion) {
    camT.copy(pose.target); camDir.copy(pose.dir); camDist = pose.dist;
  } else {
    const ip = apiTouched || userTouched ? 1 : Math.min(1, (t - introStart) / INTRO_MS);
    if (ip < 1) {
      // slow establishing move: from high and turned, settling onto the board
      const e = 1 - Math.pow(1 - ip, 3);
      introDir.copy(pose.dir);
      const swing = (1 - e) * 0.55;
      introDir.applyAxisAngle(tmpV2.set(0, 1, 0), swing);
      introDir.y += (1 - e) * 0.6;
      introDir.normalize();
      camDir.copy(introDir);
      camDist = dist * (1 + (1 - e) * 0.5);
      camT.copy(tmpV);
    } else {
      camT.lerp(tmpV, k);
      camDir.lerp(pose.dir, k).normalize();
      camDist += (dist - camDist) * k;
    }
  }
  let sx = 0, sy = 0;
  if (shake > 0.001 && !reducedMotion) {
    sx = Math.sin(t * 0.053) * shake * 0.05;
    sy = Math.sin(t * 0.067) * shake * 0.035;
    shake *= Math.exp(-dt * 6);
  } else shake = 0;
  placeCamera(camT, camDir, camDist, pose.up, sx, sy);
}

// detect camera movement to reposition labels only when needed
const lastCam = new Float32Array(16);
function cameraMoved() {
  const e = camera.matrixWorld.elements;
  let moved = camDirty;
  for (let i = 0; i < 16; i++) {
    if (Math.abs(e[i] - lastCam[i]) > 1e-5) { moved = true; lastCam[i] = e[i]; }
  }
  camDirty = false;
  return moved;
}

window.addEventListener('resize', () => { fitCamera(); });

// =================================================================== main loop

let lastT = now();
let frameAcc = 0;
let frameCount = 0;

function frame() {
  requestAnimationFrame(frame);
  const t = now();
  const dt = Math.min(0.25, (t - lastT) / 1000);
  lastT = t;

  const spd = queueSpeed();
  const dtA = dt * 1000 * spd;
  stepOps(dtA);
  updateFlights(dtA);
  // the hand glides after the sowing
  handPos.lerp(handTarget, Math.min(1, dt * 12 * spd));

  checkCommentDeadlines(t);
  if (captionTimer && t > captionTimer) { captionEl.classList.add('fade'); captionTimer = 0; }

  if (aiPending && t >= aiEarliest && !animBusy()) runAi(gameToken);
  demoTick(t);

  // safety net: when nothing is pending, the display must equal the state
  if (!animBusy() && !displayMatchesState()) snapDisplay();

  if (glowStoreT > 0) glowStoreT = Math.max(0, glowStoreT - dt * 1.6);
  updateRings(t);
  updatePuff(dt);
  world.updateSmoke(t / 1000);
  updateTurnText();

  updateCamera(t, dt);
  writeSeedMatrices(t);
  flushLabels();
  if (cameraMoved()) placeLabels();
  // a lesson explains itself once the board has caught up with the move
  if (tut.on && tut.phase === 'anim' && displayIdle()) tutExplain();

  if (renderer) {
    frameNo++;
    if (shadowDirty && (!LOW || frameNo % 3 === 0)) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    renderer.render(scene, camera);
    adaptQuality(dt);
  }
}

// Software rendering: lower the resolution until the frame rate holds.
function adaptQuality(dt) {
  frameAcc += dt;
  frameCount++;
  if (frameAcc < 1.2) return;
  const avg = frameAcc / frameCount;
  frameAcc = 0;
  frameCount = 0;
  window.__gebetaFps = Math.round(1 / avg);
  let next = dpr;
  if (avg > 0.034 && dpr > 0.5) next = Math.max(0.5, dpr * 0.85);
  else if (avg < 0.012 && dpr < MAX_DPR && LOW) next = Math.min(MAX_DPR, dpr * 1.1);
  if (Math.abs(next - dpr) > 0.01) {
    dpr = next;
    renderer.setPixelRatio(dpr);
    renderer.setSize(viewW, viewH, false);
  }
}

// =================================================================== API

const api = {
  get state() { apiTouched = true; return state; },
  legalMoves() { apiTouched = true; return state.over ? [] : E.legalMovesOf(state.board, state.current); },
  play(pit) {
    apiTouched = true;
    if (tut.on && E.playOn(clonePlain(state), pit, null)) exitTutorial();
    return doPlay(pit, attractOn);
  },
  reset(seed, opts) {
    apiTouched = true;
    if (attractOn) stopAttract();
    exitTutorial();
    hideTitle();
    hidePanels();
    const vs = !(opts && opts.vsComputer === false);
    newGame(Number.isFinite(seed) ? Math.floor(seed) : 1, vs);
    return true;
  },
  pitScreenPos(pit) {
    apiTouched = true;
    camera.updateMatrixWorld();
    const out = { x: 0, y: 0 };
    if (!(pit >= 0 && pit < 12)) return out;
    project(pitWorld[pit], out);
    return out;
  },
  renderedCounts() {
    apiTouched = true;
    const board = [];
    for (let i = 0; i < 12; i++) board.push(Number(labelNum[i].textContent));
    return { board, stores: [Number(labelNum[12].textContent), Number(labelNum[13].textContent)] };
  },
  idle() {
    apiTouched = true;
    if (aiPending && !attractOn) return false;
    return displayIdle();
  },
  difficulties: E.DIFFICULTIES.map((d) => ({ id: d.id, name: d.name, blurb: d.blurb })),
  setDifficulty(id) {
    apiTouched = true;
    return setLevel(id);
  },
  aiMove() {
    apiTouched = true;
    return computeAiMove();
  },
  attract(on) {
    apiTouched = true;
    if (on) startAttract(); else if (attractOn) { stopAttract(); newGame(attractSeed++, true); }
    return true;
  },
};
function displayIdle() {
  return !animBusy() && !labelDirtyAny() && displayMatchesState();
}
function clonePlain(s) {
  return { board: s.board.slice(), stores: s.stores.slice(), current: s.current, over: s.over, winner: s.winner };
}
function labelDirtyAny() {
  for (let i = 0; i < 14; i++) if (labelDirty[i]) return true;
  return false;
}
window.__game = api;

// =================================================================== start

snapDisplay();
flushLabels();
setStoreNames();
fitCamera();
camT.copy(pose.target);
camDir.copy(pose.dir);
camDist = pose.dist;
updateCamera(now(), 0);
placeLabels();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fitCamera(); });
requestAnimationFrame(frame);

// index.html?challenge=GEBETA-<seed>-<levelId> starts that exact game.
{
  const q = new URLSearchParams(location.search).get('challenge');
  if (q) {
    const c = parseCode(q);
    if (c) startChallenge(c);
  }
}

// After 30 s untouched on the title screen, the demo starts by itself.
setTimeout(() => {
  if (!userTouched && !apiTouched && titleShown && !attractOn) startAttract();
}, 30000);
