/* Three.js scene: carved board on a low wooden table, seeds, hand, props, camera. */
import * as THREE from './vendor/three.module.min.js';
import { woodTexture, earthTexture, glowTexture } from './textures.js';
import { PIT_R, PIT_D, BOARD_HX, BOARD_HZ, pitXZ, storeXZ, bowlY, surfaceY } from './layout.js';

const TABLE_Y = -0.96, FLOOR_Y = -3.9;
const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createScene(canvas, display, opts) {
  const reduced = !!opts.reduced;
  let renderer = null, software = false;
  try {
    const probe = document.createElement('canvas').getContext('webgl');
    if (probe) {
      const x = probe.getExtension('WEBGL_debug_renderer_info');
      const name = x ? String(probe.getParameter(x.UNMASKED_RENDERER_WEBGL)) : '';
      software = /swiftshader|llvmpipe|software|softpipe/i.test(name);
      const lose = probe.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    }
  } catch (e) { /* probe failed: assume hardware */ }
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !software, powerPreference: 'high-performance' });
  } catch (e) { renderer = null; }
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x24160e);
  scene.fog = new THREE.Fog(0x24160e, 30, 80);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 200);
  const api = { renderer, camera, ok: !!renderer, quality: 0 };

  if (renderer) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  /* ---- lights: warm late-afternoon sun from the low left ---- */
  const sun = new THREE.DirectionalLight(0xffbf80, 3.1);
  sun.position.set(-13, 9.5, 7);
  sun.castShadow = true;
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const sm = small || software ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 8, bottom: -8, near: 4, far: 40 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xffe0b8, 0x6a4a34, 1.15));
  const fill = new THREE.DirectionalLight(0x9bb0d8, 0.35); fill.position.set(10, 6, -8); scene.add(fill);

  /* ---- materials ---- */
  const woodTex = woodTexture(11, [118, 72, 40], 1, 1);
  const boardMat = new THREE.MeshStandardMaterial({ map: woodTex, bumpMap: woodTex, bumpScale: 1.6, roughness: 0.9, metalness: 0, vertexColors: true });
  const sideMat = new THREE.MeshStandardMaterial({ map: woodTex, bumpMap: woodTex, bumpScale: 1.2, roughness: 0.92, color: 0xc9b09a });
  const tableTex = woodTexture(29, [92, 56, 32], 2, 1);
  const tableMat = new THREE.MeshStandardMaterial({ map: tableTex, bumpMap: tableTex, bumpScale: 1.0, roughness: 0.95 });

  /* ---- board: heightfield with carved pits, worn rims, rounded edges ---- */
  {
    const SX = 190, SZ = 72;
    const g = new THREE.PlaneGeometry(BOARD_HX * 2, BOARD_HZ * 2, SX, SZ);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, n = pos.count, col = new Float32Array(n * 3);
    const o = { x: 0, z: 0 }, feats = [];
    for (let p = 0; p < 12; p++) { pitXZ(p, o); feats.push({ x: o.x, z: o.z, z0: o.z, R: PIT_R }); }
    for (let s = 0; s < 2; s++) { storeXZ(s, o); feats.push({ x: o.x, z: o.z, z0: 0, R: 0.74, store: true }); }
    const topY = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      let y = surfaceY(x, z);
      const e = Math.min(BOARD_HX - Math.abs(x), BOARD_HZ - Math.abs(z));
      if (e < 0.32) { const t = 1 - e / 0.32; y -= 0.16 * t * t; }
      pos.setY(i, y); topY[i] = y;
      // vertex tint: bowls darker and smoother, worn pale lip, grubby edge
      let tint = 1, wear = 0;
      for (const f of feats) {
        let d;
        if (f.store) { const zc = Math.max(-1.45, Math.min(1.45, z)); d = Math.hypot(x - f.x, z - zc); }
        else d = Math.hypot(x - f.x, z - f.z);
        if (d < f.R) tint = Math.min(tint, 0.5 + 0.5 * Math.pow(d / f.R, 2.4));
        else if (d < f.R + 0.32) wear = Math.max(wear, 1 - (d - f.R) / 0.32);
      }
      const hn = Math.sin(x * 9.1) * Math.cos(z * 7.7) * 0.04;
      let c = tint * (1 + wear * 0.38) + hn;
      if (e < 0.4) c *= 0.88 + 0.12 * (e / 0.4);
      col[i * 3] = c; col[i * 3 + 1] = c * (1 + wear * 0.04); col[i * 3 + 2] = c * (1 + wear * 0.1);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const top = new THREE.Mesh(g, boardMat);
    top.receiveShadow = true; top.castShadow = true;
    scene.add(top);

    // sides
    const BOT = -0.95, P = [], N = [], U = [];
    const idx = (ix, iz) => iz * (SX + 1) + ix;
    const quad = (ia, ib, nx, nz) => {
      const ax = pos.getX(ia), az = pos.getZ(ia), bx = pos.getX(ib), bz = pos.getZ(ib);
      const ya = topY[ia], yb = topY[ib];
      const v = [[ax, ya, az], [ax, BOT, az], [bx, BOT, bz], [ax, ya, az], [bx, BOT, bz], [bx, yb, bz]];
      for (const q of v) { P.push(q[0], q[1], q[2]); N.push(nx, 0, nz); U.push((q[0] + BOARD_HX) / 16 + q[2] * 0.01, (q[1] - BOT) * 0.5); }
    };
    for (let ix = 0; ix < SX; ix++) {
      quad(idx(ix, SZ), idx(ix + 1, SZ), 0, 1);           // +z side, x ascending
      quad(idx(ix + 1, 0), idx(ix, 0), 0, -1);            // -z side, x descending
    }
    for (let iz = 0; iz < SZ; iz++) {
      quad(idx(SX, iz + 1), idx(SX, iz), 1, 0);           // +x side, z descending
      quad(idx(0, iz), idx(0, iz + 1), -1, 0);            // -x side, z ascending
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    sg.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    const sides = new THREE.Mesh(sg, sideMat); sides.castShadow = true; sides.receiveShadow = true;
    scene.add(sides);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_HX * 2, BOARD_HZ * 2).rotateX(Math.PI / 2), sideMat);
    under.position.y = BOT; scene.add(under);
  }

  /* ---- low wooden table (rekebot-style): slab, legs, stretcher ---- */
  {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(19, 0.5, 9.4), tableMat);
    slab.position.y = TABLE_Y - 0.25; slab.castShadow = true; slab.receiveShadow = true; scene.add(slab);
    const legGeo = new THREE.CylinderGeometry(0.34, 0.26, FLOOR_Y * -1 + TABLE_Y - 0.5 + 0.0, 12);
    const legH = (TABLE_Y - 0.5) - FLOOR_Y;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, legH, 12), tableMat);
      leg.position.set(sx * 8.2, FLOOR_Y + legH / 2, sz * 3.9); leg.castShadow = true; leg.receiveShadow = true; scene.add(leg);
    }
    legGeo.dispose();
    const st = new THREE.Mesh(new THREE.BoxGeometry(16.4, 0.22, 0.3), tableMat);
    st.position.set(0, FLOOR_Y + 1.1, 3.9); scene.add(st);
    const st2 = st.clone(); st2.position.z = -3.9; scene.add(st2);
  }

  /* ---- floor: packed earth ---- */
  {
    const et = earthTexture(5);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 70).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: et, roughness: 1, color: 0xd9c3a6 }));
    floor.position.y = FLOOR_Y; floor.receiveShadow = true; scene.add(floor);
  }

  /* ---- prop 1: fresh grass strewn on the floor ---- */
  {
    const blade = new THREE.ConeGeometry(0.05, 1.1, 3); blade.translate(0, 0.55, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const COUNT = 420, grass = new THREE.InstancedMesh(blade, mat, COUNT), r = rng(77);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const tones = [0x8a9650, 0x9ba35a, 0x707f3e, 0xaaa465, 0x5f7236];
    for (let i = 0; i < COUNT; i++) {
      const cx = (r() - 0.5) * 34, cz = (r() - 0.5) * 22;
      for (let k = 0; k < 1; k++) {
        e.set(Math.PI / 2 - 0.15 - r() * 0.5, r() * 6.28, 0, 'YXZ');
        q.setFromEuler(e); p.set(cx, FLOOR_Y + 0.02, cz); const L = 0.5 + r() * 0.7; s.set(1, L, 1);
        m.compose(p, q, s); grass.setMatrixAt(i, m); grass.setColorAt(i, c.setHex(tones[Math.floor(r() * tones.length)]));
      }
    }
    grass.receiveShadow = true; scene.add(grass);
  }

  /* ---- prop 2: clay jebena on the table's far-left corner ---- */
  {
    const pts = [[0.001, 0], [0.5, 0], [0.62, 0.15], [0.86, 0.55], [0.9, 0.9], [0.72, 1.3], [0.4, 1.58], [0.3, 1.9], [0.34, 2.15], [0.42, 2.3], [0.3, 2.34], [0.001, 2.32]].map(a => new THREE.Vector2(a[0], a[1]));
    const clay = new THREE.MeshStandardMaterial({ color: 0x3a261d, roughness: 0.78 });
    const jebena = new THREE.Group();
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), clay); body.castShadow = true; body.receiveShadow = true; jebena.add(body);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.045, 8, 28), new THREE.MeshStandardMaterial({ color: 0x8a5a38, roughness: 0.8 }));
    band.rotation.x = Math.PI / 2; band.position.y = 1.05; jebena.add(band);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 1.5, 10), clay);
    spout.position.set(0.95, 1.5, 0); spout.rotation.z = -0.62; spout.castShadow = true; jebena.add(spout);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.075, 8, 20, Math.PI * 1.1), clay);
    handle.position.set(-0.52, 1.35, 0); handle.rotation.z = Math.PI * 0.5 + 0.3; handle.castShadow = true; jebena.add(handle);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), clay); knob.position.y = 2.42; jebena.add(knob);
    jebena.scale.setScalar(0.62); jebena.position.set(-6.6, TABLE_Y, -3.55); jebena.rotation.y = 0.5;
    scene.add(jebena);
  }

  /* ---- prop 3: small handle-less sini cups ---- */
  {
    const prof = [[0.001, 0], [0.16, 0], [0.2, 0.04], [0.27, 0.3], [0.29, 0.34], [0.26, 0.34], [0.2, 0.08], [0.001, 0.07]].map(a => new THREE.Vector2(a[0], a[1]));
    const cupMat = new THREE.MeshStandardMaterial({ color: 0xe9dcc4, roughness: 0.6, side: THREE.DoubleSide });
    const cupGeo = new THREE.LatheGeometry(prof, 20);
    [[6.2, -3.7], [6.95, -3.35], [6.5, -3.0]].forEach(([x, z], i) => {
      const cup = new THREE.Mesh(cupGeo, cupMat); cup.position.set(x, TABLE_Y, z); cup.scale.setScalar(1.25 - i * 0.04);
      cup.castShadow = true; cup.receiveShadow = true; scene.add(cup);
    });
  }

  /* ---- seeds: three instanced pebble shapes, every instance scaled, turned and tinted differently ---- */
  const seedMeshes = [], seedBase = [], seedScale = [], seedAxis = [];
  {
    const tones = [0xb48b5a, 0x8a6544, 0x77705f, 0xa65f3d, 0xd2c09a, 0x5a4a3c, 0x9a8668, 0xc4a070];
    const r = rng(404), col = new THREE.Color();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    for (let v = 0; v < 3; v++) {
      const g = new THREE.IcosahedronGeometry(0.15, 2), p = g.attributes.position, nrm = g.attributes.normal;
      const ax = 1.15 + v * 0.08, ay = 0.72 + v * 0.06, az = 0.95 + (v % 2) * 0.12, ph = [r() * 6, r() * 6, r() * 6];
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const k = 1 + 0.13 * (Math.sin(x * 38 + ph[0]) + Math.sin(y * 31 + ph[1]) + Math.sin(z * 42 + ph[2])) / 3 + 0.05 * Math.sin((x + y) * 90);
        p.setXYZ(i, x * ax * k, y * ay * k, z * az * k);
        const nx = x / (ax * ax), ny = y / (ay * ay), nz = z / (az * az), l = Math.hypot(nx, ny, nz) || 1;
        nrm.setXYZ(i, nx / l, ny / l, nz / l);
      }
      const im = new THREE.InstancedMesh(g, mat, 12);
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      for (let i = 0; i < 12; i++) {
        const id = i * 3 + v;
        im.setColorAt(i, col.setHex(tones[Math.floor(r() * tones.length)]).multiplyScalar(0.75 + r() * 0.4));
        seedBase[id] = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6.28, r() * 6.28, r() * 6.28));
        const sc = 0.85 + r() * 0.4;
        seedScale[id] = new THREE.Vector3(sc * (0.9 + r() * 0.25), sc * (0.85 + r() * 0.3), sc * (0.9 + r() * 0.25));
        seedAxis[id] = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      }
      scene.add(im); seedMeshes.push(im);
    }
    // seeds rest flat-ish: keep random yaw but small tilt
    for (let id = 0; id < 36; id++) {
      const e = new THREE.Euler((Math.random() - 0.5) * 0.9, Math.random() * 6.28, (Math.random() - 0.5) * 0.9);
      seedBase[id].setFromEuler(e);
    }
  }
  const mtx = new THREE.Matrix4(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), vp = new THREE.Vector3();

  /* ---- hand ---- */
  const handGroup = new THREE.Group();
  {
    const skin = new THREE.MeshStandardMaterial({ color: 0x8c5a3a, roughness: 0.7 });
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10), skin); palm.scale.set(1, 0.32, 1.1); palm.castShadow = true; handGroup.add(palm);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.26, 4, 8), skin);
      f.position.set(-0.2 + i * 0.134, -0.08, -0.4); f.rotation.x = 1.0; f.castShadow = true; handGroup.add(f);
    }
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.22, 4, 8), skin);
    th.position.set(0.36, -0.06, -0.08); th.rotation.set(0.9, 0, -1.0); handGroup.add(th);
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.9, 10), skin);
    wrist.position.set(0, 0.12, 0.62); wrist.rotation.x = 1.25; handGroup.add(wrist);
    handGroup.visible = false; scene.add(handGroup);
  }

  /* ---- legal-move glow rings and capture ring ---- */
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const capMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const rings = [];
  {
    const rg = new THREE.RingGeometry(PIT_R - 0.04, PIT_R + 0.12, 44); rg.rotateX(-Math.PI / 2);
    const o = { x: 0, z: 0 };
    for (let p = 0; p < 12; p++) {
      const m = new THREE.Mesh(rg, glowMat); pitXZ(p, o); m.position.set(o.x, 0.03, o.z); m.visible = false; scene.add(m); rings.push(m);
    }
  }
  const capRing = new THREE.Mesh(new THREE.RingGeometry(PIT_R - 0.1, PIT_R + 0.3, 44).rotateX(-Math.PI / 2), capMat);
  capRing.visible = false; scene.add(capRing);
  let capUntil = 0;

  /* ---- particles (dust puffs / sparkle) ---- */
  const PN = 72, ppos = new Float32Array(PN * 3), pcol = new Float32Array(PN * 3), pvel = new Float32Array(PN * 3), plife = new Float32Array(PN), pbase = new Float32Array(PN * 3);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(ppos, 3));
  pg.setAttribute('color', new THREE.BufferAttribute(pcol, 3));
  const points = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.42, map: glowTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
  points.frustumCulled = false; scene.add(points);
  let pcursor = 0;
  api.burst = (x, y, z, n, kind) => {
    for (let i = 0; i < n; i++) {
      const j = pcursor; pcursor = (pcursor + 1) % PN;
      const a = Math.random() * 6.283, sp = 0.6 + Math.random() * 1.4;
      ppos[j * 3] = x + Math.cos(a) * 0.2; ppos[j * 3 + 1] = y; ppos[j * 3 + 2] = z + Math.sin(a) * 0.2;
      pvel[j * 3] = Math.cos(a) * sp; pvel[j * 3 + 1] = 0.6 + Math.random() * (kind === 'glow' ? 1.8 : 0.9); pvel[j * 3 + 2] = Math.sin(a) * sp;
      if (kind === 'glow') { pbase[j * 3] = 1; pbase[j * 3 + 1] = 0.78; pbase[j * 3 + 2] = 0.4; } else { pbase[j * 3] = 0.62; pbase[j * 3 + 1] = 0.48; pbase[j * 3 + 2] = 0.34; }
      plife[j] = 1;
    }
  };
  api.captureRing = (pit, now, ms) => { pitXZ(pit, vp); capRing.position.set(vp.x, 0.04, vp.z); capRing.visible = true; capUntil = now + ms; };

  /* ---- camera ---- */
  const cam = {
    w: 1, h: 1, top: 60, bottom: 160, portrait: false, d: 14, el: 0.95, az: 0, tz: 0, tzGoal: 0,
    introT0: -1, introDur: 3600, shake: 0, shakeUntil: 0, dirty: true, sig: 0
  };
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const T = new THREE.Vector3(), UP_L = new THREE.Vector3(0, 1, 0), UP_P = new THREE.Vector3(1, 0, 0);
  api.cam = cam;
  api.resize = (w, h, top, bottom) => {
    cam.w = w; cam.h = h; cam.top = top; cam.bottom = bottom; cam.portrait = h > w * 1.02;
    camera.aspect = w / h;
    const avail = Math.max(120, h - top - bottom), shift = (top - bottom) / 2;
    camera.setViewOffset(w, h, 0, -shift, w, h);
    if (cam.portrait) { cam.el = THREE.MathUtils.degToRad(68); cam.d = Math.max(8.5 * (h / avail) / tanH, 3.3 / (tanH * camera.aspect)); }
    else { cam.el = THREE.MathUtils.degToRad(55); cam.d = Math.max(8.6 / (tanH * camera.aspect), 3.15 * (h / avail) / tanH); }
    cam.d *= 1.03;
    camera.up.copy(cam.portrait ? UP_P : UP_L);
    camera.updateProjectionMatrix();
    if (renderer) { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * pixelScale); renderer.setSize(w, h, false); }
    cam.dirty = true;
  };
  let pixelScale = software ? 0.8 : 1;
  api.skipIntro = () => { if (cam.introT0 < 0) return; cam.introT0 = -1; updateCamera(performance.now(), 16); };
  api.refreshCamera = () => updateCamera(performance.now(), 0);
  api.startIntro = now => { if (!reduced) cam.introT0 = now; };
  api.push = row => { cam.tzGoal = reduced ? 0 : (row === 0 ? 0.3 : -0.3); };
  api.shake = a => { if (reduced) return; cam.shake = a; cam.shakeUntil = performance.now() + 380; };
  api.setGlow = mask => { for (let i = 0; i < 12; i++) rings[i].visible = !!mask[i]; };

  let lastCamSig = 0;
  function updateCamera(now, dt) {
    let k = 1, el = cam.el, d = cam.d, az = 0;
    if (cam.introT0 >= 0) {
      const t = Math.min(1, (now - cam.introT0) / cam.introDur);
      k = 1 - smooth(0, 1, t);
      if (t >= 1) cam.introT0 = -1;
      el = cam.el + 0.28 * k; d = cam.d * (1 + 0.22 * k); az = 0.38 * k * (cam.portrait ? 0.4 : 1);
    }
    const f = 1 - Math.exp(-dt * 0.0035);
    cam.tz += (cam.tzGoal - cam.tz) * f;
    let sx = 0, sy = 0;
    if (now < cam.shakeUntil) { const m = cam.shake * (cam.shakeUntil - now) / 380; sx = (Math.random() - 0.5) * m; sy = (Math.random() - 0.5) * m; }
    T.set(0, -0.3, cam.tz);
    camera.position.set(T.x + Math.sin(az) * d * Math.cos(el) + sx, T.y + Math.sin(el) * d + sy, T.z + Math.cos(az) * d * Math.cos(el));
    camera.lookAt(T);
    camera.updateMatrixWorld();
  }

  /* screen position (CSS px, viewport coords) of a world point */
  const pv = new THREE.Vector3();
  api.project = (x, y, z, out) => {
    pv.set(x, y, z).project(camera);
    const r = canvas.getBoundingClientRect();
    out.x = r.left + (pv.x * 0.5 + 0.5) * r.width;
    out.y = r.top + (1 - (pv.y * 0.5 + 0.5)) * r.height;
    return out;
  };
  api.camSig = () => camera.position.x * 7 + camera.position.y * 13 + camera.position.z * 17 + cam.top * 0.001;

  /* ---- per-frame ---- */
  let ema = 16, lowCount = 0, highCount = 0, lastT = 0;
  const hd = display.hand;
  api.frame = now => {
    const dt = lastT ? Math.min(now - lastT, 100) : 16; lastT = now;
    updateCamera(now, dt);
    // seeds
    for (let id = 0; id < 36; id++) {
      const mi = id % 3, ii = (id / 3) | 0, mode = display.mode[id];
      vp.set(display.X[id], display.Y[id], display.Z[id]);
      qa.copy(seedBase[id]);
      if (mode === 1 && display.spin[id]) { qb.setFromAxisAngle(seedAxis[id], display.spin[id]); qa.multiply(qb); }
      mtx.compose(vp, qa, seedScale[id]);
      seedMeshes[mi].setMatrixAt(ii, mtx);
    }
    for (let i = 0; i < 3; i++) seedMeshes[i].instanceMatrix.needsUpdate = true;
    // hand
    handGroup.visible = hd.vis;
    if (hd.vis) { handGroup.position.set(hd.x, hd.y + 0.28, hd.z + 0.1); handGroup.rotation.y = hd.player === 1 ? Math.PI : 0; }
    // glow pulse
    glowMat.opacity = 0.3 + 0.22 * Math.sin(now * 0.004);
    if (capRing.visible) {
      const left = capUntil - now;
      if (left <= 0) capRing.visible = false; else capMat.opacity = Math.min(0.8, left / 300);
    }
    // particles
    let any = false;
    for (let j = 0; j < PN; j++) {
      if (plife[j] <= 0) continue;
      any = true;
      plife[j] -= dt * 0.0016;
      const l = Math.max(plife[j], 0);
      ppos[j * 3] += pvel[j * 3] * dt * 0.001; ppos[j * 3 + 1] += pvel[j * 3 + 1] * dt * 0.001; ppos[j * 3 + 2] += pvel[j * 3 + 2] * dt * 0.001;
      pvel[j * 3 + 1] -= dt * 0.0006;
      pcol[j * 3] = pbase[j * 3] * l * 0.6; pcol[j * 3 + 1] = pbase[j * 3 + 1] * l * 0.6; pcol[j * 3 + 2] = pbase[j * 3 + 2] * l * 0.6;
    }
    if (any || points.userData.lastAny) { pg.attributes.position.needsUpdate = true; pg.attributes.color.needsUpdate = true; }
    points.userData.lastAny = any;

    if (renderer) {
      const t0 = performance.now();
      renderer.render(scene, camera);
      // adaptive quality: keep software renderers above ~30 fps
      ema = ema * 0.94 + dt * 0.06;
      if (ema > 36) { lowCount++; highCount = 0; } else if (ema < 20) { highCount++; lowCount = 0; } else { lowCount = highCount = 0; }
      if (lowCount > 40 && api.quality < 3) {
        api.quality++; lowCount = 0; ema = 20;
        if (api.quality === 1) { pixelScale = 0.75; }
        else if (api.quality === 2) { sun.castShadow = false; renderer.shadowMap.enabled = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }
        else { pixelScale = 0.5; }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * pixelScale);
        renderer.setSize(cam.w, cam.h, false);
      }
      void t0;
    }
  };
  api.sun = sun; api.scene = scene;
  return api;
}
