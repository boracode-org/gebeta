// Fit the camera so the board, baskets and count labels fill the free part of the screen.
import * as THREE from './vendor/three.module.min.js';
import { L, pitCenter, storeCenter } from './layout.js';

const fitPts = [];
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  fitPts.push(new THREE.Vector3(sx * L.W / 2, L.TOP, sz * L.D / 2));
  fitPts.push(new THREE.Vector3(sx * L.W / 2, 0, sz * L.D / 2));
}
for (const p of [0, 1]) {
  const c = storeCenter(p);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    fitPts.push(new THREE.Vector3(c.x + dx * L.BASKET_R, L.BASKET_H, c.z + dz * L.BASKET_R));
    fitPts.push(new THREE.Vector3(c.x + dx * L.BASKET_R, 0, c.z + dz * L.BASKET_R));
  }
  fitPts.push(new THREE.Vector3(c.x, L.BASKET_H, c.z + L.BASKET_R + 0.45));
}

const _v = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3();

export function placeCamera(cam, target, dist, el, az) {
  cam.position.set(
    target.x + Math.sin(az) * Math.cos(el) * dist,
    target.y + Math.sin(el) * dist,
    target.z + Math.cos(az) * Math.cos(el) * dist);
  cam.lookAt(target);
  cam.updateMatrixWorld(true);
}

export function projectBox(cam, vw, vh, box) {
  box.x0 = Infinity; box.x1 = -Infinity; box.y0 = Infinity; box.y1 = -Infinity;
  for (const p of fitPts) {
    _v.copy(p).project(cam);
    const x = (_v.x + 1) / 2 * vw, y = (1 - _v.y) / 2 * vh;
    if (x < box.x0) box.x0 = x;
    if (x > box.x1) box.x1 = x;
    if (y < box.y0) box.y0 = y;
    if (y > box.y1) box.y1 = y;
  }
  return box;
}

export function pitScreenPoints(cam, vw, vh) {
  const sp = [];
  for (let i = 0; i < 12; i++) {
    const c = pitCenter(i);
    _v.set(c.x, L.TOP, c.z).project(cam);
    sp.push([(_v.x + 1) / 2 * vw, (1 - _v.y) / 2 * vh]);
  }
  return sp;
}

export function minPitGap(cam, vw, vh) {
  const sp = pitScreenPoints(cam, vw, vh);
  let m = Infinity;
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) {
    m = Math.min(m, Math.hypot(sp[i][0] - sp[j][0], sp[i][1] - sp[j][1]));
  }
  return m;
}

// el: elevation, az: 0 = viewed from the near row, -PI/2 = viewed from the left end (portrait).
export function fitFor(fov, el, az, vw, vh, safe) {
  const cam = new THREE.PerspectiveCamera(fov, vw / vh, 0.1, 80);
  const target = new THREE.Vector3(0, 0.2, 0);
  const box = {};
  let dist = 12;
  const sw = safe.r - safe.l, sh = safe.b - safe.t;
  for (let iter = 0; iter < 4; iter++) {
    let lo = 2, hi = 80;
    for (let k = 0; k < 26; k++) {
      const mid = (lo + hi) / 2;
      placeCamera(cam, target, mid, el, az);
      projectBox(cam, vw, vh, box);
      if (box.x1 - box.x0 <= sw && box.y1 - box.y0 <= sh) hi = mid; else lo = mid;
    }
    dist = hi;
    placeCamera(cam, target, dist, el, az);
    projectBox(cam, vw, vh, box);
    const dx = (box.x0 + box.x1) / 2 - (safe.l + safe.r) / 2;
    const dy = (box.y0 + box.y1) / 2 - (safe.t + safe.b) / 2;
    const wpp = 2 * dist * Math.tan(THREE.MathUtils.degToRad(fov / 2)) / vh;
    const e = cam.matrixWorld.elements;
    _right.set(e[0], e[1], e[2]);
    _up.set(e[4], e[5], e[6]);
    target.addScaledVector(_right, dx * wpp).addScaledVector(_up, -dy * wpp);
  }
  placeCamera(cam, target, dist, el, az);
  return { target, dist, el, az, minGap: minPitGap(cam, vw, vh), cam };
}
