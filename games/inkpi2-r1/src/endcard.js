// End-card PNG export: draws the card on a canvas and downloads it.
import { makeTibebTexture } from './textures.js';
import { downloadCanvasPng } from './share.js';

const CARD_BG_1 = '#2b1a0e';
const CARD_BG_2 = '#1c1009';
const CARD_INK = '#ffe9c0';
const CARD_OCHRE = '#e0a63c';
const CARD_DIM = '#d9c3a5';
const CARD_CODE = '#ffd166';

async function loadFonts() {
  try {
    if (document.fonts && document.fonts.load) {
      await Promise.race([
        Promise.all([
          document.fonts.load('700 72px "Noto Sans Ethiopic"'),
          document.fonts.load('500 34px "Noto Sans Ethiopic"')
        ]),
        new Promise((r) => setTimeout(r, 2500))
      ]);
    }
  } catch (e) { /* fonts optional */ }
}

function bandCanvas() {
  try {
    const tex = makeTibebTexture(101, 1200, 96);
    return tex && tex.image ? tex.image : null;
  } catch (e) { return null; }
}

function drawBand(ctx, bandImg, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(x, y, w, h);
  if (bandImg) {
    const scale = h / bandImg.height;
    const tileW = bandImg.width * scale;
    let ox = x;
    while (ox < x + w) {
      ctx.drawImage(bandImg, ox, y, tileW, h);
      ox += tileW;
    }
  } else {
    // plain fallback band: simple diamonds
    const cell = h * 0.6;
    for (let i = 0; i * cell < w; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#1d4e4a' : i % 3 === 1 ? '#b3502e' : '#e0a63c';
      const cx = x + i * cell + cell / 2;
      const cy = y + h / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - h * 0.32);
      ctx.lineTo(cx + h * 0.32, cy);
      ctx.lineTo(cx, cy + h * 0.32);
      ctx.lineTo(cx - h * 0.32, cy);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

export async function renderEndCardPng(data) {
  await loadFonts();
  const W = 880, H = 990;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  // background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, CARD_BG_1);
  bg.addColorStop(1, CARD_BG_2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // soft vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.85);
  vg.addColorStop(0, 'rgba(255,220,150,0.05)');
  vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  // decorative tibeb bands top and bottom + a thin one in the middle
  const band = bandCanvas();
  drawBand(ctx, band, 0, 46, W, 74);
  drawBand(ctx, band, 0, H - 120, W, 74);
  ctx.fillStyle = 'rgba(224,166,60,0.5)';
  ctx.fillRect(0, 160, W, 2);
  ctx.fillRect(0, H - 160, W, 2);

  // title block
  ctx.textAlign = 'center';
  ctx.fillStyle = CARD_INK;
  ctx.font = '700 92px "Noto Sans Ethiopic", Georgia, serif';
  ctx.fillText('Gebeta', W / 2, 268);
  ctx.fillStyle = CARD_OCHRE;
  ctx.font = '500 54px "Noto Sans Ethiopic", Georgia, serif';
  ctx.fillText('ገበጣ', W / 2, 336);

  // result
  ctx.fillStyle = CARD_INK;
  ctx.font = '700 72px "Noto Sans Ethiopic", Georgia, serif';
  ctx.fillText(data.result, W / 2, 492);

  // score line
  ctx.fillStyle = CARD_DIM;
  ctx.font = '500 40px "Noto Sans Ethiopic", Georgia, serif';
  ctx.fillText(data.score, W / 2, 576);

  // opponent line
  ctx.fillStyle = CARD_DIM;
  ctx.font = '500 30px "Noto Sans Ethiopic", Georgia, serif';
  ctx.fillText(data.opponentLine, W / 2, 646);

  // stats line
  ctx.fillStyle = CARD_DIM;
  ctx.font = '500 30px "Noto Sans Ethiopic", Georgia, serif';
  ctx.fillText(data.statsLine, W / 2, 706);

  // challenge code chip
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  const chipW = 560, chipH = 74;
  const chipX = (W - chipW) / 2, chipY = 756;
  roundRect(ctx, chipX, chipY, chipW, chipH, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(224,166,60,0.55)';
  ctx.lineWidth = 2;
  roundRect(ctx, chipX, chipY, chipW, chipH, 16);
  ctx.stroke();
  ctx.fillStyle = CARD_CODE;
  ctx.font = '700 38px "Courier New", monospace';
  ctx.fillText(data.code, W / 2, chipY + chipH / 2 + 13);

  ctx.textAlign = 'center';
  return canvas;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function downloadEndCardPng(data) {
  const canvas = await renderEndCardPng(data);
  const ok = downloadCanvasPng(canvas, data.filename || 'gebeta-end.png');
  return ok;
}
