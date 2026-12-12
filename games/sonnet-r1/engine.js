/* Gebeta rules engine, commentary text and computer opponents. Plain script (browser) or CommonJS (node). */
(function (root) {
  'use strict';

  // ---------- seeded randomness ----------
  function mulberry32(a) {
    a = a >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashInts(arr, seed) {
    let h = (seed | 0) ^ 0x9E3779B9;
    for (let i = 0; i < arr.length; i++) {
      h = Math.imul(h ^ (arr[i] | 0), 0x85EBCA6B);
      h ^= h >>> 13;
    }
    return h >>> 0;
  }

  // ---------- rules ----------
  function newState() {
    return { board: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], stores: [0, 0], current: 0, over: false, winner: null };
  }
  function cloneState(s) {
    return { board: s.board.slice(), stores: s.stores.slice(), current: s.current, over: s.over, winner: s.winner };
  }
  function legalMoves(s) {
    const out = [];
    if (s.over) return out;
    const base = s.current * 6;
    for (let i = 0; i < 6; i++) if (s.board[base + i] > 0) out.push(base + i);
    return out;
  }
  // Applies a move to s (mutating). rec (optional array) receives display steps.
  // Returns {relays, captured, sown} or null when illegal.
  function applyMove(s, pit, rec) {
    if (s.over || !(pit >= 0 && pit <= 11) || Math.floor(pit) !== pit || (pit / 6 | 0) !== s.current || s.board[pit] < 1) return null;
    const b = s.board, me = s.current;
    let n = b[pit]; b[pit] = 0;
    if (rec) rec.push({ t: 'lift', pit: pit, n: n, relay: false });
    let pos = pit, total = 0, relays = 0, captured = 0;
    for (;;) {
      for (let k = 0; k < n; k++) {
        pos = (pos + 1) % 12; b[pos]++;
        if (rec) rec.push({ t: 'sow', pit: pos });
      }
      total += n; n = 0;
      if (total >= 1000) break;
      const nx = (pos + 1) % 12;
      if (b[pos] === 1) {
        captured = b[nx];
        if (captured > 0) {
          s.stores[me] += captured; b[nx] = 0;
          if (rec) rec.push({ t: 'capture', pit: nx, n: captured, player: me });
        }
        break;
      }
      if (b[nx] === 0) break;
      relays++;
      n = b[nx]; b[nx] = 0;
      if (rec) rec.push({ t: 'lift', pit: nx, n: n, relay: true });
      pos = nx;
    }
    s.current = 1 - me;
    let r0 = 0, r1 = 0;
    for (let i = 0; i < 6; i++) { r0 += b[i]; r1 += b[i + 6]; }
    if (r0 === 0 || r1 === 0) {
      s.over = true;
      const sweep = [];
      for (let i = 0; i < 12; i++) {
        if (b[i] > 0) {
          const to = r0 === 0 ? 1 : 0;
          s.stores[to] += b[i];
          sweep.push({ pit: i, n: b[i], to: to });
          b[i] = 0;
        }
      }
      if (rec && sweep.length) rec.push({ t: 'sweep', items: sweep });
      s.winner = s.stores[0] > s.stores[1] ? 0 : s.stores[1] > s.stores[0] ? 1 : null;
    }
    return { relays: relays, captured: captured, sown: total };
  }

  // ---------- search (typed-array copy of the rules) ----------
  // position: Int8Array(14) = 12 pits + 2 stores
  function simMove(p, cur, pit) {
    let n = p[pit]; p[pit] = 0;
    let pos = pit, total = 0;
    for (;;) {
      for (let k = 0; k < n; k++) { pos = pos === 11 ? 0 : pos + 1; p[pos]++; }
      total += n;
      if (total >= 1000) break;
      const nx = pos === 11 ? 0 : pos + 1;
      if (p[pos] === 1) { p[12 + cur] += p[nx]; p[nx] = 0; break; }
      if (p[nx] === 0) break;
      n = p[nx]; p[nx] = 0; pos = nx;
    }
    let r0 = 0, r1 = 0;
    for (let i = 0; i < 6; i++) { r0 += p[i]; r1 += p[i + 6]; }
    if (r0 === 0 || r1 === 0) {
      const to = r0 === 0 ? 13 : 12;
      for (let i = 0; i < 12; i++) { p[to] += p[i]; p[i] = 0; }
      return true;
    }
    return false;
  }
  function isOver(p) {
    let r0 = 0, r1 = 0;
    for (let i = 0; i < 6; i++) { r0 += p[i]; r1 += p[i + 6]; }
    return r0 === 0 || r1 === 0;
  }
  function evaluate(p, cur) {
    const o = 1 - cur;
    let mm = 0, mo = 0, sm = 0, so = 0;
    for (let i = 0; i < 6; i++) {
      const a = p[cur * 6 + i], c = p[o * 6 + i];
      if (a > 0) mm++;
      if (c > 0) mo++;
      sm += a; so += c;
    }
    return (p[12 + cur] - p[12 + o]) * 10 + (mm - mo) * 2 + (sm - so) * 0.5;
  }
  function negamax(p, cur, depth, alpha, beta) {
    if (isOver(p)) {
      const d = p[12 + cur] - p[12 + 1 - cur];
      return d > 0 ? 10000 + d : d < 0 ? -10000 + d : 0;
    }
    if (depth === 0) return evaluate(p, cur);
    const cand = [];
    for (let i = 0; i < 6; i++) {
      const pit = cur * 6 + i;
      if (p[pit] > 0) {
        const q = Int8Array.from(p);
        simMove(q, cur, pit);
        cand.push({ q: q, g: q[12 + cur] - p[12 + cur] });
      }
    }
    cand.sort(function (a, b) { return b.g - a.g; });
    let best = -1e9;
    for (let i = 0; i < cand.length; i++) {
      const v = -negamax(cand[i].q, 1 - cur, depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }
  function pos14(s) {
    const p = new Int8Array(14);
    for (let i = 0; i < 12; i++) p[i] = s.board[i];
    p[12] = s.stores[0]; p[13] = s.stores[1];
    return p;
  }
  // Fixed-depth root search: no randomness, ties go to the lowest pit.
  function searchBest(s, depth) {
    const p = pos14(s), cur = s.current;
    let bestPit = -1, bestV = -1e9, alpha = -1e9;
    for (let i = 0; i < 6; i++) {
      const pit = cur * 6 + i;
      if (p[pit] < 1) continue;
      const q = Int8Array.from(p);
      simMove(q, cur, pit);
      const v = -negamax(q, 1 - cur, depth - 1, -1e9, -alpha);
      if (v > bestV) { bestV = v; bestPit = pit; }
      if (bestV > alpha) alpha = bestV;
    }
    return bestPit;
  }
  function immediateGains(s) {
    const out = [];
    const p = pos14(s), cur = s.current;
    for (let i = 0; i < 6; i++) {
      const pit = cur * 6 + i;
      if (p[pit] < 1) continue;
      const q = Int8Array.from(p);
      simMove(q, cur, pit);
      out.push({ pit: pit, gain: q[12 + cur] - p[12 + cur] });
    }
    return out;
  }

  // ---------- levels ----------
  const DEPTH_STRONG = 10;
  const difficulties = [
    { id: 'newcomer', name: 'Newcomer', blurb: 'Newcomer: still learning the pits, and happy to chat while it plays.' },
    { id: 'neighbour', name: 'Neighbour', blurb: 'Neighbour: grabs what it can see, but rarely plans ahead.' },
    { id: 'traveller', name: 'Traveller', blurb: 'Traveller: has played in many courtyards and thinks a few moves ahead.' },
    { id: 'elder', name: 'Village Elder', blurb: 'Village Elder: patient, precise and very hard to beat.' }
  ];
  // Stateless choice: randomness comes from (seed, position) so aiMove() == the move later played.
  function chooseMove(s, levelId, seed) {
    if (s.over) return null;
    const legal = legalMoves(s);
    if (!legal.length) return null;
    if (legal.length === 1) return legal[0];
    const rnd = mulberry32(hashInts(s.board.concat(s.stores, [s.current]), seed));
    if (levelId === 'newcomer') return legal[Math.floor(rnd() * legal.length)];
    if (levelId === 'neighbour') {
      if (rnd() < 0.3) return legal[Math.floor(rnd() * legal.length)];
      const g = immediateGains(s);
      let m = -1;
      for (const x of g) if (x.gain > m) m = x.gain;
      const best = g.filter(function (x) { return x.gain === m; });
      return best[Math.floor(rnd() * best.length)].pit;
    }
    if (levelId === 'traveller') {
      if (rnd() < 0.12) return legal[Math.floor(rnd() * legal.length)];
      return searchBest(s, 3);
    }
    return searchBest(s, DEPTH_STRONG);
  }

  // ---------- commentary ----------
  const LINES = {
    move: [
      function (c) { return c.Who + ' sow' + (c.me ? '' : 's') + ' pit ' + c.pitNo + ': ' + c.n + ' seed' + (c.n === 1 ? '' : 's') + ' to start.'; },
      function (c) { return c.Who + ' reach' + (c.me ? '' : 'es') + ' into pit ' + c.pitNo + ' and sow' + (c.me ? '' : 's') + ' ' + c.sown + ' in all.'; },
      function (c) { return 'Pit ' + c.pitNo + ' it is. ' + c.sown + ' seed' + (c.sown === 1 ? '' : 's') + ' sown by ' + c.who + '.'; },
      function (c) { return c.me ? 'Your hand goes to pit ' + c.pitNo + '. ' + c.sown + ' sown.' : 'The computer thinks, then takes pit ' + c.pitNo + '. ' + c.sown + ' sown.'; }
    ],
    relay: [
      function (c) { return c.relays + ' relay' + (c.relays === 1 ? '' : 's') + '! The sowing carries on.'; },
      function (c) { return 'Relay x' + c.relays + ': the last seed finds company and goes on.'; },
      function (c) { return c.relays + ' relay' + (c.relays === 1 ? '' : 's') + ' in that move. Keep watching the hand!'; }
    ],
    capture: [
      function (c) { return c.Who + ' capture' + (c.me ? '' : 's') + ' ' + c.cap + ' seed' + (c.cap === 1 ? '' : 's') + '. Store: ' + c.store + '.'; },
      function (c) { return c.cap + ' seed' + (c.cap === 1 ? '' : 's') + ' swept into ' + (c.me ? 'your' : 'the computer\'s') + ' store. Now ' + c.store + '.'; },
      function (c) { return 'Capture! +' + c.cap + ' for ' + c.who + ', store at ' + c.store + '.'; }
    ],
    gameover: [
      function (c) { return 'Game over: You ' + c.s0 + ', Computer ' + c.s1 + '. ' + c.result; },
      function (c) { return 'Final score ' + c.s0 + ' to ' + c.s1 + '. ' + c.result; },
      function (c) { return c.result + ' (You ' + c.s0 + ', Computer ' + c.s1 + ')'; }
    ]
  };
  // info: {player, pit, n, sown, relays, captured, store, s0, s1, winner}
  function commentary(kind, info, rnd) {
    const set = LINES[kind];
    const me = info.player === 0;
    const c = {
      me: me, Who: me ? 'You' : 'The computer', who: me ? 'you' : 'the computer',
      pitNo: (info.pit % 6) + 1, n: info.n, sown: info.sown, relays: info.relays, cap: info.captured, store: info.store,
      s0: info.s0, s1: info.s1,
      result: info.winner === 0 ? 'You win!' : info.winner === 1 ? 'The computer wins this one.' : 'A draw!'
    };
    const text = set[Math.floor(rnd() * set.length)](c);
    return text.length > 80 ? text.slice(0, 79) + '.' : text;
  }

  const api = {
    mulberry32: mulberry32, hashInts: hashInts, newState: newState, cloneState: cloneState, legalMoves: legalMoves,
    applyMove: applyMove, chooseMove: chooseMove, searchBest: searchBest, difficulties: difficulties, commentary: commentary,
    LINE_COUNTS: { move: LINES.move.length, relay: LINES.relay.length, capture: LINES.capture.length, gameover: LINES.gameover.length }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GebetaEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
