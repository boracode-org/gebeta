/* Seeded commentator: builds the captions for a move. Lines are <= 80 chars. */
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

const MOVE_YOU = [
  (p, n) => `You sow ${plural(n, 'seed')} from your ${ORD[p % 6]} pit.`,
  (p, n) => `Your ${ORD[p % 6]} pit goes: ${plural(n, 'seed')} in hand.`,
  (p, n) => `Off we go: ${plural(n, 'seed')} from your ${ORD[p % 6]} pit.`,
  (p, n) => `You lift ${plural(n, 'seed')} and start sowing.`
];
const MOVE_CPU = [
  (p, n) => `The computer sows ${plural(n, 'seed')} from its ${ORD[p % 6]} pit.`,
  (p, n) => `Computer's turn: ${plural(n, 'seed')} from its ${ORD[p % 6]} pit.`,
  (p, n) => `The computer picks up ${plural(n, 'seed')} and sows.`,
  (p, n) => `Computer scoops ${plural(n, 'seed')} from pit ${ORD[p % 6]}.`
];
const RELAY = [
  r => `${plural(r, 'relay')}! The seeds keep rolling.`,
  r => `Relay x${r}: the hand picks up and goes on.`,
  r => `${plural(r, 'relay')} on this move. What a run!`,
  r => `Round and round: ${plural(r, 'relay')}.`
];
const CAPTURE_YOU = [
  n => `You capture ${plural(n, 'seed')}!`,
  n => `Captured! ${plural(n, 'seed')} go to your store.`,
  n => `Lovely: ${plural(n, 'seed')} taken. The computer frowns.`,
  n => `${plural(n, 'seed')} are yours. The computer wants a rematch already.`
];
const CAPTURE_CPU = [
  n => `The computer captures ${plural(n, 'seed')}.`,
  n => `Computer takes ${plural(n, 'seed')} into its store.`,
  n => `A good catch: ${plural(n, 'seed')} for the computer.`,
  n => `${plural(n, 'seed')} go to the computer. Win them back!`
];
const OVER = {
  win: [
    (a, b) => `Game over: you win ${a}-${b}!`,
    (a, b) => `You win, ${a} to ${b}! Well played.`,
    (a, b) => `Final score ${a}-${b}: the day is yours.`
  ],
  loss: [
    (a, b) => `Game over: the computer wins ${b}-${a}. Good game!`,
    (a, b) => `Final score ${a}-${b}. A close, honest game.`,
    (a, b) => `The computer wins ${b}-${a}. Shall we go again?`
  ],
  draw: [
    (a, b) => `Game over: a draw, ${a}-${b}.`,
    (a, b) => `Dead level at ${a}-${b}. Perfectly matched.`,
    (a, b) => `A draw, ${a} all. Nobody blinks.`
  ]
};

export function makeCommentator(rnd) {
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  // rec: result of applyToState; humanSide: which player is the human (0) -> 'you'
  return function lines(rec, vsComputer) {
    const you = rec.player === 0 && vsComputer;
    const n = rec.events[0].n;
    const out = [{ kind: 'move', text: (you ? pick(MOVE_YOU) : pick(MOVE_CPU))(rec.pit, n) }];
    if (!vsComputer) out[0].text = `Player ${rec.player + 1} sows ${plural(n, 'seed')} from pit ${(rec.pit % 6) + 1}.`;
    if (rec.relays > 0) out.push({ kind: 'relay', text: pick(RELAY)(rec.relays) });
    if (rec.captured > 0) {
      let t = (you ? pick(CAPTURE_YOU) : pick(CAPTURE_CPU))(rec.captured);
      if (!vsComputer) t = `Player ${rec.player + 1} captures ${plural(rec.captured, 'seed')}.`;
      out.push({ kind: 'capture', text: t });
    }
    if (rec.over) {
      const a = rec.post.stores[0], b = rec.post.stores[1];
      const set = rec.winner === null ? OVER.draw : (rec.winner === 0 ? OVER.win : OVER.loss);
      out.push({ kind: 'gameover', text: pick(set)(a, b) });
    }
    for (const o of out) if (o.text.length > 80) o.text = o.text.slice(0, 79) + '.';
    return out;
  };
}
