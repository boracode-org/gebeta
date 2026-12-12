// Caption lines for the commentator. Warm and sporting: it may tease the computer, never the player.

const s = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

const LINES = {
  move: {
    you: [
      (c) => `You lift ${s(c.n, 'seed', 'seeds')} and start sowing.`,
      (c) => `${cap(s(c.n, 'seed', 'seeds'))} in your hand. Off they go round the board.`,
      (c) => `You scoop up ${s(c.n, 'seed', 'seeds')}. Let's see where they land.`,
      (c) => `A handful of ${c.n} from you. Nicely judged.`,
    ],
    cpu: [
      (c) => `${c.who} picks up ${s(c.n, 'seed', 'seeds')}, trying to look confident.`,
      (c) => `${c.who} sows ${s(c.n, 'seed', 'seeds')}. Taking its time, as usual.`,
      (c) => `${c.who} lifts ${s(c.n, 'seed', 'seeds')} and gets going.`,
      (c) => `${c.who} reaches in for ${s(c.n, 'seed', 'seeds')}. Hmm, bold.`,
    ],
    demo: [
      (c) => `${c.who} lifts ${s(c.n, 'seed', 'seeds')} and sows.`,
      (c) => `${c.who} picks up ${s(c.n, 'seed', 'seeds')}.`,
      (c) => `${cap(s(c.n, 'seed', 'seeds'))} in hand for ${c.who}.`,
    ],
  },
  relay: {
    you: [
      (c) => `The sowing carries on: ${s(c.r, 'relay', 'relays')} this turn!`,
      (c) => `${cap(s(c.r, 'relay', 'relays'))}! Your seeds keep travelling.`,
      (c) => `Pick up and keep going: ${s(c.r, 'relay', 'relays')} in a row.`,
    ],
    cpu: [
      (c) => `${cap(s(c.r, 'relay', 'relays'))} for ${c.who}. It looks a little dizzy.`,
      (c) => `${c.who} keeps sowing: ${s(c.r, 'relay', 'relays')}. Show-off.`,
      (c) => `Round and round: ${s(c.r, 'relay', 'relays')} for ${c.who}.`,
    ],
    demo: [
      (c) => `${cap(s(c.r, 'relay', 'relays'))} for ${c.who}.`,
      (c) => `${c.who} keeps sowing: ${s(c.r, 'relay', 'relays')}.`,
      (c) => `The hand travels on: ${s(c.r, 'relay', 'relays')}.`,
    ],
  },
  capture: {
    you: [
      (c) => `You capture ${s(c.c, 'seed', 'seeds')}! Your store holds ${c.store}.`,
      (c) => `Lovely! ${cap(s(c.c, 'seed', 'seeds'))} to your store, now ${c.store}.`,
      (c) => `A clean capture of ${c.c}. That's ${c.store} in your store.`,
    ],
    cpu: [
      (c) => `${c.who} takes ${s(c.c, 'seed', 'seeds')}. Store: ${c.store}. Rather smug.`,
      (c) => `${c.who} captures ${c.c}, for ${c.store} in store. Beginner's luck?`,
      (c) => `${c.who} snaps up ${s(c.c, 'seed', 'seeds')}. ${c.store} in its store.`,
    ],
    demo: [
      (c) => `${c.who} captures ${s(c.c, 'seed', 'seeds')}. Store: ${c.store}.`,
      (c) => `${cap(s(c.c, 'seed', 'seeds'))} to ${c.who}'s store, now ${c.store}.`,
      (c) => `A capture of ${c.c} for ${c.who}. Store: ${c.store}.`,
    ],
  },
  gameover: {
    win: [
      (c) => `Game over: you win ${c.a} to ${c.b}. Beautifully played!`,
      (c) => `You win, ${c.a} to ${c.b}! ${c.who} will want a rematch.`,
      (c) => `Final score ${c.a} to ${c.b}. The board is yours today.`,
    ],
    loss: [
      (c) => `${c.who} wins ${c.b} to ${c.a}. A fine game all the same.`,
      (c) => `Game over: ${c.a} to ${c.b}. ${c.who} edges it. Rematch?`,
      (c) => `${c.who} takes it, ${c.b} to ${c.a}. You made it work hard.`,
    ],
    draw: [
      (c) => `A draw at ${c.a} each. Honours even.`,
      (c) => `Level at ${c.a} to ${c.b}. Nobody goes home unhappy.`,
      (c) => `${c.a} all! A perfectly shared afternoon.`,
    ],
    demo: [
      (c) => `Game over: ${c.who} wins ${c.a} to ${c.b}.`,
      (c) => `${c.who} takes the game, ${c.a} to ${c.b}.`,
      (c) => `Final score ${c.a} to ${c.b}, ${c.who} on top.`,
    ],
    demoDraw: [
      (c) => `A draw at ${c.a} each.`,
      (c) => `Level at ${c.a} to ${c.b}. Honours even.`,
      (c) => `${c.a} all. A shared game.`,
    ],
  },
};

// Pick a line from a pool with the seeded generator; never longer than 80 characters.
export function line(kind, pool, ctx, rand) {
  const list = LINES[kind][pool];
  const text = list[Math.floor(rand() * list.length)](ctx);
  return text.length <= 80 ? text : text.slice(0, 79) + '…';
}
