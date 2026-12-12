// Procedural canvas textures. All textures are generated here - no downloads.
import * as THREE from '../vendor/three.module.min.js';

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// --- Wood grain texture: warm brown, streaks, tool marks, worn edges ---
export function makeWoodTexture(seed, w = 1024, h = 512, opts = {}) {
  const rng = mulberry(seed);
  return canvasTexture(w, h, (ctx) => {
    // base
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#6e4a2a');
    g.addColorStop(0.5, '#7d5433');
    g.addColorStop(1, '#654226');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // long grain streaks
    for (let i = 0; i < 90; i++) {
      const y = rng() * h;
      const amp = 2 + rng() * 6;
      const dark = rng() < 0.55;
      ctx.strokeStyle = dark ? `rgba(46,28,14,${0.10 + rng() * 0.22})` : `rgba(150,106,62,${0.12 + rng() * 0.18})`;
      ctx.lineWidth = 0.6 + rng() * 3.2;
      ctx.beginPath();
      ctx.moveTo(-10, y);
      for (let x = 0; x <= w + 20; x += w / 14) {
        ctx.lineTo(x, y + Math.sin(x / (40 + rng() * 60) + i) * amp + (rng() - 0.5) * 6);
      }
      ctx.stroke();
    }
    // knots
    for (let i = 0; i < 5; i++) {
      const x = w * 0.08 + rng() * w * 0.84;
      const y = h * 0.15 + rng() * h * 0.7;
      for (let r = 14; r > 2; r -= 3) {
        ctx.strokeStyle = `rgba(40,22,10,${0.05 + 0.1 * (r / 14)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.9, r * 1.1, 0.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // tool marks: vertical soft stripes
    for (let i = 0; i < 26; i++) {
      const x = (i / 26) * w + (rng() - 0.5) * 10;
      ctx.fillStyle = `rgba(255,220,170,${0.03 + rng() * 0.05})`;
      ctx.fillRect(x, 0, 5 + rng() * 10, h);
    }
    // worn edges: darkened border + inner rough highlight
    const eg = ctx.createLinearGradient(0, 0, 0, 40);
    ctx.fillStyle = 'rgba(20,10,4,0.35)';
    ctx.fillRect(0, 0, w, 8);
    ctx.fillRect(0, h - 8, w, 8);
    ctx.fillStyle = 'rgba(255,225,180,0.10)';
    ctx.fillRect(0, 9, w, 4);
    ctx.fillRect(0, h - 13, w, 4);
  });
}

// --- Earth / ground texture: warm dry earth with speckle ---
export function makeGroundTexture(seed, w = 512, h = 512) {
  const rng = mulberry(seed);
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = '#7b5a38';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const x = rng() * w, y = rng() * h;
      const r = 0.5 + rng() * 1.6;
      const v = rng();
      ctx.fillStyle = v < 0.45 ? `rgba(52,34,18,${0.15 + rng() * 0.3})` : v < 0.8 ? `rgba(160,128,82,${0.12 + rng() * 0.2})` : `rgba(120,92,58,${0.15 + rng() * 0.3})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // faint pebble clusters
    for (let i = 0; i < 70; i++) {
      const x = rng() * w, y = rng() * h;
      ctx.fillStyle = `rgba(58,42,24,${0.25 + rng() * 0.2})`;
      ctx.beginPath();
      ctx.ellipse(x, y, 1.5 + rng() * 3.5, 1 + rng() * 2, rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

// --- Woven basket texture: horizontal bands with stitches ---
export function makeBasketTexture(seed, w = 512, h = 256) {
  const rng = mulberry(seed);
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = '#7a5a34';
    ctx.fillRect(0, 0, w, h);
    const rows = 9;
    for (let r = 0; r < rows; r++) {
      const y = (r / rows) * h;
      const band = r % 2 === 0;
      ctx.fillStyle = band ? '#8a6a3d' : '#6b4c2a';
      ctx.fillRect(0, y, w, h / rows + 1.5);
      // stitches
      ctx.strokeStyle = band ? 'rgba(50,32,16,0.55)' : 'rgba(210,180,130,0.5)';
      ctx.lineWidth = 1.4;
      const step = 14 + rng() * 6;
      for (let x = 0; x < w + step; x += step) {
        ctx.beginPath();
        ctx.moveTo(x + (rng() - 0.5) * 3, y + 3);
        ctx.lineTo(x + (rng() - 0.5) * 3, y + h / rows - 3);
        ctx.stroke();
      }
    }
    // vertical weave hint
    ctx.fillStyle = 'rgba(40,24,12,0.18)';
    for (let x = 0; x < w; x += 9) ctx.fillRect(x, 0, 1.5, h);
  });
}

// --- Tibeb border band texture: woven geometric pattern ---
export function makeTibebTexture(seed, w = 1024, h = 96) {
  const rng = mulberry(seed);
  return canvasTexture(w, h, (ctx) => {
    // off-white cotton base
    ctx.fillStyle = '#efe6d2';
    ctx.fillRect(0, 0, w, h);
    // subtle cotton weave
    for (let y = 0; y < h; y += 3) {
      ctx.fillStyle = `rgba(120,95,60,${0.03 + rng() * 0.04})`;
      ctx.fillRect(0, y, w, 1);
    }
    const colors = ['#1d4e4a', '#b3502e', '#e0a63c'];
    const band = h * 0.34;
    const y0 = h / 2;
    const cell = h * 0.46;
    const n = Math.floor(w / cell);
    for (let i = 0; i < n; i++) {
      const cx = i * cell + cell / 2;
      const col = colors[i % 3];
      const kind = i % 4;
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = h * 0.045;
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'butt';
      if (kind === 0) {
        // diamond
        ctx.beginPath();
        ctx.moveTo(cx, y0 - band * 0.58);
        ctx.lineTo(cx + band * 0.58, y0);
        ctx.lineTo(cx, y0 + band * 0.58);
        ctx.lineTo(cx - band * 0.58, y0);
        ctx.closePath();
        ctx.fill();
      } else if (kind === 1) {
        // cross
        const s = band * 0.58;
        ctx.fillRect(cx - s * 0.18, y0 - s, s * 0.36, s * 2);
        ctx.fillRect(cx - s, y0 - s * 0.18, s * 2, s * 0.36);
      } else if (kind === 2) {
        // step
        const s = band * 0.5;
        ctx.beginPath();
        ctx.moveTo(cx - s, y0 + s * 0.6);
        ctx.lineTo(cx - s, y0 - s * 0.2);
        ctx.lineTo(cx - s * 0.2, y0 - s * 0.2);
        ctx.lineTo(cx - s * 0.2, y0 - s * 0.75);
        ctx.lineTo(cx + s * 0.7, y0 - s * 0.75);
        ctx.lineTo(cx + s * 0.7, y0 + s * 0.6);
        ctx.closePath();
        ctx.fill();
      } else {
        // small diamond outline
        const s = band * 0.5;
        ctx.lineWidth = h * 0.05;
        ctx.beginPath();
        ctx.moveTo(cx, y0 - s);
        ctx.lineTo(cx + s, y0);
        ctx.lineTo(cx, y0 + s);
        ctx.lineTo(cx - s, y0);
        ctx.closePath();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, y0, band * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // top and bottom stitch lines
    ctx.fillStyle = '#b3502e';
    ctx.fillRect(0, 2, w, 3);
    ctx.fillRect(0, h - 5, w, 3);
    ctx.fillStyle = '#1d4e4a';
    ctx.fillRect(0, 7, w, 2);
    ctx.fillRect(0, h - 9, w, 2);
  });
}

// --- Pebble color variation handled by instance colors (no texture needed) ---

function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
