/*
 * Procedural canvas textures for Gebeta. Everything is generated in code:
 * carved wood, packed earth, plaster, tibeb band, woven basket, clay,
 * seed tones and soft particles. Seeded so every load looks the same.
 */

import * as THREE from '../vendor/three.module.min.js';
import { makeRng } from './engine.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function noiseOverlay(ctx, w, h, rng, amount, alpha) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  if (alpha !== undefined) { ctx.globalAlpha = alpha; }
}

function finish(c, repeatX, repeatY) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (repeatX) tex.repeat.set(repeatX, repeatY || repeatX);
  tex.anisotropy = 4;
  return tex;
}

/* Warm carved wood with grain, tool marks and worn patches. */
export function woodTexture(seed, base, dark, light, w = 1024, h = 512) {
  const rng = makeRng(seed);
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // long grain: many wavy horizontal streaks
  for (let i = 0; i < 240; i++) {
    const y0 = rng() * h;
    const amp = 2 + rng() * 9;
    const freq = 0.004 + rng() * 0.012;
    const phase = rng() * Math.PI * 2;
    const thick = 0.6 + rng() * 2.6;
    const tone = rng();
    ctx.strokeStyle = tone < 0.45 ? dark : (tone < 0.8 ? base : light);
    ctx.globalAlpha = 0.05 + rng() * 0.16;
    ctx.lineWidth = thick;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 2.7 + phase * 1.7) * amp * 0.4;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // knots
  for (let k = 0; k < 5; k++) {
    const kx = rng() * w, ky = rng() * h;
    const kr = 6 + rng() * 14;
    for (let r = kr; r > 1; r -= 1.6) {
      ctx.strokeStyle = dark;
      ctx.globalAlpha = 0.10 + (1 - r / kr) * 0.12;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(kx, ky, r, r * (0.55 + rng() * 0.2), rng() * 0.6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // tool marks: short curved gouges
  for (let i = 0; i < 90; i++) {
    const x = rng() * w, y = rng() * h;
    const len = 12 + rng() * 46;
    const a = (rng() - 0.5) * 0.5;
    ctx.strokeStyle = rng() < 0.6 ? dark : light;
    ctx.globalAlpha = 0.05 + rng() * 0.10;
    ctx.lineWidth = 1 + rng() * 2.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y + Math.sin(a) * len * 0.4 + (rng() - 0.5) * 8, x + len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // worn lighter patches where hands reach in
  for (let i = 0; i < 7; i++) {
    const x = rng() * w, y = rng() * h;
    const r = 40 + rng() * 110;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,226,180,0.10)');
    g.addColorStop(1, 'rgba(255,226,180,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  noiseOverlay(ctx, w, h, rng, 26);
  ctx.globalAlpha = 1;
  return finish(c);
}

/* Packed-earth courtyard ground with straw flecks. */
export function groundTexture(seed) {
  const rng = makeRng(seed);
  const w = 512, h = 512;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8a6844';
  ctx.fillRect(0, 0, w, h);
  // patches
  for (let i = 0; i < 60; i++) {
    const x = rng() * w, y = rng() * h, r = 20 + rng() * 90;
    const tone = rng();
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = tone < 0.4 ? '122,92,60' : (tone < 0.75 ? '151,116,76' : '104,79,52');
    g.addColorStop(0, `rgba(${col},0.20)`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // straw flecks
  for (let i = 0; i < 900; i++) {
    const x = rng() * w, y = rng() * h;
    const a = rng() * Math.PI;
    const len = 2 + rng() * 7;
    ctx.strokeStyle = rng() < 0.5 ? '#b99a5f' : '#6d5334';
    ctx.globalAlpha = 0.25 + rng() * 0.4;
    ctx.lineWidth = 0.8 + rng() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // pebbles
  for (let i = 0; i < 260; i++) {
    const x = rng() * w, y = rng() * h, r = 0.7 + rng() * 2.4;
    ctx.fillStyle = rng() < 0.5 ? '#9c8a70' : '#5f4c35';
    ctx.globalAlpha = 0.3 + rng() * 0.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  noiseOverlay(ctx, w, h, rng, 22);
  ctx.globalAlpha = 1;
  // low repeat: straw and pebbles stay readable at camera distance
  return finish(c, 3.5, 3.5);
}

/* Warm plaster wall, slightly mottled. */
export function plasterTexture(seed) {
  const rng = makeRng(seed);
  const w = 512, h = 512;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c9a877';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) {
    const x = rng() * w, y = rng() * h, r = 16 + rng() * 70;
    const tone = rng();
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = tone < 0.4 ? '180,148,104' : (tone < 0.75 ? '214,186,142' : '160,128,88');
    g.addColorStop(0, `rgba(${col},0.16)`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // faint horizontal trowel sweeps
  for (let i = 0; i < 40; i++) {
    const y = rng() * h;
    ctx.strokeStyle = rng() < 0.5 ? '#b28f5e' : '#d8bb8c';
    ctx.globalAlpha = 0.05 + rng() * 0.07;
    ctx.lineWidth = 3 + rng() * 9;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  noiseOverlay(ctx, w, h, rng, 16);
  ctx.globalAlpha = 1;
  return finish(c, 3, 2);
}

/*
 * One thin tibeb band: off-white cotton ground with a repeated woven
 * geometric border — small diamonds, crosses and steps in madder red,
 * indigo and ochre. Drawn as a horizontal strip; tiled along the band.
 */
export function tibebTexture(seed) {
  const rng = makeRng(seed);
  const unit = 64;           // one motif repeat
  const h = 48;
  const w = unit * 8;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  // off-white cotton ground with a weave hint
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(210,196,168,0.5)' : 'rgba(255,250,238,0.4)';
    ctx.fillRect(x, 0, 1.4, h);
  }
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(206,190,160,0.35)' : 'rgba(255,252,242,0.3)';
    ctx.fillRect(0, y, w, 1.2);
  }

  const RED = '#a4372a', INDIGO = '#2e4a7d', OCHRE = '#c98a2d', BLACK = '#33291f';

  // top and bottom thin rails
  ctx.fillStyle = RED;
  ctx.fillRect(0, 3, w, 3);
  ctx.fillRect(0, h - 6, w, 3);
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 7, w, 1.4);
  ctx.fillRect(0, h - 8.4, w, 1.4);

  // central motif row: diamond / cross / step / diamond ...
  for (let u = 0; u < 8; u++) {
    const cx = u * unit + unit / 2;
    const cy = h / 2;
    const kind = u % 4;
    if (kind === 0) {
      // stepped diamond
      ctx.fillStyle = INDIGO;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 13);
      ctx.lineTo(cx + 13, cy);
      ctx.lineTo(cx, cy + 13);
      ctx.lineTo(cx - 13, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#efe6d2';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 6);
      ctx.lineTo(cx + 6, cy);
      ctx.lineTo(cx, cy + 6);
      ctx.lineTo(cx - 6, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = RED;
      ctx.fillRect(cx - 2, cy - 2, 4, 4);
    } else if (kind === 1) {
      // cross
      ctx.fillStyle = RED;
      ctx.fillRect(cx - 3, cy - 12, 6, 24);
      ctx.fillRect(cx - 12, cy - 3, 24, 6);
      ctx.fillStyle = OCHRE;
      ctx.fillRect(cx - 1.6, cy - 1.6, 3.2, 3.2);
    } else if (kind === 2) {
      // stepped pyramid pair
      ctx.fillStyle = INDIGO;
      for (const s of [-1, 1]) {
        const bx = cx + s * 12;
        ctx.fillRect(bx - 5, cy + 4, 10, 4);
        ctx.fillRect(bx - 3.4, cy, 6.8, 4);
        ctx.fillRect(bx - 1.8, cy - 4, 3.6, 4);
      }
      ctx.fillStyle = OCHRE;
      ctx.fillRect(cx - 1.6, cy - 8, 3.2, 16);
    } else {
      // small diamonds row
      ctx.fillStyle = OCHRE;
      for (const s of [-1, 0, 1]) {
        const bx = cx + s * 11;
        ctx.beginPath();
        ctx.moveTo(bx, cy - 7);
        ctx.lineTo(bx + 7, cy);
        ctx.lineTo(bx, cy + 7);
        ctx.lineTo(bx - 7, cy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = RED;
      for (const s of [-1, 0, 1]) {
        const bx = cx + s * 11;
        ctx.fillRect(bx - 1.5, cy - 1.5, 3, 3);
      }
    }
    // tiny dots between motifs
    ctx.fillStyle = BLACK;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(u * unit + 1, cy - 1.2, 2.4, 2.4);
    ctx.globalAlpha = 1;
  }

  noiseOverlay(ctx, w, h, rng, 12);
  ctx.globalAlpha = 1;
  const tex = finish(c);
  tex.repeat.set(1, 1);
  return tex;
}

/* Woven basket weave (mesob-style bands) for the store baskets. */
export function basketTexture(seed) {
  const rng = makeRng(seed);
  const w = 256, h = 256;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8a5a30';
  ctx.fillRect(0, 0, w, h);
  const cols = ['#a4372a', '#c98a2d', '#d9c9a8', '#5d3a1e', '#2e4a7d'];
  const bandH = 16;
  for (let y = 0; y < h; y += bandH) {
    const col = cols[Math.floor(rng() * cols.length)];
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(0, y, w, bandH - 2);
    // weave: alternating over/under dashes
    ctx.globalAlpha = 0.5;
    for (let x = (y / bandH) % 2 === 0 ? 0 : 8; x < w; x += 16) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(60,36,16,0.55)' : 'rgba(240,220,180,0.35)';
      ctx.fillRect(x, y + 2, 8, bandH - 6);
    }
  }
  ctx.globalAlpha = 1;
  // vertical stakes
  for (let x = 0; x < w; x += 32) {
    ctx.fillStyle = 'rgba(50,30,12,0.35)';
    ctx.fillRect(x, 0, 3, h);
  }
  noiseOverlay(ctx, w, h, rng, 18);
  ctx.globalAlpha = 1;
  return finish(c, 3, 2);
}

/* Matte clay for jebena and cups. */
export function clayTexture(seed, base, accent) {
  const rng = makeRng(seed);
  const w = 256, h = 256;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  // throwing rings
  for (let y = 0; y < h; y += 5) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(0, y, w, 2);
  }
  for (let i = 0; i < 30; i++) {
    const x = rng() * w, y = rng() * h, r = 6 + rng() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, accent.startsWith('rgba') ? accent : `${accent}33`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  noiseOverlay(ctx, w, h, rng, 14);
  ctx.globalAlpha = 1;
  return finish(c, 2, 2);
}

/* Soft radial particle (dust puff / smoke wisp). */
export function particleTexture(soft) {
  const w = 64, h = 64;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  if (soft) {
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
  } else {
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.25)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* Darker, smoother wood for the inside of the carved pits. */
export function bowlTexture(seed) {
  const rng = makeRng(seed);
  const w = 256, h = 256;
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#5a4028';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) {
    const y0 = rng() * h;
    ctx.strokeStyle = rng() < 0.5 ? '#46311d' : '#6b4c30';
    ctx.globalAlpha = 0.12 + rng() * 0.14;
    ctx.lineWidth = 0.8 + rng() * 2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = y0 + Math.sin(x * 0.02 + i) * 3;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // concentric carving rings
  for (let r = 10; r < 130; r += 9) {
    ctx.strokeStyle = 'rgba(30,18,8,0.16)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  noiseOverlay(ctx, w, h, rng, 12);
  ctx.globalAlpha = 1;
  return finish(c);
}