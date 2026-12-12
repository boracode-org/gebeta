// Gebeta AI.
// - strong level ("Village Elder"): minimax/negamax with alpha-beta, depth 8,
//   evaluation = store difference + pit mobility. No randomness; ties -> lowest pit.
// - mid level ("Neighbour"): 1-ply greedy with a little seeded noise.
// - weak level ("Newcomer"): seeded random.
import { applyMove, createState, legalMoves } from './logic.js';

export const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', character: 'A polite first player. Loose and lucky.' },
  { id: 'neighbour', name: 'Neighbour', character: 'A keen local player. Reads captures, not depth.' },
  { id: 'elder', name: 'Village Elder', character: 'A sharp elder. Counts every move ahead.' }
];

function freshFrom(st) {
  const ns = createState();
  for (let i = 0; i < 12; i++) ns.board[i] = st.board[i];
  ns.stores[0] = st.stores[0];
  ns.stores[1] = st.stores[1];
  ns.current = st.current;
  ns.over = st.over;
  ns.winner = st.winner;
  return ns;
}

function mobilityOf(st, player) {
  let occupied = 0, sum = 0;
  for (let i = player * 6; i < player * 6 + 6; i++) {
    if (st.board[i] > 0) occupied++;
    sum += st.board[i];
  }
  return { occupied, sum };
}

function evaluate(st, player) {
  const diff = st.stores[player] - st.stores[1 - player];
  const mine = mobilityOf(st, player);
  const opp = mobilityOf(st, 1 - player);
  return diff * 100 + (mine.occupied - opp.occupied) * 6 + (mine.sum - opp.sum) * 1.5;
}

function search(st, depth, alpha, beta, player) {
  if (st.over || depth <= 0) return evaluate(st, player);
  const moves = legalMoves(st);
  if (moves.length === 0) return evaluate(st, player);
  let best = -Infinity;
  for (let i = 0; i < moves.length; i++) {
    const pit = moves[i];
    const child = freshFrom(st);
    applyMove(child, pit, null);
    const v = -search(child, depth - 1, -beta, -alpha, 1 - player);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

export function strongMove(st) {
  const cur = st.current;
  const moves = legalMoves(st);
  if (moves.length === 0) return null;
  let best = -Infinity;
  let bestPit = moves[0];
  for (let i = 0; i < moves.length; i++) {
    const pit = moves[i];
    const child = freshFrom(st);
    applyMove(child, pit, null);
    const v = -search(child, 7, -Infinity, Infinity, 1 - cur);
    if (v > best + 1e-9) { best = v; bestPit = pit; }
  }
  return bestPit;
}

export function greedyMove(st, rng) {
  const cur = st.current;
  const moves = legalMoves(st);
  if (moves.length === 0) return null;
  let best = -Infinity;
  let bestPit = moves[0];
  for (let i = 0; i < moves.length; i++) {
    const pit = moves[i];
    const before = st.stores[cur];
    const child = freshFrom(st);
    applyMove(child, pit, null);
    const gain = child.stores[cur] - before;
    const mobility = legalMoves(child).length;
    const noise = rng ? rng() * 0.6 : 0;
    const v = gain * 3 + mobility * 0.4 + noise;
    if (v > best) { best = v; bestPit = pit; }
  }
  return bestPit;
}

export function weakMove(st, rng) {
  const moves = legalMoves(st);
  if (moves.length === 0) return null;
  return moves[Math.floor(rng() * moves.length)];
}

export function aiMoveFor(level, st, rng) {
  if (level === 'newcomer') return weakMove(st, rng);
  if (level === 'neighbour') return greedyMove(st, rng);
  return strongMove(st);
}
