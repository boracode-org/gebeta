// Gebeta rules engine — pure logic, no DOM.
// 12 pits: 0-5 player 0 (human, near row), 6-11 player 1 (computer, far row).
// Sowing is anticlockwise: pit i -> (i+1) mod 12.

export const PIT_COUNT = 12;
export const START_SEEDS = 3;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createState() {
  return {
    board: new Array(PIT_COUNT).fill(START_SEEDS),
    stores: [0, 0],
    current: 0,
    over: false,
    winner: null // null = none/draw yet
  };
}

export function resetState(state) {
  state.board.fill(START_SEEDS);
  state.stores[0] = 0;
  state.stores[1] = 0;
  state.current = 0;
  state.over = false;
  state.winner = null;
}

export function rowEmpty(board, player) {
  const lo = player * 6, hi = player * 6 + 6;
  for (let i = lo; i < hi; i++) if (board[i] > 0) return false;
  return true;
}

export function rowSum(board, player) {
  const lo = player * 6, hi = player * 6 + 6;
  let s = 0;
  for (let i = lo; i < hi; i++) s += board[i];
  return s;
}

export function legalMoves(state) {
  if (state.over) return [];
  const lo = state.current * 6, hi = state.current * 6 + 6;
  const out = [];
  for (let i = lo; i < hi; i++) if (state.board[i] > 0) out.push(i);
  return out;
}

export function totalSeeds(state) {
  let s = state.stores[0] + state.stores[1];
  for (let i = 0; i < PIT_COUNT; i++) s += state.board[i];
  return s;
}

// Applies a move to `state` (mutating it), returns an ordered event script used
// by the display. Returns null if the move is illegal.
export function applyMove(state, pit, rng) {
  if (state.over) return null;
  if (!Number.isInteger(pit) || pit < 0 || pit > 11) return null;
  const player = state.current;
  const lo = player * 6, hi = player * 6 + 6;
  if (pit < lo || pit >= hi) return null;
  if (state.board[pit] <= 0) return null;

  const events = [];
  const board = state.board;

  // --- main sowing phase + relays ---
  let totalSow = 0;
  let relays = 0;
  let hand = board[pit];
  board[pit] = 0;
  events.push({ type: 'take', player, pit, count: hand });
  let cur = pit;
  let lastDest = null;
  let capture = null;
  let safetyHit = false;

  for (;;) {
    let leftover = hand;
    for (let i = 0; i < hand; i++) {
      const dest = (cur + 1) % PIT_COUNT;
      board[dest]++;
      events.push({ type: 'sow', player, from: cur, to: dest, n: i });
      cur = dest;
      lastDest = dest;
      totalSow++;
      leftover--;
      if (totalSow >= 1000) { safetyHit = true; break; }
    }
    if (safetyHit) {
      // safety cap: turn ends there; leftover hand seeds return to `cur` so the
      // seed total stays 36.
      if (leftover > 0) board[cur] += leftover;
      break;
    }
    // relay / capture decision uses the landed pit
    if (board[lastDest] === 1) {
      // pit was empty before landing -> capture the next pit
      const next = (lastDest + 1) % PIT_COUNT;
      const cap = board[next];
      if (cap > 0) {
        board[next] = 0;
        state.stores[player] += cap;
        capture = { from: next, count: cap };
        events.push({ type: 'capture', player, from: next, count: cap });
      }
      events.push({ type: 'endTurn', player });
      break;
    } else {
      // pit occupied -> look at next pit
      const next = (lastDest + 1) % PIT_COUNT;
      if (board[next] === 0) {
        events.push({ type: 'endTurn', player });
        break;
      }
      relays++;
      hand = board[next];
      board[next] = 0;
      cur = next;
      events.push({ type: 'relay', player, pit: next, count: hand });
    }
  }

  events.push({ type: 'turn', player, relays, capture: capture ? capture.count : 0, pit, fromPlayer: player });

  // --- switch player ---
  const nextPlayer = 1 - player;
  state.current = nextPlayer;

  // --- end of game? ---
  const row0Empty = rowEmpty(state.board, 0);
  const row1Empty = rowEmpty(state.board, 1);
  if (row0Empty || row1Empty) {
    state.over = true;
    const other = row0Empty ? 1 : 0; // player whose row is not empty takes the seeds
    // if both empty, nobody gains anything
    const sweep = [];
    if (!row0Empty && !row1Empty) {
      // both non-empty (impossible: loop above) - nothing
    } else if (row0Empty && row1Empty) {
      // nothing to move
      events.push({ type: 'sweep', winner: null });
      state.winner = storesWinner(state);
      events.push({ type: 'gameover', player: nextPlayer, winner: state.winner });
      return { events, relays, capture, pit, won: false };
    }
    if (row0Empty) {
      // player 1 takes all remaining seeds (in player 1's row)
      for (let i = 6; i < 12; i++) {
        if (state.board[i] > 0) sweep.push({ pit: i, count: state.board[i] });
        state.stores[1] += state.board[i];
        state.board[i] = 0;
      }
      state.winner = storesWinner(state);
      events.push({ type: 'sweep', player: 1, gains: sweep });
      events.push({ type: 'gameover', player: 1, winner: state.winner });
      return { events, relays, capture, pit, won: false };
    }
    // player 1's row is empty -> player 0 takes all remaining seeds (player 0's row)
    for (let i = 0; i < 6; i++) {
      if (state.board[i] > 0) sweep.push({ pit: i, count: state.board[i] });
      state.stores[0] += state.board[i];
      state.board[i] = 0;
    }
    state.winner = storesWinner(state);
    events.push({ type: 'sweep', player: 0, gains: sweep });
    events.push({ type: 'gameover', player: 0, winner: state.winner });
    return { events, relays, capture, pit, won: false };
  }

  events.push({ type: 'switch', player: nextPlayer });
  return { events, relays, capture, pit, won: false };
}

function storesWinner(state) {
  if (state.stores[0] > state.stores[1]) return 0;
  if (state.stores[1] > state.stores[0]) return 1;
  return null; // draw
}

// Ghost preview of where the seeds would go, starting from a move (no capture/sweep).
// Returns a list of {to, from} sow events and the final board, without mutating `state`.
export function previewMove(state, pit) {
  const board = state.board.slice();
  const lo = state.current * 6, hi = state.current * 6 + 6;
  if (pit < lo || pit >= hi || board[pit] <= 0) return null;
  const sows = [];
  const relays = [];
  let totalSow = 0;
  let hand = board[pit];
  board[pit] = 0;
  let cur = pit;
  let lastDest = null;
  let relaysSeen = 0;
  for (;;) {
    for (let i = 0; i < hand; i++) {
      const dest = (cur + 1) % PIT_COUNT;
      board[dest]++;
      sows.push({ from: cur, to: dest });
      cur = dest;
      lastDest = dest;
      totalSow++;
      if (totalSow >= 1000) return { sows, relays, final: board, relayCount: relaysSeen };
    }
    if (board[lastDest] === 1) {
      // capture -> stop, no more sowing
      break;
    } else {
      const next = (lastDest + 1) % PIT_COUNT;
      if (board[next] === 0) break;
      relaysSeen++;
      relays.push({ pit: next, count: board[next] });
      hand = board[next];
      board[next] = 0;
      cur = next;
    }
  }
  return { sows, relays, final: board, relayCount: relaysSeen };
}
