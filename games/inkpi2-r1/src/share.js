// Share: challenge codes, clipboard copy, PNG export.

export function challengeCode(seed, levelId) {
  return `GEBETA-${seed}-${levelId}`;
}

export function parseChallenge(str) {
  if (!str) return null;
  const m = String(str).trim().match(/^GEBETA-([0-9]{1,9})-([A-Za-z][A-Za-z0-9_-]{0,31})$/);
  if (!m) return null;
  const seed = parseInt(m[1], 10);
  if (!Number.isFinite(seed) || seed < 1 || seed > 999999999) return null;
  return { seed, levelId: m[2].toLowerCase() };
}

// A short, spoiler-free share text: result + one emoji line + code.
// One symbol per capture (●), one symbol per relay (→), winner marker first.
export function shareText({ winner, captures, relays, code }) {
  const result = winner === 0 ? 'You win' : winner === 1 ? 'The computer wins' : 'A draw';
  const win = winner === 0 ? '🏆' : winner === 1 ? '💻' : '🤝';
  const cap = '●'.repeat(Math.min(captures, 12));
  const rel = '→'.repeat(Math.min(relays, 12));
  const summary = [win, cap, rel].filter(Boolean).join(' ');
  return `GEBETA — ${result}\n${summary}\nCode: ${code}`;
}

// Clipboard with a fallback-ready promise. Callers decide what to show on failure.
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    }
  } catch (e) { /* fall through to legacy */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand && document.execCommand('copy');
    document.body.removeChild(ta);
    return { ok: !!ok };
  } catch (e) {
    return { ok: false };
  }
}

export function downloadCanvasPng(canvas, filename) {
  try {
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch (e) {
    return false;
  }
}
