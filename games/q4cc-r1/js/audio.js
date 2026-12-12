/*
 * Procedural WebAudio for Gebeta. Everything is synthesised by default —
 * no samples. If the harness fills a sound request (listed in
 * assets/out/manifest.json), the recorded file is preferred for that voice
 * and the synth stays as the fallback. The AudioContext is only created
 * after the first user gesture, and the mute state lives in localStorage.
 */

import { fetchManifest, assetPath } from './assets.js';

const MUTE_KEY = 'gebeta.muted';

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    try { this.muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* private mode */ }
    this.noiseBuf = null;
    this.lastTick = 0;
    this.files = {};          // request name → decoded AudioBuffer
    this.filesLoading = null;
  }

  /* Call from a user gesture. Safe to call many times. */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    // Chrome logs an autoplay console warning when a context is created without
    // user activation (e.g. a programmatic element.click()); R-SFX-1 wants sound
    // only after a real gesture anyway, so wait for one.
    const ua = navigator.userActivation;
    if (ua && !ua.hasBeenActive) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      // 1s of white noise, reused by every noise-based voice
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this._loadFiles();
      return true;
    } catch (e) {
      this.ctx = null;
      return false;
    }
  }

  setMuted(m) {
    this.muted = !!m;
    try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch (e) { /* ignore */ }
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
  }

  _env(gain, t0, a, peak, dur) {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + a);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }

  _noise(t0, dur, filterType, freq, q, peak) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    this._env(g, t0, 0.004, peak, dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  _tone(t0, dur, type, f0, f1, peak) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t0 + dur);
    const g = this.ctx.createGain();
    this._env(g, t0, 0.008, peak, dur);
    o.connect(g); g.connect(this.master);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  /*
   * Decode any fulfilled sound files listed in the manifest. Runs once,
   * after the context exists (i.e. after the first user gesture). Names
   * that fail to load simply keep their synth voice.
   */
  _loadFiles() {
    if (this.filesLoading) return;
    this.filesLoading = (async () => {
      const list = await fetchManifest();
      for (const a of list) {
        if (a.kind !== 'sfx' && a.kind !== 'music') continue;
        try {
          const res = await fetch(assetPath(a));
          if (!res.ok) continue;
          this.files[a.name] = await this.ctx.decodeAudioData(await res.arrayBuffer());
        } catch (e) { /* synth stays as fallback */ }
      }
    })().catch(() => {});
  }

  /* Play a fulfilled file for a voice, if one was loaded. Returns false → synth. */
  _playFile(name, t0, peak, rate) {
    const b = this.files[name];
    if (!b) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    if (rate) src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = peak;
    src.connect(g); g.connect(this.master);
    src.start(t0);
    return true;
  }

  /* wooden/stone tick for one seed landing, slight random pitch */
  tick() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (t - this.lastTick < 0.018) return; // never machine-gun
    this.lastTick = t;
    const p = 0.85 + Math.random() * 0.35;
    if (this._playFile('seed-tick', t, 0.55, p)) return;
    this._noise(t, 0.045, 'bandpass', 1500 * p, 2.2, 0.5);
    this._tone(t, 0.05, 'triangle', 620 * p, 300 * p, 0.16);
  }

  /* hand-lift for a relay: soft rising swish */
  lift() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (this._playFile('relay-lift', t, 0.8)) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(380, t);
    f.frequency.exponentialRampToValueAtTime(1050, t + 0.14);
    const g = this.ctx.createGain();
    this._env(g, t, 0.03, 0.22, 0.17);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
    src.stop(t + 0.25);
  }

  /* fuller capture sound: low thump + seed rattle */
  capture() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (this._playFile('capture-full', t, 0.9)) return;
    this._tone(t, 0.22, 'sine', 190, 82, 0.5);
    this._noise(t + 0.01, 0.16, 'bandpass', 2400, 1.4, 0.3);
    this._noise(t + 0.07, 0.12, 'bandpass', 3200, 1.8, 0.2);
    this._tone(t + 0.02, 0.3, 'triangle', 520, 660, 0.1);
  }

  /* soft UI click */
  ui() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (this._playFile('ui-click', t, 0.7)) return;
    this._noise(t, 0.03, 'highpass', 2500, 0.8, 0.18);
    this._tone(t, 0.045, 'sine', 900, 700, 0.1);
  }

  _phrase(notes, step, type, peak) {
    const t = this.ctx.currentTime;
    notes.forEach((f, i) => {
      this._tone(t + i * step, 0.34, type, f, f, peak);
      this._tone(t + i * step, 0.2, 'sine', f * 2, f * 2, peak * 0.25);
    });
  }

  win() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (this._playFile('win-chant', t, 0.85)) return;
    // warm ascending pentatonic phrase
    this._phrase([392, 440, 523.25, 587.33, 784], 0.13, 'triangle', 0.3);
  }

  lose() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (this._playFile('lose-sigh', t, 0.85)) return;
    this._phrase([330, 294, 247], 0.18, 'sine', 0.26);
  }

  drawGame() {
    if (!this.ctx || this.muted) return;
    this._phrase([392, 392], 0.2, 'sine', 0.22);
  }
}