// Tutorial lessons: staged positions the player solves with their own taps. Plain script: browser global GebetaLessons.
// Each board holds 36 seeds in total. `targets` are the pits that solve the lesson; `hint` answers any other tap.
(function (root) {
  'use strict';

  var lessons = [
    {
      title: 'A first move',
      intro: 'Tap one of your pits on the near row. Its seeds go round anticlockwise, one into each pit after it.',
      board: [2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2],
      stores: [16, 15],
      targets: [0, 4],
      hint: 'Those seeds belong to the computer. Tap a pit on your own row that has seeds in it.',
      done: function (pit, n) {
        return 'You lifted ' + n + ' seed' + (n === 1 ? '' : 's') + ' and sowed one into each pit after it. ' +
          'The last seed fell in an empty pit, so the turn ended.';
      }
    },
    {
      title: 'A relay',
      intro: 'When the last seed lands in a pit that already had seeds, the hand lifts the next pit and keeps sowing. That is a relay.',
      board: [1, 0, 0, 0, 2, 0, 1, 2, 0, 1, 0, 0],
      stores: [14, 15],
      targets: [4],
      hint: 'That move ends on an empty pit. Find a move whose last seed lands on a pit that already has seeds.',
      done: function () {
        return 'Relay! The last seed hit a busy pit, so its seeds were lifted and sown on. ' +
          'The turn ends when the last seed lands on a busy pit with an empty pit after it.';
      }
    },
    {
      title: 'A capture',
      intro: 'If the last seed lands in an empty pit, the mover takes every seed in the pit after it into their basket.',
      board: [1, 0, 2, 1, 0, 0, 0, 3, 0, 0, 0, 0],
      stores: [15, 14],
      targets: [0],
      hint: 'That one ends on an empty pit with nothing beside it, so nothing is taken. Look for an empty pit with seeds right after it.',
      done: function () {
        return 'Capture! The seed dropped into an empty pit, and the pit after it held 2 seeds. ' +
          'Both go into your basket, and the turn ends.';
      }
    },
    {
      title: 'Finishing a game',
      intro: 'The game ends when one row is empty after a move. The player whose row still has seeds takes everything left on the board.',
      board: [3, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0],
      stores: [25, 6],
      targets: [4],
      hint: 'That move keeps seeds on the computer’s side, so the game goes on. Find the move that takes its last seed.',
      done: function () {
        return 'Game over. Your last seed took the computer’s final seed, so its row is empty. ' +
          'The seeds still on your side go into your basket.';
      }
    }
  ];

  if (typeof module !== 'undefined' && module.exports) module.exports = lessons;
  root.GebetaLessons = lessons;
})(typeof window !== 'undefined' ? window : globalThis);
