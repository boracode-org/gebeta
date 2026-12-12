// Three.js world: carved wood board, seeds, baskets, Ethiopian courtyard, lighting.
import * as THREE from '../vendor/three.module.min.js';
import { makeWoodTexture, makeGroundTexture, makeBasketTexture, makeTibebTexture } from './textures.js';

export const L = {
  pitSpacingX: 0.66,
  boardHalfX: 1.65,
  nearRowZ: 0.40,
  farRowZ: -0.40,
  boardLength: 4.7,   // X extent
  boardWidth: 2.0,    // Z extent
  boardThickness: 0.22,
  boardY: 0.62,       // board top surface Y
  tableTopY: 0.40,
  storeZ: 1.48,       // player-0 store z (near) ; far store mirrored
  storeHalfX: 1.15,
  pitRadius: 0.225,
  maxSeedsPerPit: 13
};

export function pitPosition(pit, out) {
  // pits 0-5: near row (player 0, left->right); pits 6-11: far row (player 1, right->left)
  let x, z;
  if (pit < 6) {
    x = -L.boardHalfX + pit * L.pitSpacingX; z = L.nearRowZ;
  } else {
    x = L.boardHalfX - (pit - 6) * L.pitSpacingX; z = L.farRowZ;
  }
  if (out) { out.x = x; out.z = z; return out; }
  return { x, z };
}

const PEBBLE_COLORS = [
  [0x9a5b34, 0x7a4526, 0xb98a52],
  [0x8a4a2a, 0x6e3a1e, 0xa86c3e],
  [0xc39a58, 0x9a7440, 0x7a4e28]
];

export function createWorld(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe8c9a2);
  scene.fog = new THREE.Fog(0xe0bd8d, 7.5, 16);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
  camera.lookAt(0, 0.42, 0.05);

  const homePos = new THREE.Vector3();
  const homeLook = new THREE.Vector3(0, 0.42, 0.05);

  function fitDistance() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const aspect = w / h;
    const fovY = camera.fov * Math.PI / 180;
    const halfW = 2.12;      // board + margins
    const halfH = 2.05;      // stores + board (z span)
    const dW = halfW / (Math.tan(fovY / 2) * aspect);
    const dH = halfH / Math.tan(fovY / 2);
    return Math.max(dW, dH, 4.6);
  }

  function computeHome() {
    const dist = fitDistance();
    homePos.set(0, 0.42 + dist * 0.61, 0.05 + dist * 0.79);
    homeLook.set(0, 0.42, 0.05);
    camera.position.copy(homePos);
    camera.lookAt(homeLook);
  }
  computeHome();

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  container.appendChild(renderer.domElement);
  renderer.domElement.id = 'scene-canvas';

  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    computeHome();
  }
  resize();
  const ro = new ResizeObserver(() => resize());
  ro.observe(container);

  // ---------- Lights ----------
  const hemi = new THREE.HemisphereLight(0xfff0d6, 0x54402c, 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd9a0, 2.1);
  sun.position.set(-3.2, 5.2, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 16;
  sun.shadow.camera.left = -5.5;
  sun.shadow.camera.right = 5.5;
  sun.shadow.camera.top = 4.5;
  sun.shadow.camera.bottom = -4.5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  scene.add(sun);

  const bounce = new THREE.DirectionalLight(0xffe2b8, 0.35);
  bounce.position.set(3.5, 2.0, -2.5);
  scene.add(bounce);

  // ---------- Table (rekebot) ----------
  const tableWood = makeWoodTexture(11, 1024, 512);
  tableWood.wrapS = tableWood.wrapT = THREE.RepeatWrapping;
  const tableGroup = new THREE.Group();
  const tableMat = new THREE.MeshStandardMaterial({ map: tableWood, roughness: 0.9, metalness: 0.0 });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.22, 3.4), tableMat);
  slab.position.set(0, L.tableTopY - 0.11, 0);
  slab.receiveShadow = true;
  slab.castShadow = true;
  tableGroup.add(slab);
  const legMat = new THREE.MeshStandardMaterial({ color: 0x4a3320, roughness: 0.95 });
  const legGeo = new THREE.BoxGeometry(0.24, 0.5, 0.24);
  for (const lx of [-2.55, 2.55]) for (const lz of [-1.28, 1.28]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(lx, 0.13, lz);
    leg.castShadow = true;
    tableGroup.add(leg);
  }
  scene.add(tableGroup);

  // ---------- Ground ----------
  const groundTex = makeGroundTexture(23);
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(7, 7);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ map: groundTex, color: 0xcaa06f, roughness: 1.0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.01;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---------- Board (carved wood, bowl pits) ----------
  const boardTex = makeWoodTexture(31, 1024, 512);
  const boardGroup = new THREE.Group();
  const boardMat = new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.88, metalness: 0.0 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(L.boardLength, L.boardThickness, L.boardWidth), boardMat);
  board.position.set(0, L.boardY - L.boardThickness / 2, 0);
  board.castShadow = true;
  board.receiveShadow = true;
  boardGroup.add(board);

  // rim detailing: two thin inlay strips
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x3c2414, roughness: 0.85 });
  const rimGeo = new THREE.BoxGeometry(L.boardLength - 0.14, 0.045, 0.045);
  for (const rz of [L.boardWidth / 2 - 0.08, -L.boardWidth / 2 + 0.08]) {
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.set(0, L.boardY + 0.006, rz);
    rim.receiveShadow = true;
    boardGroup.add(rim);
  }

  // bowl pits: darker recessed cylinders + smooth inner lathe bowl
  const bowlOuter = [];
  const bowlGeoOuter = new THREE.CylinderGeometry(L.pitRadius, L.pitRadius * 0.78, 0.075, 26);
  const bowlInner = new THREE.CylinderGeometry(L.pitRadius * 0.74, L.pitRadius * 0.5, 0.05, 26);
  const pitGroup = new THREE.Group();
  for (let i = 0; i < 12; i++) {
    const pos = pitPosition(i);
    const mat = new THREE.MeshStandardMaterial({ color: 0x2e1c0e, roughness: 0.62 });
    const outer = new THREE.Mesh(bowlGeoOuter, mat);
    outer.position.set(pos.x, L.boardY - 0.008, pos.z);
    outer.receiveShadow = true;
    const matIn = new THREE.MeshStandardMaterial({ color: 0x1d1108, roughness: 0.42 });
    const inner = new THREE.Mesh(bowlInner, matIn);
    inner.position.set(pos.x, L.boardY + 0.018, pos.z);
    inner.receiveShadow = true;
    pitGroup.add(outer, inner);
    bowlOuter.push(outer);
  }
  boardGroup.add(pitGroup);
  scene.add(boardGroup);

  // ---------- Stores (woven baskets) ----------
  const basketTexA = makeBasketTexture(41);
  const basketTexB = makeBasketTexture(43);
  function buildBasket(tex, x, z) {
    const group = new THREE.Group();
    const profile = [];
    profile.push(new THREE.Vector2(0.02, 0));
    profile.push(new THREE.Vector2(0.34, 0.02));
    profile.push(new THREE.Vector2(0.47, 0.10));
    profile.push(new THREE.Vector2(0.52, 0.20));
    profile.push(new THREE.Vector2(0.50, 0.26));
    const geo = new THREE.LatheGeometry(profile, 28);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, side: THREE.DoubleSide });
    const body = new THREE.Mesh(geo, mat);
    body.position.set(x, L.tableTopY - 0.01, z);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
    // rolled rim
    const rimCurve = new THREE.TorusGeometry(0.50, 0.045, 10, 32);
    const rim = new THREE.Mesh(rimCurve, new THREE.MeshStandardMaterial({ color: 0x4a3018, roughness: 0.9 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.set(x, L.tableTopY + 0.24, z);
    rim.castShadow = true;
    group.add(rim);
    // inner dark fill (depth illusion)
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(0.40, 24),
      new THREE.MeshStandardMaterial({ color: 0x20130a, roughness: 1 })
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(x, L.tableTopY + 0.17, z);
    group.add(inner);
    return group;
  }
  const store0 = buildBasket(basketTexA, 0, L.storeZ);
  const store1 = buildBasket(basketTexB, 0, -L.storeZ);
  scene.add(store0, store1);

  // ---------- Tibeb band on the front table edge ----------
  const tibebTex = makeTibebTexture(101, 1024, 96);
  const band = new THREE.Mesh(
    new THREE.BoxGeometry(5.0, 0.16, 0.06),
    new THREE.MeshStandardMaterial({ map: tibebTex, roughness: 0.85, metalness: 0.0 })
  );
  band.position.set(0, L.tableTopY - 0.26, 1.66);
  band.castShadow = true;
  scene.add(band);
  const bandBack = band.clone();
  bandBack.position.z = -1.66;
  scene.add(bandBack);

  // ---------- Props: jebena + cups (back-left), smoke, grass ----------
  // jebena (coffee pot): lathe silhouette, back left on the table
  const jebenaGroup = new THREE.Group();
  const jebenaProfile = [];
  jebenaProfile.push(new THREE.Vector2(0.001, 0));
  jebenaProfile.push(new THREE.Vector2(0.34, 0.04));
  jebenaProfile.push(new THREE.Vector2(0.42, 0.34));
  jebenaProfile.push(new THREE.Vector2(0.30, 0.72));
  jebenaProfile.push(new THREE.Vector2(0.13, 0.84));
  jebenaProfile.push(new THREE.Vector2(0.10, 1.10));
  jebenaProfile.push(new THREE.Vector2(0.17, 1.22));
  jebenaProfile.push(new THREE.Vector2(0.13, 1.34));
  const jebenaGeo = new THREE.LatheGeometry(jebenaProfile, 22);
  const jebenaMat = new THREE.MeshStandardMaterial({ color: 0x4b2b1a, roughness: 0.6, metalness: 0.05 });
  const jebena = new THREE.Mesh(jebenaGeo, jebenaMat);
  jebena.castShadow = true;
  jebena.position.set(-2.55, L.tableTopY, -1.15);
  jebenaGroup.add(jebena);
  // spout
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.10, 0.55, 12), jebenaMat);
  spout.position.set(-2.28, L.tableTopY + 0.66, -1.15);
  spout.rotation.z = -0.9;
  spout.castShadow = true;
  jebenaGroup.add(spout);
  scene.add(jebenaGroup);

  // sini cups (handle-less), small lathe cups beside the pot
  const siniProfile = [];
  siniProfile.push(new THREE.Vector2(0.001, 0));
  siniProfile.push(new THREE.Vector2(0.13, 0.01));
  siniProfile.push(new THREE.Vector2(0.17, 0.13));
  siniProfile.push(new THREE.Vector2(0.15, 0.19));
  const siniGeo = new THREE.LatheGeometry(siniProfile, 18);
  const siniMat = new THREE.MeshStandardMaterial({ color: 0x6e3f22, roughness: 0.75 });
  const siniPositions = [[-1.75, -1.28], [-1.52, -1.05], [-2.0, -0.92]];
  for (const [sx, sz] of siniPositions) {
    const cup = new THREE.Mesh(siniGeo, siniMat);
    cup.position.set(sx, L.tableTopY, sz);
    cup.castShadow = true;
    scene.add(cup);
  }

  // incense smoke wisp (animated)
  const smokeGeo = new THREE.PlaneGeometry(0.34, 1.5);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false
  });
  const smoke = new THREE.Mesh(smokeGeo, smokeMat);
  smoke.position.set(2.45, L.tableTopY + 0.9, -1.2);
  smoke.rotation.y = 0.6;
  scene.add(smoke);
  const smoke2 = new THREE.Mesh(smokeGeo, smokeMat.clone());
  smoke2.position.set(2.62, L.tableTopY + 0.9, -1.0);
  smoke2.rotation.y = -1.1;
  scene.add(smoke2);

  // grass: small bright-green blades strewn near the table edge
  const grassGroup = new THREE.Group();
  const bladeGeo = new THREE.ConeGeometry(0.008, 0.30, 4);
  const grassMats = [
    new THREE.MeshStandardMaterial({ color: 0x5d7a34, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x6e8a3c, roughness: 0.9 })
  ];
  const rng = mulberryLocal(17);
  for (let i = 0; i < 9; i++) {
    const blade = new THREE.Mesh(bladeGeo, grassMats[i % 2]);
    const a = rng() * Math.PI * 2;
    const r = 0.12 + rng() * 0.38;
    blade.position.set(2.45 + Math.cos(a) * r, L.tableTopY + 0.05, -0.75 + Math.sin(a) * r);
    blade.rotation.set((rng() - 0.5) * 0.9, a, (rng() - 0.5) * 0.9);
    grassGroup.add(blade);
  }
  scene.add(grassGroup);

  // ---------- Seeds (instanced pebbles) ----------
  const pebbleGeos = [
    makePebbleGeometry(101, 1.0),
    makePebbleGeometry(202, 0.86),
    makePebbleGeometry(303, 1.06)
  ];
  const pebbleColorSet = PEBBLE_COLORS;
  const seedMeshes = [];
  const seedSlots = []; // 36 entries: {mesh, slotIndex, geomIndex, restX, restY, restZ, scale, rot, colorSet}
  const rngColor = mulberryLocal(777);
  for (let g = 0; g < 3; g++) {
    const mesh = new THREE.InstancedMesh(pebbleGeos[g], new THREE.MeshStandardMaterial({ roughness: 1.0, metalness: 0.0 }), 12);
    mesh.castShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    seedMeshes.push(mesh);
  }
  for (let i = 0; i < 36; i++) {
    const geom = i % 3;
    const set = pebbleColorSet[geom];
    const color = set[Math.floor(rngColor() * set.length)];
    seedSlots.push({
      id: i,
      geom,
      localSlot: Math.floor(i / 3), // 0..11
      scale: 0.55 + rngColor() * 0.35,
      rotY: rngColor() * Math.PI * 2,
      rotX: (rngColor() - 0.5) * 0.5,
      rotZ: (rngColor() - 0.5) * 0.5,
      color
    });
    seedMeshes[geom].setColorAt(Math.floor(i / 3), new THREE.Color(color));
  }
  for (let g = 0; g < 3; g++) {
    if (seedMeshes[g].instanceColor) seedMeshes[g].instanceColor.needsUpdate = true;
    seedMeshes[g].instanceMatrix.needsUpdate = true;
  }

  // ---------- Ghost preview ring + legal-pit glow (meshes) ----------
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.0, depthWrite: false });
  const glowMeshes = [];
  for (let i = 0; i < 12; i++) {
    const pos = pitPosition(i);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(L.pitRadius * 1.06, 26), glowMat.clone());
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(pos.x, L.boardY + 0.015, pos.z);
    scene.add(glow);
    glowMeshes.push(glow);
  }

  const ghostMat = new THREE.MeshBasicMaterial({ color: 0xffe9c0, transparent: true, opacity: 0.35, depthWrite: false });
  const ghostMeshes = [];
  for (let i = 0; i < 24; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), ghostMat.clone());
    m.visible = false;
    scene.add(m);
    ghostMeshes.push(m);
  }

  return {
    scene, camera, renderer, hemi, sun,
    board, boardGroup, pitGroup,
    storeMeshes: { 0: store0, 1: store1 },
    glowMeshes, ghostMeshes,
    smoke, smoke2, grassGroup, jebenaGroup, jebena,
    seedMeshes, seedSlots,
    tibebBand: band,
    resize,
    cameraHome: () => ({ pos: homePos, look: homeLook }),
    homePos,
    homeLook,
    L,
    pitPosition
  };
}

function makePebbleGeometry(seed, scale) {
  // irregular pebble: sphere with jittered vertices
  const r = mulberryLocal(seed);
  const geo = new THREE.SphereGeometry(0.115, 10, 8);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = (r() - 0.5) * 0.16;
    const m = 1 + n + Math.sin(v.x * 9 + v.y * 5 + v.z * 7) * 0.05;
    v.multiplyScalar(m);
    // flatten
    v.y *= 0.62;
    pos.setXYZ(i, v.x * scale, v.y * scale, v.z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

function mulberryLocal(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
