// Gebeta rules. Pure functions over a board array and a stores array, with no DOM or three.js.
// Pits 0-5 are player 0's near row, left to right as the human sees it.
// Pits 6-11 are player 1's far row. Sowing runs anticlockwise: pit i is followed by (i + 1) % 12.

export const PITS = 12;
export const START_SEEDS = 3;
export const SOW_CAP = 1000;

export function rowTotal(board, side) {
  let total = 0;
  for (let p = side * 6; p < side * 6 + 6; p++) total += board[p];
  return total;
}

export function legalPits(board, side) {
  const pits = [];
  for (let p = side * 6; p < side * 6 + 6; p++) if (board[p] > 0) pits.push(p);
  return pits;
}

// Sows the seeds of `pit` for `mover`, changing `board` and `stores` in place.
// Each step goes into `log` when one is given, so the display and commentary can follow it.
export function sow(board, stores, mover, pit, log) {
  let hand = board[pit];
  let at = pit;
  let sown = 0;
  let relays = 0;
  let occupied = false;
  board[pit] = 0;
  if (log) log.push({ t: 'lift', pit, n: hand, relay: false });
  for (;;) {
    while (hand > 0) {
      at = (at + 1) % PITS;
      occupied = board[at] > 0;
      board[at]++;
      hand--;
      sown++;
      if (log) log.push({ t: 'sow', pit: at });
      if (sown === SOW_CAP) {
        // The cap ends the turn. Seeds still in hand are set down where the last one landed.
        const rest = hand;
        board[at] += rest;
        hand = 0;
        if (log) for (let i = 0; i < rest; i++) log.push({ t: 'sow', pit: at });
        return { relays, captured: 0 };
      }
    }
    const next = (at + 1) % PITS;
    if (!occupied) {
      const n = board[next];
      board[next] = 0;
      stores[mover] += n;
      if (n > 0 && log) log.push({ t: 'capture', pit: next, n, store: mover });
      return { relays, captured: n };
    }
    if (board[next] === 0) return { relays, captured: 0 };
    hand = board[next];
    board[next] = 0;
    at = next;
    relays++;
    if (log) log.push({ t: 'lift', pit: next, n: hand, relay: true });
  }
}

// If one row is empty, the other player takes every seed left on the board.
// Returns true when the game is over.
export function settleIfOver(board, stores, log) {
  const top = rowTotal(board, 0);
  const bottom = rowTotal(board, 1);
  if (top > 0 && bottom > 0) return false;
  const sweeper = top > 0 ? 0 : 1;
  for (let p = 0; p < PITS; p++) {
    if (board[p] === 0) continue;
    const n = board[p];
    board[p] = 0;
    stores[sweeper] += n;
    if (log) log.push({ t: 'capture', pit: p, n, store: sweeper, sweep: true });
  }
  return true;
}

// One complete turn: sow, then the end-of-game check. Returns true when the game is over.
export function playTurn(board, stores, mover, pit, log) {
  sow(board, stores, mover, pit, log);
  return settleIfOver(board, stores, log);
}

// Small seeded random generator (mulberry32). Returns a function giving numbers in [0, 1).
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function winnerOf(stores) {
  if (stores[0] === stores[1]) return null;
  return stores[0] > stores[1] ? 0 : 1;
}
