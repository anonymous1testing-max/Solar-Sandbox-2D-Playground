// Solar Sandbox: Space — impact sounds.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// The thud from Globe Playground: a burst of noise through a closing lowpass
// plus a falling sine for the body of the hit. Bigger impacts ring longer.
// With no air there is nothing to carry it: you only "hear" it faintly,
// through the ground and your suit. Under water it is a dull bandpassed knock.

let ctx = null;
let noise = null;
let on = (() => { try { return localStorage.getItem('solarspace.sound') !== '0'; } catch { return true; } })();

export const sound = {
  get on() { return on; },
  set on(v) {
    on = !!v;
    try { localStorage.setItem('solarspace.sound', on ? '1' : '0'); } catch { /* private mode */ }
  },
  /** Browsers only allow sound after a tap: call this from one. */
  unlock() {
    if (!on) return;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = null; }
  },
  /**
   * A thud. mt: impact energy in megatons of TNT; air: is there air to carry
   * it; water: under water; near: 0..1, how close the view is.
   */
  thud(mt, { air = true, water = false, near = 1 } = {}) {
    if (!on || !ctx || ctx.state !== 'running') return;
    const e = Math.log10(1 + mt * 1e6); // 0 for a pebble, ~6 for a megaton
    const dur = 0.5 + Math.min(5, 0.9 * e);
    const vol = Math.min(1, 0.25 + 0.15 * e) * (air || water ? 1 : 0.2) * Math.max(0.05, near);
    if (vol < 0.01) return;
    const t0 = ctx.currentTime;
    if (!noise || noise.duration < 6) {
      const n = Math.floor(ctx.sampleRate * 6);
      noise = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let b = 0;
      for (let i = 0; i < n; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 4; }
    }
    const out = ctx.createGain();
    out.gain.value = 0.6;
    out.connect(ctx.destination);
    // The rumble.
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    if (water) {
      f.type = 'bandpass';
      f.frequency.setValueAtTime(1200, t0);
      f.frequency.exponentialRampToValueAtTime(300, t0 + dur);
    } else {
      f.type = 'lowpass';
      f.frequency.setValueAtTime(air ? 500 : 250, t0);
      f.frequency.exponentialRampToValueAtTime(50, t0 + dur);
    }
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(gn); gn.connect(out);
    src.start(t0); src.stop(t0 + dur + 0.05);
    // The body of the hit: a falling sine.
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(water ? 90 : 60, t0);
    osc.frequency.exponentialRampToValueAtTime(22, t0 + dur * 0.8);
    const go = ctx.createGain();
    go.gain.setValueAtTime(0.0001, t0);
    go.gain.exponentialRampToValueAtTime(vol * 0.9, t0 + 0.015);
    go.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.8);
    osc.connect(go); go.connect(out);
    osc.start(t0); osc.stop(t0 + dur);
  },
  /** A splash: a short hiss of bright noise. */
  splash(size = 1, near = 1) {
    if (!on || !ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime;
    const dur = Math.min(2, 0.4 + 0.25 * Math.log2(1 + size));
    const vol = 0.25 * Math.max(0.05, near);
    if (!noise) return this.thud(0, { water: true, near });
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.setValueAtTime(900, t0);
    f.frequency.exponentialRampToValueAtTime(300, t0 + dur);
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(vol, t0 + 0.03);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(gn); gn.connect(ctx.destination);
    src.start(t0, Math.random() * 3); src.stop(t0 + dur + 0.05);
  },
};
