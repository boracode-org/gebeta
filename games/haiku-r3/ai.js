// Computer opponents. Each level searches a copy of the rules engine.
import { PITS, legalPits, playTurn } from './rules.js';

export const LEVELS = [
  {
    id: 'newcomer',
    name: 'Newcomer',
    line: 'Still learning the sowing. Often lifts the first pit it sees.',
    depth: 1,
    noise: 0.5,
  },
  {
    id: 'neighbour',
    name: 'Neighbour',
    line: 'Knows the relays and takes the seeds on offer. Looks two moves ahead.',
    depth: 3,
    noise: 0.1,
  },
  {
    id: 'elder',
    name: 'Village Elder',
    line: 'Reads six seeds ahead and never hurries. Pull up a stool and play.',
    depth: 6,
    noise: 0,
  },
];

// Store difference from `cur`'s view, plus a small edge for having more pits in use.
function evaluate(board, stores, cur) {
  let mobility = 0;
  for (let p = 0; p < PITS; p++) {
    if (board[p] === 0) continue;
    mobility += (p < 6) === (cur === 0) ? 1 : -1;
  }
  return stores[cur] - stores[1 - cur] + 0.05 * mobility;
}

function after(board, stores, mover, pit) {
  const b = board.slice();
  const s = stores.slice();
  const over = playTurn(b, s, mover, pit, null);
  return { board: b, stores: s, over };
}

// Negamax with alpha-beta. Returns the value for `cur`, the side to move.
function negamax(board, stores, cur, depth, alpha, beta) {
  if (depth === 0) return evaluate(board, stores, cur);
  let best = -Infinity;
  for (const pit of legalPits(board, cur)) {
    const next = after(board, stores, cur, pit);
    const v = next.over
      ? next.stores[cur] - next.stores[1 - cur]
      : -negamax(next.board, next.stores, 1 - cur, depth - 1, -beta, -alpha);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// The pit `cur` should play. `rnd` supplies the randomness for the weaker levels and is
// never called at a level with noise 0, so the strongest level is fully deterministic.
// Ties go to the lowest pit.
export function chooseMove(board, stores, cur, level, rnd) {
  const moves = legalPits(board, cur);
  if (moves.length === 0) return null;
  if (level.noise > 0 && rnd() < level.noise) return moves[Math.floor(rnd() * moves.length)];
  let bestPit = moves[0];
  let best = -Infinity;
  for (const pit of moves) {
    const next = after(board, stores, cur, pit);
    const v = next.over
      ? next.stores[cur] - next.stores[1 - cur]
      : -negamax(next.board, next.stores, 1 - cur, level.depth - 1, -Infinity, -best);
    if (v > best) {
      best = v;
      bestPit = pit;
    }
  }
  return bestPit;
}
