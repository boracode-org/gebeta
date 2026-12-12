// Procedural canvas textures: everything is drawn in code.
import * as THREE from './vendor/three.module.min.js';

function hash(ix, iy, s) {
  let h = (ix * 374761393 + iy * 668265263 + s * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function rng(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

/* Carved wood: long grain with rings, knots, adze/chisel tool marks. Returns {map, bump}. */
export function makeWood(opts) {
  const o = Object.assign({ w: 1024, h: 512, base: [138, 84, 44], dark: [70, 38, 18], seed: 3, marks: 260, ring: 0.045 }, opts);
  const c = canvas(o.w, o.h), g = c.getContext('2d');
  const img = g.createImageData(o.w, o.h);
  const d = img.data;
  for (let y = 0; y < o.h; y++) {
    for (let x = 0; x < o.w; x++) {
      const warp = vnoise(x * 0.004, y * 0.02, o.seed) * 6 + vnoise(x * 0.02, y * 0.05, o.seed + 1) * 1.2;
      const ring = Math.sin(y * o.ring + warp * 2.2 + Math.sin(x * 0.003 + o.seed) * 1.5);
      const fine = vnoise(x * 0.05, y * 0.9, o.seed + 2);
      const blot = vnoise(x * 0.006, y * 0.012, o.seed + 5);
      let t = 0.5 + ring * 0.22 + (fine - 0.5) * 0.35 + (blot - 0.5) * 0.35;
      t = Math.max(0, Math.min(1, t));
      const i = (y * o.w + x) * 4;
      d[i] = o.dark[0] + (o.base[0] - o.dark[0]) * t;
      d[i + 1] = o.dark[1] + (o.base[1] - o.dark[1]) * t;
      d[i + 2] = o.dark[2] + (o.base[2] - o.dark[2]) * t;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const r = rng(o.seed * 77 + 5);
  // knots
  for (let k = 0; k < 3; k++) {
    const kx = r() * o.w, ky = r() * o.h, kr = 10 + r() * 16;
    for (let j = 5; j > 0; j--) {
      g.strokeStyle = `rgba(40,20,8,${0.10 + (5 - j) * 0.04})`;
      g.lineWidth = 1.4;
      g.beginPath(); g.ellipse(kx, ky, kr * j * 0.4 * 2.2, kr * j * 0.4, 0, 0, Math.PI * 2); g.stroke();
    }
  }
  // tool marks: short curved chisel/adze strokes, lighter on one side, darker on the other
  for (let k = 0; k < o.marks; k++) {
    const x = r() * o.w, y = r() * o.h, len = 14 + r() * 40, ang = (r() - 0.5) * 0.7 + (r() < 0.3 ? 1.1 : 0);
    g.lineWidth = 1 + r() * 2;
    g.strokeStyle = `rgba(255,214,160,${0.05 + r() * 0.07})`;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5 + 3, x + Math.cos(ang) * len, y + Math.sin(ang) * len); g.stroke();
    g.strokeStyle = `rgba(30,14,4,${0.06 + r() * 0.08})`;
    g.beginPath(); g.moveTo(x, y + 2); g.quadraticCurveTo(x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5 + 5, x + Math.cos(ang) * len, y + Math.sin(ang) * len + 2); g.stroke();
  }
  // fine dark grain hairlines
  for (let k = 0; k < 160; k++) {
    const y = r() * o.h, x = r() * o.w, len = 80 + r() * 300;
    g.strokeStyle = `rgba(30,14,4,${0.05 + r() * 0.08})`;
    g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(x, y);
    for (let s = 1; s <= 6; s++) g.lineTo(x + len * s / 6, y + Math.sin(s + k) * 1.5 + (vnoise(s, k, 9) - 0.5) * 3);
    g.stroke();
  }
  const map = tex(c, true);
  const bump = new THREE.CanvasTexture(c);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

/* Coiled-straw weave for the mesob-style store baskets. */
export function makeBasket() {
  const w = 512, h = 256, c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#c8a463'; g.fillRect(0, 0, w, h);
  const r = rng(41);
  const rows = 26, rh = h / rows;
  for (let j = 0; j < rows; j++) {
    const y = j * rh;
    const band = (j % 9 >= 3 && j % 9 <= 5);
    const cw = 16;
    for (let x = 0; x < w; x += cw) {
      const off = (j % 2) * cw / 2;
      let col;
      if (band) {
        const diamond = Math.abs(((x / cw + j) % 4) - 2) < 1;
        col = diamond ? '#2f3a63' : '#a8532f';
      } else {
        const s = 150 + r() * 50;
        col = `rgb(${s + 30},${s - 10},${s - 70})`;
      }
      g.fillStyle = col;
      g.fillRect(x + off + 1, y + 1, cw - 2, rh - 2);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(x + off + 1, y + rh - 3, cw - 2, 2);
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.fillRect(x + off + 1, y + 1, cw - 2, 1.5);
    }
  }
  const t = tex(c, true);
  const bump = new THREE.CanvasTexture(c);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map: t, bump };
}

/* Packed earth with scattered grit. */
export function makeFloor() {
  const w = 512, c = canvas(w, w), g = c.getContext('2d');
  const img = g.createImageData(w, w), d = img.data;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const n = vnoise(x * 0.012, y * 0.012, 11) * 0.5 + vnoise(x * 0.05, y * 0.05, 12) * 0.3 + vnoise(x * 0.3, y * 0.3, 13) * 0.2;
    const i = (y * w + x) * 4;
    d[i] = 110 + n * 70; d[i + 1] = 78 + n * 50; d[i + 2] = 52 + n * 34; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const r = rng(8);
  for (let k = 0; k < 700; k++) {
    g.fillStyle = r() < 0.5 ? 'rgba(40,26,14,0.25)' : 'rgba(210,180,140,0.22)';
    g.beginPath(); g.arc(r() * w, r() * w, 0.6 + r() * 1.8, 0, 7); g.fill();
  }
  return tex(c, true);
}

/* Speckled stone / dried-seed skin (colour comes per instance). */
export function makeSeedTex() {
  const w = 128, c = canvas(w, w), g = c.getContext('2d');
  const img = g.createImageData(w, w), d = img.data;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const n = vnoise(x * 0.09, y * 0.09, 21) * 0.5 + vnoise(x * 0.4, y * 0.4, 22) * 0.5;
    const v = 170 + n * 85;
    const i = (y * w + x) * 4;
    d[i] = v; d[i + 1] = v * 0.97; d[i + 2] = v * 0.93; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const r = rng(5);
  for (let k = 0; k < 160; k++) {
    g.fillStyle = r() < 0.6 ? 'rgba(40,30,20,0.35)' : 'rgba(255,248,230,0.35)';
    g.fillRect(r() * w, r() * w, 1 + r() * 2, 1 + r() * 2);
  }
  const t = tex(c, true);
  const bump = new THREE.CanvasTexture(c);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map: t, bump };
}

export function makeSoftDot(color) {
  const c = canvas(64, 64), g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function makeCloth() {
  const w = 128, c = canvas(w, w), g = c.getContext('2d');
  g.fillStyle = '#efe6d2'; g.fillRect(0, 0, w, w);
  for (let i = 0; i < w; i += 2) {
    g.fillStyle = 'rgba(120,100,70,0.10)'; g.fillRect(i, 0, 1, w); g.fillRect(0, i, w, 1);
  }
  return tex(c, true);
}

/* Tibeb: woven border of small diamonds, crosses and steps on off-white cotton. Returns a data URL tile. */
export function tibebDataURL() {
  const H = 48, W = 192, c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#f1e8d4'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < H; i += 2) { g.fillStyle = 'rgba(110,90,60,0.07)'; g.fillRect(0, i, W, 1); }
  const INDIGO = '#2c3a66', RUST = '#a4502e', OCHRE = '#c79a3b', INK = '#2a2420';
  // edge stripes
  g.fillStyle = INDIGO; g.fillRect(0, 2, W, 3); g.fillRect(0, H - 5, W, 3);
  g.fillStyle = RUST; g.fillRect(0, 7, W, 2); g.fillRect(0, H - 9, W, 2);
  const cy = H / 2, u = 6;
  // repeating motif every 48px: diamond, cross, steps, diamond
  for (let rep = 0; rep < W / 48; rep++) {
    const x0 = rep * 48;
    // diamond with inner diamond
    const dx = x0 + 8;
    g.fillStyle = INDIGO; diamond(g, dx, cy, 9);
    g.fillStyle = '#f1e8d4'; diamond(g, dx, cy, 5);
    g.fillStyle = RUST; diamond(g, dx, cy, 2.4);
    // cross
    const cx = x0 + 24;
    g.fillStyle = OCHRE;
    g.fillRect(cx - 1.5, cy - 7, 3, 14); g.fillRect(cx - 7, cy - 1.5, 14, 3);
    g.fillStyle = INK; g.fillRect(cx - 1.5, cy - 1.5, 3, 3);
    // steps
    const sx = x0 + 34;
    g.fillStyle = RUST;
    for (let s = 0; s < 4; s++) g.fillRect(sx + s * 3.5, cy + 6 - s * 4, 3.5, 3);
    g.fillStyle = INDIGO;
    for (let s = 0; s < 4; s++) g.fillRect(sx + s * 3.5, cy - 9 + s * 4, 3.5, 3);
  }
  return c.toDataURL('image/png');
}
function diamond(g, x, y, r) {
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fill();
}

export { vnoise, rng };
