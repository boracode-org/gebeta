// Procedural sound: WebAudio only, no files. Nothing plays until the first user gesture.
const MUTE_KEY = 'gebeta.muted';

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
  let muted = false;
  let unlocked = false;
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch (e) {
    muted = false;
  }

  // The AudioContext is made only after a user gesture, so the browser never warns about it.
  function ensure() {
    if (ctx) return ctx;
    if (!unlocked) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    // One shared burst of noise, reused for the wooden ticks.
    const len = Math.floor(ctx.sampleRate * 0.08);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.12));
    return ctx;
  }

  function tone(freq, dur, type, vol, slide, when) {
    const c = ensure();
    if (!c || muted) return;
    const t = c.currentTime + (when || 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function hit(pitch, vol, when) {
    const c = ensure();
    if (!c || muted) return;
    const t = c.currentTime + (when || 0);
    const src = c.createBufferSource();
    const bp = c.createBiquadFilter();
    const g = c.createGain();
    src.buffer = noise;
    src.playbackRate.value = pitch;
    bp.type = 'bandpass';
    bp.frequency.value = 1800 * pitch;
    bp.Q.value = 6;
    g.gain.setValueAtTime(vol, t);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(t);
  }

  return {
    // Call from a pointer, touch or key handler to unlock audio.
    unlock() {
      unlocked = true;
      const c = ensure();
      if (c && c.state === 'suspended') c.resume();
    },
    // A wooden or stone tick for each seed, with slight random pitch.
    seed() {
      hit(0.85 + Math.random() * 0.4, 0.5);
    },
    // A hand lifting seeds: a soft low thump with a rustle.
    lift() {
      hit(0.5, 0.25);
      tone(180, 0.12, 'sine', 0.08, 0.6);
    },
    capture(n) {
      tone(330, 0.25, 'triangle', 0.12, 1.5);
      for (let i = 0; i < Math.min(n, 8); i++) hit(0.7 + Math.random() * 0.3, 0.3, 0.03 * i);
    },
    click() {
      tone(1200, 0.04, 'square', 0.04, 0.8);
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, 'triangle', 0.14, null, i * 0.12));
    },
    lose() {
      [392, 330, 262].forEach((f, i) => tone(f, 0.4, 'sine', 0.12, 0.9, i * 0.18));
    },
    isMuted() {
      return muted;
    },
    setMuted(m) {
      muted = !!m;
      try {
        localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
      } catch (e) {
        // storage may be unavailable; the toggle still works for this page
      }
      if (master) master.gain.value = muted ? 0 : 0.6;
    },
  };
}
