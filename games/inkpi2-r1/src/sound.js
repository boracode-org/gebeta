// Procedural WebAudio sounds. Started only after the first user gesture.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.initialized = false;
    try {
      this.muted = localStorage.getItem('gebeta-muted') === '1';
    } catch (e) { /* ignore */ }
  }

  ensure() {
    if (this.initialized) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.initialized = true;
    } catch (e) { /* no audio available */ }
  }

  resume() {
    this.ensure();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('gebeta-muted', m ? '1' : '0'); } catch (e) { /* ignore */ }
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  toggle() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  // small helper: create a decaying noise/sine blip
  _blip(opts) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (opts.at || 0);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = opts.type || 'triangle';
    osc.frequency.setValueAtTime(opts.freq || 800, t0);
    if (opts.freqEnd) osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, t0 + opts.dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(opts.gain || 0.5, t0 + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (opts.dur || 0.12));
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + (opts.dur || 0.12) + 0.02);
  }

  _noise(opts) {
    if (!this.ctx || this.muted) return;
    const dur = opts.dur || 0.08;
    const t0 = this.ctx.currentTime + (opts.at || 0);
    const len = Math.ceil(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = opts.filterType || 'lowpass';
    filter.frequency.value = opts.freq || 1200;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(opts.gain || 0.4, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  // a wooden/stone tick for each seed; slight random pitch
  tick() {
    if (!this.initialized || !this.ctx) return;
    const f = 620 + Math.random() * 260;
    this._blip({ freq: f, freqEnd: f * 0.62, dur: 0.07, gain: 0.32, type: 'triangle' });
    this._noise({ dur: 0.03, gain: 0.10, freq: 3200, filterType: 'highpass' });
  }

  relayLift() {
    if (!this.initialized || !this.ctx) return;
    this._blip({ freq: 260, freqEnd: 420, dur: 0.22, gain: 0.22, type: 'sine' });
    this._noise({ dur: 0.16, gain: 0.06, freq: 700, filterType: 'bandpass' });
  }

  capture() {
    if (!this.initialized || !this.ctx) return;
    this._blip({ freq: 520, freqEnd: 780, dur: 0.18, gain: 0.30, type: 'triangle' });
    this._blip({ freq: 780, freqEnd: 1180, dur: 0.24, gain: 0.20, type: 'sine', at: 0.05 });
    this._noise({ dur: 0.14, gain: 0.16, freq: 900, filterType: 'bandpass', at: 0.02 });
  }

  win() {
    if (!this.initialized || !this.ctx) return;
    [523, 659, 784, 1047].forEach((f, i) => this._blip({ freq: f, dur: 0.34, gain: 0.24, type: 'triangle', at: i * 0.11 }));
  }

  loss() {
    if (!this.initialized || !this.ctx) return;
    [440, 349, 262].forEach((f, i) => this._blip({ freq: f, dur: 0.4, gain: 0.22, type: 'triangle', at: i * 0.14 }));
  }

  uiClick() {
    if (!this.initialized || !this.ctx) return;
    this._blip({ freq: 880, freqEnd: 640, dur: 0.05, gain: 0.16, type: 'sine' });
  }
}
