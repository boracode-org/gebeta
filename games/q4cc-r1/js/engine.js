/*
 * Gebeta rules engine + AI. Pure JS, no DOM. Shared by the browser game
 * (ES module import) and the node test scripts.
 *
 * Rules (R-RULES):
 *  - 12 pits, 3 seeds each. Pits 0-5 player 0 (near row), 6-11 player 1 (far row).
 *  - Sowing anticlockwise: pit i is followed by pit (i+1) mod 12. No store is
 *    skipped or used while sowing.
 *  - Relay: if the last seed lands in a pit that was occupied before it landed
 *    (now >= 2), look at the next pit: empty -> turn ends; else take all of the
 *    next pit's seeds and keep sowing from there.
 *  - Capture: if the last seed lands in a pit that was empty before (now == 1),
 *    the mover takes every seed in the next pit (possibly 0) into their store.
 *  - Safety cap: a turn that has sown 1000 seeds in total ends there.
 *  - After each turn the other player is current. If one row is empty the game
 *    is over: the other player takes every seed still on the board (if both rows
 *    are empty, nothing moves). Larger store wins; equal stores draw.
 */

export const N = 12;
export const START_BOARD = [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3];
export const CAP = 1000;

export function newState() {
  return { board: START_BOARD.slice(), stores: [0, 0], current: 0, over: false, winner: null };
}

export function rowSum(board, p) {
  let s = 0;
  if (p === 0) { for (let i = 0; i < 6; i++) s += board[i]; }
  else { for (let i = 6; i < 12; i++) s += board[i]; }
  return s;
}

export function legalMoves(st) {
  const out = [];
  if (st.over) return out;
  const lo = st.current * 6, hi = lo + 6;
  for (let i = lo; i < hi; i++) if (st.board[i] > 0) out.push(i);
  return out;
}

/*
 * Apply a move for the CURRENT player, mutating st in place.
 * Returns null when illegal (nothing changes), otherwise an event object:
 *   { pit, picked, relays:[{pit,seeds}], captured:{pit,seeds,to}|null,
 *     sown, capped, gameOver, sweep:[{pit,to,seeds}]|null, winner }
 * `sweep` is non-null only when the game ended on this turn.
 */
export function applyMove(st, pit) {
  if (!Number.isInteger(pit) || pit < 0 || pit >= N) return null;
  if (st.over) return null;
  if (pit < 6 !== (st.current === 0)) return null; // wrong row
  const b = st.board;
  const seeds = b[pit];
  if (seeds <= 0) return null;

  const mover = st.current;
  b[pit] = 0;
  let cur = pit;
  let n = seeds;
  let sown = 0;
  let capped = false;
  const relays = [];
  let captured = null;
  let lastPit = pit;

  for (;;) {
    let i = cur;
    for (let k = 0; k < n; k++) {
      i = (i + 1) % N;
      b[i]++;
      sown++;
      lastPit = i;
      if (sown >= CAP) { capped = true; break; }
    }
    if (capped) break;
    const next = (lastPit + 1) % N;
    if (b[lastPit] >= 2) {
      // last pit was occupied before the seed landed -> relay?
      if (b[next] === 0) break; // turn ends, no capture
      const rn = b[next];
      relays.push({ pit: next, seeds: rn });
      b[next] = 0;
      n = rn;
      cur = next;
    } else {
      // last pit was empty before -> capture the next pit
      captured = { pit: next, seeds: b[next], to: mover };
      st.stores[mover] += b[next];
      b[next] = 0;
      break;
    }
  }

  st.current = 1 - mover;

  // end of game?
  const e0 = rowSum(b, 0) === 0;
  const e1 = rowSum(b, 1) === 0;
  let sweep = null;
  let winner = null;
  if (e0 || e1) {
    st.over = true;
    if (!(e0 && e1)) {
      const t = e0 ? 1 : 0;
      let s = 0;
      sweep = [];
      for (let i = 0; i < N; i++) {
        if (b[i] > 0) { sweep.push({ pit: i, to: t, seeds: b[i] }); s += b[i]; b[i] = 0; }
      }
      st.stores[t] += s;
    }
    winner = st.stores[0] > st.stores[1] ? 0 : (st.stores[1] > st.stores[0] ? 1 : null);
    st.winner = winner;
  }

  return {
    pit, picked: seeds, relays, captured, sown, capped,
    gameOver: st.over, sweep, winner,
  };
}

/* ------------------------------------------------------------------ */
/* AI                                                                  */
/* ------------------------------------------------------------------ */

function evalPos(b, stores, side) {
  // store difference + pit mobility (plus a small seed-count term)
  let myRow = 0, opRow = 0, mm = 0, om = 0;
  const myLo = side * 6, opLo = (1 - side) * 6;
  for (let i = myLo; i < myLo + 6; i++) { if (b[i] > 0) mm++; myRow += b[i]; }
  for (let i = opLo; i < opLo + 6; i++) { if (b[i] > 0) om++; opRow += b[i]; }
  const myStore = side === 0 ? stores[0] : stores[1];
  const opStore = side === 0 ? stores[1] : stores[0];
  return (myStore - opStore) * 12 + (mm - om) * 2 + (myRow - opRow) * 0.35;
}

const MATE = 100000;

function negamax(b, stores, side, depth, alpha, beta, deadline, nodes) {
  nodes.n++;
  if ((nodes.n & 127) === 0 && performanceNow() > deadline) { nodes.stop = true; return 0; }
  const meLo = side * 6;
  let best = -Infinity;
  let any = false;
  for (let i = meLo; i < meLo + 6; i++) {
    const seeds = b[i];
    if (seeds === 0) continue;
    any = true;
    // clone-and-apply (small boards; fast enough with alpha-beta + cutoffs)
    const nb = b.slice();
    const ns = stores.slice();
    nb[i] = 0;
    let cur = i, n = seeds, sown = 0, capped = false, last = i;
    for (;;) {
      let j = cur;
      for (let k = 0; k < n; k++) {
        j = (j + 1) % 12;
        nb[j]++;
        sown++;
        last = j;
        if (sown >= CAP) { capped = true; break; }
      }
      if (capped) break;
      const nx = (last + 1) % 12;
      if (nb[last] >= 2) {
        if (nb[nx] === 0) break;
        const rn = nb[nx];
        nb[nx] = 0;
        n = rn;
        cur = nx;
      } else {
        ns[side] += nb[nx];
        nb[nx] = 0;
        break;
      }
    }
    const opp = 1 - side;
    const e0 = rowSum(nb, 0) === 0, e1 = rowSum(nb, 1) === 0;
    let v;
    if (e0 || e1) {
      if (e0 && e1) {
        v = (ns[side] - ns[opp]) * 12;
      } else {
        const t = e0 ? 1 : 0;
        let s = 0;
        for (let q = 0; q < 12; q++) s += nb[q];
        ns[t] += s;
        v = (ns[side] - ns[opp]) * 12;
        if (ns[side] > ns[opp]) v += MATE;
      }
    } else if (depth <= 1) {
      v = evalPos(nb, ns, side);
    } else {
      v = -negamax(nb, ns, opp, depth - 1, -beta, -alpha, deadline, nodes);
    }
    if (nodes.stop) return 0;
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  if (!any) {
    // current player has no move: game is effectively over; score the stores
    return (stores[side] - stores[1 - side]) * 12;
  }
  return best;
}

function performanceNow() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/* Deterministic search for `side`. Returns {pit, depth, nodes, ms}.
 * Depths 2..MIN_FORCE_DEPTH always complete (the spec requires >= 6 plies);
 * deeper iterative passes stop at the time budget. */
const MIN_FORCE_DEPTH = 6;

export function searchBest(st, side, maxDepth, timeMs) {
  const t0 = performanceNow();
  const hardDeadline = t0 + timeMs;
  const moves = [];
  {
    const lo = side * 6;
    for (let i = lo; i < lo + 6; i++) if (st.board[i] > 0) moves.push(i);
  }
  if (moves.length === 0) return { pit: -1, depth: 0, nodes: 0, ms: 0 };
  if (moves.length === 1) return { pit: moves[0], depth: 1, nodes: 1, ms: performanceNow() - t0 };

  // order root moves by immediate store gain (stable: ties keep lowest pit first)
  const scored = moves.map((m) => {
    const nb = st.board.slice();
    const ns = st.stores.slice();
    let cur = m, n = nb[m], sown = 0, capped = false, last = m;
    nb[m] = 0;
    for (;;) {
      let j = cur;
      for (let k = 0; k < n; k++) {
        j = (j + 1) % 12; nb[j]++; sown++; last = j;
        if (sown >= CAP) { capped = true; break; }
      }
      if (capped) break;
      const nx = (last + 1) % 12;
      if (nb[last] >= 2) {
        if (nb[nx] === 0) break;
        const rn = nb[nx]; nb[nx] = 0; n = rn; cur = nx;
      } else { ns[side] += nb[nx]; nb[nx] = 0; break; }
    }
    return { m, gain: ns[side] - st.stores[side] };
  });
  scored.sort((a, b) => b.gain - a.gain);
  const ordered = scored.map((s) => s.m);

  const nodes = { n: 0, stop: false };
  let bestPit = ordered[0];
  let reached = 0;
  for (let d = 2; d <= maxDepth; d++) {
    const deadline = d <= MIN_FORCE_DEPTH ? Infinity : hardDeadline;
    let alpha = -Infinity;
    let localBest = ordered[0];
    let localVal = -Infinity;
    for (const m of ordered) {
      const nb = st.board.slice();
      const ns = st.stores.slice();
      // replay the move on the copy (same logic as applyMove)
      let cur = m, n = nb[m], sown = 0, capped = false, last = m;
      nb[m] = 0;
      for (;;) {
        let j = cur;
        for (let k = 0; k < n; k++) {
          j = (j + 1) % 12;
          nb[j]++;
          sown++;
          last = j;
          if (sown >= CAP) { capped = true; break; }
        }
        if (capped) break;
        const nx = (last + 1) % 12;
        if (nb[last] >= 2) {
          if (nb[nx] === 0) break;
          const rn = nb[nx];
          nb[nx] = 0;
          n = rn;
          cur = nx;
        } else {
          ns[side] += nb[nx];
          nb[nx] = 0;
          break;
        }
      }
      const opp = 1 - side;
      const e0 = rowSum(nb, 0) === 0, e1 = rowSum(nb, 1) === 0;
      let v;
      if (e0 || e1) {
        if (e0 && e1) v = (ns[side] - ns[opp]) * 12;
        else {
          const t = e0 ? 1 : 0;
          let s = 0;
          for (let q = 0; q < 12; q++) s += nb[q];
          ns[t] += s;
          v = (ns[side] - ns[opp]) * 12 + (ns[side] > ns[opp] ? MATE : 0);
        }
      } else {
        v = -negamax(nb, ns, opp, d - 1, -Infinity, -alpha, deadline, nodes);
      }
      if (nodes.stop) break;
      if (v > localVal || (v === localVal && m < localBest)) { localVal = v; localBest = m; }
      if (v > alpha) alpha = v;
    }
    if (nodes.stop) break;
    bestPit = localBest;
    reached = d;
    if (performanceNow() > deadline) break;
  }
  return { pit: bestPit, depth: reached, nodes: nodes.n, ms: performanceNow() - t0 };
}

/* mulberry32 — small deterministic PRNG seeded by reset(). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}