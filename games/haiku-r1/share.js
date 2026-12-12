// Challenge codes, the spoiler-free share text, and the end card drawn as a PNG.

import { tibebDataUrl } from './board.js';

const CODE_RE = /^gebeta-(\d{1,10})-([a-z]+)$/i;
const MAX_SEED = 2147483647;

export function challengeCode(seed, levelId) {
  return `GEBETA-${seed}-${levelId}`;
}

// Reads a code typed by a person or taken from the URL. Returns { seed, levelId }, or null when it is not one of ours.
export function parseChallenge(text, levelIds) {
  const m = CODE_RE.exec(String(text).trim());
  if (!m) return null;
  const seed = Number(m[1]);
  const levelId = m[2].toLowerCase();
  if (seed > MAX_SEED || !levelIds.includes(levelId)) return null;
  return { seed, levelId };
}

// r: { winner: 0|1|null, you, them, opponent: name|null }
function resultWords({ winner, you, them, opponent }) {
  const score = `${you}–${them}`;
  if (winner === null) return `A draw, ${score}`;
  if (!opponent) return `Player ${winner + 1} won, ${score}`;
  return winner === 0 ? `I won ${score} against ${opponent}` : `I lost ${score} to ${opponent}`;
}

// The text for the clipboard: the result, one line of symbols (one per capture, one per relay), and the code.
export function shareText(r) {
  const lines = [`Gebeta ገበጣ: ${resultWords(r)}.`];
  const caps = '🟤'.repeat(Math.min(r.captures, 12));
  const relays = '🔁'.repeat(Math.min(r.relays, 12));
  lines.push(caps || relays ? `${caps} ${relays}`.trim() : '⬜');
  if (r.code) lines.push(`Can you beat it? ${r.code}`);
  return lines.join('\n');
}

function loadImage(src) {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}

// Draws the end card at 720×960: title, tibeb bands, result, score, opponent, counts and the code.
export async function drawEndCard(r) {
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 960;
  const g = c.getContext('2d');
  const ink = '#2a1709';
  const ethiopic = "'Noto Sans Ethiopic Local', system-ui, sans-serif";
  try {
    await document.fonts.load(`56px ${ethiopic}`);
  } catch (e) {
    // The fallback font is used when the vendored one cannot load.
  }
  const band = await loadImage(tibebDataUrl());

  g.fillStyle = '#f1e4c6';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#9a6a3a';
  g.lineWidth = 6;
  g.strokeRect(18, 18, c.width - 36, c.height - 36);
  g.drawImage(band, 18, 36, c.width - 36, 30);
  g.drawImage(band, 18, c.height - 66, c.width - 36, 30);

  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = ink;
  g.font = '700 64px system-ui, sans-serif';
  const enWidth = g.measureText('Gebeta ').width;
  g.font = `400 56px ${ethiopic}`;
  const amWidth = g.measureText('ገበጣ').width;
  const x0 = c.width / 2 - (enWidth + amWidth) / 2;
  g.textAlign = 'left';
  g.font = '700 64px system-ui, sans-serif';
  g.fillText('Gebeta ', x0, 170);
  g.font = `400 56px ${ethiopic}`;
  g.fillText('ገበጣ', x0 + enWidth, 170);

  g.textAlign = 'center';
  g.font = '700 52px system-ui, sans-serif';
  g.fillText(r.title, c.width / 2, 300);
  g.font = '700 96px system-ui, sans-serif';
  g.fillText(`${r.you} to ${r.them}`, c.width / 2, 420);
  g.font = '400 30px system-ui, sans-serif';
  g.fillText(r.opponent ? `Opponent: ${r.opponent}, ${r.level}` : 'Two players on this device', c.width / 2, 490);
  g.fillText(`Captures: ${r.captures} (${r.seeds} seeds)   Relays: ${r.relays}`, c.width / 2, 550);

  if (r.code) {
    g.font = '400 26px system-ui, sans-serif';
    g.fillText('Challenge code', c.width / 2, 712);
    g.font = '700 40px ui-monospace, Menlo, Consolas, monospace';
    g.fillText(r.code, c.width / 2, 766);
  }
  g.font = '400 22px system-ui, sans-serif';
  g.fillText('The sowing game of Ethiopia and Eritrea', c.width / 2, 866);
  return c;
}

export function savePng(canvas, name) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

// Resolves true when the text is on the clipboard. A refused or missing clipboard resolves false.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    return false;
  }
}
