// Gebeta rules and the computer's search. Pure: no DOM, no clock, no Math.random.

export const CAP = 1000;

export const LEVELS = [
  {
    id: 'newcomer',
    name: 'Newcomer',
    line: 'Still learning the seeds. A fair game, and no hurry.',
    depth: 0,
    noise: 0,
  },
  {
    id: 'neighbour',
    name: 'Neighbour',
    line: 'Quick and friendly. Looks one turn ahead for a capture.',
    depth: 2,
    noise: 1.5,
  },
  {
    id: 'elder',
    name: 'Village Elder',
    line: 'Reads eight turns deep and never rushes a relay.',
    depth: 8,
    noise: 0,
  },
];

export function newGame() {
  return { board: Array(12).fill(3), stores: [0, 0], current: 0, over: false, winner: null };
}

function rowSum(board, player) {
  let n = 0;
  for (let p = player * 6; p < player * 6 + 6; p++) n += board[p];
  return n;
}

export function legalPits(board, player) {
  const out = [];
  for (let p = player * 6; p < player * 6 + 6; p++) if (board[p] > 0) out.push(p);
  return out;
}

// Sows one turn into `board` and `stores`, in place. If `steps` is given, the
// animation script is appended to it: lift, drop, capture (each in order).
export function sowTurn(board, stores, player, pit, steps) {
  let seeds = board[pit];
  board[pit] = 0;
  if (steps) steps.push({ k: 'lift', pit, n: seeds, relay: false });
  let from = pit;
  let total = 0;
  let relays = 0;
  let captured = 0;
  for (;;) {
    let last = from;
    let capped = false;
    for (let i = 0; i < seeds; i++) {
      last = (last + 1) % 12;
      board[last]++;
      total++;
      if (steps) steps.push({ k: 'drop', to: last });
      if (total >= CAP) {
        capped = true;
        break;
      }
    }
    if (capped) break;
    const next = (last + 1) % 12;
    if (board[last] === 1) {
      captured = board[next];
      if (captured > 0) {
        board[next] = 0;
        stores[player] += captured;
        if (steps) steps.push({ k: 'capture', pit: next, n: captured, store: player });
      }
      break;
    }
    if (board[next] === 0) break;
    seeds = board[next];
    board[next] = 0;
    relays++;
    if (steps) steps.push({ k: 'lift', pit: next, n: seeds, relay: true });
    from = next;
  }
  return { relays, captured, total };
}

// After a turn: if one row is empty, the other row's owner takes what is left.
// Returns true when the game is over.
export function finishTurn(board, stores, steps) {
  const rows = [rowSum(board, 0), rowSum(board, 1)];
  if (rows[0] > 0 && rows[1] > 0) return false;
  const owner = rows[0] > 0 ? 0 : 1;
  const pits = [];
  for (let p = owner * 6; p < owner * 6 + 6; p++) {
    if (board[p] > 0) {
      pits.push(p);
      stores[owner] += board[p];
      board[p] = 0;
    }
  }
  if (steps && pits.length) steps.push({ k: 'sweep', pits, store: owner });
  return true;
}

export function winnerOf(stores) {
  if (stores[0] === stores[1]) return null;
  return stores[0] > stores[1] ? 0 : 1;
}

// Applies the current player's move to `state` in place.
// Returns the facts the commentary needs.
export function applyMove(state, pit, steps) {
  const player = state.current;
  const r = sowTurn(state.board, state.stores, player, pit, steps);
  state.current = 1 - player;
  const over = finishTurn(state.board, state.stores, steps);
  if (over) {
    state.over = true;
    state.winner = winnerOf(state.stores);
    if (steps) steps.push({ k: 'end' });
  }
  return { player, pit, relays: r.relays, captured: r.captured, over, winner: state.winner };
}

// Heuristic from the mover's side: store difference plus pit mobility.
function evaluate(board, stores, me) {
  const opp = 1 - me;
  const mobility = legalPits(board, me).length - legalPits(board, opp).length;
  return stores[me] - stores[opp] + 0.5 * mobility;
}

// Negamax with alpha-beta, `depth` turns deep. Value is from `me`'s side.
function search(board, stores, me, depth, alpha, beta) {
  if (depth === 0) return evaluate(board, stores, me);
  const kids = [];
  for (const pit of legalPits(board, me)) {
    const nb = board.slice();
    const ns = stores.slice();
    sowTurn(nb, ns, me, pit, null);
    const over = finishTurn(nb, ns, null);
    kids.push({ pit, nb, ns, over, gain: ns[me] - stores[me] });
  }
  kids.sort((a, b) => b.gain - a.gain || a.pit - b.pit);
  let best = -Infinity;
  for (const k of kids) {
    const v = k.over ? k.ns[me] - k.ns[1 - me] : -search(k.nb, k.ns, 1 - me, depth - 1, -beta, -alpha);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Chooses a pit for `me` at the given level. `rnd` supplies [0, 1) for levels with noise.
export function choosePit(board, stores, me, level, rnd) {
  const moves = legalPits(board, me);
  if (moves.length === 0) return -1;
  if (level.depth === 0) return moves[Math.floor(rnd() * moves.length)];
  let bestPit = -1;
  let bestValue = -Infinity;
  const kids = [];
  for (const pit of moves) {
    const nb = board.slice();
    const ns = stores.slice();
    sowTurn(nb, ns, me, pit, null);
    const over = finishTurn(nb, ns, null);
    kids.push({ pit, nb, ns, over, gain: ns[me] - stores[me] });
  }
  kids.sort((a, b) => b.gain - a.gain || a.pit - b.pit);
  for (const k of kids) {
    // Noisy levels need exact child values, so they search with a full window.
    // Otherwise values are multiples of 0.5, so a window 0.25 below the best keeps exact ties.
    const beta = level.noise ? Infinity : -bestValue + 0.25;
    let v;
    if (k.over) v = k.ns[me] - k.ns[1 - me];
    else v = -search(k.nb, k.ns, 1 - me, level.depth - 1, -Infinity, beta);
    if (level.noise) v += rnd() * level.noise;
    if (v > bestValue + 1e-9 || (Math.abs(v - bestValue) < 1e-9 && k.pit < bestPit)) {
      bestValue = v;
      bestPit = k.pit;
    }
  }
  return bestPit;
}

// Small seeded generator (mulberry32). Returns a function giving numbers in [0, 1).
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
