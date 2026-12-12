// Pure geometry/layout shared by the 3D scene, the screen-position API and tests.
import * as THREE from '../vendor/three.module.min.js';

export const PIT_DX = 1.16;          // column spacing
export const PIT_DZ = 1.28;          // row spacing
export const BOWL_R = 0.40;          // bowl radius
export const BOARD_W = 8.6;          // board top width
export const BOARD_D = 3.4;          // board top depth
export const TABLE_TOP_Y = 1.0;      // board top surface height

// World position of a pit centre, in scene-root coordinates (before any
// portrait rotation). Pits 0-5: near row (toward the human, +z), left to
// right. Pits 6-11: far row; pit 6 sits at the far right so sowing loops
// anticlockwise.
export function pitPos(i, out) {
  out = out || new THREE.Vector3();
  let x, z;
  if (i < 6) {
    x = (i - 2.5) * PIT_DX;
    z = PIT_DZ * 0.5;
  } else {
    x = (11 - i - 2.5) * PIT_DX;
    z = -PIT_DZ * 0.5;
  }
  return out.set(x, TABLE_TOP_Y, z);
}

// Hand hover point above a pit (where lifted seeds gather).
export function handPos(pit, out) {
  pitPos(pit, out || new THREE.Vector3());
  out.y += 1.05;
  return out;
}

export const STORE_POS = [
  new THREE.Vector3(BOARD_W * 0.5 + 0.95, TABLE_TOP_Y, PIT_DZ * 0.5),    // store 0: right end
  new THREE.Vector3(-(BOARD_W * 0.5 + 0.95), TABLE_TOP_Y, -PIT_DZ * 0.5), // store 1: left end
];

// In portrait the whole board is rotated a quarter turn (allowed by spec),
// so the 6-pit rows run vertically and pit centres stay >44px apart.
export function sceneRotY(aspect) {
  return aspect < 0.85 ? -Math.PI / 2 : 0;
}

// Fit the camera so board + stores are visible for a given aspect.
export function fitCamera(camera, aspect) {
  const portrait = aspect < 0.85;
  const el = portrait ? 1.22 : 0.82;   // elevation angle
  // Screen-horizontal and screen-vertical extents (after portrait rotation).
  const wide = portrait ? BOARD_D + 2.4 : BOARD_W + 3.6;
  const tall = portrait ? BOARD_W + 3.8 : BOARD_D + 2.4;
  const vFov = (camera.fov * Math.PI) / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
  const dH = wide * 0.5 / Math.tan(hFov / 2);
  const dV = tall * 0.5 / Math.tan(vFov / 2);
  const dist = Math.max(dH, dV) * (portrait ? 0.97 : 1.04) + 1.2;
  camera.position.set(0, Math.sin(el) * dist, Math.cos(el) * dist);
  camera.lookAt(0, TABLE_TOP_Y - 0.15, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// Rotate a point by the portrait scene rotation (same transform as the world group).
export function applySceneRot(p, rotY, out) {
  out = out || new THREE.Vector3();
  out.copy(p);
  if (rotY) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const x = out.x * c + out.z * s;
    const z = -out.x * s + out.z * c;
    out.x = x; out.z = z;
  }
  return out;
}

// Minimum centre distance (CSS px) between any two pits, for a viewport size.
export function minPitSpacingPx(width, height, fov = 42) {
  const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 200);
  fitCamera(camera, width / height);
  const rotY = sceneRotY(width / height);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  let min = Infinity;
  for (let i = 0; i < 12; i++) {
    applySceneRot(pitPos(i), rotY, a).project(camera);
    for (let j = i + 1; j < 12; j++) {
      applySceneRot(pitPos(j), rotY, b).project(camera);
      const dx = ((a.x - b.x) * width) / 2;
      const dy = ((a.y - b.y) * height) / 2;
      const d = Math.hypot(dx, dy);
      if (d < min) min = d;
    }
  }
  return min;
}