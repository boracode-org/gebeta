/* Board geometry shared by the display model and the 3D scene. World units; y up; board top is y=0. */
export const PIT_R = 0.82, PIT_D = 0.5, SPACING = 1.9, ROW_Z = 1.15;
export const STORE_X = 6.8, STORE_R = 0.74, STORE_D = 0.55, STORE_HALF = 1.45;
export const BOARD_HX = 7.9, BOARD_HZ = 2.85;

export function pitXZ(p, out) {
  if (p < 6) { out.x = (p - 2.5) * SPACING; out.z = ROW_Z; }
  else { out.x = (2.5 - (p - 6)) * SPACING; out.z = -ROW_Z; }
  return out;
}
export function storeXZ(s, out) { out.x = s === 0 ? STORE_X : -STORE_X; out.z = 0; return out; }

const profile = (d, R, D) => (d >= R ? 0 : -D * Math.pow(1 - (d / R) * (d / R), 1.35));
export function bowlY(d) { return profile(d, PIT_R, PIT_D); }
export function troughY(across) { return profile(across, STORE_R, STORE_D); }
/* height of board surface at x,z (pits and troughs carved) */
export function surfaceY(x, z) {
  const o = { x: 0, z: 0 };
  let h = 0;
  for (let p = 0; p < 12; p++) {
    pitXZ(p, o);
    const d = Math.hypot(x - o.x, z - o.z);
    if (d < PIT_R) h = Math.min(h, bowlY(d));
  }
  for (let s = 0; s < 2; s++) {
    const sx = s === 0 ? STORE_X : -STORE_X;
    const zc = Math.max(-STORE_HALF, Math.min(STORE_HALF, z));
    const d = Math.hypot(x - sx, z - zc);
    if (d < STORE_R) h = Math.min(h, troughY(d));
  }
  return h;
}

const GOLD = 2.399963;
// deterministic jitter in [-1,1]
const jit = (id, k) => { const v = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };

export function slotPit(p, k, id, out) {
  const c = pitXZ(p, { x: 0, z: 0 });
  const layer = Math.floor(k / 10), j = k % 10;
  const r = 0.17 * Math.sqrt(j + 0.5) + (layer ? 0.04 : 0);
  const a = j * GOLD + layer * 1.1 + p;
  const x = Math.cos(a) * r + jit(id, 1) * 0.03, z = Math.sin(a) * r + jit(id, 2) * 0.03;
  out.x = c.x + x; out.z = c.z + z;
  out.y = bowlY(Math.hypot(x, z)) + 0.1 + layer * 0.17;
  return out;
}
export function slotStore(s, k, id, out) {
  const c = storeXZ(s, { x: 0, z: 0 });
  const layer = Math.floor(k / 24), j = k % 24;
  const r = 0.2 * Math.sqrt(j + 0.5);
  const a = j * GOLD + layer * 0.9;
  const x = Math.cos(a) * r * 0.5 + jit(id, 3) * 0.03, z = Math.sin(a) * r * 1.2 + jit(id, 4) * 0.03;
  out.x = c.x + x; out.z = c.z + z;
  out.y = troughY(Math.abs(x)) + 0.1 + layer * 0.17;
  return out;
}
