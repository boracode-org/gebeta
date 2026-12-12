// Procedural WebAudio. The context is only created after a user gesture.
let ctx = null, master = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem('gebeta-muted') === '1'; } catch (e) { /* storage unavailable */ }
let lastTick = 0;

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = !!m;
  try { localStorage.setItem('gebeta-muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
  if (master) master.gain.value = muted ? 0 : 0.8;
}

export function unlock() {
  if (!ctx) {
    // only after a real user gesture (avoids autoplay warnings)
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch (e) { return; }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}

function ok() { return ctx && !muted && ctx.state === 'running'; }

function env(g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}
function tone(freq, t, a, dec, peak, type, dest, endFreq) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + a + dec);
  env(g, t, a, peak, dec);
  o.connect(g); g.connect(dest || master);
  o.start(t); o.stop(t + a + dec + 0.05);
}
function noise(t, dec, peak, f0, f1, q) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = 'bandpass'; f.Q.value = q || 1.5;
  f.frequency.setValueAtTime(f0, t);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dec);
  env(g, t, 0.005, peak, dec);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t, Math.random() * 0.2); s.stop(t + dec + 0.05);
}

// wooden / stone tick, each with slightly random pitch
export function tick(heavy) {
  if (!ok()) return;
  const now = performance.now();
  if (now - lastTick < 22) return;
  lastTick = now;
  const t = ctx.currentTime, p = 0.88 + Math.random() * 0.3;
  tone(520 * p * (heavy ? 0.7 : 1), t, 0.002, 0.07, 0.35, 'triangle');
  tone(1180 * p, t, 0.001, 0.03, 0.12, 'sine');
  noise(t, 0.04, 0.22, 2400 * p, 900, 2);
}
export function lift() {
  if (!ok()) return;
  const t = ctx.currentTime;
  noise(t, 0.28, 0.16, 500, 1700, 0.8);
  tone(180, t, 0.02, 0.2, 0.18, 'sine', null, 260);
}
export function capture(n) {
  if (!ok()) return;
  const t = ctx.currentTime, big = Math.min(1, (n || 1) / 8);
  tone(110, t, 0.005, 0.45, 0.5, 'sine', null, 70);
  tone(330, t, 0.003, 0.25, 0.25, 'triangle');
  tone(495, t + 0.05, 0.003, 0.3, 0.18, 'triangle');
  noise(t, 0.35, 0.2 + big * 0.2, 1200, 400, 0.7);
  for (let i = 0; i < Math.min(6, 2 + (n || 0)); i++) tone(700 + Math.random() * 500, t + 0.25 + i * 0.05, 0.002, 0.08, 0.1, 'triangle');
}
export function win() {
  if (!ok()) return;
  const t = ctx.currentTime, notes = [392, 494, 587, 784, 988];
  notes.forEach((f, i) => { tone(f, t + i * 0.13, 0.005, 0.7, 0.22, 'triangle'); tone(f * 2, t + i * 0.13, 0.005, 0.4, 0.06, 'sine'); });
}
export function lose() {
  if (!ok()) return;
  const t = ctx.currentTime, notes = [392, 349, 311, 262];
  notes.forEach((f, i) => tone(f, t + i * 0.22, 0.01, 0.6, 0.2, 'sine'));
}
export function click() {
  if (!ok()) return;
  const t = ctx.currentTime;
  tone(760, t, 0.002, 0.05, 0.2, 'triangle');
  noise(t, 0.03, 0.1, 3000, 2000, 2);
}
