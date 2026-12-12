// Challenge codes, the spoiler-free share text and the PNG end card.

const CODE_RE = /^\s*GEBETA-(-?\d{1,10})-([a-z]+)\s*$/i;

export function makeCode(seed, levelId) {
  return `GEBETA-${seed}-${levelId}`;
}

// Returns {seed, levelId} or null. The level is checked by the caller.
export function parseCode(text) {
  const m = CODE_RE.exec(String(text || ''));
  if (!m) return null;
  const seed = parseInt(m[1], 10);
  if (!Number.isFinite(seed)) return null;
  return { seed, levelId: m[2].toLowerCase() };
}

export function challengeFromURL(search) {
  try {
    const v = new URLSearchParams(search).get('challenge');
    return v ? { raw: v, parsed: parseCode(v) } : null;
  } catch (e) {
    return null;
  }
}

// One symbol per capture, in the order they happened: yours, then theirs. Relays as a count.
export function emojiLine(r) {
  const caps = r.capSeq.map(p => (p === 0 ? '🟤' : '⚪')).join('') || '·';
  return `${caps} 🔁${r.relays[0] + r.relays[1]}`;
}

// r: { headline, a, b, code, capSeq, relays }
export function shareText(r) {
  return `Gebeta ገበጣ: ${r.headline} ${r.a}–${r.b}\n${emojiLine(r)}\n${r.code}`;
}

// ---- PNG end card ----
function loadImage(src) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

// r: { title, score, opponent, stats, code, emoji }
export async function drawCard(r, tibebURL) {
  const W = 1200, H = 630;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  try {
    if (document.fonts && document.fonts.load) await document.fonts.load('64px "Noto Sans Ethiopic"', 'ገበጣ');
  } catch (e) { /* fall back to any font */ }
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#3b2414');
  bg.addColorStop(1, '#1f130a');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // warm light from the upper left
  const glow = g.createRadialGradient(260, 120, 20, 260, 120, 700);
  glow.addColorStop(0, 'rgba(255, 190, 110, 0.22)');
  glow.addColorStop(1, 'rgba(255, 190, 110, 0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  // the tibeb band
  const band = await loadImage(tibebURL);
  const bandY = 150, bandH = 27;
  if (band) {
    g.imageSmoothingEnabled = false;
    const w = band.width * (bandH / band.height);
    for (let x = 0; x < W; x += w) g.drawImage(band, x, bandY, w, bandH);
    g.imageSmoothingEnabled = true;
  }

  g.textBaseline = 'alphabetic';
  g.fillStyle = '#f1eadb';
  g.font = '600 76px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
  g.fillText('Gebeta', 70, 118);
  const tw = g.measureText('Gebeta').width;
  g.fillStyle = '#e0a85a';
  g.font = '500 66px "Noto Sans Ethiopic", sans-serif';
  g.fillText('ገበጣ', 70 + tw + 28, 116);

  g.fillStyle = '#f1eadb';
  g.font = '600 72px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
  g.fillText(r.title, 70, 290);
  g.fillStyle = '#f5ead6';
  g.font = '600 44px system-ui, sans-serif';
  g.fillText(r.score, 70, 360);
  g.fillStyle = '#d9c6a6';
  g.font = '400 32px system-ui, sans-serif';
  g.fillText(r.opponent, 70, 420);
  g.fillText(r.stats, 70, 468);
  g.font = '400 36px system-ui, "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
  g.fillText(r.emoji, 70, 524);

  g.fillStyle = 'rgba(255, 240, 215, 0.1)';
  g.fillRect(0, H - 64, W, 64);
  g.fillStyle = '#e0a85a';
  g.font = '600 30px ui-monospace, Menlo, Consolas, monospace';
  g.fillText(r.code, 70, H - 22);
  g.fillStyle = '#d9c6a6';
  g.font = '400 24px system-ui, sans-serif';
  g.textAlign = 'right';
  g.fillText('Play the same game with this code', W - 60, H - 24);
  g.textAlign = 'left';
  return c;
}

export function downloadCanvas(c, name) {
  return new Promise(res => {
    const done = url => {
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      res(true);
    };
    if (c.toBlob) {
      c.toBlob(blob => {
        if (!blob) { done(c.toDataURL('image/png')); return; }
        const url = URL.createObjectURL(blob);
        done(url);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, 'image/png');
    } else {
      done(c.toDataURL('image/png'));
    }
  });
}
