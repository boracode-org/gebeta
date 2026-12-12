// Commentary lines. Each kind has three or more lines; the pick uses the game's seeded rng, so a replay matches.
(function (root) {
  'use strict';

  function num(p) { return (p % 6) + 1; }

  var LINES = {
    move: {
      you: [
        function (i) { return 'You lift pit ' + num(i.pit) + ' and the seeds run anticlockwise.'; },
        function (i) { return 'Pit ' + num(i.pit) + ' opens. Let us see where those seeds land.'; },
        function (i) { return 'A steady sowing from pit ' + num(i.pit) + '. Nicely judged.'; }
      ],
      computer: [
        function (i) { return i.name + ' sows from pit ' + num(i.pit) + ', unhurried as ever.'; },
        function (i) { return i.name + ' takes pit ' + num(i.pit) + '. Bold, but bold is fun.'; },
        function (i) { return 'Pit ' + num(i.pit) + ' on the far row. ' + i.name + ' has a plan.'; }
      ]
    },
    relay: [
      function (i) { return 'Relay! The hand lifts the next pit and sows on.'; },
      function (i) { return 'A busy pit, so the seeds keep moving. ' + i.relays + ' relay(s) this turn.'; },
      function (i) { return 'The sowing chains on. ' + i.relays + ' relay(s) and counting.'; }
    ],
    capture: [
      function (i) { return 'Captured ' + i.captured + ' seed(s) into ' + (i.who === 'you' ? 'your' : 'the') + ' basket!'; },
      function (i) { return i.captured + ' seeds gathered. The basket fills nicely.'; },
      function (i) { return 'A fine take: ' + i.captured + ' seed(s) into the store.'; }
    ],
    gameover: {
      you: [
        function (i) { return 'Game over. You win ' + i.mine + ' to ' + i.theirs + '. Well sown!'; },
        function (i) { return 'The board is cleared. You finish on ' + i.mine + ', ahead of ' + i.theirs + '.'; },
        function (i) { return 'Your basket holds ' + i.mine + '. Splendid play, ' + i.name + ' salutes you.'; }
      ],
      computer: [
        function (i) { return 'Game over. ' + i.name + ' wins ' + i.theirs + ' to ' + i.mine + '. Rematch?'; },
        function (i) { return i.name + ' takes it ' + i.theirs + ' to ' + i.mine + '. Good game, good sowing.'; },
        function (i) { return 'Final score ' + i.mine + ' to ' + i.theirs + '. ' + i.name + ' smiles today.'; }
      ],
      draw: [
        function (i) { return 'Game over. A draw at ' + i.mine + ' each. Even sowing!'; },
        function (i) { return 'Level at ' + i.mine + ' apiece. Nobody could split them.'; },
        function (i) { return 'Dead heat, ' + i.mine + ' to ' + i.mine + '. Both baskets are full.'; }
      ]
    }
  };

  // Returns a caption of 80 characters or fewer. `kind` is move, relay, capture or gameover.
  function line(kind, info, rand) {
    var set = LINES[kind];
    if (kind === 'move') set = set[info.who];
    if (kind === 'gameover') {
      set = info.winner === null ? set.draw : set[info.winner === 0 ? 'you' : 'computer'];
    }
    var pick = set[Math.floor(rand() * set.length)];
    var text = pick(info);
    return text.length > 80 ? text.slice(0, 79) + '.' : text;
  }

  function announce(kind, text) {
    window.dispatchEvent(new CustomEvent('gebeta:commentary', { detail: { kind: kind, text: text } }));
  }

  // Optional spoken commentary. It does nothing and logs nothing when no English voice is available.
  var speech = { on: false };
  function speak(text) {
    if (!speech.on || !('speechSynthesis' in window)) return;
    var voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    var voice = null;
    for (var i = 0; i < voices.length; i++) {
      if (/^en[-_]/i.test(voices[i].lang)) { voice = voices[i]; break; }
    }
    if (!voice) return;
    var u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  }

  root.GebetaCommentary = { line: line, announce: announce, speak: speak, speech: speech };
})(window);
