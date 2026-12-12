// Challenge codes, share text and the end-card image. Plain script: browser global GebetaShare, or require() in Node.
(function (root) {
  'use strict';

  var CODE_RE = /GEBETA-(\d+)-([a-z]+)/i;

  // GEBETA-<seed>-<levelId>, the code that starts the same game again.
  function challengeCode(seed, levelId) {
    return 'GEBETA-' + seed + '-' + levelId;
  }

  // Finds a challenge code in typed text or in a full URL. Returns {seed, levelId} or null.
  function parseChallenge(text, levels) {
    var m = CODE_RE.exec(String(text || ''));
    if (!m) return null;
    var levelId = m[2].toLowerCase();
    var known = levels.some(function (lv) { return lv.id === levelId; });
    if (!known) return null;
    return { seed: parseInt(m[1], 10), levelId: levelId };
  }

  // info: {mine, theirs, opponent, symbols, code}. Spoiler-free: the result, the score and one symbol per event.
  function shareText(info) {
    var result = info.mine > info.theirs ? 'Won' : info.mine < info.theirs ? 'Lost' : 'Drew';
    var line = result + ' ' + info.mine + '–' + info.theirs + ' against ' + info.opponent + '.';
    return [
      'Gebeta: ' + line,
      info.symbols || '·',
      'Challenge me: ' + info.code
    ].join('\n');
  }

  // Draws the end card on a canvas: title, the tibeb band, the result and the challenge code.
  // `info` is the same as shareText's plus {title, stats}, where stats is a short line such as "Captures 2 · Relays 3".
  function drawCard(canvas, info) {
    var W = 720, H = 900;
    canvas.width = W;
    canvas.height = H;
    var g = canvas.getContext('2d');
    var paper = '#f3eadb', ink = '#2a1a0e', indigo = '#27365c', ochre = '#b7791f', rust = '#9a4a2b';

    g.fillStyle = paper;
    g.fillRect(0, 0, W, H);

    // Tibeb: small repeated diamonds and crosses in a single band, top and bottom.
    function band(y) {
      g.fillStyle = paper;
      g.fillRect(0, y, W, 44);
      for (var x = 0, i = 0; x < W; x += 22, i++) {
        var cx = x + 11, cy = y + 22;
        g.fillStyle = i % 2 ? indigo : ochre;
        g.beginPath();
        g.moveTo(cx, cy - 11);
        g.lineTo(cx + 9, cy);
        g.lineTo(cx, cy + 11);
        g.lineTo(cx - 9, cy);
        g.closePath();
        g.fill();
        if (i % 3 === 1) {
          g.fillStyle = rust;
          g.fillRect(cx - 2, cy - 2, 4, 4);
        }
      }
    }
    band(0);
    band(H - 44);

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = ink;
    g.font = '700 72px Georgia, "Times New Roman", serif';
    g.fillText('Gebeta', W / 2, 180);
    g.fillStyle = rust;
    g.font = '64px "Noto Sans Ethiopic Gebeta", Georgia, serif';
    g.fillText('ገበጣ', W / 2, 262);

    g.fillStyle = ink;
    g.font = '700 46px Georgia, "Times New Roman", serif';
    g.fillText(info.title, W / 2, 404);
    g.font = '400 30px Georgia, "Times New Roman", serif';
    g.fillText(info.mine + ' – ' + info.theirs, W / 2, 462);
    g.font = 'italic 26px Georgia, "Times New Roman", serif';
    g.fillText('against ' + info.opponent, W / 2, 510);
    g.font = '24px Georgia, "Times New Roman", serif';
    g.fillText(info.stats, W / 2, 580);

    g.fillStyle = indigo;
    g.font = '700 30px Georgia, "Times New Roman", serif';
    g.fillText('Challenge: ' + info.code, W / 2, 740);
    g.font = '20px Georgia, "Times New Roman", serif';
    g.fillStyle = ink;
    g.fillText('Load the code in the game to play the same board.', W / 2, 788);
  }

  var api = {
    challengeCode: challengeCode,
    parseChallenge: parseChallenge,
    shareText: shareText,
    drawCard: drawCard
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GebetaShare = api;
})(typeof window !== 'undefined' ? window : globalThis);
