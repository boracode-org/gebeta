// The room: carved gebeta board on a low rekebot table, warm late light,
// and three quiet props at the edges (jebena, sini cups, an incense wisp).
import * as THREE from './vendor/three.module.min.js';
import { boardCanvases, woodCanvas, plasterCanvas, earthCanvas, glowCanvas, softDotCanvas } from './textures.js';

// ---------------------------------------------------------------- layout

export const ROW_Z = 0.64;
export const PIT_R = 0.43;
export const PIT_DEPTH = 0.26;
export const STORE_X = 4.02;
export const STORE_RX = 0.47;
export const STORE_RZ = 1.02;
export const STORE_DEPTH = 0.3;
export const HX = 4.78;
export const HZ = 1.4;
export const CORNER = 0.52;
export const BOARD_T = 0.44;
const ROLL = 0.1;

export function pitXZ(i) {
  return i < 6 ? [-2.5 + i, ROW_Z] : [2.5 - (i - 6), -ROW_Z];
}
// Player 0 (near row) banks at the right-hand end, player 1 at the left.
export const storeXZ = (p) => (p === 0 ? [STORE_X, 0] : [-STORE_X, 0]);

function sdRoundRect(x, z) {
  const qx = Math.abs(x) - (HX - CORNER);
  const qz = Math.abs(z) - (HZ - CORNER);
  const ox = Math.max(qx, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(qx, qz), 0) - CORNER;
}

export const cups = [];
for (let i = 0; i < 12; i++) {
  const [x, z] = pitXZ(i);
  cups.push({ x, z, rx: PIT_R, rz: PIT_R, depth: PIT_DEPTH });
}
for (let p = 0; p < 2; p++) {
  const [x, z] = storeXZ(p);
  cups.push({ x, z, rx: STORE_RX, rz: STORE_RZ, depth: STORE_DEPTH });
}

// Depth of the carved bowl profile at normalised radius u (0 centre, 1 rim).
const bowl = (u) => (u >= 1 ? 0 : Math.pow(1 - u * u, 1.6));

// Height of the carved surface (pits and troughs only, no edge roll).
export function cupHeight(x, z) {
  let y = 0;
  for (let i = 0; i < cups.length; i++) {
    const c = cups[i];
    const dx = (x - c.x) / c.rx, dz = (z - c.z) / c.rz;
    const u2 = dx * dx + dz * dz;
    if (u2 < 1) y = Math.min(y, -c.depth * bowl(Math.sqrt(u2)));
  }
  return y;
}

function boardHeight(x, z, wobble) {
  let y = cupHeight(x, z);
  const sd = sdRoundRect(x, z);
  if (sd > -ROLL) {
    const t = Math.min(sd + ROLL, ROLL);
    y -= ROLL - Math.sqrt(Math.max(0, ROLL * ROLL - t * t));
  }
  // hollows worn where hands have reached in for generations
  for (let i = 0; i < 12; i++) {
    const c = cups[i];
    const ez = c.z > 0 ? HZ : -HZ;
    const dx = x - c.x, dz = z - (c.z + ez) / 2;
    y -= 0.014 * Math.exp(-(dx * dx) / 0.07 - (dz * dz) / 0.06);
  }
  return y + wobble(x, z);
}

// ---------------------------------------------------------------- build

export function buildScene(opts) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a1a10);
  scene.fog = new THREE.Fog(0x3a2617, 16, 40);

  const aniso = opts.anisotropy || 1;
  // Software rendering gets cheap Lambert shading for everything but the board.
  const roomMat = (p) => {
    if (!opts.low) return new THREE.MeshStandardMaterial(p);
    const q = { ...p };
    delete q.roughness;
    delete q.metalness;
    return new THREE.MeshLambertMaterial(q);
  };
  const tex = (c, srgb, repeat) => {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = aniso;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    return t;
  };

  // ---- board top: one carved heightfield
  const layout = { hx: HX, hz: HZ, cups, sdf: sdRoundRect };
  const cv = boardCanvases(layout, opts.low ? 1024 : 1536);
  const seg = opts.low ? [170, 54] : [300, 96];
  const top = new THREE.PlaneGeometry(HX * 2, HZ * 2, seg[0], seg[1]);
  top.rotateX(-Math.PI / 2);
  const pos = top.attributes.position;
  const uv = top.attributes.uv;
  const wob = (x, z) => 0.003 * Math.sin(x * 23.0 + Math.sin(z * 9.0) * 2.0) * Math.cos(z * 17.0 + x * 3.0);
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), z = pos.getZ(i);
    // round the corners: pull outside vertices onto the corner arc
    const qx = Math.abs(x) - (HX - CORNER), qz = Math.abs(z) - (HZ - CORNER);
    if (qx > 0 && qz > 0) {
      const l = Math.hypot(qx, qz);
      if (l > CORNER) {
        const k = CORNER / l;
        x = Math.sign(x) * (HX - CORNER + qx * k);
        z = Math.sign(z) * (HZ - CORNER + qz * k);
      }
    }
    pos.setXYZ(i, x, boardHeight(x, z, wob), z);
    uv.setXY(i, (x + HX) / (2 * HX), 1 - (z + HZ) / (2 * HZ));
  }
  top.computeVertexNormals();
  const colorTex = tex(cv.color, true);
  colorTex.flipY = true;
  const topMat = new THREE.MeshStandardMaterial({
    map: colorTex,
    roughnessMap: tex(cv.rough, false),
    bumpMap: opts.low ? null : tex(cv.bump, false),
    bumpScale: 1.6,
    roughness: 1,
    metalness: 0,
  });
  const boardTop = new THREE.Mesh(top, topMat);
  boardTop.castShadow = true;
  boardTop.receiveShadow = true;
  scene.add(boardTop);

  // ---- board sides
  const shape = new THREE.Shape();
  {
    const x0 = -HX, x1 = HX, y0 = -HZ, y1 = HZ, r = CORNER;
    shape.moveTo(x0 + r, y0);
    shape.lineTo(x1 - r, y0);
    shape.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
    shape.lineTo(x1, y1 - r);
    shape.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
    shape.lineTo(x0 + r, y1);
    shape.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
    shape.lineTo(x0, y0 + r);
    shape.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  }
  const sideGeo = new THREE.ExtrudeGeometry(shape, {
    depth: BOARD_T - ROLL, bevelEnabled: false, curveSegments: 18,
  });
  sideGeo.rotateX(-Math.PI / 2);
  sideGeo.translate(0, -BOARD_T, 0);
  const sideTex = tex(woodCanvas(512, 128, 41, [120, 74, 42]), true, [0.25, 3]);
  const sideMat = roomMat({ map: sideTex, roughness: 0.9, metalness: 0 });
  // group 0 holds the caps, which would cover the pits: only draw the walls
  const side = new THREE.Mesh(sideGeo, [new THREE.MeshBasicMaterial({ visible: false }), sideMat]);
  side.castShadow = true;
  side.receiveShadow = true;
  scene.add(side);

  // ---- rekebot: a low wooden table
  const tableY = -BOARD_T;
  const plank = tex(woodCanvas(1024, 512, 53, [70, 46, 32], 5), true, [1, 1]);
  const tableMat = roomMat({ map: plank, roughness: 0.92, metalness: 0 });
  const tTop = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.4, 6.8), tableMat);
  tTop.position.set(0, tableY - 0.2, -0.3);
  tTop.receiveShadow = true;
  scene.add(tTop);
  const darkWood = roomMat({ color: 0x3b2416, roughness: 0.9 });
  const apron = new THREE.Mesh(new THREE.BoxGeometry(13.9, 0.7, 6.3), darkWood);
  apron.position.set(0, tableY - 0.75, -0.3);
  scene.add(apron);
  for (const [lx, lz] of [[-6.6, 2.7], [6.6, 2.7], [-6.6, -3.3], [6.6, -3.3]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 5.2, 0.6), darkWood);
    leg.position.set(lx, tableY - 3.0, lz);
    scene.add(leg);
  }

  // ---- floor and wall
  const floorTex = tex(earthCanvas(512, 512), true, [6, 6]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90),
    roomMat({ map: floorTex, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = tableY - 5.6;
  floor.receiveShadow = true;
  scene.add(floor);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(70, 26),
    roomMat({ map: tex(plasterCanvas(1024, 512), true), roughness: 1 }));
  wall.position.set(0, 4, -17);
  scene.add(wall);

  // ---- props
  const propY = tableY;
  // Jebena: black clay coffee pot, round belly, tall neck, spout and handle.
  const clay = roomMat({ color: 0x2e2420, roughness: 0.78, metalness: 0 });
  const prof = [[0, 0], [0.55, 0.03], [0.9, 0.22], [1.06, 0.6], [1.02, 0.95], [0.8, 1.3], [0.42, 1.6],
    [0.27, 1.85], [0.24, 2.5], [0.28, 2.85], [0.36, 2.98], [0.3, 3.0]].map(([r, y]) => new THREE.Vector2(r, y));
  const jebena = new THREE.Group();
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), clay);
  body.castShadow = true;
  jebena.add(body);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 1.1, 10), clay);
  spout.position.set(0.95, 1.45, 0);
  spout.rotation.z = -0.75;
  jebena.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.07, 8, 18, Math.PI), clay);
  handle.position.set(-0.45, 1.85, 0);
  handle.rotation.z = Math.PI / 2 + 0.25;
  jebena.add(handle);
  // a little grass-woven stand (a ring) beneath it
  const stand = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.11, 8, 26),
    roomMat({ color: 0x8a6a3a, roughness: 1 }));
  stand.rotation.x = Math.PI / 2;
  stand.position.y = 0.08;
  jebena.add(stand);
  jebena.position.set(-5.9, propY + 0.05, -3.0);
  jebena.rotation.y = -0.4;
  jebena.scale.setScalar(0.72);
  scene.add(jebena);

  // Sini: small handle-less cups.
  const glaze = roomMat({ color: 0xf2eee6, roughness: 0.35, metalness: 0, side: THREE.DoubleSide });
  const band = roomMat({ color: 0x6a3a2a, roughness: 0.6 });
  const cupProf = [[0, 0], [0.18, 0], [0.2, 0.03], [0.26, 0.2], [0.33, 0.48], [0.31, 0.5], [0.24, 0.24],
    [0.15, 0.06], [0, 0.06]].map(([r, y]) => new THREE.Vector2(r, y));
  const cupGeo = new THREE.LatheGeometry(cupProf, 20);
  const bandGeo = new THREE.CylinderGeometry(0.315, 0.3, 0.04, 20, 1, true);
  const cupsGroup = new THREE.Group();
  [[0, 0], [0.75, 0.1], [0.35, 0.62], [-0.4, 0.55], [1.1, 0.75]].forEach(([x, z], i) => {
    const c = new THREE.Mesh(cupGeo, glaze);
    c.position.set(x, 0, z);
    c.castShadow = true;
    const b = new THREE.Mesh(bandGeo, band);
    b.position.set(x, 0.4, z);
    cupsGroup.add(c, b);
    if (i === 4) { c.rotation.z = Math.PI / 2; c.position.y = 0.3; b.visible = false; }
  });
  cupsGroup.scale.setScalar(0.8);
  cupsGroup.position.set(5.6, propY, -2.75);
  scene.add(cupsGroup);

  // Incense: a small clay burner and one thin wisp of smoke.
  const burner = new THREE.Mesh(new THREE.LatheGeometry(
    [[0, 0], [0.16, 0], [0.12, 0.1], [0.1, 0.16], [0.24, 0.24], [0.27, 0.32], [0.22, 0.33], [0, 0.28]]
      .map(([r, y]) => new THREE.Vector2(r, y)), 16), roomMat({ color: 0x7a4632, roughness: 0.95 }));
  burner.position.set(2.6, propY, -2.85);
  scene.add(burner);
  const SMOKE = 64;
  const smokeGeo = new THREE.BufferGeometry();
  const sPos = new Float32Array(SMOKE * 3);
  const sCol = new Float32Array(SMOKE * 4);
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  smokeGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 4));
  const smokeMat = new THREE.PointsMaterial({
    size: 0.34, map: new THREE.CanvasTexture(softDotCanvas()), transparent: true, depthWrite: false,
    vertexColors: true, sizeAttenuation: true,
  });
  const smoke = new THREE.Points(smokeGeo, smokeMat);
  smoke.frustumCulled = false;
  scene.add(smoke);
  const sx0 = burner.position.x, sy0 = propY + 0.36, sz0 = burner.position.z;
  function updateSmoke(t) {
    for (let i = 0; i < SMOKE; i++) {
      const f = ((t * 0.07 + i / SMOKE) % 1);
      const h = f * 5.5;
      const sway = Math.sin(h * 1.4 - t * 0.6) * 0.18 * f + Math.sin(h * 3.1 + t * 0.9) * 0.05 * f;
      sPos[i * 3] = sx0 + sway + f * 0.4;
      sPos[i * 3 + 1] = sy0 + h;
      sPos[i * 3 + 2] = sz0 + Math.cos(h * 1.1 + t * 0.4) * 0.12 * f;
      const a = Math.min(1, f * 6) * (1 - f) * 0.3;
      sCol[i * 4] = 0.92; sCol[i * 4 + 1] = 0.88; sCol[i * 4 + 2] = 0.82; sCol[i * 4 + 3] = a;
    }
    smokeGeo.attributes.position.needsUpdate = true;
    smokeGeo.attributes.color.needsUpdate = true;
  }
  updateSmoke(0);

  // ---- light: warm, low, late afternoon
  const hemi = new THREE.HemisphereLight(0xffe4c4, 0x4a3424, 0.8);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffc48c, 2.7);
  sun.position.set(-8, 8.5, 5.5);
  sun.castShadow = true;
  const sm = opts.low ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  const sc = sun.shadow.camera;
  sc.left = -9; sc.right = 9; sc.top = 6.5; sc.bottom = -6.5; sc.near = 2; sc.far = 30;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.015;
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0xffd8b0, 0.45);
  fill.position.set(7, 5, 8);
  scene.add(fill);

  // ---- glow rings for legal pits and the move preview
  const glowTex = new THREE.CanvasTexture(glowCanvas());
  const ringGeo = new THREE.PlaneGeometry(1, 1);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.MeshBasicMaterial({
      map: glowTex, color: 0xffc070, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(ringGeo, m);
    const c = cups[i];
    mesh.position.set(c.x, 0.012, c.z);
    mesh.scale.set(c.rx * 2.9, 1, c.rz * 2.9);
    mesh.renderOrder = 2;
    mesh.visible = false;
    scene.add(mesh);
    rings.push(mesh);
  }

  return { scene, sun, rings, updateSmoke, softDot: softDotCanvas };
}
