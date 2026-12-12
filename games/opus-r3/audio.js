// Procedural WebAudio: stone ticks, hand lifts, captures, win/loss phrases,
// UI clicks. The context is created only after the first user gesture.

let ctx = null;
let master = null;
let noise = null;
let muted = false;
try { muted = localStorage.getItem('gebeta.muted') === '1'; } catch (e) { /* storage blocked */ }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = !!m;
  try { localStorage.setItem('gebeta.muted', muted ? '1' : '0'); } catch (e) { /* storage blocked */ }
  if (master) master.gain.value = muted ? 0 : 0.9;
}

// Call from a user gesture handler.
export function unlock() {
  // Without a real gesture the browser would refuse (and warn); wait for one.
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  master.connect(comp).connect(ctx.destination);
  const len = ctx.sampleRate;
  noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
}

const live = () => ctx && !muted && ctx.state === 'running';

function noiseBurst(t, dur, freq, q, gain, type = 'bandpass') {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.05);
  return f;
}

function tone(t, freq, dur, gain, type = 'sine', bend = 1) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (bend !== 1) o.frequency.exponentialRampToValueAtTime(freq * bend, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

// A pebble dropping into a wooden bowl: hollow wood knock plus stone click.
export function tick(depth = 0) {
  if (!live()) return;
  const t = ctx.currentTime + 0.001;
  const p = 0.88 + Math.random() * 0.26;
  tone(t, 420 * p * (1 - depth * 0.02), 0.07, 0.22, 'triangle', 0.7);
  noiseBurst(t, 0.035, 2600 * p, 4, 0.35);
  if (Math.random() < 0.5) noiseBurst(t + 0.03 + Math.random() * 0.02, 0.02, 3400 * p, 6, 0.12);
}

// Seeds scooped into the hand: a short rattle with a soft swish.
export function lift(n = 3) {
  if (!live()) return;
  const t = ctx.currentTime + 0.001;
  const f = noiseBurst(t, 0.22, 900, 0.7, 0.12, 'lowpass');
  f.frequency.exponentialRampToValueAtTime(2400, t + 0.18);
  const k = Math.min(6, 2 + n);
  for (let i = 0; i < k; i++) noiseBurst(t + 0.02 + Math.random() * 0.12, 0.025, 2200 + Math.random() * 1600, 5, 0.12);
}

export function capture(n) {
  if (!live()) return;
  const t = ctx.currentTime + 0.001;
  tone(t, 150, 0.32, 0.5, 'sine', 0.45);
  tone(t, 300, 0.18, 0.15, 'triangle', 0.6);
  const k = Math.min(10, 3 + n);
  for (let i = 0; i < k; i++) {
    const dt = 0.03 + i * 0.022 + Math.random() * 0.015;
    noiseBurst(t + dt, 0.03, 2000 + Math.random() * 1800, 5, 0.22);
    tone(t + dt, 380 + Math.random() * 120, 0.05, 0.1, 'triangle', 0.7);
  }
  noiseBurst(t, 0.4, 500, 0.6, 0.08, 'lowpass');
}

// A plucked string, like a krar note, for the end-of-game phrases.
function pluck(t, freq, dur, gain) {
  tone(t, freq, dur, gain, 'triangle');
  tone(t, freq * 2, dur * 0.5, gain * 0.25, 'sine');
  noiseBurst(t, 0.02, freq * 3, 2, gain * 0.3);
}

// Major pentatonic (the tizita colour), rising for a win.
export function win() {
  if (!live()) return;
  const t = ctx.currentTime + 0.02;
  [392, 440, 494, 587, 659, 784].forEach((f, i) => pluck(t + i * 0.12, f, 0.6, 0.22));
  pluck(t + 0.8, 784, 1.2, 0.18);
  pluck(t + 0.8, 494, 1.2, 0.12);
}

// Minor pentatonic, falling gently for a loss.
export function lose() {
  if (!live()) return;
  const t = ctx.currentTime + 0.02;
  [523, 466, 392, 349, 311].forEach((f, i) => pluck(t + i * 0.18, f, 0.7, 0.18));
  pluck(t + 1.0, 262, 1.4, 0.16);
}

export function click() {
  if (!live()) return;
  const t = ctx.currentTime + 0.001;
  noiseBurst(t, 0.03, 1800, 3, 0.12);
  tone(t, 880, 0.04, 0.05, 'sine', 0.8);
}

export function pop() {
  if (!live()) return;
  const t = ctx.currentTime + 0.001;
  tone(t, 660, 0.12, 0.08, 'sine', 1.5);
}
