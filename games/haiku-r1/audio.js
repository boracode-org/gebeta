// Procedural sound. Nothing is created until unlock() runs inside a user gesture.
// Pitch jitter uses its own seeded stream, so sound never changes the game's randomness.

const MUTE_KEY = 'gebeta.muted';

let ctx = null;
let master = null;
let noise = null;
let muted = false;
try {
  muted = localStorage.getItem(MUTE_KEY) === '1';
} catch (e) {
  muted = false;
}
let audioSeed = 1;

export function seedAudio(seed) {
  audioSeed = (seed | 0) || 1;
}

function jitter() {
  audioSeed = (audioSeed + 0x6d2b79f5) | 0;
  let t = Math.imul(audioSeed ^ (audioSeed >>> 15), 1 | audioSeed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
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
  master.gain.value = 0.6;
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = jitter() * 2 - 1;
}

export function isMuted() {
  return muted;
}

export function setMuted(on) {
  muted = on;
  try {
    localStorage.setItem(MUTE_KEY, on ? '1' : '0');
  } catch (e) {
    // Storage can be unavailable; the toggle still works for this page.
  }
}

function live() {
  return ctx && !muted && ctx.state === 'running';
}

function envelope(g, t, peak, len) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
}

function tone(freq, t, len, peak, type = 'sine', endFreq = freq) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(endFreq, t + len);
  envelope(g, t, peak, len);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + len + 0.02);
}

function burst(freq, t, len, peak, q, endFreq = freq) {
  const src = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noise;
  f.type = 'bandpass';
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(endFreq, t + len);
  envelope(g, t, peak, len);
  src.connect(f).connect(g).connect(master);
  src.start(t, jitter() * 0.3, len + 0.02);
}

export const sfx = {
  // One wooden or stone tick per seed, with a little random pitch.
  tick() {
    if (!live()) return;
    const t = ctx.currentTime;
    tone(1500 + jitter() * 900, t, 0.05, 0.25, 'triangle');
    burst(2600, t, 0.03, 0.12, 3);
  },
  // Hand lifting seeds on a relay.
  lift() {
    if (!live()) return;
    const t = ctx.currentTime;
    burst(260, t, 0.22, 0.2, 1.2, 620);
  },
  // Fuller sound for a capture: a low knock, then a rattle of seeds.
  capture() {
    if (!live()) return;
    const t = ctx.currentTime;
    tone(150, t, 0.25, 0.5, 'sine', 55);
    burst(900, t + 0.05, 0.25, 0.3, 2, 300);
    for (let i = 0; i < 4; i++) tone(1200 + jitter() * 700, t + 0.08 + i * 0.05, 0.05, 0.18, 'triangle');
  },
  win() {
    if (!live()) return;
    const t = ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.12, 0.5, 0.22, 'triangle'));
  },
  lose() {
    if (!live()) return;
    const t = ctx.currentTime;
    [392, 330, 262].forEach((f, i) => tone(f, t + i * 0.2, 0.45, 0.2, 'sine'));
  },
  click() {
    if (!live()) return;
    tone(1100, ctx.currentTime, 0.02, 0.12, 'square');
  },
};
