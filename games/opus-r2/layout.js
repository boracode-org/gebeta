// World layout of the board and the resting places of seeds. No three.js here, so it can be tested alone.
import { mulberry32 } from './ai.js';

export const L = {
  S: 1.0,          // pit spacing along the row
  ROWZ: 0.6,       // rows at z = +ROWZ (near, player 0) and -ROWZ (far, player 1)
  R: 0.42,         // bowl radius
  DEPTH: 0.29,     // bowl depth
  W: 7.0,          // board length (x)
  D: 2.8,          // board depth (z)
  TOP: 0.42,       // board top above the table (table top is y = 0)
  EDGE: 0.12,      // rounded edge radius
  SEED_R: 0.1,     // pebble base radius
  BASKET_X: 4.3,   // basket centres at x = +BASKET_X (player 0) and -BASKET_X (player 1)
  BASKET_R: 0.66,  // outer radius at the rim
  BASKET_H: 0.4,   // rim height
  BASKET_FLOOR: 0.08,
  BASKET_IN: 0.56, // inner radius at the rim
};

export function pitCenter(i) {
  if (i < 6) return { x: (i - 2.5) * L.S, z: L.ROWZ };
  return { x: (2.5 - (i - 6)) * L.S, z: -L.ROWZ };
}

export function storeCenter(p) {
  return { x: p === 0 ? L.BASKET_X : -L.BASKET_X, z: 0 };
}

// Bowl profile: 1 at the centre, 0 at the rim, smooth at both ends.
export function bowlProfile(s) {
  if (s >= 1) return 0;
  return Math.pow(Math.cos(s * Math.PI / 2), 1.25);
}

export function bowlY(r) {
  return L.TOP - L.DEPTH * bowlProfile(r / L.R);
}

// Inner surface of a basket: a flat woven floor rising into the wall.
export function basketY(r) {
  const flat = L.BASKET_IN * 0.62;
  if (r <= flat) return L.BASKET_FLOOR;
  const t = Math.min(1, (r - flat) / (L.BASKET_IN - flat));
  return L.BASKET_FLOOR + (L.BASKET_H - L.BASKET_FLOOR) * (1 - Math.sqrt(1 - t * t));
}

// Drop-pack `count` flattened pebbles into a round container whose floor height is surf(r).
// Each slot rests on the floor or on the pebbles below it, never inside them.
export function packSlots(surf, maxR, count, seed) {
  const rng = mulberry32(seed);
  const rp = L.SEED_R * 1.12, hv = L.SEED_R * 0.8;
  const slots = [];
  const cands = [];
  for (let r = 0; r <= maxR; r += 0.022) {
    const n = Math.max(1, Math.round(2 * Math.PI * r / 0.022));
    for (let k = 0; k < n; k++) {
      const a = (k + rng() * 0.6) / n * Math.PI * 2;
      cands.push([Math.cos(a) * r, Math.sin(a) * r, r]);
    }
  }
  const restOnFloor = new Float64Array(cands.length);
  for (let c = 0; c < cands.length; c++) {
    const r = cands[c][2];
    let y = -Infinity;
    for (let t = -1; t <= 1.0001; t += 0.25) {
      const rr = Math.abs(r + t * rp);
      y = Math.max(y, surf(rr) + hv * Math.sqrt(Math.max(0, 1 - t * t)));
    }
    restOnFloor[c] = y;
  }
  for (let k = 0; k < count; k++) {
    let best = -1, bestY = Infinity;
    for (let c = 0; c < cands.length; c++) {
      const [x, z] = cands[c];
      let y = restOnFloor[c];
      for (const s of slots) {
        const dx = x - s.x, dz = z - s.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 4 * rp * rp) {
          const need = s.y + 2 * hv * Math.sqrt(1 - d2 / (4 * rp * rp));
          if (need > y) y = need;
        }
      }
      const score = y + rng() * 0.006;
      if (score < bestY) { bestY = score; best = c; }
    }
    const [x, z] = cands[best];
    let y = restOnFloor[best];
    for (const s of slots) {
      const dx = x - s.x, dz = z - s.z, d2 = dx * dx + dz * dz;
      if (d2 < 4 * rp * rp) y = Math.max(y, s.y + 2 * hv * Math.sqrt(1 - d2 / (4 * rp * rp)));
    }
    slots.push({ x, y, z });
  }
  return slots;
}

let cache = null;
export function slotPatterns() {
  if (cache) return cache;
  cache = {
    pit: packSlots(r => bowlY(r) - L.TOP, L.R * 0.9, 40, 11),
    store: packSlots(r => basketY(r), L.BASKET_IN * 0.92, 40, 23),
  };
  return cache;
}

// Loose cluster of seeds held in the hand.
export function handOffsets(n) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n, a = k * 2.39996;
    const r = 0.06 + 0.16 * Math.sqrt(t);
    out.push({ x: Math.cos(a) * r, y: (k % 3) * 0.07 - Math.sqrt(t) * 0.05, z: Math.sin(a) * r });
  }
  return out;
}
