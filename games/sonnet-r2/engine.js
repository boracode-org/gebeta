/* Gebeta rules engine + computer opponents. Plain script: exposes window.GebetaEngine (and module.exports in node). */
(function (root) {
  'use strict';
  var CAP = 1000;

  function ownerOf(p) { return p < 6 ? 0 : 1; }

  function newState() {
    return { board: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], stores: [0, 0], current: 0, over: false, winner: null };
  }

  function rowEmpty(b, player) {
    var s = player * 6;
    for (var i = s; i < s + 6; i++) if (b[i] > 0) return false;
    return true;
  }

  // Sow one full turn on board b / stores st (mutated). ev (optional array) receives animation events.
  // Returns {relays, captured, capPit, sown, last}.
  function sowTurn(b, st, player, pit, ev) {
    var n = b[pit], pos = pit, sown = 0, relays = 0, captured = 0, capPit = -1, last = pit;
    b[pit] = 0;
    if (ev) ev.push({ t: 'lift', pit: pit, n: n });
    for (;;) {
      var before = 0;
      for (var k = 0; k < n; k++) {
        pos = (pos + 1) % 12;
        before = b[pos];
        b[pos]++;
        sown++;
        if (ev) ev.push({ t: 'sow', pit: pos });
      }
      last = pos;
      if (sown >= CAP) break;
      var next = (pos + 1) % 12;
      if (before > 0) {
        if (b[next] === 0) break;
        n = b[next];
        b[next] = 0;
        relays++;
        if (ev) ev.push({ t: 'relay', pit: next, n: n });
        pos = next;
      } else {
        var c = b[next];
        b[next] = 0;
        st[player] += c;
        captured = c;
        capPit = next;
        if (ev) ev.push({ t: 'capture', pit: next, n: c, to: player });
        break;
      }
    }
    return { relays: relays, captured: captured, capPit: capPit, sown: sown, last: last };
  }

  // After a turn: flip player, detect end, sweep. Mutates. Returns sweep info or null.
  function finishTurn(b, st, cur, ev) {
    var next = 1 - cur;
    var e0 = rowEmpty(b, 0), e1 = rowEmpty(b, 1);
    if (!e0 && !e1) return { next: next, over: false };
    if (ev) {
      for (var i = 0; i < 12; i++) if (b[i] > 0) ev.push({ t: 'sweep', pit: i, n: b[i], to: e0 ? 1 : 0 });
    }
    if (!(e0 && e1)) {
      var taker = e0 ? 1 : 0, sum = 0;
      for (var j = 0; j < 12; j++) { sum += b[j]; b[j] = 0; }
      st[taker] += sum;
    }
    return { next: next, over: true };
  }

  function legalMovesFor(b, player) {
    var r = [], s = player * 6;
    for (var i = s; i < s + 6; i++) if (b[i] > 0) r.push(i);
    return r;
  }

  // Apply a move to a live state object. Returns a record (events etc.) or null if illegal.
  function applyToState(state, pit) {
    if (state.over || pit !== (pit | 0) || pit < 0 || pit > 11) return null;
    if (ownerOf(pit) !== state.current || state.board[pit] <= 0) return null;
    var player = state.current, ev = [];
    var pre = { board: state.board.slice(), stores: state.stores.slice() };
    var r = sowTurn(state.board, state.stores, player, pit, ev);
    var f = finishTurn(state.board, state.stores, player, ev);
    state.current = f.next;
    if (f.over) {
      state.over = true;
      var a = state.stores[0], c = state.stores[1];
      state.winner = a > c ? 0 : (c > a ? 1 : null);
    }
    ev.push({ t: 'end' });
    return {
      player: player, pit: pit, events: ev, pre: pre, relays: r.relays, captured: r.captured,
      sown: r.sown, last: r.last, over: state.over, winner: state.winner,
      post: { board: state.board.slice(), stores: state.stores.slice() }
    };
  }

  // Preview a move without touching state: returns record or null.
  function preview(state, pit) {
    var copy = { board: state.board.slice(), stores: state.stores.slice(), current: state.current, over: state.over, winner: null };
    return applyToState(copy, pit);
  }

  /* ---------- search ---------- */
  function evaluate(b, st, me) {
    var mob = 0, i;
    for (i = 0; i < 6; i++) { if (b[i] > 0) mob += (me === 0 ? 1 : -1); }
    for (i = 6; i < 12; i++) { if (b[i] > 0) mob += (me === 1 ? 1 : -1); }
    var seedsMine = 0, s = me * 6;
    for (i = s; i < s + 6; i++) seedsMine += b[i];
    return (st[me] - st[1 - me]) * 10 + mob * 2 + seedsMine * 0.5;
  }

  // negamax value for player `cur` to move. Nodes: arrays b (Int8Array), st (Int8Array)
  function negamax(b, st, cur, depth, alpha, beta) {
    var s = cur * 6, any = false, i;
    for (i = s; i < s + 6; i++) if (b[i] > 0) { any = true; break; }
    if (!any) return (st[cur] - st[1 - cur]) * 1000; // game over (sweep already applied)
    if (depth === 0) return evaluate(b, st, cur);
    var best = -1e9;
    for (i = s; i < s + 6; i++) {
      if (b[i] === 0) continue;
      var nb = b.slice(), ns = st.slice();
      sowTurn(nb, ns, cur, i, null);
      finishTurn(nb, ns, cur, null);
      var v = -negamax(nb, ns, 1 - cur, depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function searchBest(board, stores, player, depth) {
    var b = Int8Array.from(board), st = Int8Array.from(stores);
    var s = player * 6, bestPit = -1, bestV = -1e9, alpha = -1e9, beta = 1e9;
    for (var i = s; i < s + 6; i++) {
      if (b[i] === 0) continue;
      var nb = b.slice(), ns = st.slice();
      sowTurn(nb, ns, player, i, null);
      finishTurn(nb, ns, player, null);
      var v = -negamax(nb, ns, 1 - player, depth - 1, -beta, -alpha);
      if (v > bestV) { bestV = v; bestPit = i; }
      if (bestV > alpha) alpha = bestV;
    }
    return bestPit;
  }

  var STRONG_DEPTH = 8;

  var DIFFICULTIES = [
    { id: 'newcomer', name: 'Newcomer', character: 'Still learning the pits; plays on instinct and a smile.' },
    { id: 'neighbour', name: 'Neighbour', character: 'Plays most afternoons. Grabs a capture when one shows up.' },
    { id: 'elder', name: 'Village Elder', character: 'Has seen every relay twice. Thinks many moves ahead.' }
  ];

  // Pick a move for state.current at a level. rnd() -> [0,1) is used by the lower levels only.
  function chooseMove(state, levelId, rnd) {
    var player = state.current, legal = legalMovesFor(state.board, player);
    if (state.over || !legal.length) return -1;
    if (legal.length === 1) return legal[0];
    if (levelId === 'elder') return searchBest(state.board, state.stores, player, STRONG_DEPTH);
    if (levelId === 'neighbour') {
      if (rnd() < 0.2) return legal[Math.floor(rnd() * legal.length)];
      return searchBest(state.board, state.stores, player, 2);
    }
    // newcomer: random, but sometimes takes the biggest immediate haul
    if (rnd() < 0.25) {
      var bp = legal[0], bv = -1;
      for (var i = 0; i < legal.length; i++) {
        var nb = state.board.slice(), ns = state.stores.slice();
        sowTurn(nb, ns, player, legal[i], null);
        var g = ns[player] - state.stores[player];
        if (g > bv) { bv = g; bp = legal[i]; }
      }
      return bp;
    }
    return legal[Math.floor(rnd() * legal.length)];
  }

  function mulberry32(a) {
    a = a >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  root.GebetaEngine = {
    ownerOf: ownerOf, newState: newState, rowEmpty: rowEmpty, legalMovesFor: legalMovesFor,
    applyToState: applyToState, preview: preview, chooseMove: chooseMove, searchBest: searchBest,
    DIFFICULTIES: DIFFICULTIES, mulberry32: mulberry32, sowTurn: sowTurn, finishTurn: finishTurn
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.GebetaEngine;
})(typeof window !== 'undefined' ? window : globalThis);
