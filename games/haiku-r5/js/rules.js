// Gebeta rules engine and computer opponents. Pure JavaScript: no DOM, no three.js.
// Pits 0-5 belong to player 0 (the human, near row); pits 6-11 to player 1 (the computer, far row).

export const PITS = 12;
export const SEEDS_PER_PIT = 3;
const SAFETY_CAP = 1000;

export function newPosition() {
  return { board: new Array(PITS).fill(SEEDS_PER_PIT), stores: [0, 0], current: 0, over: false, winner: null };
}

export function rowSum(board, player) {
  let n = 0;
  for (let i = player * 6; i < player * 6 + 6; i++) n += board[i];
  return n;
}

export function legalMovesOf(board, player) {
  const out = [];
  for (let i = player * 6; i < player * 6 + 6; i++) if (board[i] > 0) out.push(i);
  return out;
}

// Sows one turn in place. `events` (optional array) receives animation steps:
// {t:'lift', pit, n} | {t:'drop', pit} | {t:'relay', pit, n} | {t:'capture', pit, n, store}
export function sow(board, stores, mover, pit, events) {
  let hand = board[pit];
  board[pit] = 0;
  let cur = pit;
  let sown = 0;
  let relays = 0;
  let captured = 0;
  if (events) events.push({ t: 'lift', pit, n: hand });
  for (;;) {
    while (hand > 0 && sown < SAFETY_CAP) {
      cur = (cur + 1) % PITS;
      board[cur]++;
      hand--;
      sown++;
      if (events) events.push({ t: 'drop', pit: cur });
    }
    if (hand > 0) {
      // Safety cap reached: the rest of the hand stays where it fell.
      while (hand-- > 0) {
        board[cur]++;
        if (events) events.push({ t: 'drop', pit: cur });
      }
      break;
    }
    if (board[cur] >= 2) {
      // Landed in an occupied pit: relay from the next pit, if it has seeds.
      const next = (cur + 1) % PITS;
      if (board[next] === 0) break;
      hand = board[next];
      board[next] = 0;
      relays++;
      if (events) events.push({ t: 'relay', pit: next, n: hand });
      cur = next;
      continue;
    }
    // Landed in an empty pit: capture the next pit.
    const opp = (cur + 1) % PITS;
    captured = board[opp];
    board[opp] = 0;
    stores[mover] += captured;
    if (events && captured > 0) events.push({ t: 'capture', pit: opp, n: captured, store: mover });
    break;
  }
  return { relays, captured };
}

// Ends the game if a row is empty: the other player takes every seed left on the board.
export function settle(pos, events) {
  const b = pos.board;
  const row0 = rowSum(b, 0);
  const row1 = rowSum(b, 1);
  if (row0 > 0 && row1 > 0) return;
  const taker = row0 === 0 ? 1 : 0;
  for (let i = 0; i < PITS; i++) {
    if (b[i] === 0) continue;
    if (events) events.push({ t: 'capture', pit: i, n: b[i], store: taker, sweep: true });
    pos.stores[taker] += b[i];
    b[i] = 0;
  }
  pos.over = true;
  pos.winner = pos.stores[0] === pos.stores[1] ? null : pos.stores[0] > pos.stores[1] ? 0 : 1;
}

// Plays the current player's move on `pos` in place. Returns {relays, captured} or null if illegal.
export function playMove(pos, pit, events) {
  if (pos.over) return null;
  const mover = pos.current;
  if (pit < mover * 6 || pit >= mover * 6 + 6 || pos.board[pit] === 0) return null;
  const info = sow(pos.board, pos.stores, mover, pit, events);
  pos.current = 1 - mover;
  settle(pos, events);
  return info;
}

export function clonePosition(pos) {
  return { board: pos.board.slice(), stores: pos.stores.slice(), current: pos.current, over: pos.over, winner: pos.winner };
}

// Seeded PRNG (mulberry32). rng.s is the whole state, so a copy can be taken without disturbing the game.
export function makeRng(seed) {
  return { s: seed >>> 0 };
}

export function nextRandom(rng) {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---- Computer search (negamax with alpha-beta) ----

function terminalDiff(b, s, me) {
  // Remaining seeds go to whichever player still has a row of seeds.
  return s[me] - s[1 - me] + rowSum(b, me) - rowSum(b, 1 - me);
}

function evalPos(b, s, me) {
  const opp = 1 - me;
  let mobMe = 0;
  let mobOpp = 0;
  for (let i = 0; i < 6; i++) {
    if (b[me * 6 + i] > 0) mobMe++;
    if (b[opp * 6 + i] > 0) mobOpp++;
  }
  return s[me] - s[opp] + 0.5 * (mobMe - mobOpp);
}

function negamax(b, s, cur, depth, alpha, beta) {
  const opp = 1 - cur;
  if (rowSum(b, cur) === 0 || rowSum(b, opp) === 0) return terminalDiff(b, s, cur);
  if (depth === 0) return evalPos(b, s, cur);
  let best = -Infinity;
  const moves = legalMovesOf(b, cur);
  for (const pit of moves) {
    const b2 = b.slice();
    const s2 = s.slice();
    sow(b2, s2, cur, pit, null);
    const v = -negamax(b2, s2, opp, depth - 1, -beta, -alpha);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Scores every legal move for the current player at `depth` plies. Returns [{pit, score}] ascending by pit.
export function scoreMoves(pos, depth) {
  const me = pos.current;
  const out = [];
  let alpha = -Infinity;
  for (const pit of legalMovesOf(pos.board, me)) {
    const b2 = pos.board.slice();
    const s2 = pos.stores.slice();
    sow(b2, s2, me, pit, null);
    const v = -negamax(b2, s2, 1 - me, depth - 1, -Infinity, -alpha);
    out.push({ pit, score: v });
    if (v > alpha) alpha = v;
  }
  return out;
}

// Difficulty levels, weakest first. `pick` returns a pit for the current player.
export const DIFFICULTIES = [
  { id: 'newcomer', name: 'Newcomer', blurb: 'Still learning the sowing. Plays wherever the hand falls.' },
  { id: 'neighbour', name: 'Neighbour', blurb: 'Knows the relays and plays a fair game, now and then a loose one.' },
  { id: 'elder', name: 'Village Elder', blurb: 'Reads six moves ahead. Patient, and never hurried.' },
];

export function pickMove(pos, levelId, rng) {
  const moves = legalMovesOf(pos.board, pos.current);
  if (moves.length === 0) return -1;
  if (levelId === 'elder') {
    // Deterministic: strictly-better scores only, so ties go to the lowest pit.
    let best = moves[0];
    let bestScore = -Infinity;
    for (const { pit, score } of scoreMoves(pos, 6)) {
      if (score > bestScore) {
        bestScore = score;
        best = pit;
      }
    }
    return best;
  }
  if (levelId === 'neighbour') {
    if (nextRandom(rng) < 0.2) return moves[Math.floor(nextRandom(rng) * moves.length)];
    let best = moves[0];
    let bestScore = -Infinity;
    for (const { pit, score } of scoreMoves(pos, 2)) {
      if (score > bestScore) {
        bestScore = score;
        best = pit;
      }
    }
    return best;
  }
  return moves[Math.floor(nextRandom(rng) * moves.length)];
}
