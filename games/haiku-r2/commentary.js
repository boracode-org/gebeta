// Commentary lines. Each kind has at least three lines; the choice uses the seeded rng from reset().
// The commentator teases the computer, never the player.

const LINES = {
  move: [
    (w) => `${w.lift} ${w.n} seeds and sows them round the furrow.`,
    (w) => `${w.lift} ${w.n} seeds from the row. Let's see where they land.`,
    (w) => `${w.n} seeds go round. ${w.who} ${w.lift2} the hand carefully.`,
  ],
  relay: [
    (r) => `Relay x${r}: the hand takes up the next pit and keeps going.`,
    (r) => `Relay x${r}! The seeds are lifted again and the sowing runs on.`,
    (r) => `Relay x${r}: the furrow is not finished yet.`,
  ],
  capture: [
    (w) => `${w.who} capture${w.s} ${w.c} seeds into the store!`,
    (w) => `A capture of ${w.c} for ${w.who.toLowerCase()}. Gathered neatly.`,
    (w) => `${w.c} seeds pocketed by ${w.who.toLowerCase()}. Well taken.`,
  ],
  gameover: [
    (g) => `Full time: ${g.a} to ${g.b}. ${g.result}`,
    (g) => `The last seed is sown. The score is ${g.a} to ${g.b}.`,
    (g) => `That is the game, ${g.a} to ${g.b}. ${g.result}`,
  ],
};

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// who: {who, lift, lift2, s} describes the mover; kind-specific fields come in `d`.
export function commentaryLine(rng, kind, d) {
  let text;
  if (kind === 'move') text = pick(rng, LINES.move)(d);
  else if (kind === 'relay') text = pick(rng, LINES.relay)(d);
  else if (kind === 'capture') text = pick(rng, LINES.capture)(d);
  else text = pick(rng, LINES.gameover)(d);
  return text.length > 80 ? text.slice(0, 80) : text;
}

// Word forms for a mover: human, computer, or one of the two sides in attract mode.
export function mover(player, attract) {
  if (attract) {
    const who = player === 0 ? 'The left hand' : 'The right hand';
    return { who, lift: `${who} lifts`, lift2: 'moves', s: 's' };
  }
  if (player === 0) return { who: 'You', lift: 'You lift', lift2: 'move', s: '' };
  return { who: 'The computer', lift: 'The computer lifts', lift2: 'moves', s: 's' };
}

export function publishCommentary(kind, text) {
  window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind, text } }));
}
