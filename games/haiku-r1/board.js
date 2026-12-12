// The table, the carved board, the seeds, and the sowing animation.
// The display keeps its own counts (disp) and changes them only when a seed lands or leaves,
// so the drawn board can lag behind the rules and catch up.

import * as THREE from './vendor/three.module.min.js';
import { sfx } from './audio.js';

const PIT_R = 0.44;
const PIT_DEPTH = 0.26;
const BOARD_TOP = 0.5;
const BOARD_LEN = 8.4;
const BOARD_DEP = 2.6;
const STORE_X = 3.6;
const SEED_R = 0.13;
const SEED_COUNT = 36;
const RING_R = 0.27;
const SEED_MS = 115;
const LIFT_MS = 300;
const BEAT_MS = 220;
const CAPTURE_PAUSE_MS = 150;
const CAPTURE_FLY_MS = 420;
const SWEEP_STAGGER_MS = 45;
const END_HOLD_MS = 450;

const DEG = Math.PI / 180;

// Pit p sits in row (p < 6 ? near : far). Pit 0 is near-left, pit 5 near-right, pit 6 far-right.
export function pitCentre(p, out = { x: 0, z: 0 }) {
  const row = p < 6 ? 0 : 1;
  const col = row === 0 ? p : 11 - p;
  out.x = -2.5 + col;
  out.z = row === 0 ? 0.55 : -0.55;
  return out;
}

// Store 0 (near row's) is on the right, store 1 on the left.
export function storeCentre(s, out = { x: 0, z: 0 }) {
  out.x = s === 0 ? STORE_X : -STORE_X;
  out.z = 0;
  return out;
}

function bowlHeight(cx, cz, x, z) {
  const d2 = ((x - cx) ** 2 + (z - cz) ** 2) / (PIT_R * PIT_R);
  if (d2 >= 1) return BOARD_TOP;
  return BOARD_TOP - PIT_DEPTH * (1 - d2) ** 1.2;
}

// Where the k-th seed rests inside a pit or store, relative to its centre.
// Seven seeds fit a ring; further seeds stack in layers.
function restOffset(k, out) {
  const layer = Math.floor(k / 7);
  const j = k % 7;
  if (j === 0) {
    out.x = 0;
    out.z = 0;
  } else {
    const a = (j - 1) * (Math.PI / 3) + layer * 0.5;
    out.x = Math.cos(a) * RING_R;
    out.z = Math.sin(a) * RING_R;
  }
  return layer;
}

// Deterministic visual randomness (pebble shapes, tones), so the board looks the same every load.
function visualRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Long grain, tool marks and hand-worn edges. `bump` draws the height map; `bowls` cuts the pits in.
function drawWood(ctx, w, h, rnd, { bump = false, bowls = false } = {}) {
  const base = bump ? '#808080' : '#7a4a2a';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  if (!bump) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(60,30,12,0.25)');
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(60,30,12,0.3)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  for (let i = 0; i < 220; i++) {
    const y0 = rnd() * h;
    const amp = 2 + rnd() * 6;
    const f = 0.002 + rnd() * 0.004;
    const dark = rnd() < 0.6;
    const alpha = 0.04 + rnd() * 0.12;
    ctx.strokeStyle = bump
      ? `rgba(${dark ? 60 : 200},${dark ? 60 : 200},${dark ? 60 : 200},${alpha})`
      : dark
        ? `rgba(40,18,6,${alpha})`
        : `rgba(190,130,80,${alpha * 0.8})`;
    ctx.lineWidth = 0.6 + rnd() * 2.2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 16) {
      const y = y0 + Math.sin(x * f + i) * amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 140; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const len = 10 + rnd() * 26;
    const ang = -0.5 + rnd() * 0.3;
    ctx.strokeStyle = bump ? 'rgba(200,200,200,0.35)' : 'rgba(30,14,4,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
  if (!bump) {
    for (const edge of [0, h]) {
      const eg = ctx.createLinearGradient(0, edge === 0 ? 0 : h, 0, edge === 0 ? 40 : h - 40);
      eg.addColorStop(0, 'rgba(176,118,70,0.28)');
      eg.addColorStop(1, 'rgba(176,118,70,0)');
      ctx.fillStyle = eg;
      ctx.fillRect(0, edge === 0 ? 0 : h - 40, w, 40);
    }
  }
  if (bowls) {
    for (let p = 0; p < 12; p++) {
      const c = pitCentre(p);
      const cx = ((c.x + BOARD_LEN / 2) / BOARD_LEN) * w;
      const cy = (1 - (c.z + BOARD_DEP / 2) / BOARD_DEP) * h;
      const rx = (PIT_R / BOARD_LEN) * w;
      const ry = (PIT_R / BOARD_DEP) * h;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const pg = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      pg.addColorStop(0, 'rgba(34,16,6,0.95)');
      pg.addColorStop(0.7, 'rgba(52,26,11,0.9)');
      pg.addColorStop(0.92, 'rgba(120,70,36,0.6)');
      pg.addColorStop(1, 'rgba(150,96,52,0.35)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawGround(ctx, w, h, rnd) {
  ctx.fillStyle = '#8a6a47';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    const v = rnd();
    ctx.fillStyle = v < 0.5 ? `rgba(70,48,28,${0.1 + rnd() * 0.2})` : `rgba(180,150,110,${0.08 + rnd() * 0.15})`;
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 2);
  }
}

function drawPlaster(ctx, w, h, rnd) {
  ctx.fillStyle = '#c9a77c';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(110,80,50,0.07)' : 'rgba(240,220,180,0.08)';
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, 2 + rnd() * 9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(80,55,30,0.18)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const x = rnd() * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (rnd() - 0.5) * 60, h * (0.3 + rnd() * 0.5));
    ctx.stroke();
  }
}

// Woven basket: a diagonal crosshatch in two browns, with a darker rim.
function drawWeave(ctx, w, h) {
  ctx.fillStyle = '#8c6239';
  ctx.fillRect(0, 0, w, h);
  const cell = 16;
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < w; x += cell) {
      const over = ((x / cell + y / cell) | 0) % 2 === 0;
      ctx.fillStyle = over ? 'rgba(214,182,128,0.85)' : 'rgba(90,56,30,0.85)';
      ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
    }
  }
  ctx.fillStyle = 'rgba(50,28,14,0.8)';
  ctx.fillRect(0, 0, w, 10);
}

// Woven-cloth border band (tibeb-style): diamonds, crosses and steps, one thin strip.
export function tibebDataUrl() {
  const c = document.createElement('canvas');
  c.width = 960;
  c.height = 40;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f1e7d2';
  ctx.fillRect(0, 0, c.width, c.height);
  const cols = ['#2c3f5e', '#6a3f22', '#b48a52'];
  for (let i = 0; i * 20 < c.width; i++) {
    const x = i * 20 + 10;
    ctx.fillStyle = cols[i % 3];
    ctx.beginPath();
    ctx.moveTo(x, 8);
    ctx.lineTo(x + 8, 20);
    ctx.lineTo(x, 32);
    ctx.lineTo(x - 8, 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = i % 2 ? '#2c3f5e' : '#6a3f22';
    ctx.fillRect(x - 1, 2, 2, 36);
    if (i % 2) ctx.fillRect(x - 7, 19, 14, 2);
  }
  ctx.fillStyle = '#2c3f5e';
  ctx.fillRect(0, 0, c.width, 2);
  ctx.fillRect(0, c.height - 2, c.width, 2);
  return c.toDataURL('image/png');
}

function softDot() {
  return canvasTexture(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function createBoard({ canvas, labelLayer }) {
  const rnd = visualRandom(20261210);
  // Without WebGL the board is still built and the game still runs; only drawing is skipped.
  let renderer = null;
  const probe = document.createElement('canvas');
  if (probe.getContext('webgl2') || probe.getContext('webgl')) {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    } catch (e) {
      renderer = null;
    }
  }
  if (renderer) {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#c79b68');
  scene.fog = new THREE.Fog('#c79b68', 22, 48);

  // Warm late-afternoon light: a low sun with soft shadows, and a sky fill.
  scene.add(new THREE.HemisphereLight('#ffe3bb', '#5b4130', 1.0));
  const sun = new THREE.DirectionalLight('#ffd49c', 2.4);
  sun.position.set(-6, 6.5, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 5;
  sun.shadow.camera.bottom = -5;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 25;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);

  // Ground, wall and low wooden table (a rekebot).
  const groundTex = canvasTexture(512, 512, (ctx, w, h) => drawGround(ctx, w, h, rnd));
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(6, 6);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 40),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.42;
  ground.receiveShadow = true;
  scene.add(ground);

  const wallTex = canvasTexture(512, 256, (ctx, w, h) => drawPlaster(ctx, w, h, rnd));
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 14),
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }),
  );
  wall.position.set(0, 6.5, -4.6);
  wall.receiveShadow = true;
  scene.add(wall);

  const tableTex = canvasTexture(1024, 512, (ctx, w, h) => drawWood(ctx, w, h, rnd));
  const tableMat = new THREE.MeshStandardMaterial({ map: tableTex, roughness: 0.85 });
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.16, 4.6), tableMat);
  tableTop.position.y = -0.08;
  tableTop.receiveShadow = true;
  tableTop.castShadow = true;
  scene.add(tableTop);
  for (const [lx, lz] of [
    [-4.6, -1.9],
    [4.6, -1.9],
    [-4.6, 1.9],
    [4.6, 1.9],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 0.22), tableMat);
    leg.position.set(lx, -0.37, lz);
    leg.castShadow = true;
    scene.add(leg);
  }

  // Props, at the edge and out of focus: a clay jebena, two handle-less sini cups, a wisp of incense.
  const potMat = new THREE.MeshStandardMaterial({ color: '#8d5b3b', roughness: 0.95 });
  const jebenaGeo = new THREE.LatheGeometry(
    [
      [0.001, 0],
      [0.28, 0.02],
      [0.36, 0.18],
      [0.3, 0.38],
      [0.16, 0.52],
      [0.09, 0.64],
      [0.1, 0.72],
      [0.14, 0.76],
      [0.12, 0.78],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    20,
  );
  const jebena = new THREE.Mesh(jebenaGeo, potMat);
  jebena.position.set(3.7, -0.42, 3.4);
  jebena.castShadow = true;
  scene.add(jebena);
  const cupMat = new THREE.MeshStandardMaterial({ color: '#8f8576', metalness: 0.3, roughness: 0.55 });
  const cupGeo = new THREE.LatheGeometry(
    [
      [0.001, 0],
      [0.07, 0.01],
      [0.095, 0.05],
      [0.105, 0.09],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    16,
  );
  for (const [cx, cz] of [
    [-3.1, 3.0],
    [-2.6, 3.5],
  ]) {
    const cup = new THREE.Mesh(cupGeo, cupMat);
    cup.position.set(cx, -0.42, cz);
    cup.castShadow = true;
    scene.add(cup);
  }
  const smokeMat = [];
  const dot = softDot();
  const smoke = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const m = new THREE.SpriteMaterial({ map: dot, color: '#f3ead8', transparent: true, opacity: 0, depthWrite: false });
    smokeMat.push(m);
    smoke.add(new THREE.Sprite(m));
  }
  smoke.position.set(-4.7, -0.42, 2.3);
  scene.add(smoke);

  // The board: a slab with 12 bowls pressed into its top. Only the top vertices move.
  const boardTex = canvasTexture(2048, 640, (ctx, w, h) => drawWood(ctx, w, h, rnd, { bowls: true }));
  const bumpTex = canvasTexture(1024, 320, (ctx, w, h) => drawWood(ctx, w, h, rnd, { bump: true }), false);
  const boardGeo = new THREE.BoxGeometry(BOARD_LEN, 0.5, BOARD_DEP, 210, 1, 66);
  const bp = boardGeo.attributes.position;
  const c = { x: 0, z: 0 };
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const y = bp.getY(i);
    const z = bp.getZ(i);
    if (y < 0.2) continue;
    let drop = 0;
    for (let p = 0; p < 12; p++) {
      pitCentre(p, c);
      const d2 = ((x - c.x) ** 2 + (z - c.z) ** 2) / (PIT_R * PIT_R);
      if (d2 < 1) drop = Math.max(drop, PIT_DEPTH * (1 - d2) ** 1.2);
    }
    const tool = 0.0035 * Math.sin(x * 2.3 + z * 9.1) + 0.0025 * Math.sin(z * 17 - x * 0.7);
    bp.setY(i, y - drop + tool);
  }
  boardGeo.computeVertexNormals();
  const boardMat = new THREE.MeshStandardMaterial({
    map: boardTex,
    bumpMap: bumpTex,
    bumpScale: 1.2,
    roughness: 0.84,
    metalness: 0,
  });
  const boardMesh = new THREE.Mesh(boardGeo, boardMat);
  boardMesh.position.y = BOARD_TOP / 2;
  boardMesh.receiveShadow = true;
  boardMesh.castShadow = true;
  scene.add(boardMesh);

  // Stores: small woven baskets. Captured seeds pile up inside.
  const basketGeo = new THREE.LatheGeometry(
    [
      [0.001, 0],
      [0.46, 0.03],
      [0.55, 0.14],
      [0.6, 0.28],
      [0.62, 0.4],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    32,
  );
  const weaveTex = canvasTexture(256, 128, drawWeave);
  weaveTex.wrapS = weaveTex.wrapT = THREE.RepeatWrapping;
  weaveTex.repeat.set(2, 1);
  const basketMat = new THREE.MeshStandardMaterial({ map: weaveTex, roughness: 0.9, side: THREE.DoubleSide });
  for (let s = 0; s < 2; s++) {
    const basket = new THREE.Mesh(basketGeo, basketMat);
    const sc = storeCentre(s);
    basket.position.set(sc.x, BOARD_TOP, sc.z);
    basket.castShadow = true;
    basket.receiveShadow = true;
    scene.add(basket);
  }

  // Highlight rings: soft glow for legal pits, and the ghost preview.
  const rings = [];
  const ringGeo = new THREE.RingGeometry(0.37, 0.47, 48);
  ringGeo.rotateX(-Math.PI / 2);
  for (let p = 0; p < 12; p++) {
    const m = new THREE.MeshBasicMaterial({ color: '#ffc46b', transparent: true, opacity: 0, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, m);
    pitCentre(p, c);
    ring.position.set(c.x, BOARD_TOP + 0.01, c.z);
    scene.add(ring);
    rings.push({ mesh: ring, alpha: 0 });
  }
  let legalFlags = Array(12).fill(false);
  let previewHits = null;
  let previewFrom = -1;

  // Seeds: pebbles, four instanced variants with different outlines.
  const pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  const tones = ['#dacdb4', '#c2ad8c', '#9d8464', '#6e5d49', '#e4d9c3', '#a99577', '#5b4c3d', '#b59f7f'];
  const meshes = [];
  for (let v = 0; v < 4; v++) {
    const geo = new THREE.IcosahedronGeometry(SEED_R, 1);
    const gp = geo.attributes.position;
    const a = rnd() * 6;
    const b = rnd() * 6;
    const cc = rnd() * 6;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i);
      const y = gp.getY(i);
      const z = gp.getZ(i);
      const k = 1 + 0.2 * (Math.sin(x * 9 + a) * Math.cos(y * 7 + b) + Math.sin(z * 8 + cc)) * 0.5;
      gp.setXYZ(i, x * k, y * k, z * k);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(geo, pebbleMat, SEED_COUNT / 4);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < SEED_COUNT / 4; i++) {
      col.set(tones[Math.floor(rnd() * tones.length)]);
      col.offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
      mesh.setColorAt(i, col);
    }
    mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
    meshes.push(mesh);
  }

  const seeds = [];
  for (let i = 0; i < SEED_COUNT; i++) {
    const s = {
      mesh: meshes[i % 4],
      inst: Math.floor(i / 4),
      pos: new THREE.Vector3(),
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
      tw: false,
      t0: 0,
      dur: 1,
      arc: 0,
      bounceT: -1e9,
      landPit: -1,
      landStore: -1,
      puff: false,
    };
    s.quat.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3));
    s.scale.set(0.85 + rnd() * 0.3, 0.55 + rnd() * 0.2, 0.85 + rnd() * 0.3);
    seeds.push(s);
  }

  // Layout: pits[p] and piles[s] list the seeds at rest (and in flight into) each place.
  const pits = Array.from({ length: 12 }, () => []);
  const piles = [[], []];
  let hand = [];

  // Pebble resting place for slot k in pit p (or store s), written into `out`.
  function slotFor(kind, id, k, out) {
    const center = kind === 'pit' ? pitCentre(id, c) : storeCentre(id, c);
    const off = { x: 0, z: 0 };
    const layer = restOffset(k, off);
    const x = center.x + off.x;
    const z = center.z + off.z;
    const base = kind === 'pit' ? bowlHeight(center.x, center.z, x, z) : BOARD_TOP + 0.03;
    out.set(x, base + SEED_R * 0.55 + layer * 0.17, z);
    return out;
  }

  // Where a seed waits in the hand above pit p.
  function handFor(p, j, out) {
    pitCentre(p, c);
    out.set(c.x + Math.cos(j * 2.1) * 0.12, BOARD_TOP + 0.95 + (j % 3) * 0.05, c.z + Math.sin(j * 2.1) * 0.12);
    return out;
  }

  function setCounts(board, stores) {
    let i = 0;
    for (let p = 0; p < 12; p++) {
      pits[p].length = 0;
      for (let k = 0; k < board[p]; k++, i++) {
        const s = seeds[i];
        s.tw = false;
        slotFor('pit', p, k, s.pos);
        s.bounceT = -1e9;
        pits[p].push(s);
      }
    }
    for (let st = 0; st < 2; st++) {
      piles[st].length = 0;
      for (let k = 0; k < stores[st]; k++, i++) {
        const s = seeds[i];
        s.tw = false;
        slotFor('store', st, k, s.pos);
        s.bounceT = -1e9;
        piles[st].push(s);
      }
    }
    hand = [];
  }

  // The display's own counts. Labels and seeds read these.
  const disp = { board: Array(12).fill(0), stores: [0, 0] };

  // Animation state.
  let moveQ = [];
  let active = null;
  let step = null;
  let timers = [];
  // The time the next step starts. Steps chain from the end of the last one.
  let clock = 0;
  // With more than two moves waiting, steps are applied at once so the display catches up.
  let fastForward = false;
  const dest = new THREE.Vector3();
  let reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function timeScale() {
    const backlog = moveQ.length;
    const hurry = backlog >= 3 ? 0.3 : backlog === 2 ? 0.5 : 1;
    return hurry * (reduced ? 0.5 : 1);
  }

  function tween(s, now, delay, dur, arc, to) {
    s.from.copy(s.pos);
    s.to.copy(to);
    s.t0 = now + delay;
    s.dur = dur;
    s.arc = arc;
    s.tw = true;
    if (fastForward) landSeed(s, now);
  }

  function later(at, fn) {
    if (fastForward) fn();
    else timers.push({ at, fn });
  }

  // Lands every seed whose arc has finished by time t.
  function updateLandings(t) {
    for (const s of seeds) if (s.tw && t >= s.t0 + s.dur) landSeed(s, s.t0 + s.dur);
  }

  // Runs the timed effects that are due by time t.
  function runTimers(t) {
    for (let i = 0; i < timers.length; ) {
      if (timers[i].at <= t) {
        const fn = timers[i].fn;
        timers.splice(i, 1);
        fn();
      } else {
        i++;
      }
    }
  }

  // Finishes every seed and timed effect still in flight, before a fast-forward step.
  function settleAll(now) {
    for (const s of seeds) if (s.tw) landSeed(s, now);
    const pending = timers;
    timers = [];
    for (const t of pending) t.fn();
  }

  function landSeed(s, now) {
    s.tw = false;
    s.pos.copy(s.to);
    s.bounceT = now;
    if (s.landPit >= 0) {
      disp.board[s.landPit]++;
      if (!fastForward) sfx.tick();
      s.landPit = -1;
    }
    if (s.landStore >= 0) {
      disp.stores[s.landStore]++;
      if (s.puff) puffAt(s.landStore, now);
      if (!fastForward) sfx.tick();
      s.landStore = -1;
      s.puff = false;
    }
  }

  // Each step returns the time it ends. Seeds of a step are tweened from their current places.
  function startStep(st, now) {
    fastForward = moveQ.length > 2;
    if (fastForward) settleAll(now);
    const ts = fastForward ? 0 : timeScale();
    switch (st.k) {
      case 'lift': {
        const list = pits[st.pit].splice(0);
        disp.board[st.pit] = 0;
        if (st.relay && !fastForward) sfx.lift();
        list.forEach((s, j) => {
          handFor(st.pit, hand.length + j, dest);
          tween(s, now, 0, LIFT_MS * ts, 0.25, dest);
        });
        hand.push(...list);
        return { end: now + (LIFT_MS + (st.relay ? BEAT_MS : 0)) * ts };
      }
      case 'drop': {
        const s = hand.shift();
        if (!s) return { end: now };
        slotFor('pit', st.to, pits[st.to].length, dest);
        pits[st.to].push(s);
        s.landPit = st.to;
        tween(s, now, 0, SEED_MS * ts, 0.5, dest);
        return { end: now + SEED_MS * ts };
      }
      case 'capture': {
        // The seeds wait a beat, then lift together and fly to the store.
        const list = pits[st.pit].splice(0);
        const base = piles[st.store].length;
        later(now + CAPTURE_PAUSE_MS * ts, () => {
          disp.board[st.pit] = 0;
        });
        if (!fastForward) sfx.capture();
        list.forEach((s, i) => {
          slotFor('store', st.store, base + i, dest);
          piles[st.store].push(s);
          s.landStore = st.store;
          s.puff = i === list.length - 1;
          tween(s, now, CAPTURE_PAUSE_MS * ts, CAPTURE_FLY_MS * ts, 1.1, dest);
        });
        return { end: now + (CAPTURE_PAUSE_MS + CAPTURE_FLY_MS + 200) * ts };
      }
      case 'sweep': {
        let n = 0;
        for (const p of st.pits) {
          const list = pits[p].splice(0);
          disp.board[p] = 0;
          for (const s of list) {
            slotFor('store', st.store, piles[st.store].length, dest);
            piles[st.store].push(s);
            s.landStore = st.store;
            s.puff = false;
            tween(s, now, n * SWEEP_STAGGER_MS * ts, CAPTURE_FLY_MS * ts, 1.0, dest);
            n++;
          }
        }
        if (!fastForward) sfx.capture();
        return { end: now + (n * SWEEP_STAGGER_MS + CAPTURE_FLY_MS + 200) * ts };
      }
      case 'end':
        later(now + END_HOLD_MS * ts, () => {
          if (onEnd) onEnd();
        });
        return { end: now + END_HOLD_MS * ts };
      default:
        return { end: now };
    }
  }

  // A dust puff at a store when a capture lands.
  const puffMat = new THREE.MeshBasicMaterial({ color: '#f3e2c2', transparent: true, opacity: 0, depthWrite: false });
  const puff = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 40).rotateX(-Math.PI / 2), puffMat);
  puff.visible = false;
  scene.add(puff);
  let puffT0 = -1e9;
  function puffAt(s, now) {
    storeCentre(s, c);
    puff.position.set(c.x, BOARD_TOP + 0.45, c.z);
    puffT0 = now;
    puff.visible = true;
  }

  let onEnd = null;

  // Camera: an establishing move on load, a gentle push toward the active row, a small shake on big captures.
  const view = { fit: 7, dirX: 0, dirZ: 1, pushZ: 0, pushTarget: 0, shake: 0, shakeT0: -1e9, introT0: 0 };
  const target = new THREE.Vector3(0, 0.3, 0);
  const camPos = new THREE.Vector3();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  view.introT0 = performance.now();

  function fit() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (renderer) renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const tanV = Math.tan((camera.fov * DEG) / 2);
    const tanH = tanV * camera.aspect;
    // Fit the board width (pits stay at least 44 css px apart) and its height.
    view.fit = Math.max(4.3 / tanH, 2.9 / tanV);
    placeCamera(performance.now());
  }

  // Projects a world point to viewport CSS pixels, writing into `out`.
  // The canvas fills the viewport, so its CSS box is the window.
  const proj = new THREE.Vector3();
  function project(x, y, z, out) {
    proj.set(x, y, z).project(camera);
    out.x = ((proj.x + 1) / 2) * window.innerWidth;
    out.y = ((1 - proj.y) / 2) * window.innerHeight;
    return out;
  }

  // Labels: one for each pit and store, drawn beside the bowl.
  const pitLabels = [];
  const pitText = Array(12).fill('');
  for (let p = 0; p < 12; p++) {
    const el = document.createElement('div');
    el.className = 'count pit-count';
    el.dataset.pit = String(p);
    labelLayer.appendChild(el);
    pitLabels.push(el);
  }
  const storeLabels = [];
  const storeText = ['', ''];
  for (let s = 0; s < 2; s++) {
    const el = document.createElement('div');
    el.className = 'count store-count';
    el.dataset.store = String(s);
    labelLayer.appendChild(el);
    storeLabels.push(el);
  }

  function pitScreenPos(p) {
    pitCentre(p, c);
    return project(c.x, BOARD_TOP - 0.12, c.z, { x: 0, y: 0 });
  }

  const scratch = { x: 0, y: 0 };
  function placeLabels() {
    for (let p = 0; p < 12; p++) {
      pitCentre(p, c);
      // Beside each bowl, on the side nearest its owner.
      const pos = project(c.x, BOARD_TOP, c.z + (p < 6 ? 0.78 : -0.78), scratch);
      const txt = String(disp.board[p]);
      if (txt !== pitText[p]) {
        pitText[p] = txt;
        pitLabels[p].textContent = txt;
      }
      pitLabels[p].style.transform = `translate(${pos.x}px, ${pos.y}px) translate(-50%, -50%)`;
    }
    for (let s = 0; s < 2; s++) {
      storeCentre(s, c);
      const pos = project(c.x, BOARD_TOP + 0.9, c.z, scratch);
      const txt = String(disp.stores[s]);
      if (txt !== storeText[s]) {
        storeText[s] = txt;
        storeLabels[s].textContent = txt;
        storeLabels[s].classList.remove('pop');
        void storeLabels[s].offsetWidth;
        storeLabels[s].classList.add('pop');
      }
      storeLabels[s].style.transform = `translate(${pos.x}px, ${pos.y}px) translate(-50%, -50%)`;
    }
  }

  const m4 = new THREE.Matrix4();
  const dummyQ = new THREE.Quaternion();
  const dummyS = new THREE.Vector3();
  const dummyP = new THREE.Vector3();

  // Camera: an establishing move on load, a gentle push toward the active row, a small shake on big captures.
  function placeCamera(now) {
    const intro = reduced ? 1 : Math.min(1, (now - view.introT0) / 2600);
    const ease = 1 - (1 - intro) ** 3;
    view.pushZ += (view.pushTarget - view.pushZ) * 0.04;
    target.set(0, 0.3, reduced ? 0 : view.pushZ);
    // The distance stays fixed, so pits never come closer than 44 css px apart on a phone.
    // The establishing move only tilts down onto the board; the active-row push only pans.
    const dist = view.fit;
    const elev = 0.62 + 0.45 * (1 - ease);
    let sx = 0;
    let sy = 0;
    if (!reduced && now - view.shakeT0 < 420) {
      const amp = view.shake * (1 - (now - view.shakeT0) / 420);
      sx = Math.sin(now * 0.09) * amp;
      sy = Math.cos(now * 0.13) * amp;
    }
    camPos.set(view.dirX, elev, view.dirZ).normalize().multiplyScalar(dist);
    camera.position.set(target.x + camPos.x + sx, target.y + camPos.y + sy, target.z + camPos.z);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }

  function frame(now) {
    // Seeds in flight: land the ones that have arrived, and move the rest along their arcs.
    updateLandings(now);
    for (const s of seeds) {
      if (s.tw && now >= s.t0) {
        const t = (now - s.t0) / s.dur;
        const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        s.pos.lerpVectors(s.from, s.to, e);
        s.pos.y += Math.sin(Math.PI * e) * s.arc;
      }
    }
    runTimers(now);
    // Steps chain by their scheduled times, so several short steps can finish in one frame.
    // Each step's seeds land before the next step starts, so the counts never run ahead.
    if (!step) clock = Math.max(clock, now);
    for (;;) {
      if (step) {
        if (step.end > now) break;
        clock = step.end;
        updateLandings(clock);
        runTimers(clock);
        step = null;
      }
      if (!active || active.length === 0) {
        if (moveQ.length === 0) break;
        active = moveQ.shift();
      }
      step = startStep(active.shift(), clock);
    }
    // Write seed transforms (instance matrices).
    for (const s of seeds) {
      const bounce = now - s.bounceT;
      let by = 0;
      if (!s.tw && bounce >= 0 && bounce < 700) {
        const bt = bounce / 1000;
        by = 0.045 * Math.exp(-7 * bt) * Math.sin(20 * bt);
      }
      dummyP.copy(s.pos);
      dummyP.y += by;
      dummyS.copy(s.scale);
      m4.compose(dummyP, s.quat, dummyS);
      s.mesh.setMatrixAt(s.inst, m4);
    }
    for (const m of meshes) m.instanceMatrix.needsUpdate = true;
    // Rings: legal pits glow softly; the previewed pit and its landing pits show the ghost.
    for (let p = 0; p < 12; p++) {
      const r = rings[p];
      let target = legalFlags[p] ? 0.5 + 0.1 * Math.sin(now / 260) : 0;
      let color = '#ffc46b';
      if (previewHits) {
        if (p === previewFrom) {
          target = 0.85;
          color = '#fff1d6';
        } else if (previewHits[p] > 0) {
          target = 0.3 + Math.min(previewHits[p], 3) * 0.14;
          color = '#fff1d6';
        } else {
          target = 0;
        }
      }
      r.alpha += (target - r.alpha) * 0.18;
      r.mesh.material.opacity = Math.max(0, r.alpha);
      r.mesh.material.color.set(color);
    }
    // Puff.
    if (puff.visible) {
      const t = (now - puffT0) / 340;
      if (t >= 1) {
        puff.visible = false;
      } else {
        const sc = 0.5 + t * 1.4;
        puff.scale.set(sc, sc, sc);
        puffMat.opacity = 0.7 * (1 - t);
      }
    }
    placeCamera(now);
    // Smoke wisp.
    for (let i = 0; i < smokeMat.length; i++) {
      const t = (now / 1000 + i * 0.18) % 2.9;
      const k = t / 2.9;
      smoke.children[i].position.set(Math.sin(now / 900 + i * 0.6) * 0.08 * k, 0.2 + k * 2.4, 0);
      smoke.children[i].scale.setScalar(0.25 + k * 0.7);
      smokeMat[i].opacity = 0.22 * Math.sin(Math.PI * k);
    }
    placeLabels();
    if (renderer) renderer.render(scene, camera);
  }

  function isBusy() {
    return moveQ.length > 0 || step !== null || (active && active.length > 0);
  }

  return {
    webgl: renderer !== null,
    THREE,
    disp,
    fit,
    frame,
    project,
    pitScreenPos,
    setCounts,
    isBusy,
    // Queue a move's animation steps.
    enqueue(steps) {
      moveQ.push(steps.slice());
    },
    // Snap the display to counts (new game). Stops any animation in flight.
    snap(board, stores) {
      moveQ = [];
      active = null;
      step = null;
      timers = [];
      fastForward = false;
      for (const s of seeds) s.tw = false;
      puff.visible = false;
      setCounts(board, stores);
      disp.board = board.slice();
      disp.stores = stores.slice();
    },
    // True when nothing is pending and the drawn counts equal the given state counts.
    isIdle(board, stores) {
      if (isBusy() || hand.length) return false;
      for (let p = 0; p < 12; p++) if (disp.board[p] !== board[p]) return false;
      return disp.stores[0] === stores[0] && disp.stores[1] === stores[1];
    },
    setEndHandler(fn) {
      onEnd = fn;
    },
    // Pits that glow as legal moves (null to clear).
    setLegal(list) {
      legalFlags = Array(12).fill(false);
      for (const p of list) legalFlags[p] = true;
    },
    // hits[p] is how many seeds the previewed move drops into pit p; from is the pit picked.
    setPreview(from, hits) {
      previewFrom = from;
      previewHits = hits;
    },
    setActiveRow(row) {
      view.pushTarget = row === 0 ? 0.35 : -0.35;
    },
    shake(amount) {
      if (reduced) return;
      view.shake = amount;
      view.shakeT0 = performance.now();
    },
    setReduced(on) {
      reduced = on;
    },
  };
}
