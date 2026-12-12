// Commentary lines. Lines are chosen with the game's seeded rng, so a replay reads the same.
// The commentator teases the computer and never the player.

function pick(rng, lines) {
  return lines[Math.floor(rng() * lines.length)];
}

function plural(n) {
  return n === 1 ? '' : 's';
}

// facts: { human, side, pit, n, relays, captured, over, winner, stores, twoPlayer, names }
//   human      true when the mover is a person (you, or either side in two-player)
//   side       display name of the mover ("You", "Neighbour", "Player 2"...)
//   pit        pit number as the mover sees it, 1-6
//   twoPlayer  true when both sides are people; names[] holds both display names
export function commentate(facts, rng) {
  const out = [];
  const { human, side, pit, n, relays, captured, over, winner, stores } = facts;

  const moveLines = human
    ? [
        `${side} lift${side === 'You' ? '' : 's'} ${n} seed${plural(n)} from pit ${pit}. Let them run.`,
        `${side} open${side === 'You' ? '' : 's'} pit ${pit} with ${n} seed${plural(n)}. Watch the row.`,
        `${side} take${side === 'You' ? '' : 's'} ${n} seed${plural(n)} from pit ${pit}. Well sown.`,
      ]
    : [
        `${side} lifts ${n} seed${plural(n)} from pit ${pit}. Bold, that.`,
        `${side} opens pit ${pit} with ${n} seed${plural(n)}. Hmm, interesting.`,
        `${side} takes ${n} seed${plural(n)} from pit ${pit}. Let's see where they land.`,
      ];
  out.push({ kind: 'move', text: pick(rng, moveLines) });

  if (relays > 0) {
    const relayLines = [
      `Relay! The hand picks up again. ${relays} relay${plural(relays)} this turn.`,
      `The next pit is full, so sowing carries on. ${relays} relay${plural(relays)} so far.`,
      `Seeds keep moving: ${relays} relay${plural(relays)} in this one turn.`,
    ];
    out.push({ kind: 'relay', text: pick(rng, relayLines) });
  }

  if (captured > 0) {
    const captureLines = human
      ? [
          `You capture ${captured} seed${plural(captured)} into the store. Lovely.`,
          `${captured} seed${plural(captured)} gathered in. The store fills nicely.`,
          `A capture of ${captured}! Your store grows.`,
        ]
      : [
          `${side} captures ${captured} seed${plural(captured)}. Keep those close, friend.`,
          `${captured} seed${plural(captured)} into ${side}'s store. Not bad at all.`,
          `${side} grabs ${captured}! The far row is getting busy.`,
        ];
    out.push({ kind: 'capture', text: pick(rng, captureLines) });
  }

  if (over) {
    const you = stores[0];
    const them = stores[1];
    let text;
    if (facts.twoPlayer) {
      text = winner === null
        ? `Game over: ${you} each. A draw, and a fine one.`
        : `Game over: ${facts.names[winner]} wins, ${stores[winner]} to ${stores[1 - winner]}. Good game.`;
    } else if (winner === null) {
      text = pick(rng, [
        `Game over: ${you} each. A draw, and a fine one.`,
        `Game over: ${you} all. Nobody loses a game like that.`,
        `Game over: a level ${you}-${them}. Good sowing on both sides.`,
      ]);
    } else if (winner === 0) {
      text = pick(rng, [
        `Game over: you win ${you} to ${them}. Well played.`,
        `Game over: ${you} to ${them}. The day belongs to you.`,
        `Game over: you take it, ${you} to ${them}. A fine sowing.`,
      ]);
    } else {
      text = pick(rng, [
        `Game over: the computer wins ${them} to ${you}. Good game.`,
        `Game over: ${them} to ${you}. The far row had the luck today.`,
        `Game over: ${them} to ${you}. Ha, the pebbles favoured the far row.`,
      ]);
    }
    out.push({ kind: 'gameover', text });
  }
  return out;
}

// Optional spoken commentary. Off by default. With no English voice it does nothing at all.
const VOICE_KEY = 'gebeta.voice';
let voiceOn = false;
try {
  voiceOn = localStorage.getItem(VOICE_KEY) === '1';
} catch (e) {
  voiceOn = false;
}

export function isVoiceOn() {
  return voiceOn;
}

export function setVoiceOn(on) {
  voiceOn = on;
  try {
    localStorage.setItem(VOICE_KEY, on ? '1' : '0');
  } catch (e) {
    // Storage can be unavailable; the toggle still works for this page.
  }
}

export function speak(text) {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  const voice = window.speechSynthesis.getVoices().find((v) => /^en/i.test(v.lang));
  if (!voice) return;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 1.05;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}
