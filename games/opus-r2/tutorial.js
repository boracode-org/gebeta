// The tutorial: four staged positions, each solved by the player's own tap.
// Every board plus its stores holds 36 seeds. The player is always player 0 (the near row).
import { pitName } from './commentary.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const lastSow = trace => {
  let p = -1;
  for (const e of trace) if (e.t === 'sow') p = e.pit;
  return p;
};
const rowName = pit => (pit < 6 ? `your ${pitName(pit)}` : `far ${pitName(pit)}`);

export const LESSONS = [
  {
    title: 'A first move',
    board: [1, 2, 3, 1, 2, 2, 0, 3, 2, 3, 2, 3],
    stores: [6, 6],
    target: 2,
    mark: 'Tap here',
    intro: 'Your pits are the near row, numbered 1 to 6 from the left. Tap pit 3 to lift its 3 seeds and sow them.',
    hint: 'Not that one. Tap the glowing pit 3: it holds 3 seeds.',
    explain: (m, trace) => {
      const last = lastSow(trace);
      return {
        pit: last,
        mark: 'Last seed',
        text: `You sowed ${plural(m.taken, 'seed', 'seeds')}, one into each following pit, anticlockwise. ` +
          `The last fell into ${rowName(last)}, which already had seeds, and the next pit was empty, so your turn ended.`,
      };
    },
  },
  {
    title: 'A relay',
    board: [0, 2, 1, 1, 2, 1, 1, 0, 3, 2, 2, 3],
    stores: [9, 9],
    target: 1,
    mark: 'Tap here',
    intro: 'When your last seed lands in a pit that already has seeds, the sowing can carry on. Tap pit 2 and watch.',
    hint: 'Not that one. Tap the glowing pit 2 to see a relay.',
    explain: (m, trace) => {
      const relay = trace.find(e => e.t === 'relay');
      const stop = trace.find(e => e.t === 'stop');
      return {
        pit: relay ? relay.pit : lastSow(trace),
        mark: 'Relay',
        text: `Your last seed landed on seeds, so you lifted the ${plural(relay ? relay.n : 0, 'seed', 'seeds')} ` +
          `of the next pit, ${relay ? rowName(relay.pit) : ''}, and kept sowing: a relay. ` +
          `It stopped because the pit after the last seed${stop ? `, ${rowName(stop.pit)},` : ''} was empty.`,
      };
    },
  },
  {
    title: 'A capture',
    board: [1, 2, 1, 2, 1, 0, 5, 2, 1, 3, 2, 1],
    stores: [7, 8],
    target: 3,
    mark: 'Tap here',
    intro: 'Your pit 6 is empty and the far pit beside it holds 5 seeds. Tap pit 4: its 2 seeds end in pit 6.',
    hint: 'Not that one. Tap the glowing pit 4: its last seed lands in the empty pit 6.',
    explain: m => ({
      pit: m.capPit,
      mark: `+${m.captured}`,
      text: `Your last seed fell into an empty pit, so you captured everything in the next pit: ` +
        `${plural(m.captured, 'seed', 'seeds')} from ${rowName(m.capPit)}, straight into your basket.`,
    }),
  },
  {
    title: 'Finishing a game',
    board: [2, 1, 0, 0, 1, 0, 4, 0, 0, 0, 0, 0],
    stores: [13, 15],
    target: 4,
    mark: 'Tap here',
    intro: 'The far side has seeds in one pit only. You trail 13 to 15. Tap pit 5 to capture them and end the game.',
    hint: 'Not that one. Tap the glowing pit 5: one seed into the empty pit 6 captures the far row.',
    explain: (m, trace, s) => ({
      pit: 12,
      mark: `${s.stores[0]}`,
      text: `You captured ${plural(m.captured, 'seed', 'seeds')} and the far row is empty, so the game is over. ` +
        `The ${plural(m.swept, 'seed', 'seeds')} left on your side go to your basket: ` +
        `${s.stores[0]} to ${s.stores[1]}, you win! The fuller basket always wins.`,
    }),
  },
];

export const DONE_TEXT = 'That is the whole game: sow, relay, capture, and fill your basket. ' +
  'Play the computer when you are ready.';
