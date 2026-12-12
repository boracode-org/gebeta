// The three.js scene: carved board, bowl pits, woven stores, pebble seeds, props, light and camera.
import * as THREE from './vendor/three.module.min.js';

var BOARD_TOP = 0.47;
var PIT_X = 1.4;   // centre-to-centre spacing along a row
var ROW_Z = 0.65;  // distance of each row from the board's centre line
var SEED_CAP = 40; // 36 seeds exist; a few spare instances keep the pool simple
var SEED_R = 0.075;

// Pit layout. Pits 0-5 run left to right along the near row; 6-11 run right to left on the far row,
// so sowing from 5 passes round the end to 6 and anticlockwise back to 0.
function pitX(p) {
  var col = p < 6 ? p : 11 - p;
  return (col - 2.5) * PIT_X;
}

function pitZ(p) {
  return p < 6 ? ROW_Z : -ROW_Z;
}

// Deterministic hash in [0, 1) so the board and pebbles look the same on every load.
function hash(n) {
  var s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function canvasTex(w, h, draw) {
  var c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  var t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Wood: long grain lines, tool marks and darker, worn patches where hands reach in.
function woodTexture() {
  return canvasTex(1024, 512, function (g, w, h) {
    g.fillStyle = '#9a6a3d';
    g.fillRect(0, 0, w, h);
    for (var i = 0; i < 260; i++) {
      var y = hash(i * 3.1) * h;
      var a = 0.05 + hash(i * 7.7) * 0.16;
      g.strokeStyle = hash(i * 1.3) > 0.5 ? 'rgba(58,34,16,' + a + ')' : 'rgba(228,186,130,' + a * 0.8 + ')';
      g.lineWidth = 0.6 + hash(i * 5.3) * 2.2;
      g.beginPath();
      g.moveTo(0, y);
      for (var x = 0; x <= w; x += 64) g.lineTo(x, y + Math.sin(x * 0.011 + i) * 3 + hash(x + i) * 2);
      g.stroke();
    }
    for (var k = 0; k < 140; k++) {
      var tx = hash(k * 9.1) * w, ty = hash(k * 4.4) * h, ang = hash(k * 2.2) * Math.PI;
      g.strokeStyle = 'rgba(40,22,10,' + (0.08 + hash(k) * 0.12) + ')';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(tx, ty);
      g.lineTo(tx + Math.cos(ang) * 22, ty + Math.sin(ang) * 6);
      g.stroke();
    }
    var worn = g.createRadialGradient(w * 0.5, h * 0.5, h * 0.2, w * 0.5, h * 0.5, h * 0.9);
    worn.addColorStop(0, 'rgba(0,0,0,0)');
    worn.addColorStop(1, 'rgba(60,34,14,0.35)');
    g.fillStyle = worn;
    g.fillRect(0, 0, w, h);
  });
}

function plasterTexture() {
  return canvasTex(512, 512, function (g, w, h) {
    var grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#e2c49a');
    grad.addColorStop(0.7, '#c9a074');
    grad.addColorStop(1, '#8f6a44');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (var i = 0; i < 900; i++) {
      g.fillStyle = 'rgba(120,80,40,' + hash(i * 2.9) * 0.05 + ')';
      g.fillRect(hash(i) * w, hash(i * 1.7) * h, 2 + hash(i * 3.3) * 10, 1);
    }
  });
}

function smokeTexture() {
  return canvasTex(128, 128, function (g, w, h) {
    var r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,0.5)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, h);
  });
}

function lathe(points, seg) {
  var pts = points.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
  return new THREE.LatheGeometry(pts, seg || 28);
}

// Resting-place base for a container: pits 0-11, then the two stores (12 and 13).
function basePos(c, out) {
  if (c < 12) return out.set(pitX(c), BOARD_TOP + 0.02, pitZ(c));
  return out.set(c === 12 ? 5.0 : -5.0, BOARD_TOP + 0.36, 0);
}

// Pit slots: a small spiral so seeds rest against one another. Stores pile upward.
function slotAt(out, c, k) {
  var base = basePos(c, new THREE.Vector3());
  var spread = c < 12 ? 0.09 : 0.11;
  var per = c < 12 ? 16 : 22;
  var layer = Math.floor(k / per);
  var j = k % per;
  var r = spread * Math.sqrt(j);
  var a = j * 2.39996 + layer * 0.7;
  var y = c < 12 ? 0.07 + layer * 0.14 : 0.04 + layer * 0.12;
  return out.set(base.x + Math.cos(a) * r, base.y + y, base.z + Math.sin(a) * r);
}

// Used when WebGL is unavailable: same layout, no drawing. The count labels still work.
function fallbackScene(stage) {
  var pitPos = [], storePos = [];
  for (var p = 0; p < 12; p++) pitPos.push(basePos(p, new THREE.Vector3()));
  storePos.push(basePos(12, new THREE.Vector3()));
  storePos.push(basePos(13, new THREE.Vector3()));
  function project(v, out) {
    var w = stage.clientWidth || window.innerWidth, h = stage.clientHeight || window.innerHeight;
    var sc = Math.min(w / 14, h / 6);
    out.x = w / 2 + v.x * sc;
    out.y = h / 2 - v.z * sc * 1.6;
    return out;
  }
  return {
    canvas: null,
    pitPos: pitPos,
    storePos: storePos,
    slotInto: function (out, c, k) { return slotAt(out, c, k); },
    setSeed: function () {},
    hideSeed: function () {},
    project: project,
    focusRow: function () {},
    shake: function () {},
    setReduced: function () {},
    seedCap: SEED_CAP,
    seedR: SEED_R,
    boardTop: BOARD_TOP
  };
}

function webglAvailable() {
  try {
    var c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) {
    return false;
  }
}

export function createScene(stage) {
  if (!webglAvailable()) return fallbackScene(stage);
  var renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  stage.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  scene.background = plasterTexture();
  scene.fog = new THREE.Fog(0xb48c5e, 22, 48);

  var camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  var target = new THREE.Vector3(0, 0.2, 0);
  var base = new THREE.Vector3(0, 9, 8);
  var push = 0;      // eased offset toward the active row
  var pushGoal = 0;
  var shakeAmt = 0;
  var reduced = false;
  var intro = 1;     // 1 while the establishing move runs, 0 after

  // Warm late-afternoon light from low and to the side, with one soft shadow.
  scene.add(new THREE.HemisphereLight(0xfff1d6, 0x6b4a2c, 1.1));
  var sun = new THREE.DirectionalLight(0xffd6a0, 2.1);
  sun.position.set(-7, 9, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -8;
  sun.shadow.camera.right = 8;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -6;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 30;
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  // The board: a rounded slab with bevelled, worn edges.
  var W = 6.0, H = 1.6, R = 0.5;
  var shape = new THREE.Shape();
  shape.moveTo(-W + R, -H);
  shape.lineTo(W - R, -H);
  shape.quadraticCurveTo(W, -H, W, -H + R);
  shape.lineTo(W, H - R);
  shape.quadraticCurveTo(W, H, W - R, H);
  shape.lineTo(-W + R, H);
  shape.quadraticCurveTo(-W, H, -W, H - R);
  shape.lineTo(-W, -H + R);
  shape.quadraticCurveTo(-W, -H, -W + R, -H);
  // Twelve bowl holes are cut through the slab; the bowl meshes below fill them.
  for (var h = 0; h < 12; h++) {
    var hole = new THREE.Path();
    hole.absarc(pitX(h), -pitZ(h), 0.44, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  var boardGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.59, bevelEnabled: false, curveSegments: 10 });
  boardGeo.rotateX(-Math.PI / 2);
  var woodMap = woodTexture();
  woodMap.wrapS = woodMap.wrapT = THREE.RepeatWrapping;
  woodMap.repeat.set(1 / (2 * W), 1 / (2 * H));
  woodMap.offset.set(0.5, 0.5);
  var woodMat = new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.78, metalness: 0 });
  var board = new THREE.Mesh(boardGeo, woodMat);
  board.position.y = -0.12;
  board.castShadow = true;
  board.receiveShadow = true;
  scene.add(board);

  // Bowl pits: smooth, darker inside, with a slightly worn lip. Each fills one hole in the slab.
  var bowlGeo = lathe([[0.44, 0.0], [0.4, -0.08], [0.3, -0.16], [0.16, -0.23], [0.05, -0.25], [0, -0.25]]);
  var bowlMat = new THREE.MeshStandardMaterial({ color: 0x4a2c14, roughness: 0.55, side: THREE.DoubleSide });
  var pitPos = [];
  for (var p = 0; p < 12; p++) {
    var bowl = new THREE.Mesh(bowlGeo, bowlMat);
    bowl.position.set(pitX(p), BOARD_TOP, pitZ(p));
    bowl.receiveShadow = true;
    scene.add(bowl);
    pitPos.push(new THREE.Vector3(pitX(p), BOARD_TOP + 0.02, pitZ(p)));
  }

  // Woven, mesob-style stores at the two ends.
  var basketTex = canvasTex(256, 256, function (g, w, h) {
    g.fillStyle = '#b98a52';
    g.fillRect(0, 0, w, h);
    for (var y = 0; y < h; y += 8) {
      for (var x2 = (y / 8) % 2 ? 0 : 8; x2 < w; x2 += 16) {
        g.fillStyle = hash(x2 * 3 + y) > 0.5 ? '#c99a62' : '#8f6236';
        g.fillRect(x2, y, 12, 6);
      }
    }
  });
  basketTex.wrapS = basketTex.wrapT = THREE.RepeatWrapping;
  basketTex.repeat.set(3, 1);
  var basketGeo = lathe([[0.02, -0.02], [0.5, 0.0], [0.62, 0.22], [0.6, 0.36], [0.5, 0.42], [0.46, 0.4]], 40);
  var basketMat = new THREE.MeshStandardMaterial({ map: basketTex, roughness: 0.9, side: THREE.DoubleSide });
  var storePos = [];
  [5.0, -5.0].forEach(function (x) {
    var b = new THREE.Mesh(basketGeo, basketMat);
    b.position.set(x, BOARD_TOP - 0.02, 0);
    b.castShadow = true;
    b.receiveShadow = true;
    scene.add(b);
  });
  // Store 0 (the human's) sits at the right, store 1 (the computer's) at the left.
  storePos.push(new THREE.Vector3(5.0, BOARD_TOP + 0.36, 0));
  storePos.push(new THREE.Vector3(-5.0, BOARD_TOP + 0.36, 0));

  // Table (rekebot) under the board, and a warm ground.
  var tableMat = new THREE.MeshStandardMaterial({ color: 0x6e4526, roughness: 0.8 });
  var top = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.22, 4.6), tableMat);
  top.position.set(0, -0.23, 0);
  top.receiveShadow = true;
  scene.add(top);
  [[-5.6, -1.9], [5.6, -1.9], [-5.6, 1.9], [5.6, 1.9]].forEach(function (q) {
    var leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.2, 0.28), tableMat);
    leg.position.set(q[0], -0.95, q[1]);
    leg.castShadow = true;
    scene.add(leg);
  });
  var ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x8c6a46, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.6;
  ground.receiveShadow = true;
  scene.add(ground);

  // Out-of-focus props at the edges: a clay jebena and a pair of handle-less sini cups, plus a wisp of incense.
  var clayMat = new THREE.MeshStandardMaterial({ color: 0x8a4f2e, roughness: 0.95 });
  var jebena = new THREE.Mesh(lathe([[0.01, 0], [0.42, 0], [0.5, 0.35], [0.36, 0.8], [0.2, 1.05], [0.26, 1.2], [0.14, 1.36], [0.09, 1.25], [0.14, 1.1], [0.2, 0.98]], 24), clayMat);
  jebena.position.set(-7.4, -1.6, -3.2);
  jebena.castShadow = true;
  scene.add(jebena);
  var sini = lathe([[0.01, 0], [0.26, 0.02], [0.3, 0.12], [0.28, 0.14], [0.24, 0.05]], 20);
  var sMat = new THREE.MeshStandardMaterial({ color: 0xd8c7a4, roughness: 0.35 });
  [[6.9, -0.9], [7.4, -1.6]].forEach(function (q) {
    var cup = new THREE.Mesh(sini, sMat);
    cup.position.set(q[0], -1.6, q[1]);
    scene.add(cup);
  });
  var smokeMat = new THREE.SpriteMaterial({ map: smokeTexture(), transparent: true, opacity: 0.22, depthWrite: false });
  var smokes = [];
  for (var s = 0; s < 4; s++) {
    var sp = new THREE.Sprite(smokeMat);
    sp.position.set(-6.8 + s * 0.2, 0.5 + s * 0.9, -3.6);
    sp.scale.set(0.9 + s * 0.3, 0.9 + s * 0.3, 1);
    scene.add(sp);
    smokes.push(sp);
  }

  // Pebbles: one instanced mesh, each seed a slightly different irregular stone.
  var pebbleGeo = new THREE.IcosahedronGeometry(SEED_R, 1);
  var posAttr = pebbleGeo.attributes.position;
  for (var v = 0; v < posAttr.count; v++) {
    var px = posAttr.getX(v), py = posAttr.getY(v), pz = posAttr.getZ(v);
    var k = 1 + (hash(px * 91.3 + py * 47.1 + pz * 23.7) - 0.5) * 0.32;
    posAttr.setXYZ(v, px * k, py * (0.7 + 0.25 * k), pz * k);
  }
  pebbleGeo.computeVertexNormals();
  var pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, flatShading: true });
  var pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, SEED_CAP);
  pebbles.castShadow = true;
  pebbles.receiveShadow = true;
  var tones = [0x8b6a4a, 0xa98460, 0x6e4f35, 0xc4a277, 0x5c4636, 0xb08d62, 0x7d5b3c, 0x9c7a52];
  var col = new THREE.Color();
  var quats = [], scales = [];
  var dummyQ = new THREE.Quaternion(), euler = new THREE.Euler();
  var tmpPos = new THREE.Vector3(), tmpScale = new THREE.Vector3(1, 1, 1);
  var tmpMat = new THREE.Matrix4();
  for (var i = 0; i < SEED_CAP; i++) {
    col.setHex(tones[Math.floor(hash(i * 5.7) * tones.length)]);
    col.offsetHSL(0, 0, (hash(i * 2.1) - 0.5) * 0.06);
    pebbles.setColorAt(i, col);
    euler.set(hash(i * 1.9) * 6.28, hash(i * 3.3) * 6.28, hash(i * 4.7) * 6.28);
    quats.push(new THREE.Quaternion().setFromEuler(euler));
    scales.push(new THREE.Vector3(0.9 + hash(i * 6.1) * 0.25, 0.8 + hash(i * 8.3) * 0.25, 0.9 + hash(i * 9.9) * 0.25));
    tmpMat.compose(tmpPos.set(0, -5, 0), dummyQ, tmpScale.set(0, 0, 0));
    pebbles.setMatrixAt(i, tmpMat);
  }
  pebbles.instanceColor.needsUpdate = true;
  scene.add(pebbles);

  // Pit slots: a small spiral so seeds rest against one another. Stores pile upward.
  function slotInto(out, c, k) {
    return slotAt(out, c, k);
  }

  function setSeed(id, x, y, z, lift) {
    tmpPos.set(x, y, z);
    var sc = scales[id];
    tmpScale.set(sc.x * (lift || 1), sc.y * (lift || 1), sc.z * (lift || 1));
    tmpMat.compose(tmpPos, quats[id], tmpScale);
    pebbles.setMatrixAt(id, tmpMat);
    pebbles.instanceMatrix.needsUpdate = true;
  }

  function hideSeed(id) { setSeed(id, 0, -5, 0, 0); }

  var fit = 1;
  function layoutCamera() {
    var aspect = stage.clientWidth / Math.max(1, stage.clientHeight);
    var t = Math.tan((camera.fov * Math.PI) / 360);
    // Keep the whole board in view; portrait screens are width-limited.
    var needW = 6.1, needH = 3.4;
    var dist = Math.max(needW / (t * aspect), needH / t);
    fit = dist;
  }

  function resize() {
    var w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    layoutCamera();
  }

  var dir = new THREE.Vector3(0, 0.78, 0.62).normalize();
  var camPos = new THREE.Vector3();

  function updateCamera(now) {
    push += (pushGoal - push) * 0.08;
    var d = intro > 0 ? fit * (1 + 1.1 * intro * intro) : fit;
    camPos.copy(dir).multiplyScalar(d);
    camPos.z += push;
    camPos.x += shakeAmt * Math.sin(now * 0.09);
    camPos.y += shakeAmt * Math.cos(now * 0.07);
    camera.position.copy(camPos).add(target);
    camera.lookAt(target);
    shakeAmt *= 0.9;
  }

  function project(v, out) {
    var p = out || { x: 0, y: 0 };
    tmpPos.copy(v).project(camera);
    p.x = (tmpPos.x * 0.5 + 0.5) * stage.clientWidth;
    p.y = (-tmpPos.y * 0.5 + 0.5) * stage.clientHeight;
    return p;
  }

  var t0 = 0;
  function frame(now) {
    if (!t0) t0 = now;
    var el = (now - t0) / 3200;
    intro = reduced ? 0 : Math.max(0, 1 - el);
    for (var i = 0; i < smokes.length; i++) {
      var ph = (now * 0.0002 + i * 0.25) % 1;
      smokes[i].position.y = 0.5 + ph * 3.4;
      smokes[i].material.opacity = 0.22 * Math.sin(Math.PI * ph);
    }
    updateCamera(now);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  function setReduced(on) {
    reduced = !!on;
    if (reduced) { push = pushGoal; shakeAmt = 0; }
  }

  // Gentle push toward the active row (row 0 = the human's near row, toward the camera).
  function focusRow(row) {
    pushGoal = reduced ? 0 : (row === 0 ? 0.35 : -0.35);
  }

  function shake(a) {
    if (!reduced) shakeAmt = Math.max(shakeAmt, a);
  }

  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(frame);

  return {
    canvas: renderer.domElement,
    pitPos: pitPos,
    storePos: storePos,
    slotInto: slotInto,
    setSeed: setSeed,
    hideSeed: hideSeed,
    project: project,
    focusRow: focusRow,
    shake: shake,
    setReduced: setReduced,
    seedCap: SEED_CAP,
    seedR: SEED_R,
    boardTop: BOARD_TOP
  };
}
