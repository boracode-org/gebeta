// Gebeta rules engine. Pure functions, shared by the game, the preview and the AI search.
// Pits 0-5 belong to player 0 (near row), 6-11 to player 1 (far row). Sowing runs i -> (i + 1) % 12.

export const PITS = 12;
export const START_SEEDS = 3;
export const SOW_CAP = 1000;

export function createState() {
  return { board: new Array(PITS).fill(START_SEEDS), stores: [0, 0], current: 0, over: false, winner: null };
}

// Reset in place: the live state object is never replaced.
export function resetState(s) {
  for (let i = 0; i < PITS; i++) s.board[i] = START_SEEDS;
  s.stores[0] = 0;
  s.stores[1] = 0;
  s.current = 0;
  s.over = false;
  s.winner = null;
}

export function cloneState(s) {
  return { board: s.board.slice(), stores: s.stores.slice(), current: s.current, over: s.over, winner: s.winner };
}

export function ownerOf(pit) {
  return pit < 6 ? 0 : 1;
}

export function legalMoves(s) {
  const out = [];
  if (s.over) return out;
  const base = s.current * 6;
  for (let i = base; i < base + 6; i++) if (s.board[i] > 0) out.push(i);
  return out;
}

export function isLegal(s, pit) {
  return !s.over && Number.isInteger(pit) && pit >= 0 && pit < PITS &&
    ownerOf(pit) === s.current && s.board[pit] > 0;
}

function rowEmpty(b, p) {
  const base = p * 6;
  for (let i = base; i < base + 6; i++) if (b[i] > 0) return false;
  return true;
}

// Apply a legal move to `s` in place. If `trace` is an array, animation events are pushed to it.
// Returns a summary of the turn.
export function applyMove(s, pit, trace) {
  const b = s.board;
  const p = s.current;
  let pos = pit;
  let hand = b[pos];
  const taken = hand;
  b[pos] = 0;
  if (trace) trace.push({ t: 'take', pit: pos, n: hand });
  let sown = 0, relays = 0, captured = 0, capPit = -1, capped = false, lifted = pit;

  for (;;) {
    while (hand > 0) {
      pos = (pos + 1) % PITS;
      b[pos]++;
      hand--;
      sown++;
      if (trace) trace.push({ t: 'sow', pit: pos });
      if (sown >= SOW_CAP) break;
    }
    if (sown >= SOW_CAP) {
      // Safety cap: the turn ends here. Any seeds still in hand go back where they were lifted.
      capped = true;
      if (hand > 0) {
        const back = lifted;
        b[back] += hand;
        if (trace) trace.push({ t: 'putback', pit: back, n: hand });
        hand = 0;
      }
      break;
    }
    const next = (pos + 1) % PITS;
    if (b[pos] === 1) {
      // Landed in an empty pit: capture the next pit.
      captured = b[next];
      capPit = next;
      b[next] = 0;
      s.stores[p] += captured;
      if (trace) trace.push({ t: 'capture', pit: next, n: captured, player: p, from: pos });
      break;
    }
    if (b[next] === 0) {
      if (trace) trace.push({ t: 'stop', pit: next });
      break;
    }
    hand = b[next];
    b[next] = 0;
    pos = next;
    lifted = next;
    relays++;
    if (trace) trace.push({ t: 'relay', pit: pos, n: hand });
  }

  s.current = 1 - p;
  if (trace) trace.push({ t: 'turnEnd', next: s.current });
  const e0 = rowEmpty(b, 0), e1 = rowEmpty(b, 1);
  let swept = 0, sweeper = -1;
  if (e0 || e1) {
    s.over = true;
    if (!(e0 && e1)) {
      sweeper = e0 ? 1 : 0;
      const pits = [];
      for (let i = 0; i < PITS; i++) {
        if (b[i] > 0) {
          pits.push({ pit: i, n: b[i] });
          swept += b[i];
          s.stores[sweeper] += b[i];
          b[i] = 0;
        }
      }
      if (trace) trace.push({ t: 'sweep', player: sweeper, pits });
    }
    s.winner = s.stores[0] > s.stores[1] ? 0 : s.stores[1] > s.stores[0] ? 1 : null;
    if (trace) trace.push({ t: 'over', winner: s.winner });
  }
  return { player: p, pit, taken, sown, relays, captured, capPit, capped, swept, sweeper, over: s.over };
}

// Full preview of a move on a copy: sown pits in order, relay pits, capture and resulting board.
export function previewMove(s, pit) {
  if (!isLegal(s, pit)) return null;
  const c = cloneState(s);
  const trace = [];
  const sum = applyMove(c, pit, trace);
  return { trace, after: c, summary: sum };
}
