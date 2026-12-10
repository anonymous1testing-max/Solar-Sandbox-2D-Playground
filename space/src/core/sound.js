// Solar Sandbox: Space — sound, synthesised live (no recordings).
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Every sound is built from noise and oscillators the way the real thing is:
//  - an impact is a sharp crack (the first shock), the thump of the hit body
//    (a falling, slightly overdriven tone), a rumble of the ground and the air
//    (lowpassed brown noise) and the rattle of debris raining back down
//    (dozens of tiny filtered clicks, scattered in time);
//  - a splash is the slap of the surface, the "plop" of the air pocket
//    collapsing (a bubble ringing at its Minnaert pitch, rising as it
//    shrinks), the hiss of the spray and droplets pattering back;
//  - the critical stellar core roars (deep turbulent rumble), crackles (plasma
//    bursts) and throbs, louder the closer and bigger it is.
// Far away, the air takes the highs out (a lowpass that closes with
// distance), and big sounds echo off the land (a reverb). With no air there
// is nothing to carry sound: you only feel a muffled thud through the ground
// and your suit. Under water everything is a dull, band-limited knock.

let ctx = null;
let bus = null; // { dry, wet, master }
let buf = null; // { white, brown }
let on = (() => { try { return localStorage.getItem('solarspace.sound') !== '0'; } catch { return true; } })();
let loop = null; // the stellar roar, while one plays

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function noiseBuffers() {
  const sr = ctx.sampleRate, n = Math.floor(sr * 4);
  const white = ctx.createBuffer(1, n, sr), brown = ctx.createBuffer(1, n, sr);
  const w = white.getChannelData(0), b = brown.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.random() * 2 - 1;
    w[i] = x;
    last = (last + 0.02 * x) / 1.02; // integrated (red/brown) noise: deep and rumbling
    b[i] = last * 3.5;
  }
  return { white, brown };
}

/** A room-free outdoor echo: 2.8 s of decaying, darkening stereo noise. */
function reverbIR() {
  const sr = ctx.sampleRate, n = Math.floor(sr * 2.8);
  const ir = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const k = 0.12 + 0.6 * (t / 2.8); // higher frequencies die first
      lp += k * ((Math.random() * 2 - 1) - lp);
      // A few discrete early reflections (hills, ground), then a smooth tail.
      const early = (Math.abs(t - 0.045 - c * 0.011) < 0.002 ? 2.5 : 0) + (Math.abs(t - 0.13 - c * 0.02) < 0.003 ? 1.6 : 0);
      d[i] = (lp * 1.6 + early * (Math.random() - 0.5)) * Math.exp(-t * 2.4);
    }
  }
  return ir;
}

function setup() {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5;
  comp.attack.value = 0.004; comp.release.value = 0.3;
  const master = ctx.createGain();
  master.gain.value = 0.85;
  comp.connect(master); master.connect(ctx.destination);
  const dry = ctx.createGain();
  dry.connect(comp);
  const conv = ctx.createConvolver();
  conv.buffer = reverbIR();
  const wet = ctx.createGain();
  wet.gain.value = 0.55;
  wet.connect(conv); conv.connect(comp);
  bus = { dry, wet, master };
  buf = noiseBuffers();
}

const ready = () => on && ctx && ctx.state === 'running' && bus;

/** A chain ending in the busses: distance lowpass, then dry and (with air) the echo send. */
function outChain(t0, { near = 1, air = true, water = false, send = 0.3 } = {}) {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  // The air soaks up high frequencies over distance; no air: only what comes through the ground.
  lp.frequency.value = Math.min(ctx.sampleRate * 0.45, water ? 1400 : !air ? 180 : 600 + 15000 * near * near);
  lp.Q.value = 0.5;
  lp.connect(bus.dry);
  if (air && !water && send > 0) {
    const s = ctx.createGain();
    s.gain.value = send * (1.2 - 0.6 * near);
    lp.connect(s); s.connect(bus.wet);
  }
  return lp;
}

function env(g, t0, peak, attack, decay, curve = 'exp') {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  else g.gain.setTargetAtTime(0.0001, t0 + attack, decay / 4);
}

/** Filtered noise burst. */
function burst(dest, t0, { type = 'bandpass', f0 = 1000, f1 = f0, q = 1, vol = 0.3, attack = 0.002, dur = 0.1, brown = false, offset = Math.random() * 3 }) {
  const src = ctx.createBufferSource();
  src.buffer = brown ? buf.brown : buf.white;
  const f = ctx.createBiquadFilter();
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + attack + dur);
  const g = ctx.createGain();
  env(g, t0, vol, attack, dur);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t0, offset); src.stop(t0 + attack + dur + 0.05);
}

/** A pitched tone with a glide. */
function tone(dest, t0, { type = 'sine', f0 = 100, f1 = f0, vol = 0.3, attack = 0.005, dur = 0.3, drive = 0 }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t0 + attack + dur);
  const g = ctx.createGain();
  env(g, t0, vol, attack, dur);
  let node = o;
  if (drive > 0) {
    // A little overdrive: the hit is loud enough to distort the air.
    const ws = ctx.createWaveShaper();
    const c = new Float32Array(512);
    for (let i = 0; i < 512; i++) { const x = (i / 511) * 2 - 1; c[i] = Math.tanh(x * (1 + drive * 4)) / Math.tanh(1 + drive * 4); }
    ws.curve = c;
    o.connect(ws); node = ws;
  }
  node.connect(g); g.connect(dest);
  o.start(t0); o.stop(t0 + attack + dur + 0.05);
}

export const sound = {
  get on() { return on; },
  set on(v) {
    on = !!v;
    try { localStorage.setItem('solarspace.sound', on ? '1' : '0'); } catch { /* private mode */ }
    if (!on) this.stellar(0);
  },
  /** Browsers only allow sound after a tap: call this from one. */
  unlock() {
    if (!on) return;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        setup();
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = null; bus = null; }
  },

  /**
   * An impact. mt: its energy in megatons of TNT; air: is there air to carry
   * it; water: under water; near: 0..1, how close the view is.
   */
  thud(mt, { air = true, water = false, near = 1 } = {}) {
    if (!ready()) return;
    const e = Math.log10(1 + mt * 1e6); // 0 for a pebble, ~6 for a megaton
    const big = clamp(e / 6, 0, 1.6);
    const vol = Math.min(1, 0.3 + 0.14 * e) * (air || water ? 1 : 0.3) * Math.max(0.05, near);
    if (vol < 0.01) return;
    const t0 = ctx.currentTime + 0.01;
    const out = outChain(t0, { near, air, water, send: 0.2 + 0.35 * big });
    const dur = 0.35 + Math.min(6, 1.1 * e);
    // The crack of the first shock (not under water, and only faintly through the ground).
    if (!water) burst(out, t0, { type: 'highpass', f0: 2200 - 900 * Math.min(1, big), q: 0.7, vol: vol * (air ? 0.55 : 0.1), attack: 0.001, dur: 0.03 + 0.05 * big });
    // The thump of the body: a falling, slightly overdriven tone with an overtone.
    const f0 = water ? 140 - 50 * Math.min(1, big) : 110 - 70 * Math.min(1, big);
    tone(out, t0, { f0, f1: Math.max(18, f0 * 0.3), vol: vol * 0.95, attack: 0.004, dur: 0.18 + dur * 0.35, drive: Math.min(1, big) });
    tone(out, t0, { type: 'triangle', f0: f0 * 2.3, f1: f0 * 0.8, vol: vol * 0.25, attack: 0.002, dur: 0.08 + 0.1 * big });
    // The rumble of ground and air.
    burst(out, t0, { type: 'lowpass', brown: true, f0: water ? 900 : 700, f1: 45, q: 0.8, vol: vol * 0.9, attack: 0.01 + 0.15 * big, dur });
    // Debris raining back down (needs air or water to hear it).
    if (air && !water && e > 0.3) {
      const n = Math.round(6 + 28 * Math.min(1, big));
      const spread = 0.25 + 1.8 * Math.min(1, big);
      for (let i = 0; i < n; i++) {
        const t = t0 + 0.06 + spread * Math.pow(Math.random(), 1.6);
        const f = rnd(700, 4200) * (1 - 0.4 * Math.min(1, big));
        burst(out, t, { type: 'bandpass', f0: f, f1: f * 0.8, q: rnd(2, 7), vol: vol * rnd(0.05, 0.22) * (1 - (t - t0) / (spread + 0.3)), attack: 0.001, dur: rnd(0.015, 0.06) });
      }
    }
    // Big ones roll on: a second, delayed swell of rumble.
    if (e > 3) burst(out, t0 + 0.4 + 0.3 * big, { type: 'lowpass', brown: true, f0: 220, f1: 30, vol: vol * 0.6, attack: 0.5, dur: dur * 0.9 });
  },

  /** A splash: slap, bubble plop, spray hiss and droplets. size: metres. */
  splash(size = 1, near = 1) {
    if (!ready()) return;
    const t0 = ctx.currentTime + 0.01;
    const k = clamp(Math.log2(1 + size) / 5, 0, 1.5);
    const vol = (0.3 + 0.25 * k) * Math.max(0.05, near);
    const out = outChain(t0, { near, send: 0.15 + 0.2 * k });
    // The slap of the surface.
    burst(out, t0, { type: 'bandpass', f0: 1800 - 900 * Math.min(1, k), q: 0.9, vol: vol * 0.7, attack: 0.001, dur: 0.05 + 0.05 * k });
    // The plop: the air pocket rings as it closes (Minnaert: f ≈ 3.3 m/R Hz), rising.
    const fb = clamp(3.3 / Math.max(0.004, size * 0.05), 120, 1400);
    tone(out, t0 + 0.02, { f0: fb, f1: fb * 2.6, vol: vol * 0.55, attack: 0.004, dur: 0.12 + 0.15 * k });
    // The spray.
    burst(out, t0 + 0.01, { type: 'bandpass', f0: 5200, f1: 2600, q: 0.6, vol: vol * 0.4, attack: 0.02, dur: 0.35 + 0.8 * k });
    // Big ones: the wash of water falling back.
    if (k > 0.5) burst(out, t0 + 0.15, { type: 'lowpass', brown: true, f0: 900, f1: 120, vol: vol * 0.6, attack: 0.15, dur: 0.8 + 1.5 * k });
    // Droplets pattering back and little bubbles popping.
    const n = Math.round(6 + 16 * Math.min(1, k));
    for (let i = 0; i < n; i++) {
      const t = t0 + 0.12 + (0.25 + 0.9 * k) * Math.random();
      const f = rnd(900, 3600);
      tone(out, t, { f0: f, f1: f * rnd(1.3, 2.2), vol: vol * rnd(0.04, 0.14), attack: 0.002, dur: rnd(0.02, 0.06) });
    }
  },

  /** The core goes critical: a deep whump, then the roar takes over. */
  ignite(near = 1) {
    if (!ready()) return;
    this.thud(2, { near });
    const t0 = ctx.currentTime + 0.02;
    const out = outChain(t0, { near, send: 0.6 });
    tone(out, t0, { f0: 30, f1: 70, vol: 0.5 * Math.max(0.1, near), attack: 0.4, dur: 2.5 });
    burst(out, t0, { type: 'bandpass', f0: 200, f1: 1800, q: 0.7, vol: 0.25 * Math.max(0.1, near), attack: 1.2, dur: 1.5 });
  },

  /** A world boiling away: an enormous, slow, rolling detonation and a fading hiss of vapour. */
  vaporize(near = 1) {
    if (!ready()) return;
    this.thud(5e4, { near });
    const t0 = ctx.currentTime + 0.05;
    const out = outChain(t0, { near, send: 0.8 });
    burst(out, t0, { type: 'lowpass', brown: true, f0: 160, f1: 25, vol: 0.9 * Math.max(0.1, near), attack: 0.8, dur: 7 });
    burst(out, t0 + 0.3, { type: 'bandpass', f0: 3000, f1: 400, q: 0.5, vol: 0.3 * Math.max(0.1, near), attack: 0.6, dur: 5 });
  },

  /**
   * The roar of a burning stellar core, kept up every frame: level 0..1 (how
   * big and close it is; 0 stops it), heat 0..1 (how violent).
   */
  stellar(level = 0, heat = 0.5) {
    if (!ctx || !bus) return;
    const t = ctx.currentTime;
    if (!(level > 0.003) || !on) {
      if (loop) {
        for (const g of loop.gains) g.gain.setTargetAtTime(0, t, 0.4);
        const L = loop; loop = null;
        setTimeout(() => { try { for (const s of L.srcs) s.stop(); } catch { /* gone */ } }, 2500);
      }
      return;
    }
    if (!loop) {
      const out = outChain(t, { near: 0.8, send: 0.5 });
      // Turbulent roar: brown noise through a slowly wandering lowpass.
      const roar = ctx.createBufferSource(); roar.buffer = buf.brown; roar.loop = true;
      const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 120; rf.Q.value = 2;
      const rg = ctx.createGain(); rg.gain.value = 0;
      roar.connect(rf); rf.connect(rg); rg.connect(out);
      // Plasma crackle: bright noise gated by fast random bursts.
      const cr = ctx.createBufferSource(); cr.buffer = buf.white; cr.loop = true;
      const cf = ctx.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 2400; cf.Q.value = 0.8;
      const cg = ctx.createGain(); cg.gain.value = 0;
      cr.connect(cf); cf.connect(cg); cg.connect(out);
      // A deep throb you feel more than hear.
      const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = 34;
      const sg = ctx.createGain(); sg.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.7;
      const lg = ctx.createGain(); lg.gain.value = 0;
      lfo.connect(lg); lg.connect(sg.gain);
      sub.connect(sg); sg.connect(out);
      roar.start(t, Math.random() * 3); cr.start(t, Math.random() * 3); sub.start(t); lfo.start(t);
      loop = { rf, rg, cf, cg, sg, lg, lfo, srcs: [roar, cr, sub, lfo], gains: [rg, cg, sg, lg] };
    }
    const L = loop;
    const lv = clamp(level, 0, 1), h = clamp(heat, 0, 1);
    L.rg.gain.setTargetAtTime(0.55 * lv, t, 0.25);
    L.rf.frequency.setTargetAtTime(70 + 260 * h * (0.75 + 0.5 * Math.random()), t, 0.3);
    // Crackle: a new random burst level every frame.
    L.cg.gain.setTargetAtTime(Math.random() < 0.25 + 0.4 * h ? lv * rnd(0.04, 0.22) * (0.4 + h) : 0.0, t, 0.015);
    L.cf.frequency.setTargetAtTime(rnd(1200, 4200), t, 0.05);
    L.sg.gain.setTargetAtTime(0.35 * lv, t, 0.3);
    L.lg.gain.setTargetAtTime(0.2 * lv, t, 0.3);
    L.lfo.frequency.setTargetAtTime(0.5 + 1.5 * h, t, 0.5);
  },
};
