// The tutorial: four staged positions, each solved with the player's own taps.
// `answers` are the pits that solve a lesson; any other tap gets `hint` and changes nothing.
// Every position holds 36 seeds (board plus stores), as a real game does.

export const LESSONS = [
  {
    title: 'First move',
    board: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
    stores: [0, 0],
    instruction: 'Tap any pit in your row, the near one. Its seeds are carried round the board.',
    answers: [0, 1, 2, 3, 4, 5],
    hint: 'Tap a pit in your own row, the near one.',
    explain: (m) => `You lifted ${m.seeds} seeds and sowed them one at a time into the pits after yours, anticlockwise. Every move works this way.`,
  },
  {
    title: 'Relay',
    board: [1, 1, 2, 0, 1, 0, 2, 2, 2, 2, 2, 2],
    stores: [10, 9],
    instruction: 'Find the pit whose last seed lands in a pit that already holds seeds. The hand then picks that pit up and carries on.',
    answers: [0],
    hint: 'Not that one. Look for a last seed that lands in a pit already holding seeds.',
    explain: () => `Relay! The last seed fell into a pit that already held seeds, so the hand picked up the next pit and kept sowing. It stopped in a filled pit whose next pit was empty.`,
  },
  {
    title: 'Capture',
    board: [2, 0, 0, 4, 0, 0, 3, 3, 3, 3, 3, 3],
    stores: [6, 6],
    instruction: 'Find the pit whose last seed lands in an empty pit. The seeds in the pit after it are yours to take.',
    answers: [0],
    hint: 'Not that one. Look for a last seed that lands in an empty pit.',
    explain: (m) => `Capture! The last seed fell into an empty pit, so the ${m.captured} seeds in the pit after it went into your store. The turn ends there.`,
  },
  {
    title: 'Finishing a game',
    board: [2, 1, 0, 3, 1, 0, 2, 0, 0, 0, 0, 0],
    stores: [14, 13],
    instruction: 'The computer has seeds left in one pit. Capture them, and its row is empty: the game ends.',
    answers: [4],
    hint: 'Not that one. Find the move that takes the computer\'s last seeds.',
    explain: (m, stores) => `You captured ${m.captured} seeds, which left the computer's row empty. The game ends, and the seeds still on your side go to your store. Final score ${stores[0]} to ${stores[1]}.`,
  },
];
