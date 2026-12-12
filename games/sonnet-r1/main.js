import * as THREE from './vendor/three.module.min.js';
import { boardTexture, plainWood, bowlTexture, earthTexture, speckleTexture, blobTexture, tibebDataURL } from './art.js';

const E = window.GebetaEngine;
const $ = function (id) { return document.getElementById(id); };

// ================= layout constants (board-local units) =================
const SX = 1.12, ROWZ = 0.95, PIT_R = 0.46, BOARD_L = 9.6, BOARD_D = 3.7, BOARD_H = 0.62, STORE_X = 4.05;
const TABLE_TOP = -BOARD_H, FLOOR_Y = -2.3;
const BOWL_BOTTOM = -0.34, BOWL_RIM_R = 0.41, BOWL_RIM_Y = -0.05, STORE_FLOOR = -0.3;
const BOWL_RS = (BOWL_RIM_R * BOWL_RIM_R + (BOWL_RIM_Y - BOWL_BOTTOM) * (BOWL_RIM_Y - BOWL_BOTTOM)) / (2 * (BOWL_RIM_Y - BOWL_BOTTOM));
const pitX = [], pitZ = [];
for (let i = 0; i < 12; i++) {
  if (i < 6) { pitX[i] = (i - 2.5) * SX; pitZ[i] = ROWZ; } else { pitX[i] = (2.5 - (i - 6)) * SX; pitZ[i] = -ROWZ; }
}
const storeX = [STORE_X, -STORE_X], storeZ = [0, 0];
const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ================= game state =================
const state = { board: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], stores: [0, 0], current: 0, over: false, winner: null };
let seedVal = 1, vsComputer = true, mode = 'title', level = 'neighbour', touched = false;
let commRng = E.mulberry32(1), lastMoveAt = 0, restartAt = 0, endShown = false, commTimers = [];
const stats = { captures: 0, relays: 0, glyphs: [] }; // this game, for the end card and share text
const attractLevel = E.difficulties[Math.floor(E.difficulties.length / 2)].id;

// ================= renderer / scene =================
let renderer = null;
const canvas = $('scene');
try {
  renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
} catch (err) { renderer = null; }
const anis = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x24160d);
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 120);
const world = new THREE.Group(); scene.add(world);

const sun = new THREE.DirectionalLight(0xffc98a, 3.1);
sun.position.set(-8, 8, 5); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7, near: 1, far: 30 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xffe2b8, 0x3a2418, 1.0));
const fill = new THREE.DirectionalLight(0x9db0d0, 0.35); fill.position.set(7, 5, -4); scene.add(fill);

// --- board
const L2 = BOARD_L / 2, D2 = BOARD_D / 2;
function rrect(path, cx, cy, w, h, r) {
  path.moveTo(cx - w / 2 + r, cy - h / 2);
  path.lineTo(cx + w / 2 - r, cy - h / 2); path.absarc(cx + w / 2 - r, cy - h / 2 + r, r, -Math.PI / 2, 0, false);
  path.lineTo(cx + w / 2, cy + h / 2 - r); path.absarc(cx + w / 2 - r, cy + h / 2 - r, r, 0, Math.PI / 2, false);
  path.lineTo(cx - w / 2 + r, cy + h / 2); path.absarc(cx - w / 2 + r, cy + h / 2 - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(cx - w / 2, cy - h / 2 + r); path.absarc(cx - w / 2 + r, cy - h / 2 + r, r, Math.PI, Math.PI * 1.5, false);
}
const TROUGH_W = 1.0, TROUGH_H = 2.5;
(function buildBoard() {
  const shape = new THREE.Shape(); rrect(shape, 0, 0, BOARD_L, BOARD_D, 0.55);
  for (let i = 0; i < 12; i++) { const h = new THREE.Path(); h.absarc(pitX[i], -pitZ[i], PIT_R, 0, Math.PI * 2, true); shape.holes.push(h); }
  for (let i = 0; i < 2; i++) { const h = new THREE.Path(); rrect(h, storeX[i], 0, TROUGH_W, TROUGH_H, 0.45); shape.holes.push(h); }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: BOARD_H - 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 20, steps: 1 });
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + L2) / BOARD_L, (pos.getY(i) + D2) / BOARD_D);
  geo.rotateX(-Math.PI / 2); geo.translate(0, -(BOARD_H - 0.05), 0);
  const pp = [], sp = [];
  for (let i = 0; i < 12; i++) pp.push({ x: pitX[i], z: pitZ[i] });
  for (let i = 0; i < 2; i++) sp.push({ x: storeX[i], z: 0 });
  const tex = boardTexture(BOARD_L, BOARD_D, pp, sp, anis);
  const mat = new THREE.MeshStandardMaterial({ map: tex.map, bumpMap: tex.bump, bumpScale: 2.5, roughness: 0.88, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; world.add(mesh);

  // bowls: darker, smoother lathe surfaces
  const prof = [];
  const phiMax = Math.asin(BOWL_RIM_R / BOWL_RS);
  for (let i = 0; i <= 16; i++) { const ph = phiMax * i / 16; prof.push(new THREE.Vector2(BOWL_RS * Math.sin(ph), BOWL_BOTTOM + BOWL_RS * (1 - Math.cos(ph)))); }
  const bowlGeo = new THREE.LatheGeometry(prof, 40);
  const bowlMat = new THREE.MeshStandardMaterial({ map: bowlTexture(), roughness: 0.55, metalness: 0.02, side: THREE.DoubleSide });
  for (let i = 0; i < 12; i++) { const b = new THREE.Mesh(bowlGeo, bowlMat); b.position.set(pitX[i], 0, pitZ[i]); b.receiveShadow = true; world.add(b); }
  // trough floors
  const fs = new THREE.Shape(); rrect(fs, 0, 0, TROUGH_W - 0.04, TROUGH_H - 0.04, 0.43);
  const fg = new THREE.ShapeGeometry(fs, 16); fg.rotateX(-Math.PI / 2);
  for (let i = 0; i < 2; i++) { const f = new THREE.Mesh(fg, bowlMat); f.position.set(storeX[i], STORE_FLOOR, 0); f.receiveShadow = true; world.add(f); }

  // table
  const tt = plainWood('#6a4326', '30,15,5', '190,135,80', 1024, 512, anis); tt.repeat.set(1.5, 1);
  const tmat = new THREE.MeshStandardMaterial({ map: tt, roughness: 0.9 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(14, 0.36, 7.6), tmat); top.position.y = TABLE_TOP - 0.18; top.receiveShadow = true; top.castShadow = true; world.add(top);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 1.3, 14), tmat);
    leg.position.set(sx * 6.0, TABLE_TOP - 0.36 - 0.65, sz * 3.0); leg.castShadow = true; world.add(leg);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ map: earthTexture(), roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR_Y; floor.receiveShadow = true; world.add(floor);
})();

// --- props: jebena, sini cups, incense wisp (kept at the edge)
(function buildProps() {
  const clay = new THREE.MeshStandardMaterial({ color: 0x2b1b13, roughness: 0.85 });
  const jeb = new THREE.Group();
  const pr = [[0, 0], [0.28, 0], [0.36, 0.1], [0.4, 0.28], [0.36, 0.46], [0.2, 0.6], [0.14, 0.72], [0.14, 0.86], [0.2, 0.96], [0.19, 1.0], [0.1, 1.0]].map(function (p) { return new THREE.Vector2(p[0], p[1]); });
  const body = new THREE.Mesh(new THREE.LatheGeometry(pr, 24), clay); body.castShadow = true; jeb.add(body);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.09, 0.7, 10), clay);
  spout.position.set(0.42, 0.62, 0); spout.rotation.z = -0.8; spout.castShadow = true; jeb.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.035, 8, 16, Math.PI), clay);
  handle.position.set(-0.2, 0.7, 0); handle.rotation.z = Math.PI / 2 + 0.2; jeb.add(handle);
  const lid = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.14, 12), clay); lid.position.y = 1.06; jeb.add(lid);
  jeb.position.set(-4.7, TABLE_TOP, -2.7); jeb.rotation.y = 0.5; jeb.scale.setScalar(1.1); world.add(jeb);

  const cupMat = new THREE.MeshStandardMaterial({ color: 0xe8dfcb, roughness: 0.5 });
  const cupGeo = new THREE.CylinderGeometry(0.14, 0.1, 0.17, 16);
  [[4.3, -2.7], [4.75, -2.45], [4.1, -2.35]].forEach(function (p) {
    const c = new THREE.Mesh(cupGeo, cupMat); c.position.set(p[0], TABLE_TOP + 0.085, p[1]); c.castShadow = true; world.add(c);
  });
  const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.1, 14), clay);
  burner.position.set(-3.3, TABLE_TOP + 0.05, -2.75); burner.castShadow = true; world.add(burner);
})();
const smokeTex = blobTexture('rgba(235,230,220,0.9)', 'rgba(235,230,220,0)');
const smoke = [];
for (let i = 0; i < 10; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false }));
  sp.userData.ph = i / 10; world.add(sp); smoke.push(sp);
}

// --- seeds (instanced, three irregular pebble shapes)
const NS = 36;
function pebbleGeo(variant) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position, v = new THREE.Vector3();
  const sc = [[1, 0.78, 0.9], [1.15, 0.7, 0.85], [0.92, 0.82, 1.05]][variant], ph = variant * 2.1;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const d = 1 + 0.13 * (Math.sin(3.1 * v.x + ph) + Math.sin(2.7 * v.y + ph * 1.7) + Math.sin(3.6 * v.z + ph * 0.6)) / 3 + 0.05 * Math.sin(7 * v.x + 5 * v.z + ph);
    p.setXYZ(i, v.x * d * sc[0], v.y * d * sc[1], v.z * d * sc[2]);
  }
  g.computeVertexNormals(); return g;
}
const seedMat = new THREE.MeshStandardMaterial({ map: speckleTexture(), roughness: 0.95, metalness: 0, flatShading: true });
const seedMeshes = [0, 1, 2].map(function (v) {
  const m = new THREE.InstancedMesh(pebbleGeo(v), seedMat, NS / 3); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; world.add(m); return m;
});
const seedPalette = [0xb9a88c, 0x6e4a2e, 0x8a8479, 0x9a5a3a, 0x4a3a2e, 0xd8c9a8, 0x7a6248, 0xa88b66];
const seedRng = E.mulberry32(4242);
const seeds = [];
const tmpCol = new THREE.Color();
for (let i = 0; i < NS; i++) {
  const s = {
    id: i, mesh: seedMeshes[i % 3], idx: (i / 3) | 0, x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, t0: 0, dur: 1, arc: 0,
    mode: 0, end: 0, loc: 0, slot: 0, last: false, follow: false,
    rx: seedRng() * 6, ry: seedRng() * 6, rz: seedRng() * 6, spx: 0, spy: 0, spz: 0, hox: 0, hoy: 0, hoz: 0,
    qHas: false, qx: 0, qy: 0, qz: 0, qdur: 0, qarc: 0, qdelay: 0, sc: 0.075 + seedRng() * 0.035, st: 0.85 + seedRng() * 0.3
  };
  tmpCol.setHex(seedPalette[(seedRng() * seedPalette.length) | 0]); tmpCol.offsetHSL((seedRng() - 0.5) * 0.03, (seedRng() - 0.5) * 0.1, (seedRng() - 0.5) * 0.1);
  s.mesh.setColorAt(s.idx, tmpCol);
  seeds.push(s);
}
const dummy = new THREE.Object3D();
function writeSeed(s) {
  dummy.position.set(s.x, s.y, s.z); dummy.rotation.set(s.rx, s.ry, s.rz);
  dummy.scale.set(s.sc, s.sc * s.st, s.sc); dummy.updateMatrix(); s.mesh.setMatrixAt(s.idx, dummy.matrix);
}
function flushSeeds() { for (let i = 0; i < 3; i++) { seedMeshes[i].instanceMatrix.needsUpdate = true; if (seedMeshes[i].instanceColor) seedMeshes[i].instanceColor.needsUpdate = true; } }

// slot layouts
function bowlSurf(r) { return BOWL_BOTTOM + BOWL_RS - Math.sqrt(Math.max(0.0001, BOWL_RS * BOWL_RS - r * r)); }
const pitSlots = [];
(function () {
  const jr = E.mulberry32(99), layers = [[1, 0], [6, 0.2], [12, 0.33]];
  for (let l = 0; l < 4; l++) {
    const rings = l === 0 ? layers : [[1, 0], [6, 0.17]];
    for (const rg of rings) for (let k = 0; k < rg[0]; k++) {
      const a = k / rg[0] * Math.PI * 2 + l * 0.5 + rg[1] * 3, r = rg[1];
      const x = Math.cos(a) * r + (jr() - 0.5) * 0.03, z = Math.sin(a) * r + (jr() - 0.5) * 0.03;
      pitSlots.push({ x: x, z: z, y: bowlSurf(Math.hypot(x, z)) + 0.075 + l * 0.12 });
    }
  }
})();
const storeSlots = [];
(function () {
  const jr = E.mulberry32(77);
  for (let k = 0; k < 54; k++) {
    const j = k % 18, l = (k / 18) | 0, col = j % 3, row = (j / 3) | 0;
    storeSlots.push({ x: (col - 1) * 0.21 + (jr() - 0.5) * 0.03, z: (row - 2.5) * 0.25 + (jr() - 0.5) * 0.03, y: STORE_FLOOR + 0.07 + l * 0.12 });
  }
})();
const pitOcc = [], storeOcc = [];
for (let i = 0; i < 12; i++) pitOcc.push(new Array(pitSlots.length).fill(-1));
for (let i = 0; i < 2; i++) storeOcc.push(new Array(storeSlots.length).fill(-1));
const disp = { count: new Array(12).fill(0), store: [0, 0] };
function allocSlot(occ, id) { for (let k = 0; k < occ.length; k++) if (occ[k] < 0) { occ[k] = id; return k; } occ[occ.length - 1] = id; return occ.length - 1; }
function slotWorld(s) { // fills s.bx..bz with this seed's resting spot
  if (s.loc < 12) { const sl = pitSlots[s.slot]; s.bx = pitX[s.loc] + sl.x; s.by = sl.y; s.bz = pitZ[s.loc] + sl.z; }
  else { const sl = storeSlots[s.slot]; s.bx = storeX[s.loc - 12] + sl.x; s.by = sl.y; s.bz = sl.z; }
}

// --- labels (DOM overlay)
const labelsEl = $('labels');
const plabels = [], slabels = [], snum = [], ghosts = [];
for (let i = 0; i < 12; i++) { const d = document.createElement('div'); d.className = 'plabel'; d.textContent = '3'; labelsEl.appendChild(d); plabels.push(d); }
['You', 'Computer'].forEach(function (nm) {
  const d = document.createElement('div'); d.className = 'slabel'; d.innerHTML = '<b class="num">0</b><small>' + nm + '</small>';
  labelsEl.appendChild(d); slabels.push(d); snum.push(d.querySelector('.num'));
});
for (let i = 0; i < 14; i++) { const d = document.createElement('div'); d.className = 'ghost'; labelsEl.appendChild(d); ghosts.push(d); }
const pinEls = [], pinPits = []; // tutorial call-outs pinned to pits
for (let i = 0; i < 6; i++) { const d = document.createElement('div'); d.className = 'pin'; labelsEl.appendChild(d); pinEls.push(d); pinPits.push(-1); }
function setPit(p) { plabels[p].textContent = String(disp.count[p]); }
function setStore(i) { snum[i].textContent = String(disp.store[i]); }

// ================= camera, fit, projection =================
let W = 1, H = 1, portrait = false, fitDist = 14, camDirty = true;
const EL = 58 * Math.PI / 180;
const cam = { k: 1, az: 0, push: 0, pushT: 0, shake: 0, intro: 0, t0: performance.now() };
const _v = new THREE.Vector3();
function toWorld(x, y, z) { // board-local -> world, world group only rotates about y
  const s = Math.sin(world.rotation.y), c = Math.cos(world.rotation.y);
  return _v.set(x * c + z * s, y, -x * s + z * c);
}
function applyCamera() {
  const s = Math.sin(world.rotation.y), c = Math.cos(world.rotation.y);
  const tx = cam.push * s, tz = cam.push * c, d = fitDist * cam.k * (1 - Math.abs(cam.push) * 0.08);
  const sx = cam.shake > 0.001 ? (Math.random() - 0.5) * cam.shake : 0, sz = cam.shake > 0.001 ? (Math.random() - 0.5) * cam.shake : 0;
  camera.position.set(tx + sx + Math.sin(cam.az) * d * Math.cos(EL), d * Math.sin(EL), tz + sz + Math.cos(cam.az) * d * Math.cos(EL));
  camera.lookAt(tx, 0, tz); camera.updateMatrixWorld();
}
function fit() {
  W = window.innerWidth; H = window.innerHeight;
  portrait = W / H < 0.95;
  world.rotation.y = portrait ? Math.PI / 2 : 0;
  camera.aspect = W / H; camera.clearViewOffset();
  const top = $('top').getBoundingClientRect().bottom + 6, bottom = H - $('dock').getBoundingClientRect().top + 4, mx = 14;
  const availW = W - 2 * mx, availH = H - top - bottom;
  const cx = [], cy = [], cz = [];
  for (const sx of [-1, 1]) for (const yy of [0, -0.6]) for (const sz of [-1, 1]) { cx.push(sx * (L2 + 0.1)); cy.push(yy); cz.push(sz * (D2 + 0.05)); }
  const save = cam.k, sp = cam.push, sa = cam.az, ss = cam.shake; cam.k = 1; cam.push = 0; cam.az = 0; cam.shake = 0;
  let minx = 0, maxx = 0, miny = 0, maxy = 0;
  for (let it = 0; it < 14; it++) {
    camera.updateProjectionMatrix(); applyCamera();
    minx = miny = 1e9; maxx = maxy = -1e9;
    for (let i = 0; i < 8; i++) {
      const v = toWorld(cx[i], cy[i], cz[i]).project(camera);
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
    }
    fitDist *= Math.max((maxx - minx) / availW, (maxy - miny) / availH);
  }
  const offX = (mx + availW / 2) - (minx + maxx) / 2, offY = (top + availH / 2) - (miny + maxy) / 2;
  camera.setViewOffset(W, H, -offX, -offY, W, H);
  cam.k = save; cam.push = sp; cam.az = sa; cam.shake = ss;
  if (renderer) { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * qualityScale); renderer.setSize(W, H, false); }
  camera.updateProjectionMatrix(); applyCamera(); camDirty = true;
}
const scr = []; for (let i = 0; i < 14; i++) scr.push({ x: 0, y: 0 });
function project(x, y, z, out) { const v = toWorld(x, y, z).project(camera); out.x = (v.x * 0.5 + 0.5) * W; out.y = (-v.y * 0.5 + 0.5) * H; }
function computeScreen() {
  for (let i = 0; i < 12; i++) project(pitX[i], 0, pitZ[i], scr[i]);
  project(storeX[0], 0, 0, scr[12]); project(storeX[1], 0, 0, scr[13]);
}
const lp = { x: 0, y: 0 };
function layoutLabels() {
  computeScreen();
  for (let i = 0; i < 12; i++) {
    project(pitX[i], 0, pitZ[i] + (i < 6 ? 0.7 : -0.7), lp);
    plabels[i].style.transform = 'translate(' + lp.x.toFixed(1) + 'px,' + lp.y.toFixed(1) + 'px) translate(-50%,-50%)';
    ghosts[i].style.transform = 'translate(' + scr[i].x.toFixed(1) + 'px,' + scr[i].y.toFixed(1) + 'px) translate(-50%,-50%)';
  }
  for (let i = 0; i < pinEls.length; i++) {
    const q = pinPits[i]; if (q < 0) continue;
    project(pitX[q], 0, pitZ[q] + (q < 6 ? -0.72 : 0.72), lp);
    pinEls[i].style.transform = 'translate(' + lp.x.toFixed(1) + 'px,' + lp.y.toFixed(1) + 'px) translate(-50%,-50%)';
  }
  for (let i = 0; i < 2; i++) {
    project(storeX[i], 0, i === 0 ? 1.68 : -1.68, lp);
    slabels[i].style.transform = 'translate(' + lp.x.toFixed(1) + 'px,' + lp.y.toFixed(1) + 'px) translate(-50%,-50%)';
    ghosts[12 + i].style.transform = 'translate(' + scr[12 + i].x.toFixed(1) + 'px,' + scr[12 + i].y.toFixed(1) + 'px) translate(-50%,-50%)';
  }
}

// ================= effects, hand, glow =================
const dustTex = blobTexture('rgba(220,190,140,0.9)', 'rgba(220,190,140,0)'), glowTex = blobTexture('rgba(255,215,130,1)', 'rgba(255,200,90,0)');
function mkPool(n, tex, add) {
  const a = [];
  for (let i = 0; i < n; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
    sp.visible = false; sp.userData = { t0: 0, life: 1, size: 1 }; world.add(sp); a.push(sp);
  }
  return a;
}
const dustPool = mkPool(8, dustTex, false), glowPool = mkPool(6, glowTex, true);
function spawnFx(pool, x, y, z, size, life, now) {
  for (let i = 0; i < pool.length; i++) if (!pool[i].visible) {
    const sp = pool[i]; sp.position.set(x, y, z); sp.userData.t0 = now; sp.userData.life = life; sp.userData.size = size; sp.visible = true; return;
  }
}
function updateFx(pool, now, rise) {
  for (let i = 0; i < pool.length; i++) {
    const sp = pool[i]; if (!sp.visible) continue;
    const u = (now - sp.userData.t0) / sp.userData.life;
    if (u >= 1) { sp.visible = false; continue; }
    sp.scale.setScalar(sp.userData.size * (0.5 + u)); sp.material.opacity = 0.7 * (1 - u); sp.position.y += rise;
  }
}
const hand = new THREE.Group();
(function () {
  const m = new THREE.MeshStandardMaterial({ color: 0x9a6040, roughness: 0.8 });
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), m); palm.scale.set(1.1, 0.35, 1.2); hand.add(palm);
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.3, 8), m);
    f.rotation.x = Math.PI / 2 - 0.25; f.position.set(-0.15 + i * 0.1, -0.02, -0.3); hand.add(f);
  }
  const th = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.22, 8), m); th.rotation.z = 1.1; th.rotation.x = Math.PI / 2 - 0.5; th.position.set(0.25, -0.02, -0.1); hand.add(th);
  hand.children.forEach(function (c) { c.castShadow = true; });
  hand.visible = false; world.add(hand);
})();
const handP = { x: 0, y: 1.8, z: 0 }, handT = { x: 0, y: 1.8, z: 0 };
let handActive = false;
const handList = []; // ids of seeds currently in the hand

const glowRings = [];
const ringGeo = new THREE.RingGeometry(0.3, 0.52, 36); ringGeo.rotateX(-Math.PI / 2);
for (let i = 0; i < 12; i++) {
  const r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  r.position.set(pitX[i], 0.02, pitZ[i]); r.visible = false; world.add(r); glowRings.push(r);
}
const legalMask = new Array(12).fill(false);
let hoverPit = -1, glowOk = true;

// ================= audio =================
let actx = null, noiseBuf = null, lastTick = 0;
let muted = false;
try { muted = localStorage.getItem('gebeta.muted') === '1'; } catch (e) { /* storage unavailable */ }
function unlockAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume().catch(function () {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  try {
    actx = new AC();
    noiseBuf = actx.createBuffer(1, actx.sampleRate >> 1, actx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (actx.state === 'suspended') actx.resume().catch(function () {});
  } catch (e) { actx = null; }
}
function tone(type, f0, f1, t, dur, peak) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(t, dur, f0, f1, peak, q, type) {
  const s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = noiseBuf; f.type = type || 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(actx.destination); s.start(t, Math.random() * 0.3, dur + 0.05);
}
const sfx = {
  ok: function () { return actx && !muted; },
  tick: function (low) {
    if (!this.ok()) return; const n = performance.now(); if (n - lastTick < 22) return; lastTick = n;
    const t = actx.currentTime, f = (low ? 330 : 520) + Math.random() * 380;
    tone('triangle', f, f * 0.55, t, 0.07, 0.2); noise(t, 0.03, 2600, 1800, 0.08, 1.2);
  },
  lift: function () { if (!this.ok()) return; const t = actx.currentTime; noise(t, 0.3, 380, 1300, 0.16, 1.5); tone('sine', 150, 110, t, 0.15, 0.1); },
  capture: function () {
    if (!this.ok()) return; const t = actx.currentTime;
    tone('sine', 170, 55, t, 0.4, 0.5); noise(t, 0.25, 900, 300, 0.2, 0.8, 'lowpass');
    [520, 700, 880].forEach(function (f, i) { tone('triangle', f, f * 0.9, t + 0.08 + i * 0.07, 0.18, 0.14); });
  },
  win: function () { if (!this.ok()) return; const t = actx.currentTime; [392, 440, 523, 587, 784].forEach(function (f, i) { tone('sine', f, f, t + i * 0.16, 0.45, 0.2); tone('triangle', f * 2, f * 2, t + i * 0.16, 0.3, 0.05); }); },
  lose: function () { if (!this.ok()) return; const t = actx.currentTime; tone('triangle', 330, 320, t, 0.5, 0.18); tone('triangle', 247, 240, t + 0.35, 0.8, 0.18); },
  click: function () { if (!this.ok()) return; const t = actx.currentTime; tone('square', 1300, 900, t, 0.03, 0.05); }
};

// ================= display / animation engine =================
let moving = 0, cur = null;
const queue = [];
let qualityScale = 1;

function startSeg(s, bx, by, bz, t0, dur, arc, end, follow) {
  if (s.mode === 0) moving++;
  s.ax = s.x; s.ay = s.y; s.az = s.z; s.bx = bx; s.by = by; s.bz = bz; s.t0 = t0; s.dur = Math.max(0.01, dur); s.arc = arc;
  s.end = end; s.follow = !!follow; s.mode = 1; s.spx = (Math.random() - 0.5) * 8; s.spy = (Math.random() - 0.5) * 8; s.spz = (Math.random() - 0.5) * 8;
}
function setMode0(s) { if (s.mode !== 0) moving--; s.mode = 0; }
function landSeed(s, now) {
  s.mode = 2; s.t0 = now;
  if (s.loc < 12) { disp.count[s.loc]++; setPit(s.loc); sfx.tick(false); }
  else {
    const i = s.loc - 12; disp.store[i]++; setStore(i); sfx.tick(true);
    if (s.last) {
      slabels[i].classList.remove('pop'); void slabels[i].offsetWidth; slabels[i].classList.add('pop');
      spawnFx(dustPool, storeX[i], STORE_FLOOR + 0.3, 0, 1.6, 0.7, now); spawnFx(glowPool, storeX[i], STORE_FLOOR + 0.3, 0, 2.0, 0.6, now);
    }
  }
}
function updateSeeds(now, dt) {
  let any = false;
  for (let i = 0; i < NS; i++) {
    const s = seeds[i]; if (s.mode === 0) continue; any = true;
    if (s.mode === 1) {
      if (s.follow) { s.bx = handP.x + s.hox; s.by = handP.y - 0.08 + s.hoy; s.bz = handP.z + s.hoz; }
      let u = (now - s.t0) / s.dur;
      if (u < 0) continue;
      if (u >= 1) {
        s.x = s.bx; s.y = s.by; s.z = s.bz;
        if (s.end === 0) landSeed(s, now);
        else if (s.end === 1) s.mode = 3;
        else if (s.qHas) { s.qHas = false; startSeg(s, s.qx, s.qy, s.qz, s.t0 + s.dur + s.qdelay, s.qdur, s.qarc, 0, false); }
      } else {
        const e = u * u * (3 - 2 * u);
        s.x = s.ax + (s.bx - s.ax) * e; s.z = s.az + (s.bz - s.az) * e; s.y = s.ay + (s.by - s.ay) * e + s.arc * 4 * u * (1 - u);
        s.rx += s.spx * dt; s.ry += s.spy * dt; s.rz += s.spz * dt;
      }
    } else if (s.mode === 2) {
      const tb = now - s.t0;
      if (tb >= 0.26) { s.y = s.by; setMode0(s); } else s.y = s.by + 0.06 * Math.exp(-tb * 13) * Math.abs(Math.sin(tb * 24));
    } else if (s.mode === 3) {
      s.x = handP.x + s.hox; s.y = handP.y - 0.08 + s.hoy; s.z = handP.z + s.hoz;
    }
    writeSeed(s);
  }
  if (any) flushSeeds();
}
function rebuildFromState() {
  for (let i = 0; i < 12; i++) pitOcc[i].fill(-1);
  storeOcc[0].fill(-1); storeOcc[1].fill(-1);
  moving = 0; handList.length = 0; let id = 0;
  for (let p = 0; p < 12; p++) {
    disp.count[p] = 0;
    for (let k = 0; k < state.board[p] && id < NS; k++) { const s = seeds[id++]; s.loc = p; s.slot = allocSlot(pitOcc[p], s.id); disp.count[p]++; }
    setPit(p);
  }
  for (let i = 0; i < 2; i++) {
    disp.store[i] = 0;
    for (let k = 0; k < state.stores[i] && id < NS; k++) { const s = seeds[id++]; s.loc = 12 + i; s.slot = allocSlot(storeOcc[i], s.id); disp.store[i]++; }
    setStore(i);
  }
  for (let i = 0; i < NS; i++) { const s = seeds[i]; s.mode = 0; s.qHas = false; slotWorld(s); s.x = s.bx; s.y = s.by; s.z = s.bz; writeSeed(s); }
  flushSeeds();
}
function displayMatches() {
  for (let i = 0; i < 12; i++) if (disp.count[i] !== state.board[i]) return false;
  return disp.store[0] === state.stores[0] && disp.store[1] === state.stores[1];
}
function isIdle() { return queue.length === 0 && !cur && moving === 0; }

function setHandTarget(pit) { handT.x = pitX[pit]; handT.y = 0.95; handT.z = pitZ[pit] + (pit < 6 ? 0.2 : -0.2); }
function liftPit(pit, ts, now) {
  const occ = pitOcc[pit]; let n = 0;
  for (let k = 0; k < occ.length; k++) {
    if (occ[k] < 0) continue;
    const s = seeds[occ[k]]; occ[k] = -1; n++;
    s.hox = (Math.random() - 0.5) * 0.24; s.hoy = Math.random() * 0.08; s.hoz = (Math.random() - 0.5) * 0.24;
    startSeg(s, 0, 0, 0, now + n * 0.012 * ts, 0.28 * ts, 0.25, 1, true); handList.push(s.id);
  }
  disp.count[pit] = 0; setPit(pit); sfx.lift();
}
function sowSeed(pit, ts, now) {
  const id = handList.pop(); if (id === undefined) return;
  const s = seeds[id]; s.loc = pit; s.slot = allocSlot(pitOcc[pit], id); slotWorld(s); s.last = false;
  startSeg(s, s.bx, s.by, s.bz, now, Math.max(0.1, 0.24 * ts), 0.5, 0, false);
  setHandTarget(pit);
}
function flyToStore(pit, player, ts, now, lift, stagger0) {
  const occ = pitOcc[pit], ids = [];
  for (let k = 0; k < occ.length; k++) if (occ[k] >= 0) { ids.push(occ[k]); occ[k] = -1; }
  disp.count[pit] = 0; // seeds left the pit as they lift
  setPit(pit);
  const stag = Math.min(0.045, 0.5 / Math.max(1, ids.length)) * ts;
  for (let i = 0; i < ids.length; i++) {
    const s = seeds[ids[i]]; s.loc = 12 + player; s.slot = allocSlot(storeOcc[player], s.id); slotWorld(s); s.last = i === ids.length - 1;
    const tx = s.bx, ty = s.by, tz = s.bz;
    if (lift) {
      startSeg(s, s.x, s.y + 0.7, s.z, now, 0.22 * ts, 0.05, 2, false);
      s.qHas = true; s.qx = tx; s.qy = ty; s.qz = tz; s.qdur = Math.max(0.15, 0.5 * ts); s.qarc = 0.9; s.qdelay = i * stag;
    } else {
      startSeg(s, tx, ty, tz, now + stagger0 + i * stag, Math.max(0.15, 0.55 * ts), 0.9, 0, false);
    }
  }
  return ids.length;
}
function compile(rec, ts) {
  const ev = []; let t = 0, flightEnd = 0;
  const SEED = 0.115 * ts, FLIGHT = Math.max(0.1, 0.24 * ts);
  for (const st of rec) {
    if (st.t === 'lift') {
      t = Math.max(t, flightEnd);
      ev.push({ at: t, k: 'hand', pit: st.pit });
      const mv = 0.16 * ts; ev.push({ at: t + mv, k: 'lift', pit: st.pit });
      t += mv + 0.3 * ts + (st.relay ? 0.34 : 0.1) * ts; flightEnd = t;
    } else if (st.t === 'sow') {
      ev.push({ at: t, k: 'sow', pit: st.pit }); flightEnd = Math.max(flightEnd, t + FLIGHT); t += SEED;
    } else if (st.t === 'capture') {
      t = Math.max(t, flightEnd);
      ev.push({ at: t, k: 'capwait', pit: st.pit });
      t += 0.15;
      ev.push({ at: t, k: 'capture', pit: st.pit, n: st.n, player: st.player });
      t += (0.22 + 0.5 + 0.5) * ts; flightEnd = t;
    } else if (st.t === 'sweep') {
      t = Math.max(t, flightEnd) + 0.3 * ts;
      ev.push({ at: t, k: 'sweep', items: st.items });
      t += (0.55 + st.items.length * 0.12 + 0.3) * ts; flightEnd = t;
    }
  }
  return { ev: ev, end: Math.max(t, flightEnd) + 0.1 };
}
function runEvent(e, ts, now) {
  switch (e.k) {
    case 'hand': setHandTarget(e.pit); break;
    case 'lift': liftPit(e.pit, ts, now); break;
    case 'sow': sowSeed(e.pit, ts, now); break;
    case 'capwait': spawnFx(glowPool, pitX[e.pit], 0.1, pitZ[e.pit], 1.3, 0.5, now); break;
    case 'capture':
      flyToStore(e.pit, e.player, ts, now, true, 0); sfx.capture();
      spawnFx(dustPool, pitX[e.pit], 0.15, pitZ[e.pit], 1.2, 0.6, now);
      if (!reduced && e.n >= 6) cam.shake = Math.min(0.2, 0.08 + e.n * 0.006);
      break;
    case 'sweep':
      for (let i = 0; i < e.items.length; i++) flyToStore(e.items[i].pit, e.items[i].to, ts, now, false, i * 0.12 * ts);
      break;
  }
}
function snapAll() {
  queue.length = 0; cur = null; handActive = false; hand.visible = false; cam.pushT = 0; rebuildFromState(); refreshLegal();
}
function startScript(sc, now) {
  let total = 0; for (const q of queue) total += q.cost;
  let ts = queue.length > 3 ? 0.3 : queue.length > 1 ? 0.45 : 1;
  if (reduced) ts *= 0.6;
  ts = Math.min(ts, 6.5 / total);
  if (ts < 0.12) { snapAll(); return; }
  const c = compile(sc.rec, ts);
  cur = { ev: c.ev, end: c.end, t: 0, idx: 0, ts: ts, player: sc.player };
  if (!handActive) { handActive = true; hand.visible = true; const f = sc.rec[0]; handP.x = pitX[f.pit]; handP.y = 1.9; handP.z = pitZ[f.pit] + 0.6; }
  cam.pushT = reduced ? 0 : (sc.player === 0 ? 0.3 : -0.3);
}
function updateScripts(now, dt) {
  if (!cur && queue.length) startScript(queue[0], now);
  if (cur) {
    cur.t += dt;
    while (cur.idx < cur.ev.length && cur.ev[cur.idx].at <= cur.t) runEvent(cur.ev[cur.idx++], cur.ts, now);
    if (cur.idx >= cur.ev.length && cur.t >= cur.end && moving === 0) { queue.shift(); cur = null; }
    else if (cur.t > cur.end + 3) { snapAll(); }
    if (!cur && queue.length === 0) {
      handActive = false; hand.visible = false; cam.pushT = 0;
      if (!displayMatches()) rebuildFromState();
      refreshLegal();
    }
  }
  // hand glides
  const k = 1 - Math.exp(-dt * 12 / (cur ? Math.max(0.3, cur.ts) : 1));
  handP.x += (handT.x - handP.x) * k; handP.y += (handT.y - handP.y) * k; handP.z += (handT.z - handP.z) * k;
  if (hand.visible) hand.position.set(handP.x, handP.y, handP.z);
}

// ================= HUD, commentary =================
const captionEl = $('caption');
let voiceOn = false;
function say(text) { // speech is off by default and silent without an English voice
  if (!voiceOn || !('speechSynthesis' in window)) return;
  try {
    const v = window.speechSynthesis.getVoices().find(function (x) { return /^en/i.test(x.lang); });
    if (!v) return;
    const u = new SpeechSynthesisUtterance(text); u.voice = v; u.rate = 1.05;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
  } catch (e) { /* ignore */ }
}
function emit(kind, text) {
  captionEl.textContent = text; say(text);
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind: kind, text: text } }));
}
function schedule(kind, text, delay) {
  if (delay === 0) { emit(kind, text); return; }
  const id = setTimeout(function () { emit(kind, text); }, delay); commTimers.push(id);
}
function clearComm() { commTimers.forEach(clearTimeout); commTimers = []; }
function levelObj() { return E.difficulties.find(function (d) { return d.id === level; }); }
function updateHud() {
  const t = $('turn');
  let txt, mine = false;
  if (mode === 'tutorial' && tut) txt = 'Lesson ' + (tut.i + 1) + ' of ' + LESSONS.length;
  else if (state.over) txt = 'Game over';
  else if (mode === 'attract') txt = 'Demo: computer vs computer';
  else if (vsComputer) { mine = state.current === 0; txt = mine ? 'Your turn' : 'Computer is thinking'; }
  else txt = state.current === 0 ? 'Near row to play' : 'Far row to play';
  t.textContent = txt; t.classList.toggle('mine', mine);
  $('levelPill').textContent = 'Level: ' + (mode === 'attract' ? E.difficulties.find(function (d) { return d.id === attractLevel; }).name : levelObj().name);
  document.body.classList.toggle('playing', mode === 'play' || mode === 'attract' || mode === 'tutorial');
  document.body.classList.toggle('tutorial', mode === 'tutorial');
  $('demoNote').hidden = mode !== 'attract';
  if (document.body.className !== lastBodyCls) { lastBodyCls = document.body.className; fit(); } // the dock changed height
}
let lastBodyCls = '';
function refreshLegal() {
  const lm = E.legalMoves(state), idle = isIdle();
  let show = glowOk && mode !== 'attract' && !state.over && (!vsComputer || state.current === 0) && idle;
  if (mode === 'tutorial') { show = !!tut && tut.phase === 'wait' && idle; lm.length = 0; if (show) lm.push(LESSONS[tut.i].target); }
  for (let i = 0; i < 12; i++) { legalMask[i] = show && lm.indexOf(i) >= 0; plabels[i].classList.toggle('legal', legalMask[i]); }
}

// ================= core: play / reset =================
function doPlay(pit) {
  if (typeof pit !== 'number') return false;
  const who = state.current, rec = [];
  const res = E.applyMove(state, pit, rec);
  if (!res) return false;
  let sows = 0, lifts = 0, cap = false, sweep = false;
  for (const r of rec) { if (r.t === 'sow') sows++; else if (r.t === 'lift') lifts++; else if (r.t === 'capture') cap = true; else if (r.t === 'sweep') sweep = true; }
  queue.push({ rec: rec, player: who, cost: sows * 0.115 + lifts * 0.6 + (cap ? 1.4 : 0) + (sweep ? 1.4 : 0) + 0.3 });
  if (queue.length >= 6) snapAll(); else { let tot = 0; for (const q of queue) tot += q.cost; if (tot * 0.3 > 9) snapAll(); }
  lastMoveAt = performance.now(); endShown = false;
  if (res.relays > 0) stats.relays += res.relays;
  if (res.captured > 0) { stats.captures++; if (stats.glyphs.length < 40) stats.glyphs.push(who); }
  const info = { player: who, pit: pit, n: rec[0].n, sown: res.sown, relays: res.relays, captured: res.captured, store: state.stores[who], s0: state.stores[0], s1: state.stores[1], winner: state.winner };
  emit('move', E.commentary('move', info, commRng));
  let d = 0;
  if (res.relays > 0) schedule('relay', E.commentary('relay', info, commRng), (d += 600));
  if (res.captured > 0) schedule('capture', E.commentary('capture', info, commRng), (d += 600));
  if (state.over) schedule('gameover', E.commentary('gameover', info, commRng), (d += 600));
  refreshLegal(); updateHud(); previewPit(-1);
  return true;
}
function resetGame(seed, vs) {
  clearComm(); queue.length = 0; cur = null;
  for (let i = 0; i < 12; i++) state.board[i] = 3;
  state.stores[0] = state.stores[1] = 0; state.current = 0; state.over = false; state.winner = null;
  seedVal = (seed | 0); vsComputer = vs; commRng = E.mulberry32(seedVal ^ 0x5bd1e995);
  handActive = false; hand.visible = false; cam.pushT = 0;
  rebuildFromState(); endShown = false; $('endcard').hidden = true; restartAt = 0; lastMoveAt = performance.now();
  if (mode === 'attract' || mode === 'title' || mode === 'tutorial') { /* callers set mode */ }
  stats.captures = 0; stats.relays = 0; stats.glyphs.length = 0; $('shareText').hidden = true; $('shareMsg').textContent = '';
  hideTutorial(); refreshLegal(); updateHud(); previewPit(-1);
}
function startPlain(seed, vs) { mode = 'play'; resetGame(seed, vs); }
function startAttract() {
  mode = 'attract'; resetGame((Math.random() * 1e6) | 0, true); mode = 'attract';
  captionEl.textContent = 'Watch mode: the computer plays both sides. Tap anywhere to play.'; updateHud();
}
function aiPlay() {
  const pit = E.chooseMove(state, mode === 'attract' ? attractLevel : level, seedVal);
  if (pit !== null) doPlay(pit);
}
setInterval(function () {
  const now = performance.now();
  if (state.over) {
    if (mode === 'attract') { if (isIdle() && !restartAt) restartAt = now + 3500; if (restartAt && now >= restartAt) { restartAt = 0; startAttract(); } }
    return;
  }
  const want = mode === 'attract' || (vsComputer && state.current === 1);
  if (!want) return;
  const since = now - lastMoveAt;
  if (since >= (mode === 'attract' ? 900 : 650) && (isIdle() || since >= (mode === 'attract' ? 2300 : 2000))) aiPlay();
}, 100);

// ================= tutorial =================
// Four staged positions (36 seeds each). The player taps the glowing pit; any other tap gets a hint and changes nothing.
const LESSONS = [
  { name: 'A first move', board: [3, 0, 0, 0, 0, 0, 6, 6, 6, 6, 6, 3], stores: [0, 0], target: 0,
    ask: 'Tap the glowing pit. Its 3 seeds are lifted and sown one by one, anticlockwise.',
    after: 'You lifted the 3 seeds and dropped one in each of the next three pits. The last one landed in an empty pit and the pit after it is empty too, so there was nothing to take and the turn ended.' },
  { name: 'A relay', board: [1, 1, 2, 0, 0, 0, 6, 6, 5, 5, 5, 5], stores: [0, 0], target: 0,
    ask: 'This single seed will land on a pit that already holds a seed. Tap the glowing pit and watch what happens next.',
    after: 'Relay! Your seed landed on a pit that already had seeds, and the next pit was not empty, so you picked it up and kept sowing. A relay is how one move can travel a long way.' },
  { name: 'A capture', board: [1, 0, 4, 0, 0, 1, 5, 5, 5, 5, 5, 5], stores: [0, 0], target: 0,
    ask: 'Your seed is about to land in an empty pit, and the pit just after it is full. Tap the glowing pit.',
    after: 'Capture! The last seed landed in an empty pit, so you won every seed in the pit right after it: 4 seeds, straight into your store.' },
  { name: 'Finishing a game', board: [2, 0, 0, 0, 1, 0, 5, 0, 0, 0, 0, 0], stores: [13, 15], target: 4,
    ask: 'Late in a game: the computer has seeds in just one pit. Tap the glowing pit to capture them and finish the game.',
    after: 'Game over! The computer\'s row is empty, so you sweep the seeds left on your side into your store. You 21, Computer 15: the bigger store wins. You have learned the game!' }
];
let tut = null; // {i, phase: 'wait' | 'anim' | 'done'}
const tutText = $('tutText'), tutHint = $('tutHint');
function setPins(list) { // list of [pit, text]
  for (let i = 0; i < pinEls.length; i++) {
    if (i < list.length) { pinPits[i] = list[i][0]; pinEls[i].textContent = list[i][1]; pinEls[i].style.display = 'block'; }
    else { pinPits[i] = -1; pinEls[i].style.display = 'none'; }
  }
  layoutLabels();
}
function tutLoad(i) {
  const L = LESSONS[i];
  clearComm(); queue.length = 0; cur = null; handActive = false; hand.visible = false; cam.pushT = 0;
  for (let k = 0; k < 12; k++) state.board[k] = L.board[k];
  state.stores[0] = L.stores[0]; state.stores[1] = L.stores[1]; state.current = 0; state.over = false; state.winner = null;
  vsComputer = false; mode = 'tutorial'; tut = { i: i, phase: 'wait' };
  endShown = false; $('endcard').hidden = true; restartAt = 0; lastMoveAt = performance.now();
  rebuildFromState();
  $('tutorial').hidden = false; captionEl.hidden = true;
  $('tutHead').textContent = 'Lesson ' + (i + 1) + ' of ' + LESSONS.length + ': ' + L.name;
  tutText.textContent = L.ask; tutHint.textContent = '';
  $('tutNext').disabled = true; $('tutNext').textContent = i === LESSONS.length - 1 ? 'Finish' : 'Next';
  $('tutSkip').textContent = 'Skip';
  setPins([[L.target, 'Tap here']]);
  previewPit(-1); refreshLegal(); updateHud(); fit(); layoutLabels();
}
function showTutorial() { userInput(); tutLoad(0); }
function hideTutorial() { tut = null; $('tutorial').hidden = true; captionEl.hidden = false; setPins([]); }
function tutExit() { startPlain((Math.random() * 1e6) | 0, true); }
function tutHintMsg(pit) {
  let m;
  if (!tut || tut.phase === 'anim') m = 'Watch the seeds settle first.';
  else if (tut.phase === 'done') m = 'Press ' + $('tutNext').textContent + ' to carry on.';
  else if (pit >= 6 && pit <= 11) m = 'That row belongs to the computer. Tap the glowing pit on your row.';
  else if (pit >= 0 && pit < 6 && state.board[pit] < 1) m = 'That pit is empty, so there is nothing to sow. Tap the glowing pit.';
  else m = 'Not that one for this lesson. Tap the glowing pit; nothing has moved.';
  tutHint.textContent = m;
  const el = $('tutorial'); el.classList.remove('nudge'); void el.offsetWidth; if (!reduced) el.classList.add('nudge');
}
function tutTap(pit) {
  if (!tut || tut.phase !== 'wait' || !isIdle() || pit !== LESSONS[tut.i].target) { tutHintMsg(pit); return false; }
  tut.phase = 'anim'; tutHint.textContent = '';
  const s = E.cloneState(state), rec = []; E.applyMove(s, pit, rec);
  const marks = new Map(), put = function (p, txt) { marks.set(p, txt); };
  let lastSow = -1;
  for (const r of rec) { if (r.t === 'lift') put(r.pit, r.relay ? 'Relay' : 'Start'); else if (r.t === 'sow') lastSow = r.pit; }
  if (lastSow >= 0 && !marks.has(lastSow)) put(lastSow, 'Last seed');
  for (const r of rec) if (r.t === 'capture') put(r.pit, 'Captured ' + r.n);
  tut.pins = Array.from(marks.entries());
  setPins([]); tutText.textContent = 'Watch the seeds…'; $('tutNext').disabled = true;
  const ok = doPlay(pit); refreshLegal(); return ok;
}
function tutDone() { // the display has caught up with the state: now say what happened and why
  tut.phase = 'done';
  tutText.textContent = LESSONS[tut.i].after;
  setPins(tut.pins || []); $('tutNext').disabled = false; fit(); layoutLabels();
}
function tutStep(d) {
  const j = tut ? tut.i + d : 0;
  if (j >= LESSONS.length) tutExit(); else tutLoad(Math.max(0, j));
}

// ================= input =================
const hp = { x: 0, y: 0 };
function pitAt(cx, cy) {
  computeScreen();
  const spacing = Math.hypot(scr[0].x - scr[1].x, scr[0].y - scr[1].y), rad = Math.max(22, spacing * 0.52);
  let best = -1, bd = 1e9;
  for (let i = 0; i < 12; i++) { const d = Math.hypot(scr[i].x - cx, scr[i].y - cy); if (d < bd) { bd = d; best = i; } }
  return bd <= rad ? best : -1;
}
function previewPit(p) {
  for (let i = 0; i < 14; i++) ghosts[i].style.display = 'none';
  hoverPit = p;
  if (mode === 'tutorial' && !(tut && tut.phase === 'wait' && p === LESSONS[tut.i].target)) return;
  if (p < 0 || state.over || p < state.current * 6 || p >= state.current * 6 + 6 || state.board[p] < 1 || (vsComputer && state.current !== 0) || mode === 'attract') return;
  const s = E.cloneState(state), rec = [];
  E.applyMove(s, p, rec);
  const cnt = new Array(12).fill(0); let cap = 0, cp = 0;
  for (const r of rec) { if (r.t === 'sow') cnt[r.pit]++; else if (r.t === 'capture') { cap += r.n; cp = r.player; } }
  for (let i = 0; i < 12; i++) if (cnt[i] > 0) { ghosts[i].textContent = '+' + cnt[i]; ghosts[i].className = 'ghost'; ghosts[i].style.display = 'block'; }
  if (cap > 0) { ghosts[12 + cp].textContent = '+' + cap; ghosts[12 + cp].className = 'ghost cap'; ghosts[12 + cp].style.display = 'block'; }
}
function userInput() { touched = true; unlockAudio(); }
function humanTap(pit) {
  userInput();
  if (mode === 'tutorial') { if (tutTap(pit)) sfx.click(); return; }
  if (mode === 'attract') startPlain((Math.random() * 1e6) | 0, true);
  if (mode === 'title') mode = 'play';
  if (vsComputer && state.current === 1) return;
  if (doPlay(pit)) sfx.click();
  updateHud();
}
window.addEventListener('pointerdown', function (e) {
  userInput();
  if (e.target.closest && e.target.closest('button,select,.panel')) return;
  previewPit(pitAt(e.clientX, e.clientY));
}, true);
window.addEventListener('pointermove', function (e) {
  if (e.pointerType !== 'mouse' || (e.target.closest && e.target.closest('button,select,.panel'))) return;
  const p = pitAt(e.clientX, e.clientY);
  canvas.style.cursor = p >= 0 && legalMask[p] ? 'pointer' : 'default';
  if (p !== hoverPit) previewPit(p);
});
window.addEventListener('pointerup', function () { previewPit(-1); }, true);
window.addEventListener('pointercancel', function () { previewPit(-1); }, true);
window.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
window.addEventListener('click', function (e) {
  if (e.target.closest && e.target.closest('button,select,.panel')) return;
  const p = pitAt(e.clientX, e.clientY);
  if (p >= 0) humanTap(p); else if (mode === 'attract') humanTap(-1);
});
window.addEventListener('keydown', function (e) {
  if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  userInput();
  if (e.key >= '1' && e.key <= '6') humanTap((state.current * 6) + (+e.key - 1));
});

// ================= controls =================
const sel = $('level');
E.difficulties.forEach(function (d) { const o = document.createElement('option'); o.value = d.id; o.textContent = d.name; o.title = d.blurb; sel.appendChild(o); });
sel.value = level;
function setLevel(id) {
  const d = E.difficulties.find(function (x) { return x.id === id; }); if (!d) return false;
  level = id; sel.value = id; captionEl.textContent = d.blurb; updateHud(); return true;
}
sel.addEventListener('change', function () { userInput(); setLevel(sel.value); sfx.click(); });
function syncMute() { $('mute').textContent = muted ? 'Sound off' : 'Sound on'; }
$('mute').addEventListener('click', function () {
  userInput(); muted = !muted; try { localStorage.setItem('gebeta.muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
  syncMute(); sfx.click();
});
$('voice').addEventListener('click', function () { userInput(); voiceOn = !voiceOn; $('voice').textContent = voiceOn ? 'Voice on' : 'Voice off'; });
$('help').addEventListener('click', function () { userInput(); showTutorial(); });
$('watch').addEventListener('click', function () { userInput(); startAttract(); });
$('tutNext').addEventListener('click', function () { userInput(); if (tut && tut.phase === 'done') tutStep(1); });
$('tutSkip').addEventListener('click', function () { userInput(); tutStep(1); });
$('tutBack').addEventListener('click', function () { userInput(); tutStep(-1); });
$('tutClose').addEventListener('click', function () { userInput(); tutExit(); });
$('newgame').addEventListener('click', function () { userInput(); startPlain((Math.random() * 1e6) | 0, true); });
$('play').addEventListener('click', function () { userInput(); startPlain((Math.random() * 1e6) | 0, true); });
$('again').addEventListener('click', function () { userInput(); startPlain((Math.random() * 1e6) | 0, true); });
syncMute();
$('tibeb').style.backgroundImage = 'url(' + tibebDataURL() + ')';

// ================= frame loop =================
let lastT = performance.now() / 1000, lastStep = 0, frames = 0, frameAcc = 0;
function step(renderNow) {
  const now = performance.now() / 1000;
  if (now - lastStep < 0.004) return; lastStep = now;
  let dt = now - lastT; lastT = now; if (dt > 0.25) dt = 0.25;
  updateScripts(now, dt); updateSeeds(now, dt);
  updateFx(dustPool, now, 0.004); updateFx(glowPool, now, 0);
  // camera
  let dirty = camDirty; camDirty = false;
  if (!reduced) {
    if (cam.intro < 1) { cam.intro = Math.min(1, (performance.now() - cam.t0) / 3500); const e = 1 - Math.pow(1 - cam.intro, 3); cam.k = 1 + 0.35 * (1 - e); cam.az = 0.5 * (1 - e); dirty = true; }
    const dp = cam.pushT - cam.push; if (Math.abs(dp) > 0.0005) { cam.push += dp * (1 - Math.exp(-dt * 2.5)); dirty = true; }
    if (cam.shake > 0.001) { cam.shake *= Math.exp(-dt * 6); dirty = true; if (cam.shake <= 0.001) cam.shake = 0; }
  } else { cam.k = 1; cam.az = 0; cam.push = 0; }
  if (dirty) { applyCamera(); layoutLabels(); }
  // glow rings and smoke
  const pulse = 0.35 + 0.2 * Math.sin(now * 3.2);
  for (let i = 0; i < 12; i++) {
    const r = glowRings[i], on = legalMask[i] || (i === hoverPit && legalMask[i]);
    r.visible = on; if (on) r.material.opacity = i === hoverPit ? 0.8 : pulse;
  }
  for (let i = 0; i < smoke.length; i++) {
    const sp = smoke[i], ph = (now * 0.08 + sp.userData.ph) % 1;
    sp.position.set(-3.3 + Math.sin(ph * 9 + i) * 0.18 * ph * 3, TABLE_TOP + 0.15 + ph * 2.4, -2.75 + Math.cos(ph * 7 + i) * 0.1 * ph * 3);
    sp.scale.setScalar(0.18 + ph * 0.7); sp.material.opacity = 0.2 * Math.sin(Math.PI * ph);
  }
  if (tut && tut.phase === 'anim' && isIdle() && displayMatches()) tutDone();
  if (state.over && !endShown && mode !== 'attract' && mode !== 'tutorial' && isIdle()) showEnd();
  if (renderNow && renderer) {
    renderer.render(scene, camera);
    frames++; frameAcc += dt;
    if (frames >= 40) {
      const ms = frameAcc / frames * 1000; frames = 0; frameAcc = 0;
      if (ms > 25 && qualityScale > 0.4) {
        qualityScale *= 0.8; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * qualityScale); renderer.setSize(W, H, false);
        if (qualityScale < 0.55 && sun.castShadow) sun.castShadow = false;
      }
    }
  }
}
// ================= end card, share, challenge =================
function challengeCode() { return 'GEBETA-' + seedVal + '-' + level; }
function parseChallenge(str) {
  const m = /^\s*GEBETA-(-?\d{1,10})-([a-z]+)\s*$/i.exec(str || '');
  if (!m) return null;
  const id = m[2].toLowerCase();
  if (!E.difficulties.some(function (d) { return d.id === id; })) return null;
  return { seed: parseInt(m[1], 10) | 0, level: id };
}
function startChallenge(code) {
  const c = parseChallenge(code); if (!c) return false;
  startPlain(c.seed, true); setLevel(c.level);
  captionEl.textContent = 'Challenge ' + challengeCode() + ': same game, same opponent. You move first.';
  return true;
}
function resultInfo() {
  const w = state.winner, s0 = state.stores[0], s1 = state.stores[1], lv = levelObj();
  const lvNo = E.difficulties.indexOf(lv) + 1;
  const head = vsComputer ? (w === 0 ? 'You win!' : w === 1 ? 'The computer wins' : 'A draw') : (w === 0 ? 'Near row wins' : w === 1 ? 'Far row wins' : 'A draw');
  const line = vsComputer ? (w === 0 ? 'I beat ' + lv.name + ' ' + s0 + '-' + s1 : w === 1 ? lv.name + ' beat me ' + s1 + '-' + s0 : 'I drew with ' + lv.name + ' ' + s0 + '-' + s1)
    : (w === null ? 'Drew ' + s0 + '-' + s1 : (w === 0 ? 'Near row won ' + s0 + '-' + s1 : 'Far row won ' + s1 + '-' + s0));
  return { head: head, line: line, s0: s0, s1: s1, lv: lv, lvNo: lvNo, code: challengeCode() };
}
function glyphLine(sym) { // one symbol per capture: gold = mine, dark = the computer's
  if (!stats.glyphs.length) return 'No captures';
  return stats.glyphs.map(function (g) { return g === 0 ? sym[0] : sym[1]; }).join('');
}
function shareText() {
  const r = resultInfo();
  return 'Gebeta ገበጣ: ' + r.line + '\n' + glyphLine(['🟠', '⚫']) + '\nCan you beat it? ' + r.code;
}
function showEnd() {
  endShown = true;
  const r = resultInfo(), w = state.winner;
  $('endTitle').textContent = r.head;
  $('endScore').textContent = 'You ' + r.s0 + '  -  Computer ' + r.s1;
  $('endLevel').textContent = 'Opponent: level ' + r.lvNo + ' of ' + E.difficulties.length + ', ' + r.lv.name;
  $('endCaps').textContent = 'Captures: ' + stats.captures + '  ·  Relays: ' + stats.relays;
  $('endCode').textContent = r.code;
  $('shareText').value = shareText(); $('shareText').hidden = true; $('shareMsg').textContent = '';
  $('endcard').hidden = false;
  if (vsComputer) { if (w === 0) sfx.win(); else sfx.lose(); }
}
function copyShare() {
  const text = shareText(), ta = $('shareText'), msg = $('shareMsg');
  ta.value = text;
  const fallback = function () {
    ta.hidden = false; ta.focus(); ta.select();
    msg.textContent = 'Copying was blocked. The text is selected: press Ctrl+C, or hold and choose Copy.';
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { msg.textContent = 'Copied to the clipboard.'; }, fallback);
    else fallback();
  } catch (e) { fallback(); }
}
function drawTibeb(g, x, y, w, h, img) {
  const tw = img.width * (h / img.height);
  g.imageSmoothingEnabled = false;
  for (let px = x; px < x + w; px += tw) g.drawImage(img, px, y, tw, h);
}
function saveImage() {
  const r = resultInfo(), msg = $('shareMsg');
  const fontReady = document.fonts && document.fonts.load ? document.fonts.load('700 120px "Noto Sans Ethiopic"', 'ገበጣ').catch(function () {}) : Promise.resolve();
  const img = new Image();
  const imgReady = new Promise(function (res) { img.onload = res; img.onerror = res; img.src = tibebDataURL(); });
  Promise.all([fontReady, imgReady]).then(function () {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
    const g = c.getContext('2d'), cx = 540;
    const bg = g.createLinearGradient(0, 0, 0, 1350); bg.addColorStop(0, '#3a2414'); bg.addColorStop(1, '#1c120b');
    g.fillStyle = bg; g.fillRect(0, 0, 1080, 1350);
    g.strokeStyle = 'rgba(190,135,80,.12)'; g.lineWidth = 2; // faint wood grain
    for (let i = 0; i < 40; i++) { g.beginPath(); for (let x = 0; x <= 1080; x += 30) { const y = i * 34 + Math.sin(x * 0.008 + i) * 8; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#f3ead8'; g.font = '700 128px Georgia, serif'; g.fillText('Gebeta', cx, 190);
    g.fillStyle = '#e0a94a'; g.font = '700 110px "Noto Sans Ethiopic", serif'; g.fillText('ገበጣ', cx, 320);
    drawTibeb(g, 0, 370, 1080, 90, img);
    g.fillStyle = '#f3ead8'; g.font = '700 96px Georgia, serif'; g.fillText(r.head, cx, 620);
    g.fillStyle = '#e0a94a'; g.font = '700 150px Georgia, serif'; g.fillText(r.s0 + '  -  ' + r.s1, cx, 790);
    g.fillStyle = '#f3ead8'; g.font = '40px Georgia, serif'; g.fillText('You  vs  Computer', cx, 845);
    g.font = '46px Georgia, serif'; g.fillText('Opponent: level ' + r.lvNo + ', ' + r.lv.name, cx, 935);
    g.fillText('Captures ' + stats.captures + '   Relays ' + stats.relays, cx, 1000);
    const n = Math.min(stats.glyphs.length, 20), step = 44, x0 = cx - (n - 1) * step / 2;
    for (let i = 0; i < n; i++) { g.beginPath(); g.arc(x0 + i * step, 1060, 15, 0, Math.PI * 2); g.fillStyle = stats.glyphs[i] === 0 ? '#e0a94a' : '#120b06'; g.fill(); g.strokeStyle = '#f3ead8'; g.lineWidth = 2; g.stroke(); }
    g.fillStyle = '#e0a94a'; g.font = '700 52px "Courier New", monospace'; g.fillText(r.code, cx, 1170);
    g.fillStyle = '#f3ead8'; g.font = 'italic 34px Georgia, serif'; g.fillText('Can you beat it?', cx, 1220);
    drawTibeb(g, 0, 1260, 1080, 90, img);
    c.toBlob(function (blob) {
      if (!blob) { msg.textContent = 'Could not make the image.'; return; }
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'gebeta-' + r.code.toLowerCase() + '.png'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      msg.textContent = 'Image saved.';
    }, 'image/png');
  });
}
$('copyShare').addEventListener('click', function () { userInput(); copyShare(); });
$('saveImg').addEventListener('click', function () { userInput(); saveImage(); });
function openChallenge() { $('chalPanel').hidden = false; $('chalMsg').textContent = ''; $('chalInput').value = ''; $('chalInput').focus(); }
function submitChallenge() {
  userInput();
  if (startChallenge($('chalInput').value)) $('chalPanel').hidden = true;
  else $('chalMsg').textContent = 'That code does not look right. It should be like GEBETA-1234-neighbour.';
}
$('challenge').addEventListener('click', function () { userInput(); openChallenge(); });
$('chalGo').addEventListener('click', submitChallenge);
$('chalCancel').addEventListener('click', function () { userInput(); $('chalPanel').hidden = true; });
$('chalInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') submitChallenge(); });
function frame() { requestAnimationFrame(frame); step(true); }
setInterval(function () { if (performance.now() / 1000 - lastStep > 0.25) step(false); }, 100);
window.addEventListener('resize', function () { fit(); layoutLabels(); });

// ================= boot =================
fit(); resetGame(1, true); mode = 'title';
updateHud(); layoutLabels();
if (renderer) { sun.shadow.needsUpdate = true; }
requestAnimationFrame(frame);
(function () {
  let code = null;
  try { code = new URLSearchParams(window.location.search).get('challenge'); } catch (e) { /* no query */ }
  if (code !== null && !startChallenge(code)) captionEl.textContent = 'That challenge code does not look right. Press Challenge to try again.';
})();
setTimeout(function () { if (!touched && mode === 'title') startAttract(); }, 30000);

// ================= test hooks =================
function t(fn) { return function () { touched = true; return fn.apply(null, arguments); }; }
window.__game = {
  state: state,
  legalMoves: t(function () { return E.legalMoves(state); }),
  play: t(function (pit) { if (mode === 'tutorial') return tutTap(pit); if (mode === 'title') { mode = 'play'; updateHud(); } return doPlay(pit); }),
  reset: t(function (seed, opts) { startPlain(Number.isFinite(seed) ? seed : (Date.now() & 0xffffff), !(opts && opts.vsComputer === false)); return true; }),
  pitScreenPos: t(function (pit) { project(pitX[pit], 0, pitZ[pit], hp); return { x: hp.x, y: hp.y }; }),
  renderedCounts: t(function () {
    return { board: plabels.map(function (e) { return parseInt(e.textContent, 10); }), stores: snum.map(function (e) { return parseInt(e.textContent, 10); }) };
  }),
  idle: t(function () { return isIdle() && displayMatches(); }),
  difficulties: E.difficulties.map(function (d) { return { id: d.id, name: d.name, blurb: d.blurb }; }),
  setDifficulty: t(setLevel),
  aiMove: t(function () { return E.chooseMove(state, level, seedVal); }),
  attract: t(function (on) { if (on) startAttract(); else startPlain((Math.random() * 1e6) | 0, true); return true; })
};
