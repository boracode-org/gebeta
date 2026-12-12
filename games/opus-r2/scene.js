// Builds the room: earthen floor with strewn grass, a low rekebot table, the carved gebeta board,
// two woven baskets for the stores, a clay jebena and sini cups, the pebbles and small effects.
import * as THREE from './vendor/three.module.min.js';
import { L, pitCenter, storeCenter, bowlProfile } from './layout.js';
import * as TX from './textures.js';
import { mulberry32 } from './ai.js';

const hasDOM = typeof document !== 'undefined';

function canvasTex(c, srgb = true, repeat = null) {
  if (!hasDOM) return null;
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

// Height of the board top surface at (x, z).
export function makeBoardHeight(noise) {
  const pits = [];
  for (let i = 0; i < 12; i++) pits.push(pitCenter(i));
  return function boardH(x, z) {
    let y = L.TOP;
    const ex = L.W / 2 - Math.abs(x), ez = L.D / 2 - Math.abs(z);
    // rounded, unevenly worn edges; the near edge is the most handled
    let B = L.EDGE * (0.8 + 0.6 * noise.n2(x * 1.7 + 3, z * 1.7 + 9));
    if (z > 0 && ez < ex) B *= 1.3;
    const d = Math.min(ex, ez);
    if (d < B) y -= B - Math.sqrt(Math.max(0, B * B - (B - d) * (B - d)));
    let inside = 0;
    for (let k = 0; k < 12; k++) {
      const dx = x - pits[k].x, dz = z - pits[k].z;
      let dist = Math.sqrt(dx * dx + dz * dz);
      if (dist > L.R * 1.15) continue;
      // the rim is worn wider on the side the owner reaches in from
      const toward = k < 6 ? dz : -dz;
      const rEff = L.R * (1 + (dist > 0 ? 0.07 * Math.max(0, toward / dist) : 0));
      const s = dist / rEff;
      y -= L.DEPTH * bowlProfile(s);
      inside = Math.max(inside, 1 - s);
    }
    // adze facets and fibre on the flat top, smoother in the bowls
    const facet = noise.n2(x * 5.5, z * 9) - 0.5;
    y += facet * 0.012 * (inside > 0 ? 0.2 : 1);
    return y;
  };
}

function buildBoard(noise, mat) {
  const boardH = makeBoardHeight(noise);
  const nx = 196, nz = 80;
  const pits = [];
  for (let i = 0; i < 12; i++) pits.push(pitCenter(i));
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  const uv = new Float32Array((nx + 1) * (nz + 1) * 2);
  const col = new Float32Array((nx + 1) * (nz + 1) * 3);
  let p = 0, q = 0;
  for (let j = 0; j <= nz; j++) {
    const z = -L.D / 2 + L.D * j / nz;
    for (let i = 0; i <= nx; i++) {
      const x = -L.W / 2 + L.W * i / nx;
      const y = boardH(x, z);
      pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
      uv[q] = (x + L.W / 2) / L.W; uv[q + 1] = 1 - (z + L.D / 2) / L.D;
      // darker deep in the bowls (ambient occlusion), lighter on worn rims
      let sMin = 9;
      for (let k = 0; k < 12; k++) sMin = Math.min(sMin, Math.hypot(x - pits[k].x, z - pits[k].z) / L.R);
      const depth = sMin < 1 ? bowlProfile(sMin) : 0;
      const rim = sMin > 0.82 && sMin < 1.25 ? 1 - Math.abs(sMin - 1.02) / 0.23 : 0;
      const edge = Math.max(0, 1 - Math.min(L.W / 2 - Math.abs(x), L.D / 2 - Math.abs(z)) / 0.14);
      const c = (1 - 0.32 * depth) * (1 + 0.1 * Math.max(0, rim) + 0.1 * edge);
      col[p] = c; col[p + 1] = c * (1 - 0.03 * depth); col[p + 2] = c * (1 - 0.06 * depth);
      p += 3; q += 2;
    }
  }
  const idx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  top.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  top.setAttribute('color', new THREE.BufferAttribute(col, 3));
  top.setIndex(idx);
  top.computeVertexNormals();

  // side walls follow the boundary of the top grid down to the table
  const ring = [];
  for (let i = 0; i <= nx; i++) ring.push([i, nz]);           // near edge, left to right
  for (let j = nz - 1; j >= 0; j--) ring.push([nx, j]);       // right edge, near to far
  for (let i = nx - 1; i >= 0; i--) ring.push([i, 0]);        // far edge, right to left
  for (let j = 1; j <= nz; j++) ring.push([0, j]);            // left edge, far to near
  const wp = [], wu = [], wc = [], wi = [];
  let run = 0;
  for (let k = 0; k < ring.length; k++) {
    const [i, j] = ring[k];
    const o = (j * (nx + 1) + i) * 3;
    const x = pos[o], y = pos[o + 1], z = pos[o + 2];
    if (k > 0) {
      const [pi, pj] = ring[k - 1];
      const po = (pj * (nx + 1) + pi) * 3;
      run += Math.hypot(x - pos[po], z - pos[po + 2]);
    }
    wp.push(x, y, z, x, 0.0, z);
    wu.push(run / L.W, 0.2, run / L.W, 0.02);
    wc.push(0.86, 0.84, 0.82, 0.6, 0.58, 0.56);
    if (k > 0) {
      const a = (k - 1) * 2, b = a + 1, c = k * 2, d = c + 1;
      wi.push(a, b, c, c, b, d);
    }
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  walls.setAttribute('uv', new THREE.Float32BufferAttribute(wu, 2));
  walls.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3));
  walls.setIndex(wi);
  walls.computeVertexNormals();

  const g = new THREE.Group();
  const mTop = new THREE.Mesh(top, mat);
  mTop.castShadow = true; mTop.receiveShadow = true;
  const mWalls = new THREE.Mesh(walls, mat);
  mWalls.castShadow = true; mWalls.receiveShadow = true;
  g.add(mTop, mWalls);
  return g;
}

function basketGeometry() {
  const pts = [];
  const R = L.BASKET_R, H = L.BASKET_H, Ri = L.BASKET_IN;
  // outside, bottom to rim
  const outer = [[0.001, 0], [R * 0.62, 0], [R * 0.8, 0.025], [R * 0.92, 0.1], [R * 0.985, 0.22], [R, 0.33], [R * 0.995, H]];
  for (const [r, y] of outer) pts.push(new THREE.Vector2(r, y));
  // rolled rim
  for (let k = 1; k <= 5; k++) {
    const a = k / 6 * Math.PI;
    const cx = (R + Ri) / 2, rr = (R - Ri) / 2;
    pts.push(new THREE.Vector2(cx + Math.cos(a) * rr, H + Math.sin(a) * rr * 0.9));
  }
  // inside, rim down to the floor
  const flat = Ri * 0.62;
  for (let k = 0; k <= 8; k++) {
    const t = 1 - k / 8;
    const r = flat + (Ri - flat) * t;
    const y = L.BASKET_FLOOR + (H - L.BASKET_FLOOR) * (1 - Math.sqrt(1 - t * t));
    pts.push(new THREE.Vector2(r, y));
  }
  pts.push(new THREE.Vector2(flat * 0.5, L.BASKET_FLOOR));
  pts.push(new THREE.Vector2(0.001, L.BASKET_FLOOR));
  return new THREE.LatheGeometry(pts, 48);
}

function jebena(mat, strawMat) {
  const g = new THREE.Group();
  const prof = [[0.001, 0.02], [0.2, 0.0], [0.36, 0.08], [0.45, 0.22], [0.46, 0.34], [0.4, 0.48], [0.27, 0.6],
    [0.15, 0.7], [0.105, 0.8], [0.1, 1.0], [0.125, 1.1], [0.14, 1.13], [0.11, 1.13], [0.085, 1.05]];
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 36), mat);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  // spout from the shoulder
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.42, 12, 1, true), mat);
  spout.position.set(0.44, 0.48, 0);
  spout.rotation.z = -0.75;
  spout.castShadow = true;
  g.add(spout);
  // handle from neck to shoulder
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.03, 8, 20, Math.PI), mat);
  handle.position.set(-0.24, 0.675, 0);
  handle.rotation.z = 1.012;
  handle.castShadow = true;
  g.add(handle);
  // the round-bottomed pot sits on a small straw ring
  const ringM = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 28), strawMat);
  ringM.rotation.x = Math.PI / 2;
  ringM.position.y = 0.04;
  ringM.receiveShadow = true;
  g.add(ringM);
  body.position.y = 0.05; spout.position.y += 0.05; handle.position.y += 0.05;
  return g;
}

function siniCups(cupMat, trayMat) {
  const g = new THREE.Group();
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.6, 0.05, 40), trayMat);
  tray.position.y = 0.025;
  tray.receiveShadow = true; tray.castShadow = true;
  g.add(tray);
  const prof = [[0.001, 0], [0.06, 0], [0.07, 0.012], [0.1, 0.1], [0.115, 0.15], [0.108, 0.152], [0.09, 0.1],
    [0.06, 0.03], [0.001, 0.025]];
  const geo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  const spots = [[0.25, 0.12], [-0.12, 0.27], [-0.2, -0.18], [0.16, -0.26]];
  for (const [x, z] of spots) {
    const c = new THREE.Mesh(geo, cupMat);
    c.position.set(x, 0.05, z);
    c.castShadow = true;
    g.add(c);
  }
  return g;
}

// Irregular pebble: a sphere pushed in and out by noise, then flattened by its instance scale.
function pebbleGeometry(noise, off) {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const f = 1 + 0.32 * (noise.n3(x * 1.3 + off, y * 1.3, z * 1.3 - off) - 0.5) +
      0.1 * (noise.n3(x * 3.4 - off, y * 3.4 + off, z * 3.4) - 0.5);
    // one flatter face, as worn stones have
    const flat = y < -0.55 ? 0.9 : 1;
    p.setXYZ(i, x * f * L.SEED_R, y * f * flat * L.SEED_R, z * f * L.SEED_R);
  }
  geo.computeVertexNormals();
  return geo;
}

const STONE_TONES = [
  [0.56, 0.52, 0.47], [0.44, 0.36, 0.29], [0.64, 0.55, 0.42], [0.34, 0.32, 0.31],
  [0.54, 0.39, 0.29], [0.72, 0.66, 0.57], [0.47, 0.45, 0.38], [0.6, 0.46, 0.34],
];

export function buildScene(opts) {
  // On software rendering, Lambert shading keeps the frame rate up; the look stays matte either way.
  const Std = p => {
    if (!opts.cheap) return new THREE.MeshStandardMaterial(p);
    const q = { ...p };
    delete q.roughness; delete q.metalness; delete q.roughnessMap;
    return new THREE.MeshLambertMaterial(q);
  };
  const seedBase = 20240611;
  const noise = TX.makeNoise(seedBase);
  const rng = mulberry32(seedBase);
  const scene = new THREE.Scene();
  const warmHaze = new THREE.Color(0x6b4a33);
  scene.background = warmHaze;
  scene.fog = new THREE.Fog(warmHaze, 16, 34);

  // ---- light: warm, low late-afternoon sun through the doorway ----
  const hemi = new THREE.HemisphereLight(0xffe3bf, 0x5a3b26, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffc48a, 3.0);
  sun.position.set(-7, 7.5, 5.5);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.shadowSize, opts.shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -8; sc.right = 8; sc.top = 6; sc.bottom = -6; sc.near = 1; sc.far = 25;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0xffe7cc, 0.35);
  fill.position.set(5, 4, 6);
  scene.add(fill);

  // ---- textures ----
  const geoInfo = { W: L.W, D: L.D, R: L.R, pits: Array.from({ length: 12 }, (_, i) => pitCenter(i)) };
  let boardMat;
  if (hasDOM) {
    const bt = TX.boardTextures(geoInfo, 7);
    const map = canvasTex(bt.map);
    map.wrapS = THREE.RepeatWrapping;
    const bump = canvasTex(bt.bump, false); bump.wrapS = THREE.RepeatWrapping;
    const rough = canvasTex(bt.rough, false); rough.wrapS = THREE.RepeatWrapping;
    boardMat = Std({
      map, bumpMap: bump, bumpScale: 1.2, roughnessMap: rough, roughness: 1, metalness: 0, vertexColors: true,
    });
  } else {
    boardMat = Std({ color: 0x8a5a33, roughness: 0.85, vertexColors: true });
  }
  const tex = (fn, srgb, rep) => (hasDOM ? canvasTex(fn(), srgb, rep) : null);

  // ---- floor and walls ----
  const floorY = -0.95;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(44, 44),
    new THREE.MeshLambertMaterial({ map: tex(() => TX.floorTexture(5), true, [5, 5]), color: 0xffffff }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  scene.add(floor);
  const wallMat = new THREE.MeshLambertMaterial({ map: tex(() => TX.wallTexture(3), true, [3, 1]) });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 8), wallMat);
  wall.position.set(0, floorY + 4, -11);
  scene.add(wall);
  const wall2 = new THREE.Mesh(new THREE.PlaneGeometry(40, 8), wallMat);
  wall2.position.set(14, floorY + 4, 0);
  wall2.rotation.y = -Math.PI / 2;
  scene.add(wall2);

  // ---- rekebot: low wooden table ----
  const tableMat = Std({
    map: tex(() => TX.plankTexture(9, [118, 74, 44], 1024, 512, 5), true, [1, 1]), roughness: 0.82, metalness: 0,
  });
  const tw = 12.6, td = 6.6, tt = 0.18;
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(tw, tt, td), tableMat);
  tableTop.position.y = -tt / 2;
  tableTop.receiveShadow = true; tableTop.castShadow = true;
  scene.add(tableTop);
  const apron = Std({ color: 0x4b2e1c, roughness: 0.85 });
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.42, -floorY - tt, 0.42), apron);
    leg.position.set(x * (tw / 2 - 0.4), floorY + (-floorY - tt) / 2, z * (td / 2 - 0.4));
    leg.castShadow = true;
    scene.add(leg);
  }
  for (const z of [-1, 1]) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.4, 0.22, 0.08), apron);
    a.position.set(0, -tt - 0.11, z * (td / 2 - 0.12));
    scene.add(a);
  }

  // ---- the board ----
  const board = buildBoard(noise, boardMat);
  scene.add(board);

  // ---- baskets (stores) ----
  const basketMat = Std({
    map: tex(() => TX.basketTexture(4), true, [3, 1]), roughness: 0.95, metalness: 0, side: THREE.DoubleSide,
  });
  const bgeo = basketGeometry();
  const baskets = [];
  for (let p = 0; p < 2; p++) {
    const c = storeCenter(p);
    const b = new THREE.Mesh(bgeo, basketMat);
    b.position.set(c.x, 0, c.z);
    b.rotation.y = p * 1.3;
    b.castShadow = true; b.receiveShadow = true;
    scene.add(b);
    baskets.push(b);
  }

  // ---- props, kept to the far corner and soft in the haze ----
  const clayMat = Std({
    map: tex(() => TX.clayTexture(2, [34, 24, 20]), true), roughness: 0.6, metalness: 0, side: THREE.DoubleSide,
  });
  const strawMat = Std({ color: 0xb08a55, roughness: 1 });
  const pot = jebena(clayMat, strawMat);
  pot.position.set(4.9, 0, -2.45);
  pot.rotation.y = 2.6;
  scene.add(pot);
  const cupMat = Std({ color: 0xf1ebe0, roughness: 0.45, metalness: 0 });
  const trayMat = Std({
    map: tex(() => TX.plankTexture(21, [96, 58, 34], 256, 256, 1), true), roughness: 0.7,
  });
  const cups = siniCups(cupMat, trayMat);
  cups.position.set(2.7, 0, -2.55);
  scene.add(cups);

  // ---- pebbles: 36 instances over three base shapes ----
  const pebbleMat = Std({
    map: tex(() => TX.pebbleTexture(8), true), roughness: 0.93, metalness: 0,
  });
  const shapes = [pebbleGeometry(noise, 0), pebbleGeometry(noise, 17.3), pebbleGeometry(noise, 41.9)];
  const meshes = shapes.map(g => {
    const m = new THREE.InstancedMesh(g, pebbleMat, 12);
    m.castShadow = true; m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });
  const seedLooks = [];
  const tmpC = new THREE.Color();
  for (let i = 0; i < 36; i++) {
    const tone = STONE_TONES[Math.floor(rng() * STONE_TONES.length)];
    const j = 0.9 + rng() * 0.2;
    tmpC.setRGB(tone[0] * j * 1.25, tone[1] * j * 1.25, tone[2] * j * 1.25, THREE.SRGBColorSpace);
    const mesh = meshes[i % 3], idx = Math.floor(i / 3);
    mesh.setColorAt(idx, tmpC);
    const scale = new THREE.Vector3(0.88 + rng() * 0.3, 0.62 + rng() * 0.2, 0.82 + rng() * 0.28);
    const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35));
    const spinAxis = new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
    seedLooks.push({ mesh, idx, scale, rest, spinAxis });
  }
  for (const m of meshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;

  // ---- glow rings for legal pits, preview and stores ----
  const glowTex = hasDOM ? canvasTex(TX.glowTexture(), false) : null;
  const ringGeo = new THREE.PlaneGeometry(L.R * 2.45, L.R * 2.45);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.MeshBasicMaterial({
      map: glowTex, color: 0xffc070, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const r = new THREE.Mesh(ringGeo, m);
    if (i < 12) {
      const c = pitCenter(i);
      r.position.set(c.x, L.TOP + 0.012, c.z);
    } else {
      const c = storeCenter(i - 12);
      r.position.set(c.x, L.BASKET_H + 0.03, c.z);
      r.scale.setScalar(1.55);
    }
    r.visible = false;
    r.renderOrder = 2;
    scene.add(r);
    rings.push(r);
  }

  // ---- dust puff ----
  const NP = 28;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(NP * 3);
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    size: 0.16, map: hasDOM ? canvasTex(TX.softDotTexture(), false) : null, color: 0xe8d2b0,
    transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  dust.visible = false;
  scene.add(dust);
  const dustVel = new Float32Array(NP * 3);

  return { scene, sun, meshes, seedLooks, rings, dust, dustPos, dustVel, NP, baskets, floorY };
}
