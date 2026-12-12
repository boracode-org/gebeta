// Canvas-made textures: carved board wood, table planks, plaster, earth floor,
// pebble speckle, soft glow and dust sprites, and the tibeb band for the HUD.
import { mulberry32 } from './engine.js';

// ---------------------------------------------------------------- noise

function makeNoise(seed) {
  const rnd = mulberry32(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; vals[i] = rnd(); }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const fade = (t) => t * t * (3 - 2 * t);
  return function (x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const a = vals[perm[perm[X] + Y]], b = vals[perm[perm[X + 1] + Y]];
    const c = vals[perm[perm[X] + Y + 1]], d = vals[perm[perm[X + 1] + Y + 1]];
    const u = fade(xf), v = fade(yf);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
}

export function fbm(n, x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * n(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- board

// layout: {hx, hz, pits:[{x,z,r}], stores:[{x,z,rx,rz}], sdf(x,z)}
// Returns {color, rough, bump} canvases that map 1:1 onto the board top.
export function boardCanvases(layout, W = 2048) {
  const H = Math.round((W * layout.hz) / layout.hx / 4) * 4;
  const n = makeNoise(11);
  const n2 = makeNoise(23);
  const col = canvas(W, H), rgh = canvas(W, H), bmp = canvas(W, H);
  const cc = col.getContext('2d'), rc = rgh.getContext('2d'), bc = bmp.getContext('2d');
  const ci = cc.createImageData(W, H), ri = rc.createImageData(W, H), bi = bc.createImageData(W, H);
  const cd = ci.data, rd = ri.data, bd = bi.data;
  const sx = (2 * layout.hx) / W, sz = (2 * layout.hz) / H;
  for (let py = 0; py < H; py++) {
    const z = py * sz - layout.hz;
    for (let px = 0; px < W; px++) {
      const x = px * sx - layout.hx;
      // Grain runs along the board's length (x). Rings are bent by low noise.
      const warp = fbm(n, x * 0.35, z * 1.4, 3) * 3.2 + n2(x * 1.7, z * 6) * 0.25;
      const ringPos = (z * 2.3 + warp) * 2.6;
      const ring = ringPos - Math.floor(ringPos);
      const late = Math.pow(ring, 5);
      const fiber = n(x * 9, z * 160) * 0.5 + n2(x * 30, z * 420) * 0.5;
      const tone = fbm(n2, x * 0.25, z * 0.9, 3);
      let r = 112 + tone * 30, g = 80 + tone * 20, b = 54 + tone * 12;
      const dark = 1 - late * 0.32 - fiber * 0.13;
      r *= dark; g *= dark; b *= dark;
      let rough = 232 + fiber * 22;
      let bump = 150 - late * 50 - fiber * 26;

      // Pits and stores: darker, smoother, oiled by hands.
      let inside = 0, rim = 0;
      for (let i = 0; i < layout.cups.length; i++) {
        const p = layout.cups[i];
        const dx = (x - p.x) / p.rx, dz = (z - p.z) / p.rz;
        const u = Math.sqrt(dx * dx + dz * dz);
        if (u < 1.35) {
          inside = Math.max(inside, 1 - smooth(0.82, 1.02, u));
          rim = Math.max(rim, Math.exp(-((u - 1.05) * (u - 1.05)) / 0.012));
        }
      }
      if (inside > 0) {
        const k = 1 - inside * 0.42;
        r = r * k + inside * 6; g = g * k; b = b * k * 0.92;
        rough = rough * (1 - inside) + 165 * inside;
        bump = bump * (1 - inside) + 140 * inside;
      }
      if (rim > 0) {
        const k = 1 + rim * 0.16;
        r *= k; g *= k; b *= k;
        rough -= rim * 35;
      }
      // Worn edges and the polished patches where hands reach in.
      const sd = layout.sdf(x, z);
      const edge = smooth(-0.18, -0.02, sd);
      let reach = 0;
      for (let i = 0; i < 12; i++) {
        const p = layout.cups[i];
        const dx = x - p.x;
        const edgeZ = p.z > 0 ? layout.hz : -layout.hz;
        const dz = z - (p.z + edgeZ) / 2;
        reach += Math.exp(-(dx * dx) / 0.06 - (dz * dz) / 0.05);
      }
      reach = clamp(reach, 0, 1);
      const lift = 1 + edge * 0.14 + reach * 0.1;
      r *= lift; g *= lift; b *= lift;
      rough -= reach * 30 + edge * 25;

      const o = (py * W + px) * 4;
      cd[o] = clamp(r, 0, 255); cd[o + 1] = clamp(g, 0, 255); cd[o + 2] = clamp(b, 0, 255); cd[o + 3] = 255;
      rd[o] = rd[o + 1] = rd[o + 2] = clamp(rough, 0, 255); rd[o + 3] = 255;
      bd[o] = bd[o + 1] = bd[o + 2] = clamp(bump, 0, 255); bd[o + 3] = 255;
    }
  }
  cc.putImageData(ci, 0, 0);
  rc.putImageData(ri, 0, 0);
  bc.putImageData(bi, 0, 0);

  // Adze tool marks: shallow scallops across the grain on the flat top.
  const rnd = mulberry32(77);
  const toPx = (x, z) => [((x + layout.hx) / (2 * layout.hx)) * W, ((z + layout.hz) / (2 * layout.hz)) * H];
  for (let i = 0; i < 1100; i++) {
    const x = (rnd() * 2 - 1) * layout.hx * 0.98;
    const z = (rnd() * 2 - 1) * layout.hz * 0.96;
    let skip = false;
    for (const p of layout.cups) {
      const dx = (x - p.x) / p.rx, dz = (z - p.z) / p.rz;
      if (dx * dx + dz * dz < 1.1) { skip = true; break; }
    }
    if (skip || layout.sdf(x, z) > -0.03) continue;
    const [px, py] = toPx(x, z);
    const len = (0.12 + rnd() * 0.2) / (2 * layout.hx) * W;
    const wid = len * (0.35 + rnd() * 0.2);
    const ang = Math.PI / 2 + (rnd() - 0.5) * 0.9;
    for (const [ctx, a, shade] of [[cc, 0.1, '40,20,8'], [bc, 0.3, '0,0,0']]) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.scale(1, wid / len);
      const gr = ctx.createRadialGradient(-len * 0.25, 0, 0, 0, 0, len);
      gr.addColorStop(0, `rgba(${shade},${a})`);
      gr.addColorStop(0.7, `rgba(${shade},${a * 0.4})`);
      gr.addColorStop(1, `rgba(${shade},0)`);
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(0, 0, len, 0, Math.PI * 2);
      ctx.fill();
      // the hard ridge where the stroke stopped
      ctx.strokeStyle = ctx === bc ? 'rgba(255,255,255,0.18)' : 'rgba(255,230,200,0.05)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, len * 0.96, -0.9, 0.9);
      ctx.stroke();
      ctx.restore();
    }
  }
  // A few drying checks (small cracks) along the grain near the ends.
  for (let i = 0; i < 14; i++) {
    const x = (rnd() < 0.5 ? -1 : 1) * layout.hx * (0.8 + rnd() * 0.18);
    const z = (rnd() * 2 - 1) * layout.hz * 0.8;
    const [px, py] = toPx(x, z);
    const len = (0.1 + rnd() * 0.25) / (2 * layout.hx) * W;
    for (const [ctx, s] of [[cc, 'rgba(30,14,6,0.55)'], [bc, 'rgba(0,0,0,0.8)']]) {
      ctx.strokeStyle = s;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px + len * 0.5, py + (rnd() - 0.5) * 3, px + len, py + (rnd() - 0.5) * 4);
      ctx.stroke();
    }
  }
  return { color: col, rough: rgh, bump: bmp };
}

// Generic plank / side-grain wood. Tiles along x.
export function woodCanvas(w, h, seed, base, plank = 0) {
  const n = makeNoise(seed);
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const warp = fbm(n, u * 3, v * 6, 3) * 2.5;
      const rp = (v * 9 + warp) * 2;
      const ring = Math.pow(rp - Math.floor(rp), 4);
      const fib = n(u * 60, v * 500);
      let k = 1 - ring * 0.3 - fib * 0.12 + (fbm(n, u * 2, v * 2, 2) - 0.5) * 0.25;
      if (plank) {
        const pv = (v * plank) % 1;
        if (pv < 0.025 || pv > 0.985) k *= 0.35;
        k *= 0.9 + 0.2 * n(Math.floor(v * plank) * 7.3, 3.1);
      }
      const o = (y * w + x) * 4;
      d[o] = clamp(base[0] * k, 0, 255);
      d[o + 1] = clamp(base[1] * k, 0, 255);
      d[o + 2] = clamp(base[2] * k, 0, 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Lime-washed mud plaster, with a patch of window light.
export function plasterCanvas(w, h) {
  const n = makeNoise(5);
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const m = fbm(n, u * 8, v * 8, 5);
      const k = 0.82 + m * 0.3;
      // lower wall band, darker earth plaster
      const low = v > 0.72 ? 0.72 : 1;
      const o = (y * w + x) * 4;
      d[o] = clamp(214 * k * low, 0, 255);
      d[o + 1] = clamp(184 * k * low * (low < 1 ? 0.9 : 1), 0, 255);
      d[o + 2] = clamp(146 * k * low * (low < 1 ? 0.8 : 1), 0, 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // late-afternoon light falling through a window, a skewed warm patch
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.filter = 'blur(18px)';
  ctx.fillStyle = 'rgba(120,70,20,0.55)';
  ctx.beginPath();
  ctx.moveTo(w * 0.58, h * 0.18);
  ctx.lineTo(w * 0.8, h * 0.14);
  ctx.lineTo(w * 0.86, h * 0.58);
  ctx.lineTo(w * 0.62, h * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  return c;
}

export function earthCanvas(w, h) {
  const n = makeNoise(9);
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const m = fbm(n, u * 10, v * 10, 5);
      const g = n(u * 140, v * 140);
      const k = 0.7 + m * 0.45 + (g > 0.8 ? 0.12 : 0);
      const o = (y * w + x) * 4;
      d[o] = clamp(150 * k, 0, 255);
      d[o + 1] = clamp(108 * k, 0, 255);
      d[o + 2] = clamp(72 * k, 0, 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Mottled stone surface for the pebbles (multiplied by each instance colour).
export function speckleCanvas(s = 256) {
  const n = makeNoise(31);
  const rnd = mulberry32(3);
  const c = canvas(s, s);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(s, s);
  const d = img.data;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = x / s, v = y / s;
      const k = 0.78 + fbm(n, u * 6, v * 6, 4) * 0.32 + (rnd() - 0.5) * 0.12;
      const o = (y * s + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = clamp(255 * k, 0, 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 260; i++) {
    const v = rnd() < 0.5 ? 60 : 250;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.3})`;
    ctx.beginPath();
    ctx.arc(rnd() * s, rnd() * s, 0.6 + rnd() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

export function glowCanvas(s = 128) {
  const c = canvas(s, s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.24, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return c;
}

export function softDotCanvas(s = 64) {
  const c = canvas(s, s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return c;
}

// One repeat of a tibeb band: off-white cotton with a woven strip of small
// diamonds, crosses and stepped motifs in three colours. Returns a data URL.
export function tibebDataURL() {
  const u = 4; // one woven "cell" in px
  const cols = 30, rows = 7;
  const c = canvas(cols * u, rows * u);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f3ecdc';
  ctx.fillRect(0, 0, c.width, c.height);
  const IND = '#2b3a78', WINE = '#7f2236', GOLD = '#c2902e';
  const cell = (x, y, col) => { ctx.fillStyle = col; ctx.fillRect(x * u, y * u, u, u); };
  // edge threads
  for (let x = 0; x < cols; x++) { cell(x, 0, WINE); cell(x, rows - 1, WINE); }
  // diamond (cols 0-6), cross (8-12), steps (14-22), diamond (24-28)
  const diamond = (cx, col, inner) => {
    for (let dy = -2; dy <= 2; dy++) {
      const w = 2 - Math.abs(dy);
      for (let dx = -w; dx <= w; dx++) cell(cx + dx, 3 + dy, col);
    }
    cell(cx, 3, inner);
  };
  diamond(3, IND, GOLD);
  for (let d = -2; d <= 2; d++) { cell(10 + d, 3, WINE); cell(10, 3 + d, WINE); }
  cell(10, 3, GOLD);
  for (let s = 0; s < 4; s++) { cell(14 + s * 2, 5 - s, GOLD); cell(15 + s * 2, 5 - s, GOLD); }
  for (let s = 0; s < 4; s++) { cell(14 + s * 2, 1 + s + 0, IND); }
  diamond(26, WINE, '#f3ecdc');
  return c.toDataURL();
}
