/*
 * The four tutorial lessons (R-TUT-1). Pure data — no DOM, no three.js — so
 * the node tests can import it and check the positions against the rules.
 *
 * Each lesson is a staged position the player solves with their own tap.
 * `board` / `stores` always add up to 36 seeds, and `targets` is the set of
 * pits that solve the lesson; anything else gets a hint and changes nothing.
 *
 * Pit numbers in the text are 1-based ("pit 5" = board index 4), matching the
 * on-screen commentary. The board rotates in portrait, so nothing here says
 * "left" or "right" — the glowing pit is the pointer.
 */

const START = [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3];

/* the staged positions, verified against applyMove() in engine.js */
const P = {
  // relay: pit 2 (3 seeds) sows 3,4,5 — pit 5 was busy, so its 4 seeds relay on
  relay: { board: [1, 3, 0, 0, 1, 4, 5, 1, 2, 2, 0, 0], stores: [10, 7], targets: [1] },
  // capture: pit 1 (5 seeds) sows 2..6 — pit 6 was empty, so pit 7's 6 seeds go
  capture: { board: [5, 1, 4, 3, 1, 0, 6, 0, 0, 2, 0, 1], stores: [8, 5], targets: [0] },
  // finish: pit 5 (1 seed) lands in empty pit 6, captures pit 7's seed, and the
  // far row is empty — the game ends and the last four seeds are swept over
  finish: { board: [1, 0, 2, 0, 1, 0, 1, 0, 0, 0, 0, 0], stores: [24, 7], targets: [4] },
};

const pit = (i) => `pit ${i + 1}`;

/*
 * "What just happened, and why", built from the real event so the text can
 * never drift from the rules. Returns { head, body }.
 *   ev — the applyMove() event for the tap the player just made
 *   st — the live state right after that move
 */
function explainMove(ev, st, note) {
  const parts = [];
  if (ev.relays.length > 0) {
    const r = ev.relays[0];
    parts.push(
      `Your last seed landed in ${pit(r.pit - 1)}, which already held seeds, so its ${r.seeds} joined the turn and the sowing carried on from there.` +
      (ev.relays.length > 1 ? ` It relayed again — ${ev.relays.length} relays in all.` : '')
    );
  } else if (ev.captured && ev.captured.seeds > 0) {
    parts.push(
      `Your last seed landed in ${pit(ev.captured.pit - 1)}, which had been empty, so you take every seed in the next pit — ${ev.captured.seeds} of them — into your store.`
    );
  } else {
    parts.push('The last seed landed beside an empty pit, so the turn ends there.');
  }
  if (ev.gameOver && st) {
    const swept = ev.sweep ? ev.sweep.reduce((a, s) => a + s.seeds, 0) : 0;
    const res = st.winner === 0 ? 'You win.' : st.winner === 1 ? 'The computer wins.' : 'A draw.';
    parts.push(
      `A whole row is empty, so the game ends at once` +
      (swept > 0 ? ` and the ${swept} seeds still on the board are swept into one store` : '') +
      `. Final score: you ${st.stores[0]}, ${st.stores[1]} — ${res}`
    );
  }
  if (note) parts.push(note);
  return { head: ev.gameOver ? 'Game over' : 'Your move', body: parts.join(' ') };
}

export const LESSONS = [
  {
    id: 'first-move',
    title: 'Your first move',
    board: START,
    stores: [0, 0],
    targets: [0, 1, 2, 3, 4, 5],
    prompt:
      'Welcome to Gebeta. The near row is yours and the far row belongs to the computer. ' +
      'Every pit starts with three seeds. Tap any pit that glows to lift its seeds and sow them ' +
      'one at a time into the pits that follow, anticlockwise.',
    explain: (ev, st) => explainMove(ev, st,
      'A turn is one pit: lift everything from it, then sow one seed per pit around the board.'),
  },
  {
    id: 'relay',
    title: 'The relay',
    board: P.relay.board,
    stores: P.relay.stores,
    targets: P.relay.targets,
    prompt:
      'A relay keeps a turn going. If the last seed lands in a pit that was already occupied, ' +
      'the next pit hands over all of its seeds and the sowing starts again from there. ' +
      'Tap the glowing pit and watch the turn hop.',
    explain: (ev, st) => explainMove(ev, st,
      'One turn can sow several times. It finally stops when the last seed lands beside an empty pit.'),
  },
  {
    id: 'capture',
    title: 'The capture',
    board: P.capture.board,
    stores: P.capture.stores,
    targets: P.capture.targets,
    prompt:
      'The other half of the rule: if the last seed lands in a pit that was empty, you capture ' +
      'everything in the pit just beyond it and bank it in your store. ' +
      'Tap the glowing pit — the far row is holding a great many seeds.',
    explain: (ev, st) => explainMove(ev, st,
      'Captures are how a store grows while the board still has seeds on it.'),
  },
  {
    id: 'finish',
    title: 'Finishing the game',
    board: P.finish.board,
    stores: P.finish.stores,
    targets: P.finish.targets,
    prompt:
      'Last one. When a turn empties a whole row, the game is over at once and the other player ' +
      'sweeps every seed still on the board into their store. The bigger store wins. ' +
      'Tap the glowing pit and finish the game.',
    explain: (ev, st) => explainMove(ev, st,
      'That is the whole game. Play a real one and see how far the relay carries.'),
  },
];

export const LESSON_COUNT = LESSONS.length;