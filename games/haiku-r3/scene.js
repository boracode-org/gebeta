// The three.js scene: a carved wooden board on a low rekebot table, baskets for the stores,
// a courtyard floor with a few props, and one camera. Seeds are animated in game.js.
import * as THREE from './vendor/three.module.min.js';
import { makeRng } from './rules.js';

export const PIT_R = 0.46;
export const PIT_DEPTH = 0.17;
export const SEED_R = 0.09;
const ROW_Z = 0.62;
const HX = 5;
const HZ = 1.6;
const STORE_X = 4.05;
const FOV = 30;
const ELEVATION = (58 * Math.PI) / 180;

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

// Pit centres in board space. Pit 0 is the near row's left end. Pit 6 is the far row's right end,
// so the far row runs right to left and pit 11 sits next to pit 0.
export function pitLocal(p, out) {
  if (p < 6) return out.set(-2.5 + p, 0, ROW_Z);
  return out.set(2.5 - (p - 6), 0, -ROW_Z);
}

// Store 0 (the human's) is on the right; store 1 (the computer's) is on the left.
export function storeLocal(s, out) {
  return out.set(s === 0 ? STORE_X : -STORE_X, 0, 0);
}

// Where the k-th seed rests inside a pit or basket, relative to the centre. Seeds fill rings
// of twelve, with each new ring stacked on the one below.
export function slotLocal(k, radius, baseY, out) {
  const ring = Math.floor(k / 12);
  const i = k % 12;
  const r = radius * Math.sqrt((i + 0.5) / 12);
  const a = i * 2.39996 + ring * 0.7;
  return out.set(Math.cos(a) * r, baseY + ring * SEED_R * 1.15, Math.sin(a) * r);
}

// Rest height of a seed inside a pit at slot k, following the bowl's curve.
export function pitSlot(k, out) {
  const local = slotLocal(k, PIT_R * 0.78, 0, out);
  const d2 = (local.x * local.x + local.z * local.z) / (PIT_R * PIT_R);
  local.y += -PIT_DEPTH * (1 - d2) + SEED_R * 0.75;
  return local;
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Height and shade of the board surface at (x, z), with the pits carved in.
function boardSurface(x, z) {
  let depth = 0;
  let rim = 0;
  let shade = 1;
  for (let p = 0; p < 12; p++) {
    const c = pitLocal(p, tmp);
    const dx = x - c.x;
    const dz = z - c.z;
    const d = Math.sqrt(dx * dx + dz * dz) / PIT_R;
    if (d < 1) {
      const bowl = PIT_DEPTH * (1 - d * d);
      depth = Math.max(depth, bowl);
      shade = Math.min(shade, 1 - 0.5 * (bowl / PIT_DEPTH));
    }
    rim = Math.max(rim, 0.012 * Math.exp(-(((d - 1.04) / 0.1) ** 2)));
    if (d > 0.9 && d < 1.12) shade = Math.max(shade, 1.08 - 0.1 * Math.abs(d - 1.0) * 5);
  }
  const edge = Math.min(HX - Math.abs(x), HZ - Math.abs(z));
  const bevel = 0.07 * (1 - smooth(0, 0.22, edge));
  const wear = 0.003 * Math.sin(x * 7.1 + z * 3.3) * Math.sin(z * 9.7 + 1.3);
  return { y: -depth + rim - bevel + wear, shade };
}

// Grain, tool marks and a few knots, painted on canvas. Used as colour and as bump map.
function woodCanvas() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d');
  const r = makeRng(7);
  g.fillStyle = '#9b6b3f';
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 150; i++) {
    const y0 = r() * 512;
    const amp = 4 + r() * 10;
    const freq = 0.004 + r() * 0.01;
    const ph = r() * 6.28;
    g.strokeStyle = r() < 0.5 ? `rgba(60,34,16,${0.05 + r() * 0.14})` : `rgba(235,186,125,${0.04 + r() * 0.08})`;
    g.lineWidth = 0.6 + r() * 2.2;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 8) {
      const y = y0 + Math.sin(x * freq + ph) * amp + Math.sin(x * 0.02 + ph * 2) * 2;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  for (let i = 0; i < 280; i++) {
    const x = r() * 1024;
    const y = r() * 512;
    const a = (r() - 0.5) * 0.5 + 0.2;
    const len = 10 + r() * 30;
    g.strokeStyle = `rgba(40,22,10,${0.05 + r() * 0.1})`;
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const x = 120 + r() * 780;
    const y = 80 + r() * 350;
    const knot = g.createRadialGradient(x, y, 2, x, y, 18 + r() * 10);
    knot.addColorStop(0, 'rgba(50,28,12,0.55)');
    knot.addColorStop(1, 'rgba(50,28,12,0)');
    g.fillStyle = knot;
    g.beginPath();
    g.ellipse(x, y, 40, 9, 0, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

// Woven basket stripes for the mesob-style stores.
function weaveCanvas() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#b08455';
  g.fillRect(0, 0, 128, 128);
  for (let i = -128; i < 256; i += 16) {
    g.strokeStyle = 'rgba(92,55,28,0.8)';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 128, 128);
    g.stroke();
    g.strokeStyle = 'rgba(214,170,116,0.7)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(i + 8, 0);
    g.lineTo(i + 136, 128);
    g.stroke();
  }
  return c;
}

function speckleCanvas(base, speck, size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const r = makeRng(size);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * 14; i++) {
    g.fillStyle = speck[Math.floor(r() * speck.length)];
    g.globalAlpha = 0.25 + r() * 0.5;
    g.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2);
  }
  g.globalAlpha = 1;
  return c;
}

function puffCanvas() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

function canvasTexture(canvas, repeatX = 1, repeatY = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  return t;
}

// A pebble with irregular faces. Vertices are moved by a hash of their position, so the
// duplicated corners of the non-indexed icosahedron stay together.
function pebbleGeometry() {
  const geo = new THREE.IcosahedronGeometry(SEED_R, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const h = Math.sin(x * 91.7 + y * 47.3 + z * 13.9) * 43758.5453;
    const f = 0.8 + 0.3 * (h - Math.floor(h));
    pos.setXYZ(i, x * f, y * (f + 0.1), z * (0.9 + 0.2 * f));
  }
  geo.computeVertexNormals();
  return geo;
}

function jebenaGeometry() {
  const pts = [
    [0.0, 0.0], [0.34, 0.03], [0.48, 0.3], [0.46, 0.62], [0.3, 0.9],
    [0.14, 1.12], [0.16, 1.22], [0.2, 1.3], [0.12, 1.36],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 24);
}

// Tibeb: a thin repeated band of diamonds, crosses and steps on off-white cotton.
// Returned as a data URL so the page can use it as a CSS background.
export function tibebDataUrl() {
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 8;
  const g = c.getContext('2d');
  g.fillStyle = '#f4ecdc';
  g.fillRect(0, 0, 48, 8);
  g.fillStyle = '#3a4f73';
  g.beginPath();
  g.moveTo(4, 0); g.lineTo(8, 4); g.lineTo(4, 8); g.lineTo(0, 4); g.closePath();
  g.fill();
  g.fillStyle = '#b0503a';
  g.fillRect(20, 3, 8, 2);
  g.fillRect(23, 0, 2, 8);
  g.fillStyle = '#c99a3c';
  g.beginPath();
  g.moveTo(36, 1); g.lineTo(40, 4); g.lineTo(36, 7); g.lineTo(32, 4); g.closePath();
  g.fill();
  return c.toDataURL();
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);

  // Warm late-afternoon light from the left, with a cooler fill from the sky.
  scene.add(new THREE.HemisphereLight(0xf6dcb4, 0x5a3b26, 1.1));
  const sun = new THREE.DirectionalLight(0xffcf8f, 2.4);
  sun.position.set(-6, 9, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -6;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 30;
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  const group = new THREE.Group();
  scene.add(group);

  // Board top: a heightfield with the twelve pits carved in and the edges worn.
  const top = new THREE.PlaneGeometry(HX * 2, HZ * 2, 200, 64);
  top.rotateX(-Math.PI / 2);
  const topPos = top.attributes.position;
  const shades = new Float32Array(topPos.count * 3);
  for (let i = 0; i < topPos.count; i++) {
    const h = boardSurface(topPos.getX(i), topPos.getZ(i));
    topPos.setY(i, h.y);
    shades[i * 3] = h.shade;
    shades[i * 3 + 1] = h.shade * 0.97;
    shades[i * 3 + 2] = h.shade * 0.93;
  }
  top.setAttribute('color', new THREE.BufferAttribute(shades, 3));
  top.computeVertexNormals();
  const woodTex = canvasTexture(woodCanvas());
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    bumpMap: woodTex,
    bumpScale: 1.4,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0,
  });
  const boardTop = new THREE.Mesh(top, woodMat);
  boardTop.receiveShadow = true;
  group.add(boardTop);

  const sideMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x9a6a40, roughness: 0.9 });
  const side = new THREE.Mesh(new THREE.BoxGeometry(HX * 2, 0.3, HZ * 2), sideMat);
  side.position.y = -0.23;
  side.castShadow = true;
  side.receiveShadow = true;
  group.add(side);

  // A rekebot: a low wooden table under the board, with four legs.
  const legMat = new THREE.MeshStandardMaterial({ color: 0x5b3a20, roughness: 0.9 });
  const legGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.12, 12);
  for (const [x, z] of [[-4.4, -1.05], [4.4, -1.05], [-4.4, 1.05], [4.4, 1.05]]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(x, -0.94, z);
    leg.castShadow = true;
    group.add(leg);
  }

  // Baskets for the stores: a lathe bowl with a rim, woven and pale at the top.
  const weave = canvasTexture(weaveCanvas(), 3, 2);
  const basketGeo = new THREE.LatheGeometry(
    [[0, 0.02], [0.4, 0.02], [0.58, 0.1], [0.68, 0.2], [0.7, 0.26]].map(([x, y]) => new THREE.Vector2(x, y)),
    32,
  );
  const basketMat = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.95, side: THREE.DoubleSide });
  const rimGeo = new THREE.TorusGeometry(0.68, 0.045, 8, 32);
  const stores = [];
  for (let s = 0; s < 2; s++) {
    const basket = new THREE.Group();
    const bowl = new THREE.Mesh(basketGeo, basketMat);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    basket.add(bowl);
    const rim = new THREE.Mesh(rimGeo, basketMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.26;
    basket.add(rim);
    storeLocal(s, basket.position);
    group.add(basket);
    stores.push(basket);
  }

  // Legal-move glow: one flat ring per pit, shown or hidden by game.js.
  const ringGeo = new THREE.RingGeometry(PIT_R + 0.03, PIT_R + 0.13, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xf5c96b, transparent: true, opacity: 0.9, depthWrite: false });
  const rings = [];
  for (let p = 0; p < 12; p++) {
    const ring = new THREE.Mesh(ringGeo, ringMat);
    pitLocal(p, ring.position);
    ring.position.y = 0.012;
    ring.visible = false;
    group.add(ring);
    rings.push(ring);
  }

  // Seeds: one instanced mesh for the 36 seeds, one faint mesh for the move preview.
  const pebbleGeo = pebbleGeometry();
  const pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0, flatShading: true });
  const seedMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, 36);
  seedMesh.castShadow = true;
  seedMesh.receiveShadow = true;
  const tones = [0xa79b8a, 0x8c7b68, 0xc2b49b, 0x6e6358, 0xb3875a, 0xd8cbb2, 0x7d6a55, 0x9d8465];
  const r = makeRng(99);
  const col = new THREE.Color();
  for (let i = 0; i < 36; i++) {
    col.setHex(tones[Math.floor(r() * tones.length)]);
    col.offsetHSL(0, 0, (r() - 0.5) * 0.06);
    seedMesh.setColorAt(i, col);
  }
  seedMesh.instanceColor.needsUpdate = true;
  group.add(seedMesh);

  const ghostMat = new THREE.MeshStandardMaterial({
    color: 0xfff3cf,
    roughness: 0.9,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const ghostMesh = new THREE.InstancedMesh(pebbleGeo, ghostMat, 36);
  ghostMesh.count = 0;
  ghostMesh.renderOrder = 2;
  group.add(ghostMesh);

  // Flying dust for captures, pooled.
  const puffTex = new THREE.CanvasTexture(puffCanvas());
  puffTex.colorSpace = THREE.SRGBColorSpace;
  const puffs = [];
  for (let i = 0; i < 6; i++) {
    const mat = new THREE.SpriteMaterial({ map: puffTex, color: 0xe6cfa2, transparent: true, opacity: 0, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 3;
    group.add(sprite);
    puffs.push({ sprite, t0: -1, from: new THREE.Vector3(), dur: 0.5 });
  }

  // The floor: packed earth with a few straws, a plaster wall behind, and three props.
  const earth = canvasTexture(speckleCanvas('#8b6842', ['#6b4c2c', '#a98459', '#5c4026', '#b99a6c'], 512), 10, 10);
  const floorMat = new THREE.MeshStandardMaterial({ map: earth, roughness: 1 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.5;
  floor.receiveShadow = true;
  scene.add(floor);

  const plaster = canvasTexture(speckleCanvas('#c39c6b', ['#d8b68a', '#a57e50', '#e2c7a0'], 256), 4, 1);
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 9),
    new THREE.MeshStandardMaterial({ map: plaster, roughness: 1 }),
  );
  wall.position.set(0, 3, -4.6);
  wall.receiveShadow = true;
  scene.add(wall);

  const straws = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.7, 4),
    new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    240,
  );
  const sr = makeRng(5);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3(1, 1, 1);
  const sp = new THREE.Vector3();
  const strawCol = new THREE.Color();
  for (let i = 0; i < 240; i++) {
    sp.set((sr() - 0.5) * 20, -1.47, (sr() - 0.3) * 9);
    if (Math.abs(sp.x) < 6 && sp.z > -2.5 && sp.z < 2.5) sp.x += Math.sign(sp.x || 1) * 6;
    e.set(Math.PI / 2 + (sr() - 0.5) * 0.2, sr() * Math.PI * 2, (sr() - 0.5) * 0.2);
    q.setFromEuler(e);
    sc.setScalar(0.6 + sr() * 0.8);
    m.compose(sp, q, sc);
    straws.setMatrixAt(i, m);
    strawCol.setHex(sr() < 0.5 ? 0x7f8a4e : 0xa39a5a);
    straws.setColorAt(i, strawCol);
  }
  straws.instanceColor.needsUpdate = true;
  scene.add(straws);

  const jebena = new THREE.Mesh(
    jebenaGeometry(),
    new THREE.MeshStandardMaterial({ color: 0x9a5a34, roughness: 0.95 }),
  );
  jebena.position.set(7.2, -1.5, -2.6);
  jebena.scale.setScalar(0.9);
  jebena.castShadow = true;
  scene.add(jebena);

  // Incense: a thin column of soft puffs, moved each frame.
  const smokeMat = new THREE.SpriteMaterial({ map: puffTex, color: 0xd9d2c4, transparent: true, opacity: 0.22, depthWrite: false });
  const smoke = [];
  for (let i = 0; i < 9; i++) {
    const sprite = new THREE.Sprite(smokeMat.clone());
    sprite.scale.setScalar(0.5);
    scene.add(sprite);
    smoke.push(sprite);
  }

  return {
    renderer,
    scene,
    camera,
    group,
    stores,
    rings,
    ringMat,
    seedMesh,
    ghostMesh,
    puffs,
    smoke,
    layout,
    render,
    localToScreen,
    worldOf,
  };

  // Fits the board to the viewport. `pxPerUnit` is chosen so the pits are big enough to tap.
  function layout(width, height, portrait) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    group.rotation.y = portrait ? -Math.PI / 2 : 0;
    // The camera tilts, so the board's long axis is foreshortened by sin(ELEVATION) on screen.
    const pxPerUnit = portrait
      ? Math.min((width * 0.92) / 3.6, (height - 360) / (10.6 * Math.sin(ELEVATION)))
      : Math.min((width * 0.86) / 10.8, (height * 0.72) / 3.8);
    camera.userData.dist = height / (2 * Math.tan((FOV * Math.PI) / 360) * pxPerUnit);
    camera.updateProjectionMatrix();
  }

  // Keeps the camera on its orbit. `focus` is the board-space point to look at. `intro` runs
  // from 1 (the slow establishing move, from further back and higher) to 0 (the final framing).
  function render(t, focus, shake, intro) {
    const dist = camera.userData.dist * (1 + 0.45 * intro);
    const el = ELEVATION - 0.35 * intro;
    group.updateMatrixWorld();
    tmp.copy(focus);
    group.localToWorld(tmp);
    camera.position.set(tmp.x, tmp.y + dist * Math.sin(el), tmp.z + dist * Math.cos(el));
    camera.lookAt(tmp);
    if (shake > 0) {
      camera.position.x += Math.sin(t * 91) * shake;
      camera.position.y += Math.cos(t * 67) * shake * 0.5;
    }
    for (let i = 0; i < smoke.length; i++) {
      const s = smoke[i];
      const u = (t * 0.12 + i / smoke.length) % 1;
      s.position.set(-6.3 + Math.sin(t * 0.6 + i) * 0.2 + u * 0.4, -1.0 + u * 2.4, -1.8 - u * 0.5);
      s.scale.setScalar(0.35 + u * 0.9);
      s.material.opacity = 0.25 * Math.sin(u * Math.PI);
    }
    renderer.render(scene, camera);
  }

  function worldOf(local, out) {
    return group.localToWorld(out.copy(local));
  }

  // CSS pixels of a board-space point, measured against the canvas.
  function localToScreen(local) {
    const rect = canvas.getBoundingClientRect();
    tmp2.copy(local);
    group.localToWorld(tmp2);
    tmp2.project(camera);
    return {
      x: rect.left + ((tmp2.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - tmp2.y) / 2) * rect.height,
    };
  }
}
