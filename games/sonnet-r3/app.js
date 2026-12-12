// Gebeta (ገበጣ): scene, animation, UI, commentary and the window.__game test API.
import * as THREE from './vendor/three.module.min.js';
import * as TX from './textures.js';
import * as SFX from './audio.js';

const Engine = window.GebetaEngine;
const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ layout constants
const PITR = 0.6, PITD = 0.34, PITCH = 1.4, ROWZ = 0.78;
const BL = 4.55, BH = 1.95, BTH = 0.5;        // board half length, half depth, thickness
const TABLE_Y = -BTH;                          // table top
const FLOOR_Y = -1.9;
const SEEDR = 0.108;
const SLOT_C = 0.14, SLOT_CAP = 11, SLOT_DY = 0.19;
const NS = 36;

function pitXZ(pit, out) {
  const col = pit < 6 ? pit : 11 - pit;
  out.x = (col - 2.5) * PITCH;
  out.z = pit < 6 ? ROWZ : -ROWZ;
}
const _pxz = { x: 0, z: 0 };
const RIMDIP = 0.05;
const RS = (PITR * PITR + (PITD - RIMDIP) * (PITD - RIMDIP)) / (2 * (PITD - RIMDIP));
function bowlY(r) {               // surface height at distance r from pit centre
  if (r >= PITR) { const t = Math.min(1, (r - PITR) / 0.1); return -RIMDIP * (1 - t) * (1 - t); }
  return -PITD + RS - Math.sqrt(RS * RS - r * r) + 0 * r;
}

// ------------------------------------------------------------------ renderer / scene
const canvasEl = $('stage');
function makeRenderer() {
  try {
    return new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    // no WebGL: keep the game playable (labels, API, rules) without the 3D picture
    const noop = () => {};
    return { shadowMap: {}, setPixelRatio: noop, setSize: noop, render: noop, setClearColor: noop, stub: true };
  }
}
const renderer = makeRenderer();
let pixelRatioCap = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatioCap);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.setClearColor(0x2a1a10);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 80);

const hemi = new THREE.HemisphereLight(0xffe4c0, 0x6b4a32, 0.95);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffc489, 2.7);
sun.position.set(-8, 6.5, 3.5);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.camera.left = -9; sun.shadow.camera.right = 9; sun.shadow.camera.top = 7; sun.shadow.camera.bottom = -7;
sun.shadow.camera.near = 2; sun.shadow.camera.far = 30;
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
sun.target.position.set(0, 0, 0);
scene.add(sun, sun.target);
const fill = new THREE.PointLight(0xffa860, 14, 22, 2);
fill.position.set(5, 3.5, 6);
scene.add(fill);

// ---- materials / textures
const woodBoard = TX.makeWood({ base: [150, 92, 50], dark: [84, 46, 22], seed: 3 });
woodBoard.map.repeat.set(1.2, 1.0); woodBoard.bump.repeat.set(1.2, 1.0);
const woodTable = TX.makeWood({ base: [104, 66, 38], dark: [52, 30, 16], seed: 9, w: 512, h: 512, marks: 120 });
woodTable.map.repeat.set(2, 1); woodTable.bump.repeat.set(2, 1);
const basketTex = TX.makeBasket();
basketTex.map.repeat.set(3, 1); basketTex.bump.repeat.set(3, 1);
const floorTex = TX.makeFloor(); floorTex.repeat.set(7, 7);
const seedTex = TX.makeSeedTex();

const matBoard = new THREE.MeshStandardMaterial({ map: woodBoard.map, bumpMap: woodBoard.bump, bumpScale: 1.6, roughness: 0.93, metalness: 0, vertexColors: true });
const matBoardSide = new THREE.MeshStandardMaterial({ map: woodBoard.map, bumpMap: woodBoard.bump, bumpScale: 1.2, roughness: 0.95, color: 0xcfa27a });
const matTable = new THREE.MeshStandardMaterial({ map: woodTable.map, bumpMap: woodTable.bump, bumpScale: 1.2, roughness: 0.95, color: 0xd9b090 });
const matFloor = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1 });
const matBasket = new THREE.MeshStandardMaterial({ map: basketTex.map, bumpMap: basketTex.bump, bumpScale: 2.5, roughness: 1, side: THREE.DoubleSide });

// ---- floor and table
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), matFloor);
floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR_Y; floor.receiveShadow = true;
scene.add(floor);

const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 1), matTable);
tableTop.castShadow = true; tableTop.receiveShadow = true;
scene.add(tableTop);
const legs = [];
for (let i = 0; i < 4; i++) {
  const l = new THREE.Mesh(new THREE.BoxGeometry(0.55, FLOOR_Y * -1 + TABLE_Y - 0.3, 0.55), matTable);
  l.castShadow = true; l.receiveShadow = true; scene.add(l); legs.push(l);
}

// ---- carved board: heightfield with bowls, rounded worn edges, darker smoother bowls
function buildBoard() {
  const step = 0.05;
  const nx = Math.round(BL * 2 / step), nz = Math.round(BH * 2 / step);
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3), col = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2);
  const idx = [];
  const centers = [];
  for (let p = 0; p < 12; p++) { pitXZ(p, _pxz); centers.push([_pxz.x, _pxz.z]); }
  let k = 0, ku = 0;
  const ER = 0.2;
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = -BL + i * step, z = -BH + j * step;
      let y = 0, shade = 1;
      let rmin = 9;
      for (let p = 0; p < 12; p++) {
        const dx = x - centers[p][0], dz = z - centers[p][1];
        const r = Math.sqrt(dx * dx + dz * dz);
        if (r < rmin) rmin = r;
      }
      if (rmin < PITR + 0.1) y = bowlY(rmin);
      // worn lighter ring where hands reach in, darker smooth interior
      if (rmin < PITR) shade = 0.5 + 0.5 * Math.pow(rmin / PITR, 3);
      else if (rmin < PITR + 0.2) shade = 1 + 0.28 * (1 - (rmin - PITR) / 0.2);
      // rounded outer edge
      const e = Math.min(BL - Math.abs(x), BH - Math.abs(z));
      if (e < ER) { const q = (ER - e) / ER; y -= ER * (1 - Math.sqrt(Math.max(0, 1 - q * q))); shade *= 1 + 0.25 * q; }
      // hand-carved unevenness
      y += (TX.vnoise(x * 1.7, z * 1.7, 4) - 0.5) * 0.02;
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      col[k] = col[k + 1] = col[k + 2] = shade; k += 3;
      uv[ku++] = (x + BL) / (BL * 2); uv[ku++] = (z + BH) / (BH * 2);
    }
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const boardMesh = new THREE.Mesh(buildBoard(), matBoard);
boardMesh.castShadow = true; boardMesh.receiveShadow = true;
scene.add(boardMesh);
const boardSide = new THREE.Mesh(new THREE.BoxGeometry(BL * 2, BTH - 0.2, BH * 2), matBoardSide);
boardSide.position.y = -0.2 - (BTH - 0.2) / 2; boardSide.castShadow = true; boardSide.receiveShadow = true;
scene.add(boardSide);

// ---- mesob-style baskets (the stores)
const basketPts = [];
[[0.02, 0], [0.5, 0], [0.7, 0.05], [0.86, 0.3], [0.96, 0.62], [1.0, 0.82], [0.93, 0.86], [0.86, 0.8], [0.78, 0.5], [0.68, 0.22], [0.6, 0.12], [0.02, 0.1]]
  .forEach((p) => basketPts.push(new THREE.Vector2(p[0], p[1])));
const basketGeo = new THREE.LatheGeometry(basketPts, 40);
const baskets = [new THREE.Group(), new THREE.Group()];
baskets.forEach((g) => {
  const m = new THREE.Mesh(basketGeo, matBasket);
  m.castShadow = true; m.receiveShadow = true; g.add(m); scene.add(g);
  g.position.y = TABLE_Y;
});
const BASKET_FLOOR = TABLE_Y + 0.1;

// ---- props: jebena, two sini cups, grass (only three)
const clay = new THREE.MeshStandardMaterial({ color: 0x4a3226, roughness: 0.9 });
const jebena = new THREE.Group();
{
  const prof = [[0.01, 0], [0.3, 0.02], [0.52, 0.18], [0.62, 0.45], [0.56, 0.72], [0.36, 0.95], [0.23, 1.15], [0.2, 1.4], [0.27, 1.55], [0.22, 1.57], [0.16, 1.4], [0.01, 1.3]].map((p) => new THREE.Vector2(p[0], p[1]));
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), clay);
  body.castShadow = true; body.receiveShadow = true; jebena.add(body);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 0.85, 10), clay);
  spout.position.set(0.55, 1.0, 0); spout.rotation.z = -0.75; spout.castShadow = true; jebena.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 8, 20, Math.PI), clay);
  handle.position.set(-0.22, 1.0, 0); handle.rotation.z = Math.PI / 2 + 0.2; handle.castShadow = true; jebena.add(handle);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.09, 8, 20), new THREE.MeshStandardMaterial({ color: 0xb8924f, roughness: 1 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.05; jebena.add(ring);
  jebena.scale.setScalar(0.8);
  scene.add(jebena);
}
const cups = [];
{
  const white = new THREE.MeshStandardMaterial({ color: 0xf0e8d6, roughness: 0.55 });
  const prof = [[0.01, 0], [0.12, 0], [0.16, 0.08], [0.2, 0.26], [0.19, 0.27], [0.15, 0.24], [0.01, 0.12]].map((p) => new THREE.Vector2(p[0], p[1]));
  const geo = new THREE.LatheGeometry(prof, 20);
  const sauG = new THREE.CylinderGeometry(0.3, 0.26, 0.03, 20);
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    const c = new THREE.Mesh(geo, white); c.position.y = 0.03; c.castShadow = true; c.receiveShadow = true; g.add(c);
    const s = new THREE.Mesh(sauG, white); s.position.y = 0.015; s.receiveShadow = true; g.add(s);
    scene.add(g); cups.push(g);
  }
}
{
  // fresh grass strewn on the floor round the table
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.025, 0, 0, 0.025, 0, 0, 0, 0.55, 0.12]), 3));
  blade.computeVertexNormals();
  const gm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: THREE.DoubleSide });
  const n = 520;
  const grass = new THREE.InstancedMesh(blade, gm, n);
  const r = TX.rng(77), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = 7 + r() * 8;
    p.set(Math.cos(a) * d * 1.15, FLOOR_Y, Math.sin(a) * d * 0.75);
    if (Math.abs(p.x) < 7.6 && Math.abs(p.z) < 5.2) { p.x *= 1.5; p.z *= 1.4; }
    e.set((r() - 0.5) * 0.7, r() * 6.28, (r() - 0.5) * 0.7);
    q.setFromEuler(e); s.setScalar(0.7 + r() * 0.9);
    m.compose(p, q, s); grass.setMatrixAt(i, m);
    c.setHSL(0.22 + r() * 0.05, 0.35 + r() * 0.2, 0.28 + r() * 0.14); grass.setColorAt(i, c);
  }
  grass.receiveShadow = true;
  scene.add(grass);
}

// ---- seeds: four pebble shapes, instanced
function pebbleGeo(variant) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const pos = g.attributes.position, v = new THREE.Vector3(), r = TX.rng(variant * 31 + 7);
  const ph = [r() * 6, r() * 6, r() * 6, r() * 6];
  const sx = 0.9 + r() * 0.25, sy = 0.62 + r() * 0.18, sz = 0.8 + r() * 0.25;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const n = 1 + 0.13 * Math.sin(v.x * 2.3 + ph[0]) + 0.1 * Math.sin(v.y * 3.1 + ph[1]) + 0.08 * Math.sin(v.z * 4.2 + ph[2]) + 0.05 * Math.sin((v.x + v.y) * 6 + ph[3]);
    pos.setXYZ(i, v.x * n * sx * SEEDR, v.y * n * sy * SEEDR, v.z * n * sz * SEEDR);
  }
  // smooth normals across shared positions (the icosahedron is non-indexed)
  const acc = new Map(), nrm = new Float32Array(pos.count * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const key = (i) => Math.round(pos.getX(i) * 5000) + ',' + Math.round(pos.getY(i) * 5000) + ',' + Math.round(pos.getZ(i) * 5000);
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    b.sub(a); c.sub(a); b.cross(c);
    for (let j = 0; j < 3; j++) {
      const kk = key(i + j); let t = acc.get(kk);
      if (!t) { t = new THREE.Vector3(); acc.set(kk, t); }
      t.add(b);
    }
  }
  for (let i = 0; i < pos.count; i++) { const t = acc.get(key(i)).clone().normalize(); nrm[i * 3] = t.x; nrm[i * 3 + 1] = t.y; nrm[i * 3 + 2] = t.z; }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}
const seedMat = new THREE.MeshStandardMaterial({ map: seedTex.map, bumpMap: seedTex.bump, bumpScale: 2, roughness: 1, metalness: 0 });
const seedMeshes = [];
for (let v = 0; v < 4; v++) {
  const m = new THREE.InstancedMesh(pebbleGeo(v), seedMat, NS / 4);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(m); seedMeshes.push(m);
}
const SEED_COLORS = [0xb8a48a, 0x8c7355, 0x6e5a48, 0xc9b08a, 0xa8603a, 0x5a4a3f, 0xd6c6a6, 0x7d6b5c, 0x9a7b4f, 0xa39481, 0x826248, 0xbfa57e];
{
  const r = TX.rng(1234), c = new THREE.Color();
  for (let s = 0; s < NS; s++) {
    c.setHex(SEED_COLORS[Math.floor(r() * SEED_COLORS.length)]);
    c.offsetHSL((r() - 0.5) * 0.02, (r() - 0.5) * 0.1, (r() - 0.5) * 0.08);
    seedMeshes[s & 3].setColorAt(s >> 2, c);
  }
}

// ---- hand (cupped palm that carries the seeds)
const hand = new THREE.Group();
const handScale = { v: 0 };
{
  const skin = new THREE.MeshStandardMaterial({ color: 0x7a4b30, roughness: 0.85, side: THREE.DoubleSide });
  const cup = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), skin);
  cup.scale.set(1, 0.45, 1.05); cup.position.y = -0.02; cup.castShadow = true; hand.add(cup);
  const capG = new THREE.CapsuleGeometry(0.075, 0.26, 4, 8);
  for (let i = 0; i < 4; i++) {
    const a = (-0.9 + i * 0.6);
    const f = new THREE.Mesh(capG, skin);
    f.position.set(Math.sin(a) * 0.5, 0.06, -Math.cos(a) * 0.46);
    f.rotation.set(-0.5 * Math.cos(a), 0, Math.sin(a) * 0.5);
    f.castShadow = true; hand.add(f);
  }
  const thumb = new THREE.Mesh(capG, skin); thumb.position.set(0.5, 0.05, 0.25); thumb.rotation.set(0.3, 0, -0.9); hand.add(thumb);
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.0, 4, 10), skin);
  arm.position.set(0, 0.35, 0.95); arm.rotation.x = 1.0; arm.castShadow = true; hand.add(arm);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.3, 14), new THREE.MeshStandardMaterial({ color: 0xefe6d0, roughness: 1 }));
  cuff.position.set(0, 0.75, 1.35); cuff.rotation.x = 1.0; hand.add(cuff);
  hand.visible = false;
  scene.add(hand);
}
const handPos = new THREE.Vector3(0, 1.2, 0), handTarget = new THREE.Vector3(0, 1.2, 0);
const HAND_H = 1.0;

// ---- glow rings (legal pits / hover) and dust puffs
const ringGeo = new THREE.RingGeometry(PITR * 0.9, PITR * 1.06, 40);
ringGeo.rotateX(-Math.PI / 2);
const rings = [];
for (let p = 0; p < 12; p++) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd58a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  pitXZ(p, _pxz); m.position.set(_pxz.x, 0.03, _pxz.z); m.visible = false; scene.add(m); rings.push(m);
}
const dustTex = TX.makeSoftDot('rgba(220,190,150,0.9)');
const glowTex = TX.makeSoftDot('rgba(255,210,120,1)');
const puffs = [];
for (let i = 0; i < 8; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: i < 5 ? dustTex : glowTex, transparent: true, opacity: 0, depthWrite: false }));
  s.visible = false; scene.add(s); puffs.push({ s, t0: 0, dur: 1, size: 1, on: false, glow: i >= 5 });
}

// ------------------------------------------------------------------ layout (landscape vs portrait)
let layout = 'landscape';
const fitPts = [];
for (let i = 0; i < 16; i++) fitPts.push(new THREE.Vector3());
const basketXZ = [{ x: 5.7, z: 0 }, { x: -5.7, z: 0 }];
const storeLblXZ = [{ x: 0, z: 0 }, { x: 0, z: 0 }];

function applyLayout(l) {
  layout = l;
  if (l === 'landscape') {
    basketXZ[0].x = BL + 1.2; basketXZ[0].z = 0; basketXZ[1].x = -BL - 1.2; basketXZ[1].z = 0;
    storeLblXZ[0].x = basketXZ[0].x; storeLblXZ[0].z = 1.5; storeLblXZ[1].x = basketXZ[1].x; storeLblXZ[1].z = 1.5;
    tableTop.scale.set(15.6, 1, 8.0);
    jebena.position.set(-6.5, TABLE_Y + 0.15, -3.0);
    cups[0].position.set(6.3, TABLE_Y + 0.15, 3.0); cups[1].position.set(5.5, TABLE_Y + 0.15, 3.35);
  } else {
    basketXZ[0].x = 0; basketXZ[0].z = BH + 1.2; basketXZ[1].x = 0; basketXZ[1].z = -BH - 1.2;
    storeLblXZ[0].x = 2.0; storeLblXZ[0].z = BH + 1.2; storeLblXZ[1].x = -2.0; storeLblXZ[1].z = -BH - 1.2;
    tableTop.scale.set(10.8, 1, 11.4);
    jebena.position.set(-3.9, TABLE_Y + 0.15, -4.2);
    cups[0].position.set(3.8, TABLE_Y + 0.15, 4.4); cups[1].position.set(3.1, TABLE_Y + 0.15, 4.75);
  }
  tableTop.position.set(0, TABLE_Y - 0.15, 0);
  const hx = tableTop.scale.x / 2 - 0.5, hz = tableTop.scale.z / 2 - 0.5;
  const lh = (FLOOR_Y - TABLE_Y + 0.3) / 2 + TABLE_Y - 0.3;
  [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]].forEach((p, i) => legs[i].position.set(p[0], lh, p[1]));
  for (let i = 0; i < 2; i++) baskets[i].position.set(basketXZ[i].x, TABLE_Y, basketXZ[i].z);
  // fit points: board, baskets, store labels
  let k = 0;
  const add = (x, y, z) => fitPts[k++].set(x, y, z);
  add(-BL, 0, -BH); add(BL, 0, -BH); add(-BL, 0, BH); add(BL, 0, BH);
  for (let i = 0; i < 2; i++) {
    add(basketXZ[i].x - 1, 0.3, basketXZ[i].z - 1); add(basketXZ[i].x + 1, 0.3, basketXZ[i].z + 1);
    add(basketXZ[i].x - 1, 0.3, basketXZ[i].z + 1); add(basketXZ[i].x + 1, 0.3, basketXZ[i].z - 1);
  }
  add(storeLblXZ[0].x, 0.4, storeLblXZ[0].z + (l === 'portrait' ? 0.5 : 0.2));
  add(storeLblXZ[1].x, 0.4, storeLblXZ[1].z + (l === 'portrait' ? -0.5 : 0.2));
  add(0, 0.5, BH + 0.2); add(0, 0.5, -BH - 0.2);
  relayoutStoreSeeds();
  renderer.shadowMap.needsUpdate = true;
}

// ------------------------------------------------------------------ camera
const camBase = { az: 0, el: 0.95, dist: 20, tx: 0, ty: -0.1, tz: 0, offY: 0 };
const cam = { estT0: 0, estDur: 3200, push: 0, pushZ: 0, shake: 0, shakeT: 0 };
const _v = new THREE.Vector3();
function placeCamera(az, el, dist, tx, ty, tz) {
  const ce = Math.cos(el);
  camera.position.set(tx + dist * Math.sin(az) * ce, ty + dist * Math.sin(el), tz + dist * Math.cos(az) * ce);
  camera.lookAt(tx, ty, tz);
  camera.updateMatrixWorld();
}
function ndcSpan(out) {
  let minX = 9, maxX = -9, minY = 9, maxY = -9;
  for (let i = 0; i < fitPts.length; i++) {
    _v.copy(fitPts[i]).project(camera);
    if (_v.x < minX) minX = _v.x; if (_v.x > maxX) maxX = _v.x;
    if (_v.y < minY) minY = _v.y; if (_v.y > maxY) maxY = _v.y;
  }
  out.minX = minX; out.maxX = maxX; out.minY = minY; out.maxY = maxY;
}
const _span = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
function fitCamera() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.clearViewOffset();
  const topPx = $('hud').getBoundingClientRect().bottom + 6;
  const botPx = h - $('bottom').getBoundingClientRect().top + 4;
  const yHi = 1 - 2 * topPx / h, yLo = -1 + 2 * botPx / h;
  camBase.el = layout === 'portrait' ? 1.08 : 0.95;
  camBase.tx = 0; camBase.ty = -0.1; camBase.tz = 0;
  let lo = 6, hi = 70;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    placeCamera(0, camBase.el, mid, 0, camBase.ty, 0);
    camera.updateProjectionMatrix();
    ndcSpan(_span);
    const fits = (_span.maxX - _span.minX) <= 1.9 && (_span.maxY - _span.minY) <= (yHi - yLo);
    if (fits) hi = mid; else lo = mid;
  }
  camBase.dist = hi;
  placeCamera(0, camBase.el, hi, 0, camBase.ty, 0);
  camera.updateProjectionMatrix();
  ndcSpan(_span);
  const cy = (_span.minY + _span.maxY) / 2, tc = (yHi + yLo) / 2;
  let offY = (cy - tc) * h / 2;
  camera.setViewOffset(w, h, 0, offY, w, h);
  ndcSpan(_span);
  const cy2 = (_span.minY + _span.maxY) / 2;
  if (Math.abs(cy2 - tc) > Math.abs(cy - tc)) { offY = -offY; camera.setViewOffset(w, h, 0, offY, w, h); }
  camBase.offY = offY;
}

// ------------------------------------------------------------------ game state (display-independent)
const state = { board: Engine.startBoard(), stores: [0, 0], current: 0, over: false, winner: null };
let vsComputer = true;
let levelId = 'neighbour';
try { const s = localStorage.getItem('gebeta-level'); if (s && Engine.levelById(s)) levelId = s; } catch (e) { /* ignore */ }
let rngA = TX.rng(1), rngC = TX.rng(2);
let mode = 'title';           // title | attract | game
let touched = false;
let aiTimer = null;
let moveCount = 0;
let gameSeed = 0;                              // seed of the current game (for the challenge code)
let stats = { caps: [], relays: 0 };           // per game: who made each capture (0/1), total relays
let lastTurn = null;                           // the most recent applied turn {pit, player, n0, rec, info}
const tut = { active: false, i: 0, stage: 'wait', savedVs: true, info: null };   // stage: wait | anim | done

// ------------------------------------------------------------------ seeds & animation
const sx = new Float32Array(NS), sy = new Float32Array(NS), sz = new Float32Array(NS);
const rotX = new Float32Array(NS), rotY = new Float32Array(NS), rotZ = new Float32Array(NS);
const spinX = new Float32Array(NS), spinY = new Float32Array(NS), spinZ = new Float32Array(NS);
const scl = new Float32Array(NS * 3);
const fx0 = new Float32Array(NS), fy0 = new Float32Array(NS), fz0 = new Float32Array(NS);
const fx1 = new Float32Array(NS), fy1 = new Float32Array(NS), fz1 = new Float32Array(NS);
const fT0 = new Float64Array(NS), fDur = new Float32Array(NS), fArc = new Float32Array(NS);
const bT0 = new Float64Array(NS);
const hox = new Float32Array(NS), hoy = new Float32Array(NS), hoz = new Float32Array(NS);
// mode: 0 rest, 1 flight, 2 bounce, 3 in hand, 4 flight to hand, 5 waiting to depart
const sMode = new Uint8Array(NS);
const sDK = new Int8Array(NS), sDI = new Int8Array(NS);     // destination kind (0 pit,1 store,2 hand) / index
const sSrc = new Int8Array(NS);                              // source pit whose label drops at departure (-1 none)
const sDelayArc = new Float32Array(NS);
{
  const r = TX.rng(99);
  for (let s = 0; s < NS; s++) {
    rotX[s] = r() * 6.28; rotY[s] = r() * 6.28; rotZ[s] = r() * 6.28;
    const u = 0.88 + r() * 0.3;
    scl[s * 3] = u * (0.92 + r() * 0.16); scl[s * 3 + 1] = u * (0.9 + r() * 0.2); scl[s * 3 + 2] = u * (0.92 + r() * 0.16);
  }
}
const pitSeeds = [], storeSeeds = [[], []], handSeeds = [];
for (let i = 0; i < 12; i++) pitSeeds.push([]);
const dB = new Array(12).fill(0), dS = [0, 0];

let clock = 0;   // animation clock, ms

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _eu = new THREE.Euler(), _p = new THREE.Vector3(), _sc = new THREE.Vector3();
const meshDirty = [false, false, false, false];
function writeSeed(s, spin) {
  _eu.set(rotX[s] + spinX[s] * spin, rotY[s] + spinY[s] * spin, rotZ[s] + spinZ[s] * spin);
  _q.setFromEuler(_eu);
  _p.set(sx[s], sy[s], sz[s]);
  _sc.set(scl[s * 3], scl[s * 3 + 1], scl[s * 3 + 2]);
  _m.compose(_p, _q, _sc);
  seedMeshes[s & 3].setMatrixAt(s >> 2, _m);
  meshDirty[s & 3] = true;
}

// slot positions (resting places), deterministic for each seat in a pit / basket / hand
const _slot = { x: 0, y: 0, z: 0 };
function pitSlot(pit, k) {
  pitXZ(pit, _pxz);
  const j = k % SLOT_CAP, L = (k / SLOT_CAP) | 0;
  const r = SLOT_C * Math.sqrt(j + 0.6), a = j * 2.39996 + L * 1.1 + pit * 0.7;
  _slot.x = _pxz.x + r * Math.cos(a); _slot.z = _pxz.z + r * Math.sin(a);
  _slot.y = bowlY(r) + SEEDR * 0.72 + L * SLOT_DY;
}
function storeSlot(p, k) {
  const j = k % SLOT_CAP, L = (k / SLOT_CAP) | 0;
  const r = 0.15 * Math.sqrt(j + 0.6), a = j * 2.39996 + L * 0.9 + p * 1.7;
  _slot.x = basketXZ[p].x + r * Math.cos(a); _slot.z = basketXZ[p].z + r * Math.sin(a);
  _slot.y = BASKET_FLOOR + SEEDR * 0.8 + L * SLOT_DY;
}
function handOffset(k) {
  const j = k % 9, L = (k / 9) | 0;
  const r = 0.1 * Math.sqrt(j + 0.6), a = j * 2.39996 + L;
  return { x: r * Math.cos(a), y: -0.2 + L * 0.14 + (j ? 0.02 : 0), z: r * Math.sin(a) };
}

function setLabel(i) {
  const el = pitLbl[i];
  const t = String(dB[i]);
  if (el.b.textContent !== t) el.b.textContent = t;
}
function setStoreLabel(p, pop) {
  const el = storeLbl[p];
  const t = String(dS[p]);
  if (el.b.textContent !== t) el.b.textContent = t;
  if (pop) { el.root.classList.remove('pop'); void el.root.offsetWidth; el.root.classList.add('pop'); }
}

function restSeed(s) {
  sMode[s] = 0; sx[s] = fx1[s]; sy[s] = fy1[s]; sz[s] = fz1[s];
  writeSeed(s, 0);
}
function land(s, silent) {
  if (sDK[s] === 0) { dB[sDI[s]]++; setLabel(sDI[s]); if (!silent) SFX.tick(false); }
  else if (sDK[s] === 1) { dS[sDI[s]]++; setStoreLabel(sDI[s], false); if (!silent) SFX.tick(true); }
  if (silent) { restSeed(s); return; }
  sMode[s] = 2; bT0[s] = clock;
  sx[s] = fx1[s]; sz[s] = fz1[s];
}
function beginFlight(s, destKind, destIdx, tx, ty, tz, dur, arc, delay) {
  sDK[s] = destKind; sDI[s] = destIdx;
  fx1[s] = tx; fy1[s] = ty; fz1[s] = tz;
  fArc[s] = arc;
  spinX[s] = (Math.random() - 0.5) * 9; spinY[s] = (Math.random() - 0.5) * 9; spinZ[s] = (Math.random() - 0.5) * 9;
  if (dur <= 0) { // instant
    if (sSrc[s] >= 0) { dB[sSrc[s]]--; setLabel(sSrc[s]); sSrc[s] = -1; }
    if (destKind === 2) { sMode[s] = 3; return; }
    land(s, true); return;
  }
  fDur[s] = dur; fT0[s] = clock + delay;
  sMode[s] = delay > 0 || sSrc[s] >= 0 ? 5 : 1;
  if (sMode[s] === 1) { fx0[s] = sx[s]; fy0[s] = sy[s]; fz0[s] = sz[s]; }
}
function relayoutStoreSeeds() {
  for (let p = 0; p < 2; p++) {
    const st = storeSeeds[p];
    for (let k = 0; k < st.length; k++) {
      const s = st[k];
      storeSlot(p, k);
      if (sMode[s] === 0 || sMode[s] === 2) { sx[s] = _slot.x; sy[s] = _slot.y; sz[s] = _slot.z; sMode[s] = 0; writeSeed(s, 0); }
      fx1[s] = _slot.x; fy1[s] = _slot.y; fz1[s] = _slot.z;
    }
  }
  flushMeshes();
}
function flushMeshes() {
  for (let i = 0; i < 4; i++) if (meshDirty[i]) { seedMeshes[i].instanceMatrix.needsUpdate = true; meshDirty[i] = false; }
}

/* rebuild the display straight from `state` (reset, and self-heal) */
function rebuildDisplay() {
  curMove = null; queue.length = 0; handSeeds.length = 0; handScale.v = 0; hand.visible = false;
  for (let i = 0; i < 12; i++) pitSeeds[i].length = 0;
  storeSeeds[0].length = 0; storeSeeds[1].length = 0;
  let id = 0;
  for (let p = 0; p < 12; p++) {
    for (let k = 0; k < state.board[p]; k++) {
      const s = id++; pitSeeds[p].push(s); pitSlot(p, k);
      sSrc[s] = -1; sx[s] = _slot.x; sy[s] = _slot.y; sz[s] = _slot.z; sMode[s] = 0; writeSeed(s, 0);
    }
    dB[p] = state.board[p]; setLabel(p);
  }
  for (let p = 0; p < 2; p++) {
    for (let k = 0; k < state.stores[p]; k++) {
      const s = id++; storeSeeds[p].push(s); storeSlot(p, k);
      sSrc[s] = -1; sx[s] = _slot.x; sy[s] = _slot.y; sz[s] = _slot.z; sMode[s] = 0; writeSeed(s, 0);
    }
    dS[p] = state.stores[p]; setStoreLabel(p, false);
  }
  for (; id < NS; id++) { sx[id] = 0; sy[id] = -5; sz[id] = 0; sMode[id] = 0; writeSeed(id, 0); }
  flushMeshes();
  endcard.hidden = true;
}

// ------------------------------------------------------------------ move animation (timeline of actions)
const queue = [];
let curMove = null;
const A = { LIFT: 0, SOW: 1, CAP: 2, SWEEP: 3, END: 4 };
const T = { liftFly: 280, beat: 190, sowGap: 112, flight: 250, capPause: 150, capFly: 560, sweepFly: 620 };

function buildActions(mv, f) {
  const acts = [];
  let t = 0, lastLand = 0;
  const push = (type, a, b, c) => acts.push({ t, type, a, b, c });
  for (let i = 0; i < mv.rec.length; i++) {
    const ev = mv.rec[i];
    if (ev.k === 'lift') {
      t = Math.max(t, lastLand);
      push(A.LIFT, ev.pit, ev.n);
      const stag = Math.min(34, 220 / Math.max(1, ev.n)) * f;
      t += (T.liftFly + T.beat) * f + (ev.n - 1) * stag;
    } else if (ev.k === 'sow') {
      push(A.SOW, ev.pit);
      lastLand = t + T.flight * f;
      t += T.sowGap * f;
    } else if (ev.k === 'cap') {
      t = Math.max(t, lastLand) + T.capPause * f;
      push(A.CAP, ev.pit, ev.player, ev.n);
      t += ev.n > 0 ? (T.capFly + 60 + ev.n * 28) * f : 0;
      lastLand = t;
    } else if (ev.k === 'sweep') {
      t = Math.max(t, lastLand) + 250 * f;
      push(A.SWEEP, ev.list, ev.player);
      let n = 0; for (const e of ev.list) n += e[1];
      t += (T.sweepFly + n * 55) * f;
      lastLand = t;
    }
  }
  t = Math.max(t, lastLand) + 120 * f;
  push(A.END);
  return acts;
}

function startMove(mv) {
  const qlen = queue.length + 1;
  const overdue = performance.now() - mv.enq > 6500;
  let f;
  if (qlen >= 6 || overdue) f = 0;
  else f = qlen <= 1 ? 1 : qlen === 2 ? 0.6 : qlen <= 4 ? 0.35 : 0.2;
  if (reduceMotion && f > 0) f *= 0.55;
  if (mode === 'attract' && f > 0) {
    f = Math.min(f, 0.85);
    const est = buildActions(mv, 1);
    const total = est[est.length - 1].t;
    if (total * f > 2200) f = Math.max(0.25, 2200 / total);
  }
  mv.f = f;
  mv.A = buildActions(mv, f);
  mv.i = 0; mv.t0 = clock;
  curMove = mv;
}

function setHandTarget(pit) {
  pitXZ(pit, _pxz);
  handTarget.set(_pxz.x, HAND_H, _pxz.z);
}

function execAction(mv, a) {
  const f = mv.f;
  switch (a.type) {
    case A.LIFT: {
      const st = pitSeeds[a.a];
      setHandTarget(a.a);
      if (f > 0) {
        if (!hand.visible || handScale.v < 0.05) { handPos.set(handTarget.x, HAND_H + 0.5, handTarget.z + (mv.mover === 0 ? 1.8 : -1.8)); }
        hand.visible = true; hand.rotation.y = mv.mover === 0 ? 0 : Math.PI;
        SFX.lift();
      }
      const stag = Math.min(34, 220 / Math.max(1, st.length)) * f;
      for (let i = 0; i < st.length; i++) {
        const s = st[i];
        const o = handOffset(handSeeds.length);
        hox[s] = o.x; hoy[s] = o.y; hoz[s] = o.z;
        handSeeds.push(s);
        sSrc[s] = a.a;
        beginFlight(s, 2, 0, 0, 0, 0, T.liftFly * f, 0.35, i * stag);
      }
      st.length = 0;
      if (f === 0) { dB[a.a] = 0; setLabel(a.a); }
      break;
    }
    case A.SOW: {
      const s = handSeeds.pop();
      if (s === undefined) break;
      setHandTarget(a.a);
      const k = pitSeeds[a.a].length;
      pitSeeds[a.a].push(s);
      pitSlot(a.a, k);
      sSrc[s] = -1;
      if (f > 0 && sMode[s] === 3) { sx[s] = handPos.x + hox[s]; sy[s] = handPos.y + hoy[s]; sz[s] = handPos.z + hoz[s]; }
      beginFlight(s, 0, a.a, _slot.x, _slot.y, _slot.z, T.flight * f, 0.45 + Math.random() * 0.15, 0);
      if (sMode[s] === 1) { fx0[s] = sx[s]; fy0[s] = sy[s]; fz0[s] = sz[s]; }
      break;
    }
    case A.CAP: {
      const pit = a.a, pl = a.b, st = pitSeeds[pit];
      if (st.length === 0) break;
      pitXZ(pit, _pxz);
      if (f > 0) { puff(_pxz.x, 0.2, _pxz.z, false, 0.9); if (st.length >= 6 && !reduceMotion) { cam.shake = 0.09; cam.shakeT = clock; } }
      const n = st.length;
      for (let i = 0; i < n; i++) {
        const s = st[i], k = storeSeeds[pl].length;
        storeSeeds[pl].push(s);
        storeSlot(pl, k);
        sSrc[s] = pit;
        beginFlight(s, 1, pl, _slot.x, _slot.y, _slot.z, T.capFly * f, 1.6, i * 28 * f);
      }
      st.length = 0;
      if (f === 0) { dB[pit] = 0; setLabel(pit); }
      mv.fx = { t: clock + (T.capFly + n * 28) * f, pl, n };
      if (f === 0) { setStoreLabel(pl, false); }
      if (f > 0) { SFX.capture(n); }
      break;
    }
    case A.SWEEP: {
      const list = a.a, pl = a.b;
      let i = 0;
      for (const e of list) {
        const st = pitSeeds[e[0]];
        for (let q = 0; q < st.length; q++) {
          const s = st[q], k = storeSeeds[pl].length;
          storeSeeds[pl].push(s); storeSlot(pl, k);
          sSrc[s] = e[0];
          beginFlight(s, 1, pl, _slot.x, _slot.y, _slot.z, T.sweepFly * f, 1.1, i++ * 55 * f);
        }
        st.length = 0;
        if (f === 0) { dB[e[0]] = 0; setLabel(e[0]); }
      }
      if (f > 0) SFX.lift();
      break;
    }
    case A.END:
      break;
  }
}

function finishMove() {
  const mv = curMove; curMove = null;
  if (mv.fx && mv.f > 0) {
    const p = mv.fx.pl;
    puff(basketXZ[p].x, 0.4, basketXZ[p].z, true, 1.6);
    setStoreLabel(p, true);
  }
  if (mv.over) onGameDisplayEnd(mv);
}

function processQueue() {
  for (let guard = 0; guard < 400; guard++) {
    if (!curMove) {
      if (!queue.length) return;
      startMove(queue.shift());
    }
    const mv = curMove, rel = clock - mv.t0;
    while (mv.i < mv.A.length && mv.A[mv.i].t <= rel) {
      execAction(mv, mv.A[mv.i]);
      mv.i++;
    }
    if (mv.i >= mv.A.length) { finishMove(); continue; }
    return;
  }
}

function puff(x, y, z, glow, size) {
  for (let i = 0; i < puffs.length; i++) {
    const pf = puffs[i];
    if (pf.on || pf.glow !== glow) continue;
    pf.on = true; pf.t0 = clock; pf.dur = glow ? 650 : 800; pf.size = size;
    pf.s.position.set(x, y, z); pf.s.visible = true; pf.s.material.opacity = 0.8;
    return;
  }
}

function seedsBusy() {
  for (let s = 0; s < NS; s++) { const m = sMode[s]; if (m === 1 || m === 2 || m === 4 || m === 5) return true; }
  return false;
}

const _eo = { x: 0 };
function updateSeeds() {
  let moved = false;
  for (let s = 0; s < NS; s++) {
    const m = sMode[s];
    if (m === 0) continue;
    moved = true;
    if (m === 5) {
      if (clock < fT0[s]) {
        if (sDK[s] === 2) { /* waits in the pit */ }
        continue;
      }
      if (sSrc[s] >= 0) { dB[sSrc[s]]--; setLabel(sSrc[s]); sSrc[s] = -1; }
      fx0[s] = sx[s]; fy0[s] = sy[s]; fz0[s] = sz[s];
      sMode[s] = sDK[s] === 2 ? 4 : 1;
      fT0[s] = clock;
    }
    const mm = sMode[s];
    if (mm === 1 || mm === 4) {
      let p = (clock - fT0[s]) / fDur[s];
      let tx = fx1[s], ty = fy1[s], tz = fz1[s];
      if (mm === 4) { tx = handPos.x + hox[s]; ty = handPos.y + hoy[s]; tz = handPos.z + hoz[s]; }
      if (p >= 1) {
        if (mm === 4) { sMode[s] = 3; sx[s] = tx; sy[s] = ty; sz[s] = tz; writeSeed(s, 0); }
        else { land(s, false); sy[s] = fy1[s]; writeSeed(s, 0); }
        continue;
      }
      if (p < 0) p = 0;
      const e = p * p * (3 - 2 * p);
      sx[s] = fx0[s] + (tx - fx0[s]) * e;
      sz[s] = fz0[s] + (tz - fz0[s]) * e;
      sy[s] = fy0[s] + (ty - fy0[s]) * p + 4 * p * (1 - p) * fArc[s] * (1 + 0.3 * Math.abs(tx - fx0[s]) * 0.15);
      writeSeed(s, 1 - p);
    } else if (m === 2) {
      const tau = (clock - bT0[s]) / 1000;
      if (tau > 0.5) { restSeed(s); continue; }
      sy[s] = fy1[s] + 0.05 * Math.exp(-9 * tau) * Math.abs(Math.sin(tau * 22));
      writeSeed(s, 0);
    } else if (m === 3) {
      sx[s] = handPos.x + hox[s]; sy[s] = handPos.y + hoy[s]; sz[s] = handPos.z + hoz[s];
      writeSeed(s, 0);
    }
  }
  if (moved) { renderer.shadowMap.needsUpdate = true; flushMeshes(); }
}

function updateHand(dt) {
  const k = 1 - Math.exp(-dt * 16);
  handPos.x += (handTarget.x - handPos.x) * k;
  handPos.y += (handTarget.y - handPos.y) * k;
  handPos.z += (handTarget.z - handPos.z) * k;
  const want = curMove && curMove.f > 0 ? 1 : 0;
  handScale.v += (want - handScale.v) * (1 - Math.exp(-dt * 9));
  if (want) hand.visible = true;
  else if (handScale.v < 0.02) hand.visible = false;
  hand.position.set(handPos.x, handPos.y - 0.12, handPos.z);
  const sc = Math.max(0.001, handScale.v);
  hand.scale.set(sc, sc, sc);
  if (hand.visible) renderer.shadowMap.needsUpdate = true;
}

function updatePuffs() {
  for (let i = 0; i < puffs.length; i++) {
    const pf = puffs[i];
    if (!pf.on) continue;
    const p = (clock - pf.t0) / pf.dur;
    if (p >= 1) { pf.on = false; pf.s.visible = false; continue; }
    const sc = pf.size * (0.5 + p * (pf.glow ? 1.8 : 1.4));
    pf.s.scale.set(sc, sc, sc);
    pf.s.material.opacity = (1 - p) * (pf.glow ? 0.9 : 0.6);
    if (!pf.glow) pf.s.position.y += 0.002;
  }
}

// ------------------------------------------------------------------ DOM labels
const labelsEl = $('labels');
const pitLbl = [], storeLbl = [], ghostEl = [];
const lblX = new Float32Array(32), lblY = new Float32Array(32);
for (let i = 0; i < 12; i++) {
  const root = document.createElement('div'); root.className = 'lbl'; root.dataset.pit = i;
  const b = document.createElement('b'); b.textContent = '3'; root.appendChild(b);
  labelsEl.appendChild(root); pitLbl.push({ root, b });
}
for (let p = 0; p < 2; p++) {
  const root = document.createElement('div'); root.className = 'lbl store'; root.dataset.store = p;
  const i = document.createElement('i'); i.textContent = p === 0 ? 'You' : 'Computer';
  const b = document.createElement('b'); b.textContent = '0';
  root.appendChild(i); root.appendChild(b);
  labelsEl.appendChild(root); storeLbl.push({ root, b, i });
}
for (let i = 0; i < 12; i++) {
  const g = document.createElement('div'); g.className = 'ghost'; labelsEl.appendChild(g); ghostEl.push(g);
}
const _lp = new THREE.Vector3();
function projectTo(x, y, z, out) {
  _lp.set(x, y, z).project(camera);
  out.x = (_lp.x * 0.5 + 0.5) * window.innerWidth;
  out.y = (-_lp.y * 0.5 + 0.5) * window.innerHeight;
}
const _sp = { x: 0, y: 0 };
const ghostOn = new Uint8Array(12);
function updateLabels() {
  for (let i = 0; i < 12; i++) {
    pitXZ(i, _pxz);
    projectTo(_pxz.x, 0, _pxz.z + (i < 6 ? PITR + 0.32 : -PITR - 0.32), _sp);
    const el = pitLbl[i].root;
    if (Math.abs(lblX[i] - _sp.x) > 0.25 || Math.abs(lblY[i] - _sp.y) > 0.25) {
      lblX[i] = _sp.x; lblY[i] = _sp.y;
      el.style.transform = 'translate(' + (_sp.x - el.offsetWidth / 2).toFixed(1) + 'px,' + (_sp.y - 13).toFixed(1) + 'px)';
    }
    if (ghostOn[i]) {
      projectTo(_pxz.x, 0.1, _pxz.z, _sp);
      ghostEl[i].style.transform = 'translate(' + (_sp.x - ghostEl[i].offsetWidth / 2).toFixed(1) + 'px,' + (_sp.y - 24).toFixed(1) + 'px)';
    }
  }
  for (let p = 0; p < 2; p++) {
    projectTo(storeLblXZ[p].x, 0.3, storeLblXZ[p].z, _sp);
    const el = storeLbl[p].root, k = 12 + p;
    if (Math.abs(lblX[k] - _sp.x) > 0.25 || Math.abs(lblY[k] - _sp.y) > 0.25) {
      lblX[k] = _sp.x; lblY[k] = _sp.y;
      el.style.transform = 'translate(' + (_sp.x - el.offsetWidth / 2).toFixed(1) + 'px,' + (_sp.y - 18).toFixed(1) + 'px)';
    }
  }
  for (let i = 0; i < 6; i++) {
    if (callPit[i] < 0) continue;
    pitXZ(callPit[i], _pxz);
    projectTo(_pxz.x, 0.1, _pxz.z, _sp);
    const el = calls[i], k = 16 + i;
    if (Math.abs(lblX[k] - _sp.x) > 0.25 || Math.abs(lblY[k] - _sp.y) > 0.25) {
      lblX[k] = _sp.x; lblY[k] = _sp.y;
      el.style.transform = 'translate(' + (_sp.x - el.offsetWidth / 2).toFixed(1) + 'px,' + (_sp.y - 30 - callRow[i] * 24).toFixed(1) + 'px)';
    }
  }
}

// ------------------------------------------------------------------ input: hit-testing against pit screen positions
const pitPx = new Float32Array(12 * 3);
function computePitScreen() {
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const w = window.innerWidth, h = window.innerHeight;
  for (let p = 0; p < 12; p++) {
    pitXZ(p, _pxz);
    _lp.set(_pxz.x, 0.05, _pxz.z).project(camera);
    const cx = (_lp.x * 0.5 + 0.5) * w, cy = (-_lp.y * 0.5 + 0.5) * h;
    _lp.set(_pxz.x + PITR, 0.05, _pxz.z).project(camera);
    const rx = (_lp.x * 0.5 + 0.5) * w;
    pitPx[p * 3] = cx; pitPx[p * 3 + 1] = cy; pitPx[p * 3 + 2] = Math.abs(rx - cx);
  }
}
function pitAt(x, y) {
  computePitScreen();
  let best = -1, bd = 1e9;
  for (let p = 0; p < 12; p++) {
    const dx = x - pitPx[p * 3], dy = y - pitPx[p * 3 + 1];
    const d = Math.sqrt(dx * dx + dy * dy);
    const lim = Math.max(26, pitPx[p * 3 + 2] * 1.15);
    if (d < lim && d < bd) { bd = d; best = p; }
  }
  return best;
}

let hoverPit = -1, lastPointerUp = 0;
function humanCanAct() { return !(vsComputer && state.current === 1) && mode !== 'attract'; }
function onFirstInput() {
  touched = true;
  SFX.unlock();
}
function tapPit(pit) {
  if (tut.active) { tutorialPlay(pit); return; }
  if (mode === 'attract') { endAttract(true); }
  if (vsComputer && state.current === 1) return;   // computer's turn: its pits do nothing
  game.play(pit);
}
canvasEl.addEventListener('pointerdown', (e) => {
  onFirstInput();
  if (mode === 'attract') { endAttract(true); }
  if (!helpEl.hidden) helpEl.hidden = true;
  const p = pitAt(e.clientX, e.clientY);
  setHover(p);
  e.preventDefault();
});
canvasEl.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' && e.buttons === 0) return;
  setHover(pitAt(e.clientX, e.clientY));
});
canvasEl.addEventListener('pointerup', (e) => {
  onFirstInput();
  const p = pitAt(e.clientX, e.clientY);
  lastPointerUp = performance.now();
  if (e.pointerType === 'touch') setHover(-1);
  if (p >= 0) tapPit(p);
  e.preventDefault();
});
canvasEl.addEventListener('pointercancel', () => setHover(-1));
canvasEl.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') setHover(-1); });
canvasEl.addEventListener('click', (e) => {
  onFirstInput();
  if (performance.now() - lastPointerUp < 600) return;   // already handled by pointerup
  const p = pitAt(e.clientX, e.clientY);
  if (p >= 0) tapPit(p);
});
canvasEl.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
canvasEl.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
window.addEventListener('keydown', () => { touched = true; SFX.unlock(); });
window.addEventListener('pointermove', () => { touched = true; }, { passive: true });
window.addEventListener('touchstart', () => { touched = true; }, { passive: true });
window.addEventListener('wheel', (e) => { if (!(e.target.closest && e.target.closest('.card'))) e.preventDefault(); }, { passive: false });

function setHover(p) {
  if (p === hoverPit) return;
  hoverPit = p;
  refreshGhost();
}
function refreshGhost() {
  ghostOn.fill(0);
  for (let i = 0; i < 12; i++) ghostEl[i].style.display = 'none';
  if (tut.active && (tut.stage !== 'wait' || hoverPit !== LESSONS[tut.i].target)) return;
  if (hoverPit < 0 || state.over || !humanCanAct() || state.board[hoverPit] === 0 || Engine.owner(hoverPit) !== state.current) return;
  const rec = [], b = state.board.slice(), st = state.stores.slice();
  Engine.applyTurn(b, st, state.current, hoverPit, rec);
  const cnt = new Array(12).fill(0);
  let capPit = -1, capN = 0, endPit = -1;
  for (const ev of rec) {
    if (ev.k === 'sow') { cnt[ev.pit]++; endPit = ev.pit; }
    if (ev.k === 'cap' && ev.n > 0) { capPit = ev.pit; capN = ev.n; }
  }
  for (let i = 0; i < 12; i++) {
    const el = ghostEl[i];
    let txt = '';
    if (cnt[i] > 0) txt = '+' + cnt[i];
    if (i === capPit) txt = 'take ' + capN;
    if (!txt) continue;
    el.textContent = txt; el.style.display = 'block'; ghostOn[i] = 1;
    el.className = 'ghost' + (i === endPit || i === capPit ? ' end' : '');
  }
}

// ------------------------------------------------------------------ commentary
const L = {
  move: [
    (c) => `${c.who} play${c.s} pit ${c.col}: ${c.n} seeds set off.`,
    (c) => `Pit ${c.col} for ${c.who}: ${c.n} seeds in hand.`,
    (c) => `${c.who} scoop${c.s} ${c.n} seeds from pit ${c.col}.`,
    (c) => `${c.who} open${c.s} with pit ${c.col}, sowing ${c.n}.`,
    (c) => `Here come ${c.n} seeds from pit ${c.col}, sown by ${c.who}.`
  ],
  relay: [
    (c) => `Relay! ${c.r} ${c.rw} keep the seeds rolling.`,
    (c) => `${c.r} ${c.rw} this turn. The seeds keep moving!`,
    (c) => `The seeds roll on: ${c.r} ${c.rw}.`,
    (c) => `${c.r} ${c.rw}. Lift, sow, repeat!`
  ],
  capture: [
    (c) => `${c.who} capture${c.s} ${c.k} seeds! Score ${c.a}-${c.b}.`,
    (c) => `${c.k} seeds into the store. It's ${c.a} to ${c.b}.`,
    (c) => `A catch of ${c.k}! Score now ${c.a}-${c.b}.`,
    (c) => `${c.k} seeds taken by ${c.who}. ${c.a}-${c.b}.`
  ],
  winYou: [
    (c) => `Game over: you win ${c.a} to ${c.b}. Beautifully played!`,
    (c) => `Final score ${c.a}-${c.b}. You win! Well sown.`,
    (c) => `You take it, ${c.a} to ${c.b}. Sharp play!`
  ],
  winCpu: [
    (c) => `Game over: ${c.name} wins ${c.b} to ${c.a}. Good game!`,
    (c) => `Final score ${c.a}-${c.b}. ${c.name} edges it. Rematch?`,
    (c) => `${c.name} takes this one, ${c.b} to ${c.a}. Fun game!`
  ],
  draw: [
    (c) => `Game over: a draw, ${c.a} apiece. Evenly matched!`,
    (c) => `Dead level at ${c.a}-${c.b}. A fine draw!`,
    (c) => `Nothing between you: ${c.a}-${c.b}. Draw!`
  ],
  demo: [
    (c) => `Game over: near side ${c.a}, far side ${c.b}.`,
    (c) => `Final score ${c.a}-${c.b}. Setting up a new game.`,
    (c) => `That's the game: ${c.a} to ${c.b}. Fresh seeds next.`
  ]
};
function pick(arr) { return arr[Math.floor(rngC() * arr.length)]; }
const capEl = $('caption');
function say(kind, text) {
  text = text.length > 80 ? text.slice(0, 79) + '.' : text;
  const d = document.createElement('div');
  d.className = 'line ' + kind; d.textContent = text;
  for (const o of capEl.children) o.classList.add('old');
  capEl.appendChild(d);
  while (capEl.children.length > 3) capEl.removeChild(capEl.firstChild);
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
  speak(text);
}
let voiceOn = false;
try { voiceOn = localStorage.getItem('gebeta-voice') === '1'; } catch (e) { /* ignore */ }
function speak(text) {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  try {
    const vs = window.speechSynthesis.getVoices();
    const v = vs.find((x) => /^en/i.test(x.lang));
    if (!v) return;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v; u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch (e) { /* no voice: stay silent */ }
}
function names() {
  const lv = Engine.levelById(levelId);
  if (mode === 'attract') return ['Near side', 'Far side'];
  return ['You', lv.name];
}
function commentate(mover, pit, n0, info, over) {
  const nm = names();
  const col = pit < 6 ? pit + 1 : 12 - pit;
  const base = { who: nm[mover], s: mover === 0 && mode !== 'attract' ? '' : 's', col, n: n0, a: state.stores[0], b: state.stores[1] };
  say('move', pick(L.move)(base));
  if (info.relays > 0) say('relay', pick(L.relay)({ r: info.relays, rw: info.relays === 1 ? 'relay' : 'relays' }));
  if (info.captured > 0) say('capture', pick(L.capture)(Object.assign({ k: info.captured }, base)));
  if (over) {
    const c = { a: state.stores[0], b: state.stores[1], name: nm[1] };
    let arr;
    if (mode === 'attract') arr = L.demo; else arr = state.winner === 0 ? L.winYou : state.winner === 1 ? L.winCpu : L.draw;
    say('gameover', pick(arr)(c));
  }
}

// ------------------------------------------------------------------ game core
function levelObj() { return Engine.levelById(levelId); }

function playInternal(pit) {
  if (state.over) return false;
  const player = state.current;
  if (!(pit >= player * 6 && pit < player * 6 + 6) || state.board[pit] <= 0 || pit !== Math.floor(pit)) return false;
  const rec = [];
  const n0 = state.board[pit];
  Engine.applyTurn(state.board, state.stores, player, pit, rec);
  const info = { relays: Engine.info.relays, captured: Engine.info.captured };
  lastTurn = { pit, player, n0, rec, info };
  if (!tut.active) {
    for (const ev of rec) if (ev.k === 'cap' && ev.n > 0) stats.caps.push(player);
    stats.relays += info.relays;
  }
  state.current = 1 - player;
  const over = Engine.settle(state.board, state.stores, rec);
  if (over) { state.over = true; state.winner = Engine.winner(state.stores); }
  queue.push({ rec, mover: player, over, enq: performance.now(), f: 1, A: null, i: 0, t0: 0, fx: null });
  moveCount++;
  if (mode === 'title') setMode('game');
  if (!tut.active) commentate(player, pit, n0, info, over);
  updateStatus();
  refreshGhost();
  if (!over) scheduleAI();
  return true;
}

function scheduleAI() {
  if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
  if (!vsComputer || mode === 'attract' || state.over || state.current !== 1) return;
  aiTimer = setTimeout(() => {
    aiTimer = null;
    if (!vsComputer || mode === 'attract' || state.over || state.current !== 1) return;
    const pit = Engine.chooseMove(state.board, state.stores, 1, levelObj(), rngA);
    if (pit >= 0) playInternal(pit);
  }, 800);
}

function newGame(seed, opts) {
  tutorialStop();
  if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
  if (typeof seed !== 'number' || !isFinite(seed)) seed = (Math.random() * 1e9) | 0;
  seed = seed | 0;
  gameSeed = seed; stats = { caps: [], relays: 0 };
  rngA = TX.rng(seed ^ 0x5bd1e995); rngC = TX.rng(seed ^ 0x2545f491);
  if (opts && typeof opts.vsComputer === 'boolean') vsComputer = opts.vsComputer;
  else if (opts === undefined || opts === null || opts.vsComputer === undefined) vsComputer = true;
  const b = Engine.startBoard();
  for (let i = 0; i < 12; i++) state.board[i] = b[i];
  state.stores[0] = 0; state.stores[1] = 0; state.current = 0; state.over = false; state.winner = null;
  moveCount = 0;
  capEl.textContent = '';
  rebuildDisplay();
  hoverPit = -1; refreshGhost();
  updateStatus();
}

const endcard = $('endcard'), helpEl = $('help'), challengeEl = $('challenge');
let lastEnd = null;

// ---- share: end card data, text, image
function challengeCode() { return `GEBETA-${gameSeed}-${levelId}`; }
function endData() {
  const lv = levelObj(), a = state.stores[0], b = state.stores[1];
  const w = state.winner, two = !vsComputer;
  const opp = two ? 'Far player' : lv.name;
  const level = two ? 'Two players' : `Level ${Engine.levels.indexOf(lv) + 1} of ${Engine.levels.length}`;
  const title = w === 0 ? (two ? 'Near player wins!' : 'You win!') : w === 1 ? `${opp} wins` : 'A draw';
  let line;
  if (two) line = w === null ? `A draw, ${a}–${b}` : `${w === 0 ? 'Near' : 'Far'} player won ${Math.max(a, b)}–${Math.min(a, b)}`;
  else line = w === 0 ? `I beat ${opp} ${a}–${b}` : w === 1 ? `${opp} beat me ${b}–${a}` : `I drew with ${opp} ${a}–${b}`;
  const caps = stats.caps.length;
  const shown = stats.caps.slice(0, 24).map((p) => (p === 0 ? '🟤' : '⚪')).join('');
  const emoji = caps === 0 ? '🌾 no captures' : shown + (caps > 24 ? '…' : '');
  const code = challengeCode();
  return {
    title, score: `${two ? 'Near' : 'You'} ${a} – ${b} ${opp}`, opp, level, caps, relays: stats.relays, emoji, code,
    result: line, text: `Gebeta ገበጣ: ${line}\n${emoji}\nCan you beat it? ${code}`
  };
}
function onGameDisplayEnd(mv) {
  if (mode !== 'game') return;
  const d = lastEnd = endData();
  $('endTitle').textContent = d.title;
  $('endScore').textContent = d.score;
  $('endOpp').textContent = `Opponent: ${d.opp} (${d.level})`;
  $('endStats').textContent = `Captures ${d.caps} · Relays ${d.relays}`;
  $('endEmoji').textContent = d.emoji;
  $('endCode').textContent = d.code;
  $('shareText').hidden = true; $('shareText').value = d.text;
  $('shareMsg').textContent = '';
  endcard.hidden = false;
  if (!vsComputer || state.winner === 0) SFX.win(); else if (state.winner === 1) SFX.lose(); else SFX.win();
  $('status').textContent = 'Game over.';
}
async function copyShare() {
  const d = lastEnd || endData(), ta = $('shareText'), msg = $('shareMsg');
  ta.value = d.text;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(d.text);
      ta.hidden = true; msg.textContent = 'Copied. Paste it to a friend.';
      return true;
    }
  } catch (e) { /* refused: fall through to selectable text */ }
  ta.hidden = false; ta.focus(); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  msg.textContent = ok ? 'Copied. Paste it to a friend.' : 'Clipboard is blocked. The text is selected: copy it by hand.';
  return ok;
}
function loadImage(src) {
  return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
}
async function renderShareCanvas(d) {
  const W = 1080, H = 1350, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  try { await document.fonts.load('700 80px "Noto Sans Ethiopic"', 'ገበጣ'); } catch (e) { /* use fallback face */ }
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#3a2415'); bg.addColorStop(1, '#221208');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const band = await loadImage(TX.tibebDataURL());
  const BH2 = 96;
  for (const y of [0, H - BH2]) {
    if (band) { const w = band.width * BH2 / band.height; for (let x = 0; x < W; x += w) g.drawImage(band, x, y, w, BH2); }
    else { g.fillStyle = '#f1e8d4'; g.fillRect(0, y, W, BH2); }
  }
  g.strokeStyle = '#e3b45a'; g.lineWidth = 6; g.strokeRect(48, BH2 + 40, W - 96, H - 2 * BH2 - 80);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = '#f6ecd6'; g.font = '700 120px Georgia, "Times New Roman", serif'; g.fillText('Gebeta', W / 2, 290);
  g.fillStyle = '#e3b45a'; g.font = '700 110px "Noto Sans Ethiopic", serif'; g.fillText('ገበጣ', W / 2, 420);
  g.fillStyle = '#f6ecd6'; g.font = '700 104px system-ui, sans-serif'; g.fillText(d.title, W / 2, 600);
  g.font = '600 64px system-ui, sans-serif'; g.fillText(d.score, W / 2, 700);
  g.font = '500 42px system-ui, sans-serif'; g.fillStyle = '#d9c9a8';
  g.fillText(`Opponent: ${d.opp} (${d.level})`, W / 2, 780);
  g.fillText(`Captures ${d.caps} · Relays ${d.relays}`, W / 2, 840);
  g.fillStyle = '#f6ecd6'; g.font = '60px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",system-ui,sans-serif';
  g.fillText(d.emoji, W / 2, 950);
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(120, 1010, W - 240, 120);
  g.strokeStyle = '#e3b45a'; g.lineWidth = 3; g.strokeRect(120, 1010, W - 240, 120);
  g.fillStyle = '#e3b45a'; g.font = '700 56px ui-monospace, Menlo, Consolas, monospace'; g.fillText(d.code, W / 2, 1088);
  g.fillStyle = '#d9c9a8'; g.font = '500 38px system-ui, sans-serif'; g.fillText('Can you beat it? Enter this code in Gebeta.', W / 2, 1200);
  return c;
}
async function saveImage() {
  const d = lastEnd || endData(), msg = $('shareMsg');
  try {
    const c = await renderShareCanvas(d);
    c.toBlob((blob) => {
      if (!blob) { msg.textContent = 'Could not make the image.'; return; }
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = d.code.toLowerCase() + '.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      msg.textContent = 'Image saved.';
    }, 'image/png');
  } catch (e) { msg.textContent = 'Could not make the image.'; }
}

// ---- challenge codes
function parseChallenge(str) {
  const m = /^\s*GEBETA-(-?\d{1,10})-([a-z0-9]+)\s*$/i.exec(String(str || ''));
  if (!m) return null;
  const seed = Number(m[1]), id = m[2].toLowerCase();
  if (!(seed >= -2147483648 && seed <= 2147483647) || !Engine.levelById(id)) return null;
  return { seed, id };
}
function startChallenge(code) {
  const c = parseChallenge(code);
  if (!c) return false;
  setLevel(c.id, false);
  game.reset(c.seed, { vsComputer: true });
  challengeEl.hidden = true;
  return true;
}
function openChallenge(prefill, err) {
  helpEl.hidden = true;
  $('challengeInput').value = prefill || '';
  $('challengeErr').textContent = err || '';
  challengeEl.hidden = false;
  $('challengeInput').focus();
}

// ---- tutorial: four staged lessons solved by the player's own taps
const LESSONS = [
  {
    title: 'Your first move', board: [0, 2, 1, 2, 0, 0, 5, 5, 5, 5, 5, 6], stores: [0, 0], target: 1,
    intro: 'Your pits are the near row. Tap the glowing pit: its seeds are lifted and dropped one by one to the right.',
    after: (t) => `You lifted ${t.n0} seeds and sowed one into each pit after it. The last one landed on a pit that had seeds, but the next pit was empty, so your turn ended.`
  },
  {
    title: 'A relay', board: [2, 1, 2, 3, 0, 0, 4, 0, 6, 6, 6, 6], stores: [0, 0], target: 0,
    intro: 'Tap the glowing pit. Its last seed will land on a pit that already holds seeds.',
    after: (t) => `Relay! The last seed landed on an occupied pit and the next pit had seeds, so you lifted those and sowed on. ${t.info.relays} relay. It stopped when the next pit was empty.`
  },
  {
    title: 'A capture', board: [0, 2, 0, 0, 4, 2, 4, 5, 5, 5, 5, 4], stores: [0, 0], target: 1,
    intro: 'Tap the glowing pit. Its last seed will land on an empty pit, and that wins the pit after it.',
    after: (t, st) => `The last seed fell into an empty pit, so you captured the next pit: ${t.info.captured} seeds into your basket. Score ${st.stores[0]}-${st.stores[1]}.`
  },
  {
    title: 'Finish the game', board: [2, 0, 0, 0, 1, 0, 3, 0, 0, 0, 0, 0], stores: [18, 12], target: 4,
    intro: 'The computer has one pit left. Tap the glowing pit: its seed lands on an empty pit and takes that last pit.',
    after: (t, st) => `The computer's row is empty, so the game is over and you sweep the seeds left on your side. Most seeds wins: you ${st.stores[0]}, computer ${st.stores[1]}.`
  }
];
const calls = [];
const callPit = new Int8Array(6), callRow = new Uint8Array(6);
for (let i = 0; i < 6; i++) { const d = document.createElement('div'); d.className = 'callout'; labelsEl.appendChild(d); calls.push(d); }
function setCallouts(list) {
  for (let i = 0; i < calls.length; i++) {
    const el = calls[i];
    if (i < list.length) {
      el.textContent = list[i].text; el.className = 'callout ' + (list[i].cls || '');
      el.style.display = 'block'; callPit[i] = list[i].pit; callRow[i] = i & 1;
    } else { el.style.display = 'none'; callPit[i] = -1; }
    lblX[16 + i] = -999;
  }
}
function tutorialHint(t) { $('tutHint').textContent = t; }
function tutorialStage(i) {
  const L = LESSONS[i];
  tut.i = i; tut.stage = 'wait'; tut.info = null;
  if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
  for (let k = 0; k < 12; k++) state.board[k] = L.board[k];
  state.stores[0] = L.stores[0]; state.stores[1] = L.stores[1];
  state.current = 0; state.over = false; state.winner = null;
  rebuildDisplay();
  hoverPit = -1; refreshGhost();
  $('tutStep').textContent = `Lesson ${i + 1} of ${LESSONS.length}`;
  $('tutTitle').textContent = L.title;
  $('tutMsg').textContent = L.intro;
  tutorialHint('');
  $('tutNext').hidden = true;
  $('tutBack').textContent = i === 0 ? 'Exit' : 'Back';
  setCallouts([{ pit: L.target, text: 'Tap here' }]);
  updateStatus();
}
function tutorialStart() {
  touched = true;
  if (!tut.active) tut.savedVs = vsComputer;
  if (mode === 'attract') { clearInterval(attractTimer); attractTimer = null; }
  if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
  helpEl.hidden = true; endcard.hidden = true; challengeEl.hidden = true;
  tut.active = true; vsComputer = false;
  setMode('tutorial');
  $('tutor').hidden = false; capEl.style.display = 'none';
  tutorialStage(0);
}
function tutorialStop() {
  if (!tut.active) return;
  tut.active = false; vsComputer = tut.savedVs;
  $('tutor').hidden = true; capEl.style.display = '';
  setCallouts([]);
  if (mode === 'tutorial') setMode('game');
}
function tutorialLeave() {      // leave the tutorial for a plain game
  tutorialStop();
  newGame(undefined, { vsComputer: true });
}
function tutorialNext() {
  if (tut.i + 1 >= LESSONS.length) tutorialLeave(); else tutorialStage(tut.i + 1);
}
function tutorialBack() {
  if (tut.i === 0) tutorialLeave(); else tutorialStage(tut.i - 1);
}
function tutorialPlay(pit) {
  const L = LESSONS[tut.i];
  if (tut.stage === 'anim') { tutorialHint('The seeds are still moving. One moment.'); return false; }
  if (tut.stage === 'done') { tutorialHint('Press Next to go on, or Back to try again.'); return false; }
  if (pit !== L.target) {
    if (pit >= 6 || pit < 0) tutorialHint("Those are the computer's pits. Tap the glowing pit on your row.");
    else if (state.board[pit] === 0) tutorialHint('That pit is empty. Tap the glowing pit.');
    else tutorialHint('Not that one this time. Tap the glowing pit.');
    return false;
  }
  tutorialHint('');
  setCallouts([]);
  if (!playInternal(pit)) return false;
  tut.stage = 'anim'; tut.info = lastTurn;
  $('tutMsg').textContent = 'Watch the seeds…';
  return true;
}
function tutorialArrived() {     // the animation finished (idle() is true): explain what happened
  tut.stage = 'done';
  const t = tut.info, L = LESSONS[tut.i], list = [];
  let first = true, lastSow = -1, cap = null;
  for (const ev of t.rec) {
    if (ev.k === 'lift') { list.push(first ? { pit: ev.pit, text: 'Start' } : { pit: ev.pit, text: 'Relay', cls: 'relay' }); first = false; }
    else if (ev.k === 'sow') lastSow = ev.pit;
    else if (ev.k === 'cap' && ev.n > 0) cap = ev;
  }
  if (lastSow >= 0) list.push({ pit: lastSow, text: 'Last seed' });
  if (cap) list.push({ pit: cap.pit, text: `Took ${cap.n}`, cls: 'cap' });
  setCallouts(list.slice(0, calls.length));
  $('tutMsg').textContent = L.after(t, state);
  tutorialHint('');
  $('tutNext').textContent = tut.i + 1 >= LESSONS.length ? 'Finish' : 'Next';
  $('tutNext').hidden = false;
}

function updateStatus() {
  const st = $('status');
  const lv = levelObj();
  if (tut.active) st.textContent = `Tutorial: lesson ${tut.i + 1} of ${LESSONS.length}.`;
  else if (mode === 'attract') st.textContent = 'Demo: computer plays both sides.';
  else if (mode === 'title') st.textContent = 'Tap a glowing pit to begin, or press Play.';
  else if (state.over) st.textContent = 'Game over.';
  else if (state.current === 0 || !vsComputer) st.textContent = state.current === 0 ? 'Your move: tap a glowing pit.' : 'Far player to move.';
  else st.textContent = `${lv.name} is thinking…`;
  $('btnPlay').style.display = mode === 'title' ? '' : 'none';
  $('demoBadge').hidden = mode !== 'attract';
  storeLbl[1].i.textContent = mode === 'attract' ? 'Far side' : (vsComputer || tut.active ? 'Computer' : 'Far');
  storeLbl[0].i.textContent = mode === 'attract' ? 'Near side' : (vsComputer || tut.active ? 'You' : 'Near');
}

function setMode(m) {
  mode = m;
  if (m !== 'title') clearTimeout(titleTimer);
  updateStatus();
  requestAnimationFrame(resize);
}

// ---- attract mode
let attractTimer = null, attractLastMove = 0;
function startAttract(fromAPI) {
  if (mode === 'attract') return;
  helpEl.hidden = true; endcard.hidden = true;
  setMode('attract');
  if (state.over) newGame(undefined, {});
  if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
  attractLastMove = performance.now() - 2000;
  clearInterval(attractTimer);
  attractTimer = setInterval(attractPoll, 100);
}
function endAttract(fresh) {
  if (mode !== 'attract') return;
  clearInterval(attractTimer); attractTimer = null;
  setMode('game');
  if (fresh) newGame(undefined, { vsComputer: vsComputer });
}
function attractPoll() {
  if (mode !== 'attract') return;
  const now = performance.now();
  if (state.over) {
    if (game.idle() && now - attractLastMove > 2600 || now - attractLastMove > 6000) { newGame(undefined, {}); attractLastMove = now - 2000; }
    return;
  }
  const waited = now - attractLastMove;
  if ((waited > 450 && game.idle()) || waited > 2300) {
    if (moveCount > 260) { newGame(undefined, {}); return; }
    const lvs = Engine.levels, lv = lvs[Math.floor(lvs.length / 2)];
    const pit = Engine.chooseMove(state.board, state.stores, state.current, lv, rngA);
    attractLastMove = now;
    if (pit >= 0) playInternal(pit);
  }
}

let titleTimer = setTimeout(() => {
  if (!touched && mode === 'title') startAttract(false);
}, 30000);

// ------------------------------------------------------------------ the test API
function idleNow() {
  if (curMove || queue.length || seedsBusy() || handSeeds.length) return false;
  return true;
}
const game = {
  state,
  legalMoves() {
    touched = true;
    if (tut.active) return tut.stage === 'wait' ? [LESSONS[tut.i].target] : [];
    return state.over ? [] : Engine.legal(state.board, state.current);
  },
  play(pit) { touched = true; if (tut.active) return tutorialPlay(pit); return playInternal(pit); },
  reset(seed, opts) {
    touched = true;
    if (mode === 'attract') { clearInterval(attractTimer); attractTimer = null; }
    tutorialStop();
    helpEl.hidden = true; challengeEl.hidden = true;
    mode = 'game'; clearTimeout(titleTimer);
    newGame(seed, opts);
    setMode('game');
    return true;
  },
  pitScreenPos(pit) {
    touched = true;
    computePitScreen();
    return { x: pitPx[pit * 3], y: pitPx[pit * 3 + 1] };
  },
  renderedCounts() {
    touched = true;
    const board = [], stores = [];
    for (let i = 0; i < 12; i++) board.push(parseInt(pitLbl[i].b.textContent, 10));
    for (let p = 0; p < 2; p++) stores.push(parseInt(storeLbl[p].b.textContent, 10));
    return { board, stores };
  },
  idle() { touched = true; return idleNow(); },
  difficulties: Engine.levels.map((l) => ({ id: l.id, name: l.name, line: l.line })),
  setDifficulty(id) {
    touched = true;
    if (!Engine.levelById(id)) return false;
    setLevel(id);
    return true;
  },
  aiMove() {
    touched = true;
    if (state.over) return -1;
    return Engine.bestMove(state.board, state.stores, state.current, levelObj());
  },
  attract(on) {
    touched = true;
    if (on) { startAttract(true); return true; }
    if (mode === 'attract') endAttract(true);
    return false;
  },
  // phase 2: tutorial, share and challenge helpers
  tutorial() { return { active: tut.active, lesson: tut.active ? tut.i + 1 : 0, stage: tut.active ? tut.stage : null }; },
  challengeCode,
  startChallenge(code) { touched = true; return startChallenge(code); },
  shareText() { return endData().text; },
  shareImage() { return renderShareCanvas(endData()).then((c) => c.toDataURL('image/png')); }
};
window.__game = game;

// ------------------------------------------------------------------ HUD wiring
const levelsEl = $('levels');
function renderLevels() {
  levelsEl.textContent = '';
  for (const l of Engine.levels) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = l.name; b.dataset.id = l.id;
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(l.id === levelId));
    if (l.id === levelId) b.classList.add('on');
    b.addEventListener('click', () => { onFirstInput(); SFX.click(); setLevel(l.id); });
    levelsEl.appendChild(b);
  }
  const lv = levelObj();
  $('levelLine').textContent = `${lv.name}: ${lv.line}`;
}
function setLevel(id, persist) {
  levelId = id;
  if (persist !== false) { try { localStorage.setItem('gebeta-level', id); } catch (e) { /* ignore */ } }
  renderLevels(); updateStatus();
  requestAnimationFrame(resize);
}
function syncMuteBtn() {
  const m = SFX.isMuted();
  $('btnMute').textContent = m ? 'Sound off' : 'Sound on';
  $('btnMute').setAttribute('aria-pressed', String(m));
}
$('btnMute').addEventListener('click', () => { onFirstInput(); SFX.setMuted(!SFX.isMuted()); syncMuteBtn(); SFX.click(); });
function syncVoiceBtn() {
  $('btnVoice').textContent = voiceOn ? 'Voice on' : 'Voice off';
  $('btnVoice').setAttribute('aria-pressed', String(voiceOn));
}
$('btnVoice').addEventListener('click', () => {
  onFirstInput(); voiceOn = !voiceOn;
  try { localStorage.setItem('gebeta-voice', voiceOn ? '1' : '0'); } catch (e) { /* ignore */ }
  syncVoiceBtn(); SFX.click();
});
$('btnNew').addEventListener('click', () => { onFirstInput(); SFX.click(); tutorialStop(); if (mode === 'attract') endAttract(false); mode = mode === 'title' ? 'title' : 'game'; newGame(undefined, { vsComputer }); if (mode === 'title') setMode('game'); });
$('btnPlay').addEventListener('click', () => { onFirstInput(); SFX.click(); tutorialStop(); setMode('game'); newGame(undefined, { vsComputer }); });
$('btnAgain').addEventListener('click', () => { onFirstInput(); SFX.click(); newGame(undefined, { vsComputer }); });
$('btnLearn').addEventListener('click', () => { onFirstInput(); SFX.click(); tutorialStart(); });
$('btnWatch').addEventListener('click', () => {
  onFirstInput(); SFX.click();
  if (mode === 'attract') return;
  tutorialStop(); challengeEl.hidden = true;
  newGame(undefined, { vsComputer: true });
  startAttract(false);
});
$('btnChallenge').addEventListener('click', () => { onFirstInput(); SFX.click(); openChallenge('', ''); });
$('btnEndChallenge').addEventListener('click', () => { onFirstInput(); SFX.click(); openChallenge('', ''); });
$('btnCopy').addEventListener('click', () => { onFirstInput(); SFX.click(); copyShare(); });
$('btnSave').addEventListener('click', () => { onFirstInput(); SFX.click(); saveImage(); });
$('challengeCancel').addEventListener('click', () => { SFX.click(); challengeEl.hidden = true; });
$('challengeForm').addEventListener('submit', (e) => {
  e.preventDefault(); onFirstInput();
  if (!startChallenge($('challengeInput').value)) $('challengeErr').textContent = 'That code is not valid. It looks like GEBETA-12345-elder.';
});
$('tutNext').addEventListener('click', () => { SFX.click(); tutorialNext(); });
$('tutSkip').addEventListener('click', () => { SFX.click(); tutorialNext(); });
$('tutBack').addEventListener('click', () => { SFX.click(); tutorialBack(); });
$('btnHelp').addEventListener('click', () => { onFirstInput(); SFX.click(); helpEl.hidden = false; });
$('btnHelpClose').addEventListener('click', () => { onFirstInput(); SFX.click(); helpEl.hidden = true; });
document.addEventListener('pointerdown', () => { touched = true; }, true);

$('tibeb').style.backgroundImage = `url(${TX.tibebDataURL()})`;

// ------------------------------------------------------------------ resize / frame loop
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(pixelRatioCap);
  renderer.setSize(w, h, false);
  const l = w / h < 1.05 ? 'portrait' : 'landscape';
  if (l !== layout || !fitPts[0].lengthSq()) applyLayout(l);
  fitCamera();
  lblX.fill(-999); lblY.fill(-999);
}
window.addEventListener('resize', resize);
if (window.ResizeObserver) { const ro = new ResizeObserver(() => resize()); ro.observe($('hud')); ro.observe($('bottom')); }

const _ease = (t) => t * t * (3 - 2 * t);
function updateCamera(dt) {
  let az = 0, el = camBase.el, dist = camBase.dist;
  if (!reduceMotion) {
    const p = Math.min(1, clock / cam.estDur), e = 1 - _ease(p);
    az += 0.5 * e; el += 0.22 * e; dist *= 1 + 0.2 * e;
    const want = state.over || mode !== 'game' ? 0 : (state.current === 0 ? 1 : -1);
    cam.push += (want - cam.push) * (1 - Math.exp(-dt * 1.5));
    cam.pushZ = cam.push * 0.22;
    dist *= 1 - 0.015 * Math.abs(cam.push);
  }
  let tx = 0, tz = cam.pushZ;
  if (cam.shake > 0.0005 && !reduceMotion) {
    const k = (clock - cam.shakeT) / 380;
    if (k >= 1) cam.shake = 0;
    else { const a = cam.shake * (1 - k); tx += Math.sin(clock * 0.09) * a; tz += Math.cos(clock * 0.13) * a; }
  }
  placeCamera(az, el, dist, tx, camBase.ty, tz);
}

let lastT = performance.now(), lastFrameWall = lastT;
let fpsAcc = 0, fpsN = 0, lastAdapt = lastT;
function step(dt) {
  clock += dt * 1000;
  processQueue();
  updateSeeds();
  updateHand(dt);
  updatePuffs();
  if (tut.active && tut.stage === 'anim' && idleNow()) tutorialArrived();
  if (!curMove && !queue.length && !seedsBusy() && handSeeds.length === 0) healDisplay();
  updateGlow();
  updateCamera(dt);
}
function healDisplay() {
  for (let i = 0; i < 12; i++) if (dB[i] !== state.board[i]) { rebuildDisplay(); return; }
  if (dS[0] !== state.stores[0] || dS[1] !== state.stores[1]) rebuildDisplay();
}
function updateGlow() {
  if (tut.active) {
    const tp = tut.stage === 'wait' ? LESSONS[tut.i].target : -1, pl = 0.28 + 0.14 * Math.sin(clock * 0.004);
    for (let p = 0; p < 12; p++) {
      const m = rings[p], o = p === tp ? (p === hoverPit ? 0.8 : pl) : 0;
      if (o !== m.material.opacity) { m.material.opacity = o; m.visible = o > 0.01; }
    }
    return;
  }
  const legal = mode !== 'attract' && !state.over && humanCanAct();
  const pulse = 0.28 + 0.14 * Math.sin(clock * 0.004);
  for (let p = 0; p < 12; p++) {
    const m = rings[p], mat = m.material;
    let o = 0;
    if (legal && p < 6 && state.current === 0 && state.board[p] > 0 && !curMove && queue.length === 0) o = p === hoverPit ? 0.8 : pulse;
    else if (legal && state.current === 1 && !vsComputer && p >= 6 && state.board[p] > 0 && !curMove) o = p === hoverPit ? 0.8 : pulse;
    if (o !== mat.opacity) { mat.opacity = o; m.visible = o > 0.01; }
  }
}
function frame(tms) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, Math.max(0.001, (tms - lastT) / 1000));
  lastT = tms; lastFrameWall = performance.now();
  step(dt);
  updateLabels();
  renderer.render(scene, camera);
  // adaptive resolution: keep >= 30 fps on weak (software) renderers
  fpsAcc += dt; fpsN++;
  if (fpsN >= 45) {
    const avg = fpsAcc / fpsN; fpsAcc = 0; fpsN = 0;
    if (tms - lastAdapt > 1500) {
      if (avg > 0.031 && pixelRatioCap > 0.5) { pixelRatioCap = Math.max(0.5, pixelRatioCap * 0.78); lastAdapt = tms; renderer.setPixelRatio(pixelRatioCap); renderer.setSize(window.innerWidth, window.innerHeight, false); }
      else if (avg < 0.0145 && pixelRatioCap < Math.min(window.devicePixelRatio || 1, 2) - 0.01) { pixelRatioCap = Math.min(Math.min(window.devicePixelRatio || 1, 2), pixelRatioCap * 1.25); lastAdapt = tms; renderer.setPixelRatio(pixelRatioCap); renderer.setSize(window.innerWidth, window.innerHeight, false); }
    }
  }
}
// if rAF is throttled (hidden tab), keep the animation clock moving so idle() still resolves
setInterval(() => {
  const now = performance.now();
  if (now - lastFrameWall > 500) { const dt = Math.min(0.25, (now - lastT) / 1000); lastT = now; step(dt); }
}, 250);

// ------------------------------------------------------------------ boot
function boot() {
  renderLevels(); syncMuteBtn(); syncVoiceBtn();
  applyLayout(window.innerWidth / window.innerHeight < 1.05 ? 'portrait' : 'landscape');
  rebuildDisplay();
  updateStatus();
  resize();
  if (document.fonts && document.fonts.load) document.fonts.load('700 24px "Noto Sans Ethiopic"', 'ገበጣ').catch(() => {});
  requestAnimationFrame(frame);
  const ch = new URLSearchParams(window.location.search).get('challenge');
  if (ch && !startChallenge(ch)) openChallenge(ch, 'That challenge code is not valid. It looks like GEBETA-12345-elder.');
}
boot();
