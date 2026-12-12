// Computer opponents. All search runs on copies through the same rules engine as the game.
import { applyMove, legalMoves, cloneState } from './rules.js';

export const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', short: 'the Newcomer',
    line: 'Just learning the board, and glad of the company.' },
  { id: 'neighbour', name: 'Neighbour', short: 'the Neighbour',
    line: 'Plays most evenings after coffee and looks a few moves ahead.' },
  { id: 'elder', name: 'Village Elder', short: 'the Elder',
    line: 'Fifty years under the same tree. Patient, exact, and hard to beat.' },
];

export function mulberry32(a) {
  a = a >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash3(a, b, c) {
  let h = 2166136261 >>> 0;
  for (const v of [a, b, c]) {
    h = Math.imul(h ^ (v & 0xffff), 16777619) >>> 0;
    h = Math.imul(h ^ ((v >>> 16) & 0xffff), 16777619) >>> 0;
  }
  return h;
}

const WIN = 100000;

// Evaluation for the player to move: store difference first, then pit mobility.
function evaluate(s) {
  const me = s.current, op = 1 - me;
  if (s.over) {
    const d = s.stores[me] - s.stores[op];
    return d > 0 ? WIN + d : d < 0 ? -WIN + d : 0;
  }
  const b = s.board;
  let mobMe = 0, mobOp = 0, seedsMe = 0, seedsOp = 0;
  const bm = me * 6, bo = op * 6;
  for (let i = 0; i < 6; i++) {
    if (b[bm + i] > 0) mobMe++;
    if (b[bo + i] > 0) mobOp++;
    seedsMe += b[bm + i];
    seedsOp += b[bo + i];
  }
  return 10 * (s.stores[me] - s.stores[op]) + 2 * (mobMe - mobOp) + 0.5 * (seedsMe - seedsOp);
}

let nodes = 0;

function negamax(s, depth, alpha, beta) {
  nodes++;
  if (depth === 0 || s.over) return evaluate(s);
  const moves = legalMoves(s);
  // Order: try moves that capture the most first (cheap one-ply look).
  const kids = [];
  for (let k = 0; k < moves.length; k++) {
    const c = cloneState(s);
    const r = applyMove(c, moves[k]);
    kids.push({ c, key: r.captured + (c.over ? 50 : 0) });
  }
  kids.sort((x, y) => y.key - x.key);
  let best = -Infinity;
  for (let k = 0; k < kids.length; k++) {
    const v = -negamax(kids[k].c, depth - 1, -beta, -alpha);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

// Root search: moves in ascending order, strict improvement, so ties go to the lowest pit.
export function searchBest(s, depth) {
  nodes = 0;
  const moves = legalMoves(s);
  let best = -Infinity, bestMove = moves[0];
  let alpha = -Infinity;
  for (const m of moves) {
    const c = cloneState(s);
    applyMove(c, m);
    const v = -negamax(c, depth - 1, -Infinity, -alpha);
    if (v > best) { best = v; bestMove = m; }
    if (v > alpha) alpha = v;
  }
  return bestMove;
}

// Every root move with its exact score (used by the middle level).
function scoreAll(s, depth) {
  return legalMoves(s).map(m => {
    const c = cloneState(s);
    applyMove(c, m);
    return { m, v: -negamax(c, depth - 1, -Infinity, Infinity) };
  });
}

export const ELDER_DEPTH = 9;

// Choose a move for the current player. `rng` is a seeded generator; only the lower levels use it.
export function chooseMove(s, levelId, rng) {
  const moves = legalMoves(s);
  if (moves.length === 0) return -1;
  if (moves.length === 1) return moves[0];
  if (levelId === 'elder') return searchBest(s, ELDER_DEPTH);
  if (levelId === 'neighbour') {
    const scored = scoreAll(s, 3);
    let top = -Infinity;
    for (const x of scored) top = Math.max(top, x.v);
    // Sometimes misses the best line: pick among moves close to the best.
    const slack = rng() < 0.35 ? 12 : 2;
    const ok = scored.filter(x => x.v >= top - slack);
    return ok[Math.floor(rng() * ok.length)].m;
  }
  // Newcomer: half the time any legal pit, otherwise the move with the best immediate gain.
  if (rng() < 0.5) return moves[Math.floor(rng() * moves.length)];
  const scored = scoreAll(s, 1);
  let top = -Infinity;
  for (const x of scored) top = Math.max(top, x.v);
  const ok = scored.filter(x => x.v >= top);
  return ok[Math.floor(rng() * ok.length)].m;
}

export function lastNodeCount() { return nodes; }
