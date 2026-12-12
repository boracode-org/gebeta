// Gebeta rules engine and computer opponents. Plain script: browser global GebetaRules, or require() in Node.
(function (root) {
  'use strict';

  var PITS = 12;
  var SAFETY_CAP = 1000;

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function startState() {
    return { board: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], stores: [0, 0], current: 0, over: false, winner: null };
  }

  function clone(s) {
    return { board: s.board.slice(), stores: s.stores.slice(), current: s.current, over: s.over, winner: s.winner };
  }

  function legalMoves(s) {
    var out = [];
    if (s.over) return out;
    var lo = s.current * 6;
    for (var p = lo; p < lo + 6; p++) if (s.board[p] > 0) out.push(p);
    return out;
  }

  function rowSum(b, row) {
    var n = 0;
    for (var p = row * 6; p < row * 6 + 6; p++) n += b[p];
    return n;
  }

  // Applies a move to `s` in place. Returns an event list for the display, or null if illegal.
  // Events: pick {pit,n,relay}, drop {pit}, capture {pit,n,store}, sweep {pit,n,store}, end {winner}.
  function applyMove(s, pit) {
    if (legalMoves(s).indexOf(pit) < 0) return null;
    var b = s.board;
    var me = s.current;
    var ev = [];
    var hand = b[pit];
    b[pit] = 0;
    ev.push({ t: 'pick', pit: pit, n: hand, relay: false });
    var i = pit;
    var total = 0;
    var capped = false;
    for (;;) {
      while (hand > 0) {
        i = (i + 1) % PITS;
        b[i]++;
        hand--;
        total++;
        ev.push({ t: 'drop', pit: i });
        if (total >= SAFETY_CAP) { capped = true; break; }
      }
      if (capped) {
        while (hand > 0) { b[i]++; hand--; ev.push({ t: 'drop', pit: i }); }
        break;
      }
      var nx = (i + 1) % PITS;
      if (b[i] === 1) {
        // Landed in an empty pit: capture the next pit.
        if (b[nx] > 0) {
          var got = b[nx];
          b[nx] = 0;
          s.stores[me] += got;
          ev.push({ t: 'capture', pit: nx, n: got, store: me });
        }
        break;
      }
      // Landed in an occupied pit: relay if the next pit has seeds.
      if (b[nx] === 0) break;
      hand = b[nx];
      b[nx] = 0;
      ev.push({ t: 'pick', pit: nx, n: hand, relay: true });
      i = nx;
    }

    s.current = 1 - me;
    if (rowSum(b, 0) === 0 || rowSum(b, 1) === 0) {
      // Game over: the player whose row still has seeds takes everything on the board.
      var owner = rowSum(b, 0) === 0 ? 1 : 0;
      if (rowSum(b, 0) === 0 && rowSum(b, 1) === 0) owner = -1;
      if (owner >= 0) {
        var sum = 0;
        for (var p = 0; p < PITS; p++) {
          if (b[p] > 0) {
            ev.push({ t: 'sweep', pit: p, n: b[p], store: owner });
            sum += b[p];
            b[p] = 0;
          }
        }
        s.stores[owner] += sum;
      }
      s.over = true;
      s.winner = s.stores[0] > s.stores[1] ? 0 : s.stores[1] > s.stores[0] ? 1 : null;
      ev.push({ t: 'end', winner: s.winner });
    }
    return ev;
  }

  // Heuristic from the mover's point of view: store lead plus a small mobility term.
  function evaluate(s) {
    var c = s.current, o = 1 - c;
    var mob = 0;
    for (var p = c * 6; p < c * 6 + 6; p++) if (s.board[p] > 0) mob++;
    var mobO = 0;
    for (var q = o * 6; q < o * 6 + 6; q++) if (s.board[q] > 0) mobO++;
    return (s.stores[c] - s.stores[o]) + 0.25 * (mob - mobO);
  }

  function search(s, depth, alpha, beta) {
    if (s.over) return s.stores[s.current] - s.stores[1 - s.current];
    if (depth === 0) return evaluate(s);
    var best = -Infinity;
    var moves = legalMoves(s);
    for (var k = 0; k < moves.length; k++) {
      var c = clone(s);
      applyMove(c, moves[k]);
      var v = -search(c, depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  // Scores every legal pit at the given depth. Returns [{pit, v}] in ascending pit order.
  function scoreMoves(s, depth) {
    var out = [];
    var moves = legalMoves(s);
    var bestV = -Infinity;
    for (var k = 0; k < moves.length; k++) {
      var c = clone(s);
      applyMove(c, moves[k]);
      var v = -search(c, depth - 1, -Infinity, -bestV);
      out.push({ pit: moves[k], v: v });
      if (v > bestV) bestV = v;
    }
    return out;
  }

  // Levels: weakest first. `depth` 0 means random. `noise` is the chance of a random move.
  var LEVELS = [
    { id: 'newcomer', name: 'Newcomer', line: 'Still learning the sowing. Happy to be shown.', depth: 0, noise: 1 },
    { id: 'neighbour', name: 'Neighbour', line: 'Plays a sensible game and sometimes gets distracted.', depth: 2, noise: 0.2 },
    { id: 'elder', name: 'Village Elder', line: 'Reads the board several turns ahead. Rarely hurried.', depth: 7, noise: 0 }
  ];

  // Chooses the computer's pit for the current player. Deterministic for noise 0; `rand` is used otherwise.
  function chooseMove(s, levelId, rand) {
    var lv = null;
    for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === levelId) lv = LEVELS[i];
    if (!lv) lv = LEVELS[LEVELS.length - 1];
    var moves = legalMoves(s);
    if (moves.length === 0) return -1;
    if (lv.noise > 0 && rand() < lv.noise) return moves[Math.floor(rand() * moves.length)];
    if (lv.depth === 0) return moves[0];
    var scored = scoreMoves(s, lv.depth);
    var best = scored[0];
    for (var k = 1; k < scored.length; k++) if (scored[k].v > best.v) best = scored[k];
    return best.pit;
  }

  var api = {
    PITS: PITS,
    SAFETY_CAP: SAFETY_CAP,
    rng: rng,
    startState: startState,
    clone: clone,
    legalMoves: legalMoves,
    applyMove: applyMove,
    evaluate: evaluate,
    scoreMoves: scoreMoves,
    LEVELS: LEVELS,
    chooseMove: chooseMove
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GebetaRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
