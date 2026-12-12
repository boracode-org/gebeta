// The commentator: warm, sporting, short lines. Teases the computer, never the player.
// Every line is chosen with a generator seeded from reset(), so a replay reads the same.

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// who: { name, you: bool, cpu: bool } ; verb(who, 'sow', 'sows')
const v = (who, base, third) => (who.you ? base : third);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// Pits are named 1-6 along each player's own row, as players count them.
export const pitName = pit => `pit ${(pit % 6) + 1}`;

const MOVE = [
  (w, m) => `${cap(w.name)} ${v(w, 'lift', 'lifts')} ${plural(m.taken, 'seed', 'seeds')} from ${pitName(m.pit)}.`,
  (w, m) => `${cap(w.name)} ${v(w, 'sow', 'sows')} from ${pitName(m.pit)}: ${plural(m.taken, 'seed', 'seeds')} on the move.`,
  (w, m) => `${cap(pitName(m.pit))} for ${w.you ? 'you' : w.name}, ${m.taken} in hand, ${m.sown} sown in all.`,
  (w, m) => w.cpu
    ? `${cap(w.name)} ${v(w, 'try', 'tries')} ${pitName(m.pit)}. ${plural(m.taken, 'seed', 'seeds')}, let us see.`
    : `${cap(w.name)} ${v(w, 'open', 'opens')} ${pitName(m.pit)} and ${v(w, 'sow', 'sows')} ${plural(m.taken, 'seed', 'seeds')}.`,
];

const RELAY = [
  (w, m) => `Relay! The sowing carries on: ${plural(m.relays, 'relay', 'relays')} this turn.`,
  (w, m) => `${plural(m.relays, 'relay', 'relays')}, and the seeds keep travelling round.`,
  (w, m) => `Hand to hand: ${plural(m.relays, 'relay', 'relays')} before the turn settles.`,
  (w, m) => w.cpu
    ? `${cap(w.name)} ${v(w, 'go', 'goes')} the long way round: ${plural(m.relays, 'relay', 'relays')}.`
    : `Lovely flow: ${plural(m.relays, 'relay', 'relays')} in a row.`,
];

const CAPTURE = [
  (w, m) => `${cap(w.name)} ${v(w, 'capture', 'captures')} ${plural(m.captured, 'seed', 'seeds')}!`,
  (w, m) => `${plural(m.captured, 'seed', 'seeds')} into ${w.you ? 'your' : `${w.name}'s`} basket.`,
  (w, m) => w.cpu
    ? `${cap(w.name)} ${v(w, 'pocket', 'pockets')} ${m.captured}. Enjoy it while it lasts!`
    : `A clean capture: ${plural(m.captured, 'seed', 'seeds')} for ${w.you ? 'you' : w.name}.`,
  (w, m) => w.you
    ? `Well spotted! You take ${plural(m.captured, 'seed', 'seeds')}.`
    : `Empty pit, then a grab: ${plural(m.captured, 'seed', 'seeds')} to ${w.name}.`,
];

// g: { a: store of player 0, b: store of player 1, winner, n0, n1 (names), mode }
const OVER = {
  you: [
    g => `You win, ${g.a} to ${g.b}! Beautifully played.`,
    g => `Game over: you ${g.a}, ${g.n1} ${g.b}. A fine win.`,
    g => `${g.a} to ${g.b}, and the game is yours. Well played!`,
  ],
  cpu: [
    g => `${cap(g.n1)} wins ${g.b} to ${g.a}. A good game all the same.`,
    g => `Game over: ${g.n1} ${g.b}, you ${g.a}. So close, try again?`,
    g => `${g.b} to ${g.a} for ${g.n1}. Don't let it go to their head!`,
  ],
  side: [
    g => `${cap(g.win)} wins, ${g.hi} to ${g.lo}. Well played, both.`,
    g => `Game over: ${g.n0} ${g.a}, ${g.n1} ${g.b}.`,
    g => `${g.hi} to ${g.lo}, the game goes to ${g.win}.`,
  ],
  draw: [
    g => `A draw, ${g.a} all. Honours even.`,
    g => `Level at ${g.a} each. Nobody goes home unhappy.`,
    g => `${g.a} to ${g.b}: a perfect draw. Another?`,
  ],
};

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];
const clip = s => (s.length <= 80 ? s : s.slice(0, 79) + '…');

// Build the lines for one move. `m` is the turn summary, `who` the mover, `names` both sides.
export function linesForMove(m, who, names, finalState, rng) {
  const out = [];
  out.push({ kind: 'move', text: clip(pick(MOVE, rng)(who, m)) });
  if (m.relays > 0) out.push({ kind: 'relay', text: clip(pick(RELAY, rng)(who, m)) });
  if (m.captured > 0) out.push({ kind: 'capture', text: clip(pick(CAPTURE, rng)(who, m)) });
  if (m.over) {
    const a = finalState.stores[0], b = finalState.stores[1];
    const g = { a, b, n0: names[0].name, n1: names[1].name, hi: Math.max(a, b), lo: Math.min(a, b) };
    let set;
    if (finalState.winner === null) set = OVER.draw;
    else if (names[0].you) set = finalState.winner === 0 ? OVER.you : OVER.cpu;
    else { set = OVER.side; g.win = names[finalState.winner].name; }
    out.push({ kind: 'gameover', text: clip(pick(set, rng)(g)) });
  }
  return out;
}
