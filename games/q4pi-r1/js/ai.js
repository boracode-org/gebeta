// Gebeta computer opponents.
// Levels, weakest first. The strongest uses negamax + alpha-beta (>= 6 plies),
// deterministic, ties broken by the lowest pit.

import { Sim, legalMoves } from './rules.js';

export const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', blurb: 'Happy to learn, and happy to share seeds.' },
  { id: 'neighbour', name: 'Neighbour', blurb: 'Plays after work, keeps an eye on captures.' },
  { id: 'elder', name: 'Village Elder', blurb: 'Has read a thousand boards. Sees six moves ahead.' },
];

const MAX_NODES_PER_TICK = 4096; // (kept for reference)

// ---------- evaluation ----------
// Score from the point of view of the player to move at `node`.
function evaluate(sim) {
  const cur = sim.current;
  const other = 1 - cur;
  const b = sim.board;
  let myMoves = 0, oppMoves = 0;
  const lo = cur * 6;
  for (let i = lo; i < lo + 6; i++) if (b[i] > 0) myMoves++;
  const olo = other * 6;
  for (let i = olo; i < olo + 6; i++) if (b[i] > 0) oppMoves++;
  // store difference dominates, mobility second
  return (sim.stores[cur] - sim.stores[other]) * 12 + (myMoves - oppMoves) * 3;
}

// ---------- negamax with alpha-beta ----------
// The search works on copies along each branch (Sim has no undo).
// Values are always from the perspective of the player to move at that node.
function negamaxCopy(sim, depth, alpha, beta, ctx) {
  ctx.nodes++;
  if ((ctx.nodes & 1023) === 0 && performance.now() > ctx.deadline) {
    ctx.timeout = true;
    return 0;
  }
  if (sim.over) {
    const cur = sim.current;
    const diff = sim.stores[cur] - sim.stores[1 - cur];
    if (diff > 0) return 100000 + diff;
    if (diff < 0) return -100000 + diff;
    return 0;
  }
  if (depth <= 0) return evaluate(sim);

  const cur = sim.current;
  const moves = legalMoves(sim.board, cur);
  let best = -Infinity;
  for (let i = 0; i < moves.length; i++) {
    const pit = moves[i];
    const child = sim.clone();
    child.move(pit);
    const v = -negamaxCopy(child, depth - 1, -beta, -alpha, ctx);
    if (ctx.timeout) return best === -Infinity ? evaluate(sim) : best;
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Root search: returns the best pit for the current player. Deterministic.
export function bestMoveDeterministic(stateLike, maxDepth = 8, timeBudgetMs = 650) {
  const sim = new Sim();
  sim.load(stateLike);
  const ctx = { nodes: 0, deadline: performance.now() + timeBudgetMs, timeout: false };
  const moves = legalMoves(sim.board, sim.current);
  if (moves.length === 0) return -1;
  if (moves.length === 1) return moves[0];

  let bestPit = moves[0];
  for (let d = 2; d <= maxDepth; d++) {
    let alpha = -Infinity;
    let bestThisDepth = -1, bestVal = -Infinity;
    for (let i = 0; i < moves.length; i++) {
      const pit = moves[i];
      const child = sim.clone();
      child.move(pit);
      const v = -negamaxCopy(child, d - 1, -Infinity, -alpha, ctx);
      if (ctx.timeout) break;
      if (v > bestVal) { bestVal = v; bestThisDepth = pit; }
      if (bestVal > alpha) alpha = bestVal;
    }
    if (ctx.timeout && bestThisDepth < 0) break;
    if (bestThisDepth >= 0) {
      bestPit = bestThisDepth;
      if (ctx.timeout) break;
    }
    if (bestVal >= 90000) break; // forced win found
  }
  return bestPit;
}

// ---------- weaker levels ----------
export function randomMove(stateLike, rng) {
  const moves = legalMoves(stateLike.board, stateLike.current);
  if (moves.length === 0) return -1;
  return moves[Math.floor(rng() * moves.length)];
}

// Neighbour: greedy on immediate captures, avoids handing back big captures, some randomness.
export function neighbourMove(stateLike, rng) {
  const moves = legalMoves(stateLike.board, stateLike.current);
  if (moves.length === 0) return -1;
  if (moves.length === 1) return moves[0];
  let best = -1, bestScore = -Infinity;
  for (const pit of moves) {
    const sim = new Sim();
    sim.load(stateLike);
    sim.move(pit);
    // score = own store gain minus what the opponent can capture next
    let s = sim.stores[sim.current === 0 ? 1 : 0] * 0; // stores of mover
    const mover = 1 - sim.current;
    s = sim.stores[mover];
    // opponent reply: best capture they can get
    let oppBest = 0;
    const replies = legalMoves(sim.board, sim.current);
    for (const rp of replies) {
      const c2 = new Sim();
      c2.load(sim);
      c2.move(rp);
      const gained = c2.stores[sim.current] - sim.stores[sim.current];
      if (gained > oppBest) oppBest = gained;
    }
    s -= oppBest * 1.5;
    s += rng() * 1.2; // a little unpredictability
    if (s > bestScore) { bestScore = s; best = pit; }
  }
  return best;
}

export function aiMoveFor(difficultyId, stateLike, rng) {
  switch (difficultyId) {
    case 'newcomer': return randomMove(stateLike, rng);
    case 'neighbour': return neighbourMove(stateLike, rng);
    case 'elder':
    default: return bestMoveDeterministic(stateLike);
  }
}