// Procedural WebAudio. The context is created only inside a user gesture.
const KEY = 'gebeta-muted';

function loadMuted() {
  try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; }
}

export class Sfx {
  constructor() {
    this.ctx = null;
    this.muted = loadMuted();
    this.lastTick = 0;
  }

  // Call from a user gesture handler.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.5);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        d[i] = seed / 0x3fffffff - 1;
      }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem(KEY, m ? '1' : '0'); } catch (e) { /* storage unavailable */ }
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  ready() {
    return this.ctx && !this.muted && this.ctx.state === 'running';
  }

  burst(t, freq, q, dur, gain, type = 'bandpass') {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.4, dur + 0.02);
  }

  tone(t, freq, dur, gain, type = 'sine', endFreq = 0) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // A pebble dropping onto wood: a short knock with a little randomness.
  tick(intensity = 1) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastTick < 0.03) return;
    this.lastTick = now;
    const p = 0.85 + Math.random() * 0.35;
    this.burst(now, 2300 * p, 9, 0.045, 0.32 * intensity);
    this.tone(now, 820 * p, 0.05, 0.16 * intensity, 'triangle', 520 * p);
  }

  // Seeds scooped up into the hand.
  lift() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    this.burst(now, 700, 0.8, 0.18, 0.12, 'lowpass');
    for (let i = 0; i < 4; i++) {
      const p = 0.8 + Math.random() * 0.5;
      this.burst(now + 0.02 + i * 0.025 + Math.random() * 0.01, 2800 * p, 10, 0.03, 0.12);
    }
  }

  capture(n) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    this.tone(now, 150, 0.26, 0.5, 'sine', 62);
    this.burst(now, 400, 0.7, 0.25, 0.25, 'lowpass');
    const k = Math.min(12, 4 + n);
    for (let i = 0; i < k; i++) {
      const p = 0.75 + Math.random() * 0.6;
      this.burst(now + 0.01 + i * 0.022 + Math.random() * 0.012, 2500 * p, 8, 0.04, 0.2);
    }
    this.tone(now + 0.05, 660, 0.5, 0.07, 'triangle');
    this.tone(now + 0.05, 990, 0.45, 0.04, 'triangle');
  }

  pluck(t, f, gain = 0.18, dur = 0.6) {
    this.tone(t, f, dur, gain, 'triangle');
    this.tone(t, f * 2, dur * 0.5, gain * 0.25, 'sine');
  }

  win() {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + 0.05;
    [523.25, 587.33, 659.25, 783.99, 880, 1046.5].forEach((f, i) => this.pluck(t + i * 0.11, f, 0.17, 0.7));
    this.pluck(t + 0.75, 783.99, 0.12, 1.0);
    this.pluck(t + 0.75, 1046.5, 0.12, 1.0);
  }

  lose() {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + 0.05;
    [659.25, 587.33, 523.25, 440].forEach((f, i) => this.pluck(t + i * 0.2, f, 0.14, 0.8));
  }

  click() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    this.tone(now, 1500, 0.05, 0.08, 'sine', 1100);
    this.burst(now, 4000, 3, 0.02, 0.05);
  }
}
