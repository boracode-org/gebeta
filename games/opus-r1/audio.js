// Procedural WebAudio sound. The context is created only from a user gesture.

const MUTE_KEY = 'gebeta.muted';

function readStore(key) {
  try { return window.localStorage.getItem(key); } catch (e) { return null; }
}
function writeStore(key, v) {
  try { window.localStorage.setItem(key, v); } catch (e) { /* storage unavailable */ }
}

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = readStore(MUTE_KEY) === '1';
    this.rand = Math.random;
  }

  // Call from a user gesture handler only.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      this.master.connect(comp); comp.connect(c.destination);
      const len = c.sampleRate * 1.0;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    writeStore(MUTE_KEY, m ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  ready() { return this.ctx && this.ctx.state === 'running' && !this.muted; }

  _noise(t, dur, freq, q, gain, type = 'bandpass') {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.8, dur + 0.05);
    return f;
  }

  _tone(t, freq, dur, gain, type = 'sine', bend = 1) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (bend !== 1) o.frequency.exponentialRampToValueAtTime(freq * bend, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // Pebble dropping into a wooden bowl: a knock plus a short click.
  tick(intensity = 1) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + 0.001;
    const p = 0.86 + this.rand() * 0.3;
    this._tone(t, 520 * p, 0.07, 0.22 * intensity, 'sine', 0.55);
    this._tone(t, 1250 * p, 0.03, 0.08 * intensity, 'triangle', 0.8);
    this._noise(t, 0.045, 2600 * p, 2.5, 0.16 * intensity);
  }

  // Seeds scooped into the hand: a soft rattle and a breath of air.
  lift() {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + 0.001;
    for (let i = 0; i < 4; i++) this._noise(t + i * 0.025 + this.rand() * 0.01, 0.05, 2000 + this.rand() * 1400, 3, 0.07);
    const f = this._noise(t, 0.26, 700, 0.7, 0.06, 'lowpass');
    f.frequency.exponentialRampToValueAtTime(2400, t + 0.22);
  }

  capture(n) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + 0.001;
    const k = Math.min(10, 3 + n);
    for (let i = 0; i < k; i++) {
      const tt = t + i * 0.022 + this.rand() * 0.015;
      const p = 0.8 + this.rand() * 0.4;
      this._tone(tt, 460 * p, 0.08, 0.12, 'sine', 0.6);
      this._noise(tt, 0.05, 2300 * p, 2, 0.1);
    }
    this._tone(t, 150, 0.32, 0.3, 'sine', 0.6);
    this._tone(t + 0.05, 392, 0.5, 0.07, 'triangle');
    this._tone(t + 0.05, 587, 0.5, 0.05, 'triangle');
  }

  // A plucked phrase on a pentatonic scale.
  _phrase(notes, step, gain) {
    const t = this.ctx.currentTime + 0.02;
    notes.forEach((f, i) => {
      this._tone(t + i * step, f, 0.9, gain, 'triangle');
      this._tone(t + i * step, f * 2, 0.35, gain * 0.25, 'sine');
    });
  }

  win() { if (this.ready()) this._phrase([392, 440, 523, 587, 659, 784], 0.11, 0.16); }
  loss() { if (this.ready()) this._phrase([440, 392, 330, 294], 0.2, 0.13); }

  click() {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + 0.001;
    this._tone(t, 900, 0.04, 0.08, 'sine', 0.7);
    this._noise(t, 0.02, 3500, 1.5, 0.04);
  }
}

// Optional spoken commentator. Silent (and quiet in the console) when no English voice exists.
const VOICE_KEY = 'gebeta.voice';
export class Voice {
  constructor() {
    this.enabled = readStore(VOICE_KEY) === '1';
    this.voice = null;
    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    if (this.synth) {
      const pick = () => {
        try {
          const vs = this.synth.getVoices() || [];
          this.voice = vs.find((v) => /^en[-_]GB/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
        } catch (e) { this.voice = null; }
      };
      pick();
      try { this.synth.addEventListener('voiceschanged', pick); } catch (e) { /* older API */ }
    }
  }
  available() { return !!(this.synth && this.voice); }
  setEnabled(on) { this.enabled = on; writeStore(VOICE_KEY, on ? '1' : '0'); if (!on && this.synth) { try { this.synth.cancel(); } catch (e) { /* ignore */ } } }
  say(text) {
    if (!this.enabled || !this.available()) return;
    try {
      if (this.synth.pending || this.synth.speaking) this.synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = this.voice; u.lang = this.voice.lang; u.rate = 1.05; u.pitch = 1;
      this.synth.speak(u);
    } catch (e) { /* no voice output */ }
  }
}
