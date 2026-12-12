// Procedural WebAudio sound. The context is created inside the first user gesture.
const MUTE_KEY = 'gebeta.muted';

let ctx = null;
let master = null;
let noise = null;
let muted = localStorage.getItem(MUTE_KEY) === '1';

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.7;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function isMuted() {
  return muted;
}

export function setMuted(on) {
  muted = on;
  localStorage.setItem(MUTE_KEY, on ? '1' : '0');
  if (master) master.gain.value = on ? 0 : 0.7;
}

function ready() {
  return ctx && !muted && ctx.state === 'running';
}

// A short burst of filtered noise with an optional pitched click on top.
function burst(at, { freq, q, dur, gain, type = 'bandpass', pitch = 0 }) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq * (1 + pitch);
  filter.Q.value = q;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(gain, at + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(filter).connect(env).connect(master);
  src.start(at, Math.random() * 0.3, dur + 0.02);
}

function tone(at, { freq, freqEnd, dur, gain, wave = 'sine' }) {
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, at);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, at + dur);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(gain, at + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(env).connect(master);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

// A wooden or stone tick for one seed, with a slightly random pitch.
export function playTick() {
  if (!ready()) return;
  const t = ctx.currentTime;
  burst(t, { freq: 2600, q: 5, dur: 0.05, gain: 0.5, pitch: Math.random() * 0.3 - 0.15 });
  tone(t, { freq: 1500 * (0.9 + Math.random() * 0.2), dur: 0.04, gain: 0.05 });
}

// A hand lifting seeds for a relay.
export function playLift() {
  if (!ready()) return;
  const t = ctx.currentTime;
  burst(t, { freq: 900, q: 0.8, dur: 0.18, gain: 0.25, type: 'lowpass' });
}

export function playCapture() {
  if (!ready()) return;
  const t = ctx.currentTime;
  tone(t, { freq: 180, freqEnd: 70, dur: 0.25, gain: 0.5 });
  burst(t + 0.02, { freq: 1800, q: 1.5, dur: 0.12, gain: 0.35 });
  for (let i = 0; i < 4; i++) burst(t + 0.05 + i * 0.04, { freq: 2400, q: 6, dur: 0.03, gain: 0.25, pitch: Math.random() * 0.4 });
}

export function playWin() {
  if (!ready()) return;
  const t = ctx.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(t + i * 0.12, { freq: f, dur: 0.5, gain: 0.18 }));
}

export function playLoss() {
  if (!ready()) return;
  const t = ctx.currentTime;
  [392, 329.63, 261.63].forEach((f, i) => tone(t + i * 0.22, { freq: f, dur: 0.45, gain: 0.16, wave: 'triangle' }));
}

export function playClick() {
  if (!ready()) return;
  tone(ctx.currentTime, { freq: 1200, freqEnd: 800, dur: 0.035, gain: 0.12 });
}
