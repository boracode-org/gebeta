// Commentary lines. Each kind has three templates, picked with the game's seeded random stream,
// so a replay with the same seed says the same things.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// `who` is {name, you, mine}: `name` is "You" or the computer's level name.
function subject(who) {
  return who.you ? 'You' : who.name;
}

function verb(who, base) {
  return who.you ? base : `${base}s`;
}

const TEMPLATES = {
  move: [
    (w, c) => `${subject(w)} ${verb(w, 'lift')} ${plural(c.n, 'seed')} and start sowing.`,
    (w, c) => `A handful from ${w.you ? 'your' : `${w.name}'s`} side: ${plural(c.n, 'seed')} go round.`,
    (w) => (w.you ? 'Good hands. Watch where the seeds land.' : `${w.name} is confident. Let's see where these land.`),
  ],
  relay: [
    (w, c) => `Relay! ${plural(c.relays, 'pit')} passed on, and the hand keeps going.`,
    (w, c) => `The seeds pass the baton: ${plural(c.relays, 'relay')} on this move.`,
    (w) => (w.you ? 'A lovely run of relays. The next pit is waiting.' : `${w.name} keeps the relay going. Clever.`),
  ],
  capture: [
    (w, c) => `${plural(c.captured, 'seed')} into ${w.you ? 'your' : `${w.name}'s`} store. Nicely caught!`,
    (w, c) => `Snap! ${plural(c.captured, 'seed')} taken from the next pit.`,
    (w, c) => (w.you ? `${plural(c.captured, 'seed')} go to your store. The board gets lighter.` : `${w.name} snaps up ${plural(c.captured, 'seed')}. Cheeky, but well played.`),
  ],
  gameover: [
    (w, c) => (c.draw ? `A draw, ${c.hi} seeds each. Shall we sow again?` : `${c.winner} ${c.youWon ? 'win' : 'wins'} ${c.hi} to ${c.lo}. Good game!`),
    (w, c) => (c.draw ? `Level at ${c.hi}. Honours even on the board.` : `Final score ${c.hi} to ${c.lo}. Well sown, all round.`),
    (w, c) => (c.draw ? 'Even stores at the end. A fine match.' : `${c.winner} ${c.youWon ? 'take' : 'takes'} it, ${c.hi} to ${c.lo}. Rematch?`),
  ],
};

// Returns a line for `kind`. `who` names the mover. `ctx` holds the numbers the line states.
export function commentaryLine(kind, who, ctx, rnd) {
  const options = TEMPLATES[kind];
  const pick = options[Math.floor(rnd() * options.length)];
  return pick(who, ctx);
}
