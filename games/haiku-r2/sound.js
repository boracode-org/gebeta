// Procedural WebAudio. The context is created only after the first user gesture.
const KEY = 'gebeta.muted';

let ctx = null;
let master = null;
let noise = null;
let muted = false;

try {
  muted = localStorage.getItem(KEY) === '1';
} catch (e) {
  muted = false;
}

export function isMuted() {
  return muted;
}

export function setMuted(on) {
  muted = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch (e) {
    // storage unavailable: keep the in-memory setting only
  }
  if (master) master.gain.value = on ? 0 : 0.8;
}

export function unlock() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function ready() {
  return ctx && !muted;
}

// Short noise burst through a band-pass: wood or stone tick.
function burst(freq, q, dur, gain, when = 0) {
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(master);
  src.start(t, Math.random() * 0.3, dur);
  src.stop(t + dur + 0.02);
}

function tone(freq, dur, gain, when = 0, type = 'sine') {
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export function seedTick() {
  if (!ready()) return;
  burst(2400 * (0.9 + Math.random() * 0.2), 3, 0.05, 0.5);
}

export function handLift() {
  if (!ready()) return;
  burst(700, 0.8, 0.22, 0.25);
  tone(260, 0.2, 0.05, 0.02, 'triangle');
}

export function capture(n) {
  if (!ready()) return;
  const k = Math.min(n, 8);
  for (let i = 0; i < k; i++) burst(1800 + Math.random() * 900, 2, 0.08, 0.35, i * 0.03);
  tone(110, 0.35, 0.25);
}

export function win() {
  if (!ready()) return;
  [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.6, 0.16, i * 0.12));
}

export function loss() {
  if (!ready()) return;
  tone(330, 0.5, 0.14);
  tone(262, 0.7, 0.14, 0.3);
}

export function uiClick() {
  if (!ready()) return;
  tone(880, 0.04, 0.12, 0, 'square');
}
