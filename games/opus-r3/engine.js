// Gebeta rules engine, computer players and commentary text.
// Pure module: no DOM, so it can also run under node for testing.

export const PITS = 12;
export const SEEDS_PER_PIT = 3;
export const TOTAL_SEEDS = PITS * SEEDS_PER_PIT;
export const SOW_CAP = 1000;

// ---------------------------------------------------------------- randomness

export function mulberry32(a) {
  a >>>= 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash32(...xs) {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h ^= (x | 0) >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995) >>> 0;
  }
  return h >>> 0;
}

// ---------------------------------------------------------------- rules

export function newState() {
  return { board: new Array(PITS).fill(SEEDS_PER_PIT), stores: [0, 0], current: 0, over: false, winner: null };
}

export function resetState(s) {
  for (let i = 0; i < PITS; i++) s.board[i] = SEEDS_PER_PIT;
  s.board.length = PITS;
  s.stores[0] = 0;
  s.stores[1] = 0;
  s.current = 0;
  s.over = false;
  s.winner = null;
}

export const ownerOf = (pit) => (pit < 6 ? 0 : 1);

export function legalMovesOf(board, player) {
  const out = [];
  const lo = player * 6;
  for (let i = lo; i < lo + 6; i++) if (board[i] > 0) out.push(i);
  return out;
}

function rowEmpty(board, player) {
  const lo = player * 6;
  for (let i = lo; i < lo + 6; i++) if (board[i] > 0) return false;
  return true;
}

// Applies a move in place on board/stores for `player`. Returns the next state
// fields. If `trace` is an array, pushes animation events into it:
//   {t:'pick', pit, n, relay}   seeds lifted from pit into the hand
//   {t:'sow', pit}               one seed dropped into pit
//   {t:'cap', pit, n, player}    seeds in pit captured into player's store
//   {t:'sweep', pit, n, player}  end-of-game sweep of a pit
// Returns {relays, captured, sown, over, winner}.
export function applyMove(board, stores, player, pit, trace) {
  let hand = board[pit];
  board[pit] = 0;
  if (trace) trace.push({ t: 'pick', pit, n: hand, relay: false });
  let pos = pit;
  let sown = 0;
  let relays = 0;
  let captured = 0;
  let captureEvent = false;
  for (;;) {
    let capped = false;
    while (hand > 0) {
      pos = (pos + 1) % PITS;
      board[pos]++;
      hand--;
      sown++;
      if (trace) trace.push({ t: 'sow', pit: pos });
      if (sown >= SOW_CAP) { capped = true; break; }
    }
    if (capped) {
      // Turn ends with any seeds still in hand going back where they started.
      if (hand > 0) { board[pos] += hand; if (trace) for (let k = 0; k < hand; k++) trace.push({ t: 'sow', pit: pos }); hand = 0; }
      break;
    }
    const next = (pos + 1) % PITS;
    if (board[pos] === 1) {
      captureEvent = true;
      captured = board[next];
      board[next] = 0;
      stores[player] += captured;
      if (trace) trace.push({ t: 'cap', pit: next, n: captured, player });
      break;
    }
    if (board[next] === 0) break;
    hand = board[next];
    board[next] = 0;
    pos = next;
    relays++;
    if (trace) trace.push({ t: 'pick', pit: next, n: hand, relay: true });
  }
  // End of turn.
  const nextPlayer = 1 - player;
  let over = false;
  let winner = null;
  const e0 = rowEmpty(board, 0);
  const e1 = rowEmpty(board, 1);
  if (e0 || e1) {
    over = true;
    if (!(e0 && e1)) {
      const taker = e0 ? 1 : 0;
      for (let i = 0; i < PITS; i++) {
        if (board[i] > 0) {
          if (trace) trace.push({ t: 'sweep', pit: i, n: board[i], player: taker });
          stores[taker] += board[i];
          board[i] = 0;
        }
      }
    }
    winner = stores[0] > stores[1] ? 0 : stores[1] > stores[0] ? 1 : null;
  }
  return { relays, captured, captureEvent, sown, over, winner, nextPlayer };
}

// Plays on a state object in place. Returns the result or null if illegal.
export function playOn(s, pit, trace) {
  if (s.over || !Number.isInteger(pit) || pit < 0 || pit >= PITS) return null;
  if (ownerOf(pit) !== s.current || s.board[pit] <= 0) return null;
  const mover = s.current;
  const r = applyMove(s.board, s.stores, mover, pit, trace);
  s.current = r.nextPlayer;
  s.over = r.over;
  s.winner = r.winner;
  r.mover = mover;
  return r;
}

// Where each seed of a move would go (for the hover preview).
export function previewMove(board, stores, player, pit) {
  const b = board.slice();
  const st = stores.slice();
  const trace = [];
  const r = applyMove(b, st, player, pit, trace);
  const drops = new Array(PITS).fill(0);
  let capPit = -1;
  for (const e of trace) {
    if (e.t === 'sow') drops[e.pit]++;
    else if (e.t === 'cap') capPit = e.pit;
  }
  return { drops, capPit, captured: r.captured, relays: r.relays, board: b };
}

// ---------------------------------------------------------------- computer players

const WIN = 100000;

function evaluate(board, stores, me) {
  const opp = 1 - me;
  let mob = 0;
  let mine = 0;
  let theirs = 0;
  for (let i = 0; i < 6; i++) {
    const a = board[me * 6 + i];
    const b = board[opp * 6 + i];
    if (a > 0) mob++;
    if (b > 0) mob--;
    mine += a;
    theirs += b;
  }
  return (stores[me] - stores[opp]) * 100 + mob * 12 + (mine - theirs) * 2;
}

// Negamax with alpha-beta over a copy of the rules engine. `budget` is a
// deterministic node counter so that the result never depends on timing.
function negamax(board, stores, player, depth, alpha, beta, ctx) {
  ctx.nodes++;
  const lo = player * 6;
  let any = false;
  let best = -Infinity;
  const b2 = ctx.boards[depth];
  for (let i = lo; i < lo + 6; i++) {
    if (board[i] === 0) continue;
    any = true;
    for (let k = 0; k < PITS; k++) b2[k] = board[k];
    const s2 = [stores[0], stores[1]];
    const r = applyMove(b2, s2, player, i, null);
    let v;
    if (r.over) {
      const d = s2[player] - s2[1 - player];
      v = d > 0 ? WIN + d * 10 + depth : d < 0 ? -WIN + d * 10 - depth : 0;
    } else if (depth <= 1 || ctx.nodes > ctx.limit) {
      v = evaluate(b2, s2, player);
    } else {
      const saved = b2.slice();
      v = -negamax(saved, s2, 1 - player, depth - 1, -beta, -alpha, ctx);
    }
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  if (!any) return evaluate(board, stores, player);
  return best;
}

// Scores each legal move for `player` at a fixed depth.
export function scoreMoves(board, stores, player, depth, limit = 4e6) {
  const ctx = { nodes: 0, limit, boards: [] };
  for (let d = 0; d <= depth + 1; d++) ctx.boards.push(new Array(PITS).fill(0));
  const out = [];
  for (const m of legalMovesOf(board, player)) {
    const b2 = board.slice();
    const s2 = stores.slice();
    const r = applyMove(b2, s2, player, m, null);
    let v;
    if (r.over) {
      const d = s2[player] - s2[1 - player];
      v = d > 0 ? WIN + d * 10 + depth : d < 0 ? -WIN + d * 10 - depth : 0;
    } else if (depth <= 1) {
      v = evaluate(b2, s2, player);
    } else {
      v = -negamax(b2, s2, 1 - player, depth - 1, -Infinity, Infinity, ctx);
    }
    out.push({ pit: m, v });
  }
  return out;
}

// Best move by iterative deepening with a deterministic node budget.
export function searchBest(board, stores, player, maxDepth = 12, nodeBudget = 250000) {
  const moves = legalMovesOf(board, player);
  if (moves.length <= 1) return moves.length ? moves[0] : -1;
  let best = moves[0];
  const ctx = { nodes: 0, limit: Infinity, boards: [] };
  for (let d = 0; d <= maxDepth + 1; d++) ctx.boards.push(new Array(PITS).fill(0));
  for (let depth = 1; depth <= maxDepth; depth++) {
    const start = ctx.nodes;
    let bestV = -Infinity;
    let bestM = moves[0];
    let alpha = -Infinity;
    for (const m of moves) {
      const b2 = board.slice();
      const s2 = stores.slice();
      const r = applyMove(b2, s2, player, m, null);
      let v;
      if (r.over) {
        const d = s2[player] - s2[1 - player];
        v = d > 0 ? WIN + d * 10 + depth : d < 0 ? -WIN + d * 10 - depth : 0;
      } else if (depth === 1) {
        v = evaluate(b2, s2, player);
      } else {
        v = -negamax(b2, s2, 1 - player, depth - 1, -Infinity, -alpha + 1, ctx);
      }
      if (v > bestV) { bestV = v; bestM = m; } // strict: ties keep the lowest pit
      if (bestV > alpha) alpha = bestV;
    }
    best = bestM;
    if (Math.abs(bestV) >= WIN) break;
    const used = ctx.nodes - start;
    // Stop when the next (about 4x larger) iteration would blow the budget.
    if (depth >= 6 && ctx.nodes + used * 4 > nodeBudget) break;
  }
  return best;
}

export const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', blurb: 'Just learned the game this morning. Plays on instinct.' },
  { id: 'neighbour', name: 'Neighbour', blurb: 'Plays most evenings after coffee. Looks a couple of moves ahead.' },
  { id: 'elder', name: 'Village Elder', blurb: 'Has seen every trick on this board. Reads the relays deep.' },
];

// The move the computer picks for `player` on (board, stores) at `level`.
// `rng` is only used by the lower levels.
export function chooseMove(board, stores, player, level, rng) {
  const moves = legalMovesOf(board, player);
  if (moves.length === 0) return -1;
  if (moves.length === 1) return moves[0];
  if (level === 'elder') return searchBest(board, stores, player);
  if (level === 'newcomer') {
    if (rng() < 0.55) return moves[Math.floor(rng() * moves.length)];
    const sc = scoreMoves(board, stores, player, 1);
    return pickTop(sc, 60, rng);
  }
  // neighbour
  if (rng() < 0.12) return moves[Math.floor(rng() * moves.length)];
  const sc = scoreMoves(board, stores, player, 3);
  return pickTop(sc, 40, rng);
}

function pickTop(sc, slack, rng) {
  let best = -Infinity;
  for (const s of sc) if (s.v > best) best = s.v;
  const near = sc.filter((s) => s.v >= best - slack);
  return near[Math.floor(rng() * near.length)].pit;
}

// ---------------------------------------------------------------- commentary

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve'];
const num = (n) => (n >= 0 && n < NUM.length ? NUM[n] : String(n));
const seeds = (n) => (n === 1 ? 'one seed' : `${num(n)} seeds`);
const Cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const relaysW = (n) => Cap(num(n)) + (n === 1 ? ' relay' : ' relays');
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${num(n)} times`);

const LINES = {
  move: {
    you: [
      (c) => `You lift ${seeds(c.n)} from pit ${c.pit + 1} and start sowing.`,
      (c) => `Pit ${c.pit + 1}, ${seeds(c.n)} in hand. Off you go.`,
      (c) => `You open pit ${c.pit + 1}: ${seeds(c.n)} on their way round.`,
      (c) => `A tidy choice: ${seeds(c.n)} from pit ${c.pit + 1}.`,
    ],
    cpu: [
      (c) => `${c.who} takes ${seeds(c.n)} from pit ${c.pit + 1}.`,
      (c) => `${c.who} reaches for pit ${c.pit + 1}: ${seeds(c.n)}.`,
      (c) => `${c.who} sows ${seeds(c.n)} from pit ${c.pit + 1}. Hmm.`,
      (c) => `${c.who} thinks it over, then lifts pit ${c.pit + 1}.`,
    ],
    demo: [
      (c) => `${c.side} lifts ${seeds(c.n)} from pit ${c.pit + 1}.`,
      (c) => `${c.side} opens pit ${c.pit + 1}: ${seeds(c.n)}.`,
      (c) => `${c.side} sows ${seeds(c.n)} from pit ${c.pit + 1}.`,
    ],
  },
  relay: {
    you: [
      (c) => `The relay runs on: ${times(c.r)} you pick up and keep sowing.`,
      (c) => `${relaysW(c.r)}! The seeds keep travelling for you.`,
      (c) => `Lovely chain: you relayed ${times(c.r)}, ${seeds(c.sown)} sown.`,
    ],
    cpu: [
      (c) => `${c.who} relays ${times(c.r)}. Busy hands over there.`,
      (c) => `${relaysW(c.r)} for ${c.who}, ${seeds(c.sown)} sown in all.`,
      (c) => `The seeds keep moving: ${c.who} relays ${times(c.r)}.`,
    ],
    demo: [
      (c) => `${c.side} relays ${times(c.r)}, ${seeds(c.sown)} sown.`,
      (c) => `${relaysW(c.r)} for ${c.side}. The board churns.`,
      (c) => `A chain of ${num(c.r)} ${c.r === 1 ? 'relay' : 'relays'} from ${c.side}.`,
    ],
  },
  capture: {
    you: [
      (c) => `You capture ${seeds(c.n)}! Into your basket they go.`,
      (c) => `Well played: ${seeds(c.n)} captured. You have ${c.mine} now.`,
      (c) => `Empty pit, then a harvest: you take ${seeds(c.n)}.`,
    ],
    cpu: [
      (c) => `${c.who} captures ${seeds(c.n)}. Even a stopped clock, as they say.`,
      (c) => `${c.who} scoops ${seeds(c.n)}. Don't let it go to its head.`,
      (c) => `${Cap(seeds(c.n))} to ${c.who}. You'll have them back.`,
    ],
    demo: [
      (c) => `${c.side} captures ${seeds(c.n)}.`,
      (c) => `A clean harvest: ${seeds(c.n)} for ${c.side}.`,
      (c) => `${c.side} takes ${seeds(c.n)} into the store.`,
    ],
  },
  gameover: {
    win: [
      (c) => `You win, ${c.a} to ${c.b}! A fine game.`,
      (c) => `Victory, ${c.a} to ${c.b}. ${c.who} tips its hat to you.`,
      (c) => `That's the game: you take it ${c.a} to ${c.b}. Beautifully done.`,
    ],
    lose: [
      (c) => `${c.who} wins ${c.b} to ${c.a}. It won't stop talking about it.`,
      (c) => `${c.b} to ${c.a} for ${c.who}. A close fight; go again?`,
      (c) => `${c.who} edges it, ${c.b} to ${c.a}. Beginner's luck, surely.`,
    ],
    draw: [
      (c) => `A draw, ${c.a} all. Honours even.`,
      (c) => `Level at ${c.a} each. A gracious draw.`,
      (c) => `${c.a} to ${c.b}: nobody wins, and nobody minds.`,
    ],
    demo: [
      (c) => `Game over: North ${c.b}, South ${c.a}.`,
      (c) => `That's the game. South ${c.a}, North ${c.b}.`,
      (c) => `Seeds counted: South ${c.a}, North ${c.b}. New game!`,
    ],
  },
};

// Picks a line deterministically from the game seed and ply number.
export function commentLine(kind, group, ctx, gameSeed, ply) {
  const list = LINES[kind][group];
  const k = hash32(gameSeed, ply, kind.length * 31 + group.length) % list.length;
  let text = list[k](ctx);
  if (text.length > 80) text = text.slice(0, 79) + '…';
  return text;
}

export const LINE_TABLE = LINES;
