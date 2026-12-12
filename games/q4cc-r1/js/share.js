/*
 * Sharing a finished game (R-SHARE-2..4): the challenge code, the spoiler-free
 * share text, the clipboard with its selectable-text fallback, and the PNG
 * end card. No DOM is touched until a function is called.
 */

/* one symbol per capture — grain, the thing the seeds stand for */
const CAPTURE_SYMBOL = '\u{1F33E}';   // 🌾

/* GEBETA-<seed>-<levelId>; the level is any token, resolved by the caller */
const CODE_RE = /^GEBETA-(\d{1,10})-([a-z0-9][a-z0-9-]{0,23})$/i;

export function makeCode(seed, levelId) {
  return `GEBETA-${seed | 0}-${String(levelId).toLowerCase()}`;
}

/* -> { seed, levelId } or null when the text is not a challenge code */
export function parseCode(text) {
  if (typeof text !== 'string') return null;
  const m = CODE_RE.exec(text.trim());
  if (!m) return null;
  const seed = Number.parseInt(m[1], 10) | 0;
  if (!Number.isFinite(seed)) return null;
  return { seed, levelId: m[2].toLowerCase() };
}

/*
 * The short share text: the result, a one-line emoji summary (one symbol per
 * capture) and the challenge code. Nothing about the board or the moves, so
 * pasting it nowhere spoils the game.
 */
export function shareText(info) {
  const word = info.winner === 0 ? 'won' : info.winner === 1 ? 'lost' : 'drew';
  const caps = Math.max(0, info.captures | 0);
  const emoji = caps > 0 ? CAPTURE_SYMBOL.repeat(caps) : CAPTURE_SYMBOL;
  return `Gebeta — ${word} ${info.stores[0]}–${info.stores[1]} vs ${info.opponent}\n${emoji}\n${info.code}`;
}

/*
 * Put `text` on the clipboard. Resolves to 'clipboard' when it worked, or
 * 'select' when the browser refused and selectable text is on screen instead.
 */
export async function copyToClipboard(text, onFallback) {
  try {
    if (navigator.clipboard && window.isSecureContext && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return 'clipboard';
    }
  } catch (e) { /* permission, focus or no clipboard at all — fall back */ }
  if (typeof onFallback === 'function') {
    onFallback(text);
    return 'select';
  }
  return 'fail';
}

/* ------------------------------------------------------------------ */
/* the PNG end card (R-SHARE-4)                                        */
/* ------------------------------------------------------------------ */

const CARD_W = 1200, CARD_H = 630;

/* a tibeb band: repeated diamonds, crosses and steps on off-white cotton */
function tibebBand(ctx, x, y, w, h) {
  ctx.save();
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(x, y, w, h);
  const cols = ['#a4372a', '#2e4a7d', '#c98a2d'];
  const unit = h;                       // one motif per band-height
  ctx.lineWidth = Math.max(2, h * 0.06);
  for (let cx = x + unit / 2; cx < x + w; cx += unit) {
    const cy = y + h / 2;
    const r = h * 0.36;
    // diamond
    ctx.strokeStyle = cols[0];
    ctx.beginPath();
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy);
    ctx.closePath();
    ctx.stroke();
    // cross in the middle
    ctx.strokeStyle = cols[1];
    const c = h * 0.14;
    ctx.beginPath();
    ctx.moveTo(cx - c, cy); ctx.lineTo(cx + c, cy);
    ctx.moveTo(cx, cy - c); ctx.lineTo(cx, cy + c);
    ctx.stroke();
    // steps above and below
    ctx.fillStyle = cols[2];
    const s = h * 0.1;
    for (const dir of [-1, 1]) {
      ctx.fillRect(cx - s * 1.5, cy + dir * (r + s * 0.4) - (dir < 0 ? s : 0), s * 3, s);
    }
  }
  ctx.restore();
}

/* a handful of seeds, scattered — the counters, drawn not photographed */
function seedDots(ctx, x, y, w, h, n, seed) {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const tones = ['#8a6f4d', '#6e5638', '#9c8a6a', '#5c4a33', '#a89878'];
  for (let i = 0; i < n; i++) {
    const px = x + rnd() * w, py = y + rnd() * h;
    const r = 7 + rnd() * 7;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rnd() * Math.PI);
    ctx.fillStyle = tones[Math.floor(rnd() * tones.length)];
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * (0.68 + rnd() * 0.2), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/*
 * Draw the end card. `info` = { winner, stores, opponent, level, captures,
 * relays, code }. Returns the canvas; the caller turns it into a PNG.
 */
export function drawCard(info) {
  const cv = document.createElement('canvas');
  cv.width = CARD_W;
  cv.height = CARD_H;
  const ctx = cv.getContext('2d');
  const ethiopic = '"Noto Sans Ethiopic", "Noto Sans", sans-serif';

  // ground: the same warm dark as the courtyard at dusk
  const bg = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  bg.addColorStop(0, '#3a2412');
  bg.addColorStop(1, '#241407');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  seedDots(ctx, 40, 90, CARD_W - 80, CARD_H - 180, 26, (info.seed || 7) >>> 0);

  // tibeb bands top and bottom — one band each, not a pattern over everything
  tibebBand(ctx, 0, 0, CARD_W, 46);
  tibebBand(ctx, 0, CARD_H - 46, CARD_W, 46);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // the title: ገበጣ in the vendored Ethiopic face, GEBETA beneath it
  ctx.fillStyle = '#f3e7d3';
  ctx.font = `700 132px ${ethiopic}`;
  ctx.fillText('ገበጣ', CARD_W / 2, 218);
  ctx.fillStyle = '#c98a2d';
  ctx.font = '600 40px "Noto Sans", system-ui, sans-serif';
  ctx.letterSpacing = '16px';
  ctx.fillText('GEBETA', CARD_W / 2 + 8, 274);
  ctx.letterSpacing = '0px';

  // the result
  const res = info.winner === 0 ? 'You take the game'
    : info.winner === 1 ? 'The computer takes this one'
    : 'A draw — seed for seed';
  ctx.fillStyle = '#f3e7d3';
  ctx.font = '700 46px "Noto Sans", system-ui, sans-serif';
  ctx.fillText(res, CARD_W / 2, 356);
  ctx.font = '400 34px "Noto Sans", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(243,231,211,0.86)';
  ctx.fillText(
    `You ${info.stores[0]}  ·  ${info.opponent} ${info.stores[1]}`,
    CARD_W / 2, 404
  );
  ctx.font = '400 26px "Noto Sans", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(243,231,211,0.66)';
  ctx.fillText(
    `${info.captures} capture${info.captures === 1 ? '' : 's'}  ·  ${info.relays} relay${info.relays === 1 ? '' : 's'}`,
    CARD_W / 2, 444
  );

  // the challenge code, in a bordered box like the on-screen one
  ctx.font = '700 34px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  const codeW = ctx.measureText(info.code).width + 56;
  const bx = (CARD_W - codeW) / 2, by = 480, bh = 62;
  ctx.fillStyle = 'rgba(20,10,4,0.55)';
  ctx.strokeStyle = 'rgba(201,138,45,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, by, codeW, bh, 12);
  else ctx.rect(bx, by, codeW, bh);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffd98a';
  ctx.fillText(info.code, CARD_W / 2, by + 42);

  return cv;
}

/* hand the canvas to the browser as a PNG download */
export function downloadCanvas(cv, filename) {
  return new Promise((resolve) => {
    let url = null;
    try {
      cv.toBlob((blob) => {
        if (!blob) { resolve(false); return; }
        url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => { if (url) URL.revokeObjectURL(url); }, 5000);
        resolve(true);
      }, 'image/png');
    } catch (e) {
      resolve(false);
    }
  });
}