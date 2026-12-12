/* Canvas-made textures (no external images). */
import * as THREE from './vendor/three.module.min.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, repeatX, repeatY, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX || 1, repeatY || 1);
  t.anisotropy = 4;
  if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* Carved wood: long grain along x, adze/chisel marks, knots, speckle. */
export function woodTexture(seed, base, repeatX, repeatY) {
  const r = rng(seed), W = 1024, H = 512, c = canvas(W, H), g = c.getContext('2d');
  const b = base || [112, 68, 38];
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, `rgb(${b[0]},${b[1]},${b[2]})`);
  grad.addColorStop(0.5, `rgb(${b[0] - 14},${b[1] - 10},${b[2] - 6})`);
  grad.addColorStop(1, `rgb(${b[0] + 6},${b[1] + 4},${b[2] + 2})`);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // broad colour bands
  for (let i = 0; i < 26; i++) {
    const y = r() * H, hh = 8 + r() * 40;
    g.fillStyle = r() < 0.5 ? 'rgba(40,20,8,0.10)' : 'rgba(190,130,80,0.08)';
    g.fillRect(0, y, W, hh);
  }
  // grain lines
  for (let i = 0; i < 420; i++) {
    const y0 = r() * H, amp = 1 + r() * 5, f = 0.004 + r() * 0.01, ph = r() * 6.28, dark = r() < 0.7;
    g.strokeStyle = dark ? `rgba(30,14,4,${0.08 + r() * 0.22})` : `rgba(210,160,100,${0.05 + r() * 0.12})`;
    g.lineWidth = 0.6 + r() * 1.8;
    g.beginPath();
    for (let x = 0; x <= W; x += 16) { const y = y0 + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1 + ph) * amp * 0.3; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke();
  }
  // knots (concentric ovals that the grain wraps)
  for (let k = 0; k < 3; k++) {
    const x = r() * W, y = r() * H;
    for (let i = 9; i > 0; i--) { g.strokeStyle = `rgba(30,14,4,${0.1 + i * 0.012})`; g.lineWidth = 1.2; g.beginPath(); g.ellipse(x, y, 10 + i * 9, 4 + i * 3, 0, 0, 6.283); g.stroke(); }
  }
  // tool marks: short curved gouges
  for (let i = 0; i < 160; i++) {
    const x = r() * W, y = r() * H, a = (r() - 0.5) * 0.8 + (r() < 0.3 ? 1.2 : 0), len = 14 + r() * 40;
    g.strokeStyle = r() < 0.5 ? 'rgba(25,10,2,0.22)' : 'rgba(225,175,120,0.17)';
    g.lineWidth = 1 + r() * 2.5;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.5 + 3, x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  }
  // speckle
  const id = g.getImageData(0, 0, W, H), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 22; d[i] += n; d[i + 1] += n * 0.8; d[i + 2] += n * 0.6; }
  g.putImageData(id, 0, 0);
  return tex(c, repeatX, repeatY);
}

export function earthTexture(seed) {
  const r = rng(seed), S = 512, c = canvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#8c6a4a'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 160; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(70,44,26,${0.06 + r() * 0.12})` : `rgba(200,160,112,${0.05 + r() * 0.1})`;
    g.beginPath(); g.ellipse(r() * S, r() * S, 10 + r() * 50, 8 + r() * 36, r() * 3, 0, 6.283); g.fill();
  }
  for (let i = 0; i < 700; i++) { g.fillStyle = r() < 0.5 ? 'rgba(50,30,18,0.5)' : 'rgba(220,190,150,0.4)'; g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2); }
  const id = g.getImageData(0, 0, S, S), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(id, 0, 0);
  return tex(c, 7, 7);
}

export function glowTexture() {
  const c = canvas(64, 64), g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return tex(c, 1, 1);
}

/* Tibeb: woven border of cotton cloth: small diamonds, crosses and steps. Returns a data URL tile. */
export function tibebDataURL() {
  const cell = 4, cols = 24, rows = 7, sc = 2, c = canvas(cols * cell * sc, rows * cell * sc), g = c.getContext('2d');
  const INDIGO = '#26346b', RUST = '#a8472b', INK = '#1d1a18', CREAM = '#f1e8d4';
  g.fillStyle = CREAM; g.fillRect(0, 0, c.width, c.height);
  const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x * cell * sc, y * cell * sc, cell * sc, cell * sc); };
  for (let x = 0; x < cols; x++) { px(x, 0, INDIGO); px(x, 6, INDIGO); }
  for (const o of [0, 12]) {
    // diamond (indigo, rust heart)
    [[2, 1], [1, 2], [2, 2], [3, 2], [0, 3], [1, 3], [3, 3], [4, 3], [1, 4], [2, 4], [3, 4], [2, 5]].forEach(([x, y]) => px(o + x, y, INDIGO));
    px(o + 2, 3, RUST);
    // cross (rust, cream heart)
    [[8, 1], [8, 2], [8, 4], [8, 5], [6, 3], [7, 3], [9, 3], [10, 3]].forEach(([x, y]) => px(o + x, y, RUST));
    px(o + 8, 3, INK);
    // black stitches between motifs
    px(o + 5, 3, INK); px(o + 11, 3, INK);
  }
  return c.toDataURL('image/png');
}
