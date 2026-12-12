// Computer opponents for Gebeta.
// Levels: newcomer (random), neighbour (greedy + noise), elder (negamax
// alpha-beta, deterministic, ties broken by lowest pit).

import { legalMoves, applyMove, cloneState } from './rules.js';

export const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', blurb: 'Fresh to the board and full of optimism.' },
  { id: 'neighbour', name: 'Neighbour', blurb: 'Plays the open pits and enjoys a chat.' },
  { id: 'elder', name: 'Village Elder', blurb: 'Has seen every harvest. Counts to the end.' },
];

const NODE_CAP = 150000; // keeps every move well under a second

function evaluate(s, me) {
  // store difference + mobility
  let storeDiff = s.stores[me] - s.stores[1 - me];
  let mob = 0;
  const lo = s.current * 6;
  for (let i = lo; i < lo + 6; i++) if (s.board[i] > 0) mob++;
  // small preference for keeping seeds near home is unnecessary; store diff
  // dominates late game, mobility guides the middle.
  return storeDiff * 10 + (s.current === me ? mob : -mob);
}

function negamax(s, depth, alpha, beta, me, ctx) {
  ctx.nodes++;
  if (s.over) {
    const diff = s.stores[me] - s.stores[1 - me];
    return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
  }
  if (depth <= 0 || ctx.nodes > NODE_CAP) return evaluate(s, me);
  const moves = legalMoves(s);
  if (moves.length === 0) return evaluate(s, me); // should not happen
  if (s.current === me) {
    let best = -Infinity;
    for (const m of moves) {
      const c = cloneState(s);
      applyMove(c, m);
      const v = negamax(c, depth - 1, alpha, beta, me, ctx);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      const c = cloneState(s);
      applyMove(c, m);
      const v = negamax(c, depth - 1, alpha, beta, me, ctx);
      if (v < best) best = v;
      if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
    return best;
  }
}

// Deterministic best move for `s.current` at full strength.
function bestMove(state, depth = 7) {
  const me = state.current;
  const moves = legalMoves(state);
  if (moves.length === 0) return -1;
  if (moves.length === 1) return moves[0];
  const ctx = { nodes: 0 };
  let best = -Infinity;
  let bestPit = moves[0];
  let alpha = -Infinity;
  for (const m of moves) {
    const c = cloneState(state);
    applyMove(c, m);
    const v = negamax(c, depth - 1, alpha, Infinity, me, ctx);
    if (v > best) {
      best = v;
      bestPit = m;
    }
    if (best > alpha) alpha = best;
  }
  return bestPit;
}

// `rng` is a seeded () => [0,1) function or null.
function chooseMove(state, id, rng) {
  const moves = legalMoves(state);
  if (moves.length === 0) return -1;
  if (id === 'elder') return bestMove(state);
  if (id === 'neighbour') {
    // greedy one-ply with noise, seeded
    let best = -Infinity;
    let pool = [];
    for (const m of moves) {
      const c = cloneState(state);
      const info = applyMove(c, m);
      let v = (c.stores[state.current] - c.stores[1 - state.current]) * 10;
      v += (info.captured > 0 ? 6 : 0) + (info.relays.length ? 2 : 0);
      v += rng() * 4; // noise
      if (v > best + 1e-9) {
        best = v;
        pool = [m];
      } else if (Math.abs(v - best) <= 1e-9) {
        pool.push(m);
      }
    }
    return pool[Math.floor(rng() * pool.length)];
  }
  // newcomer: uniform random
  return moves[Math.floor(rng() * moves.length)];
}

export { bestMove, chooseMove };