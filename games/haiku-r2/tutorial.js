// Tutorial lessons. Each is a staged position the player solves with their own tap on the glowing pit.
// The positions are fixed, so the explanation shown after the tap is always true for that position.
// Pit numbers are the rules' numbers: 0-5 is the player's near row, left to right.

export const LESSONS = [
  {
    title: 'A first move',
    board: [1, 2, 0, 0, 0, 0, 3, 3, 3, 3, 3, 3],
    stores: [8, 7],
    target: 0,
    intro: 'Each pit is a bowl of seeds. Tap the glowing pit: its seeds are lifted and sown one at a time, to the right.',
    done: 'The seed went into pit 1, which already held two, so it now holds three. Pit 2 is empty, so the turn ends there.',
  },
  {
    title: 'A relay',
    board: [1, 1, 1, 2, 0, 0, 3, 3, 3, 3, 3, 3],
    stores: [7, 6],
    target: 0,
    intro: 'Tap the glowing pit and watch what happens when the last seed lands in a pit that already has seeds.',
    done: 'The seed fell on pit 1, which already had one. So the seeds in the next pit, pit 2, were lifted and sowing went on. That is a relay. The last seed fell on pit 3, and pit 4 is empty, so the turn ends.',
  },
  {
    title: 'A capture',
    board: [2, 0, 0, 4, 0, 0, 2, 2, 2, 2, 2, 2],
    stores: [10, 8],
    target: 0,
    intro: 'Tap the glowing pit and watch where the last seed falls.',
    done: 'The last seed fell into empty pit 2. So you capture the 4 seeds in pit 3, the pit after it, into your store. Score: 14 to 8.',
  },
  {
    title: 'Finishing a game',
    board: [3, 2, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0],
    stores: [15, 14],
    target: 4,
    intro: 'Tap the glowing pit. This move takes the computer\'s last seed, so watch how the game ends.',
    done: 'The seed landed in empty pit 5 and captured the computer\'s last seed. The computer\'s row is now empty, so the game ends and you take the 6 seeds left in your row. Final score: 22 to 14.',
  },
];

// What to say when a tap is not the lesson's move. Taps never change the board.
export function hintFor(pit, board) {
  if (pit >= 6) return "That is the computer's row. Tap the glowing pit in your own row.";
  if (board[pit] === 0) return 'That pit is empty. Tap the glowing pit.';
  return 'Not this one. Tap the glowing pit: this lesson is about that move.';
}
