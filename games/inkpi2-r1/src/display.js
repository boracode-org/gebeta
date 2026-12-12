// Animation display: plays the game's event script as per-seed motion.
// Avoids per-frame allocations (reuses scratch objects).
import * as THREE from '../vendor/three.module.min.js';
import { L } from './world.js';

const PIT_OFFSETS = [
  { x: 0, y: 0 }, { x: 0.105, y: 0.02 }, { x: -0.105, y: 0.02 }, { x: 0.05, y: 0.11 },
  { x: -0.05, y: 0.11 }, { x: 0.16, y: -0.055 }, { x: -0.16, y: -0.055 }, { x: 0, y: 0.17 },
  { x: 0.21, y: 0.07 }, { x: -0.21, y: 0.07 }, { x: 0.06, y: -0.15 }, { x: -0.06, y: -0.15 },
  { x: 0.22, y: -0.09 }, { x: -0.22, y: -0.09 }, { x: 0, y: -0.20 }
];
const STORE_OFFSETS = [];
for (let i = 0; i < 36; i++) {
  const r = 0.05 + (i * 0.011);
  const a = i * 2.39996 + 0.4;
  STORE_OFFSETS.push({ x: Math.cos(a) * r, y: 0.05 + Math.floor(i / 8) * 0.05, z: Math.sin(a) * r });
}

export class Display {
  constructor(world) {
    this.world = world;
    this.seeds = [];
    this.shown = { board: new Array(12).fill(0), stores: [0, 0] };
    this._v3 = new THREE.Vector3();
    this._e = new THREE.Euler();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._m = new THREE.Matrix4();

    for (let i = 0; i < 36; i++) {
      const slot = world.seedSlots[i];
      this.seeds.push({
        id: i,
        geom: slot.geom,
        localSlot: slot.localSlot,
        scale: slot.scale,
        rotX: slot.rotX, rotY: slot.rotY, rotZ: slot.rotZ,
        loc: null,
        dest: null,
        pos: { x: 0, y: 0, z: 0 },
        rest: { x: 0, y: 0, z: 0 },
        arc: null,
        bounceT: -1,
        pitSlot: -1,
        storeSlot: -1,
        phase: 'idle'
      });
    }
    this.queue = [];
    this.job = null;
    this.speed = 1;
    this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // callbacks (wired by main)
    this.onSowLanded = null;
    this.onRelayLift = null;
    this.onCaptureStarted = null;
    this.onCaptureEnded = null;
    this.onSweepStarted = null;
    this.onJobDone = null;
  }

  // ---- placement ----
  pitRest(pit, slotIdx, out) {
    const pos = this.world.pitPosition(pit);
    const off = PIT_OFFSETS[slotIdx % PIT_OFFSETS.length];
    out.x = pos.x + off.x;
    out.y = L.boardY + 0.085;
    out.z = pos.z + off.y;
    return out;
  }
  storeRest(player, slotIdx, out) {
    const z = player === 0 ? L.storeZ : -L.storeZ;
    const off = STORE_OFFSETS[slotIdx % STORE_OFFSETS.length];
    out.x = off.x;
    out.y = L.tableTopY + 0.10 + off.y;
    out.z = z + off.z;
    return out;
  }
  _seedPitSlot(pit) {
    const used = new Set();
    for (const s of this.seeds) {
      if (s.loc && s.loc.kind === 'pit' && s.loc.pit === pit) used.add(s.pitSlot);
      else if (s.dest && s.dest.kind === 'pit' && s.dest.pit === pit) used.add(s.pitSlot);
    }
    for (let i = 0; i < PIT_OFFSETS.length; i++) if (!used.has(i)) return i;
    return 0;
  }
  _seedStoreSlot(player) {
    const used = new Set();
    for (const s of this.seeds) {
      if (s.loc && s.loc.kind === 'store' && s.loc.player === player) used.add(s.storeSlot);
      else if (s.dest && s.dest.kind === 'store' && s.dest.player === player) used.add(s.storeSlot);
    }
    for (let i = 0; i < STORE_OFFSETS.length; i++) if (!used.has(i)) return i;
    return 0;
  }

  // ---- transitions ----
  _leavePit(seed) {
    if (seed.loc && seed.loc.kind === 'pit') {
      this.shown.board[seed.loc.pit]--;
      seed.loc = null;
    }
    seed.pitSlot = -1;
  }
  _leaveStore(seed) {
    if (seed.loc && seed.loc.kind === 'store') {
      this.shown.stores[seed.loc.player]--;
      seed.loc = null;
    }
    seed.storeSlot = -1;
  }
  _enterPit(seed, pit, slotIdx) {
    seed.pitSlot = slotIdx;
    seed.loc = { kind: 'pit', pit };
    this.shown.board[pit]++;
    this.pitRest(pit, slotIdx, seed.rest);
  }
  _enterStore(seed, player, slotIdx) {
    seed.storeSlot = slotIdx;
    seed.loc = { kind: 'store', player };
    this.shown.stores[player]++;
    this.storeRest(player, slotIdx, seed.rest);
  }

  // ---- reset ----
  resetSeeds(boardArray, stores) {
    this.queue.length = 0;
    this.job = null;
    this.shown = { board: new Array(12).fill(0), stores: [0, 0] };
    for (const s of this.seeds) {
      s.loc = null; s.dest = null; s.arc = null; s.bounceT = -1;
      s.pitSlot = -1; s.storeSlot = -1; s.phase = 'idle';
      s.pos.x = 0; s.pos.y = 0; s.pos.z = 0;
      s.rest.x = 0; s.rest.y = 0; s.rest.z = 0;
    }
    let idx = 0;
    for (let pit = 0; pit < 12; pit++) {
      for (let i = 0; i < boardArray[pit]; i++) {
        const s = this.seeds[idx++];
        const slot = this._seedPitSlot(pit);
        this._enterPit(s, pit, slot);
        s.pos.x = s.rest.x; s.pos.y = s.rest.y; s.pos.z = s.rest.z;
        s.phase = 'idle';
      }
    }
    for (let player = 0; player < 2; player++) {
      for (let i = 0; i < stores[player]; i++) {
        const s = this.seeds[idx++];
        const slot = this._seedStoreSlot(player);
        this._enterStore(s, player, slot);
        s.pos.x = s.rest.x; s.pos.y = s.rest.y; s.pos.z = s.rest.z;
        s.phase = 'idle';
      }
    }
  }

  enqueueJob(job) { this.queue.push(job); }
  pendingJobs() { return this.queue.length + (this.job ? 1 : 0); }

  idle() {
    if (this.job || this.queue.length > 0) return false;
    for (const s of this.seeds) {
      if (s.arc || s.bounceT >= 0 || s.phase !== 'idle') return false;
    }
    return true;
  }

  renderedCounts() {
    return {
      board: this.shown.board.slice(),
      stores: [this.shown.stores[0], this.shown.stores[1]]
    };
  }

  // ---- job structure ----
  buildJob(events, ctx) {
    const job = {
      ctx,
      events,
      steps: [],
      sweep: null,
      gameover: null,
      player: null,
      sourcePit: null,
      takeCount: 0,
      done: false
    };
    let cur = null;
    for (const ev of events) {
      if (ev.type === 'take') {
        job.sourcePit = ev.pit;
        job.player = ev.player;
        job.takeCount = ev.count;
        cur = { sows: [], relayPit: null, relayPlayer: null, captureFrom: null, capturePlayer: null };
        job.steps.push(cur);
      } else if (ev.type === 'sow') {
        if (!cur) { cur = { sows: [], relayPit: null, relayPlayer: null, captureFrom: null, capturePlayer: null }; job.steps.push(cur); }
        cur.sows.push(ev.to);
      } else if (ev.type === 'relay') {
        if (!cur) { cur = { sows: [], relayPit: null, relayPlayer: null, captureFrom: null, capturePlayer: null }; job.steps.push(cur); }
        cur.relayPit = ev.pit;
        cur.relayPlayer = ev.player;
        cur = null;
      } else if (ev.type === 'capture') {
        if (!cur) { cur = { sows: [], relayPit: null, relayPlayer: null, captureFrom: null, capturePlayer: null }; job.steps.push(cur); }
        cur.captureFrom = ev.from;
        cur.capturePlayer = ev.player;
        cur = null;
      } else if (ev.type === 'sweep') {
        job.sweep = ev;
      } else if (ev.type === 'gameover') {
        job.gameover = ev;
      }
    }
    return job;
  }

  _startJob(job) {
    const pitSeeds = this.seeds.filter((s) => s.loc && s.loc.kind === 'pit' && s.loc.pit === job.sourcePit);
    job.takeSeeds = pitSeeds;
    job.phase = 'take';
    job.stepIndex = 0;
    job.sowSpawned = 0;
    job.spawnTime = 0;
    job.hand = [];
    job.relaySeeds = null;
    job.captureSeeds = null;
    job.captureFlySeeds = null;
    job.captureLaunched = false;
    job.captureLaunchTime = 0;
    job.sweepSeeds = null;
    job.sweepPlayer = null;
    job.sweepIdx = 0;
    job.sweepTimer = 0;
    job.settleTime = undefined;
    job.landedCount = 0;

    const pos = this.world.pitPosition(job.sourcePit);
    const n = pitSeeds.length;
    pitSeeds.forEach((s, i) => {
      this._leavePit(s);
      s.phase = 'flight';
      s.dest = null;
      const hx = pos.x + (i - n / 2) * 0.085;
      const hy = L.boardY + 0.60 + (i % 3) * 0.035;
      const hz = pos.z + (i % 2) * 0.09;
      s.arc = {
        from: { x: s.pos.x, y: s.pos.y, z: s.pos.z },
        to: { x: hx, y: hy, z: hz },
        t: 0, dur: 0.17 / this.speed, peak: 0.40,
        onLand: () => { s.phase = 'hand'; job.hand.push(s); }
      };
    });
  }

  _updateJob(job, dt, speed) {
    switch (job.phase) {
      case 'take': {
        if (!job.takeSeeds.some((s) => s.arc)) {
          job.phase = 'sow';
          job.spawnTime = 999; // force immediate spawn
          job.sowSpawned = 0;
          job.stepIndex = 0;
        }
        break;
      }
      case 'sow': {
        const step = job.steps[job.stepIndex];
        if (!step) { job.phase = 'finalize'; break; }
        if (job.sowSpawned >= step.sows.length) {
          const anyFlight = this.seeds.some((s) => s.arc);
          if (!anyFlight) {
            if (step.relayPit !== null && step.relayPit !== undefined) {
              job.phase = 'relay-lift';
              job.relaySeeds = null;
              job.spawnTime = 0;
            } else if (step.captureFrom !== null && step.captureFrom !== undefined) {
              job.phase = 'capture-lift';
              job.captureSeeds = null;
              job.spawnTime = 0;
            } else {
              job.phase = 'finalize';
            }
          }
          break;
        }
        const pace = (this.reduced ? 0.055 : 0.105) / speed;
        job.spawnTime += dt;
        if (job.spawnTime >= pace) {
          job.spawnTime = 0;
          const seed = job.hand.shift();
          if (seed) {
            const dest = step.sows[job.sowSpawned];
            seed.phase = 'flight';
            seed.dest = { kind: 'pit', pit: dest };
            const slot = this._seedPitSlot(dest);
            seed.pitSlot = slot;
            const tmp = { x: 0, y: 0, z: 0 };
            this.pitRest(dest, slot, tmp);
            seed.arc = {
              from: { x: seed.pos.x, y: seed.pos.y, z: seed.pos.z },
              to: { x: tmp.x, y: tmp.y, z: tmp.z },
              t: 0, dur: 0.11 / speed, peak: 0.40,
              onLand: () => {
                this._enterPit(seed, dest, slot);
                seed.phase = 'idle';
                seed.dest = null;
                seed.bounceT = 0;
                if (this.onSowLanded) this.onSowLanded(seed, dest);
              }
            };
            job.sowSpawned++;
          } else {
            // nothing left in the hand; treat this step as fully spawned
            job.sowSpawned = step.sows.length;
          }
        }
        break;
      }
      case 'relay-lift': {
        if (!job.relaySeeds) {
          const relayPit = job.steps[job.stepIndex].relayPit;
          const seeds = this.seeds.filter((s) => s.loc && s.loc.kind === 'pit' && s.loc.pit === relayPit);
          job.relaySeeds = seeds;
          job.relayPit = relayPit;
          const pos = this.world.pitPosition(relayPit);
          const n = seeds.length;
          seeds.forEach((s, i) => {
            this._leavePit(s);
            s.phase = 'flight';
            s.dest = null;
            s.arc = {
              from: { x: s.pos.x, y: s.pos.y, z: s.pos.z },
              to: { x: pos.x + (i - n / 2) * 0.085, y: L.boardY + 0.60 + (i % 3) * 0.035, z: pos.z + (i % 2) * 0.09 },
              t: 0, dur: 0.18 / speed, peak: 0.38,
              onLand: () => { s.phase = 'hand'; job.hand.push(s); }
            };
          });
          if (this.onRelayLift) this.onRelayLift();
          job.spawnTime = 0;
        }
        const anyArc = job.relaySeeds.some((s) => s.arc);
        job.spawnTime += dt;
        if (!anyArc && job.spawnTime > 0.17 / speed) {
          job.hand = job.hand.filter((s) => s.phase === 'hand');
          job.stepIndex++;
          job.phase = 'sow';
          job.sowSpawned = 0;
          job.spawnTime = 999;
          job.relaySeeds = null;
        }
        break;
      }
      case 'capture-lift': {
        if (!job.captureSeeds) {
          const step = job.steps[job.stepIndex];
          job.captureFrom = step.captureFrom;
          job.capturePlayer = step.capturePlayer;
          const seeds = this.seeds.filter((s) => s.loc && s.loc.kind === 'pit' && s.loc.pit === step.captureFrom);
          job.captureSeeds = seeds;
          const pos = this.world.pitPosition(step.captureFrom);
          const n = seeds.length;
          seeds.forEach((s, i) => {
            this._leavePit(s);
            s.phase = 'flight';
            s.dest = null;
            s.arc = {
              from: { x: s.pos.x, y: s.pos.y, z: s.pos.z },
              to: { x: pos.x + (i - n / 2) * 0.085, y: L.boardY + 0.60 + (i % 3) * 0.035, z: pos.z + (i % 2) * 0.09 },
              t: 0, dur: 0.17 / speed, peak: 0.42,
              onLand: () => { s.phase = 'hand'; job.hand.push(s); }
            };
          });
          job.spawnTime = 0;
        }
        const anyArc = job.captureSeeds.some((s) => s.arc);
        job.spawnTime += dt;
        if (!anyArc && job.spawnTime > 0.12 / speed) {
          job.capturePauseStart = job.spawnTime;
          job.captureLaunched = false;
          job.phase = 'capture-fly';
        }
        break;
      }
      case 'capture-fly': {
        const seeds = job.captureSeeds;
        if (seeds.length === 0) {
          job.phase = 'finalize';
          break;
        }
        if (!job.captureLaunched) {
          job.spawnTime = (job.spawnTime || 0) + dt;
          if (job.spawnTime < 0.15 / speed) break; // the 150ms capture pause
          job.captureLaunched = true;
          const player = job.capturePlayer;
          job.captureFlySeeds = job.hand.slice();
          job.hand = [];
          for (const s of job.captureFlySeeds) {
            s.phase = 'flight';
            s.dest = { kind: 'store', player };
            const slot = this._seedStoreSlot(player);
            s.storeSlot = slot;
            const tmp = { x: 0, y: 0, z: 0 };
            this.storeRest(player, slot, tmp);
            s.arc = {
              from: { x: s.pos.x, y: s.pos.y, z: s.pos.z },
              to: { x: tmp.x, y: tmp.y, z: tmp.z },
              t: 0, dur: 0.36 / speed, peak: 0.72,
              onLand: () => {
                this._enterStore(s, player, slot);
                s.phase = 'idle';
                s.dest = null;
                s.bounceT = 0;
                job.landedCount = (job.landedCount || 0) + 1;
              }
            };
          }
          if (this.onCaptureStarted) this.onCaptureStarted(job.capturePlayer, job.captureFlySeeds.length);
        } else {
          const anyArc = job.captureFlySeeds.some((s) => s.arc);
          if (!anyArc) {
            if (this.onCaptureEnded) this.onCaptureEnded(job.capturePlayer, job.landedCount || 0);
            job.phase = 'finalize';
          }
        }
        break;
      }
      case 'finalize': {
        const anyArc = this.seeds.some((s) => s.arc);
        const anyBounce = this.seeds.some((s) => s.bounceT >= 0);
        if (!anyArc && !anyBounce) {
          // return any stray hand seeds to the last cur pit (safety-cap fallback)
          const step = job.steps[job.stepIndex];
          const curPit = step && step.sows.length ? step.sows[step.sows.length - 1] : job.sourcePit;
          for (const s of job.hand.slice()) {
            if (s.phase !== 'hand') continue;
            job.hand = job.hand.filter((h) => h !== s);
            const slot = this._seedPitSlot(curPit);
            s.phase = 'flight';
            s.dest = { kind: 'pit', pit: curPit };
            s.pitSlot = slot;
            const tmp = { x: 0, y: 0, z: 0 };
            this.pitRest(curPit, slot, tmp);
            s.arc = {
              from: { x: s.pos.x, y: s.pos.y, z: s.pos.z },
              to: { x: tmp.x, y: tmp.y, z: tmp.z },
              t: 0, dur: 0.14, peak: 0.32,
              onLand: () => {
                this._enterPit(s, curPit, slot);
                s.phase = 'idle';
                s.dest = null;
              }
            };
          }
          if (job.sweep && job.sweep.gains && job.sweep.gains.length > 0) {
            job.phase = 'sweep';
            job.sweepSeeds = [];
            for (const g of job.sweep.gains) {
              const seeds = this.seeds.filter((s) => s.loc && s.loc.kind === 'pit' && s.loc.pit === g.pit);
              job.sweepSeeds.push(...seeds);
            }
            job.sweepPlayer = job.sweep.player;
            job.sweepIdx = 0;
            job.sweepTimer = 0;
            if (this.onSweepStarted) this.onSweepStarted();
          } else {
            job.phase = 'done';
            job.done = true;
          }
        }
        break;
      }
      case 'sweep': {
        if (job.sweepIdx >= job.sweepSeeds.length) {
          const anyArc = job.sweepSeeds.some((s) => s.arc);
          if (!anyArc) {
            job.phase = 'done';
            job.done = true;
          }
          break;
        }
        job.sweepTimer = (job.sweepTimer || 0) + dt;
        if (job.sweepTimer >= 0.055 / speed) {
          job.sweepTimer = 0;
          const s = job.sweepSeeds[job.sweepIdx++];
          const player = job.sweepPlayer;
          this._leavePit(s);
          s.phase = 'flight';
          s.dest = { kind: 'store', player };
          const slot = this._seedStoreSlot(player);
          s.storeSlot = slot;
          const tmp = { x: 0, y: 0, z: 0 };
          this.storeRest(player, slot, tmp);
          s.arc = {
            from: { x: s.pos.x, y: s.pos.y, z: s.pos.z },
            to: { x: tmp.x, y: tmp.y, z: tmp.z },
            t: 0, dur: 0.28 / speed, peak: 0.70,
            onLand: () => {
              this._enterStore(s, player, slot);
              s.phase = 'idle';
              s.dest = null;
              s.bounceT = 0;
            }
          };
        }
        break;
      }
      case 'done': {
        if (job.settleTime === undefined) job.settleTime = 0;
        job.settleTime += dt * Math.max(1, speed);
        const anyArc = this.seeds.some((s) => s.arc);
        const anyBounce = this.seeds.some((s) => s.bounceT >= 0);
        if (!anyArc && !anyBounce && job.settleTime > 0.30) {
          const onDone = job.onDone;
          const ctx = job.ctx;
          this.job = null;
          this.idleTimer = 0;
          if (onDone) onDone(ctx);
        }
        break;
      }
    }
  }

  _updateSeed(s, dt) {
    if (s.arc) {
      s.arc.t += dt;
      const dur = s.arc.dur;
      const k = Math.min(1, s.arc.t / dur);
      const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const from = s.arc.from, to = s.arc.to;
      s.pos.x = from.x + (to.x - from.x) * ease;
      s.pos.z = from.z + (to.z - from.z) * ease;
      s.pos.y = from.y + (to.y - from.y) * ease + Math.sin(Math.PI * k) * s.arc.peak;
      if (k >= 1) {
        const onLand = s.arc.onLand;
        s.arc = null;
        s.pos.x = to.x; s.pos.y = to.y; s.pos.z = to.z;
        if (onLand) onLand();
      }
    }
    if (s.bounceT >= 0) {
      s.bounceT += dt;
      const dur = 0.34;
      const b = s.bounceT;
      if (b >= dur) {
        s.bounceT = -1;
        s.pos.y = s.rest.y;
      } else {
        const k = b / dur;
        const lift = Math.abs(Math.sin(Math.PI * 3.1 * k)) * Math.exp(-4.4 * k) * 0.070;
        s.pos.y = s.rest.y + lift;
      }
    }
  }

  _syncInstances() {
    const mats = this.world.seedMeshes;
    for (const s of this.seeds) {
      const m = mats[s.geom];
      this._e.set(s.rotX, s.rotY, s.rotZ);
      this._q.setFromEuler(this._e);
      this._v3.set(s.pos.x, s.pos.y, s.pos.z);
      this._s.set(s.scale, s.scale, s.scale);
      this._m.compose(this._v3, this._q, this._s);
      m.setMatrixAt(s.localSlot, this._m);
    }
    for (let g = 0; g < 3; g++) mats[g].instanceMatrix.needsUpdate = true;
  }

  update(dt, speed) {
    this.speed = speed;
    if (!this.job && this.queue.length > 0) {
      this.job = this.queue.shift();
      this._startJob(this.job);
    }
    const job = this.job;
    if (job) this._updateJob(job, dt, speed);
    for (const s of this.seeds) this._updateSeed(s, dt);
    this._syncInstances();
  }
}
