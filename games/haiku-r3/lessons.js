// The tutorial's four lessons. Each is a staged position that the player solves with their own taps.
// `solves(log)` says whether a move, given the log the rules engine writes for it, is the answer.
// `hint` is shown for a legal move that does not solve the lesson. `explain(log)` is shown once the
// move's animation has finished, and says what happened and why.

const captures = (log) => log.filter((e) => e.t === 'capture' && !e.sweep);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const LESSONS = [
  {
    title: 'A first move',
    goal: 'Lift the seeds from one of your pits. They run anticlockwise, one pit at a time.',
    hint: 'Lift a pit on your near row, 0 to 5, that holds seeds.',
    board: [2, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0],
    stores: [14, 15],
    solves: () => true,
    explain: () =>
      'Seeds always run anticlockwise. Pit 0 gave one seed to pit 1 and its last seed to pit 2. Pit 2 was empty, so the turn ended.',
  },
  {
    title: 'A relay',
    goal: 'Find a move whose last seed lands in a pit that already has seeds. Then the hand picks up the next pit.',
    hint: 'No relay there. A relay starts when the last seed lands in a pit that already had seeds, and the pit after it has seeds too.',
    board: [2, 0, 1, 1, 2, 0, 3, 0, 0, 4, 0, 0],
    stores: [9, 14],
    solves: (log) => log.some((e) => e.t === 'lift' && e.relay),
    explain: (log) => {
      const r = log.find((e) => e.t === 'lift' && e.relay);
      const landed = (r.pit + 11) % 12;
      return `The last seed landed in pit ${landed}, which already had seeds. So the hand lifted the ${plural(r.n, 'seed')} from pit ${r.pit} and sowed on. That is a relay.`;
    },
  },
  {
    title: 'A capture',
    goal: 'Find a move whose last seed lands in an empty pit, with seeds in the pit after it. Those seeds are yours.',
    hint: 'That move takes nothing. The last seed must land in an empty pit, and the pit after that needs seeds.',
    board: [1, 0, 2, 0, 0, 0, 0, 4, 0, 0, 3, 0],
    stores: [12, 14],
    solves: (log) => captures(log).length > 0,
    explain: (log) => {
      const c = captures(log)[0];
      const landed = (c.pit + 11) % 12;
      return `The last seed landed in empty pit ${landed}, so the ${plural(c.n, 'seed')} in pit ${c.pit} came to your store. That is a capture.`;
    },
  },
  {
    title: 'Finishing a game',
    goal: "Empty the computer's row. When one row is empty the game ends, and the other side takes what is left on the board.",
    hint: "That move leaves seeds on the computer's row, so the game goes on. Find the move that clears it.",
    board: [1, 0, 0, 0, 1, 0, 2, 0, 0, 0, 0, 0],
    stores: [28, 4],
    solves: (log) => log.some((e) => e.t === 'capture' && e.sweep && e.store === 0),
    explain: (log) => {
      const left = log.filter((e) => e.sweep).reduce((sum, e) => sum + e.n, 0);
      return `The computer's row is empty, so the game is over. The ${plural(left, 'seed')} still on your side went into your store.`;
    },
  },
];
