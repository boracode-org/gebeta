/*
 * Gebeta (ገበጣ) — the Ethiopian sowing game.
 * Scene, animation, sound, commentary and the window.__game test API.
 */

import * as THREE from '../vendor/three.module.min.js';
import { newState, applyMove, legalMoves, searchBest, makeRng } from './engine.js';
import {
  woodTexture, groundTexture, plasterTexture, tibebTexture,
  basketTexture, clayTexture, particleTexture, bowlTexture,
} from './textures.js';
import { Sfx } from './audio.js';
import { fetchManifest, loadImage, swapTextureImage, assetPath } from './assets.js';
import { LESSONS, LESSON_COUNT } from './lessons.js';
import { makeCode, parseCode, shareText, copyToClipboard, drawCard, downloadCanvas } from './share.js';

/* ------------------------------------------------------------------ */
/* constants                                                           */
/* ------------------------------------------------------------------ */

const DX = 1.16;            // pit spacing along a row
const DZ = 1.64;            // row spacing
const PIT_R = 0.46;         // pit rim radius
const PIT_DEPTH = 0.27;     // bowl depth
const SEED_N = 36;
const SEED_R = 0.095;
const BOARD_W = 7.9, BOARD_D = 3.9, BOARD_T = 0.55;
const TABLE_Y = -BOARD_T;   // table top surface
const GROUND_Y = -1.15;

const SEED_TONES = [0x8a6f4d, 0x6e5638, 0x9c8a6a, 0x5c4a33, 0x7d6b52, 0xa89878, 0x8b8578, 0x94795a];

const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', blurb: 'Learning the pits, one seed at a time.' },
  { id: 'neighbour', name: 'Neighbour', blurb: 'Plays the board next door — fair and steady.' },
  { id: 'elder', name: 'Village Elder', blurb: 'Counts every seed and remembers every game.' },
];

const COMMENT = {
  move: [
    'You lift {n} seeds from pit {p} and sow them around the board.',
    'Pit {p} empties — {n} seeds travel the anticlockwise path.',
    'A steady hand: pit {p}, {n} seeds on the move.',
    'You sow {n} seeds from pit {p}. The board holds its breath.',
  ],
  moveCpu: [
    'The computer studies the board and picks pit {p} with {n} seeds.',
    'Your opponent lifts {n} seeds from pit {p}.',
    'The computer tries pit {p} — {n} seeds on the move.',
    'Pit {p} falls to the computer, sowing {n} seeds.',
  ],
  relay: [
    'Relay! Pit {r} joins in with {n} more seeds.',
    'The sowing hops to pit {r} — {n} seeds carry the turn on.',
    'Pit {r} was busy, so it relays {n} seeds onward.',
    'A relay from pit {r}: {n} seeds keep the turn alive.',
  ],
  capture: [
    'Capture! {n} seeds go into your store from pit {c}.',
    'You scoop up {n} seeds from pit {c} — clean capture.',
    'Nice one: pit {c} gives up {n} captured seeds.',
    'The computer captures {n} seeds from pit {c}.',
    'Pit {c} falls to the computer, which banks {n} seeds.',
    'The computer scoops {n} seeds from pit {c} into its store.',
  ],
  gameover: [
    'Game over — you {s0}, computer {s1}. {res}',
    'The board is swept. Final score: you {s0}, computer {s1}. {res}',
    'Every seed is counted: you {s0}, computer {s1}. {res}',
  ],
};

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function pitCol(p) { return p < 6 ? p : 11 - p; }
function pitX(p) { return (pitCol(p) - 2.5) * DX; }
function pitZ(p) { return p < 6 ? DZ / 2 : -DZ / 2; }

const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ */
/* game state                                                          */
/* ------------------------------------------------------------------ */

const G = {
  state: newState(),          // the live object — mutated, never replaced
  vsComputer: true,
  difficulty: 'neighbour',
  attract: false,
  epoch: 0,                   // bumped on every state change (play/reset)
  turn: 0,                    // moves played since this game began — see aiRng
  seed: 1,
  rng: makeRng(1),            // commentary + weaker-level randomness
  aiRng: makeRng(1),
  started: false,             // any user interaction / __game call happened
  muted: false,
  voice: false,
  queue: [],                  // pending move timelines
  active: null,               // running timeline
  overCardAt: 0,
  lastHumanTap: 0,
  stats: { captures: 0, relays: 0 },   // this game's human captures and relays
  lastInfo: null,                      // the end card's share info, for Copy/PNG
};

/* the tutorial (R-TUT-1, R-TUT-2). Not in G: it is UI state, not game state. */
const TUT = {
  active: false,
  index: 0,
  phase: 'off',          // 'off' | 'prompt' | 'solved'
  nextShown: false,      // Next is visible only once the board has settled
  lastEv: null,          // the event the player's solving tap produced
};

const sfx = new Sfx();
G.muted = sfx.muted;

/* ------------------------------------------------------------------ */
/* renderer / scene                                                    */
/* ------------------------------------------------------------------ */

const canvas = $('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  renderer = null;
}
if (!renderer) {
  // graceful degradation: no WebGL (e.g. blocked) — the game still runs headless
  document.body.classList.add('no-gl');
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a1c10);
scene.fog = new THREE.Fog(0x2a1c10, 16, 34);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 60);

const boardGroup = new THREE.Group();   // rotated in portrait
scene.add(boardGroup);

/* lights: warm late-afternoon sun + soft sky fill */
const sun = new THREE.DirectionalLight(0xffd9a6, 3.0);
sun.position.set(-5.5, 7.5, 4.5);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -9; sun.shadow.camera.right = 9;
sun.shadow.camera.top = 7; sun.shadow.camera.bottom = -7;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 30;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
sun.shadow.radius = 5;
scene.add(sun);
scene.add(sun.target);

const hemi = new THREE.HemisphereLight(0xffe6c4, 0x7a5636, 0.85);
scene.add(hemi);
const fill = new THREE.DirectionalLight(0xbfd0e8, 0.35);
fill.position.set(6, 4, -5);
scene.add(fill);

/* ------------------------------------------------------------------ */
/* procedural world                                                    */
/* ------------------------------------------------------------------ */

const woodTex = woodTexture(11, '#7a5230', '#4e3018', '#9a6c42');
woodTex.repeat.set(0.5, 0.5);
const bowlTex = bowlTexture(23);
const groundTex = groundTexture(31);
const plasterTex = plasterTexture(47);
const tibebTex = tibebTexture(59);
const basketTex = basketTexture(71);
const clayDark = clayTexture(83, '#6a4426', 'rgba(40,20,8,0.5)');
const clayLight = clayTexture(97, '#e8ddc8', 'rgba(150,110,60,0.35)');
const dustTex = particleTexture(false);
const smokeTex = particleTexture(true);

/*
 * Optional enhancement targets: request name (assets/requests/<name>.json) →
 * the procedural texture it replaces when the harness fills assets/out/ and
 * lists it in assets/out/manifest.json. Shipped manifest is empty, so by
 * default this is a single always-200 fetch and the code-made world stands.
 */
const TEXTURE_SWAPS = {
  'courtyard-ground': groundTex,
  'plaster-wall': plasterTex,
  'tibeb-border': tibebTex,
  'rekebot-wood': woodTex,
  'basket-weave': basketTex,
  'jebena-clay': clayDark,
};

function enhanceTextures() {
  fetchManifest().then((list) => {
    for (const a of list) {
      if (a.kind !== 'image' && a.kind !== 'texture') continue;
      const tex = TEXTURE_SWAPS[a.name];
      if (!tex) continue;
      loadImage(assetPath(a)).then((img) => {
        if (img) swapTextureImage(tex, img);
      });
    }
  }).catch(() => { /* stay procedural */ });
}

/* ground */
{
  const g = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 46),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, metalness: 0 })
  );
  g.rotation.x = -Math.PI / 2;
  g.position.y = GROUND_Y;
  g.receiveShadow = true;
  scene.add(g);
}

/* back wall (courtyard). Kept close enough that its sunlit plaster enters
   the top of the frame; the old side wall was never visible but its top
   edge cast a hard shadow seam across the ground, so it is gone. */
{
  const wallMat = new THREE.MeshStandardMaterial({ map: plasterTex, roughness: 0.95, metalness: 0 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(46, 9), wallMat);
  back.position.set(0, GROUND_Y + 4.5, -6.5);
  back.receiveShadow = true;
  scene.add(back);
}

/* rekebot: low wooden table */
{
  const tableMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x8a6a4a, roughness: 0.85, metalness: 0 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.16, 5.6), tableMat);
  top.position.y = TABLE_Y - 0.08;
  top.castShadow = true;
  top.receiveShadow = true;
  boardGroup.add(top);
  const legGeo = new THREE.BoxGeometry(0.24, 0.42, 0.24);
  for (const [lx, lz] of [[-4.4, -2.3], [4.4, -2.3], [-4.4, 2.3], [4.4, 2.3]]) {
    const leg = new THREE.Mesh(legGeo, tableMat);
    leg.position.set(lx, TABLE_Y - 0.16 - 0.21, lz);
    leg.castShadow = true;
    boardGroup.add(leg);
  }
  // stretcher rails
  const railGeo = new THREE.BoxGeometry(8.8, 0.1, 0.1);
  for (const lz of [-2.3, 2.3]) {
    const rail = new THREE.Mesh(railGeo, tableMat);
    rail.position.set(0, TABLE_Y - 0.42, lz);
    boardGroup.add(rail);
  }
}

/* the carved board: extruded rounded slab with 12 real holes */
{
  const shape = new THREE.Shape();
  const hw = BOARD_W / 2, hd = BOARD_D / 2, r = 0.42;
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  for (let p = 0; p < 12; p++) {
    const hole = new THREE.Path();
    // shape y maps to world -z after rotateX(-90°), so negate pitZ
    hole.absarc(pitX(p), -pitZ(p), PIT_R, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: BOARD_T, bevelEnabled: false, curveSegments: 20 });
  const mat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.8, metalness: 0 });
  const board = new THREE.Mesh(geo, mat);
  board.rotation.x = -Math.PI / 2;
  board.position.y = 0;             // extrude goes up: top face at y=BOARD_T? no—
  board.castShadow = true;
  board.receiveShadow = true;
  boardGroup.add(board);
  // The extrusion runs +z in shape space -> +y after rotation, from y=0 to y=BOARD_T.
  // We want the top face at y=0, so shift down by BOARD_T.
  board.position.y = -BOARD_T;

  /* pit bowls: darker, smoother inside */
  const bowlMat = new THREE.MeshStandardMaterial({
    map: bowlTex, roughness: 0.55, metalness: 0, side: THREE.DoubleSide,
  });
  const wallGeo = new THREE.CylinderGeometry(PIT_R * 0.99, PIT_R * 0.8, PIT_DEPTH, 26, 1, true);
  const bottomGeo = new THREE.CircleGeometry(PIT_R * 0.8, 26);
  const rimGeo = new THREE.RingGeometry(PIT_R * 0.99, PIT_R * 1.22, 26);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x3a2413, roughness: 0.9, metalness: 0, transparent: true, opacity: 0.55,
  });
  for (let p = 0; p < 12; p++) {
    const x = pitX(p), z = pitZ(p);
    const wall = new THREE.Mesh(wallGeo, bowlMat);
    wall.position.set(x, -PIT_DEPTH / 2 + 0.002, z);
    wall.receiveShadow = true;
    boardGroup.add(wall);
    const bottom = new THREE.Mesh(bottomGeo, bowlMat);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.set(x, -PIT_DEPTH + 0.004, z);
    bottom.receiveShadow = true;
    boardGroup.add(bottom);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(x, 0.004, z);
    boardGroup.add(rim);
  }
}

/* one thin tibeb band inlaid along the board rim */
{
  const mat = new THREE.MeshStandardMaterial({ map: tibebTex, roughness: 0.9, metalness: 0 });
  const inset = 0.2, bandW = 0.17;
  const longLen = BOARD_W - 2 * inset;
  const shortLen = BOARD_D - 2 * inset - 2 * bandW;
  const mk = (len, reps) => {
    const t = tibebTex.clone();
    t.needsUpdate = true;
    t.repeat.set(reps, 1);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(len, bandW),
      new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, metalness: 0 })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.006;
    return m;
  };
  const zOff = BOARD_D / 2 - inset - bandW / 2;
  const xOff = BOARD_W / 2 - inset - bandW / 2;
  const s1 = mk(longLen, 2); s1.position.z = zOff; boardGroup.add(s1);
  const s2 = mk(longLen, 2); s2.position.z = -zOff; boardGroup.add(s2);
  const s3 = mk(shortLen, 1); s3.rotation.z = Math.PI / 2; s3.position.x = xOff; boardGroup.add(s3);
  const s4 = mk(shortLen, 1); s4.rotation.z = Math.PI / 2; s4.position.x = -xOff; boardGroup.add(s4);
}

/* store baskets (mesob-style woven bowls) */
const basketSlots = [[], []];
const basketPos = [new THREE.Vector3(4.85, TABLE_Y, DZ / 2), new THREE.Vector3(4.85, TABLE_Y, -DZ / 2)];
{
  const profile = [];
  // rounded basket profile: base -> belly -> rim
  profile.push(new THREE.Vector2(0.001, 0));
  profile.push(new THREE.Vector2(0.3, 0.0));
  profile.push(new THREE.Vector2(0.42, 0.06));
  profile.push(new THREE.Vector2(0.5, 0.2));
  profile.push(new THREE.Vector2(0.52, 0.36));
  profile.push(new THREE.Vector2(0.5, 0.46));
  profile.push(new THREE.Vector2(0.53, 0.5));
  const lathe = new THREE.LatheGeometry(profile, 26);
  const mat = new THREE.MeshStandardMaterial({ map: basketTex, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const rimGeo = new THREE.TorusGeometry(0.515, 0.028, 8, 26);
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x6e4522, roughness: 0.85, metalness: 0 });
  for (let s = 0; s < 2; s++) {
    const b = new THREE.Mesh(lathe, mat);
    b.position.copy(basketPos[s]);
    b.castShadow = true;
    b.receiveShadow = true;
    boardGroup.add(b);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(basketPos[s].x, TABLE_Y + 0.5, basketPos[s].z);
    boardGroup.add(rim);

    // deterministic pile slots inside the basket
    const rng = makeRng(500 + s);
    const levels = [
      { y: 0.1, r: 0.3, n: 10 },
      { y: 0.19, r: 0.26, n: 9 },
      { y: 0.28, r: 0.2, n: 8 },
      { y: 0.36, r: 0.13, n: 5 },
      { y: 0.43, r: 0.06, n: 4 },
    ];
    let idx = 0;
    for (const lv of levels) {
      for (let k = 0; k < lv.n && idx < SEED_N; k++, idx++) {
        const a = (k / lv.n) * Math.PI * 2 + rng() * 0.5;
        const rr = lv.r * (0.55 + rng() * 0.45);
        basketSlots[s].push(new THREE.Vector3(
          Math.cos(a) * rr,
          TABLE_Y + lv.y + (rng() - 0.5) * 0.02,
          Math.sin(a) * rr
        ));
      }
    }
  }
}

/* props: jebena + two sini cups + incense (three understated props) */
{
  const clayMat = new THREE.MeshStandardMaterial({ map: clayDark, roughness: 0.75, metalness: 0 });
  // jebena: gourd body + neck + spout + handle
  const jeb = new THREE.Group();
  const bodyProfile = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const r = 0.34 * Math.sin(Math.PI * (0.12 + t * 0.76)) + 0.05;
    bodyProfile.push(new THREE.Vector2(r, t * 0.62));
  }
  const body = new THREE.Mesh(new THREE.LatheGeometry(bodyProfile, 20), clayMat);
  jeb.add(body);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, 0.34, 12), clayMat);
  neck.position.y = 0.76;
  jeb.add(neck);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.035, 0.16, 8), clayMat);
  spout.position.set(0.12, 0.6, 0);
  spout.rotation.z = -0.9;
  jeb.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 6, 14, Math.PI * 1.2), clayMat);
  handle.position.set(-0.3, 0.52, 0);
  handle.rotation.z = 0.5;
  jeb.add(handle);
  jeb.position.set(-4.1, TABLE_Y, -1.7);
  jeb.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  boardGroup.add(jeb);

  // sini cups: small handle-less clay cups
  const cupMat = new THREE.MeshStandardMaterial({ map: clayLight, roughness: 0.7, metalness: 0 });
  const cupProfile = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.09, 0.0),
    new THREE.Vector2(0.115, 0.03),
    new THREE.Vector2(0.13, 0.12),
    new THREE.Vector2(0.125, 0.15),
  ];
  const cupGeo = new THREE.LatheGeometry(cupProfile, 16);
  for (const [cx, cz] of [[-3.55, -1.15], [-3.85, -0.7]]) {
    const cup = new THREE.Mesh(cupGeo, cupMat);
    cup.position.set(cx, TABLE_Y, cz);
    cup.castShadow = true;
    cup.receiveShadow = true;
    boardGroup.add(cup);
  }
}

/* incense smoke: a slow wisp of soft particles at the table edge */
const smoke = { points: null, data: [] };
{
  const N = 26;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    map: smokeTex, size: 0.5, transparent: true, opacity: 0.16,
    depthWrite: false, blending: THREE.NormalBlending, color: 0xd8cfc0,
  });
  smoke.points = new THREE.Points(geo, mat);
  smoke.points.position.set(-4.55, TABLE_Y + 0.12, 1.9);
  scene.add(smoke.points);
  const rng = makeRng(77);
  for (let i = 0; i < N; i++) {
    smoke.data.push({ t: rng() * 6, speed: 0.24 + rng() * 0.2, sway: rng() * Math.PI * 2 });
  }
}

/* seeds: 3 instanced meshes x 12 instances, every seed slightly different */
const seedMeshes = [];
const seedState = [];   // per-seed render state (numbers only; no per-frame allocs)
{
  const rng = makeRng(101);
  for (let v = 0; v < 3; v++) {
    const geo = new THREE.IcosahedronGeometry(SEED_R, 1);
    const pos = geo.attributes.position;
    const ph = rng() * 10;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      // smooth displacement so shared vertices stay welded
      const n = 1 + 0.16 * Math.sin(x * 41 + ph) * Math.cos(y * 37 + ph * 2)
                  + 0.12 * Math.sin(z * 53 + ph * 3) * Math.sin(x * 29 + y * 31);
      pos.setXYZ(i, x * n, y * n * (0.82 + 0.3 * Math.sin(ph)), z * n);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, flatShading: true });
    const mesh = new THREE.InstancedMesh(geo, mat, 12);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    boardGroup.add(mesh);
    seedMeshes.push(mesh);
  }
  const color = new THREE.Color();
  for (let i = 0; i < SEED_N; i++) {
    color.setHex(SEED_TONES[Math.floor(rng() * SEED_TONES.length)]);
    color.multiplyScalar(0.85 + rng() * 0.3);
    seedMeshes[i % 3].setColorAt(Math.floor(i / 3), color);
    seedState.push({
      x: 0, y: -5, z: 0,          // world position (boardGroup space)
      rx: rng() * Math.PI, ry: rng() * Math.PI, rz: rng() * Math.PI,
      s: 0.85 + rng() * 0.3,
      vis: 0,
    });
  }
  for (const m of seedMeshes) m.instanceColor.needsUpdate = true;
}

/* deterministic rest slots per pit (seeds settle against each other) */
const pitSlots = [];
{
  const rng = makeRng(303);
  const y0 = -PIT_DEPTH + SEED_R + 0.015;
  for (let p = 0; p < 12; p++) {
    const slots = [];
    // fill order: spread on the bottom, then a top layer so mid-size counts
    // read as a little pile instead of a flat disc
    // ring radii stay inside the bowl wall at their depth (wall narrows to
    // PIT_R*0.8 at the bottom), upper layers pile above the first spread
    const rings = [
      { r: 0, n: 1, y: y0 + 0.02 },
      { r: 0.19, n: 6, y: y0 + 0.02 },
      { r: 0.27, n: 9, y: y0 + 0.03 },
      { r: 0.24, n: 6, y: y0 + 0.12 },
      { r: 0.14, n: 5, y: y0 + 0.13 },
      { r: 0.1, n: 4, y: y0 + 0.22 },
    ];
    for (const ring of rings) {
      for (let k = 0; k < ring.n; k++) {
        const a = (k / ring.n) * Math.PI * 2 + p * 0.7 + rng() * 0.4;
        slots.push(new THREE.Vector3(
          pitX(p) + Math.cos(a) * ring.r + (rng() - 0.5) * 0.02,
          ring.y + (rng() - 0.5) * 0.012,
          pitZ(p) + Math.sin(a) * ring.r + (rng() - 0.5) * 0.02
        ));
      }
    }
    pitSlots[p] = slots;
  }
}

/* dust puffs (captured seeds landing) — tiny pooled points */
const puffs = { points: null, data: [] };
{
  const N = 40;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    map: dustTex, size: 0.34, transparent: true, opacity: 0.5,
    depthWrite: false, color: 0xd9c39a,
  });
  puffs.points = new THREE.Points(geo, mat);
  puffs.points.visible = false;
  scene.add(puffs.points);
  for (let i = 0; i < N; i++) puffs.data.push({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
}
function spawnPuff(wx, wy, wz, n) {
  let spawned = 0;
  for (const d of puffs.data) {
    if (d.life <= 0 && spawned < n) {
      spawned++;
      const a = Math.random() * Math.PI * 2;
      d.life = 0.5 + Math.random() * 0.3;
      d.x = wx; d.y = wy; d.z = wz;
      d.vx = Math.cos(a) * 0.25;
      d.vy = 0.35 + Math.random() * 0.3;
      d.vz = Math.sin(a) * 0.25;
    }
  }
  if (spawned) puffs.points.visible = true;
}

/* soft glow discs marking legal pits */
const glowMeshes = [];
{
  const geo = new THREE.RingGeometry(PIT_R * 1.04, PIT_R * 1.3, 26);
  for (let p = 0; p < 12; p++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffc46e, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(pitX(p), 0.012, pitZ(p));
    m.visible = false;
    boardGroup.add(m);
    glowMeshes.push(m);
  }
}

/* ------------------------------------------------------------------ */
/* render state (what the player sees)                                 */
/* ------------------------------------------------------------------ */

const render = {
  board: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
  stores: [0, 0],
};
const pitNextSlot = new Array(12).fill(0);
const storeNextSlot = [0, 0];

function syncSlotsToState() {
  for (let p = 0; p < 12; p++) pitNextSlot[p] = render.board[p];
  storeNextSlot[0] = render.stores[0];
  storeNextSlot[1] = render.stores[1];
}

/* place seed i at rest in pit p (slot order = arrival order) */
function placeSeedInPit(i, p) {
  const slot = pitSlots[p][Math.min(pitNextSlot[p], pitSlots[p].length - 1)];
  pitNextSlot[p]++;
  const st = seedState[i];
  st.x = slot.x; st.y = slot.y; st.z = slot.z;
  st.vis = 1;
}
function placeSeedInStore(i, s) {
  const slot = basketSlots[s][Math.min(storeNextSlot[s], basketSlots[s].length - 1)];
  storeNextSlot[s]++;
  const st = seedState[i];
  st.x = slot.x; st.y = slot.y; st.z = slot.z;
  st.vis = 1;
}
function hideSeed(i) { seedState[i].vis = 0; }

/* full instant placement of the current render state (boot / reset / snap) */
function placeAllSeeds() {
  // assign seeds to pits first, then stores; seed ids are fixed per slot order
  let i = 0;
  for (let p = 0; p < 12; p++) {
    for (let k = 0; k < render.board[p]; k++) placeSeedInPit(i++, p);
  }
  for (let s = 0; s < 2; s++) {
    for (let k = 0; k < render.stores[s]; k++) placeSeedInStore(i++, s);
  }
  while (i < SEED_N) hideSeed(i++);
}

/* ------------------------------------------------------------------ */
/* move timelines                                                      */
/* ------------------------------------------------------------------ */

const HAND_Y = 0.62;

/*
 * Build the animation timeline for one applied move (ev from applyMove).
 * Events are fired by the move clock; seed tweens are created up front so
 * the render loop allocates nothing per frame.
 */
/*
 * Membership bookkeeping (G.members): members[p] = the seed ids resting in pit
 * p in arrival (slot) order; members[12+s] = seed ids in store s. buildTimeline
 * mutates membership at BUILD time (so a queued second move sees the first
 * move's placements) but never touches `render` — the visible counts only move
 * when the clock fires the 'label'/'storeLabel' events, so the display always
 * matches what is on the table, and converges to state when the clock ends.
 */
function buildTimeline(ev, mover, speed) {
  const evs = [];
  const tweens = [];
  const S = (ms) => ms / speed;
  const members = G.members;

  const takeFromPit = (p, count) => members[p].splice(0, count);
  const addToPit = (p, id) => { members[p].push(id); };
  const addToStore = (s, id) => { members[12 + s].push(id); };

  // running visual counts from membership, NOT from `render`: a queued second
  // timeline is built while the first is still animating, and `render` lags by
  // design. members[] is authoritative — this build's deltas apply on top of
  // the placements every earlier build has already made.
  const rb = new Array(12);
  for (let p = 0; p < 12; p++) rb[p] = members[p].length;
  const rs = [members[12].length, members[13].length];

  /* --- phase 1: lift the picked seeds into the hand --- */
  let t = 0;
  const pickedIds = takeFromPit(ev.pit, ev.picked);
  const handX = pitX(ev.pit), handZ = pitZ(ev.pit);
  for (let k = 0; k < pickedIds.length; k++) {
    const id = pickedIds[k];
    const st = seedState[id];
    const ha = (k / Math.max(pickedIds.length, 1)) * Math.PI * 2;
    tweens.push(makeTween(id,
      { x: st.x, y: st.y, z: st.z },
      { x: handX + Math.cos(ha) * 0.16, y: HAND_Y + (k % 3) * 0.05, z: handZ + Math.sin(ha) * 0.16 },
      S(150), t + k * S(24), 0.1, 'hop'));
    evs.push({ t: t + k * S(24), type: 'sound', kind: 'tick' });
  }
  t += S(150) + (pickedIds.length - 1) * S(24) + S(60);
  rb[ev.pit] -= ev.picked;
  evs.push({ t, type: 'label', pit: ev.pit, value: rb[ev.pit] });

  // sow one segment: each seed arcs from its current spot to the next pit,
  // landing on the pit's next free slot. Returns the time the last seed rests.
  const flightDur = S(115);
  const stagger = S(62);
  function sowSegment(fromPit, ids, startT) {
    let cur = fromPit;
    let ft = startT;
    for (const id of ids) {
      cur = (cur + 1) % 12;
      const st = seedState[id];
      const slotIdx = Math.min(members[cur].length, pitSlots[cur].length - 1);
      const slot = pitSlots[cur][slotIdx];
      tweens.push(makeTween(id, { x: st.x, y: st.y, z: st.z },
        { x: slot.x, y: slot.y, z: slot.z }, flightDur, ft, 0.22, 'fly'));
      evs.push({ t: ft, type: 'sound', kind: 'tick' });
      rb[cur]++;
      addToPit(cur, id);
      evs.push({ t: ft + flightDur, type: 'label', pit: cur, value: rb[cur] });
      ft += stagger;
    }
    return ft - stagger + flightDur;   // when the final seed comes to rest
  }

  t = sowSegment(ev.pit, pickedIds, t);

  /* --- relay segments: beat, lift the emptied pit's seeds, keep sowing --- */
  for (const relay of ev.relays) {
    t += S(170);                                   // a beat on the relay pit
    const relayIds = takeFromPit(relay.pit, relay.seeds);
    rb[relay.pit] -= relay.seeds;
    evs.push({ t, type: 'label', pit: relay.pit, value: rb[relay.pit] });
    evs.push({ t: t + S(20), type: 'sound', kind: 'lift' });
    const rx = pitX(relay.pit), rz = pitZ(relay.pit);
    for (let k = 0; k < relayIds.length; k++) {
      const id = relayIds[k];
      const st = seedState[id];
      const ha = (k / Math.max(relayIds.length, 1)) * Math.PI * 2;
      tweens.push(makeTween(id,
        { x: st.x, y: st.y, z: st.z },
        { x: rx + Math.cos(ha) * 0.16, y: HAND_Y + (k % 3) * 0.05, z: rz + Math.sin(ha) * 0.16 },
        S(140), t + S(40) + k * S(20), 0.08, 'hop'));
    }
    t += S(40) + (relayIds.length - 1) * S(20) + S(140) + S(160);  // lift + beat
    t = sowSegment(relay.pit, relayIds, t);
  }

  /* --- phase 3: capture — lift together, fly to the store, pause, dust --- */
  if (ev.captured && ev.captured.seeds > 0) {
    const cap = ev.captured;
    t += S(150);                                   // ~150 ms pause on camera
    const capIds = takeFromPit(cap.pit, cap.seeds);
    rb[cap.pit] -= cap.seeds;
    evs.push({ t, type: 'label', pit: cap.pit, value: rb[cap.pit] });
    evs.push({ t: t + S(10), type: 'sound', kind: 'capture' });
    for (let k = 0; k < capIds.length; k++) {
      const id = capIds[k];
      const st = seedState[id];
      const slotIdx = Math.min(members[12 + cap.to].length, basketSlots[cap.to].length - 1);
      const slot = basketSlots[cap.to][slotIdx];
      const t0 = t + S(60) + k * S(36);
      tweens.push(makeTween(id,
        { x: st.x, y: st.y, z: st.z },
        { x: slot.x, y: slot.y, z: slot.z },          // settle into the pile
        S(340), t0, 0.5, 'fly'));
      evs.push({ t: t0 + S(340), type: 'storeLabel', store: cap.to, value: rs[cap.to] + k + 1 });
      evs.push({ t: t0 + S(340), type: 'puff', store: cap.to });
      addToStore(cap.to, id);
    }
    rs[cap.to] += capIds.length;
    evs.push({ t: t + S(60) + (capIds.length - 1) * S(36) + S(340) + S(120), type: 'pop', store: cap.to });
    t += S(60) + (capIds.length - 1) * S(36) + S(340) + S(200);
  }

  /* --- phase 4: final sweep — every board seed animated into the store --- */
  if (ev.sweep) {
    for (const sw of ev.sweep) {
      const ids = takeFromPit(sw.pit, sw.seeds);
      rb[sw.pit] -= sw.seeds;
      evs.push({ t, type: 'label', pit: sw.pit, value: rb[sw.pit] });
      for (let k = 0; k < ids.length; k++) {
        const id = ids[k];
        const st = seedState[id];
        const slotIdx = Math.min(members[12 + sw.to].length, basketSlots[sw.to].length - 1);
        const slot = basketSlots[sw.to][slotIdx];
        const t0 = t + S(40) + k * S(46);
        tweens.push(makeTween(id,
          { x: st.x, y: st.y, z: st.z },
          { x: slot.x, y: slot.y, z: slot.z },
          S(380), t0, 0.45, 'fly'));
        evs.push({ t: t0 + S(380), type: 'sound', kind: 'tick' });
        evs.push({ t: t0 + S(380), type: 'storeLabel', store: sw.to, value: rs[sw.to] + k + 1 });
        addToStore(sw.to, id);
      }
      rs[sw.to] += ids.length;
      t += S(40) + (ids.length - 1) * S(46) + S(380) + S(160);
    }
  }

  evs.sort((a, b) => a.t - b.t);
  let maxEnd = 0;
  for (const tw of tweens) maxEnd = Math.max(maxEnd, tw.t0 + tw.dur);
  for (const e of evs) maxEnd = Math.max(maxEnd, e.t + (e.dur || 0));
  return { evs, tweens, duration: maxEnd + S(120), mover };
}

/* a seed tween: arc from -> to with a damped settle bounce */
function makeTween(id, from, to, dur, t0, arcH, kind) {
  const st = seedState[id];
  return {
    id, from, to, dur: Math.max(dur, 1), t0, arcH, kind,
    fired: false, done: false,
    // settle bounce parameters (small, damped)
    bx: to.x, by: to.y, bz: to.z,
  };
}

/* ------------------------------------------------------------------ */
/* move clock                                                          */
/* ------------------------------------------------------------------ */

const clock = { t: 0, evIdx: 0, tl: null };
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m4 = new THREE.Matrix4();
const _v3 = new THREE.Vector3();
const _s3 = new THREE.Vector3();

function tweenPos(tw, k, out) {
  // quadratic arc: from -> (mid + arcH) -> to, with ease-in-out on xz
  const e = easeInOut(k);
  const x = lerp(tw.from.x, tw.to.x, e);
  const z = lerp(tw.from.z, tw.to.z, e);
  const linY = lerp(tw.from.y, tw.to.y, e);
  const arc = Math.sin(Math.PI * clamp(k, 0, 1)) * tw.arcH;
  out.x = x; out.y = linY + arc; out.z = z;
}

function fireEvents(tl, upTo) {
  while (clock.evIdx < tl.evs.length && tl.evs[clock.evIdx].t <= upTo) {
    const e = tl.evs[clock.evIdx++];
    switch (e.type) {
      case 'sound':
        if (e.kind === 'tick') sfx.tick();
        else if (e.kind === 'lift') sfx.lift();
        else if (e.kind === 'capture') sfx.capture();
        break;
      case 'label':
        render.board[e.pit] = e.value;
        break;
      case 'storeLabel':
        render.stores[e.store] = e.value;
        break;
      case 'puff': {
        const bp = basketPos[e.store];
        _v3.set(bp.x, TABLE_Y + 0.55, bp.z);
        boardGroup.localToWorld(_v3);
        spawnPuff(_v3.x, _v3.y, _v3.z, 8);
        break;
      }
      case 'pop':
        popStoreLabel(e.store);
        break;
      case 'beat':
        break;
    }
  }
}

function stepClock(dtMs) {
  if (!G.active) return;
  const tl = G.active;
  clock.t += dtMs;
  fireEvents(tl, clock.t);

  // advance tweens
  let allDone = true;
  for (const tw of tl.tweens) {
    const st = seedState[tw.id];
    if (clock.t < tw.t0) { allDone = false; continue; }
    const k = clamp((clock.t - tw.t0) / tw.dur, 0, 1);
    if (k < 1) allDone = false;
    if (k <= 1) {
      tweenPos(tw, k, st);
      // damped settle bounce in the last 30% of the flight
      if (tw.kind === 'fly' && k > 0.7) {
        const bk = (k - 0.7) / 0.3;
        st.y += Math.abs(Math.sin(bk * Math.PI * 2.2)) * 0.035 * (1 - bk);
      }
    } else {
      st.x = tw.to.x; st.y = tw.to.y; st.z = tw.to.z;
    }
  }

  if (clock.t >= tl.duration && allDone) {
    finishTimeline();
  }
}

function finishTimeline() {
  const tl = G.active;
  G.active = null;
  // snap any stragglers to their exact final places
  for (const tw of tl.tweens) {
    const st = seedState[tw.id];
    st.x = tw.to.x; st.y = tw.to.y; st.z = tw.to.z;
  }
  if (G.queue.length > 0) {
    startNextTimeline();
  } else if (G.state.over) {
    // lesson 4 really does finish a game, but there the tutorial panel is the
    // end card; tutPoll() opens its way on once the board has settled
    if (!TUT.active) showEndCard();
    // in the demo, let the end card sit a moment, then start a fresh game
    if (G.attract) scheduleAttractRestart();
  }
  updateGlow();
}

function startNextTimeline() {
  const item = G.queue.shift();
  G.active = item.tl;
  clock.t = 0;
  clock.evIdx = 0;
}

function enqueueTimeline(tl) {
  G.queue.push({ tl });
  if (!G.active) startNextTimeline();
}

/* ------------------------------------------------------------------ */
/* game flow                                                           */
/* ------------------------------------------------------------------ */

let cpuTimer = null;
let attractTimer = null;
let attractRestartTimer = null;

function speedFactor() {
  if (REDUCED) return 1.6;
  const waiting = G.queue.length + (G.active ? 1 : 0);
  return clamp(1 + (waiting - 1) * 0.65, 1, 4.2);
}

function dispatchCommentary(kind, text) {
  caption(text);
  try {
    window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
  } catch (e) { /* ignore */ }
  if (G.voice) speak(text);
}

function commentFor(kind, vars) {
  const pool = COMMENT[kind];
  const line = pool[Math.floor(G.rng() * pool.length)];
  return fillTemplate(line, vars);
}

function fillTemplate(line, vars) {
  return line.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

/* apply a move to state + queue its animation + commentary. Returns ev|null. */
function commitMove(pit, byHuman) {
  if (G.state.over) return null;
  const mover = G.state.current;
  const ev = applyMove(G.state, pit);
  if (!ev) return null;

  G.epoch++;
  G.turn++;
  // The opponent is seeded from the game's seed and this game's move number,
  // never from G.epoch: a challenge code has to replay the same computer play
  // (R-SHARE-3), and the epoch keeps counting across games and page loads.
  G.aiRng = makeRng((G.seed ^ (G.turn * 2654435761)) >>> 0);

  // the end card counts the human's captures and relays (R-SHARE-1)
  if (mover === 0) {
    G.stats.relays += ev.relays.length;
    if (ev.captured && ev.captured.seeds > 0) G.stats.captures++;
  }

  // membership snapshot update happens inside buildTimeline via G.members
  const tl = buildTimeline(ev, mover, speedFactor());
  enqueueTimeline(tl);

  // commentary (immediate — well inside the 2.5 s budget)
  dispatchCommentary('move', commentFor(mover === 0 ? 'move' : 'moveCpu', { p: pit + 1, n: ev.picked }));
  for (const r of ev.relays) {
    dispatchCommentary('relay', commentFor('relay', { r: r.pit + 1, n: r.seeds }));
  }
  if (ev.captured && ev.captured.seeds > 0) {
    const pool = mover === 0 ? COMMENT.capture.slice(0, 3) : COMMENT.capture.slice(3);
    const line = pool[Math.floor(G.rng() * pool.length)];
    dispatchCommentary('capture', fillTemplate(line, { c: ev.captured.pit + 1, n: ev.captured.seeds }));
  }
  if (ev.gameOver) {
    const res = G.state.winner === null ? 'a dead heat'
      : G.state.winner === 0 ? 'you take the game'
      : 'the computer takes it';
    dispatchCommentary('gameover', commentFor('gameover', {
      s0: G.state.stores[0], s1: G.state.stores[1], res,
    }));
    if (G.state.winner === 0) sfx.win();
    else if (G.state.winner === 1) sfx.lose();
    else sfx.drawGame();
  }

  updateHud();

  // computer / attract scheduling
  if (!G.state.over) {
    if (G.attract) {
      scheduleAttractMove();
    } else if (!TUT.active && G.vsComputer && G.state.current === 1) {
      // a lesson is a staged position: the computer never answers it
      scheduleCpuMove();
    }
  }
  return ev;
}

function scheduleCpuMove() {
  if (cpuTimer) clearTimeout(cpuTimer);
  const epochAtSchedule = G.epoch;
  const delay = 420 + G.aiRng() * 500;
  cpuTimer = setTimeout(() => {
    cpuTimer = null;
    if (G.epoch !== epochAtSchedule) return;   // state changed meanwhile
    if (G.attract || !G.vsComputer || G.state.over || G.state.current !== 1) return;
    const pit = aiMove();
    if (pit >= 0) commitMove(pit, false);
  }, delay);
}

function scheduleAttractMove() {
  if (attractTimer) clearTimeout(attractTimer);
  const epochAtSchedule = G.epoch;
  attractTimer = setTimeout(() => {
    attractTimer = null;
    if (!G.attract || G.epoch !== epochAtSchedule) return;
    if (G.state.over) {
      // restart with a fresh demo game
      reset((Math.random() * 1e9) | 0, { vsComputer: true });
      G.attract = true;
      scheduleAttractMove();
      return;
    }
    if (G.state.current !== 0 && G.state.current !== 1) return;
    const pit = aiMove();
    if (pit >= 0) commitMove(pit, true);
    // next demo move; the catch-up speed factor guarantees no stall even if a
    // long animation is still running, so the demo keeps a watchable pace
    // (delay + aiMove stays under the 3 s-per-move demo requirement)
  }, 2100 + G.aiRng() * 500);
}

/* the demo game ended: show the end card for a moment, then deal a fresh one */
function scheduleAttractRestart() {
  if (attractRestartTimer) clearTimeout(attractRestartTimer);
  attractRestartTimer = setTimeout(() => {
    attractRestartTimer = null;
    if (!G.attract || !G.state.over) return;   // cancelled or already restarted
    reset((Math.random() * 1e9) | 0, { vsComputer: true });
    scheduleAttractMove();
  }, 3000);
}

function aiMove() {
  const st = G.state;
  if (st.over) return -1;
  const side = st.current;
  const moves = legalMoves(st);
  if (moves.length === 0) return -1;
  if (G.difficulty === 'elder') {
    return searchBest(st, side, 12, 250).pit;
  }
  if (G.difficulty === 'neighbour') {
    const r = searchBest(st, side, 4, 120);
    if (r.pit >= 0 && G.aiRng() >= 0.22) return r.pit;
    return moves[Math.floor(G.aiRng() * moves.length)];
  }
  // newcomer: seeded random among legal moves (deterministic per position)
  return moves[Math.floor(G.aiRng() * moves.length)];
}

/* ------------------------------------------------------------------ */
/* reset                                                               */
/* ------------------------------------------------------------------ */

function reset(seed, opts) {
  opts = opts || {};
  if (seed === undefined || seed === null) seed = (Math.random() * 1e9) | 0;
  seed = seed | 0;
  G.seed = seed;
  G.rng = makeRng(seed);
  G.aiRng = makeRng((seed ^ 0x9e3779b9) >>> 0);
  G.epoch++;
  G.turn = 0;
  G.stats.captures = 0;
  G.stats.relays = 0;
  G.lastInfo = null;

  // R-TUT-2: a fresh game always leaves the tutorial
  if (TUT.active) tutOff();

  // stop timers
  if (cpuTimer) { clearTimeout(cpuTimer); cpuTimer = null; }
  if (attractTimer) { clearTimeout(attractTimer); attractTimer = null; }
  if (attractRestartTimer) { clearTimeout(attractRestartTimer); attractRestartTimer = null; }
  if (opts.vsComputer !== undefined) G.vsComputer = !!opts.vsComputer;

  // reset the live state object in place (never replace it)
  const st = G.state;
  for (let i = 0; i < 12; i++) st.board[i] = 3;
  st.stores[0] = 0; st.stores[1] = 0;
  st.current = 0; st.over = false; st.winner = null;

  // reset render state + seeds instantly
  for (let i = 0; i < 12; i++) render.board[i] = 3;
  render.stores[0] = 0; render.stores[1] = 0;
  syncSlotsToState();
  G.queue.length = 0;
  G.active = null;
  clock.t = 0; clock.evIdx = 0;
  resetMembers();
  placeAllSeeds();
  hideEndCard();
  updateGlow();
  updateHud();
  caption('A fresh board — 36 seeds, three to a pit. You move first.');
}

/* membership bookkeeping: members[p] = seed ids resting in pit p,
   members[12+s] = seed ids in store s (arrival order) */
G.members = [];
function resetMembers() {
  G.members.length = 0;
  for (let p = 0; p < 12; p++) {
    const list = [];
    G.members.push(list);
  }
  for (let s = 0; s < 2; s++) G.members.push([]);
  // assign seed ids in the same order placeAllSeeds uses
  let i = 0;
  for (let p = 0; p < 12; p++) {
    for (let k = 0; k < render.board[p]; k++) G.members[p].push(i++);
  }
  for (let s = 0; s < 2; s++) {
    for (let k = 0; k < render.stores[s]; k++) G.members[12 + s].push(i++);
  }
  while (i < SEED_N) i++;
}

/* ------------------------------------------------------------------ */
/* UI: labels, HUD, caption, end card                                  */
/* ------------------------------------------------------------------ */

const labelEls = [];
const labelPos = [];   // world positions of labels (board space)
{
  const layer = $('labels');
  for (let p = 0; p < 12; p++) {
    const el = document.createElement('div');
    el.className = 'pit-label';
    el.textContent = '3';
    layer.appendChild(el);
    labelEls.push(el);
    labelPos.push(new THREE.Vector3(pitX(p), 0.02, pitZ(p) + (p < 6 ? 0.62 : -0.62)));
  }
  for (let s = 0; s < 2; s++) {
    const el = document.createElement('div');
    el.className = 'store-label';
    el.textContent = '0';
    layer.appendChild(el);
    labelEls.push(el);
    labelPos.push(new THREE.Vector3(basketPos[s].x, TABLE_Y + 0.62, basketPos[s].z));
  }
}

function popStoreLabel(s) {
  const el = labelEls[12 + s];
  el.classList.remove('pop');
  // force reflow so the animation restarts
  void el.offsetWidth;
  el.classList.add('pop');
}

let lastLabelBoard = new Array(12).fill(-1);
let lastLabelStores = [-1, -1];

function syncLabels() {
  for (let p = 0; p < 12; p++) {
    if (lastLabelBoard[p] !== render.board[p]) {
      lastLabelBoard[p] = render.board[p];
      labelEls[p].textContent = String(render.board[p]);
    }
  }
  for (let s = 0; s < 2; s++) {
    if (lastLabelStores[s] !== render.stores[s]) {
      lastLabelStores[s] = render.stores[s];
      labelEls[12 + s].textContent = String(render.stores[s]);
    }
  }
}

/* project board-space points to screen; cache per frame */
const _pv = new THREE.Vector3();
function projectToScreen(v3, out) {
  _pv.copy(v3);
  boardGroup.localToWorld(_pv);
  _pv.project(camera);
  out.x = (_pv.x * 0.5 + 0.5) * window.innerWidth;
  out.y = (-_pv.y * 0.5 + 0.5) * window.innerHeight;
  return out;
}
const _sp = { x: 0, y: 0 };

function syncLabelPositions() {
  for (let p = 0; p < 14; p++) {
    projectToScreen(labelPos[p], _sp);
    const el = labelEls[p];
    el.style.transform = `translate(-50%,-50%) translate(${_sp.x.toFixed(1)}px,${_sp.y.toFixed(1)}px)`;
  }
}

let captionTimer = null;
function caption(text) {
  const el = $('caption');
  el.textContent = text;
  el.classList.add('show');
  if (captionTimer) clearTimeout(captionTimer);
  captionTimer = setTimeout(() => el.classList.remove('show'), 3400);
}

/* the opponent's name and level, as the end card and the share text name it */
function levelName(id) {
  const d = DIFFICULTIES.find((x) => x.id === id);
  return d ? d.name : id;
}
function levelIndex(id) {
  const i = DIFFICULTIES.findIndex((x) => x.id === id);
  return i < 0 ? 1 : i + 1;
}

function showEndCard() {
  const st = G.state;
  const res = st.winner === null ? 'A draw — seed for seed.'
    : st.winner === 0 ? 'You take the game!'
    : 'The computer takes this one.';
  const code = makeCode(G.seed, G.difficulty);
  const info = {
    winner: st.winner,
    stores: [st.stores[0], st.stores[1]],
    opponent: levelName(G.difficulty),
    level: `${levelName(G.difficulty)} — level ${levelIndex(G.difficulty)} of ${DIFFICULTIES.length}`,
    levelId: G.difficulty,
    captures: G.stats.captures,
    relays: G.stats.relays,
    code,
    seed: G.seed,
  };
  G.lastInfo = info;
  $('endResult').textContent = res;
  $('endScore').textContent = `You ${st.stores[0]}  ·  Computer ${st.stores[1]}`;
  $('endOpp').textContent = `Opponent: ${info.level}`;
  $('endCounts').textContent =
    `${info.captures} capture${info.captures === 1 ? '' : 's'} · ${info.relays} relay${info.relays === 1 ? '' : 's'}`;
  $('endCode').textContent = code;
  $('endNote').textContent = '';
  $('endCard').classList.add('show');
  G.overCardAt = performance.now();
}
function hideEndCard() { $('endCard').classList.remove('show'); }

function updateHud() {
  const d = DIFFICULTIES.find((x) => x.id === G.difficulty);
  $('hudTurn').textContent = G.state.over ? 'Game over'
    : G.attract ? 'Watch — computer vs computer'
    : TUT.active ? `Lesson ${TUT.index + 1} of ${LESSON_COUNT}`
    : G.state.current === 0 ? 'Your turn' : 'Computer is thinking…';
  $('hudDiff').textContent = d ? d.name : G.difficulty;
  $('hudScore').textContent = `${G.state.stores[0]} — ${G.state.stores[1]}`;
}

/* speech (optional, off by default) */
function speak(text) {
  try {
    const syn = window.speechSynthesis;
    if (!syn) return;
    const voices = syn.getVoices();
    if (!voices || voices.length === 0) return;
    const u = new SpeechSynthesisUtterance(text);
    const en = voices.find((v) => /^en/i.test(v.lang)) || voices[0];
    if (en) u.voice = en;
    u.rate = 1.05;
    syn.speak(u);
  } catch (e) { /* no voice, no log */ }
}

/* ------------------------------------------------------------------ */
/* legal-pit glow + ghost preview                                      */
/* ------------------------------------------------------------------ */

let glowPulse = 0;
function updateGlow() {
  // glow the current player's legal pits (vs computer: only the human's turn).
  // In a lesson the glow is the lesson's own targets — the pointer, since the
  // board turns in portrait and no text may say "left" or "right".
  let legal;
  if (TUT.active) {
    legal = TUT.phase === 'prompt' ? LESSONS[TUT.index].targets : [];
  } else {
    const show = !G.state.over && !G.attract && (!G.vsComputer || G.state.current === 0);
    legal = show ? legalMoves(G.state) : [];
  }
  for (let p = 0; p < 12; p++) {
    const on = legal.includes(p);
    glowMeshes[p].visible = on;
    if (!on) glowMeshes[p].material.opacity = 0;
  }
}

/* ------------------------------------------------------------------ */
/* camera rig                                                          */
/* ------------------------------------------------------------------ */

const camRig = {
  az: 0, el: 0.94, dist: 11.5,
  targetAz: 0, targetEl: 0.94, targetDist: 11.5,
  lookAt: new THREE.Vector3(0, -0.2, 0),
  targetLook: new THREE.Vector3(0, -0.2, 0),
  shake: 0,
  intro: 0,          // 0..1 establishing move
  introDone: false,
};

function layoutCamera(instant) {
  const portrait = window.innerHeight > window.innerWidth;
  boardGroup.rotation.y = portrait ? Math.PI / 2 : 0;
  const aspect = window.innerWidth / window.innerHeight;
  camera.aspect = aspect;
  // fit the board: distance grows as the viewport narrows
  const need = portrait ? 13.2 : 11.2;
  camRig.targetDist = need * (aspect < 1 ? 1.06 : 1);
  camRig.targetEl = portrait ? 1.02 : 0.9;
  camRig.targetAz = 0;
  camRig.targetLook.set(0, -0.25, 0);
  if (instant) {
    camRig.dist = camRig.targetDist;
    camRig.el = camRig.targetEl;
    camRig.az = 0;
    camRig.lookAt.copy(camRig.targetLook);
  }
  camera.updateProjectionMatrix();
}

function pushTowardActiveRow() {
  // gentle push toward the row about to move (portrait: rows are columns)
  const portrait = window.innerHeight > window.innerWidth;
  const row = G.state.current === 0 ? 1 : -1;
  if (portrait) {
    camRig.targetLook.set(0, -0.25, row * 0.55);
  } else {
    camRig.targetLook.set(0, -0.25, row * 0.5);
    camRig.targetDist = camRig.targetDistBase * 0.965;
  }
}

camRig.targetDistBase = 11.2;

function stepCamera(dt) {
  const k = REDUCED ? 1 : clamp(dt * 0.004, 0, 0.12);
  if (!camRig.introDone && !REDUCED) {
    camRig.intro = clamp(camRig.intro + dt / 2600, 0, 1);
    if (camRig.intro >= 1) camRig.introDone = true;
  }
  const introK = easeOut(camRig.intro);
  const dist = lerp(camRig.targetDist * 1.5, camRig.targetDist, introK);
  const el = lerp(camRig.targetEl + 0.25, camRig.targetEl, introK);
  camRig.az = lerp(camRig.az, camRig.targetAz, k);
  camRig.el = lerp(camRig.el, el, k);
  camRig.dist = lerp(camRig.dist, dist, k);
  camRig.lookAt.lerp(camRig.targetLook, k);

  let sx = 0, sy = 0;
  if (camRig.shake > 0 && !REDUCED) {
    camRig.shake = Math.max(0, camRig.shake - dt * 0.004);
    const a = camRig.shake * 0.06;
    sx = (Math.random() - 0.5) * a;
    sy = (Math.random() - 0.5) * a;
  }
  const ce = Math.cos(camRig.el), se = Math.sin(camRig.el);
  camera.position.set(
    camRig.lookAt.x + Math.sin(camRig.az) * ce * camRig.dist + sx,
    camRig.lookAt.y + se * camRig.dist + sy,
    camRig.lookAt.z + Math.cos(camRig.az) * ce * camRig.dist
  );
  camera.lookAt(camRig.lookAt);
}

/* ------------------------------------------------------------------ */
/* input                                                               */
/* ------------------------------------------------------------------ */

const raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hit = new THREE.Vector3();

function pitAtScreen(cx, cy) {
  _ndc.x = (cx / window.innerWidth) * 2 - 1;
  _ndc.y = -(cy / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(_ndc, camera);
  const ray = raycaster.ray;
  // intersect the board plane (y=0 in board space -> world plane through origin,
  // rotated with boardGroup). Use the board's own plane.
  const normal = _v3.set(0, 1, 0).applyQuaternion(boardGroup.quaternion);
  pickPlane.normal.copy(normal);
  pickPlane.constant = 0;
  if (!ray.intersectPlane(pickPlane, _hit)) return -1;
  boardGroup.worldToLocal(_hit);
  let best = -1, bestD = PIT_R * 1.35;
  for (let p = 0; p < 12; p++) {
    const dx = _hit.x - pitX(p), dz = _hit.z - pitZ(p);
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function humanTap(pit) {
  G.started = true;
  G.lastHumanTap = performance.now();
  if (G.attract) {
    // first tap ends the demo and shows a plain game
    setAttract(false);
    reset((Math.random() * 1e9) | 0, { vsComputer: true });
    caption('Demo off — your board, your move.');
    sfx.ui();
    return;
  }
  hideTitle();
  // A lesson owns the tap. (§A3 says the first tap ends any tutorial; phase 2
  // reverses that on purpose — R-TUT-1 has the player solve each lesson with
  // their own taps, and R-TUT-2 wants wrong taps to hint and change nothing.
  // The tutorial therefore ends on Skip, on finishing, on Escape, on a new
  // game, and on reset() — never on the tap that solves a lesson.)
  if (TUT.active) {
    tutTap(pit);
    return;
  }
  if (pit < 0) return;
  if (G.state.over) return;
  if (G.state.current !== 0 && G.vsComputer) return;   // computer's turn
  if (G.vsComputer && pit > 5) return;                 // computer's row
  sfx.ensure();
  const ok = commitMove(pit, true);
  if (!ok) sfx.ui();
}

canvas.addEventListener('pointerdown', (e) => {
  sfx.ensure();
  const pit = pitAtScreen(e.clientX, e.clientY);
  humanTap(pit);
  e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchstart', (e) => {
  sfx.ensure();
  if (e.touches.length > 0) {
    const t = e.touches[0];
    const pit = pitAtScreen(t.clientX, t.clientY);
    humanTap(pit);
  }
  e.preventDefault();
}, { passive: false });

window.addEventListener('keydown', (e) => {
  // typing a challenge code must not also tap pits 1–6
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (e.key === 'Escape') {
    if (!$('shareFallback').hidden) { closeShareFallback(); return; }
    if (TUT.active) { tutSkip(); return; }
  }
  if (e.key >= '1' && e.key <= '6') {
    sfx.ensure();
    humanTap(parseInt(e.key, 10) - 1);
  }
});

/* ------------------------------------------------------------------ */
/* buttons                                                             */
/* ------------------------------------------------------------------ */

function setAttract(on) {
  G.attract = !!on;
  // the demo and a lesson cannot run at once
  if (G.attract && TUT.active) tutOff();
  document.body.classList.toggle('attract', G.attract);
  if (attractTimer) { clearTimeout(attractTimer); attractTimer = null; }
  if (cpuTimer) { clearTimeout(cpuTimer); cpuTimer = null; }
  if (attractRestartTimer) { clearTimeout(attractRestartTimer); attractRestartTimer = null; }
  if (G.attract) {
    // middle level for variety
    setDifficulty('neighbour', true);
    hideTitle();
    if (G.state.over || !G.started) {
      reset((Math.random() * 1e9) | 0, { vsComputer: true });
    }
    scheduleAttractMove();
  }
  updateHud();
  updateGlow();
}

function setDifficulty(id, silent) {
  const d = DIFFICULTIES.find((x) => x.id === id);
  if (!d) return false;
  G.difficulty = id;
  for (const b of document.querySelectorAll('.diff-btn')) {
    b.classList.toggle('active', b.dataset.id === id);
  }
  $('diffBlurb').textContent = d.blurb;
  if (!silent) {
    sfx.ensure();
    sfx.ui();
    caption(`${d.name}: ${d.blurb}`);
  }
  updateHud();
  return true;
}

function buildDiffButtons() {
  const wrap = $('diffBtns');
  for (const d of DIFFICULTIES) {
    const b = document.createElement('button');
    b.className = 'diff-btn';
    b.dataset.id = d.id;
    b.textContent = d.name;
    b.addEventListener('click', () => { G.started = true; setDifficulty(d.id); });
    wrap.appendChild(b);
  }
  setDifficulty(G.difficulty, true);
}

/* ------------------------------------------------------------------ */
/* the tutorial (R-TUT-1, R-TUT-2)                                     */
/* ------------------------------------------------------------------ */

const tutEls = {
  panel: $('tutorial'),
  step: $('tutStep'),
  title: $('tutTitle'),
  text: $('tutText'),
  back: $('tutBack'),
  skip: $('tutSkip'),
  next: $('tutNext'),
};

/*
 * The same test __game.idle() runs, minus apiTouch(): the render loop polls
 * this every frame, and calling the test API from inside the page would mark
 * the game as "started" and cancel the title-screen attract mode.
 */
function isIdle() {
  if (G.active || G.queue.length > 0) return false;
  for (let p = 0; p < 12; p++) if (render.board[p] !== G.state.board[p]) return false;
  return render.stores[0] === G.state.stores[0] && render.stores[1] === G.state.stores[1];
}

function tutText(head, body, hint) {
  const el = tutEls.text;
  el.textContent = '';
  if (head) {
    const h = document.createElement('span');
    h.className = 'tut-lead';
    h.textContent = head;
    el.appendChild(h);
  }
  const b = document.createElement('span');
  b.textContent = body;
  el.appendChild(b);
  if (hint) {
    const hi = document.createElement('span');
    hi.className = 'tut-hint';
    hi.textContent = hint;
    el.appendChild(hi);
  }
}

function tutRender() {
  const L = LESSONS[TUT.index];
  tutEls.panel.hidden = !TUT.active;
  tutEls.step.textContent = `Lesson ${TUT.index + 1} of ${LESSON_COUNT}`;
  tutEls.title.textContent = L.title;
  tutEls.back.disabled = TUT.index === 0;
  // Next only once the lesson is solved *and* the animation has settled
  tutEls.next.hidden = !(TUT.phase === 'solved' && TUT.nextShown);
  tutEls.next.classList.toggle('primary', TUT.phase === 'solved' && TUT.nextShown);
  tutEls.next.textContent = TUT.index === LESSON_COUNT - 1 ? 'Finish' : 'Next';
}

/*
 * Deal a staged position. `render` is set before resetMembers()/placeAllSeeds()
 * because both read the visible counts, and every queued timeline is dropped so
 * nothing from the previous position can animate into this one.
 */
function tutStage(L) {
  const st = G.state;
  for (let i = 0; i < 12; i++) { st.board[i] = L.board[i]; render.board[i] = L.board[i]; }
  st.stores[0] = L.stores[0]; render.stores[0] = L.stores[0];
  st.stores[1] = L.stores[1]; render.stores[1] = L.stores[1];
  st.current = 0; st.over = false; st.winner = null;
  syncSlotsToState();
  if (cpuTimer) { clearTimeout(cpuTimer); cpuTimer = null; }
  G.queue.length = 0;
  G.active = null;
  clock.t = 0; clock.evIdx = 0;
  G.epoch++;
  G.stats.captures = 0;
  G.stats.relays = 0;
  resetMembers();
  placeAllSeeds();
  updateGlow();
  updateHud();
}

function tutGo(i) {
  TUT.index = clamp(i, 0, LESSON_COUNT - 1);
  TUT.phase = 'prompt';
  TUT.nextShown = false;
  TUT.lastEv = null;
  const L = LESSONS[TUT.index];
  tutStage(L);
  tutText(null, L.prompt);
  tutRender();
}

function tutStart() {
  G.started = true;
  setAttract(false);
  hideTitle();
  hideEndCard();
  TUT.active = true;
  sfx.ensure();
  sfx.ui();
  tutGo(0);
  caption('Learn by playing — tap a glowing pit.');
}

/* leave the tutorial; the caller decides what board to leave behind */
function tutOff() {
  if (!TUT.active) return;
  TUT.active = false;
  TUT.phase = 'off';
  TUT.nextShown = false;
  TUT.lastEv = null;
  tutEls.panel.hidden = true;
  updateGlow();
  updateHud();
}

function tutSkip() {
  if (!TUT.active) return;
  sfx.ensure();
  sfx.ui();
  tutOff();
  reset((Math.random() * 1e9) | 0, { vsComputer: G.vsComputer });
  caption('Tutorial skipped — a fresh board, your move.');
}

/* a tap during a lesson: solve it, or hint and change nothing */
function tutTap(pit) {
  const L = LESSONS[TUT.index];
  if (TUT.phase !== 'prompt') {
    tutHint('That lesson is solved — press Next to carry on.');
    return;
  }
  if (pit < 0) { tutHint('Tap a pit on the board, not the table around it.'); return; }
  if (pit > 5) {
    tutHint(`Pit ${pit + 1} is on the far row — that is the computer's. Yours are the near row.`);
    return;
  }
  if (!L.targets.includes(pit)) {
    tutHint(`Pit ${pit + 1} does not solve this lesson. Tap a pit that is glowing.`);
    return;
  }
  sfx.ensure();
  const ev = commitMove(pit, true);
  if (!ev) { tutHint('That pit cannot move right now — tap one that is glowing.'); return; }
  tutSolved(ev);
}

function tutSolved(ev) {
  TUT.phase = 'solved';
  TUT.nextShown = false;
  TUT.lastEv = ev;
  const said = LESSONS[TUT.index].explain(ev, G.state);
  tutText(said.head, said.body);
  tutRender();
  updateGlow();   // the lesson's targets stop glowing once it is solved
  // R-TUT-2: the way on opens when idle() is true — polled from the render
  // loop, never on a timer guess. Skip and Back stay live the whole time, so a
  // stalled animation could delay Next but could never freeze the tutorial.
}

function tutHint(msg) {
  sfx.ui();
  const L = LESSONS[TUT.index];
  if (TUT.phase === 'solved' && TUT.lastEv) {
    const said = L.explain(TUT.lastEv, G.state);
    tutText(said.head, said.body, msg);
  } else {
    tutText(null, L.prompt, msg);
  }
}

/* called every frame: opens the way on the moment the board has settled */
function tutPoll() {
  if (!TUT.active || TUT.phase !== 'solved' || TUT.nextShown) return;
  if (!isIdle()) return;
  TUT.nextShown = true;
  tutRender();
}

tutEls.back.addEventListener('click', () => {
  G.started = true;
  sfx.ensure(); sfx.ui();
  tutGo(TUT.index - 1);
});
tutEls.skip.addEventListener('click', () => { G.started = true; tutSkip(); });
tutEls.next.addEventListener('click', () => {
  G.started = true;
  sfx.ensure(); sfx.ui();
  if (TUT.index >= LESSON_COUNT - 1) {
    tutOff();
    reset((Math.random() * 1e9) | 0, { vsComputer: G.vsComputer });
    caption('That is the whole game — your board, your move.');
  } else {
    tutGo(TUT.index + 1);
  }
});

$('btnLearn').addEventListener('click', () => {
  G.started = true;
  sfx.ensure();
  tutStart();          // always from lesson 1; Skip and Escape are the way out
});

/* ------------------------------------------------------------------ */
/* sharing (R-SHARE-2..4) and replaying a challenge (R-SHARE-3)       */
/* ------------------------------------------------------------------ */

function openShareFallback(text) {
  const box = $('shareFallbackText');
  box.textContent = text;
  $('shareFallback').hidden = false;
  // select it, so Ctrl/Cmd+C works even where the clipboard was refused
  try {
    const r = document.createRange();
    r.selectNodeContents(box);
    const sel = window.getSelection();
    if (sel) { sel.removeAllRanges(); sel.addRange(r); }
  } catch (e) { /* the text is on screen either way */ }
}
function closeShareFallback() { $('shareFallback').hidden = true; }

$('btnSfClose').addEventListener('click', () => { sfx.ensure(); sfx.ui(); closeShareFallback(); });

$('btnEndCopy').addEventListener('click', async () => {
  sfx.ensure(); sfx.ui();
  if (!G.lastInfo) return;
  const how = await copyToClipboard(shareText(G.lastInfo), openShareFallback);
  $('endNote').textContent = how === 'clipboard' ? 'Share text copied.' : '';
});

$('btnEndImage').addEventListener('click', async () => {
  sfx.ensure(); sfx.ui();
  if (!G.lastInfo) return;
  const ok = await downloadCanvas(drawCard(G.lastInfo), `gebeta-${G.lastInfo.code}.png`);
  $('endNote').textContent = ok ? 'End card saved as a PNG.' : 'This browser would not save the image.';
});

function playChallenge(parsed) {
  setAttract(false);
  hideEndCard();
  tutOff();
  closeShareFallback();
  const known = setDifficulty(parsed.levelId, true);
  reset(parsed.seed | 0, { vsComputer: true });
  const code = makeCode(G.seed, G.difficulty);
  $('challengeInput').value = code;
  caption(known
    ? `Challenge ${code} — the same board, the same opponent.`
    : `No level called "${parsed.levelId}" — playing ${levelName(G.difficulty)} instead.`);
  sfx.ui();
}

$('challengeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  G.started = true;
  sfx.ensure();
  const parsed = parseCode($('challengeInput').value);
  if (!parsed) {
    $('challengeForm').classList.add('bad');
    $('endNote').textContent = '';
    caption('That is not a challenge code — they look like GEBETA-12345-elder.');
    sfx.ui();
    return;
  }
  $('challengeForm').classList.remove('bad');
  playChallenge(parsed);
});

$('btnNew').addEventListener('click', () => {
  G.started = true;
  sfx.ensure(); sfx.ui();
  setAttract(false);
  reset((Math.random() * 1e9) | 0, { vsComputer: G.vsComputer });
});

$('btnMute').addEventListener('click', () => {
  G.started = true;
  sfx.ensure();
  sfx.setMuted(!sfx.muted);
  G.muted = sfx.muted;
  $('btnMute').textContent = sfx.muted ? '🔇' : '🔊';
  $('btnMute').setAttribute('aria-pressed', String(sfx.muted));
  if (!sfx.muted) sfx.ui();
});

$('btnVoice').addEventListener('click', () => {
  G.started = true;
  G.voice = !G.voice;
  $('btnVoice').textContent = G.voice ? 'Voice on' : 'Voice off';
  $('btnVoice').setAttribute('aria-pressed', String(G.voice));
  sfx.ensure(); sfx.ui();
  if (G.voice) speak('Commentator on.');
});

$('btnDemo').addEventListener('click', () => {
  G.started = true;
  sfx.ensure(); sfx.ui();
  const on = !G.attract;
  setAttract(on);
  // R-DEMO-3: say what they are watching before the first seed moves
  caption(on ? 'Watch — the computer plays both sides.' : 'Demo off — your board, your move.');
});

$('btnEndNew').addEventListener('click', () => {
  sfx.ensure(); sfx.ui();
  hideEndCard();
  reset((Math.random() * 1e9) | 0, { vsComputer: G.vsComputer });
});

/* title screen */
function hideTitle() {
  const t = $('title');
  if (t && !t.classList.contains('gone')) {
    t.classList.add('gone');
    setTimeout(() => { if (t.parentNode) t.parentNode.removeChild(t); }, 700);
  }
}

/* ------------------------------------------------------------------ */
/* render loop                                                         */
/* ------------------------------------------------------------------ */

let lastFrame = performance.now();
let fpsAccum = 0, fpsCount = 0, fpsLast = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp(now - lastFrame, 0, 100);
  lastFrame = now;

  // animation clock (speed scales with queue depth; catch-up)
  if (G.active) {
    stepClock(dt * speedFactor());
  }

  // seeds -> instance matrices (no allocations)
  for (let i = 0; i < SEED_N; i++) {
    const st = seedState[i];
    const mesh = seedMeshes[i % 3];
    const inst = Math.floor(i / 3);
    if (st.vis <= 0) {
      _m4.makeScale(0, 0, 0);
      mesh.setMatrixAt(inst, _m4);
      continue;
    }
    _e.set(st.rx, st.ry, st.rz);
    _q.setFromEuler(_e);
    _v3.set(st.x, st.y, st.z);
    _s3.set(st.s, st.s, st.s);
    _m4.compose(_v3, _q, _s3);
    mesh.setMatrixAt(inst, _m4);
  }
  for (const m of seedMeshes) m.instanceMatrix.needsUpdate = true;

  // glow pulse
  glowPulse += dt * 0.004;
  const gp = 0.3 + Math.sin(glowPulse) * 0.12;
  for (const g of glowMeshes) {
    if (g.visible) g.material.opacity = gp;
  }

  // smoke wisp
  {
    const pos = smoke.points.geometry.attributes.position;
    const t = now * 0.001;
    for (let i = 0; i < smoke.data.length; i++) {
      const d = smoke.data[i];
      d.t += dt * 0.001 * d.speed;
      const h = (d.t % 3.2) / 3.2;
      pos.setXYZ(i,
        Math.sin(d.t * 1.3 + d.sway) * 0.1 * h,
        h * 1.5,
        Math.cos(d.t * 1.1 + d.sway) * 0.08 * h
      );
    }
    pos.needsUpdate = true;
    smoke.points.material.opacity = 0.13 + Math.sin(t * 0.7) * 0.03;
  }

  // dust puffs
  if (puffs.points.visible) {
    const pos = puffs.points.geometry.attributes.position;
    let any = false;
    for (let i = 0; i < puffs.data.length; i++) {
      const d = puffs.data[i];
      if (d.life > 0) {
        any = true;
        d.life -= dt * 0.001;
        d.x += d.vx * dt * 0.001;
        d.y += d.vy * dt * 0.001;
        d.z += d.vz * dt * 0.001;
        d.vy -= 0.5 * dt * 0.001;
        pos.setXYZ(i, d.x, d.y, d.z);
      } else {
        pos.setXYZ(i, 0, -999, 0);
      }
    }
    pos.needsUpdate = true;
    if (!any) puffs.points.visible = false;
  }

  stepCamera(dt);
  syncLabels();
  syncLabelPositions();
  tutPoll();

  renderer.render(scene, camera);

  // fps meter (for the attract-mode requirement, debug only)
  fpsAccum += dt; fpsCount++;
  if (now - fpsLast > 1000) {
    window.__fps = Math.round((fpsCount * 1000) / fpsAccum);
    fpsAccum = 0; fpsCount = 0; fpsLast = now;
  }
}

/* ------------------------------------------------------------------ */
/* resize                                                              */
/* ------------------------------------------------------------------ */

function onResize() {
  if (!renderer) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  layoutCamera(false);
}
window.addEventListener('resize', onResize);

/* ------------------------------------------------------------------ */
/* test API                                                            */
/* ------------------------------------------------------------------ */

// every __game member — reads included — counts as "a call happened", so the
// 30 s title-screen auto-attract never fires once any harness has touched us
const apiTouch = () => { G.started = true; };

window.__game = {
  get state() { apiTouch(); return G.state; },

  legalMoves() { apiTouch(); return legalMoves(G.state); },

  play(pit) {
    apiTouch();
    if (G.attract) setAttract(false);
    // during a lesson the tap is the lesson's, so route it the same way
    if (TUT.active) {
      const before = TUT.phase;
      tutTap(pit);
      return TUT.phase !== before;
    }
    const ev = commitMove(pit, false);
    return ev !== null;
  },

  reset(seed, opts) {
    apiTouch();
    if (G.attract) setAttract(false);
    reset(seed, opts);
  },

  pitScreenPos(pit) {
    apiTouch();
    if (!Number.isInteger(pit) || pit < 0 || pit > 11) return { x: -1, y: -1 };
    projectToScreen(_pv.set(pitX(pit), 0, pitZ(pit)), _sp);
    return { x: _sp.x, y: _sp.y };
  },

  renderedCounts() {
    apiTouch();
    return { board: render.board.slice(), stores: [render.stores[0], render.stores[1]] };
  },

  idle() {
    apiTouch();
    return isIdle();
  },

  get difficulties() {
    apiTouch();
    return DIFFICULTIES.map((d) => ({ id: d.id, name: d.name }));
  },

  setDifficulty(id) { apiTouch(); return setDifficulty(id, true); },

  aiMove() {
    apiTouch();
    return aiMove();
  },

  attract(on) {
    apiTouch();
    setAttract(!!on);
  },

  /* ---- phase 2: tutorial and sharing ---- */

  get tutorial() {
    apiTouch();
    const L = LESSONS[TUT.index];
    return {
      active: TUT.active,
      index: TUT.index,
      count: LESSON_COUNT,
      id: L ? L.id : null,
      title: L ? L.title : null,
      phase: TUT.phase,
      nextShown: TUT.nextShown,
      panelVisible: !tutEls.panel.hidden,
      targets: L ? L.targets.slice() : [],
    };
  },

  lesson(id) {
    apiTouch();
    const L = LESSONS.find((x) => x.id === id) || LESSONS[TUT.index];
    return { id: L.id, title: L.title, board: L.board.slice(), stores: L.stores.slice(), targets: L.targets.slice(), prompt: L.prompt };
  },

  lessons() {
    apiTouch();
    return LESSONS.map((L) => ({ id: L.id, title: L.title, targets: L.targets.slice() }));
  },

  tutorialStart() { apiTouch(); tutStart(); },
  tutorialSkip() { apiTouch(); tutSkip(); },
  tutorialNext() {
    apiTouch();
    if (!TUT.active) return false;
    if (TUT.phase !== 'solved') return false;
    if (TUT.index >= LESSON_COUNT - 1) {
      tutOff();
      reset((Math.random() * 1e9) | 0, { vsComputer: G.vsComputer });
      return true;
    }
    tutGo(TUT.index + 1);
    return true;
  },
  tutorialBack() {
    apiTouch();
    if (!TUT.active || TUT.index === 0) return false;
    tutGo(TUT.index - 1);
    return true;
  },

  get stats() { apiTouch(); return { captures: G.stats.captures, relays: G.stats.relays }; },

  get share() {
    apiTouch();
    return G.lastInfo ? { ...G.lastInfo, text: shareText(G.lastInfo) } : null;
  },

  challenge(code) {
    apiTouch();
    const parsed = parseCode(typeof code === 'string' ? code : '');
    if (!parsed) return false;
    playChallenge(parsed);
    return true;
  },

  /* the game as it stands: enough to rebuild the same one (R-SHARE-3) */
  get current() {
    apiTouch();
    return { seed: G.seed, levelId: G.difficulty, code: makeCode(G.seed, G.difficulty), turn: G.turn };
  },
};

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

function boot() {
  if (!renderer) {
    // no WebGL: run a silent logical game so the API still works
    document.body.classList.add('no-gl');
    reset(1, { vsComputer: true });
    const qs0 = new URLSearchParams(window.location.search);
    const ch0 = parseCode(qs0.get('challenge') || '');
    if (ch0) playChallenge(ch0);
    requestAnimationFrame(frame);
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  enhanceTextures();   // no-op unless assets/out/manifest.json lists files

  buildDiffButtons();
  reset(1, { vsComputer: true });
  layoutCamera(true);
  camRig.intro = 0;
  camRig.introDone = false;
  onResize();

  // mute button initial state
  $('btnMute').textContent = sfx.muted ? '🔇' : '🔊';
  $('btnMute').setAttribute('aria-pressed', String(sfx.muted));

  // index.html?challenge=GEBETA-<seed>-<levelId> replays that exact game
  // (R-SHARE-3). A bad code is ignored — the plain game stands.
  let qs = null;
  try { qs = new URLSearchParams(window.location.search); } catch (e) { /* no URL */ }
  const ch = qs ? parseCode(qs.get('challenge') || '') : null;
  if (ch) playChallenge(ch);

  // attract after 30 s of title-screen idleness (only with no input/calls yet)
  setTimeout(() => {
    if (!G.started && !G.attract && document.visibilityState === 'visible') {
      setAttract(true);
    }
  }, 30000);

  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => {
  lastFrame = performance.now();
});

if (document.readyState === 'complete' || document.readyState === 'interactive') {
  boot();
} else {
  window.addEventListener('load', boot);
}