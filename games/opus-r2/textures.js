// Procedural canvas textures: carved wood, woven basket, clay, earthen floor with grass, plaster wall,
// pebble speckle, glow and dust sprites, and the tibeb band for the UI.
import { mulberry32 } from './ai.js';

// ---- value noise ---------------------------------------------------------
export function makeNoise(seed) {
  const rng = mulberry32(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; vals[i] = rng(); }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const fade = t => t * t * (3 - 2 * t);
  function n2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const a = vals[perm[X + perm[Y]]], b = vals[perm[X + 1 + perm[Y]]];
    const c = vals[perm[X + perm[Y + 1]]], d = vals[perm[X + 1 + perm[Y + 1]]];
    const u = fade(xf), v = fade(yf);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; // 0..1
  }
  function fbm(x, y, oct = 4) {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) { s += amp * n2(x * f, y * f); norm += amp; amp *= 0.5; f *= 2.03; }
    return s / norm;
  }
  function n3(x, y, z) { // cheap 3D from two 2D slices
    return 0.5 * (n2(x + z * 1.7, y - z * 0.9) + n2(y * 1.3 - z, x * 0.7 + z * 1.1));
  }
  return { n2, fbm, n3 };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// ---- carved board -------------------------------------------------------
// `geo` gives W, D (world units) and pits [{x, z}], R (pit radius). Canvas row 0 is the far edge.
export function boardTextures(geo, seed) {
  const N = makeNoise(seed);
  const rng = mulberry32(seed * 3 + 7);
  const Wp = 1024, Hp = Math.round(1024 * geo.D / geo.W);
  const cMap = canvas(Wp, Hp), cBump = canvas(Wp, Hp), cRough = canvas(Wp, Hp);
  const gM = cMap.getContext('2d'), gB = cBump.getContext('2d'), gR = cRough.getContext('2d');
  const iM = gM.createImageData(Wp, Hp), iB = gB.createImageData(Wp, Hp), iR = gR.createImageData(Wp, Hp);
  const R = geo.R;
  for (let py = 0; py < Hp; py++) {
    const z = (py + 0.5) / Hp * geo.D - geo.D / 2;
    for (let px = 0; px < Wp; px++) {
      const x = (px + 0.5) / Wp * geo.W - geo.W / 2;
      // grain runs along x: growth rings warped by low noise, plus fine fibre streaks
      const warp = N.fbm(x * 0.35, z * 1.4, 3) * 3.2;
      const ring = z * 5.5 + warp + Math.sin(x * 0.4) * 0.3;
      let g = ring - Math.floor(ring);
      g = Math.pow(smooth(0.0, 0.55, g) * (1 - smooth(0.7, 1.0, g)), 0.8);
      const fibre = N.n2(x * 1.2, z * 90) * 0.5 + N.n2(x * 3, z * 160) * 0.5;
      const blot = N.fbm(x * 0.8 + 11, z * 0.8, 3);
      let t = 0.55 * g + 0.3 * fibre + 0.35 * (blot - 0.5);
      // nearest pit
      let sMin = 9;
      for (let k = 0; k < geo.pits.length; k++) {
        const dx = x - geo.pits[k].x, dz = z - geo.pits[k].z;
        const s = Math.sqrt(dx * dx + dz * dz) / R;
        if (s < sMin) sMin = s;
      }
      const inside = 1 - smooth(0.82, 1.0, sMin);
      const rimWear = smooth(0.8, 0.98, sMin) * (1 - smooth(1.0, 1.35, sMin));
      // colours: wanza-like warm brown
      let r = 128 - 48 * t, gg = 80 - 32 * t, b = 46 - 20 * t;
      // inside the bowls: darker, handled smooth, less grain contrast
      const dark = 0.62 + 0.38 * (1 - inside);
      r = r * dark + inside * 6; gg = gg * dark; b = b * dark;
      // worn, lighter rims and the long near edge where hands reach
      const edgeNear = smooth(geo.D / 2 - 0.35, geo.D / 2 - 0.02, z) * (0.6 + 0.4 * N.n2(x * 2, 3));
      const wear = rimWear * 0.22 + edgeNear * 0.12;
      r += wear * 70; gg += wear * 45; b += wear * 26;
      const o = (py * Wp + px) * 4;
      iM.data[o] = clamp(r, 0, 255); iM.data[o + 1] = clamp(gg, 0, 255); iM.data[o + 2] = clamp(b, 0, 255); iM.data[o + 3] = 255;
      // bump: fibres everywhere outside the bowls, damped inside
      const bump = 128 + (fibre - 0.5) * 26 * (1 - inside * 0.8) + (g - 0.5) * 10 * (1 - inside);
      iB.data[o] = iB.data[o + 1] = iB.data[o + 2] = clamp(bump, 0, 255); iB.data[o + 3] = 255;
      const rough = 225 - inside * 85 - rimWear * 50 + (fibre - 0.5) * 20;
      iR.data[o] = iR.data[o + 1] = iR.data[o + 2] = clamp(rough, 0, 255); iR.data[o + 3] = 255;
    }
  }
  gM.putImageData(iM, 0, 0);
  gB.putImageData(iB, 0, 0);
  gR.putImageData(iR, 0, 0);

  // adze marks: shallow scalloped facets on the flat top, avoiding the bowls
  const toPx = (x, z) => [(x + geo.W / 2) / geo.W * Wp, (z + geo.D / 2) / geo.D * Hp];
  const nearPit = (x, z, f) => geo.pits.some(p => Math.hypot(x - p.x, z - p.z) < R * f);
  for (let k = 0; k < 520; k++) {
    const x = (rng() - 0.5) * geo.W * 0.98, z = (rng() - 0.5) * geo.D * 0.98;
    if (nearPit(x, z, 1.08)) continue;
    const [px, py] = toPx(x, z);
    const len = 18 + rng() * 34, wid = 7 + rng() * 9, ang = (rng() - 0.5) * 0.7;
    for (const [g, light, dark, a] of [[gB, 'rgba(255,255,255,0.0)', 'rgba(0,0,0,0.26)', 1], [gM, 'rgba(255,220,170,0.0)', 'rgba(40,20,8,0.12)', 1]]) {
      g.save();
      g.translate(px, py); g.rotate(ang); g.scale(1, wid / len);
      const gr = g.createRadialGradient(-len * 0.15, 0, 0, 0, 0, len / 2);
      gr.addColorStop(0, dark); gr.addColorStop(0.75, dark.replace(/[\d.]+\)$/, '0.05)')); gr.addColorStop(1, light);
      g.globalAlpha = a;
      g.fillStyle = gr;
      g.beginPath(); g.arc(0, 0, len / 2, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
  // gouge rings inside each bowl, very faint, and a few nicks on the rims
  for (const p of geo.pits) {
    const [px, py] = toPx(p.x, p.z);
    const rp = R / geo.W * Wp;
    for (let k = 0; k < 7; k++) {
      gB.strokeStyle = `rgba(0,0,0,${0.05 + rng() * 0.05})`;
      gB.lineWidth = 2 + rng() * 2;
      gB.beginPath();
      gB.ellipse(px, py, rp * (0.25 + k * 0.1), rp * (0.25 + k * 0.1) * (Hp / geo.D) / (Wp / geo.W), 0, rng() * 6, rng() * 6 + 3);
      gB.stroke();
    }
    for (let k = 0; k < 3; k++) {
      const a = rng() * Math.PI * 2;
      gM.fillStyle = 'rgba(30,14,6,0.25)';
      gM.beginPath();
      gM.ellipse(px + Math.cos(a) * rp * 1.02, py + Math.sin(a) * rp * 1.02, 3 + rng() * 4, 1.5, a, 0, Math.PI * 2);
      gM.fill();
    }
  }
  return { map: cMap, bump: cBump, rough: cRough };
}

// End grain / side planks of the board, and the low table top.
export function plankTexture(seed, base, w = 1024, h = 512, planks = 4) {
  const N = makeNoise(seed);
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const plank = Math.floor(y / h * planks);
    const py = (y / h * planks) - plank;
    for (let x = 0; x < w; x++) {
      const u = x / w * 6, v = y / h * planks * 3;
      const warp = N.fbm(u * 0.5 + plank * 7, v * 0.6, 3) * 2.5;
      let ring = (v * 2.2 + warp + plank * 3.1);
      ring = ring - Math.floor(ring);
      const fibre = N.n2(u * 2, v * 40 + plank * 50);
      const t = 0.45 * smooth(0.2, 0.6, ring) * (1 - smooth(0.7, 1, ring)) + 0.35 * fibre + 0.2 * N.fbm(u + plank * 3, v, 2);
      const seam = py < 0.012 || py > 0.988 ? 0.45 : 1;
      const tone = 1 + (N.n2(plank * 13.1, 0.5) - 0.5) * 0.25;
      const o = (y * w + x) * 4;
      img.data[o] = clamp((base[0] - 40 * t) * seam * tone, 0, 255);
      img.data[o + 1] = clamp((base[1] - 28 * t) * seam * tone, 0, 255);
      img.data[o + 2] = clamp((base[2] - 18 * t) * seam * tone, 0, 255);
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Packed earth floor strewn with fresh cut grass, as for a coffee ceremony.
export function floorTexture(seed) {
  const N = makeNoise(seed);
  const rng = mulberry32(seed + 99);
  const w = 1024, h = 1024;
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = N.fbm(x / 90, y / 90, 4), f = N.n2(x / 6, y / 6);
    const o = (y * w + x) * 4;
    img.data[o] = 128 + n * 46 + f * 12;
    img.data[o + 1] = 86 + n * 32 + f * 9;
    img.data[o + 2] = 58 + n * 22 + f * 6;
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.lineCap = 'round';
  for (let k = 0; k < 900; k++) {
    const x = rng() * w, y = rng() * h, len = 40 + rng() * 110, a = rng() * Math.PI * 2;
    const fresh = rng();
    const col = fresh < 0.75
      ? `rgba(${70 + rng() * 40},${105 + rng() * 40},${40 + rng() * 25},0.9)`
      : `rgba(${150 + rng() * 40},${140 + rng() * 30},${80 + rng() * 20},0.85)`;
    g.strokeStyle = col;
    g.lineWidth = 1.5 + rng() * 2.5;
    g.beginPath();
    g.moveTo(x, y);
    const bend = (rng() - 0.5) * 0.6;
    g.quadraticCurveTo(x + Math.cos(a + bend) * len * 0.5, y + Math.sin(a + bend) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  return c;
}

// Lime-washed mud plaster.
export function wallTexture(seed) {
  const N = makeNoise(seed);
  const w = 512, h = 512;
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = N.fbm(x / 60, y / 60, 5), f = N.n2(x / 4, y / 4);
    const lower = y > h * 0.62 ? 1 : 0; // darker earthen skirting band
    const o = (y * w + x) * 4;
    img.data[o] = lower ? 120 + n * 30 : 214 + n * 26 + f * 6;
    img.data[o + 1] = lower ? 78 + n * 20 : 190 + n * 22 + f * 5;
    img.data[o + 2] = lower ? 52 + n * 14 : 150 + n * 18 + f * 4;
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Coiled basketry in natural straw with deep red and indigo triangles (mesob style).
export function basketTexture(seed) {
  const rng = mulberry32(seed);
  const w = 512, h = 256, rows = 18, cols = 40;
  const c = canvas(w, h), g = c.getContext('2d');
  const rh = h / rows, cw = w / cols;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      // pattern band: rows 4..11 carry stepped triangles
      let col = [196, 160, 102];
      const band = r - 4;
      if (band >= 0 && band < 8) {
        const tri = Math.abs(((k % 8) - 3.5)) * 2 <= band;
        if (tri) col = (Math.floor(k / 8) % 2) ? [118, 34, 38] : [44, 46, 78];
      }
      if (r === 2 || r === 13) col = [118, 34, 38];
      const j = (rng() - 0.5) * 18;
      const gr = g.createLinearGradient(0, r * rh, 0, r * rh + rh);
      gr.addColorStop(0, `rgb(${col[0] * 0.62 + j},${col[1] * 0.62 + j},${col[2] * 0.62 + j})`);
      gr.addColorStop(0.45, `rgb(${col[0] + j},${col[1] + j},${col[2] + j})`);
      gr.addColorStop(1, `rgb(${col[0] * 0.55 + j},${col[1] * 0.55 + j},${col[2] * 0.55 + j})`);
      g.fillStyle = gr;
      g.fillRect(k * cw, r * rh, cw + 1, rh + 1);
      // stitch
      g.strokeStyle = 'rgba(40,25,10,0.35)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(k * cw + 2, r * rh + 2);
      g.lineTo(k * cw + cw - 3, r * rh + rh - 2);
      g.stroke();
    }
  }
  return c;
}

// Burnished black clay for the jebena and cups.
export function clayTexture(seed, base) {
  const N = makeNoise(seed);
  const w = 256, h = 256;
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = N.fbm(x / 30, y / 30, 4), f = N.n2(x / 3, y / 3);
    const o = (y * w + x) * 4;
    img.data[o] = base[0] + n * 30 + f * 8;
    img.data[o + 1] = base[1] + n * 22 + f * 6;
    img.data[o + 2] = base[2] + n * 16 + f * 5;
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Grey speckle, tinted per pebble by instance colour.
export function pebbleTexture(seed) {
  const N = makeNoise(seed);
  const rng = mulberry32(seed);
  const w = 256, h = 128;
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = N.fbm(x / 22, y / 22, 4), f = N.n2(x / 2.2, y / 2.2);
    const v = 175 + n * 70 + (f - 0.5) * 40;
    const o = (y * w + x) * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = clamp(v, 0, 255);
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 260; k++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(40,36,30,0.45)' : 'rgba(255,250,235,0.35)';
    g.fillRect(rng() * w, rng() * h, 1 + rng() * 1.5, 1 + rng() * 1.5);
  }
  return c;
}

export function glowTexture() {
  const s = 128, c = canvas(s, s), g = c.getContext('2d');
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.0)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.10)');
  gr.addColorStop(0.78, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.88, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
  return c;
}

export function softDotTexture() {
  const s = 64, c = canvas(s, s), g = c.getContext('2d');
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);
  return c;
}

// One thin tibeb band: small diamonds, crosses and steps on off-white cotton.
export function tibebDataURL() {
  const h = 18, unit = 24, w = unit * 8;
  const c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#f1eadb';
  g.fillRect(0, 0, w, h);
  const indigo = '#2f3a6b', madder = '#8c2a2f', gold = '#b8892c', ink = '#2a211b';
  g.fillStyle = ink;
  g.fillRect(0, 1, w, 1);
  g.fillRect(0, h - 2, w, 1);
  for (let k = 0; k < 8; k++) {
    const cx = k * unit + unit / 2, cy = h / 2;
    if (k % 2 === 0) {
      // diamond with a stepped outline
      g.fillStyle = k % 4 === 0 ? indigo : madder;
      for (let s = 0; s < 4; s++) g.fillRect(cx - (4 - s) * 2, cy - s * 2 - 1, (4 - s) * 4, 2), g.fillRect(cx - (4 - s) * 2, cy + s * 2 - 1, (4 - s) * 4, 2);
      g.fillStyle = '#f1eadb';
      g.fillRect(cx - 1, cy - 1, 2, 2);
    } else {
      // small cross
      g.fillStyle = gold;
      g.fillRect(cx - 1, cy - 5, 2, 10);
      g.fillRect(cx - 5, cy - 1, 10, 2);
      g.fillStyle = ink;
      g.fillRect(cx - 1, cy - 1, 2, 2);
    }
  }
  return c.toDataURL();
}
