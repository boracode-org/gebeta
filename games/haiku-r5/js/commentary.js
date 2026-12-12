// The commentator. Short, warm lines; three or more per kind, chosen with the game's seed.
// Teases the computer, never the player.

const LINES = {
  move: [
    (p) => `${p.name} lifts ${p.seeds} seeds and begins to sow. Watch closely.`,
    (p) => `${p.seeds} seeds in hand, and the sowing goes round the board.`,
    (p) => `${p.name} sows ${p.seeds} seeds. Let's see where they land.`,
    (p) => `A careful sowing from ${p.name}: ${p.seeds} seeds in hand.`,
  ],
  relay: [
    (p) => `Relay! The seeds keep moving, ${p.relays} time${p.relays === 1 ? '' : 's'} this turn.`,
    (p) => `The hand picks up the next pit and carries on. ${p.relays} relay${p.relays === 1 ? '' : 's'}.`,
    (p) => `Round the board again: ${p.relays} relay${p.relays === 1 ? '' : 's'} in that move.`,
  ],
  capture: [
    (p) => `${p.seeds} seeds taken into ${p.name}'s store!`,
    (p) => `A capture of ${p.seeds}. The baskets fill up.`,
    (p) => `${p.seeds} seeds swept in. That one will be remembered.`,
  ],
  gameover: [
    (p) => `Game over. ${p.scoreText}. ${p.verdict}`,
    (p) => `The rows are empty. ${p.scoreText}. ${p.verdict}`,
    (p) => `That's the last sowing. ${p.scoreText}. ${p.verdict}`,
  ],
};

// Verdicts, phrased for the player's result. Never mocking.
export function verdictFor(winner, humanSide) {
  if (winner === null) return 'A draw, and a fine game.';
  if (winner === humanSide) return 'Well played, you!';
  return 'The Elder wins this one. Play again?';
}

// Returns {kind, text} for a line. `rng` is the game's seeded generator (see rules.js makeRng).
export function line(kind, facts, rng, nextRandom) {
  const options = LINES[kind];
  const i = Math.floor(nextRandom(rng) * options.length);
  let text = options[i](facts);
  if (text.length > 80) text = text.slice(0, 79) + '…';
  return { kind, text };
}
