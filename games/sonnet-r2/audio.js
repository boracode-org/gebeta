/* Procedural WebAudio. The context is created only after the first user gesture. */
let ctx = null, master = null, noiseBuf = null, lastTick = 0;
let muted = false;
try { muted = localStorage.getItem('gebeta.muted') === '1'; } catch (e) { /* storage unavailable */ }

export const isMuted = () => muted;
export function setMuted(m) {
  muted = !!m;
  try { localStorage.setItem('gebeta.muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
  if (master) master.gain.value = muted ? 0 : 0.8;
}

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch (e) { ctx = null; }
}

const ready = () => ctx && !muted && ctx.state === 'running';

function tone(freq, t, dur, gain, type, endFreq) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(t, dur, gain, f0, f1, q, type) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = type || 'bandpass'; f.Q.value = q || 1;
  f.frequency.setValueAtTime(f0, t);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
}

export function tick() {
  if (!ready()) return;
  const t = ctx.currentTime;
  if (t - lastTick < 0.02) return;
  lastTick = t;
  const f = 520 + Math.random() * 380;
  tone(f, t, 0.09, 0.22, 'triangle', f * 0.82);
  noise(t, 0.03, 0.18, 2400 + Math.random() * 1500, 0, 2, 'bandpass');
}
export function lift() {
  if (!ready()) return;
  const t = ctx.currentTime;
  noise(t, 0.22, 0.2, 250, 900, 1.2, 'bandpass');
  tone(180, t, 0.16, 0.18, 'sine', 120);
}
export function capture() {
  if (!ready()) return;
  const t = ctx.currentTime;
  tone(150, t, 0.35, 0.5, 'sine', 55);
  noise(t, 0.25, 0.25, 900, 300, 0.8, 'lowpass');
  [330, 392, 494].forEach((f, i) => tone(f, t + 0.05 + i * 0.07, 0.5, 0.16, 'triangle'));
}
export function win() {
  if (!ready()) return;
  const t = ctx.currentTime;
  [330, 392, 440, 523, 660, 784].forEach((f, i) => { tone(f, t + i * 0.12, 0.8, 0.2, 'triangle'); tone(f * 2, t + i * 0.12, 0.5, 0.05, 'sine'); });
}
export function lose() {
  if (!ready()) return;
  const t = ctx.currentTime;
  [392, 330, 262, 196].forEach((f, i) => tone(f, t + i * 0.22, 0.7, 0.18, 'triangle'));
}
export function click() {
  if (!ready()) return;
  const t = ctx.currentTime;
  tone(880, t, 0.05, 0.12, 'triangle', 620);
}
