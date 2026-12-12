// Challenge codes, the spoiler-free share text and the end-card image. The image is drawn on a canvas passed in.
import { DIFFICULTIES } from './rules.js';

export const CARD_W = 800;
export const CARD_H = 1000;
const MAX_SEED = 0xffffffff;
const CODE_RE = /^GEBETA-(\d{1,10})-([a-z]+)$/i;
const INK = '#2b1a0c';
const OCHRE = '#b07a2a';
const INDIGO = '#2d4a7a';
const CLOTH = '#efe5cf';
const FONT = '"Noto Sans Ethiopic", "Trebuchet MS", sans-serif';

export function challengeCode(seed, levelId) {
  return `GEBETA-${seed}-${levelId}`;
}

// Returns {seed, level} for a code like GEBETA-<seed>-<levelId>, or null. Surrounding spaces and case do not matter.
export function parseChallenge(text) {
  const m = CODE_RE.exec(String(text || '').trim());
  if (!m) return null;
  const seed = Number(m[1]);
  const level = m[2].toLowerCase();
  if (seed > MAX_SEED || !DIFFICULTIES.some((d) => d.id === level)) return null;
  return { seed, level };
}

// `r` is the finished game: {headline, winner, stores, opponent, levelNo, levelId, seed, captures, relays, captureSides}.
// captureSides lists the side (0 you, 1 computer) that made each capture, in order.
export function shareText(r) {
  const [me, them] = r.stores;
  const verdict = r.winner === 0 ? 'won' : r.winner === 1 ? 'lost' : 'drew';
  const symbols = r.captureSides.map((side) => (side === 0 ? '🟢' : '🟤')).join('');
  return [
    `Gebeta ገበጣ: I ${verdict} ${me}–${them} against ${r.opponent}.`,
    symbols || '— no captures —',
    `Challenge code: ${challengeCode(r.seed, r.levelId)}`,
  ].join('\n');
}

// Tibeb: a run of small diamonds and crosses on off-white cloth, between two thin rules.
function tibebBand(ctx, y, h) {
  ctx.fillStyle = CLOTH;
  ctx.fillRect(0, y, CARD_W, h);
  const r = h * 0.36;
  for (let x = 0, i = 0; x < CARD_W; x += h, i++) {
    const cx = x + h / 2;
    const cy = y + h / 2;
    if (i % 2 === 0) {
      ctx.fillStyle = INDIGO;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = OCHRE;
      ctx.fillRect(cx - r, cy - r / 3, 2 * r, (2 * r) / 3);
      ctx.fillRect(cx - r / 3, cy - r, (2 * r) / 3, 2 * r);
    }
  }
  ctx.fillStyle = INDIGO;
  ctx.fillRect(0, y, CARD_W, 3);
  ctx.fillRect(0, y + h - 3, CARD_W, 3);
}

// Draws the end card. The caller sizes the canvas to CARD_W x CARD_H and waits for the Ethiopic font to load.
export function drawShareCard(ctx, r) {
  const gradient = ctx.createLinearGradient(0, 0, 0, CARD_H);
  gradient.addColorStop(0, '#f6ead2');
  gradient.addColorStop(1, '#e9d7b2');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  tibebBand(ctx, 70, 28);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;
  ctx.font = `700 96px ${FONT}`;
  ctx.fillText('Gebeta', CARD_W / 2, 240);
  ctx.fillStyle = '#8a5a1c';
  ctx.font = `700 64px ${FONT}`;
  ctx.fillText('ገበጣ', CARD_W / 2, 330);

  ctx.fillStyle = INK;
  ctx.font = `700 56px ${FONT}`;
  ctx.fillText(r.headline, CARD_W / 2, 480);
  ctx.font = `700 72px ${FONT}`;
  ctx.fillText(`${r.stores[0]} : ${r.stores[1]}`, CARD_W / 2, 580);

  ctx.font = `400 30px ${FONT}`;
  ctx.fillText(`Against level ${r.levelNo}: ${r.opponent}`, CARD_W / 2, 670);
  ctx.fillText(`Captures ${r.captures} · Relays ${r.relays}`, CARD_W / 2, 720);

  ctx.font = `400 28px ui-monospace, Menlo, monospace`;
  ctx.fillText(challengeCode(r.seed, r.levelId), CARD_W / 2, 900);
}
