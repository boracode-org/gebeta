// Procedural WebAudio sound. Nothing is created until the first user gesture.
(function (root) {
  'use strict';

  var KEY = 'gebeta.muted';
  var ctx = null;
  var master = null;
  var noiseBuf = null;
  var muted = false;
  try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { muted = false; }

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function unlock() {
    var c = ensure();
    if (c && c.state === 'suspended') c.resume();
  }

  // A short filtered noise burst, used for wood and stone sounds.
  function burst(t, freq, q, dur, gain) {
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    var g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(bp).connect(g).connect(master);
    src.start(t, Math.random() * 0.3, dur + 0.02);
  }

  function tone(t, f0, f1, dur, gain, type) {
    var o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function live() { return ctx && !muted && ctx.state === 'running'; }

  var sfx = {
    // A wooden or stone tick with slight random pitch.
    seed: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      burst(t, 1800 * (0.9 + Math.random() * 0.25), 6, 0.05, 0.5);
    },
    // A hand lifting seeds out of a pit.
    lift: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      burst(t, 700, 1.2, 0.18, 0.35);
      tone(t, 320, 200, 0.16, 0.05, 'triangle');
    },
    capture: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      burst(t, 900, 1.5, 0.35, 0.6);
      tone(t + 0.05, 392, 330, 0.3, 0.12, 'triangle');
      tone(t + 0.12, 523, 440, 0.3, 0.08, 'triangle');
    },
    win: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      [523, 659, 784, 1046].forEach(function (f, i) { tone(t + i * 0.12, f, f, 0.5, 0.14, 'triangle'); });
    },
    lose: function () {
      if (!live()) return;
      var t = ctx.currentTime;
      [392, 349, 311].forEach(function (f, i) { tone(t + i * 0.22, f, f * 0.98, 0.5, 0.12, 'sine'); });
    },
    click: function () {
      if (!live()) return;
      tone(ctx.currentTime, 960, 880, 0.04, 0.12, 'sine');
    }
  };

  function setMuted(on) {
    muted = !!on;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { /* storage may be blocked */ }
    if (master) master.gain.value = muted ? 0 : 0.8;
  }

  function isMuted() { return muted; }

  var api = { unlock: unlock, sfx: sfx, setMuted: setMuted, isMuted: isMuted, ensure: ensure };
  root.GebetaAudio = api;
})(window);
