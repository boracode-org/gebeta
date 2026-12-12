// Gebeta rules engine. Pure functions, no DOM, no three.js.
// Pits 0-5: player 0 (human, near row, left to right). Pits 6-11: player 1 (far row).

export const PITS = 12;
export const SAFETY_CAP = 1000;

export function startBoard() {
  return new Array(PITS).fill(3);
}

export function rowSum(board, player) {
  let s = 0;
  for (let i = player * 6; i < player * 6 + 6; i++) s += board[i];
  return s;
}

export function rowEmpty(board, player) {
  return rowSum(board, player) === 0;
}

// Sow one move in place: board and stores are mutated. Returns the list of events
// the display plays back, in order. Event kinds:
//   pick    {pit, n, relay}      seeds lifted from pit into the hand
//   drop    {pit}                one seed lands in pit
//   capture {from, n, store}     the mover takes the seeds of pit `from`
//   sweep   {from, n, store}     game end: remaining seeds go to store
// Passing events=null skips building them (used by the search).
export function sow(board, stores, mover, pit, events = null) {
  let hand = board[pit];
  board[pit] = 0;
  if (events) events.push({ k: 'pick', pit, n: hand, relay: false });
  let p = pit;
  let sown = 0;
  let relays = 0;
  let capped = false;
  for (;;) {
    while (hand > 0) {
      p = (p + 1) % PITS;
      board[p]++;
      hand--;
      sown++;
      if (events) events.push({ k: 'drop', pit: p });
      if (sown >= SAFETY_CAP) {
        capped = true;
        break;
      }
    }
    if (capped) {
      // Keep seed count: the unsown remainder stays in the pit we stopped at.
      // Those seeds are still on the board, so drop events are emitted for them.
      break;
    }
    if (board[p] === 1) {
      // Capture: last seed landed in an empty pit.
      const nxt = (p + 1) % PITS;
      const c = board[nxt];
      board[nxt] = 0;
      stores[mover] += c;
      if (events && c > 0) events.push({ k: 'capture', from: nxt, n: c, store: mover });
      break;
    }
    // Relay: last seed landed in an occupied pit.
    const nxt = (p + 1) % PITS;
    if (board[nxt] === 0) break;
    hand = board[nxt];
    board[nxt] = 0;
    relays++;
    if (events) events.push({ k: 'pick', pit: nxt, n: hand, relay: true });
    p = nxt;
  }
  return { events, relays };
}

// After a turn: if a row is empty, the game ends and the other player takes the board.
// Returns true when the game is over. Mutates board and stores.
export function settle(board, stores, events = null) {
  const e0 = rowEmpty(board, 0);
  const e1 = rowEmpty(board, 1);
  if (!e0 && !e1) return false;
  if (e0 && !e1) {
    const n = rowSum(board, 1);
    stores[1] += n;
    for (let i = 6; i < 12; i++) board[i] = 0;
    if (events && n > 0) events.push({ k: 'sweep', from: 6, n, store: 1 });
  } else if (e1 && !e0) {
    const n = rowSum(board, 0);
    stores[0] += n;
    for (let i = 0; i < 6; i++) board[i] = 0;
    if (events && n > 0) events.push({ k: 'sweep', from: 0, n, store: 0 });
  }
  return true;
}

export function legalMoves(board, player) {
  const out = [];
  for (let i = player * 6; i < player * 6 + 6; i++) if (board[i] > 0) out.push(i);
  return out;
}

export function winnerOf(stores) {
  if (stores[0] > stores[1]) return 0;
  if (stores[1] > stores[0]) return 1;
  return null;
}
