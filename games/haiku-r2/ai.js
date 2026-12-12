// Computer opponents. Search runs on copies of the rules engine, so it never touches game state.
import { sow, settle, legalMoves, rowSum } from './rules.js';

export const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', line: 'Still learning the sowing. Gentle, unhurried, and happy to chat.' },
  { id: 'neighbour', name: 'Neighbour', line: 'Looks two moves ahead and sometimes just follows the seeds.' },
  { id: 'elder', name: 'Village Elder', line: 'Reads the whole furrow six moves deep. Patient, and hard to beat.' },
];

const SCALE = 100;

// Small seeded generator, so a given position and ply always give the same random choice.
function hashRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function evaluate(board, stores, cur) {
  const opp = 1 - cur;
  const d = stores[cur] - stores[opp];
  let mob = 0;
  for (let i = 0; i < 12; i++) {
    if (board[i] === 0) continue;
    mob += i < 6 === (cur === 0) ? 1 : -1;
  }
  const seeds = rowSum(board, cur) - rowSum(board, opp);
  return 4 * d + 0.5 * mob + 0.1 * seeds;
}

// Negamax with alpha-beta. Returns the value for the player to move (`cur`).
function search(board, stores, cur, depth, alpha, beta) {
  if (depth === 0) return evaluate(board, stores, cur);
  let best = -Infinity;
  for (const pit of legalMoves(board, cur)) {
    const b = board.slice();
    const s = stores.slice();
    sow(b, s, cur, pit, null);
    let v;
    if (settle(b, s)) {
      v = (s[cur] - s[1 - cur]) * SCALE;
    } else {
      v = -search(b, s, 1 - cur, depth - 1, -beta, -alpha);
    }
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Returns the pit the given level plays for the current player.
// `ply` makes the random choice repeatable for the same position: aiMove() and the real move agree.
export function chooseMove(levelId, board, stores, cur, seed, ply) {
  const moves = legalMoves(board, cur);
  if (moves.length === 1) return moves[0];
  const rand = hashRng((seed * 7919 + ply * 104729) | 0);
  if (levelId === 'newcomer') {
    return moves[Math.floor(rand() * moves.length)];
  }
  const depth = levelId === 'elder' ? 6 : 2;
  if (levelId === 'neighbour' && rand() < 0.25) {
    return moves[Math.floor(rand() * moves.length)];
  }
  let bestPit = moves[0];
  let bestV = -Infinity;
  for (const pit of moves) {
    const b = board.slice();
    const s = stores.slice();
    sow(b, s, cur, pit, null);
    let v;
    if (settle(b, s)) v = (s[cur] - s[1 - cur]) * SCALE;
    else v = -search(b, s, 1 - cur, depth - 1, -Infinity, Infinity);
    if (v > bestV) {
      bestV = v;
      bestPit = pit;
    }
  }
  return bestPit;
}
