// Gebeta rules engine — pure, no DOM. Shared by the game and the hidden tests.
// Pits 0..11. Pits 0-5 belong to player 0 (human, near row), 6-11 to player 1.
// Sowing is anticlockwise: pit i is followed by pit (i+1) mod 12. The starting
// pit is NOT skipped on a lap. Relay when the last seed lands in an occupied
// pit and the next pit is non-empty. Capture when the last seed lands in a pit
// that was empty: mover takes every seed in the next pit. 1000-seed safety cap.
//
// applyMove(s, pit, sink) mutates `s` in place and returns an info object (or
// null if illegal). The optional `sink` receives step callbacks in the exact
// order the seeds moved; the animation layer uses it to build its script.

const CAP = 1000;

function newBoard() {
  return new Array(12).fill(3);
}

function initialState() {
  return {
    board: newBoard(),
    stores: [0, 0],
    current: 0,
    over: false,
    winner: null,
  };
}

function cloneState(s) {
  return {
    board: s.board.slice(),
    stores: [s.stores[0], s.stores[1]],
    current: s.current,
    over: s.over,
    winner: s.winner,
  };
}

function legalMoves(s) {
  if (s.over) return [];
  const lo = s.current * 6;
  const out = [];
  for (let i = lo; i < lo + 6; i++) if (s.board[i] > 0) out.push(i);
  return out;
}

function inRow(pit, p) {
  return p === 0 ? pit >= 0 && pit <= 5 : pit >= 6 && pit <= 11;
}

function applyMove(s, pit, sink) {
  if (s.over) return null;
  if (!Number.isInteger(pit) || pit < 0 || pit > 11) return null;
  if (!inRow(pit, s.current)) return null;
  if (s.board[pit] <= 0) return null;

  const info = {
    pit,
    player: s.current,
    seeds: s.board[pit],
    sowSeq: [], // pit indices in the order seeds were dropped
    sowCounts: [], // how many seeds each entry of sowSeq received
    relays: [], // {from, n} relayed pits, in order
    capturePit: -1, // pit that captured (landed empty->1), -1 if none
    captured: 0, // seeds captured this turn
    sowTotal: 0,
    capped: false,
    gameOver: false,
  };

  let hand = s.board[pit];
  s.board[pit] = 0;
  if (sink) sink.begin(pit, hand);
  let at = pit;
  let cap = false;

  while (hand > 0) {
    at = (at + 1) % 12;
    const n = Math.min(hand, CAP - info.sowTotal);
    for (let j = 0; j < n; j++) {
      s.board[at]++;
      info.sowTotal++;
      if (sink) sink.sow(at);
    }
    info.sowSeq.push(at);
    info.sowCounts.push(n);
    hand -= n;
    if (info.sowTotal >= CAP) {
      info.capped = true;
      break;
    }
    if (s.board[at] >= 2) {
      // occupied before landing -> relay unless the next pit is empty
      const nx = (at + 1) % 12;
      if (s.board[nx] > 0) {
        if (sink) sink.relay(nx, s.board[nx]);
        hand += s.board[nx];
        s.board[nx] = 0;
        at = nx;
        continue;
      }
    }
    // last seed landed in a pit that was empty -> capture
    cap = true;
    const nx = (at + 1) % 12;
    if (s.board[nx] > 0) {
      info.captured = s.board[nx];
      if (sink) sink.capture(s.current, nx, s.board[nx]);
      s.stores[s.current] += s.board[nx];
      s.board[nx] = 0;
    }
    info.capturePit = at;
    break;
  }

  s.current = 1 - s.current;

  // End of game: a row is empty, the other player sweeps the board.
  let r0 = 0,
    r1 = 0;
  for (let i = 0; i < 6; i++) r0 += s.board[i];
  for (let i = 6; i < 12; i++) r1 += s.board[i];
  if (r0 === 0 || r1 === 0) {
    if (r0 > 0) s.stores[0] += r0;
    if (r1 > 0) s.stores[1] += r1;
    if (sink && (r0 > 0 || r1 > 0)) sink.sweep(r0 > 0 ? 0 : 1);
    for (let i = 0; i < 12; i++) s.board[i] = 0;
    s.over = true;
    s.winner = s.stores[0] > s.stores[1] ? 0 : s.stores[1] > s.stores[0] ? 1 : null;
    info.gameOver = true;
  }
  return info;
}

export { CAP, newBoard, initialState, cloneState, legalMoves, inRow, applyMove };