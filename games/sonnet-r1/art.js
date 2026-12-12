// Procedural textures (canvas) and the tibeb band. Everything here is drawn in code.
import * as THREE from './vendor/three.module.min.js';

const vr = (function () { // fixed visual seed: the board always looks like the same carved board
  return window.GebetaEngine.mulberry32(20240611);
})();

function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function drawWood(g, W, H, o) {
  g.fillStyle = o.base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < o.bands; i++) { // broad tonal bands
    const y = vr() * H, h = H * (0.02 + vr() * 0.08);
    g.fillStyle = vr() < 0.5 ? 'rgba(' + o.dark + ',' + (0.05 + vr() * 0.09) + ')' : 'rgba(' + o.light + ',' + (0.04 + vr() * 0.07) + ')';
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= W; x += 64) g.lineTo(x, y + Math.sin(x * 0.004 + i) * h * 0.4);
    for (let x = W; x >= 0; x -= 64) g.lineTo(x, y + h + Math.sin(x * 0.004 + i + 1) * h * 0.4);
    g.closePath(); g.fill();
  }
  for (let i = 0; i < o.lines; i++) { // grain
    const y0 = vr() * H, amp = 2 + vr() * 10, fr = 0.002 + vr() * 0.01, ph = vr() * 6.28;
    g.strokeStyle = 'rgba(' + o.dark + ',' + (0.06 + vr() * 0.2) + ')'; g.lineWidth = 0.5 + vr() * 1.8;
    g.beginPath();
    for (let x = 0; x <= W; x += 24) {
      const y = y0 + Math.sin(x * fr + ph) * amp + Math.sin(x * fr * 3.1 + ph * 2) * amp * 0.3;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  for (let i = 0; i < o.lines / 2; i++) { // pale fibres
    const y0 = vr() * H, x0 = vr() * W, len = 60 + vr() * 300;
    g.strokeStyle = 'rgba(' + o.light + ',' + (0.05 + vr() * 0.1) + ')'; g.lineWidth = 0.6 + vr();
    g.beginPath(); g.moveTo(x0, y0);
    for (let x = 0; x < len; x += 20) g.lineTo(x0 + x, y0 + Math.sin(x * 0.03 + i) * 2);
    g.stroke();
  }
  for (let k = 0; k < 4; k++) { // knots
    const cx = vr() * W, cy = vr() * H;
    for (let r = 4; r < 46; r += 4) {
      g.strokeStyle = 'rgba(' + o.dark + ',' + (0.35 - r * 0.006) + ')'; g.lineWidth = 1.2;
      g.beginPath(); g.ellipse(cx, cy, r * 2.2, r, 0, 0, 6.3); g.stroke();
    }
  }
  for (let i = 0; i < o.marks; i++) { // adze tool marks: short scooped strokes across the grain
    const x = vr() * W, y = vr() * H, len = 14 + vr() * 36, a = (vr() - 0.5) * 0.5 + Math.PI / 2;
    g.strokeStyle = vr() < 0.5 ? 'rgba(' + o.dark + ',0.10)' : 'rgba(' + o.light + ',0.10)'; g.lineWidth = 1 + vr() * 2;
    g.beginPath(); g.arc(x, y, len, a, a + 0.7); g.stroke();
  }
}

export function boardTexture(L, D, pitPos, storePos, anis) {
  const W = 2048, H = Math.round(W * D / L), u = W / L;
  const c = mk(W, H), g = c.getContext('2d');
  drawWood(g, W, H, { base: '#86532e', dark: '38,18,6', light: '214,160,96', bands: 70, lines: 900, marks: 1400 });
  const px = function (x) { return (x + L / 2) * u; }, py = function (z) { return (z + D / 2) * u; };
  // hands have polished the rim of every bowl
  const wear = function (x, z, sx, sz, r0, r1) {
    g.save(); g.translate(px(x), py(z)); g.scale(sx, sz);
    let gr = g.createRadialGradient(0, 0, r0 * u, 0, 0, r1 * u);
    gr.addColorStop(0, 'rgba(232,180,118,0.55)'); gr.addColorStop(0.5, 'rgba(206,150,92,0.22)'); gr.addColorStop(1, 'rgba(206,150,92,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r1 * u, 0, 6.3); g.fill();
    gr = g.createRadialGradient(0, 0, r1 * u * 0.9, 0, 0, r1 * u * 1.5);
    gr.addColorStop(0, 'rgba(30,14,4,0.0)'); gr.addColorStop(0.5, 'rgba(30,14,4,0.16)'); gr.addColorStop(1, 'rgba(30,14,4,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r1 * u * 1.5, 0, 6.3); g.fill();
    g.restore();
  };
  for (let i = 0; i < pitPos.length; i++) wear(pitPos[i].x, pitPos[i].z, 1, 1, 0.4, 0.78);
  for (let i = 0; i < storePos.length; i++) wear(storePos[i].x, storePos[i].z, 0.9, 1.9, 0.4, 0.8);
  // an incised line round the border
  g.strokeStyle = 'rgba(30,14,4,0.55)'; g.lineWidth = 4; g.lineJoin = 'round';
  g.strokeRect(px(-L / 2 + 0.28), py(-D / 2 + 0.28), (L - 0.56) * u, (D - 0.56) * u);
  g.strokeStyle = 'rgba(236,190,130,0.25)'; g.lineWidth = 2;
  g.strokeRect(px(-L / 2 + 0.28) + 4, py(-D / 2 + 0.28) + 4, (L - 0.56) * u, (D - 0.56) * u);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = anis;
  const bump = new THREE.CanvasTexture(c); bump.anisotropy = anis;
  return { map: map, bump: bump };
}

export function plainWood(base, dark, light, w, h, anis) {
  const c = mk(w, h), g = c.getContext('2d');
  drawWood(g, w, h, { base: base, dark: dark, light: light, bands: 30, lines: 420, marks: 300 });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anis;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

export function bowlTexture() {
  const c = mk(256, 256), g = c.getContext('2d');
  g.fillStyle = '#4c2c18'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = 'rgba(' + (vr() < 0.5 ? '20,8,2' : '120,70,36') + ',' + (0.08 + vr() * 0.12) + ')'; g.lineWidth = 1 + vr() * 2;
    const x = vr() * 256; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (vr() - 0.5) * 20, 256); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function earthTexture() {
  const c = mk(512, 512), g = c.getContext('2d');
  g.fillStyle = '#9a7048'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 160; i++) {
    const x = vr() * 512, y = vr() * 512, r = 10 + vr() * 50;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, vr() < 0.5 ? 'rgba(120,80,46,0.22)' : 'rgba(190,150,100,0.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 6000; i++) {
    g.fillStyle = vr() < 0.5 ? 'rgba(60,36,18,0.25)' : 'rgba(220,190,140,0.2)';
    g.fillRect(vr() * 512, vr() * 512, 1 + vr() * 2, 1 + vr() * 2);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); return t;
}

export function speckleTexture() {
  const c = mk(128, 128), g = c.getContext('2d');
  g.fillStyle = '#d6d0c6'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    const v = 90 + vr() * 140 | 0;
    g.fillStyle = 'rgba(' + v + ',' + (v - 8) + ',' + (v - 18) + ',0.55)';
    g.fillRect(vr() * 128, vr() * 128, 1 + vr() * 3, 1 + vr() * 3);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function blobTexture(inner, outer) {
  const c = mk(64, 64), g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Tibeb: woven border of shamma / habesha kemis cloth. Diamonds, crosses and steps on off-white cotton.
// Indigo, brick red and black only: no flag colours.
export function tibebDataURL() {
  const U = 4, rows = 10, cell = 10, cols = cell * 3;
  const c = mk(cols * U, rows * U), g = c.getContext('2d');
  g.fillStyle = '#f3ead8'; g.fillRect(0, 0, c.width, c.height);
  const px = function (x, y, col) { g.fillStyle = col; g.fillRect(x * U, y * U, U, U); };
  const IND = '#243a6e', RED = '#9a3220', BLK = '#1c1511';
  for (let x = 0; x < cols; x++) { px(x, 0, IND); px(x, rows - 1, IND); if (x % 2 === 0) { px(x, 1, BLK); px(x, rows - 2, BLK); } }
  const widths = [2, 4, 6, 8, 8, 6, 4, 2];
  for (let r = 0; r < 8; r++) { // diamond
    const w = widths[r], x0 = 5 - w / 2;
    for (let i = 0; i < w; i++) px(x0 + i, 1 + r, (r >= 2 && r <= 5 && i >= w / 2 - 1 && i < w / 2 + 1) ? IND : RED);
  }
  for (let r = 0; r < 8; r++) for (let i = 0; i < 8; i++) { // cross
    const x = cell + 1 + i, y = 1 + r;
    if ((i === 3 || i === 4) || (r === 3 || r === 4)) px(x, y, IND);
    else if ((i === 0 || i === 7) && (r === 0 || r === 7)) px(x, y, BLK);
  }
  for (let s = 0; s < 4; s++) for (let r = 0; r <= s; r++) { // steps
    for (let i = 0; i < 2; i++) { px(cell * 2 + 1 + s * 2 + i, 8 - r - 0, RED); }
  }
  for (let s = 0; s < 4; s++) px(cell * 2 + 2 + s * 2, 2 + s, BLK);
  return c.toDataURL('image/png');
}
