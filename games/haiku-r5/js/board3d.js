// The carved board, the pebbles and the courtyard, drawn with three.js.
// Board logic lives in rules.js; this file only moves seeds and draws what it is told.
import * as THREE from '../vendor/three.module.min.js';

const PIT_R = 0.4;
const PIT_DX = 0.95;
const ROW_Z = 0.62;
const TOP_Y = 0.5;
const STORE_X = 3.35;
const HAND_Y = 1.15;
const HAND_LOC = 14;
const STORE_LOC = [12, 13];
const SEED_COUNT = 36;

// Seeded visual randomness, so the same game always looks the same.
function makeVisualRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  return t;
}

// Wood grain with tool marks and darker worn patches where hands reach in.
function woodTexture(seed) {
  const rnd = makeVisualRng(seed);
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#9b6b3e';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) {
      const y0 = rnd() * h;
      const amp = 2 + rnd() * 6;
      const freq = 0.004 + rnd() * 0.01;
      const dark = rnd() < 0.6;
      g.strokeStyle = dark ? 'rgba(62,36,16,0.22)' : 'rgba(230,184,120,0.14)';
      g.lineWidth = 0.6 + rnd() * 1.8;
      g.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const y = y0 + Math.sin(x * freq + i) * amp + Math.sin(x * 0.03 + i * 2) * 1.5;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.strokeStyle = 'rgba(40,22,10,0.35)';
    for (let i = 0; i < 40; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const a = -0.6 + rnd() * 0.3;
      g.lineWidth = 0.8 + rnd();
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * (10 + rnd() * 20), y + Math.sin(a) * (10 + rnd() * 20));
      g.stroke();
    }
    for (let i = 0; i < 14; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 30 + rnd() * 60;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(70,40,18,0.18)');
      grd.addColorStop(1, 'rgba(70,40,18,0)');
      g.fillStyle = grd;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }, [1, 1]);
}

// Tibeb: small repeated diamonds, crosses and steps on off-white cotton.
function tibebTexture() {
  return canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#efe5cf';
    g.fillRect(0, 0, w, h);
    g.lineWidth = 3;
    g.strokeStyle = '#2d4a7a';
    g.beginPath();
    g.moveTo(32, 8); g.lineTo(56, 32); g.lineTo(32, 56); g.lineTo(8, 32); g.closePath();
    g.stroke();
    g.beginPath();
    g.moveTo(96, 8); g.lineTo(120, 32); g.lineTo(96, 56); g.lineTo(72, 32); g.closePath();
    g.stroke();
    g.fillStyle = '#b07a2a';
    g.fillRect(28, 28, 8, 8);
    g.fillRect(92, 92, 8, 8);
    g.strokeStyle = '#3a3a3a';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(8, 96); g.lineTo(24, 96); g.lineTo(24, 112); g.lineTo(40, 112);
    g.moveTo(72, 80); g.lineTo(88, 80); g.lineTo(88, 96); g.lineTo(104, 96);
    g.stroke();
    g.fillStyle = '#2d4a7a';
    g.beginPath();
    g.arc(64, 64, 5, 0, Math.PI * 2);
    g.fill();
  }, [1, 1]);
}

function weaveTexture() {
  return canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#c09a60';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(80,50,22,0.45)';
    g.lineWidth = 3;
    for (let i = 0; i < w; i += 16) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke();
    }
    g.strokeStyle = 'rgba(240,210,150,0.35)';
    for (let i = 8; i < w; i += 16) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke();
    }
  }, [2, 2]);
}

function earthTexture() {
  const rnd = makeVisualRng(99);
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#7a5a3a';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      const v = rnd();
      g.fillStyle = v < 0.5 ? 'rgba(60,38,20,0.25)' : 'rgba(190,150,100,0.18)';
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  }, [6, 6]);
}

// Warm late-afternoon sky behind the courtyard.
function skyTexture() {
  return canvasTexture(4, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#c99a64');
    grd.addColorStop(0.6, '#e8c899');
    grd.addColorStop(1, '#b08658');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  }, null);
}

// Rounded rectangle path, centred on the origin.
function roundedRect(hx, hy, r) {
  const s = new THREE.Shape();
  s.moveTo(-hx + r, -hy);
  s.lineTo(hx - r, -hy);
  s.quadraticCurveTo(hx, -hy, hx, -hy + r);
  s.lineTo(hx, hy - r);
  s.quadraticCurveTo(hx, hy, hx - r, hy);
  s.lineTo(-hx + r, hy);
  s.quadraticCurveTo(-hx, hy, -hx, hy - r);
  s.lineTo(-hx, -hy + r);
  s.quadraticCurveTo(-hx, -hy, -hx + r, -hy);
  return s;
}

function pitCenter(loc, out) {
  if (loc < 6) {
    out.x = (loc - 2.5) * PIT_DX;
    out.z = ROW_Z;
  } else if (loc < 12) {
    out.x = (2.5 - (loc - 6)) * PIT_DX;
    out.z = -ROW_Z;
  } else {
    out.x = loc === 12 ? STORE_X : -STORE_X;
    out.z = 0;
  }
  return out;
}

// Seed slots spiral out from the centre (golden angle), so no two seeds share a place and nothing reshuffles.
function restSlot(loc, k, out) {
  pitCenter(loc, out);
  const isStore = loc >= 12;
  const maxR = isStore ? 0.26 : PIT_R - 0.1;
  const a = k * 2.39996;
  const r = Math.min(maxR, 0.085 * Math.sqrt(k + 0.5));
  const layer = Math.floor(k / 12);
  out.x += Math.cos(a) * r;
  out.z += Math.sin(a) * r;
  out.y = isStore ? 0.32 + layer * 0.06 : TOP_Y - 0.16 + 0.04 + layer * 0.07;
  if (isStore) out.y += (k % 3) * 0.02;
  return out;
}

export function createBoard3D(canvas) {
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(0xd8b187, 30, 90);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120);
  const focus = new THREE.Vector3(0, 0.2, 0);
  let turnShift = 0;
  let shakeT = 0;
  let introT = reduceMotion ? 1 : 0;

  // Lights: warm low sun from the left, soft sky fill.
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0x5b4330, 0.9));
  const sun = new THREE.DirectionalLight(0xffd7a0, 2.4);
  sun.position.set(-6, 9, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -6;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 25;
  sun.shadow.bias = -0.0008;
  sun.target.position.set(0, 0, 0);
  scene.add(sun, sun.target);

  // Ground and low wooden table (rekebot).
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ map: earthTexture(), roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.3;
  ground.receiveShadow = true;
  scene.add(ground);

  const tableMat = new THREE.MeshStandardMaterial({ map: woodTexture(7), roughness: 0.85 });
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.14, 5.4), tableMat);
  tableTop.position.y = -0.27;
  tableTop.receiveShadow = true;
  tableTop.castShadow = true;
  scene.add(tableTop);
  for (const [lx, lz] of [[-4.2, -2.3], [4.2, -2.3], [-4.2, 2.3], [4.2, 2.3]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 1.0, 12), tableMat);
    leg.position.set(lx, -0.85, lz);
    leg.castShadow = true;
    scene.add(leg);
  }

  // The board: one carved block with worn, rounded edges.
  const boardGeo = new THREE.ExtrudeGeometry(roundedRect(4.28, 2.48, 0.3), {
    depth: 0.38,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.12,
    bevelSegments: 5,
    curveSegments: 10,
  });
  boardGeo.rotateX(-Math.PI / 2);
  const woodMap = woodTexture(21);
  const boardMat = new THREE.MeshStandardMaterial({ map: woodMap, bumpMap: woodMap, bumpScale: 0.6, roughness: 0.78 });
  const board = new THREE.Mesh(boardGeo, boardMat);
  board.receiveShadow = true;
  board.castShadow = true;
  scene.add(board);

  // One thin tibeb band just inside the rim.
  const bandShape = roundedRect(4.02, 2.22, 0.24);
  bandShape.holes.push(roundedRect(3.94, 2.14, 0.2));
  const bandTex = tibebTexture();
  bandTex.repeat.set(1 / 0.36, 1 / 0.36);
  const band = new THREE.Mesh(
    new THREE.ShapeGeometry(bandShape, 8),
    new THREE.MeshStandardMaterial({ map: bandTex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 })
  );
  band.rotation.x = -Math.PI / 2;
  band.position.y = TOP_Y + 0.004;
  band.receiveShadow = true;
  scene.add(band);

  // Pits: dark, smooth bowls carved into the wood.
  const bowlGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, TOP_Y - 0.2),
      new THREE.Vector2(0.2, TOP_Y - 0.19),
      new THREE.Vector2(0.33, TOP_Y - 0.13),
      new THREE.Vector2(0.4, TOP_Y - 0.05),
      new THREE.Vector2(0.43, TOP_Y + 0.005),
    ],
    28
  );
  const bowlMat = new THREE.MeshStandardMaterial({ color: 0x3a2213, roughness: 0.5, side: THREE.DoubleSide });
  for (let loc = 0; loc < 12; loc++) {
    const bowl = new THREE.Mesh(bowlGeo, bowlMat);
    pitCenter(loc, bowl.position);
    bowl.receiveShadow = true;
    scene.add(bowl);
  }

  // Stores: small woven baskets at each end.
  const weave = weaveTexture();
  const basketGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.28),
      new THREE.Vector2(0.28, 0.3),
      new THREE.Vector2(0.37, 0.36),
      new THREE.Vector2(0.41, 0.46),
      new THREE.Vector2(0.43, 0.56),
    ],
    32
  );
  const basketMat = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.9, side: THREE.DoubleSide });
  for (const loc of STORE_LOC) {
    const b = new THREE.Mesh(basketGeo, basketMat);
    pitCenter(loc, b.position);
    b.castShadow = true;
    b.receiveShadow = true;
    scene.add(b);
  }

  // Props, understated at the edge: a clay jebena and two handle-less sini cups.
  const clayMat = new THREE.MeshStandardMaterial({ color: 0x9c5b33, roughness: 0.95 });
  const jebena = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.45, 0.0),
        new THREE.Vector2(0.55, 0.35),
        new THREE.Vector2(0.4, 0.8),
        new THREE.Vector2(0.14, 1.05),
        new THREE.Vector2(0.16, 1.2),
        new THREE.Vector2(0.0, 1.22),
      ],
      24
    ),
    clayMat
  );
  jebena.position.set(-5.6, -0.2, -2.4);
  jebena.castShadow = true;
  scene.add(jebena);
  const sini = new THREE.MeshStandardMaterial({ color: 0xb9b2a4, roughness: 0.35, metalness: 0.6 });
  const sinGeo = new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.2, 0), new THREE.Vector2(0.24, 0.1), new THREE.Vector2(0.22, 0.14)], 20);
  for (const [sx, sz] of [[5.9, -2.1], [6.3, -1.6]]) {
    const cup = new THREE.Mesh(sinGeo, sini);
    cup.position.set(sx, -0.2, sz);
    cup.castShadow = true;
    scene.add(cup);
  }

  // Pebbles: irregular, matte, each one a little different.
  const pebbleRnd = makeVisualRng(4242);
  const pebbleGeo = new THREE.IcosahedronGeometry(0.075, 1);
  const pos = pebbleGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const j = 0.75 + pebbleRnd() * 0.45;
    pos.setXYZ(i, pos.getX(i) * j, pos.getY(i) * (0.55 + pebbleRnd() * 0.4), pos.getZ(i) * j);
  }
  pebbleGeo.computeVertexNormals();
  const pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, flatShading: true });
  const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, SEED_COUNT);
  pebbles.castShadow = true;
  pebbles.receiveShadow = true;
  const tones = [0xc9b08a, 0xa68a64, 0x8d7a66, 0xd6c7a6, 0x7b6a58, 0xb9a27e, 0x9c8466];
  const tone = new THREE.Color();
  const seeds = [];
  const tmpQ = new THREE.Quaternion();
  const tmpM = new THREE.Matrix4();
  const tmpS = new THREE.Vector3();
  const tmpP = new THREE.Vector3();
  for (let i = 0; i < SEED_COUNT; i++) {
    tone.set(tones[Math.floor(pebbleRnd() * tones.length)]).multiplyScalar(0.9 + pebbleRnd() * 0.18);
    pebbles.setColorAt(i, tone);
    tmpQ.setFromEuler(new THREE.Euler(pebbleRnd() * 6, pebbleRnd() * 6, pebbleRnd() * 6));
    seeds.push({
      loc: -1,
      slot: 0,
      x: 0, y: 0, z: 0,
      fx: 0, fy: 0, fz: 0,
      tx: 0, ty: 0, tz: 0,
      t0: 0,
      dur: 0,
      arc: 0,
      landed: -1,
      scale: 0.85 + pebbleRnd() * 0.35,
      quat: tmpQ.clone(),
      sx: 1 + (pebbleRnd() - 0.5) * 0.3,
      sy: 0.8 + pebbleRnd() * 0.25,
    });
  }
  scene.add(pebbles);

  // Locations: 0-11 pits, 12-13 stores, 14 the hand. Each holds seed indices in order.
  const locs = [];
  for (let i = 0; i < 15; i++) locs.push([]);

  // Highlight rings: legal pits glow, the hover ghost shows where seeds will go.
  const ringGeo = new THREE.RingGeometry(0.36, 0.46, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = [];
  for (let loc = 0; loc < 12; loc++) {
    const m = new THREE.MeshBasicMaterial({ color: 0xffd58a, transparent: true, opacity: 0, depthWrite: false });
    const r = new THREE.Mesh(ringGeo, m);
    pitCenter(loc, r.position);
    r.position.y = TOP_Y + 0.012;
    scene.add(r);
    rings.push(r);
  }

  // Dust puff used on captures: one pooled ring, reused.
  const puff = new THREE.Mesh(
    new THREE.RingGeometry(0.1, 0.16, 32),
    new THREE.MeshBasicMaterial({ color: 0xf1dcb4, transparent: true, opacity: 0, depthWrite: false })
  );
  puff.rotation.x = -Math.PI / 2;
  scene.add(puff);
  let puffT = -1;
  let puffLoc = 0;

  function place(seed, x, y, z) {
    seed.x = x; seed.y = y; seed.z = z;
  }

  function snapSeed(i, loc, slot) {
    const s = seeds[i];
    if (loc === HAND_LOC) {
      pitCenter(handPit, tmpP);
      place(s, tmpP.x + 0.05 * slot, HAND_Y, tmpP.z);
      s.loc = loc;
      s.slot = slot;
      s.t0 = -1e9;
      s.dur = 0;
      s.landed = -1;
      return;
    }
    restSlot(loc, slot, tmpP);
    place(s, tmpP.x, tmpP.y, tmpP.z);
    s.landed = -1;
    s.t0 = -1e9;
    s.dur = 0;
    s.loc = loc;
    s.slot = slot;
  }

  // Put every seed at its rest place for the given counts (used on reset and whenever the display is idle).
  function setup(board, stores) {
    for (let loc = 0; loc < 15; loc++) locs[loc].length = 0;
    let i = 0;
    for (let p = 0; p < 12; p++) {
      for (let k = 0; k < board[p]; k++, i++) {
        locs[p].push(i);
      }
    }
    for (let s = 0; s < 2; s++) {
      for (let k = 0; k < stores[s]; k++, i++) locs[12 + s].push(i);
    }
    for (let loc = 0; loc < 14; loc++) locs[loc].forEach((idx, k) => snapSeed(idx, loc, k));
    // Any seed still unplaced (should not happen) rests in pit 0.
    for (; i < SEED_COUNT; i++) snapSeed(i, 0, 0);
  }

  function snapAll() {
    for (let loc = 0; loc < 15; loc++) locs[loc].forEach((idx, k) => snapSeed(idx, loc, k));
  }

  function hoverPoint(loc, out) {
    pitCenter(loc, out);
    out.y = HAND_Y;
    return out;
  }

  // Moves seed i to (tx,ty,tz) over dur ms starting at t0, with an arc of height `arc`.
  function sendSeed(i, tx, ty, tz, t0, dur, arc) {
    const s = seeds[i];
    s.fx = s.x; s.fy = s.y; s.fz = s.z;
    s.tx = tx; s.ty = ty; s.tz = tz;
    s.t0 = t0;
    s.dur = dur;
    s.arc = arc;
    s.landed = -1;
  }

  let clock = 0;
  let handPit = 0;

  // Hand lifts every seed from a pit. Seeds gather above the pit.
  function lift(pit) {
    handPit = pit;
    const list = locs[pit];
    const hp = hoverPoint(pit, tmpP);
    const hx = hp.x;
    const hz = hp.z;
    locs[HAND_LOC].push(...list);
    list.forEach((idx, k) => {
      const a = k * 2.4;
      const r = 0.05 + 0.02 * k;
      sendSeed(idx, hx + Math.cos(a) * r, HAND_Y + 0.02 * k, hz + Math.sin(a) * r, clock, 200, 0.2);
      seeds[idx].loc = HAND_LOC;
    });
    list.length = 0;
  }

  // One seed leaves the hand and lands in `pit`.
  function drop(pit, dur) {
    const hand = locs[HAND_LOC];
    if (hand.length === 0) return;
    const idx = hand.shift();
    const slot = locs[pit].length;
    locs[pit].push(idx);
    restSlot(pit, slot, tmpP);
    sendSeed(idx, tmpP.x, tmpP.y, tmpP.z, clock, dur, 0.45);
    seeds[idx].loc = pit;
    seeds[idx].slot = slot;
    seeds[idx].landed = clock + dur;
  }

  // Captured seeds lift together and fly to the store, one after another.
  function capture(pit, store, n, delay, dur) {
    const list = locs[pit].splice(0, n);
    const dst = locs[12 + store];
    list.forEach((idx, k) => {
      const slot = dst.length;
      dst.push(idx);
      restSlot(12 + store, slot, tmpP);
      sendSeed(idx, tmpP.x, tmpP.y, tmpP.z, clock + delay + k * 45, dur, 0.6);
      seeds[idx].loc = 12 + store;
      seeds[idx].slot = slot;
      seeds[idx].landed = clock + delay + k * 45 + dur;
    });
    puffLoc = pit;
    puffT = clock + delay + dur;
    if (n >= 4) shakeT = clock + delay + dur;
  }

  function highlight(legal, ghost) {
    for (let p = 0; p < 12; p++) rings[p].material.opacity = 0;
    for (const p of legal) rings[p].material.opacity = Math.max(rings[p].material.opacity, 0.5);
    for (const p of ghost) rings[p].material.opacity = 0.9;
    for (let p = 0; p < 12; p++) rings[p].material.color.setHex(ghost.indexOf(p) >= 0 ? 0xfff3c4 : 0xffd58a);
  }

  const lookTmp = new THREE.Vector3();
  // Landscape: the human's row is nearest the viewer. Portrait: the board turns, so its long
  // side runs down the phone and the pits keep their spacing.
  const camLandscape = new THREE.Vector3(0, 0.78, 0.62).normalize();
  const camPortrait = new THREE.Vector3(0.62, 0.78, 0).normalize();
  const camDir = camLandscape.clone();
  const cam = { dist: 12, aspect: 1 };
  function fitCamera() {
    const w = canvas.clientWidth || 1280;
    const h = canvas.clientHeight || 720;
    cam.aspect = w / h;
    renderer.setSize(w, h, false);
    camera.aspect = cam.aspect;
    const portrait = cam.aspect < 1;
    camDir.copy(portrait ? camPortrait : camLandscape);
    // Distance at which the board's extent fits the screen, with room for the HUD.
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const extentX = portrait ? 6.0 : 10.2;
    const extentY = portrait ? 9.6 : 6.0;
    const needX = extentX / (2 * tanHalf * cam.aspect);
    const needY = extentY / (2 * tanHalf);
    cam.dist = Math.max(needX, needY, 8);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', fitCamera);
  fitCamera();

  // Per-frame camera: slow establishing move, gentle push to the active row, small shake on big captures.
  function updateCamera(now) {
    if (introT < 1) introT = Math.min(1, introT + 1 / 240);
    const ease = 1 - Math.pow(1 - introT, 3);
    const dist = cam.dist * (1.35 - 0.35 * ease);
    const shift = reduceMotion ? 0 : turnShift * 0.18;
    focus.z += (shift - focus.z) * 0.04;
    camera.position.copy(camDir).multiplyScalar(dist);
    camera.position.add(focus);
    let sx = 0;
    let sy = 0;
    if (!reduceMotion && shakeT > now) {
      const amp = (shakeT - now) * 0.03;
      sx = Math.sin(now * 0.09) * amp;
      sy = Math.cos(now * 0.13) * amp;
    }
    camera.position.x += sx;
    camera.position.y += sy;
    lookTmp.copy(focus);
    camera.lookAt(lookTmp);
  }

  // Sets the per-frame state for seeds and pebble instances.
  function render(now) {
    clock = now;
    for (let i = 0; i < SEED_COUNT; i++) {
      const s = seeds[i];
      let y = s.y;
      if (now < s.t0) {
        // not started yet: stay where it is
      } else if (s.dur > 0 && now < s.t0 + s.dur) {
        const e = (now - s.t0) / s.dur;
        const ee = e * e * (3 - 2 * e);
        s.x = s.fx + (s.tx - s.fx) * ee;
        s.z = s.fz + (s.tz - s.fz) * ee;
        s.y = s.fy + (s.ty - s.fy) * ee + Math.sin(Math.PI * e) * s.arc;
        y = s.y;
      } else if (s.dur > 0 && s.landed >= 0 && now >= s.landed) {
        // landed: a small damped bounce, then rest
        const tau = (now - s.landed) / 1000;
        s.x = s.tx;
        s.z = s.tz;
        s.y = s.ty;
        y = s.ty + (tau < 0.35 && !reduceMotion ? 0.018 * Math.exp(-9 * tau) * Math.abs(Math.sin(24 * tau)) : 0);
        if (tau >= 0.35) s.dur = 0;
      } else if (s.dur > 0) {
        s.x = s.tx;
        s.z = s.tz;
        s.y = s.ty;
        y = s.ty;
      }
      tmpP.set(s.x, y, s.z);
      tmpS.set(s.scale * s.sx, s.scale * s.sy, s.scale);
      tmpM.compose(tmpP, s.quat, tmpS);
      pebbles.setMatrixAt(i, tmpM);
    }
    pebbles.instanceMatrix.needsUpdate = true;
    if (puffT >= 0 && now >= puffT) {
      const age = (now - puffT) / 420;
      if (age < 1) {
        restSlot(puffLoc, 0, tmpP);
        puff.position.set(tmpP.x, TOP_Y + 0.03, tmpP.z);
        puff.scale.setScalar(1 + age * 2.2);
        puff.material.opacity = 0.55 * (1 - age);
      } else {
        puff.material.opacity = 0;
        puffT = -1;
      }
    }
    updateCamera(now);
    renderer.render(scene, camera);
  }

  // Where a pit or store sits on screen, in CSS pixels. Writes into `out`.
  function screenOf(loc, out) {
    pitCenter(loc, tmpP);
    tmpP.y = TOP_Y + 0.05;
    tmpP.project(camera);
    const rect = canvas.getBoundingClientRect();
    out.x = rect.left + (tmpP.x + 1) / 2 * rect.width;
    out.y = rect.top + (1 - tmpP.y) / 2 * rect.height;
    return out;
  }

  return {
    renderer,
    setup,
    snapAll,
    lift,
    drop,
    capture,
    highlight,
    render,
    screenOf,
    fitCamera,
    setTurnFocus(player) {
      turnShift = player === 0 ? 1 : -1;
    },
    shake(now) {
      shakeT = now + 300;
    },
    pending() {
      return locs[HAND_LOC].length;
    },
    locsCount(loc) {
      return locs[loc].length;
    },
    inFlight(now) {
      for (let i = 0; i < SEED_COUNT; i++) if (seeds[i].dur > 0 && seeds[i].t0 + seeds[i].dur > now) return true;
      return false;
    },
  };
}
