// Procedural WebAudio for Gebeta. Nothing starts before the first user gesture.

let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem('gebeta-muted') === '1'; } catch (e) { /* ignore */ }

export function isMuted() { return muted; }

export function setMuted(m) {
  muted = !!m;
  try { localStorage.setItem('gebeta-muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
  if (master) master.gain.value = muted ? 0 : 0.9;
}

// Must be called from a trusted user gesture handler.
export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);
  } catch (e) { ctx = null; }
}

function running() {
  return !!ctx && ctx.state === 'running' && !muted;
}

function now() { return ctx ? ctx.currentTime : 0; }

function noiseBuffer(dur) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// wooden/stone tick for one seed landing
export function tick(pitchJitter) {
  if (!running()) return;
  const t = now();
  const p = 1 + (pitchJitter === undefined ? (Math.random() - 0.5) * 0.24 : pitchJitter);
  // short filtered noise click
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(0.03);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900 * p;
  bp.Q.value = 2.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.5, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
  src.connect(bp); bp.connect(g); g.connect(master);
  src.start(t); src.stop(t + 0.05);
  // low wooden body
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(340 * p, t);
  o.frequency.exponentialRampToValueAtTime(180 * p, t + 0.05);
  const g2 = ctx.createGain();
  g2.gain.setValueAtTime(0.22, t);
  g2.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
  o.connect(g2); g2.connect(master);
  o.start(t); o.stop(t + 0.08);
}

// hand lifting seeds: soft airy swish
export function lift() {
  if (!running()) return;
  const t = now();
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(0.22);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(500, t);
  bp.frequency.exponentialRampToValueAtTime(1600, t + 0.18);
  bp.Q.value = 1.1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
  src.connect(bp); bp.connect(g); g.connect(master);
  src.start(t); src.stop(t + 0.24);
}

// fuller capture sound: warm double pluck + shimmer
export function capture(big) {
  if (!running()) return;
  const t = now();
  const freqs = big ? [392, 587.3] : [392, 523.25];
  for (let i = 0; i < freqs.length; i++) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freqs[i];
    const g = ctx.createGain();
    const t0 = t + i * 0.09;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + 0.55);
  }
  if (big) {
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(784, t + 0.18);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t + 0.18);
    g2.gain.exponentialRampToValueAtTime(0.12, t + 0.22);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    o2.connect(g2); g2.connect(master);
    o2.start(t + 0.18); o2.stop(t + 0.85);
  }
}

function pluck(freq, t0, dur, gain) {
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

export function winSound() {
  if (!running()) return;
  const t = now();
  pluck(523.25, t, 0.25, 0.2);
  pluck(659.25, t + 0.13, 0.25, 0.2);
  pluck(783.99, t + 0.26, 0.5, 0.22);
}

export function loseSound() {
  if (!running()) return;
  const t = now();
  pluck(392, t, 0.3, 0.18);
  pluck(311.13, t + 0.18, 0.5, 0.18);
}

export function uiClick() {
  if (!running()) return;
  const t = now();
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(0.02);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 3;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
  src.connect(bp); bp.connect(g); g.connect(master);
  src.start(t); src.stop(t + 0.04);
}