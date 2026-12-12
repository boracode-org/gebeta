// The 3D scene: carved wooden board with twelve pit bowls and two store troughs, instanced pebble
// seeds, a low rekebot table, three props, warm late-afternoon light and the camera fit.
import * as THREE from './vendor/three.module.min.js';

export const PIT_R = 0.4;
export const STORE_R = 0.55;
export const STORE_X = 3.4;
export const SEED_COUNT = 36;
const ROW_Z = 0.62;
const HALF_X = 4.2;
const HALF_Z = 1.25;
const SEED_CONTACT = 0.13;

// Pit centres in board-local space. Pits 0-5 on the near row, left to right; 6-11 on the far row, right to left.
export function pitLocal(pit) {
  if (pit < 6) return { x: -2.5 + pit, z: ROW_Z };
  return { x: -2.5 + (11 - pit), z: -ROW_Z };
}

export function storeLocal(s) {
  return { x: s === 0 ? STORE_X : -STORE_X, z: 0 };
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function bowl(x, z, cx, cz, R) {
  const r = Math.hypot(x - cx, z - cz) / R;
  return r < 1 ? Math.pow(1 - r * r, 1.2) : 0;
}

// Height of the board top at (x, z). Pit bowls and store troughs are carved; the rim is worn round.
export function surfaceY(x, z) {
  const d = Math.min(HALF_X - Math.abs(x), HALF_Z - Math.abs(z));
  let y = -0.12 * (1 - smooth(0, 0.16, d));
  for (let p = 0; p < 12; p++) {
    const c = pitLocal(p);
    y -= 0.2 * bowl(x, z, c.x, c.z, PIT_R);
  }
  for (let s = 0; s < 2; s++) {
    const c = storeLocal(s);
    y -= 0.14 * bowl(x, z, c.x, c.z, STORE_R);
  }
  return y;
}

// Rest point for a new seed inside a bowl: rejection-sample a spot that does not touch the others.
export function restPoint(others, cx, cz, R) {
  let best = null;
  let bestD = -1;
  for (let k = 0; k < 40; k++) {
    const a = Math.random() * Math.PI * 2;
    const rr = R * Math.sqrt(Math.random());
    const x = cx + Math.cos(a) * rr;
    const z = cz + Math.sin(a) * rr;
    let md = Infinity;
    for (const o of others) {
      const d = Math.hypot(o.x - x, o.z - z);
      if (d < md) md = d;
    }
    if (md >= SEED_CONTACT) return { x, z, stack: 0 };
    if (md > bestD) {
      bestD = md;
      best = { x, z };
    }
  }
  // Bowl is crowded: settle on top of the others.
  return { x: best.x, z: best.z, stack: 0.07 * Math.floor(others.length / 8) };
}

export function restY(x, z, stack) {
  return surfaceY(x, z) + 0.05 + stack;
}

function rand(i) {
  const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function woodTexture() {
  const c = canvas(512, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#8f5d35';
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 150; i++) {
    const y0 = Math.random() * 256;
    const amp = 2 + Math.random() * 6;
    const a = 0.08 + Math.random() * 0.22;
    g.strokeStyle = Math.random() < 0.6 ? `rgba(55,30,14,${a})` : `rgba(205,150,95,${a * 0.6})`;
    g.lineWidth = 0.6 + Math.random() * 2.2;
    g.beginPath();
    for (let x = 0; x <= 512; x += 16) {
      const y = y0 + Math.sin(x * 0.02 + i) * amp;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  // Tool marks: short adze strokes across the grain.
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 256;
    g.strokeStyle = `rgba(40,22,10,${0.05 + Math.random() * 0.1})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 10, y + (Math.random() - 0.5) * 4, x + 22 + Math.random() * 14, y + (Math.random() - 0.5) * 3);
    g.stroke();
  }
  // Worn, polished patches where hands reach in.
  for (let i = 0; i < 12; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 256;
    const r = 20 + Math.random() * 40;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(214,170,115,0.18)');
    grd.addColorStop(1, 'rgba(214,170,115,0)');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return new THREE.CanvasTexture(c);
}

function tableTexture() {
  const c = canvas(512, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#5b3a20';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8; i++) {
    const y = i * 64;
    g.fillStyle = i % 2 ? 'rgba(120,80,45,0.35)' : 'rgba(40,24,12,0.25)';
    g.fillRect(0, y, 512, 62);
    g.strokeStyle = 'rgba(25,14,6,0.6)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, y + 63);
    g.lineTo(512, y + 63);
    g.stroke();
  }
  for (let i = 0; i < 200; i++) {
    const y = Math.random() * 512;
    g.strokeStyle = `rgba(30,18,8,${0.05 + Math.random() * 0.12})`;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(512, y + (Math.random() - 0.5) * 6);
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

function wallTexture() {
  // Warm late-afternoon courtyard wall: ochre-cream light falling from the left.
  const c = canvas(512, 512);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, '#d9b98a');
  grd.addColorStop(0.6, '#b98d5c');
  grd.addColorStop(1, '#5a3d24');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);
  const glow = g.createRadialGradient(120, 120, 10, 120, 120, 380);
  glow.addColorStop(0, 'rgba(255,236,190,0.45)');
  glow.addColorStop(1, 'rgba(255,236,190,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 512, 512);
  return new THREE.CanvasTexture(c);
}

function smokeTexture() {
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(235,225,210,0.7)');
  grd.addColorStop(1, 'rgba(235,225,210,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function boardGeometry() {
  const geo = new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2, 210, 62);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = surfaceY(x, z);
    pos.setY(i, y);
    // Inside bowls the wood is darker and smoother; the near rim is lighter where hands reach.
    let pitF = 0;
    for (let p = 0; p < 12; p++) {
      const c = pitLocal(p);
      pitF = Math.max(pitF, bowl(x, z, c.x, c.z, PIT_R));
    }
    let shade = 1 - 0.45 * pitF;
    if (z > 0.7 && z < 1.1) shade += 0.06;
    col[i * 3] = shade;
    col[i * 3 + 1] = shade * 0.96;
    col[i * 3 + 2] = shade * 0.9;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

function lathe(points, color, rough = 0.9) {
  const pts = points.map(([r, y]) => new THREE.Vector2(r, y));
  const m = new THREE.Mesh(
    new THREE.LatheGeometry(pts, 24),
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 }),
  );
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function createWorld(canvasEl) {
  const renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  const bg = wallTexture();
  bg.colorSpace = THREE.SRGBColorSpace;
  scene.background = bg;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);

  scene.add(new THREE.HemisphereLight(0xffe9c4, 0x5a3a20, 1.0));
  const sun = new THREE.DirectionalLight(0xffd49a, 2.2);
  sun.position.set(-6, 9, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -6;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 30;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);

  const world = new THREE.Group();
  scene.add(world);

  // Board.
  const wood = woodTexture();
  wood.colorSpace = THREE.SRGBColorSpace;
  const boardMat = new THREE.MeshStandardMaterial({
    map: wood,
    bumpMap: wood,
    bumpScale: 0.6,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
  });
  const board = new THREE.Mesh(boardGeometry(), boardMat);
  board.receiveShadow = true;
  world.add(board);
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(HALF_X * 2 - 0.02, 0.38, HALF_Z * 2 - 0.02),
    new THREE.MeshStandardMaterial({ map: wood, color: 0x7a4c2a, roughness: 0.9 }),
  );
  body.position.y = -0.31;
  body.castShadow = true;
  body.receiveShadow = true;
  world.add(body);

  // Table (rekebot): a low wooden table under the board.
  const tt = tableTexture();
  tt.colorSpace = THREE.SRGBColorSpace;
  const tableMat = new THREE.MeshStandardMaterial({ map: tt, roughness: 0.8 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(12, 0.35, 6), tableMat);
  top.position.y = -0.675;
  top.receiveShadow = true;
  top.castShadow = true;
  scene.add(top);
  for (const [lx, lz] of [[-5.6, -2.7], [5.6, -2.7], [-5.6, 2.7], [5.6, 2.7]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.9, 0.28), tableMat);
    leg.position.set(lx, -0.95, lz);
    leg.castShadow = true;
    scene.add(leg);
  }
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: 0x6e4b2c, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.4;
  floor.receiveShadow = true;
  scene.add(floor);

  // Props at the table edge: a clay jebena, two handle-less sini cups, and a thin wisp of incense.
  const jebena = lathe(
    [[0.0, 0], [0.26, 0.04], [0.42, 0.3], [0.4, 0.55], [0.22, 0.9], [0.18, 1.0], [0.22, 1.05], [0.2, 1.08]],
    0x9a5a32,
  );
  jebena.position.set(5.2, -0.5, -2.1);
  scene.add(jebena);
  const sini = [[4.3, 2.0], [4.85, 2.3]].map(([x, z]) => {
    const m = lathe([[0, 0], [0.13, 0], [0.12, 0.06], [0.14, 0.1]], 0xa88444, 0.4);
    m.material.metalness = 0.5;
    m.position.set(x, -0.5, z);
    scene.add(m);
    return m;
  });
  const smokeMap = smokeTexture();
  smokeMap.colorSpace = THREE.SRGBColorSpace;
  const smoke = [];
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: smokeMap, transparent: true, opacity: 0, depthWrite: false }),
    );
    sp.position.set(-5.3, -0.2, 1.4);
    sp.scale.setScalar(0.5);
    scene.add(sp);
    smoke.push(sp);
  }

  // Seeds: one InstancedMesh for all 36, with an irregular geometry.
  const sg = new THREE.IcosahedronGeometry(0.07, 1);
  const sp = sg.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const k = 0.8 + rand(i * 3.1 + sp.getX(i) * 40 + sp.getY(i) * 17) * 0.4;
    sp.setXYZ(i, sp.getX(i) * k, sp.getY(i) * k * 0.8, sp.getZ(i) * k);
  }
  sg.computeVertexNormals();
  const seeds = new THREE.InstancedMesh(
    sg,
    new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 }),
    SEED_COUNT,
  );
  const tones = [0x6b4a2e, 0x8a6239, 0xa88457, 0xc9a878, 0x5e4a3a, 0x9c7b58, 0xd6bd94, 0x7d5b3c];
  const tmp = new THREE.Color();
  for (let i = 0; i < SEED_COUNT; i++) {
    tmp.setHex(tones[i % tones.length]);
    tmp.offsetHSL(0, 0, (rand(i + 9) - 0.5) * 0.06);
    seeds.setColorAt(i, tmp);
  }
  seeds.instanceColor.needsUpdate = true;
  seeds.castShadow = true;
  seeds.receiveShadow = true;
  world.add(seeds);

  // Pit highlight rings (legal moves glow, previews show where seeds go).
  const rings = [];
  const ringGeo = new THREE.RingGeometry(0.36, 0.45, 48);
  ringGeo.rotateX(-Math.PI / 2);
  for (let p = 0; p < 12; p++) {
    const c = pitLocal(p);
    const m = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, depthWrite: false }),
    );
    m.position.set(c.x, 0.01, c.z);
    world.add(m);
    rings.push(m);
  }

  const mat4 = new THREE.Matrix4();

  return {
    renderer, scene, camera, world, seeds, rings, smoke, sini, jebena,
    // Write one seed's transform into the instance buffer.
    setSeed(idx, p, q, s) {
      mat4.compose(p, q, s);
      seeds.setMatrixAt(idx, mat4);
    },
    flush() {
      seeds.instanceMatrix.needsUpdate = true;
    },
    // Board-local point to world (applies the portrait rotation).
    toWorld(x, y, z, out) {
      out.set(x, y, z);
      return out.applyMatrix4(world.matrixWorld);
    },
    // Frame the board so its corners sit inside the view. Returns the camera distance.
    fit(aspect, portrait) {
      world.rotation.y = portrait ? Math.PI / 2 : 0;
      world.updateMatrixWorld(true);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      const dir = new THREE.Vector3(0, 0.78, 0.62).normalize();
      const corners = [];
      for (const x of [-HALF_X, HALF_X]) {
        for (const y of [-0.6, 0.4]) {
          for (const z of [-HALF_Z, HALF_Z]) corners.push(new THREE.Vector3(x, y, z).applyMatrix4(world.matrixWorld));
        }
      }
      let d = 12;
      for (let it = 0; it < 14; it++) {
        camera.position.copy(dir).multiplyScalar(d);
        camera.lookAt(0, -0.1, 0);
        camera.updateMatrixWorld();
        let ext = 0;
        for (const c of corners) {
          const n = c.clone().project(camera);
          ext = Math.max(ext, Math.abs(n.x), Math.abs(n.y));
        }
        d *= ext / 0.82;
      }
      camera.position.copy(dir).multiplyScalar(d);
      camera.lookAt(0, -0.1, 0);
      return d;
    },
  };
}
