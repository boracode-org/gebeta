// Challenge codes, share text and the saved end-card image. Only the image touches the page.
import { LEVELS } from './ai.js';

const CODE = /^GEBETA-(\d{1,9})-([a-z]+)$/i;

export function challengeCode(seed, levelId) {
  return `GEBETA-${seed}-${levelId}`;
}

// The seed and level in a challenge code, or null when the text is not one.
export function parseChallenge(text) {
  const m = CODE.exec(String(text || '').trim());
  if (!m) return null;
  const level = LEVELS.find((l) => l.id === m[2].toLowerCase());
  return level ? { seed: Number(m[1]), levelId: level.id } : null;
}

// Spoiler-free: one symbol per capture, brown for yours and pale for the computer's.
export function captureLine(captured) {
  if (captured.length === 0) return 'no captures';
  return captured.map((by) => (by === 0 ? '🟫' : '⬜')).join('');
}

// `r` holds: title, scores [yours, computer's], opponent, captured (the mover of each capture),
// code.
export function shareText(r) {
  return [
    `Gebeta ገበጣ: ${r.title}, ${r.scores[0]} to ${r.scores[1]} against ${r.opponent}.`,
    `Captures: ${captureLine(r.captured)}`,
    `Challenge me: ${r.code}`,
  ].join('\n');
}

// The end card drawn on a canvas: the title, ገበጣ, the tibeb band and the result.
// `tibebSrc` is the band as a data URL.
export async function resultCanvas(r, tibebSrc) {
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 960;
  const g = c.getContext('2d');
  await document.fonts?.load("700 60px 'Noto Ethiopic'", 'ገበጣ');
  const band = new Image();
  band.src = tibebSrc;
  await band.decode();

  const sky = g.createRadialGradient(360, 0, 40, 360, 0, 900);
  sky.addColorStop(0, '#f2cf98');
  sky.addColorStop(0.45, '#d49a5c');
  sky.addColorStop(1, '#7d4c26');
  g.fillStyle = sky;
  g.fillRect(0, 0, c.width, c.height);

  g.textAlign = 'center';
  g.fillStyle = '#3b2414';
  g.font = '700 64px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  g.fillText('Gebeta', 360, 120);
  g.fillStyle = '#7d4c26';
  g.font = "700 60px 'Noto Ethiopic', system-ui, sans-serif";
  g.fillText('ገበጣ', 360, 200);

  // The tibeb band, drawn at three times its size.
  g.save();
  g.translate(0, 236);
  g.scale(3, 3);
  g.fillStyle = g.createPattern(band, 'repeat');
  g.fillRect(0, 0, c.width / 3, 8);
  g.restore();

  g.fillStyle = 'rgba(38, 22, 12, 0.92)';
  g.fillRect(60, 280, 600, 500);
  g.fillStyle = '#fbf3e2';
  g.font = '700 52px system-ui, sans-serif';
  g.fillText(r.title, 360, 370);
  g.fillStyle = '#f4d18a';
  g.font = '700 72px system-ui, sans-serif';
  g.fillText(`${r.scores[0]} : ${r.scores[1]}`, 360, 470);
  g.fillStyle = '#e9d7b8';
  g.font = '26px system-ui, sans-serif';
  g.fillText(`Opponent: ${r.opponent}, ${r.level}`, 360, 530);
  g.fillText(`Captures ${r.captured.length} · Relays ${r.relays}`, 360, 575);
  g.fillText('Challenge code', 360, 660);
  g.fillStyle = '#fbf3e2';
  g.font = '700 30px system-ui, sans-serif';
  g.fillText(r.code, 360, 705);
  return c;
}
