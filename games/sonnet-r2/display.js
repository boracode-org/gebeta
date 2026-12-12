/* Display model: what the player SEES. Seeds, stacks, hand, label counts and the move animation queue.
   Independent of three.js so it can run (and be tested) anywhere. */
import { pitXZ, storeXZ, slotPit, slotStore } from './layout.js';

const N = 36;
const HAND_Y = 1.35;
const tmp = { x: 0, y: 0, z: 0 };
const tmp2 = { x: 0, z: 0 };

export class Display {
  constructor(cb) {
    this.cb = cb;
    this.reduced = false;
    this.X = new Float32Array(N); this.Y = new Float32Array(N); this.Z = new Float32Array(N);
    this.spin = new Float32Array(N);
    this.mode = new Uint8Array(N); // 0 rest 1 flight 2 hand 3 bounce
    this.sx = new Float32Array(N); this.sy = new Float32Array(N); this.sz = new Float32Array(N);
    this.tx = new Float32Array(N); this.ty = new Float32Array(N); this.tz = new Float32Array(N);
    this.t0 = new Float64Array(N); this.dur = new Float32Array(N); this.arc = new Float32Array(N);
    this.dest = new Uint8Array(N); this.destIdx = new Int8Array(N);
    this.srcKind = new Int8Array(N); this.srcIdx = new Int8Array(N); // -1 none, 0 pit, 1 store
    this.started = new Uint8Array(N); this.handSlot = new Uint8Array(N);
    this.tb = new Float64Array(N);
    this.pitStack = []; this.storeStack = [[], []];
    for (let i = 0; i < 12; i++) this.pitStack.push([]);
    this.shown = new Int16Array(12); this.shownStore = new Int16Array(2);
    this.hand = { x: 0, y: 3, z: 6, tx: 0, ty: 3, tz: 6, vis: false, carry: [], hideAt: 0 };
    this.flying = 0; this.handIn = 0;
    this.queue = []; this.cur = null; this.nextAt = 0; this.last = 0;
    this.labelsDirty = true;
    this.snapTo([3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], [0, 0]);
  }

  /* ---- instant placement ---- */
  snapTo(board, stores) {
    for (let i = 0; i < 12; i++) this.pitStack[i].length = 0;
    this.storeStack[0].length = 0; this.storeStack[1].length = 0;
    this.hand.carry.length = 0; this.flying = 0; this.handIn = 0;
    let id = 0;
    for (let p = 0; p < 12; p++) {
      for (let k = 0; k < board[p] && id < N; k++, id++) {
        this.pitStack[p].push(id); slotPit(p, k, id, tmp); this._rest(id, tmp);
      }
      this.shown[p] = Math.min(board[p], N);
    }
    for (let s = 0; s < 2; s++) {
      for (let k = 0; k < stores[s] && id < N; k++, id++) {
        this.storeStack[s].push(id); slotStore(s, k, id, tmp); this._rest(id, tmp);
      }
      this.shownStore[s] = stores[s];
    }
    for (; id < N; id++) { this.mode[id] = 0; this.X[id] = 0; this.Y[id] = -50; this.Z[id] = 0; }
    this.labelsDirty = true;
  }
  _rest(id, p) { this.mode[id] = 0; this.X[id] = p.x; this.Y[id] = p.y; this.Z[id] = p.z; this.srcKind[id] = -1; }

  hardReset(board, stores) {
    this.queue.length = 0; this.cur = null; this.nextAt = 0;
    this.hand.vis = false; this.hand.tx = 0; this.hand.ty = 3; this.hand.tz = 6;
    this.snapTo(board, stores);
  }

  matches(board, stores) {
    for (let i = 0; i < 12; i++) if (this.shown[i] !== board[i]) return false;
    return this.shownStore[0] === stores[0] && this.shownStore[1] === stores[1];
  }

  /* ---- queue ---- */
  enqueue(rec) {
    let est = 0;
    for (const e of rec.events) {
      est += e.t === 'sow' ? 115 : e.t === 'lift' ? 560 : e.t === 'relay' ? 760 : e.t === 'capture' ? (e.n ? 1100 : 120) : e.t === 'sweep' ? 150 : 150;
    }
    rec.est = est; rec.queuedAt = performance.now();
    for (const e of rec.events) e.ph = 0;
    this.queue.push(rec);
  }
  busy() { return !!this.cur || this.queue.length > 0 || this.flying > 0; }

  _speed() {
    const pending = this.queue.length;
    let T = this.cur ? this.cur.est : 0;
    for (let i = 0; i < pending; i++) T += this.queue[i].est;
    let sp = pending > 0 ? 0.55 / (1 + 0.25 * (pending - 1)) : 1;
    sp = Math.min(sp, 5500 / Math.max(T, 1));
    if (this.reduced) sp *= 0.6;
    return Math.max(sp, 0.02);
  }

  /* ---- launching seeds ---- */
  _fly(id, now, delay, dur, arc, destKind, destIdx) {
    this.mode[id] = 1; this.started[id] = 0;
    this.sx[id] = this.X[id]; this.sy[id] = this.Y[id]; this.sz[id] = this.Z[id];
    this.t0[id] = now + delay; this.dur[id] = dur; this.arc[id] = arc;
    this.dest[id] = destKind; this.destIdx[id] = destIdx;
    this.flying++;
    if (destKind === 2) this.handIn++;
  }

  _liftToHand(pit, now, sp) {
    const st = this.pitStack[pit], n = st.length;
    for (let j = 0; j < n; j++) {
      const id = st.pop();
      this.srcKind[id] = 0; this.srcIdx[id] = pit;
      this.handSlot[id] = this.hand.carry.length;
      this.hand.carry.push(id);
      this._fly(id, now, j * 16 * sp, Math.max(25, 200 * sp), 0.5, 2, 0);
    }
  }

  _sendToStore(pit, to, now, sp, stagger, dur, arc) {
    const st = this.pitStack[pit], n = st.length;
    for (let j = 0; j < n; j++) {
      const id = st.pop();
      this.srcKind[id] = 0; this.srcIdx[id] = pit;
      const k = this.storeStack[to].length;
      this.storeStack[to].push(id);
      slotStore(to, k, id, tmp);
      this.tx[id] = tmp.x; this.ty[id] = tmp.y; this.tz[id] = tmp.z;
      this._fly(id, now, j * stagger * sp, Math.max(30, dur * sp), arc, 1, to);
    }
  }

  _handOffset(slot, out) {
    const r = 0.1 * Math.sqrt(slot + 0.5), a = slot * 2.4;
    out.x = Math.cos(a) * r; out.z = Math.sin(a) * r; out.y = -0.2 + Math.floor(slot / 8) * 0.14;
  }

  /* ---- per frame ---- */
  update(now) {
    const dt = Math.min(Math.max(now - this.last, 0), 100); this.last = now;
    const h = this.hand, k = 1 - Math.exp(-dt * 0.016);
    h.x += (h.tx - h.x) * k; h.y += (h.ty - h.y) * k; h.z += (h.tz - h.z) * k;
    if (h.hideAt && now > h.hideAt) { h.vis = false; h.hideAt = 0; }

    for (let i = 0; i < N; i++) {
      const m = this.mode[i];
      if (m === 1) this._flight(i, now);
      else if (m === 2) {
        this._handOffset(this.handSlot[i], tmp2);
        this.X[i] = h.x + tmp2.x; this.Y[i] = h.y + tmp2.y; this.Z[i] = h.z + tmp2.z;
      } else if (m === 3) {
        const s = (now - this.tb[i]) / 1000;
        if (s > 0.5) { this.mode[i] = 0; this.Y[i] = this.ty[i]; }
        else this.Y[i] = this.ty[i] + 0.11 * Math.exp(-s * 9) * Math.abs(Math.sin(s * 24));
      }
    }

    // safety net: never stay behind the game by more than ~6.5 s
    if ((this.cur && now - this.cur.queuedAt > 6500) || (this.queue.length && now - this.queue[0].queuedAt > 6500)) this._fastForward();

    if (!this.cur && this.queue.length) {
      const rec = this.queue.shift();
      if (!this.matches(rec.pre.board, rec.pre.stores)) this.snapTo(rec.pre.board, rec.pre.stores);
      this.cur = rec; rec.i = 0; this.nextAt = now;
      if (this.cb.onMoveStart) this.cb.onMoveStart(rec);
    }
    if (this.cur) this._step(now);
  }

  _fastForward() {
    const all = (this.cur ? [this.cur] : []).concat(this.queue);
    this.cur = null; this.queue.length = 0;
    const last = all[all.length - 1];
    this.snapTo(last.post.board, last.post.stores);
    this.hand.vis = false;
    if (this.cb.onMoveEnd) for (const r of all) this.cb.onMoveEnd(r);
  }

  _flight(i, now) {
    const t0 = this.t0[i];
    if (now < t0) return;
    if (!this.started[i]) {
      this.started[i] = 1;
      if (this.srcKind[i] === 0) { this.shown[this.srcIdx[i]]--; this.labelsDirty = true; }
      this.srcKind[i] = -1;
    }
    let u = (now - t0) / this.dur[i];
    const hand = this.dest[i] === 2;
    if (hand) {
      this._handOffset(this.handSlot[i], tmp2);
      this.tx[i] = this.hand.tx + tmp2.x; this.ty[i] = this.hand.ty + tmp2.y; this.tz[i] = this.hand.tz + tmp2.z;
    }
    if (u >= 1) {
      this.flying--;
      const d = this.dest[i];
      if (d === 2) { this.handIn--; this.mode[i] = 2; return; }
      this.X[i] = this.tx[i]; this.Y[i] = this.ty[i]; this.Z[i] = this.tz[i];
      this.mode[i] = 3; this.tb[i] = now;
      if (d === 0) this.shown[this.destIdx[i]]++; else this.shownStore[this.destIdx[i]]++;
      this.labelsDirty = true;
      if (this.cb.onLand) this.cb.onLand(d, this.destIdx[i]);
      return;
    }
    const e = u * u * (3 - 2 * u);
    this.X[i] = this.sx[i] + (this.tx[i] - this.sx[i]) * e;
    this.Z[i] = this.sz[i] + (this.tz[i] - this.sz[i]) * e;
    this.Y[i] = this.sy[i] + (this.ty[i] - this.sy[i]) * e + this.arc[i] * 4 * u * (1 - u);
    this.spin[i] += 0.3;
  }

  _step(now) {
    const m = this.cur, ev = m.events, h = this.hand, cb = this.cb;
    let guard = 0;
    while (m.i < ev.length && now >= this.nextAt && guard++ < 400) {
      const e = ev[m.i], sp = this._speed();
      switch (e.t) {
        case 'lift':
          if (e.ph === 0) {
            const was = h.vis;
            h.vis = true; h.hideAt = 0; h.player = m.player;
            pitXZ(e.pit, tmp2);
            if (!was) { h.x = tmp2.x; h.y = 3; h.z = m.player === 0 ? 5 : -5; }
            h.tx = tmp2.x; h.ty = HAND_Y; h.tz = tmp2.z;
            this.nextAt = now + 150 * sp; e.ph = 1;
          } else {
            this._liftToHand(e.pit, now, sp);
            if (cb.onLift) cb.onLift(false);
            this.nextAt = now + (260 + e.n * 16) * sp; m.i++;
          }
          break;
        case 'sow': {
          if (this.handIn > 0) return;
          pitXZ(e.pit, tmp2);
          h.tx = tmp2.x; h.ty = HAND_Y; h.tz = tmp2.z;
          const id = h.carry.pop();
          if (id !== undefined) {
            const st = this.pitStack[e.pit], kk = st.length;
            st.push(id);
            slotPit(e.pit, kk, id, tmp);
            this.tx[id] = tmp.x; this.ty[id] = tmp.y; this.tz[id] = tmp.z;
            this.srcKind[id] = -1;
            this._fly(id, now, 0, Math.max(25, 230 * sp), 0.85, 0, e.pit);
          }
          this.nextAt = now + 115 * sp; m.i++;
          break;
        }
        case 'relay':
          if (e.ph === 0) {
            if (this.flying > 0) return;
            pitXZ(e.pit, tmp2);
            h.tx = tmp2.x; h.ty = HAND_Y; h.tz = tmp2.z;
            if (cb.onRelay) cb.onRelay(m, e);
            this.nextAt = now + 300 * sp; e.ph = 1;
          } else {
            this._liftToHand(e.pit, now, sp);
            if (cb.onLift) cb.onLift(true);
            this.nextAt = now + (240 + e.n * 16) * sp; m.i++;
          }
          break;
        case 'capture':
          if (e.ph === 0) {
            if (this.flying > 0) return;
            if (e.n === 0 || this.pitStack[e.pit].length === 0) { this.nextAt = now + 120 * sp; m.i++; break; }
            if (cb.onCapturePause) cb.onCapturePause(e.pit);
            this.nextAt = now + 150 * sp; e.ph = 1;
          } else if (e.ph === 1) {
            this._sendToStore(e.pit, e.to, now, sp, 10, 430, 1.6);
            e.ph = 2; this.nextAt = now + 1;
          } else {
            if (this.flying > 0) return;
            storeXZ(e.to, tmp2);
            if (cb.onCapture) cb.onCapture(m, e, tmp2.x, tmp2.z);
            this.nextAt = now + 260 * sp; m.i++;
          }
          break;
        case 'sweep':
          if (e.ph === 0 && m.sweepWait !== true) {
            if (this.flying > 0) return;
            m.sweepWait = true;
          }
          this._sendToStore(e.pit, e.to, now, sp, 14, 380, 1.1);
          this.nextAt = now + 120 * sp; m.i++;
          break;
        case 'end':
          if (this.flying > 0) return;
          h.ty = 3; h.tz = m.player === 0 ? 6 : -6; h.hideAt = now + 500;
          this.nextAt = now + 60 * sp; m.i++;
          break;
        default: m.i++;
      }
    }
    if (m.i >= ev.length && now >= this.nextAt && this.flying === 0) {
      this.cur = null;
      if (!this.matches(m.post.board, m.post.stores)) this.snapTo(m.post.board, m.post.stores);
      if (cb.onMoveEnd) cb.onMoveEnd(m);
    }
  }
}
