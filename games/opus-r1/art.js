// Procedural art: carved board, pebbles, room, props and canvas textures.
import * as THREE from './vendor/three.module.min.js';
import { mulberry32 } from './engine.js';

// ---------------------------------------------------------------- board layout (world units)
export const BOARD = {
  L: 8.6, W: 2.5, T: 0.42, edge: 0.1, corner: 0.16,
  pitR: 0.43, pitD: 0.25, rowZ: 0.58,
  storeX: 3.66, storeHalf: 0.62, storeR: 0.36, storeD: 0.25,
};
// Human's store at the right end (+x), the computer's at the left (-x).
export const STORE_X = [BOARD.storeX, -BOARD.storeX];

export function pitCenter(i, out) {
  if (i < 6) out.set(-2.5 + i, 0, BOARD.rowZ);
  else out.set(2.5 - (i - 6), 0, -BOARD.rowZ);
  return out;
}

// ---------------------------------------------------------------- noise
function makeNoise(seed) {
  const r = mulberry32(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; vals[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const n2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = vals[perm[X + perm[Y]]], b = vals[perm[X + 1 + perm[Y]]];
    const c = vals[perm[X + perm[Y + 1]]], d = vals[perm[X + 1 + perm[Y + 1]]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x, y, oct = 4) => {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += a * n2(x * f, y * f); f *= 2.03; a *= 0.5; }
    return s;
  };
  return { n2, fbm };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const softRelu = (g, k) => (g + Math.sqrt(g * g + k * k)) * 0.5;

// ---------------------------------------------------------------- board height field
const NZ = makeNoise(7);

// Signed distance inside the rounded board rectangle (positive inside).
function insideDist(x, z) {
  const hx = BOARD.L / 2 - BOARD.corner, hz = BOARD.W / 2 - BOARD.corner;
  const qx = Math.abs(x) - hx, qz = Math.abs(z) - hz;
  const ox = Math.max(qx, 0), oz = Math.max(qz, 0);
  const outside = Math.hypot(ox, oz) + Math.min(Math.max(qx, qz), 0);
  return BOARD.corner - outside;
}

// Bowl depth at normalised radius u (0 centre, 1 rim), with a softly rounded lip.
function bowl(u, D) { return D * Math.min(1, softRelu(1 - u * u, 0.16) / 0.96); }

function pitInfo(x, z) {
  // nearest pit (row by sign of z)
  const row = z >= 0 ? 0 : 1;
  const cz = row === 0 ? BOARD.rowZ : -BOARD.rowZ;
  const k = Math.max(0, Math.min(5, Math.round(x + 2.5)));
  const cx = -2.5 + k;
  return { dx: x - cx, dz: z - cz, row };
}

function storeInfo(x, z) {
  const cx = x >= 0 ? BOARD.storeX : -BOARD.storeX;
  const dz = Math.max(Math.abs(z) - BOARD.storeHalf, 0);
  return Math.hypot(x - cx, dz) / BOARD.storeR;
}

export function boardHeight(x, z) {
  const e = BOARD.edge;
  const d = insideDist(x, z);
  if (d < 0) return -e - 0.29;
  let h = 0;
  // hand-carved unevenness
  h += (NZ.fbm(x * 1.3 + 4, z * 1.3 + 9, 3) - 0.5) * 0.018;
  if (d < e) { const t = e - d; h += -e + Math.sqrt(Math.max(0, e * e - t * t)); }
  const p = pitInfo(x, z);
  const u = Math.hypot(p.dx, p.dz) / BOARD.pitR;
  if (u < 1.4) {
    h -= bowl(u, BOARD.pitD);
    // rim worn down on the owner's side, where hands reach in
    const side = p.row === 0 ? 1 : -1;
    const wz = p.dz - side * BOARD.pitR;
    h -= 0.028 * Math.exp(-(p.dx * p.dx * 9 + wz * wz * 40));
  }
  const s = storeInfo(x, z);
  if (s < 1.4) h -= bowl(s, BOARD.storeD);
  return h;
}

export function buildBoardGeometry(segX = 300) {
  const segZ = Math.round(segX * 0.3);
  // slightly oversized so the outermost ring of vertices drops down and forms the side walls
  const g = new THREE.PlaneGeometry(BOARD.L + 0.06, BOARD.W + 0.06, segX, segZ);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, boardHeight(x, z));
    uv.setXY(i, x / BOARD.L + 0.5, 0.5 - z / BOARD.W);
  }
  g.computeVertexNormals();
  // body below the carved top
  const s = new THREE.Shape();
  const hx = BOARD.L / 2, hz = BOARD.W / 2, r = BOARD.corner;
  s.moveTo(-hx + r, -hz);
  s.lineTo(hx - r, -hz); s.quadraticCurveTo(hx, -hz, hx, -hz + r);
  s.lineTo(hx, hz - r); s.quadraticCurveTo(hx, hz, hx - r, hz);
  s.lineTo(-hx + r, hz); s.quadraticCurveTo(-hx, hz, -hx, hz - r);
  s.lineTo(-hx, -hz + r); s.quadraticCurveTo(-hx, -hz, -hx + r, -hz);
  // the body starts below the deepest bowl so it never covers the carved top
  const bodyTop = BOARD.edge + 0.26;
  const body = new THREE.ExtrudeGeometry(s, { depth: BOARD.T - bodyTop, bevelEnabled: false, curveSegments: 6 });
  body.rotateX(Math.PI / 2);
  body.translate(0, -bodyTop, 0);
  // planar UVs for the body so the grain runs along the board
  const bp = body.attributes.position, buv = body.attributes.uv;
  for (let i = 0; i < bp.count; i++) buv.setXY(i, bp.getX(i) / BOARD.L + 0.5, (bp.getY(i) + bp.getZ(i)) / BOARD.W * 0.5 + 0.5);
  return { top: g, body };
}

// ---------------------------------------------------------------- board textures (painted in board space)
export function buildBoardTextures() {
  const W = 1600, H = Math.round(W * BOARD.W / BOARD.L);
  const col = document.createElement('canvas'); col.width = W; col.height = H;
  const rough = document.createElement('canvas'); rough.width = W; rough.height = H;
  const bump = document.createElement('canvas'); bump.width = W; bump.height = H;
  const cc = col.getContext('2d'), rc = rough.getContext('2d'), bc = bump.getContext('2d');
  const ci = cc.createImageData(W, H), ri = rc.createImageData(W, H), bi = bc.createImageData(W, H);
  const N = makeNoise(21), F = makeNoise(33);
  for (let py = 0; py < H; py++) {
    const z = (py / H - 0.5) * BOARD.W;
    for (let px = 0; px < W; px++) {
      const x = (px / W - 0.5) * BOARD.L;
      const warp = N.fbm(x * 0.35, z * 1.6, 4);
      const ring = 0.5 + 0.5 * Math.sin(z * 15 + warp * 9 + x * 0.12);
      const ringS = Math.pow(ring, 3) * 0.75;
      const fib = F.n2(x * 30, z * 260) * 0.6 + F.n2(x * 9, z * 90) * 0.4;
      const blotch = N.fbm(x * 2.2 + 30, z * 2.2, 3);
      let r = 150 - ringS * 40 + (fib - 0.5) * 26 + (blotch - 0.5) * 30;
      let g = 106 - ringS * 30 + (fib - 0.5) * 18 + (blotch - 0.5) * 20;
      let b = 70 - ringS * 20 + (fib - 0.5) * 10 + (blotch - 0.5) * 12;
      let ro = 0.84 + (fib - 0.5) * 0.08;
      let bu = 128 + (fib - 0.5) * 70 - ringS * 25;
      // pits: darker, smoother, the grain softened by years of handling
      const p = pitInfo(x, z);
      const u = Math.hypot(p.dx, p.dz) / BOARD.pitR;
      const s = storeInfo(x, z);
      const inPit = 1 - smooth(0.78, 1.05, Math.min(u, s));
      if (inPit > 0) {
        const k = 1 - 0.42 * inPit;
        const depthShade = 1 - 0.18 * inPit * (1 - Math.min(u, s));
        r = r * k * depthShade + 6 * inPit; g = g * k * depthShade; b = b * k * depthShade;
        ro = ro * (1 - inPit) + 0.48 * inPit;
        bu = bu * (1 - inPit * 0.7) + 128 * inPit * 0.7;
      }
      // burnished rim on the owner's side
      const side = p.row === 0 ? 1 : -1;
      const wz = p.dz - side * BOARD.pitR;
      const worn = Math.exp(-(p.dx * p.dx * 7 + wz * wz * 30));
      r -= worn * 22; g -= worn * 16; b -= worn * 8; ro -= worn * 0.25;
      // darker, handled board edge
      const d = insideDist(x, z);
      const edge = 1 - smooth(0, 0.16, d);
      r -= edge * 30; g -= edge * 22; b -= edge * 12; ro -= edge * 0.15;
      const o = (py * W + px) * 4;
      ci.data[o] = r; ci.data[o + 1] = g; ci.data[o + 2] = b; ci.data[o + 3] = 255;
      const rv = Math.max(0, Math.min(1, ro)) * 255;
      ri.data[o] = rv; ri.data[o + 1] = rv; ri.data[o + 2] = rv; ri.data[o + 3] = 255;
      bi.data[o] = bu; bi.data[o + 1] = bu; bi.data[o + 2] = bu; bi.data[o + 3] = 255;
    }
  }
  cc.putImageData(ci, 0, 0); rc.putImageData(ri, 0, 0); bc.putImageData(bi, 0, 0);

  // adze tool marks: shallow overlapping scallops on the flat top
  const rnd = mulberry32(99);
  const toPx = (x, z) => [(x / BOARD.L + 0.5) * W, (z / BOARD.W + 0.5) * H];
  for (let i = 0; i < 900; i++) {
    const x = (rnd() - 0.5) * BOARD.L * 0.97, z = (rnd() - 0.5) * BOARD.W * 0.95;
    const p = pitInfo(x, z);
    if (Math.hypot(p.dx, p.dz) < BOARD.pitR * 1.08 || storeInfo(x, z) < 1.1) continue;
    const [px, py] = toPx(x, z);
    const len = 14 + rnd() * 22, wid = 5 + rnd() * 6, ang = (rnd() - 0.5) * 0.5;
    for (const [ctx, light, dark] of [[cc, 'rgba(255,220,170,0.07)', 'rgba(40,20,5,0.10)'], [bc, 'rgba(255,255,255,0.18)', 'rgba(0,0,0,0.22)']]) {
      ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
      ctx.fillStyle = dark; ctx.beginPath(); ctx.ellipse(0, -wid * 0.3, len, wid, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = light; ctx.beginPath(); ctx.ellipse(0, wid * 0.3, len, wid * 0.8, 0, Math.PI, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  // faint gouge lines curving down into each bowl
  for (let i = 0; i < 12; i++) {
    const v = pitCenter(i, new THREE.Vector3());
    const [cx, cy] = toPx(v.x, v.z);
    const rp = BOARD.pitR / BOARD.L * W;
    for (let k = 0; k < 16; k++) {
      const a = rnd() * Math.PI * 2, r0 = rp * (0.15 + rnd() * 0.2), r1 = rp * (0.7 + rnd() * 0.2);
      for (const [ctx, c] of [[bc, 'rgba(0,0,0,0.07)']]) {
        ctx.strokeStyle = c; ctx.lineWidth = 1.5 + rnd() * 2;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.quadraticCurveTo(cx + Math.cos(a + 0.3) * r1 * 0.6, cy + Math.sin(a + 0.3) * r1 * 0.6, cx + Math.cos(a + 0.2) * r1, cy + Math.sin(a + 0.2) * r1);
        ctx.stroke();
      }
    }
  }
  const mk = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { map: mk(col, true), roughnessMap: mk(rough, false), bumpMap: mk(bump, false) };
}

// ---------------------------------------------------------------- generic textures
function canvasTex(w, h, paint, srgb = true, repeat = null) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

function noiseFill(ctx, w, h, seed, base, amp, sx, sy) {
  const N = makeNoise(seed);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = N.fbm(x * sx, y * sy, 5) - 0.5;
    const f = N.n2(x * 0.9, y * 0.9) - 0.5;
    const o = (y * w + x) * 4;
    img.data[o] = base[0] + n * amp + f * amp * 0.3;
    img.data[o + 1] = base[1] + n * amp * 0.85 + f * amp * 0.25;
    img.data[o + 2] = base[2] + n * amp * 0.6 + f * amp * 0.2;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

export function floorTexture() {
  const t = canvasTex(1024, 1024, (ctx, w, h) => noiseFill(ctx, w, h, 5, [124, 104, 86], 50, 0.012, 0.012));
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.repeat.set(2, 2);
  return t;
}

export function wallTexture() {
  return canvasTex(512, 256, (ctx, w, h) => {
    noiseFill(ctx, w, h, 11, [200, 178, 150], 34, 0.015, 0.03);
    // lower wall band, darker from years of brushing
    const g = ctx.createLinearGradient(0, h * 0.72, 0, h);
    g.addColorStop(0, 'rgba(90,55,30,0)'); g.addColorStop(0.15, 'rgba(110,64,36,0.55)'); g.addColorStop(1, 'rgba(90,52,30,0.65)');
    ctx.fillStyle = g; ctx.fillRect(0, h * 0.72, w, h * 0.28);
  }, true);
}

export function tableTexture() {
  return canvasTex(512, 128, (ctx, w, h) => {
    const N = makeNoise(41);
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ring = Math.pow(0.5 + 0.5 * Math.sin(y * 0.35 + N.fbm(x * 0.01, y * 0.05, 4) * 10), 2);
      const fib = N.n2(x * 0.5, y * 4);
      const o = (y * w + x) * 4;
      img.data[o] = 92 - ring * 26 + fib * 14; img.data[o + 1] = 56 - ring * 16 + fib * 9; img.data[o + 2] = 34 - ring * 10 + fib * 5; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
}

export function dustTexture() {
  return canvasTex(64, 64, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(255,240,215,0.9)'); g.addColorStop(0.4, 'rgba(240,215,180,0.35)'); g.addColorStop(1, 'rgba(230,200,160,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
  });
}

export function shadowBlobTexture() {
  return canvasTex(64, 64, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, w);
  }, false);
}

// ---------------------------------------------------------------- pebbles
// Smooth normals for a non-indexed geometry by averaging over shared positions.
function smoothNormals(g) {
  const p = g.attributes.position;
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const map = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    let a = map.get(k);
    if (!a) { a = [0, 0, 0]; map.set(k, a); }
    a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i);
  }
  for (let i = 0; i < p.count; i++) {
    const a = map.get(key(i));
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l);
  }
}

export const PEBBLE_R = 0.085;

export function pebbleGeometry(seed) {
  const r = mulberry32(seed);
  const g = new THREE.IcosahedronGeometry(1, 3);
  const waves = [];
  for (let k = 0; k < 7; k++) {
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1);
    waves.push([Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th), 1.2 + r() * 3.2, r() * 6.28, (0.05 + r() * 0.06) / (1 + k * 0.35)]);
  }
  const sx = 1.0 + r() * 0.3, sy = 0.62 + r() * 0.18, sz = 0.82 + r() * 0.2;
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let d = 1;
    for (const w of waves) d += w[5] * Math.sin((x * w[0] + y * w[1] + z * w[2]) * w[3] + w[4]);
    // fine grit
    d += 0.012 * Math.sin(x * 23 + y * 17) * Math.sin(z * 19 - y * 11);
    // a flattened face here and there, like a river stone
    const fx = Math.max(0, y - 0.55) * 0.5;
    pos.setXYZ(i, x * d * sx, (y * d - fx) * sy, z * d * sz);
    const sp = 0.86 + 0.14 * Math.sin(x * 31 + z * 27) * Math.sin(y * 29 + x * 7);
    colors[i * 3] = sp; colors[i * 3 + 1] = sp; colors[i * 3 + 2] = sp;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  smoothNormals(g);
  g.scale(PEBBLE_R, PEBBLE_R, PEBBLE_R);
  return g;
}

export const PEBBLE_TONES = [0xb3ab9f, 0x8c7560, 0xc4ad8a, 0x87817a, 0xb59472, 0xa39a8a, 0xd0c0a6, 0x7a6b5d];

// ---------------------------------------------------------------- resting slots: a little gravity pile
// `inside(x,z)` → floor height or null. Returns an array of THREE.Vector3 (centre positions).
export function pileSlots(count, seed, inside, sample) {
  const r = mulberry32(seed);
  const D = PEBBLE_R * 2.15, RS = PEBBLE_R * 0.66;
  const out = [];
  for (let k = 0; k < count; k++) {
    let best = null;
    for (let c = 0; c < 40; c++) {
      const [x, z] = sample(r);
      const fl = inside(x, z);
      if (fl === null) continue;
      let y = fl + RS;
      for (const q of out) {
        const dx = q.x - x, dz = q.z - z, h2 = dx * dx + dz * dz;
        if (h2 < D * D) y = Math.max(y, q.y + Math.sqrt(D * D - h2) * 0.8);
      }
      // prefer low spots, then near the centre
      const score = y + (x * x + z * z) * 0.02;
      if (!best || score < best.s) best = { x, y, z, s: score };
    }
    out.push(new THREE.Vector3(best.x, best.y, best.z));
  }
  return out;
}

export function pitSlots(i, n) {
  const c = pitCenter(i, new THREE.Vector3());
  const R = BOARD.pitR * 0.78;
  const slots = pileSlots(n, 1000 + i * 17, (x, z) => {
    const d = Math.hypot(x, z);
    return d > R ? null : boardHeight(c.x + x, c.z + z);
  }, (r) => { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R; return [Math.cos(a) * d, Math.sin(a) * d]; });
  for (const s of slots) { s.x += c.x; s.z += c.z; }
  return slots;
}

export function storeSlots(p, n) {
  const cx = STORE_X[p];
  const R = BOARD.storeR * 0.8, half = BOARD.storeHalf;
  const slots = pileSlots(n, 5000 + p * 31, (x, z) => {
    const dz = Math.max(Math.abs(z) - half, 0);
    return Math.hypot(x, dz) > R ? null : boardHeight(cx + x, z);
  }, (r) => [(r() * 2 - 1) * R, (r() * 2 - 1) * (half + R)]);
  for (const s of slots) s.x += cx;
  return slots;
}

// ---------------------------------------------------------------- setting and props
export function buildTable(mat) {
  const g = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.22, 3.9), mat);
  top.position.y = -0.11; g.add(top);
  const apron = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.5, 3.5), mat);
  apron.position.y = -0.45; g.add(apron);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.9, 0.34), mat);
    leg.position.set(sx * 4.75, -0.55, sz * 1.65); g.add(leg);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g; // top surface at y = 0, floor at y = -1.0
}

export function buildJebena() {
  const clay = new THREE.MeshStandardMaterial({ color: 0x2b211c, roughness: 0.82 });
  const g = new THREE.Group();
  const prof = [];
  const pts = [[0, 0], [0.32, 0.02], [0.52, 0.18], [0.6, 0.42], [0.55, 0.66], [0.38, 0.86], [0.17, 1.0], [0.13, 1.15], [0.12, 1.5], [0.15, 1.62], [0.17, 1.66]];
  for (const [x, y] of pts) prof.push(new THREE.Vector2(x, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), clay);
  g.add(body);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, 0.6, 10), clay);
  spout.position.set(0.48, 0.85, 0); spout.rotation.z = -0.75; g.add(spout);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 8, 18, Math.PI * 1.1), clay);
  handle.position.set(-0.32, 0.95, 0); handle.rotation.z = Math.PI * 0.55; g.add(handle);
  // a little straw stopper
  const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.07, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0xb59a68, roughness: 1 }));
  plug.position.y = 1.7; g.add(plug);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

export function buildCups() {
  const g = new THREE.Group();
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.86, 0.06, 32), new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.7 }));
  tray.position.y = 0.03; g.add(tray);
  const prof = [[0, 0], [0.07, 0], [0.09, 0.02], [0.12, 0.08], [0.15, 0.2], [0.145, 0.205], [0.13, 0.2], [0.1, 0.08], [0, 0.03]].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(prof, 20);
  const porcelain = new THREE.MeshStandardMaterial({ color: 0xf1ebe0, roughness: 0.45 });
  const band = new THREE.MeshStandardMaterial({ color: 0x2f4f7a, roughness: 0.5 });
  const spots = [[-0.4, -0.25], [0, -0.35], [0.4, -0.22], [-0.25, 0.15], [0.15, 0.2], [0.5, 0.25]];
  for (const [x, z] of spots) {
    const c = new THREE.Mesh(geo, porcelain); c.position.set(x, 0.06, z); g.add(c);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.147, 0.008, 4, 20), band);
    rim.rotation.x = Math.PI / 2; rim.position.set(x, 0.06 + 0.185, z); g.add(rim);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// Fresh grass strewn on the floor, as for a coffee ceremony.
export function buildGrass(count, area, avoid) {
  const blade = new THREE.PlaneGeometry(0.035, 0.9, 1, 5);
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const t = (y + 0.45) / 0.9;
    p.setX(i, p.getX(i) * (1 - t * 0.85));
    p.setZ(i, Math.sin(t * 2.2) * 0.07);
  }
  blade.rotateX(-Math.PI / 2);
  blade.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(blade, mat, count);
  const r = mulberry32(77);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  let n = 0;
  while (n < count) {
    const x = (r() * 2 - 1) * area[0], z = (r() * 2 - 1) * area[1];
    if (avoid(x, z)) continue;
    e.set((r() - 0.5) * 0.12, r() * Math.PI * 2, (r() - 0.5) * 0.3);
    q.setFromEuler(e);
    v.set(x, 0.006 + r() * 0.02, z);
    const k = 0.7 + r() * 0.7; s.set(k, 1, k);
    m.compose(v, q, s);
    mesh.setMatrixAt(n, m);
    c.setHSL(0.26 + r() * 0.06, 0.38 + r() * 0.2, 0.22 + r() * 0.14);
    mesh.setColorAt(n, c);
    n++;
  }
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------- tibeb band (UI frame), as a data URL
export function tibebDataURL() {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 24;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f3ede0'; ctx.fillRect(0, 0, 96, 24);
  const red = '#a8322d', blue = '#24467a', gold = '#c7973a';
  const px = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };
  // borders
  px(0, 2, 96, 2, red); px(0, 20, 96, 2, red);
  // stepped diamonds alternating with small crosses
  for (let k = 0; k < 2; k++) {
    const ox = k * 48;
    const cx = ox + 14, cy = 12;
    for (let s = 0; s < 4; s++) {
      const w = (4 - s) * 4 - 2;
      px(cx - w / 2, cy - s * 2 - 1, w, 2, s % 2 ? gold : blue);
      px(cx - w / 2, cy + s * 2 - 1, w, 2, s % 2 ? gold : blue);
    }
    px(cx - 1, cy - 1, 2, 2, red);
    const xx = ox + 36;
    px(xx - 1, cy - 5, 2, 10, red); px(xx - 5, cy - 1, 10, 2, red);
    px(xx - 1, cy - 1, 2, 2, gold);
    px(ox + 25, cy - 1, 2, 2, blue); px(ox + 46, cy - 1, 2, 2, blue);
  }
  return c.toDataURL();
}
