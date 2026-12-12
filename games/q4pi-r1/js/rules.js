// Gebeta rules engine — pure, no dependencies.
// Pits 0..5 player 0 (near row), 6..11 player 1 (far row).
// Sowing anticlockwise: pit i -> (i+1) mod 12. Start position: 3 seeds per pit.

export const N = 12;

export function freshBoard() {
  const b = new Array(N).fill(3);
  return b;
}

export function rowOf(pit) { return pit < 6 ? 0 : 1; }

export function legalMoves(board, current) {
  const out = [];
  const lo = current * 6, hi = lo + 6;
  for (let i = lo; i < hi; i++) if (board[i] > 0) out.push(i);
  return out;
}

// Apply a move for `current`. Mutates state {board, stores, current, over, winner}.
// If rec is provided (array), records the turn details for animation:
//   rec = { player, pit, phases:[{pit,count}], sowSeq:[{src,to}], capture:{pit,count,store}|null,
//           endedBy:'relay'|'capture'|'cap', relayCount, capturedTotal, sweep:[{pit,count,store}]|null }
export function applyMove(st, pit, rec) {
  if (st.over) return false;
  if (!Number.isInteger(pit) || pit < 0 || pit >= N) return false;
  const cur = st.current;
  if (rowOf(pit) !== cur) return false;
  const b = st.board;
  if (b[pit] <= 0) return false;

  const R = rec ? {
    player: cur, pit,
    phases: [], sowSeq: [],
    capture: null, endedBy: 'relay', relayCount: 0, capturedTotal: 0,
    sweep: null
  } : null;

  let hand = b[pit];
  b[pit] = 0;
  if (R) R.phases.push({ pit, count: hand });

  let lastPit = pit;
  let sownTotal = 0;
  let src = pit; // hand origin for the current pass
  let guard = 0;

  while (true) {
    for (let k = 0; k < hand; k++) {
      lastPit = (lastPit + 1) % N;
      b[lastPit]++;
      sownTotal++;
      if (R) R.sowSeq.push({ src, to: lastPit });
      if (sownTotal >= 1000) break;
    }
    if (sownTotal >= 1000) { if (R) R.endedBy = 'cap'; break; }

    if (b[lastPit] >= 2) {
      // last seed landed in a pit that was occupied -> relay check
      const nxt = (lastPit + 1) % N;
      if (b[nxt] === 0) { if (R) R.endedBy = 'relay'; break; } // turn ends, next empty
      // lift the next pit's seeds and keep sowing
      const take = b[nxt];
      b[nxt] = 0;
      if (R) {
        R.phases.push({ pit: nxt, count: take });
        R.relayCount++;
      }
      hand = take;
      src = nxt;
      lastPit = nxt;
      // note: after lifting, the hand starts from the emptied pit; first seed goes to (nxt+1)%12
      // (handled by the loop incrementing lastPit before sowing)
      if (++guard > 200) break; // safety, unreachable in real play
    } else {
      // last seed landed in a now-empty pit -> capture the next pit
      const nxt = (lastPit + 1) % N;
      const cap = b[nxt];
      b[nxt] = 0;
      st.stores[cur] += cap;
      if (R) {
        R.capture = { pit: nxt, count: cap, store: cur };
        R.capturedTotal = cap;
      }
      if (R) R.endedBy = 'capture';
      break;
    }
  }

  // switch turn
  st.current = 1 - cur;

  // game end check: either row empty
  let row0 = 0, row1 = 0;
  for (let i = 0; i < 6; i++) row0 += b[i];
  for (let i = 6; i < 12; i++) row1 += b[i];
  if (row0 === 0 || row1 === 0) {
    st.over = true;
    if (row0 === 0 && row1 === 0) {
      st.winner = null;
    } else {
      const sweeper = (row0 === 0 ? 1 : 0); // the player whose row is not empty
      st.stores[sweeper] += (sweeper === 0 ? row0 : row1);
      const sweep = [];
      for (let i = 0; i < N; i++) {
        if (b[i] > 0) sweep.push({ pit: i, count: b[i], store: sweeper });
      }
      if (R) R.sweep = sweep;
      for (let i = 0; i < N; i++) b[i] = 0;
      st.winner = st.stores[0] > st.stores[1] ? 0 : (st.stores[1] > st.stores[0] ? 1 : null);
    }
  }

  if (rec !== undefined) {
    if (rec) rec.push(R);
  }
  return true;
}

// Deterministic total check helper
export function totalSeeds(st) {
  let t = st.stores[0] + st.stores[1];
  for (let i = 0; i < N; i++) t += st.board[i];
  return t;
}

// Fast copy for search: flat board + stores, minimal state
export class Sim {
  constructor() {
    this.board = new Int8Array(N);
    this.stores = new Int16Array(2);
    this.current = 0;
    this.over = false;
  }
  load(st) {
    for (let i = 0; i < N; i++) this.board[i] = st.board[i];
    this.stores[0] = st.stores[0];
    this.stores[1] = st.stores[1];
    this.current = st.current;
    this.over = st.over;
  }
  clone() {
    const c = new Sim();
    c.board.set(this.board);
    c.stores.set(this.stores);
    c.current = this.current;
    c.over = this.over;
    return c;
  }
  // apply move, no recording; returns false if illegal
  move(pit) {
    if (this.over) return false;
    const cur = this.current;
    if (pit < 0 || pit > 11) return false;
    if ((pit < 6 ? 0 : 1) !== cur) return false;
    const b = this.board;
    let hand = b[pit];
    if (hand <= 0) return false;
    b[pit] = 0;
    let lastPit = pit;
    let sownTotal = 0;
    while (true) {
      for (let k = 0; k < hand; k++) {
        lastPit = (lastPit + 1) % N;
        b[lastPit]++;
        sownTotal++;
        if (sownTotal >= 1000) break;
      }
      if (sownTotal >= 1000) break;
      if (b[lastPit] >= 2) {
        const nxt = (lastPit + 1) % N;
        if (b[nxt] === 0) break;
        hand = b[nxt];
        b[nxt] = 0;
        lastPit = nxt;
      } else {
        const nxt = (lastPit + 1) % N;
        this.stores[cur] += b[nxt];
        b[nxt] = 0;
        break;
      }
    }
    this.current = 1 - cur;
    let r0 = 0, r1 = 0;
    for (let i = 0; i < 6; i++) r0 += b[i];
    for (let i = 6; i < 12; i++) r1 += b[i];
    if (r0 === 0 || r1 === 0) {
      this.over = true;
      if (r0 === 0 && r1 === 0) {
        // nothing moves
      } else {
        const sweeper = (r0 === 0 ? 1 : 0);
        this.stores[sweeper] += (sweeper === 0 ? r0 : r1);
        for (let i = 0; i < N; i++) b[i] = 0;
      }
    }
    return true;
  }
}