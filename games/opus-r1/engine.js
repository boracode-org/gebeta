// Gebeta rules engine and computer opponents. Pure logic, no DOM: also runs under Node.

export const PITS = 12;
export const SOW_CAP = 1000;

export function makeState() {
  return { board: new Array(PITS).fill(3), stores: [0, 0], current: 0, over: false, winner: null };
}

// Reset a live state object in place (it is never replaced).
export function resetState(s) {
  for (let i = 0; i < PITS; i++) s.board[i] = 3;
  s.board.length = PITS;
  s.stores[0] = 0; s.stores[1] = 0; s.stores.length = 2;
  s.current = 0; s.over = false; s.winner = null;
  return s;
}

export const owner = (pit) => (pit < 6 ? 0 : 1);

export function legalMoves(s) {
  if (s.over) return [];
  const out = [];
  const lo = s.current === 0 ? 0 : 6;
  for (let i = lo; i < lo + 6; i++) if (s.board[i] > 0) out.push(i);
  return out;
}

// Sowing core shared by the live game and the search. `b` is the board (12 entries),
// `st` the stores. Mutates both. When `trace` is an array, animation events are pushed.
// Returns the number of relays (captured seeds are visible in `st`).
export function sowCore(b, st, mover, pit, trace) {
  let hand = b[pit];
  b[pit] = 0;
  let pos = pit, total = 0, relays = 0;
  if (trace) trace.push({ t: 'pick', pit, n: hand });
  for (;;) {
    while (hand > 0) {
      pos = pos === 11 ? 0 : pos + 1;
      b[pos]++; hand--; total++;
      if (trace) trace.push({ t: 'sow', pit: pos });
    }
    if (total >= SOW_CAP) break;
    const next = pos === 11 ? 0 : pos + 1;
    if (b[pos] === 1) {
      const n = b[next];
      b[next] = 0;
      st[mover] += n;
      if (trace) trace.push({ t: 'capture', pit: next, n, player: mover });
      break;
    }
    if (b[next] === 0) break;
    hand = b[next];
    b[next] = 0;
    pos = next;
    relays++;
    if (trace) trace.push({ t: 'relay', pit: next, n: hand });
  }
  return relays;
}

function rowEmpty(b, p) {
  const lo = p === 0 ? 0 : 6;
  for (let i = lo; i < lo + 6; i++) if (b[i] > 0) return false;
  return true;
}

// End of turn: switch player, then check for the end of the game and sweep.
// Returns the sweeping player (0|1), -1 if no sweep, or -2 if the game continues.
function endTurn(b, st, s, trace) {
  s.current = 1 - s.current;
  const e0 = rowEmpty(b, 0), e1 = rowEmpty(b, 1);
  if (!e0 && !e1) return -2;
  let sweeper = -1;
  if (e0 !== e1) {
    sweeper = e0 ? 1 : 0;
    const pits = [];
    for (let i = 0; i < PITS; i++) {
      if (b[i] > 0) { pits.push({ pit: i, n: b[i] }); st[sweeper] += b[i]; b[i] = 0; }
    }
    if (trace && pits.length) trace.push({ t: 'sweep', player: sweeper, pits });
  }
  s.over = true;
  s.winner = st[0] > st[1] ? 0 : st[1] > st[0] ? 1 : null;
  if (trace) trace.push({ t: 'over', winner: s.winner, stores: [st[0], st[1]] });
  return sweeper;
}

// Apply a move to the live state. Returns a summary, or null if illegal (state untouched).
export function applyMove(s, pit, trace) {
  if (s.over || !Number.isInteger(pit) || pit < 0 || pit >= PITS) return null;
  if (owner(pit) !== s.current || !(s.board[pit] > 0)) return null;
  const mover = s.current;
  const before = s.stores[mover];
  const n = s.board[pit];
  const relays = sowCore(s.board, s.stores, mover, pit, trace);
  const captured = s.stores[mover] - before;
  endTurn(s.board, s.stores, s, trace);
  return { mover, pit, n, relays, captured };
}

// Simulate a move and return its trace without touching `s` (for the ghost preview).
export function previewMove(s, pit) {
  const copy = { board: s.board.slice(), stores: s.stores.slice(), current: s.current, over: s.over, winner: s.winner };
  const trace = [];
  const r = applyMove(copy, pit, trace);
  return r ? { trace, after: copy, summary: r } : null;
}

// ---------------------------------------------------------------- randomness

export function mulberry32(a) {
  a = a >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashInts(...xs) {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h ^= x | 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

// ---------------------------------------------------------------- search

// Search node layout: Int16Array(15) = [board 0..11, store0, store1, current].
const NODE = 15;
const MAXD = 16;
const stack = [];
for (let i = 0; i <= MAXD; i++) stack.push(new Int16Array(NODE));
const stStore = [0, 0];

// Plays `pit` on node `src` into `dst`. Returns true if the game ended.
function childNode(src, dst, pit) {
  dst.set(src);
  const mover = src[14];
  stStore[0] = src[12]; stStore[1] = src[13];
  sowCore(dst, stStore, mover, pit, null);
  dst[14] = 1 - mover;
  let e0 = true, e1 = true;
  for (let i = 0; i < 6; i++) if (dst[i] > 0) { e0 = false; break; }
  for (let i = 6; i < 12; i++) if (dst[i] > 0) { e1 = false; break; }
  if (e0 !== e1) {
    let rest = 0;
    for (let i = 0; i < 12; i++) { rest += dst[i]; dst[i] = 0; }
    stStore[e0 ? 1 : 0] += rest;
  }
  dst[12] = stStore[0]; dst[13] = stStore[1];
  return e0 || e1;
}

function mobility(n, p) {
  const lo = p === 0 ? 0 : 6;
  let m = 0;
  for (let i = lo; i < lo + 6; i++) if (n[i] > 0) m++;
  return m;
}

// Evaluation from the point of view of the player to move: store difference, then mobility.
function evaluate(n) {
  const me = n[14], op = 1 - me;
  return (n[12 + me] - n[12 + op]) * 16 + (mobility(n, me) - mobility(n, op)) * 3;
}

function negamax(depth, ply, alpha, beta) {
  const n = stack[ply];
  const me = n[14];
  if (depth === 0) return evaluate(n);
  const lo = me === 0 ? 0 : 6;
  const child = stack[ply + 1];
  let best = -1e9, any = false;
  for (let pit = lo; pit < lo + 6; pit++) {
    if (n[pit] <= 0) continue;
    any = true;
    const ended = childNode(n, child, pit);
    let v;
    if (ended) {
      const d = child[12 + me] - child[13 - me];
      v = d * 1000 + (d > 0 ? 100 - ply : d < 0 ? -100 + ply : 0);
    } else {
      v = -negamax(depth - 1, ply + 1, -beta, -alpha);
    }
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return any ? best : evaluate(n);
}

function loadRoot(s) {
  const r = stack[0];
  for (let i = 0; i < 12; i++) r[i] = s.board[i];
  r[12] = s.stores[0]; r[13] = s.stores[1]; r[14] = s.current;
  return r;
}

// Score every legal move at the root with a full-window search (deterministic).
export function scoreMoves(s, depth) {
  const root = loadRoot(s);
  const me = s.current;
  const child = stack[1];
  const out = [];
  for (const pit of legalMoves(s)) {
    loadRoot(s);
    const ended = childNode(root, child, pit);
    let v;
    if (ended) {
      const d = child[12 + me] - child[13 - me];
      v = d * 1000 + (d > 0 ? 100 : d < 0 ? -100 : 0);
    } else v = -negamax(depth - 1, 1, -1e9, 1e9);
    out.push({ pit, v });
  }
  return out;
}

// Best move by alpha-beta at the root; ties go to the lowest pit.
export function bestMove(s, depth) {
  const moves = legalMoves(s);
  if (!moves.length) return -1;
  const root = loadRoot(s);
  const me = s.current;
  const child = stack[1];
  let alpha = -1e9, bestPit = moves[0];
  for (const pit of moves) {
    loadRoot(s);
    const ended = childNode(root, child, pit);
    let v;
    if (ended) {
      const d = child[12 + me] - child[13 - me];
      v = d * 1000 + (d > 0 ? 100 : d < 0 ? -100 : 0);
    } else v = -negamax(depth - 1, 1, -1e9, -alpha + 0);
    // strictly greater keeps the lowest pit on ties (the window above is closed at alpha)
    if (v > alpha) { alpha = v; bestPit = pit; }
  }
  return bestPit;
}

export const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', short: 'Newcomer', line: 'Still learning the board. Plays by feel and grabs what it can see.' },
  { id: 'neighbour', name: 'Neighbour', short: 'Neighbour', line: 'A friendly regular. Looks a couple of moves ahead, now and then.' },
  { id: 'elder', name: 'Village Elder', short: 'The Elder', line: 'Has played since childhood. Reads eight moves deep and never guesses.' },
];

export const ELDER_DEPTH = 8;

// Choose a move for the current player. `rand` is a seeded generator (unused by the Elder).
export function chooseMove(s, levelId, rand) {
  const moves = legalMoves(s);
  if (!moves.length) return -1;
  if (levelId === 'elder') return bestMove(s, ELDER_DEPTH);
  if (levelId === 'newcomer') {
    if (rand() < 0.55) return moves[Math.floor(rand() * moves.length)];
    const scored = scoreMoves(s, 1);
    return pickNear(scored, 0, rand);
  }
  // neighbour: shallow search with some slack
  const depth = rand() < 0.5 ? 2 : 4;
  return pickNear(scoreMoves(s, depth), 20, rand);
}

function pickNear(scored, slack, rand) {
  let best = -Infinity;
  for (const m of scored) if (m.v > best) best = m.v;
  const near = scored.filter((m) => m.v >= best - slack);
  return near[Math.floor(rand() * near.length)].pit;
}
