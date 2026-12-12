// Gebeta rules engine + AI. Pure, no DOM. Shared by browser and node tests.
// Pits 0-11. Pits 0-5 player 0 (near row), 6-11 player 1 (far row).
// Sowing anticlockwise: pit i followed by (i+1) mod 12. 3 seeds per pit.

export function newBoard() {
  const b = new Array(12).fill(3);
  return b;
}

export function legalMoves(board, player) {
  const out = [];
  const lo = player * 6, hi = lo + 6;
  for (let i = lo; i < hi; i++) if (board[i] > 0) out.push(i);
  return out;
}

export function rowEmpty(board, player) {
  const lo = player * 6;
  for (let i = lo; i < lo + 6; i++) if (board[i] > 0) return false;
  return true;
}

// Apply `pit` for `player`. Mutates nothing on the caller's copy semantics:
// returns {board, stores, current, over, winner, trace} where trace describes
// the visual events of the move (lifts, sowings, captures, final sweep).
export function applyMove(boardIn, storesIn, player, pit) {
  if (!(pit >= 0 && pit < 12) || Math.floor(pit) !== pit) return null;
  const lo = player * 6;
  if (pit < lo || pit >= lo + 6) return null;
  const board = boardIn.slice();
  const stores = storesIn.slice();
  const n = board[pit];
  if (n <= 0) return null;

  const trace = { player, pit, lifts: [], sowings: [], captures: [], sweep: null, relayCount: 0 };
  let sown = 0;
  let handPit = pit;              // seeds currently "in hand", lifted from this pit
  let remaining = n;
  board[pit] = 0;
  trace.lifts.push({ pit, seeds: n });

  let ended = false;
  while (!ended) {
    let last = handPit;
    let lastWasEmpty = true;
    // Sow every seed currently in hand, one at a time.
    while (remaining > 0 && sown < 1000) {
      last = (last + 1) % 12;
      lastWasEmpty = board[last] === 0;
      board[last] += 1;
      remaining -= 1;
      sown += 1;
      trace.sowings.push({ from: handPit, to: last });
    }
    if (sown >= 1000) {
      // Safety cap: never loop forever. Put the unsown hand back.
      if (remaining > 0) board[handPit] += remaining;
      break;
    }
    const nn = (last + 1) % 12;
    if (!lastWasEmpty) {
      // Last seed landed in a pit that was occupied before it landed.
      if (board[nn] > 0) {
        // Relay: take the next pit's seeds and keep sowing from there.
        trace.lifts.push({ pit: nn, seeds: board[nn] });
        trace.relayCount += 1;
        remaining = board[nn];
        board[nn] = 0;
        handPit = nn;
        continue;
      }
      // Next pit empty: turn ends.
      ended = true;
    } else {
      // Last seed landed in a pit that was empty: capture the next pit.
      const stolen = board[nn];
      board[nn] = 0;
      stores[player] += stolen;
      trace.captures.push({ from: nn, seeds: stolen, store: player });
      ended = true;
    }
  }

  let current = 1 - player;
  let over = false;
  let winner = null;

  // End of game: if one row is empty, the other player takes the rest of the board.
  const p0Empty = rowEmpty(board, 0);
  const p1Empty = rowEmpty(board, 1);
  if (p0Empty || p1Empty) {
    over = true;
    if (p0Empty && !p1Empty) {
      let sum = 0;
      for (let i = 6; i < 12; i++) sum += board[i];
      stores[1] += sum;
      trace.sweep = { to: 1, before: board.slice() };
      for (let i = 6; i < 12; i++) board[i] = 0;
    } else if (p1Empty && !p0Empty) {
      let sum = 0;
      for (let i = 0; i < 6; i++) sum += board[i];
      stores[0] += sum;
      trace.sweep = { to: 0, before: board.slice() };
      for (let i = 0; i < 6; i++) board[i] = 0;
    } // both empty: nothing moves
    winner = stores[0] > stores[1] ? 0 : stores[1] > stores[0] ? 1 : null;
  }

  return { board, stores, current, over, winner, trace };
}

// ---------- AI ----------

// Evaluation from `player`'s point of view: store difference + pit mobility.
function evaluate(board, stores, player) {
  const opp = 1 - player;
  let s = stores[player] - stores[opp];
  let mob = 0;
  for (let i = player * 6; i < player * 6 + 6; i++) {
    if (board[i] > 0) {
      mob += 1;
      // Pits with more seeds give more options later; small preference.
      s += board[i] * 0.01;
    }
  }
  for (let i = opp * 6; i < opp * 6 + 6; i++) {
    if (board[i] > 0) mob -= 0.5;
  }
  return s + mob * 0.08;
}

function negamax(board, stores, player, depth, alpha, beta) {
  const moves = legalMoves(board, player);
  if (depth <= 0 || moves.length === 0) {
    if (moves.length === 0) {
      // Current player cannot move: game is effectively over; sweep by rules.
      return -evaluate(board, stores, 1 - player);
    }
    return evaluate(board, stores, player);
  }
  let best = -Infinity;
  // Order: pits with more seeds first (helps pruning).
  const lo = player * 6;
  const order = [];
  for (let i = lo; i < lo + 6; i++) if (board[i] > 0) order.push(i);
  order.sort((a, b) => board[b] - board[a]);
  for (const pit of order) {
    const r = applyMove(board, stores, player, pit);
    const v = -negamax(r.board, r.stores, 1 - player, depth - 1, -beta, -alpha);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Deterministic best move: highest score, ties broken by lowest pit.
export function bestMove(board, stores, player, depth = 7) {
  const moves = legalMoves(board, player);
  if (moves.length === 0) return -1;
  let best = -Infinity;
  let bestPit = moves[0];
  // Visit lowest pit first so ties break to the lowest pit.
  for (const pit of moves) {
    const r = applyMove(board, stores, player, pit);
    const v = -negamax(r.board, r.stores, 1 - player, depth - 1, -Infinity, Infinity);
    if (v > best + 1e-9) {
      best = v;
      bestPit = pit;
    }
  }
  return bestPit;
}

// Seeded RNG (mulberry32).
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}