// Challenge codes, share text and the end-card image. No game state here: the caller passes a card.
// A card is { result, a, b, opp, levelId, seed, captures: [n0, n1], relays: [n0, n1], code }.

const CODE = /^GEBETA-(\d{1,9})-([a-z]+)$/i;
const SYM_CAPTURE = '🟤';
const SYM_RELAY = '🔁';
const TIBEB = ['#b8863e', '#2d3d63', '#8e3b2a'];

export function challengeCode(seed, levelId) {
  return `GEBETA-${seed}-${levelId}`;
}

// {seed, levelId} for a well-formed code naming a known level; otherwise null.
export function parseChallenge(text, levelIds) {
  const m = CODE.exec(String(text || '').trim());
  if (!m) return null;
  const levelId = m[2].toLowerCase();
  if (!levelIds.includes(levelId)) return null;
  return { seed: Number(m[1]), levelId };
}

// One symbol per event, capped so a long game stays on one line.
function symbols(sym, n) {
  if (n === 0) return '·';
  return n > 20 ? `${sym.repeat(20)}+${n - 20}` : sym.repeat(n);
}

export function shareText(card) {
  const caps = card.captures[0] + card.captures[1];
  const relays = card.relays[0] + card.relays[1];
  return [
    `Gebeta: ${card.result}, ${card.a} to ${card.b}, against ${card.opp}.`,
    `${symbols(SYM_CAPTURE, caps)} ${symbols(SYM_RELAY, relays)}`,
    `Challenge: ${card.code}`,
  ].join('\n');
}

function tibeb(g, W, y, h) {
  g.fillStyle = '#efe4cc';
  g.fillRect(0, y, W, h);
  let k = 0;
  for (let x = 0; x < W; x += 18, k++) {
    g.fillStyle = TIBEB[k % 3];
    g.beginPath();
    g.moveTo(x + 9, y + 1);
    g.lineTo(x + 17, y + h / 2);
    g.lineTo(x + 9, y + h - 1);
    g.lineTo(x + 1, y + h / 2);
    g.closePath();
    g.fill();
  }
}

// Draws the end card onto `canvas`, which is resized to fit. Resolves once the Ethiopic font is ready.
export async function drawCard(canvas, card) {
  if (document.fonts) await document.fonts.load('40px "Noto Sans Ethiopic"').catch(() => {});
  const W = 720;
  const H = 440;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.fillStyle = '#f3e7cf';
  g.fillRect(0, 0, W, H);
  tibeb(g, W, 0, 14);
  tibeb(g, W, H - 14, 14);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#2b1a0e';
  g.font = '600 64px Georgia, "Times New Roman", serif';
  g.fillText('Gebeta', W / 2, 88);
  g.fillStyle = '#8e3b2a';
  g.font = '44px "Noto Sans Ethiopic", system-ui, sans-serif';
  g.fillText('ገበጣ', W / 2, 150);
  g.fillStyle = '#2b1a0e';
  g.font = '700 46px Georgia, "Times New Roman", serif';
  g.fillText(card.result, W / 2, 232);
  g.font = '700 34px system-ui, sans-serif';
  g.fillText(`${card.a} : ${card.b}`, W / 2, 290);
  g.font = '22px system-ui, sans-serif';
  g.fillStyle = '#5a4128';
  g.fillText(`Against ${card.opp}`, W / 2, 334);
  g.font = '20px monospace';
  g.fillText(card.code, W / 2, 382);
  return canvas;
}
