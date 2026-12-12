// Tutorial lessons: staged positions the player solves with one tap each.
// Every position holds 36 seeds (board plus stores). `marks` are short notes drawn on the board
// after the move; `pit` anchors to a pit, `store` to a store (0 yours, 1 the computer's).

export const LESSONS = [
  {
    title: 'A first move',
    board: [0, 2, 0, 1, 0, 3, 3, 3, 3, 3, 3, 3], stores: [6, 6], target: 1,
    ask: 'Your row is the near one. Tap the glowing pit with 2 seeds to sow them.',
    hint: 'Tap the glowing pit: the one with 2 seeds.',
    explain: 'You lifted 2 seeds and sowed one into each next pit, anticlockwise. The last seed fell on a seed that was already there, and the pit after it was empty, so your turn ended.',
    marks: [{ pit: 1, text: 'Lifted 2' }, { pit: 3, text: 'Last seed' }, { pit: 4, text: 'Empty: stop' }],
  },
  {
    title: 'A relay',
    board: [2, 0, 1, 2, 0, 1, 0, 3, 3, 3, 3, 3], stores: [8, 7], target: 0,
    ask: 'When your last seed lands on other seeds, you may keep going. Tap the glowing pit.',
    hint: 'Tap the glowing pit at the start of your row.',
    explain: 'Your last seed landed on a seed, and the next pit was full, so you lifted its 2 seeds and sowed on: a relay. The relay ended on a seed with an empty pit after it, so the turn stopped.',
    marks: [{ pit: 2, text: 'Landed on a seed' }, { pit: 3, text: 'Relay: lifted 2' }, { pit: 5, text: 'Last seed' }, { pit: 6, text: 'Empty: stop' }],
  },
  {
    title: 'A capture',
    board: [0, 1, 3, 0, 0, 0, 4, 2, 3, 3, 3, 3], stores: [7, 7], target: 2,
    ask: 'Land your last seed in an empty pit to capture. Tap the pit with 3 seeds.',
    hint: 'Count three pits along: tap the pit with 3 seeds.',
    explain: 'Your last seed fell into an empty pit. That captures every seed in the pit after it: 4 seeds went into your store, and the turn ended.',
    marks: [{ pit: 5, text: 'Was empty' }, { pit: 6, text: 'Captured 4' }, { store: 0, text: '+4 for you' }],
  },
  {
    title: 'Finishing a game',
    board: [0, 0, 0, 0, 1, 0, 3, 0, 0, 0, 0, 0], stores: [17, 15], target: 4,
    ask: 'The far row has one pit left. Capture it to end the game. Tap your last seed.',
    hint: 'You have one seed left: tap the glowing pit.',
    explain: 'You captured the last seeds on the far side, so their row is empty and the game is over. You sweep every seed left on the board into your store. 21 to 15: the bigger store wins.',
    marks: [{ pit: 6, text: 'Captured 3' }, { pit: 5, text: 'Swept to you' }, { store: 0, text: 'You 21' }, { store: 1, text: 'Them 15' }],
  },
];
