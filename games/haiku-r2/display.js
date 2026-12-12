// The display: plays engine events back as seed motion. `state` moves first; this catches up.
// view.board / view.stores are the counts drawn on screen. They change only when a seed leaves or lands.
import * as THREE from './vendor/three.module.min.js';
import { pitLocal, storeLocal, restPoint, restY, PIT_R, STORE_R, SEED_COUNT } from './scene.js';

const BOUNCE = 0.16;
const HAND_Y = 0.95;
const SPEED = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.6 : 1;

export function createDisplay(scene, hooks) {
  const view = { board: new Array(12).fill(0), stores: [0, 0] };
  const pits = Array.from({ length: 12 }, () => []);
  const stores = [[], []];
  const hand = [];
  const queue = [];
  const handPos = new THREE.Vector3();
  let step = null;

  const seeds = [];
  for (let i = 0; i < SEED_COUNT; i++) {
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28),
    );
    seeds.push({
      i,
      p: new THREE.Vector3(),
      q,
      s: new THREE.Vector3(0.9 + Math.random() * 0.3, 0.7 + Math.random() * 0.2, 0.9 + Math.random() * 0.3),
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      hov: new THREE.Vector3(),
      mode: 'rest',
      end: 'rest',
      t0: 0,
      dur: 0,
      delay: 0,
      arc: 0,
    });
  }

  function hoverPoint(pit, out) {
    const l = pitLocal(pit);
    return out.set(l.x, HAND_Y, l.z);
  }

  // Place seeds for the given counts instantly. Used at reset.
  function placeAll(board, storeCounts) {
    for (const p of pits) p.length = 0;
    stores[0].length = 0;
    stores[1].length = 0;
    hand.length = 0;
    queue.length = 0;
    step = null;
    let si = 0;
    for (let p = 0; p < 12; p++) {
      const c = pitLocal(p);
      for (let k = 0; k < board[p]; k++) {
        const sd = seeds[si++];
        const r = restPoint(pits[p].map((x) => x.to), c.x, c.z, PIT_R * 0.8);
        sd.to.set(r.x, restY(r.x, r.z, r.stack), r.z);
        sd.p.copy(sd.to);
        sd.mode = 'rest';
        pits[p].push(sd);
      }
    }
    for (let s = 0; s < 2; s++) {
      const c = storeLocal(s);
      for (let k = 0; k < storeCounts[s]; k++) {
        const sd = seeds[si++];
        const r = restPoint(stores[s].map((x) => x.to), c.x, c.z, STORE_R * 0.7);
        sd.to.set(r.x, restY(r.x, r.z, r.stack), r.z);
        sd.p.copy(sd.to);
        sd.mode = 'rest';
        stores[s].push(sd);
      }
    }
    view.board = board.slice();
    view.stores = storeCounts.slice();
    for (const sd of seeds) scene.setSeed(sd.i, sd.p, sd.q, sd.s);
    scene.flush();
  }

  function enqueue(events) {
    for (const ev of events) queue.push(ev);
  }

  // Start an event. Speed depends on how much is waiting: a backlog plays out in a few frames.
  function start(ev, now) {
    const backlog = queue.length + 1;
    const f = (backlog <= 6 ? 1 : backlog <= 30 ? 0.35 : 0) * SPEED;
    const st = { ev, t0: now, dur: 0, handDur: 0, hf: new THREE.Vector3().copy(handPos), ht: new THREE.Vector3(), seeds: [] };
    if (ev.k === 'note') return st;
    if (ev.k === 'pick') {
      const lift = 0.18 * f;
      const beat = ev.relay ? 0.15 * f : 0;
      st.dur = lift + beat;
      st.handDur = lift;
      hoverPoint(ev.pit, st.ht);
      view.board[ev.pit] = 0;
      for (const sd of pits[ev.pit]) {
        sd.from.copy(sd.to);
        sd.hov.set((Math.random() - 0.5) * 0.22, Math.random() * 0.12, (Math.random() - 0.5) * 0.22);
        sd.to.copy(st.ht).add(sd.hov);
        sd.mode = 'fly';
        sd.t0 = now;
        sd.delay = 0;
        sd.dur = lift;
        sd.arc = 0.25;
        sd.end = 'hover';
        hand.push(sd);
        st.seeds.push(sd);
      }
      pits[ev.pit].length = 0;
    } else if (ev.k === 'drop') {
      const dur = 0.11 * f;
      st.dur = dur;
      st.handDur = dur;
      hoverPoint(ev.pit, st.ht);
      const sd = hand.pop();
      sd.from.copy(handPos).add(sd.hov);
      const c = pitLocal(ev.pit);
      const r = restPoint(pits[ev.pit].map((x) => x.to), c.x, c.z, PIT_R * 0.8);
      sd.to.set(r.x, restY(r.x, r.z, r.stack), r.z);
      sd.mode = 'fly';
      sd.t0 = now;
      sd.delay = 0;
      sd.dur = dur;
      sd.arc = 0.35;
      sd.end = 'bounce';
      st.seeds.push(sd);
      st.landPit = ev.pit;
    } else {
      // capture: one pit. sweep: the whole row, staggered.
      const list = ev.k === 'capture' ? [ev.from] : [0, 1, 2, 3, 4, 5].map((k) => ev.from + k);
      const pause = 0.15 * f;
      const flight = 0.35 * f;
      st.dur = ev.k === 'capture' ? pause + flight : 0.1 * f * list.length + flight;
      list.forEach((pit, k) => {
        const delay = ev.k === 'capture' ? pause : pause * 0.5 + 0.1 * f * k;
        const dst = stores[ev.store];
        for (const sd of pits[pit]) {
          const r = restPoint(dst.map((x) => x.to), storeLocal(ev.store).x, storeLocal(ev.store).z, STORE_R * 0.7);
          sd.from.copy(sd.to);
          sd.to.set(r.x, restY(r.x, r.z, r.stack), r.z);
          sd.mode = 'fly';
          sd.t0 = now;
          sd.delay = delay;
          sd.dur = flight;
          sd.arc = 0.5;
          sd.end = 'bounce';
          dst.push(sd);
          st.seeds.push(sd);
        }
        pits[pit].length = 0;
        view.board[pit] = 0;
      });
    }
    return st;
  }

  function finish(st, now) {
    const ev = st.ev;
    if (ev.k === 'note') {
      if (hooks.onEnd) hooks.onEnd(ev);
      return;
    }
    if (ev.k === 'pick') {
      for (const sd of st.seeds) sd.mode = 'hover';
      handPos.copy(st.ht);
    } else if (ev.k === 'drop') {
      const sd = st.seeds[0];
      sd.mode = 'bounce';
      sd.t0 = now;
      pits[st.landPit].push(sd);
      view.board[st.landPit]++;
    } else {
      for (const sd of st.seeds) {
        sd.mode = 'bounce';
        sd.t0 = now;
      }
      view.stores[ev.store] += ev.n;
    }
    if (hooks.onEnd) hooks.onEnd(ev);
  }

  // Frame update: advance the queue, move the hand, write every seed's transform.
  function update(now) {
    while (true) {
      if (!step) {
        const ev = queue.shift();
        if (!ev) break;
        step = start(ev, now);
        if (hooks.onStart) hooks.onStart(ev);
      }
      if (now < step.t0 + step.dur) break;
      const done = step;
      step = null;
      finish(done, now);
    }
    if (step && step.handDur > 0) {
      const t = Math.min(1, (now - step.t0) / step.handDur);
      const e = t * t * (3 - 2 * t);
      handPos.lerpVectors(step.hf, step.ht, e);
    }
    for (const sd of seeds) {
      if (sd.mode === 'rest') continue;
      if (sd.mode === 'fly') {
        const t = sd.dur > 0 ? (now - sd.t0 - sd.delay) / sd.dur : 1;
        if (t <= 0) sd.p.copy(sd.from);
        else if (t >= 1) sd.p.copy(sd.to);
        else {
          const e = t * t * (3 - 2 * t);
          sd.p.lerpVectors(sd.from, sd.to, e);
          sd.p.y += sd.arc * Math.sin(Math.PI * t);
        }
      } else if (sd.mode === 'bounce') {
        const tau = (now - sd.t0) / BOUNCE;
        if (tau >= 1) {
          sd.mode = 'rest';
          sd.p.copy(sd.to);
        } else {
          sd.p.copy(sd.to);
          sd.p.y += 0.04 * (1 - tau) * Math.abs(Math.sin(tau * Math.PI * 3));
        }
      } else if (sd.mode === 'hover') {
        sd.p.copy(handPos).add(sd.hov);
      }
    }
    for (const sd of seeds) scene.setSeed(sd.i, sd.p, sd.q, sd.s);
    scene.flush();
  }

  function busy() {
    if (step || queue.length) return true;
    for (const sd of seeds) if (sd.mode !== 'rest') return true;
    return false;
  }

  return { view, pits, stores, seeds, hand, handPos, placeAll, enqueue, update, busy };
}
