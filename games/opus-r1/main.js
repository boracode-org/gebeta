// Gebeta: scene, animation timeline, input, commentary, computer players and the test API.
import * as THREE from './vendor/three.module.min.js';
import * as E from './engine.js';
import * as A from './art.js';
import { Sound, Voice } from './audio.js';
import { line } from './commentary.js';
import { LESSONS } from './lessons.js';
import * as S from './share.js';

const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const $ = (id) => document.getElementById(id);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// Timings in animation milliseconds at normal speed.
const T = {
  SEED: 115, FLIGHT: 240, LIFT: 260, BEAT: 220, BOUNCE: 230,
  CAP_PRE: 130, CAP_LIFT: 220, CAP_PAUSE: 150, CAP_FLY: 460,
  SWEEP_GAP: 170, SWEEP_FLY: 520, END: 320,
};
const BASE_SCALE = reduceMotion ? 1.7 : 1;
const HAND_Y = 0.72;
const FLOOR_Y = -A.BOARD.T - 0.03 - 1.0;

// ================================================================ renderer and scene
// Software rasterisers (SwiftShader, llvmpipe) get a lighter setup: no MSAA, a coarser board mesh,
// shadows refreshed only when the pebbles are at rest.
function detectSoftware() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    let r = String(gl.getParameter(gl.RENDERER) || '');
    if (!/swiftshader|llvmpipe|softpipe|software/i.test(r)) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) r = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    }
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(r);
  } catch (e) { return false; }
}
const SOFT = /quality=high/.test(location.search) ? false : detectSoftware();
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !SOFT, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = SOFT ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x24160d);
scene.fog = new THREE.Fog(0x24160d, 17, 36);
const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 80);

// Late-afternoon sun through a doorway, warm bounce from the earthen floor.
const sun = new THREE.DirectionalLight(0xffd3a1, 2.4);
sun.position.set(-6, 9, -4.5);
sun.castShadow = true;
sun.shadow.mapSize.set(SOFT ? 1024 : 2048, SOFT ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 5.5, bottom: -5.5, near: 1, far: 26 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = SOFT ? 0.05 : 0.025;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xfff0dc, 0x6a4c36, 1.25));
const fill = new THREE.PointLight(0xff9a55, 5, 16, 2);
fill.position.set(4, 3, 4.5);
scene.add(fill);

// ---------------------------------------------------------------- board
const boardTex = A.buildBoardTextures();
const boardGeo = A.buildBoardGeometry(SOFT ? 120 : 300);
const woodMat = new THREE.MeshStandardMaterial({
  map: boardTex.map, roughnessMap: boardTex.roughnessMap, bumpMap: boardTex.bumpMap,
  bumpScale: 1.6, roughness: 1, metalness: 0,
});
const bodyMat = new THREE.MeshStandardMaterial({ map: boardTex.map, color: 0xcfb9a2, roughness: 0.85, metalness: 0 });
const boardTop = new THREE.Mesh(boardGeo.top, woodMat);
boardTop.receiveShadow = true; boardTop.castShadow = true;
const boardBody = new THREE.Mesh(boardGeo.body, bodyMat);
boardBody.receiveShadow = true; boardBody.castShadow = true;
scene.add(boardTop, boardBody);

// ---------------------------------------------------------------- room: rekebot table, floor, walls, props
const tableMat = new THREE.MeshStandardMaterial({ map: A.tableTexture(), roughness: 0.8 });
const table = A.buildTable(tableMat);
table.position.y = -A.BOARD.T - 0.03;
scene.add(table);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(44, 44), new THREE.MeshStandardMaterial({ map: A.floorTexture(), roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR_Y; floor.receiveShadow = true;
scene.add(floor);
const wallMat = new THREE.MeshStandardMaterial({ map: A.wallTexture(), roughness: 0.95 });
const wallBack = new THREE.Mesh(new THREE.PlaneGeometry(44, 12), wallMat);
wallBack.position.set(0, FLOOR_Y + 6, -9); scene.add(wallBack);
const wallEnd = new THREE.Mesh(new THREE.PlaneGeometry(44, 12), wallMat);
wallEnd.rotation.y = -Math.PI / 2; wallEnd.position.set(12, FLOOR_Y + 6, 0); scene.add(wallEnd);

const jebena = A.buildJebena(); jebena.scale.setScalar(0.95); scene.add(jebena);
const cups = A.buildCups(); scene.add(cups);
const grass = A.buildGrass(520, [10, 7], (x, z) => Math.abs(x) < 5.3 && Math.abs(z) < 2.15);
grass.position.y = FLOOR_Y; scene.add(grass);

// ---------------------------------------------------------------- pebbles (instanced)
const CAP = 48;
const NGEO = 4;
const seedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
const seedMeshes = [];
for (let k = 0; k < NGEO; k++) {
  const m = new THREE.InstancedMesh(A.pebbleGeometry(300 + k * 7), seedMat, CAP / NGEO);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  seedMeshes.push(m); scene.add(m);
}
const sBaseQ = [], sAxis = [], sScale = [];
{
  const r = E.mulberry32(4242);
  const c = new THREE.Color(), e = new THREE.Euler();
  for (let i = 0; i < CAP; i++) {
    e.set(r() * 0.5 - 0.25, r() * Math.PI * 2, r() * 0.5 - 0.25);
    sBaseQ.push(new THREE.Quaternion().setFromEuler(e));
    sAxis.push(new THREE.Vector3(r() - 0.5, r() * 0.3, r() - 0.5).normalize());
    const k = 0.88 + r() * 0.28;
    sScale.push(new THREE.Vector3(k * (0.92 + r() * 0.16), k * (0.9 + r() * 0.2), k * (0.92 + r() * 0.16)));
    c.setHex(A.PEBBLE_TONES[Math.floor(r() * A.PEBBLE_TONES.length)]);
    c.offsetHSL((r() - 0.5) * 0.03, (r() - 0.5) * 0.08, (r() - 0.5) * 0.08);
    seedMeshes[i % NGEO].setColorAt(i >> 2, c);
  }
  for (const m of seedMeshes) m.instanceColor.needsUpdate = true;
}
const sPos = new Float32Array(CAP * 3), sFrom = new Float32Array(CAP * 3), sTo = new Float32Array(CAP * 3);
const sT0 = new Float64Array(CAP), sDur = new Float32Array(CAP), sArc = new Float32Array(CAP);
const sMode = new Uint8Array(CAP); // 0 rest, 1 flying to a point, 2 flying into the hand, 3 in the hand
const sLand = new Float64Array(CAP).fill(-1e9);
const sBounce = new Uint8Array(CAP), sVis = new Uint8Array(CAP), sDirty = new Uint8Array(CAP).fill(1);
const sAng0 = new Float32Array(CAP), sAng1 = new Float32Array(CAP), sHandK = new Uint8Array(CAP);
const sLaunches = new Uint16Array(CAP);
const HOX = new Float32Array(CAP), HOY = new Float32Array(CAP), HOZ = new Float32Array(CAP);
for (let k = 0; k < CAP; k++) {
  const a = k * 2.399, rr = 0.075 * Math.sqrt(k);
  HOX[k] = Math.cos(a) * rr; HOZ[k] = Math.sin(a) * rr; HOY[k] = -0.035 * Math.sqrt(k) + (k % 3) * 0.03;
}

const pitSlotPos = [], storeSlotPos = [];
for (let i = 0; i < 12; i++) pitSlotPos.push(A.pitSlots(i, 30));
for (let p = 0; p < 2; p++) storeSlotPos.push(A.storeSlots(p, 40));
const pitCentres = [];
for (let i = 0; i < 12; i++) pitCentres.push(A.pitCenter(i, new THREE.Vector3()));

function slotFor(list, k, out) {
  const s = list[k % list.length];
  out[0] = s.x; out[1] = s.y + 0.12 * Math.floor(k / list.length); out[2] = s.z;
}

// ---------------------------------------------------------------- pit glow rings, dust
const ringGeo = new THREE.RingGeometry(A.BOARD.pitR * 1.0, A.BOARD.pitR * 1.1, 48);
ringGeo.rotateX(-Math.PI / 2);
const rings = [];
for (let i = 0; i < 12; i++) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.set(pitCentres[i].x, 0.012, pitCentres[i].z);
  m.renderOrder = 2; m.visible = false;
  rings.push(m); scene.add(m);
}
const ringMode = new Uint8Array(12); // preview: 0 none, 1 receives, 2 relay, 3 captured, 4 origin
const RING_COL = [0xffc070, 0xffd9a0, 0xffa640, 0xff7a55, 0xfff0d0];

const DUSTN = 32;
const dustPos = new Float32Array(DUSTN * 3), dustVel = new Float32Array(DUSTN * 3);
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dustMat = new THREE.PointsMaterial({ size: 0.32, map: A.dustTexture(), transparent: true, depthWrite: false, opacity: 0, color: 0xead2ae });
const dust = new THREE.Points(dustGeo, dustMat);
dust.frustumCulled = false; dust.visible = false;
scene.add(dust);
let dustT = 1e9;

// ================================================================ HUD and labels
const labelsEl = $('labels');
const pitLabel = [], pitNum = [], pitGhost = [];
for (let i = 0; i < 12; i++) {
  const d = document.createElement('div'); d.className = 'pl';
  const n = document.createElement('span'); n.className = 'num'; n.textContent = '3';
  const g = document.createElement('span'); g.className = 'ghost';
  d.append(n, g); labelsEl.append(d);
  pitLabel.push(d); pitNum.push(n); pitGhost.push(g);
}
const storeLabel = [], storeNum = [], storeWho = [], storeGhost = [];
for (let p = 0; p < 2; p++) {
  const d = document.createElement('div'); d.className = 'sl';
  const w = document.createElement('span'); w.className = 'who';
  const n = document.createElement('span'); n.className = 'num'; n.textContent = '0';
  const g = document.createElement('span'); g.className = 'ghost';
  d.append(w, n, g); labelsEl.append(d);
  storeLabel.push(d); storeNum.push(n); storeWho.push(w); storeGhost.push(g);
}
const labelAnchor = [];
for (let i = 0; i < 12; i++) labelAnchor.push(new THREE.Vector3(pitCentres[i].x, 0, i < 6 ? 1.08 : -1.08));
labelAnchor.push(new THREE.Vector3(A.STORE_X[0] + 0.95, 0, 0), new THREE.Vector3(A.STORE_X[1] - 0.95, 0, 0));

const tibebURL = A.tibebDataURL();
document.querySelector('#hud .tibeb').style.backgroundImage = `url(${tibebURL})`;

const dispBoard = new Array(12).fill(3);
const dispStores = [0, 0];
function setPitLabel(p) {
  pitNum[p].textContent = String(dispBoard[p]);
  pitLabel[p].classList.toggle('zero', dispBoard[p] === 0);
}
function setStoreLabel(p, pop) {
  storeNum[p].textContent = String(dispStores[p]);
  if (pop && !reduceMotion) {
    storeLabel[p].classList.remove('pop');
    void storeLabel[p].offsetWidth;
    storeLabel[p].classList.add('pop');
  }
}

// ================================================================ sound, voice, captions
const sound = new Sound();
const voice = new Voice();
let captionTimer = 0;
function fire(c) {
  if (!c || c.fired) return;
  c.fired = true;
  const el = $('captionText');
  el.textContent = c.text;
  const box = $('caption');
  box.classList.remove('fresh'); void box.offsetWidth; box.classList.add('fresh');
  box.style.opacity = '1';
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => { box.style.opacity = '0.75'; }, 4000);
  voice.say(c.text);
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind: c.kind, text: c.text } }));
}

// ================================================================ game state
const state = E.makeState();
const game = {
  seed: 1, vsComputer: true, level: 'neighbour', ply: 0, gen: 0,
  attract: false, interacted: false, loadTime: performance.now(),
  commRand: E.mulberry32(1), aiDue: 0, aiEarliest: 0,
  nextDemoAt: 0, overAt: 0, titleShown: true,
  tutorial: null, challenge: null,
  stats: { caps: [0, 0], relays: [0, 0], log: [] },
};
const snap = new Int16Array(14);
function takeSnap() {
  for (let i = 0; i < 12; i++) snap[i] = state.board[i];
  snap[12] = state.stores[0]; snap[13] = state.stores[1];
}
function matchesSnap() {
  for (let i = 0; i < 12; i++) if (snap[i] !== state.board[i]) return false;
  return snap[12] === state.stores[0] && snap[13] === state.stores[1];
}
const levelOf = (id) => E.DIFFICULTIES.find((d) => d.id === id) || E.DIFFICULTIES[1];

// ================================================================ animation timeline
const anim = { clock: 0, cbs: [], queue: [], busyUntil: 0, moveEnd: 0, curReal: 0, sorted: true, seq: 0, lastReal: performance.now(), side: 0 };
const pitSeeds = [];
for (let i = 0; i < 12; i++) pitSeeds.push([]);
const storeSeeds = [[], []];
const handIds = [];
const hand = { fx: 0, fy: HAND_Y, fz: 0, tx: 0, ty: HAND_Y, tz: 0, t0: 0, dur: 1 };
const handNow = new Float32Array(3);
const tmp3 = new Float32Array(3);

function busy(t) { if (t > anim.busyUntil) anim.busyUntil = t; }
function at(t, fn) {
  anim.cbs.push({ t, s: anim.seq++, fn });
  anim.sorted = false;
  busy(t);
}
const cbOrder = (a, b) => a.t - b.t || a.s - b.s;

function advanceTo(target, snapMode) {
  for (let guard = 0; guard < 200000; guard++) {
    if (!anim.sorted) { anim.cbs.sort(cbOrder); anim.sorted = true; }
    if (anim.cbs.length && anim.cbs[0].t <= target) {
      const c = anim.cbs.shift();
      if (c.t > anim.clock) anim.clock = c.t;
      c.fn(c.t);
      continue;
    }
    if (!anim.cbs.length && anim.queue.length) {
      const start = Math.max(anim.clock, anim.moveEnd);
      if (start <= target) { anim.clock = start; startMove(anim.queue.shift(), start); continue; }
    }
    break;
  }
  if (snapMode) anim.clock = Math.max(anim.clock, anim.busyUntil, anim.moveEnd) + 1;
  else if (target > anim.clock) anim.clock = target;
  if (!anim.cbs.length && !anim.queue.length && anim.clock >= anim.moveEnd) anim.curReal = 0;
}

function snapAll() { advanceTo(Infinity, true); updateSeeds(); }

function stepAnim(now) {
  const dt = Math.min(250, Math.max(0, now - anim.lastReal));
  anim.lastReal = now;
  const pend = anim.queue.length;
  let scale = BASE_SCALE * (pend === 0 ? 1 : pend === 1 ? 1.6 : Math.min(40, 1 + pend * 1.5));
  const oldest = anim.curReal || (pend ? anim.queue[0].real : 0);
  if (oldest) {
    const lag = now - oldest;
    if (lag > 8000) { snapAll(); return; }
    if (lag > 4000) scale *= 1 + (lag - 4000) / 500;
  }
  advanceTo(anim.clock + dt * scale, false);
}

const animDrained = () => !anim.queue.length && !anim.cbs.length && anim.clock >= anim.busyUntil;
function countsMatch() {
  for (let i = 0; i < 12; i++) if (dispBoard[i] !== state.board[i]) return false;
  return dispStores[0] === state.stores[0] && dispStores[1] === state.stores[1];
}

// ---------------------------------------------------------------- seed motion primitives
function placeRest(id, x, y, z) {
  sMode[id] = 0; sVis[id] = 1; sDirty[id] = 1; sLand[id] = -1e9;
  sTo[id * 3] = x; sTo[id * 3 + 1] = y; sTo[id * 3 + 2] = z;
  sPos[id * 3] = x; sPos[id * 3 + 1] = y; sPos[id * 3 + 2] = z;
  sAng0[id] = sAng1[id];
}
function launch(id, mode, x, y, z, t0, dur, arc, bounce) {
  const o = id * 3;
  sFrom[o] = sPos[o]; sFrom[o + 1] = sPos[o + 1]; sFrom[o + 2] = sPos[o + 2];
  sTo[o] = x; sTo[o + 1] = y; sTo[o + 2] = z;
  sT0[id] = t0; sDur[id] = dur; sArc[id] = arc; sMode[id] = mode; sBounce[id] = bounce ? 1 : 0;
  sAng0[id] = sAng1[id];
  sLaunches[id]++;
  sAng1[id] = sAng0[id] + (((id * 7 + sLaunches[id] * 3) % 5) - 2) * 0.9;
  busy(t0 + dur + (bounce ? T.BOUNCE : 0));
}
function moveHand(p, t0, dur) {
  hand.fx = handNow[0]; hand.fy = handNow[1]; hand.fz = handNow[2];
  const c = pitCentres[p];
  hand.tx = c.x; hand.ty = HAND_Y; hand.tz = c.z * 0.85;
  hand.t0 = t0; hand.dur = dur;
}

function liftToHand(p, t) {
  if (handIds.length === 0) {
    const c = pitCentres[p];
    handNow[0] = c.x; handNow[1] = HAND_Y; handNow[2] = c.z;
  }
  moveHand(p, t, 180);
  const ids = pitSeeds[p];
  for (let k = 0; k < ids.length; k++) {
    const id = ids[k];
    sHandK[id] = handIds.length;
    handIds.push(id);
    launch(id, 2, 0, 0, 0, t + k * 10, T.LIFT - 40, 0.12, false);
  }
  ids.length = 0;
  dispBoard[p] = 0; setPitLabel(p);
  sound.lift();
}
function sowOne(p, t) {
  moveHand(p, t, T.SEED);
  const id = handIds.shift();
  if (id === undefined) return;
  slotFor(pitSlotPos[p], pitSeeds[p].length, tmp3);
  pitSeeds[p].push(id);
  launch(id, 1, tmp3[0], tmp3[1], tmp3[2], t, T.FLIGHT, 0.32, true);
}
function landOne(p) {
  dispBoard[p]++; setPitLabel(p);
  sound.tick(0.9);
}
function capLift(p, grp, t) {
  const c = pitCentres[p];
  const ids = pitSeeds[p];
  for (let k = 0; k < ids.length; k++) {
    const id = ids[k];
    grp.push(id);
    launch(id, 1, c.x + HOX[k] * 1.3, 0.55 + HOY[k], c.z + HOZ[k] * 1.3, t, T.CAP_LIFT, 0.05, false);
  }
  ids.length = 0;
  dispBoard[p] = 0; setPitLabel(p);
  sound.lift();
}
function flyToStore(pl, ids, t, dur, arc) {
  for (const id of ids) {
    slotFor(storeSlotPos[pl], storeSeeds[pl].length, tmp3);
    storeSeeds[pl].push(id);
    launch(id, 1, tmp3[0], tmp3[1], tmp3[2], t, dur, arc, true);
  }
}
function capLand(pl, n) {
  dispStores[pl] += n; setStoreLabel(pl, true);
  puff(pl);
  sound.capture(n);
  if (n >= 5 && !reduceMotion) view.shake = Math.min(0.07, 0.025 + n * 0.004);
}
function sweepLift(p, pl, t) {
  const ids = pitSeeds[p].slice();
  pitSeeds[p].length = 0;
  flyToStore(pl, ids, t, T.SWEEP_FLY, 0.8);
  dispBoard[p] = 0; setPitLabel(p);
}

function puff(pl) {
  const cx = A.STORE_X[pl];
  const r = sound.rand;
  for (let i = 0; i < DUSTN; i++) {
    dustPos[i * 3] = cx + (r() - 0.5) * 0.4; dustPos[i * 3 + 1] = 0.05 + r() * 0.1; dustPos[i * 3 + 2] = (r() - 0.5) * 1.0;
    const a = r() * Math.PI * 2, s = 0.4 + r() * 0.8;
    dustVel[i * 3] = Math.cos(a) * s; dustVel[i * 3 + 1] = 0.5 + r() * 0.8; dustVel[i * 3 + 2] = Math.sin(a) * s;
  }
  dustT = 0; dust.visible = true;
}

// ---------------------------------------------------------------- building one move's timeline
function startMove(item, t) {
  anim.curReal = item.real;
  anim.side = item.mover;
  const cm = item.comments;
  let lastLand = t;
  for (const e of item.trace) {
    if (e.t === 'pick') {
      const p = e.pit;
      at(t, (tt) => { liftToHand(p, tt); fire(cm.move); });
      t += T.LIFT + 60;
    } else if (e.t === 'sow') {
      const p = e.pit, tl = t + T.FLIGHT;
      at(t, (tt) => sowOne(p, tt));
      at(tl, () => landOne(p));
      busy(tl + T.BOUNCE);
      lastLand = tl;
      t += T.SEED;
    } else if (e.t === 'relay') {
      const p = e.pit;
      t = Math.max(t, lastLand + T.BEAT);
      at(t, (tt) => liftToHand(p, tt));
      t += T.LIFT + T.BEAT * 0.5;
    } else if (e.t === 'capture') {
      at(lastLand, () => fire(cm.relay));
      t = Math.max(t, lastLand + T.CAP_PRE);
      if (e.n > 0) {
        const grp = [], p = e.pit, pl = e.player, n = e.n;
        at(t, (tt) => capLift(p, grp, tt));
        t += T.CAP_LIFT + T.CAP_PAUSE;
        at(t, (tt) => flyToStore(pl, grp, tt, T.CAP_FLY, 0.9));
        t += T.CAP_FLY;
        at(t, () => { capLand(pl, n); fire(cm.capture); });
        t += 220;
      }
    } else if (e.t === 'sweep') {
      t = Math.max(t, lastLand) + 380;
      const pl = e.player;
      for (const g of e.pits) {
        const p = g.pit, n = g.n;
        at(t, (tt) => sweepLift(p, pl, tt));
        at(t + T.SWEEP_FLY, () => { dispStores[pl] += n; setStoreLabel(pl, true); sound.tick(1); });
        t += T.SWEEP_GAP;
      }
      t += T.SWEEP_FLY;
    } else if (e.t === 'over') {
      t = Math.max(t, lastLand) + 420;
      const ev = e;
      at(t, () => { fire(cm.gameover); onGameOverShown(ev); });
    }
  }
  at(lastLand, () => fire(cm.relay));
  anim.moveEnd = t + T.END;
  busy(anim.moveEnd);
}

// Put every seed where `state` says, instantly.
function resyncFromState() {
  anim.cbs.length = 0; anim.queue.length = 0; anim.sorted = true;
  anim.clock = Math.max(anim.clock, anim.busyUntil, anim.moveEnd);
  anim.busyUntil = anim.clock; anim.moveEnd = anim.clock; anim.curReal = 0;
  handIds.length = 0;
  let id = 0;
  for (let p = 0; p < 12; p++) {
    pitSeeds[p].length = 0;
    for (let k = 0; k < state.board[p] && id < CAP; k++, id++) {
      slotFor(pitSlotPos[p], k, tmp3); pitSeeds[p].push(id); placeRest(id, tmp3[0], tmp3[1], tmp3[2]);
    }
    dispBoard[p] = state.board[p]; setPitLabel(p);
  }
  for (let s = 0; s < 2; s++) {
    storeSeeds[s].length = 0;
    for (let k = 0; k < state.stores[s] && id < CAP; k++, id++) {
      slotFor(storeSlotPos[s], k, tmp3); storeSeeds[s].push(id); placeRest(id, tmp3[0], tmp3[1], tmp3[2]);
    }
    dispStores[s] = state.stores[s]; setStoreLabel(s, false);
  }
  for (; id < CAP; id++) { sVis[id] = 0; sMode[id] = 0; sDirty[id] = 1; }
  takeSnap();
  updateSeeds();
  renderer.shadowMap.needsUpdate = true;
}

// ---------------------------------------------------------------- per-frame seed update (no allocation)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _zero = new THREE.Vector3(0, 0, 0);
let seedsMoved = false, shadowStale = true;
function updateHand(clock) {
  const e = easeInOut(clamp01((clock - hand.t0) / hand.dur));
  handNow[0] = hand.fx + (hand.tx - hand.fx) * e;
  handNow[1] = hand.fy + (hand.ty - hand.fy) * e;
  handNow[2] = hand.fz + (hand.tz - hand.fz) * e;
}
function updateSeeds() {
  const clock = anim.clock;
  updateHand(clock);
  let changed = false;
  for (let id = 0; id < CAP; id++) {
    const mesh = seedMeshes[id % NGEO], idx = id >> 2, o = id * 3;
    if (!sVis[id]) {
      if (sDirty[id]) { _m.compose(_zero, sBaseQ[id], _zero); mesh.setMatrixAt(idx, _m); sDirty[id] = 0; changed = true; mesh.instanceMatrix.needsUpdate = true; }
      continue;
    }
    let ang;
    const mode = sMode[id];
    if (mode === 0) {
      const bt = clock - sLand[id];
      const bouncing = bt >= 0 && bt < T.BOUNCE;
      if (!sDirty[id] && !bouncing && bt < T.BOUNCE + 400) { /* settle frame */ } else if (!sDirty[id] && !bouncing) continue;
      sPos[o] = sTo[o]; sPos[o + 1] = sTo[o + 1]; sPos[o + 2] = sTo[o + 2];
      if (bouncing) sPos[o + 1] += 0.045 * Math.exp(-bt / 60) * Math.abs(Math.sin((bt / T.BOUNCE) * Math.PI * 2.5));
      ang = sAng1[id];
      sDirty[id] = 0;
    } else if (mode === 3) {
      const k = sHandK[id];
      sPos[o] = handNow[0] + HOX[k]; sPos[o + 1] = handNow[1] + HOY[k] + Math.sin(clock * 0.012 + k) * 0.01; sPos[o + 2] = handNow[2] + HOZ[k];
      ang = sAng1[id];
    } else {
      if (mode === 2) {
        const k = sHandK[id];
        sTo[o] = handNow[0] + HOX[k]; sTo[o + 1] = handNow[1] + HOY[k]; sTo[o + 2] = handNow[2] + HOZ[k];
      }
      let e = (clock - sT0[id]) / sDur[id];
      if (e < 0) e = 0;
      if (e >= 1) {
        e = 1;
        if (mode === 1) { sMode[id] = 0; sLand[id] = sBounce[id] ? sT0[id] + sDur[id] : -1e9; sDirty[id] = 1; } else sMode[id] = 3;
      }
      const h = sArc[id] * 4 * e * (1 - e);
      sPos[o] = sFrom[o] + (sTo[o] - sFrom[o]) * e;
      sPos[o + 1] = sFrom[o + 1] + (sTo[o + 1] - sFrom[o + 1]) * e + h;
      sPos[o + 2] = sFrom[o + 2] + (sTo[o + 2] - sFrom[o + 2]) * e;
      ang = sAng0[id] + (sAng1[id] - sAng0[id]) * e;
    }
    _q.setFromAxisAngle(sAxis[id], ang).premultiply(sBaseQ[id]);
    _v.set(sPos[o], sPos[o + 1], sPos[o + 2]);
    _m.compose(_v, _q, sScale[id]);
    mesh.setMatrixAt(idx, _m);
    mesh.instanceMatrix.needsUpdate = true;
    changed = true;
  }
  if (changed) seedsMoved = true;
}

// ================================================================ playing moves
function buildComments(r, storeBefore) {
  const R = game.commRand;
  const demo = game.attract || !game.vsComputer;
  const pool = demo ? 'demo' : r.mover === 0 ? 'you' : 'cpu';
  const lv = levelOf(game.level);
  const who = demo ? (r.mover === 0 ? 'Near side' : 'Far side') : lv.short;
  const mk = (kind, text) => ({ kind, text, fired: false });
  const c = { move: mk('move', line('move', pool, { who, n: r.n }, R)), relay: null, capture: null, gameover: null };
  if (r.relays > 0) c.relay = mk('relay', line('relay', pool, { who, r: r.relays }, R));
  if (r.captured > 0) c.capture = mk('capture', line('capture', pool, { who, c: r.captured, store: storeBefore + r.captured }, R));
  if (state.over) {
    const a = state.stores[0], b = state.stores[1];
    if (demo) {
      if (state.winner === null) c.gameover = mk('gameover', line('gameover', 'demoDraw', { a, b }, R));
      else c.gameover = mk('gameover', line('gameover', 'demo', { who: state.winner === 0 ? 'Near side' : 'Far side', a: Math.max(a, b), b: Math.min(a, b) }, R));
    } else {
      const pl = state.winner === null ? 'draw' : state.winner === 0 ? 'win' : 'loss';
      c.gameover = mk('gameover', line('gameover', pl, { who: lv.short, a, b }, R));
    }
  }
  return c;
}

function doPlay(pit) {
  if (typeof pit !== 'number' || !Number.isInteger(pit)) return false;
  if (state.over || pit < 0 || pit > 11 || E.owner(pit) !== state.current || !(state.board[pit] > 0)) return false;
  if (!matchesSnap()) { snapAll(); resyncFromState(); }
  const mover = state.current;
  const storeBefore = state.stores[mover];
  const trace = [];
  const r = E.applyMove(state, pit, trace);
  if (!r) return false;
  game.ply++;
  takeSnap();
  game.stats.relays[mover] += r.relays;
  if (r.captured > 0) { game.stats.caps[mover]++; game.stats.log.push(mover); }
  const comments = buildComments(r, storeBefore);
  const now = performance.now();
  anim.queue.push({ trace, mover, comments, real: now });
  for (const k of ['move', 'relay', 'capture', 'gameover']) {
    const c = comments[k];
    if (c) setTimeout(() => fire(c), 2000);
  }
  hideTitle();
  clearPreview();
  if (!game.attract && game.vsComputer && !state.over && state.current === 1) {
    game.aiEarliest = now + 700; game.aiDue = now + 2200;
  }
  if (state.over) game.overAt = 0;
  updateHUD();
  return true;
}

function computeAI(levelId) {
  if (state.over) return null;
  const li = E.DIFFICULTIES.findIndex((d) => d.id === levelId);
  const rand = E.mulberry32(E.hashInts(game.seed, game.ply, li, state.current));
  const m = E.chooseMove(state, levelId, rand);
  return m < 0 ? null : m;
}

function newGame(seed) {
  game.seed = Number.isFinite(seed) ? Math.floor(seed) : (Date.now() & 0x7fffffff);
  game.gen++; game.ply = 0; game.overAt = 0; game.aiDue = 0; game.aiEarliest = 0;
  game.commRand = E.mulberry32(E.hashInts(game.seed, 77));
  game.stats.caps[0] = game.stats.caps[1] = 0;
  game.stats.relays[0] = game.stats.relays[1] = 0;
  game.stats.log.length = 0;
  sound.rand = E.mulberry32(E.hashInts(game.seed, 99));
  E.resetState(state);
  resyncFromState();
  clearPreview();
  $('endCard').hidden = true;
  updateHUD();
}
const nextSeed = () => (Math.imul(game.seed, 1664525) + 1013904223) & 0x7fffffff;

function onGameOverShown(ev) {
  if (game.attract || game.tutorial) { sound.win(); return; }
  const [a, b] = ev.stores;
  const lv = levelOf(game.level);
  const li = E.DIFFICULTIES.indexOf(lv);
  let title, note;
  if (!game.vsComputer) {
    title = ev.winner === null ? 'A draw' : ev.winner === 0 ? 'Near side wins' : 'Far side wins';
    note = 'Well played, both of you.';
    sound.win();
  } else if (ev.winner === 0) { title = 'You win!'; note = `${lv.name} offers a respectful nod.`; sound.win(); }
  else if (ev.winner === 1) { title = `${lv.name} wins`; note = 'Close games make good players. Another?'; sound.loss(); }
  else { title = 'A draw'; note = 'Honours even.'; sound.win(); }
  $('endTitle').textContent = title;
  $('endScore').textContent = game.vsComputer ? `You ${a} – ${b} ${lv.name}` : `Near ${a} – ${b} Far`;
  $('endNote').textContent = note;
  const st = game.stats;
  const names = game.vsComputer ? ['You', lv.short] : ['Near', 'Far'];
  const info = {
    title, a, b, winner: ev.winner, vsComputer: game.vsComputer,
    levelId: lv.id, levelName: lv.name, code: S.makeCode(game.seed, lv.id), seedForArt: game.seed,
    caps: st.caps.slice(), relays: st.relays.slice(), log: st.log.slice(),
    names,
    scoreLine: $('endScore').textContent,
    opponentLine: `Opponent: ${lv.name} · level ${li + 1} of ${E.DIFFICULTIES.length}`,
    statsLine: `Captures ${names[0]} ${st.caps[0]}, ${names[1]} ${st.caps[1]} · Relays ${names[0]} ${st.relays[0]}, ${names[1]} ${st.relays[1]}`,
  };
  game.endInfo = info;
  $('endOpp').textContent = `${info.opponentLine}. ${lv.line}`;
  $('endStats').textContent = info.statsLine;
  $('endCode').textContent = info.code;
  $('copyStatus').hidden = true;
  $('shareText').hidden = true;
  $('endCard').hidden = false;
}

// ---------------------------------------------------------------- sharing
function copyShare() {
  const info = game.endInfo;
  if (!info) return;
  const text = S.shareText(info);
  const ta = $('shareText'), status = $('copyStatus');
  const fallback = () => {
    ta.value = text; ta.hidden = false;
    status.textContent = 'Copying was blocked. The text is below: select it and copy.';
    status.hidden = false;
    ta.focus(); ta.select();
  };
  let p = null;
  try { p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : null; } catch (e) { p = null; }
  if (!p) { fallback(); return; }
  p.then(() => {
    ta.value = text; ta.hidden = false;
    status.textContent = 'Copied. Paste it anywhere to challenge a friend.';
    status.hidden = false;
  }, fallback);
}
async function saveImage() {
  const info = game.endInfo;
  if (!info) return;
  const status = $('copyStatus');
  try {
    const blob = await S.cardImage(info, tibebURL);
    if (!blob) throw new Error('no image');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${info.code}.png`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    status.textContent = 'Image saved.';
  } catch (e) {
    status.textContent = 'The image could not be made on this device.';
  }
  status.hidden = false;
}
function playChallenge(code) {
  const c = S.parseCode(code, E.DIFFICULTIES.map((d) => d.id));
  if (!c) return false;
  exitTutorial(false);
  game.attract = false;
  $('demoBadge').hidden = true;
  closePanels();
  game.vsComputer = true;
  game.challenge = S.makeCode(c.seed, c.levelId);
  setDifficulty(c.levelId);
  newGame(c.seed);
  hideTitle();
  toast(`Challenge ${game.challenge}: same seed, same ${levelOf(c.levelId).name}. Your move.`);
  return true;
}

// ---------------------------------------------------------------- attract mode
function startAttract() {
  exitTutorial(false);
  game.challenge = null;
  game.attract = true;
  newGame(nextSeed());
  hideTitle();
  closePanels();
  $('demoBadge').hidden = false;
  game.nextDemoAt = performance.now() + 1200;
  updateHUD();
  return true;
}
function stopAttract() {
  const was = game.attract;
  game.attract = false;
  $('demoBadge').hidden = true;
  if (was) newGame(nextSeed());
  updateHUD();
  return true;
}
function attractTick(now) {
  if (state.over) {
    if (!game.overAt) game.overAt = now;
    if (now - game.overAt > 1400) { newGame(nextSeed()); game.nextDemoAt = now + 900; }
    return;
  }
  if (now >= game.nextDemoAt || (animDrained() && now >= game.nextDemoAt - 1800)) {
    const m = computeAI('neighbour');
    if (m !== null) doPlay(m);
    game.nextDemoAt = now + 2500;
  }
}

// ---------------------------------------------------------------- tutorial
// game.tutorial = { i, phase }: 'ask' waits for the lesson's tap, 'watch' waits for idle(),
// 'explain' shows what happened on the board until Next, Back, Skip or Try again.
const tutRing = new Uint8Array(12);
const marksEl = $('tutMarks');
const marks = []; // { el, pit, store }
const idleNow = () => animDrained() && countsMatch() && handIds.length === 0;

function startTutorial(i = 0) {
  game.attract = false;
  $('demoBadge').hidden = true;
  closePanels();
  hideTitle();
  game.tutorial = { i: 0, phase: 'ask' };
  document.body.classList.add('tut');
  $('tutorial').hidden = false;
  stageLesson(i);
  return true;
}
function exitTutorial(fresh) {
  if (!game.tutorial) return;
  game.tutorial = null;
  document.body.classList.remove('tut');
  $('tutorial').hidden = true;
  setMarks(null);
  tutRing.fill(0);
  if (fresh) { game.vsComputer = true; newGame(nextSeed()); }
  layout();
}
function stageLesson(i) {
  const L = LESSONS[i];
  const tu = game.tutorial;
  tu.i = i; tu.phase = 'ask';
  game.vsComputer = true;
  newGame(9000 + i);
  for (let k = 0; k < 12; k++) state.board[k] = L.board[k];
  state.stores[0] = L.stores[0]; state.stores[1] = L.stores[1];
  state.current = 0;
  resyncFromState();
  updateHUD();
  tutRing.fill(0);
  $('tutStep').textContent = `Lesson ${i + 1} of ${LESSONS.length}`;
  $('tutTitle').textContent = L.title;
  $('tutText').textContent = L.ask;
  $('tutHint').hidden = true;
  $('tutBack').textContent = i === 0 ? 'Back to game' : 'Back';
  $('tutSkip').textContent = i === LESSONS.length - 1 ? 'Skip to game' : 'Skip';
  $('tutNext').hidden = true; $('tutRetry').hidden = true;
  layout();
  setMarks([{ pit: L.target, text: 'Tap here', tap: true }]);
}
function tutHint(text) {
  const h = $('tutHint');
  h.textContent = text; h.hidden = false;
  h.classList.remove('flash'); void h.offsetWidth; h.classList.add('flash');
  sound.click();
}
// A tap (or play()) during a lesson. Only the lesson's pit is accepted; anything else changes nothing.
function tutorialTap(pit) {
  const tu = game.tutorial, L = LESSONS[tu.i];
  if (tu.phase === 'watch') { tutHint('Watch the seeds land first.'); return false; }
  if (tu.phase === 'explain') { tutHint(tu.i === LESSONS.length - 1 ? 'Press Finish to start a real game.' : 'Press Next for the next lesson, or Try again.'); return false; }
  if (pit !== L.target) {
    const why = !Number.isInteger(pit) || pit < 0 || pit > 11 ? '' : pit >= 6 ? 'That pit is on the far side: your row is the near one. ' : state.board[pit] === 0 ? 'That pit is empty. ' : 'Not that one. ';
    tutHint(why + L.hint);
    return false;
  }
  setMarks(null);
  const ok = doPlay(pit);
  if (ok) {
    tu.phase = 'watch';
    $('tutText').textContent = 'Watch where the seeds go…';
    $('tutHint').hidden = true;
  }
  return ok;
}
function tutorialTick() {
  const tu = game.tutorial;
  if (tu.phase !== 'watch' || !idleNow()) return;
  const L = LESSONS[tu.i];
  tu.phase = 'explain';
  $('tutText').textContent = L.explain;
  const last = tu.i === LESSONS.length - 1;
  $('tutNext').textContent = last ? 'Finish' : 'Next';
  $('tutNext').hidden = false; $('tutRetry').hidden = false;
  tutRing.fill(0);
  for (const m of L.marks) if (m.pit !== undefined) tutRing[m.pit] = /Captured/.test(m.text) ? 3 : /Relay/.test(m.text) ? 2 : 4;
  const top = $('tutorial').getBoundingClientRect().top;
  if (Math.abs(top - (window.innerHeight - view.bottom + 6)) > 4) layout();
  setMarks(L.marks);
}
function tutNext() {
  const tu = game.tutorial;
  if (tu.i + 1 < LESSONS.length) stageLesson(tu.i + 1);
  else { exitTutorial(true); toast('You know the game now. Your move: tap a glowing pit.'); }
}

function setMarks(list) {
  marksEl.textContent = '';
  marks.length = 0;
  if (!list) return;
  for (const m of list) {
    const el = document.createElement('div');
    el.className = 'mark' + (m.tap ? ' tap' : '');
    el.textContent = m.text;
    marksEl.append(el);
    marks.push({ el, pit: m.pit, store: m.store });
  }
  placeMarks();
}
const _mk = new THREE.Vector3();
function placeMarks() {
  const w = window.innerWidth, h = window.innerHeight;
  for (const m of marks) {
    if (m.pit !== undefined) _mk.set(pitCentres[m.pit].x, 0, pitCentres[m.pit].z);
    else _mk.set(A.STORE_X[m.store], 0, 0);
    _mk.project(camera);
    const x = (_mk.x + 1) / 2 * w, y = (1 - _mk.y) / 2 * h;
    m.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
  }
}

// ================================================================ camera and layout
const view = {
  portrait: false, top: 0, bottom: 0, el: 0.95, az: 0, dist: 12,
  target: new THREE.Vector3(), push: 0, shake: 0, start: performance.now(),
};
const fitPts = [];
for (const x of [-4.95, 4.95]) for (const z of [-1.42, 1.42]) for (const y of [0.05, -0.45]) fitPts.push(new THREE.Vector3(x, y, z));
const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _up = new THREE.Vector3(), _right = new THREE.Vector3();

function placeCamera(target, az, el, dist) {
  camera.position.set(
    target.x + Math.sin(az) * Math.cos(el) * dist,
    target.y + Math.sin(el) * dist,
    target.z + Math.cos(az) * Math.cos(el) * dist,
  );
  camera.up.set(0, 1, 0);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}
function projectedBox(out) {
  const w = window.innerWidth, h = window.innerHeight;
  out[0] = 1e9; out[1] = 1e9; out[2] = -1e9; out[3] = -1e9;
  for (const p of fitPts) {
    _p.copy(p).project(camera);
    const x = (_p.x + 1) / 2 * w, y = (1 - _p.y) / 2 * h;
    if (x < out[0]) out[0] = x; if (y < out[1]) out[1] = y;
    if (x > out[2]) out[2] = x; if (y > out[3]) out[3] = y;
  }
}

function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  view.portrait = h > w * 1.05;
  const hud = $('hud').getBoundingClientRect();
  const cap = (game.tutorial ? $('tutorial') : $('caption')).getBoundingClientRect();
  document.documentElement.style.setProperty('--hud-h', `${Math.round(hud.bottom)}px`);
  view.top = hud.bottom + 6;
  view.bottom = Math.max(56, h - cap.top + 6);
  camera.fov = view.portrait ? 40 : 34;
  camera.clearViewOffset();
  camera.updateProjectionMatrix();
  view.el = view.portrait ? 1.17 : 1.08;
  view.az = view.portrait ? -Math.PI / 2 : 0;
  view.target.set(0, -0.15, 0);
  const margin = 8;
  const box = [0, 0, 0, 0];
  const safeL = margin, safeR = w - margin, safeT = view.top + margin, safeB = h - view.bottom - margin;
  for (let iter = 0; iter < 3; iter++) {
    let lo = 2, hi = 80;
    for (let k = 0; k < 26; k++) {
      const mid = (lo + hi) / 2;
      placeCamera(view.target, view.az, view.el, mid);
      projectedBox(box);
      const fits = box[0] >= safeL && box[2] <= safeR && box[1] >= safeT && box[3] <= safeB;
      if (fits) hi = mid; else lo = mid;
    }
    view.dist = hi;
    placeCamera(view.target, view.az, view.el, hi);
    projectedBox(box);
    const wpp = 2 * hi * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / h;
    const dx = (box[0] + box[2]) / 2 - (safeL + safeR) / 2;
    const dy = (box[1] + box[3]) / 2 - (safeT + safeB) / 2;
    _right.setFromMatrixColumn(camera.matrixWorld, 0);
    _up.setFromMatrixColumn(camera.matrixWorld, 1);
    // keep the target on the board plane so the camera orbit stays sensible
    view.target.addScaledVector(_right, dx * wpp).addScaledVector(_up, -dy * wpp);
  }
  // props sit at the far edge of whichever view we use
  if (view.portrait) {
    jebena.position.set(6.4, FLOOR_Y, 3.0); cups.position.set(6.0, FLOOR_Y, -3.1);
  } else {
    jebena.position.set(6.3, FLOOR_Y, -3.0); cups.position.set(-6.3, FLOOR_Y, -2.8);
  }
  renderer.shadowMap.needsUpdate = true;
  camKey = NaN;
  updateCamera(performance.now(), 0);
}

let camKey = NaN;
function updateCamera(now, dt) {
  let dist = view.dist, az = view.az, el = view.el;
  if (!reduceMotion) {
    const k = 1 - easeInOut(clamp01((now - view.start) / 3800));
    dist *= 1 + 0.5 * k; az += 0.55 * k; el += 0.12 * k;
    // gentle push toward the row whose turn is being shown
    const side = anim.curReal ? anim.side : state.current;
    const want = state.over ? 0 : side === 0 ? 0.13 : -0.13;
    view.push += (want - view.push) * Math.min(1, dt / 700);
    dist *= 1 - 0.022 * Math.min(1, Math.abs(view.push) / 0.13);
  }
  _t.copy(view.target);
  _t.z += view.push;
  if (view.shake > 0.0005) {
    _t.x += Math.sin(now * 0.091) * view.shake;
    _t.z += Math.sin(now * 0.077 + 1.3) * view.shake;
    view.shake *= Math.exp(-dt / 110);
  } else view.shake = 0;
  placeCamera(_t, az, el, dist);
  const key = camera.position.x * 1.3 + camera.position.y * 7.1 + camera.position.z * 3.7 + _t.x * 11 + _t.z * 13 + window.innerWidth * 0.01 + window.innerHeight * 0.001;
  if (key !== camKey) { camKey = key; updateLabels(); }
}

function updateLabels() {
  const w = window.innerWidth, h = window.innerHeight;
  for (let i = 0; i < 14; i++) {
    _p.copy(labelAnchor[i]).project(camera);
    const x = (_p.x + 1) / 2 * w, y = (1 - _p.y) / 2 * h;
    const el = i < 12 ? pitLabel[i] : storeLabel[i - 12];
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
  }
  if (marks.length) placeMarks();
}

function pitScreenPos(pit) {
  if (!Number.isInteger(pit) || pit < 0 || pit > 11) return null;
  _p.set(pitCentres[pit].x, -0.12, pitCentres[pit].z).project(camera);
  return { x: (_p.x + 1) / 2 * window.innerWidth, y: (1 - _p.y) / 2 * window.innerHeight };
}

function hitPit(cx, cy) {
  const a = pitScreenPos(0), b = pitScreenPos(1);
  const spacing = Math.hypot(a.x - b.x, a.y - b.y);
  const rad = Math.max(24, spacing * 0.55);
  let best = -1, bd = rad;
  for (let i = 0; i < 12; i++) {
    const p = pitScreenPos(i);
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ================================================================ preview and glow
let previewPit = -1;
function humanCanPlay(pit) {
  if (game.tutorial) return game.tutorial.phase === 'ask' && pit === LESSONS[game.tutorial.i].target;
  return !game.attract && !state.over && E.owner(pit) === state.current && state.board[pit] > 0 && (state.current === 0 || !game.vsComputer);
}
function clearPreview() {
  previewPit = -1;
  ringMode.fill(0);
  for (const g of pitGhost) g.className = 'ghost';
  for (const g of storeGhost) g.className = 'ghost';
}
function setPreview(pit) {
  if (pit === previewPit) return;
  clearPreview();
  if (pit < 0 || !humanCanPlay(pit)) return;
  previewPit = pit;
  const pv = E.previewMove(state, pit);
  if (!pv) return;
  const add = new Array(12).fill(0);
  ringMode[pit] = 4;
  for (const e of pv.trace) {
    if (e.t === 'sow') { add[e.pit]++; if (!ringMode[e.pit]) ringMode[e.pit] = 1; }
    else if (e.t === 'relay') ringMode[e.pit] = 2;
    else if (e.t === 'capture' && e.n > 0) {
      ringMode[e.pit] = 3;
      pitGhost[e.pit].textContent = `−${e.n}`; pitGhost[e.pit].className = 'ghost on take';
      storeGhost[e.player].textContent = `+${e.n}`; storeGhost[e.player].className = 'ghost on';
    }
  }
  for (let i = 0; i < 12; i++) {
    if (add[i] > 0 && ringMode[i] !== 3) { pitGhost[i].textContent = `+${add[i]}`; pitGhost[i].className = 'ghost on'; }
  }
}
function updateGlow(now) {
  const pulse = reduceMotion ? 0.16 : 0.13 + 0.07 * Math.sin(now / 380);
  for (let i = 0; i < 12; i++) {
    const r = rings[i];
    let op = 0;
    const mode = ringMode[i];
    if (mode) { op = mode === 4 ? 0.4 : mode === 3 ? 0.45 : mode === 2 ? 0.4 : 0.24; r.material.color.setHex(RING_COL[mode]); }
    else if (tutRing[i]) { op = 0.3 + pulse; r.material.color.setHex(RING_COL[tutRing[i]]); }
    else if (humanCanPlay(i)) { op = pulse; r.material.color.setHex(RING_COL[0]); }
    r.visible = op > 0.01;
    r.material.opacity = op;
  }
}
function updateDust(dt) {
  if (!dust.visible) return;
  dustT += dt;
  const s = dt / 1000;
  for (let i = 0; i < DUSTN; i++) {
    dustPos[i * 3] += dustVel[i * 3] * s; dustPos[i * 3 + 1] += dustVel[i * 3 + 1] * s; dustPos[i * 3 + 2] += dustVel[i * 3 + 2] * s;
    dustVel[i * 3] *= 0.96; dustVel[i * 3 + 1] = dustVel[i * 3 + 1] * 0.95 - 0.02; dustVel[i * 3 + 2] *= 0.96;
  }
  dustGeo.attributes.position.needsUpdate = true;
  dustMat.opacity = 0.65 * (1 - clamp01(dustT / 900));
  if (dustT > 900) dust.visible = false;
}

// ================================================================ HUD
function updateHUD() {
  const lv = levelOf(game.level);
  $('levelName').textContent = lv.name;
  const turn = $('turn');
  let html;
  if (game.tutorial) html = `<b>Lesson ${game.tutorial.i + 1}</b> · ${LESSONS[game.tutorial.i].title}`;
  else if (game.attract) html = 'Watching: <b>two Neighbours</b> at play';
  else if (state.over) html = '<b>Game over</b>';
  else if (!game.vsComputer) html = state.current === 0 ? '<b>Near side</b> to move' : '<b>Far side</b> to move';
  else html = state.current === 0 ? '<b>Your turn</b> · pick a glowing pit' : `<b>${lv.name}</b> is thinking…`;
  turn.innerHTML = html;
  const names = game.attract || !game.vsComputer ? ['Near', 'Far'] : ['You', lv.short];
  storeWho[0].textContent = names[0]; storeWho[1].textContent = names[1];
  $('muteBtn').textContent = sound.muted ? 'Sound off' : 'Sound on';
  $('muteBtn').setAttribute('aria-pressed', String(sound.muted));
  $('voiceBtn').textContent = voice.enabled ? 'Voice on' : 'Voice off';
  $('voiceBtn').setAttribute('aria-pressed', String(voice.enabled));
}
function hideTitle() {
  if (!game.titleShown) return;
  game.titleShown = false;
  $('titleCard').classList.add('gone');
  setTimeout(() => { $('titleCard').hidden = true; }, 700);
}
let toastTimer = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
}
function closePanels() {
  const was = !$('levelMenu').hidden || !$('help').hidden;
  $('levelMenu').hidden = true; $('help').hidden = true;
  return was;
}
function setDifficulty(id) {
  const d = E.DIFFICULTIES.find((x) => x.id === id);
  if (!d) return false;
  game.level = id;
  updateHUD();
  buildLevelMenu();
  return true;
}
function buildLevelMenu() {
  const list = $('levelList');
  list.textContent = '';
  for (const d of E.DIFFICULTIES) {
    const b = document.createElement('button');
    b.className = 'btn opt' + (d.id === game.level ? ' sel' : '');
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = d.name;
    const ln = document.createElement('span'); ln.className = 'ln'; ln.textContent = d.line;
    b.append(nm, ln);
    b.addEventListener('click', () => {
      sound.click();
      setDifficulty(d.id);
      $('levelMenu').hidden = true;
      toast(`${d.name}: ${d.line}`);
    });
    list.append(b);
  }
}

// ================================================================ input
function gesture() {
  game.interacted = true;
  sound.unlock();
}
let downPit = -1, downId = null, swallow = false, attractStoppedAt = -1e9;
window.addEventListener('pointerdown', (e) => {
  gesture();
  if (game.attract) {
    stopAttract();
    attractStoppedAt = performance.now();
    if (e.target === canvas) swallow = true;
  }
}, true);
window.addEventListener('keydown', () => gesture(), true);

canvas.addEventListener('pointerdown', (e) => {
  if (swallow) return;
  closePanels();
  downPit = hitPit(e.clientX, e.clientY);
  downId = e.pointerId;
  if (downPit >= 0) setPreview(downPit);
});
window.addEventListener('pointerup', (e) => {
  if (swallow) { swallow = false; downPit = -1; return; }
  if (e.pointerId !== downId) return;
  const d = downPit;
  downPit = -1; downId = null;
  const p = hitPit(e.clientX, e.clientY);
  if (p >= 0 && p === d) tapPit(p);
  if (e.pointerType !== 'mouse') clearPreview();
});
window.addEventListener('pointercancel', () => { downPit = -1; downId = null; swallow = false; clearPreview(); });
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' && downPit < 0) return;
  setPreview(hitPit(e.clientX, e.clientY));
});
canvas.addEventListener('pointerleave', () => { if (downPit < 0) clearPreview(); });
const isField = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'CODE');
document.addEventListener('touchmove', (e) => { if (!isField(e.target)) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if (!isField(e.target)) e.preventDefault(); });

function tapPit(p) {
  if (game.tutorial) return tutorialTap(p);
  if (game.vsComputer && state.current === 1) return false; // the computer's turn
  const ok = doPlay(p);
  if (!ok) sound.click();
  return ok;
}

window.addEventListener('keydown', (e) => {
  if (isField(e.target)) return;
  if (e.key >= '1' && e.key <= '6' && !e.repeat) {
    const pit = state.current === 1 && !game.vsComputer ? 6 + (Number(e.key) - 1) : Number(e.key) - 1;
    tapPit(pit);
  } else if (e.key === 'm' || e.key === 'M') $('muteBtn').click();
  else if (e.key === 'Escape') { if (!closePanels() && game.tutorial) exitTutorial(true); }
});

$('muteBtn').addEventListener('click', () => { sound.setMuted(!sound.muted); sound.click(); updateHUD(); });
$('voiceBtn').addEventListener('click', () => {
  sound.click();
  if (!voice.enabled && !voice.available()) { toast('No English voice is available on this device.'); return; }
  voice.setEnabled(!voice.enabled);
  updateHUD();
  if (voice.enabled) voice.say('Voice commentary on.');
});
$('levelBtn').addEventListener('click', () => { sound.click(); $('help').hidden = true; $('levelMenu').hidden = !$('levelMenu').hidden; });
$('newBtn').addEventListener('click', () => { sound.click(); closePanels(); exitTutorial(false); game.challenge = null; stopAttract(); newGame(nextSeed()); hideTitle(); });
$('learnBtn').addEventListener('click', () => { sound.click(); startTutorial(0); });
$('helpLearn').addEventListener('click', () => { sound.click(); startTutorial(0); });
$('watchBtn').addEventListener('click', () => {
  sound.click();
  // the same press already stopped a running demo: treat the button as a toggle
  if (performance.now() - attractStoppedAt < 1500) return;
  startAttract();
  toast('Watching: the computer plays both sides. Tap anywhere to take over.');
});
$('tutBack').addEventListener('click', () => {
  sound.click();
  const tu = game.tutorial;
  if (!tu) return;
  if (tu.i === 0) exitTutorial(true); else stageLesson(tu.i - 1);
});
$('tutSkip').addEventListener('click', () => { sound.click(); if (game.tutorial) tutNext(); });
$('tutNext').addEventListener('click', () => { sound.click(); if (game.tutorial) tutNext(); });
$('tutRetry').addEventListener('click', () => { sound.click(); if (game.tutorial) stageLesson(game.tutorial.i); });
$('copyBtn').addEventListener('click', () => { sound.click(); copyShare(); });
$('imageBtn').addEventListener('click', () => { sound.click(); saveImage(); });
$('codeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  sound.click();
  const ok = playChallenge($('codeInput').value);
  $('codeErr').hidden = ok;
});
$('againBtn').addEventListener('click', () => { sound.click(); game.challenge = null; newGame(nextSeed()); });
$('helpBtn').addEventListener('click', () => { sound.click(); $('levelMenu').hidden = true; $('help').hidden = !$('help').hidden; });
$('helpClose').addEventListener('click', () => { sound.click(); $('help').hidden = true; });

window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 50));

// ================================================================ main loop and director
let lastFrameAt = 0, lastFrameNow = performance.now(), frames = 0, fpsSince = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, Math.max(0, now - lastFrameNow));
  lastFrameNow = now; lastFrameAt = performance.now();
  stepAnim(performance.now());
  updateSeeds();
  updateCamera(now, dt);
  updateGlow(now);
  updateDust(dt);
  if (seedsMoved) {
    if (!SOFT) renderer.shadowMap.needsUpdate = true;
    shadowStale = true; seedsMoved = false;
  } else if (shadowStale) { renderer.shadowMap.needsUpdate = true; shadowStale = false; }
  renderer.render(scene, camera);
  // adaptive resolution for slow (software) renderers
  frames++;
  if (now - fpsSince >= 1000) {
    const fps = frames * 1000 / (now - fpsSince);
    frames = 0; fpsSince = now;
    if (now - view.start > 1500 && fps < 45 && pixelRatio > 0.5) {
      pixelRatio = Math.max(0.5, pixelRatio * 0.78);
      renderer.setPixelRatio(pixelRatio);
    }
  }
}

setInterval(() => {
  const now = performance.now();
  if (now - lastFrameAt > 300) { stepAnim(now); updateSeeds(); }
  if (animDrained() && (!countsMatch() || !matchesSnap())) resyncFromState();
  if (game.attract) attractTick(now);
  else if (game.tutorial) tutorialTick();
  else if (game.vsComputer && !state.over && state.current === 1) {
    if (now >= game.aiDue || (now >= game.aiEarliest && animDrained())) {
      const m = computeAI(game.level);
      if (m !== null) doPlay(m);
    }
  } else if (!game.interacted && !game.challenge && now - game.loadTime > 30000) startAttract();
}, 100);

// ================================================================ test API
function api(fn) {
  return (...args) => { game.interacted = true; return fn(...args); };
}
window.__game = {
  state,
  legalMoves: api(() => E.legalMoves(state)),
  play: api((pit) => (game.tutorial ? tutorialTap(pit) : doPlay(pit))),
  reset: api((seed, opts) => {
    exitTutorial(false);
    game.attract = false;
    game.challenge = null;
    $('demoBadge').hidden = true;
    closePanels();
    game.vsComputer = !(opts && opts.vsComputer === false);
    newGame(seed);
    hideTitle();
    return true;
  }),
  pitScreenPos: api((pit) => pitScreenPos(pit)),
  renderedCounts: api(() => ({
    board: pitNum.map((n) => parseInt(n.textContent, 10)),
    stores: storeNum.map((n) => parseInt(n.textContent, 10)),
  })),
  idle: api(() => idleNow()),
  difficulties: E.DIFFICULTIES.map((d) => ({ id: d.id, name: d.name, line: d.line })),
  setDifficulty: api((id) => setDifficulty(id)),
  aiMove: api(() => computeAI(game.level)),
  attract: api((on) => (on ? startAttract() : stopAttract())),
};

// ================================================================ start
newGame(1);
buildLevelMenu();
updateHUD();
layout();
{
  const code = new URLSearchParams(location.search).get('challenge');
  if (code && !playChallenge(code)) toast('That challenge code could not be read. Here is a fresh game.');
}
requestAnimationFrame(frame);
