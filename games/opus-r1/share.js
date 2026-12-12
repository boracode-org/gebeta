// Challenge codes, share text and the end-card image.

const CODE_RE = /^\s*GEBETA-(\d{1,10})-([a-z]+)\s*$/i;

export function makeCode(seed, levelId) {
  return `GEBETA-${seed >>> 0}-${levelId}`;
}

// Returns {seed, levelId} or null. `levels` is the list of known level ids.
export function parseCode(text, levels) {
  const m = CODE_RE.exec(String(text || ''));
  if (!m) return null;
  const seed = Number(m[1]);
  const levelId = m[2].toLowerCase();
  if (!(seed <= 0xffffffff) || !levels.includes(levelId)) return null;
  return { seed, levelId };
}

// One symbol per capture in the order they happened (yours, theirs), then the relay total.
export function emojiLine(info) {
  const marks = info.log.map((p) => (p === 0 ? '🟤' : '⚪'));
  let s = marks.length > 24 ? marks.slice(0, 24).join('') + '…' : marks.join('');
  const relays = info.relays[0] + info.relays[1];
  if (relays) s += (s ? ' ' : '') + `🔁${relays}`;
  return s || '🌱';
}

export function resultLine(info) {
  const { a, b } = info;
  if (!info.vsComputer) {
    if (info.winner === null) return `A draw, ${a}–${b}.`;
    return `${info.winner === 0 ? 'Near side' : 'Far side'} won, ${Math.max(a, b)}–${Math.min(a, b)}.`;
  }
  if (info.winner === 0) return `I beat the ${info.levelName}, ${a}–${b}.`;
  if (info.winner === 1) return `The ${info.levelName} beat me, ${b}–${a}.`;
  return `A draw with the ${info.levelName}, ${a}–${b}.`;
}

export function shareText(info) {
  return `Gebeta ገበጣ: ${resultLine(info)}\n${emojiLine(info)}\nSame game, same opponent: ${info.code}`;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

// Draws the end card on a canvas and resolves to a PNG blob.
export async function cardImage(info, tibebURL) {
  try { await document.fonts.load('600 96px "Noto Sans Ethiopic"', 'ገበጣ'); } catch (e) { /* fall back to any font */ }
  const W = 1080, H = 1080;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');

  // carved-wood ground with a little grain
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#5a3720'); bg.addColorStop(1, '#2c190d');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  let r = info.seedForArt >>> 0 || 7;
  const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  g.lineWidth = 2;
  for (let i = 0; i < 70; i++) {
    const y = rnd() * H, amp = 6 + rnd() * 14, ph = rnd() * 6;
    g.strokeStyle = `rgba(${rnd() < 0.5 ? '20,10,4' : '140,95,55'},${0.08 + rnd() * 0.1})`;
    g.beginPath();
    for (let x = 0; x <= W; x += 24) g.lineTo(x, y + Math.sin(x / 140 + ph) * amp);
    g.stroke();
  }

  // tibeb band
  const band = await loadImage(tibebURL);
  if (band) {
    g.imageSmoothingEnabled = false;
    const bh = 36, bw = band.width * (bh / band.height);
    for (const y of [300, H - 150]) for (let x = 0; x < W; x += bw) g.drawImage(band, x, y, bw, bh);
  }

  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = '#f5ead8';
  g.font = '400 120px Georgia, "Times New Roman", serif';
  g.fillText('Gebeta', W / 2, 170);
  g.fillStyle = '#e0ad55';
  g.font = '600 96px "Noto Sans Ethiopic", sans-serif';
  g.fillText('ገበጣ', W / 2, 270);

  g.fillStyle = '#f5ead8';
  g.font = '400 76px Georgia, serif';
  g.fillText(info.title, W / 2, 450, W - 80);
  g.font = '400 58px Georgia, serif';
  g.fillText(info.scoreLine, W / 2, 540);
  g.fillStyle = '#dcc9ad';
  g.font = '500 38px system-ui, sans-serif';
  const [n0, n1] = info.names;
  g.fillText(info.opponentLine, W / 2, 610, W - 80);
  g.fillText(`Captures: ${n0} ${info.caps[0]} · ${n1} ${info.caps[1]}`, W / 2, 664, W - 80);
  g.fillText(`Relays: ${n0} ${info.relays[0]} · ${n1} ${info.relays[1]}`, W / 2, 712, W - 80);

  // one pebble per capture, yours dark, theirs pale
  const n = Math.min(info.log.length, 20);
  const step = 46, x0 = W / 2 - ((n - 1) * step) / 2;
  for (let i = 0; i < n; i++) {
    g.fillStyle = info.log[i] === 0 ? '#8c6a4c' : '#d6c7ad';
    g.beginPath(); g.ellipse(x0 + i * step, 790, 17, 14, 0.3 * (i % 3 - 1), 0, Math.PI * 2); g.fill();
  }

  g.fillStyle = '#f5ead8';
  g.font = '600 44px ui-monospace, Menlo, Consolas, monospace';
  g.fillText(info.code, W / 2, 870);
  g.fillStyle = '#dcc9ad';
  g.font = '400 30px system-ui, sans-serif';
  g.fillText('Enter this code to play the same game', W / 2, 1000);

  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/png'));
}
