/* Gebeta rules engine + computer opponents. Works in the browser (window.GebetaEngine) and in node. */
(function (root) {
  'use strict';

  const N = 12;
  const CAP = 1000;

  const E = { info: { relays: 0, captured: 0, sown: 0, last: 0 } };

  E.startBoard = function () { return [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]; };
  E.owner = function (pit) { return pit < 6 ? 0 : 1; };

  E.legal = function (b, player) {
    const out = [];
    const lo = player * 6;
    for (let i = lo; i < lo + 6; i++) if (b[i] > 0) out.push(i);
    return out;
  };

  /* Apply one whole turn of `player` starting at `pit`. Mutates b and st.
     If rec is an array, animation events are pushed:
       {k:'lift',pit,n} {k:'sow',pit} {k:'cap',pit,n,player}
     Results (relays, captured, sown) are left in E.info. */
  E.applyTurn = function (b, st, player, pit, rec) {
    let relays = 0, captured = 0, sown = 0, last = pit;
    let cur = pit;
    for (;;) {
      let n = b[cur];
      b[cur] = 0;
      if (rec) rec.push({ k: 'lift', pit: cur, n: n });
      let i = cur;
      let capped = false;
      while (n > 0) {
        i = (i + 1) % N;
        b[i]++;
        n--;
        sown++;
        if (rec) rec.push({ k: 'sow', pit: i });
        if (sown >= CAP) { capped = true; break; }
      }
      last = i;
      if (capped) break;
      const nxt = (i + 1) % N;
      if (b[i] >= 2) {
        if (b[nxt] === 0) break;
        relays++;
        cur = nxt;
        continue;
      }
      // landed in an empty pit: capture the next pit
      const c = b[nxt];
      if (rec) rec.push({ k: 'cap', pit: nxt, n: c, player: player });
      if (c > 0) { b[nxt] = 0; st[player] += c; captured += c; }
      break;
    }
    E.info.relays = relays; E.info.captured = captured; E.info.sown = sown; E.info.last = last;
  };

  function rowSum(b, p) { let s = 0; for (let i = p * 6; i < p * 6 + 6; i++) s += b[i]; return s; }
  E.rowSum = rowSum;

  /* After a turn (current already switched): if a row is empty, the other player sweeps the board.
     Returns true if the game is over. */
  E.settle = function (b, st, rec) {
    const r0 = rowSum(b, 0), r1 = rowSum(b, 1);
    if (r0 > 0 && r1 > 0) return false;
    if (r0 > 0 || r1 > 0) {
      const p = r0 > 0 ? 0 : 1;
      if (rec) {
        const list = [];
        for (let i = p * 6; i < p * 6 + 6; i++) if (b[i] > 0) list.push([i, b[i]]);
        rec.push({ k: 'sweep', player: p, list: list });
      }
      st[p] += p === 0 ? r0 : r1;
      for (let i = 0; i < N; i++) b[i] = 0;
    }
    return true;
  };

  E.winner = function (st) { return st[0] > st[1] ? 0 : st[1] > st[0] ? 1 : null; };

  // ---------------------------------------------------------------- search
  const MAXD = 12;
  const bufB = [], bufS = [];
  for (let i = 0; i <= MAXD; i++) { bufB.push(new Array(N).fill(0)); bufS.push([0, 0]); }

  function evaluate(b, st, p) {
    const o = 1 - p;
    let mobP = 0, mobO = 0, seedsP = 0, seedsO = 0;
    for (let i = 0; i < 6; i++) {
      const a = b[p * 6 + i], c = b[o * 6 + i];
      if (a > 0) mobP++;
      if (c > 0) mobO++;
      seedsP += a; seedsO += c;
    }
    return (st[p] - st[o]) * 10 + (mobP - mobO) * 2 + (seedsP - seedsO) * 0.4;
  }

  // negamax score for the player to move `p` at this node
  function negamax(ply, depth, p, alpha, beta) {
    const b = bufB[ply], st = bufS[ply];
    if (depth === 0) return evaluate(b, st, p);
    let best = -1e9, any = false;
    const nb = bufB[ply + 1], ns = bufS[ply + 1];
    for (let pit = p * 6; pit < p * 6 + 6; pit++) {
      if (b[pit] === 0) continue;
      any = true;
      for (let i = 0; i < N; i++) nb[i] = b[i];
      ns[0] = st[0]; ns[1] = st[1];
      E.applyTurn(nb, ns, p, pit, null);
      let v;
      if (E.settle(nb, ns, null)) v = terminalForMover(ns, p);
      else v = -negamax(ply + 1, depth - 1, 1 - p, -beta, -alpha);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return any ? best : evaluate(b, st, p);
  }

  // value for `mover` when the game ended on their turn
  function terminalForMover(ns, mover) { return (ns[mover] - ns[1 - mover]) * 1000; }

  function search(b, st, p, depth, alpha0) {
    // returns best pit (lowest on ties), or -1 if no move
    const b0 = bufB[0], s0 = bufS[0];
    for (let i = 0; i < N; i++) b0[i] = b[i];
    s0[0] = st[0]; s0[1] = st[1];
    let bestPit = -1, best = -1e9, alpha = -1e9;
    const nb = bufB[1], ns = bufS[1];
    for (let pit = p * 6; pit < p * 6 + 6; pit++) {
      if (b0[pit] === 0) continue;
      for (let i = 0; i < N; i++) nb[i] = b0[i];
      ns[0] = s0[0]; ns[1] = s0[1];
      E.applyTurn(nb, ns, p, pit, null);
      let v;
      if (E.settle(nb, ns, null)) v = terminalForMover(ns, p);
      else v = -negamax(1, depth - 1, 1 - p, -1e9, -alpha);
      if (v > best) { best = v; bestPit = pit; }
      if (best > alpha) alpha = best;
    }
    return bestPit;
  }
  E.search = search;

  E.levels = [
    { id: 'newcomer', name: 'Newcomer', line: 'Just learning the seeds. Plays on instinct.', depth: 0, noise: 1 },
    { id: 'neighbour', name: 'Neighbour', line: 'A friendly rival from down the lane. Sees a turn or two ahead.', depth: 3, noise: 0.18 },
    { id: 'elder', name: 'Village Elder', line: 'Decades at the board. Calculates deeply and never gambles.', depth: 10, noise: 0 }
  ];
  E.levelById = function (id) { for (const l of E.levels) if (l.id === id) return l; return null; };

  /* deterministic best move for `player` at a level (no randomness) */
  E.bestMove = function (b, st, player, level) {
    const lg = E.legal(b, player);
    if (lg.length === 0) return -1;
    if (level.depth === 0) {
      // greedy single-turn capture, ties lowest pit
      let bp = lg[0], bv = -1e9;
      for (const pit of lg) {
        const tb = b.slice(), ts = st.slice();
        E.applyTurn(tb, ts, player, pit, null);
        const v = ts[player] - st[player];
        if (v > bv) { bv = v; bp = pit; }
      }
      return bp;
    }
    return search(b, st, player, level.depth);
  };

  /* the move actually played; rnd() is a seeded 0..1 source (only used below the strongest level) */
  E.chooseMove = function (b, st, player, level, rnd) {
    const lg = E.legal(b, player);
    if (lg.length === 0) return -1;
    if (level.noise > 0 && rnd() < level.noise) return lg[Math.floor(rnd() * lg.length)];
    return E.bestMove(b, st, player, level);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E;
  else root.GebetaEngine = E;
})(typeof window !== 'undefined' ? window : globalThis);
